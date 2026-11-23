// clean-audit.js — VISUAL AUDIT ONLY of the CLEAN v2.28 build (no pilot data).
// Read-only: takes screenshots in both themes, logs console messages and
// empty-state observations. NEVER edits app code, build scripts or server data.
// Server: fresh kb-v2.28 on :3329 (probe-clean-pages), sup 1234, NO roster seed.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver/clean-audit-v228';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2-clean.html';
const PROFILE = OUT + '/profile';
const SRV = 'http://127.0.0.1:3329';
const LOG = OUT + '/console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => { let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) { const wait = 61000 - (now - authReqTimes[0]); if (wait > 0) await sleep(wait); }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||''}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, token: st.token };
    return { ok: false, reason: 'level-never-' + level, level: st.level };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  if (section) {
    await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
    await sleep(600);
  }
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function setTheme(theme) {
  await ev(`(function(){ try { closeAdminDlg(); } catch(e){} try { closeDrawers(); } catch(e){} var a = loadAppearance(); a.theme = ${J(theme)}; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(900);
}
async function goView(v) {
  await ev(`(function(){ try { closeDrawers(); } catch(e){} showView(${J(v)}); return 'ok'; })()`);
  await sleep(900);
}
// Horizontal-overflow + visible-text probe for the current view.
async function probeView(label) {
  try {
    return await evj(`(function(){
      var de = document.documentElement;
      var bad = [];
      var els = document.querySelectorAll('body *');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        var r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (r.right > window.innerWidth + 1 || r.left < -1) {
          bad.push((el.tagName || '?') + '.' + (typeof el.className === 'string' ? el.className.split(' ')[0] : '') + '#' + (el.id || '') + ' right=' + Math.round(r.right) + ' left=' + Math.round(r.left) + ' txt=' + (el.textContent || '').trim().slice(0, 40));
          if (bad.length >= 8) break;
        }
      }
      var vis = [];
      document.querySelectorAll('main [data-view], .view.on, [id^="view-"].on').forEach(function(v){ vis.push(v.id || v.getAttribute('data-view') || v.className); });
      return JSON.stringify({ label: ${J('')}, scrollW: de.scrollWidth, innerW: window.innerWidth, hOverflow: de.scrollWidth > window.innerWidth + 1, bad: bad, visibleViews: vis, theme: document.documentElement.getAttribute('data-theme'), bodyText: (document.body.innerText || '').slice(0, 600) });
    })()`);
  } catch (e) { return { label, error: String(e) }; }
}
const OBS = { views: [], counts: {}, notes: [] };
async function captureView(theme, file, nav) {
  await nav();
  const p = await probeView(file);
  p.file = file; p.theme = theme;
  OBS.views.push(p);
  await shot(file);
}
async function run() {
  const health = await api('/api/health', '');
  log('health: ' + JSON.stringify(health.body));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // --- dark login page (locked, before login) ---
  const locked0 = await evj(`(function(){ return JSON.stringify({ locked: document.body.classList.contains('v2-locked'), level: admin.level, theme: document.documentElement.getAttribute('data-theme') }); })()`);
  log('pre-login state: ' + JSON.stringify(locked0));
  await shot('dark-login.png');
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(sup));
  if (!sup.ok) { log('LOGIN FAILED — aborting'); OBS.notes.push('LOGIN FAILED: ' + JSON.stringify(sup)); return; }
  // --- empty-state counts (server + client) ---
  const roster = await api('/api/admin/roster', sup.token);
  const counts = await evj(`(function(){ return JSON.stringify({ users: (typeof users !== 'undefined' ? users.length : -1), tickets: (typeof tickets !== 'undefined' ? tickets.length : -1), deliveries: (typeof deliveries !== 'undefined' ? deliveries.length : -1), netEquip: (typeof netEquip !== 'undefined' ? netEquip.length : -1), servers: (typeof servers !== 'undefined' ? servers.length : -1), projects: (typeof projects !== 'undefined' ? projects.length : -1), rosterInPage: (typeof admin !== 'undefined' && admin.roster ? admin.roster.length : -1), hasPilotName: (document.body.innerText || '').indexOf('نیما عسگری') >= 0 || (document.body.innerText || '').indexOf('بهروز کریمی') >= 0 || (document.body.innerText || '').indexOf('محمدیان') >= 0, usersBaseEmpty: (typeof USERS_BASE !== 'undefined' ? USERS_BASE.length : 'n/a') }); })()`);
  counts.serverRoster = (roster.body && roster.body.roster) ? roster.body.roster.length : -1;
  OBS.counts = counts;
  log('counts: ' + JSON.stringify(counts));
  await sleep(500);
  // --- DARK pass ---
  await captureView('dark', 'dark-dashboard.png', () => goView('home'));
  await captureView('dark', 'dark-settings.png', () => openSettings(null));
  await captureView('dark', 'dark-settings-admins.png', () => openSettings('admins'));
  await captureView('dark', 'dark-settings-neteq.png', () => openSettings('neteq'));
  await captureView('dark', 'dark-settings-delivery.png', () => openSettings('delivery'));
  await captureView('dark', 'dark-settings-appearance.png', () => openSettings('appearance'));
  await closeSettings();
  await captureView('dark', 'dark-users.png', () => goView('users'));
  await captureView('dark', 'dark-tickets.png', () => goView('tickets'));
  await captureView('dark', 'dark-delivery.png', () => goView('delivery'));
  await captureView('dark', 'dark-netequip.png', () => goView('netequip'));
  await captureView('dark', 'dark-servers.png', () => goView('servers'));
  await captureView('dark', 'dark-projects.png', () => goView('mizito'));
  await captureView('dark', 'dark-book.png', () => goView('book'));
  await captureView('dark', 'dark-quiz.png', () => goView('quiz'));
  // --- LIGHT pass ---
  await setTheme('light');
  const themeNow = await evj(`(function(){ return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme') }); })()`);
  log('theme after switch: ' + JSON.stringify(themeNow));
  await captureView('light', 'light-dashboard.png', () => goView('home'));
  await captureView('light', 'light-settings.png', () => openSettings(null));
  await captureView('light', 'light-settings-admins.png', () => openSettings('admins'));
  await captureView('light', 'light-settings-neteq.png', () => openSettings('neteq'));
  await captureView('light', 'light-settings-delivery.png', () => openSettings('delivery'));
  await captureView('light', 'light-settings-appearance.png', () => openSettings('appearance'));
  await closeSettings();
  await captureView('light', 'light-users.png', () => goView('users'));
  await captureView('light', 'light-tickets.png', () => goView('tickets'));
  await captureView('light', 'light-delivery.png', () => goView('delivery'));
  await captureView('light', 'light-netequip.png', () => goView('netequip'));
  await captureView('light', 'light-servers.png', () => goView('servers'));
  await captureView('light', 'light-projects.png', () => goView('mizito'));
  await captureView('light', 'light-book.png', () => goView('book'));
  await captureView('light', 'light-quiz.png', () => goView('quiz'));
  // --- light login page ---
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML);
  await sleep(2500);
  const lockedL = await evj(`(function(){ return JSON.stringify({ locked: document.body.classList.contains('v2-locked'), level: admin.level, theme: document.documentElement.getAttribute('data-theme') }); })()`);
  log('light login state: ' + JSON.stringify(lockedL));
  await shot('light-login.png');
  fs.writeFileSync(OUT + '/observations.json', JSON.stringify(OBS, null, 2));
  log('DONE');
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:cleanaudit', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => { fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n'); });
  win.webContents.on('did-fail-load', (e, code, desc, url) => { fs.appendFileSync(LOG, JSON.stringify({ level: 'fail-load', msg: desc, code, url }) + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('AUDIT ERROR ' + (e && e.stack ? e.stack : e)); fs.appendFileSync(LOG, JSON.stringify({ level: 'audit-error', msg: String(e && e.stack ? e.stack : e) }) + '\n'); }
  try { fs.writeFileSync(OUT + '/observations.json', JSON.stringify(OBS, null, 2)); } catch (e) {}
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('audit uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 420000);
