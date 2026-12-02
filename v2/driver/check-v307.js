// check-v307.js — v3.07 drivercheck (marker v3.07-STATS-POLL):
// live TWO-PROCESS probe of the singleton-stats pull — two INDEPENDENT
// Electron processes (supervisor B + operator A, separate userData dirs,
// separate partitions) against the live rig server.
//
// Bug (REPORT-fa.md §120 note 2): the 5s pull (v2StartRecPull) dropped the
// `singletons/stats` record — v2ApplyRecordToGlobals had no accessor for
// `singletons` — so session A's local `stats` went stale after session B
// saved meta, and A's next whole-state save (the only carrier of stats;
// mergeStatePostForView does not protect it for non-sup) wrote the stale
// value back over the server's fresh one. Root fix in v3.07:
// v2ApplyRecordToGlobals applies singletons/stats (and bookOverrides) in
// place, persists it locally and refreshes the meta baseline for that key
// only; both pull loops skip a locally-dirty singleton (U19-PULL2).
//
//   Phase 1 — SUP (B) changes stats.pollSec on the server (metaSave:
//   a whole-state POST). OP (A) must see the fresh value via the 5s pull
//   WITHOUT a reload, with store.version advanced and the persisted copy
//   (store.loadStats()) fresh too.
//   Phase 2 — OP (A) makes a history-only whole-state save (logChange +
//   store.save(): no record diff, no meta change of its own — the fallback
//   whole-state POST carries A's local stats). The server's stats.pollSec
//   must STAY at B's value: no revert, no 409, no conflict bar.
//   Cleanup — SUP restores pollSec to its initial value (deletes the key
//   when it was absent) and removes A's probe history entry; the server
//   must show the initial value again.
//
// Coordination between the peers happens through JSON files in SHARED dir.
// Run via: node v2/driver/run-v307.js  (coordinator spawns two
// `electron check-v307.js <sup|op>` processes).
// Usage (direct, for debugging): ELECTRON peer with env ROLE=sup|op,
// SHARED=<state dir>, SRV, HTML.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROLE = process.argv[2] || process.env.ROLE || 'sup';
const SHARED = process.env.SHARED || path.join(__dirname, 'v307-state');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v307-' + ROLE);
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHARED, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const RUN_TAG = 'v307-' + Date.now().toString(36);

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
async function localState(win) {
  return evj(win, `(function(){ var bar = document.getElementById('conflictBar'); var disp = ''; try { disp = bar ? getComputedStyle(bar).display : 'nobars'; } catch(e){ disp = 'err'; } return JSON.stringify({v: store.version, ps: (typeof stats !== 'undefined' && stats) ? stats.pollSec : null, barShown: !!(bar && disp !== 'none'), barDisp: disp, persistedPs: (function(){ try { var s = store.loadStats(); return (s && typeof s.pollSec === 'number') ? s.pollSec : null; } catch(e){ return 'err'; } })(), metaClean: (function(){ try { return window.v2Hash(JSON.stringify(stats)) === (store._recMeta||{}).stats; } catch(e){ return 'err'; } })()}); })()`);
}
async function metaSave(win, ps) {
  return evj(win, `(async function(){ try { stats.pollSec = ${ps}; await store.save(); return JSON.stringify({v: store.version, ps: stats.pollSec}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 20000);
}
async function diffSummary(win) {
  return evj(win, `(async function(){ try { await window.v2EstablishSnapshot(true); var d = v2RecDiff(store, null); return JSON.stringify({needWhole: d.needWhole, n: d.items.length}); } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
}
// History-only whole-state save: appends one changeLog entry and saves.
// History is append-only metadata (not a record collection, no meta key),
// so v2RecordSave returns false (no items, no needWhole) and the fallback
// whole-state POST carries this peer's local stats — the exact save that
// used to clobber the server's fresh stats with a stale local copy.
// Returns the new entry id and store.version.
async function historySave(win, label) {
  return evj(win, `(async function(){ try {
    logChange('probe', 'test', 'v307', ${J(label)});
    var id = changeLog[0].id; await store.save();
    return JSON.stringify({id: id, v: store.version, ps: stats.pollSec});
  } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
}

let win;
async function main() {
  console.log('=== v307 peer ' + ROLE + ' start ' + new Date().toISOString() + ' ===');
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
    // after login); wait it out, then sync once so the local state
    // converges with the server (record diff 0) — otherwise the stats
    // change below would carry echo records.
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
    // Phase 1: change stats.pollSec on the server (whole-state POST).
    const base = (done.initPs === null || done.initPs === undefined) ? 5 : done.initPs;
    const newPs = (base < 119) ? base + 1 : base - 1;
    done.newPs = newPs;
    const s1 = await metaSave(win, newPs);
    done.version1 = s1.v;
    const srvPs1 = await serverPollSec(win);
    done.serverPs1 = srvPs1.ps;
    console.log('sup phase1: changed pollSec to ' + newPs + ' store.version=' + s1.v + ' serverPs=' + srvPs1.ps);
    writeJson('sup-changed.json', { version: s1.v, pollSec: newPs, t: Date.now() });
    if (srvPs1.ps !== newPs) { done.reason = 'sup-stats-change-not-on-server'; finish(); return; }
    // Phase 2 confirmation: op must have pulled the fresh stats and then
    // saved a history-only whole-state — the server value must survive it.
    const opPulled = await waitForFile('op-pulled.json', 120000, 'op-pulled');
    if (!opPulled) { done.reason = 'op-never-pulled'; finish(); return; }
    done.opPulledMs = opPulled.pulledMs; done.opLocalPs = opPulled.pollSec; done.opPersistedPs = opPulled.persistedPs; done.opVersionAfterPull = opPulled.version;
    const opSaved = await waitForFile('op-saved.json', 120000, 'op-saved');
    if (!opSaved) { done.reason = 'op-never-saved'; finish(); return; }
    done.opSavedVersion = opSaved.version; done.opHistId = opSaved.histId;
    const srvPs2 = await serverPollSec(win);
    done.serverPs2 = srvPs2.ps;
    console.log('sup phase2 check: serverPs=' + srvPs2.ps + ' expected=' + newPs + ' (op whole-state save landed at v' + opSaved.version + ')');
    done.phase2Ok = (srvPs2.ps === newPs);
    if (!done.phase2Ok) { done.reason = 'server-stats-reverted-by-op-save'; finish(); return; }
    // Cleanup: restore pollSec to its initial value (delete the key when
    // it was absent) and drop op's probe history entry; sync stats from
    // the server first so the cleanup save carries nothing stale. FIRST
    // wait for the 5s pull to advance store.version past op's save, or
    // the cleanup whole-state POST 409s on the stale baseVersion and the
    // restore is only stashed (server keeps the probe value).
    const srvVBeforeCleanup = await serverVersion(win);
    const caughtUp = await waitFor(async () => {
      const st = await localState(win);
      return st.v >= srvVBeforeCleanup;
    }, 30000, 'sup version catch-up before cleanup (server v' + srvVBeforeCleanup + ')');
    done.caughtUpBeforeCleanup = caughtUp;
    console.log('sup cleanup: caughtUp=' + caughtUp + ' (server v' + srvVBeforeCleanup + ')');
    const initPs = done.initPs;
    const cl = await evj(win, `(async function(){ try {
      var r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 8000);
      var j = await r.json(); var st = j.state || j;
      if (st.stats && typeof st.stats === 'object') stats = st.stats;
      if (st.history && Array.isArray(st.history)) changeLog = st.history.filter(function(h){ return h.id !== ${J(opSaved.histId)}; });
      if (${initPs === null ? 'true' : 'false'}) { delete stats.pollSec; } else { stats.pollSec = ${initPs === null ? 5 : initPs}; }
      await store.save();
      return JSON.stringify({v: store.version, ps: stats.pollSec});
    } catch(e){ return JSON.stringify({err: String(e)}); } })()`, 30000);
    done.restoredInit = true; done.finalVersion = cl.v;
    const srvPs5 = await serverPollSec(win);
    done.serverPsFinal = srvPs5.ps; done.serverPsFinalHasKey = srvPs5.hasKey;
    console.log('sup cleanup: pollSec back to ' + initPs + ' serverPs=' + srvPs5.ps + ' hasKey=' + srvPs5.hasKey + ' version=' + cl.v);
    const psOk = (initPs === null) ? (srvPs5.ps === null && !srvPs5.hasKey) : (srvPs5.ps === initPs);
    done.ok = done.loginOk && done.phase2Ok && psOk;
    finish();
    return;
  }

  // ---- operator peer (A) ----
  const op = await loginAs(win, '1149495006', '1234', 'op');
  done.loginOk = !!(op.ok && op.level === 'op' && op.token);
  console.log('op login: ' + JSON.stringify({ ok: op.ok, level: op.level, err: op.err || '' }));
  if (!done.loginOk) { done.reason = 'op-login-failed'; finish(); return; }
  // Quiescence: the login flow flushes a pending boot-time save (~3-4s
  // after login); wait it out before recording anything so the phase-1
  // baseline is not polluted. NOTE (no circular wait): sup waits for
  // op-ready.json before its sync save, so write op-ready FIRST
  // (preliminary state, ~10s after login), then wait for sup-changed.json.
  await sleep(10000);
  const pre = await localState(win);
  done.initPs = (pre.ps === undefined ? null : pre.ps); done.barHiddenAtStart = !pre.barShown;
  done.metaCleanAtStart = pre.metaClean;
  console.log('op initial: store.version=' + pre.v + ' pollSec=' + pre.ps + ' barShown=' + pre.barShown + ' metaClean=' + pre.metaClean);
  writeJson('op-ready.json', { version: pre.v, pollSec: done.initPs, t: Date.now() });
  if (pre.barShown) { done.reason = 'conflict-bar-already-shown'; finish(); return; }
  const changed = await waitForFile('sup-changed.json', 120000, 'sup-changed');
  if (!changed) { done.reason = 'sup-never-changed'; finish(); return; }
  done.newPs = changed.pollSec; done.supVersion = changed.version;
  console.log('op: sup changed pollSec to ' + changed.pollSec + ' (server v' + changed.version + '), waiting for the pull to apply it (no reload)');
  // Phase 1: the 5s pull must apply the singletons/stats record — local
  // stats.pollSec becomes the new value with no reload, the version
  // advances, and the persisted copy (store.loadStats) is fresh too.
  const t0 = Date.now();
  const pulled = await waitFor(async () => {
    const st = await localState(win);
    return st.ps === changed.pollSec;
  }, 30000, 'op pull applies fresh pollSec ' + changed.pollSec);
  const after1 = await localState(win);
  done.pulledMs = pulled ? (Date.now() - t0) : null;
  done.localPsAfterPull = after1.ps; done.versionAfterPull = after1.v;
  done.persistedPsAfterPull = after1.persistedPs; done.metaCleanAfterPull = after1.metaClean;
  done.barHiddenAfterPull = !after1.barShown;
  console.log('op phase1: pulled=' + pulled + ' in ' + done.pulledMs + 'ms, localPs=' + after1.ps + ' persistedPs=' + after1.persistedPs + ' store.version=' + after1.v + ' metaClean=' + after1.metaClean + ' barShown=' + after1.barShown);
  done.phase1Ok = !!(pulled && after1.ps === changed.pollSec && after1.v >= changed.version && after1.persistedPs === changed.pollSec && !after1.barShown);
  writeJson('op-pulled.json', { version: after1.v, pollSec: after1.ps, persistedPs: after1.persistedPs, pulledMs: done.pulledMs, t: Date.now() });
  if (!done.phase1Ok) { done.reason = 'phase1-pull-did-not-apply-fresh-stats'; finish(); return; }
  // Phase 2: a history-only whole-state save (carries A's local stats)
  // must succeed with no 409 and no bar — and must not revert the server.
  const s2 = await historySave(win, 'پروب v3.07 — ذخیره whole-state پس از پول stats');
  done.histId = s2.id; done.version2 = s2.v; done.localPsAfterSave = s2.ps;
  const after2 = await localState(win);
  done.barHiddenAfterSave = !after2.barShown; done.versionAfterSave = after2.v;
  console.log('op phase2: history-only save store.version=' + s2.v + ' localPs=' + s2.ps + ' barShown=' + after2.barShown + ' histId=' + s2.id);
  done.phase2Ok = !!(s2.v >= changed.version && s2.ps === changed.pollSec && !after2.barShown);
  writeJson('op-saved.json', { version: s2.v, pollSec: s2.ps, histId: s2.id, t: Date.now() });
  if (!done.phase2Ok) { done.reason = 'phase2-whole-state-save-failed-or-409'; finish(); return; }
  done.ok = done.loginOk && done.phase1Ok && done.phase2Ok;
  finish();
}
app.whenReady().then(() => { main().catch((e) => { console.log('DRIVER-ERROR peer ' + ROLE + ' ' + (e && e.stack || e)); try { writeJson(ROLE + '-done.json', { role: ROLE, ok: false, reason: 'driver-error', err: String(e && e.stack || e) }); } catch (_) {} try { app.quit(); } catch (_) { process.exit(1); } }); });
