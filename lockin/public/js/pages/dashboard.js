import { api } from '../api.js';
import { S, now, subscribe, onTick, apply, live, refresh, resetEdges } from '../state.js';
import { REDUCED, $, $$, esc, hms, ms2, human, hoursFmt, timeOf, countUp, tilt, toast, store, systemNotify, dayLabel } from '../util.js';
import { createOrb } from '../orb.js';

const SUBJECT_COLORS = { Mathematics: '#8b7cff', Science: '#5aa7ff', 'Social Science': '#46d19a', English: '#ffb454', Hindi: '#ff7a9c', 'Artificial Intelligence': '#4fd6e6' };

export function mount(root) {
  const st = S.data;
  const name = st.settings.studentName;
  let subject = store.get('lockin.subject', 'Mathematics');
  if (!st.subjects.includes(subject)) subject = st.subjects[0];
  let busy = false;
  let orb = null;
  let lastSecond = -1;
  let lastRender = '';
  const introT0 = performance.now();
  const ik = () => (REDUCED ? 1 : 1 - Math.pow(1 - Math.min(1, (performance.now() - introT0) / 1300), 4));
  const offs = [];

  root.innerHTML = `
  <section class="page-enter">
    <div class="page-head reveal" style="--i:0">
      <div>
        <p class="eyebrow">Class 10 &middot; Board Lock-In</p>
        <h1>${esc(name)}</h1>
        <p class="sub">Overall target <b>95%+</b> &middot; Mathematics target <b>75+</b> &middot; Daily <b id="tgtH"></b></p>
      </div>
      <div class="motto">NO EXCUSES. NO DISTRACTIONS. JUST DISCIPLINE AND HARD WORK.</div>
    </div>

    <div class="card hero reveal" style="--i:1">
      <div class="hero-left">
        <div><span class="pill" id="pill"><span class="dot"></span><span id="pillText">Ready</span></span></div>
        <div class="clock mono" id="clock">00:00:00</div>
        <div class="clock-sub" id="clockSub"></div>
        <div class="subjects" id="subjects"></div>
        <div class="controls" id="controls"></div>
        <div class="hint" id="hint"></div>
      </div>
      <div class="hero-orb" id="orbHost"><div class="orb-tip">Drag the orb &middot; it fills as you study</div></div>
    </div>

    <div class="card progress reveal" style="--i:2">
      <div class="progress-top">
        <div>
          <h3 style="margin-bottom:10px">Today&rsquo;s progress <span id="sundayTag"></span></h3>
          <div class="big"><span id="pctNum">0</span>%<small id="pctSub"></small></div>
        </div>
        <div style="text-align:right">
          <div class="mono" style="font-size:22px;font-weight:700" id="doneOfTarget">00:00:00</div>
          <div class="muted" style="font-size:13px" id="leftText"></div>
        </div>
      </div>
      <div class="bar" id="bar"><div class="bar-fill" id="barFill"></div><div class="mark" id="mark1"><span>Break 1 &middot; 3h</span></div></div>
      <div class="progress-foot"><span id="dateText"></span><span class="mailchip" id="mailChip"></span></div>
    </div>

    <div class="tiles" id="tiles">
      ${tile('todayDone', 'Studied today', '0.00 h', 'live', 3)}
      ${tile('remaining', 'Remaining today', '0.00 h', '', 4)}
      ${tile('lifetime', 'Lifetime hours', '0.0 h', '', 5)}
      ${tile('streak', 'Study streak', '0', 'Sundays never break it', 6, 'flame')}
      ${tile('exam', 'Board exam', '&mdash;', 'Tap to set the date', 7, '', true)}
      ${tile('targets', 'Targets', '95%+', 'Maths 75+', 8)}
    </div>

    <div class="grid2">
      <div class="card reveal" style="--i:9" id="breakCard">
        <h3>Break allowance</h3>
        <div class="slots"><div class="slot" id="slot1"><b>Break 1</b><span>after 3h study</span></div><div class="slot" id="slot2"><b>Break 2</b><span>after 6h study</span></div></div>
        <div class="muted" style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;font-weight:700">Break time remaining</div>
        <div class="break-big" id="breakRem">00:00</div>
        <div class="meter"><i id="breakMeter"></i></div>
        <div class="muted" style="font-size:13px" id="breakNote"></div>
        <p class="muted" style="font-size:12px;margin-top:12px;line-height:1.6">Pausing the timer also uses break time. Breaks never count as study time.</p>
      </div>
      <div class="card rules reveal" style="--i:10">
        <h3>My commitment</h3>
        <ul>
          <li>Minimum <b>6 hours</b> of study every day. Sunday is exempt.</li>
          <li><b>30-minute break</b> after every 3 hours of study.</li>
          <li>Any additional breaks are deducted from the break allowance.</li>
          <li>No unnecessary distractions.</li>
          <li>Board target: <b>95%+</b> &nbsp;&middot;&nbsp; Mathematics: <b>75+</b></li>
        </ul>
        <div class="quote">No excuses. No distractions. Just discipline and hard work.</div>
      </div>
    </div>

    <div class="grid2" style="margin-top:16px">
      <div class="card reveal" style="--i:11"><h3>Today&rsquo;s sessions</h3><div id="sessions"></div></div>
      <div class="card reveal" style="--i:12"><h3>Today by subject</h3><div id="bySubject"></div></div>
    </div>
  </section>`;

  const r = (id) => $('#' + id, root);
  const ref = Object.fromEntries(['tgtH', 'pill', 'pillText', 'clock', 'clockSub', 'subjects', 'controls', 'hint', 'orbHost', 'pctNum', 'pctSub', 'doneOfTarget', 'leftText', 'barFill', 'mark1', 'sundayTag', 'dateText', 'mailChip',
    'todayDone', 'remaining', 'lifetime', 'streak', 'exam', 'targets', 'slot1', 'slot2', 'breakRem', 'breakMeter', 'breakNote', 'sessions', 'bySubject'].map((k) => [k, r(k)]));

  // ----- 3D orb -----
  orb = createOrb(ref.orbHost);
  $$('.tile', root).forEach((t) => tilt(t, { max: 12 }));

  // ----- subject chips -----
  ref.subjects.innerHTML = st.subjects.map((s) => `<button class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('');
  ref.subjects.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b || b.disabled) return;
    subject = b.dataset.s; store.set('lockin.subject', subject);
    paintChips(live());
  });
  function paintChips(l) {
    const locked = l.status === 'running' || l.status === 'paused';
    const active = locked ? l.sess.subject : subject;
    $$('.chip', ref.subjects).forEach((c) => { c.classList.toggle('sel', c.dataset.s === active); c.disabled = locked || busy; });
  }

  // ----- actions -----
  async function act(path, body, { onOk } = {}) {
    if (busy) return; // blocks double clicks => no duplicate sessions
    busy = true; ref.hint.className = 'hint'; ref.hint.textContent = '';
    paintControls(live(), true);
    try {
      const d = await api(path, { method: 'POST', body });
      apply(d); resetEdges();
      onOk?.(d);
    } catch (e) {
      ref.hint.className = 'hint err'; ref.hint.textContent = e.message;
      toast('Could not do that', e.message, 'bad');
      if (e.status === 409 || e.status === 403) await refresh().catch(() => {});
    } finally {
      busy = false; paintControls(live());
    }
  }

  const emailsOn = (kind) => S.data.settings[kind];
  function reportEmails(emails, what) {
    if (!emails || !emails.length) { loadMailChip(); return; }
    const ok = emails.filter((x) => x.ok), bad = emails.filter((x) => !x.ok);
    if (ok.length && !bad.length) toast('Parents notified', `${what} email sent to ${ok.map((x) => x.label).join(' & ')}.`, 'ok');
    else toast('Email failed', bad.map((x) => (x.label === '-' ? x.error : `${x.label}: ${x.error}`)).join(' | '), 'bad', 12000);
    loadMailChip();
  }
  function afterStart(d) {
    toast('Session started', `${d.timer.session.subject}. Lock in.`, 'ok');
    orb.pulse(1);
    if (emailsOn('notifyStart')) reportEmails(d.emails, 'Start');
  }
  function afterEnd(d) {
    const f = d.finished;
    toast('Session saved', `${f.subject}: ${human(f.durationMs)} studied.`, 'ok');
    if (emailsOn('notifyEnd')) reportEmails(d.emails, 'Finish');
  }

  ref.controls.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'start') {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      act('/timer/start', { subject }, { onOk: afterStart });
    }
    if (a === 'pause') act('/timer/pause');
    if (a === 'resume') act('/timer/resume');
    if (a === 'end') {
      if (!confirm('End this session and save it?')) return;
      act('/timer/end', {}, { onOk: afterEnd });
    }
    if (a === 'break') act('/break/start');
    if (a === 'endbreak') act('/break/end');
  });

  function paintControls(l, forceDisabled) {
    const dis = busy || forceDisabled ? 'disabled' : '';
    const key = `${l.status}|${l.remaining > 0}|${dis}`;
    if (key === lastRender) return;
    lastRender = key;
    const b = (a, cls, text, extra = '') => `<button class="btn ${cls}" data-a="${a}" ${dis} ${extra}>${text}</button>`;
    let html = '';
    if (l.status === 'idle') {
      html = b('start', 'primary big', 'Start studying') + b('break', 'warn', 'Take a break', l.remaining > 0 ? '' : 'disabled title="Locked until you study 3 hours"');
    } else if (l.status === 'running') {
      html = b('pause', 'warn big', 'Pause') + b('end', 'danger big', 'End session');
    } else if (l.status === 'paused') {
      html = b('resume', 'go big', 'Resume') + b('end', 'danger big', 'End session');
    } else {
      html = b('start', 'primary big', 'Start studying') + b('endbreak', 'warn', 'End break');
    }
    ref.controls.innerHTML = html;
    paintChips(l);
  }

  // ----- exam date editing -----
  ref.exam.closest('.tile').addEventListener('click', () => {
    const cur = S.data.exam.date || '';
    const v = prompt('Board exam date (YYYY-MM-DD):', cur);
    if (v === null) return;
    api('/settings', { method: 'PUT', body: { examDate: v.trim() } })
      .then((d) => { apply(d); toast('Exam date saved', '', 'ok'); })
      .catch((e) => toast('Invalid date', e.message, 'bad'));
  });

  // ----- email status chip + toasts -----
  async function loadMailChip() {
    try {
      const list = await api('/emails?limit=6');
      const tz = S.data.timezone;
      const last = list.find((x) => x.kind !== 'test') || list[0];
      if (!last) { ref.mailChip.innerHTML = '<span class="muted">No parent emails sent yet</span>'; return; }
      const when = timeOf(last.createdAt, tz);
      const tag = last.status === 'sent' ? `<span class="tag ok">sent</span>` : last.status === 'failed' ? `<span class="tag bad">failed</span>` : `<span class="tag wait">sending</span>`;
      ref.mailChip.innerHTML = `Last parent email ${tag} <span class="muted">${esc(last.to)} &middot; ${when}</span>`;
    } catch { /* non-critical */ }
  }
  loadMailChip();

  // ----- notification permission nudge -----
  if ('Notification' in window && Notification.permission === 'default') {
    ref.hint.innerHTML = '<a href="#" id="enableAlerts">Enable browser alerts</a> so you’re told the moment a break unlocks.';
    $('#enableAlerts', root)?.addEventListener('click', (e) => {
      e.preventDefault();
      Notification.requestPermission().then((p) => { if (p === 'granted') { systemNotify('Alerts on', 'You’ll be notified when breaks unlock.'); ref.hint.textContent = ''; } });
    });
  }

  // ----- painting from state (slow-changing parts) -----
  function paintStatic(d) {
    const l = live();
    ref.tgtH.textContent = `${(d.today.targetMs / 3600000).toFixed(0)} hours`;
    ref.sundayTag.innerHTML = d.isSunday ? '<span class="tag wait" style="margin-left:8px">Sunday &middot; exempt</span>' : '';
    ref.dateText.textContent = dayLabel(d.dayKey, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    ref.mark1.style.left = `${Math.min(100, (3 * 3600000 / d.today.targetMs) * 100)}%`;
    ref.streak.textContent = d.streak.current;
    ref.streak.classList.toggle('flame', d.streak.current > 0);
    ref.streak.closest('.tile').querySelector('.s').textContent = d.streak.best > d.streak.current ? `Best: ${d.streak.best} days` : 'Sundays never break it';
    const e = d.exam;
    if (e.date) {
      ref.exam.innerHTML = e.daysLeft >= 0 ? `${e.daysLeft}<small style="font-size:.5em;color:var(--muted)"> days</small>` : 'Done';
      ref.exam.closest('.tile').querySelector('.s').textContent = dayLabel(e.date, { day: 'numeric', month: 'short', year: 'numeric' });
    } else { ref.exam.textContent = 'Set date'; }
    renderSessions(d); renderSubjects(d, l);
  }

  function renderSessions(d) {
    const tz = d.timezone;
    if (!d.today.sessions.length) { ref.sessions.innerHTML = '<div class="empty">No sessions yet today. Start your first one.</div>'; return; }
    ref.sessions.innerHTML = d.today.sessions.map((s) => {
      const open = s.status !== 'completed';
      return `<div class="srow ${open ? 'live' : ''}"><div><b>${esc(s.subject)}</b><div class="t">${timeOf(s.startedAt, tz)} &ndash; ${open ? (s.status === 'paused' ? 'paused' : 'in progress') : timeOf(s.endedAt, tz)}</div></div><div class="d" ${open ? 'data-live-session="1"' : ''}>${open ? hms(live().sessionMs) : hms(s.durationMs)}</div></div>`;
    }).join('');
  }
  function renderSubjects(d, l) {
    const entries = Object.entries(d.today.bySubject).sort((a, b) => b[1] - a[1]);
    if (!entries.length) { ref.bySubject.innerHTML = '<div class="empty">Subject breakdown appears once you study.</div>'; return; }
    const total = entries.reduce((a, [, v]) => a + v, 0);
    ref.bySubject.innerHTML = entries.map(([s, ms]) => `<div class="srow"><div><b>${esc(s)}</b></div><div class="d">${human(ms)}</div><div class="sbar"><i style="background:${SUBJECT_COLORS[s] || '#8b7cff'}" data-w="${(ms / total) * 100}"></i></div></div>`).join('');
    requestAnimationFrame(() => $$('.sbar i', ref.bySubject).forEach((i) => { i.style.width = i.dataset.w + '%'; }));
  }

  // ----- live per-tick painting -----
  function tick(l) {
    const d = l.d;
    ref.clock.className = `clock mono ${l.status}`;
    const status = l.status;
    ref.pill.className = `pill ${status}`;
    ref.pillText.textContent = { idle: 'Ready', running: 'Studying', paused: 'Paused', break: 'On break' }[status];

    if (status === 'running') {
      ref.clock.textContent = hms(l.sessionMs);
      ref.clockSub.textContent = `${l.sess.subject} · started ${timeOf(l.sess.startedAt, d.timezone)}`;
    } else if (status === 'paused') {
      ref.clock.textContent = hms(l.sessionMs);
      ref.clockSub.textContent = `${l.sess.subject} paused · break clock ${ms2(l.breakElapsed)} · ${l.remaining >= 0 ? ms2(l.remaining) + ' allowance left' : 'allowance overdrawn by ' + ms2(-l.remaining)}`;
    } else if (status === 'break') {
      ref.clock.textContent = l.remaining > 0 ? ms2(l.remaining) : '00:00';
      ref.clockSub.textContent = l.remaining > 0 ? 'Break remaining. Recharge, then lock back in.' : 'Break over. Time to start studying.';
    } else {
      ref.clock.textContent = '00:00:00';
      ref.clockSub.textContent = 'Pick a subject, then start. The timer survives refreshes.';
    }

    // progress
    const pct = l.pct;
    ref.pctNum.textContent = (pct * ik()).toFixed(pct >= 100 ? 0 : 1);
    ref.pctSub.textContent = `of ${(l.target / 3600000).toFixed(0)}h target`;
    ref.doneOfTarget.textContent = `${hms(l.todayMs)} / ${hms(l.target)}`;
    ref.leftText.textContent = l.todayMs >= l.target ? 'Target complete' : `${hms(l.remainingStudy)} remaining`;
    ref.barFill.style.width = `${pct}%`;
    ref.barFill.classList.toggle('done', l.todayMs >= l.target);
    ref.mark1.classList.toggle('hit', l.todayMs >= 3 * 3600000);

    // tiles
    ref.todayDone.textContent = `${hoursFmt(l.todayMs * ik())} h`;
    ref.todayDone.nextElementSibling.textContent = human(l.todayMs);
    ref.remaining.textContent = `${hoursFmt(l.remainingStudy)} h`;
    ref.remaining.nextElementSibling.textContent = l.todayMs >= l.target ? 'Done for today' : human(l.remainingStudy) + ' to go';
    ref.lifetime.textContent = `${(l.lifetimeMs * ik() / 3600000).toFixed(1)} h`;
    ref.lifetime.nextElementSibling.textContent = d.lifetime.firstDay ? `since ${dayLabel(d.lifetime.firstDay, { day: 'numeric', month: 'short' })}` : 'Start your first session';

    // breaks
    ref.slot1.classList.toggle('open', l.unlocked >= 1);
    ref.slot2.classList.toggle('open', l.unlocked >= 2);
    ref.slot1.lastChild.textContent = l.unlocked >= 1 ? 'unlocked' : 'after 3h study';
    ref.slot2.lastChild.textContent = l.unlocked >= 2 ? 'unlocked' : 'after 6h study';
    const over = l.remaining < 0;
    ref.breakRem.textContent = over ? `-${ms2(-l.remaining)}` : ms2(l.remaining);
    ref.breakRem.classList.toggle('over', over);
    const usedPct = l.earned ? Math.min(100, (l.breakUsed / l.earned) * 100) : (l.breakUsed > 0 ? 100 : 0);
    ref.breakMeter.style.width = `${usedPct}%`;
    ref.breakMeter.classList.toggle('over', over);
    ref.breakNote.textContent = over ? 'Overdrawn: you took more break time than you earned.'
      : l.nextUnlockIn === null ? `Both breaks unlocked · ${ms2(l.breakUsed)} used`
      : `${human(l.nextUnlockIn)} of study until the next 30-minute break · ${ms2(l.breakUsed)} used`;

    // live session row
    const liveRow = $('[data-live-session]', root);
    if (liveRow) liveRow.textContent = hms(l.sessionMs);

    // orb
    orb.update({ status, progress: l.pct / 100, complete: l.todayMs >= l.target });
    const sec = Math.floor(l.sessionMs / 1000);
    if (status === 'running' && sec !== lastSecond) { lastSecond = sec; orb.pulse(.32); }

    // controls only repaint when status changes
    paintControls(l);
    document.title = status === 'running' ? `● ${hms(l.sessionMs)} ${l.sess.subject} – Lock-In` : status === 'paused' ? `⏸ ${hms(l.sessionMs)} paused – Lock-In` : status === 'break' ? `Break ${ms2(Math.max(0, l.remaining))} – Lock-In` : 'Lock-In Tracker';
  }

  offs.push(subscribe((d) => paintStatic(d)));
  offs.push(onTick(tick));
  paintStatic(S.data);
  const l0 = live(); tick(l0);

  return () => { offs.forEach((o) => o()); orb.destroy(); document.title = 'Lock-In Tracker'; };
}

function tile(id, k, v, s, i, cls = '', clickable = false) {
  return `<div class="card tile reveal ${clickable ? 'clickable' : ''}" style="--i:${i}"><div class="k">${k}</div><div class="v ${cls}" id="${id}">${v}</div><div class="s">${s === 'live' ? '' : s}</div></div>`;
}
