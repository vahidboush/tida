// Probe 2: replicate the battery's unified prefix + v213 sync sequence, with timing.
// Goal: find exactly when the server roster gets the pilot entries, and how long
// each authenticated roster op takes. Fresh server + fresh profile.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const PROFILE = OUT + '/profile-probe2';
const LOG = OUT + '/probe2.log';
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
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers }, (res) => {
      let buf = ''; res.on('data', c => buf += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
async function timed(label, fn) {
  const t0 = Date.now();
  const r = await fn();
  log('TIME ' + label + ' = ' + (Date.now() - t0) + 'ms');
  return r;
}
async function srvRosterLen(tok) {
  const r = await srvCall('/api/admin/roster', null, tok);
  const list = (r.body && r.body.roster) || [];
  return { len: list.length, ver: r.body && r.body.rosterVersion, hasTestOp: list.some(x => x.username === 'test-op'), hasVahid: list.some(x => x.id === 'R-P02') };
}
async function loginAs(user, pw, level, readDelayMs) {
  const t0 = Date.now();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  const dlg = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(readDelayMs || 800);
  const at = await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  log('  loginAs(' + user + ') at +' + (readDelayMs || 800) + 'ms after click: ' + JSON.stringify(at) + ' (total ' + (Date.now() - t0) + 'ms)');
  return at;
}
async function run() {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) log('CONSOLE-' + (level === 3 ? 'ERROR' : 'WARN') + ' ' + msg.slice(0, 160)); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await timed('store.init()', async () => { await ev(`(async function(){ await store.init(); return 'ok'; })()`); });

  const sup = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json', 'utf8'));
  const v = await srvCall('/api/admin/verify', { which: 'sup', hash: sup.hash });
  const tok = v.body && v.body.token;
  log('SERVER roster at start: ' + JSON.stringify(await srvRosterLen(tok)));

  // --- unified prefix: U2 sup login (driver-exact sleeps) ---
  log('--- U2 sup login ---');
  await loginAs('supervisor', '1234', 'sup', 800);
  log('SERVER roster after U2: ' + JSON.stringify(await srvRosterLen(tok)));
  await sleep(3000);
  log('SERVER roster +3s: ' + JSON.stringify(await srvRosterLen(tok)));

  // --- U4 wrong pw ---
  log('--- U4 wrong pw ---');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`); await sleep(300);
  await loginAs('supervisor', 'wrong-pw', 'sup', 800);

  // --- U5 operator login (driver-exact) ---
  log('--- U5 operator login ---');
  await loginAs('وحید اصفهانی', '1234', 'op', 800);
  log('SERVER roster after U5: ' + JSON.stringify(await srvRosterLen(tok)));
  await sleep(5000);
  log('SERVER roster +5s: ' + JSON.stringify(await srvRosterLen(tok)));
  const opLate = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  log('OP state +5s later: ' + JSON.stringify(opLate));

  // --- v213 sequence: authenticated pushRoster + sync ---
  log('--- v213 pushRoster (authed) ---');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`); await sleep(300);
  // re-login as sup (driver-exact) to get a sup session for pushRoster
  await loginAs('supervisor', '1234', 'sup', 800);
  await sleep(4000); // let the background sync finish
  log('SERVER roster before pushRoster: ' + JSON.stringify(await srvRosterLen(tok)));
  await timed('pushRoster (authed)', async () => { await ev(`(async function(){ await pushRoster(); return 'ok'; })()`); });
  log('SERVER roster after pushRoster: ' + JSON.stringify(await srvRosterLen(tok)));
  const cv1 = await evj(`(function(){ return JSON.stringify({clientVer: admin.rosterVersion, len: admin.roster.length, hasTestOp: admin.roster.some(function(r){ return r.username === 'test-op'; })}); })()`);
  log('CLIENT after pushRoster: ' + JSON.stringify(cv1));
  await sleep(1200);
  await timed('syncWithServer (authed)', async () => { await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`); });
  const cv2 = await evj(`(function(){ return JSON.stringify({clientVer: admin.rosterVersion, len: admin.roster.length, hasTestOp: admin.roster.some(function(r){ return r.username === 'test-op'; })}); })()`);
  log('CLIENT after syncWithServer: ' + JSON.stringify(cv2));

  log('PROBE2-DONE');
  app.quit();
}
app.whenReady().then(run);
setTimeout(() => { try { app.quit(); } catch (e) {} }, 120000);
