// Safety screening: stops banned people coming straight back, and checks accounts against a
// screening list. Every match except a banned email is only a *flag* that a person reviews —
// nobody is banned, labelled or told anything automatically.
import crypto from 'node:crypto';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Lower-case, accents removed, anything that isn't a letter or digit becomes a space. */
export function normaliseName(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export const firstNameKey = (name) => normaliseName(name).split(' ')[0] || '';
export const emailHash = (email) => sha256(`email:${String(email).trim().toLowerCase()}`);
export const identityHash = (name, birthdate) => sha256(`identity:${firstNameKey(name)}:${birthdate}`);
export const photoHash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function isEmailBanned(db, email) {
  return Boolean(db.prepare('SELECT 1 FROM ban_records WHERE email_hash = ?').get(emailHash(email)));
}

/** Adds a flag for review. Returns true if it is new (a cleared flag with the same details stays cleared). */
export function addFlag(db, userId, kind, details) {
  const r = db
    .prepare('INSERT OR IGNORE INTO safety_flags (user_id, kind, details) VALUES (?, ?, ?)')
    .run(userId, kind, details);
  return r.changes > 0;
}

/** Checks a person's first name + birthday against past bans and the screening list. */
export function screenIdentity(db, user) {
  let flagged = 0;
  if (!firstNameKey(user.name)) return flagged;
  const bans = db
    .prepare('SELECT id FROM ban_records WHERE identity_hash = ?')
    .all(identityHash(user.name, user.birthdate));
  for (const b of bans) {
    if (addFlag(db, user.id, 'ban_evasion_identity', `Same first name and birthday as banned account record #${b.id}`)) flagged += 1;
  }
  const hits = db
    .prepare('SELECT id, full_name, source FROM watchlist WHERE first_name = ? AND birthdate = ?')
    .all(firstNameKey(user.name), user.birthdate);
  for (const w of hits) {
    if (addFlag(db, user.id, 'watchlist', `Possible match: "${w.full_name}" (${w.source}, entry #${w.id})`)) flagged += 1;
  }
  return flagged;
}

export function screenPhoto(db, userId, hash) {
  const bans = db.prepare('SELECT id FROM ban_records WHERE photo_hash = ?').all(hash);
  let flagged = 0;
  for (const b of bans) {
    if (addFlag(db, userId, 'ban_evasion_photo', `Exact same photo as banned account record #${b.id}`)) flagged += 1;
  }
  return flagged;
}

/** After a screening list import: checks every active account against it. */
export function screenEveryone(db) {
  const users = db.prepare('SELECT id, name, birthdate FROM users WHERE banned = 0').all();
  let flagged = 0;
  for (const u of users) flagged += screenIdentity(db, u);
  return flagged;
}

/**
 * Parses "full name,birthdate" lines (YYYY-MM-DD). A header line is skipped.
 * Returns { rows, errors } — errors are line numbers with a reason.
 */
export function parseWatchlistCsv(text, isRealDate) {
  const rows = [];
  const errors = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (i === 0 && /birth/i.test(line)) return; // header
    const comma = line.lastIndexOf(',');
    if (comma < 1) {
      errors.push({ line: i + 1, reason: 'expected "full name,YYYY-MM-DD"' });
      return;
    }
    const fullName = line.slice(0, comma).trim().replace(/^"(.*)"$/, '$1').trim();
    const birthdate = line.slice(comma + 1).trim().replace(/^"(.*)"$/, '$1');
    if (!fullName || fullName.length > 150 || !firstNameKey(fullName)) {
      errors.push({ line: i + 1, reason: 'missing or invalid name' });
      return;
    }
    if (!isRealDate(birthdate)) {
      errors.push({ line: i + 1, reason: 'birthdate must be a real date (YYYY-MM-DD)' });
      return;
    }
    rows.push({ fullName, firstName: firstNameKey(fullName), birthdate });
  });
  return { rows, errors };
}
