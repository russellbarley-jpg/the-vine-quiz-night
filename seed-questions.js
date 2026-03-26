'use strict';

const path = require('path');
const db   = require('./db/database');

const QUIZ_NAME = 'The Vine General Knowledge Quiz';

const existing = db.prepare('SELECT id FROM quizzes WHERE name = ?').get(QUIZ_NAME);
if (existing) {
  console.log(`Quiz "${QUIZ_NAME}" already exists (id=${existing.id}). Nothing to do.`);
  process.exit(0);
}

// Ensure shared guest user exists
let owner = db.prepare("SELECT id FROM users WHERE google_id = 'shared_guest'").get();
if (!owner) {
  const r = db.prepare(
    "INSERT INTO users (google_id, email, display_name) VALUES ('shared_guest', 'guest@local', 'Guest')"
  ).run();
  owner = { id: Number(r.lastInsertRowid) };
}

const questions = require('./data/vine-questions.json');

const insertQuiz = db.prepare(`
  INSERT INTO quizzes (name, description, author, owner_id, leaderboard_every_n, time_limit_default)
  VALUES (?, ?, ?, ?, ?, ?)
`);

const insertQuestion = db.prepare(`
  INSERT INTO questions (quiz_id, position, question, option_a, option_b, option_c, option_d, correct, time_limit)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

db.exec('BEGIN');
let quizId;
try {
  const result = insertQuiz.run(
    QUIZ_NAME,
    '40 questions — general knowledge plus pub classics. Perfect for a Tuesday night!',
    'The Vine, Great Bardfield',
    owner.id,
    5,   // show leaderboard every 5 questions
    25   // default 25s per question
  );
  quizId = Number(result.lastInsertRowid);

  questions.forEach((q, i) => {
    const correctStr = JSON.stringify(q.correct);
    insertQuestion.run(
      quizId,
      i + 1,
      q.question,
      q.options[0],
      q.options[1],
      q.options[2],
      q.options[3],
      correctStr,
      q.timeLimit || null
    );
  });
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}
console.log(`Created quiz "${QUIZ_NAME}" with id=${quizId} and ${questions.length} questions.`);
console.log(`Start the server and visit http://localhost:3002/admin/dashboard to launch it.`);
