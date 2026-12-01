// check-v221-panel-probe.js (probe only, not a driver) — v2.21 «سرورها، سامانه‌ها و وب‌سرویس‌ها»:
// - Item 3: web servers as a third kind (server/system/webserver) — same
//   capabilities: kind filter + KPI, list row, detail card, hosted systems,
//   export + unified report.
// - Item 5: SSL expiry + contract start/end on systems/web servers
//   (date inputs, status text, expiring-SSL badge in the list, export
//   columns, unified-report columns).
// - Item 6: resource-increase requests on the server form — filed by a
//   software expert (contractor request) -> routed ticket (origin resreq)
//   to a hardware expert -> approve/reject with a note; the decision
//   resolves the ticket. The request lives on the server record.
// - Item 2: setup projects (server/system rollout) — a software expert
//   may create one without the general projects.create grant (server-side
//   gate + kind lock); target server, contractor, linked ticket, declared
//   resources (software/hardware/versions/Windows/Linux).
// - Item 14: settings become the full-page «پنل مدیریتی» (#view-settings);
//   the old #serverDlg is gone; every setting stays.
// - Item 15: login busy state — «در حال ورود…» + locked form while the
//   cache derives and the store syncs; a wrong password reopens the form.
// - Item 16: always-live page — /api/health returns appVersion, the app
//   page is served no-store, the client polls and shows an update banner.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = OUT + '/profile-v221-probe';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v221-panel-probe.log';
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
function rawGet(path) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET' }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', e => resolve({ status: 0, headers: {}, body: String(e) }));
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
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
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function serverTickets(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'tickets').map(x => x.data);
}
async function serverProjects(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'projects').map(x => x.data);
}
async function serverServers(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'servers').map(x => x.data);
}
async function diag(tag) {
  const d = await evj(`(function(){
    var v = document.getElementById('view-settings');
    var sc = document.getElementById('settingsCards');
    var cards = sc ? sc.querySelectorAll('.set-card') : [];
    var r = cards.length ? cards[0].getBoundingClientRect() : null;
    var cs = sc ? getComputedStyle(sc) : null;
    var cv = v ? getComputedStyle(v) : null;
    return JSON.stringify({
      tag: TAG,
      viewOn: v ? v.classList.contains('on') : false,
      viewDisplay: cv ? cv.display : '',
      viewH: v ? v.offsetHeight : -1,
      viewScrollH: v ? v.scrollHeight : -1,
      cards: cards.length,
      cardsDisplay: cs ? cs.display : '',
      cardsVis: cs ? cs.visibility : '',
      cardsH: sc ? sc.offsetHeight : -1,
      firstCard: r ? {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)} : null,
      winW: window.innerWidth, winH: window.innerHeight,
      theme: (document.documentElement.getAttribute('data-theme') || document.body.className || '')
    });
  })()`.replace('TAG', JSON.stringify(tag)));
  log('DIAG ' + JSON.stringify(d));
  return d;
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE login level=' + sup.level);
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  await diag('panel t+1s (1020 tall)');
  await shot('v221-panel-probe-a.png');
  await sleep(4000);
  await diag('panel t+5s (1020 tall)');
  await shot('v221-panel-probe-b.png');
  win.setSize(1914, 3000);
  await sleep(900);
  await diag('panel tall+900ms (driver shot conditions)');
  await shot('v221-panel-probe-c.png');
  win.setSize(W, H);
  await sleep(500);
  log('PROBE done');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { log('[console] ' + message); });
  try {
    await win.loadURL(HTML);
    await sleep(1200);
    await run();
  } catch (e) {
    log('PROBE ERROR ' + (e && e.stack || e));
    app.quit();
  }
});
process.on('uncaughtException', (e) => { log('PROBE UNCAUGHT ' + (e && e.stack || e)); try { app.quit(); } catch (x) {} });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 300000);
