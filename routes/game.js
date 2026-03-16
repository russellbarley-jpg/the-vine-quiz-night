'use strict';

const express  = require('express');
const path     = require('path');
const db       = require('../db/database');
const { ensureAuth }  = require('../lib/auth');
const { generate: generateQR } = require('../lib/qrHelper');
const router   = express.Router();

// Host screen — requires login
router.get('/host/:sessionId', ensureAuth, (req, res) => {
  const session = db.prepare("SELECT id FROM game_sessions WHERE id=? AND status != 'finished'")
    .get(req.params.sessionId);
  if (!session) return res.status(404).send('Session not found or has ended.');
  res.sendFile(path.join(__dirname, '../public/host.html'));
});

// Player join screen — public
router.get('/join/:sessionId', (req, res) => {
  const session = db.prepare("SELECT id FROM game_sessions WHERE id=? AND status != 'finished'")
    .get(req.params.sessionId);
  if (!session) return res.status(404).send('This game session has ended or does not exist.');
  res.sendFile(path.join(__dirname, '../public/player.html'));
});

// QR code for a session
router.get('/api/sessions/:sessionId/qrcode', async (req, res) => {
  const session = db.prepare('SELECT join_url FROM game_sessions WHERE id=?')
    .get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: 'Session not found.' });
  try {
    const qr = await generateQR(session.join_url);
    res.json({ qr, url: session.join_url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
