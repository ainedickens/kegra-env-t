'use strict';

const crypto = require('crypto');

function generateToken(bytes) {
  return crypto.randomBytes(bytes || 32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function validateCsrf(req) {
  const sent = req.body && req.body._csrf;
  const expected = req.session && req.session.csrfToken;
  if (!sent || !expected) return false;
  return timingSafeEqualStr(String(sent), String(expected));
}

function regenerateSession(req) {
  return new Promise(function (resolve, reject) {
    req.session.regenerate(function (err) {
      if (err) return reject(err);
      resolve();
    });
  });
}

function saveSession(req) {
  return new Promise(function (resolve, reject) {
    req.session.save(function (err) {
      if (err) return reject(err);
      resolve();
    });
  });
}

module.exports = {
  generateToken,
  hashToken,
  timingSafeEqualStr,
  validateCsrf,
  regenerateSession,
  saveSession
};