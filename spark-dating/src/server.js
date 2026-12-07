import { openDb } from './db.js';
import { createApp, runRetention } from './app.js';

const env = process.env;
const PORT = Number(env.PORT) || 3000;
const HOST = env.HOST || '0.0.0.0';
const DB_PATH = env.DB_PATH || 'data/spark.db';
const isProd = env.NODE_ENV === 'production';

// TRUST_PROXY: number of proxy hops in front of the app (e.g. 1 on Render/Railway/behind nginx).
function parseTrustProxy(v) {
  if (!v || v === '0' || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v;
}

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) {
  console.error('STRIPE_SECRET_KEY is set but STRIPE_WEBHOOK_SECRET is not — purchases would never be delivered.');
  process.exit(1);
}

const db = openDb(DB_PATH);
const app = createApp({
  db,
  // Set COOKIE_SECURE=0 only if you serve production over plain HTTP (not recommended).
  secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === '1' : isProd,
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  allowedOrigins: list(env.ALLOWED_ORIGINS),
  adminEmails: list(env.ADMIN_EMAILS),
  publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
  payments: {
    stripeSecretKey: env.STRIPE_SECRET_KEY || '',
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  },
  legal: {
    operator: env.OPERATOR_NAME,
    contactEmail: env.CONTACT_EMAIL,
    effectiveDate: env.POLICY_DATE,
  },
});

if (isProd && !env.STRIPE_SECRET_KEY) {
  console.warn('Payments are in DEMO mode: purchases are free. Set STRIPE_SECRET_KEY to take real payments.');
}
if (isProd && (!env.OPERATOR_NAME || !env.CONTACT_EMAIL)) {
  console.warn('Set OPERATOR_NAME and CONTACT_EMAIL so the Terms and Privacy Policy show your real details.');
}

// Delete expired sessions and anything past its retention period, once an hour.
runRetention(db);
setInterval(() => runRetention(db), 60 * 60 * 1000).unref();

const server = app.listen(PORT, HOST, () => {
  console.log(`Spark is running on http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
