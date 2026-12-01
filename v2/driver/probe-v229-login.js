// check-v229.js — v2.29 acceptance checks (audit U-1..U-4 of the clean v2.28 build:
// KPI numbers, empty space, bg-color in dark theme, help-button margin).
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
const PROFILE = OUT + '/profile-probe-login';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v229-console.log';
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
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 90000, 'loginAs ' + user + ' (attempt ' + attempt + ')'); /* v2.37-V228FIX: 30s -> 90s — ورود روی ماشین خسته (store.init + سینک roster با bcrypt) می‌تواند از ۶۰ ثانیه بگذرد؛ در ران v228 هر سه تلاش ۷۰/۷۴ با ۶۰ ثانیه تایم‌اوت خوردند */
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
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
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function dismissV218Later() {
  const shown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghLater')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'v218 ablagh prompt');
  if (shown) { await ev(`(function(){ document.getElementById('v218AblaghLater').click(); return 'ok'; })()`); await sleep(500); }
  return shown;
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // Instrument every network call the login + AD flows make.
  await ev(`(function(){
    window.__fetchLog = [];
    var _sf = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeoutMs){ var t0 = Date.now(); try { var r = await _sf(url, opts, timeoutMs); window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; } catch(e){ window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; } };
    var _wf = window.fetch.bind(window);
    window.fetch = function(url, opts){ var t0 = Date.now(); return _wf(url, opts).then(function(r){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; }, function(e){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; }); };
    return 'ok';
  })()`);
  const tSup0 = Date.now();
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login ms=' + (Date.now()-tSup0) + ' ' + JSON.stringify(sup));
  // AD lookup + save (mirror of check 58).
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('uNid').value = '0099887721'; document.getElementById('uNid').dispatchEvent(new Event('input', {bubbles: true})); return 'ok'; })()`);
  await sleep(200);
  await ev(`(function(){ document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const lkFilled = await waitFor(async () => {
    const f = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value }); })()`);
    return f.first === 'تست' && f.last === 'ای‌دی';
  }, 20000, 'lookup fills');
  const lkVals = await evj(`(function(){ return JSON.stringify({ dn: document.getElementById('uAdDn').value, sam: document.getElementById('uAdSam').value }); })()`);
  log('PROBE lookup filled=' + lkFilled + ' ' + JSON.stringify(lkVals));
  await ev(`(function(){ var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  const lkSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '', adDn: x ? (x.adDn||'') : '' }); })()`);
    return !!u.id;
  }, 15000, 'lookup-filled user saved');
  const savedU = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '', adDn: x ? (x.adDn||'') : '', unit: x ? x.unit : '' }); })()`);
  log('PROBE saved=' + lkSaved + ' user=' + JSON.stringify(savedU));
  await dismissV218Later();
  // AD drawer (mirror of check 64).
  await ev(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    if (u) { u.ou = 'منطقه ۲'; u.unit = 'منطقه ۲'; }
    store.save();
    return 'ok';
  })()`);
  await sleep(1200);
  const tAd0 = Date.now();
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
  const drawerOpened = await waitFor(async () => {
    const d = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '' }); })()`);
    return d.open === true;
  }, 15000, 'AD drawer opens');
  const drawerState = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '', toast: (document.getElementById('toast')||{}).textContent || '' }); })()`);
  log('PROBE drawer opened=' + drawerOpened + ' ms=' + (Date.now()-tAd0) + ' ' + JSON.stringify(drawerState));
  // Operator login (mirror of check 70).
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(500);
  const tOp0 = Date.now();
  const op = await loginAs('2442925281', '1234', 'op');
  log('PROBE op login ms=' + (Date.now()-tOp0) + ' ' + JSON.stringify(op));
  const tSup20 = Date.now();
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup re-login ms=' + (Date.now()-tSup20) + ' ' + JSON.stringify(sup2));
  const fl = await evj(`(function(){ return JSON.stringify((window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('verify') >= 0 || (e.url||'').indexOf('/api/ad/') >= 0; })); })()`);
  log('PROBE fetchLog=' + JSON.stringify(fl));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probelogin', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
