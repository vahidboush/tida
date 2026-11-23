// shot-v235.js — اسکرین‌شات دستی جاهای تغییر v2.35 (تم روشن):
// (1) ویرایشگر دسته «نرم افزار» با ۱۳ موضوع؛ (2) کمبوباکس جستجوشونده
// درخواست‌کننده با «کیان» باز. سرور تست تازه 3323 لازم است
// (bash work/fresh-server-3323.sh). اجرا: DISPLAY=:99
// ./node_modules/.bin/electron --no-sandbox driver/shot-v235.js
// (الگوی هارنس از driver/check-v235.js).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v235-shot';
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
  try { return JSON.parse(await ev(expr) || '{}'); }
  catch (e) { return { __err: String(e) }; }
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
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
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
  console.log('login ok=' + ok);
  return ok;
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
  console.log('=== shot-v235 start ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v235-shot' } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  console.log('login page=' + locked);
  // اگر نشست قبلی در پروفایل مانده باشد، صفحه ورود نمی‌آید؛ loginAs
  // با lock اول دیالوگ را باز می‌کند، پس نبود loginView مانع نیست.
  // تم روشن (پیش‌فرض تازه).
  await ev(`(function(){ try { localStorage.setItem('kb-theme', 'light'); document.documentElement.setAttribute('data-theme', 'light'); } catch(e){} return 'ok'; })()`);
  await sleep(600);
  const ok = await loginAs('supervisor', '1234', 'sup');
  if (!ok) { console.log('LOGIN FAILED'); await app.quit(); return; }
  await sleep(800);

  // (1) ویرایشگر دسته نرم افزار — ۱۳ ردیف موضوع.
  await ev(`(function(){ showView('tickets'); openCatEditor('tc-software'); return 'ok'; })()`);
  await sleep(1200);
  const rows = await ev(`(function(){ return document.querySelectorAll('.cat-topic-row').length; })()`);
  console.log('cat editor rows=' + rows);
  await shot('v235-cats-software-light.png');
  await ev(`(function(){ var b=document.getElementById('catCancel'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // (2) کمبوباکس درخواست‌کننده — «کیان» باز.
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(1000);
  const combo = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'کیان';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var items = Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]')).filter(function(x){ return x.dataset.id; });
    return JSON.stringify({vis: list ? list.style.display : 'missing', n: items.length});
  })()`);
  console.log('combo=' + JSON.stringify(combo));
  await shot('v235-combo-light.png');
  console.log('=== shot-v235 done ===');
  await app.quit();
}
main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
