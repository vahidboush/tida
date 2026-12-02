// check-v302-item12.js — v3.02 drivercheck (PENDING-ITEMS item 12, marker v3.02-ITEM12):
// live TWO-PROCESS probe of the whole-state 409 conflict bar — two
// INDEPENDENT Electron processes (supervisor + operator, separate userData
// dirs, separate partitions) against the live rig server.
//
// Item 12 (user report, 24 Aban): after editing a server, the yellow
// #conflictBar («ویرایش شما نگه داشته شد») appeared — a whole-state save
// 409'd on a stale baseVersion. Root cause, verified from code: the 5s
// pull (v2StartRecPull) returned early when no records arrived WITHOUT
// advancing store.version from d.version, so a version bump that sent
// this client no record left the client stale and its next whole-state
// save 409'd. Root fix in code since v2.25 (marker v2.25-BUG6): the pull
// advances store.version even when recs is empty. This probe proves it
// LIVE, plus the designed 409 path itself:
//
//   Phase 1 — SUP bumps the server version with a HISTORY-ONLY change
//   (a changeLog entry: history is append-only metadata, not a record
//   collection, so the whole-state POST changes ZERO records):
//   OP's next 5s pull must advance store.version with ZERO records
//   delivered (the v2.25-BUG6 fix) and no conflict bar.
//   Phase 2 — OP then makes its own meta-only edit (stats.pollSec) and
//   saves: with the fresh version the whole-state POST must succeed
//   (no 409, no bar; server shows the new value).
//   Phase 3 — OP stops its pull (deterministic staleness), edits again,
//   SUP bumps once more (history-only), OP saves: the save MUST 409,
//   the yellow #conflictBar MUST appear, the edit must be stashed
//   (server state applied locally), and «بازگردانی ویرایش من» must
//   re-apply the edit.
//
// Why history-only bumps (found while building this probe): a stats
// change delivers exactly 1 record to a pulling client (the stats
// singleton), so it cannot prove the EMPTY-pull advance; and a fresh
// client's first save always carries a large seed-echo record diff
// (op: ~133 records — local users/deliveries vs the role-filtered
// snapshot), so both peers wait 10s after login for the login-flush
// to settle, and SUP verifies its record diff is empty before bumping.
// Coordination between the peers happens through JSON files in SHARED dir.
// Run via: node v2/driver/run-v302-item12.js  (coordinator spawns two
// `electron check-v302-item12.js <sup|op>` processes).
// Usage (direct, for debugging): ELECTRON peer with env ROLE=sup|op,
// SHARED=<state dir>, SRV, HTML.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROLE = process.argv[2] || process.env.ROLE || 'sup';
const SHARED = process.env.SHARED || path.join(__dirname, 'v302-item12-state');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v302-item12-' + ROLE);
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHARED, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const RUN_TAG = 'v302-12-' + Date.now().toString(36);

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

// --- in-page helpers (all via store._fetch, same transport as the app) ---
async function serverVersion(win) {
  const d = await evj(win, `(async function(){ try { var r = await store._fetch('/api/health', {}, 5000); var j = await r.json(); return JSON.stringify({v: j.version}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 10000);
  return (typeof d.v === 'number') ? d.v : null;
}
async function serverPollSec(win) {
  const d = await evj(win, `(async function(){ try { var r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 8000); var j = await r.json(); var st = j.state || j; return JSON.stringify({ps: (st.stats && typeof st.stats.pollSec === 'number') ? st.stats.pollSec : null, hasKey: !!(st.stats && ('pollSec' in st.stats))}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 12000);
  return d;
}
async function recordsSince(win, v) {
  const d = await evj(win, `(async function(){ try { var r = await store._fetch('/api/records?since=' + ${v} + '&token=' + encodeURIComponent(admin.token), {}, 8000); var j = await r.json(); return JSON.stringify({n: (j.records || []).length}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 12000);
  return (typeof d.n === 'number') ? d.n : null;
}
async function localState(win) {
  return evj(win, `(function(){ var bar = document.getElementById('conflictBar'); var disp = ''; try { disp = bar ? getComputedStyle(bar).display : 'nobars'; } catch(e){ disp = 'err'; } return JSON.stringify({v: store.version, ps: (typeof stats !== 'undefined' && stats) ? stats.pollSec : null, barShown: !!(bar && disp !== 'none'), barDisp: disp}); })()`);
}
async function metaSave(win, ps) {
  return evj(win, `(async function(){ try { stats.pollSec = ${ps}; await store.save(); return JSON.stringify({v: store.version, ps: stats.pollSec}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 20000);
}
async function diffSummary(win) {
  return evj(win, `(async function(){ try { await window.v2EstablishSnapshot(true); var d = v2RecDiff(store, null); return JSON.stringify({needWhole: d.needWhole, n: d.items.length}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
}
// History-only bump: appends one changeLog entry and saves. History is
// append-only metadata (not a record collection), so the whole-state POST
// bumps the global version and changes ZERO records — the exact shape of
// the item-12 root cause (a version bump that sends the other client no
// record). Returns the new entry id (for cleanup) and store.version.
// NOTE (harness): the 5s pull never applies singleton records
// (v2ApplyRecordToGlobals has no 'singletons' accessor), so this peer's
// local `stats` goes stale after the other peer saves a meta change —
// and a whole-state POST would then clobber the server's stats back.
// Sync `stats` from the server first, so the bump stays history-only.
async function historyBump(win, label) {
  return evj(win, `(async function(){ try {
    var r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 8000);
    var j = await r.json(); var st = j.state || j;
    if (st.stats && typeof st.stats === 'object') stats = st.stats;
    logChange('probe', 'test', 'v302-item12', ${J(label)});
    var id = changeLog[0].id; await store.save();
    return JSON.stringify({id: id, v: store.version});
  } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
}

let win;
async function main() {
  console.log('=== v302-item12 peer ' + ROLE + ' start ' + new Date().toISOString() + ' ===');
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
    const init = await localState(win);
    done.initPs = (init.ps === undefined ? null : init.ps); done.initVersion = init.v;
    console.log('sup initial: store.version=' + init.v + ' pollSec=' + init.ps);
    // Quiescence: the login flow flushes a pending boot-time save (~3-4s
    // after login) that bumps the server version; wait it out, then sync
    // once so the local state converges with the server (record diff 0)
    // — otherwise the history bump below would carry echo records.
    await sleep(10000);
    const opReady = await waitForFile('op-ready.json', 120000, 'op-ready');
    if (!opReady) { done.reason = 'op-never-ready'; finish(); return; }
    done.opVersion0 = opReady.version; done.opInitPs = opReady.pollSec;
    const sync = await evj(win, `(async function(){ try { await store.save(); return JSON.stringify({v: store.version}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
    done.syncVersion = sync.v;
    const d0 = await diffSummary(win);
    done.diffAfterSync = d0.n;
    console.log('sup sync save: version=' + sync.v + ' diffAfterSync=' + d0.n + ' needWhole=' + d0.needWhole);
    if (d0.n !== 0) { done.reason = 'sup-diff-not-converged'; finish(); return; }
    // Phase 1: history-only bump (zero records for the op peer).
    const b1 = await historyBump(win, 'پروب آیتم ۱۲ — افزایش نسخه بدون رکورد (۱)');
    done.bump1Id = b1.id; done.version1 = b1.v;
    const srvV1 = await serverVersion(win);
    done.serverVersion1 = srvV1;
    console.log('sup bump1: history entry ' + b1.id + ' store.version=' + b1.v + ' serverV=' + srvV1);
    writeJson('sup-bumped.json', { version: b1.v, id: b1.id, t: Date.now() });
    if (srvV1 !== b1.v) { done.reason = 'sup-bump1-version-mismatch'; finish(); return; }
    // Phase 2 confirmation: op's own fresh save must have landed.
    const opSaved = await waitForFile('op-saved.json', 120000, 'op-saved');
    if (!opSaved) { done.reason = 'op-never-saved'; finish(); return; }
    done.opSavedVersion = opSaved.version; done.bump2 = opSaved.pollSec;
    const srvPs2 = await serverPollSec(win);
    done.serverPs2 = srvPs2.ps; done.serverPs2HasKey = srvPs2.hasKey;
    console.log('sup phase2 check: serverPs=' + srvPs2.ps + ' expected=' + opSaved.pollSec);
    if (srvPs2.ps !== opSaved.pollSec) { done.reason = 'op-save-not-on-server'; finish(); return; }
    // Phase 3: wait until the op is stale (pull stopped, local edit made),
    // then bump once more (history-only) so the op's next save must 409.
    const opStale = await waitForFile('op-stale-ready.json', 120000, 'op-stale-ready');
    if (!opStale) { done.reason = 'op-never-stale'; finish(); return; }
    done.bump3 = opStale.pollSec;
    const b2 = await historyBump(win, 'پروب آیتم ۱۲ — افزایش نسخه بدون رکورد (۲)');
    done.bump2Id = b2.id; done.version3 = b2.v;
    const srvV3 = await serverVersion(win);
    done.serverVersion3 = srvV3;
    console.log('sup bump2: history entry ' + b2.id + ' store.version=' + b2.v + ' serverV=' + srvV3);
    writeJson('sup-bumped2.json', { version: b2.v, id: b2.id, t: Date.now() });
    if (srvV3 !== b2.v) { done.reason = 'sup-bump2-version-mismatch'; finish(); return; }
    // Phase 3 confirmation: op restored its stashed edit; server must show it.
    const opRestored = await waitForFile('op-restored.json', 120000, 'op-restored');
    if (!opRestored) { done.reason = 'op-never-restored'; finish(); return; }
    const srvPs4 = await serverPollSec(win);
    done.serverPsAfterRestore = srvPs4.ps;
    console.log('sup restore check: serverPs=' + srvPs4.ps + ' expected=' + opStale.pollSec);
    if (srvPs4.ps !== opStale.pollSec) { done.reason = 'op-restore-not-on-server'; finish(); return; }
    // Cleanup: remove the two probe history entries and restore pollSec
    // to its initial value (delete the key when it was absent).
    const initPs = done.initPs;
    const cl = await evj(win, `(async function(){ try {
      var r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 8000);
      var j = await r.json(); var st = j.state || j;
      if (st.stats && typeof st.stats === 'object') stats = st.stats;
      changeLog = changeLog.filter(function(h){ return h.id !== ${J(b1.id)} && h.id !== ${J(b2.id)}; });
      if (${initPs === null ? 'true' : 'false'}) { delete stats.pollSec; } else { stats.pollSec = ${initPs === null ? 5 : initPs}; }
      await store.save();
      return JSON.stringify({v: store.version, ps: stats.pollSec});
    } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
    done.restoredInit = true; done.finalVersion = cl.v;
    const srvPs5 = await serverPollSec(win);
    done.serverPsFinal = srvPs5.ps; done.serverPsFinalHasKey = srvPs5.hasKey;
    console.log('sup cleanup: pollSec back to ' + initPs + ' serverPs=' + srvPs5.ps + ' hasKey=' + srvPs5.hasKey + ' version=' + cl.v);
    const psOk = (initPs === null) ? (srvPs5.ps === null && !srvPs5.hasKey) : (srvPs5.ps === initPs);
    done.ok = done.loginOk && srvV1 === b1.v && srvPs2.ps === opSaved.pollSec &&
      srvV3 === b2.v && srvPs4.ps === opStale.pollSec && psOk;
    finish();
    return;
  }

  // ---- operator peer ----
  const op = await loginAs(win, '1149495006', '1234', 'op');
  done.loginOk = !!(op.ok && op.level === 'op' && op.token);
  console.log('op login: ' + JSON.stringify({ ok: op.ok, level: op.level, err: op.err || '' }));
  if (!done.loginOk) { done.reason = 'op-login-failed'; finish(); return; }
  // Quiescence: the login flow flushes a pending boot-time save (~3-4s
  // after login, ~133 echo records for this role); wait it out before
  // recording anything so the phase-1 records check is not polluted.
  // NOTE (no circular wait): sup waits for op-ready.json before its sync
  // save, so write op-ready FIRST (preliminary state, ~10s after login),
  // then wait for sup-bumped.json, and only then record the REAL V0
  // baseline — on a fresh seed the sup sync save legitimately writes the
  // default accessTypes / userStatuses / singletons (25 records), and the
  // baseline must come after that.
  await sleep(10000);
  const pre = await localState(win);
  done.initPs = (pre.ps === undefined ? null : pre.ps); done.barHiddenAtStart = !pre.barShown;
  console.log('op initial: store.version=' + pre.v + ' pollSec=' + pre.ps + ' barShown=' + pre.barShown);
  writeJson('op-ready.json', { version: pre.v, pollSec: done.initPs, t: Date.now() });
  if (pre.barShown) { done.reason = 'conflict-bar-already-shown'; finish(); return; }
  const bumped = await waitForFile('sup-bumped.json', 120000, 'sup-bumped');
  if (!bumped) { done.reason = 'sup-never-bumped'; finish(); return; }
  console.log('op: sup bumped to v' + bumped.version + ', waiting for the empty pull to advance local version');
  // Phase 1: sup already bumped with a history-only change (waited above);
  // the pull must advance store.version with ZERO records delivered (the
  // v2.25-BUG6 fix). First wait for the local version to reach the bump
  // (the empty pull advancing it), THEN record V0 — the baseline must be
  // >= the bump version, or recordsSince would count the sup sync-save
  // records (fresh seed: 25 default accessTypes/userStatuses/singletons).
  const t0 = Date.now();
  const advanced = await waitFor(async () => {
    const st = await localState(win);
    return st.v >= bumped.version;
  }, 20000, 'op version advance to ' + bumped.version);
  const after1 = await localState(win);
  done.advancedMs = advanced ? (Date.now() - t0) : null;
  done.versionAfterPull = after1.v;
  done.barHiddenAfterPull = !after1.barShown;
  done.version1 = bumped.version;
  done.version0 = after1.v;
  const recsSinceV0 = await recordsSince(win, after1.v);
  done.recsSinceV0 = recsSinceV0;
  console.log('op phase1: records since V0=' + recsSinceV0 + ' (expect 0), advanced=' + advanced + ' in ' + done.advancedMs + 'ms, store.version=' + after1.v + ' barShown=' + after1.barShown);
  done.phase1Ok = !!(advanced && recsSinceV0 === 0 && !after1.barShown);
  if (!done.phase1Ok) { done.reason = 'phase1-empty-pull-version-not-advanced'; finish(); return; }
  // Phase 2: own meta-only edit + whole-state save with the fresh version
  // must succeed — no 409, no bar, server shows the new value.
  const base = (done.initPs === null || done.initPs === undefined) ? 5 : done.initPs;
  const bump2 = (base < 119) ? base + 1 : base - 1;
  const s2 = await metaSave(win, bump2);
  done.bump2 = bump2; done.version2 = s2.v;
  const srvV2 = await serverVersion(win);
  const srvPs2 = await serverPollSec(win);
  const after2 = await localState(win);
  done.serverVersion2 = srvV2; done.serverPs2 = srvPs2.ps; done.barHiddenAfterSave = !after2.barShown;
  console.log('op phase2: saved pollSec=' + bump2 + ' store.version=' + s2.v + ' serverV=' + srvV2 + ' serverPs=' + srvPs2.ps + ' barShown=' + after2.barShown);
  done.phase2Ok = !!(s2.v >= bumped.version && srvV2 === s2.v && srvPs2.ps === bump2 && !after2.barShown);
  writeJson('op-saved.json', { version: s2.v, pollSec: bump2, t: Date.now() });
  if (!done.phase2Ok) { done.reason = 'phase2-fresh-save-failed-or-409'; finish(); return; }
  // Phase 3: deterministic staleness — stop the pull, edit locally, let
  // sup bump, then save: the whole-state POST MUST 409 and the bar MUST
  // appear with the edit stashed (server state applied locally).
  await ev(win, `(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const bump3 = (bump2 < 119) ? bump2 + 1 : bump2 - 1;
  await ev(win, `(function(){ stats.pollSec = ${bump3}; return 'ok'; })()`);
  const stale = await localState(win);
  done.bump3 = bump3; done.versionStale = stale.v; done.localPsStale = stale.ps;
  console.log('op phase3: pull stopped, local pollSec=' + bump3 + ' (unsaved), store.version=' + stale.v);
  writeJson('op-stale-ready.json', { version: stale.v, pollSec: bump3, t: Date.now() });
  const bumped2 = await waitForFile('sup-bumped2.json', 120000, 'sup-bumped2');
  if (!bumped2) { done.reason = 'sup-never-bumped2'; finish(); return; }
  done.version3 = bumped2.version;
  const s3 = await metaSave(win, bump3);
  const after3 = await localState(win);
  done.versionAfter409 = after3.v; done.localPsAfter409 = after3.ps;
  done.barShownAfter409 = !!after3.barShown;
  done.serverVersion3 = await serverVersion(win);
  console.log('op phase3: after stale save store.version=' + after3.v + ' localPs=' + after3.ps + ' barShown=' + after3.barShown + ' serverV=' + done.serverVersion3);
  done.phase3Ok = !!(after3.barShown && after3.v === bumped2.version && after3.ps === bump2);
  if (!done.phase3Ok) { done.reason = 'phase3-stale-save-did-not-409-with-bar'; finish(); return; }
  // Restore from the bar: the stashed edit must come back and re-save.
  await ev(win, `(function(){ var b = document.getElementById('conflictRestore'); if (!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  const restored = await waitFor(async () => {
    const sv = await serverVersion(win);
    return sv !== null && sv > bumped2.version;
  }, 20000, 'op restore save to land (server version > ' + bumped2.version + ')');
  const after4 = await localState(win);
  const srvPs4 = await serverPollSec(win);
  const srvV4 = await serverVersion(win);
  done.restoredOk = !!restored; done.versionAfterRestore = after4.v; done.serverVersion4 = srvV4;
  done.serverPsAfterRestore = srvPs4.ps; done.barHiddenAfterRestore = !after4.barShown;
  console.log('op restore: landed=' + restored + ' store.version=' + after4.v + ' serverV=' + srvV4 + ' serverPs=' + srvPs4.ps + ' barShown=' + after4.barShown);
  done.phase4Ok = !!(restored && srvPs4.ps === bump3 && !after4.barShown);
  writeJson('op-restored.json', { version: after4.v, pollSec: srvPs4.ps, t: Date.now() });
  done.ok = done.loginOk && done.phase1Ok && done.phase2Ok && done.phase3Ok && done.phase4Ok;
  finish();
}
app.whenReady().then(() => { main().catch((e) => { console.log('DRIVER-ERROR peer ' + ROLE + ' ' + (e && e.stack || e)); try { writeJson(ROLE + '-done.json', { role: ROLE, ok: false, reason: 'driver-error', err: String(e && e.stack || e) }); } catch (_) {} try { app.quit(); } catch (_) { process.exit(1); } }); });
