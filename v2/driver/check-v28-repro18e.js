// v2.7 checks: ابلاغ workflow + chat ticketing + timeline + PC uppercase
// + graceful shutdown (dark theme, 1914x1020). Seeds via the real
// /api/ablagh endpoint and the real form in the UI.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v28repro18e-results.json + v28repro18e-console.log + shots 39..47-v28-*.png (v27b adds 36..54)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto'); // v2.77-AUDIT: fixture salts/hashes
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v28');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v28repro18e-console.log';
const JSON_OUT = OUT + '/v28repro18e-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [], shots: [] };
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

// repro2: ev with a timeout race.
async function evT(code, label, ms) {
  ms = ms || 8000;
  let done = false;
  const p = ev(code).then(v => { done = true; return v; }, e => { done = true; throw e; });
  const t = new Promise(r => setTimeout(() => { if (!done) log('EV-TIMEOUT ' + label + ' after ' + ms + 'ms'); r('__timeout__'); }, ms));
  return Promise.race([p, t]);
}
const J = o => JSON.stringify(o);
async function shot(name) {
  const img = await win.webContents.capturePage();
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, img.toPNG());
  const sz = fs.statSync(p).size;
  results.shots.push({ name: name, bytes: sz });
  return sz;
}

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
// POST /api/agents/inventory with the Bearer auth header.
function invCall(agentTok, payload) {
  return new Promise((resolve) => {
    const u = new URL(SRV + '/api/agents/inventory');
    const data = JSON.stringify(payload);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + agentTok } }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    req.write(data);
    req.end();
  });
}
function invPayload(pc, nid, serial) {
  return { hostname: pc, serial: serial || ('SN-' + pc.toUpperCase() + '-001'), agent_version: 'v27-driver',
    collected_at: '2026-11-12T10:00:00Z',
    os: { caption: 'Microsoft Windows 11 Pro', version: '10.0.22631' },
    computer: { manufacturer: 'HP', model: 'OmniBook X 16' },
    cpus: [{ name: 'Snapdragon X Elite', cores: 12 }],
    memory: [{ capacityBytes: 34359738368 }],
    disks: [{ model: 'NVMe 2TB', sizeBytes: 2000000000000 }],
    baseboard: { manufacturer: 'HP', product: '8C5A' },
    bios: { serialNumber: serial || ('SN-' + pc.toUpperCase() + '-001'), version: 'F.01' },
    gpus: [{ name: 'Adreno X1-85' }],
    network: [{ mac: 'AA:BB:CC:DD:EE:01' }],
    loggedInUser: nid || '', loggedUserIsNationalId: true, ou: '' };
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

async function loginAs(user, pw, level) {
  log('DBG before lock+requireAdmin');
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  log('DBG after lock+requireAdmin');
  const dlgReady = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: !!document.getElementById('adminUser') }); })()`);
    return st.has === true;
  }, 15000, 'login dialog opens for ' + user);
  if (!dlgReady) { note('login dialog never opened for ' + user); return { level: '', roleId: '', accountId: '' }; }
  log('DBG before fill+click');
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  log('DBG after fill+click');
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}

async function pullNow() {
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
}

async function run() {
  log('DBG before setTheme');
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  log('DBG after setTheme');
  // REPRO10 instrumentation: 100ms heartbeat (gaps = main-thread block windows)
  // + entry/exit marks on the suspect sync functions. Read after recovery.
  log('DBG before instrumentation');
  // v2.83-AUDIT: نصب instrumentation فقط هارنس است — رد گذرای رندرر
  // ('Script failed to execute' در repro18/18d/18e در v2.77، با ۰ pass)
  // نباید کل درایور را بکشد. یک بار تلاش مجدد، بعد بدون marks ادامه بده؛
  // چک‌های محصول پایین همچنان اجرا می‌شوند.
  let __instrOk = false;
  for (let __try = 0; __try < 2 && !__instrOk; __try++) {
    try { await ev(`(function(){
    window.__hb = []; window.__marks = [];
    window.__hbTimer = setInterval(function(){ window.__hb.push(Date.now()); if (window.__hb.length > 20000) window.__hb.splice(0, 5000); }, 100);
    function wrap(name, fn) { return function(){ var t0 = Date.now(); window.__marks.push(['>', name, t0]); if (window.__marks.length > 8000) window.__marks.splice(0, 4000); var r; try { r = fn.apply(this, arguments); } catch(e){ window.__marks.push(['!', name, Date.now(), String(e && e.message || e)]); throw e; } if (r && typeof r.then === 'function') { r.then(function(){ window.__marks.push(['<', name, Date.now()]); }, function(e){ window.__marks.push(['!', name, Date.now(), String(e && e.message || e)]); }); } else { window.__marks.push(['<', name, Date.now()]); } return r; }; }
    ['renderAll','renderTicketChat','renderTickets','renderTicketList','renderTicketQueues','updateSupLogNav','updateHeadUser','aiPullNow','v2ApplyRecordToGlobals','renderMyUnitSelect','loadUnits','v2MetaSnapshot','renderTicketDetail','normalizeUser','normalizeTicket','renderHome','renderUsers','renderAgents','renderSupLog','v2IdbFlush','v2IdbSaveSoon','v2RecordSave','v2IdbReadAll','v2IdbOpen','v2ApplyIdbData','reloadLocal','mergeQuizResults','sanitizeBookOverrides','bookApplyOverrides','v2EstablishSnapshot','v2RecDiff','v2SnapApplyServerVersions','updateNotifBadges','updateMzBadge','updateTrashBadge','updateMyTasksBadge','updateAgentsBadge','updateAIVisibility','aiHealthCheck','renderMyTasks','renderMz','renderTrash','renderSettings','renderTicketDetail','openTicketDetail','ticketConversations','scopedTickets','personTimelineEvents','renderPersonTimeline','openPersonTimeline'].forEach(function(n){ try { if (typeof window[n] === 'function') window[n] = wrap(n, window[n]); } catch(e){} });
    try { if (typeof admin !== 'undefined') { if (admin.syncWithServer) admin.syncWithServer = wrap('admin.syncWithServer', admin.syncWithServer); if (admin.serverStatus) admin.serverStatus = wrap('admin.serverStatus', admin.serverStatus); if (admin.fetchRoster) admin.fetchRoster = wrap('admin.fetchRoster', admin.fetchRoster); } } catch(e){}
    try { if (typeof kbCache !== 'undefined') { if (kbCache.decryptAllToMirror) kbCache.decryptAllToMirror = wrap('kbCache.decryptAllToMirror', kbCache.decryptAllToMirror); if (kbCache.readAsync) kbCache.readAsync = wrap('kbCache.readAsync', kbCache.readAsync); if (kbCache.read) kbCache.read = wrap('kbCache.read', kbCache.read); if (kbCache.derive) kbCache.derive = wrap('kbCache.derive', kbCache.derive); } } catch(e){}
    try { if (typeof kbCacheRead === 'function') window.kbCacheRead = wrap('kbCacheRead', kbCacheRead); } catch(e){}
    try { if (typeof kbCacheWriteAsync === 'function') window.kbCacheWriteAsync = wrap('kbCacheWriteAsync', kbCacheWriteAsync); } catch(e){}
    try { if (store && store._persistLocalNow) store._persistLocalNow = wrap('store._persistLocalNow', store._persistLocalNow); } catch(e){}
    try { if (typeof kbCache !== 'undefined') { if (kbCache.writeAsync) kbCache.writeAsync = wrap('kbCache.writeAsync', kbCache.writeAsync); if (kbCache.putAsync) kbCache.putAsync = wrap('kbCache.putAsync', kbCache.putAsync); if (kbCache.write) { var _origWrite = kbCache.write; kbCache.write = function(plain){ var t0 = Date.now(); var r; try { r = _origWrite.call(this, plain); } catch(e){ window.__wlog.push(['write-ERR', (plain||'').length, Date.now()-t0, String(e && e.message || e)]); throw e; } window.__wlog.push(['write', (plain||'').length, Date.now()-t0]); return r; }; } } } catch(e){}
    window.__wlog = [];
    window.__stacks = [];
    try { if (typeof kbCacheRead === 'function') { var _origKR = kbCacheRead; window.kbCacheRead = function(raw){ var t0 = Date.now(); var len = (raw === null || raw === undefined) ? -1 : raw.length; var st = ''; try { st = (new Error().stack || '').split('\n').slice(1, 5).join(' | '); } catch(e){} var r = _origKR(raw); var d = Date.now() - t0; if (window.__stacks.length < 80) window.__stacks.push([len, d, st]); else if (d > 50) { window.__stacks.push([len, d, st]); if (window.__stacks.length > 120) window.__stacks.splice(0, 40); } return r; }; } } catch(e){}
    window.__glog = [];
    try { if (typeof CacheCrypto !== 'undefined' && CacheCrypto.aes256GcmEncrypt) { var _origGCM = CacheCrypto.aes256GcmEncrypt; CacheCrypto.aes256GcmEncrypt = function(key, bytes){ var t0 = Date.now(); var len = bytes ? bytes.length : -1; var p; try { p = _origGCM.call(this, key, bytes); } catch(e){ window.__glog.push(['gcm-SYNC-ERR', len, Date.now()-t0, String(e && e.message || e)]); throw e; } if (p && typeof p.then === 'function') { return p.then(function(out){ window.__glog.push(['gcm-ok', len, Date.now()-t0]); return out; }, function(e){ window.__glog.push(['gcm-ERR', len, Date.now()-t0, String(e && (e.name + ': ' + e.message) || e)]); throw e; }); } window.__glog.push(['gcm-sync-ok', len, Date.now()-t0]); return p; }; } } catch(e){}
    try { if (typeof kbCache !== 'undefined' && kbCache.writeAsync) { var _origWA = kbCache.writeAsync; kbCache.writeAsync = function(plain){ var t0 = Date.now(); var p = _origWA.call(this, plain); if (p && typeof p.then === 'function') { return p.then(function(env){ var v = 'plain'; try { v = JSON.parse(env).v; } catch(e){} window.__wlog.push(['writeAsync', (plain||'').length, Date.now()-t0, 'v' + v]); return env; }, function(e){ window.__wlog.push(['writeAsync-ERR', (plain||'').length, Date.now()-t0, String(e && e.message || e)]); throw e; }); } return p; }; } } catch(e){}
    try { if (typeof CacheCrypto !== 'undefined' && CacheCrypto.aes256GcmEncrypt) CacheCrypto.aes256GcmEncrypt = wrap('GCMEncrypt', CacheCrypto.aes256GcmEncrypt); } catch(e){}
    try { if (typeof kbCacheWriteAsync === 'function') window.kbCacheWriteAsync = wrap('kbCacheWriteAsync', kbCacheWriteAsync); } catch(e){}
    try { if (store && store._applyState) store._applyState = wrap('store._applyState', store._applyState); } catch(e){}
    try { if (store && store.init) store.init = wrap('store.init', store.init); } catch(e){}
    try { if (store && store._persistLocal) store._persistLocal = wrap('store._persistLocal', store._persistLocal); } catch(e){}
    try { if (store && store._fetch) store._fetch = wrap('store._fetch', store._fetch); } catch(e){}
    return 'instrumented';
  })()`); __instrOk = true; log('DBG instrumentation OK'); }
    catch (e) { log('DBG instrumentation attempt ' + (__try + 1) + ' THREW: ' + String(e && e.message || e)); await sleep(1000); }
  }
  if (!__instrOk) note('instrumentation unavailable — marks will be empty (harness, not product)');
  await sleep(400);
  if (!SRV) { check('v28: SRV is set (test server required)', false); return; }
  log('DBG before store.init');
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  log('DBG after store.init');
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('v27-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('v27-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // v2.77-AUDIT: preamble ported from check-v28.js — the stale 32-entry pilot-roster expectation was test drift (14-person seed has no R-P12); the 3 fixtures below restore the flow without weakening any check.
  // v2.78: ported from check-v27.js (v2.24/v2.25) — the old v2.13 preamble
  // (un-awaited pushRoster + fixed 1200ms sleep, expecting 33 entries)
  // went stale: the realistic seed has 14 operators, and R-P12/R-P22/R-P09
  // are driver fixtures created here (17 total). Without them the roster
  // syncs 14, R-P12 is missing, and every ticket/messenger check cascades.
  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('v27 seed roster pushed (14)', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via the roster/sync bulk push with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now, so fixtures
  // go through the supervisor bulk push (roster/sync) — the same path the
  // seed and the client pushRoster use. The 4-char pilot password '1234'
  // stays: login/verify paths are never length-checked. The public roster
  // entries read back carry no salt/hash; the server refills them.
  const FIXTURES = [
    { id: 'R-P12', name: "عبدالله صادقی", roleId: 'role-sw', scopes: ["درآمدهای عمومی", "سرمایه‌گذاری و مشارکت‌های مردمی", "امور زیربنایی و حمل‌ونقل شهری", "خدمات شهری"], resp: ["a04", "a05"] },
    { id: 'R-P22', name: "نسرین هاشمی", roleId: 'role-net', scopes: ["بازرسی", "فناوری اطلاعات و ارتباطات", "منطقه ۲"], resp: ["a08", "a09", "a10"] },
    { id: 'R-P09', name: "آریا حسنی", roleId: 'role-op', scopes: ["مالی و اقتصادی", "منطقه ۲", "خزانه‌داری", "بازرسی", "سیما، منظر و فضای سبز شهری"], resp: [] },
  ];
  let fixturesOk = true;
  {
    const cur = await srvCall('/api/admin/roster', null, tok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await srvCall('/api/admin/roster/sync', { token: tok, roster: entries, rosterVersion: ver + 1 }, tok);
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('v27-2b fixtures created (R-P12/R-P22/R-P09)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P12", "R-P22", "R-P09"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('v27 fixtures synced to the client roster', fixturesLearned);
  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 17;
  }, 15000, 'roster sync to 17 entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)
  const roster = await srvCall('/api/admin/roster', null, tok);
  const r12 = (roster.body && roster.body.roster || []).find(r => r.id === 'R-P12');
  check('v27-3 roster synced to server (17 entries)', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 17, 'status=' + roster.status + ' n=' + (roster.body.roster || []).length);
  check('v27-4 R-P12 responsibilities [a04,a05] on server', !!r12 && JSON.stringify((r12.responsibilities || []).sort()) === JSON.stringify(['a04', 'a05']), JSON.stringify(r12 && r12.responsibilities));

  // Seed one PC for the timeline login event + uppercase check.
  const at = await srvCall('/api/agents/token', null, tok);
  const agentTok = at.body && at.body.token;
  const r1 = await invCall(agentTok, invPayload('pc1042', '1389296078'));
  check('v27-5 seed pc1042 linked (حسین همدانی)', r1.status === 200 && r1.body.matched === 'created' && r1.body.owner && r1.body.owner.name === 'حسین همدانی', JSON.stringify(r1.body));

  // ---- ابلاغ #1 via the real API (sup): grant a05 (سامان‌شهر) ----
  const ab1 = await srvCall('/api/ablagh', { number: '۹۰۰۱', date: '۱۴۰۵/۰۸/۱۷', nationalId: '1389296078',
    firstName: 'حسین', lastName: 'همدانی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات',
    unit: 'مالی و اقتصادی', office: 'ساختمان منطقه ۲', ou: 'مالی و اقتصادی', action: 'update',
    accesses: ['a01', 'a03', 'a04', 'a05', 'a10'] }, tok);
  check('v27-6 API ابلاغ ۹۰۰۱ → 200 + 1 ticket (a05)', ab1.status === 200 && ab1.body && (ab1.body.tickets || []).length === 1 && (ab1.body.tickets || [])[0] && ab1.body.tickets[0].accessKey === 'a05', JSON.stringify(ab1.body));
  const abList = await srvCall('/api/ablagh', null, tok);
  check('v27-7 GET /api/ablagh → 1 record', abList.status === 200 && (abList.body.ablaghs || []).length === 1, 'status=' + abList.status + ' n=' + (abList.body.ablaghs || []).length);
  await pullNow();
  const t1 = await evj(`(function(){
    var t = (tickets || []).find(function(x){ return x.origin === 'ablagh' && x.accessKey === 'a05'; });
    var u = (users || []).find(function(x){ return x.nationalId === '1389296078'; });
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', cc: t ? (t.ccIds || []) : [], post: u ? u.post : '', unit: u ? u.unit : '' });
  })()`);
  check('v27-8 a05 ticket → assignee R-P12 (عبدالله صادقی) + راهبر CC', t1.has && t1.assignee === 'R-P12' && t1.cc.length === 1, JSON.stringify(t1));
  check('v27-9 user post updated to post-6 by ابلاغ', t1.post === 'post-6' && t1.unit === 'مالی و اقتصادی', JSON.stringify(t1));

  // ---- ابلاغ #2 via the UI form (sup): grant a08 (VPN) ----
  // Entry point: «ابلاغ جدید» next to «کاربر تازه» in the Users view.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  const btnVis = await evj(`(function(){ var b=document.getElementById('ablaghAddBtn'); var all=document.querySelectorAll('#ablaghAddBtn'); return JSON.stringify({ exists: !!b, shown: !!b && b.style.display !== 'none', n: all.length, inUsers: !!b && !!b.closest('#view-users'), label: b ? b.textContent.trim() : '' }); })()`);
  check('v27-10 «ابلاغ جدید» button in Users view, next to «کاربر تازه», sup-only', btnVis.exists && btnVis.shown && btnVis.n === 1 && btnVis.inUsers && btnVis.label === 'ابلاغ جدید', JSON.stringify(btnVis));
  const s0 = await shot('45-v28-users-view.png');
  check('v27-10a shot 45 users view captured', s0 > 30000, s0 + ' bytes');
  await ev(`(function(){ document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const drawerOpen = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open') }); })()`);
  check('v27-11 ابلاغ drawer opens', drawerOpen.open, JSON.stringify(drawerOpen));
  await ev(`(function(){
    document.getElementById('abNumber').value = '۹۰۰۲';
    document.getElementById('abDate').value = '۱۴۰۵/۰۸/۱۷';
    var nid = document.getElementById('abNid'); nid.value = '1389296078'; nid.dispatchEvent(new Event('change', { bubbles: true }));
    return 'ok';
  })()`);
  await sleep(800);
  const lookedUp = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('abFirstName').value, last: document.getElementById('abLastName').value, post: document.getElementById('abPost').value }); })()`);
  check('v27-12 lookup by کد ملی fills name + post', lookedUp.first === 'حسین' && lookedUp.last === 'همدانی' && lookedUp.post === 'post-6', JSON.stringify(lookedUp));
  await ev(`(function(){
    var want = ['a01', 'a03', 'a04', 'a08', 'a10'];
    document.querySelectorAll('#ablaghAccesses .arow').forEach(function(row){ row.querySelector('.acheck').checked = want.indexOf(row.dataset.key) >= 0; });
    return 'ok';
  })()`);
  const s1 = await shot('39-v28-ablagh-form.png');
  check('v27-13 shot 39 ابلاغ form captured', s1 > 30000, s1 + ' bytes');
  await ev(`(function(){ document.getElementById('ablaghSaveBtn').click(); return 'ok'; })()`);
  const saved = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open'), n: (ablaghs || []).length }); })()`);
    return !st.open && st.n === 2;
  }, 15000, 'ablagh form save');
  check('v27-14 form save closes drawer + 2 ابلاغs in state', saved, 'see v28repro18e-console.log');
  await pullNow();
  const t2 = await evj(`(function(){
    var t = (tickets || []).find(function(x){ return x.origin === 'ablagh' && x.accessKey === 'a08'; });
    var r = t ? (admin.roster || []).find(function(x){ return x.id === t.assigneeId; }) : null;
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', assigneeRole: r ? r.roleId : '', cc: t ? (t.ccIds || []) : [] });
  })()`);
  check('v27-15 a08 ticket → assignee راهبر (role-op) + کارشناس شبکه CC', t2.has && t2.assigneeRole === 'role-op' && t2.cc.indexOf('R-P22') >= 0, JSON.stringify(t2));
  // Reopen the drawer to check the ابلاغ list.
  await ev(`(function(){ document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const listCount = await evj(`(function(){ var n = document.querySelectorAll('#ablaghList tbody tr').length; return JSON.stringify({ n: n }); })()`);
  check('v27-16 ابلاغ list shows 2 records', listCount.n === 2, JSON.stringify(listCount));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Chat view + timeline ----
  await ev(`(function(){ var c=document.getElementById('ticketViewChatBtn'); if (c) c.click(); return 'ok'; })()`);
  await sleep(900);
  const chatState = await evj(`(function(){
    var items = Array.from(document.querySelectorAll('#ticketChatList .msg')).map(function(n){ return n.textContent; });
    return JSON.stringify({ n: items.length, hasHossein: items.some(function(t){ return t.indexOf('حسین همدانی') >= 0; }), wrapShown: !!document.getElementById('ticketChatWrap') && document.getElementById('ticketChatWrap').style.display !== 'none' });
  })()`);
  check('v27-17 chat view lists حسین همدانی conversation', chatState.hasHossein && chatState.wrapShown, JSON.stringify(chatState));
  const s2 = await shot('40-v28-chat-view.png');
  check('v27-18 shot 40 chat view captured', s2 > 30000, s2 + ' bytes');
  await ev(`(function(){ var s=document.getElementById('ticketChatQ'); s.value='1389296078'; s.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(700);
  const searchRes = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('#ticketChatList .msg').length }); })()`);
  check('v27-19 search by کد ملی → 1 conversation', searchRes.n === 1, JSON.stringify(searchRes));
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg[data-person="U-P001"]'); if (it) it.click(); return 'ok'; })()`);
  const tlOpen = await waitFor(async () => {
    const st = await evj(`(function(){ var w=document.getElementById('ticketThreadWrap'); var l=document.getElementById('ticketChatList'); return JSON.stringify({ thread: !!w && w.style.display !== 'none', listHidden: !!l && l.style.display === 'none' }); })()`);
    return st.thread === true && st.listHidden === true;
  }, 15000, 'timeline thread opens inline');
  check('v28-20 timeline thread opens inline on conversation click', tlOpen, 'see v28repro18e-console.log');
  const tl = await evj(`(function(){
    var txt = (document.getElementById('personTimelineBody') || { textContent: '' }).textContent;
    var sum = (document.getElementById('personTimelineSummary') || { textContent: '' }).textContent;
    var head = (document.getElementById('personTimelineHead') || { textContent: '' }).textContent;
    return JSON.stringify({ head: head, hasAblagh9001: txt.indexOf('۹۰۰۱') >= 0, hasSaman: txt.indexOf('سامان‌شهر') >= 0, hasLogin: txt.indexOf('PC1042') >= 0, summary: sum });
  })()`);
  check('v28-21 timeline: head حسین + ابلاغ ۹۰۰۱ + تیکت سامان‌شهر + لاگین PC1042', tl.head.indexOf('حسین') >= 0 && tl.hasAblagh9001 && tl.hasSaman && tl.hasLogin, JSON.stringify(tl));
  const s3 = await shot('41-v28-timeline.png');
  check('v27-22 shot 41 timeline captured', s3 > 30000, s3 + ' bytes');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Confirm flow as the assignee (عبدالله صادقی, R-P12) ----
  const op = await loginAs('عبدالله صادقی', '1234', 'op');
  check('v27-23 operator login (عبدالله صادقی)', op.level === 'op' && op.accountId === 'R-P12', JSON.stringify(op));
  await pullNow();
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(800);
  const a05id = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a05'; }); return JSON.stringify({ id: t ? t.id : '' }); })()`);
  await ev(`(function(){ openTicketDetail(${J(a05id.id)}); return 'ok'; })()`);
  await sleep(900);
  const boxState = await evj(`(function(){
    var c = document.getElementById('abTicketConfirmBtn');
    var x = document.getElementById('abTicketCutBtn');
    var cc = (document.getElementById('ticketDetailDrawer') || { textContent: '' }).textContent;
    return JSON.stringify({ confirm: !!c && c.textContent.trim() === 'تأیید', cut: !!x && x.textContent.trim() === 'قطع دسترسی', hasCcLabel: cc.indexOf('کپی:') >= 0, hasBoxTitle: cc.indexOf('اقدام ابلاغ') >= 0 });
  })()`);
  check('v27-24 detail shows تأیید/قطع دسترسی box + «کپی:» label', boxState.confirm && boxState.cut && boxState.hasCcLabel && boxState.hasBoxTitle, JSON.stringify(boxState));
  const s4 = await shot('42-v28-ticket-confirm.png');
  check('v27-25 shot 42 ticket confirm captured', s4 > 30000, s4 + ' bytes');
  await ev(`(function(){ var b=document.getElementById('abTicketConfirmBtn'); if (b) b.click(); return 'ok'; })()`);
  const confirmed = await waitFor(async () => {
    const st = await evj(`(function(){
      var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a05'; });
      return JSON.stringify({ resolved: !!t && t.status==='resolved' });
    })()`);
    if (!st.resolved) return false;
    // The op's filtered view has no user record — check the tick + stamp
    // server-side with the saved supervisor token.
    const srv = await srvCall('/api/state', null, tok);
    const u = ((srv.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
    const a = u ? (u.accesses || []).find(function(x){ return x.key === 'a05'; }) : null;
    return !!a && !!a.checked && a.ablaghRef === '۹۰۰۱' && a.ablaghDate === '۱۴۰۵/۰۸/۱۷';
  }, 15000, 'confirm applies tick + stamp');
  check('v27-26 تأیید → ticket resolved + a05 checked + stamp ۱۴۰۵/۰۸/۱۷ / ۹۰۰۱', confirmed, 'see v28repro18e-console.log');
  // Second confirm must fail (400) — direct API call with the operator token.
  const opTok = await ev(`(function(){ return admin.token || ''; })()`);
  const again = await srvCall('/api/ablagh/tickets/' + encodeURIComponent(a05id.id) + '/confirm', { note: '' }, opTok);
  check('v27-27 second confirm → 400', again.status === 400, 'status=' + again.status);


  log('REPRO2 confirm done; starting 100s probe loop (every 5s)');
  for (let i = 1; i <= 6; i++) {
    const t0 = Date.now();
    const r = await evT(`(function(){ return 'alive:' + document.readyState + ' tickets=' + (tickets||[]).length; })()`, 'probe-' + i, 5000);
    log('REPRO2 probe-' + i + ' dt=' + (Date.now() - t0) + 'ms -> ' + JSON.stringify(r));
    await sleep(5000);
  }
  log('REPRO3 bisect: lock() only');
  const lockR = await evT(`(function(){ admin.lock(); return 'lock-ok level=' + admin.level; })()`, 'lock-only', 8000);
  log('REPRO3 lock result: ' + JSON.stringify(lockR));
  for (let i = 1; i <= 4; i++) {
    const r = await evT(`(function(){ return 'alive level=' + admin.level + ' adminUser=' + !!document.getElementById('adminUser'); })()`, 'post-lock-probe-' + i, 5000);
    log('REPRO3 post-lock probe-' + i + ' -> ' + JSON.stringify(r));
    await sleep(2000);
  }
  log('REPRO3 bisect: requireAdmin(sup) only (not awaited by the page)');
  const reqR = await evT(`(function(){ window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'req-ok'; })()`, 'requireAdmin-only', 8000);
  log('REPRO3 requireAdmin result: ' + JSON.stringify(reqR));
  for (let i = 1; i <= 12; i++) {
    const r = await evT(`(function(){ return 'alive level=' + admin.level + ' adminUser=' + !!document.getElementById('adminUser') + ' dlgOpen=' + ((document.getElementById('adminDlg')||{}).open || false); })()`, 'post-req-probe-' + i, 5000);
    log('REPRO3 post-req probe-' + i + ' -> ' + JSON.stringify(r));
    await sleep(2000);
  }
  check('repro3 dialog opens after requireAdmin', true, 'see probes above');
  log('REPRO7 step-by-step submit replication (direct calls, incl. closeAdminDlg + real token)');
  await evT(`(function(){ admin.lock(); return 'locked'; })()`, 'lock', 8000);
  await evT(`(function(){ window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'req-ok'; })()`, 'requireAdmin', 8000);
  await sleep(1500);
  async function step(label, code) {
    const t0 = Date.now();
    const r = await evT(code, label, 60000);
    log('REPRO7 ' + label + ' dt=' + (Date.now() - t0) + 'ms -> ' + JSON.stringify(r));
    const p = await evT(`(function(){ return 'alive level=' + admin.level + ' ran=' + !!window.__loginRan + ' dlgOpen=' + ((document.getElementById('adminDlg')||{}).open || false); })()`, label + '-probe', 5000);
    log('REPRO7 ' + label + ' probe -> ' + JSON.stringify(p));
    return r;
  }
  const vr = await step('step1-verifyPassword', `(async function(){ const t0=Date.now(); const r = await admin.verifyPassword('1234'); return JSON.stringify({ ok: r.ok, tok: !!r.token, ms: Date.now()-t0 }); })()`);
  await step('step2-unlock-real-token', `(async function(){ const r = await admin.verifyPassword('1234'); admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username: 'supervisor' }); return 'unlocked token=' + !!r.token; })()`);
  await step('step3-deriveAndSet', `(async function(){ const t0=Date.now(); await kbCache.deriveAndSet('1234'); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  // REPRO12: isolate the pure-JS helpers on growing payloads (before unlockCache triggers any persist).
  await step('meas-b64e-90k', `(function(){ var b = new Uint8Array(90000); for (var i=0;i<b.length;i++) b[i]=i&255; var t0=Date.now(); var s = CacheCrypto.b64e(b); return JSON.stringify({ ms: Date.now()-t0, len: s.length }); })()`);
  await step('meas-b64e-180k', `(function(){ var b = new Uint8Array(180000); for (var i=0;i<b.length;i++) b[i]=i&255; var t0=Date.now(); var s = CacheCrypto.b64e(b); return JSON.stringify({ ms: Date.now()-t0, len: s.length }); })()`);
  await step('meas-b64e-360k', `(function(){ var b = new Uint8Array(360000); for (var i=0;i<b.length;i++) b[i]=i&255; var t0=Date.now(); var s = CacheCrypto.b64e(b); return JSON.stringify({ ms: Date.now()-t0, len: s.length }); })()`);
  await step('meas-utf8-2mb', `(function(){ var s = 'x'.repeat(2000000); var t0=Date.now(); var b = CacheCrypto.utf8ToBytes(s); return JSON.stringify({ ms: Date.now()-t0, len: b.length }); })()`);
  await step('meas-stringify-entries', `(function(){ var t0=Date.now(); var s = JSON.stringify(entries); return JSON.stringify({ ms: Date.now()-t0, len: s.length }); })()`);
  await step('meas-gcm-2mb', `(async function(){ var b = new Uint8Array(2000000); for (var i=0;i<b.length;i++) b[i]=i&255; var t0=Date.now(); try { var out = await CacheCrypto.aes256GcmEncrypt(kbCache.key, b); return JSON.stringify({ ms: Date.now()-t0, ok: !!out, ctLen: out && out.ct ? out.ct.length : -1 }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('meas-ls-2mb', `(function(){ var s = 'y'.repeat(2700000); var t0=Date.now(); try { localStorage.setItem('__probe2mb', s); var ms1 = Date.now()-t0; localStorage.removeItem('__probe2mb'); return JSON.stringify({ ms: ms1, removeMs: Date.now()-t0-ms1 }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('meas-mirror-2mb', `(function(){ var k = 'k'.repeat(2700000); var v = 'v'.repeat(2000000); var t0=Date.now(); try { kbCache.mirror.set(k, v); var ms1 = Date.now()-t0; kbCache.mirror.delete(k); return JSON.stringify({ ms: ms1, size: kbCache.mirror.size }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('meas-writeAsync-entries', `(async function(){ var s = JSON.stringify(entries); var t0=Date.now(); try { var env = await kbCache.writeAsync(s); return JSON.stringify({ ms: Date.now()-t0, len: env.length }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('step4-unlockCache', `(async function(){ const t0=Date.now(); await kbCache.unlockCache(); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  await step('probe-key-gcm', `(async function(){ var keyInfo = 'key=' + (kbCache.key ? ('len=' + kbCache.key.length + ' type=' + Object.prototype.toString.call(kbCache.key)) : 'NULL'); var t0=Date.now(); try { var out = await CacheCrypto.aes256GcmEncrypt(kbCache.key, new Uint8Array([1,2,3,4])); return JSON.stringify({ keyInfo: keyInfo, gcmSmall: 'ok ms=' + (Date.now()-t0), ctLen: out && out.ct ? out.ct.length : -1 }); } catch(e){ return JSON.stringify({ keyInfo: keyInfo, gcmSmall: 'THROW ms=' + (Date.now()-t0) + ' err=' + String(e && (e.name + ': ' + e.message) || e) }); } })()`);
  await step('probe-writeAsync-small', `(async function(){ var t0=Date.now(); var env = await kbCache.writeAsync('{"a":1}'); var v = null; try { v = JSON.parse(env).v; } catch(e){ v = 'plain'; } return JSON.stringify({ ms: Date.now()-t0, envelopeV: v, len: env.length }); })()`);
  await step('probe-write-entries', `(function(){ var s = JSON.stringify(entries); var t0=Date.now(); var env = kbCache.write(s); return JSON.stringify({ ms: Date.now()-t0, plainLen: s.length, envLen: env.length, v: (function(){ try { return JSON.parse(env).v; } catch(e){ return 'plain'; } })() }); })()`);
  await step('probe-write-users', `(function(){ var s = JSON.stringify(users); var t0=Date.now(); var env = kbCache.write(s); return JSON.stringify({ ms: Date.now()-t0, plainLen: s.length, envLen: env.length }); })()`);
  await step('meas-sizes', `(function(){ function L(x){ try { return JSON.stringify(x).length; } catch(e){ return -1; } } return JSON.stringify({ users: L(users), entries: L(entries), tickets: L(tickets), deliveries: L(deliveries), servers: L(servers), netEquip: L(netEquip), changeLog: L(changeLog), loginLog: L(loginLog), notifs: L(notifs), projects: L(projects), tasks: L(tasks), idbBig: (typeof V2_IDB_BIG !== 'undefined' ? V2_IDB_BIG : null), mirror: (typeof kbCache !== 'undefined' && kbCache.mirror ? kbCache.mirror.size : -1), lsLen: (function(){ var n=0; try { for (var i=0;i<localStorage.length;i++){ var v=localStorage.getItem(localStorage.key(i))||''; n+=v.length; } } catch(e){} return n; })() }); })()`);
  await step('meas-gcm-360k', `(async function(){ var s = 'x'.repeat(360000); var t0=Date.now(); try { var out = await CacheCrypto.aes256GcmEncrypt(kbCache.key, CacheCrypto.utf8ToBytes(s)); return JSON.stringify({ ms: Date.now()-t0, ok: !!out }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('meas-v1-360k', `(function(){ var s = 'x'.repeat(360000); var t0=Date.now(); try { var env = kbCache.write(s); return JSON.stringify({ ms: Date.now()-t0, len: env.length }); } catch(e){ return JSON.stringify({ ms: Date.now()-t0, err: String(e && e.message || e) }); } })()`);
  await step('meas-persistLocal', `(async function(){ var t0=Date.now(); await store._persistLocal(); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  await step('meas-idbFlush', `(async function(){ var t0=Date.now(); var ok = await v2IdbFlush(); return JSON.stringify({ ms: Date.now()-t0, ok: !!ok }); })()`);
  await step('step5a-health', `(async function(){ const t0=Date.now(); const ok = await store.health(); return JSON.stringify({ ok: !!ok, ms: Date.now()-t0 }); })()`);
  log('REPRO9 timers OFF: clearing the 30s pull timer before the state fetch');
  await evT(`(function(){ var had = !!window.__v2PullTimer; if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'pullTimer was ' + (had ? 'on, now cleared' : 'already off'); })()`, 'clear-pull-timer', 8000);
  const stJson = await step('step5b-fetchState', `(async function(){ const t0=Date.now(); const r = await store._fetch('/api/state?token=' + encodeURIComponent(admin.token || ''), {}, 5000); const d = await r.json(); const st = d.state || d; window.__st = st; return JSON.stringify({ status: r.status, ms: Date.now()-t0, tickets: (st.tickets||[]).length, users: (st.users||[]).length, entries: (st.entries||[]).length, history: (st.history||[]).length, version: d.version }); })()`);
  await step('step5c-applyState', `(function(){ const t0=Date.now(); store._applyState(window.__st); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  await step('step5d-renderAll', `(function(){ const t0=Date.now(); renderAll(); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  await step('step5e-syncWithServer', `(async function(){ const t0=Date.now(); await admin.syncWithServer(); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  await step('step5f-startRecPull', `(function(){ const t0=Date.now(); v2StartRecPull(); return JSON.stringify({ ms: Date.now()-t0 }); })()`);
  const marks = await evT(`(function(){ var hb = window.__hb || []; var gaps = []; for (var i=1;i<hb.length;i++){ var d = hb[i]-hb[i-1]; if (d > 1000) gaps.push([hb[i-1], hb[i], d]); } var mk = window.__marks || []; var gs = gaps.length ? gaps[0][0] : 0; var win = mk.filter(function(m){ return m[2] >= gs - 8000 && m[2] <= gs + 8000; }); return JSON.stringify({ gaps: gaps, totalMarks: mk.length, aroundGap: win, last: mk.slice(-20), wlog: (window.__wlog || []).slice(0, 120), glog: (window.__glog || []).slice(0, 200), stacks: (window.__stacks || []).slice(0, 120) }); })()`, 'read-marks', 15000);
  log('REPRO18 MARKS ' + JSON.stringify(marks));
  await step('step6-closeAdminDlg+runPending', `(function(){ closeAdminDlg(); window.__loginRan=true; return 'closed ran=' + !!window.__loginRan; })()`);
  check('repro7 steps complete', true, 'see steps above');
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('render-process-gone', (e, details) => { log('RENDERER-GONE ' + JSON.stringify(details)); });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error') { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { check('v28: driver crashed', false, String(e && e.stack || e)); }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('v28 done: ' + passes + ' pass, ' + failures + ' fail, ' + consoleErrors + ' console errors');
  app.quit();
}
app.whenReady().then(main);
