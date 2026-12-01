// Probe: measure v2.13 roster-sync / login timing (root-cause hunt for battery-3 reds).
// Fresh test server + fresh profile. Times every sync/login step; logs roster versions.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const PROFILE = OUT + '/profile-probe-sync';
const LOG = OUT + '/probe-sync.log';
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
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */ res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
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
async function run() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) log('CONSOLE-' + (level === 3 ? 'ERROR' : 'WARN') + ' ' + msg); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);

  // 1. connect + init timing
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await timed('store.init()', async () => { await ev(`(async function(){ await store.init(); return 'ok'; })()`); });
  const st0 = await evj(`(function(){ return JSON.stringify({online: store.online, rosterLen: admin.roster.length, rosterVer: admin.rosterVersion}); })()`);
  log('STATE after init: ' + JSON.stringify(st0));

  // 2. supervisor token (for server-side roster inspection)
  const sup = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json', 'utf8'));
  const v = await srvCall('/api/admin/verify', { which: 'sup', hash: sup.hash });
  const tok = v.body && v.body.token;
  log('SUP token: ' + (tok ? tok.slice(0, 8) + '...' : 'NONE status=' + v.status));
  const srvRoster = await srvCall('/api/admin/roster', null, tok);
  const srvList = (srvRoster.body && srvRoster.body.roster) || [];
  log('SERVER roster len=' + srvList.length + ' version=' + (srvRoster.body && srvRoster.body.version));
  const vahid = srvList.find(r => (r.name || '').indexOf('وحید') >= 0);
  log('SERVER وحید entry: ' + JSON.stringify(vahid));
  log('SERVER test-op entry: ' + JSON.stringify(srvList.find(r => r.username === 'test-op')));

  // 3. pushRoster x3 — timing + versions
  for (let i = 1; i <= 3; i++) {
    await timed('pushRoster #' + i, async () => { await ev(`(async function(){ await pushRoster(); return 'ok'; })()`); });
    const s = await evj(`(function(){ return JSON.stringify({clientVer: admin.rosterVersion, len: admin.roster.length}); })()`);
    const sr = await srvCall('/api/admin/roster', null, tok);
    log('  after push #' + i + ': client=' + JSON.stringify(s) + ' serverLen=' + ((sr.body && sr.body.roster) || []).length + ' serverVer=' + (sr.body && sr.body.version));
  }

  // 4. syncWithServer x2 — timing + test-op learning
  for (let i = 1; i <= 2; i++) {
    await timed('syncWithServer #' + i, async () => { await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`); });
    const has = await evj(`(function(){ return JSON.stringify({hasTestOp: admin.roster.some(function(r){ return r.username === 'test-op'; }), len: admin.roster.length, ver: admin.rosterVersion}); })()`);
    log('  after sync #' + i + ': ' + JSON.stringify(has));
  }

  // 5. supervisor loginAs timing (dialog open latency + ran latency)
  const tLogin0 = Date.now();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  let dlgAt = -1;
  for (let i = 0; i < 40; i++) {
    const d = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`);
    if (d) { dlgAt = Date.now() - tLogin0; break; }
    await sleep(250);
  }
  log('TIME login dialog opens after requireAdmin = ' + dlgAt + 'ms');
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  let ranAt = -1, lvlAt = -1;
  for (let i = 0; i < 60; i++) {
    const s = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    if (s.level === 'sup' && lvlAt < 0) lvlAt = Date.now() - tLogin0;
    if (s.ran === true) { ranAt = Date.now() - tLogin0; break; }
    await sleep(250);
  }
  log('TIME sup level after click = ' + lvlAt + 'ms; TIME __loginRan after click = ' + ranAt + 'ms');

  // 6. operator loginAs('وحید اصفهانی') timing + result
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'op'); return 'ok'; })()`);
  await sleep(600);
  const dlg2 = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='وحید اصفهانی'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  const op800 = await evj(`(function(){ return JSON.stringify({dlg: '${dlg2}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  log('OP at +800ms: ' + JSON.stringify(op800));
  await sleep(9000);
  const opLate = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  log('OP at +9800ms: ' + JSON.stringify(opLate));
  const clientVahid = await evj(`(function(){ var e = admin.roster.find(function(x){ return x.name === 'وحید اصفهانی'; }); return JSON.stringify(e ? {id: e.id, username: e.username, name: e.name} : null); })()`);
  log('CLIENT وحید entry: ' + JSON.stringify(clientVahid));

  log('PROBE-DONE');
  app.quit();
}
app.whenReady().then(run);
setTimeout(() => { try { app.quit(); } catch (e) {} }, 120000);
