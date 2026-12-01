// v2.4.4 checks: L1 (authenticated roster) + L4 (cache encryption).
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v244-results.json + v244-console.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v244');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v244-console.log';
const JSON_OUT = OUT + '/v244-results.json';
const TEST_ROSTER = JSON.parse(fs.readFileSync(__dirname + '/test-roster-14.json', 'utf-8'));
const TEST_ACCOUNTS = TEST_ROSTER.accounts; /* v2.28: the 14 test accounts live only in this driver-side fixture (seeded onto the test server by setup_server); the shipped app has no roster seed. */
const testScopes = e => (e.scopes === 'ALL_UNITS' ? TEST_ROSTER.units : e.scopes);
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

// Node-side HTTP helper (main process talks to the test server directly).
function srvCall(path, body, token, raw) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        if (raw) return resolve({ status: res.statusCode, body: buf });
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  note('waitFor timed out: ' + label);
  return false;
}

// v2.4.3b: poll until fn() returns a truthy VALUE (or timeout -> null).
async function waitForVal(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) {}
    await sleep(400);
  }
  note('waitForVal timed out: ' + label);
  return null;
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  const dlg = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  // v2.4.3b: wait for the PENDING ACTION too, not just the level — the
  // level flips at unlock(), but the submit (unlockCache + init) still runs
  // after it; reading state before runPending gives stale/transient data.
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  const st = await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', accountId: admin.accountId||'', scopes: admin.scopes||[], err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan, key: !!kbCache.key}); })()`);
  return st;
}

// In-page localStorage audit: every data value must be an encrypted
// envelope; no plaintext pilot name / marker anywhere in the dump.
// v2.4.4: an envelope is v1 ({"v":1, CTR+HMAC) or v2 ({"v":2, GCM);
// v2Count tracks how many are already migrated to GCM.
async function lsAudit() {
  return await evj(`(function(){
    var allow = ['kb-server-url-v3','kb-theme-v3','kb-actor-v3','kb-backup-last-v3','kb-cache-salt-v3','kb-admin-lock-v3'];
    var envCount = 0, v2Count = 0, total = 0, plainLeaks = [];
    var dump = '';
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i), v = localStorage.getItem(k) || '';
      total++; dump += v;
      if (allow.indexOf(k) >= 0) continue;
      if (v.charAt(0) === '{' && (v.indexOf('"v":1') >= 0 || v.indexOf('"v":2') >= 0)) { envCount++; if (v.indexOf('"v":2') >= 0) v2Count++; continue; }
      if (v.length > 200) plainLeaks.push(k + ':' + v.length);
    }
    return JSON.stringify({ total: total, envCount: envCount, v2Count: v2Count, plainLeaks: plainLeaks,
      hasMarker: dump.indexOf('تست-رمزنگاری-244') >= 0, hasPilotName: dump.indexOf('نیما عسگری') >= 0,
      adminIsEnv: (localStorage.getItem('kb-admin-v3') || '').indexOf('"v":1') >= 0 || (localStorage.getItem('kb-admin-v3') || '').indexOf('"v":2') >= 0,
      adminIsV2: (localStorage.getItem('kb-admin-v3') || '').indexOf('"v":2') >= 0,
      adminStart: (localStorage.getItem('kb-admin-v3') || '').slice(0, 14) });
  })()`);
}

// v2.4.3b: v2IdbReadAll is scoped to the app IIFE, not a global — read the
// IndexedDB store directly (db 'kb-v2', store 'kv', keys 'coll:<name>').
async function idbAudit() {
  return await evj(`(async function(){
    try {
      var db = await new Promise(function(res, rej){ var rq = indexedDB.open('kb-v2', 1); rq.onsuccess = function(){ res(rq.result); }; rq.onerror = function(){ rej(rq.error); }; });
      var out = {};
      var tx = db.transaction('kv', 'readonly');
      var st = tx.objectStore('kv');
      var keys = ['entries','lessons','deliveries','users','tickets','servers','netEquip'];
      for (var i = 0; i < keys.length; i++) {
        var v = await new Promise(function(res){ var r = st.get('coll:' + keys[i]); r.onsuccess = function(){ res(r.result || ''); }; r.onerror = function(){ res(''); }; });
        out[keys[i]] = (v || '').slice(0, 10);
      }
      db.close();
      return JSON.stringify(out);
    } catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
}

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    window.print = function(){};
    return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V244-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= 0. L1 probe: public status must not enumerate names =================
  const st0 = await srvCall('/api/admin/status', null, null, true);
  const st0Body = st0.body || '';
  check('V244-1 /api/admin/status (no token): 200 + hasSup, NO roster key', st0.status === 200 && st0Body.indexOf('"roster"') < 0 && st0Body.indexOf('hasSup') >= 0, 'status=' + st0.status + ' body=' + st0Body.slice(0, 160));
  check('V244-2 /api/admin/status (no token): no pilot name in body', st0Body.indexOf('نیما عسگری') < 0 && st0Body.indexOf('1149495006') < 0, st0Body.slice(0, 160));
  const ros0 = await srvCall('/api/admin/roster');
  check('V244-3 GET /api/admin/roster (no token): 401', ros0.status === 401, 'status=' + ros0.status);
  const rosB = await srvCall('/api/admin/roster', null, 'bogus-token-123');
  check('V244-4 GET /api/admin/roster (bogus token): 401', rosB.status === 401, 'status=' + rosB.status);

  // ================= 1. connect + supervisor login via the UI =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V244-5 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V244-6 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.ran, JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V244-7 supervisor session token issued', !!tok, 'token=' + String(tok).slice(0, 8) + '...');
  // v2.28: the 14 test accounts are seeded on the test server by setup_server;
  // the sup login only pulls them into the client — wait for the server side.
  const pushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length >= 14 && TEST_ACCOUNTS.every(function(e){ return r.body.roster.some(function(x){ return x.id === e.id; }); });
  }, 15000, 'roster push to server');
  check('V244-8 authenticated GET /api/admin/roster: 200 + 14 entries', pushed, 'roster pushed by sup login');
  const ros = await srvCall('/api/admin/roster', null, tok);
  const rosHasHash = JSON.stringify(ros.body).indexOf('"hash"') >= 0 || JSON.stringify(ros.body).indexOf('"salt"') >= 0;
  check('V244-9 roster response carries no salt/hash', ros.status === 200 && !rosHasHash, 'keys=' + Object.keys((ros.body.roster || [])[0] || {}).join(','));

  // ================= 2. L4: cache is ciphertext after login =================
  // v2.4.3b: the bulk re-encryption runs in the background after login
  // (unlockCache defers it so the login stays fast) — poll for the steady
  // state instead of asserting immediately.
  const a1 = await waitForVal(async () => { const a = await lsAudit(); return (a.adminIsEnv && a.plainLeaks.length === 0 && !a.hasPilotName) ? a : null; }, 12000, 'LS fully encrypted after login');
  check('V244-10 after login: admin blob is an encrypted envelope', a1 && a1.adminIsEnv === true, a1 ? a1.adminStart : 'timeout waiting for LS envelopes');
  check('V244-11 after login: no plaintext data value in localStorage', a1 && a1.plainLeaks.length === 0, a1 ? 'leaks=' + JSON.stringify(a1.plainLeaks) + ' env=' + a1.envCount + '/' + a1.total : 'timeout waiting for LS envelopes');
  check('V244-12 after login: no pilot name in raw localStorage dump', a1 && a1.hasPilotName === false, a1 ? 'dump hasPilotName=' + a1.hasPilotName : 'timeout waiting for LS envelopes');
  const idb1 = await waitForVal(async () => { const d = await idbAudit(); const ks = Object.keys(d); const envs = ks.filter(k => (d[k] || '').indexOf('{"v":1') === 0 || (d[k] || '').indexOf('{"v":2') === 0); return (ks.length === 7 && envs.length === 7) ? d : null; }, 12000, 'IDB envelopes after login');
  check('V244-13 after login: IndexedDB big collections are envelopes', !!idb1, JSON.stringify(idb1 || {}));

  // ================= 2b. v2.4.4: GCM is actually engaged (not the v1 fallback) =================
  // The a1 poll above only waits for "an envelope" — a sync saveLocal()
  // from the roster sync can leave the admin blob transiently v1 while
  // its async re-save is still in flight (the blob IS v2 by the reload
  // check below). Wait separately for the fully migrated steady state.
  const a1v2 = await waitForVal(async () => { const a = await lsAudit(); return (a.adminIsV2 && a.v2Count === a.envCount && a.envCount >= 10) ? a : null; }, 12000, 'LS fully migrated to v2');
  check('V244-33 after login: admin blob is a v2 (GCM) envelope', a1v2 && a1v2.adminIsV2 === true, a1v2 ? a1v2.adminStart : 'timeout waiting for v2 admin blob');
  check('V244-34 after login: every LS envelope is v2 (bulk migrated)', a1v2 && a1v2.v2Count === a1v2.envCount && a1v2.v2Count >= 10, a1v2 ? 'v2=' + a1v2.v2Count + '/' + a1v2.envCount : 'timeout waiting for full v2 migration');
  const idbV2 = idb1 ? Object.keys(idb1).filter(k => (idb1[k] || '').indexOf('{"v":2') === 0).length : 0;
  check('V244-35 after login: all 7 IndexedDB envelopes are v2 (GCM)', idbV2 === 7, 'v2=' + idbV2 + '/7 ' + JSON.stringify(idb1 || {}));

  // v1 -> v2 migration: write a v1 envelope for the posts collection by
  // hand (sync write() always makes v1), then persist — the steady state
  // must be v2 again and the marker post must survive the round-trip.
  const mig = await evj(`(async function(){
    /* V8-v2.4.4: the marker must be a WELL-FORMED post (name +
       accessKeys) — the first version pushed a raw {id,title,body,ts}
       with no accessKeys, which synced to the server and crashed
       renderPostsMgr (V8) for every later client. It is also removed
       right after the check so no test data leaks into later drivers. */
    var marker = { id: 'post-v244-mig', name: 'تست-مهاجرت-244', accessKeys: ['a01', 'a04', 'a10'] };
    posts.push(marker);
    var env1 = kbCache.write(JSON.stringify(posts));
    localStorage.setItem(KEY_PST, env1);
    var wasV1 = env1.indexOf('"v":1') >= 0;
    await store._persistLocal();
    var now = localStorage.getItem(KEY_PST) || '';
    var has = !!posts.find(function(x){ return x.id === 'post-v244-mig'; });
    posts = posts.filter(function(x){ return x.id !== 'post-v244-mig'; });
    await store._persistLocal();
    var gone = !posts.find(function(x){ return x.id === 'post-v244-mig'; });
    return JSON.stringify({ wasV1: wasV1, nowV2: now.indexOf('"v":2') >= 0, nowStart: now.slice(0, 10), has: has, gone: gone, mirror: kbCache.mirror.size });
  })()`);
  check('V244-36 v1 envelope migrates to v2 on persist (data intact)', mig.wasV1 === true && mig.nowV2 === true && mig.has === true && mig.gone === true, JSON.stringify(mig));

  // In-page benchmark: the same 360KB payload through the shipped paths.
  // Median of 5 (after a warmup) — a single in-page measurement is noisy:
  // the first run measured 172.9ms for GCM encrypt while Node measures
  // 0.87ms for the same work (main-thread contention right after login).
  // Settle first: the two _persistLocal() calls above queue a full-state
  // GCM re-encrypt (debounced IDB job + chained LS job). If that lands
  // inside the benchmark window, the async GCM samples inflate (68-121ms
  // seen in v2.5 runs) while the sync v1 path does not — the ratio then
  // measures background contention, not crypto. A/B on a quiet box (same
  // payload, no pending persist): v2.4.4 19-21x, v2.5 16-21x.
  await ev(`(async function(){ try { await v2IdbFlush(); } catch(e){} try { await store._persistLocal(); } catch(e){} return 'ok'; })()`);
  await sleep(1500);
  const bench = await evj(`(async function(){
    var frag = '{"id":"T-1405-0001","title":"نصب رک تازه در اتاق سرور","desc":"مستندسازی کابل‌کشی و بررسی سلامت لینک فیبر","status":"open","priority":2},';
    var s = '[';
    while (new Blob([s]).size < 360 * 1024) s += frag;
    s = s.slice(0, 360 * 1024) + ']';
    function med(a) { a.sort(function(x, y){ return x - y; }); return a[Math.floor(a.length / 2)]; }
    await kbCache.writeAsync(s); kbCache.write(s); // warmup
    var gE = [], vE = [], gD = [], vD = [], env2 = null, env1 = null, back2 = null, back1 = null;
    for (var i = 0; i < 5; i++) {
      var t0 = performance.now(); env2 = await kbCache.writeAsync(s); gE.push(performance.now() - t0);
      var t1 = performance.now(); env1 = kbCache.write(s); vE.push(performance.now() - t1);
      var t2 = performance.now(); back2 = await kbCache.readAsync(env2); gD.push(performance.now() - t2);
      var t3 = performance.now(); back1 = kbCache.read(env1); vD.push(performance.now() - t3);
    }
    return JSON.stringify({ bytes: new Blob([s]).size, gcmEncMs: +med(gE).toFixed(2), v1EncMs: +med(vE).toFixed(1), gcmDecMs: +med(gD).toFixed(2), v1DecMs: +med(vD).toFixed(1), isV2: env2.indexOf('"v":2') >= 0, isV1: env1.indexOf('"v":1') >= 0, rt2: back2 === s, rt1: back1 === s });
  })()`);
  note('V244-37 in-page 360KB benchmark: ' + JSON.stringify(bench));
  check('V244-37 GCM encrypt is >10x faster than v1 on 360KB in-page (median of 5)', bench.isV2 && bench.isV1 && bench.rt2 && bench.rt1 && bench.gcmEncMs < 100 && bench.v1EncMs > 100 && bench.v1EncMs / Math.max(bench.gcmEncMs, 0.01) > 10, JSON.stringify(bench));

  // Marker ticket: in the cache + on the server, but NOT in the seed.
  const mk = await evj(`(async function(){
    var src = tickets[0];
    var t = JSON.parse(JSON.stringify(src));
    t.id = 't-v244-marker'; t.code = 'T-V244'; t.title = 'تست-رمزنگاری-244';
    tickets.push(t);
    await store._persistLocal();
    await store.save();
    try { await v2IdbFlush(); } catch (e) {}
    return JSON.stringify({ count: tickets.length, has: !!tickets.find(function(x){ return x.id === 't-v244-marker'; }) });
  })()`);
  check('V244-14 marker ticket created locally', mk.has === true, 'tickets=' + mk.count);
  const srvHasMarker = await waitFor(async () => {
    const s = await srvCall('/api/state?token=' + encodeURIComponent(tok), null, null, true);
    return (s.body || '').indexOf('تست-رمزنگاری-244') >= 0;
  }, 15000, 'marker on server');
  check('V244-15 marker ticket synced to the server', srvHasMarker, 'server state has marker');

  // ================= 3. L4 property 1: reload WITHOUT login = ciphertext only =================
  /* v2.28-SESSION-RESTORE (item 27a): a reload now restores the session
     from kb-session-v1, so "without login" needs an explicit logout first
     (admin.lock() drops the persisted session + the cache key). */
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(800);
  await win.loadURL(HTML);
  await sleep(2000);
  const gate = await evj(`(function(){ return JSON.stringify({level: admin.level, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), loginPage: document.body.classList.contains('v2-locked') && (function(){ var v=document.getElementById('loginView'); return !!v && getComputedStyle(v).display !== 'none'; })(), keyNull: kbCache.key === null, markerInMem: !!tickets.find(function(x){ return x.id === 't-v244-marker'; })}); })()`);
  check('V244-16 after reload (no login): gate is locked, cache key is null', gate.level === 'none' && gate.keyNull === true && (gate.dlgOpen === true || gate.loginPage === true), JSON.stringify(gate));
  check('V244-17 after reload (no login): marker NOT in memory (seed only)', gate.markerInMem === false, 'markerInMem=' + gate.markerInMem);
  const a2 = await lsAudit();
  check('V244-18 after reload (no login): admin blob still an envelope', a2.adminIsEnv === true, a2.adminStart);
  check('V244-19 after reload (no login): no plaintext data value in localStorage', a2.plainLeaks.length === 0, 'leaks=' + JSON.stringify(a2.plainLeaks));
  check('V244-20 after reload (no login): no marker / pilot name in raw dump', a2.hasMarker === false && a2.hasPilotName === false, 'marker=' + a2.hasMarker + ' pilotName=' + a2.hasPilotName);
  const lockedRead = await ev(`(function(){ return String(kbCacheRead(localStorage.getItem('kb-admin-v3'))); })()`);
  check('V244-21 after reload (no login): kbCacheRead of the admin blob is null', lockedRead === 'null', 'read=' + lockedRead);

  // ================= 4. L4 property 2: login again -> data back, offline work OK =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1200);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V244-22 second login as supervisor via UI', sup2.level === 'sup' && sup2.ran, JSON.stringify(sup2));
  const back = await evj(`(function(){ return JSON.stringify({marker: !!tickets.find(function(x){ return x.id === 't-v244-marker'; }), users: users.length, tickets: tickets.length, mirror: kbCache.mirror.size}); })()`);
  check('V244-23 after re-login: marker ticket is back (decrypted)', back.marker === true, JSON.stringify(back));
  check('V244-38 after re-login: plaintext mirror is populated (sync reads work)', back.mirror >= 10, 'mirror=' + back.mirror);
  // Offline edit: change the marker locally, persist, stays encrypted.
  const edit = await evj(`(async function(){
    var t = tickets.find(function(x){ return x.id === 't-v244-marker'; });
    if (t) { t.title = 'تست-رمزنگاری-244-ویرایش'; await store._persistLocal(); }
    return JSON.stringify({ edited: !!t, title: t ? t.title : '' });
  })()`);
  check('V244-24 offline edit after re-login works', edit.edited === true && edit.title === 'تست-رمزنگاری-244-ویرایش', JSON.stringify(edit));
  const a3 = await lsAudit();
  check('V244-25 after re-login + edit: cache still fully encrypted', a3.plainLeaks.length === 0 && a3.hasPilotName === false && a3.adminIsEnv === true, 'leaks=' + JSON.stringify(a3.plainLeaks) + ' env=' + a3.envCount);

  // ================= 5. L4 property 3: lock drops the key =================
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(400);
  const lk = await evj(`(function(){ return JSON.stringify({level: admin.level, keyNull: kbCache.key === null, mirror: kbCache.mirror.size, readNull: kbCacheRead(localStorage.getItem('kb-admin-v3')) === null}); })()`);
  check('V244-26 lock(): level none + cache key null + blob unreadable', lk.level === 'none' && lk.keyNull === true && lk.readNull === true, JSON.stringify(lk));
  check('V244-39 lock(): plaintext mirror is dropped with the key', lk.mirror === 0, 'mirror=' + lk.mirror);
  const a4 = await lsAudit();
  check('V244-27 after lock: localStorage still ciphertext only', a4.plainLeaks.length === 0 && a4.hasPilotName === false, 'leaks=' + JSON.stringify(a4.plainLeaks));

  // ================= 6. L1: fresh-machine operator login by username =================
  await ev(`(async function(){
    try { localStorage.clear(); } catch(e){}
    try { await new Promise(function(res){ var rq = indexedDB.deleteDatabase('kb-v2'); rq.onsuccess = function(){ res(); }; rq.onerror = function(){ res(); }; rq.onblocked = function(){ res(); }; }); } catch(e){}
    return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(2000);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1200);
  // Simulate a machine whose local roster has no such operator (fresh machine).
  await ev(`(function(){ admin.roster = []; return 'ok'; })()`);
  const op = await loginAs('2442925281', '1234', 'op'); // v2.25-REALISTIC-ROSTER: usernames are national IDs now, not names
  const expected = TEST_ACCOUNTS.find(e => e.id === '2442925281');
  check('V244-28 fresh-machine operator login by username (server-resolved)', op.level === 'op' && op.accountId === '2442925281', JSON.stringify(op));
  check('V244-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(testScopes(expected)), 'scopes=' + JSON.stringify(op.scopes));
  const synced = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({n: (admin.roster || []).length, hasSalt: !!((admin.roster || []).find(function(r){ return r.id === '2442925281'; }) || {}).salt}); })()`);
    return s.n >= 14 && s.hasSalt === true;
  }, 15000, 'roster sync after operator login');
  check('V244-30 after operator login: roster synced (14) + entry has salt', synced, 'roster synced with token');
  const opUnlock = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId, username: admin.username}); })()`);
  check('V244-31 operator session keeps role/scopes (no regression)', opUnlock.level === 'op' && opUnlock.roleId === 'role-op', JSON.stringify(opUnlock));

  // ================= 7. L1 probe again (public status still clean) =================
  const st1 = await srvCall('/api/admin/status', null, null, true);
  check('V244-32 /api/admin/status still has no roster after all logins', st1.status === 200 && (st1.body || '').indexOf('"roster"') < 0, 'status=' + st1.status);

  // ================= 8. V8 regression (v2.4.4) =================
  // The exact V8 vector: a post with no accessKeys and a role with no
  // caps, as a record synced from another client would deliver them.
  // Written to the LS cache the way a sync would, reloaded through the
  // real load path, then the settings managers render — no throw, and
  // the AD form must render (it sits after renderPostsMgr in
  // renderSettingsManagers, so a throw there used to blank it).
  // NOTE: the AD form renders only for supervisor (renderAdSettings
  // returns early below levelRank 2), so log in as sup first — the
  // driver ends the operator section at level op.
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  const v8r = await evj(`(async function(){
    try {
      var ps = posts.slice(); ps.push({ id: 'post-v8-bad', name: 'پست خراب' });
      var rs = roles.slice(); rs.push({ id: 'role-v8-bad', name: 'نقش خراب' });
      localStorage.setItem(KEY_PST, kbCache.write(JSON.stringify(ps)));
      localStorage.setItem(KEY_ROL, kbCache.write(JSON.stringify(rs)));
      kbCache.reloadLocal(); /* reloadLocal is a kbCache method (not store) */
      var p = posts.find(function(x){ return x.id === 'post-v8-bad'; });
      var r = roles.find(function(x){ return x.id === 'role-v8-bad'; });
      var normed = !!p && Array.isArray(p.accessKeys) && p.accessKeys.length === 3 && !!r && Array.isArray(r.caps);
      renderSettingsManagers();
      var sel = document.getElementById('adTlsMode');
      var adOk = !!sel && Array.prototype.map.call(sel.options, function(o){ return o.value; }).join(',') === 'ldaps,starttls';
      posts = posts.filter(function(x){ return x.id !== 'post-v8-bad'; });
      roles = roles.filter(function(x){ return x.id !== 'role-v8-bad'; });
      await store._persistLocal();
      var gone = !posts.find(function(x){ return x.id === 'post-v8-bad'; }) && !roles.find(function(x){ return x.id === 'role-v8-bad'; });
      return JSON.stringify({ normed: normed, adOk: adOk, gone: gone, threw: false });
    } catch (e) { return JSON.stringify({ normed: false, adOk: false, gone: false, threw: true, err: String(e && e.message || e) }); }
  })()`);
  check('V244-40 V8 regression: malformed post/role from sync is normalized on load, settings render does not throw', sup3.level === 'sup' && v8r.normed === true && v8r.adOk === true && v8r.gone === true && v8r.threw === false, JSON.stringify({sup: sup3.level, ...v8r}));

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level >= 2 && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('did-fail-load', (e, code, desc) => { log('FAIL-LOAD ' + code + ' ' + desc); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); app.quit(); }
});
