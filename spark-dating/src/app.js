import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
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
  validateAd,
  validateRemovalRequest,
  REMOVAL_KINDS,
  latestBirthdateForAge,
  ageFromBirthdate,
} from './validate.js';
import {
  ENERGY_MAX,
  WELCOME_COINS,
  SUPER_LIKE_COINS,
  BOOST_MS,
  CURRENCY,
  ADS_EVERY_N_PROFILES,
  PRODUCTS,
  SPENDS,
  isPlus,
  settleEnergy,
  wallet,
  formatPrice,
} from './economy.js';
import { createPayments, verifyStripeSignature } from './payments.js';
import * as safety from './safety.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const LEGAL_DIR = path.join(ROOT, 'src', 'legal');
const COOKIE_NAME = 'sid';
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const AD_PLACEMENTS = ['discover', 'matches'];

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code;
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

const isoDaysAgo = (days) => new Date(Date.now() - days * DAY_MS).toISOString();

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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

/** Deletes data we promise (in the privacy policy) not to keep. Run regularly. */
export function runRetention(db, now = Date.now()) {
  const iso = (ms) => new Date(ms).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM events WHERE created_at < ?').run(iso(now - 90 * DAY_MS));
  db.prepare('DELETE FROM users WHERE banned > 0 AND banned < ?').run(now - 730 * DAY_MS);
  db.prepare('DELETE FROM ban_records WHERE created_at < ?').run(iso(now - 730 * DAY_MS));
  db.prepare("DELETE FROM removal_requests WHERE status = 'done' AND done_at < ?").run(iso(now - 365 * DAY_MS));
  db.prepare('DELETE FROM purchases WHERE created_at < ?').run(iso(now - 6 * 366 * DAY_MS));
}

// ---------- app ----------

export function createApp({
  db,
  authLimit = { max: 20, windowMs: 15 * 60 * 1000 },
  formLimit = { max: 5, windowMs: 60 * 60 * 1000 },
  secureCookies = false,
  trustProxy = false,
  allowedOrigins = [],
  adminEmails = [],
  payments: paymentOptions = {},
  publicUrl = '',
  legal = {},
  now = Date.now,
} = {}) {
  if (!db) throw new Error('createApp needs a db');
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);

  const admins = new Set(adminEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const payments = createPayments(paymentOptions);

  const q = {
    userById: db.prepare(`
      SELECT u.*, p.version AS photo_version
      FROM users u LEFT JOIN photos p ON p.user_id = u.id
      WHERE u.id = ?`),
    userByEmail: db.prepare('SELECT id, password_hash, banned FROM users WHERE email = ?'),
    isBlockedEitherWay: db.prepare(`
      SELECT 1 FROM blocks
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`),
    swipe: db.prepare('SELECT liked FROM swipes WHERE user_id = ? AND target_id = ?'),
    matchBetween: db.prepare('SELECT id, created_at FROM matches WHERE user_a = ? AND user_b = ?'),
    matchForUser: db.prepare('SELECT * FROM matches WHERE id = ? AND (user_a = ? OR user_b = ?)'),
    insertEvent: db.prepare('INSERT INTO events (user_id, name, props) VALUES (?, ?, ?)'),
    audit: db.prepare('INSERT INTO admin_audit (admin_id, action, target) VALUES (?, ?, ?)'),
  };

  const isAdmin = (u) => admins.has(u.email);
  const isBlocked = (a, b) => Boolean(q.isBlockedEitherWay.get(a, b, b, a));
  const pair = (a, b) => (a < b ? [a, b] : [b, a]);
  const wantsGender = (user, gender) => user.interested_in.split(',').includes(gender);
  const compatible = (a, b) => wantsGender(a, b.gender) && wantsGender(b, a.gender);

  /** Product analytics — only ever recorded for people who switched it on. Never message text. */
  function track(user, name, props = {}) {
    if (user.consent_analytics) q.insertEvent.run(user.id, name, JSON.stringify(props));
  }

  function privateProfile(u) {
    return {
      ...publicProfile(u),
      email: u.email,
      birthdate: u.birthdate,
      interested_in: u.interested_in.split(','),
      wallet: wallet(u, now()),
      consent_ads: Boolean(u.consent_ads),
      consent_analytics: Boolean(u.consent_analytics),
      is_admin: isAdmin(u),
    };
  }

  // ----- legal pages -----
  const legalValues = {
    OPERATOR: legal.operator || 'the operator of this Spark site',
    CONTACT_EMAIL: legal.contactEmail || 'privacy@example.com',
    EFFECTIVE_DATE: legal.effectiveDate || '7 December 2026',
  };
  const legalPages = {};
  for (const page of ['terms', 'privacy']) {
    const tpl = fs.readFileSync(path.join(LEGAL_DIR, `${page}.html`), 'utf8');
    legalPages[page] = tpl.replace(/\{\{(\w+)\}\}/g, (m, key) =>
      Object.hasOwn(legalValues, key) ? escapeHtml(legalValues[key]) : m,
    );
  }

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

  // ----- fulfilment (shared by demo purchases and Stripe webhooks) -----

  /** Grants a purchase once. Returns false if this payment reference was already used. */
  function fulfil({ userId, productId, provider, ref, amount }) {
    const product = PRODUCTS[productId];
    return transaction(db, () => {
      const user = db.prepare('SELECT id, plus_until, consent_analytics FROM users WHERE id = ?').get(userId);
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO purchases (user_id, product, amount_pence, currency, provider, provider_ref)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(user ? user.id : null, productId, amount, CURRENCY, provider, ref);
      if (inserted.changes === 0 || !user) return false;
      if (product.coins) db.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(product.coins, user.id);
      if (product.plusDays) {
        const from = Math.max(user.plus_until, now());
        db.prepare('UPDATE users SET plus_until = ? WHERE id = ?').run(from + product.plusDays * DAY_MS, user.id);
      }
      track(user, 'purchase', { product: productId });
      return true;
    });
  }

  // Stripe calls this after a payment. It needs the raw body to check the signature,
  // so it's registered before the JSON parser and outside the browser CSRF check.
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) => {
    if (payments.mode !== 'stripe' || !payments.stripeWebhookSecret) {
      return res.status(404).json({ error: 'not found' });
    }
    if (!verifyStripeSignature(req.body, req.get('stripe-signature'), payments.stripeWebhookSecret)) {
      return res.status(400).json({ error: 'invalid signature' });
    }
    let event;
    try {
      event = JSON.parse(req.body.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'invalid JSON' });
    }
    const type = event?.type;
    if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
      const s = event.data?.object ?? {};
      const productId = s.metadata?.product;
      const userId = Number(s.metadata?.user_id);
      const product = typeof productId === 'string' && Object.hasOwn(PRODUCTS, productId) ? PRODUCTS[productId] : null;
      const valid =
        s.payment_status === 'paid' &&
        typeof s.id === 'string' &&
        product &&
        Number.isSafeInteger(userId) &&
        s.amount_total === product.price &&
        String(s.currency).toLowerCase() === CURRENCY;
      if (valid) fulfil({ userId, productId, provider: 'stripe', ref: s.id, amount: s.amount_total });
      else if (s.payment_status === 'paid') console.warn('Ignored a Stripe session that did not match a product:', s.id);
    }
    res.json({ received: true });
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

  const smallJson = express.json({ limit: '20kb' });
  const bigJson = express.json({ limit: '2mb' });
  api.use((req, res, next) => (req.path === '/admin/watchlist' ? bigJson : smallJson)(req, res, next));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function loadUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    const userId = getSessionUserId(db, token);
    if (!userId) return null;
    const user = q.userById.get(userId);
    if (!user || user.banned) return null;
    req.sessionToken = token;
    return user;
  }

  function requireAuth(req, res, next) {
    const user = loadUser(req);
    if (!user) return res.status(401).json({ error: 'please log in' });
    const t = now();
    if (t - user.last_active_at > 60_000) {
      db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(t, user.id);
      user.last_active_at = t;
    }
    req.user = user;
    next();
  }

  function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (!isAdmin(req.user)) return res.status(403).json({ error: 'admins only' });
      next();
    });
  }

  const audit = (req, action, target = '') => q.audit.run(req.user.id, action, String(target));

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
  const formLimiter = rateLimiter(formLimit);

  // ----- auth -----

  api.post('/auth/register', authLimiter, (req, res) => {
    const body = bodyOf(req);
    const email = validateEmail(body.email);
    const password = validatePassword(body.password);
    const profile = validateProfile(body);
    if (body.accept_terms !== true) {
      throw new ValidationError('please accept the Terms of Service and Privacy Policy to continue');
    }
    if (safety.isEmailBanned(db, email)) {
      throw new HttpError(403, 'this email address can’t be used to create an account');
    }
    if (q.userByEmail.get(email)) throw new HttpError(409, 'an account with that email already exists');

    const t = now();
    let userId;
    try {
      const result = db
        .prepare(
          `INSERT INTO users (email, password_hash, name, birthdate, gender, interested_in, city, bio,
                              coins, energy, energy_updated_at, terms_accepted_at, last_active_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          WELCOME_COINS,
          ENERGY_MAX,
          t,
          t,
          t,
        );
      userId = Number(result.lastInsertRowid);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'an account with that email already exists');
      throw err;
    }
    safety.screenIdentity(db, { id: userId, name: profile.name, birthdate: profile.birthdate });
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
    if (row.banned) throw new HttpError(403, 'this account has been suspended for breaking our Terms');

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
    const updated = q.userById.get(req.user.id);
    if (changes.name !== undefined || changes.birthdate !== undefined) safety.screenIdentity(db, updated);
    res.json({ user: privateProfile(updated) });
  });

  api.patch('/me/privacy', requireAuth, (req, res) => {
    const body = bodyOf(req);
    const changes = {};
    for (const key of ['consent_ads', 'consent_analytics']) {
      if (body[key] === undefined) continue;
      if (typeof body[key] !== 'boolean') throw new ValidationError(`${key} must be true or false`);
      changes[key] = body[key] ? 1 : 0;
    }
    if (Object.keys(changes).length === 0) throw new ValidationError('nothing to update');
    transaction(db, () => {
      for (const [k, v] of Object.entries(changes)) {
        db.prepare(`UPDATE users SET ${k} = ? WHERE id = ?`).run(v, req.user.id);
      }
      // Withdrawing analytics consent also deletes what was collected.
      if (changes.consent_analytics === 0) db.prepare('DELETE FROM events WHERE user_id = ?').run(req.user.id);
    });
    res.json({ user: privateProfile(q.userById.get(req.user.id)) });
  });

  api.get('/me/export', requireAuth, (req, res) => {
    const me = req.user.id;
    const u = req.user;
    const data = {
      exported_at: new Date().toISOString(),
      account: {
        email: u.email,
        created_at: u.created_at,
        terms_accepted_at: u.terms_accepted_at ? new Date(u.terms_accepted_at).toISOString() : null,
        last_active_at: u.last_active_at ? new Date(u.last_active_at).toISOString() : null,
      },
      profile: {
        name: u.name,
        birthdate: u.birthdate,
        gender: u.gender,
        interested_in: u.interested_in.split(','),
        city: u.city,
        bio: u.bio,
        has_photo: Boolean(u.photo_version),
      },
      privacy_choices: { personalised_ads: Boolean(u.consent_ads), analytics: Boolean(u.consent_analytics) },
      wallet: { coins: u.coins, plus_until: u.plus_until ? new Date(u.plus_until).toISOString() : null },
      swipes_you_made: db
        .prepare(
          `SELECT s.target_id AS user_id, t.name, s.liked, s.super, s.created_at
           FROM swipes s LEFT JOIN users t ON t.id = s.target_id WHERE s.user_id = ? ORDER BY s.created_at`,
        )
        .all(me)
        .map((r) => ({ ...r, liked: Boolean(r.liked), super: Boolean(r.super) })),
      matches: db
        .prepare(
          `SELECT m.id, m.created_at, u.id AS user_id, u.name
           FROM matches m JOIN users u ON u.id = CASE WHEN m.user_a = ? THEN m.user_b ELSE m.user_a END
           WHERE m.user_a = ? OR m.user_b = ?`,
        )
        .all(me, me, me),
      messages: db
        .prepare(
          `SELECT msg.match_id, (msg.sender_id = ?) AS sent_by_you, msg.body, msg.created_at
           FROM messages msg JOIN matches m ON m.id = msg.match_id
           WHERE m.user_a = ? OR m.user_b = ? ORDER BY msg.id`,
        )
        .all(me, me, me)
        .map((r) => ({ ...r, sent_by_you: Boolean(r.sent_by_you) })),
      blocks: db.prepare('SELECT blocked_id AS user_id, created_at FROM blocks WHERE blocker_id = ?').all(me),
      reports_you_made: db.prepare('SELECT reported_id AS user_id, reason, created_at FROM reports WHERE reporter_id = ?').all(me),
      purchases: db
        .prepare('SELECT product, amount_pence, currency, provider, created_at FROM purchases WHERE user_id = ?')
        .all(me),
      analytics_events: db.prepare('SELECT name, props, created_at FROM events WHERE user_id = ? ORDER BY id').all(me),
    };
    res.set('Content-Disposition', 'attachment; filename="spark-my-data.json"');
    res.type('application/json').send(JSON.stringify(data, null, 2));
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
      safety.screenPhoto(db, req.user.id, safety.photoHash(req.body));
      res.json({ photo_url: photoUrl(req.user.id, version) });
    },
  );

  api.delete('/me/photo', requireAuth, (req, res) => {
    db.prepare('DELETE FROM photos WHERE user_id = ?').run(req.user.id);
    res.status(204).end();
  });

  api.get('/users/:id/photo', requireAuth, (req, res) => {
    const id = validateId(req.params.id);
    if (id !== req.user.id && !isAdmin(req.user)) {
      const owner = db.prepare('SELECT banned FROM users WHERE id = ?').get(id);
      if (!owner || owner.banned || isBlocked(req.user.id, id)) throw new HttpError(404, 'photo not found');
    }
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
    if (req.query.photos !== undefined && req.query.photos !== '0' && req.query.photos !== '1') {
      throw new ValidationError('photos must be 0 or 1');
    }
    const photosOnly = req.query.photos === '1';
    const genders = me.interested_in.split(',');
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.birthdate, u.gender, u.city, u.bio, p.version AS photo_version,
                EXISTS (SELECT 1 FROM swipes sl WHERE sl.user_id = u.id AND sl.target_id = ? AND sl.super = 1) AS super_liked_me,
                (u.boost_until > ?) AS boosted
         FROM users u LEFT JOIN photos p ON p.user_id = u.id
         WHERE u.id <> ?
           AND u.banned = 0
           AND (? = 0 OR p.version IS NOT NULL)
           AND u.gender IN (${genders.map(() => '?').join(',')})
           AND instr(',' || u.interested_in || ',', ',' || ? || ',') > 0
           AND u.birthdate <= ?
           AND u.birthdate > ?
           AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.user_id = ? AND s.target_id = u.id)
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
         ORDER BY super_liked_me DESC, boosted DESC, RANDOM()
         LIMIT 20`,
      )
      .all(
        me.id,
        now(),
        me.id,
        photosOnly ? 1 : 0,
        ...genders,
        me.gender,
        latestBirthdateForAge(min),
        latestBirthdateForAge(max + 1),
        me.id,
        me.id,
        me.id,
      );
    res.json({
      profiles: rows.map((r) => ({ ...publicProfile(r), super_liked_me: Boolean(r.super_liked_me) })),
      ads_every: isPlus(me, now()) ? null : ADS_EVERY_N_PROFILES,
    });
  });

  api.post('/swipes', requireAuth, (req, res) => {
    const me = req.user;
    const body = bodyOf(req);
    const targetId = validateId(body.target_id, 'target_id');
    if (typeof body.liked !== 'boolean') throw new ValidationError('liked must be true or false');
    if (body.super !== undefined && typeof body.super !== 'boolean') throw new ValidationError('super must be true or false');
    const superLike = body.super === true;
    if (superLike && !body.liked) throw new ValidationError('a Super Like has to be a like');
    if (targetId === me.id) throw new ValidationError('you cannot swipe on yourself');

    const target = q.userById.get(targetId);
    if (!target || target.banned || isBlocked(me.id, targetId) || !compatible(me, target)) {
      throw new HttpError(404, 'that person is not available');
    }
    if (q.swipe.get(me.id, targetId)) throw new HttpError(409, 'you already swiped on this person');

    const t = now();
    const match = transaction(db, () => {
      const fresh = q.userById.get(me.id);
      if (superLike) {
        if (fresh.coins < SUPER_LIKE_COINS) {
          throw new HttpError(402, `a Super Like costs ${SUPER_LIKE_COINS} coins`, 'no_coins');
        }
        db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(SUPER_LIKE_COINS, me.id);
      } else if (body.liked && !isPlus(fresh, t)) {
        const energy = settleEnergy(fresh, t);
        if (energy.energy < 1) throw new HttpError(402, 'you’re out of energy', 'no_energy');
        db.prepare('UPDATE users SET energy = ?, energy_updated_at = ? WHERE id = ?').run(
          energy.energy - 1,
          energy.anchor,
          me.id,
        );
      }
      db.prepare('INSERT INTO swipes (user_id, target_id, liked, super) VALUES (?, ?, ?, ?)').run(
        me.id,
        targetId,
        body.liked ? 1 : 0,
        superLike ? 1 : 0,
      );
      if (!body.liked) return null;
      const theirs = q.swipe.get(targetId, me.id);
      if (!theirs || !theirs.liked) return null;
      const [a, b] = pair(me.id, targetId);
      db.prepare('INSERT OR IGNORE INTO matches (user_a, user_b) VALUES (?, ?)').run(a, b);
      return q.matchBetween.get(a, b);
    });

    track(me, 'swipe', { liked: body.liked, super: superLike });
    if (match) track(me, 'match');
    res.status(201).json({
      match: match ? { id: match.id, created_at: match.created_at, user: publicProfile(target) } : null,
      wallet: wallet(q.userById.get(me.id), t),
    });
  });

  /** People who liked you and you haven't swiped on yet. Only Spark Plus members see who they are. */
  api.get('/likes', requireAuth, (req, res) => {
    const me = req.user;
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.birthdate, u.gender, u.interested_in, u.city, u.bio, p.version AS photo_version, s.super
         FROM swipes s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN photos p ON p.user_id = u.id
         WHERE s.target_id = ? AND s.liked = 1 AND u.banned = 0
           AND NOT EXISTS (SELECT 1 FROM swipes mine WHERE mine.user_id = ? AND mine.target_id = u.id)
           AND NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
         ORDER BY s.super DESC, s.created_at DESC
         LIMIT 100`,
      )
      .all(me.id, me.id, me.id, me.id)
      .filter((u) => compatible(me, u));
    const plus = isPlus(me, now());
    res.json({
      count: rows.length,
      unlocked: plus,
      // Free users only get the number — names and photos are never sent to their browser.
      profiles: plus ? rows.map((r) => ({ ...publicProfile(r), super_liked_me: Boolean(r.super) })) : [],
    });
  });

  // ----- store -----

  api.get('/store', requireAuth, (req, res) => {
    res.json({
      mode: payments.mode,
      currency: CURRENCY,
      products: Object.entries(PRODUCTS).map(([id, p]) => ({
        id,
        name: p.name,
        price: p.price,
        price_label: formatPrice(p.price),
        coins: p.coins ?? null,
        plus_days: p.plusDays ?? null,
        tag: p.tag ?? null,
      })),
      spends: Object.entries(SPENDS).map(([id, s]) => ({ id, name: s.name, coins: s.coins })),
      super_like_coins: SUPER_LIKE_COINS,
      wallet: wallet(req.user, now()),
    });
  });

  api.post('/store/checkout', requireAuth, async (req, res) => {
    const productId = bodyOf(req).product;
    if (typeof productId !== 'string' || !Object.hasOwn(PRODUCTS, productId)) {
      throw new ValidationError('unknown product');
    }
    const product = PRODUCTS[productId];
    if (payments.mode === 'demo') {
      fulfil({ userId: req.user.id, productId, provider: 'demo', ref: `demo_${crypto.randomUUID()}`, amount: product.price });
      return res.json({ fulfilled: true, wallet: wallet(q.userById.get(req.user.id), now()) });
    }
    const base = publicUrl || `${req.protocol}://${req.get('host')}`;
    const url = await payments.createCheckoutSession({
      productId,
      product,
      userId: req.user.id,
      successUrl: `${base}/#/store/paid`,
      cancelUrl: `${base}/#/store`,
    });
    res.json({ url });
  });

  api.post('/store/spend', requireAuth, (req, res) => {
    const item = bodyOf(req).item;
    if (typeof item !== 'string' || !Object.hasOwn(SPENDS, item)) throw new ValidationError('unknown item');
    const cost = SPENDS[item].coins;
    const t = now();
    transaction(db, () => {
      const u = q.userById.get(req.user.id);
      if (item === 'energy_refill') {
        if (isPlus(u, t)) throw new ValidationError('you already have unlimited energy with Spark Plus');
        if (settleEnergy(u, t).energy >= ENERGY_MAX) throw new ValidationError('your energy is already full');
      }
      if (u.coins < cost) throw new HttpError(402, `that costs ${cost} coins`, 'no_coins');
      db.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(cost, u.id);
      if (item === 'energy_refill') {
        db.prepare('UPDATE users SET energy = ?, energy_updated_at = ? WHERE id = ?').run(ENERGY_MAX, t, u.id);
      } else if (item === 'boost') {
        db.prepare('UPDATE users SET boost_until = ? WHERE id = ?').run(Math.max(u.boost_until, t) + BOOST_MS, u.id);
      }
    });
    track(req.user, item);
    res.json({ wallet: wallet(q.userById.get(req.user.id), t) });
  });

  // ----- ads -----

  api.get('/ads/next', requireAuth, (req, res) => {
    const placement = req.query.placement;
    if (typeof placement !== 'string' || !AD_PLACEMENTS.includes(placement)) {
      throw new ValidationError('unknown ad placement');
    }
    const me = req.user;
    if (isPlus(me, now())) return res.json({ ad: null });
    const age = ageFromBirthdate(me.birthdate);
    // Without consent only untargeted ads are shown. With consent, only age and city are used —
    // never gender, who someone wants to see, messages or anything else.
    const ad = db
      .prepare(
        `SELECT id, advertiser, title, body, cta FROM ads
         WHERE active = 1 AND (
           (target_min_age IS NULL AND target_max_age IS NULL AND target_city IS NULL)
           OR (? = 1
               AND (target_min_age IS NULL OR target_min_age <= ?)
               AND (target_max_age IS NULL OR target_max_age >= ?)
               AND (target_city IS NULL OR lower(trim(target_city)) = lower(trim(?))))
         )
         ORDER BY RANDOM() LIMIT 1`,
      )
      .get(me.consent_ads ? 1 : 0, age, age, me.city);
    if (!ad) return res.json({ ad: null });
    db.prepare("INSERT INTO ad_events (ad_id, type, placement) VALUES (?, 'impression', ?)").run(ad.id, placement);
    res.json({ ad: { ...ad, click_url: `/api/ads/${ad.id}/click?p=${placement}` } });
  });

  // Counts the click (no user id is stored) and sends the person to the advertiser.
  api.get('/ads/:id/click', (req, res) => {
    const id = validateId(req.params.id);
    const ad = db.prepare('SELECT url FROM ads WHERE id = ?').get(id);
    if (!ad) throw new HttpError(404, 'ad not found');
    const placement = AD_PLACEMENTS.includes(req.query.p) ? req.query.p : 'unknown';
    db.prepare("INSERT INTO ad_events (ad_id, type, placement) VALUES (?, 'click', ?)").run(id, placement);
    res.redirect(302, ad.url);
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
    track(req.user, 'message_sent'); // never the text itself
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

  // Anyone (with or without an account) can ask for data to be removed.
  api.get('/removal-requests/kinds', (req, res) => {
    res.json({ kinds: Object.entries(REMOVAL_KINDS).map(([id, label]) => ({ id, label })) });
  });

  api.post('/removal-requests', formLimiter, (req, res) => {
    const r = validateRemovalRequest(bodyOf(req));
    const user = loadUser(req);
    const result = db
      .prepare('INSERT INTO removal_requests (user_id, name, email, kind, details) VALUES (?, ?, ?, ?, ?)')
      .run(user ? user.id : null, r.name, r.email, r.kind, r.details);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // ----- admin -----

  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/stats', (req, res) => {
    const t = now();
    const one = (sql, ...p) => Object.values(db.prepare(sql).get(...p))[0] ?? 0;
    const since7 = isoDaysAgo(7);
    const since30 = isoDaysAgo(30);
    const total = one('SELECT COUNT(*) FROM users WHERE banned = 0');
    res.json({
      users: {
        total,
        new_7d: one('SELECT COUNT(*) FROM users WHERE banned = 0 AND created_at >= ?', since7),
        active_24h: one('SELECT COUNT(*) FROM users WHERE banned = 0 AND last_active_at >= ?', t - DAY_MS),
        plus_active: one('SELECT COUNT(*) FROM users WHERE banned = 0 AND plus_until > ?', t),
        banned: one('SELECT COUNT(*) FROM users WHERE banned > 0'),
        consent_ads: one('SELECT COUNT(*) FROM users WHERE banned = 0 AND consent_ads = 1'),
        consent_analytics: one('SELECT COUNT(*) FROM users WHERE banned = 0 AND consent_analytics = 1'),
      },
      activity_7d: {
        swipes: one('SELECT COUNT(*) FROM swipes WHERE created_at >= ?', since7),
        likes: one('SELECT COUNT(*) FROM swipes WHERE liked = 1 AND created_at >= ?', since7),
        super_likes: one('SELECT COUNT(*) FROM swipes WHERE super = 1 AND created_at >= ?', since7),
        matches: one('SELECT COUNT(*) FROM matches WHERE created_at >= ?', since7),
        messages: one('SELECT COUNT(*) FROM messages WHERE created_at >= ?', since7),
      },
      revenue: {
        currency: CURRENCY,
        total_pence: one("SELECT COALESCE(SUM(amount_pence), 0) FROM purchases WHERE provider <> 'demo'"),
        last_30d_pence: one(
          "SELECT COALESCE(SUM(amount_pence), 0) FROM purchases WHERE provider <> 'demo' AND created_at >= ?",
          since30,
        ),
        demo_pence: one("SELECT COALESCE(SUM(amount_pence), 0) FROM purchases WHERE provider = 'demo'"),
        by_product: db
          .prepare(
            `SELECT product, COUNT(*) AS sales, SUM(amount_pence) AS pence
             FROM purchases GROUP BY product ORDER BY pence DESC`,
          )
          .all(),
      },
      queues: {
        reports: one('SELECT COUNT(*) FROM reports WHERE resolved = 0'),
        flags: one("SELECT COUNT(*) FROM safety_flags WHERE status = 'open'"),
        removals: one("SELECT COUNT(*) FROM removal_requests WHERE status = 'open'"),
      },
      analytics_7d: db
        .prepare('SELECT name, COUNT(*) AS count FROM events WHERE created_at >= ? GROUP BY name ORDER BY count DESC')
        .all(since7),
    });
  });

  // ad campaigns
  const adWithStats = `
    SELECT a.*,
      (SELECT COUNT(*) FROM ad_events e WHERE e.ad_id = a.id AND e.type = 'impression') AS impressions,
      (SELECT COUNT(*) FROM ad_events e WHERE e.ad_id = a.id AND e.type = 'click') AS clicks
    FROM ads a`;
  const shapeAd = (a) => ({
    ...a,
    active: Boolean(a.active),
    ctr: a.impressions ? Math.round((a.clicks / a.impressions) * 10000) / 100 : 0,
  });

  admin.get('/ads', (req, res) => {
    res.json({ ads: db.prepare(`${adWithStats} ORDER BY a.id DESC`).all().map(shapeAd) });
  });

  admin.post('/ads', (req, res) => {
    const ad = validateAd(bodyOf(req));
    if (ad.target_min_age && ad.target_max_age && ad.target_min_age > ad.target_max_age) {
      throw new ValidationError('target_min_age must not be above target_max_age');
    }
    const r = db
      .prepare(
        `INSERT INTO ads (advertiser, title, body, cta, url, target_min_age, target_max_age, target_city, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(ad.advertiser, ad.title, ad.body, ad.cta, ad.url, ad.target_min_age, ad.target_max_age, ad.target_city, ad.active);
    audit(req, 'create_ad', r.lastInsertRowid);
    res.status(201).json({ ad: shapeAd(db.prepare(`${adWithStats} WHERE a.id = ?`).get(Number(r.lastInsertRowid))) });
  });

  admin.patch('/ads/:id', (req, res) => {
    const id = validateId(req.params.id);
    const existing = db.prepare('SELECT * FROM ads WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'ad not found');
    const changes = validateAd(bodyOf(req), { partial: true });
    const merged = { ...existing, ...changes };
    if (merged.target_min_age && merged.target_max_age && merged.target_min_age > merged.target_max_age) {
      throw new ValidationError('target_min_age must not be above target_max_age');
    }
    const keys = Object.keys(changes); // fixed whitelist from validateAd
    if (keys.length === 0) throw new ValidationError('nothing to update');
    db.prepare(`UPDATE ads SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
      ...keys.map((k) => changes[k]),
      id,
    );
    audit(req, 'update_ad', id);
    res.json({ ad: shapeAd(db.prepare(`${adWithStats} WHERE a.id = ?`).get(id)) });
  });

  // Advertiser report: daily totals per ad. Contains no personal data at all.
  admin.get('/ads/report.csv', (req, res) => {
    const rows = db
      .prepare(
        `SELECT substr(e.created_at, 1, 10) AS day, a.id, a.advertiser, a.title, e.placement,
                SUM(e.type = 'impression') AS impressions, SUM(e.type = 'click') AS clicks
         FROM ad_events e JOIN ads a ON a.id = e.ad_id
         GROUP BY day, a.id, e.placement
         ORDER BY day DESC, a.id`,
      )
      .all();
    const lines = [['date', 'ad_id', 'advertiser', 'ad_title', 'placement', 'impressions', 'clicks', 'ctr_percent']];
    for (const r of rows) {
      const ctr = r.impressions ? ((r.clicks / r.impressions) * 100).toFixed(2) : '0.00';
      lines.push([r.day, r.id, r.advertiser, r.title, r.placement, r.impressions, r.clicks, ctr]);
    }
    res.set('Content-Disposition', 'attachment; filename="spark-ad-report.csv"');
    res.type('text/csv').send(`${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`);
  });

  // moderation
  admin.get('/reports', (req, res) => {
    const rows = db
      .prepare(
        `SELECT r.id, r.reason, r.created_at,
                r.reported_id, ru.name AS reported_name,
                r.reporter_id, rp.name AS reporter_name,
                (SELECT COUNT(*) FROM reports x WHERE x.reported_id = r.reported_id) AS total_reports
         FROM reports r
         JOIN users ru ON ru.id = r.reported_id
         JOIN users rp ON rp.id = r.reporter_id
         WHERE r.resolved = 0
         ORDER BY total_reports DESC, r.id ASC
         LIMIT 200`,
      )
      .all();
    res.json({ reports: rows });
  });

  admin.post('/reports/:id/resolve', (req, res) => {
    const id = validateId(req.params.id);
    const r = db.prepare('UPDATE reports SET resolved = 1 WHERE id = ?').run(id);
    if (r.changes === 0) throw new HttpError(404, 'report not found');
    audit(req, 'resolve_report', id);
    res.json({ ok: true });
  });

  admin.get('/flags', (req, res) => {
    const status = req.query.status === undefined ? 'open' : req.query.status;
    if (!['open', 'cleared', 'actioned'].includes(status)) throw new ValidationError('unknown status');
    const rows = db
      .prepare(
        `SELECT f.id, f.kind, f.details, f.status, f.created_at, f.reviewed_at,
                u.id AS user_id, u.name, u.birthdate, u.city, p.version AS photo_version
         FROM safety_flags f JOIN users u ON u.id = f.user_id LEFT JOIN photos p ON p.user_id = u.id
         WHERE f.status = ?
         ORDER BY f.id DESC LIMIT 200`,
      )
      .all(status);
    res.json({
      flags: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        details: r.details,
        status: r.status,
        created_at: r.created_at,
        reviewed_at: r.reviewed_at,
        user: { id: r.user_id, name: r.name, age: ageFromBirthdate(r.birthdate), birthdate: r.birthdate, city: r.city, photo_url: photoUrl(r.user_id, r.photo_version) },
      })),
    });
  });

  admin.post('/flags/:id/clear', (req, res) => {
    const id = validateId(req.params.id);
    const r = db
      .prepare("UPDATE safety_flags SET status = 'cleared', reviewed_at = ? WHERE id = ? AND status = 'open'")
      .run(new Date().toISOString(), id);
    if (r.changes === 0) throw new HttpError(404, 'open flag not found');
    audit(req, 'clear_flag', id);
    res.json({ ok: true });
  });

  // Investigation view for a flagged or reported account.
  admin.get('/users/:id', (req, res) => {
    const id = validateId(req.params.id);
    const u = q.userById.get(id);
    if (!u) throw new HttpError(404, 'user not found');
    audit(req, 'view_user', id);
    const swipeList = (sql) =>
      db
        .prepare(sql)
        .all(id)
        .map((r) => ({ user: { id: r.uid, name: r.name }, liked: Boolean(r.liked), super: Boolean(r.super), created_at: r.created_at }));
    res.json({
      user: {
        ...publicProfile(u),
        email: u.email,
        birthdate: u.birthdate,
        interested_in: u.interested_in.split(','),
        created_at: u.created_at,
        last_active_at: u.last_active_at ? new Date(u.last_active_at).toISOString() : null,
        banned_at: u.banned ? new Date(u.banned).toISOString() : null,
        is_plus: isPlus(u, now()),
      },
      swipes_made: swipeList(
        `SELECT s.target_id AS uid, t.name, s.liked, s.super, s.created_at
         FROM swipes s JOIN users t ON t.id = s.target_id WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 500`,
      ),
      swipes_received: swipeList(
        `SELECT s.user_id AS uid, t.name, s.liked, s.super, s.created_at
         FROM swipes s JOIN users t ON t.id = s.user_id WHERE s.target_id = ? ORDER BY s.created_at DESC LIMIT 500`,
      ),
      matches: db.prepare('SELECT COUNT(*) AS n FROM matches WHERE user_a = ? OR user_b = ?').get(id, id).n,
      reports_against: db
        .prepare(
          `SELECT r.id, r.reason, r.created_at, r.resolved, r.reporter_id, rp.name AS reporter_name
           FROM reports r JOIN users rp ON rp.id = r.reporter_id WHERE r.reported_id = ? ORDER BY r.id DESC`,
        )
        .all(id)
        .map((r) => ({ ...r, resolved: Boolean(r.resolved) })),
      reports_made: db.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ?').get(id).n,
      flags: db.prepare('SELECT id, kind, details, status, created_at FROM safety_flags WHERE user_id = ? ORDER BY id DESC').all(id),
    });
  });

  admin.post('/users/:id/ban', (req, res) => {
    const id = validateId(req.params.id);
    if (id === req.user.id) throw new ValidationError('you can’t ban yourself');
    const reason = validateReason(bodyOf(req).reason);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw new HttpError(404, 'user not found');
    if (isAdmin(u)) throw new ValidationError('admins can’t be banned here');
    if (u.banned) throw new HttpError(409, 'that account is already banned');
    const photo = db.prepare('SELECT data FROM photos WHERE user_id = ?').get(id);
    const t = now();
    transaction(db, () => {
      db.prepare('INSERT INTO ban_records (email_hash, identity_hash, photo_hash, reason) VALUES (?, ?, ?, ?)').run(
        safety.emailHash(u.email),
        safety.identityHash(u.name, u.birthdate),
        photo ? safety.photoHash(Buffer.from(photo.data)) : null,
        reason,
      );
      db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(t, id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM matches WHERE user_a = ? OR user_b = ?').run(id, id);
      db.prepare('UPDATE reports SET resolved = 1 WHERE reported_id = ?').run(id);
      db.prepare("UPDATE safety_flags SET status = 'actioned', reviewed_at = ? WHERE user_id = ? AND status = 'open'").run(
        new Date().toISOString(),
        id,
      );
    });
    audit(req, 'ban_user', id);
    res.json({ ok: true });
  });

  // screening list
  admin.get('/watchlist', (req, res) => {
    res.json({
      total: db.prepare('SELECT COUNT(*) AS n FROM watchlist').get().n,
      sources: db.prepare('SELECT source, COUNT(*) AS entries, MAX(created_at) AS imported_at FROM watchlist GROUP BY source').all(),
    });
  });

  admin.post('/watchlist', (req, res) => {
    const body = bodyOf(req);
    const source = typeof body.source === 'string' ? body.source.trim() : '';
    if (source.length < 2 || source.length > 100) throw new ValidationError('say where this list came from (2–100 characters)');
    if (typeof body.csv !== 'string' || !body.csv.trim()) throw new ValidationError('paste the list as CSV');
    const { rows, errors } = safety.parseWatchlistCsv(body.csv, (d) => ageFromBirthdate(d) !== null);
    if (rows.length > 50_000) throw new ValidationError('import at most 50,000 rows at a time');
    transaction(db, () => {
      const ins = db.prepare('INSERT INTO watchlist (first_name, full_name, birthdate, source) VALUES (?, ?, ?, ?)');
      for (const r of rows) ins.run(r.firstName, r.fullName, r.birthdate, source);
    });
    const flagged = safety.screenEveryone(db);
    audit(req, 'import_watchlist', `${source} (${rows.length})`);
    res.status(201).json({ added: rows.length, errors: errors.slice(0, 20), error_count: errors.length, new_flags: flagged });
  });

  admin.delete('/watchlist', (req, res) => {
    const r = db.prepare('DELETE FROM watchlist').run();
    audit(req, 'clear_watchlist', r.changes);
    res.json({ deleted: r.changes });
  });

  // data removal requests
  admin.get('/removals', (req, res) => {
    const status = req.query.status === undefined ? 'open' : req.query.status;
    if (!['open', 'done'].includes(status)) throw new ValidationError('unknown status');
    res.json({
      removals: db
        .prepare('SELECT * FROM removal_requests WHERE status = ? ORDER BY id ASC LIMIT 200')
        .all(status)
        .map((r) => ({ ...r, kind_label: REMOVAL_KINDS[r.kind] ?? r.kind })),
    });
  });

  admin.post('/removals/:id/done', (req, res) => {
    const id = validateId(req.params.id);
    const r = db
      .prepare("UPDATE removal_requests SET status = 'done', done_at = ? WHERE id = ? AND status = 'open'")
      .run(new Date().toISOString(), id);
    if (r.changes === 0) throw new HttpError(404, 'open request not found');
    audit(req, 'removal_done', id);
    res.json({ ok: true });
  });

  api.use('/admin', admin);
  api.use((req, res) => res.status(404).json({ error: 'not found' }));

  app.use('/api', api);
  app.get(['/terms', '/privacy'], (req, res) => {
    res.type('html').send(legalPages[req.path.slice(1)]);
  });
  app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));
  app.use((req, res) => res.status(404).type('text/plain').send('Not found'));

  // ----- errors -----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = Number(err.status || err.statusCode) || 500;
    if (status < 400 || status > 599) status = 500;
    let message = err.message;
    if (err.type === 'entity.parse.failed') message = 'request body is not valid JSON';
    else if (err.type === 'entity.too.large') message = 'request is too large';
    else if (status >= 500 && status !== 502) {
      console.error(err);
      message = 'something went wrong';
    }
    if (res.headersSent) return;
    const payload = { error: message };
    if (err instanceof HttpError && err.code) payload.code = err.code;
    res.status(status).json(payload);
  });

  return app;
}
