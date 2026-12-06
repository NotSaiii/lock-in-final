import { api } from '../api.js';
import { S, apply } from '../state.js';
import { $, esc, toast, dateTimeOf } from '../util.js';

export async function mount(root) {
  const s = S.data.settings;
  root.innerHTML = `
  <section class="page-enter">
    <div class="page-head reveal"><div><p class="eyebrow">Settings</p><h1>Parent notifications</h1><p class="sub">Real emails, sent from the server. Delivery results are shown honestly.</p></div></div>
    <div class="settings">
      <div class="stack">
        <div class="card reveal" style="--i:1">
          <h3>Parent email addresses</h3>
          <div id="provider"></div>
          <form id="mailForm" class="fields">
            <label class="field">Mother&rsquo;s email<input type="email" id="mother" autocomplete="off" placeholder="mother@example.com" value="${esc(s.motherEmail)}"></label>
            <label class="field">Father&rsquo;s email<input type="email" id="father" autocomplete="off" placeholder="father@example.com" value="${esc(s.fatherEmail)}"></label>
            <div>
              <label class="switch"><span>Email when I start studying</span><input type="checkbox" id="nStart" ${s.notifyStart ? 'checked' : ''}></label>
              <label class="switch"><span>Email when I finish a session</span><input type="checkbox" id="nEnd" ${s.notifyEnd ? 'checked' : ''}></label>
              <label class="switch"><span>Daily summary email</span><input type="checkbox" id="nDaily" ${s.notifyDaily ? 'checked' : ''}></label>
            </div>
            <label class="field">Daily summary time (${esc(s.timezone)})<input type="time" id="sumTime" value="${esc(s.summaryTime)}"></label>
            <div class="row wrapflex">
              <button class="btn primary" type="submit" id="saveMail">Save</button>
              <button class="btn" type="button" id="testMail">Send test email</button>
              <button class="btn" type="button" id="sumNow">Send today&rsquo;s summary now</button>
            </div>
          </form>
          <div class="result" id="mailResult"></div>
        </div>

        <div class="card reveal" style="--i:2">
          <div class="row between"><h3 style="margin:0">Email delivery log</h3><button class="btn sm" id="reloadLog">Refresh</button></div>
          <div class="scroll-x" style="margin-top:12px"><table class="table"><thead><tr><th>When</th><th>To</th><th>Email</th><th>Status</th></tr></thead><tbody id="log"></tbody></table></div>
        </div>
      </div>

      <div class="stack">
        <div class="card reveal" style="--i:3">
          <h3>Study plan</h3>
          <form id="planForm" class="fields">
            <label class="field">Student name<input type="text" id="sname" maxlength="60" value="${esc(s.studentName)}"></label>
            <label class="field">Board exam date<input type="date" id="exam" value="${esc(s.examDate)}"></label>
            <label class="field">Daily study target (hours)<input type="number" id="tgt" min="0.5" max="16" step="0.5" value="${s.dailyTargetHours}"></label>
            <label class="field">Commitment start date<input type="date" id="cstart" value="${esc(s.commitmentStart)}"></label>
            <div><button class="btn primary" type="submit">Save plan</button></div>
          </form>
        </div>
        <div class="card reveal" style="--i:4">
          <h3>Security</h3>
          <form id="pwForm" class="fields">
            <label class="field">Current password<input type="password" id="pwCur" autocomplete="current-password"></label>
            <label class="field">New password (8+ characters)<input type="password" id="pwNew" autocomplete="new-password" minlength="8"></label>
            <div class="row wrapflex"><button class="btn" type="submit">Change password</button><button class="btn danger" type="button" id="logout">Sign out</button></div>
          </form>
        </div>
        <div class="card reveal" style="--i:5">
          <h3>Browser alerts</h3>
          <p class="muted" style="font-size:14px;margin-bottom:12px">Get a desktop/phone notification when a break unlocks.</p>
          <button class="btn" id="notif">${'Notification' in window ? (Notification.permission === 'granted' ? 'Alerts are on' : 'Enable alerts') : 'Not supported in this browser'}</button>
        </div>
      </div>
    </div>
  </section>`;

  const provider = $('#provider', root);
  provider.innerHTML = s.emailConfigured
    ? `<div class="banner ok">Email connected (${s.emailProvider === 'gmail' ? 'Gmail' : 'Resend'}). Sending from <b>${esc(s.fromAddress)}</b>.</div>`
    : `<div class="banner bad"><b>Email is not set up.</b> Add <code>GMAIL_USER</code> and <code>GMAIL_APP_PASSWORD</code> (or <code>RESEND_API_KEY</code>) to the <code>.env</code> file, then restart the app. No emails can be sent until then (see README).</div>`;

  const busy = (btn, on, label) => { btn.disabled = on; if (label) btn.dataset.l = btn.dataset.l || btn.textContent; btn.textContent = on ? label : (btn.dataset.l || btn.textContent); };
  const showResults = (results) => {
    $('#mailResult', root).innerHTML = results.map((r) => r.ok
      ? `<div><span class="tag ok">Sent</span><b>${esc(r.label)}</b><span class="muted">${esc(r.email)}</span></div>`
      : `<div><span class="tag bad">Failed</span><b>${esc(r.label)}</b><span class="muted">${esc(r.email)}</span><span style="color:var(--red);flex-basis:100%">${esc(r.error)}</span></div>`).join('');
  };

  async function save() {
    const d = await api('/settings', { method: 'PUT', body: {
      motherEmail: $('#mother', root).value, fatherEmail: $('#father', root).value,
      notifyStart: $('#nStart', root).checked, notifyEnd: $('#nEnd', root).checked, notifyDaily: $('#nDaily', root).checked,
      summaryTime: $('#sumTime', root).value || '22:00',
    } });
    apply(d);
  }

  $('#mailForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('#saveMail', root); busy(b, true, 'Saving…');
    try { await save(); toast('Settings saved', '', 'ok'); } catch (err) { toast('Not saved', err.message, 'bad'); }
    busy(b, false);
  });

  const withEmail = (btnId, path, label) => $(btnId, root).addEventListener('click', async (e) => {
    const b = e.currentTarget; busy(b, true, label);
    $('#mailResult', root).innerHTML = '';
    try {
      await save();
      const { results } = await api(path, { method: 'POST' });
      showResults(results);
      const ok = results.every((r) => r.ok);
      toast(ok ? 'Email sent' : 'Email failed', ok ? results.map((r) => r.label).join(' & ') : results.filter((r) => !r.ok).map((r) => r.error).join(' | '), ok ? 'ok' : 'bad', ok ? 5000 : 12000);
    } catch (err) { toast('Could not send', err.message, 'bad'); }
    busy(b, false); loadLog();
  });
  withEmail('#testMail', '/email/test', 'Sending…');
  withEmail('#sumNow', '/email/summary', 'Sending…');

  $('#planForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      apply(await api('/settings', { method: 'PUT', body: {
        studentName: $('#sname', root).value, examDate: $('#exam', root).value,
        dailyTargetHours: Number($('#tgt', root).value), commitmentStart: $('#cstart', root).value,
      } }));
      toast('Study plan saved', '', 'ok');
    } catch (err) { toast('Not saved', err.message, 'bad'); }
  });

  $('#pwForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/settings/password', { method: 'POST', body: { current: $('#pwCur', root).value, next: $('#pwNew', root).value } });
      $('#pwCur', root).value = ''; $('#pwNew', root).value = '';
      toast('Password changed', 'Other devices were signed out.', 'ok');
    } catch (err) { toast('Password not changed', err.message, 'bad'); }
  });
  $('#logout', root).addEventListener('click', async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); location.reload(); });
  $('#notif', root).addEventListener('click', async (e) => {
    if (!('Notification' in window)) return;
    const p = await Notification.requestPermission();
    e.target.textContent = p === 'granted' ? 'Alerts are on' : 'Alerts blocked in browser settings';
  });

  async function loadLog() {
    try {
      const list = await api('/emails?limit=30');
      const tz = S.data.timezone;
      const kinds = { session_start: 'Session start', session_end: 'Session end', daily_summary: 'Daily summary', daily_summary_manual: 'Daily summary', test: 'Test' };
      $('#log', root).innerHTML = list.length ? list.map((x) => `<tr>
        <td style="white-space:nowrap">${dateTimeOf(x.createdAt, tz)}</td><td>${esc(x.to)}</td><td>${esc(kinds[x.kind] || x.kind)}</td>
        <td>${x.status === 'sent' ? '<span class="tag ok">Sent</span>' : x.status === 'failed' ? `<span class="tag bad" title="${esc(x.error)}">Failed</span><div class="muted" style="font-size:12px;max-width:220px">${esc(x.error)}</div>` : '<span class="tag wait">Sending</span>'}</td></tr>`).join('')
        : '<tr><td colspan="4" class="empty">Nothing sent yet.</td></tr>';
    } catch (err) { $('#log', root).innerHTML = `<tr><td colspan="4" class="empty">${esc(err.message)}</td></tr>`; }
  }
  $('#reloadLog', root).addEventListener('click', loadLog);
  loadLog();
  return () => {};
}
