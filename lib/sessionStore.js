'use strict';

// In-memory store of all active game sessions.
// Each entry mirrors the game state shape from the original conference-quiz app,
// but scoped to a sessionId so multiple sessions can run simultaneously.
const sessions = new Map();

function create(sessionId, { quizName, questions, leaderboardEveryN, timeLimitDefault }) {
  sessions.set(sessionId, {
    phase:             'lobby',
    questionIndex:     -1,
    questionStartTime: 0,
    players:           new Map(), // socketId → { nickname, score }
    byNickname:        new Map(), // lowercase nickname → socketId
    roundAnswers:      new Map(), // socketId → { answers, timeMs, points, correct }
    playerShuffles:    new Map(), // socketId → number[4] shuffle for current question
    tabSwitches:       new Map(), // socketId → number (count of tab switches during questions)
    questionTimer:     null,
    revealTimer:       null,
    leaderboardTimer:  null,
    quizName:          quizName || '',
    questions,         // array loaded from DB at session creation
    leaderboardEveryN: leaderboardEveryN || 3,
    timeLimitDefault:  timeLimitDefault  || 30,
  });
}

function get(sessionId) {
  return sessions.get(sessionId) || null;
}

function remove(sessionId) {
  const s = sessions.get(sessionId);
  if (s) {
    clearTimeout(s.questionTimer);
    clearTimeout(s.revealTimer);
    clearTimeout(s.leaderboardTimer);
  }
  sessions.delete(sessionId);
}

function all() {
  return sessions;
}

module.exports = { create, get, remove, all };
