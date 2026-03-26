'use strict';

const sessionStore = require('./sessionStore');
const db           = require('../db/database');

const MAX_POINTS        = 1000;
const MIN_POINTS        = 200;
const REVEAL_DURATION   = 8000;
const LEADERBOARD_DURATION = 15000;

// ── Shuffle ────────────────────────────────────────────────────────────────────
function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Scoring ────────────────────────────────────────────────────────────────────
function calcPoints(timeMs, timeLimitMs) {
  const fraction = Math.max(0, 1 - timeMs / timeLimitMs);
  return Math.round(MIN_POINTS + (MAX_POINTS - MIN_POINTS) * fraction);
}

function isAnswerCorrect(submitted, correct) {
  if (Array.isArray(correct)) {
    if (!Array.isArray(submitted) || submitted.length !== correct.length) return false;
    const s = [...submitted].sort((a, b) => a - b);
    const c = [...correct].sort((a, b) => a - b);
    return JSON.stringify(s) === JSON.stringify(c);
  }
  const first = Array.isArray(submitted) ? submitted[0] : submitted;
  return first === correct;
}

// ── Leaderboard helpers ────────────────────────────────────────────────────────
function getLeaderboard(session, limit = 0) {
  const sorted = [...session.players.values()]
    .sort((a, b) => b.score - a.score)
    .map((p, i) => ({ rank: i + 1, nickname: p.nickname, score: p.score }));
  return limit > 0 ? sorted.slice(0, limit) : sorted;
}

function getPlayerRank(session, socketId) {
  const p = session.players.get(socketId);
  if (!p) return null;
  const board = getLeaderboard(session);
  const idx   = board.findIndex(e => e.nickname === p.nickname);
  return idx === -1 ? null : idx + 1;
}

// ── Payload builders ──────────────────────────────────────────────────────────
function buildHostPayload(session) {
  const q = session.questions[session.questionIndex] || null;

  let answerBreakdown = null;
  let correctCount    = 0;
  if (session.phase === 'reveal' && q) {
    answerBreakdown = new Array(q.options.length).fill(0);
    for (const ans of session.roundAnswers.values()) {
      const submitted = Array.isArray(ans.answers) ? ans.answers : [ans.answers];
      for (const idx of submitted) {
        if (idx >= 0 && idx < answerBreakdown.length) answerBreakdown[idx]++;
      }
      if (ans.correct) correctCount++;
    }
  }

  const tabAlerts = [];
  for (const [socketId, count] of session.tabSwitches) {
    if (count > 0) {
      const p = session.players.get(socketId);
      if (p) tabAlerts.push({ nickname: p.nickname, count });
    }
  }

  const isMulti = q ? Array.isArray(q.correct) : false;
  return {
    quizName:          session.quizName || '',
    phase:             session.phase,
    questionIndex:     session.questionIndex,
    questionCount:     session.questions.length,
    question:          q ? {
      text:      q.question,
      options:   q.options,
      timeLimit: q.timeLimit || session.timeLimitDefault,
      isMulti,
    } : null,
    questionStartTime: session.questionStartTime,
    playerCount:       session.players.size,
    answeredCount:     session.roundAnswers.size,
    correctAnswer:     session.phase === 'reveal' && q ? q.correct : null,
    answerBreakdown,
    correctCount,
    isMulti,
    leaderboard:       ['leaderboard', 'podium'].includes(session.phase) ? getLeaderboard(session) : null,
    isInterim:         session.phase === 'leaderboard',
    tabAlerts,
  };
}

function buildPlayerPayload(session, socketId) {
  const player   = session.players.get(socketId);
  const q        = session.questions[session.questionIndex] || null;
  const myAnswer = session.roundAnswers.get(socketId);

  const shuffle = session.playerShuffles.get(socketId) || [0, 1, 2, 3];

  // Build shuffled options and the display-space correct answer
  function toDisplayIndex(originalIdx) { return shuffle.indexOf(originalIdx); }

  let answerResult = null;
  if (session.phase === 'reveal' && q && myAnswer) {
    const correctDisplay = Array.isArray(q.correct)
      ? q.correct.map(toDisplayIndex)
      : toDisplayIndex(q.correct);
    answerResult = {
      correct:       myAnswer.correct,
      points:        myAnswer.points,
      answers:       myAnswer.answersDisplay || myAnswer.answers,
      correctAnswer: correctDisplay,
    };
  }

  const shuffledOptions = q ? shuffle.map(i => q.options[i]) : null;

  const showBoard = ['leaderboard', 'podium'].includes(session.phase);
  return {
    phase:             session.phase,
    questionIndex:     session.questionIndex,
    questionCount:     session.questions.length,
    question:          (q && ['question', 'reveal'].includes(session.phase))
                         ? { text: q.question, options: shuffledOptions, timeLimit: q.timeLimit || session.timeLimitDefault, isMulti: Array.isArray(q.correct) }
                         : null,
    questionStartTime: session.questionStartTime,
    hasAnswered:       !!myAnswer,
    answerResult,
    score:             player ? player.score : 0,
    rank:              showBoard ? getPlayerRank(session, socketId) : null,
    leaderboard:       showBoard ? getLeaderboard(session, 5) : null,
    playerCount:       session.players.size,
    isInterim:         session.phase === 'leaderboard',
  };
}

// ── Broadcast ─────────────────────────────────────────────────────────────────
function broadcastAll(io, sessionId) {
  const session = sessionStore.get(sessionId);
  if (!session) return;
  io.to(`host:${sessionId}`).emit('state', buildHostPayload(session));
  for (const [socketId] of session.players) {
    io.to(socketId).emit('state', buildPlayerPayload(session, socketId));
  }
}

// ── Game flow ─────────────────────────────────────────────────────────────────
function startQuestion(io, sessionId, index) {
  const session = sessionStore.get(sessionId);
  if (!session) return;

  if (index !== undefined) {
    session.questionIndex = index;
  } else {
    session.questionIndex++;
  }
  session.phase             = 'question';
  session.questionStartTime = Date.now();
  session.roundAnswers.clear();

  // Generate a unique answer shuffle per player
  session.playerShuffles.clear();
  for (const [socketId] of session.players) {
    session.playerShuffles.set(socketId, shuffleArray([0, 1, 2, 3]));
  }

  const q         = session.questions[session.questionIndex];
  const timeLimit = (q.timeLimit || session.timeLimitDefault) * 1000;

  clearTimeout(session.questionTimer);
  session.questionTimer = setTimeout(() => endQuestion(io, sessionId), timeLimit);

  broadcastAll(io, sessionId);
  console.log(`[${sessionId.slice(0,8)}] Q${session.questionIndex + 1}/${session.questions.length} started`);
}

function endQuestion(io, sessionId) {
  const session = sessionStore.get(sessionId);
  if (!session || session.phase !== 'question') return;
  clearTimeout(session.questionTimer);
  session.questionTimer = null;
  session.phase         = 'reveal';

  broadcastAll(io, sessionId);

  clearTimeout(session.revealTimer);
  session.revealTimer = setTimeout(() => advanceFromReveal(io, sessionId), REVEAL_DURATION);
}

function advanceFromReveal(io, sessionId) {
  const session = sessionStore.get(sessionId);
  if (!session || session.phase !== 'reveal') return;
  clearTimeout(session.revealTimer);
  session.revealTimer = null;

  const questionNumber = session.questionIndex + 1; // 1-indexed
  const isLast         = questionNumber >= session.questions.length;
  const showLeaderboard = questionNumber % session.leaderboardEveryN === 0;

  if (isLast) {
    session.phase = 'podium';
    db.prepare('UPDATE game_sessions SET status=?, finished_at=unixepoch() WHERE id=?')
      .run('finished', sessionId);
    broadcastAll(io, sessionId);
  } else if (showLeaderboard) {
    showLeaderboardPhase(io, sessionId);
  } else {
    startQuestion(io, sessionId);
  }
}

function showLeaderboardPhase(io, sessionId) {
  const session = sessionStore.get(sessionId);
  if (!session) return;
  session.phase = 'leaderboard';
  broadcastAll(io, sessionId);
  clearTimeout(session.leaderboardTimer);
  session.leaderboardTimer = setTimeout(() => {
    const s = sessionStore.get(sessionId);
    if (s && s.phase === 'leaderboard') startQuestion(io, sessionId);
  }, LEADERBOARD_DURATION);
}

function resetSession(io, sessionId) {
  db.prepare("UPDATE game_sessions SET status='finished', finished_at=unixepoch() WHERE id=?")
    .run(sessionId);
  sessionStore.remove(sessionId);
  if (io) io.to(`players:${sessionId}`).emit('reset');
  console.log(`[${sessionId.slice(0,8)}] Session reset`);
}

module.exports = {
  calcPoints,
  isAnswerCorrect,
  buildHostPayload,
  buildPlayerPayload,
  broadcastAll,
  startQuestion,
  endQuestion,
  advanceFromReveal,
  showLeaderboardPhase,
  resetSession,
};
