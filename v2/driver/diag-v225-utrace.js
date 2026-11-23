// diag-v225-utrace.js — TEMP-DIAG: wrap migrateSeedCustodians,
// mergeDuplicateNationalIds, v2ApplyIdbData, store.init and the store
// _applyState path to find which call creates the 30 duplicate users
// (U-P032..61) in window A. Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-utrace.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
async function run() {
  const winA = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225r11-sw1', nodeIntegration: false, contextIsolation: true } });
  const winB = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225r11-sup', nodeIntegration: false, contextIsolation: true } });
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  // Instrument A BEFORE any init/login.
  await ev(winA, `(function(){
    window.__utrace = [];
    window.__ufp = function(tag){
      var ids = users.map(function(u){ return u.id; });
      var um = ids.filter(function(id){ return id.indexOf('Umwhp') === 0; }).length;
      var dups = 0; var seen = {};
      ids.forEach(function(id){ if (seen[id]) dups++; seen[id] = 1; });
      window.__utrace.push(JSON.stringify({tag: tag, n: ids.length, um: um, dups: dups, ver: store.version, mode: store.mode}));
    };
    window.__ufp('boot');
    var wrap = function(name, fn){
      return function(){ var r = fn.apply(this, arguments); window.__ufp(name); return r; };
    };
    var wrapA = function(name, fn){
      return async function(){ var r = await fn.apply(this, arguments); window.__ufp(name); return r; };
    };
    if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians = wrap('migrateSeedCustodians', migrateSeedCustodians);
    if (typeof mergeDuplicateNationalIds === 'function') mergeDuplicateNationalIds = wrap('mergeDuplicateNationalIds', mergeDuplicateNationalIds);
    if (typeof v2ApplyIdbData === 'function') v2ApplyIdbData = wrapA('v2ApplyIdbData', v2ApplyIdbData);
    if (store && store.reloadLocal) { var _rl = store.reloadLocal.bind(store); store.reloadLocal = function(){ var r = _rl(); window.__ufp('reloadLocal'); return r; }; }
    if (store && store.init) { var _init = store.init.bind(store); store.init = async function(){ var r = await _init(); window.__ufp('init-done'); return r; }; }
    return 'instrumented';
  })()`);
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // B sup login.
  await ev(winB, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(winB, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(winB, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 20000, 'B sup login');
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  // A init + login (instrumented).
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(2000);
  await ev(winA, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'op'); return 'ok'; })()`);
  await sleep(600);
  await ev(winA, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='3033414540'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(winA, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'op' && st.ran === true;
  }, 20000, 'A sw login');
  await sleep(3000);
  const trace = await ev(winA, `(function(){ return JSON.stringify(window.__utrace || []); })()`);
  log('UTRACE: ' + JSON.stringify(trace));
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
