import { api } from '../api.js';
import { $, esc, tilt } from '../util.js';

// Resolves once the user is signed in.
export function showAuth(root, configured) {
  return new Promise((resolve) => {
    root.innerHTML = `
    <div class="auth"><div class="card auth-card reveal">
      <p class="eyebrow">Lock-In Tracker</p>
      <h1>${configured ? 'Welcome back, Sai.' : 'Create your password'}</h1>
      <p class="muted">${configured ? 'Enter your password to continue.' : 'This protects your dashboard. Use at least 8 characters.'}</p>
      <form id="f">
        <input type="password" id="pw" placeholder="Password" autocomplete="${configured ? 'current-password' : 'new-password'}" minlength="${configured ? 1 : 8}" required autofocus>
        ${configured ? '' : '<input type="password" id="pw2" placeholder="Confirm password" autocomplete="new-password" minlength="8" required>'}
        <div class="hint err" id="err"></div>
        <button class="btn primary big" type="submit">${configured ? 'Unlock' : 'Create &amp; enter'}</button>
      </form>
    </div></div>`;
    tilt($('.auth-card', root), { max: 6, scale: 1 });
    $('#f', root).addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#err', root);
      err.textContent = '';
      const pw = $('#pw', root).value;
      if (!configured && pw !== $('#pw2', root).value) { err.textContent = 'Passwords do not match.'; return; }
      const btn = e.submitter; btn.disabled = true;
      try {
        await api(configured ? '/auth/login' : '/auth/setup', { method: 'POST', body: { password: pw } });
        resolve();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    });
  });
}
