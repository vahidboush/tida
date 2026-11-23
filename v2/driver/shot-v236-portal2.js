// shot-v236-portal2.js — شات دوباره فهرست پورتال بعد از ثبت تیکت (T-1405-0016).
// مینیمال و با watchdog: هر اتفاقی بیفتد بعد از ۷۵ ثانیه خودش خارج می‌شود.
// اجرا: DISPLAY=:99 ./node_modules/.bin/electron --no-sandbox driver/shot-v236-portal2.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-portal2';
fs.mkdirSync(PROFILE, { recursive: true });
const URL = (process.env.SRV || 'http://127.0.0.1:3323') + '/portal';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;

async function ev(expr) {
  try {
    const r = await Promise.race([
      win.webContents.executeJavaScript(expr),
      sleep(8000).then(() => { throw new Error('ev-timeout'); }),
    ]);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function shot(name) {
  try {
    await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('SHOT ' + name + ' ' + img.toPNG().length + ' bytes');
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}

async function main() {
  setTimeout(() => { console.log('WATCHDOG: force quit'); try { app.quit(); } catch (e) {} setTimeout(() => process.exit(0), 2000); }, 75000);
  console.log('=== shot-v236-portal2 start ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-portal2' } });
  await win.loadURL(URL);
  await sleep(2500);
  await ev(`(function(){ document.getElementById('nid').value='1389296078'; document.getElementById('phone').value='2101'; document.getElementById('loginBtn').click(); return 'ok'; })()`);
  await sleep(4000);
  const who = await ev(`(function(){ return document.getElementById('whoName').textContent + ' | ' + document.getElementById('ticketList').textContent.slice(0,120); })()`);
  console.log('who/list=' + who);
  await sleep(1000);
  await shot('v236-portal-created.png');
  console.log('=== shot-v236-portal2 done ===');
  await app.quit();
}
main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} });
