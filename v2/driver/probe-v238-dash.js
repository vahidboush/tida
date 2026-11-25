// probe-v238-dash.js — focused probe: why does a saved dashboard layout
// (units hidden, live moved) revert in-memory and not persist to the server?
// Traces: local dashPrefs, v2RecDiff items, server records, DOM order,
// renderHome/applyDashLayout call counts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-probe-v238';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(200); }
  console.log('TIMEOUT ' + (label || '?')); return false;
}
function dump(label, o) { console.log('PROBE ' + label + ' :: ' + JSON.stringify(o)); }
async function snap(label) {
  const s = await evj(`(function(){
    var order = Array.prototype.slice.call(document.querySelectorAll('#homeWidgets [data-widget]')).filter(function(el){ return el.style.display !== 'none'; }).map(function(el){ return el.dataset.widget; });
    var diff = [];
    try { diff = (v2RecDiff(store).items || []).filter(function(it){ return it.collection === 'dashPrefs'; }).map(function(it){ return { id: it.id, bv: it.baseVersion, del: !!it.deleted }; }); } catch(e){ diff = [{ err: String(e) }]; }
    return JSON.stringify({ dashPrefs: (typeof dashPrefs !== 'undefined' ? dashPrefs : 'undef'), collLen: (function(){ try { return v2CollArr('dashPrefs').length; } catch(e){ return -1; } })(), diffDash: diff, order: order, rhN: (window.__rhN || 0), adN: (window.__adN || 0), storeVer: (typeof store !== 'undefined' ? store.version : -1) });
  })()`);
  dump(label, s);
  return s;
}
async function serverDashPrefs(label) {
  const s = await evj(`(async function(){
    try {
      const r = await store._fetch('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
      const d = await r.json().catch(function(){ return {}; });
      const recs = (d.records || []).filter(function(x){ return x.collection === 'dashPrefs'; });
      return JSON.stringify({ n: recs.length, recs: recs.map(function(x){ return { id: x.id, v: x.version }; }) });
    } catch(e){ return JSON.stringify({ err: String(e) }); }
  })()`);
  dump(label, s);
  return s;
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { console.log('PAGE-ERR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  // login as sup (same flow as the drivers)
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const okLogin = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 30000, 'sup login');
  dump('login', { ok: okLogin });
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  // instrument renderHome / applyDashLayout
  await ev(`(function(){ window.__rhN = 0; window.__adN = 0; var __rh = renderHome; renderHome = function(){ window.__rhN++; return __rh.apply(this, arguments); }; var __ad = applyDashLayout; applyDashLayout = function(){ window.__adN++; return __ad.apply(this, arguments); }; return 'ok'; })()`);
  await snap('before-save');
  // save a layout without units, live moved down (same as the driver edit)
  await ev(`(function(){ dashLayoutSet(['attention','live','ticketstats','assets','activity','mytickets','serverstatus']); return 'ok'; })()`);
  await snap('immediately-after-save');
  await sleep(1500);
  await snap('after-1.5s');
  await serverDashPrefs('server-after-1.5s');
  await sleep(4000);
  await snap('after-5.5s');
  await serverDashPrefs('server-after-5.5s');
  console.log('PROBE DONE');
  app.quit();
}
app.on('window-all-closed', () => {});
main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); });
