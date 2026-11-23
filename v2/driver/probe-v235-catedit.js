// probe-v235-catedit.js — پروب یک‌بارمصرف: در ویرایشگر دسته نرم افزار،
// مقدار و عرض واقعی اینپوت نام موضوع + عرض سلکت مالک را می‌خواند.
// (شات v235-cats-software-light.png نشان داد اینپوت نام باریک و خالی به‌نظر می‌رسد.)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v235-shot';
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(200); }
  console.log('TIMEOUT ' + (label || '?')); return false;
}
let lastAuth = 0;
async function loginAs(user, pw, level) {
  const gap = Math.ceil(60000 / 8); const now = Date.now();
  const wait = lastAuth + gap - now; if (wait > 0) await sleep(wait); lastAuth = Date.now();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  return waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs');
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v235-shot' } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  const ok = await loginAs('supervisor', '1234', 'sup');
  console.log('login ok=' + ok);
  await ev(`(function(){ showView('tickets'); openCatEditor('tc-software'); return 'ok'; })()`);
  await sleep(1200);
  const probe = await evj(`(function(){
    var rows = Array.prototype.slice.call(document.querySelectorAll('.cat-topic-row')).slice(0, 4).map(function(row){
      var n = row.querySelector('.cat-topic-name');
      var o = row.querySelector('.cat-topic-owner');
      var nr = n ? n.getBoundingClientRect() : null;
      var or = o ? o.getBoundingClientRect() : null;
      var dlg = (document.querySelector('.admin-dlg') || document.querySelector('[id*=catDlg]') || row.closest('div')).getBoundingClientRect();
      return {name: n ? n.value : null, nameW: nr ? Math.round(nr.width) : null, ownerW: or ? Math.round(or.width) : null, rowW: Math.round(row.getBoundingClientRect().width)};
    });
    return JSON.stringify({rows: rows});
  })()`);
  console.log('PROBE ' + JSON.stringify(probe));
  await app.quit();
}
main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
