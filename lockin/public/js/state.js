// Single source of truth for timer/break state. The SERVER owns the clock:
// every figure here is "value at serverNow" + (now - serverNow) while running,
// so refreshing the page or switching devices never resets or drifts the timer.
import { api } from './api.js';
import { toast, beep, systemNotify, human, ms2 } from './util.js';

const BREAK_EVERY = 3 * 3600 * 1000;
const BREAK_LEN = 30 * 60 * 1000;

export const S = {
  data: null,
  skew: 0,
  listeners: new Set(),
  tickers: new Set(),
  last: null, // for edge-detection of unlocks
};

export const now = () => Date.now() + S.skew;
export const subscribe = (fn) => { S.listeners.add(fn); return () => S.listeners.delete(fn); };
export const onTick = (fn) => { S.tickers.add(fn); return () => S.tickers.delete(fn); };

export function apply(data) {
  S.data = { ...S.data, ...data };
  S.skew = data.serverNow - Date.now();
  baselineIfNeeded();
  S.listeners.forEach((fn) => fn(S.data));
}

export async function refresh() {
  const d = await api('/state');
  apply(d);
  return d;
}

// ----- live derived values -----
export function live() {
  const d = S.data;
  if (!d) return null;
  const delta = now() - d.serverNow;
  const status = d.timer.status;
  const running = status === 'running';
  const sess = d.timer.session;
  const sessionMs = sess ? sess.elapsedMs + (running ? delta : 0) : 0;
  const todayMs = d.today.studyMs + (running ? delta : 0);
  const breakRunning = Boolean(d.timer.break);
  const breakUsed = d.breaks.usedMs + (breakRunning ? delta : 0);
  const unlocked = Math.min(2, Math.floor(todayMs / BREAK_EVERY));
  const earned = unlocked * BREAK_LEN;
  const remaining = earned - breakUsed;
  const target = d.today.targetMs;
  const breakElapsed = d.timer.break ? (now() - d.timer.break.startedAt) : 0;
  return {
    d, status, sess, sessionMs, todayMs, breakRunning, breakUsed, unlocked, earned, remaining,
    breakElapsed, target,
    remainingStudy: Math.max(0, target - todayMs),
    pct: target ? Math.min(100, (todayMs / target) * 100) : 0,
    lifetimeMs: d.lifetime.totalMs + (running ? delta : 0),
    nextUnlockIn: unlocked >= 2 ? null : Math.max(0, (unlocked + 1) * BREAK_EVERY - todayMs),
  };
}

function baselineIfNeeded() {
  if (S.last) return;
  const l = live();
  if (l) S.last = { unlocked: l.unlocked, remainingPositive: l.remaining > 0, targetHit: l.todayMs >= l.target, day: l.d.dayKey };
}

// ----- notifications fired from the ticker -----
function edgeAlerts(l) {
  if (!S.last) return baselineIfNeeded();
  if (S.last.day !== l.d.dayKey) { S.last = null; baselineIfNeeded(); return; }

  if (l.unlocked > S.last.unlocked) {
    const n = l.unlocked;
    toast(`Break ${n} unlocked`, `${human(BREAK_EVERY)} of study done. You've earned a 30-minute break.`, 'ok', 9000);
    systemNotify('Break unlocked', `You've studied ${n * 3} hours. Take your 30-minute break.`);
    beep('up');
  }
  if (!S.last.targetHit && l.todayMs >= l.target) {
    toast('Daily target complete', `${human(l.target)} done. Outstanding discipline.`, 'ok', 9000);
    systemNotify('Daily target complete', 'You hit your study target for today.');
  }
  if (S.last.remainingPositive && l.remaining <= 0 && l.breakRunning) {
    toast('Break allowance used up', 'Get back to studying. Extra break time is deducted from tomorrow’s discipline.', 'warn', 9000);
    systemNotify('Break is over', 'Time to resume studying.');
    beep('down');
  }
  S.last = { unlocked: l.unlocked, remainingPositive: l.remaining > 0, targetHit: l.todayMs >= l.target, day: l.d.dayKey };
}

let timerHandle;
export function startLoop() {
  if (timerHandle) return;
  timerHandle = setInterval(() => {
    const l = live();
    if (!l) return;
    if (now() >= l.d.dayEndTs) { refresh().catch(() => {}); return; }
    edgeAlerts(l);
    S.tickers.forEach((fn) => fn(l));
  }, 250);
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh().catch(() => {}); });
  window.addEventListener('focus', () => refresh().catch(() => {}));
  window.addEventListener('online', () => refresh().catch(() => {}));
}

export function resetEdges() { S.last = null; baselineIfNeeded(); }
export { BREAK_EVERY, BREAK_LEN, ms2 };
