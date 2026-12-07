import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { runRetention } from '../src/app.js';
import { signStripePayload } from '../src/payments.js';
import { ENERGY_MAX, ENERGY_REFILL_MS, WELCOME_COINS, SUPER_LIKE_COINS } from '../src/economy.js';
import { startServer, Client, register, makeMatch, birthdate, JPEG } from './helpers.js';

const ADMIN_EMAIL = 'boss@example.com';
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

let clock = Date.now();
let ctx;
let admin;

before(async () => {
  ctx = await startServer({
    now: () => clock,
    adminEmails: [ADMIN_EMAIL],
    legal: { operator: '<b>Acme Dating Ltd</b>', contactEmail: 'privacy@acme.test', effectiveDate: '1 January 2027' },
  });
  admin = await register(ctx.base, { email: ADMIN_EMAIL, name: 'Boss', birthdate: birthdate(40) });
});
after(() => ctx.close());

const man = (o = {}) => register(ctx.base, { gender: 'man', interested_in: ['woman'], ...o });
const woman = (o = {}) => register(ctx.base, { gender: 'woman', interested_in: ['man'], ...o });
const swipeCount = (userId) => ctx.db.prepare('SELECT COUNT(*) AS n FROM swipes WHERE user_id = ?').get(userId).n;

// ---------------------------------------------------------------------------

describe('energy and coins', () => {
  test('new accounts start with full energy and welcome coins', async () => {
    const me = await woman();
    const { wallet } = me.user;
    assert.equal(wallet.coins, WELCOME_COINS);
    assert.equal(wallet.energy, ENERGY_MAX);
    assert.equal(wallet.energy_max, ENERGY_MAX);
    assert.equal(wallet.energy_next_at, null);
    assert.equal(wallet.unlimited, false);
  });

  test('likes cost energy, passes are free, and energy refills over time', async () => {
    const me = await woman();
    const men = [];
    for (let i = 0; i < ENERGY_MAX + 3; i += 1) men.push(await man());

    const first = await me.post('/api/swipes', { target_id: men[0].user.id, liked: true });
    assert.equal(first.data.wallet.energy, ENERGY_MAX - 1);
    assert.equal(first.data.wallet.energy_next_at, clock + ENERGY_REFILL_MS);

    for (let i = 1; i < ENERGY_MAX; i += 1) {
      const r = await me.post('/api/swipes', { target_id: men[i].user.id, liked: true });
      assert.equal(r.status, 201);
    }
    const empty = await me.post('/api/swipes', { target_id: men[ENERGY_MAX].user.id, liked: true });
    assert.equal(empty.status, 402);
    assert.equal(empty.data.code, 'no_energy');
    assert.equal(swipeCount(me.user.id), ENERGY_MAX, 'the failed like was not saved');

    const pass = await me.post('/api/swipes', { target_id: men[ENERGY_MAX].user.id, liked: false });
    assert.equal(pass.status, 201, 'passing is always free');

    clock += ENERGY_REFILL_MS;
    assert.equal((await me.get('/api/me')).data.user.wallet.energy, 1);
    const again = await me.post('/api/swipes', { target_id: men[ENERGY_MAX + 1].user.id, liked: true });
    assert.equal(again.status, 201);
    assert.equal(again.data.wallet.energy, 0);

    clock += ENERGY_REFILL_MS * (ENERGY_MAX + 5);
    assert.equal((await me.get('/api/me')).data.user.wallet.energy, ENERGY_MAX, 'never refills past the maximum');
  });

  test('refilling energy costs coins and is refused when not needed', async () => {
    const me = await woman();
    const target = await man();
    assert.equal((await me.post('/api/store/spend', { item: 'energy_refill' })).status, 400, 'already full');
    await me.post('/api/swipes', { target_id: target.user.id, liked: true });

    const poor = await me.post('/api/store/spend', { item: 'energy_refill' });
    assert.equal(poor.status, 402);
    assert.equal(poor.data.code, 'no_coins');

    await me.post('/api/store/checkout', { product: 'coins_100' });
    const ok = await me.post('/api/store/spend', { item: 'energy_refill' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.wallet.energy, ENERGY_MAX);
    assert.equal(ok.data.wallet.coins, WELCOME_COINS + 100 - 40);
    assert.equal((await me.post('/api/store/spend', { item: 'nope' })).status, 400);
  });

  test('Super Likes cost coins, put you first and show a star', async () => {
    const viewer = await man({ birthdate: birthdate(71) });
    const fan = await woman({ birthdate: birthdate(72) });
    const other = await woman({ birthdate: birthdate(72) });
    assert.equal(other.user.id > 0, true);

    const notLike = await fan.post('/api/swipes', { target_id: viewer.user.id, liked: false, super: true });
    assert.equal(notLike.status, 400);

    const r = await fan.post('/api/swipes', { target_id: viewer.user.id, liked: true, super: true });
    assert.equal(r.status, 201);
    assert.equal(r.data.wallet.coins, WELCOME_COINS - SUPER_LIKE_COINS);
    assert.equal(r.data.wallet.energy, ENERGY_MAX, 'Super Likes use coins, not energy');

    const { profiles } = (await viewer.get('/api/discover?min_age=72&max_age=72')).data;
    assert.equal(profiles[0].id, fan.user.id);
    assert.equal(profiles[0].super_liked_me, true);
    assert.equal(profiles.find((p) => p.id === other.user.id).super_liked_me, false);

    const broke = await woman({ birthdate: birthdate(72) });
    await broke.post('/api/swipes', { target_id: other.user.id, liked: false }).catch(() => {});
    const before = swipeCount(broke.user.id);
    await ctx.db.prepare('UPDATE users SET coins = 10 WHERE id = ?').run(broke.user.id);
    const fail = await broke.post('/api/swipes', { target_id: viewer.user.id, liked: true, super: true });
    assert.equal(fail.status, 402);
    assert.equal(fail.data.code, 'no_coins');
    assert.equal(swipeCount(broke.user.id), before);
  });

  test('discovery can be limited to people with a photo', async () => {
    const viewer = await man({ birthdate: birthdate(64) });
    const withPhoto = await woman({ birthdate: birthdate(65) });
    const without = await woman({ birthdate: birthdate(65) });
    await withPhoto.put('/api/me/photo', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 3)]), { 'content-type': 'image/png' });
    const ids = async (qs) => (await viewer.get(`/api/discover?min_age=65&max_age=65${qs}`)).data.profiles.map((p) => p.id);
    assert.deepEqual(new Set(await ids('')), new Set([withPhoto.user.id, without.user.id]));
    assert.deepEqual(await ids('&photos=1'), [withPhoto.user.id]);
    assert.equal((await viewer.get('/api/discover?photos=yes')).status, 400);
  });

  test('a Boost puts you at the top of discovery', async () => {
    const viewer = await register(ctx.base, { gender: 'nonbinary', interested_in: ['nonbinary'], birthdate: birthdate(60) });
    const people = [];
    for (let i = 0; i < 6; i += 1) {
      people.push(await register(ctx.base, { gender: 'nonbinary', interested_in: ['nonbinary'], birthdate: birthdate(61) }));
    }
    const booster = people[5];
    await booster.post('/api/store/checkout', { product: 'coins_100' });
    const boost = await booster.post('/api/store/spend', { item: 'boost' });
    assert.equal(boost.status, 200);
    assert.equal(boost.data.wallet.boost_until, clock + 30 * MIN);

    for (let i = 0; i < 5; i += 1) {
      const { profiles } = (await viewer.get('/api/discover?min_age=61&max_age=61')).data;
      assert.equal(profiles.length, 6);
      assert.equal(profiles[0].id, booster.user.id);
    }
    clock += 31 * MIN;
    assert.equal((await booster.get('/api/me')).data.user.wallet.boost_until, null, 'boost wears off');
  });
});

// ---------------------------------------------------------------------------

describe('store and Spark Plus', () => {
  test('lists products with prices in pounds', async () => {
    const me = await woman();
    const res = await me.get('/api/store');
    assert.equal(res.data.mode, 'demo');
    assert.deepEqual(res.data.products.map((p) => p.id), ['coins_100', 'coins_550', 'coins_1200', 'plus_month']);
    assert.equal(res.data.products[1].price_label, '£4.99');
    for (const bad of ['nope', '__proto__', 'toString', 42, null]) {
      assert.equal((await me.post('/api/store/checkout', { product: bad })).status, 400, String(bad));
    }
  });

  test('Plus gives unlimited likes, no ads and shows who liked you', async () => {
    const me = await woman({ birthdate: birthdate(80) });
    const admirers = [await man({ birthdate: birthdate(81) }), await man({ birthdate: birthdate(81) })];
    await admirers[0].post('/api/swipes', { target_id: me.user.id, liked: true });
    await admirers[1].post('/api/swipes', { target_id: me.user.id, liked: true, super: true });

    const locked = await me.get('/api/likes');
    assert.equal(locked.data.count, 2);
    assert.equal(locked.data.unlocked, false);
    assert.deepEqual(locked.data.profiles, []);
    assert.ok(!JSON.stringify(locked.data).includes(admirers[0].user.name), 'names never reach free users');

    const buy = await me.post('/api/store/checkout', { product: 'plus_month' });
    assert.equal(buy.status, 200);
    assert.equal(buy.data.wallet.unlimited, true);
    assert.equal(buy.data.wallet.plus_until, clock + 30 * DAY);

    const open = await me.get('/api/likes');
    assert.equal(open.data.unlocked, true);
    assert.deepEqual(open.data.profiles.map((p) => p.id), [admirers[1].user.id, admirers[0].user.id], 'Super Likes first');
    assert.equal(open.data.profiles[0].super_liked_me, true);

    // liking back from the list makes a match, and costs no energy
    const back = await me.post('/api/swipes', { target_id: admirers[0].user.id, liked: true });
    assert.ok(back.data.match);
    assert.equal(back.data.wallet.energy, ENERGY_MAX);
    assert.equal((await me.get('/api/likes')).data.count, 1);

    assert.equal((await me.get('/api/ads/next?placement=discover')).data.ad, null);
    assert.equal((await me.get('/api/discover')).data.ads_every, null);
    assert.equal((await me.post('/api/store/spend', { item: 'energy_refill' })).status, 400);

    // buying again extends it
    await me.post('/api/store/checkout', { product: 'plus_month' });
    assert.equal((await me.get('/api/me')).data.user.wallet.plus_until, clock + 60 * DAY);
    clock += 61 * DAY;
    assert.equal((await me.get('/api/me')).data.user.wallet.unlimited, false, 'Plus runs out');
  });

  test('blocked admirers are left out of the likes count', async () => {
    const me = await woman({ birthdate: birthdate(82) });
    const fan = await man({ birthdate: birthdate(83) });
    await fan.post('/api/swipes', { target_id: me.user.id, liked: true });
    assert.equal((await me.get('/api/likes')).data.count, 1);
    await me.post('/api/blocks', { user_id: fan.user.id });
    assert.equal((await me.get('/api/likes')).data.count, 0);
  });
});

describe('real payments through Stripe', () => {
  let stripe;
  let pay;
  const calls = [];
  let failNext = false;
  const SECRET = 'whsec_test_secret';

  before(async () => {
    stripe = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        calls.push({ url: req.url, auth: req.headers.authorization, body: new URLSearchParams(body) });
        if (failNext) {
          failNext = false;
          res.writeHead(500, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'boom' } }));
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: `cs_test_${calls.length}`, url: `https://checkout.stripe.test/cs_test_${calls.length}` }));
      });
    });
    await new Promise((r) => stripe.listen(0, '127.0.0.1', r));
    pay = await startServer({
      payments: {
        stripeSecretKey: 'sk_test_123',
        stripeWebhookSecret: SECRET,
        stripeApiBase: `http://127.0.0.1:${stripe.address().port}`,
      },
      publicUrl: 'https://spark.example',
    });
  });
  after(() => {
    pay.close();
    stripe.close();
  });

  const hook = (client, event, { secret = SECRET, timestamp } = {}) => {
    const raw = Buffer.from(JSON.stringify(event));
    return client.post('/api/stripe/webhook', raw, {
      'content-type': 'application/json',
      'stripe-signature': signStripePayload(raw, secret, timestamp),
    });
  };
  const paidEvent = (id, userId, product, amount) => ({
    type: 'checkout.session.completed',
    data: { object: { id, payment_status: 'paid', amount_total: amount, currency: 'gbp', metadata: { user_id: String(userId), product } } },
  });

  test('checkout sends the right order to Stripe and returns its page', async () => {
    const me = await register(pay.base);
    const res = await me.post('/api/store/checkout', { product: 'coins_550' });
    assert.equal(res.status, 200);
    assert.match(res.data.url, /^https:\/\/checkout\.stripe\.test\//);
    const call = calls.at(-1);
    assert.equal(call.url, '/v1/checkout/sessions');
    assert.equal(call.auth, 'Bearer sk_test_123');
    assert.equal(call.body.get('line_items[0][price_data][unit_amount]'), '499');
    assert.equal(call.body.get('line_items[0][price_data][currency]'), 'gbp');
    assert.equal(call.body.get('metadata[user_id]'), String(me.user.id));
    assert.equal(call.body.get('metadata[product]'), 'coins_550');
    assert.equal(call.body.get('success_url'), 'https://spark.example/#/store/paid');
    assert.equal((await me.get('/api/me')).data.user.wallet.coins, WELCOME_COINS, 'nothing granted before payment');

    failNext = true;
    const down = await me.post('/api/store/checkout', { product: 'coins_100' });
    assert.equal(down.status, 502);
  });

  test('a signed webhook grants the purchase exactly once', async () => {
    const me = await register(pay.base);
    const stranger = new Client(pay.base);
    const event = paidEvent('cs_live_1', me.user.id, 'coins_550', 499);
    assert.equal((await hook(stranger, event)).status, 200);
    assert.equal((await hook(stranger, event)).status, 200);
    assert.equal((await me.get('/api/me')).data.user.wallet.coins, WELCOME_COINS + 550);
    assert.equal(pay.db.prepare("SELECT COUNT(*) AS n FROM purchases WHERE provider_ref = 'cs_live_1'").get().n, 1);
  });

  test('forged, stale or mismatched webhooks grant nothing', async () => {
    const me = await register(pay.base);
    const c = new Client(pay.base);
    assert.equal((await hook(c, paidEvent('cs_bad_1', me.user.id, 'coins_1200', 999), { secret: 'wrong' })).status, 400);
    const old = Math.floor(Date.now() / 1000) - 3600;
    assert.equal((await hook(c, paidEvent('cs_bad_2', me.user.id, 'coins_1200', 999), { timestamp: old })).status, 400);
    assert.equal((await hook(c, paidEvent('cs_bad_3', me.user.id, 'coins_1200', 1))).status, 200);
    assert.equal((await hook(c, paidEvent('cs_bad_4', me.user.id, '__proto__', 999))).status, 200);
    const unpaid = paidEvent('cs_bad_5', me.user.id, 'coins_1200', 999);
    unpaid.data.object.payment_status = 'unpaid';
    assert.equal((await hook(c, unpaid)).status, 200);
    const noSig = await c.post('/api/stripe/webhook', Buffer.from('{}'), { 'content-type': 'application/json' });
    assert.equal(noSig.status, 400);
    assert.equal((await me.get('/api/me')).data.user.wallet.coins, WELCOME_COINS);
  });

  test('the webhook is switched off in demo mode', async () => {
    const res = await new Client(ctx.base).post('/api/stripe/webhook', Buffer.from('{}'), { 'content-type': 'application/json' });
    assert.equal(res.status, 404);
  });
});

// ---------------------------------------------------------------------------

describe('ads', () => {
  let open;
  let targeted;

  before(async () => {
    open = (await admin.post('/api/admin/ads', { advertiser: 'Café', title: 'Coffee', cta: 'Go', url: 'https://example.com/a' })).data.ad;
    targeted = (
      await admin.post('/api/admin/ads', {
        advertiser: 'Leeds Gym',
        title: 'Join',
        cta: 'Go',
        url: 'https://example.com/b',
        target_min_age: 20,
        target_max_age: 30,
        target_city: 'leeds',
      })
    ).data.ad;
  });

  const servedIds = async (client, n) => {
    const ids = new Set();
    for (let i = 0; i < n; i += 1) ids.add((await client.get('/api/ads/next?placement=discover')).data.ad?.id);
    return ids;
  };

  test('without consent only untargeted ads are shown; with consent, age and city are used', async () => {
    const me = await woman({ city: 'Leeds', birthdate: birthdate(25) });
    assert.equal(me.user.consent_ads, false, 'off by default');
    const without = await servedIds(me, 25);
    assert.ok(!without.has(targeted.id));

    const on = await me.patch('/api/me/privacy', { consent_ads: true });
    assert.equal(on.data.user.consent_ads, true);
    assert.ok((await servedIds(me, 60)).has(targeted.id));

    const elsewhere = await woman({ city: 'Bristol', birthdate: birthdate(25) });
    await elsewhere.patch('/api/me/privacy', { consent_ads: true });
    assert.ok(!(await servedIds(elsewhere, 25)).has(targeted.id));
    const older = await woman({ city: 'Leeds', birthdate: birthdate(45) });
    await older.patch('/api/me/privacy', { consent_ads: true });
    assert.ok(!(await servedIds(older, 25)).has(targeted.id));
  });

  test('impressions and clicks are counted without storing who', async () => {
    const me = await woman();
    const before = (await admin.get('/api/admin/ads')).data.ads.find((a) => a.id === open.id);
    const served = (await me.get('/api/ads/next?placement=matches')).data.ad;
    assert.ok(served.click_url.startsWith(`/api/ads/${served.id}/click`));
    const click = await me.get(served.click_url, {}, { redirect: 'manual' });
    assert.equal(click.status, 302);
    assert.match(click.headers.get('location'), /^https:\/\/example\.com\//);

    const after = (await admin.get('/api/admin/ads')).data.ads.find((a) => a.id === served.id);
    if (served.id === open.id) {
      assert.equal(after.impressions, before.impressions + 1);
      assert.equal(after.clicks, before.clicks + 1);
    }
    const cols = ctx.db.prepare('PRAGMA table_info(ad_events)').all().map((c) => c.name);
    assert.ok(!cols.includes('user_id'));
    assert.equal((await me.get('/api/ads/next?placement=sidebar')).status, 400);
    assert.equal((await me.get('/api/ads/999999/click', {}, { redirect: 'manual' })).status, 404);
  });

  test('admins manage campaigns; input is checked', async () => {
    const me = await woman();
    assert.equal((await me.post('/api/admin/ads', { advertiser: 'x', title: 'x', cta: 'x', url: 'https://x.y' })).status, 403);
    assert.equal((await new Client(ctx.base).get('/api/admin/ads')).status, 401);
    const bad = [
      { url: 'javascript:alert(1)' },
      { url: 'not a url' },
      { target_min_age: 40, target_max_age: 30 },
      { target_min_age: 12 },
      { title: '' },
      { active: 'yes' },
    ];
    for (const b of bad) {
      const res = await admin.post('/api/admin/ads', { advertiser: 'A', title: 'T', cta: 'C', url: 'https://example.com', ...b });
      assert.equal(res.status, 400, JSON.stringify(b));
    }
    const off = await admin.patch(`/api/admin/ads/${targeted.id}`, { active: false });
    assert.equal(off.data.ad.active, false);
    assert.equal((await admin.patch(`/api/admin/ads/${targeted.id}`, { target_min_age: 35 })).status, 400, 'min above existing max');
    assert.equal((await admin.patch('/api/admin/ads/999999', { active: true })).status, 404);
  });

  test('the advertiser report is a CSV of totals that is safe to open in a spreadsheet', async () => {
    const evil = (await admin.post('/api/admin/ads', { advertiser: '=HYPERLINK("x")', title: 'Hi, "there"', cta: 'Go', url: 'https://example.com/e' })).data.ad;
    const me = await woman();
    for (let i = 0; i < 30; i += 1) await me.get('/api/ads/next?placement=discover');
    await me.get(`/api/ads/${evil.id}/click?p=discover`, {}, { redirect: 'manual' });
    const res = await admin.get('/api/admin/ads/report.csv');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    const lines = res.data.trim().split('\r\n');
    assert.equal(lines[0], 'date,ad_id,advertiser,ad_title,placement,impressions,clicks,ctr_percent');
    assert.ok(res.data.includes(`"'=HYPERLINK(""x"")"`), 'formula is neutralised');
    assert.ok(res.data.includes('"Hi, ""there"""'));
    assert.ok(!/@example\.com/.test(res.data), 'no personal data');
  });
});

// ---------------------------------------------------------------------------

describe('privacy controls', () => {
  test('analytics are off by default, never include message text, and are deleted on opt-out', async () => {
    const a = await woman();
    const b = await man();
    const count = (id) => ctx.db.prepare('SELECT COUNT(*) AS n FROM events WHERE user_id = ?').get(id).n;
    const matchId = await makeMatch(a, b);
    assert.equal(count(a.user.id), 0);

    await a.patch('/api/me/privacy', { consent_analytics: true });
    await a.post(`/api/matches/${matchId}/messages`, { body: 'top secret words' });
    const rows = ctx.db.prepare('SELECT name, props FROM events WHERE user_id = ?').all(a.user.id);
    assert.deepEqual(rows.map((r) => r.name), ['message_sent']);
    assert.ok(!rows.some((r) => r.props.includes('secret')));

    await a.patch('/api/me/privacy', { consent_analytics: false });
    assert.equal(count(a.user.id), 0);
    assert.equal((await a.patch('/api/me/privacy', { consent_ads: 'yes' })).status, 400);
    assert.equal((await a.patch('/api/me/privacy', {})).status, 400);
  });

  test('people can download everything Spark holds about them', async () => {
    const a = await woman();
    const b = await man();
    const matchId = await makeMatch(a, b);
    await b.post(`/api/matches/${matchId}/messages`, { body: 'hello from b' });
    await a.post('/api/store/checkout', { product: 'coins_100' });

    const res = await a.get('/api/me/export');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="spark-my-data.json"/);
    const data = JSON.parse(Buffer.isBuffer(res.data) ? res.data.toString() : JSON.stringify(res.data));
    assert.equal(data.account.email, a.email);
    assert.equal(data.swipes_you_made[0].user_id, b.user.id);
    assert.equal(data.matches.length, 1);
    assert.deepEqual(data.messages.map((m) => [m.body, m.sent_by_you]), [['hello from b', false]]);
    assert.equal(data.purchases[0].product, 'coins_100');
    const text = JSON.stringify(data);
    assert.ok(!text.includes('password'));
    assert.ok(!text.includes(b.email), "never includes other people's email addresses");
  });
});

// ---------------------------------------------------------------------------

describe('policies and removal requests', () => {
  test('Terms and Privacy Policy pages are served with the operator’s details, safely escaped', async () => {
    for (const page of ['/terms', '/privacy']) {
      const res = await fetch(ctx.base + page);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/html/);
      const html = await res.text();
      assert.ok(html.includes('&lt;b&gt;Acme Dating Ltd&lt;/b&gt;'));
      assert.ok(html.includes('privacy@acme.test'));
      assert.ok(html.includes('1 January 2027'));
      assert.ok(!html.includes('{{'), 'no placeholders left');
    }
    const privacy = await (await fetch(`${ctx.base}/privacy`)).text();
    assert.ok(privacy.includes('href="/#/removal"'), 'links to the removal form');
    assert.ok(privacy.includes('do not sell your personal data'));
  });

  test('sign-up requires accepting the Terms and Privacy Policy', async () => {
    const c = new Client(ctx.base);
    const res = await c.post('/api/auth/register', {
      email: 'noterms@example.com',
      password: 'longenough',
      name: 'No',
      birthdate: birthdate(30),
      gender: 'man',
      interested_in: ['woman'],
    });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /Terms/);
  });

  test('anyone can send a removal request, and admins can work through them', async () => {
    const anon = new Client(ctx.base);
    const good = { name: 'Sam Doe', email: 'sam@example.org', kind: 'remove_photo', details: 'Someone is using my photo on a profile called Jo.', confirm: true };
    const res = await anon.post('/api/removal-requests', good);
    assert.equal(res.status, 201);
    for (const bad of [{ confirm: false }, { kind: 'everything' }, { kind: ['other'] }, { details: 'short' }, { email: 'nope' }]) {
      assert.equal((await anon.post('/api/removal-requests', { ...good, ...bad })).status, 400, JSON.stringify(bad));
    }
    const member = await woman();
    await member.post('/api/removal-requests', { ...good, kind: 'delete_account' });

    const kinds = await anon.get('/api/removal-requests/kinds');
    assert.ok(kinds.data.kinds.some((k) => k.id === 'remove_photo'));

    const list = (await admin.get('/api/admin/removals')).data.removals;
    const mine = list.find((r) => r.id === res.data.id);
    assert.equal(mine.user_id, null);
    assert.equal(mine.kind_label, 'Remove a photo or profile that shows me');
    assert.equal(list.find((r) => r.kind === 'delete_account').user_id, member.user.id);
    assert.equal((await member.get('/api/admin/removals')).status, 403);

    assert.equal((await admin.post(`/api/admin/removals/${res.data.id}/done`)).status, 200);
    assert.equal((await admin.post(`/api/admin/removals/${res.data.id}/done`)).status, 404);
    assert.ok((await admin.get('/api/admin/removals?status=done')).data.removals.some((r) => r.id === res.data.id));
  });

  test('the removal form is rate-limited', async () => {
    const limited = await startServer({ formLimit: { max: 2, windowMs: 60_000 } });
    try {
      const c = new Client(limited.base);
      const body = { name: 'A', email: 'a@b.co', kind: 'other', details: 'please remove my things', confirm: true };
      const codes = [];
      for (let i = 0; i < 3; i += 1) codes.push((await c.post('/api/removal-requests', body)).status);
      assert.deepEqual(codes, [201, 201, 429]);
    } finally {
      limited.close();
    }
  });
});

// ---------------------------------------------------------------------------

describe('safety screening, bans and moderation', () => {
  test('a ban locks the person out and stops them coming straight back', async () => {
    const viewer = await woman({ birthdate: birthdate(90) });
    const bad = await man({ name: 'Marco', birthdate: '1990-04-02', email: 'marco@example.com' });
    await bad.put('/api/me/photo', JPEG, { 'content-type': 'image/jpeg' });
    const matchId = await makeMatch(viewer, bad);
    await viewer.post('/api/reports', { user_id: bad.user.id, reason: 'Asked me for money' });

    assert.equal((await admin.post(`/api/admin/users/${bad.user.id}/ban`, {})).status, 400, 'needs a reason');
    const ban = await admin.post(`/api/admin/users/${bad.user.id}/ban`, { reason: 'Scam' });
    assert.equal(ban.status, 200);
    assert.equal((await admin.post(`/api/admin/users/${bad.user.id}/ban`, { reason: 'Scam' })).status, 409);

    assert.equal((await bad.get('/api/me')).status, 401, 'logged out everywhere');
    const relog = await new Client(ctx.base).post('/api/auth/login', { email: 'marco@example.com', password: bad.password });
    assert.equal(relog.status, 403);
    assert.equal((await viewer.get(`/api/matches/${matchId}`)).status, 404);
    assert.equal((await viewer.get(`/api/users/${bad.user.id}/photo`)).status, 404);

    // same email again → refused
    const again = await new Client(ctx.base).post('/api/auth/register', {
      email: 'MARCO@example.com', password: 'longenough', name: 'Marco', birthdate: '1990-04-02', gender: 'man', interested_in: ['woman'], accept_terms: true,
    });
    assert.equal(again.status, 403);

    // new email, same first name + birthday → allowed but flagged
    const sneaky = await man({ name: 'marco ', birthdate: '1990-04-02', email: 'marco2@example.com' });
    // a different person uploads the exact same photo → flagged
    const copycat = await man();
    await copycat.put('/api/me/photo', JPEG, { 'content-type': 'image/jpeg' });

    const flags = (await admin.get('/api/admin/flags')).data.flags;
    assert.ok(flags.some((f) => f.user.id === sneaky.user.id && f.kind === 'ban_evasion_identity'));
    assert.ok(flags.some((f) => f.user.id === copycat.user.id && f.kind === 'ban_evasion_photo'));
    assert.ok(!flags.some((f) => f.user.id === bad.user.id), 'flags on the banned account were closed');
  });

  test('screening list matches are flags for review, never automatic bans', async () => {
    const john = await man({ name: 'John', birthdate: '1985-07-09' });
    const johnny = await man({ name: 'Johnny', birthdate: '1985-07-09' });
    const jose = await man({ name: 'Jose', birthdate: '1979-12-01' });

    assert.equal((await john.post('/api/admin/watchlist', { source: 'x', csv: 'a,b' })).status, 403);
    assert.equal((await admin.post('/api/admin/watchlist', { source: '', csv: 'John Smith,1985-07-09' })).status, 400);
    const csv = 'full_name,birthdate\nJohn Smith,1985-07-09\n"José García",1979-12-01\nbad line\nAnna Lee,2001-02-29\n\n';
    const imp = await admin.post('/api/admin/watchlist', { source: 'Licensed provider test file', csv });
    assert.equal(imp.status, 201);
    assert.equal(imp.data.added, 2);
    assert.equal(imp.data.error_count, 2);
    assert.deepEqual(imp.data.errors.map((e) => e.line), [4, 5]);
    assert.ok(imp.data.new_flags >= 2);

    const flags = (await admin.get('/api/admin/flags')).data.flags.filter((f) => f.kind === 'watchlist');
    const flagged = new Set(flags.map((f) => f.user.id));
    assert.ok(flagged.has(john.user.id));
    assert.ok(flagged.has(jose.user.id), 'accents are ignored when matching');
    assert.ok(!flagged.has(johnny.user.id));

    // nothing happens to the account automatically
    assert.equal((await john.get('/api/me')).status, 200);
    assert.equal(ctx.db.prepare('SELECT banned FROM users WHERE id = ?').get(john.user.id).banned, 0);

    // new sign-ups are screened too
    const late = await man({ name: 'John', birthdate: '1985-07-09' });
    assert.ok((await admin.get('/api/admin/flags')).data.flags.some((f) => f.user.id === late.user.id));

    // clearing a false match sticks, even if the person edits their profile again
    const johnFlag = flags.find((f) => f.user.id === john.user.id);
    assert.equal((await admin.post(`/api/admin/flags/${johnFlag.id}/clear`)).status, 200);
    await john.patch('/api/me', { name: 'John' });
    assert.ok(!(await admin.get('/api/admin/flags')).data.flags.some((f) => f.user.id === john.user.id));
    assert.ok((await admin.get('/api/admin/flags?status=cleared')).data.flags.some((f) => f.id === johnFlag.id));

    const summary = await admin.get('/api/admin/watchlist');
    assert.equal(summary.data.total, 2);
    assert.equal((await admin.del('/api/admin/watchlist')).data.deleted, 2);
  });

  test('the investigation view shows activity both ways and is logged', async () => {
    const a = await woman({ name: 'Alice' });
    const b = await man({ name: 'Bob' });
    const c = await man({ name: 'Carl' });
    await a.post('/api/swipes', { target_id: b.user.id, liked: true });
    await c.post('/api/swipes', { target_id: a.user.id, liked: true });

    const res = await admin.get(`/api/admin/users/${a.user.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.user.email, a.email);
    assert.deepEqual(res.data.swipes_made.map((s) => s.user.name), ['Bob']);
    assert.deepEqual(res.data.swipes_received.map((s) => s.user.name), ['Carl']);
    assert.ok(!JSON.stringify(res.data).includes('password'));
    const log = ctx.db.prepare("SELECT * FROM admin_audit WHERE action = 'view_user' AND target = ?").get(String(a.user.id));
    assert.equal(log.admin_id, admin.user.id);
    assert.equal((await b.get(`/api/admin/users/${a.user.id}`)).status, 403);
  });

  test('reports can be resolved, and admins can’t ban themselves', async () => {
    const a = await woman();
    const b = await man();
    await a.post('/api/reports', { user_id: b.user.id, reason: 'Rude' });
    const reports = (await admin.get('/api/admin/reports')).data.reports;
    const r = reports.find((x) => x.reported_id === b.user.id);
    assert.equal(r.reporter_name, a.user.name);
    assert.equal((await admin.post(`/api/admin/reports/${r.id}/resolve`)).status, 200);
    assert.ok(!(await admin.get('/api/admin/reports')).data.reports.some((x) => x.id === r.id));
    assert.equal((await admin.post(`/api/admin/users/${admin.user.id}/ban`, { reason: 'test' })).status, 400);
  });

  test('stats add up and leave demo purchases out of revenue', async () => {
    const res = await admin.get('/api/admin/stats');
    assert.equal(res.status, 200);
    const s = res.data;
    assert.ok(s.users.total > 10);
    assert.ok(s.users.banned >= 1);
    assert.equal(s.revenue.total_pence, 0, 'demo purchases are not real money');
    assert.ok(s.revenue.demo_pence > 0);
    assert.ok(s.activity_7d.likes > 0);
    assert.equal(typeof s.queues.flags, 'number');
  });
});

// ---------------------------------------------------------------------------

describe('data retention', () => {
  test('old analytics, expired sessions and long-banned accounts are deleted', () => {
    const db = openDb(':memory:');
    try {
      const add = (email, banned) =>
        Number(
          db
            .prepare(
              `INSERT INTO users (email, password_hash, name, birthdate, gender, interested_in, banned)
               VALUES (?, 'x', 'N', '1990-01-01', 'man', 'woman', ?)`,
            )
            .run(email, banned).lastInsertRowid,
        );
      const now = Date.now();
      const keep = add('keep@x.co', 0);
      const recentBan = add('recent@x.co', now - 10 * DAY);
      const oldBan = add('old@x.co', now - 800 * DAY);
      db.prepare("INSERT INTO events (user_id, name, created_at) VALUES (?, 'old', ?)").run(keep, new Date(now - 100 * DAY).toISOString());
      db.prepare("INSERT INTO events (user_id, name) VALUES (?, 'new')").run(keep);
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run('a', keep, now - 1);
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run('b', keep, now + DAY);

      runRetention(db, now);
      const ids = db.prepare('SELECT id FROM users').all().map((r) => r.id);
      assert.deepEqual(ids.sort(), [keep, recentBan].sort());
      assert.ok(!ids.includes(oldBan));
      assert.deepEqual(db.prepare('SELECT name FROM events').all().map((r) => r.name), ['new']);
      assert.deepEqual(db.prepare('SELECT token_hash FROM sessions').all().map((r) => r.token_hash), ['b']);
    } finally {
      db.close();
    }
  });
});

describe('upgrading an older database', () => {
  test('a database from the first version gains the new columns and keeps its data', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spark-')), 'old.db');
    const old = new DatabaseSync(file);
    old.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
        name TEXT NOT NULL, birthdate TEXT NOT NULL, gender TEXT NOT NULL, interested_in TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '');
      CREATE TABLE swipes (user_id INTEGER NOT NULL, target_id INTEGER NOT NULL, liked INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, target_id));
      CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, reported_id INTEGER NOT NULL,
        reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '');
      INSERT INTO users (email, password_hash, name, birthdate, gender, interested_in) VALUES ('old@x.co', 'h', 'Old', '1990-01-01', 'man', 'woman');
    `);
    old.close();

    const db = openDb(file);
    try {
      const u = db.prepare('SELECT * FROM users').get();
      assert.equal(u.email, 'old@x.co');
      assert.equal(u.coins, 0);
      assert.equal(u.energy, 20);
      assert.equal(u.banned, 0);
      assert.ok(db.prepare('PRAGMA table_info(swipes)').all().some((c) => c.name === 'super'));
      assert.ok(db.prepare('PRAGMA table_info(reports)').all().some((c) => c.name === 'resolved'));
    } finally {
      db.close();
    }
  });
});
