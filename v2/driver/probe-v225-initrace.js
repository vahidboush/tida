// probe-v225-initrace.js — deterministic reproduction of the v2.25 init race.
// Run AFTER any battery finishes (run-probe-v225.sh kills the 3323 server):
//   ./run-probe-v225.sh probe-v225-initrace.js
//
// Mechanism (verified from template-v2.html): store.init() issues
// GET /api/state (line ~4289) and, on a non-empty server, applies the
// snapshot wholesale via _applyState (line ~4307), which replaces every
// local collection with the server copy (line 4154). There is no guard for
// local mutations made while the GET was in flight. A delivery saved
// between the GET being issued and _applyState landing is clobbered
// locally (it comes back on the next 5s pull — exactly the battery-5
// regression pattern: R1 30 instead of 31, R6b, R8 backup sees 32 not 33,
// and R0b ran:false when the BUG7 background chain is slow).
//
// The probe makes the interleaving deterministic:
//  * connect first (setServerUrl + await store.init()), then log in as sup
//    and wait for the background chain to fully settle;
//  * wrap store._fetch: hold ONE GET /api/state for 2000ms, and drop
//    (never resolve) GET /api/records pulls until the verdict is read,
//    so no pull can heal the clobber before the decisive read;
//  * fire store.init() WITHOUT await, save a delivery from the UI
//    immediately (exact R1 steps), read deliveries.length before the held
//    GET lands, then after it lands.
// Pre-fix expectation: RACE-REPRODUCED (after === baseline, the save is
// gone locally). Post-fix: NOT-REPRODUCED (after === baseline + 1).
// A final read after releasing the pull hold must be baseline + 1 either
// way — the record reached the server and the next pull heals it.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/probe-v225-initrace.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(150); }
  log('waitFor timed out: ' + label);
  return false;
}
function mkWin(partition) {
  return new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
// Same dialog steps as check-regression.js loginAs, but polls for the
// BUG7 background chain (window.__loginRan) instead of a single 800ms read.
async function loginAs(win, user, pw, level) {
  await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  const fill = await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  log('login fill: ' + fill);
  const ok = await waitFor(async () => {
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan, err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);
  log('login settled ok=' + ok + ' ' + JSON.stringify(st));
  return st;
}
async function run() {
  const win = mkWin('persist:probe-v225-initrace');
  await win.loadURL(HTML); await sleep(1200);
  await ev(win, `(function(){ window.confirm = () => true; window.alert = function(m){ window.__lastAlert = m; }; return 'ok'; })()`);
  await sleep(600);
  // v2.13-SERVER-FIRST: connect before login (same as check-regression.js
  // R0a) — requireAdmin awaits syncWithServer, and the dialog never opens
  // against an offline store.
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(win, `(async function(){ await store.init(); return 'ok'; })()`);
  const online0 = await evj(win, `(function(){ return JSON.stringify({online: store.online, url: store.serverUrl}); })()`);
  log('connected: ' + JSON.stringify(online0));
  if (!online0.online) { log('VERDICT: PROBE-ERROR not connected'); app.quit(); return; }
  const st = await loginAs(win, 'supervisor', '1234', 'sup');
  if (st.level !== 'sup' || !st.ran) { log('VERDICT: PROBE-ERROR login failed'); app.quit(); return; }
  const base = await evj(win, `(function(){ return JSON.stringify({n: (deliveries||[]).length, v: store.version}); })()`);
  log('baseline: ' + JSON.stringify(base));
  const expected = base.n + 1;
  // Arm the holds: ONE GET /api/state delayed 2000ms; the 5s pull
  // (GET /api/records?since=N>0) dropped until window.__releasePull.
  // Every POST and the since=0 establish GET are logged with their status
  // so the save path is observable (pre-fix runs showed the POST never
  // landing — the log tells us where it stops).
  await ev(win, `(function(){
    window.__holdStateOnce = true; window.__releasePull = false;
    var orig = store._fetch;
    store._fetch = function(path, opts, timeoutMs) {
      var method = (opts && opts.method) || 'GET';
      var isGet = method === 'GET';
      var res;
      if (isGet && typeof path === 'string' && path.indexOf('/api/state') === 0 && window.__holdStateOnce) {
        window.__holdStateOnce = false;
        res = new Promise(function(r){ setTimeout(function(){ orig.call(store, path, opts, timeoutMs).then(r); }, 2000); });
      } else if (isGet && typeof path === 'string' && path.indexOf('/api/records') === 0 && !window.__releasePull) {
        var m = path.match(/[?&]since=(\d+)/);
        if (m && +m[1] > 0) return new Promise(function(){}); // pull: dropped
        res = orig.call(store, path, opts, timeoutMs);
      } else {
        res = orig.call(store, path, opts, timeoutMs);
      }
      if (method !== 'GET' || (typeof path === 'string' && path.indexOf('since=0') !== -1)) {
        res.then(function(r){ window.__fetchLog = (window.__fetchLog || []); window.__fetchLog.push(method + ' ' + path + ' -> ' + r.status); }).catch(function(e){ window.__fetchLog = (window.__fetchLog || []); window.__fetchLog.push(method + ' ' + path + ' ERR ' + e); });
      }
      return res;
    };
    return 'armed';
  })()`);
  log('holds armed');
  // Fire init() WITHOUT await — the GET goes out, its response is held.
  await ev(win, `(function(){ store.init(); return 'init-fired'; })()`);
  await sleep(150);
  // Save a delivery from the UI immediately (exact R1 steps).
  const save = await ev(win, `(function(){
    resetDelivForm(); openDrawer('delivDrawer');
    var sel = document.getElementById('dCustodian');
    sel.value = users[0].id; sel.dispatchEvent(new Event('change'));
    var rows = [...document.querySelectorAll('#delivItems .drow-dyn')];
    rows[1].querySelector('.ditem').value = 'لپ‌تاپ و شارژر';
    rows[1].querySelector('.dserial').value = 'SN-RG-20261110-001';
    rows[1].querySelector('.dasset').value = 'AST-RG-001';
    rows[1].querySelector('.dcheck').checked = true;
    rows[4].querySelector('.dserial').value = 'SN-RG-20261110-002';
    document.getElementById('delivSaveBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      var rec = deliveries[0];
      res(JSON.stringify({n: deliveries.length, items: rec ? rec.items.length : -1}));
    }, 900); });
  })()`);
  log('save: ' + save);
  const mid = await evj(win, `(function(){ return JSON.stringify({n: (deliveries||[]).length}); })()`);
  log('mid (after save, before held GET lands): ' + JSON.stringify(mid) + ' expected=' + expected);
  await sleep(2500); // held GET lands + _applyState runs
  const after = await evj(win, `(function(){ return JSON.stringify({n: (deliveries||[]).length, v: store.version}); })()`);
  log('after (held GET landed): ' + JSON.stringify(after) + ' expected=' + expected);
  const flog = await ev(win, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`);
  log('fetch log: ' + flog);
  const verdict = (after.n === expected) ? 'NOT-REPRODUCED' : 'RACE-REPRODUCED';
  log('VERDICT: ' + verdict);
  // Release the pull hold: a fresh pull must heal the local state (the
  // record reached the server) — confirms the clobber is local-only.
  await ev(win, `(function(){ window.__releasePull = true; return 'released'; })()`);
  await sleep(7000);
  const fin = await evj(win, `(function(){ return JSON.stringify({n: (deliveries||[]).length}); })()`);
  log('final (after fresh pull): ' + JSON.stringify(fin) + ' expected=' + expected);
  const flog2 = await ev(win, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`);
  log('fetch log (final): ' + flog2);
  log('VERDICT: ' + verdict);
  app.quit();
}
app.whenReady().then(run).catch(e => { log('probe error: ' + e); app.quit(); });
