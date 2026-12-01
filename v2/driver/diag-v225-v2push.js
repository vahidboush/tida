// diag-v225-v2push.js — pin down the v2 seed-roster push timeout:
// boot -> sup login (timing each step) -> pushRoster (log the sync
// response) -> server roster count. Also logs whether #adminDlg opens and
// when, and whether #adminUser exists at each stage.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const LOG = OUT + '/diag-v225-v2push.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let authReqTimes = [];
let lastAuthAt = 0;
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
async function throttleAuth() {
  const now = Date.now();
  const gap = now - lastAuthAt;
  if (gap < 8000) await sleep(8000 - gap);
  lastAuthAt = Date.now();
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
async function submitLogin(win, user, pw) {
  await throttleAuth();
  return await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
}
async function loginAs(win, user, pw, level) {
  const t0 = Date.now();
  await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  log('requireAdmin called at +' + (Date.now() - t0) + 'ms');
  const dlgOk = await waitFor(async () => {
    const st = await evj(win, `(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({open: !!(d && d.open), hasUser: !!document.getElementById('adminUser')}); })()`);
    return st.open === true;
  }, 15000, 'loginAs dialog opens for ' + user);
  log('dialog waitFor: ' + dlgOk + ' at +' + (Date.now() - t0) + 'ms');
  const dlg = await submitLogin(win, user, pw);
  log('submitLogin: ' + dlg + ' at +' + (Date.now() - t0) + 'ms');
  const ok = await waitFor(async () => {
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  log('loginAs ' + user + ': ok=' + ok + ' at +' + (Date.now() - t0) + 'ms');
  const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', username: admin.username||'', token: (admin.token||'').substring(0,8), err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);
  log('login state: ' + JSON.stringify(st));
  return st;
}
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup: ' + s.status);
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  log('verify: ' + v.status + ' tok=' + tok.substring(0, 8));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-v2push', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(win, `(async function(){ await store.init(); return 'ok'; })()`);
  await ev(win, `(function(){ store.closeServerDown(); window.v2BootGate(); return 'ok'; })()`);
  await sleep(600);
  const gate0 = await evj(win, `(function(){ var cw = document.querySelector('.content-wrapper'); return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), loginPage: document.body.classList.contains('v2-locked') && (function(){ var v=document.getElementById('loginView'); return !!v && getComputedStyle(v).display !== 'none'; })(), cwDisplay: cw ? getComputedStyle(cw).display : '', level: admin.level}); })()`);
  log('gate0: ' + JSON.stringify(gate0));
  const gateWrong = await loginAs(win, 'supervisor', 'wrong-pw', 'sup');
  log('wrong-pw loginAs returned: ' + JSON.stringify({ level: gateWrong.level }));
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  // instrument fetch for the roster sync
  await ev(win, `(function(){
    window.__pushLog = [];
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const r = await orig(url, opts, timeout);
      try {
        if (url.indexOf('/api/admin/roster/sync') === 0) {
          let resp = null;
          try { resp = await r.clone().json(); } catch(e){}
          const b = opts && opts.body ? JSON.parse(opts.body) : null;
          window.__pushLog.push({ url, status: r.status, rosterVersion: b ? b.rosterVersion : null, nRoster: b && b.roster ? b.roster.length : null, resp: resp });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  const seedTok = await ev(win, `(function(){ return admin.token || ''; })()`);
  log('seedTok: ' + (seedTok || '').substring(0, 8) + ' localRosterN=' + await ev(win, `(function(){ return (admin.roster || []).length; })()`) + ' localRosterVer=' + await ev(win, `(function(){ return admin.rosterVersion; })()`));
  const t0 = Date.now();
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  log('pushRoster returned at +' + (Date.now() - t0) + 'ms');
  const seedPushed = await waitFor(async () => {
    const r = await api('/api/admin/roster', tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  log('seed pushed (14): ' + seedPushed);
  const srvR = await api('/api/admin/roster', tok);
  log('server roster now: status=' + srvR.status + ' n=' + ((srvR.body.roster || []).length) + ' ver=' + srvR.body.rosterVersion);
  const plog = await ev(win, `(function(){ return JSON.stringify(window.__pushLog || []); })()`);
  log('push log: ' + plog);
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
