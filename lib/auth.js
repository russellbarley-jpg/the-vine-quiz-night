'use strict';

function ensureAuth(req, res, next) {
  // Everyone is auto-authenticated via server.js middleware
  next();
}

function ensureAdmin(req, res, next) {
  if (req.session && req.session.role === 'admin') return next();
  if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Admin access required.' });
  res.status(403).send('Admin access required.');
}

module.exports = { ensureAuth, ensureAdmin };
