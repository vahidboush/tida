// probe-v228-nodlg4.js — شکار مسابقه boot-gate با دیالوگ ورود:
// آیا v2BootGate (close-all dialogs) دیالوگ requireAdmin را می‌بندد؟
// ردیابی گذارهای #adminUser هر ۱۰۰ms از لحظه لود + ورود/خروج gate.
// Usage: bash driver/run-one.sh probe-v228-nodlg4 probe-v228-nodlg4.js profile-v228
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
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v228' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  const t0 = Date.now();
  // نصب ردیاب‌ها + نمونه‌برداری گذار دیالوگ (هر ۱۰۰ms)
  await ev(`(function(){
    window.__ev = [];
    window.__lastDlg = 'init';
    window.__t0 = ${t0};
    var _gate = window.v2BootGate;
    window.v2BootGate = function(){ window.__ev.push('gate-enter ' + (Date.now() - window.__t0)); var r = _gate.apply(null, arguments); if (r && r.then) r.then(function(){ window.__ev.push('gate-resolved ' + (Date.now() - window.__t0)); }).catch(function(e){ window.__ev.push('gate-rejected ' + (e && e.message)); }); return r; };
    var _close = closeAdminDlg;
    window.closeAdminDlg = function(){ window.__ev.push('closeAdminDlg-called ' + (Date.now() - window.__t0) + ' dlgOpen=' + ((document.getElementById('adminDlg')||{}).open)); return _close.apply(null, arguments); };
    window.__sampler = setInterval(function(){
      var has = !!document.getElementById('adminUser');
      var open = (document.getElementById('adminDlg')||{}).open || false;
      var s = (has ? 'U' : '-') + (open ? 'O' : '-');
      if (s !== window.__lastDlg) { window.__ev.push('dlg-state ' + s + ' ' + (Date.now() - window.__t0)); window.__lastDlg = s; }
    }, 100);
    return 'ok';
  })()`);
  // عین سکشن: بی‌درنگ store.init (بدون صبر ۲۵۰۰ms)، بعد ۱۵۰۰ms، بعد loginAs
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  console.log('PROBE4 pre-login:', await ev(`(function(){ return JSON.stringify({level: admin.level, hasSup: admin.hasSup(), online: store.online}); })()`));
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(6000);
  console.log('PROBE4 events:', await ev(`(function(){ clearInterval(window.__sampler); return JSON.stringify(window.__ev); })()`));
  console.log('PROBE4 final:', await ev(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan, hasUser: !!document.getElementById('adminUser'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false}); })()`));
  console.log('PROBE4 DONE');
  app.quit();
}
main();
