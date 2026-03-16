'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs   = require('fs');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'quiz-platform.db');
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

const db = new DatabaseSync(dbPath);

// Run schema (all CREATE TABLE IF NOT EXISTS — safe to run every boot)
// node:sqlite doesn't support multiple statements in exec; split by semicolons
const statements = schema
  .split(';')
  .map(s => s.trim())
  .filter(s => s.length > 0 && !s.startsWith('--'));

for (const stmt of statements) {
  db.exec(stmt + ';');
}

// Migrations for columns added after initial release
try { db.exec('ALTER TABLE quizzes ADD COLUMN author TEXT'); } catch (_) {}

module.exports = db;
