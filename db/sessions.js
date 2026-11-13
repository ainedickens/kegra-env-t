'use strict';

const { Store } = require('express-session');
const { db } = require('./database');

/**
 * SQLite-backed session store for express-session.
 * Works with any @libsql/client backend: local file, Turso, or Railway volume.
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
    db.execute({
      sql: 'SELECT session FROM admin_sessions WHERE sid = ? AND expires_at > ?',
      args: [sid, Date.now()],
    }).then(function (r) {
      if (!r.rows.length) return callback(null, null);
      try {
        return callback(null, JSON.parse(r.rows[0].session));
      } catch (err) {
        return callback(err);
      }
    }).catch(function (err) {
      return callback(err);
    });
  }

  set(sid, session, callback) {
    const expiresAt = this._expiresFromSession(session);
    db.execute({
      sql: `INSERT INTO admin_sessions (sid, session, expires_at)
            VALUES (?, ?, ?)
            ON CONFLICT(sid) DO UPDATE SET
              session = excluded.session,
              expires_at = excluded.expires_at`,
      args: [sid, JSON.stringify(session), expiresAt],
    }).then(function () { callback(null); })
      .catch(function (err) { callback(err); });
  }

  touch(sid, session, callback) {
    const expiresAt = this._expiresFromSession(session);
    db.execute({
      sql: 'UPDATE admin_sessions SET expires_at = ? WHERE sid = ?',
      args: [expiresAt, sid],
    }).then(function () { callback(null); })
      .catch(function (err) { callback(err); });
  }

  destroy(sid, callback) {
    db.execute({
      sql: 'DELETE FROM admin_sessions WHERE sid = ?',
      args: [sid],
    }).then(function () { callback(null); })
      .catch(function (err) { callback(err); });
  }

  /* Called on server start and periodically to purge expired sessions. */
  cleanup() {
    db.execute({
      sql: 'DELETE FROM admin_sessions WHERE expires_at <= ?',
      args: [Date.now()],
    }).catch(function (err) {
      console.error('Session cleanup failed:', err);
    });
  }
}

module.exports = { SQLiteStore };