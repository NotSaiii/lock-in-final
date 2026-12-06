'use strict';
// Timezone-aware day helpers. All timestamps are epoch milliseconds (UTC);
// "day keys" are YYYY-MM-DD strings in the configured timezone.

const fmtCache = new Map();
function dtf(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(ts, tz) {
  const o = {};
  for (const p of dtf(tz).formatToParts(new Date(ts))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
}

function offsetMs(ts, tz) {
  const p = parts(ts, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000;
}

const pad = (n) => String(n).padStart(2, '0');
function keyFromYMD(y, m, d) { return `${y}-${pad(m)}-${pad(d)}`; }
function dayKey(ts, tz) { const p = parts(ts, tz); return keyFromYMD(p.y, p.m, p.d); }

function startOfDay(key, tz) {
  const [y, m, d] = key.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let ts = guess - offsetMs(guess, tz);
  ts = guess - offsetMs(ts, tz);
  return ts;
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return keyFromYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function weekday(key) { // 0 = Sunday
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysBetween(a, b) { // b - a in whole days
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function mondayOf(key) { const wd = weekday(key); return addDays(key, -((wd + 6) % 7)); }

// Split [start, end) into per-day pieces: [{day, ms}]
function splitByDay(start, end, tz) {
  const out = [];
  let cur = start;
  let guard = 0;
  while (cur < end && guard++ < 400) {
    const key = dayKey(cur, tz);
    const nextStart = startOfDay(addDays(key, 1), tz);
    const stop = Math.min(end, nextStart);
    out.push({ day: key, ms: stop - cur, start: cur, end: stop });
    cur = stop;
  }
  return out;
}

function fmtDateTime(ts, tz) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz, day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(new Date(ts));
}
function fmtTime(ts, tz) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(ts));
}
function fmtDay(key, tz) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(startOfDayUTC(key)));
}
function startOfDayUTC(key) { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d, 12); }

function fmtDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h) return `${h}h ${pad(m)}m ${pad(s)}s`;
  if (m) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}

function localHM(ts, tz) { const p = parts(ts, tz); return p.h * 60 + p.mi; }

module.exports = {
  parts, dayKey, startOfDay, addDays, weekday, daysBetween, mondayOf, splitByDay,
  fmtDateTime, fmtTime, fmtDay, fmtDuration, localHM, pad,
};
