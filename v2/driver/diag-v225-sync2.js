// diag-v225-sync.js — pin down V217-4c: after a roster/add, does
// admin.syncWithServer() merge the new entry into the client roster?
// Instruments: server rosterVersion (status), client rosterVersion,
// fetchRoster() result, syncWithServer() errors, admin.roster after.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const FX_PW = 'FixtureOp1234'; // v2.74-HASH-ONLY: roster/add fixture temp password, also >= 10 runes
const LOG = OUT + '/diag-v225-sync.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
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
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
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
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth();
    await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
    if (ok) return st;
    return st;
  }
}
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup: ' + s.status);
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  const roster = (function () { // v2.74-AUDIT: v2/pilot-data/roster.json no longer exists; build the 14-entry roster from driver/test-roster-14.json like seed-test-roster.js
    const fx = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf8'));
    return fx.accounts.map(function (a) {
      const salt = crypto.randomBytes(16).toString('hex');
      return { id: a.id, name: a.name, salt: salt, hash: crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex'), mustChange: false, username: a.username, roleId: a.roleId, scopes: a.scopes === 'ALL_UNITS' ? fx.units.slice() : (a.scopes || []), serverScope: [], responsibilities: [], adLinked: false, disabled: false, test: false, allowKeyEdit: false, allowAblagh: false, departmentId: a.departmentId || '', permGrant: [], permDeny: [] };
    });
  })();
  const rs = await api('/api/admin/roster/sync', tok, { token: tok, roster, rosterVersion: 1 });
  log('roster sync v1: ' + rs.status + ' ' + JSON.stringify(rs.body));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-sync2', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level, tok8: (sup.token || '').slice(0, 8) }));
  const supTok = sup.token;
  const trace = async (label) => {
    const st = await api('/api/admin/status', null);
    const vers = await evj(win, `(function(){ return JSON.stringify({ clientVer: admin.rosterVersion, n: (admin.roster||[]).length, hasFx: (admin.roster||[]).filter(function(r){ return ['R-P12','R-P22','R-P09'].indexOf(r.id) >= 0; }).length, online: store.online }); })()`);
    log(label + ' srvVer=' + (st.body && st.body.rosterVersion) + ' srvN=' + (st.body && st.body.rosterCount) + ' client=' + JSON.stringify(vers));
  };
  // v27 exact sequence: un-awaited push, awaited push (seed block), seed waitFor
  await ev(win, `(function(){ pushRoster(); return 'ok'; })()`);
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await trace('after 2 pushes');
  const seedOk = await waitFor(async () => {
    const r = await api('/api/admin/roster', supTok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster 14');
  log('seed waitFor: ' + seedOk);
  await trace('after seed waitFor');
  // 3 fixtures, node-side (like the driver)
  for (const fx of [
    { id: 'R-P12', name: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی'], resp: ['a04', 'a05'] },
    { id: 'R-P22', name: 'نسرین هاشمی', roleId: 'role-net', scopes: ['بازرسی'], resp: ['a08', 'a09', 'a10'] },
    { id: 'R-P09', name: 'آریا حسنی', roleId: 'role-op', scopes: ['مالی و اقتصادی'], resp: [] },
  ]) {
    const fxSalt = crypto.randomBytes(16).toString('hex');
    const fxHash = crypto.createHash('sha256').update(fxSalt + '\n' + FX_PW).digest('hex');
    const add = await api('/api/admin/roster/add', supTok, { token: supTok, entry: { id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: fxSalt, hash: fxHash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp , pwLen: FX_PW.length } });
    log('fixture add ' + fx.id + ': ' + add.status + ' ' + JSON.stringify(add.body));
  }
  await trace('after 3 fixture adds');
  // repeated syncWithServer with tracing (like the driver's fixturesLearned waitFor)
  for (let i = 1; i <= 6; i++) {
    const pre = await evj(win, `(async function(){
      try {
        var st = await admin.serverStatus();
        var srv = await admin.fetchRoster();
        return JSON.stringify({ serverVer: st ? st.rosterVersion : null, clientVer: admin.rosterVersion, fetchOk: !!srv, fetchN: srv ? (srv.roster||[]).length : -1 });
      } catch (e) { return JSON.stringify({ error: String(e && e.message || e) }); }
    })()`);
    log('sync#' + i + ' pre: ' + JSON.stringify(pre));
    await ev(win, `(async function(){ try { await admin.syncWithServer(); return 'ok'; } catch(e){ window.__syncErr = String(e && e.message || e); return 'err'; } })()`);
    await trace('sync#' + i + ' post');
    const has = await evj(win, `(function(){ return JSON.stringify({ hasFx: (admin.roster||[]).filter(function(r){ return ['R-P12','R-P22','R-P09'].indexOf(r.id) >= 0; }).length }); })()`);
    if (has.hasFx === 3) { log('VERDICT OK — fixtures learned on sync#' + i); break; }
    if (i === 6) log('VERDICT FAIL — fixtures never learned');
  }
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
