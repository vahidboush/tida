// diag-v225-login.js — instrument the supervisor login step by step:
// page state at boot, requireAdmin -> dialog state over time, fill+click ->
// level / adminErr / token. Server is set up node-side first (sup only;
// roster sync with version 1, NOT 0 — 0 is stale-rejected).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const LOG = OUT + '/diag-v225-login.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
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
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup: ' + s.status + ' ' + JSON.stringify(s.body));
  const roster = (function () { // v2.74-AUDIT: v2/pilot-data/roster.json no longer exists; build the 14-entry roster from driver/test-roster-14.json like seed-test-roster.js
    const fx = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf8'));
    return fx.accounts.map(function (a) {
      const salt = crypto.randomBytes(16).toString('hex');
      return { id: a.id, name: a.name, salt: salt, hash: crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex'), mustChange: false, username: a.username, roleId: a.roleId, scopes: a.scopes === 'ALL_UNITS' ? fx.units.slice() : (a.scopes || []), serverScope: [], responsibilities: [], adLinked: false, disabled: false, test: false, allowKeyEdit: false, allowAblagh: false, departmentId: a.departmentId || '', permGrant: [], permDeny: [] };
    });
  })();
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  log('verify: ' + v.status + ' tok8=' + tok.slice(0, 8));
  const rs = await api('/api/admin/roster/sync', tok, { token: tok, roster, rosterVersion: 1 });
  log('roster sync v1: ' + rs.status + ' ' + JSON.stringify(rs.body));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-login', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(3000);
  // v2.74-AUDIT: the app boots with serverUrl null on a fresh profile —
  // point it at the test server first (like the other diag scripts), or
  // every login fails with "server unavailable" before the password is
  // even checked.
  await ev(win, `(async function(){ store.setServerUrl('${SRV}'); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  const boot = await evj(win, `(function(){ return JSON.stringify({ hasAdmin: typeof admin!=='undefined', level: (typeof admin!=='undefined'?admin.level:'?'), online: (typeof store!=='undefined'?store.online:'?'), serverUrl: (typeof store!=='undefined'?store.serverUrl:'?'), loginView: !!document.getElementById('loginView'), locked: document.body.classList.contains('v2-locked'), hasSup: (typeof admin!=='undefined'?admin.hasSup():'?') }); })()`);
  log('boot: ' + JSON.stringify(boot));
  await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  for (const t of [0, 600, 2000, 5000]) {
    if (t) await sleep(t === 600 ? 600 : t === 2000 ? 1400 : 3000);
    const d = await evj(win, `(function(){ var u=document.getElementById('adminUser'); var dlg=document.getElementById('adminDlg'); var err=document.getElementById('adminErr'); return JSON.stringify({ hasUser: !!u, dlgOpen: dlg ? !!dlg.open : null, level: admin.level, err: err ? err.textContent : '' }); })()`);
    log('dialog t+' + (t === 0 ? 0 : t) + 'ms: ' + JSON.stringify(d));
    if (d.hasUser) break;
  }
  await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='${SUP_PW}'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  for (let i = 0; i < 10; i++) {
    await sleep(1000);
    const st = await evj(win, `(function(){ var err=document.getElementById('adminErr'); return JSON.stringify({ level: admin.level, ran: !!window.__loginRan, tok8: (admin.token||'').slice(0,8), err: err ? err.textContent : '', dlgOpen: (function(){ var d=document.getElementById('adminDlg'); return d ? !!d.open : null; })() }); })()`);
    log('after-click +' + (i + 1) + 's: ' + JSON.stringify(st));
    if (st.level === 'sup') break;
  }
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
