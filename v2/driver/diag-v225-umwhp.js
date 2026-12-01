// diag-v225-umwhp.js — TEMP-DIAG: where do the 30 Umwhp users come from?
// One sup window: fingerprint users at boot (before login) and after login,
// then read the server's users records via API and print any Umwhp user
// with full data. Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-umwhp.log';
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
async function ufp(win, label) {
  const x = await evj(win, `(function(){
    var ids = users.map(function(u){ return u.id; });
    var um = users.filter(function(u){ return u.id.indexOf('Umwhp') === 0; });
    var dups = 0; var seen = {};
    ids.forEach(function(id){ if (seen[id]) dups++; seen[id] = 1; });
    return JSON.stringify({n: ids.length, um: um.length, dups: dups,
      umSample: um.slice(0,2).map(function(u){ return {id: u.id, name: (u.firstName||'') + ' ' + (u.lastName||''), nid: u.nationalId || '', note: u.note || ''}; }),
      delivs: deliveries.length, delivSample: deliveries.slice(0,1).map(function(d){ return {id: d.id, fn: d.firstName || '', ln: d.lastName || '', nid: d.nationalId || ''}; })});
  })()`);
  log('UFP ' + label + ': ' + JSON.stringify(x));
}
async function run() {
  const winB = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225r10-sup', nodeIntegration: false, contextIsolation: true } });
  await winB.loadURL(HTML); await sleep(1500);
  await ufp(winB, 'B-boot');
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(2000);
  await ufp(winB, 'B-after-init');
  // Login as supervisor.
  await ev(winB, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(winB, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(winB, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 20000, 'sup login');
  await sleep(1000);
  await ufp(winB, 'B-after-login');
  await sleep(6000);
  await ufp(winB, 'B-after-6s');
  // Server-side users via API with B's token.
  const supTok = await ev(winB, `(function(){ return admin.token || ''; })()`);
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  const srvUsers = ((recs.body.records) || []).filter(x => x.collection === 'users');
  const umSrv = srvUsers.filter(x => x.id.indexOf('Umwhp') === 0);
  log('server users total: ' + srvUsers.length + ' Umwhp on server: ' + umSrv.length + ' global: ' + recs.body.version);
  umSrv.slice(0, 3).forEach(x => {
    let d = x.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) {} }
    log('server Umwhp: ' + JSON.stringify({ id: x.id, version: x.version, name: (d.firstName || '') + ' ' + (d.lastName || ''), nid: d.nationalId || '', note: d.note || '' }));
  });
  const dupSrv = srvUsers.filter((x, i, a) => a.findIndex(y => y.id === x.id) !== i);
  log('server duplicate user ids: ' + dupSrv.length);
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
