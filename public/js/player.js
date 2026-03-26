'use strict';

// Extract sessionId from URL path: /join/:sessionId
const sessionId = window.location.pathname.split('/').pop();

const socket      = io();
let myNickname    = null;
let myScore       = 0;
let hasAnswered   = false;
let selectedAnswers = [];
let isMultiMode   = false;
let timerRAF      = null;
let timerRunning  = false;
let currentPhase  = 'lobby';
let answerLockTimeout = null;

// ─── Join ─────────────────────────────────────────────────────────────────────
function submitJoin() {
  const input = document.getElementById('nickname-input');
  const name  = input.value.trim();
  if (!name || name.length < 2) {
    showError('Please enter a nickname (2–20 characters).');
    return;
  }
  document.getElementById('btn-join').disabled = true;
  clearError();
  socket.emit('join', { sessionId, nickname: name });
}

document.getElementById('nickname-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitJoin();
});

socket.on('connect', () => {
  const saved = myNickname || localStorage.getItem(`quiz_nickname_${sessionId}`);
  if (saved) socket.emit('join', { sessionId, nickname: saved });
});

socket.on('join_ok', ({ nickname }) => {
  myNickname = nickname;
  localStorage.setItem(`quiz_nickname_${sessionId}`, nickname);
  document.getElementById('waiting-nick').textContent = `Hi, ${nickname}!`;
  document.getElementById('player-header').style.display = 'flex';
});

socket.on('join_error', ({ message }) => {
  showError(message);
  document.getElementById('btn-join').disabled = false;
});

// ─── State Updates ────────────────────────────────────────────────────────────
socket.on('state', (state) => {
  myScore = state.score || 0;
  updateHeaderScore();
  renderState(state);
});

socket.on('reset', () => {
  localStorage.removeItem(`quiz_nickname_${sessionId}`);
  myNickname  = null;
  myScore     = 0;
  hasAnswered = false;
  selectedAnswers = [];
  stopTimer();
  hideAllScreens();
  show('screen-join');
  document.getElementById('nickname-input').value = '';
  document.getElementById('player-header').style.display = 'none';
  clearError();
  document.getElementById('btn-join').disabled = false;
});

socket.on('answer_ack', () => {
  hasAnswered = true;
  document.querySelectorAll('.player-answer-btn').forEach(b => {
    b.classList.add('disabled');
    b.disabled = true;
  });
  const confirmArea = document.getElementById('multi-confirm-area');
  if (confirmArea) confirmArea.style.display = 'none';
  document.getElementById('player-answer-status').style.display = 'block';
});

// ─── Main Render ──────────────────────────────────────────────────────────────
function renderState(state) {
  currentPhase = state.phase;
  hideAllScreens();
  switch (state.phase) {
    case 'lobby':       renderLobby(state);       break;
    case 'question':    renderQuestion(state);    break;
    case 'reveal':      renderReveal(state);      break;
    case 'leaderboard': renderLeaderboard(state); break;
    case 'podium':      renderPodium(state);      break;
  }
}

function renderLobby(state) {
  stopTimer();
  if (!myNickname) {
    show('screen-join');
  } else {
    show('screen-waiting');
    document.getElementById('waiting-count').textContent = state.playerCount;
  }
}

function renderQuestion(state) {
  show('screen-question');
  hasAnswered     = state.hasAnswered || false;
  selectedAnswers = [];
  const q         = state.question;
  isMultiMode     = q.isMulti || false;

  document.getElementById('player-q-num').textContent = `Q ${state.questionIndex + 1} of ${state.questionCount}`;
  document.getElementById('player-q-text').textContent = q.text;

  const existingBanner = document.getElementById('multi-banner');
  if (existingBanner) existingBanner.remove();
  if (isMultiMode && !hasAnswered) {
    const banner = document.createElement('div');
    banner.id = 'multi-banner';
    banner.style.cssText = 'background:#f59e0b;color:#1a0f00;padding:10px 14px;border-radius:10px;font-weight:800;font-size:0.95rem;text-align:center;letter-spacing:0.02em;';
    banner.textContent = '☑ Select ALL correct answers, then tap Confirm';
    document.getElementById('player-q-text').insertAdjacentElement('afterend', banner);
  }

  const grid = document.getElementById('player-answers');
  grid.innerHTML = '';
  q.options.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className = `player-answer-btn opt-${letters[i].toLowerCase()}${hasAnswered ? ' disabled' : ''}`;
    btn.id = `answer-btn-${i}`;
    if (hasAnswered) btn.disabled = true;
    btn.addEventListener('click', () => isMultiMode ? toggleAnswer(i) : submitAnswer(i));
    const letterDiv = document.createElement('div');
    letterDiv.className = 'player-answer-letter';
    letterDiv.textContent = letters[i];
    btn.appendChild(letterDiv);
    btn.appendChild(document.createTextNode(opt));
    grid.appendChild(btn);
  });

  const existingConfirm = document.getElementById('multi-confirm-area');
  if (existingConfirm) existingConfirm.remove();
  if (isMultiMode && !hasAnswered) {
    const confirmArea = document.createElement('div');
    confirmArea.id = 'multi-confirm-area';
    confirmArea.style.cssText = 'margin-top:4px;';
    confirmArea.innerHTML = `
      <div style="text-align:center;font-size:0.8rem;color:#5a6a85;margin-bottom:8px;">
        Select all correct answers, then confirm
      </div>
      <button class="btn btn-primary btn-full" id="btn-confirm-answer" onclick="submitMultiAnswer()" disabled>
        Confirm Answer
      </button>
    `;
    grid.insertAdjacentElement('afterend', confirmArea);
  }

  document.getElementById('player-answer-status').style.display = hasAnswered ? 'block' : 'none';
  startTimer(state.questionStartTime, q.timeLimit);
  if (!hasAnswered) lockAnswers(3);
}

function submitAnswer(index) {
  if (hasAnswered) return;
  hasAnswered = true;
  document.querySelectorAll('.player-answer-btn').forEach((b, i) => {
    b.classList.add('disabled');
    b.disabled = true;
    if (i === index) b.classList.add('selected');
  });
  document.getElementById('player-answer-status').style.display = 'block';
  socket.emit('answer', { sessionId, answers: [index] });
}

function toggleAnswer(index) {
  if (hasAnswered) return;
  const btn = document.getElementById(`answer-btn-${index}`);
  const pos = selectedAnswers.indexOf(index);
  if (pos === -1) {
    selectedAnswers.push(index);
    btn.style.outline       = '4px solid rgba(255,255,255,0.9)';
    btn.style.outlineOffset = '-4px';
    btn.style.filter        = 'brightness(1.15)';
  } else {
    selectedAnswers.splice(pos, 1);
    btn.style.outline = '';
    btn.style.filter  = '';
  }
  const confirmBtn = document.getElementById('btn-confirm-answer');
  if (confirmBtn) confirmBtn.disabled = selectedAnswers.length === 0;
}

function submitMultiAnswer() {
  if (hasAnswered || selectedAnswers.length === 0) return;
  hasAnswered = true;
  document.querySelectorAll('.player-answer-btn').forEach(b => { b.classList.add('disabled'); b.disabled = true; });
  const confirmArea = document.getElementById('multi-confirm-area');
  if (confirmArea) confirmArea.style.display = 'none';
  document.getElementById('player-answer-status').style.display = 'block';
  socket.emit('answer', { sessionId, answers: [...selectedAnswers] });
}

function renderReveal(state) {
  show('screen-reveal');
  stopTimer();
  const result = state.answerResult;
  const icon   = document.getElementById('reveal-icon');
  const title  = document.getElementById('reveal-title');
  const pts    = document.getElementById('reveal-points');
  const label  = document.getElementById('reveal-pts-label');
  const total  = document.getElementById('reveal-total');
  const hint   = document.getElementById('reveal-next-hint');
  const info   = document.getElementById('reveal-correct-info');

  if (result) {
    if (result.correct) {
      icon.textContent  = '✓'; icon.className    = 'reveal-icon correct';
      title.textContent = 'Correct!'; title.className   = 'reveal-title correct';
      pts.textContent   = `+${result.points.toLocaleString()}`;
      label.textContent = 'points earned this round';
    } else {
      icon.textContent  = '✗'; icon.className    = 'reveal-icon wrong';
      title.textContent = 'Wrong answer'; title.className   = 'reveal-title wrong';
      pts.textContent   = '+0'; label.textContent = 'no points this round';
    }
    total.innerHTML = `Total score: <strong>${myScore.toLocaleString()} pts</strong>`;
    if (info) {
      const correct = result.correctAnswer;
      info.textContent = Array.isArray(correct)
        ? `Correct: ${correct.map(i => letters[i]).join(', ')}`
        : `Correct answer: ${letters[correct]}`;
    }
  } else {
    icon.textContent  = '⏱'; icon.className    = 'reveal-icon wrong';
    title.textContent = 'Time\'s up!'; title.className   = 'reveal-title wrong';
    pts.textContent   = '+0'; label.textContent = 'no points this round';
    total.innerHTML   = `Total score: <strong>${myScore.toLocaleString()} pts</strong>`;
    if (info) info.textContent = '';
  }

  hint.textContent = (state.questionIndex + 1 >= state.questionCount)
    ? 'Preparing final results…' : 'Get ready for the next question…';
}

function renderLeaderboard(state) {
  show('screen-leaderboard');
  stopTimer();
  const list = document.getElementById('player-lb-list');
  const top  = (state.leaderboard || []).slice(0, 5);
  list.innerHTML = top.map((e) => `
    <div class="player-lb-entry">
      <div class="player-lb-rank ${e.rank <= 3 ? 'r'+e.rank : ''}">${e.rank <= 3 ? medals[e.rank-1] : e.rank}</div>
      <div class="player-lb-name">${escHtml(e.nickname)}</div>
      <div class="player-lb-score">${e.score.toLocaleString()}</div>
    </div>
  `).join('');
  document.getElementById('player-my-rank-num').textContent = state.rank ? `#${state.rank}` : '#–';
  const nextQ = state.questionIndex + 2;
  document.getElementById('lb-next-hint').textContent = nextQ <= state.questionCount
    ? `Next: Question ${nextQ} of ${state.questionCount}` : 'Get ready for the final results!';
}

function renderPodium(state) {
  show('screen-podium');
  stopTimer();
  const list = document.getElementById('player-podium-list');
  const top  = (state.leaderboard || []).slice(0, 3);
  list.innerHTML = top.map((e) => `
    <div class="player-lb-entry">
      <div class="player-lb-rank ${e.rank <= 3 ? 'r'+e.rank : ''}">${medals[e.rank-1]}</div>
      <div class="player-lb-name">${escHtml(e.nickname)}</div>
      <div class="player-lb-score">${e.score.toLocaleString()}</div>
    </div>
  `).join('');
  document.getElementById('player-final-rank-num').textContent = state.rank ? `#${state.rank}` : '–';
  document.getElementById('player-final-score').textContent = `${myScore.toLocaleString()} pts`;
}

// ─── Timer ────────────────────────────────────────────────────────────────────
function startTimer(questionStartTime, timeLimit) {
  stopTimer();
  timerRunning = true;
  function tick() {
    if (!timerRunning) return;
    const elapsed   = Date.now() - questionStartTime;
    const remaining = Math.max(0, timeLimit * 1000 - elapsed);
    const secs      = Math.ceil(remaining / 1000);
    const fraction  = remaining / (timeLimit * 1000);
    const isUrgent  = secs <= 5;
    const numEl = document.getElementById('player-timer-num');
    const barEl = document.getElementById('player-timer-bar');
    if (numEl) { numEl.textContent = secs; numEl.className = 'player-timer-num' + (isUrgent ? ' urgent' : ''); }
    if (barEl) { barEl.style.width = (fraction * 100) + '%'; barEl.className = 'player-timer-bar' + (isUrgent ? ' urgent' : ''); }
    if (remaining > 0) timerRAF = requestAnimationFrame(tick);
  }
  timerRAF = requestAnimationFrame(tick);
}

function stopTimer() {
  timerRunning = false;
  if (timerRAF) { cancelAnimationFrame(timerRAF); timerRAF = null; }
}

// ─── Utilities ────────────────────────────────────────────────────────────────
const letters = ['A', 'B', 'C', 'D'];
const medals  = ['🥇', '🥈', '🥉'];

function updateHeaderScore() {
  const el = document.getElementById('header-score');
  if (el) el.textContent = `${myScore.toLocaleString()} pts`;
}

function hideAllScreens() {
  document.querySelectorAll('.player-screen').forEach(s => s.classList.remove('active'));
}

function show(id) { const el = document.getElementById(id); if (el) el.classList.add('active'); }
function showError(msg) { const el = document.getElementById('join-error'); if (el) el.textContent = msg; }
function clearError() { const el = document.getElementById('join-error'); if (el) el.textContent = ''; }

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Answer Lock ──────────────────────────────────────────────────────────────
function lockAnswers(seconds) {
  clearTimeout(answerLockTimeout);
  const grid = document.getElementById('player-answers');
  if (!grid) return;

  // Disable all buttons
  grid.querySelectorAll('.player-answer-btn').forEach(b => { b.disabled = true; });

  // Create countdown overlay
  let existing = document.getElementById('answer-lock-overlay');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.id = 'answer-lock-overlay';
  overlay.className = 'answer-lock-overlay';

  let remaining = seconds;
  overlay.textContent = `🔒 Answers unlock in ${remaining}…`;
  grid.parentNode.insertBefore(overlay, grid);

  const tick = setInterval(() => {
    remaining--;
    if (remaining > 0) {
      overlay.textContent = `🔒 Answers unlock in ${remaining}…`;
    } else {
      clearInterval(tick);
      overlay.remove();
      if (!hasAnswered) {
        grid.querySelectorAll('.player-answer-btn').forEach(b => { b.disabled = false; });
      }
    }
  }, 1000);

  answerLockTimeout = setTimeout(() => clearInterval(tick), (seconds + 1) * 1000);
}

// ─── Tab-switch detection ─────────────────────────────────────────────────────
document.addEventListener('visibilitychange', () => {
  if (document.hidden && currentPhase === 'question' && myNickname) {
    socket.emit('tab_hidden', { sessionId });

    // Show warning on the player's screen
    let warning = document.getElementById('tab-warning');
    if (!warning) {
      warning = document.createElement('div');
      warning.id = 'tab-warning';
      warning.className = 'tab-warning';
      warning.textContent = '⚠ Tab switch detected — this has been flagged';
      const qLayout = document.querySelector('.player-question-layout');
      if (qLayout) qLayout.prepend(warning);
    }
    // Auto-dismiss after 6 seconds
    setTimeout(() => { const w = document.getElementById('tab-warning'); if (w) w.remove(); }, 6000);
  }
});
