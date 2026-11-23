// check-v236.js — v2.36 driver: system topology map (n8n-style SVG canvas,
// canvas|mind view toggle, live-canvas rules) + server/system identity
// fields (5 groups, Excel names) + automatic ticket-pool membership.
// Runs in the Electron harness (run-v2.sh: fresh server, pilot state,
// sup 1234). Usage: node driver/run-one.js check-v236.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-probe236';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const started = Date.now();
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
function errCount() {
  return ev(`(function(){ try { return (window.__testConsoleErrors||[]).length; } catch(e){ return -1; } })()`);
}
function api(path, token, body) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${body === undefined ? "'GET'" : "'POST'"},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + ','}
      });
      const j = await r.json().catch(() => ({}));
      return JSON.stringify({status: r.status, data: j});
    } catch(e) { return JSON.stringify({status: 0, error: String(e)}); }
  })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { status: 0, error: String(e) }; } });
}
// The server allows at most 10 password verifications per minute per IP
// (v2 CC6.8); the battery paces logins well under that.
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
// v2.32-ADACCESS: loginAs locks first (so requireAdmin always shows the
// dialog even when a higher session is active), then fills the dialog.
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) {
    const err = await ev(`(function(){ var e=document.getElementById('adminErr'); return e ? e.textContent : ''; })()`);
    return { ok: false, level: '', roleId: '', token: '', err };
  }
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  }
  if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
  return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}


async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:probe236', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) console.log('CONSOLE[' + level + ']: ' + msg); });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('LOGIN: ' + JSON.stringify(sup));
  await ev(`showView('topomap')`);
  await sleep(2000);
  const r = await ev(`(function(){
    try {
      var op = admin.roster.find(function(x){ return x.id === '1149495006'; });
      op.scopes = ['کوه مستوفی'];
      renderTopoMap();
      return 'render-ok nodes=' + document.querySelectorAll('.topo-node').length;
    } catch(e) { return 'THROW render: ' + e.message + ' @ ' + String(e.stack || '').slice(0, 200); }
  })()`);
  console.log('R1: ' + r);
  const r2 = await ev(`(function(){
    try {
      topoOpenCard('unreg:کوه مستوفی');
      var c = document.getElementById('topoCard');
      return 'card display=' + (c ? c.style.display : 'nocard') + ' hasUnreg=' + (c ? c.textContent.indexOf('ثبت نشده') : -1);
    } catch(e) { return 'THROW card: ' + e.message + ' @ ' + String(e.stack || '').slice(0, 200); }
  })()`);
  console.log('R2: ' + r2);
  console.log('PROBE-DONE');
  app.quit();
}
app.whenReady().then(() => main().catch((e) => { console.log('PROBE-ERROR ' + e.message); app.quit(); }));
