// probe-v238-persist.js — reproduce the V238-6c flow exactly:
// save a dashboard layout, reload the page, re-login, read the layout.
// Dumps: _applyState calls, store.version, local dashPrefs, server state.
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
async function loginSup() {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  return waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 30000, 'sup login');
}
async function snap(label) {
  const s = await evj(`(function(){
    var order = Array.prototype.slice.call(document.querySelectorAll('#homeWidgets [data-widget]')).filter(function(el){ return el.style.display !== 'none'; }).map(function(el){ return el.dataset.widget; });
    var ls = null; try { ls = localStorage.getItem('kb-dash-prefs-v1'); } catch(e){}
    return JSON.stringify({ dashPrefs: (typeof dashPrefs !== 'undefined' ? dashPrefs : 'undef'), collLen: (function(){ try { return v2CollArr('dashPrefs').length; } catch(e){ return -1; } })(), order: order, storeVer: (typeof store !== 'undefined' ? store.version : -1), lsDash: ls, applyN: (window.__applyN || 0), applyDashLen: window.__applyDashLen, pullN: (window.__pullN || 0) });
  })()`);
  dump(label, s);
  return s;
}
async function serverStateDash(label) {
  const s = await evj(`(async function(){
    try {
      const r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 10000);
      const d = await r.json().catch(function(){ return {}; });
      const st = d.state || d;
      return JSON.stringify({ dashLen: (st.dashPrefs || []).length, dash: st.dashPrefs || null });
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
  dump('login1', { ok: await loginSup() });
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  // instrument _applyState + pull
  await ev(`(function(){ window.__applyN = 0; window.__applyDashLen = null; window.__pullN = 0; var _a = store._applyState.bind(store); store._applyState = function(st){ window.__applyN++; try { window.__applyDashLen = (st && st.dashPrefs) ? st.dashPrefs.length : -1; } catch(e){} return _a(st); }; var _p = window.v2StartRecPull; window.v2StartRecPull = function(){ window.__pullN++; return _p.apply(this, arguments); }; return 'ok'; })()`);
  await snap('before-save');
  await ev(`(function(){ dashLayoutSet(['attention','live','ticketstats','assets','activity','mytickets','serverstatus']); return 'ok'; })()`);
  await sleep(1500);
  await snap('after-save-1.5s');
  await serverStateDash('server-state-after-save');
  // ---- exact 6c flow: reload + re-login ----
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page after reload');
  // re-instrument after the reload (fresh page lost the wrappers)
  await ev(`(function(){ window.__applyN = 0; window.__applyDashLen = null; window.__pullN = 0; var _a = store._applyState.bind(store); store._applyState = function(st){ window.__applyN++; try { window.__applyDashLen = (st && st.dashPrefs) ? st.dashPrefs.length : -1; } catch(e){} return _a(st); }; var _p = window.v2StartRecPull; window.v2StartRecPull = function(){ window.__pullN++; return _p.apply(this, arguments); }; return 'ok'; })()`);
  dump('login2', { ok: await loginSup() });
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  await snap('after-relogin-1.2s');
  await serverStateDash('server-state-after-relogin');
  await sleep(6000);
  await snap('after-relogin+6s (pull should have fired)');
  console.log('PROBE DONE');
  app.quit();
}
app.on('window-all-closed', () => {});
main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); });
