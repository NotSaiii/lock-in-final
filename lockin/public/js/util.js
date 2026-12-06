export const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const IS_MOBILE = matchMedia('(max-width: 820px)').matches;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const pad = (n) => String(n).padStart(2, '0');

export function hms(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}
export function ms2(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}
export function human(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60);
  if (h) return `${h}h ${pad(m)}m`;
  if (m) return `${m}m`;
  return `${t}s`;
}
export const hoursFmt = (ms) => (ms / 3600000).toFixed(2);

export function timeOf(ts, tz) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts));
}
export function dateTimeOf(ts, tz) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts));
}
export function dayLabel(key, opts = { day: 'numeric', month: 'short' }) {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

// ---------- number count-up ----------
export function countUp(el, to, { duration = 1100, decimals = 0, suffix = '', from = 0 } = {}) {
  if (REDUCED) { el.textContent = to.toFixed(decimals) + suffix; return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / duration);
    const e = 1 - Math.pow(1 - p, 4);
    el.textContent = (from + (to - from) * e).toFixed(decimals) + suffix;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- 3D tilt on pointer ----------
export function tilt(el, { max = 10, scale = 1.02 } = {}) {
  if (REDUCED || matchMedia('(hover: none)').matches) return;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - .5;
    const y = (e.clientY - r.top) / r.height - .5;
    el.classList.add('tilting');
    el.style.transform = `perspective(800px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) scale(${scale})`;
  });
  el.addEventListener('pointerleave', () => {
    el.classList.remove('tilting');
    el.style.transform = '';
  });
}

// ---------- button ripple (delegated) ----------
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('.btn');
  if (!b || b.disabled) return;
  const r = b.getBoundingClientRect();
  const s = Math.max(r.width, r.height);
  const dot = document.createElement('span');
  dot.className = 'ripple';
  dot.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
  b.appendChild(dot);
  setTimeout(() => dot.remove(), 650);
});

// ---------- toasts ----------
export function toast(title, body = '', kind = '', ms = 5200) {
  const host = $('#toasts');
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}`;
  host.appendChild(t);
  const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 360); };
  t.addEventListener('click', kill);
  if (ms) setTimeout(kill, ms);
  while (host.children.length > 4) host.firstChild.remove();
  return t;
}

// ---------- sound + system notifications ----------
let audio;
export function beep(kind = 'up') {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'up' ? [660, 880, 1100] : [520, 390];
    notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t = audio.currentTime + i * 0.16;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.15, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.32);
    });
  } catch { /* audio is optional */ }
}

export function systemNotify(title, body) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'lockin' });
  } catch { /* optional */ }
}

export const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
