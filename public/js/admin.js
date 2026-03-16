'use strict';

const letters = ['A','B','C','D'];
let currentSessionUrl = '';
let currentSessionId  = '';

// ── Auth / User ───────────────────────────────────────────────────────────────
function loadUser() {
  fetch('/auth/me')
    .then(r => r.ok ? r.json() : null)
    .then(user => {
      if (!user) return;
      const name = document.getElementById('nav-name');
      const avatar = document.getElementById('nav-avatar');
      if (name)   name.textContent   = user.display_name;
      if (avatar) avatar.textContent = user.display_name.charAt(0).toUpperCase();
    });
}

// ── Dashboard — Quizzes ───────────────────────────────────────────────────────
function loadQuizzes() {
  fetch('/api/admin/quizzes')
    .then(r => r.json())
    .then(quizzes => {
      const el = document.getElementById('quiz-list');
      if (!quizzes.length) {
        el.innerHTML = '<div class="admin-empty">No quizzes yet. <a href="/admin/quizzes/create">Create one →</a></div>';
        return;
      }
      el.innerHTML = quizzes.map(q => `
        <div class="admin-quiz-card">
          <div class="admin-quiz-info">
            <div class="admin-quiz-name">${escHtml(q.name)}</div>
            <div class="admin-quiz-meta">${q.question_count} question${q.question_count !== 1 ? 's' : ''} · Leaderboard every ${q.leaderboard_every_n}Q${q.author ? ` · by ${escHtml(q.author)}` : ''}</div>
          </div>
          <div class="admin-quiz-actions">
            ${q.question_count > 0 ? `<button class="btn btn-primary btn-sm" onclick="launchSessionFromDashboard(${q.id})">🚀 Launch</button>` : ''}
            <a href="/admin/quizzes/${q.id}" class="btn btn-secondary btn-sm">Manage</a>
            <button class="btn btn-danger btn-sm" onclick="deleteQuiz(${q.id}, '${escHtml(q.name)}')">Delete</button>
          </div>
        </div>
      `).join('');
    })
    .catch(() => {
      document.getElementById('quiz-list').innerHTML = '<div class="admin-error">Failed to load quizzes.</div>';
    });
}

function deleteQuiz(id, name) {
  if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
  fetch(`/api/admin/quizzes/${id}`, { method: 'DELETE' })
    .then(r => r.json())
    .then(() => loadQuizzes())
    .catch(() => alert('Failed to delete quiz.'));
}

// ── Dashboard — Sessions ──────────────────────────────────────────────────────
function loadSessions() {
  fetch('/api/admin/sessions')
    .then(r => r.json())
    .then(sessions => {
      const el = document.getElementById('session-list');
      if (!sessions.length) {
        el.innerHTML = '<div class="admin-empty">No active sessions.</div>';
        return;
      }
      el.innerHTML = sessions.map(s => `
        <div class="admin-session-card">
          <div>
            <div class="admin-quiz-name">${escHtml(s.quiz_name)}</div>
            <div class="admin-quiz-meta">${s.playerCount} players · ${s.status}</div>
          </div>
          <div class="admin-quiz-actions">
            <a href="/host/${s.id}" target="_blank" class="btn btn-primary btn-sm">Host Screen</a>
            <button class="btn btn-danger btn-sm" onclick="endSession('${s.id}')">End</button>
          </div>
        </div>
      `).join('');
    });
}

function endSession(id) {
  if (!confirm('End this session?')) return;
  fetch(`/api/admin/sessions/${id}`, { method: 'DELETE' })
    .then(() => loadSessions())
    .catch(() => alert('Failed to end session.'));
}

// ── Create Quiz ───────────────────────────────────────────────────────────────
function createQuiz(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-create');
  btn.disabled = true;

  const body = {
    name:               document.getElementById('quiz-name').value.trim(),
    description:        document.getElementById('quiz-desc').value.trim(),
    author:             document.getElementById('quiz-author').value.trim(),
    leaderboard_every_n: document.getElementById('lb-every').value,
    time_limit_default:  document.getElementById('time-default').value,
  };

  fetch('/api/admin/quizzes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then(r => r.json())
    .then(data => {
      if (data.error) {
        document.getElementById('create-error').textContent = data.error;
        btn.disabled = false;
        return;
      }
      window.location.href = `/admin/quizzes/${data.id}`;
    })
    .catch(() => {
      document.getElementById('create-error').textContent = 'Failed to create quiz.';
      btn.disabled = false;
    });
}

// ── Quiz Detail ───────────────────────────────────────────────────────────────
function loadQuizDetail(quizId) {
  fetch(`/api/admin/quizzes/${quizId}`)
    .then(r => r.json())
    .then(quiz => {
      document.getElementById('quiz-title').textContent = quiz.name;
      document.getElementById('quiz-meta').textContent =
        `${quiz.questions.length} question${quiz.questions.length !== 1 ? 's' : ''} · Leaderboard every ${quiz.leaderboard_every_n}Q · ${quiz.time_limit_default}s default`;

      // Populate settings form
      document.getElementById('edit-name').value   = quiz.name;
      document.getElementById('edit-desc').value   = quiz.description || '';
      document.getElementById('edit-author').value = quiz.author || '';
      document.getElementById('edit-lb').value     = quiz.leaderboard_every_n;
      document.getElementById('edit-time').value   = quiz.time_limit_default;

      // Enable launch only if there are questions
      document.getElementById('btn-launch').disabled = quiz.questions.length === 0;
      document.getElementById('q-count').textContent = `(${quiz.questions.length})`;

      renderQuestions(quiz.questions);
    })
    .catch(() => {
      document.getElementById('quiz-title').textContent = 'Error loading quiz.';
    });
}

function renderQuestions(questions) {
  const el = document.getElementById('questions-list');
  if (!questions.length) {
    el.innerHTML = '<div class="admin-empty">No questions yet. Upload a CSV or JSON file.</div>';
    return;
  }
  el.innerHTML = questions.map(q => {
    const correctArr = Array.isArray(q.correct) ? q.correct : [q.correct];
    const correctLetters = correctArr.map(i => letters[i]).join(', ');
    return `
      <div class="admin-question-card">
        <div class="admin-question-num">Q${q.position}</div>
        <div class="admin-question-body">
          <div class="admin-question-text">${escHtml(q.question)}</div>
          <div class="admin-question-options">
            ${q.options.map((opt, i) => `
              <span class="admin-option ${correctArr.includes(i) ? 'correct' : ''}">${letters[i]}: ${escHtml(opt)}</span>
            `).join('')}
          </div>
          <div class="admin-question-meta">✓ ${correctLetters}${q.time_limit ? ` · ${q.time_limit}s` : ''}</div>
        </div>
      </div>
    `;
  }).join('');
}

function saveSettings(e) {
  e.preventDefault();
  const quizId = window.location.pathname.split('/').pop();
  fetch(`/api/admin/quizzes/${quizId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name:               document.getElementById('edit-name').value,
      description:        document.getElementById('edit-desc').value,
      author:             document.getElementById('edit-author').value,
      leaderboard_every_n: document.getElementById('edit-lb').value,
      time_limit_default:  document.getElementById('edit-time').value,
    }),
  })
    .then(() => {
      const saved = document.getElementById('settings-saved');
      saved.style.display = 'inline';
      setTimeout(() => { saved.style.display = 'none'; }, 2000);
    });
}

// ── Upload Questions ──────────────────────────────────────────────────────────
function uploadQuestions(e) {
  e.preventDefault();
  const quizId  = window.location.pathname.split('/').pop();
  const file    = document.getElementById('upload-file').files[0];
  const format  = document.querySelector('input[name="format"]:checked').value;
  const errEl   = document.getElementById('upload-error');
  const succEl  = document.getElementById('upload-success');
  const btn     = document.getElementById('btn-upload');

  errEl.textContent    = '';
  succEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Uploading…';

  const fd = new FormData();
  fd.append('file', file);
  fd.append('format', format);

  fetch(`/api/admin/quizzes/${quizId}/upload`, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
      btn.disabled = false;
      btn.textContent = 'Upload Questions';
      if (data.error) {
        errEl.textContent = data.error;
        return;
      }
      succEl.style.display = 'block';
      succEl.textContent   = `✓ ${data.count} question${data.count !== 1 ? 's' : ''} uploaded successfully.`;
      document.getElementById('upload-file').value = '';
      loadQuizDetail(quizId);
    })
    .catch(() => {
      btn.disabled = false;
      btn.textContent = 'Upload Questions';
      errEl.textContent = 'Upload failed. Please try again.';
    });
}

// ── Launch Session ────────────────────────────────────────────────────────────
function launchSessionFromDashboard(quizId) {
  _doLaunch(quizId);
}

function launchSession() {
  const quizId = window.location.pathname.split('/').pop();
  _doLaunch(quizId);
}

function _doLaunch(quizId) {
  fetch(`/api/admin/quizzes/${quizId}/sessions`, { method: 'POST' })
    .then(r => r.json())
    .then(data => {
      if (data.error) { alert(data.error); return; }
      currentSessionUrl = data.joinUrl;
      currentSessionId  = data.sessionId;
      document.getElementById('modal-qr').src  = data.qrDataUrl;
      document.getElementById('modal-url').textContent = data.joinUrl;
      document.getElementById('modal-overlay').style.display = 'flex';
    })
    .catch(() => alert('Failed to create session.'));
}

function copyJoinUrl() {
  navigator.clipboard.writeText(currentSessionUrl)
    .then(() => alert('URL copied!'))
    .catch(() => prompt('Copy this URL:', currentSessionUrl));
}

function openHostScreen() {
  window.open(`/host/${currentSessionId}`, '_blank');
}

function closeModal() {
  document.getElementById('modal-overlay').style.display = 'none';
  if (typeof loadSessions === 'function') loadSessions();
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
