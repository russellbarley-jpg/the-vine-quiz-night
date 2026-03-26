'use strict';

// Extract sessionId from URL path: /host/:sessionId
const sessionId = window.location.pathname.split('/').pop();

const socket = io();
let timerRAF = null;
let timerData = null;
let lastState = null;
let leaderboardInterval = null;

// ─── Connection ───────────────────────────────────────────────────────────────
socket.on('connect', () => {
  socket.emit('host_identify', { sessionId });
});

socket.on('state', (state) => {
  lastState = state;
  renderState(state);
});

socket.on('session_error', ({ message }) => {
  const div = document.createElement('div');
  div.style.cssText = 'color:white;text-align:center;padding:4rem;font-size:1.5rem;';
  div.textContent = message;
  document.body.innerHTML = '';
  document.body.appendChild(div);
});

// ─── Host Controls ────────────────────────────────────────────────────────────
function hostStart()       { socket.emit('host_start', { sessionId }); }
function hostEndQuestion() { socket.emit('host_end_question', { sessionId }); }
function hostNext()        {
  if (leaderboardInterval) { clearInterval(leaderboardInterval); leaderboardInterval = null; }
  socket.emit('host_next', { sessionId });
}
function hostReset()       {
  if (confirm('End this session and clear all scores?')) socket.emit('host_reset', { sessionId });
}

// ─── Main Render ──────────────────────────────────────────────────────────────
function renderState(state) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));

  const right = document.getElementById('topbar-right');
  if (state.phase !== 'lobby') {
    right.innerHTML = `
      <span style="color:rgba(255,255,255,0.5);font-size:0.875rem;">
        Q ${state.questionIndex + 1} / ${state.questionCount}
      </span>
      <span class="badge badge-blue">${state.playerCount} players</span>
    `;
  } else {
    right.innerHTML = '';
  }

  switch (state.phase) {
    case 'lobby':       renderLobby(state);       break;
    case 'question':    renderQuestion(state);    break;
    case 'reveal':      renderReveal(state);      break;
    case 'leaderboard': renderLeaderboard(state); break;
    case 'podium':      renderPodium(state);      break;
  }
}

// ─── Lobby ────────────────────────────────────────────────────────────────────
function renderLobby(state) {
  show('screen-lobby');
  stopTimer();
  document.getElementById('lobby-count').textContent = state.playerCount;
  document.getElementById('btn-start').disabled = false;
  if (state.quizName) document.getElementById('lobby-quiz-name').textContent = state.quizName;

  if (!document.getElementById('qr-img-el')) {
    fetch(`/api/sessions/${sessionId}/qrcode`)
      .then(r => r.json())
      .then(({ qr, url }) => {
        const container = document.getElementById('qr-image');
        container.innerHTML = `<img id="qr-img-el" src="${qr}" alt="QR Code" />`;
        document.getElementById('lobby-url').textContent = url;
      })
      .catch(() => {
        document.getElementById('lobby-url').textContent = window.location.origin + `/join/${sessionId}`;
      });
  }
}

// ─── Question ─────────────────────────────────────────────────────────────────
function renderQuestion(state) {
  show('screen-question');
  const q = state.question;

  document.getElementById('q-badge').textContent = `Q ${state.questionIndex + 1} / ${state.questionCount}`;
  document.getElementById('q-text').textContent = q.text;

  const grid = document.getElementById('q-answers');
  grid.innerHTML = q.options.map((opt, i) => `
    <div class="answer-tile opt-${letters[i].toLowerCase()}">
      <div class="answer-letter">${letters[i]}</div>
      <span>${escHtml(opt)}</span>
    </div>
  `).join('');

  updateAnsweredBar(state);
  updateCheatAlerts(state);
  startTimer(state.questionStartTime, q.timeLimit);
}

// ─── Reveal ───────────────────────────────────────────────────────────────────
function renderReveal(state) {
  show('screen-reveal');
  stopTimer();
  const q = state.question;
  if (!q) return;

  document.getElementById('rv-badge').textContent = `Q ${state.questionIndex + 1} / ${state.questionCount}`;
  document.getElementById('rv-text').textContent = q.text;

  const total        = state.playerCount;
  const breakdown    = state.answerBreakdown || [];
  const correctCount = state.correctCount || 0;
  const correctArr   = Array.isArray(state.correctAnswer)
    ? state.correctAnswer
    : (state.correctAnswer !== null && state.correctAnswer !== undefined ? [state.correctAnswer] : []);

  const grid = document.getElementById('rv-answers');
  grid.innerHTML = q.options.map((opt, i) => {
    const isCorrect = correctArr.includes(i);
    const count = breakdown[i] || 0;
    const pct   = total > 0 ? Math.round((count / total) * 100) : 0;
    const cls   = isCorrect ? 'correct-answer' : 'wrong-answer';
    return `
      <div class="answer-tile opt-${letters[i].toLowerCase()} ${cls}">
        <div class="answer-letter">${letters[i]}</div>
        <span style="flex:1">${escHtml(opt)}</span>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;min-width:70px;">
          <span style="font-size:0.875rem;font-weight:700;opacity:0.85">${count} (${pct}%)</span>
          <div class="stats-bar-bg" style="width:70px;">
            <div class="stats-bar-fill" style="width:${pct}%"></div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const isMulti = Array.isArray(state.correctAnswer);
  document.getElementById('rv-correct-label').textContent = isMulti
    ? `${correctCount} player${correctCount !== 1 ? 's' : ''} selected all correct answers`
    : `${correctCount} player${correctCount !== 1 ? 's' : ''} answered correctly`;

  const fill = document.getElementById('rv-correct-fill');
  const pct  = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  setTimeout(() => { fill.style.width = pct + '%'; }, 100);
  document.getElementById('rv-correct-count').textContent = `${correctCount} / ${total} correct`;
}

// ─── Leaderboard ──────────────────────────────────────────────────────────────
function renderLeaderboard(state) {
  show('screen-leaderboard');
  stopTimer();
  document.getElementById('lb-subtitle').textContent = `After Question ${state.questionIndex + 1}`;

  const list = document.getElementById('lb-list');
  const top  = (state.leaderboard || []).slice(0, 5);
  list.innerHTML = top.map((e) => `
    <div class="lb-entry rank-${e.rank}">
      <div class="lb-rank ${e.rank <= 3 ? 'r'+e.rank : ''}">${e.rank <= 3 ? medals[e.rank-1] : e.rank}</div>
      <div class="lb-nickname">${escHtml(e.nickname)}</div>
      <div class="lb-score">${e.score.toLocaleString()}<span class="lb-score-pts">pts</span></div>
    </div>
  `).join('');

  if (leaderboardInterval) clearInterval(leaderboardInterval);
  let secs = 15;
  const countEl = document.getElementById('lb-countdown');
  if (countEl) countEl.textContent = secs;
  leaderboardInterval = setInterval(() => {
    secs--;
    if (countEl) countEl.textContent = Math.max(0, secs);
    if (secs <= 0) { clearInterval(leaderboardInterval); leaderboardInterval = null; }
  }, 1000);
}

// ─── Podium ───────────────────────────────────────────────────────────────────
function renderPodium(state) {
  show('screen-podium');
  stopTimer();
  const board = state.leaderboard || [];
  const top3  = board.slice(0, 3);

  const order = [
    { data: top3[1], pos: 2 },
    { data: top3[0], pos: 1 },
    { data: top3[2], pos: 3 },
  ];

  const stage = document.getElementById('podium-stage');
  stage.innerHTML = order.map(({ data, pos }) => {
    if (!data) return '';
    const initial = data.nickname.charAt(0).toUpperCase();
    return `
      <div class="podium-slot pos-${pos}">
        <div class="podium-avatar">${initial}</div>
        <div class="podium-name">${escHtml(data.nickname)}</div>
        <div class="podium-score">${data.score.toLocaleString()} pts</div>
        <div class="podium-block">${medals[pos-1]}</div>
      </div>
    `;
  }).join('');

  const rest = document.getElementById('podium-rest');
  rest.innerHTML = board.slice(3, 10).map(e => `
    <div class="podium-rest-entry">
      <div class="podium-rest-rank">#${e.rank}</div>
      <div class="podium-rest-name">${escHtml(e.nickname)}</div>
      <div class="podium-rest-score">${e.score.toLocaleString()} pts</div>
    </div>
  `).join('');

  launchConfetti();
}

// ─── Cheat Alerts ─────────────────────────────────────────────────────────────
function updateCheatAlerts(state) {
  const bar = document.getElementById('cheat-alerts-bar');
  if (!bar) return;
  const alerts = state.tabAlerts || [];
  if (alerts.length === 0) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';
  bar.innerHTML = `<span class="cheat-alerts-title">⚠ Tab switches:</span>` +
    alerts.map(a => `<span class="cheat-badge">${escHtml(a.nickname)} ×${a.count}</span>`).join('');
}

// ─── Timer ────────────────────────────────────────────────────────────────────
const CIRCUMFERENCE = 2 * Math.PI * 45;

function startTimer(questionStartTime, timeLimit) {
  stopTimer();
  timerData = { questionStartTime, timeLimit };

  function tick() {
    const elapsed   = Date.now() - timerData.questionStartTime;
    const remaining = Math.max(0, timerData.timeLimit * 1000 - elapsed);
    const secs      = Math.ceil(remaining / 1000);
    const fraction  = remaining / (timerData.timeLimit * 1000);
    const isUrgent  = secs <= 5;

    document.getElementById('timer-num').textContent = secs;
    document.getElementById('timer-arc').style.strokeDashoffset = CIRCUMFERENCE * (1 - fraction);
    document.getElementById('timer-arc').style.stroke = isUrgent ? '#ef4444' : '#0070E0';
    document.getElementById('timer-wrap').classList.toggle('urgent', isUrgent);

    if (remaining > 0) timerRAF = requestAnimationFrame(tick);
  }
  timerRAF = requestAnimationFrame(tick);
}

function stopTimer() {
  if (timerRAF) { cancelAnimationFrame(timerRAF); timerRAF = null; }
}

// ─── Answered Bar ─────────────────────────────────────────────────────────────
function updateAnsweredBar(state) {
  const pct = state.playerCount > 0
    ? Math.round((state.answeredCount / state.playerCount) * 100) : 0;
  document.getElementById('answered-fill').style.width = pct + '%';
  document.getElementById('answered-count').textContent = `${state.answeredCount} / ${state.playerCount}`;
}

socket.on('state', (state) => {
  if (state.phase === 'question') updateAnsweredBar(state);
});

// ─── Confetti ─────────────────────────────────────────────────────────────────
function launchConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  const ctx    = canvas.getContext('2d');
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#003087','#0070E0','#f59e0b','#22c55e','#ec4899','#a855f7','#00b4d8'];
  const pieces = Array.from({ length: 150 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height - canvas.height,
    r: Math.random() * 8 + 4,
    d: Math.random() * 150,
    color: colors[Math.floor(Math.random() * colors.length)],
    tilt: Math.random() * 10 - 10,
    tiltAngle: 0,
    tiltAngleIncrement: Math.random() * 0.07 + 0.05,
  }));

  let angle = 0, frame = 0, raf;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    angle += 0.01;
    for (const p of pieces) {
      p.tiltAngle += p.tiltAngleIncrement;
      p.y += (Math.cos(angle + p.d) + 3 + p.r / 2) * 0.8;
      p.x += Math.sin(angle);
      p.tilt = Math.sin(p.tiltAngle) * 15;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r / 2, p.tilt, 0, Math.PI * 2);
      ctx.fill();
      if (p.y > canvas.height) { p.y = -10; p.x = Math.random() * canvas.width; }
    }
    frame++;
    if (frame < 300) { raf = requestAnimationFrame(draw); }
    else { ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }
  if (raf) cancelAnimationFrame(raf);
  draw();
}

// ─── Utilities ────────────────────────────────────────────────────────────────
const letters = ['A', 'B', 'C', 'D'];
const medals  = ['🥇', '🥈', '🥉'];

function show(id) { document.getElementById(id).classList.add('active'); }

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
