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
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-v211', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level }));
  // instrument store._fetch to trace the user-save POST
  await ev(win, `(function(){
    window.__fetchLog = [];
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const r = await orig(url, opts, timeout);
      try {
        const b = opts && opts.body ? JSON.parse(opts.body) : null;
        if (url.indexOf('/api/records') === 0 || url.indexOf('/api/state') === 0) {
          window.__fetchLog.push({ url, status: r.status, nRecs: b && b.records ? b.records.length : (b ? Object.keys(b).length : 0), recs: b && b.records ? b.records.map(function(x){ return x.collection + ':' + x.id + '@bv=' + x.baseVersion; }) : [] });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  const readU = async (label) => {
    const u = await evj(win, `(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); var snap = (store._recSnap || {})['users:U-P001']; return JSON.stringify({ t: u ? (u.employmentType || '') : '', set: !!(u && u.employmentTypeSet), snapV: snap ? snap.v : null, storeVer: store.version }); })()`);
    log(label + ': ' + JSON.stringify(u));
  };
  await readU('before edit');
  await ev(win, `(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(600);
  await ev(win, `(function(){ var s = document.getElementById('uEmploymentType'); s.value = 'شرکتی'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(300);
  const badge = await evj(win, `(function(){ return JSON.stringify({ badge: document.getElementById('uEmpDefaultBadge').style.display !== 'none', explicit: !!document.getElementById('uEmploymentType').dataset.explicit }); })()`);
  log('after change: ' + JSON.stringify(badge));
  await ev(win, `(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await readU('immediately after save click');
  await sleep(800);
  await readU('at +800ms (driver read time)');
  await sleep(2500);
  await readU('at +3.3s');
  await sleep(3000);
  await readU('at +6.3s (after a pull)');
  const flog = await ev(win, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`);
  log('fetch log: ' + flog);
  const srvU = await api('/api/records?since=0', tok);
  const uSrv = (srvU.body && srvU.body.records || []).find(function(r){ return r.collection === 'users' && r.id === 'U-P001'; });
  log('server U-P001: ' + JSON.stringify(uSrv ? { hasEmpType: !!uSrv.data.employmentType, hasSet: !!uSrv.data.employmentTypeSet, v: uSrv.version } : null));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
