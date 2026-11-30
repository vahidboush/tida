// diag-v274-login-latency.js — TEMP-DIAG (Electron): PENDING-ITEMS item 17
// live probe — how long does the login dialog stay open after a successful
// supervisor login? Item 17 says the dialog stays on «در حال ورود…» while
// derive + unlock-cache + store.init() run; the item's driver bar is:
// dialog closed < ~500ms after submit, data completing after init.
// Assumes the SEEDED test server on 3323 (sup 1234, roster 14) — run after
// the battery, before the always-on handover re-seed.
// Usage: electron diag-v274-login-latency.js --no-sandbox  (via run probe)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v274-login-latency.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
async function run() {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v274-latency', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(3000);
  await ev(win, `(async function(){ store.setServerUrl('${SRV}'); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(1000);
  const t0 = Date.now();
  await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; window.__t0=performance.now(); document.getElementById('adminOk').click(); return 'ok'; })()`);
  let closedMs = null, levelMs = null, ranMs = null;
  for (let i = 0; i < 300; i++) {
    await sleep(100);
    const st = await evj(win, `(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({ dlgOpen: d ? !!d.open : null, level: admin.level, ran: !!window.__loginRan }); })()`);
    const now = Date.now() - t0;
    if (closedMs === null && st.dlgOpen === false) closedMs = now;
    if (levelMs === null && st.level === 'sup') levelMs = now;
    if (ranMs === null && st.ran) ranMs = now;
    if (closedMs !== null && levelMs !== null && ranMs !== null) break;
  }
  log('RESULT login-latency: dialogClosedMs=' + closedMs + ' levelSupMs=' + levelMs + ' loginRanMs=' + ranMs);
  log('VERDICT item-17 dialog<500ms: ' + (closedMs !== null && closedMs <= 500 ? 'PASS' : 'FAIL (dialog stays open while derive/unlock/init run — redesign is a feature-cycle job, not an audit fix)'));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
