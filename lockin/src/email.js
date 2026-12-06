'use strict';
const { query } = require('./db');
const core = require('./core');
const T = require('./time');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hours = (ms) => (ms / 3600000).toFixed(2);

async function recipients(cfg) {
  cfg = cfg || await core.loadCfg();
  const out = [];
  const m = (cfg.get('mother_email') || '').trim();
  const f = (cfg.get('father_email') || '').trim();
  if (m) out.push({ label: 'Mother', email: m });
  if (f) out.push({ label: 'Father', email: f });
  return out;
}

const addLog = async (kind, label, email, subject) =>
  (await query(`INSERT INTO email_log(created_at,kind,recipient_label,recipient,subject,status) VALUES($1,$2,$3,$4,$5,'pending') RETURNING id`,
    [Date.now(), kind, label, email, subject]))[0].id;
const finishLog = (status, providerId, error, id) =>
  query('UPDATE email_log SET status=$1, provider_id=$2, error=$3 WHERE id=$4', [status, providerId, error, id]);

async function resendSend({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || 'Lock-In Tracker <onboarding@resend.dev>';
  const base = (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/$/, '');
  const attempts = process.env.VERCEL || process.env.NETLIFY ? 1 : 2; // serverless functions have short time limits
  let lastErr;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let retryable = true;
    try {
      const res = await fetch(`${base}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(8000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.id) return body.id;
      retryable = res.status >= 500 || res.status === 429;
      lastErr = new Error(body.message || `Resend responded with HTTP ${res.status}`);
    } catch (e) {
      lastErr = e.name === 'TimeoutError' ? new Error('Resend did not answer in time.') : e;
    }
    if (!retryable) break;
    if (attempt + 1 < attempts) await new Promise((r) => setTimeout(r, 1200));
  }
  throw lastErr;
}

// Gmail (or any SMTP) sending: free, no domain needed, can email any address.
async function smtpSend({ to, subject, html, text }) {
  const nodemailer = require('nodemailer');
  const user = process.env.GMAIL_USER.trim();
  const pass = process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '');
  const port = Number(process.env.SMTP_PORT) || 465;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    tls: process.env.SMTP_INSECURE_TLS ? { rejectUnauthorized: false } : undefined,
  });
  try {
    const info = await transport.sendMail({ from: process.env.EMAIL_FROM || `"Lock-In Tracker" <${user}>`, to, subject, html, text });
    return info.messageId || 'smtp-ok';
  } catch (e) {
    if (e.code === 'EAUTH' || /Invalid login|Username and Password not accepted|535/i.test(String(e.message))) {
      throw new Error('Gmail rejected the login. Use a 16-letter App Password (not your normal Gmail password) and make sure 2-Step Verification is on.');
    }
    if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|ESOCKET|EDNS/i.test(String(e.code || e.message))) {
      throw new Error('Could not reach Gmail. Check the internet connection.');
    }
    throw new Error(String(e.response || e.message || e).slice(0, 300));
  } finally { transport.close(); }
}

function provider() {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return 'gmail';
  if (process.env.RESEND_API_KEY) return 'resend';
  return null;
}

async function deliver(msg) {
  const p = provider();
  if (!p) throw new Error('No email service is set up on the server. Add GMAIL_USER and GMAIL_APP_PASSWORD to the .env file (or RESEND_API_KEY), then restart.');
  return p === 'gmail' ? smtpSend(msg) : resendSend(msg);
}

// Sends one email to each configured parent and records every attempt honestly.
async function sendToParents(kind, subject, html, text, cfg) {
  const list = await recipients(cfg);
  if (!list.length) {
    const id = await addLog(kind, '-', '-', subject);
    const error = 'No parent email addresses are saved in Settings.';
    await finishLog('failed', null, error, id);
    return [{ label: '-', email: '', ok: false, error }];
  }
  return Promise.all(list.map(async (r) => {
    const id = await addLog(kind, r.label, r.email, subject);
    try {
      const pid = await deliver({ to: r.email, subject, html, text });
      await finishLog('sent', pid, null, id);
      return { label: r.label, email: r.email, ok: true, id: pid };
    } catch (e) {
      const error = String(e.message || e).slice(0, 500);
      await finishLog('failed', null, error, id);
      return { label: r.label, email: r.email, ok: false, error };
    }
  }));
}

// ---------- templates ----------
function shell(title, accent, rowsHtml, footer) {
  return `<!doctype html><html><body style="margin:0;background:#0e0f14;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#16181f;border:1px solid #262a35;border-radius:14px;overflow:hidden;">
<tr><td style="padding:22px 26px;border-bottom:1px solid #262a35;"><div style="font-size:11px;letter-spacing:2px;color:${accent};font-weight:700;">LOCK-IN TRACKER</div>
<div style="font-size:21px;color:#f2f3f7;font-weight:700;margin-top:6px;">${title}</div></td></tr>
<tr><td style="padding:8px 26px 18px;">${rowsHtml}</td></tr>
<tr><td style="padding:14px 26px;background:#12141a;color:#7c8294;font-size:12px;">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}
const row = (k, v) => `<table role="presentation" width="100%" style="border-bottom:1px solid #20232d;"><tr>
<td style="padding:11px 0;color:#8b91a3;font-size:13px;">${k}</td>
<td align="right" style="padding:11px 0;color:#f2f3f7;font-size:14px;font-weight:600;">${v}</td></tr></table>`;

const FOOT = 'Sent automatically by Sai Krishna’s study tracker. NO EXCUSES. NO DISTRACTIONS. JUST DISCIPLINE AND HARD WORK.';

async function notifyStart({ subject, startedAt }) {
  const cfg = await core.loadCfg();
  if (cfg.get('notify_start', '1') !== '1') return null;
  const name = cfg.get('student_name', 'Sai Krishna');
  const study = (await core.studyForDay(T.dayKey(startedAt, cfg.tz), startedAt, cfg)).total;
  const subj = `${name} started studying ${subject}`;
  const html = shell('Study session started', '#8b7cff',
    row('Student', esc(name)) + row('Subject', esc(subject)) + row('Started at', esc(T.fmtDateTime(startedAt, cfg.tz))) +
    row('Studied today so far', `${T.fmtDuration(study)} (${hours(study)} h)`), FOOT);
  const text = `${name} started studying.\nSubject: ${subject}\nStart time: ${T.fmtDateTime(startedAt, cfg.tz)}\nStudied today so far: ${T.fmtDuration(study)}`;
  return sendToParents('session_start', subj, html, text, cfg);
}

async function notifyEnd(s) {
  const cfg = await core.loadCfg();
  if (cfg.get('notify_end', '1') !== '1') return null;
  const name = cfg.get('student_name', 'Sai Krishna');
  const study = (await core.studyForDay(T.dayKey(s.endedAt, cfg.tz), Date.now(), cfg)).total;
  const subj = `${name} finished a ${T.fmtDuration(s.durationMs)} ${s.subject} session`;
  const html = shell('Study session finished', '#5aa7ff',
    row('Subject', esc(s.subject)) + row('Started', esc(T.fmtDateTime(s.startedAt, cfg.tz))) +
    row('Ended', esc(T.fmtDateTime(s.endedAt, cfg.tz))) + row('Session duration', T.fmtDuration(s.durationMs)) +
    row('Total studied today', `${T.fmtDuration(study)} of ${hours(cfg.targetMs)} h`), FOOT);
  const text = `${name} finished a study session.\nSubject: ${s.subject}\nStart: ${T.fmtDateTime(s.startedAt, cfg.tz)}\nEnd: ${T.fmtDateTime(s.endedAt, cfg.tz)}\nDuration: ${T.fmtDuration(s.durationMs)}\nTotal studied today: ${T.fmtDuration(study)}`;
  return sendToParents('session_end', subj, html, text, cfg);
}

async function notifyDaily(opts = {}) {
  const cfg = await core.loadCfg();
  const now = Date.now();
  const key = T.dayKey(now, cfg.tz);
  const name = cfg.get('student_name', 'Sai Krishna');
  const st = await core.getState(now, cfg);
  const total = st.today.studyMs, target = st.today.targetMs;
  const pct = Math.round(Math.min(100, (total / target) * 100));
  const met = total >= target;
  const verdict = met ? 'Yes – target completed' : st.isSunday ? 'No – Sunday is exempt' : 'No – target not completed';
  const subjects = Object.entries(st.today.bySubject).sort((a, b) => b[1] - a[1]);
  const subjRows = subjects.length ? subjects.map(([s, ms]) => row(esc(s), T.fmtDuration(ms))).join('') : row('No study recorded', '–');
  const live = st.timer.status === 'running' || st.timer.status === 'paused' ? row('Note', 'A session is still in progress; its time so far is included.') : '';
  const subj = `${name}'s daily summary – ${hours(total)} h studied (${pct}%)`;
  const html = shell('Daily study summary', met ? '#46d19a' : '#ffb454',
    row('Date', esc(T.fmtDay(key, cfg.tz))) + row('Total studied', `${T.fmtDuration(total)} (${hours(total)} h)`) +
    row('Daily target', `${hours(target)} h`) + row('Progress', `${pct}%`) + row('Target completed?', verdict) + live +
    `<div style="padding:16px 0 4px;color:#8b7cff;font-size:11px;letter-spacing:2px;font-weight:700;">SUBJECT BREAKDOWN</div>` + subjRows, FOOT);
  const text = `${name} – daily summary for ${T.fmtDay(key, cfg.tz)}\nTotal: ${T.fmtDuration(total)} (${hours(total)} h)\nProgress: ${pct}% of ${hours(target)} h\nTarget completed: ${verdict}\n\nSubjects:\n${subjects.map(([s, ms]) => `- ${s}: ${T.fmtDuration(ms)}`).join('\n') || '- none'}`;
  return sendToParents(opts.kind || 'daily_summary', subj, html, text, cfg);
}

async function notifyTest() {
  const cfg = await core.loadCfg();
  const name = cfg.get('student_name', 'Sai Krishna');
  const html = shell('Test email', '#8b7cff',
    row('Status', 'Email delivery is working') + row('Student', esc(name)) + row('Sent at', esc(T.fmtDateTime(Date.now(), cfg.tz))),
    'You are receiving this because a test email was requested from the settings page.');
  const text = `Test email from ${name}'s Lock-In Tracker. Email delivery is working. Sent ${T.fmtDateTime(Date.now(), cfg.tz)}.`;
  return sendToParents('test', `Test email – ${name}'s Lock-In Tracker`, html, text, cfg);
}

async function recent(limit = 40) {
  return (await query('SELECT * FROM email_log ORDER BY id DESC LIMIT $1', [limit])).map((r) => ({
    id: r.id, createdAt: r.created_at, kind: r.kind, to: r.recipient_label, email: r.recipient,
    subject: r.subject, status: r.status, error: r.error, providerId: r.provider_id,
  }));
}

module.exports = { provider, notifyStart, notifyEnd, notifyDaily, notifyTest, recent, recipients };
