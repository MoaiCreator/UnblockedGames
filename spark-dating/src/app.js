import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transaction } from './db.js';
import {
  hashPassword,
  verifyPassword,
  burnPasswordCheck,
  createSession,
  getSessionUserId,
  destroySession,
  parseCookies,
  SESSION_MAX_AGE_S,
} from './auth.js';
import {
  ValidationError,
  validateEmail,
  validatePassword,
  validateProfile,
  validateId,
  validateMessageBody,
  validateReason,
  validateAgeRange,
  latestBirthdateForAge,
  ageFromBirthdate,
} from './validate.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const COOKIE_NAME = 'sid';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- helpers ----------

function bodyOf(req) {
  const b = req.body;
  return b && typeof b === 'object' && !Array.isArray(b) && !Buffer.isBuffer(b) ? b : {};
}

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function photoUrl(userId, version) {
  return version ? `/api/users/${userId}/photo?v=${version}` : null;
}

function publicProfile(u) {
  return {
    id: u.id,
    name: u.name,
    age: ageFromBirthdate(u.birthdate),
    gender: u.gender,
    city: u.city,
    bio: u.bio,
    photo_url: photoUrl(u.id, u.photo_version),
  };
}

function privateProfile(u) {
  return {
    ...publicProfile(u),
    email: u.email,
    birthdate: u.birthdate,
    interested_in: u.interested_in.split(','),
  };
}

function rateLimiter({ max, windowMs }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [k, e] of hits) if (e.reset <= now) hits.delete(k);
    }
    const key = req.ip || 'unknown';
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: 'too many attempts, please try again later' });
    }
    next();
  };
}

// ---------- app ----------

export function createApp({
  db,
  authLimit = { max: 20, windowMs: 15 * 60 * 1000 },
  secureCookies = false,
  trustProxy = false,
  allowedOrigins = [],
} = {}) {
  if (!db) throw new Error('createApp needs a db');
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);

  const q = {
    userById: db.prepare(`
      SELECT u.*, p.version AS photo_version
      FROM users u LEFT JOIN photos p ON p.user_id = u.id
      WHERE u.id = ?`),
    userByEmail: db.prepare('SELECT id, password_hash FROM users WHERE email = ?'),
    isBlockedEitherWay: db.prepare(`
      SELECT 1 FROM blocks
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`),
    swipe: db.prepare('SELECT liked FROM swipes WHERE user_id = ? AND target_id = ?'),
    matchBetween: db.prepare('SELECT id, created_at FROM matches WHERE user_a = ? AND user_b = ?'),
    matchForUser: db.prepare('SELECT * FROM matches WHERE id = ? AND (user_a = ? OR user_b = ?)'),
  };

  const isBlocked = (a, b) => Boolean(q.isBlockedEitherWay.get(a, b, b, a));
  const pair = (a, b) => (a < b ? [a, b] : [b, a]);
  const wantsGender = (user, gender) => user.interested_in.split(',').includes(gender);
  const compatible = (a, b) => wantsGender(a, b.gender) && wantsGender(b, a.gender);

  // ----- security headers on every response -----
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; " +
        "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // ----- API -----
  const api = express.Router();

  // CSRF defence: refuse state-changing requests that come from another site.
  api.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      let host;
      try {
        host = new URL(origin).host;
      } catch {
        host = null;
      }
      const sameHost =
        host && (host === req.get('host') || (trustProxy && host === req.get('x-forwarded-host')));
      if (!sameHost && !allowedOrigins.includes(origin)) {
        return res.status(403).json({ error: 'cross-site request blocked' });
      }
    } else if (req.get('sec-fetch-site') === 'cross-site') {
      return res.status(403).json({ error: 'cross-site request blocked' });
    }
    next();
  });

  api.use(express.json({ limit: '20kb' }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function loadUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    const userId = getSessionUserId(db, token);
    if (!userId) return null;
    const user = q.userById.get(userId);
    if (!user) return null;
    req.sessionToken = token;
    return user;
  }

  function requireAuth(req, res, next) {
    const user = loadUser(req);
    if (!user) return res.status(401).json({ error: 'please log in' });
    req.user = user;
    next();
  }

  function setSessionCookie(res, token) {
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      path: '/',
      maxAge: SESSION_MAX_AGE_S * 1000,
    });
  }

  function clearSessionCookie(res) {
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' });
  }

  const authLimiter = rateLimiter(authLimit);

  // ----- auth -----

  api.post('/auth/register', authLimiter, (req, res) => {
    const body = bodyOf(req);
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);
    const profile = validateProfile(body);
    if (q.userByEmail.get(email)) throw new HttpError(409, 'an account with that email already exists');

    let userId;
    try {
      const result = db
        .prepare(
          `INSERT INTO users (email, password_hash, name, birthdate, gender, interested_in, city, bio)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          email,
          hashPassword(password),
          profile.name,
          profile.birthdate,
          profile.gender,
          profile.interested_in,
          profile.city,
          profile.bio,
        );
      userId = Number(result.lastInsertRowid);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'an account with that email already exists');
      throw err;
    }
    setSessionCookie(res, createSession(db, userId));
    res.status(201).json({ user: privateProfile(q.userById.get(userId)) });
  });

  api.post('/auth/login', authLimiter, (req, res) => {
    const body = bodyOf(req);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) throw new ValidationError('email and password are required');
    if (password.length > 200) throw new HttpError(401, 'wrong email or password');

    const row = q.userByEmail.get(email);
    if (!row) {
      burnPasswordCheck(password);
      throw new HttpError(401, 'wrong email or password');
    }
    if (!verifyPassword(password, row.password_hash)) throw new HttpError(401, 'wrong email or password');

    setSessionCookie(res, createSession(db, row.id));
    res.json({ user: privateProfile(q.userById.get(row.id)) });
  });

  api.post('/auth/logout', (req, res) => {
    destroySession(db, parseCookies(req.headers.cookie)[COOKIE_NAME]);
    clearSessionCookie(res);
    res.status(204).end();
  });

  // ----- own profile -----

  api.get('/me', requireAuth, (req, res) => {
    res.json({ user: privateProfile(req.user) });
  });

  api.patch('/me', requireAuth, (req, res) => {
    const changes = validateProfile(bodyOf(req), { partial: true });
    const keys = Object.keys(changes);
    if (keys.length === 0) throw new ValidationError('nothing to update');
    // keys come from validateProfile's fixed whitelist, never from user input
    const sets = keys.map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE users SET ${sets} WHERE id = ?`).run(...keys.map((k) => changes[k]), req.user.id);
    res.json({ user: privateProfile(q.userById.get(req.user.id)) });
  });

  api.put('/me/password', requireAuth, (req, res) => {
    const body = bodyOf(req);
    const current = typeof body.current_password === 'string' ? body.current_password : '';
    const next = validatePassword(body.new_password);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(current, row.password_hash)) throw new HttpError(403, 'current password is wrong');
    transaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
      // sign out every other device
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    });
    setSessionCookie(res, createSession(db, req.user.id));
    res.status(204).end();
  });

  api.delete('/me', requireAuth, (req, res) => {
    const password = typeof bodyOf(req).password === 'string' ? bodyOf(req).password : '';
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(password, row.password_hash)) throw new HttpError(403, 'password is wrong');
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
    clearSessionCookie(res);
    res.status(204).end();
  });

  api.put(
    '/me/photo',
    requireAuth,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new HttpError(415, 'upload a JPEG, PNG or WebP image');
      }
      const mime = detectImageType(req.body);
      if (!mime) throw new HttpError(415, 'that file is not a JPEG, PNG or WebP image');
      const version = Date.now();
      db.prepare(
        `INSERT INTO photos (user_id, mime, data, version) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, version = excluded.version`,
      ).run(req.user.id, mime, req.body, version);
      res.json({ photo_url: photoUrl(req.user.id, version) });
    },
  );

  api.delete('/me/photo', requireAuth, (req, res) => {
    db.prepare('DELETE FROM photos WHERE user_id = ?').run(req.user.id);
    res.status(204).end();
  });

  api.get('/users/:id/photo', requireAuth, (req, res) => {
    const id = validateId(req.params.id);
    if (id !== req.user.id && isBlocked(req.user.id, id)) throw new HttpError(404, 'photo not found');
    const photo = db.prepare('SELECT mime, data FROM photos WHERE user_id = ?').get(id);
    if (!photo) throw new HttpError(404, 'photo not found');
    res.set({
      'Content-Type': photo.mime,
      'Cache-Control': 'private, max-age=86400',
      'Content-Disposition': 'inline',
    });
    res.send(Buffer.from(photo.data));
  });

  // ----- discovery & swiping -----

  api.get('/discover', requireAuth, (req, res) => {
    const me = req.user;
    const { min, max } = validateAgeRange(req.query);
    const genders = me.interested_in.split(',');
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.birthdate, u.gender, u.city, u.bio, p.version AS photo_version
         FROM users u LEFT JOIN photos p ON p.user_id = u.id
         WHERE u.id <> ?
           AND u.gender IN (${genders.map(() => '?').join(',')})
           AND instr(',' || u.interested_in || ',', ',' || ? || ',') > 0
           AND u.birthdate <= ?
           AND u.birthdate > ?
           AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.user_id = ? AND s.target_id = u.id)
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
         ORDER BY RANDOM()
         LIMIT 20`,
      )
      .all(
        me.id,
        ...genders,
        me.gender,
        latestBirthdateForAge(min),
        latestBirthdateForAge(max + 1),
        me.id,
        me.id,
        me.id,
      );
    res.json({ profiles: rows.map(publicProfile) });
  });

  api.post('/swipes', requireAuth, (req, res) => {
    const me = req.user;
    const body = bodyOf(req);
    const targetId = validateId(body.target_id, 'target_id');
    if (typeof body.liked !== 'boolean') throw new ValidationError('liked must be true or false');
    if (targetId === me.id) throw new ValidationError('you cannot swipe on yourself');

    const target = q.userById.get(targetId);
    if (!target || isBlocked(me.id, targetId) || !compatible(me, target)) {
      throw new HttpError(404, 'that person is not available');
    }
    if (q.swipe.get(me.id, targetId)) throw new HttpError(409, 'you already swiped on this person');

    const match = transaction(db, () => {
      db.prepare('INSERT INTO swipes (user_id, target_id, liked) VALUES (?, ?, ?)').run(
        me.id,
        targetId,
        body.liked ? 1 : 0,
      );
      if (!body.liked) return null;
      const theirs = q.swipe.get(targetId, me.id);
      if (!theirs || !theirs.liked) return null;
      const [a, b] = pair(me.id, targetId);
      db.prepare('INSERT OR IGNORE INTO matches (user_a, user_b) VALUES (?, ?)').run(a, b);
      return q.matchBetween.get(a, b);
    });

    res.status(201).json({
      match: match ? { id: match.id, created_at: match.created_at, user: publicProfile(target) } : null,
    });
  });

  // ----- matches & messages -----

  function getMatch(req) {
    const id = validateId(req.params.id);
    const m = q.matchForUser.get(id, req.user.id, req.user.id);
    if (!m) throw new HttpError(404, 'match not found');
    const otherId = m.user_a === req.user.id ? m.user_b : m.user_a;
    return { match: m, other: q.userById.get(otherId) };
  }

  api.get('/matches', requireAuth, (req, res) => {
    const me = req.user.id;
    const rows = db
      .prepare(
        `SELECT m.id AS match_id, m.created_at AS matched_at,
                u.id, u.name, u.birthdate, u.gender, u.city, u.bio, p.version AS photo_version,
                lm.body AS last_body, lm.sender_id AS last_sender, lm.created_at AS last_at
         FROM matches m
         JOIN users u ON u.id = CASE WHEN m.user_a = ? THEN m.user_b ELSE m.user_a END
         LEFT JOIN photos p ON p.user_id = u.id
         LEFT JOIN messages lm ON lm.id = (SELECT MAX(id) FROM messages WHERE match_id = m.id)
         WHERE m.user_a = ? OR m.user_b = ?
         ORDER BY COALESCE(lm.created_at, m.created_at) DESC, m.id DESC`,
      )
      .all(me, me, me);
    res.json({
      matches: rows.map((r) => ({
        id: r.match_id,
        created_at: r.matched_at,
        user: publicProfile(r),
        last_message: r.last_body == null ? null : { body: r.last_body, mine: r.last_sender === me, created_at: r.last_at },
      })),
    });
  });

  api.get('/matches/:id', requireAuth, (req, res) => {
    const { match, other } = getMatch(req);
    res.json({ match: { id: match.id, created_at: match.created_at, user: publicProfile(other) } });
  });

  api.delete('/matches/:id', requireAuth, (req, res) => {
    const { match } = getMatch(req);
    db.prepare('DELETE FROM matches WHERE id = ?').run(match.id);
    res.status(204).end();
  });

  const toMessage = (row, me) => ({ id: row.id, body: row.body, mine: row.sender_id === me, created_at: row.created_at });

  api.get('/matches/:id/messages', requireAuth, (req, res) => {
    const { match } = getMatch(req);
    const after = req.query.after === undefined ? null : Number(req.query.after);
    if (after !== null && (!Number.isSafeInteger(after) || after < 0)) {
      throw new ValidationError('after must be a non-negative integer');
    }
    const rows =
      after === null
        ? db
            .prepare(
              `SELECT * FROM (SELECT * FROM messages WHERE match_id = ? ORDER BY id DESC LIMIT 200) ORDER BY id ASC`,
            )
            .all(match.id)
        : db.prepare('SELECT * FROM messages WHERE match_id = ? AND id > ? ORDER BY id ASC LIMIT 200').all(match.id, after);
    res.json({ messages: rows.map((r) => toMessage(r, req.user.id)) });
  });

  api.post('/matches/:id/messages', requireAuth, (req, res) => {
    const { match } = getMatch(req);
    const body = validateMessageBody(bodyOf(req).body);
    const result = db
      .prepare('INSERT INTO messages (match_id, sender_id, body) VALUES (?, ?, ?)')
      .run(match.id, req.user.id, body);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(result.lastInsertRowid));
    res.status(201).json({ message: toMessage(row, req.user.id) });
  });

  // ----- safety -----

  function blockUser(blockerId, blockedId) {
    const [a, b] = pair(blockerId, blockedId);
    transaction(db, () => {
      db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(blockerId, blockedId);
      db.prepare('DELETE FROM matches WHERE user_a = ? AND user_b = ?').run(a, b);
    });
  }

  function safetyTarget(req) {
    const id = validateId(bodyOf(req).user_id, 'user_id');
    if (id === req.user.id) throw new ValidationError('you cannot do that to yourself');
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw new HttpError(404, 'user not found');
    return id;
  }

  api.post('/blocks', requireAuth, (req, res) => {
    const id = safetyTarget(req);
    blockUser(req.user.id, id);
    res.status(201).json({ ok: true });
  });

  // Reporting someone also blocks them, so the reporter never sees them again.
  api.post('/reports', requireAuth, (req, res) => {
    const id = safetyTarget(req);
    const reason = validateReason(bodyOf(req).reason);
    db.prepare('INSERT INTO reports (reporter_id, reported_id, reason) VALUES (?, ?, ?)').run(req.user.id, id, reason);
    blockUser(req.user.id, id);
    res.status(201).json({ ok: true });
  });

  api.use((req, res) => res.status(404).json({ error: 'not found' }));

  app.use('/api', api);
  app.use(express.static(PUBLIC_DIR, { index: 'index.html', extensions: ['html'] }));
  app.use((req, res) => res.status(404).type('text/plain').send('Not found'));

  // ----- errors -----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = Number(err.status || err.statusCode) || 500;
    if (status < 400 || status > 599) status = 500;
    let message = err.message;
    if (err.type === 'entity.parse.failed') message = 'request body is not valid JSON';
    else if (err.type === 'entity.too.large') message = 'request is too large';
    else if (status >= 500) {
      console.error(err);
      message = 'something went wrong';
    }
    if (res.headersSent) return;
    res.status(status).json({ error: message });
  });

  return app;
}
