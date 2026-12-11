// check-v223.js — v2.23 «پولینگ ۵ ثانیه‌ای» (تنها تغییر این نسخه):
// - v2StartRecPull: setInterval 30000 -> 5000 (ManageEngine OpManager
//   standard refresh). Messenger poll stays 15s, app-version poll stays
//   60s, pull fetch timeout stays 6000ms.
// - Live proof: count /api/records?since= GETs in a quiet 12s window —
//   at a 5s interval there must be >= 2 (at 30s there would be 0).
// - Dark theme is applied the proven way (localStorage + reload —
//   store.setTheme('dark') only writes localStorage, the boot script in
//   <head> applies it at parse time), so these shots are genuinely dark.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v223'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v4.05 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v223-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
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
  // capturePage() in this headless Electron lags the DOM by one frame —
  // wait for 2 rAF + 600ms so the compositor presents the current frame.
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 600))))`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  // Dark theme, the proven way: localStorage first, then reload — the boot
  // script in <head> applies data-theme at parse time.
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(1200);
  const theme = await ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  check('V223-0 dark theme applied (data-theme=dark)', theme === 'dark', theme);
  if (!SRV) { check('V223-0b SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V223-1 built HTML shows v4.05', built.indexOf('v4.05 • شبکه‌ای') >= 0);
  const pi = built.indexOf('v2StartRecPull=function');
  const pullBlock = pi >= 0 ? built.slice(pi, pi + 3000) : '';
  // NOTE: build_v2.py minifies JS — 5000 -> 5e3, 30000 -> 3e4, and the
  // v2.23-POLL comment is stripped (template-only, like SEAM-AUTO JS
  // comments); the live check V223-10 is the real proof of the interval.
  // v2.30-SELFSUP: the pull interval is no longer a hardcoded 5000 — it is
  // v2PollSec()*1000 (stats.pollSec, default 5, configurable in settings).
  check('V223-2 built HTML: records pull interval is configurable via v2PollSec (default 5s, no hardcoded 3e4)',
    pi >= 0 && pullBlock.indexOf('v2PollSec()*1e3') >= 0 && pullBlock.indexOf('3e4') < 0,
    'pullIdx=' + pi + ' hasPollSec=' + (pullBlock.indexOf('v2PollSec()*1e3') >= 0));
  const mi = built.indexOf('msgPollTimer=setInterval');
  const msgBlock = mi >= 0 ? built.slice(mi, mi + 400) : '';
  check('V223-3 messenger poll untouched (15s -> minified 15e3)', mi >= 0 && msgBlock.indexOf('15e3') >= 0, msgBlock.slice(0, 120));
  check('V223-4 app-version poll untouched (60s -> minified 6e4)', built.indexOf('setInterval(checkAppVersion,6e4)') >= 0);
  check('V223-5 pull fetch timeout untouched (6000ms -> minified 6e3)', pullBlock.indexOf(',6e3)') >= 0);

  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V223-6 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V223-7 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V223-8 footer + sidebar show v2.40', ver.side.indexOf('v4.05') >= 0 && ver.foot.indexOf('v4.05') >= 0, JSON.stringify(ver));
  const timerOn = await evj(`(function(){ return JSON.stringify({ has: !!window.__v2PullTimer, mode: store.mode, online: store.online }); })()`);
  check('V223-9 records pull timer is running (network mode)', timerOn.has === true && timerOn.mode === 'network' && timerOn.online === true, JSON.stringify(timerOn));

  // ---- live proof: count the pull's GETs in a quiet 12s window ----
  await sleep(3000); // let login/sync one-off pulls settle
  await ev(`(function(){ window.__recPullN = 0; var _f = window.fetch.bind(window); window.fetch = function(u, o){ try { var s = String(u); if (s.indexOf('/api/records?since=') >= 0) window.__recPullN++; } catch(e){} return _f(u, o); }; return 'ok'; })()`);
  await sleep(12000);
  const live = await evj(`(function(){ return JSON.stringify({ n: window.__recPullN || 0 }); })()`);
  check('V223-10 live: pull fires ~every 5s (>=2 records GETs in 12s)', live.n >= 2, JSON.stringify(live));

  // ---- item 16: health appVersion + update banner ----
  const health = await api('/api/health', '');
  check('V223-11 /api/health returns appVersion 4.05', health.status === 200 && health.body && health.body.appVersion === '4.05', JSON.stringify(health.body));
  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'4.05'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);
  check('V223-12 update banner stays off for appVersion 4.05', bannerOff.on === false, JSON.stringify(bannerOff));

  // ---- visual pass (dark, 1914x1020) ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  await shot('v223-servers.png');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  await shot('v223-final.png');

  check('V223-13 zero console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('V223 RESULT passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { if (level >= 2 && !/Content[- ]Security[- ]Policy|Electron Security Warning/.test(message)) { consoleErrors++; log('CONSOLE-ERROR ' + message); } });
  try {
    await win.loadURL(HTML);
    await sleep(1200);
    await run();
  } catch (e) {
    log('V223 ERROR ' + (e && e.stack || e));
    app.quit();
  }
});
process.on('uncaughtException', (e) => { log('V223 UNCAUGHT ' + (e && e.stack || e)); try { app.quit(); } catch (x) {} });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
