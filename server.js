'use strict';

require('dotenv').config();

const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const session    = require('express-session');
const path       = require('path');
const fs         = require('fs');

// ── Ensure uploads dir exists ────────────────────────────────────────────────
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

// ── DB (auto-creates file + schema on first run) ─────────────────────────────
const db = require('./db/database');

// ── Ensure shared guest user exists ──────────────────────────────────────────
let sharedUser = db.prepare("SELECT id FROM users WHERE google_id = 'shared_guest'").get();
if (!sharedUser) {
  const result = db.prepare(
    "INSERT INTO users (google_id, email, display_name) VALUES ('shared_guest', 'guest@local', 'Guest')"
  ).run();
  sharedUser = { id: Number(result.lastInsertRowid) };
}
const SHARED_USER_ID = sharedUser.id;

// ── Express app ──────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Sessions ─────────────────────────────────────────────────────────────────
const FileStore  = require('session-file-store')(session);
const sessionDir = path.join(__dirname, 'sessions');
if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir);
app.use(session({
  store: new FileStore({ path: sessionDir, ttl: 86400 * 7, reapInterval: 3600 }),
  secret: process.env.SESSION_SECRET || 'change-me-in-production',
  resave: false,
  saveUninitialized: true,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

// ── Auto-session: every visitor is a standard user ───────────────────────────
app.use((req, res, next) => {
  if (!req.session.initialized) {
    req.session.initialized = true;
    req.session.role = 'user';
    req.session.user = { id: SHARED_USER_ID, display_name: 'Guest' };
  }
  next();
});

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/', require('./routes/auth'));
app.use('/', require('./routes/game'));
app.use('/', require('./routes/admin'));

// ── Root redirect ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.redirect('/admin/dashboard');
});

// ── Expose io to routes ───────────────────────────────────────────────────────
app.set('io', io);

// ── Socket.IO ────────────────────────────────────────────────────────────────
require('./lib/socketHandler')(io);

// ── Error handler ─────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: err.message });
  res.status(500).send(err.message);
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3002;
server.listen(PORT, () => {
  console.log(`The Vine Quiz Night running on port ${PORT}`);
});
