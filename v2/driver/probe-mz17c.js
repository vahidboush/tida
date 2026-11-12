// Probe: MZ17b -> MZ17c — does the orgTitle survive a re-login as op?
// Dumps LS / IDB / in-memory users orgTitle at each step.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-mz17c-probe';
const LOG = OUT + '/mz17c-probe.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
}
async function dumpOrgTitle(tag) {
  const d = await evj(`(function(){
    var mem = (users.find(function(x){ return x.id === 'U-P046'; }) || {}).orgTitle || '';
    var lsRaw = localStorage.getItem('kb-users-v3') || '';
    var lsDec = null; try { lsDec = kbCacheRead(lsRaw); } catch (e) {}
    var lsTitle = '';
    try { var a = JSON.parse(lsDec || '[]'); var u = (a || []).find(function(x){ return x.id === 'U-P046'; }); lsTitle = (u || {}).orgTitle || ''; } catch (e) {}
    return JSON.stringify({ mem: mem, ls: lsTitle, lsIsEnv: lsRaw.indexOf('{"v":1') === 0, idbOn: !!window.__v2IdbOn });
  })()`);
  const idb = await evj(`(function(){
    return new Promise(function(res){
      try {
        var rq = indexedDB.open('kb-v2');
        rq.onsuccess = function(){
          var db = rq.result;
          var tx = db.transaction('kv', 'readonly');
          var g = tx.objectStore('kv').get('coll:users');
          g.onsuccess = function(){
            var title = '';
            try { var s = g.result; var plain = (typeof kbCacheRead === 'function') ? kbCacheRead(s) : s; var a = JSON.parse(plain || '[]'); var u = (a || []).find(function(x){ return x.id === 'U-P046'; }); title = (u || {}).orgTitle || ''; } catch (e) { title = 'ERR:' + e; }
            res(JSON.stringify({ idb: title, idbIsEnv: (g.result || '').indexOf('{"v":1') === 0 }));
          };
          g.onerror = function(){ res(JSON.stringify({ idb: 'ERR-get' })); };
        };
        rq.onerror = function(){ res(JSON.stringify({ idb: 'ERR-open' })); };
      } catch (e) { res(JSON.stringify({ idb: 'ERR:' + e })); }
    });
  })()`);
  log(tag + ' mem=' + JSON.stringify(d) + ' idb=' + JSON.stringify(idb));
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  const l1 = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(l1));
  await sleep(1500); // let the IDB flush populate (debounce 800ms)
  await win.loadURL(HTML); // reload AFTER the IDB is populated (suite MZ11b)
  await sleep(2000);
  const l1b = await loginAs('supervisor', '1234', 'sup');
  log('login sup after reload: ' + JSON.stringify(l1b));
  await dumpOrgTitle('before-edit:');
  // MZ17b-style edit via the UI drawer (same as the driver).
  await evj(`(function(){
    editUser('U-P046');
    return new Promise(function(res){ setTimeout(function(){
      var inp = document.getElementById('uOrgTitle');
      if (inp) inp.value = 'مدیر اجرایی';
      document.getElementById('userSaveBtn').click();
      res(JSON.stringify({ saved: (users.find(function(x){ return x.id === 'U-P046'; }) || {}).orgTitle || '' }));
    }, 400); });
  })()`);
  await sleep(900);
  await dumpOrgTitle('after-save+900ms:');
  await sleep(400);
  await dumpOrgTitle('after-save+1300ms:');
  const l2 = await loginAs('وحید اصفهانی', '1234', 'op');
  log('login op: ' + JSON.stringify(l2));
  await dumpOrgTitle('after-op-login:');
  const drawer = await evj(`(function(){
    editUser('U-P046');
    return new Promise(function(res){ setTimeout(function(){
      var inp = document.getElementById('uOrgTitle');
      var out = JSON.stringify({field: !!inp, disabled: inp ? inp.disabled : false, value: inp ? inp.value : ''});
      closeDrawers();
      res(out);
    }, 400); });
  })()`);
  log('drawer as op: ' + JSON.stringify(drawer));
  log('PROBE-DONE');
  await app.quit();
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { fs.appendFileSync(LOG, '[console level=' + level + '] ' + msg + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); app.quit(); }, 120000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  await app.quit();
}
app.whenReady().then(main);
