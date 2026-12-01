// diag-v225-guest.js — diagnose the v217 guest-view failures (V217-28/29/30)
// on the CURRENT v2.25 build (built md5 a5e56d9a...). One window, same flow
// as check-v217.js: sup login -> R-P07 login -> guest login (7950095938).
// Dumps, at each stage: the server's /api/state counts for the session token
// (node-side fetch) AND the client's globals + scope helpers.
// Also dumps the guest state right after login AND after a manual store.init().
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const LOG = OUT + '/diag-v225-guest.log';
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
    if (attempt === 1 && st.locked) { await sleep(5000); continue; }
    return st;
  }
}
async function dumpClient(win, label) {
  const d = await evj(win, `(function(){
    return JSON.stringify({ roleId: admin.roleId||'', scopes: admin.scopes||[], level: admin.level||'',
      scopeActive: (typeof scopeActive==='function'?scopeActive():null),
      cov: (typeof coverageUnits==='function'?coverageUnits():null),
      myUnit: (typeof myUnit!=='undefined'?myUnit:null),
      users: users.length, deliv: deliveries.length, tick: tickets.length, srv: servers.length, netEq: (typeof netEquip!=='undefined'?netEquip.length:-1),
      usersScoped: scopedUsers().length, delivScoped: scopedDeliveries().length, tickScoped: scopedTickets().length, srvScoped: scopedServers().length, netEqScoped: (typeof scopedNetEq==='function'?scopedNetEq().length:-1),
      note: scopeFilterNote() });
  })()`);
  log(label + ' CLIENT ' + JSON.stringify(d));
  return d;
}
async function dumpServer(token, label) {
  const r = await api('/api/state', token);
  if (r.status !== 200) { log(label + ' SERVER state status=' + r.status); return null; }
  const b = r.body || {};
  const c = { users: (b.users||[]).length, deliv: (b.deliveries||[]).length, tick: (b.tickets||[]).length, srv: (b.servers||[]).length, netEq: (b.netEquip||[]).length, projects: (b.projects||[]).length, tasks: (b.tasks||[]).length };
  log(label + ' SERVER ' + JSON.stringify(c));
  return c;
}
async function setupServer() {
  // Fresh server has no supervisor and no roster: set both up node-side
  // (same steps as diag-v225-403.js) before any Electron login.
  const fs2 = require('fs');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup sup: ' + JSON.stringify({ status: s.status, ok: s.body && s.body.ok }));
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash: crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex') });
  // verify takes the raw password hash via {hash} — fall back to the
  // verifyPassword path the drivers use: hash the same way the client does.
  log('verify sup: status=' + v.status + ' ' + JSON.stringify(v.body).slice(0, 120));
  let tok = (v.body && v.body.token) || '';
  if (!tok) {
    // The client hashes salt+'\n'+pw; the server expects that hash.
    const v2 = await api('/api/admin/verify', null, { username: 'supervisor', hash });
    log('verify sup retry: status=' + v2.status + ' ' + JSON.stringify(v2.body).slice(0, 120));
    tok = (v2.body && v2.body.token) || '';
  }
  const roster = (function () { // v2.74-AUDIT: v2/pilot-data/roster.json no longer exists; build the 14-entry roster from driver/test-roster-14.json like seed-test-roster.js
    const fx = JSON.parse(fs2.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf8'));
    return fx.accounts.map(function (a) {
      const salt = crypto.randomBytes(16).toString('hex');
      return { id: a.id, name: a.name, salt: salt, hash: crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex'), mustChange: false, username: a.username, roleId: a.roleId, scopes: a.scopes === 'ALL_UNITS' ? fx.units.slice() : (a.scopes || []), serverScope: [], responsibilities: [], adLinked: false, disabled: false, test: false, allowKeyEdit: false, allowAblagh: false, departmentId: a.departmentId || '', permGrant: [], permDeny: [] };
    });
  })();
  const rs = await api('/api/admin/roster/sync', tok, { token: tok, roster, rosterVersion: 1 });
  log('roster sync: status=' + rs.status + ' ' + JSON.stringify(rs.body).slice(0, 160));
  return tok;
}
async function run() {
  const supTok0 = await setupServer();
  log('setup done, supTok8=' + (supTok0 || '').slice(0, 8));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-guest', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  // The file:// page in a fresh partition knows no server address:
  // point it at the test server first (like every driver does).
  await ev(win, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  // sup login + push roster + rebuild (same as drivers)
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level, tok8: (sup.token||'').slice(0,8) }));
  const supTok = sup.token;
  await ev(win, `(function(){ window.confirm = () => true; return 'ok'; })()`);
  await sleep(500);
  // rebuild pilot roster (v218 flow): click rebuild, confirm
  await ev(win, `(function(){ var b=document.getElementById('adminPilotRebuildBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  await ev(win, `(function(){ var b=document.getElementById('v218PilotConfirm'); if(b) b.click(); return 'ok'; })()`);
  await sleep(4000);
  await dumpClient(win, 'SUP-after-rebuild');
  await dumpServer(supTok, 'SUP-after-rebuild');
  // (No R-P07 step: the fixtures only exist inside check-v217.js. The
  // sup session alone puts the full data in this window, like v217.)
  // guest login (same window, like v217)
  const g = await loginAs(win, '7950095938', '1234', 'op');
  log('guest login: ' + JSON.stringify({ level: g.level, accountId: g.accountId, tok8: (g.token||'').slice(0,8) }));
  await sleep(1500);
  await dumpClient(win, 'GUEST+1.5s');
  await dumpServer(g.token, 'GUEST+1.5s');
  await sleep(6000);
  await dumpClient(win, 'GUEST+7.5s');
  // manual re-init: does the guest state replace now?
  await ev(win, `(async function(){ try { await store.init(); } catch(e){} return 'ok'; })()`);
  await sleep(3000);
  await dumpClient(win, 'GUEST-after-manual-init');
  await dumpServer(g.token, 'GUEST-after-manual-init');
  // fresh-window control: guest login in a FRESH window (no prior session)
  const win2 = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-guest2', nodeIntegration: false, contextIsolation: true } });
  await win2.loadURL(HTML);
  await sleep(2500);
  await ev(win2, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  const g2 = await loginAs(win2, '7950095938', '1234', 'op');
  log('guest2 (fresh window) login: ' + JSON.stringify({ level: g2.level, accountId: g2.accountId }));
  await sleep(6000);
  await dumpClient(win2, 'GUEST-FRESH-WINDOW');
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
