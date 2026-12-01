// probe-v230-suplog.js — item 7 repro: supervisor-log filter panel rendered empty once.
// Dumps the supervisorLog + history filter panels in the realistic flows:
//  (a) supervisor login -> showView('supervisorLog') on a fresh server (empty changeLog),
//  (b) after a real change (new user via UI) -> re-open,
//  (c) load with #supervisorLog hash BEFORE login, then log in WITHOUT re-showing the view.
// Run: bash driver/run-one.sh v230-suplog probe-v230-suplog.js profile-v230-suplog
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v230-suplog';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v230-suplog-console.log';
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
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function dumpSupLog(tag) {
  const d = await evj(`(function(){
    var g = function(id){ var e = document.getElementById(id); return e ? e.innerHTML.length : -1; };
    var chips = function(id){ var e = document.getElementById(id); return e ? e.querySelectorAll('.chip').length : -1; };
    var tb = document.querySelector('#view-supervisorLog .toolbar');
    var sel = document.getElementById('slActor');
    var list = document.getElementById('slList');
    return JSON.stringify({ tag: ${J(tag)}, changeLogLen: (typeof changeLog !== 'undefined' ? changeLog.length : 'undef'),
      actChips: chips('slActChips'), kindChips: chips('slKindChips'),
      actorOpts: sel ? sel.options.length : -1, listLen: list ? list.innerHTML.length : -1,
      listText: list ? list.textContent.slice(0, 120) : '',
      toolbarDisplay: tb ? (tb.style.display || '(shown)') : 'missing',
      summaryLen: g('slSummary') });
  })()`);
  log('DUMP ' + tag + ' :: ' + JSON.stringify(d));
  return d;
}
async function dumpHistory(tag) {
  const d = await evj(`(function(){
    var chips = function(id){ var e = document.getElementById(id); return e ? e.querySelectorAll('.chip').length : -1; };
    var list = document.getElementById('histList');
    return JSON.stringify({ tag: ${J(tag)}, changeLogLen: (typeof changeLog !== 'undefined' ? changeLog.length : 'undef'),
      actChips: chips('histActChips'), kindChips: chips('histKindChips'),
      listLen: list ? list.innerHTML.length : -1, listText: list ? list.textContent.slice(0, 120) : '' });
  })()`);
  log('DUMP ' + tag + ' :: ' + JSON.stringify(d));
  return d;
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('SUPL-1 supervisor login', sup.ok === true && sup.level === 'sup', JSON.stringify(sup));

  // (a) fresh server, empty changeLog — open the supervisor log.
  await ev(`(function(){ showView('supervisorLog'); return 'ok'; })()`);
  await sleep(1200);
  const a = await dumpSupLog('a-fresh-open');
  check('SUPL-2a filter chips render on fresh server (empty log)', a.actChips === 6 && a.kindChips === 5, JSON.stringify(a));
  check('SUPL-2b actor select renders on fresh server', a.actorOpts >= 1, JSON.stringify(a));
  await shot('v230-suplog-fresh.png');

  // history view on the same empty log.
  await ev(`(function(){ showView('history'); return 'ok'; })()`);
  await sleep(1200);
  const h = await dumpHistory('a-history-fresh');
  check('SUPL-3 history filter chips render on fresh server', h.actChips === 6 && h.kindChips === 6, JSON.stringify(h));
  await shot('v230-suplog-history-fresh.png');

  // (b) a real change, then re-open the supervisor log.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887799';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'لاگ';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = 'رسمی';
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  await sleep(2500);
  await ev(`(function(){ var d = document.getElementById('adminDlg'); if (d && d.open) { var b = document.getElementById('v218AblaghLater'); if (b) b.click(); } return 'ok'; })()`);
  await sleep(1500);
  await ev(`(function(){ showView('supervisorLog'); return 'ok'; })()`);
  await sleep(1200);
  const b = await dumpSupLog('b-after-change');
  check('SUPL-4 after a real change the log lists it and chips stay rendered', b.changeLogLen >= 1 && b.actChips === 6 && b.kindChips === 5 && b.listLen > 200, JSON.stringify(b));
  await shot('v230-suplog-after-change.png');

  // (c) hash-first flow: reload with #supervisorLog, log in, do NOT re-show the view.
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML + '#supervisorLog');
  await sleep(2500);
  const c0 = await dumpSupLog('c-hash-before-login');
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('SUPL-5 re-login after hash load', sup2.ok === true, JSON.stringify(sup2));
  await sleep(2500);
  const c = await dumpSupLog('c-hash-after-login-no-reshow');
  check('SUPL-6 after hash-first login the panel is rendered (not empty)', c.actChips === 6 && c.kindChips === 5, JSON.stringify(c));
  await shot('v230-suplog-hash.png');

  check('SUPL-7 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('RESULT v230-suplog passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (failedNames.length ? ' FAILED: ' + failedNames.join(', ') : ''));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v230-suplog', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('V230-SUPLOG ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V230-SUPLOG uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
