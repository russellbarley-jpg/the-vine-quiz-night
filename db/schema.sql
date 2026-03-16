PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  google_id    TEXT    NOT NULL UNIQUE,
  email        TEXT    NOT NULL UNIQUE,
  display_name TEXT    NOT NULL,
  avatar_url   TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS quizzes (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT    NOT NULL,
  description         TEXT,
  author              TEXT,
  owner_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leaderboard_every_n INTEGER NOT NULL DEFAULT 3,
  time_limit_default  INTEGER NOT NULL DEFAULT 30,
  created_at          INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at          INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS questions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id    INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  question   TEXT    NOT NULL,
  option_a   TEXT    NOT NULL,
  option_b   TEXT    NOT NULL,
  option_c   TEXT    NOT NULL,
  option_d   TEXT    NOT NULL,
  correct    TEXT    NOT NULL,
  time_limit INTEGER,
  UNIQUE (quiz_id, position)
);

CREATE TABLE IF NOT EXISTS game_sessions (
  id          TEXT    PRIMARY KEY,
  quiz_id     INTEGER NOT NULL REFERENCES quizzes(id),
  created_by  INTEGER NOT NULL REFERENCES users(id),
  join_url    TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'waiting',
  started_at  INTEGER,
  finished_at INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_questions_quiz  ON questions(quiz_id, position);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON game_sessions(status);
