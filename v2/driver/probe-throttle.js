// check-v228.js — v2.28 acceptance checks (items 27/28/29, corporate-ابلاغ warning,
// role-net default + role-op narrow-by-default rules).
// Harness copied from check-v227.js (electron 1914x1020, dark theme, one window).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323).
// - 27a: session survives a page refresh (kb-session-v1 + boot validation);
//   logout and a bogus token both land back on the login page.
// - 27b: a global select rule matches the theme (font/border/radius/colors),
//   in dark AND light themes. The OPEN dropdown list is OS-drawn — not tested.
// - 27c: delivery-settings warning checkboxes wrap inside their box.
// - 28: no bulk control on the delivery page; deliver/return live in the
//   person edit form (checkout opens the delivery drawer prefilled, checkin
//   opens the delivery view filtered by the person).
// - 29: creating a roster account also creates the personnel record (key:
//   national ID, never duplicated); the record starts with an empty unit.
// - role-net: a fresh role-net account defaults to ALL 28 units + all servers
//   (serverScope empty); the supervisor may narrow it and the narrowing sticks
//   across sync / re-render / a role round-trip (only an empty-scopes
//   transition INTO role-net re-applies the default).
// - role-op: the OPPOSITE — a fresh راهبر gets NOTHING by default (scopes []);
//   the supervisor sets its coverage per person; the unit assignment stays
//   editable and is never hardcoded.
// - Corporate-ابلاغ rule: a setting next to the other corporate warnings
//   (default ON); saving an ابلاغ for a شرکتی person asks confirm() first —
//   warn, not a block; a رسمی person gets no warning.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-probe-throttle'; /* v2.37-V228FIX: run-one.sh پروفایل را با env می‌دهد — هاردکد باعث می‌شد ران ایزوله با نام دیگر، پروفایل کهنه (roster تست ران قبلی با rosterVersion بالاتر از سرور تازه) را به سرور تازه push کند و چک ۲۰ با «قبلاً ثبت شده» + اسکوپ‌های کهنه بخورد (۹:۱۲، ۲۳ نوامبر) */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v228-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
// NOTE: deliberately NO throttling switches here — this probe measures the default hidden-window throttling.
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
  if (authReqTimes.length >= n) {
    const wait = 61000 - (now - authReqTimes[0]);
    if (wait > 0) await sleep(wait);
  }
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
  for (let attempt = 1; attempt <= 3; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    /* v2.36-V228FIX: the login dialog opens only after requireAdmin's async
       syncWithServer finishes — on a cold server that can take >600ms, so
       the fixed sleep flaked 'nodlg' on the first login of the run while
       later logins in the same run passed. Poll for the dialog instead. */
    /* v2.36-V228FIX-2: ev سکشن مقدار خام برمی‌گرداند (boolean true)، نه
       رشته — مقایسه با 'true' رشته‌ای همیشه false بود و poll با وجود
       بازبودن دیالوگ تایم‌اوت می‌خورد (باگ خودِ فیکس اول، در اجرای
       تشخیصی با ۲۰ نمونه has=true ثابت شد). */
    const dlgShown = await waitFor(async () => {
      let has = '';
      try { has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`); } catch (e) { has = 'THROW:' + (e && e.message); }
      return has === true || has === 'true';
    }, 5000, 'login dialog for ' + user + ' (attempt ' + attempt + ')');
    if (!dlgShown) { log('loginAs ' + user + ' dialog never appeared; retrying'); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'nodlg' }; }
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 90000, 'loginAs ' + user + ' (attempt ' + attempt + ')'); /* v2.37-V228FIX: 60s -> 90s — ورود روی ماشین خسته (store.init + سینک roster با bcrypt) می‌تواند از ۶۰ ثانیه بگذرد؛ هر سه تلاش ۷۰/۷۴ با ۶۰ ثانیه تایم‌اوت خوردند */
    let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    // v2.32-LOGIN-TOKEN: the token can lag the level/ran flags under load
    // (PBKDF2 + store.init) — a login that returns an empty token poisons
    // every later API call in the block with 401s (V228-72/73 in the full
    // battery). Poll briefly for the token before accepting the login.
    if (ok && !st.token) {
      const gotTok = await waitFor(async () => {
        const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
        return !!s2.token;
      }, 8000, 'loginAs token ' + user + ' (attempt ' + attempt + ')');
      if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    }
    if (ok && st.token) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (ok && !st.token) { log('loginAs ' + user + ' level ok but token never arrived; retrying'); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'token-never-set', level: st.level, roleId: st.roleId, token: st.token }; }
    // v2.31-LOGIN-RETRY: under full-battery load the post-login sync
    // (PBKDF2 + store.init) can outrun the wait — if the level and token
    // are already right, the login itself succeeded; accept it instead
    // of failing the whole downstream block on a slow sync.
    if (st.level === (level || 'op') && st.token) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    // Any other failure (slow sync, dialog race): retry — the old code
    // only retried on lockout, so one slow login poisoned the token for
    // the rest of the block (401s + logged-out crash in run1/run2/run5).
    if (attempt < 3) { await sleep(2000); continue; }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login: ' + JSON.stringify(sup));
  // Sample every 30s for 8 minutes: (a) page setTimeout(100) round-trip,
  // (b) fetch /api/health round-trip, (c) visibilityState.
  // If hidden-window intensive throttling kicks in after ~5 min, the
  // setTimeout sample explodes from ~100ms to tens of seconds.
  for (let i = 0; i <= 16; i++) {
    const s = await evj(`(async function(){
      var t0 = Date.now();
      await new Promise(function(r){ setTimeout(r, 100); });
      var to = Date.now() - t0;
      var f0 = Date.now();
      var fr = await fetch('/api/health').then(function(r){ return r.status; }).catch(function(e){ return 0; });
      var fm = Date.now() - f0;
      return JSON.stringify({ t: Math.round((Date.now() - performance.timeOrigin) / 1000), vis: document.visibilityState, timeoutMs: to, fetchMs: fm, fetchStatus: fr });
    })()`);
    log('PROBE sample i=' + i + ' ' + JSON.stringify(s));
    if (i < 16) await sleep(30000);
  }
  log('PROBE done');
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probethrottle', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
