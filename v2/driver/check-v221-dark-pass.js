// check-v221-dark-pass.js — STEP 0 of v2.22: dark-theme visual pass of the
// FROZEN delivered v2.21 management panel («پنل مدیریتی»).
// Loads ~/workspace/your_files/payegeh-danesh-app/built-v2.21.html (NEVER
// modified) at 1914x1020, applies dark theme the reliable way, logs in as
// supervisor, opens the management panel, and takes dark shots.
//
// DARK-THEME LESSON (v2.21): store.setTheme('dark') only writes
// localStorage['kb-theme-v3']; the boot <script> in <head> applies
// data-theme at PARSE time. So: load once, set localStorage, RELOAD, then
// verify document.documentElement.getAttribute('data-theme') === 'dark'.
// A shot whose data-theme is not 'dark' is a diagnosable failure, not a pass.
//
// Usage: SRV=http://127.0.0.1:3323 SRV_DIR=... PROFILE=... HTML=... OUT=...
//   electron driver/check-v221-dark-pass.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const SRV = process.env.SRV || '';
const SRV_DIR = process.env.SRV_DIR || '';
const HTML = process.env.HTML || '';
const OUT = process.env.OUT || '';
const PROFILE = process.env.PROFILE || '';
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let win, passes = 0, failures = 0;
function check(name, ok, detail) {
  if (ok) { passes++; log('PASS ' + name); }
  else { failures++; log('FAIL ' + name + ' :: ' + (detail || '')); }
}
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(500);
  const img = await win.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name + ' ' + fs.statSync(OUT + '/' + name).size + ' bytes');
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(300); }
  log('TIMEOUT waiting for: ' + label);
  return false;
}
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - authReqTimes[0] < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  app.commandLine.appendSwitch('no-sandbox');
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: true });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(OUT + '/v221-dark-console.log', 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; document.documentElement.setAttribute('dir','rtl'); return 'ok'; })()`);
  // DARK, the reliable way: set the theme key, then reload so the boot
  // script in <head> applies data-theme=dark at parse time.
  await ev(`(function(){ try { localStorage.setItem('kb-theme-v3', 'dark'); } catch(e){} return 'ok'; })()`);
  await win.webContents.reload();
  await sleep(1500);
  const theme = await evj(`(function(){ return JSON.stringify({ attr: document.documentElement.getAttribute('data-theme'), key: localStorage.getItem('kb-theme-v3') }); })()`);
  check('DARK-0 data-theme is dark after reload', theme.attr === 'dark' && theme.key === 'dark', JSON.stringify(theme));
  if (!SRV) { check('DARK-0b SRV is set', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('DARK-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(800);
  const themeAfterLogin = await ev(`(function(){ return document.documentElement.getAttribute('data-theme'); })()`);
  check('DARK-2 still dark after login', themeAfterLogin === 'dark', String(themeAfterLogin));
  await shot('v221-dark-dashboard.png');
  // Open the management panel (full page #view-settings).
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const panel = await evj(`(function(){
    var v = document.getElementById('view-settings');
    var head = document.getElementById('pageTitle'); /* v2.26-SETTINGS-H2: the duplicate h2 inside .mgmt-head was removed; the page title now comes only from the shared #pageTitle header */
    var cards = document.querySelectorAll('#view-settings #settingsCards .set-card').length;
    var noDlg = !document.getElementById('serverDlg');
    var r = v ? v.getBoundingClientRect() : null;
    return JSON.stringify({ on: v ? v.classList.contains('on') : false, head: head ? head.textContent : '', cards: cards, noDlg: noDlg, theme: document.documentElement.getAttribute('data-theme'), rect: r ? {w: Math.round(r.width), h: Math.round(r.height)} : null });
  })()`);
  check('DARK-3 management panel opens dark (12 cards)', panel.on === true && panel.head === 'پنل مدیریتی' && panel.cards === 12 && panel.noDlg === true && panel.theme === 'dark', JSON.stringify(panel));
  // Tall window so the whole panel fits one capture without inner scroll.
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v221-dark-mgmt-panel.png');
  win.setSize(W, H);
  await sleep(500);
  // One settings section in dark: the roster/admins card.
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
  const sec = await evj(`(function(){
    var t = document.querySelector('#view-settings .set-sec[data-setsec="admins"]');
    var r = t ? t.getBoundingClientRect() : null;
    return JSON.stringify({ visible: !!t && t.classList.contains('on') && r && r.height > 100, theme: document.documentElement.getAttribute('data-theme'), h: r ? Math.round(r.height) : 0 });
  })()`);
  check('DARK-4 admins section renders in dark', sec.visible === true && sec.theme === 'dark', JSON.stringify(sec));
  win.setSize(1914, 2600);
  await sleep(900);
  await shot('v221-dark-admins.png');
  win.setSize(W, H);
  await sleep(500);
  log('DARK RESULT passes=' + passes + ' fails=' + failures);
  app.quit();
}
app.whenReady().then(() => run().catch(e => { console.log('DARK ERROR ' + (e && e.stack || e)); app.quit(); }));
