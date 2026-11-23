// shot-v236-portal.js — اسکرین‌شات جریان پورتال کارمند (v2.36):
// (1) صفحه ورود پورتال؛ (2) فهرست «تیکت‌های من» بعد از ورود با حسین همدانی؛
// (3) فرم تیکت تازه + تیکت ثبت‌شده در فهرست.
// سرور تست تازه 3323 لازم است (bash work/fresh-server-3323.sh).
// اجرا: DISPLAY=:99 ./node_modules/.bin/electron --no-sandbox driver/shot-v236-portal.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-portal';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const URL = SRV + '/portal';
const J = (s) => JSON.stringify(s);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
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
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('SHOT ' + name + ' ' + img.toPNG().length + ' bytes');
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}

async function main() {
  console.log('=== shot-v236-portal start ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-portal' } });
  await win.loadURL(URL);
  await sleep(2500);

  // (1) صفحه ورود پورتال.
  const loginVisible = await ev(`(function(){ var c=document.getElementById('loginCard'); return c ? getComputedStyle(c).display : 'missing'; })()`);
  console.log('loginCard display=' + loginVisible);
  await shot('v236-portal-login.png');

  // ورود با حسین همدانی (U-P001): کد ملی 1389296078، داخلی 2101.
  await ev(`(function(){ document.getElementById('nid').value='1389296078'; document.getElementById('phone').value='2101'; document.getElementById('loginBtn').click(); return 'ok'; })()`);
  const loggedIn = await waitFor(async () => {
    const s = await ev(`(function(){ var c=document.getElementById('appCard'); return c ? getComputedStyle(c).display : ''; })()`);
    return s !== 'none';
  }, 30000, 'portal login');
  console.log('logged in=' + loggedIn);
  const who = await ev(`(function(){ return document.getElementById('whoName').textContent; })()`);
  const meta = await ev(`(function(){ return document.getElementById('listMeta').textContent; })()`);
  console.log('who=' + who + ' meta=' + meta);
  await sleep(1000);

  // (2) فهرست «تیکت‌های من».
  await shot('v236-portal-tickets.png');

  // (3) ثبت تیکت تازه از فرم پورتال.
  const catInfo = await ev(`(function(){ var s=document.getElementById('tCat'); var opts=[]; for (var i=0;i<s.options.length;i++) opts.push(s.options[i].value+':'+s.options[i].textContent); return opts.join(' | '); })()`);
  console.log('cats=' + catInfo);
  await ev(`(function(){ document.getElementById('tTitle').value='اینترنت قطع است'; var s=document.getElementById('tCat'); for (var i=0;i<s.options.length;i++){ if(s.options[i].value){ s.selectedIndex=i; break; } } document.getElementById('tDesc').value='از صبح اینترنت دفتر قطع شده و کارها مانده است.'; document.getElementById('sendBtn').click(); return 'ok'; })()`);
  const created = await waitFor(async () => {
    const t = await ev(`(function(){ return document.getElementById('ticketList').textContent; })()`);
    return t.indexOf('اینترنت قطع است') !== -1;
  }, 30000, 'ticket created');
  console.log('ticket created visible=' + created);
  await sleep(800);
  await shot('v236-portal-created.png');
  console.log('=== shot-v236-portal done ===');
  await app.quit();
}
main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
