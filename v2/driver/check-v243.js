// v2.4.3 checks: L1 (authenticated roster) + L4 (cache encryption).
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v243-results.json + v243-console.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v243');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v243-console.log';
const JSON_OUT = OUT + '/v243-results.json';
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
async function lsAudit() {
  return await evj(`(function(){
    var allow = ['kb-server-url-v3','kb-theme-v3','kb-actor-v3','kb-backup-last-v3','kb-cache-salt-v3','kb-admin-lock-v3'];
    var envCount = 0, total = 0, plainLeaks = [];
    var dump = '';
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i), v = localStorage.getItem(k) || '';
      total++; dump += v;
      if (allow.indexOf(k) >= 0) continue;
      if (v.charAt(0) === '{' && (v.indexOf('"v":1') >= 0 || v.indexOf('"v":2') >= 0)) { envCount++; continue; } /* v2.55-AUDIT: envelopes are v2 since v2.7 (template kbCache writes {v:2,iv,ct,tag}); the driver only recognised v1, so every value counted as a plaintext leak */
      if (v.length > 200) plainLeaks.push(k + ':' + v.length);
    }
    return JSON.stringify({ total: total, envCount: envCount, plainLeaks: plainLeaks,
      hasMarker: dump.indexOf('تست-رمزنگاری-243') >= 0, hasPilotName: dump.indexOf('حسین همدانی') >= 0,
      adminIsEnv: (function(){ var _b = localStorage.getItem('kb-admin-v3') || ''; return _b.indexOf('"v":1') >= 0 || _b.indexOf('"v":2') >= 0; })(), /* v2.55-AUDIT: v2 envelope (see above) */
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
  if (!SRV) { check('V243-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= 0. L1 probe: public status must not enumerate names =================
  const st0 = await srvCall('/api/admin/status', null, null, true);
  const st0Body = st0.body || '';
  check('V243-1 /api/admin/status (no token): 200 + hasSup, NO roster key', st0.status === 200 && st0Body.indexOf('"roster"') < 0 && st0Body.indexOf('hasSup') >= 0, 'status=' + st0.status + ' body=' + st0Body.slice(0, 160));
  check('V243-2 /api/admin/status (no token): no pilot name in body', st0Body.indexOf('حسین همدانی') < 0 && st0Body.indexOf('R-P01') < 0, st0Body.slice(0, 160));
  const ros0 = await srvCall('/api/admin/roster');
  check('V243-3 GET /api/admin/roster (no token): 401', ros0.status === 401, 'status=' + ros0.status);
  const rosB = await srvCall('/api/admin/roster', null, 'bogus-token-123');
  check('V243-4 GET /api/admin/roster (bogus token): 401', rosB.status === 401, 'status=' + rosB.status);

  // ================= 1. connect + supervisor login via the UI =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V243-5 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V243-6 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.ran, JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V243-7 supervisor session token issued', !!tok, 'token=' + String(tok).slice(0, 8) + '...');
  // v2.28: the 14 test accounts are seeded on the test server by setup_server;
  // the sup login only pulls them into the client — wait for the server side.
  const pushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length >= 14 && TEST_ACCOUNTS.every(function(e){ return r.body.roster.some(function(x){ return x.id === e.id; }); });
  }, 15000, 'roster push to server');
  check('V243-8 authenticated GET /api/admin/roster: 200 + 14 entries', pushed, 'roster from the test fixture');
  const ros = await srvCall('/api/admin/roster', null, tok);
  const rosHasHash = JSON.stringify(ros.body).indexOf('"hash"') >= 0 || JSON.stringify(ros.body).indexOf('"salt"') >= 0;
  check('V243-9 roster response carries no salt/hash', ros.status === 200 && !rosHasHash, 'keys=' + Object.keys((ros.body.roster || [])[0] || {}).join(','));

  // ================= 2. L4: cache is ciphertext after login =================
  // v2.4.3b: the bulk re-encryption runs in the background after login
  // (unlockCache defers it so the login stays fast) — poll for the steady
  // state instead of asserting immediately.
  const a1 = await waitForVal(async () => { const a = await lsAudit(); return (a.adminIsEnv && a.plainLeaks.length === 0 && !a.hasPilotName) ? a : null; }, 12000, 'LS fully encrypted after login');
  check('V243-10 after login: admin blob is an encrypted envelope', a1 && a1.adminIsEnv === true, a1 ? a1.adminStart : 'timeout waiting for LS envelopes');
  check('V243-11 after login: no plaintext data value in localStorage', a1 && a1.plainLeaks.length === 0, a1 ? 'leaks=' + JSON.stringify(a1.plainLeaks) + ' env=' + a1.envCount + '/' + a1.total : 'timeout waiting for LS envelopes');
  check('V243-12 after login: no pilot name in raw localStorage dump', a1 && a1.hasPilotName === false, a1 ? 'dump hasPilotName=' + a1.hasPilotName : 'timeout waiting for LS envelopes');
  const idb1 = await waitForVal(async () => { const d = await idbAudit(); const ks = Object.keys(d); const envs = ks.filter(k => (d[k] || '').indexOf('{"v":1') === 0 || (d[k] || '').indexOf('{"v":2') === 0); /* v2.55-AUDIT: v2 envelope */ return (ks.length === 7 && envs.length === 7) ? d : null; }, 12000, 'IDB envelopes after login');
  check('V243-13 after login: IndexedDB big collections are envelopes', !!idb1, JSON.stringify(idb1 || {}));

  // Marker ticket: in the cache + on the server, but NOT in the seed.
  const mk = await evj(`(async function(){
    var src = tickets[0];
    var t = JSON.parse(JSON.stringify(src));
    t.id = 't-v243-marker'; t.code = 'T-V243'; t.title = 'تست-رمزنگاری-243';
    tickets.push(t);
    store._persistLocal();
    await store.save();
    try { await v2IdbFlush(); } catch (e) {}
    return JSON.stringify({ count: tickets.length, has: !!tickets.find(function(x){ return x.id === 't-v243-marker'; }) });
  })()`);
  check('V243-14 marker ticket created locally', mk.has === true, 'tickets=' + mk.count);
  const srvHasMarker = await waitFor(async () => {
    const s = await srvCall('/api/state?token=' + encodeURIComponent(tok), null, null, true);
    return (s.body || '').indexOf('تست-رمزنگاری-243') >= 0;
  }, 15000, 'marker on server');
  check('V243-15 marker ticket synced to the server', srvHasMarker, 'server state has marker');

  // ================= 3. L4 property 1: reload WITHOUT login = ciphertext only =================
  // v2.95-AUDIT: was a fixed sleep(2000) then an immediate gate read — on a
  // loaded VM the boot+derive+decrypt+store.init() sequence exceeds 2s, so
  // V243-17 flaked (level='sup' restored but tickets not yet populated).
  // Poll the gate until the marker is back in memory (max 20s), driver-only.
  await win.loadURL(HTML);
  const gateWaited = await waitForVal(async () => {
    const g = await evj(`(function(){ return JSON.stringify({level: admin.level, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), keyNull: kbCache.key === null, markerInMem: !!tickets.find(function(x){ return x.id === 't-v243-marker'; })}); })()`);
    return (g && g.level === 'sup' && g.markerInMem === true) ? g : null;
  }, 20000, 'marker back in memory after restore');
  const gate0 = gateWaited || await evj(`(function(){ return JSON.stringify({level: admin.level, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), keyNull: kbCache.key === null, markerInMem: !!tickets.find(function(x){ return x.id === 't-v243-marker'; })}); })()`);
  const gate = gate0;
  check('V243-16 after reload (no login): session restores from a valid token (v2.28-SESSION-RESTORE)', gate.level === 'sup' && gate.keyNull === false && gate.dlgOpen === false, JSON.stringify(gate)); /* v2.55-AUDIT: the old expectation (locked after reload) predates v2.28 session restore — boot validates the <30min token server-side, derives the cache key from it and unlocks by design */
  check('V243-17 after reload (no login): marker back in memory after restore', gate.markerInMem === true, 'markerInMem=' + gate.markerInMem);
  const a2 = await lsAudit();
  check('V243-18 after reload (no login): admin blob still an envelope', a2.adminIsEnv === true, a2.adminStart);
  check('V243-19 after reload (no login): no plaintext data value in localStorage', a2.plainLeaks.length === 0, 'leaks=' + JSON.stringify(a2.plainLeaks));
  check('V243-20 after reload (no login): no marker / pilot name in raw dump', a2.hasMarker === false && a2.hasPilotName === false, 'marker=' + a2.hasMarker + ' pilotName=' + a2.hasPilotName);
  const lockedRead = await ev(`(function(){ return String(kbCacheRead(localStorage.getItem('kb-admin-v3'))); })()`);
  check('V243-21 after reload (no login): kbCacheRead of the admin blob is null', lockedRead === 'null', 'read=' + lockedRead);

  // ================= 4. L4 property 2: login again -> data back, offline work OK =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1200);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V243-22 second login as supervisor via UI', sup2.level === 'sup' && sup2.ran, JSON.stringify(sup2));
  const back = await evj(`(function(){ return JSON.stringify({marker: !!tickets.find(function(x){ return x.id === 't-v243-marker'; }), users: users.length, tickets: tickets.length}); })()`);
  check('V243-23 after re-login: marker ticket is back (decrypted)', back.marker === true, JSON.stringify(back));
  // Offline edit: change the marker locally, persist, stays encrypted.
  const edit = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 't-v243-marker'; });
    if (t) { t.title = 'تست-رمزنگاری-243-ویرایش'; store._persistLocal(); }
    return JSON.stringify({ edited: !!t, title: t ? t.title : '' });
  })()`);
  check('V243-24 offline edit after re-login works', edit.edited === true && edit.title === 'تست-رمزنگاری-243-ویرایش', JSON.stringify(edit));
  const a3 = await lsAudit();
  check('V243-25 after re-login + edit: cache still fully encrypted', a3.plainLeaks.length === 0 && a3.hasPilotName === false && a3.adminIsEnv === true, 'leaks=' + JSON.stringify(a3.plainLeaks) + ' env=' + a3.envCount);

  // ================= 5. L4 property 3: lock drops the key =================
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(400);
  const lk = await evj(`(function(){ return JSON.stringify({level: admin.level, keyNull: kbCache.key === null, readNull: kbCacheRead(localStorage.getItem('kb-admin-v3')) === null}); })()`);
  check('V243-26 lock(): level none + cache key null + blob unreadable', lk.level === 'none' && lk.keyNull === true && lk.readNull === true, JSON.stringify(lk));
  const a4 = await lsAudit();
  check('V243-27 after lock: localStorage still ciphertext only', a4.plainLeaks.length === 0 && a4.hasPilotName === false, 'leaks=' + JSON.stringify(a4.plainLeaks));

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
  // v2.28: the old R-P02 demo operator is gone with the pilot roster; the
  // fixture's realistic operator (2442925281, role-op, all 28 units) is the
  // fresh-machine login subject now — same assertions, real account.
  const op = await loginAs('2442925281', '1234', 'op');
  const expected = TEST_ACCOUNTS.find(e => e.id === '2442925281');
  check('V243-28 fresh-machine operator login by username (server-resolved)', op.level === 'op' && op.accountId === '2442925281', JSON.stringify(op));
  check('V243-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(testScopes(expected)), 'scopes=' + JSON.stringify(op.scopes));
  const synced = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({n: (admin.roster || []).length, hasSalt: !!((admin.roster || []).find(function(r){ return r.id === '2442925281'; }) || {}).salt}); })()`);
    return s.n >= 14 && s.hasSalt === true;
  }, 15000, 'roster sync after operator login');
  check('V243-30 after operator login: roster synced (14) + entry has salt', synced, 'roster synced with token');
  const opUnlock = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId, username: admin.username}); })()`);
  check('V243-31 operator session keeps role/scopes (no regression)', opUnlock.level === 'op' && opUnlock.roleId === 'role-op', JSON.stringify(opUnlock));

  // ================= 7. L1 probe again (public status still clean) =================
  const st1 = await srvCall('/api/admin/status', null, null, true);
  check('V243-32 /api/admin/status still has no roster after all logins', st1.status === 200 && (st1.body || '').indexOf('"roster"') < 0, 'status=' + st1.status);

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
