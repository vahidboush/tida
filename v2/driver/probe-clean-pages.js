// probe-clean-pages.js — screenshots of the CLEAN v2.28 build (no pilot data):
// 1) settings → admins (operators page; roster must be EMPTY)
// 2) settings → neteq (network equipment types manager; 11 default types)
// Fresh server on :3329 with built-v2-clean.html as app.html, sup 1234 (test-only).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2-clean.html';
const PROFILE = OUT + '/profile-clean-pages';
const SRV = 'http://127.0.0.1:3329';
const LOG = OUT + '/probe-clean-pages.log';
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
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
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
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function run() {
  const health = await api('/api/health', '');
  log('health: ' + JSON.stringify(health.body));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(sup));
  if (!sup.ok) { log('LOGIN FAILED'); return; }
  const roster = await api('/api/admin/roster', sup.token);
  const rosterCount = (roster.body && roster.body.roster) ? roster.body.roster.length : -1;
  log('server roster count: ' + rosterCount);
  const pageRoster = await evj(`(function(){ var t = document.getElementById('adminsList') || document.querySelector('[data-setsec="admins"]'); var rows = document.querySelectorAll('#adminsList tr, .admin-row, [data-admin-row]'); return JSON.stringify({ rows: rows.length, hasPilot: (document.body.innerText || '').indexOf('نیما عسگری') >= 0 || (document.body.innerText || '').indexOf('بهروز کریمی') >= 0 }); })()`);
  log('page roster probe: ' + JSON.stringify(pageRoster));
  await openSettings('admins');
  await shot('probe-clean-admins.png');
  const neteq = await evj(`(function(){ return JSON.stringify({ n: (typeof NETEQ_TYPES !== 'undefined' ? NETEQ_TYPES.length : -1), names: (typeof NETEQ_TYPES !== 'undefined' ? NETEQ_TYPES.map(function(t){ return t.name || t; }) : []) }); })()`);
  log('NETEQ_TYPES: ' + JSON.stringify(neteq));
  await openSettings('neteq');
  await shot('probe-clean-neteq.png');
  log('DONE roster=' + rosterCount);
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:cleanpages', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { fs.appendFileSync(LOG, JSON.stringify({ level, msg }) + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('probe uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 300000);
