import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed, DEMO_EMAIL, DEMO_PASSWORD } from '../src/seed.js';
import { ageFromBirthdate, latestBirthdateForAge } from '../src/validate.js';

// ---------- helpers ----------

function startServer(options = {}) {
  const db = openDb(':memory:');
  const app = createApp({ db, authLimit: { max: 10_000, windowMs: 60_000 }, ...options });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ db, server, base: `http://127.0.0.1:${port}` });
    });
  });
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }

  async req(method, path, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let payload;
    if (Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) {
      h['content-type'] ??= 'application/json';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const res = await fetch(this.base + path, { method, headers: h, body: payload });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (pair.slice(0, eq) === 'sid') this.cookie = pair.slice(eq + 1) ? pair : '';
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }

  get = (p, ...a) => this.req('GET', p, undefined, ...a);
  post = (p, b, ...a) => this.req('POST', p, b, ...a);
  patch = (p, b, ...a) => this.req('PATCH', p, b, ...a);
  put = (p, b, ...a) => this.req('PUT', p, b, ...a);
  del = (p, b, ...a) => this.req('DELETE', p, b, ...a);
}

let counter = 0;
function birthdate(age) {
  const d = new Date(`${latestBirthdateForAge(age)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 10);
  return d.toISOString().slice(0, 10);
}

async function register(base, overrides = {}) {
  const c = new Client(base);
  counter += 1;
  const body = {
    email: `user${counter}@example.com`,
    password: 'correct horse battery',
    name: `User ${counter}`,
    birthdate: birthdate(25),
    gender: 'woman',
    interested_in: ['man'],
    city: 'London',
    bio: 'Hi there',
    accept_terms: true,
    ...overrides,
  };
  const res = await c.post('/api/auth/register', body);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  c.user = res.data.user;
  c.password = body.password;
  return c;
}

async function makeMatch(a, b) {
  const r1 = await a.post('/api/swipes', { target_id: b.user.id, liked: true });
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  const r2 = await b.post('/api/swipes', { target_id: a.user.id, liked: true });
  assert.equal(r2.status, 201, JSON.stringify(r2.data));
  assert.ok(r2.data.match, 'expected a match');
  return r2.data.match.id;
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);

// ---------- unit tests ----------

describe('age helpers', () => {
  test('ageFromBirthdate counts birthdays correctly', () => {
    const now = new Date('2026-06-15T12:00:00Z');
    assert.equal(ageFromBirthdate('2008-06-15', now), 18);
    assert.equal(ageFromBirthdate('2008-06-16', now), 17);
    assert.equal(ageFromBirthdate('2000-01-01', now), 26);
  });

  test('ageFromBirthdate rejects impossible dates', () => {
    assert.equal(ageFromBirthdate('2001-02-29'), null);
    assert.equal(ageFromBirthdate('2000-13-01'), null);
    assert.equal(ageFromBirthdate('not-a-date'), null);
  });

  test('latestBirthdateForAge agrees with ageFromBirthdate, including leap days', () => {
    const days = ['2028-02-29', '2027-02-28', '2026-03-01', '2026-12-31', '2026-01-01'];
    for (const day of days) {
      const now = new Date(`${day}T12:00:00Z`);
      for (const years of [18, 19, 30, 121]) {
        const latest = latestBirthdateForAge(years, now);
        assert.equal(ageFromBirthdate(latest, now) >= years, true, `${day} ${years} ${latest}`);
        const next = new Date(`${latest}T00:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        assert.equal(ageFromBirthdate(next.toISOString().slice(0, 10), now), years - 1, `${day} ${years}`);
      }
    }
  });
});

// ---------- API tests ----------

describe('API', () => {
  let ctx;
  before(async () => {
    ctx = await startServer();
  });
  after(() => {
    ctx.server.close();
    ctx.db.close();
  });

  describe('registration and login', () => {
    test('registers, returns the private profile and sets an HttpOnly session cookie', async () => {
      const c = new Client(ctx.base);
      const res = await c.post('/api/auth/register', {
        email: '  Jamie@Example.COM ',
        password: 'longenough',
        name: 'Jamie',
        birthdate: birthdate(30),
        gender: 'man',
        interested_in: ['woman', 'woman'],
        accept_terms: true,
      });
      assert.equal(res.status, 201);
      assert.equal(res.data.user.email, 'jamie@example.com');
      assert.equal(res.data.user.age, 30);
      assert.deepEqual(res.data.user.interested_in, ['woman']);
      assert.equal(res.data.user.password_hash, undefined);
      const setCookie = res.headers.getSetCookie().join(';');
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      const me = await c.get('/api/me');
      assert.equal(me.status, 200);
      assert.equal(me.data.user.name, 'Jamie');
    });

    test('rejects people under 18, impossible dates and bad input', async () => {
      const c = new Client(ctx.base);
      const base = { email: 'kid@example.com', password: 'longenough', name: 'K', gender: 'man', interested_in: ['woman'], accept_terms: true };
      const cases = [
        [{ birthdate: birthdate(17) }, /18/],
        [{ birthdate: latestBirthdateForAge(18).replace(/^(\d{4})/, (y) => String(Number(y) + 1)) }, /18/],
        [{ birthdate: '2001-02-29' }, /real date/],
        [{ birthdate: '1990-1-1' }, /birthdate/],
        [{ birthdate: birthdate(30), email: 'nope' }, /email/],
        [{ birthdate: birthdate(30), password: 'short' }, /8 characters/],
        [{ birthdate: birthdate(30), gender: 'robot' }, /gender/],
        [{ birthdate: birthdate(30), interested_in: [] }, /interested_in/],
        [{ birthdate: birthdate(30), interested_in: 'woman' }, /interested_in/],
        [{ birthdate: birthdate(30), name: '   ' }, /name/],
        [{ birthdate: birthdate(30), bio: 'x'.repeat(501) }, /bio/],
        [{ birthdate: birthdate(30), name: { $ne: 1 } }, /name/],
      ];
      for (const [over, re] of cases) {
        const res = await c.post('/api/auth/register', { ...base, ...over });
        assert.equal(res.status, 400, `${JSON.stringify(over)} -> ${JSON.stringify(res.data)}`);
        assert.match(res.data.error, re);
      }
    });

    test('an exactly-18 birthday today is allowed', async () => {
      const res = await new Client(ctx.base).post('/api/auth/register', {
        email: 'eighteen@example.com',
        password: 'longenough',
        name: 'Eighteen',
        birthdate: latestBirthdateForAge(18),
        gender: 'nonbinary',
        interested_in: ['man'],
        accept_terms: true,
      });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      assert.equal(res.data.user.age, 18);
    });

    test('duplicate emails are rejected regardless of case', async () => {
      const a = await register(ctx.base, { email: 'dupe@example.com' });
      assert.ok(a.user.id);
      const c = new Client(ctx.base);
      const res = await c.post('/api/auth/register', {
        email: 'DUPE@example.com',
        password: 'longenough',
        name: 'Dupe',
        birthdate: birthdate(22),
        gender: 'man',
        interested_in: ['woman'],
        accept_terms: true,
      });
      assert.equal(res.status, 409);
    });

    test('login works, wrong password and unknown email give the same error', async () => {
      const a = await register(ctx.base, { email: 'login@example.com' });
      const c = new Client(ctx.base);
      const wrong = await c.post('/api/auth/login', { email: 'login@example.com', password: 'nope-nope' });
      const unknown = await c.post('/api/auth/login', { email: 'ghost@example.com', password: 'nope-nope' });
      assert.equal(wrong.status, 401);
      assert.equal(unknown.status, 401);
      assert.equal(wrong.data.error, unknown.data.error);
      assert.equal(c.cookie, '');

      const ok = await c.post('/api/auth/login', { email: 'LOGIN@example.com', password: a.password });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.user.id, a.user.id);
      assert.equal((await c.get('/api/me')).status, 200);
    });

    test('logout ends the session on the server', async () => {
      const a = await register(ctx.base);
      const stolen = a.cookie;
      const out = await a.post('/api/auth/logout');
      assert.equal(out.status, 204);
      assert.equal((await a.get('/api/me')).status, 401);
      const replay = await new Client(ctx.base).get('/api/me', { cookie: stolen });
      assert.equal(replay.status, 401);
    });

    test('protected routes need a session', async () => {
      const c = new Client(ctx.base);
      for (const [m, p] of [
        ['GET', '/api/me'],
        ['GET', '/api/discover'],
        ['GET', '/api/matches'],
        ['POST', '/api/swipes'],
        ['GET', '/api/users/1/photo'],
      ]) {
        const res = await c.req(m, p, m === 'POST' ? {} : undefined);
        assert.equal(res.status, 401, `${m} ${p}`);
      }
      const forged = await c.get('/api/me', { cookie: 'sid=not-a-real-token' });
      assert.equal(forged.status, 401);
    });

    test('invalid JSON gets a clean 400', async () => {
      const res = await new Client(ctx.base).post('/api/auth/login', '{"email":', { 'content-type': 'application/json' });
      assert.equal(res.status, 400);
      assert.equal(res.data.error, 'request body is not valid JSON');
    });
  });

  describe('profile', () => {
    test('can update some fields and the rest stay the same', async () => {
      const a = await register(ctx.base, { city: 'Leeds' });
      const res = await a.patch('/api/me', { bio: 'New bio', interested_in: ['man', 'nonbinary'] });
      assert.equal(res.status, 200);
      assert.equal(res.data.user.bio, 'New bio');
      assert.equal(res.data.user.city, 'Leeds');
      assert.deepEqual(res.data.user.interested_in, ['man', 'nonbinary']);
    });

    test('rejects unknown-only updates, invalid values and changing birthdate to under 18', async () => {
      const a = await register(ctx.base);
      assert.equal((await a.patch('/api/me', { email: 'x@y.z' })).status, 400);
      assert.equal((await a.patch('/api/me', { gender: 'other' })).status, 400);
      assert.equal((await a.patch('/api/me', { birthdate: birthdate(16) })).status, 400);
      const me = await a.get('/api/me');
      assert.equal(me.data.user.age, 25);
    });

    test('changing password logs out other sessions', async () => {
      const a = await register(ctx.base, { email: 'pw@example.com' });
      const other = new Client(ctx.base);
      await other.post('/api/auth/login', { email: 'pw@example.com', password: a.password });
      assert.equal((await other.get('/api/me')).status, 200);

      const bad = await a.put('/api/me/password', { current_password: 'wrong', new_password: 'newpassword1' });
      assert.equal(bad.status, 403);

      const ok = await a.put('/api/me/password', { current_password: a.password, new_password: 'newpassword1' });
      assert.equal(ok.status, 204);
      assert.equal((await a.get('/api/me')).status, 200, 'current device stays logged in');
      assert.equal((await other.get('/api/me')).status, 401, 'other device is logged out');
      const relog = await new Client(ctx.base).post('/api/auth/login', { email: 'pw@example.com', password: 'newpassword1' });
      assert.equal(relog.status, 200);
    });

    test('photo upload accepts real images only and serves them back', async () => {
      const a = await register(ctx.base);
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });

      const fake = await a.put('/api/me/photo', Buffer.from('<script>alert(1)</script>'.padEnd(64, ' ')), {
        'content-type': 'image/png',
      });
      assert.equal(fake.status, 415);

      const wrongType = await a.put('/api/me/photo', JPEG, { 'content-type': 'text/html' });
      assert.equal(wrongType.status, 415);

      const up = await a.put('/api/me/photo', PNG, { 'content-type': 'image/jpeg' });
      assert.equal(up.status, 200);
      assert.match(up.data.photo_url, new RegExp(`^/api/users/${a.user.id}/photo\\?v=\\d+$`));

      const got = await b.get(up.data.photo_url);
      assert.equal(got.status, 200);
      assert.equal(got.headers.get('content-type'), 'image/png', 'type is detected from the bytes, not the header');
      assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(got.data.equals(PNG));

      const me = await a.get('/api/me');
      assert.equal(me.data.user.photo_url, up.data.photo_url);

      const tooBig = await a.put('/api/me/photo', Buffer.concat([JPEG, Buffer.alloc(3 * 1024 * 1024)]), {
        'content-type': 'image/jpeg',
      });
      assert.equal(tooBig.status, 413);

      assert.equal((await a.del('/api/me/photo')).status, 204);
      assert.equal((await b.get(`/api/users/${a.user.id}/photo`)).status, 404);
      assert.equal((await a.get('/api/me')).data.user.photo_url, null);
    });
  });

  describe('discovery, swiping and matching', () => {
    test('only shows people whose preferences match both ways', async () => {
      const me = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const fits = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const wrongGender = await register(ctx.base, { gender: 'woman', interested_in: ['woman'] });
      const notIntoMe = await register(ctx.base, { gender: 'man', interested_in: ['man'] });

      const res = await me.get('/api/discover');
      assert.equal(res.status, 200);
      const ids = res.data.profiles.map((p) => p.id);
      assert.ok(ids.includes(fits.user.id));
      assert.ok(!ids.includes(me.user.id), 'never shows yourself');
      assert.ok(!ids.includes(wrongGender.user.id));
      assert.ok(!ids.includes(notIntoMe.user.id));

      const card = res.data.profiles.find((p) => p.id === fits.user.id);
      assert.deepEqual(Object.keys(card).sort(), ['age', 'bio', 'city', 'gender', 'id', 'name', 'photo_url', 'super_liked_me']);
    });

    test('age filters work and are validated', async () => {
      const me = await register(ctx.base, { gender: 'nonbinary', interested_in: ['nonbinary'] });
      const young = await register(ctx.base, { gender: 'nonbinary', interested_in: ['nonbinary'], birthdate: birthdate(21) });
      const old = await register(ctx.base, { gender: 'nonbinary', interested_in: ['nonbinary'], birthdate: birthdate(45) });

      const ids = async (qs) => (await me.get(`/api/discover${qs}`)).data.profiles.map((p) => p.id);
      assert.deepEqual(new Set(await ids('?min_age=40')), new Set([old.user.id]));
      assert.deepEqual(new Set(await ids('?max_age=21')), new Set([young.user.id]));
      assert.deepEqual(new Set(await ids('?min_age=21&max_age=21')), new Set([young.user.id]));
      assert.equal((await ids('?min_age=22&max_age=44')).length, 0);
      for (const qs of ['?min_age=17', '?max_age=121', '?min_age=30&max_age=20', '?min_age=abc', '?min_age=1&min_age=2']) {
        assert.equal((await me.get(`/api/discover${qs}`)).status, 400, qs);
      }
    });

    test('mutual likes create exactly one match; passes and one-way likes do not', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const c = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });

      const like = await a.post('/api/swipes', { target_id: b.user.id, liked: true });
      assert.equal(like.status, 201);
      assert.equal(like.data.match, null);

      const again = await a.post('/api/swipes', { target_id: b.user.id, liked: false });
      assert.equal(again.status, 409);

      const back = await b.post('/api/swipes', { target_id: a.user.id, liked: true });
      assert.equal(back.status, 201);
      assert.ok(back.data.match.id);
      assert.equal(back.data.match.user.id, a.user.id);
      assert.equal(back.data.match.user.email, undefined, 'never leaks email');

      await c.post('/api/swipes', { target_id: a.user.id, liked: true });
      const pass = await a.post('/api/swipes', { target_id: c.user.id, liked: false });
      assert.equal(pass.data.match, null);

      const aMatches = (await a.get('/api/matches')).data.matches;
      assert.equal(aMatches.length, 1);
      assert.equal(aMatches[0].user.id, b.user.id);
      assert.equal(aMatches[0].last_message, null);
      const bMatches = (await b.get('/api/matches')).data.matches;
      assert.equal(bMatches.length, 1);
      assert.equal(bMatches[0].id, aMatches[0].id);

      const seen = (await a.get('/api/discover')).data.profiles.map((p) => p.id);
      assert.ok(!seen.includes(b.user.id) && !seen.includes(c.user.id), 'swiped people do not come back');
    });

    test('swipe input is validated', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const wrong = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      assert.equal((await a.post('/api/swipes', { target_id: a.user.id, liked: true })).status, 400);
      assert.equal((await a.post('/api/swipes', { target_id: 'abc', liked: true })).status, 400);
      assert.equal((await a.post('/api/swipes', { target_id: 1.5, liked: true })).status, 400);
      assert.equal((await a.post('/api/swipes', { target_id: wrong.user.id, liked: 'yes' })).status, 400);
      assert.equal((await a.post('/api/swipes', { target_id: 999999, liked: true })).status, 404);
      assert.equal(
        (await a.post('/api/swipes', { target_id: wrong.user.id, liked: true })).status,
        404,
        'cannot like someone outside your mutual preferences via the API',
      );
      assert.equal((await a.post('/api/swipes', [1, 2])).status, 400);
    });
  });

  describe('messaging', () => {
    test('matched people can chat and poll for new messages', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);

      const first = await a.post(`/api/matches/${matchId}/messages`, { body: '  Hey there!  ' });
      assert.equal(first.status, 201);
      assert.equal(first.data.message.body, 'Hey there!');
      assert.equal(first.data.message.mine, true);

      const html = '<img src=x onerror=alert(1)>';
      const second = await b.post(`/api/matches/${matchId}/messages`, { body: html });
      assert.equal(second.data.message.body, html, 'stored as plain text, rendered with textContent');

      const all = await b.get(`/api/matches/${matchId}/messages`);
      assert.deepEqual(
        all.data.messages.map((m) => [m.body, m.mine]),
        [
          ['Hey there!', false],
          [html, true],
        ],
      );

      const newer = await a.get(`/api/matches/${matchId}/messages?after=${first.data.message.id}`);
      assert.deepEqual(newer.data.messages.map((m) => m.id), [second.data.message.id]);

      const list = await a.get('/api/matches');
      assert.equal(list.data.matches[0].last_message.body, html);
      assert.equal(list.data.matches[0].last_message.mine, false);

      const one = await a.get(`/api/matches/${matchId}`);
      assert.equal(one.data.match.user.id, b.user.id);
    });

    test('messages are validated', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      assert.equal((await a.post(`/api/matches/${matchId}/messages`, { body: '   ' })).status, 400);
      assert.equal((await a.post(`/api/matches/${matchId}/messages`, { body: 'x'.repeat(1001) })).status, 400);
      assert.equal((await a.post(`/api/matches/${matchId}/messages`, { body: 42 })).status, 400);
      assert.equal((await a.get(`/api/matches/${matchId}/messages?after=-1`)).status, 400);
      assert.equal((await a.get(`/api/matches/${matchId}/messages?after=abc`)).status, 400);
      assert.equal((await a.post(`/api/matches/${matchId}/messages`, { body: 'x'.repeat(1000) })).status, 201);
    });

    test('outsiders cannot read, write or delete someone else’s conversation', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const eve = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      await a.post(`/api/matches/${matchId}/messages`, { body: 'secret' });

      assert.equal((await eve.get(`/api/matches/${matchId}`)).status, 404);
      assert.equal((await eve.get(`/api/matches/${matchId}/messages`)).status, 404);
      assert.equal((await eve.post(`/api/matches/${matchId}/messages`, { body: 'hi' })).status, 404);
      assert.equal((await eve.del(`/api/matches/${matchId}`)).status, 404);
      assert.equal((await a.get(`/api/matches/${matchId}/messages`)).data.messages.length, 1);
    });

    test('a one-way like cannot be used to message', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      await a.post('/api/swipes', { target_id: b.user.id, liked: true });
      assert.equal((await a.get('/api/matches')).data.matches.length, 0);
    });

    test('unmatching deletes the conversation for both people', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      await a.post(`/api/matches/${matchId}/messages`, { body: 'hi' });
      assert.equal((await b.del(`/api/matches/${matchId}`)).status, 204);
      assert.equal((await a.get(`/api/matches/${matchId}/messages`)).status, 404);
      assert.equal((await a.get('/api/matches')).data.matches.length, 0);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE match_id = ?').get(matchId).n, 0);
    });
  });

  describe('safety', () => {
    test('blocking removes the match and hides both people from each other', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      await b.put('/api/me/photo', JPEG, { 'content-type': 'image/jpeg' });

      assert.equal((await a.post('/api/blocks', { user_id: b.user.id })).status, 201);
      assert.equal((await a.post('/api/blocks', { user_id: b.user.id })).status, 201, 'blocking twice is fine');

      assert.equal((await a.get(`/api/matches/${matchId}`)).status, 404);
      assert.equal((await b.get(`/api/matches/${matchId}/messages`)).status, 404);
      assert.equal((await b.post(`/api/matches/${matchId}/messages`, { body: 'hello?' })).status, 404);
      assert.equal((await a.get(`/api/users/${b.user.id}/photo`)).status, 404);
      assert.equal((await b.get(`/api/users/${a.user.id}/photo`)).status, 404);
      assert.equal((await b.post('/api/swipes', { target_id: a.user.id, liked: true })).status, 404);
    });

    test('blocked people disappear from discovery both ways', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['nonbinary'] });
      const b = await register(ctx.base, { gender: 'nonbinary', interested_in: ['woman'] });
      assert.ok((await a.get('/api/discover')).data.profiles.some((p) => p.id === b.user.id));
      await b.post('/api/blocks', { user_id: a.user.id });
      assert.ok(!(await a.get('/api/discover')).data.profiles.some((p) => p.id === b.user.id));
      assert.ok(!(await b.get('/api/discover')).data.profiles.some((p) => p.id === a.user.id));
    });

    test('reporting stores the report and blocks the person', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'] });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      assert.equal((await a.post('/api/reports', { user_id: b.user.id, reason: 'x' })).status, 400);
      const res = await a.post('/api/reports', { user_id: b.user.id, reason: 'Rude messages' });
      assert.equal(res.status, 201);
      const row = ctx.db.prepare('SELECT * FROM reports WHERE reporter_id = ?').get(a.user.id);
      assert.equal(row.reported_id, b.user.id);
      assert.equal(row.reason, 'Rude messages');
      assert.equal((await a.get(`/api/matches/${matchId}`)).status, 404);
    });

    test('cannot block or report yourself or nobody', async () => {
      const a = await register(ctx.base);
      assert.equal((await a.post('/api/blocks', { user_id: a.user.id })).status, 400);
      assert.equal((await a.post('/api/blocks', { user_id: 999999 })).status, 404);
      assert.equal((await a.post('/api/reports', { user_id: a.user.id, reason: 'hmm hmm' })).status, 400);
    });

    test('deleting an account needs the password and removes everything', async () => {
      const a = await register(ctx.base, { gender: 'woman', interested_in: ['man'], email: 'bye@example.com' });
      const b = await register(ctx.base, { gender: 'man', interested_in: ['woman'] });
      const matchId = await makeMatch(a, b);
      await a.post(`/api/matches/${matchId}/messages`, { body: 'hi' });

      assert.equal((await a.del('/api/me', { password: 'wrong' })).status, 403);
      assert.equal((await a.del('/api/me', { password: a.password })).status, 204);
      assert.equal((await a.get('/api/me')).status, 401);
      assert.equal((await b.get('/api/matches')).data.matches.length, 0);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(a.user.id).n, 0);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(a.user.id).n, 0);
      const relog = await new Client(ctx.base).post('/api/auth/login', { email: 'bye@example.com', password: a.password });
      assert.equal(relog.status, 401);
    });
  });

  describe('web security', () => {
    test('blocks cross-site writes but allows same-origin ones', async () => {
      const a = await register(ctx.base);
      const evil = await a.patch('/api/me', { bio: 'pwned' }, { origin: 'https://evil.example' });
      assert.equal(evil.status, 403);
      const fetchMeta = await a.patch('/api/me', { bio: 'pwned' }, { 'sec-fetch-site': 'cross-site' });
      assert.equal(fetchMeta.status, 403);
      const garbage = await a.patch('/api/me', { bio: 'pwned' }, { origin: 'null' });
      assert.equal(garbage.status, 403);
      const same = await a.patch('/api/me', { bio: 'fine' }, { origin: ctx.base });
      assert.equal(same.status, 200);
      assert.equal(same.data.user.bio, 'fine');
    });

    test('sends security headers and serves the app', async () => {
      const res = await fetch(`${ctx.base}/`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/html/);
      assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.equal(res.headers.get('x-powered-by'), null);
      const html = await res.text();
      assert.match(html, /<script type="module" src="\/app.js">/);
      for (const asset of ['/app.js', '/styles.css', '/favicon.svg']) {
        assert.equal((await fetch(`${ctx.base}${asset}`)).status, 200, asset);
      }
    });

    test('API responses are not cached and unknown routes 404 as JSON', async () => {
      const a = await register(ctx.base);
      const me = await a.get('/api/me');
      assert.equal(me.headers.get('cache-control'), 'no-store');
      const missing = await a.get('/api/nope');
      assert.equal(missing.status, 404);
      assert.equal(missing.data.error, 'not found');
    });
  });
});

describe('rate limiting', () => {
  let ctx;
  before(async () => {
    ctx = await startServer({ authLimit: { max: 3, windowMs: 60_000 } });
  });
  after(() => {
    ctx.server.close();
    ctx.db.close();
  });

  test('too many login attempts get a 429', async () => {
    const c = new Client(ctx.base);
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await c.post('/api/auth/login', { email: 'a@b.co', password: 'whatever1' })).status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
  });
});

describe('seed data', () => {
  test('seeding is repeatable and the demo account gets matches when liking back', async () => {
    const ctx = await startServer();
    try {
      const first = seed(ctx.db);
      const second = seed(ctx.db);
      assert.equal(first.demoId, second.demoId);
      assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 13);

      const demo = new Client(ctx.base);
      const login = await demo.post('/api/auth/login', { email: DEMO_EMAIL, password: DEMO_PASSWORD });
      assert.equal(login.status, 200);
      const { profiles } = (await demo.get('/api/discover')).data;
      assert.ok(profiles.length >= 6);
      const alex = profiles.find((p) => p.name === 'Alex');
      const res = await demo.post('/api/swipes', { target_id: alex.id, liked: true });
      assert.ok(res.data.match, 'Alex already liked the demo account');
    } finally {
      ctx.server.close();
      ctx.db.close();
    }
  });
});
