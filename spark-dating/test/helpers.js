import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { latestBirthdateForAge } from '../src/validate.js';

export function startServer(options = {}) {
  const db = options.db ?? openDb(':memory:');
  const app = createApp({
    authLimit: { max: 100_000, windowMs: 60_000 },
    formLimit: { max: 100_000, windowMs: 60_000 },
    ...options,
    db,
  });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        server,
        base: `http://127.0.0.1:${port}`,
        close: () => {
          server.close();
          db.close();
        },
      });
    });
  });
}

export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }

  async req(method, path, body, headers = {}, { redirect = 'follow' } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let payload;
    if (Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) {
      h['content-type'] ??= 'application/json';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const res = await fetch(this.base + path, { method, headers: h, body: payload, redirect });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (pair.slice(0, eq) === 'sid') this.cookie = pair.slice(eq + 1) ? pair : '';
    }
    const type = res.headers.get('content-type') || '';
    let data;
    if (type.includes('application/json')) data = await res.json();
    else if (type.startsWith('text/')) data = await res.text();
    else data = Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }

  get = (p, ...a) => this.req('GET', p, undefined, ...a);
  post = (p, b, ...a) => this.req('POST', p, b, ...a);
  patch = (p, b, ...a) => this.req('PATCH', p, b, ...a);
  put = (p, b, ...a) => this.req('PUT', p, b, ...a);
  del = (p, b, ...a) => this.req('DELETE', p, b, ...a);
}

/** A birthdate that makes someone exactly `age` today. */
export function birthdate(age) {
  const d = new Date(`${latestBirthdateForAge(age)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 10);
  return d.toISOString().slice(0, 10);
}

let counter = 0;
export async function register(base, overrides = {}) {
  const c = new Client(base);
  counter += 1;
  const body = {
    email: `person${counter}-${Math.random().toString(36).slice(2, 8)}@example.com`,
    password: 'correct horse battery',
    name: `Person${counter}`,
    birthdate: birthdate(25),
    gender: 'woman',
    interested_in: ['man'],
    city: 'London',
    bio: 'Hello',
    accept_terms: true,
    ...overrides,
  };
  const res = await c.post('/api/auth/register', body);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  c.user = res.data.user;
  c.email = body.email;
  c.password = body.password;
  return c;
}

export async function makeMatch(a, b) {
  const r1 = await a.post('/api/swipes', { target_id: b.user.id, liked: true });
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  const r2 = await b.post('/api/swipes', { target_id: a.user.id, liked: true });
  assert.equal(r2.status, 201, JSON.stringify(r2.data));
  assert.ok(r2.data.match, 'expected a match');
  return r2.data.match.id;
}

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
