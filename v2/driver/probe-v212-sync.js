// Probe: trace rosterVersion (local + server) across the v2.12 offline-add
// + supervisor-login sync flow, to find where the local roster is lost.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v212-probe');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v212-probe.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function srvCall(path, body, token) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
async function state(label, tok) {
  const loc = await evj(`(function(){ var e = admin.roster.find(function(r){ return r.name === 'راهبر تستی'; }); return JSON.stringify({ lv: admin.rosterVersion, llen: admin.roster.length, has: !!e, lo: (admin.rosterLocalOnly || []).length }); })()`);
  const st = await srvCall('/api/admin/status');
  const ros = tok ? await srvCall('/api/admin/roster', null, tok) : { body: {} };
  log(label + ' :: local=' + JSON.stringify(loc) + ' srvVer=' + ((st.body || {}).rosterVersion) + ' srvLen=' + (((ros.body || {}).roster || []).length));
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  log('sup login: ' + JSON.stringify(await loginAs('supervisor', '1234', 'sup')));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  await state('after pushRoster', tok);
  // Offline add.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.online = false; var i = document.getElementById('adminNewName'); i.value = 'راهبر تستی'; document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await state('after offline add', tok);
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ store.online = true; return 'ok'; })()`);
  // Failed login as the local-only operator.
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='راهبر تستی'; document.getElementById('adminPw').value='xxxxxxxxxxxx'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1500);
  await state('after failed operator login', tok);
  await ev(`(function(){ var b=document.getElementById('adminCancel'); if (b) b.click(); return 'ok'; })()`);
  await sleep(300);
  // Supervisor re-login (should sync).
  log('sup re-login: ' + JSON.stringify(await loginAs('supervisor', '1234', 'sup')));
  const tok2 = await ev(`(function(){ return admin.token || ''; })()`);
  for (let i = 0; i < 6; i++) { await sleep(800); await state('poll+' + (i + 1), tok2); }
  log('DONE');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1280, height: 800, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }
});
