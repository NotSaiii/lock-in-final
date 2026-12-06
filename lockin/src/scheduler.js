'use strict';
const { getSetting, setSetting } = require('./db');
const core = require('./core');
const email = require('./email');
const T = require('./time');

let running = false;

// Sends the daily summary at most once per day.
//  - locally: a timer calls this every 30s and it waits for the configured time
//  - on Vercel: a cron job calls it once a day with { force: true }
async function tick({ force = false } = {}) {
  if (running) return { skipped: 'busy' };
  running = true;
  try {
    const cfg = await core.loadCfg();
    if (cfg.get('notify_daily', '1') !== '1') return { skipped: 'daily emails are switched off' };
    if (!(await email.recipients(cfg)).length) return { skipped: 'no parent emails saved' };
    const now = Date.now();
    const day = T.dayKey(now, cfg.tz);
    if (cfg.get('summary_sent_day') === day) return { skipped: 'already sent today' };

    if (!force) {
      const [hh, mm] = (cfg.get('summary_time', '22:00') || '22:00').split(':').map(Number);
      if (T.localHM(now, cfg.tz) < hh * 60 + mm) return { skipped: 'too early' };
    }
    const triesDay = cfg.get('summary_tries_day');
    const tries = triesDay === day ? Number(cfg.get('summary_tries', '0')) : 0;
    const lastTry = Number(cfg.get('summary_last_try', '0'));
    if (!force && (tries >= 3 || (tries > 0 && now - lastTry < 5 * 60 * 1000))) return { skipped: 'retry later' };

    await setSetting('summary_tries_day', day);
    await setSetting('summary_tries', tries + 1);
    await setSetting('summary_last_try', now);
    const results = await email.notifyDaily();
    if (results.some((r) => r.ok)) await setSetting('summary_sent_day', day);
    else console.warn('Daily summary failed:', results.map((r) => r.error).join('; '));
    return { sent: results };
  } catch (e) {
    console.error('Scheduler error:', e);
    return { error: String(e.message || e) };
  } finally {
    running = false;
  }
}

function start() {
  setInterval(() => tick().catch(() => {}), 30 * 1000).unref?.();
  setTimeout(() => tick().catch(() => {}), 5000);
}

module.exports = { start, tick };
