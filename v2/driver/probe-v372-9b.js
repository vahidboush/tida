// probe-v372-9b.js — diagnostic probe for the V228/V229-9b regression:
// supervisor re-login after a bogus stored token is rejected.
// Harness copied from check-v228.js; VARIANT env: exact | nobogus | sweepoff.
// Logs every network request (webRequest) + verifyPassword/noteWrong/setLockout
// calls, and full login state after each loginAs attempt.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html');
const BUILT = __dirname + '/../work/built-v2.html';
const PROFILE = process.env.PROFILE || OUT + '/profile-probe9b';
const SRV = 'http://127.0.0.1:3323';
const VARIANT = process.env.VARIANT || 'exact';
const NETLOG = OUT + '/probe-9b-net.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(NETLOG, '');
const T0 = Date.now();
const t = () => ((Date.now() - T0) / 1000).toFixed(1) + 's';
const log = s => console.log('[' + t() + '] ' + s);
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
      const chunks = [];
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
  authReqTimes = authReqTimes.filter(x => now - x < 60000);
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
async function diag(tag) {
  const d = await evj(`(function(){
    var errEl = document.getElementById('adminErr');
    var dlg = document.getElementById('adminDlg');
    var okBtn = document.getElementById('adminOk');
    var sess = null; try { sess = localStorage.getItem('kb-session-v1'); } catch(e){}
    return JSON.stringify({ level: admin.level, roleId: admin.roleId||'', token: (admin.token||'').slice(0,8),
      locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec(), tries: admin.tries,
      err: errEl ? errEl.textContent : null, dlgOpen: !!(dlg && dlg.open),
      okDisabled: okBtn ? !!okBtn.disabled : null, okText: okBtn ? okBtn.textContent : null,
      bodyLocked: document.body.classList.contains('v2-locked'),
      loginPageVisible: !!document.getElementById('loginView'),
      sessStored: sess !== null, vp: window.__probeVP || [], nw: window.__probeNW || [], sl: window.__probeSL || [] });
  })()`);
  log('DIAG ' + tag + ' ' + JSON.stringify(d));
  return d;
}
async function loginAsProbe(user, pw, level) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    const dlgShown = await waitFor(async () => {
      let has = '';
      try { has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`); } catch (e) { has = 'THROW:' + (e && e.message); }
      return has === true || has === 'true';
    }, 5000, 'login dialog for ' + user + ' (attempt ' + attempt + ')');
    log('loginAs attempt ' + attempt + ' dlgShown=' + dlgShown);
    if (!dlgShown) { await diag('nodlg-attempt-' + attempt); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'nodlg' }; }
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    log('loginAs attempt ' + attempt + ' filled=' + filled);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 90000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const d = await diag('after-attempt-' + attempt + '-ok=' + ok);
    let st = { level: d.level, roleId: d.roleId, token: d.token, locked: d.locked, lockLeft: d.lockLeft };
    if (ok && st.token) return { ok: true, level: st.level, roleId: st.roleId, token: st.token };
    if (st.level === (level || 'op') && st.token) return { ok: true, level: st.level, roleId: st.roleId, token: st.token };
    if (st.locked) {
      log('loginAs attempt ' + attempt + ' hit client lockout; waiting ' + (st.lockLeft + 2) + 's');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    if (attempt < 3) { await sleep(2000); continue; }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function installWrappers() {
  await ev(`(function(){
    window.__probeVP = []; window.__probeNW = []; window.__probeSL = [];
    try {
      var _vp = admin.verifyPassword.bind(admin);
      admin.verifyPassword = async function(pw){ var r; try { r = await _vp(pw); } catch(e){ r = {ok:false, reason:'THREW:'+e.message}; } window.__probeVP.push({t: Date.now(), ok: r.ok, reason: r.reason}); return r; };
    } catch(e){}
    try {
      var _nw = admin.noteWrong.bind(admin);
      admin.noteWrong = function(){ var r = _nw(); window.__probeNW.push({t: Date.now(), locked: r, tries: admin.tries}); return r; };
    } catch(e){}
    try {
      var _sl = admin.setLockout.bind(admin);
      admin.setLockout = function(sec){ window.__probeSL.push({t: Date.now(), sec: sec}); return _sl(sec); };
    } catch(e){}
    return 'ok';
  })()`);
}
async function sweepOff() {
  await ev(`(function(){ try { clearInterval(window.__v2SweepTimer); } catch(e){} return 'ok'; })()`);
  log('sweep timer cleared');
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await installWrappers();
  if (VARIANT === 'sweepoff') await sweepOff();
  const sup = await loginAsProbe('supervisor', '1234', 'sup');
  log('RESULT first-login ' + JSON.stringify(sup));
  await win.loadURL(HTML);
  const stillIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked') }); })()`);
    return st.level === 'sup' && st.locked === false;
  }, 30000, 'still logged in after reload');
  log('RESULT session-survives-reload ' + stillIn);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML);
  await sleep(2500);
  if (VARIANT === 'sweepoff') await sweepOff();
  await installWrappers();
  const afterLock = await evj(`(function(){ var s = null; try { s = localStorage.getItem('kb-session-v1'); } catch(e){} return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked'), stored: s }); })()`);
  log('RESULT after-lock ' + JSON.stringify(afterLock));
  if (VARIANT !== 'nobogus') {
    await ev(`(function(){ try { localStorage.setItem('kb-session-v1', JSON.stringify({ token: 'bogus-token-xyz', ts: Date.now(), level: 'sup', roleId: 'role-sup', username: 'supervisor', name: 'سرپرست', scopes: [], accountId: null })); } catch(e){} return 'ok'; })()`);
    await win.loadURL(HTML);
    const afterBogus = await waitFor(async () => {
      const st = await evj(`(function(){ var s = null; try { s = localStorage.getItem('kb-session-v1'); } catch(e){} return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked'), stored: s }); })()`);
      return st.level === 'none' && st.locked === true && st.stored === null;
    }, 30000, 'bogus token rejected + cleared');
    log('RESULT bogus-rejected ' + afterBogus);
    if (VARIANT === 'sweepoff') await sweepOff();
    await installWrappers();
  }
  await diag('before-relogin');
  const sup2 = await loginAsProbe('supervisor', '1234', 'sup');
  log('RESULT re-login ' + JSON.stringify(sup2));
  await diag('after-relogin');
  log('PROBE-NET:');
  const net = fs.readFileSync(NETLOG, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  for (const n of net) {
    if (/verify|negotiate|recover|setup|salt/.test(n.url)) log('NET ' + n.url.replace(SRV, '') + ' -> ' + n.status);
  }
  log('PROBE-DONE variant=' + VARIANT);
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe9b', nodeIntegration: false, contextIsolation: true } });
  win.webContents.session.webRequest.onCompleted((d) => {
    try { fs.appendFileSync(NETLOG, JSON.stringify({ t: Date.now() - T0, url: d.url, method: d.method, status: d.statusCode }) + '\n'); } catch (e) {}
  });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 'error') console.log('PAGE-CONSOLE-ERROR ' + msg); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
