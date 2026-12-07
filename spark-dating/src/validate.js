export const GENDERS = ['man', 'woman', 'nonbinary'];
export const MIN_AGE = 18;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ageFromBirthdate(birthdate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  // reject impossible dates such as 2000-02-31
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  let age = now.getUTCFullYear() - y;
  const before =
    now.getUTCMonth() < mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() < d);
  if (before) age -= 1;
  return age;
}

function str(v, field, { min = 0, max, required = true } = {}) {
  if (v === undefined || v === null) {
    if (required) throw new ValidationError(`${field} is required`);
    return '';
  }
  if (typeof v !== 'string') throw new ValidationError(`${field} must be text`);
  const t = v.trim();
  if (required && t.length < min) throw new ValidationError(`${field} must be at least ${min} characters`);
  if (t.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return t;
}

export function validateEmail(v) {
  const email = str(v, 'email', { min: 3, max: 254 }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ValidationError('email is not valid');
  return email;
}

export function validatePassword(v) {
  if (typeof v !== 'string') throw new ValidationError('password is required');
  if (v.length < 8) throw new ValidationError('password must be at least 8 characters');
  if (v.length > 200) throw new ValidationError('password must be at most 200 characters');
  return v;
}

export function validateProfile(body, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;

  if (!partial || has('name')) out.name = str(body.name, 'name', { min: 1, max: 50 });
  if (!partial || has('birthdate')) {
    const bd = str(body.birthdate, 'birthdate', { min: 10, max: 10 });
    const age = ageFromBirthdate(bd);
    if (age === null) throw new ValidationError('birthdate must be a real date (YYYY-MM-DD)');
    if (age < MIN_AGE) throw new ValidationError(`you must be at least ${MIN_AGE} to join`);
    if (age > 120) throw new ValidationError('birthdate is not valid');
    out.birthdate = bd;
  }
  if (!partial || has('gender')) {
    if (!GENDERS.includes(body.gender)) throw new ValidationError('gender must be man, woman or nonbinary');
    out.gender = body.gender;
  }
  if (!partial || has('interested_in')) {
    const ii = body.interested_in;
    if (!Array.isArray(ii) || ii.length === 0 || ii.some((g) => !GENDERS.includes(g))) {
      throw new ValidationError('interested_in must be a non-empty list of man, woman, nonbinary');
    }
    out.interested_in = [...new Set(ii)].join(',');
  }
  if (!partial || has('city')) out.city = str(body.city, 'city', { max: 80, required: false });
  if (!partial || has('bio')) out.bio = str(body.bio, 'bio', { max: 500, required: false });
  return out;
}

export function validateId(v, field = 'id') {
  const n = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : v;
  if (!Number.isSafeInteger(n) || n <= 0) throw new ValidationError(`${field} must be a positive integer`);
  return n;
}

export function validateMessageBody(v) {
  return str(v, 'message', { min: 1, max: 1000 });
}

export function validateReason(v) {
  return str(v, 'reason', { min: 3, max: 500 });
}

/** Parses optional min_age / max_age query params. */
export function validateAgeRange(query) {
  const parse = (v, field, fallback) => {
    if (v === undefined || v === '') return fallback;
    if (typeof v !== 'string' || !/^\d{1,3}$/.test(v)) throw new ValidationError(`${field} must be a whole number`);
    return Number(v);
  };
  const min = parse(query.min_age, 'min_age', MIN_AGE);
  const max = parse(query.max_age, 'max_age', 120);
  if (min < MIN_AGE || max > 120 || min > max) {
    throw new ValidationError(`age range must be between ${MIN_AGE} and 120, with min_age <= max_age`);
  }
  return { min, max };
}

function optionalAge(v, field) {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < MIN_AGE || n > 120) throw new ValidationError(`${field} must be between ${MIN_AGE} and 120`);
  return n;
}

function httpUrl(v, field) {
  const s = str(v, field, { min: 1, max: 500 });
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new ValidationError(`${field} must be a full web address starting with https://`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new ValidationError(`${field} must be a full web address starting with https://`);
  }
  return u.href;
}

/** Ad campaigns created by admins. */
export function validateAd(body, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('advertiser')) out.advertiser = str(body.advertiser, 'advertiser', { min: 1, max: 80 });
  if (!partial || has('title')) out.title = str(body.title, 'title', { min: 1, max: 80 });
  if (!partial || has('body')) out.body = str(body.body, 'body', { max: 200, required: false });
  if (!partial || has('cta')) out.cta = str(body.cta, 'cta', { min: 1, max: 30 });
  if (!partial || has('url')) out.url = httpUrl(body.url, 'url');
  if (!partial || has('target_min_age')) out.target_min_age = optionalAge(body.target_min_age, 'target_min_age');
  if (!partial || has('target_max_age')) out.target_max_age = optionalAge(body.target_max_age, 'target_max_age');
  if (!partial || has('target_city')) {
    const c = body.target_city === null ? '' : str(body.target_city, 'target_city', { max: 80, required: false });
    out.target_city = c || null;
  }
  if (!partial || has('active')) {
    if (!partial && body.active === undefined) out.active = 1;
    else if (typeof body.active !== 'boolean') throw new ValidationError('active must be true or false');
    else out.active = body.active ? 1 : 0;
  }
  return out;
}

export const REMOVAL_KINDS = {
  delete_account: 'Delete my account and data',
  remove_photo: 'Remove a photo or profile that shows me',
  remove_info: 'Remove or correct specific information',
  other: 'Something else',
};

export function validateRemovalRequest(body) {
  const name = str(body.name, 'name', { min: 1, max: 100 });
  const email = validateEmail(body.email);
  if (typeof body.kind !== 'string' || !Object.hasOwn(REMOVAL_KINDS, body.kind)) {
    throw new ValidationError('choose what you want removed');
  }
  const details = str(body.details, 'details', { min: 10, max: 2000 });
  if (body.confirm !== true) throw new ValidationError('please confirm the information is accurate');
  return { name, email, kind: body.kind, details };
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * The latest birthdate (YYYY-MM-DD) of someone who is at least `years` old on `now`.
 * Clamps to the end of the month, so Feb 29 maps to Feb 28 in non-leap years.
 */
export function latestBirthdateForAge(years, now = new Date()) {
  const y = now.getUTCFullYear() - years;
  const m = now.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const d = Math.min(now.getUTCDate(), lastDay);
  return `${String(y).padStart(4, '0')}-${pad(m + 1)}-${pad(d)}`;
}
