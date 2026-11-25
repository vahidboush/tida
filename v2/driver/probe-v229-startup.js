// probe-v229-startup.js — pinpoint where check-v229.js hangs (zero output).
// Replicates ONLY the startup: whenReady -> BrowserWindow (same partition)
// -> loadURL -> sleep -> first ev -> store.init -> login stub. Logs each step
// with a timestamp, so a hang shows exactly which await never resolves.
// Run: TIMEOUT=180 bash driver/run-one.sh probe229s probe-v229-startup.js profile-probe-v229s
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-probe-v229s';
const SRV = 'http://127.0.0.1:3323';
const t0 = Date.now();
const log = s => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
app.whenReady().then(async () => {
  log('whenReady');
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:v229', nodeIntegration: false, contextIsolation: true } });
  log('window created');
  win.webContents.on('did-finish-load', () => log('did-finish-load event'));
  win.webContents.on('did-fail-load', (e, code, desc) => log('did-fail-load ' + code + ' ' + desc));
  const p = win.loadURL(HTML);
  const to = setTimeout(() => log('loadURL STILL PENDING after 60s'), 60000);
  await p;
  clearTimeout(to);
  log('loadURL resolved');
  await sleep(1500);
  log('after sleep 1500');
  const r1 = await Promise.race([
    ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`),
    sleep(30000).then(() => 'EV-TIMEOUT-30s')
  ]);
  log('first ev -> ' + r1);
  const r2 = await Promise.race([
    ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return (typeof store !== 'undefined' && typeof store.init === 'function') ? 'store-ok' : 'store-missing'; })()`),
    sleep(30000).then(() => 'EV-TIMEOUT-30s')
  ]);
  log('second ev -> ' + r2);
  const r3 = await Promise.race([
    ev(`(function(){ store.setServerUrl(${JSON.stringify(SRV)}); return store.init(); })()`),
    sleep(60000).then(() => 'EV-TIMEOUT-60s')
  ]);
  log('store.init ev -> ' + String(r3).slice(0, 120));
  log('STARTUP PROBE DONE');
  try { app.quit(); } catch (e) {}
});
setTimeout(() => { log('FAILSAFE 170s quit'); try { app.quit(); } catch (e) {} }, 170000);
