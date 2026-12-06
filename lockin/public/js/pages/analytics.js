import { api } from '../api.js';
import { S } from '../state.js';
import { $, $$, esc, human, countUp, tilt, dayLabel, dateTimeOf, hms, REDUCED } from '../util.js';
import { createBars } from '../bars3d.js';

const COLORS = { Mathematics: '#8b7cff', Science: '#5aa7ff', 'Social Science': '#46d19a', English: '#ffb454', Hindi: '#ff7a9c', 'Artificial Intelligence': '#4fd6e6' };

export async function mount(root) {
  root.innerHTML = `<section class="page-enter"><div class="page-head reveal"><div><p class="eyebrow">History &amp; analytics</p><h1>Your numbers</h1><p class="sub">Every minute below was tracked by the timer. Nothing is estimated.</p></div></div><div id="aBody"><div class="empty">Loading&hellip;</div></div></section>`;
  let A, sessions;
  try { [A, sessions] = await Promise.all([api('/analytics'), api('/sessions?limit=40')]); }
  catch (e) { $('#aBody', root).innerHTML = `<div class="banner bad">${esc(e.message)}</div>`; return () => {}; }

  const tz = S.data.timezone;
  const L = A.longest;
  $('#aBody', root).innerHTML = `
    <div class="kpis">
      ${kpi('Total hours', 'k1', '0', 'since ' + dayLabel(A.since, { day: 'numeric', month: 'short', year: 'numeric' }), 1)}
      ${kpi('Longest session', 'k2', L ? human(L.ms) : '–', L ? esc(L.subject) : 'No sessions yet', 2)}
      ${kpi('This week', 'k3', '0', 'Mon to today (hours)', 3)}
      ${kpi('This month', 'k4', '0', 'hours', 4)}
    </div>

    <div class="card chart3d reveal" style="--i:5">
      <div class="row between wrapflex">
        <div><h3 style="margin:0">Study hours</h3></div>
        <div class="tabs" id="rangeTabs"><button data-r="daily" class="on">Daily &middot; 30d</button><button data-r="weekly">Weekly &middot; 12w</button><button data-r="monthly">Monthly &middot; 12m</button></div>
      </div>
      <div class="stage" id="stage"><div class="tooltip" id="tip"></div></div>
      <div class="legend-note"><span><i style="background:#46d19a"></i>Target met</span><span><i style="background:#8b7cff"></i>Below target</span><span><i style="background:#4a5170"></i>Sunday</span><span>Drag to rotate &middot; double-click to reset</span></div>
    </div>

    <div class="grid2" style="margin-bottom:16px">
      <div class="card reveal" style="--i:6">
        <div class="row between wrapflex"><h3 style="margin:0">Subject distribution</h3>
          <div class="tabs" id="subTabs"><button data-s="all" class="on">All time</button><button data-s="d30">30 days</button><button data-s="d7">7 days</button></div></div>
        <div class="donut-wrap" style="margin-top:18px"><svg viewBox="0 0 200 200" id="donut"></svg><div class="legend" id="legend"></div></div>
      </div>
      <div class="card reveal" style="--i:7">
        <h3>Daily target completion</h3>
        <div class="ring-wrap">
          <svg viewBox="0 0 150 150" id="ring"></svg>
          <div class="stack" style="gap:10px">
            <div><div class="mono" style="font-size:30px;font-weight:800" id="rateNum">0%</div><div class="muted" style="font-size:13px">${A.completion.met} of ${A.completion.expected} study days hit ${A.targetHours}h</div></div>
            <div class="muted" style="font-size:13px;line-height:1.7">Current streak <b style="color:var(--amber)">${A.streak.current}</b> &middot; best <b>${A.streak.best}</b><br>Average on study days <b>${A.avgPerStudyDay.toFixed(1)}h</b><br>Best day <b>${A.bestDay.key ? `${A.bestDay.hours.toFixed(1)}h on ${dayLabel(A.bestDay.key)}` : '–'}</b><br><span style="color:var(--faint)">Sundays are excluded.</span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card reveal" style="--i:8;margin-bottom:16px"><h3>Last 26 weeks</h3><div class="heat" id="heat"></div></div>

    <div class="card reveal" style="--i:9"><h3>Recent sessions</h3>
      <div class="scroll-x"><table class="table"><thead><tr><th>Date</th><th>Subject</th><th>Start</th><th>End</th><th style="text-align:right">Duration</th></tr></thead><tbody id="hist"></tbody></table></div>
    </div>`;

  $$('.tile', root).forEach((t) => tilt(t, { max: 10 }));
  countUp($('#k1', root), A.totalHours, { decimals: 1, suffix: ' h' });
  countUp($('#k3', root), A.thisWeek, { decimals: 1, suffix: ' h' });
  countUp($('#k4', root), A.thisMonth, { decimals: 1, suffix: ' h' });

  // ---------- 3D chart ----------
  const stage = $('#stage', root), tip = $('#tip', root);
  let chart = createBars(stage, tip);
  const fmtH = (h) => `${h.toFixed(2)} h`;
  const series = {
    daily: () => ({
      items: A.daily.map((d) => ({ value: d.hours, label: dayLabel(d.key, { day: 'numeric' }), met: d.met, sunday: d.sunday, key: d.key })),
      opts: { targetValue: A.targetHours, labelEvery: 3, colorFor: (i) => (i.met ? '#46d19a' : i.sunday ? '#4a5170' : '#8b7cff'),
        tipFor: (i) => `<b>${fmtH(i.value)}</b>${dayLabel(i.key, { weekday: 'short', day: 'numeric', month: 'short' })}${i.met ? ' &middot; target met' : i.sunday ? ' &middot; Sunday' : ''}` },
    }),
    weekly: () => ({
      items: A.weekly.map((d) => ({ value: d.hours, label: dayLabel(d.key, { day: 'numeric', month: 'short' }), key: d.key })),
      opts: { targetValue: A.targetHours * 6, labelEvery: 2, colorFor: (i) => (i.value >= A.targetHours * 6 ? '#46d19a' : '#8b7cff'),
        tipFor: (i) => `<b>${fmtH(i.value)}</b>Week of ${dayLabel(i.key, { day: 'numeric', month: 'short' })}` },
    }),
    monthly: () => ({
      items: A.monthly.map((d) => ({ value: d.hours, label: dayLabel(d.key + '-01', { month: 'short' }), key: d.key })),
      opts: { labelEvery: 1, colorFor: () => '#8b7cff', tipFor: (i) => `<b>${fmtH(i.value)}</b>${dayLabel(i.key + '-01', { month: 'long', year: 'numeric' })}` },
    }),
  };
  function flat(items) { // fallback when WebGL is unavailable
    const max = Math.max(1, ...items.map((i) => i.value));
    stage.innerHTML = `<div class="flat-bars">${items.map((i) => `<div title="${i.label}: ${i.value.toFixed(2)}h" style="height:${(i.value / max) * 85}%"></div>`).join('')}</div>`;
  }
  function show(range) {
    const { items, opts } = series[range]();
    if (chart) chart.setData(items, opts); else flat(items);
  }
  show('daily');
  $('#rangeTabs', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#rangeTabs button', root).forEach((x) => x.classList.toggle('on', x === b));
    show(b.dataset.r);
  });

  // ---------- donut ----------
  const donut = $('#donut', root), legend = $('#legend', root);
  function drawDonut(key) {
    const data = A.subjects[key];
    const total = data.reduce((a, s) => a + s.hours, 0);
    if (!total) {
      donut.innerHTML = `<circle cx="100" cy="100" r="70" fill="none" stroke="#1c1f2b" stroke-width="26"/><text x="100" y="106" text-anchor="middle" fill="#5d6377" font-size="14">No data yet</text>`;
      legend.innerHTML = data.map((s) => `<div><i style="background:${COLORS[s.subject]}"></i><span>${esc(s.subject)}</span><span>0h</span></div>`).join('');
      return;
    }
    let a0 = -Math.PI / 2;
    const R = 80, r = 54, cx = 100, cy = 100;
    donut.innerHTML = data.filter((s) => s.hours > 0).map((s) => {
      const frac = s.hours / total, a1 = a0 + frac * Math.PI * 2 - (frac < 1 ? .02 : 0);
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const d = frac >= .9999
        ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - .01} ${cy - R} L ${cx - .01} ${cy - r} A ${r} ${r} 0 1 0 ${cx} ${cy - r} Z`
        : `M ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${large} 0 ${p(r, a0)} Z`;
      const mid = (a0 + a1) / 2; a0 += frac * Math.PI * 2;
      return `<path data-s="${esc(s.subject)}" d="${d}" fill="${COLORS[s.subject]}" style="--dx:${Math.cos(mid) * 5}px;--dy:${Math.sin(mid) * 5}px"><title>${esc(s.subject)}: ${s.hours.toFixed(1)}h (${Math.round(frac * 100)}%)</title></path>`;
    }).join('') + `<text x="100" y="98" text-anchor="middle" fill="#eceef6" font-size="24" font-weight="800" font-family="JetBrains Mono, monospace">${total.toFixed(1)}</text><text x="100" y="117" text-anchor="middle" fill="#8b91a6" font-size="11" letter-spacing="1.5">HOURS</text>`;
    legend.innerHTML = data.map((s) => `<div data-s="${esc(s.subject)}"><i style="background:${COLORS[s.subject]}"></i><span>${esc(s.subject)}</span><span>${s.hours.toFixed(1)}h &middot; ${Math.round((s.hours / total) * 100)}%</span></div>`).join('');
    if (!REDUCED) $$('path', donut).forEach((p, i) => { p.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 600, delay: i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }); });
  }
  drawDonut('all');
  $('#subTabs', root).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#subTabs button', root).forEach((x) => x.classList.toggle('on', x === b));
    drawDonut(b.dataset.s);
  });
  const hoverSub = (e) => {
    const t = e.target.closest('[data-s]');
    $$('#donut path', root).forEach((p) => {
      p.style.opacity = t && p.dataset.s !== t.dataset.s ? .35 : 1;
      p.style.transform = t && p.dataset.s === t.dataset.s ? `translate(${p.style.getPropertyValue('--dx')}, ${p.style.getPropertyValue('--dy')})` : '';
    });
  };
  donut.addEventListener('pointerover', hoverSub); donut.addEventListener('pointerleave', hoverSub);
  legend.addEventListener('pointerover', hoverSub); legend.addEventListener('pointerleave', hoverSub);

  // ---------- completion ring ----------
  const ring = $('#ring', root);
  const C = 2 * Math.PI * 62;
  ring.innerHTML = `<circle cx="75" cy="75" r="62" fill="none" stroke="#1c1f2b" stroke-width="14"/><circle id="ringFill" cx="75" cy="75" r="62" fill="none" stroke="#46d19a" stroke-width="14" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 75 75)" style="transition:stroke-dashoffset 1.4s cubic-bezier(.2,.8,.2,1)"/>`;
  requestAnimationFrame(() => requestAnimationFrame(() => { $('#ringFill', root).style.strokeDashoffset = C * (1 - A.completion.rate); }));
  countUp($('#rateNum', root), A.completion.rate * 100, { suffix: '%', duration: 1400 });

  // ---------- heatmap ----------
  const keys = Object.keys(A.heat).sort();
  const firstDow = (() => { const [y, m, d] = keys[0].split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); })();
  const cells = Array(firstDow).fill('<i style="visibility:hidden"></i>');
  const shade = (h) => (h <= 0 ? '#1a1c26' : h < 2 ? '#2a2766' : h < 4 ? '#4a3fb8' : h < A.targetHours ? '#7a6bff' : '#46d19a');
  keys.forEach((k) => cells.push(`<i style="background:${shade(A.heat[k])}" title="${dayLabel(k, { weekday: 'short', day: 'numeric', month: 'short' })}: ${A.heat[k].toFixed(1)}h"></i>`));
  $('#heat', root).innerHTML = cells.join('');
  const heat = $('#heat', root); heat.scrollLeft = heat.scrollWidth;

  // ---------- history ----------
  $('#hist', root).innerHTML = sessions.length ? sessions.map((s) => {
    const open = s.status !== 'completed';
    return `<tr><td>${dayLabel(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(s.startedAt)), { day: 'numeric', month: 'short' })}</td><td><b>${esc(s.subject)}</b></td><td>${dateTimeOf(s.startedAt, tz).split(', ').pop()}</td><td>${open ? '<span class="tag wait">in progress</span>' : dateTimeOf(s.endedAt, tz).split(', ').pop()}</td><td class="mono" style="text-align:right">${hms(s.durationMs)}</td></tr>`;
  }).join('') : '<tr><td colspan="5" class="empty">No sessions recorded yet.</td></tr>';

  return () => chart?.destroy();
}

function kpi(k, id, v, s, i) {
  return `<div class="card tile reveal" style="--i:${i}"><div class="k">${k}</div><div class="v" id="${id}">${v}</div><div class="s">${s}</div></div>`;
}
