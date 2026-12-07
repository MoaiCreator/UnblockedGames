# Spark — a dating site

A small but complete dating site: people sign up, set up a profile with a photo, swipe on each other, match when the like is mutual, and chat. It also has blocking, reporting and account deletion.

- **Back end:** Node.js + Express 5, with SQLite through Node's built-in `node:sqlite` (no database server to install)
- **Front end:** plain HTML, CSS and JavaScript — no build step
- **Only one dependency:** `express`

## Features

- **Accounts** — sign up, log in, log out, change password (logs out your other devices), delete your account and everything in it
- **18+ only** — birthdays are checked on the server, including leap-day edge cases
- **Profiles** — name, birthday (shown as age), gender, who you want to see, city, bio and a photo
- **Photos** — shrunk in the browser to 1080 px before upload; the server only accepts real JPEG / PNG / WebP files (checked by their bytes, not their name)
- **Discover** — swipe by dragging the card, tapping the buttons or using ← → keys; filter by age. People only see each other when **both** people's preferences fit
- **Matches** — a match happens only when both people like each other
- **Chat** — messages update every 3 seconds while a chat is open
- **Safety** — unmatch, block (you disappear for each other everywhere) and report (also blocks)
- **Works on phones** — bottom tab bar, touch swiping, keyboard-friendly chat

## Run it

You need **Node.js 22.13 or newer**.

```bash
npm install
npm run seed     # optional: adds 12 demo people
npm start        # then open http://localhost:3000
```

> Don't open `public/index.html` by double-clicking it — Spark has a server behind it, so it only works at `http://localhost:3000` after `npm start`. Check your Node version with `node -v`.

Demo login after seeding: **demo@spark.test** / **sparkdemo123**. A few demo people have already liked this account, so liking them back makes a match straight away.

`npm run dev` restarts the server when you change a file.

## Tests

```bash
npm test
```

34 automated tests cover sign-up rules, login, sessions, profile editing, photo uploads, discovery filters, matching, messaging, blocking, reporting, account deletion, rate limiting and the security checks below.

## Settings

| Variable          | Default         | What it does                                                                 |
| ----------------- | --------------- | ---------------------------------------------------------------------------- |
| `PORT`            | `3000`          | Port to listen on                                                            |
| `HOST`            | `0.0.0.0`       | Address to listen on                                                         |
| `DB_PATH`         | `data/spark.db` | Where the SQLite database file lives                                         |
| `NODE_ENV`        | —               | Set to `production` when it's live (turns on secure cookies)                 |
| `COOKIE_SECURE`   | on in production | `1` / `0` to force the cookie's `Secure` flag on or off                      |
| `TRUST_PROXY`     | off             | Number of proxies in front of the app, e.g. `1` on Render, Railway or nginx  |
| `ALLOWED_ORIGINS` | —               | Extra origins allowed to send write requests, comma-separated                |

## Putting it online

Any host that runs Node works (Render, Railway, Fly.io, a VPS…). Two things matter:

1. **Keep the database on a persistent disk.** Point `DB_PATH` at it. On hosts that wipe the filesystem on every deploy, you'd lose all accounts otherwise.
2. **Serve it over HTTPS** and set `NODE_ENV=production` and `TRUST_PROXY=1`.

## Security built in

- Passwords hashed with scrypt and a random salt per password
- Session tokens are random, stored only as SHA-256 hashes, sent in an `HttpOnly`, `SameSite=Lax` cookie, and expire after 30 days
- Cross-site write requests are refused (Origin / `Sec-Fetch-Site` check)
- Strict Content-Security-Policy; everything people type is shown with `textContent`, never as HTML
- Login and sign-up are rate-limited; wrong email and wrong password give the same answer
- Every query uses bound parameters
- Private data (email, exact birthday) is never sent to other users
- Only people in a match can read or send its messages

## Before real people use it

This is a working site, but a dating service with real users also needs things that aren't code:

- A **privacy policy and terms of use**. Dating profiles count as sensitive personal data in many places (for example under UK and EU GDPR).
- Someone to **read reports** — they are saved in the `reports` table, but there's no admin screen yet.
- **Email verification** and password reset by email (these need an email-sending service).
- Stronger **age checks** if the law where you operate requires them; this app trusts the birthday people enter.

## Project layout

```
src/
  server.js    starts the server
  app.js       all API routes and security middleware
  db.js        database tables
  auth.js      password hashing and sessions
  validate.js  input checks and age maths
  seed.js      demo data
public/
  index.html   page shell
  app.js       the whole front end
  styles.css   styles
test/
  api.test.js  automated tests
```

## API

All routes are under `/api` and use JSON.

| Method | Path                           | What it does                                  |
| ------ | ------------------------------ | --------------------------------------------- |
| POST   | `/auth/register`               | Create an account and log in                  |
| POST   | `/auth/login`                  | Log in                                        |
| POST   | `/auth/logout`                 | Log out                                       |
| GET    | `/me`                          | Your profile                                  |
| PATCH  | `/me`                          | Update your profile                           |
| PUT    | `/me/password`                 | Change your password                          |
| DELETE | `/me`                          | Delete your account (needs `password`)        |
| PUT    | `/me/photo`                    | Upload a photo (raw image body)               |
| DELETE | `/me/photo`                    | Remove your photo                             |
| GET    | `/users/:id/photo`             | Someone's photo                               |
| GET    | `/discover?min_age=&max_age=`  | Up to 20 people to swipe on                   |
| POST   | `/swipes`                      | `{ target_id, liked }` — returns any match    |
| GET    | `/matches`                     | Your matches with their latest message        |
| GET    | `/matches/:id`                 | One match                                     |
| DELETE | `/matches/:id`                 | Unmatch                                       |
| GET    | `/matches/:id/messages?after=` | Messages (newest 200, or those after an id)   |
| POST   | `/matches/:id/messages`        | `{ body }` — send a message                   |
| POST   | `/blocks`                      | `{ user_id }` — block someone                 |
| POST   | `/reports`                     | `{ user_id, reason }` — report and block      |

## License

MIT
