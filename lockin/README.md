# Lock-In Tracker: Sai Krishna's Board Exam Study Tracker

Server-side timer, break allowance, password-protected dashboard, Postgres database,
real parent emails through Gmail or Resend, analytics with an interactive 3D chart.

It runs **two ways** with the same code:

| | Database | How |
|---|---|---|
| **On your PC** | built-in (nothing to install) | `npm install` then `npm start` |
| **On Vercel (free)** | Neon Postgres (free) | steps below |

---
## A. Run on your PC

Needs Node.js 18 or newer.

```
npm install
copy .env.example .env      (Mac/Linux: cp .env.example .env)
node local.js
```
Open the address it prints (usually http://localhost:3000). First time: create your password.
Your data is saved in the `data` folder. Keep the window open while you study.

---
## B. Put it online on Vercel (free)

You need free accounts at **github.com**, **neon.tech** and **vercel.com**.

**1. Database (Neon)**
1. neon.tech -> Sign up -> Create project (any name).
2. On the project dashboard click **Connect**, copy the **connection string** (starts with `postgresql://`). Keep it: this is `DATABASE_URL`.

**2. Code on GitHub**
1. github.com -> New repository -> make it **Private**.
2. Click **uploading an existing file** and drag in everything inside the `lockin` folder (not `node_modules`, `.env` or `data`). Commit.

**3. Deploy on Vercel**
1. vercel.com -> Add New -> **Project** -> import your GitHub repo.
2. Framework Preset: **Other**. Leave Build Command and Output Directory empty (`vercel.json` already sets them).
3. Open **Environment Variables** and add:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon connection string |
| `APP_PASSWORD` | your dashboard password (8+ characters) |
| `APP_TIMEZONE` | `Asia/Kolkata` |
| `CRON_SECRET` | any long random text (for example 30 random letters/numbers) |
| `GMAIL_USER` | your Gmail address |
| `GMAIL_APP_PASSWORD` | the 16-letter Google App Password |

4. Click **Deploy**. Open the link Vercel gives you and sign in with `APP_PASSWORD`.

**Daily summary on Vercel:** a Vercel Cron job (set in `vercel.json`) sends it once a day at about
10:15 PM IST. On the free Hobby plan Vercel may run it any time in that hour. The "summary time"
setting is only used when running on your PC.

**Good to know:** the first request after a quiet period can take a couple of seconds to wake up.
The timer itself is unaffected because it is calculated from saved timestamps.

---
## Email setup

### Option 1 (free, no domain): Gmail
1. Open **myaccount.google.com** -> **Security** -> turn on **2-Step Verification** (needed once).
2. Open **myaccount.google.com/apppasswords**, name it `Lock-In`, click **Create**. Google shows a 16-letter code. Copy it.
3. In the `.env` file set:
   ```
   GMAIL_USER=yourname@gmail.com
   GMAIL_APP_PASSWORD=abcd efgh ijkl mnop
   ```
   (spaces in the code don't matter; use the App Password, never your normal Gmail password)
4. Restart the app. In **Settings** the box turns green ("Email connected (Gmail)").
5. Enter Mother's and Father's emails, **Save**, then **Send test email**.

Emails come from your Gmail address to any recipient. Gmail allows about 500 emails a day, far more than needed.

### Option 2: Resend (needs a verified domain to email other people)
Set `RESEND_API_KEY` and `RESEND_FROM`. Without a verified domain Resend only delivers to the address you signed up with.
If both Gmail and Resend are set, Gmail is used.

Emails sent, one copy to each parent: session start, session end, daily summary. Every attempt appears in the **Email delivery log**
with Sent or Failed and the exact reason.

## How the rules work

- The **server owns the clock.** A session is stored as start/stop segments and elapsed time is computed from real
  timestamps, so refreshing, closing the tab or switching device never resets it. The database allows only one unfinished session.
- **Breaks:** 3 hours studied unlocks a 30-minute break, 6 hours unlocks a second (max 2 a day). Breaks never count as study time.
  **Pausing also uses break time**, so extra breaks are deducted (shown as overdrawn if you go over).
- **Sunday** is exempt: it never breaks your streak or counts against the completion rate.
- Study that crosses midnight is split correctly between the two days.

## Project layout
```
app.js              Express app: API + website            api/index.js  Vercel entry (calls app.js)
local.js            starts it on your PC                  vercel.json daily cron
src/db.js           Postgres (Neon) or built-in local     src/core.js timer, breaks, streak, analytics
src/email.js        Resend + templates + log              src/auth.js password + sessions
public/             website (3D orb, 3D chart, pages)
```
