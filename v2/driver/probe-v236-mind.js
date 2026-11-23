// probe-v236-mind.js — تریاژ خطای نمای ذهن: پیام واقعی استثنا + stack برمی‌گردد.
// Usage: bash driver/run-one.sh probe-v236-mind driver/probe-v236-mind.js profile-v236-probe
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-probe';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; }
}
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  return { ok };
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-probe' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  const lg = await loginAs('supervisor', '1234', 'sup');
  console.log('login:', JSON.stringify(lg));
  await sleep(1200);
  console.log('landing view:', await ev(`(function(){ return document.getElementById('view-topomap') ? (document.getElementById('view-topomap').classList.contains('on') ? 'topomap' : 'other') : 'no-view'; })()`));
  console.log('canvas:', await ev(`(function(){ try { showView('topomap'); renderTopoMap(); return 'ok nodes=' + document.querySelectorAll('.topo-node').length + ' edges=' + document.querySelectorAll('.topo-edge').length; } catch(e){ return 'ERR ' + e.message + ' || ' + (e.stack||'').split('\\n').slice(0,5).join(' // '); } })()`));
  await sleep(800);
  console.log('layoutMind:', await ev(`(function(){ try { var g = topoBuildGraph(); var l = topoLayoutMind(g); return 'ok layout=' + Object.keys(l.layout).length + ' H=' + l.H; } catch(e){ return 'ERR ' + e.message + ' || ' + (e.stack||'').split('\\n').slice(0,5).join(' // '); } })()`));
  console.log('mind:', await ev(`(function(){ try { topoViewSet('mind'); renderTopoMap(); return 'ok nodes=' + document.querySelectorAll('.topo-node').length + ' halos=' + document.querySelectorAll('.topo-halo').length + ' pulses=' + document.querySelectorAll('.topo-pulse').length; } catch(e){ return 'ERR ' + e.message + ' || ' + (e.stack||'').split('\\n').slice(0,6).join(' // '); } })()`));
  await sleep(800);
  console.log('connect:', await ev(`(async function(){ try { var r = await topoConnect('person:1149495006', 'unit:منطقه ۲', 'coverage'); return 'ok r=' + r; } catch(e){ return 'ERR ' + e.message + ' || ' + (e.stack||'').split('\\n').slice(0,6).join(' // '); } })()`));
  console.log('PROBE DONE');
  app.quit();
}
main();
