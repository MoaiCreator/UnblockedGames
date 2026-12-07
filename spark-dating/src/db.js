import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const NOW_ISO = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name          TEXT NOT NULL,
      birthdate     TEXT NOT NULL,
      gender        TEXT NOT NULL CHECK (gender IN ('man','woman','nonbinary')),
      interested_in TEXT NOT NULL,
      city          TEXT NOT NULL DEFAULT '',
      bio           TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT ${NOW_ISO}
    );

    CREATE TABLE IF NOT EXISTS photos (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      mime    TEXT NOT NULL,
      data    BLOB NOT NULL,
      version INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS swipes (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      liked      INTEGER NOT NULL CHECK (liked IN (0,1)),
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO},
      PRIMARY KEY (user_id, target_id),
      CHECK (user_id <> target_id)
    );
    CREATE INDEX IF NOT EXISTS idx_swipes_target ON swipes(target_id, user_id);

    CREATE TABLE IF NOT EXISTS matches (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_a     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO},
      UNIQUE (user_a, user_b),
      CHECK (user_a < user_b)
    );
    CREATE INDEX IF NOT EXISTS idx_matches_b ON matches(user_b);

    CREATE TABLE IF NOT EXISTS messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_messages_match ON messages(match_id, id);

    CREATE TABLE IF NOT EXISTS blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO},
      PRIMARY KEY (blocker_id, blocked_id),
      CHECK (blocker_id <> blocked_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason      TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT ${NOW_ISO}
    );

    -- money ------------------------------------------------------------------

    CREATE TABLE IF NOT EXISTS purchases (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
      product      TEXT NOT NULL,
      amount_pence INTEGER NOT NULL,
      currency     TEXT NOT NULL,
      provider     TEXT NOT NULL,
      provider_ref TEXT NOT NULL UNIQUE,
      created_at   TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id);

    CREATE TABLE IF NOT EXISTS ads (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      advertiser     TEXT NOT NULL,
      title          TEXT NOT NULL,
      body           TEXT NOT NULL DEFAULT '',
      cta            TEXT NOT NULL,
      url            TEXT NOT NULL,
      target_min_age INTEGER,
      target_max_age INTEGER,
      target_city    TEXT,
      active         INTEGER NOT NULL DEFAULT 1,
      created_at     TEXT NOT NULL DEFAULT ${NOW_ISO}
    );

    -- Ad events hold no user id: advertisers get counts, never people.
    CREATE TABLE IF NOT EXISTS ad_events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ad_id      INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
      type       TEXT NOT NULL CHECK (type IN ('impression','click')),
      placement  TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_ad_events_ad ON ad_events(ad_id, created_at);

    -- Product analytics, only recorded for people who opted in.
    CREATE TABLE IF NOT EXISTS events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      props      TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_events_name ON events(name, created_at);

    -- safety & privacy -------------------------------------------------------

    -- Hashed details of banned accounts, kept to stop people coming straight back.
    CREATE TABLE IF NOT EXISTS ban_records (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email_hash    TEXT NOT NULL,
      identity_hash TEXT NOT NULL,
      photo_hash    TEXT,
      reason        TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_ban_email ON ban_records(email_hash);
    CREATE INDEX IF NOT EXISTS idx_ban_identity ON ban_records(identity_hash);
    CREATE INDEX IF NOT EXISTS idx_ban_photo ON ban_records(photo_hash);

    -- Screening list (e.g. from a licensed provider). Matches are only flags for a person to review.
    CREATE TABLE IF NOT EXISTS watchlist (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      full_name  TEXT NOT NULL,
      birthdate  TEXT NOT NULL,
      source     TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
    CREATE INDEX IF NOT EXISTS idx_watchlist_match ON watchlist(first_name, birthdate);

    CREATE TABLE IF NOT EXISTS safety_flags (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind        TEXT NOT NULL,
      details     TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','cleared','actioned')),
      created_at  TEXT NOT NULL DEFAULT ${NOW_ISO},
      reviewed_at TEXT,
      UNIQUE (user_id, kind, details)
    );
    CREATE INDEX IF NOT EXISTS idx_flags_status ON safety_flags(status, id);

    CREATE TABLE IF NOT EXISTS removal_requests (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      name       TEXT NOT NULL,
      email      TEXT NOT NULL,
      kind       TEXT NOT NULL,
      details    TEXT NOT NULL,
      status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO},
      done_at    TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_audit (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id   INTEGER,
      action     TEXT NOT NULL,
      target     TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT ${NOW_ISO}
    );
  `);
  migrate(db);
  return db;
}

/** Adds columns introduced after the first release, so older database files keep working. */
function migrate(db) {
  const addColumns = (table, columns) => {
    const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [name, definition] of columns) {
      if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  };
  addColumns('users', [
    ['coins', 'INTEGER NOT NULL DEFAULT 0'],
    ['energy', 'INTEGER NOT NULL DEFAULT 20'],
    ['energy_updated_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['plus_until', 'INTEGER NOT NULL DEFAULT 0'],
    ['boost_until', 'INTEGER NOT NULL DEFAULT 0'],
    ['consent_ads', 'INTEGER NOT NULL DEFAULT 0'],
    ['consent_analytics', 'INTEGER NOT NULL DEFAULT 0'],
    ['banned', 'INTEGER NOT NULL DEFAULT 0'],
    ['last_active_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['terms_accepted_at', 'INTEGER NOT NULL DEFAULT 0'],
  ]);
  addColumns('swipes', [['super', 'INTEGER NOT NULL DEFAULT 0']]);
  addColumns('reports', [['resolved', 'INTEGER NOT NULL DEFAULT 0']]);
}

/** Runs fn inside a transaction, rolling back if it throws. */
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
