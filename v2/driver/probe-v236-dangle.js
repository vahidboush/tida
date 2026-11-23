// probe2 — شمارش خط‌های آویخته (endpoint بدون گره)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-probe2';
fs.mkdirSync(PROFILE, { recursive: true });
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, lastAuth = 0;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
async function waitFor(fn, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(200); }
  return false;
}
async function loginAs(user, pw, level) {
  const gap = Math.ceil(60000 / 8);
  const wait = lastAuth + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  return waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000);
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-probe2' } });
  await win.loadURL(HTML);
  console.log('login:', await loginAs('supervisor', '1234', 'sup'));
  await sleep(1200);
  console.log(await ev(`(function(){
    try {
      showView('topomap'); renderTopoMap();
      var g = topoBuildGraph();
      var nodeIds = {};
      g.nodes.forEach(function(n){ nodeIds[n.id] = true; });
      var dangling = [];
      g.edges.forEach(function(e){
        if (!nodeIds[e.from]) dangling.push('FROM:' + e.from + ' kind=' + e.kind);
        if (!nodeIds[e.to]) dangling.push('TO:' + e.to + ' kind=' + e.kind);
      });
      var byKind = {};
      dangling.forEach(function(d){ var k = d.split('kind=')[1]; byKind[k] = (byKind[k]||0)+1; });
      var kinds = {};
      g.edges.forEach(function(e){ kinds[e.kind] = (kinds[e.kind]||0)+1; });
      return 'nodes=' + g.nodes.length + ' edges=' + g.edges.length + ' kinds=' + JSON.stringify(kinds)
        + ' dangling=' + dangling.length + ' byKind=' + JSON.stringify(byKind)
        + ' sample=' + dangling.slice(0,10).join(' | ');
    } catch(e){ return 'ERR ' + e.message; }
  })()`));
  console.log('PROBE2 DONE');
  app.quit();
}
main();
