// probe-v228-20b.js — LEAN probe: roster-add temp-modal + scopes (checks 19-20 only) (items 27/28/29, corporate-ابلاغ warning,
// role-net default + role-op narrow-by-default rules).
// Harness copied from check-v227.js (electron 1914x1020, dark theme, one window).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323).
// - 27a: session survives a page refresh (kb-session-v1 + boot validation);
//   logout and a bogus token both land back on the login page.
// - 27b: a global select rule matches the theme (font/border/radius/colors),
//   in dark AND light themes. The OPEN dropdown list is OS-drawn — not tested.
// - 27c: delivery-settings warning checkboxes wrap inside their box.
// - 28: no bulk control on the delivery page; deliver/return live in the
//   person edit form (checkout opens the delivery drawer prefilled, checkin
//   opens the delivery view filtered by the person).
// - 29: creating a roster account also creates the personnel record (key:
//   national ID, never duplicated); the record starts with an empty unit.
// - role-net: a fresh role-net account defaults to ALL 28 units + all servers
//   (serverScope empty); the supervisor may narrow it and the narrowing sticks
//   across sync / re-render / a role round-trip (only an empty-scopes
//   transition INTO role-net re-applies the default).
// - role-op: the OPPOSITE — a fresh راهبر gets NOTHING by default (scopes []);
//   the supervisor sets its coverage per person; the unit assignment stays
//   editable and is never hardcoded.
// - Corporate-ابلاغ rule: a setting next to the other corporate warnings
//   (default ON); saving an ابلاغ for a شرکتی person asks confirm() first —
//   warn, not a block; a رسمی person gets no warning.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v228probe20b';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v228probe20b-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) {
    const wait = 61000 - (now - authReqTimes[0]);
    if (wait > 0) await sleep(wait);
  }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    /* v2.36-V228FIX: the login dialog opens only after requireAdmin's async
       syncWithServer finishes — on a cold server that can take >600ms, so
       the fixed sleep flaked 'nodlg' on the first login of the run while
       later logins in the same run passed. Poll for the dialog instead. */
    /* v2.36-V228FIX-2: ev سکشن مقدار خام برمی‌گرداند (boolean true)، نه
       رشته — مقایسه با 'true' رشته‌ای همیشه false بود و poll با وجود
       بازبودن دیالوگ تایم‌اوت می‌خورد (باگ خودِ فیکس اول، در اجرای
       تشخیصی با ۲۰ نمونه has=true ثابت شد). */
    const dlgShown = await waitFor(async () => {
      let has = '';
      try { has = await ev(`(function(){ return !!document.getElementById('adminUser'); })()`); } catch (e) { has = 'THROW:' + (e && e.message); }
      return has === true || has === 'true';
    }, 5000, 'login dialog for ' + user + ' (attempt ' + attempt + ')');
    if (!dlgShown) { log('loginAs ' + user + ' dialog never appeared; retrying'); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'nodlg' }; }
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 60000, 'loginAs ' + user + ' (attempt ' + attempt + ')'); /* v2.32: 30s -> 60s — under full-battery load (PBKDF2 + store.init on a tired machine) a login can legitimately take >30s; the v228 section timed out 3/3 on op70/sup74 in the full battery while passing alone */
    let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    // v2.32-LOGIN-TOKEN: the token can lag the level/ran flags under load
    // (PBKDF2 + store.init) — a login that returns an empty token poisons
    // every later API call in the block with 401s (V228-72/73 in the full
    // battery). Poll briefly for the token before accepting the login.
    if (ok && !st.token) {
      const gotTok = await waitFor(async () => {
        const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
        return !!s2.token;
      }, 8000, 'loginAs token ' + user + ' (attempt ' + attempt + ')');
      if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    }
    if (ok && st.token) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (ok && !st.token) { log('loginAs ' + user + ' level ok but token never arrived; retrying'); if (attempt < 3) { await sleep(2000); continue; } return { ok: false, reason: 'token-never-set', level: st.level, roleId: st.roleId, token: st.token }; }
    // v2.31-LOGIN-RETRY: under full-battery load the post-login sync
    // (PBKDF2 + store.init) can outrun the wait — if the level and token
    // are already right, the login itself succeeded; accept it instead
    // of failing the whole downstream block on a slow sync.
    if (st.level === (level || 'op') && st.token) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    // Any other failure (slow sync, dialog race): retry — the old code
    // only retried on lockout, so one slow login poisoned the token for
    // the rest of the block (401s + logged-out crash in run1/run2/run5).
    if (attempt < 3) { await sleep(2000); continue; }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
// Add a roster account through the settings UI (v2.28-ROSTER-LIVE-SEARCH).
// The person must be in the personnel list first (created here if missing);
// the live search is then used to pick them by national ID, and the add
// button creates the entry with username = national ID.
async function addRosterViaUI(nid, fullName) {
  await ev(`(function(){ ensurePersonnelForRoster({username: ${J(nid)}, name: ${J(fullName)}}); return 'ok'; })()`);
  await ev(`(function(){
    var i = document.getElementById('adminNewName');
    if (i) { i.value = ${J(nid)}; i.dispatchEvent(new Event('input', {bubbles: true})); }
    var row = document.querySelector('[data-person-pick]');
    if (row) row.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
    document.getElementById('adminAddBtn').click();
    return 'ok';
  })()`);
  const modal = await waitFor(async () => {
    const m = await ev(`(function(){ return !!document.getElementById('v2TempModal'); })()`);
    return m === true;
  }, 30000, 'temp password dialog for ' + nid); /* v2.37-V228FIX: 15s -> 30s — requireAdmin's syncWithServer can exceed 15s on a tired machine; the modal arrives late, the account is already created */
  if (!modal) return { ok: false, reason: 'no-temp-dialog' };
  await ev(`(function(){ document.getElementById('v2TempHide').click(); return 'ok'; })()`);
  await sleep(600);
  const entry = await evj(`(function(){ var e = (admin.roster || []).find(function(r){ return r.username === ${J(nid)}; }); return JSON.stringify(e ? { id: e.id, username: e.username, roleId: e.roleId, scopes: e.scopes || [] } : null); })()`);
  return { ok: !!entry, entry };
}
async function openRow(id) {
  await ev(`(function(){ pickRosterEntry(${J(id)}); return 'ok'; })()`);
  await sleep(700);
}
async function saveRow(id) {
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var b = document.querySelector('[data-roster-save="${id}"]'); if (b) b.click(); return 'ok'; })()`);
  const saved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster save toast for ' + id);
  await sleep(800);
  return saved;
}
async function clientEntry(id) {
  return await evj(`(function(){ var e = (admin.roster || []).find(function(r){ return r.id === ${J(id)}; }); return JSON.stringify(e ? { id: e.id, username: e.username, roleId: e.roleId, scopes: e.scopes || [], serverScope: e.serverScope } : null); })()`);
}
// Create a user through the real user form; returns {promptShown, id} — the
// v2.18 ablagh prompt appears after a NEW user is saved.
async function createUserViaUI(nid, first, last, empType) {
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nid)};
    document.getElementById('uFirstName').value = ${J(first)};
    document.getElementById('uLastName').value = ${J(last)};
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; /* v2.28-REQUIRED-FIELDS: the post (نقش سازمانی) is required for new users */
    document.getElementById('uEmploymentType').value = ${J(empType)};
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for ' + nid);
  const rec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', emp: u ? employmentTypeEffective(u) : '' }); })()`);
  return { promptShown, id: rec.id, emp: rec.emp };
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('PROBE-20 login=' + JSON.stringify(sup));
  if (!sup.ok) { console.log('PROBE-20 DONE login-failed'); await app.quit(); return; }
  const supTok = sup.token || '';
  await openSettings('admins');
  await ev(`(function(){ ensurePersonnelForRoster({username: '0099887701', name: 'تست الف'}); return 'ok'; })()`);
  const livePick = await evj(`(async function(){
    var i = document.getElementById('adminNewName');
    var out = {};
    i.value = '7701'; i.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    var box = document.getElementById('adminNewNameResults');
    out.byNid = box ? box.textContent : '';
    i.value = 'الف'; i.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.byLast = box ? box.textContent : '';
    var row = document.querySelector('[data-person-pick]');
    if (row) row.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
    var btn = document.getElementById('adminAddBtn');
    out.filled = i.value; out.sel = window.__adminNewPerson || null; out.enabled = btn ? !btn.disabled : false;
    return JSON.stringify(out);
  })()`);
  console.log('PROBE-20 livePick=' + JSON.stringify(livePick));
  await ev(`(function(){
    window.__plog = [];
    function plog(m){ window.__plog.push(Date.now() + ' ' + m); }
    window.addEventListener('error', function(e){ plog('PAGE-ERROR ' + e.message); });
    window.addEventListener('unhandledrejection', function(e){ plog('UNHANDLED-REJ ' + (e.reason && e.reason.message ? e.reason.message : e.reason)); });
    var _show = window.v2ShowTempOnce;
    window.v2ShowTempOnce = function(t, pw, note){ plog('v2ShowTempOnce CALLED title=' + t); try { return _show(t, pw, note); } catch(e){ plog('v2ShowTempOnce THROW ' + e.message); throw e; } };
    var _aafp = addAdminFromPersonnel;
    addAdminFromPersonnel = async function(u){ plog('aafp ENTER'); try { var r = await _aafp(u); plog('aafp EXIT ok=' + r.ok + ' pushed=' + r.pushed + ' scopes=' + JSON.stringify(r.entry && r.entry.scopes)); return r; } catch(e){ plog('aafp THROW ' + e.message + ' | ' + (e.stack||'').split(String.fromCharCode(10))[1]); throw e; } };
    var _sl = admin.saveLocal.bind(admin);
    admin.saveLocal = function(){ try { _sl(); plog('saveLocal ok'); } catch(e){ plog('saveLocal THROW ' + e.message); throw e; } };
    var _ss = store.save.bind(store);
    store.save = function(){ try { _ss(); } catch(e){ plog('store.save THROW ' + e.message); throw e; } };
    var _ras = refreshAdminSettings;
    refreshAdminSettings = function(){ try { _ras(); plog('refreshAdminSettings ok'); } catch(e){ plog('refreshAdminSettings THROW ' + e.message); throw e; } };
    return 'ok';
  })()`);
  await ev(`(function(){ document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  for (let s = 0; s < 40; s++) {
    await sleep(1000);
    let snap = null;
    try {
      snap = await evj(`(function(){
        var e = (admin.roster || []).find(function(r){ return r.username === '0099887701'; });
        var dlg = document.getElementById('v2TempModal');
        var openDlgs = Array.from(document.querySelectorAll('dialog[open]')).map(function(d){ return d.id; });
        return JSON.stringify({ modal: !!dlg, openDlgs: openDlgs, entry: e ? { id: e.id, scopes: e.scopes || [] } : null, rv: admin.rosterVersion, log: window.__plog || [] });
      })()`);
    } catch (e) { console.log('PROBE-20 t+' + s + 's evj-throw ' + (e && e.message)); continue; }
    console.log('PROBE-20 t+' + s + 's modal=' + snap.modal + ' openDlgs=' + JSON.stringify(snap.openDlgs) + ' entry=' + JSON.stringify(snap.entry) + ' rv=' + snap.rv);
    if (snap.log && snap.log.length) { snap.log.forEach(function(l){ console.log('PROBE-20 LOG ' + l); }); await ev(`(function(){ window.__plog = []; return 'ok'; })()`); }
    if (snap.modal) break;
  }
  const srv = await api('/api/admin/roster', supTok);
  const srvEntry = (srv.body && srv.body.roster || []).find(function(r){ return r.username === '0099887701'; });
  console.log('PROBE-20 serverEntry=' + JSON.stringify(srvEntry ? { id: srvEntry.id, scopes: srvEntry.scopes, roleId: srvEntry.roleId } : null));
  console.log('PROBE-20 DONE');
  await app.quit();
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v228probe20b', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  let loaded = false;
  for (let a = 1; a <= 3 && !loaded; a++) {
    try {
      const okLoad = await Promise.race([win.loadURL(HTML).then(() => true), sleep(20000).then(() => false)]);
      if (okLoad) { loaded = true; console.log('PROBE-20 loadURL attempt ' + a + ' ok'); }
      else console.log('PROBE-20 loadURL attempt ' + a + ' timed out (20s)');
    } catch (e) { console.log('PROBE-20 loadURL attempt ' + a + ' failed: ' + (e && e.message)); await sleep(2000); }
  }
  if (!loaded) { console.log('PROBE-20 DONE load-failed'); try { app.quit(); } catch (e) {} return; }
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { console.log('PROBE-20 ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE-20 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
