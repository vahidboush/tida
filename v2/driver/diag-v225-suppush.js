// diag-v225-suppush.js — does the supervisor login alone push the seeded
// roster to a fresh server (v244-8's assumption), and does the background
// sync wipe the client roster? Fresh server (run-probe-v225.sh) + fresh
// window, sup login via the dialog, then read client + server roster.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const LOG = OUT + '/diag-v225-suppush.log';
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
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-suppush', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(async function(){ store.setServerUrl(${J(SRV)}); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  let st0 = await evj(win, `(function(){ return JSON.stringify({ n: (admin.roster||[]).length, ver: admin.rosterVersion, level: admin.level }); })()`);
  log('before login: client=' + JSON.stringify(st0));
  // sup login via the dialog (v224-style)
  await ev(win, `(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='${SUP_PW}'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 20000, 'sup login');
  for (const t of [0, 2, 5, 10]) {
    if (t) await sleep(t * 1000);
    const c = await evj(win, `(function(){ return JSON.stringify({ n: (admin.roster||[]).length, ver: admin.rosterVersion }); })()`);
    const s = await api('/api/admin/roster', tok);
    log('t+' + t + 's client=' + JSON.stringify(c) + ' serverN=' + ((s.body && s.body.roster) || []).length + ' serverVer=' + ((s.body && s.body.rosterVersion) || '?'));
  }
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
