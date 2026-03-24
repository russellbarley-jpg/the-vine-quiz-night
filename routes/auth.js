'use strict';

const express = require('express');
const router  = express.Router();

router.post('/auth/admin-login', (req, res) => {
  const { password } = req.body;
  const validPass = process.env.ADMIN_PASSWORD || 'changeme';
  if (password !== validPass) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  req.session.role = 'admin';
  res.json({ ok: true });
});

router.post('/auth/admin-logout', (req, res) => {
  req.session.role = 'user';
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => {
  res.json({
    display_name: 'Guest',
    role: req.session.role || 'user',
  });
});

module.exports = router;
