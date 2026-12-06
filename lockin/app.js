'use strict';
require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const db = require('./src/db');
const core = require('./src/core');
const auth = require('./src/auth');
const email = require('./src/email');
const scheduler = require('./src/scheduler');
const T = require('./src/time');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));
app.use(cookieParser());

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// State-changing API calls must be JSON (blocks simple cross-site form posts).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'JSON required.' });
  next();
});

// One-time setup per process (tables, password from APP_PASSWORD, default start date).
let initPromise;
const init = () => (initPromise ||= (async () => {
  await db.ready();
  await auth.seedFromEnv();
  if (!(await db.getSetting('commitment_start'))) {
    await db.setSetting('commitment_start', T.dayKey(Date.now(), (await core.loadCfg()).tz));
  }
})().catch((e) => { initPromise = null; throw e; }));

const wrap = (fn) => async (req, res) => {
  try {
    await init();
    await fn(req, res);
  } catch (e) {
    if (e instanceof core.ApiError) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error(e);
    const detail = String(e.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '[hidden]').slice(0, 220);
    res.status(500).json({ error: `Server problem: ${detail}` });
  }
};

// Wait for an email job, but never longer than the platform allows. Results (or null) are returned to the browser.
const withTimeout = (p, ms = 12000) => Promise.race([
  p.catch((e) => { console.error('email error:', e); return null; }),
  new Promise((r) => setTimeout(() => r(null), ms)),
]);

// ---------- cron (Vercel Cron calls this once a day) ----------
app.get('/api/cron/daily', wrap(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new core.ApiError(401, 'Not allowed.');
  res.json(await scheduler.tick({ force: true }));
}));

// ---------- auth ----------
app.get('/api/auth/status', wrap(async (req, res) => {
  res.json({ configured: await auth.isConfigured(), authed: await auth.validToken(req.cookies[auth.COOKIE]) });
}));

app.post('/api/auth/setup', wrap(async (req, res) => {
  if (await auth.isConfigured()) throw new core.ApiError(403, 'A password is already set.');
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw new core.ApiError(400, 'Use at least 8 characters.');
  await auth.setPassword(pw);
  res.cookie(auth.COOKIE, await auth.issueToken(), auth.cookieOpts(req));
  res.json({ ok: true });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  if (await auth.limited(req.ip)) throw new core.ApiError(429, 'Too many attempts. Try again in 15 minutes.');
  if (!(await auth.checkPassword(String(req.body.password || '')))) {
    await auth.recordFail(req.ip);
    throw new core.ApiError(401, 'Wrong password.');
  }
  await auth.clearFails(req.ip);
  res.cookie(auth.COOKIE, await auth.issueToken(), auth.cookieOpts(req));
  res.json({ ok: true });
}));

app.post('/api/auth/logout', wrap(async (req, res) => {
  await auth.revokeToken(req.cookies[auth.COOKIE]);
  res.clearCookie(auth.COOKIE, { path: '/' });
  res.json({ ok: true });
}));

// everything below needs a session
app.use('/api', (req, res, next) => init().then(() => auth.requireAuth(req, res, next)).catch(next));

// ---------- timer ----------
app.get('/api/state', wrap(async (req, res) => res.json(await core.getState())));

app.post('/api/timer/start', wrap(async (req, res) => {
  const now = Date.now();
  const subject = String(req.body.subject || '');
  const id = await core.startSession(subject, now);
  const emails = await withTimeout(email.notifyStart({ subject, startedAt: now }));
  res.json({ ...(await core.getState()), startedSessionId: id, emails });
}));

app.post('/api/timer/pause', wrap(async (req, res) => { await core.pauseSession(); res.json(await core.getState()); }));
app.post('/api/timer/resume', wrap(async (req, res) => { await core.resumeSession(); res.json(await core.getState()); }));

app.post('/api/timer/end', wrap(async (req, res) => {
  const done = await core.endSession();
  const emails = await withTimeout(email.notifyEnd(done));
  res.json({ ...(await core.getState()), finished: done, emails });
}));

app.post('/api/break/start', wrap(async (req, res) => { await core.startBreak(); res.json(await core.getState()); }));
app.post('/api/break/end', wrap(async (req, res) => { await core.endBreak(); res.json(await core.getState()); }));

// ---------- data ----------
app.get('/api/analytics', wrap(async (req, res) => res.json(await core.getAnalytics())));
app.get('/api/sessions', wrap(async (req, res) => res.json(await core.listSessions(Math.min(200, Number(req.query.limit) || 60)))));
app.get('/api/emails', wrap(async (req, res) => res.json(await email.recent(Number(req.query.limit) || 40))));

// ---------- settings ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
app.put('/api/settings', wrap(async (req, res) => {
  const b = req.body || {};
  const out = {};
  for (const [field, key] of [['motherEmail', 'mother_email'], ['fatherEmail', 'father_email']]) {
    if (b[field] !== undefined) {
      const v = String(b[field]).trim();
      if (v && !EMAIL_RE.test(v)) throw new core.ApiError(400, `${field === 'motherEmail' ? "Mother's" : "Father's"} email address is not valid.`);
      out[key] = v;
    }
  }
  if (b.studentName !== undefined) {
    const v = String(b.studentName).trim().slice(0, 60);
    if (!v) throw new core.ApiError(400, 'Name cannot be empty.');
    out.student_name = v;
  }
  if (b.examDate !== undefined) {
    const v = String(b.examDate);
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new core.ApiError(400, 'Exam date is invalid.');
    out.exam_date = v;
  }
  if (b.commitmentStart !== undefined) {
    const v = String(b.commitmentStart);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new core.ApiError(400, 'Start date is invalid.');
    out.commitment_start = v;
  }
  if (b.dailyTargetHours !== undefined) {
    const v = Number(b.dailyTargetHours);
    if (!(v >= 0.5 && v <= 16)) throw new core.ApiError(400, 'Daily target must be between 0.5 and 16 hours.');
    out.daily_target_hours = v;
  }
  if (b.summaryTime !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.summaryTime))) throw new core.ApiError(400, 'Summary time is invalid.');
    out.summary_time = b.summaryTime;
  }
  for (const [f, k] of [['notifyStart', 'notify_start'], ['notifyEnd', 'notify_end'], ['notifyDaily', 'notify_daily']]) {
    if (b[f] !== undefined) out[k] = b[f] ? '1' : '0';
  }
  for (const [k, v] of Object.entries(out)) await db.setSetting(k, v);
  res.json(await core.getState());
}));

app.post('/api/settings/password', wrap(async (req, res) => {
  if (!(await auth.checkPassword(String(req.body.current || '')))) throw new core.ApiError(401, 'Current password is wrong.');
  const pw = String(req.body.next || '');
  if (pw.length < 8) throw new core.ApiError(400, 'New password must be at least 8 characters.');
  await auth.setPassword(pw);
  res.cookie(auth.COOKIE, await auth.issueToken(), auth.cookieOpts(req));
  res.json({ ok: true });
}));

// ---------- email actions (wait for the real provider result) ----------
app.post('/api/email/test', wrap(async (req, res) => res.json({ results: await email.notifyTest() })));
app.post('/api/email/summary', wrap(async (req, res) => res.json({ results: await email.notifyDaily({ kind: 'daily_summary_manual' }) })));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// ---------- website files ----------
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir, { extensions: ['html'] }));
app.use((req, res) => res.sendFile(path.join(publicDir, 'index.html')));

module.exports = app;
