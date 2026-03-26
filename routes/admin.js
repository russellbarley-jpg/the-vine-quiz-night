'use strict';

const express      = require('express');
const path         = require('path');
const multer       = require('multer');
const { v4: uuidv4 } = require('uuid');
const db           = require('../db/database');
const { ensureAuth, ensureAdmin } = require('../lib/auth');
const { parseCSV }  = require('../lib/csvParser');
const { parseJSON } = require('../lib/jsonParser');
const { generate: generateQR } = require('../lib/qrHelper');
const sessionStore = require('../lib/sessionStore');

const router = express.Router();

const upload = multer({
  dest: path.join(__dirname, '../uploads'),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB
});

// ── Admin HTML pages ──────────────────────────────────────────────────────────
router.get('/admin', ensureAuth, (req, res) => {
  res.redirect('/admin/dashboard');
});

router.get('/admin/dashboard', ensureAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin/dashboard.html'));
});

router.get('/admin/quizzes/create', ensureAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin/quiz-create.html'));
});

router.get('/admin/quizzes/:id', ensureAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin/quiz-detail.html'));
});

// ── Quiz API ──────────────────────────────────────────────────────────────────
router.get('/api/admin/quizzes', ensureAuth, (req, res) => {
  const quizzes = db.prepare(`
    SELECT q.*, COUNT(qs.id) AS question_count
    FROM quizzes q
    LEFT JOIN questions qs ON qs.quiz_id = q.id
    GROUP BY q.id
    ORDER BY q.created_at DESC
  `).all();
  res.json(quizzes);
});

router.post('/api/admin/quizzes', ensureAuth, (req, res) => {
  const { name, description, author, leaderboard_every_n, time_limit_default } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Quiz name is required.' });

  const n = parseInt(leaderboard_every_n, 10) || 3;
  const t = parseInt(time_limit_default, 10)  || 30;

  const result = db.prepare(`
    INSERT INTO quizzes (name, description, author, owner_id, leaderboard_every_n, time_limit_default)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name.trim(), description || null, author || null, req.session.user.id, n, t);

  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

router.get('/api/admin/quizzes/:id', ensureAuth, (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const questions = db.prepare(
    'SELECT * FROM questions WHERE quiz_id=? ORDER BY position'
  ).all(req.params.id);

  // Parse correct JSON back to JS
  const qs = questions.map(q => ({
    ...q,
    options:  [q.option_a, q.option_b, q.option_c, q.option_d],
    correct:  JSON.parse(q.correct),
  }));

  res.json({ ...quiz, questions: qs });
});

router.post('/api/admin/quizzes/:id/update', ensureAuth, (req, res) => {
  const quiz = db.prepare('SELECT id FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const { name, description, author, leaderboard_every_n, time_limit_default } = req.body;
  db.prepare(`
    UPDATE quizzes SET name=?, description=?, author=?, leaderboard_every_n=?, time_limit_default=?, updated_at=unixepoch()
    WHERE id=?
  `).run(
    name || '', description || null, author || null,
    parseInt(leaderboard_every_n, 10) || 3,
    parseInt(time_limit_default, 10)  || 30,
    req.params.id,
  );
  res.json({ ok: true });
});

router.post('/api/admin/quizzes/:id/delete', ensureAdmin, (req, res) => {
  const quiz = db.prepare('SELECT id FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  db.prepare('DELETE FROM game_sessions WHERE quiz_id=?').run(req.params.id);
  db.prepare('DELETE FROM questions WHERE quiz_id=?').run(req.params.id);
  db.prepare('DELETE FROM quizzes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ── Question upload ───────────────────────────────────────────────────────────
router.post('/api/admin/quizzes/:id/upload', ensureAuth, upload.single('file'), (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  if (!req.file)  return res.status(400).json({ error: 'No file uploaded.' });

  const fs   = require('fs');
  const buf  = fs.readFileSync(req.file.path);
  fs.unlinkSync(req.file.path);

  const format = (req.body.format || '').toLowerCase();
  const ext    = path.extname(req.file.originalname).toLowerCase();

  let result;
  if (format === 'json' || ext === '.json') {
    result = parseJSON(buf);
  } else {
    result = parseCSV(buf);
  }

  if (result.error) return res.status(400).json({ error: result.error });

  // Replace all questions for this quiz
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM questions WHERE quiz_id=?').run(quiz.id);
    const stmt = db.prepare(`
      INSERT INTO questions (quiz_id, position, question, option_a, option_b, option_c, option_d, correct, time_limit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    result.questions.forEach((q, i) => {
      const correctJson = JSON.stringify(Array.isArray(q.correct) ? q.correct : [q.correct]);
      stmt.run(quiz.id, i + 1, q.question, q.options[0], q.options[1], q.options[2], q.options[3], correctJson, q.timeLimit);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ ok: true, count: result.questions.length });
});

// ── Sessions API ──────────────────────────────────────────────────────────────
router.post('/api/admin/quizzes/:id/sessions', ensureAuth, async (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const questions = db.prepare('SELECT * FROM questions WHERE quiz_id=? ORDER BY position').all(quiz.id);
  if (!questions.length) return res.status(400).json({ error: 'This quiz has no questions. Upload questions first.' });

  const sessionId = uuidv4();
  const baseUrl   = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3001}`;
  const joinUrl   = `${baseUrl}/join/${sessionId}`;

  db.prepare(`
    INSERT INTO game_sessions (id, quiz_id, created_by, join_url)
    VALUES (?, ?, ?, ?)
  `).run(sessionId, quiz.id, req.session.user.id, joinUrl);

  // Hydrate questions for in-memory store
  const hydratedQuestions = questions.map(q => ({
    question:  q.question,
    options:   [q.option_a, q.option_b, q.option_c, q.option_d],
    correct:   (() => {
      const c = JSON.parse(q.correct);
      return Array.isArray(c) && c.length === 1 ? c[0] : c;
    })(),
    timeLimit: q.time_limit,
  }));

  sessionStore.create(sessionId, {
    quizName:          quiz.name,
    questions:         hydratedQuestions,
    leaderboardEveryN: quiz.leaderboard_every_n,
    timeLimitDefault:  quiz.time_limit_default,
  });

  const qrDataUrl = await generateQR(joinUrl);

  res.status(201).json({ sessionId, joinUrl, qrDataUrl });
});

router.get('/api/admin/sessions', ensureAuth, (req, res) => {
  const sessions = db.prepare(`
    SELECT s.*, q.name AS quiz_name
    FROM game_sessions s
    JOIN quizzes q ON q.id = s.quiz_id
    WHERE s.status != 'finished'
    ORDER BY s.created_at DESC
    LIMIT 50
  `).all();

  const withCounts = sessions.map(s => ({
    ...s,
    playerCount: (sessionStore.get(s.id) || { players: new Map() }).players.size,
  }));
  res.json(withCounts);
});

router.get('/api/admin/sessions/:id', ensureAuth, (req, res) => {
  const session = db.prepare(`
    SELECT s.*, q.name AS quiz_name
    FROM game_sessions s
    JOIN quizzes q ON q.id = s.quiz_id
    WHERE s.id=?
  `).get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });

  const live = sessionStore.get(req.params.id);
  res.json({
    ...session,
    playerCount: live ? live.players.size : 0,
    phase:       live ? live.phase : session.status,
  });
});

router.post('/api/admin/sessions/:id/delete', ensureAdmin, (req, res) => {
  const session = db.prepare('SELECT id FROM game_sessions WHERE id=?')
    .get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Session not found.' });

  // resetSession will be called via socketHandler; here just mark DB + remove from store
  const { resetSession } = require('../lib/gameEngine');
  const io = req.app.get('io');
  resetSession(io, req.params.id);

  res.json({ ok: true });
});

// ── Single question add ───────────────────────────────────────────────────────
router.post('/api/admin/quizzes/:id/questions', ensureAuth, (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const { question, option_a, option_b, option_c, option_d, correct, time_limit } = req.body;
  if (!question || !question.trim()) return res.status(400).json({ error: 'Question text is required.' });
  if (!option_a || !option_b || !option_c || !option_d) return res.status(400).json({ error: 'All four options are required.' });

  const correctArr = Array.isArray(correct) ? correct.map(Number) : [Number(correct)];
  if (!correctArr.length || correctArr.some(isNaN)) return res.status(400).json({ error: 'Select at least one correct answer.' });

  const maxPos = db.prepare('SELECT MAX(position) AS mp FROM questions WHERE quiz_id=?').get(req.params.id);
  const position = (Number(maxPos.mp) || 0) + 1;

  const result = db.prepare(`
    INSERT INTO questions (quiz_id, position, question, option_a, option_b, option_c, option_d, correct, time_limit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(quiz.id, position, question.trim(), option_a, option_b, option_c, option_d,
         JSON.stringify(correctArr), time_limit ? Number(time_limit) : null);

  res.status(201).json({ id: Number(result.lastInsertRowid), position });
});

// ── Single question delete ────────────────────────────────────────────────────
router.post('/api/admin/questions/:id/delete', ensureAuth, (req, res) => {
  const q = db.prepare(`
    SELECT qs.id, qs.quiz_id FROM questions qs
    WHERE qs.id=?
  `).get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Question not found.' });

  db.prepare('DELETE FROM questions WHERE id=?').run(req.params.id);

  // Renumber remaining
  const remaining = db.prepare('SELECT id FROM questions WHERE quiz_id=? ORDER BY position').all(q.quiz_id);
  remaining.forEach((r, i) => db.prepare('UPDATE questions SET position=? WHERE id=?').run(i + 1, r.id));

  res.json({ ok: true });
});

// ── Reorder questions ─────────────────────────────────────────────────────────
router.post('/api/admin/quizzes/:id/reorder', ensureAuth, (req, res) => {
  const quiz = db.prepare('SELECT id FROM quizzes WHERE id=?')
    .get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const { order } = req.body;
  if (!Array.isArray(order)) return res.status(400).json({ error: 'order must be an array.' });

  db.exec('BEGIN');
  try {
    order.forEach((id, i) => {
      db.prepare('UPDATE questions SET position=? WHERE id=? AND quiz_id=?').run(i + 1, id, quiz.id);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ ok: true });
});

// ── AI Question Generation ────────────────────────────────────────────────────
router.post('/api/admin/quizzes/:id/generate', ensureAuth, async (req, res) => {
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id=?').get(req.params.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

  const { count = 10, categories = [], difficulty = 'mixed' } = req.body;
  const n = Math.min(Math.max(parseInt(count, 10) || 10, 1), 30);

  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your-api-key-here') {
    return res.status(400).json({ error: 'ANTHROPIC_API_KEY not configured in .env' });
  }

  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });

  const catList = categories.length > 0 ? categories.join(', ') : 'General Knowledge';
  const diffText = difficulty === 'mixed'
    ? 'a mix of easy, medium, and hard'
    : difficulty;

  const prompt = `Generate exactly ${n} multiple-choice quiz questions for a pub quiz night.

Categories to cover: ${catList}
Difficulty: ${diffText}

Rules:
- Each question must have exactly 4 options (A, B, C, D)
- Exactly one correct answer per question
- Questions should be fun and suitable for a pub quiz audience
- Vary the question styles (some straightforward, some tricky)
- For pub/beer questions: include things like famous beers, pub culture, cocktails, drinking games
- Time limits: easy=20s, medium=15s, hard=10s (use 15s for mixed)

Respond with ONLY a valid JSON array, no other text:
[
  {
    "question": "Question text here?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correct": 0,
    "timeLimit": 15
  }
]

The "correct" field is the zero-based index of the correct option (0=A, 1=B, 2=C, 3=D).`;

  try {
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }],
    });

    const text = message.content[0].text.trim();
    // Strip any markdown code fences if present
    const jsonStr = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const questions = JSON.parse(jsonStr);

    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(500).json({ error: 'AI returned no questions. Please try again.' });
    }

    // Insert questions into DB
    const maxPos = db.prepare('SELECT MAX(position) AS mp FROM questions WHERE quiz_id=?').get(req.params.id);
    let position = (Number(maxPos.mp) || 0) + 1;

    db.exec('BEGIN');
    try {
      const stmt = db.prepare(`
        INSERT INTO questions (quiz_id, position, question, option_a, option_b, option_c, option_d, correct, time_limit)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const q of questions) {
        if (!q.question || !Array.isArray(q.options) || q.options.length !== 4) continue;
        const correctIdx = typeof q.correct === 'number' ? q.correct : 0;
        stmt.run(
          quiz.id, position++,
          q.question,
          q.options[0], q.options[1], q.options[2], q.options[3],
          JSON.stringify([correctIdx]),
          q.timeLimit || 15,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ ok: true, count: questions.length });
  } catch (err) {
    if (err instanceof SyntaxError) {
      return res.status(500).json({ error: 'AI returned invalid JSON. Please try again.' });
    }
    console.error('AI generation error:', err.message);
    res.status(500).json({ error: err.message || 'Generation failed.' });
  }
});

// ── Template downloads ────────────────────────────────────────────────────────
router.get('/template.csv', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/template.csv'));
});

router.get('/template.json', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/template.json'));
});

module.exports = router;
