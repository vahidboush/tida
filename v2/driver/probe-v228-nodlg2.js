// probe-v228-nodlg2.js — بازتولید V228-5 با پروفایل واقعی v228 (دوباره‌استفاده‌شده):
// حالت admin/lockout/session موقع ورود اول چیست و #adminUser کی می‌آید؟
// Usage: bash driver/run-one.sh probe-v228-nodlg2 probe-v228-nodlg2.js profile-v228
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v228';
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
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v228' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  await sleep(2500);
  console.log('PROBE2 boot state:', await ev(`(function(){ return JSON.stringify({level: admin.level, lockoutUntil: admin.lockoutUntil, isLockedOut: admin.isLockedOut(), tries: admin.tries, sess: !!localStorage.getItem('kb-session-v1'), lockKey: localStorage.getItem('kb-admin-lock-v3'), loginPage: !!document.getElementById('loginView'), now: Date.now()}); })()`));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  console.log('PROBE2 after init:', await ev(`(function(){ return JSON.stringify({level: admin.level, lockoutUntil: admin.lockoutUntil, isLockedOut: admin.isLockedOut(), sess: !!localStorage.getItem('kb-session-v1')}); })()`));
  const t0 = Date.now();
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  let appearedAt = -1;
  for (let i = 0; i < 50; i++) {
    const has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`);
    if (has === 'true') { appearedAt = Date.now() - t0; break; }
    await sleep(200);
  }
  console.log('PROBE2 adminUser appeared after ms:', appearedAt);
  if (appearedAt < 0) {
    console.log('PROBE2 stuck state:', await ev(`(function(){ return JSON.stringify({level: admin.level, isLockedOut: admin.isLockedOut(), lockoutUntil: admin.lockoutUntil, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, toast: (document.getElementById('toast')||{}).textContent||'', err: (document.getElementById('adminErr')||{}).textContent||''}); })()`));
  } else {
    await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
    await sleep(3000);
    console.log('PROBE2 after submit:', await ev(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`));
  }
  console.log('PROBE2 DONE');
  app.quit();
}
main();
