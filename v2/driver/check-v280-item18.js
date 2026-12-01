// check-v280-item18.js — v2.84 drivercheck (PENDING-ITEMS item 18, marker v2.80-ITEM18):
// live two-session concurrency probe — an operator retires a server
// («خارج از سرویس» row action) while a supervisor watches the servers KPI;
// the supervisor must see the retired count rise within ~5s (one 5s pull)
// without re-login, then see it fall back after the operator restores it.
//
// Why this harness shape (lessons from the two failed attempts in the v2.74 audit):
//  (1) The retire row action calls native confirm() (template-v2.html, the
//      sact=retire handler). In a hidden Electron window that modal blocks
//      the renderer, so executeJavaScript never returns — the first probe
//      hung on the retire click. Fix: stub window.confirm in the OPERATOR
//      window only, just before the click (dialog-free path — the click
//      handler, state change, save and sync still run for real), plus a
//      webContents 'dialog' auto-accept handler as a safety net, plus a
//      timeout race on EVERY executeJavaScript so a hang can never stall
//      the driver silently again.
//  (2) The second attempt's operator login came back level=none — the
//      server allows at most 10 password verifications per minute per IP
//      (v2 CC6.8) and the client keeps a 60s lockout after 5 wrong tries
//      (kb-admin-lock-v3, survives reload in a persistent partition).
//      Fix: fresh unique partitions per run (no stale lockout), paceAuth
//      (<=8 auth attempts/min, same as check-v240), and retry-on-lockout
//      with a wait-out instead of a single shot.
// The probe restores the server at the end so the seeded state stays clean.
// Usage: bash v2/driver/run-one.sh v280-item18 check-v280-item18.js profile-v280-item18
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v280-item18');
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const RUN_TAG = 'v280-18-' + Date.now().toString(36);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const started = Date.now();
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
// executeJavaScript with a hard timeout race — a renderer blocked on a
// native modal (or anything else) can no longer hang the driver.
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
// The server allows at most 10 password verifications per minute per IP
// (v2 CC6.8); the battery paces logins well under that (check-v240).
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
// loginAs: check-v240 pattern + retry-on-lockout (up to 2 retries, waiting
// out the client lockout first). Returns {ok, level, roleId, token, err}.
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
  const st = await evj(win, `(function(){ var s=(typeof servers!=='undefined'?servers:[]).find(function(x){return x.id===${J(id)}}); return JSON.stringify({found: !!s, retired: !!(s&&s.retired)}); })()`);
  return st;
}

let winSup, winOp;
async function main() {
  console.log('=== v280-item18 driver start ' + new Date().toISOString() + ' ===');
  // Watchdog: the driver must never hang the cycle — quit no matter what.
  setTimeout(() => { console.log('WATCHDOG: forcing quit after 300s'); try { app.quit(); } catch (e) { process.exit(1); } }, 300000);
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);

  const mkWin = (tag) => {
    const w = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:' + RUN_TAG + '-' + tag, nodeIntegration: false, contextIsolation: true } });
    w.__errs = [];
    w.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { w.__errs.push(msg); } });
    // Safety net for the native-confirm path: auto-accept any dialog that
    // still appears (the primary fix is the window.confirm stub below).
    w.webContents.on('dialog', (event, type) => {
      try { console.log('DIALOG auto-accept (' + tag + '): ' + type); event.preventDefault(); } catch (e) { console.log('DIALOG handler error (' + tag + '): ' + String(e)); }
    });
    return w;
  };
  winSup = mkWin('sup');
  winOp = mkWin('op');
  await winSup.loadURL(HTML);
  await winOp.loadURL(HTML);
  await sleep(2500);

  await ev(winSup, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await ev(winOp, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const loginShown = await waitFor(async () => {
    const s = await ev(winSup, `(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V280-18-0 login page shows after connect', loginShown, 'loginView display');

  // ---- the two sessions (paced: the server caps password verifications) ----
  const sup = await loginAs(winSup, 'supervisor', '1234', 'sup');
  check('V280-18-1 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  const op = await loginAs(winOp, '1149495006', '1234', 'op');
  check('V280-18-2 operator login works (paced, fresh partition)', op.ok && op.level === 'op' && !!op.token, JSON.stringify({ ok: op.ok, level: op.level, err: op.err || '' }));
  if (!sup.ok || !op.ok) { console.log('RESULT v280-item18 checks=' + checks + ' failures=' + fails); app.quit(); return; }

  await ev(winSup, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winOp, `(function(){ showView('servers'); return 'ok'; })()`);
  const viewsOk = await waitFor(async () => {
    const a = await retiredKpi(winSup);
    const b = await retiredKpi(winOp);
    return a.viewOn && b.viewOn && a.n !== null && b.n !== null;
  }, 30000, 'servers view + KPI on both');
  const before = await retiredKpi(winSup);
  check('V280-18-3 both sessions on servers view, retired KPI readable', viewsOk && before.n !== null, JSON.stringify(before));
  const beforeN = faNum(before.n);
  console.log('sup retired KPI before: ' + beforeN);

  // ---- operator retires the first non-retired server (dialog-free path) ----
  // The retire action calls native confirm(), which blocks the renderer in
  // a hidden window — stub it in the OPERATOR window only, just before the
  // real row-action click. The handler, state change, save and sync run
  // for real; only the native modal click is bypassed.
  await ev(winOp, `(function(){ window.confirm = function(){ return true; }; return 'ok'; })()`);
  const act = await evj(winOp, `(function(){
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
  if (act.ok) {
    await sleep(1500);
    opRetired = await serverRetired(winOp, act.id);
  }
  check('V280-18-4 operator retire succeeds (server retired operator-side)', !!(act.ok && opRetired.found && opRetired.retired), JSON.stringify({ act: act, opRetired: opRetired }));

  // ---- supervisor must see it within ~5s (one 5s pull), no re-login ----
  let seenMs = null;
  if (act.ok && opRetired.retired) {
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      const k = await retiredKpi(winSup);
      if (faNum(k.n) === beforeN + 1) { seenMs = Date.now() - t0; break; }
    }
    console.log('sup saw retire in ' + seenMs + 'ms (before=' + beforeN + ')');
  }
  check('V280-18-5 supervisor sees retire within 10s without re-login', seenMs !== null && seenMs <= 10000, 'seenMs=' + seenMs + ' (bar ~5s, one 5s pull)');

  // ---- restore: operator returns the server to service ----
  let restored = false, seenBackMs = null;
  if (act.ok && opRetired.retired) {
    await ev(winOp, `(function(){ window.confirm = function(){ return true; }; return 'ok'; })()`);
    const back = await evj(winOp, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${act.id}"]'); if (!b) return JSON.stringify({ok:false, reason:'no restore button'}); if (b.textContent.indexOf('بازگرداندن')<0) return JSON.stringify({ok:false, reason:'button is not restore: '+b.textContent}); b.click(); return JSON.stringify({ok:true}); })()`);
    console.log('op restore action: ' + JSON.stringify(back));
    if (back.ok) {
      await sleep(1500);
      const st = await serverRetired(winOp, act.id);
      restored = !!(st.found && !st.retired);
      const t0 = Date.now();
      for (let i = 0; i < 30; i++) {
        await sleep(1000);
        const k = await retiredKpi(winSup);
        if (faNum(k.n) === beforeN) { seenBackMs = Date.now() - t0; break; }
      }
      console.log('sup saw restore in ' + seenBackMs + 'ms');
    }
  }
  check('V280-18-6 restore succeeds and supervisor KPI returns within 10s', restored && seenBackMs !== null && seenBackMs <= 10000, 'restored=' + restored + ' seenBackMs=' + seenBackMs);

  const errs = (winSup.__errs || []).concat(winOp.__errs || []);
  check('V280-18-7 zero console errors in both sessions', errs.length === 0, errs.slice(0, 3).join(' | '));

  console.log('RESULT v280-item18 checks=' + checks + ' failures=' + fails + ' elapsedMs=' + (Date.now() - started));
  console.log('ITEM18-VERDICT: ' + (fails === 0 ? 'PASS' : 'FAIL') + ' seenMs=' + seenMs + ' seenBackMs=' + seenBackMs);
  app.quit();
}
app.whenReady().then(() => { main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); try { app.quit(); } catch (_) { process.exit(1); } }); });
