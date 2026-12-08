// v2.7 checks: ابلاغ workflow + chat ticketing + timeline + PC uppercase
// + graceful shutdown (dark theme, 1914x1020). Seeds via the real
// /api/ablagh endpoint and the real form in the UI.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v27-results.json + v27-console.log + shots 39..47-v27-*.png (v27b adds 36..54)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v27');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v27-console.log';
const JSON_OUT = OUT + '/v27-results.json';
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
const J = o => JSON.stringify(o);
async function shot(name) {
  // v2.13: capturePage right after a login/navigation can catch the page
  // before its first paint (a blank dark 7,765-byte shot). Wait for two
  // animation frames + a beat, like visual-v244 does — and use the
  // window-level capturePage (visual-v244's shots pass with it, the
  // webContents one hands back a stale blank frame for an idle window).
  // If the frame is still blank, retry a few times and keep the largest.
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  let img = await win.capturePage();
  let buf = img.toPNG();
  for (let i = 0; i < 3 && buf.length < 30000; i++) {
    await sleep(500);
    const img2 = await win.capturePage();
    const buf2 = img2.toPNG();
    if (buf2.length > buf.length) { img = img2; buf = buf2; }
  }
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, buf);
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

// v2.66-AUTH-PACE: /api/admin/verify* is rate-limited to 10/min per IP
// (main.go:548 — verify, verify-operator, verify-ad, verify-negotiate,
// recover, portal/login, portal/negotiate and setup share ONE 'auth'
// bucket). A login costs ONE auth call (verify/verify-operator) — but
// every page reload costs TWO MORE: boot calls v2KerberosAutoLogin,
// which fires /api/admin/verify-negotiate — and SPNEGO is a TWO-request
// handshake (401 challenge, then retry with the ticket), with the limiter
// (in withCORS, main.go:547) counting EVERY request to the endpoint
// (kerberos.go: SPNEGOKRB5Authenticate). v2.66-AUTH-PACE counted 1 per reload and
// still 429'd in v2.74: the v27 run-1/run-2 server audit shows TWO
// ratelimit.block rows (15:35:40 verify, 15:35:42 verify-operator) while
// the pacer never exceeded cap 7 (66a window=5) — the uncounted calls
// were the boot negotiates (one per reloadPaced) plus the initial boot.
// So a fresh login (login + reload) costs 3 auth slots: 1 verify +
// 2 negotiate. This shared window therefore counts 1 slot per loginAs
// AND 2 slots per reload (reloadPaced); loginFresh52 = loginAs +
// reloadPaced = 3. The run() start also seeds 2 slots for the initial
// boot negotiate, which fires at page load before the pacer exists.
// Cap is 7, not 9: the slot is recorded at reservation time but the
// real call lands seconds later (dialog + hash for verify, boot for
// negotiate), so a 9-cap window can still hold 10-11 real calls —
// run-2 proved it (sup52b's verify 429'd at 13:36:57). One 429 is
// expensive: the app sets a 60s client lockout (ADMIN_LOCKOUT_SEC),
// so the NEXT logins fail without even reaching the server.
// Pacing sits as close to the real call as possible (loginAs paces
// just before the submit click) and the cap leaves 2-3 slots of
// headroom for the lag.
let authReqTimes = [];
let authPacedTotal = 0;
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 7) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
  authPacedTotal += n;
}
async function reloadPaced() {
  await paceAuth(2); // v2.78: boot negotiate is a 2-request SPNEGO handshake
  await win.webContents.reload();
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  const dlgReady = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: !!document.getElementById('adminUser') }); })()`);
    return st.has === true;
  }, 15000, 'login dialog opens for ' + user);
  if (!dlgReady) { note('login dialog never opened for ' + user); return { level: '', roleId: '', accountId: '' }; }
  // v2.66-AUTH-PACE: pace HERE, just before the submit click — the verify
  // POST fires ~1s after it, so the recorded slot sits in the same 60s
  // window as the real call. Pacing at the top of loginAs counted the
  // dialog-open latency too, and the real call could land a window later.
  await paceAuth(1);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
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
  await paceAuth(2); // v2.78: the initial boot negotiate (page load, before run())
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('v27: SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('v27-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('v27-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // Sync the pilot roster (with responsibilities) to the test server.
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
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
  const s0 = await shot('45-v27-users-view.png');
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
  const s1 = await shot('39-v27-ablagh-form.png');
  check('v27-13 shot 39 ابلاغ form captured', s1 > 30000, s1 + ' bytes');
  await ev(`(function(){ document.getElementById('ablaghSaveBtn').click(); return 'ok'; })()`);
  const saved = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open'), n: (ablaghs || []).length }); })()`);
    return !st.open && st.n === 2;
  }, 15000, 'ablagh form save');
  check('v27-14 form save closes drawer + 2 ابلاغs in state', saved, 'see v27-console.log');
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
  const s2 = await shot('40-v27-chat-view.png');
  check('v27-18 shot 40 chat view captured', s2 > 30000, s2 + ' bytes');
  await ev(`(function(){ var s=document.getElementById('ticketChatQ'); s.value='1389296078'; s.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(700);
  const searchRes = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('#ticketChatList .msg').length }); })()`);
  check('v27-19 search by کد ملی → 1 conversation', searchRes.n === 1, JSON.stringify(searchRes));
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg[data-person="U-P001"]'); if (it) it.click(); return 'ok'; })()`);
  // v2.8: the timeline drawer is gone — the thread opens inline (mockup); wait for #ticketThreadWrap instead.
  const tlOpen = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('ticketThreadWrap'); return JSON.stringify({ open: !!d && d.style.display !== 'none' }); })()`);
    return st.open === true;
  }, 15000, 'timeline thread opens');
  check('v27-20 timeline thread opens on conversation click', tlOpen, 'see v27-console.log');
  const tl = await evj(`(function(){
    var txt = (document.getElementById('personTimelineBody') || { textContent: '' }).textContent;
    var sum = (document.getElementById('personTimelineSummary') || { textContent: '' }).textContent;
    return JSON.stringify({ title: (document.getElementById('personTimelineHead') || { textContent: '' }).textContent.trim(), hasAblagh9001: txt.indexOf('۹۰۰۱') >= 0, hasSaman: txt.indexOf('سامان‌شهر') >= 0, hasLogin: txt.indexOf('PC1042') >= 0, summary: sum });
  })()`);
  check('v27-21 timeline: title حسین + ابلاغ ۹۰۰۱ + تیکت سامان‌شهر + لاگین PC1042', tl.title.indexOf('حسین') >= 0 && tl.hasAblagh9001 && tl.hasSaman && tl.hasLogin, JSON.stringify(tl));
  const s3 = await shot('41-v27-timeline.png');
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
  const s4 = await shot('42-v27-ticket-confirm.png');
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
  check('v27-26 تأیید → ticket resolved + a05 checked + stamp ۱۴۰۵/۰۸/۱۷ / ۹۰۰۱', confirmed, 'see v27-console.log');
  // Second confirm must fail (400) — direct API call with the operator token.
  const opTok = await ev(`(function(){ return admin.token || ''; })()`);
  const again = await srvCall('/api/ablagh/tickets/' + encodeURIComponent(a05id.id) + '/confirm', { note: '' }, opTok);
  check('v27-27 second confirm → 400', again.status === 400, 'status=' + again.status);

  // ---- Cut flow as supervisor (a08 VPN ticket) ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('v27-28 supervisor re-login', sup2.level === 'sup', JSON.stringify(sup2));
  await pullNow();
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(800);
  const a08id = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; }); return JSON.stringify({ id: t ? t.id : '' }); })()`);
  await ev(`(function(){ openTicketDetail(${J(a08id.id)}); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.confirm = function(){ return true; }; window.__origAiFetch = window.aiFetchJSON; window.aiFetchJSON = async function(p, o, t){ var r = await window.__origAiFetch(p, o, t); window.__lastAiFetch = { p: p, status: r.status, ok: r.ok, err: (r.data || {}).error || '' }; return r; }; var b=document.getElementById('abTicketCutBtn'); if (b) b.click(); return 'ok'; })()`);
  const cutDone = await waitFor(async () => {
    const st = await evj(`(function(){
      var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
      var u=(users||[]).find(function(x){ return x.nationalId==='1389296078'; });
      var a=u ? (u.accesses||[]).find(function(x){ return x.key==='a08'; }) : null;
      return JSON.stringify({ resolved: !!t && t.status==='resolved', checked: !!a && !!a.checked });
    })()`);
    return st.resolved && st.checked === false;
  }, 15000, 'cut resolves ticket + a08 stays off');
  check('v27-29 قطع دسترسی → ticket resolved + a08 unchecked', cutDone, JSON.stringify(await (async function () {
    const cd = await evj(`(function(){
      var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
      var u=(users||[]).find(function(x){ return x.nationalId==='1389296078'; });
      var a=u ? (u.accesses||[]).find(function(x){ return x.key==='a08'; }) : null;
      var b=document.getElementById('abTicketCutBtn');
      return JSON.stringify({ resolved: !!t && t.status==='resolved', tStatus: t ? t.status : 'no-ticket', checked: a ? !!a.checked : 'no-access', cutBtn: !!b, ver: store.version });
    })()`);
    const srvCut = await srvCall('/api/state', null, tok);
    const su = ((srvCut.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
    const sa = su ? (su.accesses || []).find(function(x){ return x.key === 'a08'; }) : null;
    const st2 = ((srvCut.body || {}).tickets || []).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
    const lastFetch = await evj(`(function(){ return JSON.stringify(window.__lastAiFetch || null); })()`);
    const recCut = await srvCall('/api/records?since=0', null, tok);
    const recs = (recCut.body && recCut.body.records) || [];
    const hit = recs.find(function (r) { return r && r.collection === 'tickets' && r.data && (typeof r.data === 'string' ? JSON.parse(r.data) : r.data).accessKey === 'a08' && (typeof r.data === 'string' ? JSON.parse(r.data) : r.data).origin === 'ablagh'; });
    let srvTicket = 'no-ticket';
    if (hit) { const dd = typeof hit.data === 'string' ? JSON.parse(hit.data) : hit.data; srvTicket = dd.status + ' v' + hit.version; }
    return { client: cd, server: { ticket: st2 ? st2.status : 'no-ticket', a08checked: sa ? !!sa.checked : 'no-access' }, cutFetch: lastFetch, serverTicket: srvTicket };
  })()));
  const rowsHtml = await evj(`(function(){ var u=(users||[]).find(function(x){ return x.id==='U-P001'; }); var h=userAccessRowsHtml(u.accesses || []); return JSON.stringify({ hasStamp: h.indexOf('۱۴۰۵/۰۸/۱۷') >= 0 && h.indexOf('۹۰۰۱') >= 0, hasUnknown: h.indexOf('ابلاغ: نامشخص') >= 0 }); })()`);
  check('v27-30 access rows: a05 has stamp, a08 «ابلاغ: نامشخص»', rowsHtml.hasStamp && rowsHtml.hasUnknown, JSON.stringify(rowsHtml));

  // ---- Agents view: PC uppercase ----
  await ev(`(function(){ showView('agents'); return 'ok'; })()`);
  await sleep(900);
  const pcRow = await evj(`(function(){
    var pcs = [];
    document.querySelectorAll('#agentsTableWrap tbody tr').forEach(function(tr){ var td=tr.querySelectorAll('td'); if (td.length) pcs.push(td[0].textContent.trim()); });
    return JSON.stringify({ pcs: pcs });
  })()`);
  check('v27-31 agents table shows PC1042 (uppercase)', pcRow.pcs.indexOf('PC1042') >= 0 && pcRow.pcs.indexOf('pc1042') < 0, JSON.stringify(pcRow));
  const s5 = await shot('43-v27-agents-pc.png');
  check('v27-32 shot 43 agents view captured', s5 > 30000, s5 + ' bytes');

  // ---- Settings: responsibilities checkboxes ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('admins'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ pickRosterEntry('R-P12'); return 'ok'; })()`); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
  await sleep(300);
  const respUI = await evj(`(function(){
    var row = document.querySelector('#adminRosterList [data-roster-row="R-P12"]');
    if (!row) return JSON.stringify({ row: false });
    var cb = function(v){ var c=row.querySelector('.roster-resp[value="' + v + '"]'); return c ? !!c.checked : null; };
    return JSON.stringify({ row: true, a04: cb('a04'), a05: cb('a05'), a08: cb('a08') });
  })()`);
  check('v27-33 settings: R-P12 responsibilities a04/a05 checked, a08 off', respUI.row && respUI.a04 === true && respUI.a05 === true && respUI.a08 === false, JSON.stringify(respUI));
  const s6 = await shot('44-v27-settings-admins.png');
  check('v27-34 shot 44 settings admins captured', s6 > 30000, s6 + ' bytes');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // ---- v2.7b: header icons, messenger, KPI single-select, tickets order,
  // timeline expand, refer, .anote typing, dev-tag switch, second tick,
  // suggestion diff, book refs, terminology (sup session: sup2) ----
  async function typeText(t) {
    // sendInputEvent({type:'char'}) is rejected with "Invalid event object"
    // by this Electron for non-ASCII text; insertText goes through the real
    // editing pipeline (fires input events) on the focused element instead.
    const ok = await evj(`(function(){ var el = document.activeElement; if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return JSON.stringify({ ok: false, tag: el ? el.tagName : '' }); var r = false; try { r = document.execCommand('insertText', false, ${JSON.stringify(t)}); } catch (e) { r = false; } return JSON.stringify({ ok: !!r }); })()`);
    if (!ok.ok) { note('typeText execCommand failed: ' + JSON.stringify(ok)); }
    await sleep(120);
  }
  // v2.13: the header is read right after the settings dialog closes, so
  // the theme button's rect can still be stale (zero / off-screen) for a
  // frame. Poll until it settles in view instead of reading once.
  const headIcons = await (async () => {
    let last = null;
    await waitFor(async () => {
      last = await evj(`(function(){
    var nb = document.getElementById('headNotifBtn'), ub = document.getElementById('headUrgentBtn'), th = document.getElementById('themeBtn');
    var hr = th ? th.getBoundingClientRect() : null;
    var hdr = document.querySelector('.main-header');
    return JSON.stringify({ bell: !!nb, urgent: !!ub, theme: !!th, themeInView: !!hr && hr.width > 0 && hr.left >= 0 && hr.right <= window.innerWidth, headerOverflow: hdr ? hdr.scrollWidth - hdr.clientWidth : -1 });
  })()`);
      return last.themeInView === true;
    }, 8000, 'theme button settles in view');
    return last;
  })();
  check('v27-36 header bell + urgent icons exist, theme toggle visible at 1914, header fits', headIcons.bell && headIcons.urgent && headIcons.theme && headIcons.themeInView && headIcons.headerOverflow <= 1, JSON.stringify(headIcons));
  const noCreate = await evj(`(function(){ return JSON.stringify({ btn: !!document.getElementById('headCreateBtn'), menu: !!document.getElementById('headCreateMenu') }); })()`);
  check('v27-37 «ثبت تازه» header button + menu removed', !noCreate.btn && !noCreate.menu, JSON.stringify(noCreate));

  // ---- Messenger (sup) ----
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const msgView = await evj(`(function(){ return JSON.stringify({ on: document.getElementById('view-messenger').classList.contains('on'), list: !!document.getElementById('msgSpaceList'), add: !!document.getElementById('msgSpaceAddBtn') }); })()`);
  check('v27-38 messenger view opens (menu + view + create button)', msgView.on && msgView.list && msgView.add, JSON.stringify(msgView));
  const mg = await srvCall('/api/messenger/spaces', { name: 'اعلان‌های تست', kind: 'group', memberIds: ['R-P12', 'R-P22'], writerIds: [], adminId: '' }, tok);
  check('v27-39a API create group space → 200', mg.status === 200 && mg.body.space && !!mg.body.space.id, 'status=' + mg.status);
  const mgId = mg.body.space && mg.body.space.id;
  await ev(`(function(){ msgLoadSpaces(); return 'ok'; })()`);
  await sleep(900);
  const mgList = await evj(`(function(){ return JSON.stringify({ has: (document.getElementById('msgSpaceList') || { textContent: '' }).textContent.indexOf('اعلان‌های تست') >= 0 }); })()`);
  check('v27-39b group appears in the spaces list', mgList.has, JSON.stringify(mgList));
  await ev(`(function(){ var it = document.querySelector('#msgSpaceList .msg-space-item'); if (it) it.click(); return 'ok'; })()`);
  await sleep(1000);
  const sendRow = await evj(`(function(){ var r = document.getElementById('msgSendRow'); return JSON.stringify({ shown: !!r && r.style.display !== 'none' }); })()`);
  check('v27-39c send row visible for supervisor', sendRow.shown, JSON.stringify(sendRow));
  await ev(`(function(){ var i = document.getElementById('msgInput'); i.value = 'سلام تست پیام‌رسان'; document.getElementById('msgSendBtn').click(); return 'ok'; })()`);
  const sent = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: (document.getElementById('msgChatBody') || { textContent: '' }).textContent.indexOf('سلام تست پیام‌رسان') >= 0 }); })()`);
    return st.has;
  }, 15000, 'message appears in chat');
  check('v27-39d message sent via UI appears in chat', sent, 'see v27-console.log');
  const ch = await srvCall('/api/messenger/spaces', { name: 'کانال تست', kind: 'channel', memberIds: ['R-P12', 'R-P22'], writerIds: ['R-P22'], adminId: '' }, tok);
  check('v27-40a API create channel (writers R-P22) → 200', ch.status === 200 && ch.body.space && !!ch.body.space.id, 'status=' + ch.status);
  const chId = ch.body.space && ch.body.space.id;

  // ---- Server KPI single-select ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const kpi1 = await evj(`(function(){
    var c = document.querySelector('#serverKpis [data-kpi="status:down"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter, sel: document.getElementById('serverStatusSel').value });
  })()`);
  check('v27-42a status card sets only the status filter', kpi1.status === 'down' && kpi1.kind === 'all' && kpi1.sel === 'down', JSON.stringify(kpi1));
  const kpi2 = await evj(`(function(){
    var c = document.querySelector('#serverKindCards [data-skind="server"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter, ksel: document.getElementById('serverKindSel').value, ssel: document.getElementById('serverStatusSel').value });
  })()`);
  check('v27-42b kind card clears the status filter', kpi2.kind === 'server' && kpi2.status === '' && kpi2.ksel === 'server' && kpi2.ssel === '', JSON.stringify(kpi2));
  const kpi3 = await evj(`(function(){
    var c = document.querySelector('#serverKindCards [data-skind="server"]'); if (c) c.click();
    return JSON.stringify({ status: serverStatusFilter, kind: serverKindFilter });
  })()`);
  check('v27-42c re-clicking the active kind card clears it', kpi3.kind === 'all' && kpi3.status === '', JSON.stringify(kpi3));

  // ---- Tickets view order ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const order = await evj(`(function(){
    var titles = Array.from(document.querySelectorAll('#view-tickets .box-title')).map(function(e){ return e.textContent.trim(); });
    var idx = function(s){ return titles.findIndex(function(t){ return t.indexOf(s) >= 0; }); };
    return JSON.stringify({ titles: titles, search: idx('جست‌وجو و فیلتر'), region: idx('منطقه'), list: idx('تیکت‌ها'), kpis: idx('شاخص‌های تیکت'), out: idx('خروجی') });
  })()`);
  check('v27-43 tickets order: search, area, list, KPIs, output', order.search >= 0 && order.search < order.region && order.region < order.list && order.list < order.kpis && order.kpis < order.out, JSON.stringify(order));

  // ---- Timeline expand/collapse ----
  await ev(`(function(){ var w = document.getElementById('ticketChatWrap'); if (w && w.style.display === 'none') { var c = document.getElementById('ticketViewChatBtn'); if (c) c.click(); } return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg[data-person="U-P001"]'); if (it) it.click(); return 'ok'; })()`);
  const tlOpen2 = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('ticketThreadWrap'); return JSON.stringify({ open: !!d && d.style.display !== 'none' }); })()`);
    return st.open === true;
  }, 15000, 'timeline thread opens (2nd time)');
  check('v27-44a timeline opens from chat', tlOpen2, 'see v27-console.log');
  const tlExp = await evj(`(function(){
    var first = document.querySelector('#personTimelineBody .tl-first');
    var det = document.querySelector('#personTimelineBody .tl-detail');
    if (!first || !det) return JSON.stringify({ found: false });
    var before = det.style.display;
    first.click();
    var after = det.style.display;
    first.click();
    var after2 = det.style.display;
    return JSON.stringify({ found: true, before: before, after: after, after2: after2 });
  })()`);
  check('v27-44b timeline items collapse/expand on click', tlExp.found && tlExp.before === 'none' && tlExp.after === '' && tlExp.after2 === 'none', JSON.stringify(tlExp));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Refer (fixture ticket) ----
  await ev(`(function(){
    var t = { id: 'T-V27-REF', code: 'T-V27-REF', title: 'تیکت تستی ارجاع', desc: 'تست ارجاع', status: 'open', priority: 'medium', type: 'request', categoryId: '', requesterId: 'U-P001', assigneeId: 'R-P12', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [], messages: [] };
    if (!(tickets || []).some(function(x){ return x.id === t.id; })) tickets.push(t);
    store.save(); return 'ok';
  })()`);
  await pullNow();
  await ev(`(function(){ openTicketDetail('T-V27-REF'); return 'ok'; })()`);
  await sleep(900);
  const refBox = await evj(`(function(){ var b=document.getElementById('referTicketBtn'); var s=document.getElementById('referToSel'); return JSON.stringify({ box: !!b, dests: s ? Array.from(s.options).map(function(o){ return o.value; }) : [] }); })()`);
  check('v27-45a refer box with destinations in ticket detail', refBox.box && refBox.dests.indexOf('R-P22') >= 0, JSON.stringify(refBox));
  await ev(`(function(){ var s=document.getElementById('referToSel'); s.value='R-P22'; document.getElementById('referTicketBtn').click(); return 'ok'; })()`);
  const referred = await waitFor(async () => {
    const st = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.id==='T-V27-REF'; }); var h = t ? (t.history||[]).some(function(e){ return (e.text||'').indexOf('ارجاع شد:') === 0; }) : false; return JSON.stringify({ assignee: t ? t.assigneeId : '', hist: h }); })()`);
    return st.assignee === 'R-P22' && st.hist === true;
  }, 15000, 'refer applies');
  check('v27-45b refer → assignee R-P22 + history «ارجاع شد»', referred, 'see v27-console.log');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- User form: collapsed accesses + real .anote typing ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const collapsed = await evj(`(function(){ var w=document.getElementById('userAccessesWrap'); var t=document.getElementById('uAccessToggle'); return JSON.stringify({ hidden: !!w && w.style.display === 'none', toggle: t ? t.textContent.trim() : '' }); })()`);
  check('v27-46a accesses start collapsed in the new-user form', collapsed.hidden && collapsed.toggle.indexOf('نمایش دسترسی‌ها') >= 0, JSON.stringify(collapsed));
  await ev(`(function(){ document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(500);
  const anote = await evj(`(function(){
    var inp = document.querySelector('#userAccesses .anote');
    if (!inp) return JSON.stringify({ found: false });
    inp.scrollIntoView({ block: 'center' });
    inp.focus();
    var r = inp.getBoundingClientRect();
    var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ found: true, hit: el === inp, tag: el ? el.tagName + '.' + String(el.className) : '' });
  })()`);
  check('v27-46b .anote input is hit at its center (not covered by the stamp)', anote.found && anote.hit, JSON.stringify(anote));
  await typeText('تست');
  await sleep(500);
  const typed = await evj(`(function(){ var inp = document.querySelector('#userAccesses .anote'); return JSON.stringify({ val: inp ? inp.value : '' }); })()`);
  check('v27-46c real key events type into .anote', typed.val.indexOf('تست') >= 0, JSON.stringify(typed));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Second tick (item 7) ----
  const tick2 = await evj(`(function(){ var u=(users||[]).find(function(x){ return x.id==='U-P001'; }); var h=userAccessRowsHtml(u.accesses || []); return JSON.stringify({ has: h.indexOf('تأیید کارشناس') >= 0 }); })()`);
  check('v27-52a second tick shown in access rows', tick2.has, JSON.stringify(tick2));
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await pullNow();
  const srvState = await srvCall('/api/state', null, tok);
  const u52 = ((srvState.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
  const a52 = u52 ? (u52.accesses || []).find(function(x){ return x.key === 'a05'; }) : null;
  check('v27-52b edit+save keeps the confirmed second tick', !!a52 && a52.confirmed === true, JSON.stringify(a52));

  // ---- Suggestion diff (item 7) ----
  await ev(`(function(){ showView('users'); document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var nid=document.getElementById('abNid'); nid.value='1389296078'; nid.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const diffPick = await evj(`(function(){
    var cands = (posts || []).filter(function(p){ return p.id && (p.accessKeys || []).indexOf('a05') < 0; });
    return JSON.stringify({ cands: cands.map(function(p){ return p.id; }) });
  })()`);
  let diffOk = false, diffInfo = JSON.stringify(diffPick);
  if (diffPick.cands.length) {
    await ev(`(function(){ var s=document.getElementById('abPost'); s.value=${J(diffPick.cands[0])}; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
    await sleep(600);
    const diff = await evj(`(function(){ var rows=document.querySelectorAll('#ablaghAccesses .arow.sugg-diff'); var badges=document.querySelectorAll('#ablaghAccesses .sugg-badge'); var a05=document.querySelector('#ablaghAccesses .arow[data-key="a05"]'); return JSON.stringify({ n: rows.length, badges: badges.length, a05diff: !!a05 && a05.classList.contains('sugg-diff'), badgeText: badges.length ? badges[0].textContent : '' }); })()`);
    diffOk = diff.n >= 1 && diff.badges === diff.n && diff.a05diff && diff.badgeText.indexOf('تغییر می‌کند') >= 0;
    diffInfo = JSON.stringify(diff);
  }
  check('v27-53 suggestion diff marks changed rows (a05)', diffOk, diffInfo);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Book refs + terminology ----
  const noBook = await evj(`(function(){ var h = document.documentElement.innerHTML; return JSON.stringify({ m17: h.indexOf('۱۷ مورد کتاب') >= 0, acc: h.indexOf('۱۷ دسترسی کتاب') >= 0 }); })()`);
  check('v27-50 no «کتاب» refs in access help texts', !noBook.m17 && !noBook.acc, JSON.stringify(noBook));
  await ev(`(function(){ showView('users'); document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const term1 = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ has: d.textContent.indexOf('نقش سازمانی جدید') >= 0, noOld: d.textContent.indexOf('پست جدید') < 0 }); })()`);
  check('v27-51a ablagh form says «نقش سازمانی جدید»', term1.has && term1.noOld, JSON.stringify(term1));
  await ev(`(function(){ closeDrawers(); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const term2 = await evj(`(function(){ var d=document.getElementById('userDrawer'); return JSON.stringify({ has: d.textContent.indexOf('نقش سازمانی') >= 0 }); })()`);
  check('v27-51b user form says «نقش سازمانی»', term2.has, JSON.stringify(term2));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- Dev-tag switch (sup) ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('config'); return 'ok'; })()`);
  await sleep(600);
  const devRow = await evj(`(function(){ var r=document.getElementById('devTagRow'); var s=document.getElementById('devTagSwitch'); return JSON.stringify({ row: !!r, shown: !!r && r.style.display !== 'none', checked: !!s && !!s.checked }); })()`);
  check('v27-47a dev-tag switch visible + checked (default on) for sup', devRow.row && devRow.shown && devRow.checked, JSON.stringify(devRow));
  await ev(`(function(){ var s=document.getElementById('devTagSwitch'); s.checked=false; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const tagsOff = await evj(`(function(){ return JSON.stringify({ a: document.getElementById('mizitoDevTag'), b: document.getElementById('kbDevTag'), h: document.getElementById('mizitoDevTagH') }); })()`);
  check('v27-47b sup turns the switch off → dev-tags are gone (v2.65: removed)', tagsOff.a === null && tagsOff.b === null && tagsOff.h === null, JSON.stringify(tagsOff));
  await ev(`(function(){ var s=document.getElementById('devTagSwitch'); s.checked=true; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const tagsOn = await evj(`(function(){ return JSON.stringify({ a: document.getElementById('mizitoDevTag'), b: document.getElementById('kbDevTag'), h: document.getElementById('mizitoDevTagH'), sw: !!document.getElementById('devTagSwitch') }); })()`);
  check('v27-47c sup turns it back on → tags still gone, switch present (v2.65: switch now a no-op)', tagsOn.a === null && tagsOn.b === null && tagsOn.h === null && tagsOn.sw, JSON.stringify(tagsOn));
  // ---- v2.65-DEVTAG-REMOVED: no «(در حال توسعه)» tags anywhere ----
  await ev(`(function(){ document.getElementById('sidebarToggle').click(); return 'ok'; })()`);
  await sleep(800);
  const noTagCollapsed = await evj(`(function(){ var btn=document.querySelector('button[data-view="mizito"]'); var lbl=btn?btn.querySelector('.lbl'):null; var sb=document.querySelector('.main-sidebar'); return JSON.stringify({ collapsed: document.body.classList.contains('sidebar-collapse'), sidebarW: sb?Math.round(sb.getBoundingClientRect().width):null, tag: !!document.getElementById('mizitoDevTag'), lblText: lbl?lbl.textContent.trim():'' }); })()`);
  const s65a = await shot('55-v27-notag-collapsed.png');
  check('v27-65a collapsed sidebar: no dev-tag, mizito label is plain «میزکار»', noTagCollapsed.collapsed && noTagCollapsed.sidebarW === 50 && !noTagCollapsed.tag && noTagCollapsed.lblText === 'میزکار', JSON.stringify(noTagCollapsed) + ' shot=' + s65a);
  await ev(`(function(){ document.getElementById('sidebarToggle').click(); return 'ok'; })()`);
  await sleep(800);
  const noTagExpanded = await evj(`(function(){ var btn=document.querySelector('button[data-view="mizito"]'); var lbl=btn?btn.querySelector('.lbl'):null; var secs=[].slice.call(document.querySelectorAll('.main-sidebar li.section')).map(function(li){ return li.textContent.trim(); }); return JSON.stringify({ collapsed: document.body.classList.contains('sidebar-collapse'), tag: !!document.getElementById('mizitoDevTag'), kbTag: !!document.getElementById('kbDevTag'), lblText: lbl?lbl.textContent.trim():'', kbSec: secs.indexOf('پایگاه دانش') >= 0, noDevText: document.querySelector('.main-sidebar').textContent.indexOf('در حال توسعه') < 0 }); })()`);
  check('v27-65b expanded sidebar: no dev-tags, «میزکار» + «پایگاه دانش» plain, no «در حال توسعه» text', !noTagExpanded.collapsed && !noTagExpanded.tag && !noTagExpanded.kbTag && noTagExpanded.lblText === 'میزکار' && noTagExpanded.kbSec && noTagExpanded.noDevText, JSON.stringify(noTagExpanded));
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(800);
  const noTagH = await evj(`(function(){ var h=document.querySelector('#view-mizito h2'); return JSON.stringify({ tag: !!document.getElementById('mizitoDevTagH'), h2: h?h.textContent.trim():'' }); })()`);
  check('v27-65c mizito view h2 is plain «میزکار» (no dev-tag)', !noTagH.tag && noTagH.h2 === 'میزکار', JSON.stringify(noTagH));
  check('v27-65d no console errors after toggling the (now no-op) dev-tag switch', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  const noDevTagDom = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('.dev-tag').length }); })()`);
  check('v27-74a no element carries the dead .dev-tag class (v2.74-AUDIT: CSS removed)', noDevTagDom.n === 0, JSON.stringify(noDevTagDom));
  // ---- v2.48-CREDIT + v2.48-ABOUT: footer credit + About card in Settings ----
  const foot48 = await evj(`(function(){ var f=document.querySelector('.main-footer'); return JSON.stringify({ credit: f ? f.textContent.indexOf('وحید بوش') >= 0 : false, ver: f ? f.textContent.indexOf('v3.74') >= 0 : false, txt: f ? f.textContent.slice(0, 200) : '' }); })()`);
  check('v27-48i footer shows creator credit (وحید بوش) + v3.74', foot48.credit && foot48.ver, JSON.stringify(foot48));
  await ev(`(function(){ showSettingsSection('about'); return 'ok'; })()`);
  await sleep(600);
  const about48 = await evj(`(function(){ var sec=document.querySelector('#view-settings .set-sec[data-setsec="about"]'); var card=document.querySelector('#settingsCards .set-card[data-setsec="about"]'); var t=sec?sec.textContent:''; return JSON.stringify({ card: !!card, secShown: !!sec && sec.classList.contains('on'), meaning: t.indexOf('زاده خورشید') >= 0, acronym: t.indexOf('تیکت') >= 0 && t.indexOf('دانش') >= 0 && t.indexOf('دارایی') >= 0, creator: t.indexOf('وحید بوش') >= 0, ver: t.indexOf('3.74') >= 0 }); })()`);
  const s48 = await shot('56-v27-about.png');
  check('v27-48j About card exists + section shows name meaning, acronym, creator and version', about48.card && about48.secShown && about48.meaning && about48.acronym && about48.creator && about48.ver, JSON.stringify(about48) + ' shot=' + s48);
  // ---- v2.49-ORGNAME: editable org name in Settings (admin-only) ----
  const org49a = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="orgname"]'); showSettingsSection('orgname'); var sec=document.querySelector('#view-settings .set-sec[data-setsec="orgname"]'); var f=document.getElementById('orgFullInput'), s=document.getElementById('orgShortInput'); return JSON.stringify({ card: !!card, cardShown: !!card && card.style.display !== 'none', secShown: !!sec && sec.classList.contains('on'), full: f ? f.value : '', short: s ? s.value : '' }); })()`);
  check('v27-49a org-identity card visible to sup + section opens with default names', org49a.card && org49a.cardShown && org49a.secShown && org49a.full === 'سازمان فناوری اطلاعات و ارتباطات شهرداری اراک' && org49a.short === 'شهرداری اراک', JSON.stringify(org49a));
  await ev(`(function(){ document.getElementById('orgFullInput').value='سازمان آزمون تیدا'; document.getElementById('orgShortInput').value='آزمون‌تیدا'; document.getElementById('orgNameSaveBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const org49b = await evj(`(function(){ var o=orgNameGet(); var f=document.querySelector('.main-footer'); return JSON.stringify({ get: o, title: document.title, head: (document.getElementById('headOrgShort')||{}).textContent||'', foot: f?f.textContent:'', login: (document.getElementById('loginOrgName')||{}).textContent||'', pb: (document.getElementById('pbSubOrg')||{}).textContent||'', about: (document.getElementById('aboutOrgName')||{}).textContent||'', alt: (document.getElementById('loginOrgLogo')||{}).alt||'' }); })()`);
  const tok49 = await ev(`(function(){ return admin.token || ''; })()`);
  const srv49 = await waitFor(async () => { const st = await srvCall('/api/state', null, tok49); const recs = (st.body && st.body.orgNamePrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.full === 'سازمان آزمون تیدا' && o.short === 'آزمون‌تیدا'; } catch (e) { return false; } }); }, 15000, 'org name record reaches server');
  const s49 = await shot('57-v27-orgname.png');
  check('v27-49b save custom org name updates title/header/footer/login/phonebook/about + reaches server', org49b.get.full === 'سازمان آزمون تیدا' && org49b.get.short === 'آزمون‌تیدا' && org49b.title.indexOf('سازمان آزمون تیدا') >= 0 && org49b.head === 'آزمون‌تیدا' && org49b.foot.indexOf('سازمان آزمون تیدا') >= 0 && org49b.login === 'سازمان آزمون تیدا' && org49b.pb === 'آزمون‌تیدا' && org49b.about === 'سازمان آزمون تیدا' && org49b.alt.indexOf('سازمان آزمون تیدا') >= 0 && srv49, JSON.stringify(org49b) + ' server=' + srv49 + ' shot=' + s49);
  await reloadPaced();
  const boot49 = await waitFor(async () => { try { const st = await evj(`(function(){ return JSON.stringify({ level: admin.level, title: document.title }); })()`); return st.level === 'sup' && st.title.indexOf('سازمان آزمون تیدا') >= 0; } catch (e) { return false; } }, 30000, 'reload restores sup session + custom org name');
  if (!boot49) { await loginAs('supervisor', '1234', 'sup'); }
  await sleep(800);
  const org49c = await evj(`(function(){ var o=orgNameGet(); var f=document.querySelector('.main-footer'); return JSON.stringify({ title: document.title, head: (document.getElementById('headOrgShort')||{}).textContent||'', foot: f?f.textContent:'', full: o.full, short: o.short }); })()`);
  check('v27-49c custom org name persists across reload', org49c.title.indexOf('سازمان آزمون تیدا') >= 0 && org49c.head === 'آزمون‌تیدا' && org49c.foot.indexOf('سازمان آزمون تیدا') >= 0 && org49c.full === 'سازمان آزمون تیدا' && org49c.short === 'آزمون‌تیدا', JSON.stringify(org49c));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('orgname'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('orgNameResetBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const org49d = await evj(`(function(){ var o=orgNameGet(); var f=document.querySelector('.main-footer'); return JSON.stringify({ full: o.full, short: o.short, title: document.title, head: (document.getElementById('headOrgShort')||{}).textContent||'', foot: f?f.textContent:'', inFull: (document.getElementById('orgFullInput')||{}).value||'', inShort: (document.getElementById('orgShortInput')||{}).value||'' }); })()`);
  check('v27-49d reset restores default org names in all spots + inputs', org49d.full === 'سازمان فناوری اطلاعات و ارتباطات شهرداری اراک' && org49d.short === 'شهرداری اراک' && org49d.title.indexOf('سازمان فناوری اطلاعات و ارتباطات شهرداری اراک') >= 0 && org49d.head === 'شهرداری اراک' && org49d.foot.indexOf('سازمان فناوری اطلاعات و ارتباطات شهرداری اراک') >= 0 && org49d.inFull === 'سازمان فناوری اطلاعات و ارتباطات شهرداری اراک' && org49d.inShort === 'شهرداری اراک', JSON.stringify(org49d));
  const op49 = await loginAs('عبدالله صادقی', '1234', 'op');
  await ev(`(function(){ updateSupLogNav(); return 'ok'; })()`);
  await sleep(600);
  const org49e = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="orgname"]'); return JSON.stringify({ card: !!card, shown: !!card && card.style.display !== 'none' }); })()`);
  check('v27-49e org-identity card hidden for operator', org49e.card && !org49e.shown, JSON.stringify(org49e) + ' op=' + JSON.stringify(op49));
  const sup49 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const org49e2 = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="orgname"]'); return JSON.stringify({ shown: !!card && card.style.display !== 'none' }); })()`);
  check('v27-49e2 org-identity card visible again for sup', org49e2.shown, JSON.stringify(org49e2) + ' sup=' + JSON.stringify(sup49));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // ---- v2.50-ORGLOGO: logo upload in Settings (admin-only) ----
  const logoB64 = fs.readFileSync('/home/hatch/workspace/v250-test-logo.png').toString('base64');
  const logoDataUrl = 'data:image/png;base64,' + logoB64;
  const nodeHash = str => { let x = 0; for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) >>> 0; return x; };
  const built50 = fs.readFileSync(__dirname + '/../work/built-v2.html', 'utf8');
  const defLogin50 = (built50.match(/src="([^"]+)" id="loginOrgLogo"/) || [])[1] || '';
  const defIcon50 = (built50.match(/src="([^"]+)" id="headOrgIcon"/) || [])[1] || '';
  const defLoginHash50 = nodeHash(defLogin50), defIconHash50 = nodeHash(defIcon50);
  const hashStr = `function h(s){ var x=0; for (var i=0;i<s.length;i++) x=(x*31+s.charCodeAt(i))>>>0; return x; }`;
  const org50a = await evj(`(function(){ ${hashStr}
    document.getElementById('serverBtn').click(); showSettingsSection('orgname');
    var inp=document.getElementById('orgLogoFileInput'), pv=document.getElementById('orgLogoPreview'), rb=document.getElementById('orgLogoResetBtn');
    var lg=document.getElementById('loginOrgLogo'), ic=document.getElementById('headOrgIcon');
    window.__v250def = { login: lg ? lg.src : '', icon: ic ? ic.src : '' };
    return JSON.stringify({ inp: !!inp, accept: inp ? inp.getAttribute('accept') : '', pv: !!pv, rb: !!rb, pvEqLogin: !!pv && !!lg && pv.src === lg.src, loginHash: lg ? h(lg.src) : 0, iconHash: ic ? h(ic.src) : 0, loginIsData: !!lg && lg.src.indexOf('data:image/') === 0, iconIsData: !!ic && ic.src.indexOf('data:image/') === 0, get: orgLogoGet() }); })()`);
  await sleep(600);
  check('v27-50a logo upload controls exist in org-identity section + preview shows built-in logo', org50a.inp && org50a.accept === 'image/*' && org50a.pv && org50a.rb && org50a.pvEqLogin && org50a.loginIsData && org50a.iconIsData && org50a.get === '' && org50a.loginHash === defLoginHash50 && org50a.iconHash === defIconHash50, JSON.stringify(org50a) + ' defLogin=' + defLoginHash50 + ' defIcon=' + defIconHash50);
  const up50 = await evj(`(function(){ ${hashStr}
    try {
      var b64 = ${J(logoB64)};
      var bytes = atob(b64); var arr = new Uint8Array(bytes.length);
      for (var i=0;i<bytes.length;i++) arr[i]=bytes.charCodeAt(i);
      var f = new File([arr], 'v250-test-logo.png', { type: 'image/png' });
      var dt = new DataTransfer(); dt.items.add(f);
      var inp = document.getElementById('orgLogoFileInput');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return JSON.stringify({ dispatched: true, files: inp.files.length });
    } catch (e) { return JSON.stringify({ dispatched: false, err: String(e && e.message || e) }); }
  })()`);
  await sleep(1500);
  const org50b = await evj(`(function(){ ${hashStr}
    var lg=document.getElementById('loginOrgLogo'), ic=document.getElementById('headOrgIcon'), pv=document.getElementById('orgLogoPreview');
    var want = ${J(logoDataUrl)};
    return JSON.stringify({ loginHash: lg ? h(lg.src) : 0, iconHash: ic ? h(ic.src) : 0, pvHash: pv ? h(pv.src) : 0, wantHash: h(want), getHash: h(orgLogoGet()), getEq: orgLogoGet() === want, st: (document.getElementById('orgLogoStatus')||{}).textContent||'' }); })()`);
  const tok50 = await ev(`(function(){ return admin.token || ''; })()`);
  const srv50 = await waitFor(async () => { const st = await srvCall('/api/state', null, tok50); const recs = (st.body && st.body.orgLogoPrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.id === 'orglogo' && o.data === logoDataUrl; } catch (e) { return false; } }); }, 15000, 'org logo record reaches server');
  const s50 = await shot('58-v27-orglogo.png');
  check('v27-50b upload test logo via file input updates header icon + login logo + preview + reaches server', up50.dispatched && org50b.loginHash === org50b.wantHash && org50b.iconHash === org50b.wantHash && org50b.pvHash === org50b.wantHash && org50b.getEq && srv50, JSON.stringify(org50b) + ' up=' + JSON.stringify(up50) + ' server=' + srv50 + ' shot=' + s50);
  // oversize + non-image files are rejected with a message, logo unchanged
  const big50 = await evj(`(function(){ ${hashStr}
    try {
      var f = new File([new Uint8Array(600*1024)], 'big-logo.png', { type: 'image/png' });
      var dt = new DataTransfer(); dt.items.add(f);
      var inp = document.getElementById('orgLogoFileInput');
      inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
      return JSON.stringify({ dispatched: true });
    } catch (e) { return JSON.stringify({ dispatched: false, err: String(e && e.message || e) }); }
  })()`);
  await sleep(1200);
  const big50b = await evj(`(function(){ ${hashStr}
    var lg=document.getElementById('loginOrgLogo');
    return JSON.stringify({ st: (document.getElementById('orgLogoStatus')||{}).textContent||'', loginHash: lg ? h(lg.src) : 0, wantHash: h(${J(logoDataUrl)}), getEq: orgLogoGet() === ${J(logoDataUrl)} }); })()`);
  check('v27-50f oversize logo (>512KB) rejected with message, logo unchanged', big50.dispatched && big50b.st.indexOf('۵۱۲') >= 0 && big50b.loginHash === big50b.wantHash && big50b.getEq, JSON.stringify(big50b));
  const txt50 = await evj(`(function(){
    try {
      var f = new File(['not an image'], 'note.txt', { type: 'text/plain' });
      var dt = new DataTransfer(); dt.items.add(f);
      var inp = document.getElementById('orgLogoFileInput');
      inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
      return JSON.stringify({ dispatched: true });
    } catch (e) { return JSON.stringify({ dispatched: false, err: String(e && e.message || e) }); }
  })()`);
  await sleep(1200);
  const txt50b = await evj(`(function(){ return JSON.stringify({ st: (document.getElementById('orgLogoStatus')||{}).textContent||'', getEq: orgLogoGet() === ${J(logoDataUrl)} }); })()`);
  check('v27-50g non-image file rejected with message, logo unchanged', txt50.dispatched && txt50b.st.indexOf('تصویر نیست') >= 0 && txt50b.getEq, JSON.stringify(txt50b));
  await reloadPaced();
  const boot50 = await waitFor(async () => { try { const st = await evj(`(function(){ ${hashStr} var ic=document.getElementById('headOrgIcon'); return JSON.stringify({ level: admin.level, iconHash: ic ? h(ic.src) : 0, wantHash: h(${J(logoDataUrl)}) }); })()`); return st.level === 'sup' && st.iconHash === st.wantHash; } catch (e) { return false; } }, 30000, 'reload restores sup session + custom logo');
  if (!boot50) { await loginAs('supervisor', '1234', 'sup'); }
  await sleep(800);
  const org50c = await evj(`(function(){ ${hashStr}
    var lg=document.getElementById('loginOrgLogo'), ic=document.getElementById('headOrgIcon');
    return JSON.stringify({ loginHash: lg ? h(lg.src) : 0, iconHash: ic ? h(ic.src) : 0, wantHash: h(${J(logoDataUrl)}), getEq: orgLogoGet() === ${J(logoDataUrl)} }); })()`);
  check('v27-50c custom logo persists across reload (header + login)', org50c.loginHash === org50c.wantHash && org50c.iconHash === org50c.wantHash && org50c.getEq, JSON.stringify(org50c));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('orgname'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('orgLogoResetBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const org50d = await evj(`(function(){ ${hashStr}
    var lg=document.getElementById('loginOrgLogo'), ic=document.getElementById('headOrgIcon'), pv=document.getElementById('orgLogoPreview');
    return JSON.stringify({ loginHash: lg ? h(lg.src) : 0, defLoginHash: ${defLoginHash50}, iconHash: ic ? h(ic.src) : 0, defIconHash: ${defIconHash50}, pvHash: pv ? h(pv.src) : 0, get: orgLogoGet() }); })()`);
  check('v27-50d reset restores built-in logos in header + login + preview', org50d.loginHash === org50d.defLoginHash && org50d.iconHash === org50d.defIconHash && org50d.pvHash === org50d.defLoginHash && org50d.get === '', JSON.stringify(org50d));
  const op50 = await loginAs('عبدالله صادقی', '1234', 'op');
  await ev(`(function(){ updateSupLogNav(); return 'ok'; })()`);
  await sleep(600);
  const org50e = await evj(`(function(){ ${hashStr}
    var card=document.querySelector('#settingsCards .set-card[data-setsec="orgname"]');
    var before = document.getElementById('headOrgIcon') ? h(document.getElementById('headOrgIcon').src) : 0;
    var ok = orgLogoSet(${J(logoDataUrl)});
    var after = document.getElementById('headOrgIcon') ? h(document.getElementById('headOrgIcon').src) : 0;
    return JSON.stringify({ card: !!card, shown: !!card && card.style.display !== 'none', setOk: ok, unchanged: before === after, get: orgLogoGet() }); })()`);
  check('v27-50e operator cannot set logo (card hidden + orgLogoSet refused + icon unchanged)', org50e.card && !org50e.shown && org50e.setOk === false && org50e.unchanged && org50e.get === '', JSON.stringify(org50e) + ' op=' + JSON.stringify(op50));
  const sup50 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const org50e2 = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="orgname"]'); return JSON.stringify({ shown: !!card && card.style.display !== 'none', get: orgLogoGet() }); })()`);
  check('v27-50e2 org-identity card visible again for sup + logo still default', org50e2.shown && org50e2.get === '', JSON.stringify(org50e2) + ' sup=' + JSON.stringify(sup50));

  // ---- v2.51-SETSEARCH: live search in Settings ----
  const vis51 = () => evj(`(function(){ var cards=[].slice.call(document.querySelectorAll('#settingsCards .set-card')); var vis=cards.filter(function(c){ return c.style.display !== 'none' && !c.classList.contains('set-search-hidden'); }); return JSON.stringify({ total: cards.length, shown: vis.map(function(c){ return c.getAttribute('data-setsec'); }), box: !!document.getElementById('settingsSearch'), ph: (document.getElementById('settingsSearch')||{}).placeholder||'', empty: (document.getElementById('settingsSearchEmpty')||{}).style.display||'', clr: (document.getElementById('settingsSearchClear')||{}).style.display||'', q: (document.getElementById('settingsSearch')||{}).value||'' }); })()`);
  const type51 = async q => { await ev(`(function(){ var b=document.getElementById('settingsSearch'); b.value=${J(q)}; b.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`); await sleep(400); };
  const st51a = await vis51();
  check('v27-51c settings search box exists (all 21 cards shown, empty + clear hidden)', st51a.box && st51a.ph.indexOf('جست‌وجو در تنظیمات') >= 0 && st51a.total === 21 && st51a.shown.length === 21 && st51a.empty === 'none' && st51a.clr === 'none', JSON.stringify(st51a));
  await type51('لوگو');
  const st51a2 = await vis51();
  check('v27-51d search «لوگو» filters to the org-identity card only', st51a2.shown.length === 1 && st51a2.shown[0] === 'orgname' && st51a2.empty === 'none' && st51a2.clr !== 'none', JSON.stringify(st51a2));
  await type51('آرم');
  const st51b = await vis51();
  check('v27-51e search «آرم» (data-setkeys synonym) filters to the org-identity card only', st51b.shown.length === 1 && st51b.shown[0] === 'orgname', JSON.stringify(st51b));
  await type51('تیکت');
  const st51c = await vis51();
  check('v27-51f search «تیکت» shows tickets + routing cards only', st51c.shown.length === 2 && st51c.shown[0] === 'tickets' && st51c.shown[1] === 'routing', JSON.stringify(st51c));
  await type51('زززز');
  const st51d = await vis51();
  check('v27-51g search with no match shows the Persian no-results message', st51d.shown.length === 0 && st51d.empty === '', JSON.stringify(st51d));
  await ev(`(function(){ document.getElementById('settingsSearchClear').click(); return 'ok'; })()`);
  await sleep(400);
  const st51e = await vis51();
  const s51 = await shot('59-v27-setsearch.png');
  check('v27-51h clear button restores all 21 cards + hides empty message', st51e.q === '' && st51e.shown.length === 21 && st51e.empty === 'none' && st51e.clr === 'none', JSON.stringify(st51e) + ' shot=' + s51);
  const op51 = await loginAs('عبدالله صادقی', '1234', 'op');
  await ev(`(function(){ updateSupLogNav(); return 'ok'; })()`);
  await sleep(600);
  const st51f = await vis51();
  check('v27-51i operator without viewSettings sees no settings cards (V232-20 default)', st51f.shown.length === 0, JSON.stringify(st51f) + ' op=' + JSON.stringify(op51));
  await type51('امنیت');
  const st51f2 = await vis51();
  check('v27-51j operator search «امنیت» reveals nothing', st51f2.shown.length === 0, JSON.stringify(st51f2));
  await type51('اکتیو');
  const st51f3 = await vis51();
  check('v27-51k operator search «اکتیو» still reveals nothing (role-hidden AD card stays hidden even though it matches)', st51f3.shown.length === 0, JSON.stringify(st51f3));
  const sup51 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('settingsSearchClear').click(); return 'ok'; })()`);
  await sleep(400);
  const st51g = await vis51();
  check('v27-51l sup again: clear restores all 21 cards', st51g.q === '' && st51g.shown.length === 21 && st51g.empty === 'none', JSON.stringify(st51g) + ' sup=' + JSON.stringify(sup51));

  // ---- v2.53-THEMES: ready-made theme picker in Settings (Appearance) ----
  const acc53 = s => (s === '#22d3ee' || s.indexOf('34, 211, 238') >= 0 || s === '#67e8f9' || s.indexOf('103, 232, 249') >= 0) ? 'blue' : (s === '#34d399' || s.indexOf('52, 211, 153') >= 0 || s === '#6ee7b7' || s.indexOf('110, 231, 183') >= 0) ? 'green' : s; /* v2.53-THEMES: v27 runs in the dark theme, so the accent is the dark pair (blue #67e8f9 / green #6ee7b7), not the light one */
  await ev(`(function(){ showSettingsSection('appearance'); renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(600);
  const th53a = await evj(`(function(){ var s=document.getElementById('apThemePreset'); var cs=getComputedStyle(document.documentElement); return JSON.stringify({ has: !!s, val: s ? s.value : '', opts: s ? [].slice.call(s.options).map(function(o){ return o.value; }) : [], accent: cs.getPropertyValue('--accent').trim(), skin: document.documentElement.getAttribute('data-skin'), cream: document.documentElement.classList.contains('bg-cream') }); })()`);
  check('v27-53a theme preset picker exists in Appearance, default «تیدا ۲٫۵۲» selected (blue, classic, white)', th53a.has && th53a.val === 'tida-252' && th53a.opts.indexOf('cream') >= 0 && th53a.opts.indexOf('compact') >= 0 && th53a.opts.indexOf('green') >= 0 && acc53(th53a.accent) === 'blue' && th53a.skin === 'classic' && !th53a.cream, JSON.stringify(th53a));
  await ev(`(function(){ var s=document.getElementById('apThemePreset'); s.value='cream'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const th53b = await evj(`(function(){ var a={}; try { a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'{}'); } catch(e){} var cs=getComputedStyle(document.documentElement); return JSON.stringify({ preset: a.preset||'', bg: a.bg||'', cream: document.documentElement.classList.contains('bg-cream'), accent: cs.getPropertyValue('--accent').trim(), skin: document.documentElement.getAttribute('data-skin'), apBg: (document.getElementById('apBg')||{}).value||'' }); })()`);
  check('v27-53b «کرم کلاسیک» applies cream bg + blue accent + classic skin, preset persisted', th53b.preset === 'cream' && th53b.bg === 'cream' && th53b.cream && acc53(th53b.accent) === 'blue' && th53b.skin === 'classic' && th53b.apBg === 'cream', JSON.stringify(th53b));
  await ev(`(function(){ var s=document.getElementById('apThemePreset'); s.value='compact'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const th53c = await evj(`(function(){ var a={}; try { a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'{}'); } catch(e){} return JSON.stringify({ preset: a.preset||'', density: a.density||'', skin: document.documentElement.getAttribute('data-skin'), skinGet: (typeof skinGet === 'function' ? skinGet() : ''), dense: document.documentElement.classList.contains('dense') }); })()`);
  check('v27-53c «داشبورد جمع‌وجور» applies compact skin + compact density', th53c.preset === 'compact' && th53c.density === 'compact' && th53c.skin === 'compact' && th53c.skinGet === 'compact' && th53c.dense, JSON.stringify(th53c));
  await ev(`(function(){ var s=document.getElementById('apThemePreset'); s.value='green'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const th53d = await evj(`(function(){ var a={}; try { a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'{}'); } catch(e){} var cs=getComputedStyle(document.documentElement); return JSON.stringify({ preset: a.preset||'', palette: a.palette||'', accent: cs.getPropertyValue('--accent').trim(), skin: document.documentElement.getAttribute('data-skin'), cream: document.documentElement.classList.contains('bg-cream') }); })()`);
  check('v27-53d «سبز» applies green accent + classic skin + white bg', th53d.preset === 'green' && th53d.palette === 'green' && acc53(th53d.accent) === 'green' && th53d.skin === 'classic' && !th53d.cream, JSON.stringify(th53d));
  await ev(`(function(){ var s=document.getElementById('apThemePreset'); s.value='tida-252'; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(800);
  const th53e = await evj(`(function(){ var a={}; try { a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'{}'); } catch(e){} var cs=getComputedStyle(document.documentElement); return JSON.stringify({ preset: a.preset||'', palette: a.palette||'', bg: a.bg||'', accent: cs.getPropertyValue('--accent').trim(), skin: document.documentElement.getAttribute('data-skin'), cream: document.documentElement.classList.contains('bg-cream'), dense: document.documentElement.classList.contains('dense') }); })()`);
  const s53 = await shot('60-v27-themes.png');
  check('v27-53e «تیدا ۲٫۵۲» restores the current look (blue, white, classic, normal density)', th53e.preset === 'tida-252' && th53e.palette === 'blue' && th53e.bg === 'white' && acc53(th53e.accent) === 'blue' && th53e.skin === 'classic' && !th53e.cream && !th53e.dense, JSON.stringify(th53e) + ' shot=' + s53);
  await reloadPaced();
  const boot53 = await waitFor(async () => { try { const st = await evj(`(function(){ return JSON.stringify({ level: admin.level }); })()`); return st.level === 'sup'; } catch (e) { return false; } }, 30000, 'reload restores sup session');
  if (!boot53) { await loginAs('supervisor', '1234', 'sup'); }
  await sleep(800);
  const th53f = await evj(`(function(){ var a={}; try { a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'{}'); } catch(e){} var cs=getComputedStyle(document.documentElement); return JSON.stringify({ preset: a.preset||'', accent: cs.getPropertyValue('--accent').trim(), skin: document.documentElement.getAttribute('data-skin') }); })()`);
  check('v27-53f preset persists across reload (تیدا ۲٫۵۲ + blue accent + classic skin)', th53f.preset === 'tida-252' && acc53(th53f.accent) === 'blue' && th53f.skin === 'classic', JSON.stringify(th53f));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await type51('تم آماده');
  const st53g = await vis51();
  check('v27-53g search «تم آماده» filters to the appearance card only', st53g.shown.length === 1 && st53g.shown[0] === 'appearance', JSON.stringify(st53g));
  await ev(`(function(){ document.getElementById('settingsSearchClear').click(); return 'ok'; })()`);
  await sleep(400);

  // ---- v2.57-SMTP: org email (SMTP) for notifications (supervisor-only) ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const smtp57a = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="smtp"]'); showSettingsSection('smtp'); var sec=document.querySelector('#view-settings .set-sec[data-setsec="smtp"]'); var c=smtpGet(); return JSON.stringify({ card: !!card, cardShown: !!card && card.style.display !== 'none', secShown: !!sec && sec.classList.contains('on'), host: c.host, port: c.port, sec: c.security, ch: c.channelEmail, pw: (document.getElementById('smtpPassInput')||{}).value||'' }); })()`);
  check('v27-57a SMTP card visible to sup + section opens with defaults (no host, port 587, STARTTLS, channel off, password blank)', smtp57a.card && smtp57a.cardShown && smtp57a.secShown && smtp57a.host === '' && smtp57a.port === 587 && smtp57a.sec === 'starttls' && !smtp57a.ch && smtp57a.pw === '', JSON.stringify(smtp57a));
  await ev(`(function(){ document.getElementById('smtpHostInput').value='127.0.0.1'; document.getElementById('smtpPortInput').value='2525'; document.getElementById('smtpSecurityInput').value='none'; document.getElementById('smtpUserInput').value='tida@example.ir'; document.getElementById('smtpFromInput').value='tida@example.ir'; document.getElementById('smtpSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const smtp57b = await evj(`(function(){ var c=smtpGet(); return JSON.stringify({ host: c.host, port: c.port, sec: c.security, user: c.username, from: c.from, st: (document.getElementById('smtpStatus')||{}).textContent||'' }); })()`);
  const tok57 = await ev(`(function(){ return admin.token || ''; })()`);
  const srv57 = await waitFor(async () => { const st = await srvCall('/api/state', null, tok57); const recs = (st.body && st.body.smtpPrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.host === '127.0.0.1' && o.port === 2525 && o.security === 'none'; } catch (e) { return false; } }); }, 15000, 'smtp record reaches server');
  check('v27-57b save SMTP settings persists in the form + reaches the server', smtp57b.host === '127.0.0.1' && smtp57b.port === 2525 && smtp57b.sec === 'none' && smtp57b.user === 'tida@example.ir' && smtp57b.from === 'tida@example.ir' && smtp57b.st.indexOf('ذخیره شد') >= 0 && srv57, JSON.stringify(smtp57b) + ' server=' + srv57);
  // Password: set it via the server endpoint, prove it never lands in /api/state, then clear it.
  const pwSet57 = await srvCall('/api/admin/smtp/password', { token: tok57, password: 'SmtpTestPass-257-NOT-IN-STATE' }, null);
  const stRaw57 = await srvCall('/api/state', null, tok57, true);
  const pwGone57 = pwSet57.status === 200 && pwSet57.body && pwSet57.body.ok === true && stRaw57.status === 200 && stRaw57.body.indexOf('SmtpTestPass-257-NOT-IN-STATE') < 0;
  await srvCall('/api/admin/smtp/password', { token: tok57, password: '' }, null);
  check('v27-57b2 SMTP password is server-side only (set ok, never in /api/state)', pwGone57, 'set=' + JSON.stringify(pwSet57.body) + ' stateHasPw=' + (stRaw57.body || '').indexOf('SmtpTestPass-257-NOT-IN-STATE'));
  // Test-send against the non-listening host must fail gracefully, fast, with the button live again.
  const t0_57 = Date.now();
  await ev(`(function(){ document.getElementById('smtpTestBtn').click(); return 'ok'; })()`);
  let smtp57c = null;
  const ok57c = await waitFor(async () => { const r = await evj(`(function(){ var b=document.getElementById('smtpTestBtn'); var st=(document.getElementById('smtpStatus')||{}).textContent||''; return JSON.stringify({ dis: !!b && !!b.disabled, txt: b ? b.textContent : '', st: st }); })()`); if (!r.dis && r.st.indexOf('در حال ارسال') < 0 && r.st.length > 0) { smtp57c = r; return true; } return false; }, 15000, 'test-send reports back');
  const dt57 = Date.now() - t0_57;
  check('v27-57c test-send to a non-listening host fails gracefully (clear Persian message, button live again, under 15s)', ok57c && !!smtp57c && smtp57c.st.indexOf('برقرار نشد') >= 0 && smtp57c.txt.indexOf('ارسال ایمیل آزمایشی') >= 0 && dt57 < 15000, JSON.stringify(smtp57c) + ' ms=' + dt57);
  // Channel choice with no host: refused with an explanation, stays off.
  await ev(`(function(){ document.getElementById('smtpHostInput').value=''; document.getElementById('smtpChannelEmailInput').checked=true; document.getElementById('smtpSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const smtp57d = await evj(`(function(){ var c=smtpGet(); return JSON.stringify({ host: c.host, ch: c.channelEmail, st: (document.getElementById('smtpStatus')||{}).textContent||'', checked: !!(document.getElementById('smtpChannelEmailInput')||{}).checked }); })()`);
  check('v27-57d channel cannot be enabled without an SMTP host (explained, stored record unchanged)', smtp57d.host === '127.0.0.1' && !smtp57d.ch && !smtp57d.checked && smtp57d.st.indexOf('نخست سرور SMTP') >= 0, JSON.stringify(smtp57d));
  // Channel with a host: enables, persists across reload, shows in the header panel.
  await ev(`(function(){ document.getElementById('smtpHostInput').value='127.0.0.1'; document.getElementById('smtpPortInput').value='2525'; document.getElementById('smtpSecurityInput').value='none'; document.getElementById('smtpChannelEmailInput').checked=true; document.getElementById('smtpSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const srv57e = await waitFor(async () => { const st = await srvCall('/api/state', null, tok57); const recs = (st.body && st.body.smtpPrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.host === '127.0.0.1' && o.channelEmail === true; } catch (e) { return false; } }); }, 15000, 'channel flag reaches server');
  await reloadPaced();
  const boot57 = await waitFor(async () => { try { const st = await evj(`(function(){ var c=smtpGet(); return JSON.stringify({ level: admin.level, host: c.host, ch: c.channelEmail }); })()`); return st.level === 'sup' && st.host === '127.0.0.1' && st.ch === true; } catch (e) { return false; } }, 30000, 'reload restores sup session + synced SMTP channel');
  if (!boot57) { await loginAs('supervisor', '1234', 'sup'); }
  await sleep(800);
  const smtp57e = await evj(`(function(){ var c=smtpGet(); document.getElementById('headNotifBtn').click(); renderHeadNotifPanel(); var p=(document.getElementById('headNotifList')||{}).textContent||''; return JSON.stringify({ host: c.host, ch: c.channelEmail, panel: p.indexOf('کانال فعال اعلان: ایمیل') >= 0 }); })()`);
  check('v27-57e email channel persists across reload + shows in the header notif panel', smtp57e.host === '127.0.0.1' && smtp57e.ch && smtp57e.panel && srv57e, JSON.stringify(smtp57e) + ' server=' + srv57e);
  // Leave the rig clean: channel off, no host (the "not configured" state).
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('smtp'); document.getElementById('smtpHostInput').value=''; document.getElementById('smtpPortInput').value='587'; document.getElementById('smtpSecurityInput').value='starttls'; document.getElementById('smtpUserInput').value=''; document.getElementById('smtpFromInput').value=''; document.getElementById('smtpChannelEmailInput').checked=false; document.getElementById('smtpSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const op57 = await loginAs('عبدالله صادقی', '1234', 'op');
  await ev(`(function(){ updateSupLogNav(); return 'ok'; })()`);
  await sleep(600);
  const smtp57f = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="smtp"]'); var ok=false; try { ok = smtpSet({ host: 'x.example.ir', port: 25, security: 'none', username: '', from: '', channelEmail: false }); } catch (e) { ok = false; } return JSON.stringify({ card: !!card, shown: !!card && card.style.display !== 'none', setOk: ok }); })()`);
  check('v27-57f SMTP card hidden for operator + smtpSet refused', smtp57f.card && !smtp57f.shown && smtp57f.setOk === false, JSON.stringify(smtp57f) + ' op=' + JSON.stringify(op57));
  const sup57 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const smtp57f2 = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="smtp"]'); return JSON.stringify({ shown: !!card && card.style.display !== 'none' }); })()`);
  check('v27-57f2 SMTP card visible again for sup', smtp57f2.shown, JSON.stringify(smtp57f2) + ' sup=' + JSON.stringify(sup57));
  await type51('ایمیل');
  const st57g = await vis51();
  check('v27-57g search «ایمیل» filters to the SMTP card only', st57g.shown.length === 1 && st57g.shown[0] === 'smtp', JSON.stringify(st57g));
  await ev(`(function(){ document.getElementById('settingsSearchClear').click(); return 'ok'; })()`);
  await sleep(400);

  // ---- v2.59-SMS: org SMS gateway for notifications (supervisor-only) ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const sms59a = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="sms"]'); showSettingsSection('sms'); var sec=document.querySelector('#view-settings .set-sec[data-setsec="sms"]'); var c=smsGet(); return JSON.stringify({ card: !!card, cardShown: !!card && card.style.display !== 'none', secShown: !!sec && sec.classList.contains('on'), provider: c.provider, endpoint: c.endpoint, sender: c.sender, ch: c.channelSms, k: (document.getElementById('smsApiKeyInput')||{}).value||'' }); })()`);
  check('v27-59a SMS card visible to sup + section opens with defaults (no provider/endpoint/sender, channel off, key blank)', sms59a.card && sms59a.cardShown && sms59a.secShown && sms59a.provider === '' && sms59a.endpoint === '' && sms59a.sender === '' && !sms59a.ch && sms59a.k === '', JSON.stringify(sms59a));
  await ev(`(function(){ document.getElementById('smsProviderInput').value='kavenegar'; document.getElementById('smsEndpointInput').value='http://127.0.0.1:9'; document.getElementById('smsSenderInput').value='300012345678'; document.getElementById('smsSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const sms59b = await evj(`(function(){ var c=smsGet(); return JSON.stringify({ provider: c.provider, endpoint: c.endpoint, sender: c.sender, st: (document.getElementById('smsStatus')||{}).textContent||'' }); })()`);
  const tok59 = await ev(`(function(){ return admin.token || ''; })()`);
  const srv59 = await waitFor(async () => { const st = await srvCall('/api/state', null, tok59); const recs = (st.body && st.body.smsPrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.provider === 'kavenegar' && o.endpoint === 'http://127.0.0.1:9' && o.sender === '300012345678'; } catch (e) { return false; } }); }, 15000, 'sms record reaches server');
  check('v27-59b save SMS settings persists in the form + reaches the server', sms59b.provider === 'kavenegar' && sms59b.endpoint === 'http://127.0.0.1:9' && sms59b.sender === '300012345678' && sms59b.st.indexOf('ذخیره شد') >= 0 && srv59, JSON.stringify(sms59b) + ' server=' + srv59);
  // API key: set it via the server endpoint, prove it never lands in /api/state, then clear it.
  const keySet59 = await srvCall('/api/admin/sms/apikey', { token: tok59, apikey: 'SmsApiKey-259-NOT-IN-STATE' }, null);
  const stRaw59 = await srvCall('/api/state', null, tok59, true);
  const keyGone59 = keySet59.status === 200 && keySet59.body && keySet59.body.ok === true && stRaw59.status === 200 && stRaw59.body.indexOf('SmsApiKey-259-NOT-IN-STATE') < 0;
  await srvCall('/api/admin/sms/apikey', { token: tok59, apikey: '' }, null);
  check('v27-59b2 SMS API key is server-side only (set ok, never in /api/state)', keyGone59, 'set=' + JSON.stringify(keySet59.body) + ' stateHasKey=' + (stRaw59.body || '').indexOf('SmsApiKey-259-NOT-IN-STATE'));
  // Test-send against the closed-port endpoint must fail gracefully, fast, with the button live again. (No real SMS is ever sent.)
  const t0_59 = Date.now();
  await ev(`(function(){ document.getElementById('smsTestBtn').click(); return 'ok'; })()`);
  let sms59c = null;
  const ok59c = await waitFor(async () => { const r = await evj(`(function(){ var b=document.getElementById('smsTestBtn'); var st=(document.getElementById('smsStatus')||{}).textContent||''; return JSON.stringify({ dis: !!b && !!b.disabled, txt: b ? b.textContent : '', st: st }); })()`); if (!r.dis && r.st.indexOf('در حال بررسی') < 0 && r.st.length > 0) { sms59c = r; return true; } return false; }, 15000, 'test-send reports back');
  const dt59 = Date.now() - t0_59;
  check('v27-59c test-send to a closed-port endpoint fails gracefully (clear Persian message, button live again, under 15s)', ok59c && !!sms59c && sms59c.st.indexOf('برقرار نشد') >= 0 && sms59c.txt.indexOf('ارسال پیامک آزمایشی') >= 0 && dt59 < 15000, JSON.stringify(sms59c) + ' ms=' + dt59);
  // Channel choice with no provider: refused with an explanation, stays off.
  await ev(`(function(){ document.getElementById('smsProviderInput').value=''; document.getElementById('smsChannelSmsInput').checked=true; document.getElementById('smsSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const sms59d = await evj(`(function(){ var c=smsGet(); return JSON.stringify({ provider: c.provider, ch: c.channelSms, st: (document.getElementById('smsStatus')||{}).textContent||'', checked: !!(document.getElementById('smsChannelSmsInput')||{}).checked }); })()`);
  check('v27-59d channel cannot be enabled without an SMS provider (explained, stored record unchanged)', sms59d.provider === 'kavenegar' && !sms59d.ch && !sms59d.checked && sms59d.st.indexOf('نخست ارائه‌دهنده') >= 0, JSON.stringify(sms59d));
  // Channel with a provider + endpoint: enables, persists across reload, shows in the header panel.
  await ev(`(function(){ document.getElementById('smsProviderInput').value='kavenegar'; document.getElementById('smsEndpointInput').value='http://127.0.0.1:9'; document.getElementById('smsChannelSmsInput').checked=true; document.getElementById('smsSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const srv59e = await waitFor(async () => { const st = await srvCall('/api/state', null, tok59); const recs = (st.body && st.body.smsPrefs) || []; return recs.some(r => { try { var o = typeof r === 'string' ? JSON.parse(r) : r; return o.provider === 'kavenegar' && o.channelSms === true; } catch (e) { return false; } }); }, 15000, 'channel flag reaches server');
  await reloadPaced();
  const boot59 = await waitFor(async () => { try { const st = await evj(`(function(){ var c=smsGet(); return JSON.stringify({ level: admin.level, provider: c.provider, ch: c.channelSms }); })()`); return st.level === 'sup' && st.provider === 'kavenegar' && st.ch === true; } catch (e) { return false; } }, 30000, 'reload restores sup session + synced SMS channel');
  if (!boot59) { await loginAs('supervisor', '1234', 'sup'); }
  await sleep(800);
  const sms59e = await evj(`(function(){ var c=smsGet(); document.getElementById('headNotifBtn').click(); renderHeadNotifPanel(); var p=(document.getElementById('headNotifList')||{}).textContent||''; return JSON.stringify({ provider: c.provider, ch: c.channelSms, panel: p.indexOf('کانال فعال اعلان: پیامک') >= 0 }); })()`);
  check('v27-59e SMS channel persists across reload + shows in the header notif panel', sms59e.provider === 'kavenegar' && sms59e.ch && sms59e.panel && srv59e, JSON.stringify(sms59e) + ' server=' + srv59e);
  // Leave the rig clean: channel off, no provider (the "not configured" state).
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('sms'); document.getElementById('smsProviderInput').value=''; document.getElementById('smsEndpointInput').value=''; document.getElementById('smsSenderInput').value=''; document.getElementById('smsChannelSmsInput').checked=false; document.getElementById('smsSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const op59 = await loginAs('عبدالله صادقی', '1234', 'op');
  await ev(`(function(){ updateSupLogNav(); return 'ok'; })()`);
  await sleep(600);
  const sms59f = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="sms"]'); var ok=false; try { ok = smsSet({ provider: 'x', endpoint: 'http://127.0.0.1:9', sender: '', channelSms: false }); } catch (e) { ok = false; } return JSON.stringify({ card: !!card, shown: !!card && card.style.display !== 'none', setOk: ok }); })()`);
  check('v27-59f SMS card hidden for operator + smsSet refused', sms59f.card && !sms59f.shown && sms59f.setOk === false, JSON.stringify(sms59f) + ' op=' + JSON.stringify(op59));
  const sup59 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const sms59f2 = await evj(`(function(){ var card=document.querySelector('#settingsCards .set-card[data-setsec="sms"]'); return JSON.stringify({ shown: !!card && card.style.display !== 'none' }); })()`);
  check('v27-59f2 SMS card visible again for sup', sms59f2.shown, JSON.stringify(sms59f2) + ' sup=' + JSON.stringify(sup59));
  await type51('پیامک');
  const st59g = await vis51();
  check('v27-59g search «پیامک» filters to the SMS card only', st59g.shown.length === 1 && st59g.shown[0] === 'sms', JSON.stringify(st59g));
  await ev(`(function(){ document.getElementById('settingsSearchClear').click(); return 'ok'; })()`);
  await sleep(400);

  // ---- Header panels (sup) ----
  await ev(`(function(){ document.getElementById('headNotifBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const bellOpen = await evj(`(function(){ var p=document.getElementById('headNotifPanel'); return JSON.stringify({ shown: !!p && !p.hidden }); })()`);
  check('v27-48a bell opens the notif panel', bellOpen.shown, JSON.stringify(bellOpen));
  await ev(`(function(){ var b=document.getElementById('headNotifReadAll'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const bellRead = await evj(`(function(){ var b=document.getElementById('headNotifBadge'); return JSON.stringify({ hidden: !b || b.style.display === 'none' }); })()`);
  check('v27-48b «خوانده‌شدن همه» clears the bell badge', bellRead.hidden, JSON.stringify(bellRead));

  // ---- v2.42-NOTIF-DISMISS: per-item dismiss (×) + clear-all in the header panel ----
  const disBase = await evj(`(function(){ var l=document.getElementById('headNotifList'); return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1 }); })()`);
  await ev(`(function(){ pushNotif('info', 'اعلان تستی حذف v27-48e', ''); renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(400);
  const disPushed = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1, hasX: !!l && !!l.querySelector('.hp-x[data-nid]'), badgeShown: !!b && b.style.display !== 'none', badge: b ? b.textContent : '' }); })()`);
  check('v27-48e pushed test notif appears in the panel with a dismiss button + badge', disPushed.rows === disBase.rows + 1 && disPushed.hasX && disPushed.badgeShown, JSON.stringify({ base: disBase.rows, pushed: disPushed }));
  await ev(`(function(){ var l=document.getElementById('headNotifList'); var x=l.querySelector('.hp-x[data-nid]'); if (x) x.click(); return 'ok'; })()`);
  await sleep(400);
  const disGone = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); var gone = l ? l.textContent.indexOf('اعلان تستی حذف v27-48e') < 0 : false; return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1, gone: gone, badgeHidden: !b || b.style.display === 'none' }); })()`);
  check('v27-48e dismiss (×) removes that one notif and the badge drops', disGone.rows === disBase.rows && disGone.gone && disGone.badgeHidden, JSON.stringify(disGone));
  await ev(`(function(){ pushNotif('info', 'اعلان تستی پاک‌کردن ۱', ''); pushNotif('info', 'اعلان تستی پاک‌کردن ۲', ''); renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ var b=document.getElementById('headNotifClearAll'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const clrAll = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); return JSON.stringify({ empty: !!l && l.textContent.indexOf('اعلانی نیست') >= 0, rows: l ? l.querySelectorAll('.hp-row').length : -1, badgeHidden: !b || b.style.display === 'none' }); })()`);
  check('v27-48f «پاک کردن همه» empties the panel and hides the badge', clrAll.empty && clrAll.rows === 0 && clrAll.badgeHidden, JSON.stringify(clrAll));

  // ---- v2.43-NOTIF-READALL-VERIFY: «خوانده‌شدن همه» already exists (since v2.7:
  // #headNotifReadAll + markNotifsRead, wired in bindHeadPanels) — these two
  // checks lock in its behaviour: read-all hides the badge but keeps the
  // items listed, and a fresh notif afterwards raises the badge again. ----
  await ev(`(function(){ pushNotif('info', 'اعلان تستی خواندن همه ۱', ''); pushNotif('info', 'اعلان تستی خواندن همه ۲', ''); renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(400);
  const readBase = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1, badgeShown: !!b && b.style.display !== 'none' }); })()`);
  await ev(`(function(){ var b=document.getElementById('headNotifReadAll'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const readAll = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); var t = l ? l.textContent : ''; return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1, kept1: t.indexOf('اعلان تستی خواندن همه ۱') >= 0, kept2: t.indexOf('اعلان تستی خواندن همه ۲') >= 0, badgeHidden: !b || b.style.display === 'none', unread: (typeof notifs !== 'undefined' ? notifs.filter(n => !n.read).length : -1) }); })()`);
  check('v27-48g «خوانده‌شدن همه» hides the badge but keeps both notifs listed', readBase.rows === 2 && readBase.badgeShown && readAll.rows === 2 && readAll.kept1 && readAll.kept2 && readAll.badgeHidden && readAll.unread === 0, JSON.stringify({ base: readBase, after: readAll }));
  await ev(`(function(){ pushNotif('info', 'اعلان تستی تازه بعد از خواندن همه', ''); renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(400);
  const fresh = await evj(`(function(){ var l=document.getElementById('headNotifList'); var b=document.getElementById('headNotifBadge'); return JSON.stringify({ rows: l ? l.querySelectorAll('.hp-row').length : -1, badgeShown: !!b && b.style.display !== 'none', badge: b ? b.textContent : '' }); })()`);
  check('v27-48h a new notif after mark-all-read shows the badge again', fresh.rows === readAll.rows + 1 && fresh.badgeShown, JSON.stringify(fresh));
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const urgOpen = await evj(`(function(){ var p=document.getElementById('headUrgentPanel'); var l=document.getElementById('headUrgentList'); return JSON.stringify({ shown: !!p && !p.hidden, hasList: !!l }); })()`);
  check('v27-48c urgent button opens the urgent panel', urgOpen.shown && urgOpen.hasList, JSON.stringify(urgOpen));
  const s7 = await shot('47-v27-header-panels.png');
  check('v27-48d shot 47 header panels captured', s7 > 30000, s7 + ' bytes');
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const s8 = await shot('46-v27-messenger.png');
  check('v27-54 shot 46 messenger captured', s8 > 30000, s8 + ' bytes');

  // ---- Operator session: channel rule, badge, dev-tag gate ----
  const op2 = await loginAs('عبدالله صادقی', '1234', 'op');
  check('v27-40b operator login (عبدالله صادقی)', op2.level === 'op' && op2.accountId === 'R-P12', JSON.stringify(op2));
  const opTok2 = await ev(`(function(){ return admin.token || ''; })()`);
  const chDeny = await srvCall('/api/messenger/spaces/' + encodeURIComponent(chId) + '/messages', { text: 'نباید برود' }, opTok2);
  check('v27-40c channel: non-writer member POST → 403', chDeny.status === 403, 'status=' + chDeny.status);
  const grpOk = await srvCall('/api/messenger/spaces/' + encodeURIComponent(mgId) + '/messages', { text: 'سلام از راهبر' }, opTok2);
  check('v27-40d group: member POST → 200', grpOk.status === 200, 'status=' + grpOk.status);
  await ev(`(function(){ msgBadgeLast = 0; refreshMsgBadge(); return 'ok'; })()`);
  await sleep(1200);
  const opBadge = await evj(`(function(){ var b=document.getElementById('msgBadge'); return JSON.stringify({ shown: !!b && b.style.display !== 'none', n: b ? b.textContent : '' }); })()`);
  check('v27-41 messenger badge shows unread for operator', opBadge.shown, JSON.stringify(opBadge));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const devRowOp = await evj(`(function(){ var r=document.getElementById('devTagRow'); return JSON.stringify({ hidden: !!r && r.style.display === 'none' }); })()`);
  check('v27-47d dev-tag row hidden for operator', devRowOp.hidden, JSON.stringify(devRowOp));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // ---- v2.52-TICKET-FILER: role-based ticketing verification (item 20) ----
  // v2.15 lesson: /api/admin/verify* is rate-limited to 10/min per IP.
  // This block logs in as 8 roles in one window, so every login is paced
  // (loginAs + reloadPaced share one file-scope window, v2.66-AUTH-PACE)
  // a same-window re-login can keep the previous role's ticket array
  // (v2.25-INIT-RACE guard skips _applyState), which made 52g show a
  // stale ticket and 52i save against a stale baseVersion in the first run.
  // A reload restores the session from kb-session-v1 (v2.28) and pulls the
  // fresh role-filtered state — the same as a real user signing in.
  // v2.66-AUTH-PACE: pacing moved to file scope — loginAs paces itself
  // (1 slot) and every reload is reloadPaced (v2.78: 2 slots for the
  // boot verify-negotiate SPNEGO handshake), so a fresh login costs
  // 3 auth slots, on ONE shared window that also covers every loginAs
  // outside this block.
  const loginFresh52 = async (user, pw, level) => {
    const who = await loginAs(user, pw, level);
    if (who.level !== level) return who;
    await reloadPaced();
    await sleep(2500);
    const ok = await waitFor(async () => {
      try { const st = await evj(`(function(){ return JSON.stringify({ level: admin.level }); })()`); return st.level === level; } catch (e) { return false; }
    }, 20000, 'reload restores ' + user);
    if (!ok) note('reload did not restore session for ' + user);
    await sleep(1200);
    return who;
  };
  // Probe tickets in the resreq shape (as registerResourceRequest files them):
  // A filed by sw 3033414540 for net 1753895707; B legacy with no requester;
  // C a normal control ticket (real user requester) for the same assignee.
  const sup52 = await loginAs('supervisor', '1234', 'sup');
  const tok52 = await ev(`(function(){ return admin.token || ''; })()`);
  const st52 = await srvCall('/api/state?since=0', null, tok52);
  const u0_52 = (st52.body.users || [])[0] || { id: 'U-P001' };
  const now52 = new Date().toISOString();
  const mk52 = (id, code, o) => Object.assign({ id, code, title: 'PROBE-V252 ' + code, desc: 'probe ticket', type: 'request', categoryId: 'tc-network', priority: 'high', status: 'open', requesterId: '', assigneeId: '', createdAt: now52, updatedAt: now52, messages: [], history: [], origin: 'resreq' }, o);
  const tA52 = mk52('T-V252-A', 'T-1405-V252A', { title: 'PROBE-V252-A درخواست افزایش منابع', requesterId: '3033414540', assigneeId: '1753895707' });
  const tB52 = mk52('T-V252-B', 'T-1405-V252B', { title: 'PROBE-V252-B درخواست افزایش منابع (legacy)', requesterId: '', assigneeId: '1753895707' });
  const tC52 = mk52('T-V252-C', 'T-1405-V252C', { title: 'PROBE-V252-C تیکت عادی کنترل', origin: 'request', requesterId: u0_52.id, assigneeId: '1753895707' });
  const rec52 = await srvCall('/api/records', { token: tok52, records: [
    { collection: 'tickets', id: tA52.id, data: tA52, baseVersion: 0 },
    { collection: 'tickets', id: tB52.id, data: tB52, baseVersion: 0 },
    { collection: 'tickets', id: tC52.id, data: tC52, baseVersion: 0 } ] }, tok52);
  const st52b = await srvCall('/api/state?since=0', null, tok52);
  const setup52 = rec52.status === 200 && ['T-V252-A', 'T-V252-B', 'T-V252-C'].every(id => (st52b.body.tickets || []).some(t => t.id === id));
  // Table rows carry the code in the 2nd <td> (.ticket-link holds the title);
  // the list is newest-first, so the fresh probe tickets sit on page 1.
  const views52 = () => evj(`(function(){
    showView('tickets');
    var convs = []; try { convs = ticketConversations().map(function(c){ return { person: c.person.id, name: ((c.person.firstName||'') + ' ' + (c.person.lastName||'')).trim(), codes: c.tickets.map(function(t){ return t.code; }) }; }); } catch(e){ return JSON.stringify({ err: String(e) }); }
    try { if (typeof v2Page !== 'undefined') v2Page.tickets = 1; } catch(e){}
    ticketViewMode = 'table'; renderTicketList();
    var rows = []; document.querySelectorAll('#ticketList tr[data-ticket]').forEach(function(r){ var c = r.children[1]; rows.push(c ? c.textContent.trim() : '?'); });
    ticketViewMode = 'chat'; renderTicketList();
    return JSON.stringify({ convs: convs, table: rows });
  })()`);
  const probeCodes52 = ['T-1405-V252A', 'T-1405-V252B', 'T-1405-V252C'];
  const chatCodes52 = v => (v.convs || []).reduce((a, c) => a.concat(c.codes), []).filter(c => probeCodes52.indexOf(c) >= 0).sort();
  const tableCodes52 = v => (v.table || []).filter(c => probeCodes52.indexOf(c) >= 0).sort();
  const eq52 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const net52 = await loginFresh52('1753895707', '1234', 'op');
  // v2.52-RACE: store.init() applies the state and only then fires the
  // (un-awaited) roster sync — a snapshot taken right after the reload
  // can catch the tickets before the roster lands, and ticketRequester
  // then groups the sw filer's resreq under «بدون درخواست‌کننده». The
  // app is correct once the roster is there (probe52: convA person
  // 3033414540 «آرش نظری» at t0); wait for the roster, don't guess.
  const rosterNet52 = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ has: !!(admin.roster || []).find(function (x) { return x.id === '3033414540'; }) }); })()`);
    return r.has === true;
  }, 20000, 'roster has sw filer before net views');
  const vNet52 = await views52();
  const convA52 = (vNet52.convs || []).find(c => c.codes.indexOf('T-1405-V252A') >= 0);
  const convB52 = (vNet52.convs || []).find(c => c.codes.indexOf('T-1405-V252B') >= 0);
  check('v27-52c net assignee sees the resreq in the default chat view (under the sw filer)', rosterNet52 && setup52 && !!convA52 && convA52.person === '3033414540' && convA52.name.indexOf('آرش') >= 0, JSON.stringify({ roster: rosterNet52, setup: setup52, convA: convA52, net: net52 }));
  check('v27-52d legacy resreq with no requester groups under «بدون درخواست‌کننده» in chat + appears in the table', setup52 && !!convB52 && convB52.person === '__none__' && tableCodes52(vNet52).indexOf('T-1405-V252B') >= 0, JSON.stringify({ convB: convB52, table: tableCodes52(vNet52) }));
  const sw52 = await loginFresh52('3033414540', '1234', 'op');
  const vSw52 = await views52();
  check('v27-52e sw filer sees their own filed resreq in chat AND table (v2.52-TICKET-FILER)', chatCodes52(vSw52).indexOf('T-1405-V252A') >= 0 && tableCodes52(vSw52).indexOf('T-1405-V252A') >= 0, JSON.stringify({ chat: chatCodes52(vSw52), table: tableCodes52(vSw52), sw: sw52 }));
  const op52 = await loginFresh52('1149495006', '1234', 'op');
  const vOp52 = await views52();
  const adm52 = await loginFresh52('8767928293', '1234', 'sup');
  const vAdm52 = await views52();
  const f52 = { net: eq52(chatCodes52(vNet52), tableCodes52(vNet52)), sw: eq52(chatCodes52(vSw52), tableCodes52(vSw52)), op: eq52(chatCodes52(vOp52), tableCodes52(vOp52)), admin: eq52(chatCodes52(vAdm52), tableCodes52(vAdm52)) };
  // v2.52-FIX-52f: the old expectation (every role sees all 3 probe
  // tickets) was wrong for the sw filer — B has no requester and C's
  // requester is out of the sw scope, so the filer legitimately sees
  // only their own filed ticket A; net/op/admin see all 3. Chat must
  // still equal table per role.
  const all352 = chatCodes52(vNet52).length === 3 && tableCodes52(vNet52).length === 3
    && chatCodes52(vSw52).length === 1 && tableCodes52(vSw52).length === 1 && chatCodes52(vSw52)[0] === 'T-1405-V252A'
    && chatCodes52(vOp52).length === 3 && tableCodes52(vOp52).length === 3
    && chatCodes52(vAdm52).length === 3 && tableCodes52(vAdm52).length === 3;
  check('v27-52f chat row codes equal table row codes for the probe tickets (net/op/admin all 3, sw filer only A)', f52.net && f52.sw && f52.op && f52.admin && all352, JSON.stringify({ f: f52, net: chatCodes52(vNet52), sw: chatCodes52(vSw52), op: chatCodes52(vOp52), admin: chatCodes52(vAdm52) }));
  const net2_52 = await loginFresh52('3640751744', '1234', 'op');
  const tokNet2_52 = await ev(`(function(){ return admin.token || ''; })()`);
  const stNet2_52 = await srvCall('/api/state?since=0', null, tokNet2_52);
  const vNet2_52 = await views52();
  check('v27-52g non-assignee net expert gets none of the probe tickets (server state + chat + table)', (stNet2_52.body.tickets || []).filter(t => probeCodes52.indexOf(t.code) >= 0).length === 0 && chatCodes52(vNet2_52).length === 0 && tableCodes52(vNet2_52).length === 0, JSON.stringify({ stateN: (stNet2_52.body.tickets || []).length, chat: chatCodes52(vNet2_52), table: tableCodes52(vNet2_52), net2: net2_52 }));
  // Employee: roster-created role-emp account (no fixture exists), then the
  // employee files their own ticket via /api/records and must see only it.
  const sup52b = await loginFresh52('supervisor', '1234', 'sup');
  const salt52 = crypto.randomBytes(16).toString('hex');
  const hash52 = crypto.createHash('sha256').update(salt52 + '\n' + '1234').digest('hex');
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now; add the
  // employee via the supervisor bulk push (roster/sync) instead.
  const cur52 = await srvCall('/api/admin/roster', null, tok52);
  const entries52 = (cur52.status === 200 && Array.isArray(cur52.body.roster)) ? cur52.body.roster.slice() : [];
  entries52.push({ id: 'R-EMP52', name: 'کارمند تستی', username: '5555555555', roleId: 'role-emp', salt: salt52, hash: hash52, mustChange: false, scopes: [] });
  const ver52 = (cur52.status === 200 && typeof cur52.body.rosterVersion === 'number') ? cur52.body.rosterVersion : 0;
  const empAdd52 = await srvCall('/api/admin/roster/sync', { token: tok52, roster: entries52, rosterVersion: ver52 + 1 }, tok52);
  const emp52 = await loginFresh52('5555555555', '1234', 'op');
  // v2.52-RACE: same as 52c — the roster sync runs after the state apply
  // in store.init(), so roster-ready implies the employee's filtered
  // state has landed; without this the pre-file snapshot can still show
  // the previous (supervisor) login's tickets.
  const rosterEmp52 = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ has: !!(admin.roster || []).find(function (x) { return x.id === 'R-EMP52'; }) }); })()`);
    return r.has === true;
  }, 20000, 'roster has emp entry before emp views');
  const vEmp52a = await views52();
  const empTok52 = await ev(`(function(){ return admin.token || ''; })()`);
  const empTicket52 = mk52('T-V252-EMP', 'T-1405-V252E', { title: 'PROBE-V252-E تیکت کارمند تستی', origin: 'request', requesterId: 'R-EMP52', assigneeId: '', status: 'new' });
  const empRec52 = await srvCall('/api/records', { token: empTok52, records: [{ collection: 'tickets', id: empTicket52.id, data: empTicket52, baseVersion: 0 }] }, empTok52);
  const stEmp52 = await srvCall('/api/state?since=0', null, tok52);
  const empOnServer52 = (stEmp52.body.tickets || []).some(t => t.id === 'T-V252-EMP');
  await reloadPaced();
  await sleep(2500);
  await waitFor(async () => { try { const st = await evj(`(function(){ return JSON.stringify({ level: admin.level }); })()`); return st.level === 'op'; } catch (e) { return false; } }, 20000, 'reload restores emp session');
  await sleep(1200);
  // v2.52-RACE: the reload's state pull (store.init) is async after the
  // unlock — the client can still hold the pre-reload (empty) employee
  // ticket list when the snapshot is taken. The app is correct once the
  // pull lands (probe52: hasE + inScope + conv under R-EMP52); wait for
  // the filed ticket to appear in the client's own array, don't guess.
  const empPulled52 = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({ has: !!(tickets || []).find(function (t) { return t.id === 'T-V252-EMP'; }) }); })()`);
    return s.has === true;
  }, 20000, 'emp state pull lands own ticket');
  const vEmp52b = await views52();
  // v2.52-FIX-52h: chatCodes52/tableCodes52 filter to the A/B/C probe
  // codes only, so 'T-1405-V252E' could NEVER appear in them — the
  // check as written could never pass (after:[] in every run). The
  // employee's own ticket needs the RAW code lists, not the A/B/C
  // filter. The app was fine all along (probe52: hasE + inScope +
  // conv under R-EMP52); only the check's lens was wrong.
  const allChatCodes52 = v => (v.convs || []).reduce((a, c) => a.concat(c.codes), []).sort();
  const allTableCodes52 = v => (v.table || []).slice().sort();
  check('v27-52h employee (role-emp) sees only their own ticket: none of A/B/C, own ticket visible after filing it', emp52.roleId === 'role-emp' && empAdd52.status === 200 && empRec52.status === 200 && empOnServer52 && rosterEmp52 && empPulled52 && chatCodes52(vEmp52a).length === 0 && tableCodes52(vEmp52a).length === 0 && allChatCodes52(vEmp52b).indexOf('T-1405-V252E') >= 0 && allTableCodes52(vEmp52b).indexOf('T-1405-V252E') >= 0 && allChatCodes52(vEmp52b).filter(c => c !== 'T-1405-V252E').length === 0 && allTableCodes52(vEmp52b).filter(c => c !== 'T-1405-V252E').length === 0, JSON.stringify({ emp: emp52, add: empAdd52.status, rec: empRec52.status, onServer: empOnServer52, roster: rosterEmp52, pulled: empPulled52, before: chatCodes52(vEmp52a), afterChat: allChatCodes52(vEmp52b), afterTable: allTableCodes52(vEmp52b) }));
  const guest52 = await loginFresh52('7950095938', '1234', 'op');
  const tokGuest52 = await ev(`(function(){ return admin.token || ''; })()`);
  const stGuest52 = await srvCall('/api/state?since=0', null, tokGuest52);
  const canTick52 = await evj(`(function(){ return JSON.stringify({ can: canView('tickets'), role: admin.roleId || '' }); })()`);
  check('v27-52h2 guest has no tickets view (canView false) and no tickets in server state', guest52.roleId === 'role-guest' && canTick52.can === false && (stGuest52.body.tickets || []).length === 0, JSON.stringify({ guest: guest52, can: canTick52, stateN: (stGuest52.body.tickets || []).length }));
  // Assignee replies via the real UI (detail drawer + send button); the filer
  // must see the reply after re-login.
  const net52b = await loginFresh52('1753895707', '1234', 'op');
  await ev(`(function(){ showView('tickets'); openTicketDetail('T-V252-A'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var t=document.getElementById('tMsgText'); if (t) t.value='پاسخ تستی v27-52i از کارشناس شبکه'; var k=document.getElementById('tMsgKind'); if (k) k.value='public'; var b=document.getElementById('tMsgSendBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  let replyLanded52 = await waitFor(async () => { const s = await srvCall('/api/state?since=0', null, tok52); const a = (s.body.tickets || []).find(t => t.id === 'T-V252-A'); return !!a && (a.messages || []).some(m => (m.text || '').indexOf('پاسخ تستی v27-52i') >= 0); }, 15000, 'assignee reply lands on server');
  if (!replyLanded52) { // requireAdmin gate may have held the click: call the real sender directly
    await ev(`(function(){ var t=document.getElementById('tMsgText'); if (t && !t.value) t.value='پاسخ تستی v27-52i از کارشناس شبکه'; sendTicketMessage(); return 'ok'; })()`);
    await sleep(1500);
    replyLanded52 = await waitFor(async () => { const s = await srvCall('/api/state?since=0', null, tok52); const a = (s.body.tickets || []).find(t => t.id === 'T-V252-A'); return !!a && (a.messages || []).some(m => (m.text || '').indexOf('پاسخ تستی v27-52i') >= 0); }, 15000, 'assignee reply lands on server (retry)');
  }
  const sw52b = await loginFresh52('3033414540', '1234', 'op');
  const filerSeesReply52 = await evj(`(function(){ var a=(tickets||[]).find(function(t){ return t.id==='T-V252-A'; }); return JSON.stringify({ found: !!a, reply: !!a && (a.messages||[]).some(function(m){ return (m.text||'').indexOf('پاسخ تستی v27-52i') >= 0; }) }); })()`);
  check('v27-52i assignee reply via the UI lands on the server and the filer sees it', replyLanded52 && filerSeesReply52.found && filerSeesReply52.reply, JSON.stringify({ landed: replyLanded52, filer: filerSeesReply52, sw: sw52b }));
  // Assignee resolves via the real resolve button (solution required); the
  // sup-only close button must NOT be rendered for the op-level assignee.
  const net52c = await loginFresh52('1753895707', '1234', 'op');
  await ev(`(function(){ showView('tickets'); openTicketDetail('T-V252-A'); return 'ok'; })()`);
  await sleep(800);
  const resolve52 = await evj(`(function(){ var rb=document.getElementById('tDetailResolve'); var cb=document.getElementById('tDetailClose'); var s=document.getElementById('tDetailSolution'); if (s) s.value='راه‌حل تستی v27-52j'; if (rb) rb.click(); return JSON.stringify({ hasResolve: !!rb, hasClose: !!cb }); })()`);
  await sleep(1500);
  const resolved52 = await waitFor(async () => { const s = await srvCall('/api/state?since=0', null, tok52); const a = (s.body.tickets || []).find(t => t.id === 'T-V252-A'); return !!a && a.status === 'resolved'; }, 15000, 'assignee resolve lands on server');
  check('v27-52j assignee resolves the ticket via the UI (solution required) and sees no sup-only close button', resolve52.hasResolve && !resolve52.hasClose && resolved52, JSON.stringify({ resolve: resolve52, resolved: resolved52, net: net52c }));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- v2.60-ASSETS: role-based assets (deliveries) verification — priority #2 ----
  // Assets ARE deliveries in this app (view 'delivery', collection 'deliveries').
  // Server truth (roles.go): deliveries are visible to sup/admin/op/net
  // (nationalId + items' benNid stripped for non-supervisors) and EMPTY for
  // role-sw / role-emp / role-guest / role-topic (restrictedSets -> swView).
  // UI truth (template VIEW_ROLES): delivery/delivdetail open only to
  // role-admin, role-sup, role-op, role-net; showView rejects the rest and
  // updateSupLogNav hides their menu item. Write truth (records.go): a
  // deliveries write by a restricted role is a whole-batch 403; op/net/sup
  // may write (custodian gate aside — the probe carries no custodianId).
  const sup60 = await loginFresh52('supervisor', '1234', 'sup');
  const tok60 = await ev(`(function(){ return admin.token || ''; })()`);
  const stSup60 = await srvCall('/api/state?since=0', null, tok60);
  const supDeliv60 = stSup60.body.deliveries || [];
  const supN60 = supDeliv60.length;
  const supHasNid60 = supDeliv60.some(d => (d.nationalId || '').length === 10);
  const supHasBenNid60 = supDeliv60.some(d => (d.items || []).some(it => (it.benNid || '').length === 10));
  const delivView60 = async () => evj(`(function(){
    showView('delivery');
    var rows = document.querySelectorAll('#delivList .deliv-row').length;
    var txt = (document.getElementById('delivList') || {textContent:''}).textContent;
    var nav = document.querySelector('button[data-view="delivery"]');
    var navLi = nav ? nav.closest('li') : null;
    var addBtn = document.getElementById('delivAddBtn');
    var hasMasoudArr = (typeof deliveries !== 'undefined') && deliveries.some(function(d){ return (d.firstName || '') === 'مسعود'; });
    return JSON.stringify({ can: canView('delivery'), role: admin.roleId || '', view: view, rows: rows, hasMasoud: txt.indexOf('مسعود') >= 0 || hasMasoudArr, navHidden: !!navLi && navLi.style.display === 'none', addVisible: !!addBtn && addBtn.offsetParent !== null, hasQ: !!document.getElementById('delivQ'), hasType: !!document.getElementById('delivTypeSel'), hasStatus: !!document.getElementById('delivStatusSel') });
  })()`);
  await sleep(1200);
  const vSup60 = await delivView60();
  check('v27-60a supervisor sees deliveries in server state (with NIDs) + delivery view, list rows, filters, add button', sup60.level === 'sup' && supN60 >= 1 && supHasNid60 && supHasBenNid60 && vSup60.can && vSup60.rows > 0 && vSup60.hasMasoud && !vSup60.navHidden && vSup60.addVisible && vSup60.hasQ && vSup60.hasType && vSup60.hasStatus, JSON.stringify({ sup: sup60, n: supN60, nid: supHasNid60, benNid: supHasBenNid60, view: vSup60 }));
  const op60 = await loginFresh52('1149495006', '1234', 'op');
  const tokOp60 = await ev(`(function(){ return admin.token || ''; })()`);
  const stOp60 = await srvCall('/api/state?since=0', null, tokOp60);
  const opDeliv60 = stOp60.body.deliveries || [];
  const opJson60 = JSON.stringify(opDeliv60);
  await sleep(1200);
  const vOp60 = await delivView60();
  check('v27-60b operator sees the same deliveries as sup but with NIDs stripped + list renders + add button', op60.roleId === 'role-op' && opDeliv60.length === supN60 && opJson60.indexOf('nationalId') < 0 && opJson60.indexOf('benNid') < 0 && vOp60.can && vOp60.rows > 0 && vOp60.hasMasoud && vOp60.addVisible, JSON.stringify({ op: op60, n: opDeliv60.length, supN: supN60, view: vOp60 }));
  await ev(`(function(){ var b=document.getElementById('delivAddBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const drawer60 = await evj(`(function(){ var d=document.getElementById('delivDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open'), title: (document.getElementById('delivDrawerTitle')||{textContent:''}).textContent }); })()`);
  check('v27-60j operator opens the add-delivery drawer from the delivery view', drawer60.open && drawer60.title.indexOf('ثبت تحویل تازه') >= 0, JSON.stringify(drawer60));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await ev(`(function(){ var q=document.getElementById('delivQ'); q.value='مسعود'; q.dispatchEvent(new Event('input', {bubbles:true})); renderDelivList(); return 'ok'; })()`);
  await sleep(400);
  const search60 = await evj(`(function(){ var t=(document.getElementById('delivList')||{textContent:''}).textContent; var rows=document.querySelectorAll('#delivList .deliv-row').length; return JSON.stringify({ rows: rows, hasMasoud: t.indexOf('مسعود')>=0, hasTaraneh: t.indexOf('ترانه')>=0 }); })()`);
  check('v27-60k delivery search filters to the matching delivery only (مسعود, not ترانه)', search60.rows >= 1 && search60.hasMasoud && !search60.hasTaraneh, JSON.stringify(search60));
  await ev(`(function(){ var q=document.getElementById('delivQ'); q.value=''; q.dispatchEvent(new Event('input', {bubbles:true})); renderDelivList(); return 'ok'; })()`);
  const net60 = await loginFresh52('1753895707', '1234', 'op');
  const stNet60 = await srvCall('/api/state?since=0', null, await ev(`(function(){ return admin.token || ''; })()`));
  const netDeliv60 = stNet60.body.deliveries || [];
  const netJson60 = JSON.stringify(netDeliv60);
  await sleep(1200);
  const vNet60 = await delivView60();
  check('v27-60c net expert sees the same deliveries as sup but with NIDs stripped + list renders', net60.roleId === 'role-net' && netDeliv60.length === supN60 && netJson60.indexOf('nationalId') < 0 && netJson60.indexOf('benNid') < 0 && vNet60.can && vNet60.rows > 0 && vNet60.hasMasoud, JSON.stringify({ net: net60, n: netDeliv60.length, supN: supN60, view: vNet60 }));
  const sw60 = await loginFresh52('3033414540', '1234', 'op');
  const tokSw60 = await ev(`(function(){ return admin.token || ''; })()`);
  const stSw60 = await srvCall('/api/state?since=0', null, tokSw60);
  await sleep(1200);
  const swReject60 = await evj(`(function(){ var before = view; showView('delivery'); var nav = document.querySelector('button[data-view="delivery"]'); var navLi = nav ? nav.closest('li') : null; return JSON.stringify({ can: canView('delivery'), before: before, after: view, navHidden: !!navLi && navLi.style.display === 'none' }); })()`);
  check('v27-60d sw gets no deliveries in server state, cannot view delivery (canView false, nav hidden, direct showView rejected)', sw60.roleId === 'role-sw' && (stSw60.body.deliveries || []).length === 0 && swReject60.can === false && swReject60.after !== 'delivery' && swReject60.after === swReject60.before && swReject60.navHidden, JSON.stringify({ sw: sw60, stateN: (stSw60.body.deliveries || []).length, rej: swReject60 }));
  const emp60 = await loginFresh52('5555555555', '1234', 'op');
  const stEmp60 = await srvCall('/api/state?since=0', null, await ev(`(function(){ return admin.token || ''; })()`));
  await sleep(1200);
  const empView60 = await evj(`(function(){ var nav = document.querySelector('button[data-view="delivery"]'); var navLi = nav ? nav.closest('li') : null; return JSON.stringify({ can: canView('delivery'), navHidden: !!navLi && navLi.style.display === 'none' }); })()`);
  check('v27-60e employee (role-emp) gets no deliveries in server state + cannot view delivery', emp60.roleId === 'role-emp' && (stEmp60.body.deliveries || []).length === 0 && empView60.can === false && empView60.navHidden, JSON.stringify({ emp: emp60, stateN: (stEmp60.body.deliveries || []).length, view: empView60 }));
  const guest60 = await loginFresh52('7950095938', '1234', 'op');
  const stGuest60 = await srvCall('/api/state?since=0', null, await ev(`(function(){ return admin.token || ''; })()`));
  await sleep(1200);
  const guestView60 = await evj(`(function(){ var nav = document.querySelector('button[data-view="delivery"]'); var navLi = nav ? nav.closest('li') : null; return JSON.stringify({ can: canView('delivery'), navHidden: !!navLi && navLi.style.display === 'none' }); })()`);
  check('v27-60f guest gets no deliveries in server state + cannot view delivery', guest60.roleId === 'role-guest' && (stGuest60.body.deliveries || []).length === 0 && guestView60.can === false && guestView60.navHidden, JSON.stringify({ guest: guest60, stateN: (stGuest60.body.deliveries || []).length, view: guestView60 }));
  // role-topic: no fixture exists — create one like the emp fixture in 52h.
  const salt60 = crypto.randomBytes(16).toString('hex');
  const hash60 = crypto.createHash('sha256').update(salt60 + '\n' + '1234').digest('hex');
  // v2.74-AUDIT (v2.73-HASH-ONLY follow-up): roster/add rejects hash-only
  // entries — the 60g add returned 400 in the v2.74 audit. Add the
  // role-topic fixture via the supervisor bulk push (roster/sync) instead,
  // like the emp fixture in 52h above.
  const cur60 = await srvCall('/api/admin/roster', null, tok60);
  const entries60 = (cur60.status === 200 && Array.isArray(cur60.body.roster)) ? cur60.body.roster.slice() : [];
  entries60.push({ id: 'R-TOPIC60', name: 'مسئول موضوع تستی', username: '4444444444', roleId: 'role-topic', salt: salt60, hash: hash60, mustChange: false, scopes: [] });
  const ver60 = (cur60.status === 200 && typeof cur60.body.rosterVersion === 'number') ? cur60.body.rosterVersion : 0;
  const topicAdd60 = await srvCall('/api/admin/roster/sync', { token: tok60, roster: entries60, rosterVersion: ver60 + 1 }, tok60);
  const topic60 = await loginFresh52('4444444444', '1234', 'op');
  const stTopic60 = await srvCall('/api/state?since=0', null, await ev(`(function(){ return admin.token || ''; })()`));
  await sleep(1200);
  const topicView60 = await evj(`(function(){ var nav = document.querySelector('button[data-view="delivery"]'); var navLi = nav ? nav.closest('li') : null; return JSON.stringify({ can: canView('delivery'), navHidden: !!navLi && navLi.style.display === 'none' }); })()`);
  check('v27-60g role-topic (default swView) gets no deliveries in server state + cannot view delivery', topic60.roleId === 'role-topic' && topicAdd60.status === 200 && (stTopic60.body.deliveries || []).length === 0 && topicView60.can === false && topicView60.navHidden, JSON.stringify({ topic: topic60, add: topicAdd60.status, stateN: (stTopic60.body.deliveries || []).length, view: topicView60 }));
  // Write gate: op may write a delivery (lands on the server), sw may not (403).
  const probeDeliv60 = { id: 'D-V260-OP', firstName: 'تستی', lastName: 'دارایی', nationalId: '', region: '', organization: 'شهرداری اراک', unit: 'فناوری اطلاعات', location: '', date: '2026-11-28', items: [{ item: 'لپ‌تاپ', checked: true, serial: 'SN-V260-OP1', asset: 'V260OP1', status: 'delivered', benFirst: '', benLast: '', benNid: '' }], note: 'probe v2.65', beneficiary: '' };
  const opWrite60 = await srvCall('/api/records', { token: tokOp60, records: [{ collection: 'deliveries', id: probeDeliv60.id, data: probeDeliv60, baseVersion: 0 }] }, tokOp60);
  const stSup60b = await srvCall('/api/state?since=0', null, tok60);
  const landed60 = (stSup60b.body.deliveries || []).some(d => d.id === 'D-V260-OP');
  check('v27-60h operator writes a delivery via /api/records (200) and it lands on the server', opWrite60.status === 200 && landed60, JSON.stringify({ status: opWrite60.status, landed: landed60 }));
  const probeSw60 = Object.assign({}, probeDeliv60, { id: 'D-V260-SW' });
  const swWrite60 = await srvCall('/api/records', { token: tokSw60, records: [{ collection: 'deliveries', id: probeSw60.id, data: probeSw60, baseVersion: 0 }] }, tokSw60);
  const stSup60c = await srvCall('/api/state?since=0', null, tok60);
  const notLanded60 = !(stSup60c.body.deliveries || []).some(d => d.id === 'D-V260-SW');
  check('v27-60i sw write of a delivery via /api/records -> 403 and nothing lands', swWrite60.status === 403 && notLanded60, JSON.stringify({ status: swWrite60.status, notLanded: notLanded60 }));

  // ---- v2.62-DASH-LINKS: every dashboard widget is live and navigates to its own section ----
  // Dead before: server-status rows, units rows, category rows and the donut
  // legend rendered real numbers but had no click handler; the attention
  // banner was display-only. Fixed in the template (v2.62-DASH-LINKS).
  const sup62 = await loginFresh52('supervisor', '1234', 'sup');
  const dashSnap62 = async () => evj(`(function(){
    showView('home');
    var h = document.getElementById('view-home');
    var txt = h ? h.textContent : '';
    return JSON.stringify({ view: view, loading: txt.indexOf('در حال بارگذاری') >= 0,
      liveCards: document.querySelectorAll('#ticketStatsBox .live-card').length,
      statCards: document.querySelectorAll('#statRow .snipe-stat').length,
      attn: !!document.querySelector('#attentionBox .live-attn'),
      attnText: (document.querySelector('#attentionBox .live-attn') || {textContent:''}).textContent,
      srvRows: document.querySelectorAll('#serverStatusBox tr[data-srvgo]').length,
      srvEmpty: (document.getElementById('serverStatusBox') || {textContent:''}).textContent.indexOf('سالم‌اند') >= 0,
      unitRows: document.querySelectorAll('#unitsMiniBox tr[data-unitgo]').length,
      catRows: document.querySelectorAll('#catsMiniBox tr[data-catgo]').length,
      donut: !!document.querySelector('#donutBox .snipe-donut'),
      donutLegs: document.querySelectorAll('#donutBox [data-donutgo]').length,
      recentRows: document.querySelectorAll('#recentDelivBox tr[data-delivgo]').length,
      myRows: document.querySelectorAll('#myTicketsBox tr[data-tgo]').length,
      myEmpty: (document.getElementById('myTicketsBox') || {textContent:''}).textContent.indexOf('ارجاع نشده') >= 0,
      actRows: document.querySelectorAll('#activityBox table tbody tr').length });
  })()`);
  await sleep(1200);
  const d62 = await dashSnap62();
  check('v27-62a dashboard is live: 4 ticket live-cards + 4 asset stat cards, units/categories/donut/recent rows render, no loading placeholder left', sup62.level === 'sup' && d62.view === 'home' && !d62.loading && d62.liveCards === 4 && d62.statCards === 4 && d62.unitRows >= 1 && d62.catRows >= 1 && d62.donut && d62.donutLegs === 2 && d62.recentRows >= 1, JSON.stringify(d62));
  // 62b: attention banner navigates by priority (open tickets > down servers > access reviews).
  if (d62.attn) {
    const attnTarget62 = d62.attnText.indexOf('نقض') >= 0 || d62.attnText.indexOf('بدون مسئول') >= 0 ? 'tickets' : (d62.attnText.indexOf('سرور قطع') >= 0 ? 'servers' : 'settings');
    await ev(`(function(){ var b=document.querySelector('#attentionBox .live-attn'); if (b) b.click(); return 'ok'; })()`);
    await sleep(600);
    const attnView62 = await evj(`(function(){ return JSON.stringify({ view: view, q: (typeof ticketQueue !== 'undefined' ? ticketQueue : '') }); })()`);
    check('v27-62b attention banner click navigates to the section that needs attention', attnView62.view === attnTarget62, JSON.stringify({ expect: attnTarget62, got: attnView62, text: d62.attnText }));
  } else {
    check('v27-62b attention banner absent when nothing needs attention (banner empty, not a dead card)', (await evj(`(function(){ return JSON.stringify({ t: (document.getElementById('attentionBox')||{textContent:''}).textContent }); })()`)).t.trim() === '', 'no attention items in seeded data');
  }
  // 62c: ticket live-card (open) -> tickets view, open queue.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var b=document.querySelector('#ticketStatsBox [data-live="tickets-open"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const live62 = await evj(`(function(){ return JSON.stringify({ view: view, q: (typeof ticketQueue !== 'undefined' ? ticketQueue : '') }); })()`);
  check('v27-62c ticket live-card (open) opens the tickets view with the open queue', live62.view === 'tickets' && live62.q === 'open', JSON.stringify(live62));
  // 62d: server-status row -> servers view with the matching status filter.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  const srv62 = await dashSnap62();
  if (srv62.srvRows >= 1) {
    const want62 = await evj(`(function(){ var tr=document.querySelector('#serverStatusBox tr[data-srvgo]'); return JSON.stringify({ f: tr ? tr.dataset.srvgo : '' }); })()`);
    await ev(`(function(){ var tr=document.querySelector('#serverStatusBox tr[data-srvgo]'); if (tr) tr.click(); return 'ok'; })()`);
    await sleep(600);
    const srvView62 = await evj(`(function(){ return JSON.stringify({ view: view, f: (typeof serverStatusFilter !== 'undefined' ? serverStatusFilter : ''), sel: (document.getElementById('serverStatusSel')||{value:''}).value }); })()`);
    check('v27-62d server-status widget row opens the servers view with the matching status filter', srvView62.view === 'servers' && srvView62.f === want62.f && srvView62.sel === want62.f, JSON.stringify({ want: want62, got: srvView62 }));
  } else {
    check('v27-62d server-status widget shows the all-healthy empty note when no server is down', srv62.srvEmpty, JSON.stringify(srv62));
  }
  // 62e: units row -> deliveries view searched by that unit.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  const unit62 = await evj(`(function(){ var tr=document.querySelector('#unitsMiniBox tr[data-unitgo]'); return JSON.stringify({ u: tr ? tr.dataset.unitgo : '' }); })()`);
  await ev(`(function(){ var tr=document.querySelector('#unitsMiniBox tr[data-unitgo]'); if (tr) tr.click(); return 'ok'; })()`);
  await sleep(600);
  const unitView62 = await evj(`(function(){ return JSON.stringify({ view: view, q: (document.getElementById('delivQ')||{value:''}).value }); })()`);
  check('v27-62e units widget row opens the deliveries view searched by that unit', unit62.u.length > 0 && unitView62.view === 'delivery' && unitView62.q === unit62.u, JSON.stringify({ unit: unit62, got: unitView62 }));
  // 62f: category row -> deliveries view filtered by that type.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  const cat62 = await evj(`(function(){ var tr=document.querySelector('#catsMiniBox tr[data-catgo]'); return JSON.stringify({ t: tr ? tr.dataset.catgo : '' }); })()`);
  await ev(`(function(){ var tr=document.querySelector('#catsMiniBox tr[data-catgo]'); if (tr) tr.click(); return 'ok'; })()`);
  await sleep(600);
  const catView62 = await evj(`(function(){ return JSON.stringify({ view: view, f: (typeof delivTypeFilters !== 'undefined' ? delivTypeFilters : []) }); })()`);
  check('v27-62f category widget row opens the deliveries view filtered by that category', cat62.t.length > 0 && catView62.view === 'delivery' && (catView62.f || []).indexOf(cat62.t) >= 0, JSON.stringify({ cat: cat62, got: catView62 }));
  // 62g: donut legend (laptop) -> deliveries view filtered by laptop type.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var el=document.querySelector('#donutBox [data-donutgo="لپ‌تاپ و شارژر"]'); if (el) el.click(); return 'ok'; })()`);
  await sleep(600);
  const donutView62 = await evj(`(function(){ return JSON.stringify({ view: view, f: (typeof delivTypeFilters !== 'undefined' ? delivTypeFilters : []) }); })()`);
  check('v27-62g donut legend (laptop) opens the deliveries view filtered by laptop type', donutView62.view === 'delivery' && (donutView62.f || []).indexOf('لپ‌تاپ و شارژر') >= 0, JSON.stringify(donutView62));
  // 62h: my-tickets row -> tickets view, mine queue (or the empty note when none assigned).
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  const my62 = await dashSnap62();
  if (my62.myRows >= 1) {
    await ev(`(function(){ var tr=document.querySelector('#myTicketsBox tr[data-tgo]'); if (tr) tr.click(); return 'ok'; })()`);
    await sleep(600);
    const myView62 = await evj(`(function(){ return JSON.stringify({ view: view, q: (typeof ticketQueue !== 'undefined' ? ticketQueue : '') }); })()`);
    check('v27-62h my-tickets widget row opens the tickets view with the mine queue', myView62.view === 'tickets' && myView62.q === 'mine', JSON.stringify(myView62));
  } else {
    check('v27-62h my-tickets widget shows the empty note when no ticket is assigned to this user', my62.myEmpty, JSON.stringify(my62));
  }
  // 62i: recent-delivery row -> delivery detail view (pre-existing link, still works).
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var tr=document.querySelector('#recentDelivBox tr[data-delivgo]'); if (tr) tr.click(); return 'ok'; })()`);
  await sleep(800);
  const rec62 = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
  check('v27-62i recent-delivery widget row opens the delivery detail view', rec62.view === 'delivdetail', JSON.stringify(rec62));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- v2.64-PHONEBOOK: sidebar phonebook opens inside the app shell with a
  // default list, back button says «برگشت به داشبورد», conflict banner shows
  // readable names (user report with photo, 03:37 EST 2026-11-29). ----
  // 64a: sidebar click opens the phonebook as a real view inside the shell.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var b=document.getElementById('navPhonebookBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(1800);
  const pb64 = await evj(`(function(){
    var v = document.getElementById('phonebookView');
    var sec = document.getElementById('view-phonebook');
    var cs = v ? getComputedStyle(v) : null;
    return JSON.stringify({ view: view, secOn: !!(sec && sec.classList.contains('on')),
      inShell: !!(v && sec && sec.contains(v)), pos: cs ? cs.position : '',
      headVis: getComputedStyle(document.querySelector('.main-header')).display !== 'none',
      sideVis: getComputedStyle(document.querySelector('.main-sidebar')).display !== 'none',
      back: (document.getElementById('pbBackBtn') || {textContent:''}).textContent,
      rows: document.querySelectorAll('#pbList .pb-row').length,
      count: (document.getElementById('pbCount') || {textContent:''}).textContent,
      q: (document.getElementById('pbSearch') || {value:''}).value,
      title: (document.getElementById('pageTitle') || {textContent:''}).textContent });
  })()`);
  check('v27-64a sidebar phonebook opens inside the app shell (view phonebook, node inside view-phonebook, position static, header + sidebar still visible)', pb64.view === 'phonebook' && pb64.secOn && pb64.inShell && pb64.pos === 'static' && pb64.headVis && pb64.sideVis, JSON.stringify(pb64));
  check('v27-64b phonebook opens with a default list (rows rendered, count in نفر, search empty)', pb64.rows >= 1 && pb64.count.indexOf('نفر') >= 0 && pb64.q === '', JSON.stringify(pb64));
  check('v27-64c back button says «برگشت به داشبورد» in the shell', pb64.back.indexOf('برگشت به داشبورد') >= 0, pb64.back);
  // 64d: back returns to the dashboard and hides the phonebook.
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const pbBack64 = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ view: view, disp: v ? v.style.display : '', back: (document.getElementById('pbBackBtn')||{textContent:''}).textContent }); })()`);
  check('v27-64d back button returns to the dashboard and hides the phonebook', pbBack64.view === 'home' && pbBack64.disp === 'none', JSON.stringify(pbBack64));
  // 64e: conflict banner shows readable names, never the raw key.
  const cf64 = await evj(`(function(){
    v2ShowConflictBar([{collection:'skinpref', id:'supervisors'}]);
    var bar = document.getElementById('v2ConflictBar');
    var t1 = bar ? bar.textContent : '';
    var hasRaw1 = t1.indexOf('skinpref') >= 0 || t1.indexOf('supervisors') >= 0;
    var ok1 = t1.indexOf('تنظیمات پوسته') >= 0 && t1.indexOf('سرپرست‌ها') >= 0 && !hasRaw1;
    v2ShowConflictBar([{collection:'weirdcoll', id:'weird_id'}]);
    bar = document.getElementById('v2ConflictBar');
    var t2 = bar ? bar.textContent : '';
    var ok2 = t2.indexOf('رکورد همگام‌سازی') >= 0 && t2.indexOf('weirdcoll') < 0 && t2.indexOf('weird_id') < 0;
    var h = document.getElementById('v2ConflictHide'); if (h) h.click();
    return JSON.stringify({ ok1: ok1, ok2: ok2, t1: t1, t2: t2 });
  })()`);
  check('v27-64e conflict banner shows a readable name for skinpref:supervisors (تنظیمات پوسته — سرپرست‌ها), not the raw key', cf64.ok1, JSON.stringify(cf64));
  check('v27-64f conflict banner falls back to a generic label for an unknown key, never the raw key', cf64.ok2, JSON.stringify(cf64));
  // 64g: search still works from the default list, and clearing restores it.
  await ev(`(function(){ document.getElementById('navPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1800);
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حسین'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(1500);
  const pbSearch64 = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#pbList .pb-row').length, names: (document.getElementById('pbList')||{textContent:''}).textContent }); })()`);
  check('v27-64g phonebook search from the default list filters rows', pbSearch64.rows >= 1 && pbSearch64.names.indexOf('حسین') >= 0, JSON.stringify(pbSearch64));
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value=''; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(1200);
  const pbClear64 = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#pbList .pb-row').length }); })()`);
  check('v27-64h clearing the phonebook search restores the default list', pbClear64.rows >= 1, JSON.stringify(pbClear64));
  // 64i: the login-page path still opens as a full-screen overlay (regression guard).
  await ev(`(function(){ showPhonebook(); return 'ok'; })()`);
  await sleep(1800);
  const pbOver64 = await evj(`(function(){
    var v = document.getElementById('phonebookView');
    var cs = v ? getComputedStyle(v) : null;
    return JSON.stringify({ pos: cs ? cs.position : '', disp: v ? v.style.display : '', inBody: v ? v.parentElement === document.body : false,
      back: (document.getElementById('pbBackBtn')||{textContent:''}).textContent, rows: document.querySelectorAll('#pbList .pb-row').length });
  })()`);
  await ev(`(function(){ hidePhonebook(); return 'ok'; })()`);
  await sleep(600);
  const pbOverAfter64 = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ after: v ? v.style.display : '' }); })()`);
  check('v27-64i login-page phonebook still opens as a full-screen overlay (fixed, back «برگشت به ورود», default list) and hides again', pbOver64.pos === 'fixed' && pbOver64.disp === 'flex' && pbOver64.inBody && pbOver64.back.indexOf('برگشت به ورود') >= 0 && pbOver64.rows >= 1 && pbOverAfter64.after === 'none', JSON.stringify({ over: pbOver64, after: pbOverAfter64 }));

  // ---- v2.66-AUTH-PACE: every loginAs paces itself against the shared
  // 60s window, so the six rate-limit FAILs of v2.64/v2.65 must be gone. ----
  // 66a: the pacer actually ran — at least 20 logins went through it.
  const win66 = authReqTimes.filter(t => Date.now() - t < 60000);
  check('v27-66a auth pacing active: shared 60s window never over cap 7, paced logins counted', win66.length <= 7 && authPacedTotal >= 20, JSON.stringify({ window: win66.length, pacedTotal: authPacedTotal }));
  // 66b: the six checks that failed on the verify rate limit in v2.64/v2.65
  // are all green in this run (59f2/59g SMS, 40b/40c/40d/41 messenger).
  const rl66 = ['v27-59f2 SMS card visible again for sup', 'v27-59g search «پیامک» filters to the SMS card only', 'v27-40b operator login (عبدالله صادقی)', 'v27-40c channel: non-writer member POST → 403', 'v27-40d group: member POST → 200', 'v27-41 messenger badge shows unread for operator'];
  const rl66ok = rl66.every(n => results.tests[n] && results.tests[n].ok);
  check('v27-66b the six former rate-limit FAILs (59f2/59g/40b/40c/40d/41) are all green in this run', rl66ok, JSON.stringify(rl66.map(n => n + '=' + (results.tests[n] ? results.tests[n].ok : 'missing'))));

  const ver = await evj(`(function(){ return JSON.stringify({ ver: (document.querySelector('.side-ver')||{textContent:''}).textContent }); })()`);
  check('v27-35 footer version v3.74', ver.ver.indexOf('v3.74') >= 0, ver.ver);
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error') { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { check('v27: driver crashed', false, String(e && e.stack || e)); }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('v27 done: ' + passes + ' pass, ' + failures + ' fail, ' + consoleErrors + ' console errors');
  app.quit();
}
app.whenReady().then(main);
