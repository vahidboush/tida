// check-v371diag.js — diagnostic probe (NOT a release gate):
// where do the load-sweep notif + slaWarned keys go across a reload?
// Run 1: load, connect, login as sup; read in-memory notifs/stats +
// raw localStorage values of kb-notifs-v3 / kb-stats-v3. Reload; read the
// same (a) right after reload before the restore, (b) after restore
// (level sup). Usage: bash v2/driver/run-one.sh v371diag check-v371diag.js profile-v371diag
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = 'file:///home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v371diag';
const SRV = process.env.SRV || '';
const LOG = OUT + '/v371diag-console.log';
const J = o => JSON.stringify(o);
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { try { if (await fn()) return true; } catch (e) {} await sleep(400); }
  log('TIMEOUT ' + label); return false;
}
async function snap(label) {
  const s = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    var nb = (typeof notifs !== 'undefined' ? notifs : []).filter(function(n){ return (n.text||'').indexOf('T-1405-0001') >= 0; }).length;
    var rawN = '', rawS = '';
    try { rawN = (localStorage.getItem('kb-notifs-v3') || '').slice(0, 120); } catch (e) { rawN = 'ERR'; }
    try { rawS = (localStorage.getItem('kb-stats-v3') || '').slice(0, 120); } catch (e) { rawS = 'ERR'; }
    var t9 = tickets.find(function(x){ return x.code === 'T-1405-0009'; });
    return JSON.stringify({level: (typeof admin !== 'undefined' ? admin.level : '?'), token: !!((typeof admin !== 'undefined') && admin.token),
      breachKey: w['breach:T-P01'] || '', today: today, notifBreach: nb, t9: t9 ? t9.status : '?',
      rawN: rawN, rawS: rawS});
  })()`);
  log('SNAP ' + label + ' :: ' + JSON.stringify(s));
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(){}; window.print = function(){}; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => { const st = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`); return st.level === 'sup'; }, 20000, 'login sup');
  await sleep(1500);
  await snap('run1-after-login');
  await ev(`(function(){ location.reload(); return 'ok'; })()`);
  await waitFor(async () => { const st = await evj(`(function(){ return JSON.stringify({ready: document.readyState, hasStore: typeof store !== 'undefined'}); })()`); return st.ready === 'complete' && st.hasStore; }, 20000, 'reloaded');
  await snap('reload-immediate');
  await waitFor(async () => { const st = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`); return st.level === 'sup'; }, 20000, 'restore sup');
  await sleep(1500);
  await snap('reload-after-restore');
  await sleep(2000);
  await snap('reload-after-restore+2s');
  log('DIAG DONE');
}
app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DIAG-EXCEPTION ' + (e && e.stack || e)); }
  app.quit();
  process.exit(0);
});
