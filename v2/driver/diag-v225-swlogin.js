// diag-v225-swlogin.js — TEMPORARY diagnostic: why does the sw login fail
// in the probe's A window while the raw API verify-operator succeeds?
// Run once against the already-running test server on 3323, then delete.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = s => console.log('DIAG ' + s);
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = (code) => win.webContents.executeJavaScript(code);
const evj = async (code) => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function run() {
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  await win.loadURL(HTML); await sleep(1200);
  log('boot: locked=' + await ev(`(function(){ return document.body.classList.contains('v2-locked'); })()`));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const st0 = await evj(`(function(){ return JSON.stringify({ online: store.online, url: store.serverUrl, rosterN: (admin.roster||[]).length, hasSw: !!(admin.roster||[]).find(r=>r.username==='3033414540'), swSalt: !!((admin.roster||[]).find(r=>r.username==='3033414540')||{}).salt, level: admin.level }); })()`);
  log('after init: ' + JSON.stringify(st0));
  {
    // Dialog path FIRST (stale seed salt — exactly like the probe's loginAs).
    await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'op'); return 'ok'; })()`);
    await sleep(600);
    const dlg = await evj(`(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({ open: d ? !!d.open : false, hasUser: !!document.getElementById('adminUser'), hasOk: !!document.getElementById('adminOk') }); })()`);
    log('dialog after requireAdmin: ' + JSON.stringify(dlg));
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='3033414540'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const s = await evj(`(function(){ var d=document.getElementById('adminDlg'); var e=document.getElementById('adminErr'); return JSON.stringify({ level: admin.level, dlgOpen: d ? !!d.open : false, err: e ? e.textContent : '', ran: !!window.__loginRan, tries: admin.tries||0, lockedOut: admin.isLockedOut() }); })()`);
      log('poll ' + i + ': ' + JSON.stringify(s));
      if (s.level === 'op') break;
    }
  }
  // Direct API-path call (no dialog): verifyOperatorByUsername.
  const direct = await evj(`(async function(){ try { const r = await admin.verifyOperatorByUsername('3033414540','1234'); return JSON.stringify({ok:r.ok, reason:r.reason||'', level: admin.level, name:r.name||''}); } catch(e){ return JSON.stringify({threw:String(e)}); } })()`);
  log('direct verifyOperatorByUsername: ' + JSON.stringify(direct));
  log('DONE');
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-sw', nodeIntegration: false, contextIsolation: true } });
  try { await win.loadURL(HTML); await sleep(1200); await run(); } catch (e) { log('ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('DIAG uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 120000);
