'use strict';
const { query, tx, allSettings } = require('./db');
const T = require('./time');

const SUBJECTS = ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Artificial Intelligence'];
const BREAK_EVERY_MS = 3 * 3600 * 1000;
const BREAK_LEN_MS = 30 * 60 * 1000;
const MAX_BREAKS_PER_DAY = 2;

class ApiError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

// ---------- settings snapshot (one query) ----------
async function loadCfg() {
  const m = await allSettings();
  const get = (k, d = '') => (m[k] !== undefined ? m[k] : d);
  const hours = parseFloat(get('daily_target_hours', '6')) || 6;
  return {
    get,
    tz: process.env.APP_TIMEZONE || get('timezone') || 'Asia/Kolkata',
    targetMs: Math.round(hours * 3600 * 1000),
  };
}

// ---------- raw readers ----------
const SEG_SQL = `SELECT g.id, g.session_id, g.start_ts, g.end_ts, s.subject, s.status, s.started_at, s.ended_at, s.total_ms
                 FROM segments g JOIN sessions s ON s.id = g.session_id`;

async function studyForDay(key, now, cfg) {
  const from = T.startOfDay(key, cfg.tz);
  const to = T.startOfDay(T.addDays(key, 1), cfg.tz);
  const segs = await query(`${SEG_SQL} WHERE g.start_ts < $2 AND (g.end_ts IS NULL OR g.end_ts > $1)`, [from, to]);
  return studyFromSegs(segs, from, to, now);
}

function studyFromSegs(segs, from, to, now) {
  const bySubject = {};
  let total = 0;
  for (const g of segs) {
    const a = Math.max(g.start_ts, from);
    const b = Math.min(g.end_ts ?? now, to, now);
    if (b <= a) continue;
    total += b - a;
    bySubject[g.subject] = (bySubject[g.subject] || 0) + (b - a);
  }
  return { total, bySubject, from, to };
}

async function breakUsedForDay(key, now, cfg) {
  const from = T.startOfDay(key, cfg.tz);
  const to = T.startOfDay(T.addDays(key, 1), cfg.tz);
  const rows = await query('SELECT start_ts, end_ts FROM breaks WHERE start_ts < $2 AND (end_ts IS NULL OR end_ts > $1)', [from, to]);
  let used = 0;
  for (const b of rows) {
    const a = Math.max(b.start_ts, from);
    const e = Math.min(b.end_ts ?? now, to, now);
    if (e > a) used += e - a;
  }
  return used;
}

function dailyMapFrom(segs, now, tz) {
  const map = new Map();
  for (const g of segs) {
    const end = Math.min(g.end_ts ?? now, now);
    if (end <= g.start_ts) continue;
    for (const p of T.splitByDay(g.start_ts, end, tz)) {
      let d = map.get(p.day);
      if (!d) { d = { ms: 0, bySubject: {} }; map.set(p.day, d); }
      d.ms += p.ms;
      d.bySubject[g.subject] = (d.bySubject[g.subject] || 0) + p.ms;
    }
  }
  return map;
}

// ---------- breaks ----------
function breakInfo(studyMs, usedMs) {
  const unlocked = Math.min(MAX_BREAKS_PER_DAY, Math.floor(studyMs / BREAK_EVERY_MS));
  const earnedMs = unlocked * BREAK_LEN_MS;
  const next = unlocked < MAX_BREAKS_PER_DAY ? (unlocked + 1) * BREAK_EVERY_MS : null;
  return {
    unlocked, maxBreaks: MAX_BREAKS_PER_DAY, breakLenMs: BREAK_LEN_MS, earnedMs, usedMs,
    remainingMs: earnedMs - usedMs, // negative = overdrawn
    nextUnlockAtStudyMs: next,
    nextUnlockInMs: next === null ? null : Math.max(0, next - studyMs),
  };
}

// ---------- streak ----------
function computeStreak(map, now, target, tz) {
  const today = T.dayKey(now, tz);
  const metOn = (k) => (map.get(k)?.ms || 0) >= target;
  const first = [...map.keys()].sort()[0];
  if (!first) return { current: 0, best: 0 };

  let current = 0;
  let k = today;
  if (metOn(k)) current++;
  k = T.addDays(k, -1);
  while (T.daysBetween(first, k) >= 0) {
    if (T.weekday(k) === 0) { if (metOn(k)) current++; k = T.addDays(k, -1); continue; } // Sunday exempt
    if (metOn(k)) current++; else break;
    k = T.addDays(k, -1);
  }

  let best = 0, run = 0;
  for (let d = first; T.daysBetween(d, today) >= 0; d = T.addDays(d, 1)) {
    if (metOn(d)) { run++; best = Math.max(best, run); }
    else if (T.weekday(d) === 0) { /* Sunday never breaks */ }
    else if (d === today) { /* still in progress */ }
    else run = 0;
  }
  return { current, best: Math.max(best, current) };
}

function groupSessions(segs, now) {
  const by = new Map();
  for (const g of segs) {
    let s = by.get(g.session_id);
    if (!s) { s = { id: g.session_id, subject: g.subject, status: g.status, startedAt: g.started_at, endedAt: g.ended_at, total: g.total_ms, live: 0, segs: [] }; by.set(g.session_id, s); }
    s.live += Math.min(g.end_ts ?? now, now) - g.start_ts;
    s.segs.push(g);
  }
  return by;
}

function examInfo(cfg, now) {
  const d = cfg.get('exam_date', '');
  if (!d) return { date: '', daysLeft: null, targetTs: null };
  return { date: d, daysLeft: T.daysBetween(T.dayKey(now, cfg.tz), d), targetTs: T.startOfDay(d, cfg.tz) };
}

function publicSettings(cfg) {
  return {
    studentName: cfg.get('student_name', 'Sai Krishna'),
    motherEmail: cfg.get('mother_email', ''),
    fatherEmail: cfg.get('father_email', ''),
    examDate: cfg.get('exam_date', ''),
    dailyTargetHours: parseFloat(cfg.get('daily_target_hours', '6')),
    commitmentStart: cfg.get('commitment_start', ''),
    summaryTime: cfg.get('summary_time', '22:00'),
    notifyStart: cfg.get('notify_start', '1') === '1',
    notifyEnd: cfg.get('notify_end', '1') === '1',
    notifyDaily: cfg.get('notify_daily', '1') === '1',
    timezone: cfg.tz,
    emailConfigured: Boolean((process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) || process.env.RESEND_API_KEY),
    emailProvider: process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD ? 'gmail' : process.env.RESEND_API_KEY ? 'resend' : null,
    fromAddress: process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD ? process.env.GMAIL_USER : (process.env.RESEND_FROM || 'onboarding@resend.dev'),
  };
}

async function getState(now = Date.now(), cfgIn) {
  const cfg = cfgIn || await loadCfg();
  const tz = cfg.tz;
  const key = T.dayKey(now, tz);
  const from = T.startOfDay(key, tz);
  const to = T.startOfDay(T.addDays(key, 1), tz);

  const [segs, openSess, openBrk, used] = await Promise.all([
    query(SEG_SQL),
    query("SELECT id, subject, started_at FROM sessions WHERE status IN ('running','paused') LIMIT 1"),
    query('SELECT id, kind, start_ts FROM breaks WHERE end_ts IS NULL LIMIT 1'),
    breakUsedForDay(key, now, cfg),
  ]);

  const map = dailyMapFrom(segs, now, tz);
  const today = studyFromSegs(segs, from, to, now);
  const target = cfg.targetMs;
  const brk = breakInfo(today.total, used);
  const bySession = groupSessions(segs, now);

  const sess = openSess[0];
  const ob = openBrk[0];
  const openSeg = segs.find((g) => g.end_ts === null);

  let status = 'idle';
  let session = null;
  if (sess) {
    const s = bySession.get(sess.id);
    status = s && s.status === 'running' ? 'running' : 'paused';
    session = { id: sess.id, subject: sess.subject, startedAt: sess.started_at, elapsedMs: s ? s.live : 0, segmentStart: openSeg ? openSeg.start_ts : null };
  } else if (ob && ob.kind === 'manual') {
    status = 'break';
  }

  const todaySessions = [...bySession.values()]
    .filter((s) => s.segs.some((g) => g.start_ts < to && (g.end_ts === null || g.end_ts > from)))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({ id: s.id, subject: s.subject, status: s.status, startedAt: s.startedAt, endedAt: s.endedAt, durationMs: s.status === 'completed' ? s.total : s.live }));

  let lifetime = 0;
  for (const v of map.values()) lifetime += v.ms;

  return {
    serverNow: now, timezone: tz, dayKey: key, dayEndTs: to,
    isSunday: T.weekday(key) === 0,
    subjects: SUBJECTS,
    settings: publicSettings(cfg),
    timer: { status, session, break: ob ? { id: ob.id, kind: ob.kind, startedAt: ob.start_ts } : null },
    today: {
      studyMs: today.total, targetMs: target,
      remainingMs: Math.max(0, target - today.total),
      pct: target ? Math.min(100, (today.total / target) * 100) : 0,
      bySubject: today.bySubject, sessions: todaySessions,
    },
    breaks: brk,
    lifetime: { totalMs: lifetime, firstDay: [...map.keys()].sort()[0] || null },
    streak: computeStreak(map, now, target, tz),
    exam: examInfo(cfg, now),
    rules: { breakEveryMs: BREAK_EVERY_MS, breakLenMs: BREAK_LEN_MS },
  };
}

// ---------- analytics ----------
async function getAnalytics(now = Date.now()) {
  const cfg = await loadCfg();
  const tz = cfg.tz;
  const today = T.dayKey(now, tz);
  const segs = await query(SEG_SQL);
  const map = dailyMapFrom(segs, now, tz);
  const target = cfg.targetMs;
  const hrs = (ms) => +(ms / 3600000).toFixed(3);

  const daily = [];
  for (let i = 29; i >= 0; i--) {
    const k = T.addDays(today, -i);
    const ms = map.get(k)?.ms || 0;
    daily.push({ key: k, hours: hrs(ms), met: ms >= target, sunday: T.weekday(k) === 0 });
  }

  const weekly = [];
  const thisMon = T.mondayOf(today);
  for (let i = 11; i >= 0; i--) {
    const mon = T.addDays(thisMon, -7 * i);
    let ms = 0;
    for (let d = 0; d < 7; d++) ms += map.get(T.addDays(mon, d))?.ms || 0;
    weekly.push({ key: mon, hours: hrs(ms) });
  }

  const monthly = [];
  const [ty, tm] = today.split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(Date.UTC(ty, tm - 1 - i, 1));
    const prefix = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    let ms = 0;
    for (const [k, v] of map) if (k.startsWith(prefix)) ms += v.ms;
    monthly.push({ key: prefix, hours: hrs(ms) });
  }

  const subjectTotals = (days) => {
    const out = {}; SUBJECTS.forEach((s) => (out[s] = 0));
    for (const [k, v] of map) {
      if (days && T.daysBetween(k, today) >= days) continue;
      for (const [s, ms] of Object.entries(v.bySubject)) out[s] = (out[s] || 0) + ms;
    }
    return Object.entries(out).map(([subject, ms]) => ({ subject, hours: hrs(ms) }));
  };

  const keys = [...map.keys()].sort();
  const setStart = cfg.get('commitment_start') || today;
  const startKey = keys[0] && keys[0] < setStart ? keys[0] : setStart;
  let expected = 0, met = 0;
  for (let d = startKey; T.daysBetween(d, today) > 0; d = T.addDays(d, 1)) {
    if (T.weekday(d) === 0) continue;
    expected++;
    if ((map.get(d)?.ms || 0) >= target) met++;
  }
  if ((map.get(today)?.ms || 0) >= target) { expected++; met++; }

  let total = 0, bestDay = { key: null, hours: 0 }, studyDays = 0;
  for (const [k, v] of map) {
    total += v.ms;
    if (v.ms > 0) studyDays++;
    if (hrs(v.ms) > bestDay.hours) bestDay = { key: k, hours: hrs(v.ms) };
  }

  let longest = null;
  for (const s of groupSessions(segs, now).values()) {
    const ms = s.status === 'completed' ? s.total : s.live;
    if (!longest || ms > longest.ms) longest = { ms, subject: s.subject, startedAt: s.startedAt };
  }

  const heat = {};
  for (let i = 0; i < 182; i++) { const k = T.addDays(today, -i); heat[k] = hrs(map.get(k)?.ms || 0); }

  return {
    today, targetHours: target / 3600000, daily, weekly, monthly,
    subjects: { all: subjectTotals(0), d30: subjectTotals(30), d7: subjectTotals(7) },
    completion: { expected, met, rate: expected ? met / expected : 0 },
    longest, totalHours: hrs(total), studyDays, bestDay,
    avgPerStudyDay: studyDays ? hrs(total / studyDays) : 0,
    since: startKey, thisWeek: weekly[weekly.length - 1]?.hours || 0, thisMonth: monthly[monthly.length - 1]?.hours || 0, heat,
    streak: computeStreak(map, now, target, tz),
  };
}

async function listSessions(limit = 60, now = Date.now()) {
  const rows = await query('SELECT * FROM sessions ORDER BY started_at DESC LIMIT $1', [limit]);
  const open = rows.filter((s) => s.status !== 'completed').map((s) => s.id);
  const live = {};
  if (open.length) {
    for (const g of await query('SELECT session_id, start_ts, end_ts FROM segments WHERE session_id = ANY($1::int[])', [open])) {
      live[g.session_id] = (live[g.session_id] || 0) + Math.min(g.end_ts ?? now, now) - g.start_ts;
    }
  }
  return rows.map((s) => ({
    id: s.id, subject: s.subject, status: s.status, startedAt: s.started_at, endedAt: s.ended_at,
    durationMs: s.status === 'completed' ? s.total_ms : (live[s.id] || 0),
  }));
}

// ---------- mutations (each one atomic) ----------
const isUnique = (e) => e && e.code === '23505';

async function startSession(subject, now = Date.now()) {
  if (!SUBJECTS.includes(subject)) throw new ApiError(400, 'Pick a valid subject first.');
  try {
    return await tx(async (q) => {
      if ((await q("SELECT 1 FROM sessions WHERE status IN ('running','paused') LIMIT 1")).length) throw new ApiError(409, 'A study session is already in progress.');
      await q('UPDATE breaks SET end_ts = $1 WHERE end_ts IS NULL', [now]);
      const [r] = await q("INSERT INTO sessions(subject,status,started_at) VALUES($1,'running',$2) RETURNING id", [subject, now]);
      await q('INSERT INTO segments(session_id,start_ts) VALUES($1,$2)', [r.id, now]);
      return r.id;
    });
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, 'A study session is already in progress.');
    throw e;
  }
}

async function pauseSession(now = Date.now()) {
  return tx(async (q) => {
    const [s] = await q("SELECT id, status FROM sessions WHERE status IN ('running','paused') LIMIT 1 FOR UPDATE");
    if (!s) throw new ApiError(409, 'No active session to pause.');
    if (s.status === 'paused') throw new ApiError(409, 'Session is already paused.');
    await q('UPDATE segments SET end_ts = $1 WHERE end_ts IS NULL', [now]);
    await q("UPDATE sessions SET status='paused' WHERE id = $1", [s.id]);
    await q("INSERT INTO breaks(kind,session_id,start_ts) VALUES('pause',$1,$2)", [s.id, now]);
    return s.id;
  });
}

async function resumeSession(now = Date.now()) {
  return tx(async (q) => {
    const [s] = await q("SELECT id, status FROM sessions WHERE status IN ('running','paused') LIMIT 1 FOR UPDATE");
    if (!s) throw new ApiError(409, 'No active session to resume.');
    if (s.status !== 'paused') throw new ApiError(409, 'Session is already running.');
    await q('UPDATE breaks SET end_ts = $1 WHERE end_ts IS NULL', [now]);
    await q('INSERT INTO segments(session_id,start_ts) VALUES($1,$2)', [s.id, now]);
    await q("UPDATE sessions SET status='running' WHERE id = $1", [s.id]);
    return s.id;
  });
}

async function endSession(now = Date.now()) {
  return tx(async (q) => {
    const [s] = await q("SELECT id, subject, started_at FROM sessions WHERE status IN ('running','paused') LIMIT 1 FOR UPDATE");
    if (!s) throw new ApiError(409, 'No active session to end.');
    await q('UPDATE segments SET end_ts = $1 WHERE end_ts IS NULL', [now]);
    await q('UPDATE breaks SET end_ts = $1 WHERE end_ts IS NULL', [now]);
    const segs = await q('SELECT start_ts, end_ts FROM segments WHERE session_id = $1 ORDER BY start_ts', [s.id]);
    const total = segs.reduce((a, g) => a + (g.end_ts - g.start_ts), 0);
    const lastEnd = segs.length ? segs[segs.length - 1].end_ts : now;
    await q("UPDATE sessions SET status='completed', ended_at=$1, total_ms=$2 WHERE id = $3", [lastEnd, total, s.id]);
    return { id: s.id, subject: s.subject, startedAt: s.started_at, endedAt: lastEnd, durationMs: total };
  });
}

async function startBreak(now = Date.now()) {
  const cfg = await loadCfg();
  const key = T.dayKey(now, cfg.tz);
  const study = (await studyForDay(key, now, cfg)).total;
  const used = await breakUsedForDay(key, now, cfg);
  const info = breakInfo(study, used);
  try {
    await tx(async (q) => {
      if ((await q("SELECT 1 FROM sessions WHERE status IN ('running','paused') LIMIT 1")).length) throw new ApiError(409, 'Pause or end your study session first.');
      if ((await q('SELECT 1 FROM breaks WHERE end_ts IS NULL LIMIT 1')).length) throw new ApiError(409, 'A break is already running.');
      if (info.remainingMs <= 0) {
        const need = info.nextUnlockInMs;
        throw new ApiError(403, need === null ? 'No break time left today.' : `Break locked. Study ${Math.ceil(need / 60000)} more minutes to unlock a 30-minute break.`);
      }
      await q("INSERT INTO breaks(kind,start_ts) VALUES('manual',$1)", [now]);
    });
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, 'A break is already running.');
    throw e;
  }
}

async function endBreak(now = Date.now()) {
  await tx(async (q) => {
    const [b] = await q('SELECT id, kind FROM breaks WHERE end_ts IS NULL LIMIT 1 FOR UPDATE');
    if (!b || b.kind !== 'manual') throw new ApiError(409, 'No break is running.');
    await q('UPDATE breaks SET end_ts = $1 WHERE id = $2', [now, b.id]);
  });
}

module.exports = {
  SUBJECTS, ApiError, loadCfg,
  getState, getAnalytics, listSessions, studyForDay,
  startSession, pauseSession, resumeSession, endSession, startBreak, endBreak,
};
