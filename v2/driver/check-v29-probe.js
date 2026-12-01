// v2.9 probe: why did V29-18 (apply triage -> R-P02) leave R-P10?
// Same setup as check-v29.js, then dumps the roster lookup + the assignee
// immediately after apply and again after the save round-trip.
// Env: SRV=http://127.0.0.1:3323, MOCK=http://127.0.0.1:11434,
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v29-probe');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const LOG = OUT + '/v29-probe.log';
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
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await loginAs('supervisor', '1234', 'sup');
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  const rosterProbe = await evj(`(function(){
    var r = (admin.roster || []);
    var found = r.find(function(x){ return x.name === 'وحید اصفهانی'; });
    return JSON.stringify({ len: r.length, foundId: found ? found.id : null, firstNames: r.slice(0, 3).map(function(x){ return x.name; }) });
  })()`);
  log('ROSTER ' + JSON.stringify(rosterProbe));
  await srvCall('/api/ai/settings', { token: tok, enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  await ev(`(function(){ openTicketDetail('T-P10'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('aiTriageBtn').click(); return 'ok'; })()`);
  const tri = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasApply: !!document.getElementById('aiApplyTriageBtn'), hint: (window.aiLastTriage || {}).assigneeHint || '', hintId: (window.aiLastTriage || {}).assigneeId || '' }); })()`);
    return r.hasApply && r.hint === 'وحید اصفهانی';
  }, 20000, 'triage result');
  log('TRIAGE-UI ' + tri);
  const before = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P10';}); return JSON.stringify({ assignee: t ? t.assigneeId : '', ver: store.version }); })()`);
  log('BEFORE-APPLY ' + JSON.stringify(before));
  await ev(`(function(){ document.getElementById('aiApplyTriageBtn').click(); return 'ok'; })()`);
  const immediate = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P10';}); return JSON.stringify({ assignee: t ? t.assigneeId : '' }); })()`);
  log('IMMEDIATE-AFTER-APPLY ' + JSON.stringify(immediate));
  await sleep(1500);
  const after = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P10';}); return JSON.stringify({ assignee: t ? t.assigneeId : '', ver: store.version }); })()`);
  log('AFTER-SAVE ' + JSON.stringify(after));
  const srv = await srvCall('/api/records?since=0', null, tok);
  const srvT = JSON.stringify(srv.body || {}).indexOf('T-1405-0010') >= 0;
  log('SERVER-HAS-T-P10 ' + srvT + ' status=' + srv.status);
  fs.writeFileSync(OUT + '/v29-probe-done.txt', 'done\n');
  log('PROBE-DONE');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }
});
