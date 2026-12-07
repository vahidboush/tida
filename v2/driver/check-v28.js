// v2.7 checks: ابلاغ workflow + chat ticketing + timeline + PC uppercase
// + graceful shutdown (dark theme, 1914x1020). Seeds via the real
// /api/ablagh endpoint and the real form in the UI.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v28-results.json + v28-console.log + shots 39..47-v28-*.png (v27b adds 36..54)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v28');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v28-console.log';
const JSON_OUT = OUT + '/v28-results.json';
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


// v2.67-AUTH-PACE (ported from check-v27.js): /api/admin/verify* is
// rate-limited to 10/min per IP (main.go:548). A login costs 1 auth
// call; every page load/reload costs 2 more — boot calls
// v2KerberosAutoLogin, and SPNEGO is a 2-request handshake (401
// challenge + retry with the ticket), the limiter counting every
// request. One 429 latches a 60s client lockout, so every login in
// the next minute fails without reaching the server.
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
  await paceAuth(1); // v2.78: pace just before the submit click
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
  if (!SRV) { check('v28: SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('v27-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('v27-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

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
  check('v27-14 form save closes drawer + 2 ابلاغs in state', saved, 'see v28-console.log');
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
  check('v28-20 timeline thread opens inline on conversation click', tlOpen, 'see v28-console.log');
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
  check('v27-26 تأیید → ticket resolved + a05 checked + stamp ۱۴۰۵/۰۸/۱۷ / ۹۰۰۱', confirmed, 'see v28-console.log');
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
  await ev(`(function(){ window.confirm = function(){ return true; }; var b=document.getElementById('abTicketCutBtn'); if (b) b.click(); return 'ok'; })()`);
  const cutDone = await waitFor(async () => {
    const st = await evj(`(function(){
      var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
      var u=(users||[]).find(function(x){ return x.nationalId==='1389296078'; });
      var a=u ? (u.accesses||[]).find(function(x){ return x.key==='a08'; }) : null;
      return JSON.stringify({ resolved: !!t && t.status==='resolved', checked: !!a && !!a.checked });
    })()`);
    return st.resolved && st.checked === false;
  }, 15000, 'cut resolves ticket + a08 stays off');
  check('v27-29 قطع دسترسی → ticket resolved + a08 unchecked', cutDone, 'see v28-console.log');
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
  const s5 = await shot('43-v28-agents-pc.png');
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
  const s6 = await shot('44-v28-settings-admins.png');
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
  const headIcons = await evj(`(function(){
    var nb = document.getElementById('headNotifBtn'), ub = document.getElementById('headUrgentBtn'), th = document.getElementById('themeBtn');
    var hr = th ? th.getBoundingClientRect() : null;
    var hdr = document.querySelector('.main-header');
    return JSON.stringify({ bell: !!nb, urgent: !!ub, theme: !!th, themeInView: !!hr && hr.width > 0 && hr.left >= 0 && hr.right <= window.innerWidth, headerOverflow: hdr ? hdr.scrollWidth - hdr.clientWidth : -1 });
  })()`);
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
  check('v27-39d message sent via UI appears in chat', sent, 'see v28-console.log');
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
    const st = await evj(`(function(){ var w=document.getElementById('ticketThreadWrap'); var l=document.getElementById('ticketChatList'); return JSON.stringify({ thread: !!w && w.style.display !== 'none', listHidden: !!l && l.style.display === 'none' }); })()`);
    return st.thread === true && st.listHidden === true;
  }, 15000, 'timeline thread opens inline (2nd time)');
  check('v28-44a timeline thread opens from chat', tlOpen2, 'see v28-console.log');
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
  check('v27-45b refer → assignee R-P22 + history «ارجاع شد»', referred, 'see v28-console.log');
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
  if (!anote.hit) {
    const diag46b = await evj(`(function(){
      var inp = document.querySelector('#userAccesses .anote');
      if (!inp) return JSON.stringify({ found: false });
      var r = inp.getBoundingClientRect();
      var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      function info(e){ if (!e) return null; var b = e.getBoundingClientRect(); var cs = getComputedStyle(e); return { tag: e.tagName, cls: String(e.className), id: e.id, rect: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], pos: cs.position, z: cs.zIndex }; }
      var chain = []; var cur = el; for (var i = 0; i < 6 && cur; i++) { chain.push(info(cur)); cur = cur.parentElement; }
      var bar = document.getElementById('v2ConflictBar');
      var dlg = document.getElementById('adminDlg');
      return JSON.stringify({ chain: chain, conflictBar: bar ? { h: Math.round(bar.getBoundingClientRect().height), buttons: bar.querySelectorAll('button').length, text: (bar.textContent || '').slice(0, 80) } : null, adminDlgOpen: !!(dlg && dlg.open) });
    })()`);
    note('v27-46b diag: ' + JSON.stringify(diag46b));
  }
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
  check('v27-67a no console errors after toggling the (now no-op) dev-tag switch', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // ---- Header panels (sup) ----
  await ev(`(function(){ document.getElementById('headNotifBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const bellOpen = await evj(`(function(){ var p=document.getElementById('headNotifPanel'); return JSON.stringify({ shown: !!p && !p.hidden }); })()`);
  check('v27-48a bell opens the notif panel', bellOpen.shown, JSON.stringify(bellOpen));
  await ev(`(function(){ var b=document.getElementById('headNotifReadAll'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const bellRead = await evj(`(function(){ var b=document.getElementById('headNotifBadge'); return JSON.stringify({ hidden: !b || b.style.display === 'none' }); })()`);
  check('v27-48b «خوانده‌شدن همه» clears the bell badge', bellRead.hidden, JSON.stringify(bellRead));
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const urgOpen = await evj(`(function(){ var p=document.getElementById('headUrgentPanel'); var l=document.getElementById('headUrgentList'); return JSON.stringify({ shown: !!p && !p.hidden, hasList: !!l }); })()`);
  check('v27-48c urgent button opens the urgent panel', urgOpen.shown && urgOpen.hasList, JSON.stringify(urgOpen));
  const s7 = await shot('47-v28-header-panels.png');
  check('v27-48d shot 47 header panels captured', s7 > 30000, s7 + ' bytes');
  await ev(`(function(){ document.getElementById('headUrgentBtn').click(); return 'ok'; })()`);
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const s8 = await shot('46-v28-messenger.png');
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

  // ---- v2.8 checks (items 1-6) ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('v28-1 supervisor re-login for v2.8 checks', sup3.level === 'sup', JSON.stringify(sup3));
  const tok3 = await ev(`(function(){ return admin.token || ''; })()`);

  // Item 1: «لیست پرسنل» + ablagh button per person.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  const pers = await evj(`(function(){
    var menu = Array.from(document.querySelectorAll('.sidebar-menu .lbl')).map(function(e){ return e.textContent.trim(); });
    var h2 = (document.querySelector('#view-users h2') || { textContent: '' }).textContent.trim();
    var bc = (document.querySelector('.breadcrumb') || { textContent: '' }).textContent;
    var rowBtn = document.querySelector('#userList [data-uact="ablagh"][data-id="U-P001"]');
    return JSON.stringify({ menuHas: menu.indexOf('لیست پرسنل') >= 0, menuNoOld: menu.indexOf('دسترسی کاربران') < 0, h2: h2, bcHas: bc.indexOf('لیست پرسنل') >= 0, rowBtn: !!rowBtn });
  })()`);
  check('v28-2 «لیست پرسنل» (menu + title + breadcrumb) + row ablagh button for حسین', pers.menuHas && pers.menuNoOld && pers.h2 === 'لیست پرسنل' && pers.bcHas && pers.rowBtn, JSON.stringify(pers));
  const s9 = await shot('48-v28-users-list.png');
  check('v28-2a shot 48 users list captured', s9 > 30000, s9 + ' bytes');
  await ev(`(function(){ var b=document.querySelector('#userList [data-uact="ablagh"][data-id="U-P001"]'); if (b) b.click(); return 'ok'; })()`);
  const abPre = await waitFor(async () => {
    const st = await evj(`(function(){ var d=document.getElementById('ablaghDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open'), nid: (document.getElementById('abNid')||{value:''}).value, first: (document.getElementById('abFirstName')||{value:''}).value }); })()`);
    return st.open && st.nid === '1389296078' && st.first === 'حسین';
  }, 15000, 'ablagh drawer prefilled from row button');
  check('v28-3 row ablagh button opens the form prefilled (کد ملی + نام)', abPre, 'see v28-console.log');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(800);
  const editAb = await evj(`(function(){ var b=document.getElementById('userAblaghBtn'); return JSON.stringify({ shown: !!b && b.style.display !== 'none' }); })()`);
  check('v28-4 «ابلاغ تازه» button in the edit form', editAb.shown, JSON.stringify(editAb));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const newAb = await evj(`(function(){ var b=document.getElementById('userAblaghBtn'); return JSON.stringify({ hidden: !!b && b.style.display === 'none' }); })()`);
  check('v28-5 no ablagh button on the new-user form', newAb.hidden, JSON.stringify(newAb));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // Item 2: chat-first ticketing like the mockup.
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const chatDef = await evj(`(function(){ return JSON.stringify({ mode: ticketViewMode, wrapShown: !!document.getElementById('ticketChatWrap') && document.getElementById('ticketChatWrap').style.display !== 'none' }); })()`);
  check('v28-6 tickets open in chat mode by default', chatDef.mode === 'chat' && chatDef.wrapShown, JSON.stringify(chatDef));
  // v2.8-PRE9003: ablagh mints a ticket only for a CHANGED system (ablagh.go:
  // diff vs the person's current accesses). The seed already holds a10, so
  // 9003 can only grant a10 (-> R-P22) if a10 is revoked first. Revoke it via
  // the edit form and verify server-side before submitting 9003. (v28d passed
  // by accident: its server had lost the user record, so the ablagh created a
  // fresh all-unchecked user; a fresh seed never does that - see §25.)
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var w=document.getElementById('userAccessesWrap'); if (w && w.style.display==='none') document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ var c=document.querySelector('#userAccesses .arow[data-key="a10"] .acheck'); if (c) { c.checked=false; c.dispatchEvent(new Event('change', { bubbles: true })); } return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await pullNow();
  const pre9003 = await srvCall('/api/state', null, tok3);
  const uPre = ((pre9003.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
  const a10Pre = uPre ? (uPre.accesses || []).find(function(x){ return x.key === 'a10'; }) : null;
  check('v28-6b precondition: a10 revoked from حسین before ابلاغ ۹۰۰۳', !!a10Pre && a10Pre.checked === false, JSON.stringify(a10Pre));
  const ab3 = await srvCall('/api/ablagh', { number: '۹۰۰۳', date: '۱۴۰۵/۰۸/۱۷', nationalId: '1389296078',
    firstName: 'حسین', lastName: 'همدانی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات',
    unit: 'مالی و اقتصادی', office: 'ساختمان منطقه ۲', ou: 'مالی و اقتصادی', action: 'update',
    accesses: ['a01', 'a03', 'a04', 'a10'] }, tok3);
  const ab3a10 = (ab3.body.tickets || []).find(function(t){ return t.accessKey === 'a10'; });
  check('v28-7 API ابلاغ ۹۰۰۳ → 200 + a10 ticket routed to R-P22', ab3.status === 200 && !!ab3a10 && ab3a10.assigneeId === 'R-P22', JSON.stringify(ab3.body));
  await pullNow();
  await ev(`(function(){ renderTicketList(); return 'ok'; })()`);
  await sleep(800);
  const rowMock = await evj(`(function(){
    // ablagh tickets with an assignee are 'open', not 'new' (see v28-11) - filter by origin, not by 'new'.
    var nt = (tickets || []).filter(function(t){ return t.origin === 'ablagh' && (t.status === 'new' || t.status === 'open' || t.status === 'pending'); }).sort(function(a, b){ return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); })[0];
    if (!nt) return JSON.stringify({ found: false, why: 'no new ticket' });
    var row = document.querySelector('#ticketChatList .msg[data-person="' + nt.requesterId + '"]');
    if (!row) return JSON.stringify({ found: false, why: 'no row for ' + nt.requesterId });
    return JSON.stringify({ found: true, person: nt.requesterId, avatar: !!row.querySelector('.tk-row-av'), avText: (row.querySelector('.tk-row-av')||{textContent:''}).textContent.trim(), dot: !!row.querySelector('.tk-dot') });
  })()`);
  check('v28-8 conversation row like the mockup (avatar + unread dot on the row owning a new ticket)', rowMock.found && rowMock.avatar && rowMock.dot, JSON.stringify(rowMock));
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg[data-person="U-P001"]'); if (it) it.click(); return 'ok'; })()`);
  await sleep(900);
  const th = await evj(`(function(){
    var body = (document.getElementById('personTimelineBody') || { textContent: '' }).textContent;
    return JSON.stringify({ thread: !!document.getElementById('ticketThreadWrap') && document.getElementById('ticketThreadWrap').style.display !== 'none', chip: !!document.querySelector('#personTimelineBody .tl-chip'), cc: body.indexOf('کپی: راهبر') >= 0, agentNote: body.indexOf('آخرین گزارش کلاینت سیستم‌ها') >= 0, back: !!document.getElementById('ticketThreadBack'), refer: !!document.querySelector('#personTimelineBody [data-tl-refer]') });
  })()`);
  check('v28-9 thread inline (chips + «کپی: راهبر» + agent note «کلاینت سیستم‌ها» + back + refer)', th.thread && th.chip && th.cc && th.agentNote && th.back && th.refer, JSON.stringify(th));
  const s10 = await shot('49-v28-thread.png');
  check('v28-9a shot 49 thread captured', s10 > 30000, s10 + ' bytes');
  const exp = await evj(`(function(){
    var first = document.querySelector('#personTimelineBody .tl-first');
    var det = document.querySelector('#personTimelineBody .tl-detail');
    if (!first || !det) return JSON.stringify({ found: false });
    var before = det.style.display; first.click(); var after = det.style.display;
    return JSON.stringify({ found: true, before: before, after: after });
  })()`);
  check('v28-10 first line expands the ticket details', exp.found && exp.before === 'none' && exp.after === '', JSON.stringify(exp));
  const a10 = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a10'; }); return JSON.stringify({ id: t ? t.id : '', st: t ? t.status : '' }); })()`);
  check('v28-11 pending a10 ticket found', !!a10.id && ['new', 'open', 'pending'].indexOf(a10.st) >= 0, JSON.stringify(a10)); /* pendingAblagh = origin ablagh + status in new/open/pending (template line 5458) — ablagh tickets are created 'new' but may already be 'open' when assigned */
  const a10route = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a10'; }); var r=t ? (admin.roster||[]).find(function(x){ return x.id===t.assigneeId; }) : null; return JSON.stringify({ assignee: t ? t.assigneeId : '', role: r ? r.roleId : '', name: r ? r.name : '' }); })()`);
  check('v28-23 a10 ticket routes to the hardware expert (R-P22 نسرین هاشمی, role-net)', a10route.assignee === 'R-P22' && a10route.role === 'role-net', JSON.stringify(a10route));
  // Open the thread of the a10 ticket's actual requester (after the v28-6b
  // precondition the 9003 tickets belong to U-P001, so this is U-P001's thread).
  const a10owner = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.id===${J(a10.id)}; }); return JSON.stringify({ req: t ? t.requesterId : '' }); })()`);
  await ev(`(function(){ if (${J(a10owner.req)}) openPersonTimeline(${J(a10owner.req)}); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var b=document.querySelector('[data-tl-confirm="${a10.id}"]'); if (b) b.click(); return 'ok'; })()`);
  const confirmed28 = await waitFor(async () => {
    const st = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.id===${J(a10.id)}; }); var u=t ? (users||[]).find(function(x){ return x.id===t.requesterId; }) : null; var a=u ? (u.accesses||[]).find(function(y){ return y.key==='a10'; }) : null; return JSON.stringify({ st: t ? t.status : '', checked: !!(a && a.checked), confirmed: !!(a && a.confirmed) }); })()`);
    return st.st === 'resolved' && st.checked && st.confirmed;
  }, 15000, 'inline confirm resolves a10 + checks the tick');
  check('v28-12 inline «تأیید» in the thread → ticket resolved + a10 checked + second tick', confirmed28, 'see v28-console.log');
  await ev(`(function(){ document.getElementById('ticketThreadBack').click(); return 'ok'; })()`);
  await sleep(700);
  const backOk = await evj(`(function(){ return JSON.stringify({ list: !!document.getElementById('ticketChatList') && document.getElementById('ticketChatList').style.display !== 'none', threadHidden: !!document.getElementById('ticketThreadWrap') && document.getElementById('ticketThreadWrap').style.display === 'none' }); })()`);
  check('v28-13 back button returns to the conversation list', backOk.list && backOk.threadHidden, JSON.stringify(backOk));

  // Item 7: a10 title «چهره، اثر انگشت و کارت ساعت» in the access list + form + responsibilities.
  const a10t = await evj(`(function(){
    var t = (typeof accessTitle === 'function') ? accessTitle('a10') : '';
    return JSON.stringify({ t: t });
  })()`);
  check('v28-24a accessTitle(a10) is «چهره، اثر انگشت و کارت ساعت»', a10t.t === 'چهره، اثر انگشت و کارت ساعت', JSON.stringify(a10t));
  await ev(`(function(){ showView('users'); document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const a10form = await evj(`(function(){ var row = document.querySelector('#ablaghAccesses .arow[data-key="a10"]'); return JSON.stringify({ has: !!row, txt: row ? row.textContent : '' }); })()`);
  check('v28-24b ablagh form a10 row shows the new title', a10form.has && a10form.txt.indexOf('چهره، اثر انگشت و کارت ساعت') >= 0, JSON.stringify(a10form));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('admins'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ pickRosterEntry('R-P12'); return 'ok'; })()`); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
  await sleep(300);
  const a10resp = await evj(`(function(){ var cb = document.querySelector('#adminRosterList .roster-resp[value="a10"]'); return JSON.stringify({ has: !!cb, txt: cb && cb.parentElement ? cb.parentElement.textContent : '' }); })()`);
  check('v28-24c responsibilities checkbox a10 shows the new title', a10resp.has && a10resp.txt.indexOf('چهره، اثر انگشت و کارت ساعت') >= 0, JSON.stringify(a10resp));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // Item 3: «موجودی سیستم‌ها».
  await ev(`(function(){ showView('agents'); return 'ok'; })()`);
  await sleep(900);
  const ag = await evj(`(function(){
    var menu = Array.from(document.querySelectorAll('.sidebar-menu .lbl')).map(function(e){ return e.textContent.trim(); });
    var h2 = (document.querySelector('#view-agents h2') || { textContent: '' }).textContent.trim();
    var hint = (document.querySelector('#view-agents .hint') || { textContent: '' }).textContent;
    var bodyTxt = document.body.innerText || '';
    return JSON.stringify({ menuHas: menu.indexOf('موجودی سیستم‌ها') >= 0, menuNoOld: menu.indexOf('اینونتری کلاینت‌ها') < 0, h2: h2, hintOk: hint.indexOf('سیستم‌هایی که کلاینت گزارش داده‌اند') >= 0 && hint.indexOf('Computer Name') >= 0, noInv: bodyTxt.indexOf('اینونتری') < 0 });
  })()`);
  check('v28-14 «موجودی سیستم‌ها» (menu + title + hint) + no «اینونتری» in visible text', ag.menuHas && ag.menuNoOld && ag.h2 === 'موجودی سیستم‌ها' && ag.hintOk && ag.noInv, JSON.stringify(ag));
  const s11 = await shot('50-v28-agents.png');
  check('v28-14a shot 50 agents view captured', s11 > 30000, s11 + ' bytes');
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const agSet = await evj(`(function(){ var cards = Array.from(document.querySelectorAll('#settingsCards .set-card')).map(function(c){ return c.textContent; }); return JSON.stringify({ has: cards.some(function(t){ return t.indexOf('توکن ایجنت سیستم‌ها') >= 0; }), noOld: !cards.some(function(t){ return t.indexOf('توکن ایجنت اینونتری') >= 0; }) }); })()`);
  check('v28-15 settings card «توکن ایجنت سیستم‌ها»', agSet.has && agSet.noOld, JSON.stringify(agSet));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);

  // Item 4: no book attributions in user-facing texts (book view itself excluded).
  const noBook2 = await evj(`(function(){
    var u = (document.getElementById('view-users') || { textContent: '' }).textContent;
    var a = (document.getElementById('view-agents') || { textContent: '' }).textContent;
    return JSON.stringify({ users: u.indexOf('کتاب') < 0, agents: a.indexOf('کتاب') < 0 });
  })()`);
  check('v28-16 no «کتاب» in users/agents view texts', noBook2.users && noBook2.agents, JSON.stringify(noBook2));

  // Item 5: «من کجام» shows the place name only.
  const mu = await evj(`(function(){
    var sel = document.getElementById('myUnitSel');
    var opts = sel ? Array.from(sel.options).map(function(o){ return { t: o.text, v: o.value, title: o.title || '' }; }) : [];
    return JSON.stringify({ n: opts.length, anySlash: opts.some(function(o){ return o.t.indexOf(' / ') >= 0; }), fn1: (typeof shortUnitLabel === 'function') ? shortUnitLabel('شهرداری مرکزی / منطقه ۲ / فناوری اطلاعات') : '', fn2: (typeof shortUnitLabel === 'function') ? shortUnitLabel('فناوری اطلاعات') : '' });
  })()`);
  check('v28-17 «من کجام» options short (no « / » in labels) + shortUnitLabel works', mu.n > 0 && !mu.anySlash && mu.fn1 === 'فناوری اطلاعات' && mu.fn2 === 'فناوری اطلاعات', JSON.stringify(mu));

  // Item 6: prominent AI button in the header (AI off → settings; AI on → assistant).
  const aiBtn0 = await evj(`(function(){ var b=document.getElementById('headAiBtn'); return JSON.stringify({ exists: !!b, shown: !!b && b.style.display !== 'none', off: !!b && b.classList.contains('off'), label: b ? b.textContent.trim() : '' }); })()`);
  check('v28-18 header AI button visible + outline while AI is off', aiBtn0.exists && aiBtn0.shown && aiBtn0.off && aiBtn0.label === 'هوش مصنوعی', JSON.stringify(aiBtn0));
  await ev(`(function(){ document.getElementById('headAiBtn').click(); return 'ok'; })()`);
  const aiOff = await waitFor(async () => {
    const st = await evj(`(function(){ var v=document.getElementById('view-settings'); var sec=document.querySelector('#view-settings .set-sec[data-setsec="ai"]'); return JSON.stringify({ viewOn: !!v && v.classList.contains('on'), aiOn: !!sec && sec.classList.contains('on') }); })()`);
    return st.viewOn && st.aiOn;
  }, 15000, 'AI settings section opens from header button'); /* v2.78: settings is a page (#view-settings, v2.21), not a serverDlg dialog — the old selector could never match */
  check('v28-19 AI off → header button opens the AI settings card', aiOff, 'see v28-console.log');
  const s12 = await shot('51-v28-ai-settings.png');
  check('v28-19a shot 51 AI settings captured', s12 > 30000, s12 + ' bytes');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('ai'); renderAISettings(); return 'ok'; })()`);
  const aiBox = await waitFor(async () => {
    const st = await evj(`(function(){ var c=document.getElementById('aiEnabled'); return JSON.stringify({ has: !!c, checked: !!c && !!c.checked }); })()`);
    return st.has;
  }, 15000, 'AI settings box renders');
  check('v28-20 AI settings box renders (checkbox present)', aiBox, 'see v28-console.log');
  const aiWasChecked = await evj(`(function(){ var c=document.getElementById('aiEnabled'); return JSON.stringify({ checked: !!c && !!c.checked }); })()`);
  if (!aiWasChecked.checked) {
    await ev(`(function(){ var c=document.getElementById('aiEnabled'); c.checked=true; document.getElementById('aiSaveBtn').click(); return 'ok'; })()`);
  }
  const aiOn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ avail: (typeof aiAvailable === 'function') ? aiAvailable() : false, menu: !!document.getElementById('aiMenuBtn') && document.getElementById('aiMenuBtn').style.display !== 'none', off: !!document.getElementById('headAiBtn') && document.getElementById('headAiBtn').classList.contains('off') }); })()`);
    return st.avail && st.menu && !st.off;
  }, 30000, 'AI becomes available after enabling');
  check('v28-21 enabling AI (mock Ollama) → menu visible + header button solid', aiOn, 'see v28-console.log');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('headAiBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const aiView = await evj(`(function(){ return JSON.stringify({ on: document.getElementById('view-ai').classList.contains('on'), cmd: !!document.getElementById('aiCmdInput') }); })()`);
  check('v28-22 AI on → header button opens the command assistant', aiView.on && aiView.cmd, JSON.stringify(aiView));
  const s13 = await shot('52-v28-ai-assistant.png');
  check('v28-22a shot 52 AI assistant captured', s13 > 30000, s13 + ' bytes');

  const ver = await evj(`(function(){ return JSON.stringify({ ver: (document.querySelector('.side-ver')||{textContent:''}).textContent }); })()`);
  check('v28-35 footer version v3.61', ver.ver.indexOf('v3.61') >= 0, ver.ver);
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('render-process-gone', (e, details) => { log('RENDERER-GONE ' + JSON.stringify(details)); });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error') { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await paceAuth(2); // v2.78: full reload = boot negotiate (2 requests)
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { check('v28: driver crashed', false, String(e && e.stack || e)); }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('v28 done: ' + passes + ' pass, ' + failures + ' fail, ' + consoleErrors + ' console errors');
  app.quit();
}
app.whenReady().then(main);
