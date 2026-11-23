// probe-u2-views.js — v2.29-U2: measure .content-wrapper scroll geometry per view
// on the seeded test server, to find which views have short content (footer
// should pin to the viewport bottom) vs tall content (footer scrolls normally).
// Run via: bash driver/run-one.sh u2probe probe-u2-views.js profile-u2probe
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-u2probe';
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) { const wait = 61000 - (now - authReqTimes[0]); if (wait > 0) await sleep(wait); }
  authReqTimes.push(Date.now());
}
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') { log('login filled=' + filled); return false; }
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    if (ok) return true;
    const diag = await evj(`(function(){ var d=document.getElementById('adminDlg'); var e=document.getElementById('adminErr'); return JSON.stringify({ dlgOpen: !!(d && d.open), err: e ? e.textContent : null, level: admin.level, locked: !!document.body.classList.contains('v2-locked') }); })()`);
    log('login attempt ' + attempt + ' diag: ' + JSON.stringify(diag));
  }
  return false;
}
async function run() {
  await ev(`(function(){ store.setServerUrl('http://127.0.0.1:3323'); return store.init(); })()`);
  await sleep(800);
  const ok = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + ok);
  if (!ok) return;
  const views = ['home', 'tickets', 'users', 'delivery', 'settings', 'quiz', 'book', 'desk', 'history', 'trash', 'servers', 'netequip'];
  for (const v of views) {
    await ev(`(function(){ try { showView(${J(v)}); } catch(e){} return 'ok'; })()`);
    await sleep(900);
    const m = await evj(`(function(){
      var w = document.querySelector('.content-wrapper');
      var f = document.querySelector('.content-wrapper > footer') || document.querySelector('footer');
      if (!w || !f) return JSON.stringify({ missing: true });
      var r = f.getBoundingClientRect();
      return JSON.stringify({ sh: w.scrollHeight, ch: w.clientHeight, footBottom: Math.round(r.bottom), footTop: Math.round(r.top), vh: window.innerHeight, fits: w.scrollHeight <= w.clientHeight + 1 });
    })()`);
    log('VIEW ' + v + ' ' + JSON.stringify(m));
  }
  // Tickets view with a filter matching nothing (empty list): does it fit?
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  const f0 = await evj(`(function(){
    var q = document.getElementById('ticketQ');
    if (q) { q.value = 'zzz-no-such-ticket'; q.dispatchEvent(new Event('input', { bubbles: true })); }
    if (typeof renderTickets === 'function') renderTickets();
    return JSON.stringify({ hasQ: !!q });
  })()`);
  await sleep(800);
  const m0 = await evj(`(function(){
    var w = document.querySelector('.content-wrapper');
    var f = document.querySelector('.content-wrapper > footer') || document.querySelector('footer');
    var r = f.getBoundingClientRect();
    return JSON.stringify({ sh: w.scrollHeight, ch: w.clientHeight, footBottom: Math.round(r.bottom), vh: window.innerHeight, fits: w.scrollHeight <= w.clientHeight + 1 });
  })()`);
  log('VIEW tickets-filtered-empty ' + JSON.stringify(f0) + ' ' + JSON.stringify(m0));
  log('PROBE DONE');
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:u2probe', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 300000);
