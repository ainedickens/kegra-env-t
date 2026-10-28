'use strict';

const { Store } = require('express-session');
const { db } = require('./database');

/**
 * A tiny SQLite-backed session store for express-session.
 * Keeps sessions alive across server restarts.
 */
class SQLiteStore extends Store {
  constructor(options) {
    super(options);
    this.ttlMs = (options && options.ttlMs) || 24 * 60 * 60 * 1000;
  }

  _expiresFromSession(session) {
    if (session && session.cookie && session.cookie.expires) {
      const t = new Date(session.cookie.expires).getTime();
      if (!isNaN(t)) return t;
    }
    return Date.now() + this.ttlMs;
  }

  get(sid, callback) {
    try {
      const row = db
        .prepare('SELECT session FROM admin_sessions WHERE sid = ? AND expires_at > ?')
        .get(sid, Date.now());
      if (!row) return callback(null, null);
      return callback(null, JSON.parse(row.session));
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, session, callback) {
    try {
      const expiresAt = this._expiresFromSession(session);
      db.prepare(`
        INSERT INTO admin_sessions (sid, session, expires_at)
        VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET
          session = excluded.session,
          expires_at = excluded.expires_at
      `).run(sid, JSON.stringify(session), expiresAt);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  touch(sid, session, callback) {
    try {
      const expiresAt = this._expiresFromSession(session);
      db.prepare('UPDATE admin_sessions SET expires_at = ? WHERE sid = ?').run(expiresAt, sid);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      db.prepare('DELETE FROM admin_sessions WHERE sid = ?').run(sid);
      return callback(null);
    } catch (err) {
      return callback(err);
    }
  }

  /* Called on server start and periodically to purge expired sessions. */
  cleanup() {
    try {
      db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(Date.now());
    } catch (err) {
      console.error('Session cleanup failed:', err);
    }
  }
}

module.exports = { SQLiteStore };