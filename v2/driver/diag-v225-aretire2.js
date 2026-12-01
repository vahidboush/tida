// diag-v225-aretire.js — TEMP-DIAG: why do window A's retire clicks in bug8b
// V-A (SV-P03) and V-C (SV-P05) not land on the server, while V-B (SV-P04)
// did? Reproduce V-C standalone with full introspection of A after the click.
// Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-aretire2.log';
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
function mkWin(partition) {
  const w = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
  return w;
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
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return st;
    if (attempt === 1 && st.locked) { await sleep((st.lockLeft + 2) * 1000); continue; }
    return st;
  }
}
async function aState(win, id) {
  return evj(win, `(function(){
    var s=(servers||[]).find(function(x){return x.id==="${id}";});
    var snap=(store._recSnap||{})['servers:${id}']||null;
    var bar=document.getElementById('conflictBar');
    return JSON.stringify({retired: !!(s&&s.retired), version: store.version, snapFull: !!store._recSnapFull,
      snap: snap, level: admin.level, tok8: (admin.token||'').slice(0,8),
      dlgOpen: !!(document.getElementById('adminDlg')||{}).open,
      dlgTitle: (document.getElementById('adminDlgTitle')||{textContent:''}).textContent,
      toast: (document.getElementById('toast')||{textContent:''}).textContent,
      conflictBar: !!(bar && bar.style.display !== 'none')});
  })()`);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:diag-v225r4-sup');
  const winA = mkWin('persist:diag-v225r4-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  log('B supervisor login: ' + JSON.stringify({ level: sup.level }));
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor login'); app.quit(); return; }
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  log('B pilot rebuild toast: ' + rebuilt);
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  log('A sw login: ' + JSON.stringify({ level: sw1.level, roleId: sw1.roleId }));
  if (sw1.level !== 'op') { log('VERDICT SETUP-FAIL sw login'); app.quit(); return; }
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winA, `(function(){
    if (window.__fetchWrapped) return 'already';
    window.__fetchWrapped = true;
    window.__fetchLog = [];
    var orig = store._fetch;
    store._fetch = function(url, opts, timeout){
      var p = orig.call(store, url, opts, timeout);
      if (typeof url === 'string' && url.indexOf('/api/records') === 0 && opts && opts.method === 'POST') {
        var bodyStr = (opts && opts.body) || '';
        var items = [];
        try { items = (JSON.parse(bodyStr).records || []).map(function(it){ return it.collection + ':' + it.id + '@bv=' + it.baseVersion; }); } catch (e) {}
        return p.then(function(r){
          var clone = r.clone();
          clone.text().then(function(t){
            var d = {}; try { d = JSON.parse(t); } catch (e) {}
            window.__fetchLog.push(JSON.stringify({t: Date.now(), url: url, status: r.status, items: items, applied: d.applied || null, conflicts: (d.conflicts || []).map(function(c){ return c.collection + ':' + c.id + '@sv=' + c.serverVersion; }), version: d.version}));
          }).catch(function(){});
          return r;
        });
      }
      return p;
    };
    return 'wrapped';
  })()`);
  await sleep(1200);
  // V-C setup: B bare save first.
  await ev(winB, `(function(){ store.save(); return 'ok'; })()`);
  await sleep(2500);
  log('A pre-click: ' + JSON.stringify(await aState(winA, 'SV-P05')));
  const rC = await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="SV-P05"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  log('A retire SV-P05 click: ' + rC);
  await sleep(1000);
  log('A +1s: ' + JSON.stringify(await aState(winA, 'SV-P05')));
  await sleep(5000);
  log('A +6s: ' + JSON.stringify(await aState(winA, 'SV-P05')));
  log('A fetch log: ' + JSON.stringify(await ev(winA, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`)));
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(sup.token), null);
  const r = ((recs.body && recs.body.records) || []).find(x => x.collection === 'servers' && x.id === 'SV-P05');
  let retired = null;
  if (r) { try { retired = JSON.parse(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).retired; } catch (e) {} }
  log('server SV-P05: ' + JSON.stringify({ retired, version: r ? r.version : null, global: recs.body ? recs.body.version : null, status: recs.status }));
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
