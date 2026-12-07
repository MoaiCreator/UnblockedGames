import { openDb } from './db.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || 'data/spark.db';
const isProd = process.env.NODE_ENV === 'production';

// TRUST_PROXY: number of proxy hops in front of the app (e.g. 1 on Render/Railway/behind nginx).
function parseTrustProxy(v) {
  if (!v || v === '0' || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v;
}

const db = openDb(DB_PATH);
const app = createApp({
  db,
  // Set COOKIE_SECURE=0 only if you serve production over plain HTTP (not recommended).
  secureCookies: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : isProd,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
});

// Clear out expired sessions once an hour.
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}, 60 * 60 * 1000).unref();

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
