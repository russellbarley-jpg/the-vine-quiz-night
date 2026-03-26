'use strict';

const sessionStore  = require('./sessionStore');
const gameEngine    = require('./gameEngine');
const { containsBadWord } = require('../badwords');

// Re-hydrate a session from DB into memory when the server has restarted
function rehydrateFromDB(sessionId) {
  const db = require('../db/database');
  const row = db.prepare(
    "SELECT gs.id, gs.status, q.name AS quiz_name, q.leaderboard_every_n, q.time_limit_default " +
    "FROM game_sessions gs JOIN quizzes q ON q.id = gs.quiz_id " +
    "WHERE gs.id = ?"
  ).get(sessionId);
  if (!row || row.status === 'finished') return null;

  const questions = db.prepare(
    'SELECT * FROM questions WHERE quiz_id = (' +
    'SELECT quiz_id FROM game_sessions WHERE id = ?) ORDER BY position'
  ).all(sessionId);
  if (!questions.length) return null;

  const hydratedQuestions = questions.map(q => ({
    question:  q.question,
    options:   [q.option_a, q.option_b, q.option_c, q.option_d],
    correct:   (() => { const c = JSON.parse(q.correct); return Array.isArray(c) && c.length === 1 ? c[0] : c; })(),
    timeLimit: q.time_limit,
  }));

  sessionStore.create(sessionId, {
    quizName:          row.quiz_name,
    questions:         hydratedQuestions,
    leaderboardEveryN: row.leaderboard_every_n,
    timeLimitDefault:  row.time_limit_default,
  });
  console.log(`[${sessionId.slice(0,8)}] Re-hydrated from DB after server restart`);
  return sessionStore.get(sessionId);
}

module.exports = function (io) {
  io.on('connection', (socket) => {

    // ── Host identifies itself ─────────────────────────────────────────────────
    socket.on('host_identify', ({ sessionId }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId) || rehydrateFromDB(sessionId);
      if (!session) return socket.emit('session_error', { message: 'Session not found.' });
      socket.join(`host:${sessionId}`);
      socket.emit('state', gameEngine.buildHostPayload(session));
    });

    // ── Player joins ──────────────────────────────────────────────────────────
    socket.on('join', ({ sessionId, nickname }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session) return socket.emit('join_error', { message: 'Game session not found.' });
      if (session.status === 'finished') return socket.emit('join_error', { message: 'This session has ended.' });

      const name = String(nickname || '').trim().slice(0, 20);
      if (!name || name.length < 2) {
        return socket.emit('join_error', { message: 'Nickname must be 2–20 characters.' });
      }
      if (containsBadWord(name)) {
        return socket.emit('join_error', { message: 'Please choose a different nickname.' });
      }

      const key = name.toLowerCase();

      // Reconnect: same nickname, new socket
      if (session.byNickname.has(key)) {
        const oldId   = session.byNickname.get(key);
        const existing = session.players.get(oldId);
        if (existing) {
          session.players.delete(oldId);
          session.players.set(socket.id, existing);
          session.byNickname.set(key, socket.id);
          if (session.roundAnswers.has(oldId)) {
            session.roundAnswers.set(socket.id, session.roundAnswers.get(oldId));
            session.roundAnswers.delete(oldId);
          }
          socket.join(`players:${sessionId}`);
          socket.emit('join_ok', { nickname: name });
          socket.emit('state', gameEngine.buildPlayerPayload(session, socket.id));
          io.to(`host:${sessionId}`).emit('state', gameEngine.buildHostPayload(session));
          return;
        }
      }

      // New player — only during lobby
      if (session.phase !== 'lobby') {
        return socket.emit('join_error', { message: 'The game is already in progress.' });
      }
      if (session.byNickname.has(key)) {
        return socket.emit('join_error', { message: 'That nickname is already taken.' });
      }

      session.players.set(socket.id, { nickname: name, score: 0 });
      session.byNickname.set(key, socket.id);
      socket.join(`players:${sessionId}`);
      socket.emit('join_ok', { nickname: name });
      socket.emit('state', gameEngine.buildPlayerPayload(session, socket.id));
      io.to(`host:${sessionId}`).emit('state', gameEngine.buildHostPayload(session));
      console.log(`[${sessionId.slice(0,8)}] "${name}" joined — ${session.players.size} players`);
    });

    // ── Player submits answer ─────────────────────────────────────────────────
    socket.on('answer', ({ sessionId, answers }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session || session.phase !== 'question') return;
      if (session.roundAnswers.has(socket.id)) return;
      if (!session.players.has(socket.id)) return;
      if (!Array.isArray(answers) || answers.length === 0) return;
      if (answers.some(i => typeof i !== 'number' || i < 0 || i > 3)) return;

      const q         = session.questions[session.questionIndex];
      const timeMs    = Date.now() - session.questionStartTime;
      const timeLimMs = (q.timeLimit || session.timeLimitDefault) * 1000;

      // Un-shuffle: convert display indices back to original option indices
      const shuffle        = session.playerShuffles.get(socket.id) || [0, 1, 2, 3];
      const answersDisplay = answers; // keep display indices for reveal
      const answersOriginal = answers.map(i => shuffle[i]);

      const correct   = gameEngine.isAnswerCorrect(answersOriginal, q.correct);
      const points    = correct ? gameEngine.calcPoints(timeMs, timeLimMs) : 0;

      session.roundAnswers.set(socket.id, { answers: answersOriginal, answersDisplay, timeMs, points, correct });
      if (correct) session.players.get(socket.id).score += points;

      socket.emit('answer_ack', { hasAnswered: true });
      io.to(`host:${sessionId}`).emit('state', gameEngine.buildHostPayload(session));

      // End early if all answered
      if (session.roundAnswers.size >= session.players.size) {
        clearTimeout(session.questionTimer);
        setTimeout(() => gameEngine.endQuestion(io, sessionId), 800);
      }
    });

    // ── Tab-switch cheat detection ────────────────────────────────────────────
    socket.on('tab_hidden', ({ sessionId }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session || session.phase !== 'question') return;
      if (!session.players.has(socket.id)) return;
      const prev = session.tabSwitches.get(socket.id) || 0;
      session.tabSwitches.set(socket.id, prev + 1);
      io.to(`host:${sessionId}`).emit('state', gameEngine.buildHostPayload(session));
    });

    // ── Host controls ─────────────────────────────────────────────────────────
    socket.on('host_start', ({ sessionId }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session || session.phase !== 'lobby') return;

      const db = require('../db/database');
      db.prepare('UPDATE game_sessions SET status=?, started_at=unixepoch() WHERE id=?')
        .run('active', sessionId);

      gameEngine.startQuestion(io, sessionId, 0);
    });

    socket.on('host_end_question', ({ sessionId }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session || session.phase !== 'question') return;
      clearTimeout(session.questionTimer);
      gameEngine.endQuestion(io, sessionId);
    });

    socket.on('host_next', ({ sessionId }) => {
      if (!sessionId) return;
      const session = sessionStore.get(sessionId);
      if (!session) return;
      if (session.phase === 'reveal') {
        clearTimeout(session.revealTimer);
        session.revealTimer = null;
        gameEngine.advanceFromReveal(io, sessionId);
      } else if (session.phase === 'leaderboard') {
        clearTimeout(session.leaderboardTimer);
        session.leaderboardTimer = null;
        gameEngine.startQuestion(io, sessionId);
      }
    });

    socket.on('host_reset', ({ sessionId }) => {
      if (!sessionId) return;
      gameEngine.resetSession(io, sessionId);
    });

    socket.on('disconnect', () => {
      // Keep player in maps for reconnect; refresh host count for any session they were in
      for (const [sessionId, session] of sessionStore.all()) {
        if (session.players.has(socket.id)) {
          io.to(`host:${sessionId}`).emit('state', gameEngine.buildHostPayload(session));
          break;
        }
      }
    });
  });
};
