// probe-v230-suplog2.js — item 7 sequence trace: sample view/level/hash/chips
// every 400ms after a #supervisorLog hash load, through session restore +
// dialog login, then a sidebar click on supervisorLog.
// Run: bash driver/run-one.sh v230-suplog2 probe-v230-suplog2.js profile-v230-suplog2
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v230-suplog2';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v230-suplog2-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let consoleErrors = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function sample(tag) {
  const d = await evj(`(function(){
    var chips = function(id){ var e = document.getElementById(id); return e ? e.querySelectorAll('.chip').length : -1; };
    var list = document.getElementById('slList');
    var supOn = document.getElementById('view-supervisorLog').classList.contains('on');
    var homeOn = document.getElementById('view-home').classList.contains('on');
    return JSON.stringify({ tag: '${tag}', t: Math.round(performance.now()),
      view: (typeof view !== 'undefined' ? view : '?'), level: admin.level, hash: location.hash,
      locked: document.body.classList.contains('v2-locked'),
      supOn: supOn, homeOn: homeOn, changeLogLen: (typeof changeLog !== 'undefined' ? changeLog.length : -1),
      actChips: chips('slActChips'), kindChips: chips('slKindChips'),
      listLen: list ? list.innerHTML.length : -1 });
  })()`);
  console.log('SAMPLE ' + JSON.stringify(d));
  return d;
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl('${SRV}'); return store.init(); })()`);
  await sleep(1500);
  // login as supervisor first (so kb-session-v1 exists for the reload), then lock.
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(3000);
  const st0 = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
  console.log('PRE-LOCK level=' + JSON.stringify(st0));
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  // reload with the hash; sample the boot sequence
  await win.loadURL(HTML + '#supervisorLog');
  for (let i = 0; i < 16; i++) { await sample('boot-' + i); await sleep(400); }
  // dialog login (session restore may already have unlocked; requireAdmin is a no-op then)
  await ev(`(function(){ window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  for (let i = 0; i < 10; i++) { await sample('postlogin-' + i); await sleep(400); }
  // sidebar click on supervisorLog
  await ev(`(function(){ var b=document.querySelector('.sidebar-menu [data-view="supervisorLog"]'); if(b){ b.click(); return 'clicked'; } return 'nobtn'; })()`);
  await sleep(1200);
  await sample('after-sidebar-click');
  console.log('RESULT v230-suplog2 done consoleErrors=' + consoleErrors);
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v230-suplog2', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { console.log('V230-SUPLOG2 ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V230-SUPLOG2 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
