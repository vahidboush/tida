// diag-v225-v21925.js — pin down V219-25: after the granted operator
// creates a user and clicks v218AblaghNow, the ablagh drawer opens but the
// user vanishes from `users` and abNid is cleared during the 10s waitFor.
// Samples the state every 500ms from the click and logs every record/state
// POST, so the exact moment the user disappears can be correlated with a
// network event (save / 409 / pull).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const LOG = OUT + '/diag-v225-v21925.log';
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
  log('verify: ' + v.status + ' tok=' + tok.substring(0, 8));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-v21925', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level }));
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedOk = await waitFor(async () => {
    const r = await api('/api/admin/roster', tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  log('seed pushed (14): ' + seedOk);
  // grant allowAblagh to 1149495006 via the CLIENT roster + push (mirrors
  // the driver's UI grant: the login reads the LOCAL roster entry).
  await ev(win, `(function(){ var e = (admin.roster || []).find(function(r){ return r.id === '1149495006' || r.username === '1149495006'; }); if (e) e.allowAblagh = true; return 'ok'; })()`);
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const cur = await api('/api/admin/roster', tok);
    const hit = (cur.body.roster || []).find(r => r.id === '1149495006' || r.username === '1149495006');
    return cur.status === 200 && !!(hit && hit.allowAblagh === true);
  }, 15000, 'grant on server');
  log('grant 1149495006 allowAblagh: ' + grantOk);
  const op = await loginAs(win, '1149495006', '1234', 'op');
  log('op login: ' + JSON.stringify({ level: op.level, accountId: op.accountId }));
  const gate = await evj(win, `(function(){ return JSON.stringify({ can: (function(){ try { return canAblagh(); } catch(e){ return 'err'; } })(), allow: !!admin.allowAblagh }); })()`);
  log('gate after op login: ' + JSON.stringify(gate));
  // instrument fetch BEFORE creating the user
  await ev(win, `(function(){
    window.__fetchLog = [];
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const r = await orig(url, opts, timeout);
      try {
        const b = opts && opts.body ? JSON.parse(opts.body) : null;
        if ((url === '/api/records' || url === '/api/state') && opts && opts.method === 'POST') {
          window.__fetchLog.push({ t: Date.now(), url, status: r.status, nRecs: b && b.records ? b.records.length : null, baseVersion: b ? b.baseVersion : null, hasNewUser: !!(b && b.records && b.records.some(function(x){ return x.collection === 'users' && x.data && x.data.nationalId === '0012345013'; })) });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  // create the user via the UI (same as the driver)
  await ev(win, `(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(win, `(function(){
    document.getElementById('uNid').value = '0012345013';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'بامجوز';
    document.getElementById('uUnit').value = 'منطقه ۱';
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptOk = await waitFor(async () => {
    const d = await ev(win, `(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt');
  log('prompt shown: ' + promptOk);
  const uid = await evj(win, `(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0012345013'; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);
  log('new user id in users: ' + JSON.stringify(uid));
  await sleep(500);
  await ev(win, `(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  log('clicked v218AblaghNow at t0');
  const t0 = Date.now();
  const sample = async (label) => {
    const st = await evj(win, `(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0012345013'; }); var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ userFound: !!u, drawerOpen: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '', ver: store.version, snapFull: !!store._recSnapFull, toast: (document.getElementById('toast')||{textContent:''}).textContent }); })()`);
    log(label + ' +' + (Date.now() - t0) + 'ms: ' + JSON.stringify(st));
  };
  await sample('sample0');
  for (let i = 1; i <= 20; i++) { await sleep(500); await sample('sample' + i); }
  const flog = await ev(win, `(function(){ return JSON.stringify((window.__fetchLog || []).map(function(e){ return { dt: e.t - ${t0}, url: e.url, status: e.status, nRecs: e.nRecs, baseVersion: e.baseVersion, hasNewUser: e.hasNewUser }; })); })()`);
  log('fetch log (relative to click): ' + flog);
  const srvU = await api('/api/records?since=0', tok);
  const hit = (srvU.body.records || []).find(r => r.collection === 'users' && r.data && r.data.nationalId === '0012345013');
  log('server has new user: ' + JSON.stringify(hit ? { v: hit.version, id: hit.id } : null));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
