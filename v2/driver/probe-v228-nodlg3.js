// probe-v228-nodlg3.js — ردیابی دقیق مسیر requireAdmin در لحظه V228-5:
// syncWithServer کی برمی‌گردد؟ openLoginDialog صدا زده می‌شود؟ admin در
// چه حالتی است؟ (تکرارپذیرکردن 'nodlg' ماندگار در اجرای سوم v228)
// Usage: bash driver/run-one.sh probe-v228-nodlg3 probe-v228-nodlg3.js profile-v228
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
  // نصب ردیاب‌ها پیش از init (مثل ترتیب سکشن)
  await ev(`(function(){
    window.__trace = [];
    var _sync = admin.syncWithServer.bind(admin);
    admin.syncWithServer = async function(){ window.__trace.push('sync-start ' + Date.now()); try { var r = await _sync(); window.__trace.push('sync-end ok ' + Date.now()); return r; } catch(e){ window.__trace.push('sync-THROW ' + (e && e.message)); throw e; } };
    var _dlg = openLoginDialog;
    window.openLoginDialog = function(){ window.__trace.push('openLoginDialog-called ' + Date.now()); return _dlg.apply(null, arguments); };
    window.__trace.push('tracers-installed');
    return 'ok';
  })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  console.log('PROBE3 pre-login:', await ev(`(function(){ return JSON.stringify({level: admin.level, locked: admin.isLockedOut(), lockoutUntil: admin.lockoutUntil, hasSup: admin.hasSup(), online: store.online, serverUrl: !!store.serverUrl, supHash: !!(admin.sup && admin.sup.hash), rosterN: (admin.roster||[]).length}); })()`));
  const t0 = Date.now();
  const r = await ev(`(function(){
    window.confirm = () => true; window.alert = () => {};
    admin.lock(); window.__loginRan=false;
    window.__trace.push('lock-done level=' + admin.level + ' ' + Date.now());
    var p = requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup');
    window.__trace.push('requireAdmin-returned ' + Date.now() + ' (promise pending)');
    p.then(function(){ window.__trace.push('requireAdmin-resolved ' + Date.now()); }).catch(function(e){ window.__trace.push('requireAdmin-REJECTED ' + (e && e.message) + ' ' + Date.now()); });
    return 'ok';
  })()`);
  console.log('PROBE3 requireAdmin ev returned:', r);
  // نمونه‌برداری ۱۲ ثانیه‌ای
  for (let i = 0; i < 12; i++) {
    await sleep(1000);
    console.log('PROBE3 t+' + (i + 1) + 's:', await ev(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan, hasUser: !!document.getElementById('adminUser'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false, trace: window.__trace.slice(-6)}); })()`));
    const has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`);
    if (has === 'true') break;
  }
  console.log('PROBE3 DONE');
  app.quit();
}
main();
