// check-v299-item18-2sess.js — v2.99 drivercheck (PENDING-ITEMS item 18, marker v2.99-ITEM18-2SESS):
// live TWO-PROCESS concurrency probe — two INDEPENDENT Electron processes
// (supervisor + operator, separate userData dirs, separate partitions)
// against the live rig server. The operator retires a server while the
// supervisor watches the servers KPI; the supervisor must see the retired
// count rise within ~5s (one 5s pull) without re-login, then see it fall
// back after the operator restores it.
//
// This closes the last open half of item 18: v2.80 proved the flow with
// two windows in ONE Electron process; this probe proves it with two fully
// independent processes (the real-world shape: two users, two machines).
// Coordination between the peers happens through JSON files in SHARED dir.
// Run via: node v2/driver/run-v299-item18-2sess.js  (coordinator spawns
// two `electron check-v299-item18-2sess.js <sup|op>` processes).
// Usage (direct, for debugging): ELECTRON peer with env ROLE=sup|op,
// SHARED=<state dir>, SRV, HTML.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROLE = process.argv[2] || process.env.ROLE || 'sup';
const SHARED = process.env.SHARED || path.join(__dirname, 'v299-item18-2sess-state');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v299-item18-' + ROLE);
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHARED, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const RUN_TAG = 'v299-18-' + Date.now().toString(36);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function writeJson(name, obj) { try { fs.writeFileSync(path.join(SHARED, name), JSON.stringify(obj)); } catch (e) { console.log('writeJson ' + name + ' ERR ' + String(e)); } }
function readJson(name) { try { return JSON.parse(fs.readFileSync(path.join(SHARED, name), 'utf8')); } catch (e) { return null; } }
async function waitForFile(name, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = readJson(name); if (v) return v; await sleep(500); }
  console.log('TIMEOUT waiting for file ' + (label || name));
  return null;
}
const started = Date.now();
function ev(win, expr, timeoutMs) {
  const p = win.webContents.executeJavaScript(expr).then(
    (r) => (r === undefined || r === null) ? '' : String(r),
    (e) => 'ERR:' + String((e && e.message) || e));
  const t = new Promise((res) => setTimeout(() => res('ERR:ev-timeout-' + (timeoutMs || 15000) + 'ms'), timeoutMs || 15000));
  return Promise.race([p, t]);
}
async function evj(win, expr, timeoutMs) {
  try { return JSON.parse((await ev(win, expr, timeoutMs)) || '{}'); }
  catch (e) { return { __err: String(e) }; }
}
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label, stepMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(stepMs || 500);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await paceAuth();
    await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 30000, 'loginAs ' + user + ' attempt ' + attempt);
    if (ok) {
      let st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
      if (!st.token) {
        const gotTok = await waitFor(async () => {
          const s2 = await evj(win, `(function(){ return JSON.stringify({token: admin.token||''}); })()`);
          return !!s2.token;
        }, 8000, 'loginAs token ' + user);
        if (gotTok) st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
      }
      if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
      return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name };
    }
    const diag = await evj(win, `(function(){ var e=document.getElementById('adminErr'); var locked=false, left=0; try { locked=admin.isLockedOut(); left=admin.lockoutLeftSec(); } catch(_){} return JSON.stringify({err: e ? e.textContent : '', locked: locked, left: left, level: admin.level}); })()`);
    console.log('loginAs ' + user + ' attempt ' + attempt + ' failed: ' + JSON.stringify(diag));
    if (diag.locked && attempt < 3) {
      const waitMs = ((diag.left || 60) + 2) * 1000;
      console.log('loginAs ' + user + ': locked out, waiting ' + Math.round(waitMs / 1000) + 's before retry');
      await sleep(waitMs);
      continue;
    }
    return { ok: false, level: diag.level || '', roleId: '', token: '', err: diag.err || 'login-timeout' };
  }
  return { ok: false, level: '', roleId: '', token: '', err: 'login-retries-exhausted' };
}
const faNum = (s) => parseInt(String(s == null ? '۰' : s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)), 10) || 0;
async function retiredKpi(win) {
  return evj(win, `(function(){ var els=[].slice.call(document.querySelectorAll('#serverKpis [data-kpi="status:retired"] .k-n')); var on=!!document.getElementById('view-servers') && document.getElementById('view-servers').classList.contains('on'); return JSON.stringify({ n: els.length ? els[0].textContent.trim() : null, viewOn: on }); })()`);
}
async function serverRetired(win, id) {
  return evj(win, `(function(){ var s=(typeof servers!=='undefined'?servers:[]).find(function(x){return x.id===${J(id)}}); return JSON.stringify({found: !!s, retired: !!(s&&s.retired)}); })()`);
}

let win;
async function main() {
  console.log('=== v299-item18-2sess peer ' + ROLE + ' start ' + new Date().toISOString() + ' ===');
  setTimeout(() => { console.log('WATCHDOG peer ' + ROLE + ': forcing quit after 300s'); try { app.quit(); } catch (e) { process.exit(1); } }, 300000);
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);

  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:' + RUN_TAG + '-' + ROLE, nodeIntegration: false, contextIsolation: true } });
  win.__errs = [];
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { win.__errs.push(msg); } });
  win.webContents.on('dialog', (event, type) => {
    try { console.log('DIALOG auto-accept (' + ROLE + '): ' + type); event.preventDefault(); } catch (e) { console.log('DIALOG handler error (' + ROLE + '): ' + String(e)); }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const loginShown = await waitFor(async () => {
    const s = await ev(win, `(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page ' + ROLE);
  if (!loginShown) { writeJson(ROLE + '-done.json', { role: ROLE, ok: false, reason: 'login-page-never-shown', errs: win.__errs }); app.quit(); return; }

  const done = { role: ROLE, ok: false, errs: win.__errs, elapsedMs: 0 };
  const finish = () => { done.elapsedMs = Date.now() - started; done.errs = win.__errs; writeJson(ROLE + '-done.json', done); app.quit(); };

  if (ROLE === 'sup') {
    const sup = await loginAs(win, 'supervisor', '1234', 'sup');
    done.loginOk = !!(sup.ok && sup.level === 'sup' && sup.token);
    console.log('sup login: ' + JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
    if (!done.loginOk) { done.reason = 'sup-login-failed'; finish(); return; }
    await ev(win, `(function(){ showView('servers'); return 'ok'; })()`);
    const viewsOk = await waitFor(async () => {
      const a = await retiredKpi(win);
      return a.viewOn && a.n !== null;
    }, 30000, 'sup servers view + KPI');
    const before = await retiredKpi(win);
    done.viewOk = !!(viewsOk && before.n !== null);
    done.beforeN = faNum(before.n);
    console.log('sup retired KPI before: ' + done.beforeN + ' viewOk=' + done.viewOk);
    writeJson('sup-ready.json', { beforeN: done.beforeN, viewOk: done.viewOk, t: Date.now() });
    if (!done.viewOk) { done.reason = 'sup-view-kpi-unreadable'; finish(); return; }
    // Wait for the operator to retire, then watch the KPI rise.
    const retired = await waitForFile('op-retired.json', 120000, 'op-retired');
    if (!retired) { done.reason = 'op-never-retired'; finish(); return; }
    done.retiredId = retired.id;
    let seenMs = null;
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      const k = await retiredKpi(win);
      if (faNum(k.n) === done.beforeN + 1) { seenMs = Date.now() - t0; break; }
    }
    done.seenMs = seenMs;
    console.log('sup saw retire in ' + seenMs + 'ms (before=' + done.beforeN + ')');
    writeJson('sup-seen.json', { seenMs: seenMs, t: Date.now() });
    if (seenMs === null) { done.reason = 'sup-never-saw-retire'; finish(); return; }
    // Wait for the operator to restore, then watch the KPI fall back.
    const restored = await waitForFile('op-restored.json', 120000, 'op-restored');
    if (!restored) { done.reason = 'op-never-restored'; finish(); return; }
    let seenBackMs = null;
    const t1 = Date.now();
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      const k = await retiredKpi(win);
      if (faNum(k.n) === done.beforeN) { seenBackMs = Date.now() - t1; break; }
    }
    done.seenBackMs = seenBackMs;
    done.restored = !!restored.ok;
    console.log('sup saw restore in ' + seenBackMs + 'ms');
    done.ok = done.loginOk && done.viewOk && seenMs !== null && seenMs <= 10000 && done.restored && seenBackMs !== null && seenBackMs <= 10000;
    finish();
    return;
  }

  // ---- operator peer ----
  const op = await loginAs(win, '1149495006', '1234', 'op');
  done.loginOk = !!(op.ok && op.level === 'op' && op.token);
  console.log('op login: ' + JSON.stringify({ ok: op.ok, level: op.level, err: op.err || '' }));
  if (!done.loginOk) { done.reason = 'op-login-failed'; finish(); return; }
  await ev(win, `(function(){ showView('servers'); return 'ok'; })()`);
  const viewsOk = await waitFor(async () => {
    const a = await retiredKpi(win);
    return a.viewOn && a.n !== null;
  }, 30000, 'op servers view + KPI');
  done.viewOk = !!viewsOk;
  writeJson('op-ready.json', { viewOk: done.viewOk, t: Date.now() });
  if (!done.viewOk) { done.reason = 'op-view-kpi-unreadable'; finish(); return; }
  // Wait until the supervisor is watching, then retire.
  const supReady = await waitForFile('sup-ready.json', 120000, 'sup-ready');
  if (!supReady) { done.reason = 'sup-never-ready'; finish(); return; }
  await ev(win, `(function(){ window.confirm = function(){ return true; }; return 'ok'; })()`);
  const act = await evj(win, `(function(){
    var btns=[].slice.call(document.querySelectorAll('button[data-sact="retire"]'));
    var target=null;
    for (var i=0;i<btns.length;i++){ if (btns[i].textContent.indexOf('خارج از سرویس')>=0 && btns[i].textContent.indexOf('بازگرداندن')<0){ target=btns[i]; break; } }
    if (!target) return JSON.stringify({ ok:false, reason:'no retire button (permission or all retired)', n: btns.length });
    var row=target.closest('tr'); var nm=row?row.textContent.slice(0,60):'';
    var id=target.getAttribute('data-id'); target.click();
    return JSON.stringify({ ok:true, id: id, name: nm });
  })()`);
  console.log('op retire action: ' + JSON.stringify(act));
  let opRetired = { found: false, retired: false };
  if (act.ok) { await sleep(1500); opRetired = await serverRetired(win, act.id); }
  done.retireOk = !!(act.ok && opRetired.found && opRetired.retired);
  done.retiredId = act.id || null;
  writeJson('op-retired.json', { ok: done.retireOk, id: act.id || null, name: act.name || '', t: Date.now() });
  if (!done.retireOk) { done.reason = 'op-retire-failed'; finish(); return; }
  // Wait until the supervisor has SEEN the retire, then restore.
  const seen = await waitForFile('sup-seen.json', 120000, 'sup-seen');
  if (!seen || seen.seenMs === null) { done.reason = 'sup-never-saw-retire'; finish(); return; }
  await ev(win, `(function(){ window.confirm = function(){ return true; }; return 'ok'; })()`);
  const back = await evj(win, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${act.id}"]'); if (!b) return JSON.stringify({ok:false, reason:'no restore button'}); if (b.textContent.indexOf('بازگرداندن')<0) return JSON.stringify({ok:false, reason:'button is not restore: '+b.textContent}); b.click(); return JSON.stringify({ok:true}); })()`);
  console.log('op restore action: ' + JSON.stringify(back));
  let restored = false;
  if (back.ok) { await sleep(1500); const st = await serverRetired(win, act.id); restored = !!(st.found && !st.retired); }
  done.restoreOk = restored;
  writeJson('op-restored.json', { ok: restored, t: Date.now() });
  done.ok = done.loginOk && done.viewOk && done.retireOk && done.restoreOk;
  finish();
}
app.whenReady().then(() => { main().catch((e) => { console.log('DRIVER-ERROR peer ' + ROLE + ' ' + (e && e.stack || e)); try { writeJson(ROLE + '-done.json', { role: ROLE, ok: false, reason: 'driver-error', err: String(e && e.stack || e) }); } catch (_) {} try { app.quit(); } catch (_) { process.exit(1); } }); });
