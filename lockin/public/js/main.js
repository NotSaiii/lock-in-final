import { api, setUnauthorizedHandler } from './api.js';
import { S, refresh, subscribe, onTick, startLoop, live } from './state.js';
import { $, $$, hms } from './util.js';
import { startBackground } from './bg3d.js';
import { showAuth } from './pages/auth.js';

const app = $('#app');
let bg = null;
try { bg = startBackground($('#bg3d')); } catch { /* the app works fine without the backdrop */ }

setUnauthorizedHandler(() => location.reload());

const ROUTES = {
  '/': () => import('./pages/dashboard.js'),
  '/analytics': () => import('./pages/analytics.js'),
  '/settings': () => import('./pages/settings.js'),
};
let cleanup = null;
let routeToken = 0;

function shell() {
  app.innerHTML = `
    <header class="nav">
      <div class="brand"><i></i>Lock-In</div>
      <nav class="nav-links"><a href="#/" data-r="/">Dashboard</a><a href="#/analytics" data-r="/analytics">Analytics</a><a href="#/settings" data-r="/settings">Settings</a></nav>
      <div class="nav-spacer"></div>
      <a class="mini-timer" id="miniTimer" href="#/"><span class="dot"></span><span id="miniText">00:00:00</span></a>
    </header>
    <main class="wrap" id="view"></main>
    <nav class="tabbar"><a href="#/" data-r="/">Dashboard</a><a href="#/analytics" data-r="/analytics">Analytics</a><a href="#/settings" data-r="/settings">Settings</a></nav>`;
  const mini = $('#miniTimer'), txt = $('#miniText');
  onTick((l) => {
    const on = (l.status === 'running' || l.status === 'paused') && currentRoute() !== '/';
    mini.classList.toggle('on', on);
    mini.classList.toggle('paused', l.status === 'paused');
    if (on) txt.textContent = `${hms(l.sessionMs)} · ${l.sess.subject}`;
  });
}

const currentRoute = () => (location.hash.replace(/^#/, '') || '/').split('?')[0];

async function route() {
  const token = ++routeToken;
  const path = ROUTES[currentRoute()] ? currentRoute() : '/';
  $$('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === path));
  cleanup?.(); cleanup = null;
  const view = $('#view');
  view.innerHTML = '';
  scrollTo({ top: 0 });
  try {
    const mod = await ROUTES[path]();
    if (token !== routeToken) return;
    const c = await mod.mount(view);
    if (token !== routeToken) { c?.(); return; }
    cleanup = c;
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="banner bad">Something went wrong loading this page: ${String(e.message || e)}</div>`;
  }
}

async function boot() {
  let status;
  try { status = await api('/auth/status'); }
  catch (e) { app.innerHTML = `<div class="auth"><div class="card auth-card"><h1>Can’t reach the server</h1><p class="muted">${e.message}</p><button class="btn primary" onclick="location.reload()" style="margin-top:16px">Retry</button></div></div>`; return; }

  if (!status.authed) await showAuth(app, status.configured);
  try { await refresh(); }
  catch (e) { app.innerHTML = `<div class="auth"><div class="card auth-card"><h1>Couldn’t load your data</h1><p class="muted">${e.message}</p></div></div>`; return; }

  shell();
  startLoop();
  addEventListener('hashchange', route);
  route();
}
boot();
