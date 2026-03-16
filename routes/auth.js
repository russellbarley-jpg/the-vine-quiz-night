'use strict';

const express = require('express');
const db      = require('../db/database');
const router  = express.Router();

router.post('/auth/login', (req, res) => {
  const { username, password } = req.body;
  const validUser = process.env.ADMIN_USERNAME || 'admin';
  const validPass = process.env.ADMIN_PASSWORD || 'changeme';

  if (username !== validUser || password !== validPass) {
    return res.redirect('/login?error=1');
  }

  // Upsert admin user in DB so foreign keys in quizzes/sessions work
  let user = db.prepare('SELECT * FROM users WHERE google_id = ?').get('local_admin');
  if (!user) {
    const result = db.prepare(
      'INSERT INTO users (google_id, email, display_name) VALUES (?,?,?)'
    ).run('local_admin', validUser, validUser);
    user = { id: Number(result.lastInsertRowid), display_name: validUser };
  }

  req.session.authenticated = true;
  req.session.user = { id: user.id, display_name: user.display_name };
  res.redirect('/admin/dashboard');
});

router.get('/auth/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

router.get('/auth/me', (req, res) => {
  if (!req.session || !req.session.authenticated) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  res.json(req.session.user);
});

module.exports = router;
