// check-v220.js — v2.20: departments (اداره‌ها) + fine-grained per-person
// permissions (دسترسی‌های ریز) + roster card rename + server/system
// coordination row (item 1).
// - Departments: a reference collection (like roles) seeded with the two
//   defaults («اداره سخت‌افزار و شبکه», «اداره نرم‌افزار»); the supervisor
//   adds/edits/deletes them from the settings «کارشناسان و راهبرها» card
//   (manager with edit dialog + sub-department parent; delete refused
//   while members or sub-departments exist). Supervisor-only write.
// - Fine-grained perms: three keys (servers.manage, tickets.manage,
//   projects.create) per roster entry; defaults follow the role (op/net
//   may manage servers/tickets and create projects, sw/guest may not
//   create projects); a deny blocks the write server-side (403 on
//   /api/records, server-wins on whole-state POST), not just the button.
// - Rename: the «لیست راهبرها» card is now «کارشناسان و راهبرها»
//   (button «افزودن کارشناس و راهبر»); the role name «راهبر» stays.
//   Exception (deliberate): the login error string «چنین نام کاربری‌ای
//   در لیست راهبرها نیست» is unchanged — check-v212 asserts it.
// - Coordination (item 1): every server/system card shows a «هماهنگی»
//   row — systems: «مدیریت سامانه: کارشناس نرم‌افزار (…)»; servers:
//   «هماهنگی مشترک: کارشناس نرم‌افزار (…) + کارشناس سخت‌افزار و شبکه (…)»
//   (names from the roster, both roles see it).
// - The pilot roster is rebuilt first (v2.18 flow); the rebuild assigns
//   net-1/net-2 to dept-hw-net and sw-1/sw-2 to dept-sw.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v220';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v220-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + ' :: ' + (extra || '')); }
}
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  // Server allows 10 auth requests / minute / IP (CC6.8); the app makes
  // ~2 auth calls the driver does not count (an extra supervisor verify
  // was seen in the server audit), so pace at 8, not 9 — 8 + 2 = 10.
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  // A 429 from the server (auth rate limit) sets a 60s CLIENT lockout:
  // the next logins never even open the dialog (requireAdmin bails on
  // isLockedOut). If that happens, wait the lockout out and retry once.
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth();
    await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return st;
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return st;
  }
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function serverDepartments(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'departments').map(x => x.data);
}
const PILOT = [
  { u: 'op-1', role: 'role-op' }, { u: 'op-2', role: 'role-op' },
  { u: 'op-3', role: 'role-op' }, { u: 'op-4', role: 'role-op' },
  { u: 'op-5', role: 'role-op' }, { u: 'op-6', role: 'role-op' },
  { u: 'op-7', role: 'role-op' }, { u: 'op-8', role: 'role-op' },
  { u: 'net-1', role: 'role-net' }, { u: 'net-2', role: 'role-net' },
  { u: 'sw-1', role: 'role-sw' }, { u: 'sw-2', role: 'role-sw' },
  { u: 'mgr-1', role: 'role-admin' }, { u: 'guest-1', role: 'role-guest' },
];
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login: ' + JSON.stringify(sup));
  const supTok = sup.token || '';
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'rebuild toast');
  log('PROBE rebuild toast: ' + rebuilt);
  await sleep(1000);
  // Deny servers.manage for sw-1 (driver V220-21).
  await ev(`(function(){ pickRosterEntry('sw-1'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="sw-1"]'); var cb = row ? row.querySelector('.roster-perm[value="servers.manage"]') : null; if (cb) cb.checked = false; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const denyOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'deny save toast');
  log('PROBE sw-1 deny save toast: ' + denyOk);
  await sleep(800);
  const afterDeny = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-1'); return JSON.stringify({ local: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null }); })()`);
  log('PROBE local sw-1 after deny save: ' + JSON.stringify(afterDeny));
  // Grant projects.create to sw-2 (driver V220-23).
  await ev(`(function(){ pickRosterEntry('sw-2'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="sw-2"]'); var cb = row ? row.querySelector('.roster-perm[value="projects.create"]') : null; if (cb) cb.checked = true; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'grant save toast');
  log('PROBE sw-2 grant save toast: ' + grantOk);
  await sleep(800);
  const afterGrant = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ local: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null }); })()`);
  log('PROBE local sw-2 after grant save: ' + JSON.stringify(afterGrant));
  const srv = await serverRoster(supTok);
  log('PROBE server sw-2 after grant: ' + JSON.stringify(srv.find(r => r.username === 'sw-2')));
  await closeSettings();
  // sw-1 login (driver V220-25/26).
  const sw1 = await loginAs('sw-1', '1234', 'op');
  log('PROBE sw-1 login: ' + JSON.stringify(sw1));
  const st1 = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-1'); var e2 = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ permGrant: admin.permGrant, permDeny: admin.permDeny, canSrv: canManageServers(), sw1entry: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null, sw2entry: e2 ? { permGrant: e2.permGrant, permDeny: e2.permDeny } : null }); })()`);
  log('PROBE sw-1 session state: ' + JSON.stringify(st1));
  // sw-2 login (driver V220-32/33).
  const sw2 = await loginAs('sw-2', '1234', 'op');
  log('PROBE sw-2 login: ' + JSON.stringify(sw2));
  const st2 = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ permGrant: admin.permGrant, permDeny: admin.permDeny, canCreate: canCreateProject(), entry: e ? { permGrant: e.permGrant, permDeny: e.permDeny, name: e.name, id: e.id } : null, rosterN: (admin.roster || []).length }); })()`);
  log('PROBE sw-2 session state: ' + JSON.stringify(st2));
  log('PROBE done');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
