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
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-sync', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level, tok8: (sup.token || '').slice(0, 8) }));
  const supTok = sup.token;
  // pushRoster (like the drivers), then read versions
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  let vers = await evj(win, `(function(){ return JSON.stringify({ clientVer: admin.rosterVersion, n: (admin.roster||[]).length, online: store.online, hasTok: !!admin.token }); })()`);
  let st = await api('/api/admin/status', null);
  log('after pushRoster: client=' + JSON.stringify(vers) + ' serverStatus=' + JSON.stringify(st.body));
  // add ONE fixture via the API (node-side, like check-v217.js 4b)
  const fxSalt = crypto.randomBytes(16).toString('hex');
  const fxHash = crypto.createHash('sha256').update(fxSalt + '\n' + FX_PW).digest('hex');
  const add = await api('/api/admin/roster/add', supTok, { token: supTok, entry: { id: 'R-P07', name: 'محمود رضوی', username: 'محمود رضوی', roleId: 'role-op', salt: fxSalt, hash: fxHash, mustChange: false, scopes: ['بازرسی'], responsibilities: [] , pwLen: FX_PW.length } });
  log('fixture add: ' + add.status + ' ' + JSON.stringify(add.body));
  st = await api('/api/admin/status', null);
  vers = await evj(win, `(function(){ return JSON.stringify({ clientVer: admin.rosterVersion, n: (admin.roster||[]).length }); })()`);
  log('after add: client=' + JSON.stringify(vers) + ' serverStatus=' + JSON.stringify(st.body));
  // instrumented syncWithServer: log what it sees
  const res = await evj(win, `(async function(){
    try {
      var st = await admin.serverStatus();
      var srv = await admin.fetchRoster();
      return JSON.stringify({ serverVer: st ? st.rosterVersion : null, clientVer: admin.rosterVersion, fetchOk: !!srv, fetchN: srv ? (srv.roster||[]).length : -1, online: store.online, hasTok: !!admin.token });
    } catch (e) { return JSON.stringify({ error: String(e && e.message || e) }); }
  })()`);
  log('pre-sync probe: ' + JSON.stringify(res));
  await ev(win, `(async function(){ try { await admin.syncWithServer(); return 'ok'; } catch(e){ window.__syncErr = String(e && e.message || e); return 'err'; } })()`);
  await sleep(1000);
  vers = await evj(win, `(function(){ return JSON.stringify({ clientVer: admin.rosterVersion, n: (admin.roster||[]).length, hasP07: (admin.roster||[]).some(function(r){ return r.id==='R-P07'; }), syncErr: window.__syncErr || null }); })()`);
  log('after syncWithServer: ' + JSON.stringify(vers));
  // second attempt + a store.init() (login-time path) for comparison
  await ev(win, `(async function(){ try { await store.init(); } catch(e){} return 'ok'; })()`);
  await sleep(2000);
  vers = await evj(win, `(function(){ return JSON.stringify({ clientVer: admin.rosterVersion, n: (admin.roster||[]).length, hasP07: (admin.roster||[]).some(function(r){ return r.id==='R-P07'; }) }); })()`);
  log('after store.init: ' + JSON.stringify(vers));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
