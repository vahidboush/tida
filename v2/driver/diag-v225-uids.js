// diag-v225-uids.js — TEMP-DIAG: after A login, dump the 30 extra user
// ids (and their names/NIDs) in A, plus the server's users list via
// /api/records?since=0 with B's sup token. Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-uids.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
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
function nodeFetch(path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port: 3323, path, method: body ? 'POST' : 'GET', headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */ res.on('data', c => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function run() {
  const winA = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225r13-sw1', nodeIntegration: false, contextIsolation: true } });
  const winB = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225r13-sup', nodeIntegration: false, contextIsolation: true } });
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(winB, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(winB, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(winB, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 20000, 'B sup login');
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(2000);
  await ev(winA, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'op'); return 'ok'; })()`);
  await sleep(600);
  await ev(winA, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='3033414540'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(winA, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'op' && st.ran === true;
  }, 20000, 'A sw login');
  await sleep(3000);
  const dump = await ev(winA, `(function(){
    var ids = users.map(function(u){ return u.id; });
    var seen = {}, dups = [];
    ids.forEach(function(id){ if (seen[id]) dups.push(id); seen[id] = 1; });
    var extra = users.filter(function(u){ return u.id.indexOf('U-P') !== 0; }).map(function(u){ return {id: u.id, name: (u.firstName||'') + ' ' + (u.lastName||''), nid: u.nationalId || ''}; });
    var dupObjs = users.filter(function(u){ return dups.indexOf(u.id) >= 0; }).map(function(u){ return {id: u.id, name: (u.firstName||'') + ' ' + (u.lastName||''), nid: u.nationalId || ''}; });
    return JSON.stringify({n: ids.length, dupIds: dups.slice(0, 35), extra: extra, dupObjs: dupObjs.slice(0, 6)});
  })()`);
  log('A-USERS: ' + dump);
  const supTok = await ev(winB, `(function(){ return admin.token || ''; })()`);
  const recs = await nodeFetch('/api/records?since=0&token=' + encodeURIComponent(supTok));
  try {
    const d = JSON.parse(recs.body);
    const uids = (d.records || []).filter(r => r.collection === 'users').map(r => r.id);
    const um = uids.filter(id => id.indexOf('U') === 0 && id.indexOf('U-P') !== 0);
    log('SERVER-USERS: n=' + uids.length + ' nonUP=' + JSON.stringify(um) + ' ver=' + d.version);
  } catch (e) { log('SERVER-USERS fetch failed: ' + recs.status + ' ' + String(recs.body).slice(0, 200)); }
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
