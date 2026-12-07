# Spark — a dating site

A complete dating site: people sign up, add a photo, swipe, match when the like is mutual and chat. It earns money through energy, coins, Super Likes, Boosts, a paid Spark Plus pass and ads. It has Terms of Service, a Privacy Policy, a removal request form, safety screening and an admin dashboard.

- **Back end:** Node.js + Express 5, with SQLite through Node's built-in `node:sqlite` (no database server to install)
- **Front end:** plain HTML, CSS and JavaScript — no build step
- **Only one dependency:** `express`

## Run it

You need **Node.js 22.13 or newer** (`node -v` to check).

```bash
npm install
npm run seed     # optional: 12 demo people and 4 example ads
npm start        # then open http://localhost:3000
```

> Don't open `public/index.html` by double-clicking it — Spark has a server behind it, so it only works at `http://localhost:3000` after `npm start`.

Demo login after seeding: **demo@spark.test** / **sparkdemo123**. A few demo people have already liked this account, so liking them back makes a match straight away.

To open the admin dashboard with the demo account:

```bash
ADMIN_EMAILS=demo@spark.test npm start
```

Then use the account menu (your picture, top right) → **Admin dashboard**.

## What's in it

**Dating**
- Sign up (18+ only, checked on the server), profile with photo, age, city and bio
- Discover: drag cards or use Pass / Super Like / Like / Boost buttons, or the ← ↑ → keys
- Filters dropdown (age range, only people with photos)
- Matches only when both people like each other; chat updates every 3 seconds
- Unmatch, block and report from the chat menu

**Money**
- **Energy** — each like costs 1; free users hold 20 and get 1 back every 6 minutes
- **Coins** — packs of 100 / 550 / 1,200 for £0.99 / £4.99 / £9.99; new users get 30 free
- **Super Like** (25 coins) — you appear first for them, with a star
- **Boost** (100 coins) — top of other people's Discover for 30 minutes
- **Energy refill** (40 coins)
- **Spark Plus** (£7.99 for 30 days, doesn't auto-renew) — unlimited likes, see who likes you, no ads
- **Likes page** — free users see how many people like them, but not who (names never reach their browser)
- **Ads** — a sponsored card every 5 profiles and a banner on Chats, for free users only

Change any of these numbers in `src/economy.js`.

**Privacy and policies**
- Terms of Service at `/terms` and Privacy Policy at `/privacy`
- Settings → Policies → Privacy Policy → **Request removals** — a form anyone can use, even without an account
- Personalised ads and analytics are **off unless the person switches them on**
- "Download my data" gives people everything Spark holds about them
- Old data is deleted automatically (see the retention table in the Privacy Policy)

**Safety**
- Banning someone stops that email signing up again
- New accounts with the same first name and birthday, or the exact same photo, as a banned account are flagged for review
- Screening list import (name, birthday) — matches are flagged for a person to review, never banned automatically
- Investigation view: profile, email, who they swiped on and who swiped on them, reports and flags. Every view is logged
- Admins cannot read messages

**Admin dashboard** — revenue, members, activity, consent rates; safety review queue; reports; removal requests; ad campaigns with an advertiser report (CSV of totals only); screening list import.

## Selling ads

Advertisers get **totals** — how many times each ad was seen and tapped, per day. Spark never stores who saw or tapped an ad, and never gives advertisers anyone's personal data. Selling dating-app users' personal data is illegal in the UK and EU without explicit consent, and it puts users at risk. Download the report from Admin → Ads → **Advertiser report (CSV)**.

## Taking real payments

Without Stripe keys, the store runs in **test mode** and purchases are free. To take real card payments:

1. Create a [Stripe](https://stripe.com) account.
2. In Stripe, add a webhook pointing at `https://your-site/api/stripe/webhook` for the events `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
3. Start Spark with `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `PUBLIC_URL` set.

Coins and Plus are only granted when Stripe's signed webhook confirms the payment, and each payment can only be used once.

## Settings

| Variable                | Default          | What it does                                                                    |
| ----------------------- | ---------------- | ------------------------------------------------------------------------------- |
| `PORT`                  | `3000`           | Port to listen on                                                               |
| `HOST`                  | `0.0.0.0`        | Address to listen on                                                            |
| `DB_PATH`               | `data/spark.db`  | Where the SQLite database file lives                                            |
| `NODE_ENV`              | —                | Set to `production` when it's live (turns on secure cookies)                    |
| `ADMIN_EMAILS`          | —                | Comma-separated emails of accounts that can use the admin dashboard            |
| `OPERATOR_NAME`         | —                | Your name or company, shown in the Terms and Privacy Policy                     |
| `CONTACT_EMAIL`         | —                | Where people contact you about privacy, shown in the policies                   |
| `POLICY_DATE`           | 7 December 2026  | "Last updated" date shown on the policies                                       |
| `STRIPE_SECRET_KEY`     | —                | Turns on real payments                                                          |
| `STRIPE_WEBHOOK_SECRET` | —                | Needed with the key above                                                       |
| `PUBLIC_URL`            | —                | Your site's address, e.g. `https://spark.example.com` (for Stripe return links) |
| `COOKIE_SECURE`         | on in production | `1` / `0` to force the cookie's `Secure` flag on or off                         |
| `TRUST_PROXY`           | off              | Number of proxies in front of the app, e.g. `1` on Render, Railway or nginx     |
| `ALLOWED_ORIGINS`       | —                | Extra origins allowed to send write requests, comma-separated                   |

## Tests

```bash
npm test
```

64 automated tests cover sign-up rules, login, matching, messaging, energy and coins, Super Likes, Boosts, Spark Plus, Stripe checkout and webhooks (including forged and replayed ones), ads and consent, data export, policies, removal requests, bans, ban-evasion checks, screening, moderation, data retention and upgrading an older database.

## Putting it online

Any host that runs Node works (Render, Railway, Fly.io, a VPS…):

1. **Keep the database on a persistent disk** and point `DB_PATH` at it, or every deploy wipes all accounts.
2. **Serve it over HTTPS** and set `NODE_ENV=production` and `TRUST_PROXY=1`.
3. Set `OPERATOR_NAME`, `CONTACT_EMAIL` and `ADMIN_EMAILS`.

## Before real people use it

- Have a lawyer check the Terms and Privacy Policy for where you operate. They are solid templates, not legal advice.
- Register with the ICO (UK data protection fee) if you run it as a business.
- In the UK the sex-offender register isn't public: screening lists have to come from a licensed provider.
- Someone needs to work through the admin queues (reports, flags, removal requests — reply within one month).
- Email verification and password reset by email need an email-sending service.

## Security built in

- Passwords hashed with scrypt; session tokens stored only as hashes, in an `HttpOnly`, `SameSite=Lax` cookie
- Cross-site write requests are refused; strict Content-Security-Policy; everything people type is shown as text, never HTML
- Login, sign-up and the removal form are rate-limited
- Every query uses bound parameters; uploads are checked by their bytes, not their name
- Private data (email, exact birthday) is never sent to other users

## Project layout

```
src/
  server.js    starts the server and reads settings
  app.js       all API routes, security, store, ads, admin
  db.js        database tables and upgrades
  economy.js   prices, energy and products
  payments.js  Stripe checkout and webhook checks
  safety.js    ban-evasion and screening checks
  auth.js      password hashing and sessions
  validate.js  input checks and age maths
  seed.js      demo data
  legal/       Terms of Service and Privacy Policy templates
public/
  index.html   page shell
  app.js       the whole front end
  styles.css   styles
test/          automated tests
```

## License

MIT
