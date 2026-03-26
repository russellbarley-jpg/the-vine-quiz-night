'use strict';

const letters = ['A','B','C','D'];
let currentSessionUrl = '';
let currentSessionId  = '';
let currentRole       = 'user';

// ── Auth / User ───────────────────────────────────────────────────────────────
function loadUser() {
  fetch('/auth/me')
    .then(r => r.json())
    .then(user => {
      if (!user) return;
      currentRole = user.role || 'user';
      const adminBtn = document.getElementById('admin-btn');
      if (adminBtn) {
        if (currentRole === 'admin') {
          adminBtn.textContent = '🔓 Exit Admin';
          adminBtn.onclick = adminLogout;
          adminBtn.className = 'btn btn-danger btn-sm';
        } else {
          adminBtn.textContent = '🔒 Admin';
          adminBtn.onclick = showAdminModal;
          adminBtn.className = 'btn btn-secondary btn-sm';
        }
      }
      const newQuizBtn = document.getElementById('btn-new-quiz');
      if (newQuizBtn) newQuizBtn.style.display = currentRole === 'admin' ? '' : 'none';
      if (typeof loadQuizzes   === 'function') loadQuizzes();
      if (typeof loadSessions  === 'function') loadSessions();
      const path = window.location.pathname;
      if (path.startsWith('/admin/quizzes/') && path !== '/admin/quizzes/create') {
        const quizId = path.split('/').pop();
        loadQuizDetail(quizId);
      }
    });
}

// ── Admin modal ───────────────────────────────────────────────────────────────
function showAdminModal() {
  const overlay = document.createElement('div');
  overlay.id = 'admin-modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:200;display:flex;align-items:center;justify-content:center;';
  const box = document.createElement('div');
  box.style.cssText = 'background:white;padding:32px;border-radius:16px;max-width:360px;width:90%;text-align:center;';
  box.innerHTML = '<h2 style="margin-bottom:16px;color:#003087;">Admin Login</h2>';
  const input = document.createElement('input');
  input.type = 'password';
  input.id = 'admin-pw-input';
  input.placeholder = 'Admin password';
  input.style.cssText = 'width:100%;padding:12px;border:1px solid #ddd;border-radius:8px;font-size:1rem;margin-bottom:12px;box-sizing:border-box;';
  const errEl = document.createElement('div');
  errEl.id = 'admin-pw-error';
  errEl.style.cssText = 'color:#dc2626;font-size:0.85rem;margin-bottom:12px;min-height:1.2em;';
  const btns = document.createElement('div');
  btns.style.cssText = 'display:flex;gap:12px;';
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.style.cssText = 'flex:1;padding:10px;border:1px solid #ddd;border-radius:8px;cursor:pointer;background:white;';
  cancelBtn.onclick = closeAdminModal;
  const loginBtn = document.createElement('button');
  loginBtn.textContent = 'Login';
  loginBtn.style.cssText = 'flex:1;padding:10px;background:#0070E0;color:white;border:none;border-radius:8px;cursor:pointer;font-weight:700;';
  loginBtn.onclick = submitAdminLogin;
  btns.appendChild(cancelBtn);
  btns.appendChild(loginBtn);
  box.appendChild(input);
  box.appendChild(errEl);
  box.appendChild(btns);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  input.focus();
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submitAdminLogin(); });
}

function closeAdminModal() {
  const el = document.getElementById('admin-modal-overlay');
  if (el) el.remove();
}

function submitAdminLogin() {
  const pw = document.getElementById('admin-pw-input').value;
  fetch('/auth/admin-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw }),
  })
    .then(r => r.json())
    .then(data => {
      if (data.error) {
        document.getElementById('admin-pw-error').textContent = data.error;
        return;
      }
      window.location.reload();
    });
}

function adminLogout() {
  fetch('/auth/admin-logout', { method: 'POST' }).then(() => window.location.reload());
}

// ── Dashboard — Quizzes ───────────────────────────────────────────────────────
function loadQuizzes() {
  fetch('/api/admin/quizzes')
    .then(r => r.json())
    .then(quizzes => {
      const el = document.getElementById('quiz-list');
      if (!quizzes.length) {
        el.textContent = '';
        const msg = document.createElement('div');
        msg.className = 'admin-empty';
        msg.textContent = 'No quizzes yet. ';
        const link = document.createElement('a');
        link.href = '/admin/quizzes/create';
        link.textContent = 'Create one →';
        msg.appendChild(link);
        el.appendChild(msg);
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
            ${currentRole === 'admin' ? `<button class="btn btn-danger btn-sm" onclick="deleteQuiz(${q.id}, '${escHtml(q.name)}')">Delete</button>` : ''}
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
  fetch(`/api/admin/quizzes/${id}/delete`, { method: 'POST' })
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
            ${currentRole === 'admin' ? `<button class="btn btn-danger btn-sm" onclick="endSession('${s.id}')">End</button>` : ''}
          </div>
        </div>
      `).join('');
    });
}

function endSession(id) {
  if (!confirm('End this session?')) return;
  fetch(`/api/admin/sessions/${id}/delete`, { method: 'POST' })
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

      // Populate settings form (elements may not exist on all pages)
      const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
      setVal('edit-name',   quiz.name);
      setVal('edit-desc',   quiz.description || '');
      setVal('edit-author', quiz.author || '');
      setVal('edit-lb',     quiz.leaderboard_every_n);
      setVal('edit-time',   quiz.time_limit_default);

      const launchBtn = document.getElementById('btn-launch');
      if (launchBtn) launchBtn.disabled = quiz.questions.length === 0;
      const qCount = document.getElementById('q-count');
      if (qCount) qCount.textContent = `(${quiz.questions.length})`;

      renderQuestions(quiz.questions);
    })
    .catch(() => {
      document.getElementById('quiz-title').textContent = 'Error loading quiz.';
    });
}

function renderQuestions(questions) {
  const el = document.getElementById('questions-list');
  if (!questions.length) {
    el.innerHTML = '<div class="admin-empty">No questions yet. Upload a file or add one manually.</div>';
    return;
  }
  el.innerHTML = questions.map(q => {
    const correctArr = Array.isArray(q.correct) ? q.correct : [q.correct];
    const correctLetters = correctArr.map(i => letters[i]).join(', ');
    return `
      <div class="admin-question-card" draggable="true" data-id="${q.id}"
           ondragstart="onDragStart(event)" ondragover="onDragOver(event)"
           ondrop="onDrop(event)" ondragend="onDragEnd(event)">
        <div class="drag-handle">⠿</div>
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
        ${currentRole === 'admin' ? `<button class="btn btn-danger btn-sm" onclick="deleteQuestion(${q.id})" style="align-self:center;flex-shrink:0;">✕</button>` : ''}
      </div>
    `;
  }).join('');
}

// ── Manual question add ────────────────────────────────────────────────────────
function addQuestion(e) {
  e.preventDefault();
  const quizId  = window.location.pathname.split('/').pop();
  const errEl   = document.getElementById('manual-error');
  const btn     = document.getElementById('btn-add-q');
  errEl.textContent = '';

  const question = document.getElementById('manual-question').value.trim();
  const inputs   = document.querySelectorAll('.manual-opt-input');
  const options  = [...inputs].map(i => i.value.trim());
  const correct  = [...document.querySelectorAll('input[name="correct"]:checked')].map(c => Number(c.value));

  if (!correct.length) { errEl.textContent = 'Please tick at least one correct answer.'; return; }

  btn.disabled = true;
  btn.textContent = 'Adding…';

  fetch(`/api/admin/quizzes/${quizId}/questions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3],
      correct,
      time_limit: document.getElementById('manual-time').value || null,
    }),
  })
    .then(r => r.json())
    .then(data => {
      btn.disabled = false;
      btn.textContent = '+ Add Question';
      if (data.error) { errEl.textContent = data.error; return; }
      document.getElementById('manual-form').reset();
      loadQuizDetail(quizId);
    })
    .catch(() => {
      btn.disabled = false;
      btn.textContent = '+ Add Question';
      errEl.textContent = 'Failed to add question.';
    });
}

// ── Delete question ────────────────────────────────────────────────────────────
function deleteQuestion(id) {
  if (!confirm('Delete this question?')) return;
  const quizId = window.location.pathname.split('/').pop();
  fetch(`/api/admin/questions/${id}/delete`, { method: 'POST' })
    .then(() => loadQuizDetail(quizId))
    .catch(() => alert('Failed to delete question.'));
}

// ── Drag & drop reorder ────────────────────────────────────────────────────────
let _dragSrcId = null;

function onDragStart(e) {
  _dragSrcId = e.currentTarget.dataset.id;
  e.currentTarget.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
}

function onDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.admin-question-card').forEach(c => c.classList.remove('drag-over'));
  if (e.currentTarget.dataset.id !== _dragSrcId) e.currentTarget.classList.add('drag-over');
}

function onDrop(e) {
  e.preventDefault();
  const targetId = e.currentTarget.dataset.id;
  if (!targetId || targetId === _dragSrcId) return;

  const container = document.getElementById('questions-list');
  const cards     = [...container.querySelectorAll('.admin-question-card')];
  const srcCard   = cards.find(c => c.dataset.id === _dragSrcId);
  const tgtCard   = cards.find(c => c.dataset.id === targetId);

  const srcIdx = cards.indexOf(srcCard);
  const tgtIdx = cards.indexOf(tgtCard);
  if (srcIdx < tgtIdx) container.insertBefore(srcCard, tgtCard.nextSibling);
  else                 container.insertBefore(srcCard, tgtCard);

  // Update Q numbers in DOM
  [...container.querySelectorAll('.admin-question-card')].forEach((c, i) => {
    c.querySelector('.admin-question-num').textContent = `Q${i + 1}`;
  });

  // Persist new order
  const quizId  = window.location.pathname.split('/').pop();
  const newOrder = [...container.querySelectorAll('.admin-question-card')].map(c => c.dataset.id);
  fetch(`/api/admin/quizzes/${quizId}/reorder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: newOrder }),
  });
}

function onDragEnd(e) {
  document.querySelectorAll('.admin-question-card').forEach(c => c.classList.remove('dragging', 'drag-over'));
}

function saveSettings(e) {
  e.preventDefault();
  const quizId = window.location.pathname.split('/').pop();
  fetch(`/api/admin/quizzes/${quizId}/update`, {
    method: 'POST',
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
      window.open(`/host/${data.sessionId}`, '_blank');
      if (typeof loadSessions === 'function') loadSessions();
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

// ── AI Question Generation ────────────────────────────────────────────────────
function generateQuestions() {
  const quizId  = window.location.pathname.split('/').pop();
  const errEl   = document.getElementById('gen-error');
  const succEl  = document.getElementById('gen-success');
  const btn     = document.getElementById('btn-generate');

  errEl.textContent    = '';
  succEl.style.display = 'none';

  const count      = document.getElementById('gen-count').value;
  const categories = [...document.querySelectorAll('#gen-categories input:checked')].map(c => c.value);
  const difficulty = document.querySelector('input[name="gen-diff"]:checked').value;

  if (categories.length === 0) {
    errEl.textContent = 'Please select at least one category.';
    return;
  }

  btn.disabled    = true;
  btn.textContent = '✨ Generating…';

  fetch(`/api/admin/quizzes/${quizId}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count, categories, difficulty }),
  })
    .then(r => r.json())
    .then(data => {
      btn.disabled    = false;
      btn.textContent = '✨ Generate Questions';
      if (data.error) { errEl.textContent = data.error; return; }
      succEl.style.display = 'block';
      succEl.textContent   = `✓ ${data.count} question${data.count !== 1 ? 's' : ''} added successfully.`;
      loadQuizDetail(quizId);
    })
    .catch(() => {
      btn.disabled    = false;
      btn.textContent = '✨ Generate Questions';
      errEl.textContent = 'Generation failed. Please try again.';
    });
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
