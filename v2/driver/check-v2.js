// v2 feature tests: record sync, IndexedDB, pagination, archive, server
// search, SSO, AD mgmt panel, status panel, temp passwords, password policy.
// Part A runs offline (file://); Part B runs against a live v2 server
// (env SRV, e.g. http://127.0.0.1:3323) with AD on the local slapd.
// Usage (from ~/workspace/kb-app/v2/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=... SRV_DIR=... ./node_modules/.bin/electron check-v2.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v2tests');
const SRV = process.env.SRV || '';
const SRV_DIR = process.env.SRV_DIR || '';
const LOG = OUT + '/v2-console.log';
const JSON_OUT = OUT + '/v2-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0;
const results = { passes: 0, failures: 0, tests: {}, notes: [] };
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

// v2.4.3b: poll helper (was missing in this driver).
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}

// v2.13: CC6.8 auth rate limiter (10 verify/min per IP, fixed window).
// setup_server already spends 2 auth calls (setup + verify-for-token), and
// this driver logs in ~20 times — the V5→V10 burst alone is 4 verifies in
// ~16s, so the 11th call in the window gets a 429 and the login fails with
// «به علت چند بار رمز اشتباه، ۶۰ ثانیه صبر کنید» (proven by the
// ratelimit.block audit row, 13:45:49). Space submits ≥8s apart so at most
// 9 auth calls land in any 60s window, and retry ONCE after the 60s
// lockout when the limiter still trips (same pattern as check-org.js).
let lastAuthAt = 0;
async function throttleAuth() {
  const now = Date.now();
  const gap = now - lastAuthAt;
  if (gap < 8000) await sleep(8000 - gap);
  lastAuthAt = Date.now();
}
async function submitLogin(user, pw) {
  await throttleAuth();
  return await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  // v2.13: requireAdmin awaits syncWithServer() first, so the dialog can
  // take seconds to open — a fixed 500ms sleep races it (the submit never
  // happens because the dialog is not open yet). Wait for it.
  await waitFor(async () => {
    const st = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({open: !!(d && d.open)}); })()`);
    return st.open === true;
  }, 15000, 'loginAs dialog opens for ' + user);
  let dlg = await submitLogin(user, pw);
  // v2.4.3b: wait for the PENDING ACTION too, not just the level — the
  // level flips at unlock(), but the submit (unlockCache + init) still runs
  // after it; reading state before runPending gives stale/seed data
  // (MZ11b race + MZ12 crash on the not-found task).
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  let st = await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  if (st.level !== (level || 'op') && /صبر کنید/.test(st.err || '')) {
    // Rate limiter tripped despite the throttle (unlucky window
    // alignment) — wait out the 60s lockout, then submit once more.
    log('loginAs ' + user + ' hit the auth rate limiter, waiting 62s and retrying');
    await sleep(62000);
    dlg = await submitLogin(user, pw);
    await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return s2.level === (level || 'op') && s2.ran === true;
    }, 20000, 'loginAs ' + user + ' retry');
    st = await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
  }
  return st;
}
async function lockOut() { await ev(`(function(){ admin.lock(); return 'ok'; })()`); await sleep(300); }

// Node-side HTTP helper (main process talks to the test server directly).
async function srvCall(path, body, token) {
  // v2.13: auth endpoints share the CC6.8 10/min/IP budget with the UI
  // logins — throttle them through the same gate as loginAs, or the
  // portal/AD calls land in a burst and get a 429 (V20).
  if (path.startsWith('/api/admin/verify') || path.startsWith('/api/admin/recover') || path.startsWith('/api/admin/setup')) {
    await throttleAuth();
  }
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) { headers['X-KB-Token'] = token; headers['X-Portal-Token'] = token; } /* v2.25-HDR: admin endpoints read X-KB-Token only (portal reads X-Portal-Token); sending only the portal header made every admin GET 401 (v2 seed push + V7a). Send both — each endpoint reads the one it needs. */
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    window.print = function(){};
    return 'ok'; })()`);
  await sleep(600);

  // v2.13-SERVER-FIRST: the app no longer logs in offline — connect to the
  // test server first. The boot gate only opens the login dialog when the
  // server is up; without this, V26 would see the server-down dialog
  // instead of the login gate. run-v2.sh gives this driver a fresh server.
  if (!SRV) note('v2.13: SRV not set — login checks need the test server');
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(async function(){ await store.init(); return 'ok'; })()`);
  await ev(`(function(){ store.closeServerDown(); window.v2BootGate(); return 'ok'; })()`);
  await sleep(600);
  const online0 = await evj(`(function(){ return JSON.stringify({online: store.online, url: store.serverUrl}); })()`);
  check('V26a connected to the test server before the boot gate', online0.online === true && online0.url === SRV, JSON.stringify(online0));

  // ================= Gate: login gate at boot (v2) =================
  const gate0 = await evj(`(function(){ var cw = document.querySelector('.content-wrapper'); return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser') || !!document.getElementById('loginAdUser') /* v2.25-LOGIN-PAGE: #adminUser only exists once requireAdmin renders the dialog; the login page's #loginAdUser is in the DOM at boot */, loginPage: document.body.classList.contains('v2-locked') && (function(){ var v=document.getElementById('loginView'); return !!v && getComputedStyle(v).display !== 'none'; })(), cwDisplay: cw ? getComputedStyle(cw).display : '', level: admin.level}); })()`);
  check('V26 boot shows the login gate only (shell hidden, login gate open, no data visible)', gate0.locked === true && (gate0.dlgOpen === true || gate0.loginPage === true) && gate0.hasUser === true && gate0.cwDisplay === 'none' && gate0.level === 'none', JSON.stringify(gate0));
  const gateWrong = await loginAs('supervisor', 'wrong-pw', 'sup');
  const gateStill = await evj(`(function(){ return JSON.stringify({locked: document.body.classList.contains('v2-locked'), level: admin.level}); })()`);
  check('V27 wrong password keeps the gate locked', gateWrong.level === 'none' && gateStill.locked === true, JSON.stringify({wrong: gateWrong, still: gateStill}));
  const gateOk = await loginAs('supervisor', '1234', 'sup');
  const gateOpen = await evj(`(function(){ var cw = document.querySelector('.content-wrapper'); return JSON.stringify({locked: document.body.classList.contains('v2-locked'), level: admin.level, cwDisplay: cw ? getComputedStyle(cw).display : ''}); })()`);
  check('V28 supervisor login opens the gate (shell visible, level sup)', gateOk.level === 'sup' && gateOpen.locked === false && gateOpen.cwDisplay !== 'none', JSON.stringify({ok: gateOk, open: gateOpen}));

  // v2.28-TEST-ROSTER: the client starts with an EMPTY roster (no pilot seed
  // in the built HTML) — the 14 test accounts live only on the test server
  // (setup_server fixture). The pushRoster() below sends the empty client
  // roster (v0); the server rejects it as stale and keeps the 14. Wait for
  // BOTH sides to be 14 before any fixture is added (the background
  // store.init() after login pulls the 14 into the client).
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, seedTok);
    if (!(r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14)) return false;
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'server + client roster are 14');
  check('v2 server roster is the 14 test accounts + client pulled them', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The server fixture has scoped operators, but not these exact old ones;
  // this driver creates its own fixtures with the EXACT old
  // scopes/responsibilities (deterministic gen_pilot.py seed,
  // driver/tmp-genpilot/roster.json).
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now, so fixtures
  // go through the supervisor bulk push (roster/sync) — the same path the
  // seed and the client pushRoster use. The 4-char pilot password '1234'
  // stays: login/verify paths are never length-checked. The public roster
  // entries read back carry no salt/hash; the server refills them.
  const fxTok = await ev(`(function(){ return admin.token || ''; })()`);
  const FIXTURES = [
    { id: 'R-P02', name: "وحید اصفهانی", roleId: 'role-op', scopes: ["عمران و بازآفرینی فضاهای شهری", "خزانه‌داری", "منطقه ۱"], resp: [] },
    { id: 'R-P12', name: "عبدالله صادقی", roleId: 'role-sw', scopes: ["درآمدهای عمومی", "سرمایه‌گذاری و مشارکت‌های مردمی", "امور زیربنایی و حمل‌ونقل شهری", "خدمات شهری"], resp: ["a04", "a05"] },
    { id: 'R-GUEST', name: "اصغر نجفی", roleId: 'role-guest', scopes: [], resp: [] },
  ];
  let fixturesOk = true;
  {
    const cur = await srvCall('/api/admin/roster', null, fxTok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await srvCall('/api/admin/roster/sync', { token: fxTok, roster: entries, rosterVersion: ver + 1 }, fxTok);
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('V2b fixtures created (R-P02/R-P12/R-GUEST)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02", "R-P12", "R-GUEST"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('v2 fixtures synced to the client roster', fixturesLearned);
  // ================= Part A: offline =================
  const ver = await evj(`(function(){ return JSON.stringify({side: (document.querySelector('.side-ver')||{}).textContent||'', foot: (document.querySelector('.main-footer')||{}).textContent||'', appVer: (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '')}); })()`);
  // v3.03-AUDIT: V0 asserted a hardcoded /v2/ label — test drift since the
  // v3.00 bump (label is legitimately "v4.17 • شبکه‌ای"). Assert the label
  // carries the app's own APP_VERSION instead, so the check survives bumps.
  check('V0 version label matches APP_VERSION (sidebar + footer)', ver.appVer !== '' && ver.side.indexOf('v' + ver.appVer) !== -1 && ver.foot.indexOf('v' + ver.appVer) !== -1 && !/UNIFIED/.test(ver.side + ver.foot), JSON.stringify(ver));

  // V1: KPI volume definition
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(400);
  const kpi = await evj(`(function(){ var el=document.querySelector('#ticketKpis .kpi'); return JSON.stringify({title: el ? el.getAttribute('title') : '', label: el ? el.textContent : ''}); })()`);
  check('V1 KPI "حجم (۷ روز)" carries the explicit definition', kpi.title === 'تیکت‌های ساخته‌شده در ۷ روز گذشته', JSON.stringify(kpi));

  // V2: solution label does not wrap (white-space:nowrap)
  const sol = await evj(`(function(){
    var t = tickets.find(function(x){ return x.status !== 'closed'; }) || tickets[0];
    openTicketDetail(t.id);
    var ta = document.getElementById('tDetailSolution');
    var lab = ta ? ta.closest('label') : null;
    var ws = lab ? getComputedStyle(lab).whiteSpace : '';
    closeDrawers();
    return JSON.stringify({ws: ws});
  })()`);
  check('V2 ticket-drawer solution label is nowrap', sol.ws === 'nowrap', JSON.stringify(sol));


  // ================= v2.3: Mizito board (Part A: offline) =================
  // MZ1: seed renders — menu item after phonebook (v2.64-PHONEBOOK inserted
  // the public phonebook between users and mizito), 3 kanban columns,
  // 8 tasks, KPIs
  const mz1 = await evj(`(function(){
    var menu = document.querySelector('.sidebar-menu [data-view="mizito"]');
    var underUsers = false;
    if (menu) { var items = Array.prototype.slice.call(document.querySelectorAll('.sidebar-menu [data-view]')); var iu = items.findIndex(function(b){ return b.dataset.view === 'users'; }); var ip = items.findIndex(function(b){ return b.dataset.view === 'phonebook'; }); var im = items.findIndex(function(b){ return b.dataset.view === 'mizito'; }); underUsers = ip === iu + 1 && im === ip + 1; }
    showView('mizito');
    var cols = document.querySelectorAll('#mzBoard .mz-col');
    var kpis = (document.getElementById('mzKpis') || {}).textContent || '';
    return JSON.stringify({menu: !!menu, underUsers: underUsers, cols: cols.length, cards: document.querySelectorAll('#mzBoard .mz-card').length, projects: projects.length, tasks: tasks.length, faDigits: /[۰-۹]/.test(kpis)});
  })()`);
  check('MZ1 mizito menu after phonebook (users>phonebook>mizito); board renders 3 columns / 8 seed tasks; KPIs in Persian digits', mz1.menu && mz1.underUsers && mz1.cols === 3 && mz1.cards === 8 && mz1.projects === 3 && mz1.tasks === 8 && mz1.faDigits, JSON.stringify(mz1));

  // MZ7: client scoping on the pristine seed — op sees only P1 (member),
  // sw sees P1+P2 (task in P1 + member of P2); sw cannot create projects
  const op7 = await loginAs('وحید اصفهانی', '1234', 'op');
  const mz7op = await evj(`(function(){
    var menuBtn = document.querySelector('.sidebar-menu [data-view="mizito"]');
    var vis = menuBtn ? getComputedStyle(menuBtn).display !== 'none' : false;
    showView('mizito');
    return JSON.stringify({level: admin.level, roleId: admin.roleId, menuVis: vis, prjs: scopedProjects().map(function(p){ return p.code; }), tasks: scopedTasks().length, canCreate: canCreateProject()});
  })()`);
  check('MZ7a op (وحید اصفهانی): mizito visible, only P1 in scope (member), 3 tasks, can create projects', mz7op.level === 'op' && mz7op.menuVis && mz7op.prjs.length === 1 && mz7op.prjs[0] === 'PJT-1405-001' && mz7op.tasks === 3 && mz7op.canCreate === true, JSON.stringify(mz7op));
  const sw7 = await loginAs('عبدالله صادقی', '1234', 'op');
  const mz7sw = await evj(`(function(){
    return JSON.stringify({level: admin.level, roleId: admin.roleId, prjs: scopedProjects().map(function(p){ return p.code; }).sort(), tasks: scopedTasks().length, canCreate: canCreateProject()});
  })()`);
  check('MZ7b sw (عبدالله صادقی): P1+P2 in scope (task + member), 5 tasks, cannot create projects', mz7sw.roleId === 'role-sw' && mz7sw.prjs.length === 2 && mz7sw.prjs[0] === 'PJT-1405-001' && mz7sw.prjs[1] === 'PJT-1405-002' && mz7sw.tasks === 5 && mz7sw.canCreate === false, JSON.stringify(mz7sw));

  // MZ2: create a project from the drawer (supervisor)
  const supMz = await loginAs('supervisor', '1234', 'sup');
  check('MZ2a supervisor re-login for mizito writes', supMz.level === 'sup' && supMz.ran, JSON.stringify(supMz));
  const mz2 = await evj(`(function(){
    document.getElementById('mzProjectAddBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('pName').value = 'پروژه تست میزیتو';
      var m = document.querySelector('#pMembers input[value="U-P002"]'); if (m) m.checked = true;
      var u = document.querySelector('#pUnits input[value="فناوری اطلاعات و ارتباطات"]'); if (u) u.checked = true;
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
        res(JSON.stringify({n: projects.length, code: p ? p.code : '', members: p ? p.memberIds : [], units: p ? p.units : []}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ2 project created from the drawer (code PJT-*-004, member + unit saved)', mz2.n === 4 && /^PJT-\d{4}-004$/.test(mz2.code) && mz2.members.indexOf('U-P002') >= 0 && mz2.units.indexOf('فناوری اطلاعات و ارتباطات') >= 0, JSON.stringify(mz2));

  // MZ3: create a task from the drawer (Jalali due, priority, label, checklist)
  const mz3 = await evj(`(function(){
    var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
    document.getElementById('mzTaskAddBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('mzTitle').value = 'وظیفه تست میزیتو';
      document.getElementById('mzProject').value = p.id;
      var asg = document.getElementById('mzAssignee');
      asg.value = 'U-P001'; asg.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('mzDue').value = '۱۴۰۵/۰۹/۲۵';
      document.getElementById('mzPrio').value = 'high';
      var lab = document.querySelector('#mzLabels input[value="فنی"]'); if (lab) lab.checked = true;
      document.getElementById('mzCheckAdd').click();
      var r0 = document.querySelectorAll('#mzChecklist .mz-check-row');
      r0[0].querySelector('input[type="text"]').value = 'مورد یک';
      r0[0].querySelector('input[type="checkbox"]').checked = true;
      document.getElementById('mzCheckAdd').click();
      var rows = document.querySelectorAll('#mzChecklist .mz-check-row');
      rows[1].querySelector('input[type="text"]').value = 'مورد دو';
      document.getElementById('taskSaveBtn').click();
      setTimeout(function(){
        var t = tasks.find(function(x){ return x.title === 'وظیفه تست میزیتو'; });
        res(JSON.stringify({n: tasks.length, code: t ? t.code : '', due: t ? t.due : '', prio: t ? t.priority : '', assignee: t ? t.assigneeId : '', labels: t ? t.labels : [], chk: t ? t.checklist : []}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ3 task created from the drawer (code, Jalali due, priority, label, 2-item checklist with 1 done)', mz3.n === 9 && /^TSK-\d{4}-009$/.test(mz3.code) && mz3.due === '1405/09/25' && mz3.prio === 'high' && mz3.assignee === 'U-P001' && mz3.labels.indexOf('فنی') >= 0 && mz3.chk.length === 2 && mz3.chk[0].done === true && mz3.chk[1].done === false, JSON.stringify(mz3));

  // MZ4: kanban status button moves the task; list view shows all 9 rows
  const mz4 = await evj(`(function(){
    var t = tasks.find(function(x){ return x.title === 'وظیفه تست میزیتو'; });
    var btn = document.querySelector('[data-mzst="doing"][data-id="' + t.id + '"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      var t2 = tasks.find(function(x){ return x.id === t.id; });
      var doingCol = document.querySelectorAll('#mzBoard .mz-col')[1];
      var doingCards = doingCol ? doingCol.querySelectorAll('.mz-card').length : -1;
      document.getElementById('mzViewList').click();
      setTimeout(function(){
        var rows = document.querySelectorAll('#mzList tbody > tr').length;
        document.getElementById('mzViewBoard').click();
        res(JSON.stringify({status: t2.status, doingCards: doingCards, listRows: rows}));
      }, 400);
    }, 500); });
  })()`);
  check('MZ4 kanban status button moves the task (todo->doing, 3 in doing); list view shows 9 rows', mz4.status === 'doing' && mz4.doingCards === 3 && mz4.listRows === 9, JSON.stringify(mz4));

  // MZ5: archive hides the project + its task; toggle shows them; unarchive restores
  // (polls the status: the archive write can land a beat after the click;
  // the samples also record whether the projects array object was replaced)
  const mz5 = await evj(`(function(){
    var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
    var btn = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="1"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){
      var samples = [];
      var i = 0;
      var iv = setInterval(function(){
        var p2 = projects.find(function(x){ return x.id === p.id; });
        samples.push({ms: i * 100, status: p2.status, sameObj: p2 === p, cards: document.querySelectorAll('#mzBoard .mz-card').length});
        i++;
        if (p2.status === 'archived' || i > 30) {
          clearInterval(iv);
          var boardHidden = document.querySelectorAll('#mzBoard .mz-card').length;
          var cb = document.getElementById('mzShowArchived');
          cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
          setTimeout(function(){
            var boardShown = document.querySelectorAll('#mzBoard .mz-card').length;
            var badge = (document.getElementById('mzProjectList') || {}).textContent || '';
            var btn2 = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="0"]');
            if (btn2) btn2.click();
            setTimeout(function(){
              var p3 = projects.find(function(x){ return x.id === p.id; });
              cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
              res(JSON.stringify({samples: samples, boardHidden: boardHidden, boardShown: boardShown, badge: badge.indexOf('بایگانی‌شده') >= 0, unarchived: p3.status}));
            }, 500);
          }, 400);
        }
      }, 100);
    });
  })()`);
  const mz5arch = mz5.samples && mz5.samples.length ? mz5.samples[mz5.samples.length - 1].status : '';
  check('MZ5 archive hides the project + its task (8 cards); toggle shows them with the archived badge (9); unarchive restores', mz5arch === 'archived' && mz5.boardHidden === 8 && mz5.boardShown === 9 && mz5.badge && mz5.unarchived === 'active', JSON.stringify(mz5));

  // MZ6: supervisor edits task labels via the pencil; operators never see it
  const mz6 = await evj(`(function(){
    document.getElementById('mzLabelPencil').click();
    return new Promise(function(res){ setTimeout(function(){
      var ta = document.getElementById('mzLabelText');
      if (!ta) return res(JSON.stringify({dlg: false}));
      ta.value = ta.value + String.fromCharCode(10) + 'تست‌برچسب';
      document.getElementById('mzLabelSave').click();
      setTimeout(function(){
        res(JSON.stringify({has: loadTaskLabels().indexOf('تست‌برچسب') >= 0}));
      }, 400);
    }, 400); });
  })()`);
  check('MZ6 supervisor edits task labels (pencil dialog adds one)', mz6.has === true, JSON.stringify(mz6));
  const op6 = await loginAs('وحید اصفهانی', '1234', 'op');
  const mz6b = await evj(`(function(){ showView('mizito'); return JSON.stringify({pencil: (document.getElementById('mzLabelPencil') || {}).style.display || ''}); })()`);
  check('MZ6b label pencil is hidden for operators (supervisor-only)', mz6b.pencil === 'none', JSON.stringify(mz6b));

  // V3: pagination — 60 tickets -> 25 rows/page
  // (re-login as sup first: MZ6b left an op session, and inScopeTicket hides
  // most tickets from an operator — V3 measures pagination, not scope)
  await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){
    var rq = users[0].id;
    for (var i = 1; i <= 45; i++) {
      // v2.9 (V4): explicit unique ids — normalizeTicket's generated id is
      // 'T' + ms + random(0..999); 45 tickets created in one millisecond
      // collide with ~63% probability, and V4 checks archiving by id, so a
      // twin with the same id made the archived ticket look still visible.
      tickets.push(normalizeTicket({ id: 'T-V2-' + i, code: 'T-V2-' + i, title: 'تیکت v2 ' + i, desc: 'شرح', type: 'incident', categoryId: 'tc-software', priority: 'medium', requesterId: rq, status: 'open', createdAt: new Date().toISOString() }));
    }
    showView('tickets');
    return 'ok';
  })()`);
  await sleep(500);
  // v2.8: tickets open in chat mode by default — switch to the table view first,
  // or the table/pager are never rendered and pagination reads 0 rows.
  await ev(`(function(){ var b=document.getElementById('ticketViewTableBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  const pg = await evj(`(function(){
    var rows = document.querySelectorAll('#ticketList tbody > tr').length;
    var pager = document.querySelector('#ticketList .v2-pager');
    return JSON.stringify({rows: rows, pager: !!pager, pagerText: pager ? pager.textContent : '', total: tickets.length});
  })()`);
  check('V3 tickets paginated: 25 rows on page 1 of 60', pg.rows === 25 && pg.pager && /۳/.test(pg.pagerText), JSON.stringify(pg));
  await ev(`(function(){ document.querySelector('#ticketList .v2-pager [data-pg="next"]').click(); return 'ok'; })()`);
  await sleep(400);
  const pg2 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#ticketList tbody > tr').length, text: (document.querySelector('#ticketList .v2-pager')||{}).textContent||''}); })()`);
  check('V3 pager next goes to page 2 (25 rows)', pg2.rows === 25 && /۲/.test(pg2.text), JSON.stringify(pg2));
  await ev(`(function(){ document.querySelector('#ticketList .v2-pager [data-pg="next"]').click(); return 'ok'; })()`);
  await sleep(400);
  const pg3 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#ticketList tbody > tr').length}); })()`);
  check('V3 page 3 has the remaining 10 rows', pg3.rows === 10, JSON.stringify(pg3));

  // V4: archive — archived ticket leaves the list; toggle brings it back
  const arch = await evj(`(function(){
    var t = tickets.find(function(x){ return x.code === 'T-V2-1'; });
    t.archived = true; t.archivedAt = new Date().toISOString();
    store.save();
    var hidden = ticketFilteredList().some(function(x){ return x.id === t.id; });
    var tog = document.getElementById('v2ShowArchived');
    if (tog) { tog.checked = true; tog.dispatchEvent(new Event('change', { bubbles: true })); }
    var shown = ticketFilteredList().some(function(x){ return x.id === t.id; });
    if (tog) { tog.checked = false; tog.dispatchEvent(new Event('change', { bubbles: true })); }
    return JSON.stringify({hidden: !hidden, shown: shown, toggleExists: !!tog});
  })()`);
  check('V4 archived ticket is hidden, archive toggle shows it', arch.hidden && arch.shown && arch.toggleExists, JSON.stringify(arch));

  // V5: IndexedDB — big collections move out of localStorage and survive reload
  await ev(`(function(){ store.save(); return 'ok'; })()`);
  await sleep(2500);
  const idb = await evj(`(function(){
    return new Promise(function(resolve){
      var lsUsers = null;
      try { lsUsers = localStorage.getItem('kb-users-v3'); } catch (e) {}
      var rq = indexedDB.open('kb-v2', 1);
      rq.onsuccess = function(){
        var tx = rq.result.transaction('kv', 'readonly');
        var g = tx.objectStore('kv').get('coll:users');
        // v2.4.3b: the IDB value is an encrypted envelope now (L4) — a
        // plaintext JSON.parse would give an object with no .length. The
        // user count is verified by the following reload check.
        g.onsuccess = function(){ var raw = g.result || ''; var isEnv = raw.indexOf('{"v":1') === 0 || raw.indexOf('{"v":2') === 0; /* v2.4.4: GCM envelopes are v2 */
          resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: isEnv, idbOn: !!window.__v2IdbOn})); };
        g.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: false, idbOn: !!window.__v2IdbOn})); };
      };
      rq.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: false, idbOn: !!window.__v2IdbOn})); };
    });
  })()`);
  check('V5 IndexedDB holds users (encrypted envelope) and localStorage key is freed', idb.idbIsEnv === true && idb.lsUsersGone, JSON.stringify(idb));
  await win.loadURL(HTML);
  await sleep(2500);
  const persisted = await evj(`(function(){ return JSON.stringify({users: users.length, tickets: tickets.length}); })()`);
  check('V5 100 users survive a reload via IndexedDB', persisted.users === 100, JSON.stringify(persisted));

  // V6: temp password — addAdmin shows a random one-time password, no shared default
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V6 supervisor login works offline (pilot 1234)', sup.level === 'sup' && sup.ran, JSON.stringify(sup));
  const tmp = await evj(`(function(){
    return (async function(){
      var r = await addAdmin('راهبر تستی v2');
      var modal = document.getElementById('v2TempModal');
      var pw = modal ? (modal.querySelector('input') || {}).value || '' : '';
      var hide = document.getElementById('v2TempHide'); if (hide) hide.click();
      return JSON.stringify({ok: r.ok, pwLen: pw.length, pw: pw, inPage: document.documentElement.innerHTML.indexOf('DEFAULT_OP_PASSWORD') >= 0});
    })();
  })()`);
  check('V6 new roster admin gets a random 12-char one-time password', tmp.ok && tmp.pwLen === 12 && tmp.pw !== '1234' && !tmp.inPage, JSON.stringify({ ok: tmp.ok, pwLen: tmp.pwLen, inPage: tmp.inPage }));
  await ev(`(function(){ var e = admin.roster.find(function(r){ return r.name === 'راهبر تستی v2'; }); if (e) { admin.roster = admin.roster.filter(function(r){ return r.id !== e.id; }); admin.saveLocal(); } return 'ok'; })()`);

  // V7: password policy — 6 chars rejected, 10 accepted
  // v2.25-REALISTIC-ROSTER: the server must have learned the first roster
  // entry before force-change is attempted — the sup-login roster push is
  // async and races the test, and the handler 404s for an unknown entry.
  const fxTok7 = await ev(`(function(){ return admin.token || ''; })()`);
  const roster0Ready = await waitFor(async () => {
    const r0 = await srvCall('/api/admin/roster', null, fxTok7);
    return r0.status === 200 && Array.isArray(r0.body.roster) && r0.body.roster.length > 0;
  }, 30000, 'server roster learned');
  check('V7a server roster learned before force-change', roster0Ready);
  const pol = await evj(`(function(){
    return (async function(){
      var e = admin.roster[0];
      /* v2.28: the local roster entry carries no password hash (the
         server's public roster omits it, the pilot seed is gone) — get
         the currentHash from verifyOperator, as the real login flow does. */
      var v = await admin.verifyOperator(e.id, '1234');
      if (!v.ok) return JSON.stringify({err6: '', err10: 'verify failed: ' + (v.reason || ''), dlgOpen: false, mustCleared: false});
      openAdminForceChange(e.id, e.name, v.hash, function(){});
      document.getElementById('adminNew').value = '123456';
      document.getElementById('adminNew2').value = '123456';
      document.getElementById('adminOk').click();
      await new Promise(function(r){ setTimeout(r, 300); });
      var err6 = (document.getElementById('adminErr') || {}).textContent || '';
      document.getElementById('adminNew').value = '1234567890';
      document.getElementById('adminNew2').value = '1234567890';
      document.getElementById('adminOk').click();
      await new Promise(function(r){ setTimeout(r, 800); });
      var err10 = (document.getElementById('adminErr') || {}).textContent || '';
      var dlgOpen = document.getElementById('adminDlg') ? document.getElementById('adminDlg').open : false;
      var mustCleared = !admin.roster[0].mustChange;
      closeAdminDlg();
      return JSON.stringify({err6: err6, err10: err10, dlgOpen: dlgOpen, mustCleared: mustCleared});
    })();
  })()`);
  check('V7 password policy: 6 chars rejected, 10 chars accepted (dialog closes, mustChange cleared)', /۱۰ نویسه/.test(pol.err6) && !pol.dlgOpen && pol.mustCleared, JSON.stringify(pol));
  await lockOut();

  // V9: SSO button in the login dialog
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
  await sleep(500);
  const sso = await evj(`(function(){ return JSON.stringify({btn: !!document.getElementById('adminSsoBtn')}); })()`);
  check('V9 login dialog has "ورود با حساب سازمانی (AD)"', sso.btn, JSON.stringify(sso));
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(300);

  // V10: supervisor panels (status, retention, AD mgmt)
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('settings'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(800);
  const panels = await evj(`(function(){ return JSON.stringify({
    /* §20: the old #v2AdminPanels wrapper is removed once its sections move
       into the settings cards — probe the panels inside their card sections */
    panels: ['v2StatusBox','v2RetArchive','v2AdQ','v2AdCreate','v2AdBatchGo'].every(function(id){ var n = document.getElementById(id); return n && n.closest('.set-sec'); }),
    status: !!document.getElementById('v2StatusBox'),
    retention: !!document.getElementById('v2RetArchive'),
    adQ: !!document.getElementById('v2AdQ'),
    adCreate: !!document.getElementById('v2AdCreate'),
    batch: !!document.getElementById('v2AdBatchGo')
  }); })()`);
  check('V10 supervisor panels: status + retention + AD mgmt render', panels.panels && panels.status && panels.retention && panels.adQ && panels.adCreate && panels.batch, JSON.stringify(panels));

  // ================= v2.4: task model + templates + project copy (Part A) =================
  // MZ11: task drawer gains start/phase/dependsOn/approver; fields survive a reload
  await loginAs('supervisor', '1234', 'sup');
  const mz11 = await evj(`(function(){
    showView('mizito');
    var p = projects.find(function(x){ return x.code === 'PJT-1405-001'; });
    var before = tasks.length;
    document.querySelector('[data-mzpedit="' + p.id + '"]').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('pPhaseAdd').click();
      var rows = document.querySelectorAll('#pPhases .mz-phase-row');
      rows[rows.length - 1].querySelector('input[type="text"]').value = 'آماده‌سازی';
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        var p2 = projects.find(function(x){ return x.id === p.id; });
        document.getElementById('mzTaskAddBtn').click();
        setTimeout(function(){
          document.getElementById('mzTitle').value = 'وظیفه تست مدل میزیتو';
          document.getElementById('mzProject').value = p.id;
          document.getElementById('mzProject').dispatchEvent(new Event('change', { bubbles: true }));
          var asg = document.getElementById('mzAssignee');
          asg.value = 'U-P002'; asg.dispatchEvent(new Event('change', { bubbles: true }));
          document.getElementById('mzStart').value = '۱۴۰۵/۰۹/۰۱';
          document.getElementById('mzDue').value = '۱۴۰۵/۰۹/۲۰';
          document.getElementById('mzPhase').value = 'آماده‌سازی';
          var apr = document.getElementById('mzApprover');
          apr.value = 'U-P001'; apr.dispatchEvent(new Event('change', { bubbles: true }));
          var dep = document.querySelector('#mzDepends input[value="TSK-1405-001"]'); if (dep) dep.checked = true;
          document.getElementById('mzPrio').value = 'high';
          var lab = document.querySelector('#mzLabels input[value="فنی"]'); if (lab) lab.checked = true;
          document.getElementById('taskSaveBtn').click();
          setTimeout(function(){
            var t = tasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو'; });
            res(JSON.stringify({before: before, after: tasks.length, phases: p2 ? p2.phases : [], start: t ? t.startDate : '', due: t ? t.due : '', phase: t ? t.phase : '', deps: t ? t.dependsOn : [], appr: t ? t.approverId : '', asg: t ? t.assigneeId : '', err: (document.getElementById('taskErr') || {}).textContent || ''}));
          }, 900);
        }, 400);
      }, 900);
    }, 400); });
  })()`);
  check('MZ11 task drawer: start/phase/dependsOn/approver saved (relative +1 task; phase added to the project first)', mz11.after === mz11.before + 1 && mz11.phases.indexOf('آماده‌سازی') >= 0 && mz11.start === '1405/09/01' && mz11.due === '1405/09/20' && mz11.phase === 'آماده‌سازی' && mz11.deps.length === 1 && mz11.deps[0] === 'TSK-1405-001' && mz11.appr === 'U-P001' && mz11.asg === 'U-P002', JSON.stringify(mz11));
  // MZ11b: the new fields survive a reload
  await ev(`(function(){ store.save(); return 'ok'; })()`);
  await sleep(1500);
  await win.loadURL(HTML);
  await sleep(2500);
  await loginAs('supervisor', '1234', 'sup');
  const mz11b = await evj(`(function(){
    var t = tasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو'; });
    var p = projects.find(function(x){ return x.code === 'PJT-1405-001'; });
    return JSON.stringify({found: !!t, start: t ? t.startDate : '', phase: t ? t.phase : '', deps: t ? t.dependsOn : [], appr: t ? t.approverId : '', phases: p ? p.phases : []});
  })()`);
  check('MZ11b new task fields survive a reload (start/phase/dependsOn/approver + project phases)', mz11b.found && mz11b.start === '1405/09/01' && mz11b.phase === 'آماده‌سازی' && mz11b.deps.length === 1 && mz11b.deps[0] === 'TSK-1405-001' && mz11b.appr === 'U-P001' && mz11b.phases.indexOf('آماده‌سازی') >= 0, JSON.stringify(mz11b));

  // MZ12: save a task as a template, then create a task from it
  await loginAs('supervisor', '1234', 'sup');
  const mz12 = await evj(`(function(){
    var beforeTpl = taskTemplates.length;
    var beforeTasks = tasks.length;
    var t = tasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو'; });
    showView('mizito');
    openTaskDetail(t.id);
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('taskDetailTplBtn').click();
      setTimeout(function(){
        var tpl = taskTemplates[taskTemplates.length - 1];
        closeDrawers();
        var useBtn = document.querySelector('[data-mztpluse="' + tpl.id + '"]');
        if (!useBtn) return res(JSON.stringify({beforeTpl: beforeTpl, afterTpl: taskTemplates.length, tpl: null}));
        useBtn.click();
        setTimeout(function(){
          var filled = {title: document.getElementById('mzTitle').value, desc: document.getElementById('mzDesc').value, prio: document.getElementById('mzPrio').value, phase: document.getElementById('mzPhase').value, tplSel: document.getElementById('mzTemplate').value};
          document.getElementById('mzProject').value = 'PJT-1405-001';
          document.getElementById('mzProject').dispatchEvent(new Event('change', { bubbles: true }));
          document.getElementById('taskSaveBtn').click();
          setTimeout(function(){
            var t2 = tasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو' && x.id !== t.id; });
            res(JSON.stringify({beforeTpl: beforeTpl, afterTpl: taskTemplates.length, tpl: tpl ? {name: tpl.name, title: tpl.title, phase: tpl.phase, prio: tpl.priority, labels: tpl.labels} : null, filled: filled, beforeTasks: beforeTasks, afterTasks: tasks.length, t2: t2 ? {phase: t2.phase, prio: t2.priority, labels: t2.labels, desc: t2.desc} : null}));
          }, 900);
        }, 400);
      }, 900);
    }, 400); });
  })()`);
  check('MZ12 task saved as a template (+1 template, fields copied); a task built from it is pre-filled (relative +1 task)', mz12.afterTpl === mz12.beforeTpl + 1 && mz12.tpl && mz12.tpl.title === 'وظیفه تست مدل میزیتو' && mz12.tpl.phase === 'آماده‌سازی' && mz12.tpl.prio === 'high' && mz12.tpl.labels.indexOf('فنی') >= 0 && mz12.filled.title === 'وظیفه تست مدل میزیتو' && mz12.filled.phase === 'آماده‌سازی' && mz12.filled.prio === 'high' && mz12.afterTasks === mz12.beforeTasks + 1 && mz12.t2 && mz12.t2.phase === 'آماده‌سازی' && mz12.t2.prio === 'high', JSON.stringify(mz12));

  // MZ13: copy a project — fresh codes, dependsOn remapped, the original untouched
  await loginAs('supervisor', '1234', 'sup');
  const mz13 = await evj(`(function(){
    var src = projects.find(function(x){ return x.code === 'PJT-1405-001'; });
    var srcTasks = tasks.filter(function(x){ return x.projectId === src.id; });
    var beforeP = projects.length, beforeT = tasks.length;
    showView('mizito');
    var btn = document.querySelector('[data-mzpcopy="' + src.id + '"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      var cp = projects.find(function(x){ return x.name === src.name + ' (کپی)'; });
      var cpTasks = cp ? tasks.filter(function(x){ return x.projectId === cp.id; }) : [];
      var origTasks = tasks.filter(function(x){ return x.projectId === src.id; });
      var depCopy = cpTasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو'; });
      var depTarget = depCopy && depCopy.dependsOn && depCopy.dependsOn[0] ? taskById(depCopy.dependsOn[0]) : null;
      var origDep = origTasks.find(function(x){ return x.title === 'وظیفه تست مدل میزیتو'; });
      res(JSON.stringify({beforeP: beforeP, afterP: projects.length, beforeT: beforeT, afterT: tasks.length, srcN: srcTasks.length, cp: cp ? {name: cp.name, code: cp.code, status: cp.status, membersOk: JSON.stringify(cp.memberIds) === JSON.stringify(src.memberIds), unitsOk: JSON.stringify(cp.units) === JSON.stringify(src.units), phasesOk: JSON.stringify(cp.phases) === JSON.stringify(src.phases)} : null, src: {name: src.name, code: src.code}, cpN: cpTasks.length, allTodo: cpTasks.every(function(x){ return x.status === 'todo'; }), codesNew: cpTasks.every(function(x){ return srcTasks.every(function(s){ return s.code !== x.code; }); }), noReports: cpTasks.every(function(x){ return (x.reports || []).length === 0; }), hist: cpTasks.every(function(x){ return (x.history || []).some(function(h){ return (h.text || '').indexOf('کپی شد') >= 0; }); }), depOk: !!(depTarget && depTarget.projectId === cp.id && depTarget.title === 'نصب رک تازه در اتاق سرور'), origDep: origDep ? origDep.dependsOn : [], origName: src.name}));
    }, 1200); });
  })()`);
  check('MZ13 project copy: +1 project "(کپی)", fresh code, same members/units/phases, tasks copied with fresh codes, all todo, no reports, dependsOn remapped, original untouched', mz13.afterP === mz13.beforeP + 1 && mz13.afterT === mz13.beforeT + mz13.srcN && mz13.cp && mz13.cp.name === mz13.origName + ' (کپی)' && mz13.cp.code !== mz13.src.code && /^PJT-\d{4}-\d{3}$/.test(mz13.cp.code) && mz13.cp.status === 'active' && mz13.cp.membersOk && mz13.cp.unitsOk && mz13.cp.phasesOk && mz13.cpN === mz13.srcN && mz13.allTodo && mz13.codesNew && mz13.noReports && mz13.hist && mz13.depOk && mz13.origDep.length === 1 && mz13.origDep[0] === 'TSK-1405-001' && mz13.origName.indexOf('(کپی)') < 0, JSON.stringify(mz13));

  // MZ14: Gantt view (v2.4) — bars match dated filtered tasks, phase header,
  // zoom changes bar width, print button present, no status buttons in Gantt
  const sup14 = await loginAs('supervisor', '1234', 'sup');
  check('MZ14a supervisor login for Gantt', sup14.level === 'sup' && sup14.ran, JSON.stringify(sup14));
  const mz14 = await evj(`(function(){
    showView('mizito');
    var dated = mzFilteredTasks().filter(function(t){ return t.due || t.startDate; });
    var t0 = tasks.find(function(t){ return t.due; });
    if (t0) t0.phase = 'فاز آزمایشی گانت';
    var t1 = tasks.find(function(t){ return t.id !== t0.id && t.due; });
    if (t1) t1.dependsOn = [t0.id];
    document.getElementById('mzViewGantt').click();
    var bars = document.querySelectorAll('#mzGantt .mz-bar');
    var wDay = bars.length ? parseFloat(bars[0].style.width) : -1;
    var phaseOk = Array.prototype.some.call(document.querySelectorAll('#mzGantt .mz-gantt-phase'), function(e){ return e.textContent.indexOf('فاز آزمایشی گانت') >= 0; });
    var depLine = document.querySelectorAll('#mzGantt .mz-gantt-deps line').length;
    var depLabel = (document.getElementById('mzGantt').textContent || '').indexOf('وابسته به') >= 0;
    var ganttVis = getComputedStyle(document.getElementById('mzGantt')).display !== 'none';
    var boardHidden = getComputedStyle(document.getElementById('mzBoard')).display === 'none';
    var noStatusBtns = document.querySelectorAll('#mzGantt [data-mzst]').length === 0;
    var printBtn = !!document.getElementById('mzGanttPrintBtn');
    var readonlyHidden = !document.getElementById('mzGanttReadonly');
    var zoomMonth = document.querySelector('#mzGantt [data-mzzoom="month"]');
    if (zoomMonth) zoomMonth.click();
    var bars2 = document.querySelectorAll('#mzGantt .mz-bar');
    var wMonth = bars2.length ? parseFloat(bars2[0].style.width) : -1;
    document.getElementById('mzViewBoard').click();
    return JSON.stringify({dated: dated.length, bars: bars.length, wDay: wDay, wMonth: wMonth, phaseOk: phaseOk, depLine: depLine, depLabel: depLabel, ganttVis: ganttVis, boardHidden: boardHidden, noStatusBtns: noStatusBtns, printBtn: printBtn, readonlyHidden: readonlyHidden});
  })()`);
  check('MZ14 Gantt: bars = dated filtered tasks; phase header visible; dependency line or label; zoom month narrows bars; print button; no status buttons; read-only note hidden for supervisor', mz14.bars === mz14.dated && mz14.dated > 0 && mz14.phaseOk && (mz14.depLine >= 1 || mz14.depLabel) && mz14.wMonth < mz14.wDay && mz14.wMonth > 0 && mz14.ganttVis && mz14.boardHidden && mz14.noStatusBtns && mz14.printBtn && mz14.readonlyHidden, JSON.stringify(mz14));

  // MZ15: project monitoring (v2.4) — numbers match scoped data, member table,
  // overdue list sorted by due, last seen from loginLog
  const sup15 = await loginAs('supervisor', '1234', 'sup');
  check('MZ15a supervisor login for monitoring', sup15.level === 'sup' && sup15.ran, JSON.stringify(sup15));
  const mz15 = await evj(`(function(){
    showView('mizito');
    var prjs = scopedProjects().filter(function(p){ return p.status !== 'archived'; });
    var exp = prjs.map(function(p){
      var tsks = scopedTasks().filter(function(t){ return t.projectId === p.id; });
      var done = tsks.filter(function(t){ return t.status === 'done'; }).length;
      var over = tsks.filter(function(t){ return mzDueState(t) === 'overdue'; }).length;
      var mids = (p.memberIds || []).slice();
      tsks.forEach(function(t){ if (t.assigneeId && mids.indexOf(t.assigneeId) < 0) mids.push(t.assigneeId); });
      return {id: p.id, total: tsks.length, done: done, over: over, members: mids.filter(function(id){ return !!userById(id); }).length};
    });
    var dom = exp.map(function(e){
      var el = document.querySelector('.mz-mon-proj[data-pid="' + e.id + '"]');
      if (!el) return {id: e.id, found: false};
      return {id: e.id, found: true, total: +el.dataset.total, done: +el.dataset.done, over: +el.dataset.overdue, members: el.querySelectorAll('.mz-mon-member').length};
    });
    var match = exp.every(function(e, i){ var d = dom[i]; return d.found && d.total === e.total && d.done === e.done && d.over === e.over && d.members === e.members; });
    var overdueExp = scopedTasks().filter(function(t){ return mzDueState(t) === 'overdue'; }).sort(function(a, b){ var ka = (a.due || '9999/99/99') + '|' + (a.title || '') + '|' + (a.id || ''); var kb = (b.due || '9999/99/99') + '|' + (b.title || '') + '|' + (b.id || ''); return ka < kb ? -1 : ka > kb ? 1 : 0; }).slice(0, 10);
    var overdueDom = Array.prototype.map.call(document.querySelectorAll('#mzMonitor .mz-mon-overdue'), function(e){ return e.dataset.title; });
    var overdueOk = overdueDom.length === overdueExp.length && overdueExp.every(function(t, i){ return overdueDom[i] === t.title; });
    return JSON.stringify({projects: prjs.length, match: match, exp: exp, dom: dom, overdueExp: overdueExp.length, overdueDom: overdueDom.length, overdueOk: overdueOk, memberRows: document.querySelectorAll('#mzMonitor .mz-mon-member').length});
  })()`);
  check('MZ15 monitoring: per-project progress/overdue/member counts match scoped data; overdue list (top 10, by due) matches', mz15.projects > 0 && mz15.match && mz15.overdueOk && mz15.memberRows > 0, JSON.stringify(mz15));


  // MZ16: guest role (v2.4, B7) — explicit sign-in lands on Mizito, only the
  // Mizito menu is visible, the tickets view is rejected, and after the
  // supervisor adds the guest to P1 (+ one of its tasks), the guest sees
  // only P1 and only the task assigned to him; no "new project" button, no
  // edit button for another member's task. NOTE: loginAs() always passes a
  // pending fn, so runPending() returns 'ran' and the landing branch never
  // runs there — the real boot gate calls openLoginDialog with fn=null, so
  // the landing is exercised here with a null-fn login instead.
  // v2.68-AUDIT: since v2.64-PHONEBOOK the public phonebook is a real
  // sidebar view (v2.31: public directory, no login needed), so a guest
  // legitimately sees phonebook + mizito — MZ16a now expects both.
  // MZ16 mutates P1 membership + TSK-1405-001 assignee; MZ9/MZ10 are not
  // affected (they find their records by code/name of records they create).
  const guestLogin = async (user, pw) => {
    await ev(`(function(){ admin.lock(); openLoginDialog('ورود تستی', null, 'op'); return 'ok'; })()`);
    await sleep(500);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    // v2.31-MZ16a: the guest landing runs after the background post-login
    // chain (PBKDF2 derive + cache unlock + store.init); on a cold cache
    // that takes longer than the old fixed 800ms sleep on this VM, so the
    // view was still 'home' at read time while MZ16e (warm cache) passed.
    // Wait for the landing instead of sleeping a fixed interval.
    await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, view: view}); })()`);
      return st.level !== 'none' && st.view === 'mizito';
    }, 15000, 'guest landing on mizito');
    return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', view: view}); })()`);
  };
  const mz16in = await guestLogin('اصغر نجفی', '1234');
  const mz16menu = await evj(`(function(){
    var vis = Array.prototype.slice.call(document.querySelectorAll('.sidebar-menu [data-view]')).filter(function(b){ var li = b.closest('li'); return li && li.style.display !== 'none'; }).map(function(b){ return b.dataset.view; });
    return JSON.stringify({view: view, visible: vis});
  })()`);
  const mz16rej = await evj(`(function(){ showView('tickets'); return JSON.stringify({view: view}); })()`);
  check('MZ16a guest sign-in lands on Mizito and only the public phonebook + Mizito menus are visible; tickets view is rejected', mz16in.level === 'op' && mz16in.roleId === 'role-guest' && mz16in.view === 'mizito' && mz16menu.view === 'mizito' && mz16menu.visible.length === 2 && mz16menu.visible[0] === 'phonebook' && mz16menu.visible[1] === 'mizito' && mz16rej.view === 'mizito', JSON.stringify({login: mz16in, menu: mz16menu, rej: mz16rej}));
  const sup16 = await loginAs('supervisor', '1234', 'sup');
  check('MZ16b supervisor re-login to add the guest to P1', sup16.level === 'sup' && sup16.ran, JSON.stringify(sup16));
  const mz16add = await evj(`(function(){
    showView('mizito');
    var btn = document.querySelector('[data-mzpedit="PJT-1405-001"]');
    if (!btn) return JSON.stringify({editBtn: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      var m = document.querySelector('#pMembers input[value="U-P046"]');
      if (m) m.checked = true;
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        var p = projects.find(function(x){ return x.id === 'PJT-1405-001'; });
        res(JSON.stringify({member: !!p && p.memberIds.indexOf('U-P046') >= 0}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ16c supervisor adds the guest (U-P046) as a member of P1', mz16add.member === true, JSON.stringify(mz16add));
  const mz16task = await evj(`(function(){
    openTaskDrawer('TSK-1405-001');
    return new Promise(function(res){ setTimeout(function(){
      var asg = document.getElementById('mzAssignee');
      if (!asg) return res(JSON.stringify({drawer: false}));
      asg.value = 'U-P046';
      document.getElementById('taskSaveBtn').click();
      setTimeout(function(){
        var t = tasks.find(function(x){ return x.id === 'TSK-1405-001'; });
        res(JSON.stringify({assignee: t ? t.assigneeId : ''}));
      }, 900);
    }, 400); });
  })()`);
  check('MZ16d supervisor assigns one P1 task (TSK-1405-001) to the guest', mz16task.assignee === 'U-P046', JSON.stringify(mz16task));
  const mz16g2 = await guestLogin('اصغر نجفی', '1234');
  const mz16scope = await evj(`(function(){
    mzProjectFilter = ''; mzShowArchived = false; showView('mizito'); renderMizito();
    var prjs = scopedProjects().map(function(p){ return p.code; });
    var tsks = scopedTasks();
    var cards = document.querySelectorAll('#mzBoard .mz-card').length;
    var addBtn = document.getElementById('mzProjectAddBtn');
    return JSON.stringify({view: view, prjs: prjs, tasks: tsks.map(function(t){ return t.code; }), own: tsks.every(function(t){ return t.assigneeId === myUserId(); }), myId: myUserId(), cards: cards, addHidden: addBtn ? getComputedStyle(addBtn).display === 'none' : false});
  })()`);
  check('MZ16e guest sees only P1 and only his own task (1 board card); no new-project button', mz16g2.level === 'op' && mz16g2.roleId === 'role-guest' && mz16scope.view === 'mizito' && mz16scope.prjs.length === 1 && mz16scope.prjs[0] === 'PJT-1405-001' && mz16scope.tasks.length === 1 && mz16scope.tasks[0] === 'TSK-1405-001' && mz16scope.own && mz16scope.cards === 1 && mz16scope.addHidden, JSON.stringify({login: mz16g2, scope: mz16scope}));
  const mz16edit = await evj(`(function(){
    openTaskDetail('TSK-1405-001');
    var eb = document.getElementById('taskDetailEditBtn');
    var ownEdit = eb ? getComputedStyle(eb).display !== 'none' : false;
    openTaskDetail('TSK-1405-002');
    return JSON.stringify({ownEdit: ownEdit, stillOwn: mzDetailTaskId === 'TSK-1405-001'});
  })()`);
  check('MZ16f guest can open his own task (edit button visible) but another member task is refused', mz16edit.ownEdit && mz16edit.stillOwn, JSON.stringify(mz16edit));

  // MZ17: org title (v2.4, B8) — supervisor writes it in the user drawer and
  // it shows in the user detail; the field is disabled for non-supervisors.
  const sup17 = await loginAs('supervisor', '1234', 'sup');
  check('MZ17a supervisor re-login for org-title write', sup17.level === 'sup' && sup17.ran, JSON.stringify(sup17));
  const mz17w = await evj(`(function(){
    editUser('U-P046');
    return new Promise(function(res){ setTimeout(function(){
      var inp = document.getElementById('uOrgTitle');
      if (!inp) return res(JSON.stringify({field: false}));
      var supDisabled = inp.disabled;
      inp.value = 'مدیر اجرایی';
      document.getElementById('userSaveBtn').click();
      // v2.13: the save goes through requireAdmin, which awaits a roster
      // sync first (seconds when a push is pending) — poll for the save
      // instead of a fixed 900ms read.
      var t0 = Date.now();
      (function poll(){
        var u = users.find(function(x){ return x.id === 'U-P046'; });
        if ((u && u.orgTitle === 'مدیر اجرایی') || Date.now() - t0 > 10000) {
          openUserDetail('U-P046');
          setTimeout(function(){
            var info = (document.getElementById('udPane-info') || {}).textContent || '';
            res(JSON.stringify({saved: u ? (u.orgTitle || '') : '', shown: info.indexOf('مدیر اجرایی') >= 0, supDisabled: supDisabled}));
          }, 400);
        } else setTimeout(poll, 300);
      })();
    }, 400); });
  })()`);
  check('MZ17b supervisor writes the org title in the drawer; it is saved and shown in user detail', mz17w.saved === 'مدیر اجرایی' && mz17w.shown && mz17w.supDisabled === false, JSON.stringify(mz17w));
  // v2.13: the save's server sync is async and the op login below pulls
  // state from the server — if the pull lands before the save syncs, the
  // op sees the old (empty) value. Wait until the server has the title.
  const tok17 = await ev(`(function(){ return admin.token || ''; })()`);
  await waitFor(async () => {
    const rec = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok17));
    const uRec = (rec.body.records || []).find(function (r) { return r.collection === 'users' && r.id === 'U-P046'; });
    if (!uRec) return false;
    let d = uRec.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return false; } }
    return d && d.orgTitle === 'مدیر اجرایی';
  }, 20000, 'server has the org title before the op re-login');
  const op17 = await loginAs('وحید اصفهانی', '1234', 'op');
  // v2.32: editUser populates the form async — under load the old fixed
  // 400ms read raced it and saw an empty value. Poll for the value.
  await ev(`(function(){ editUser('U-P046'); return 'ok'; })()`);
  let mz17op = { field: false, disabled: true, value: '' };
  const mz17ok = await waitFor(async () => {
    mz17op = await evj(`(function(){
      var inp = document.getElementById('uOrgTitle');
      return JSON.stringify({field: !!inp, disabled: inp ? inp.disabled : false, value: inp ? inp.value : ''});
    })()`);
    return mz17op.field && mz17op.disabled === false && mz17op.value === 'مدیر اجرایی';
  }, 8000, 'org-title value for U-P046');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  check('MZ17c org-title field is editable for a non-supervisor (v2.32 §2(د) default: orgTitle is one of the three editable fields; value preserved)', mz17ok, JSON.stringify(mz17op));

  // ================= Part B: live server =================
  if (!SRV) { note('Part B skipped: SRV not set'); }
  else {
    const h = await srvCall('/api/health');
    check('V11 server is up (health)', h.status === 200 && h.body.ok, JSON.stringify(h.body));
    // connect the client to the server
    await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
    await ev(`(function(){ return store.init(); })()`);
    await sleep(1500);
    const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online, version: store.version, users: users.length}); })()`);
    check('V11 client connects to the v2 server (network mode)', mode.mode === 'network' && mode.online && mode.users >= 100, JSON.stringify(mode));
    const sup3 = await loginAs('supervisor', '1234', 'sup');
    check('V11 supervisor login works against the server', sup3.level === 'sup' && sup3.ran, JSON.stringify(sup3));
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    // V8 (moved here from Part A): the AD form renders only via
    // renderSettingsManagers(), which runs from the #serverBtn click handler
    // (showModal + refreshAdminSettings alone never render it).
    await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
    await sleep(1000);
    const adf = await evj(`(function(){
      var sel = document.getElementById('adTlsMode');
      var vals = sel ? Array.prototype.map.call(sel.options, function(o){ return o.value; }) : [];
      return JSON.stringify({vals: vals});
    })()`);
    check('V8 AD connection form offers only LDAPS/StartTLS (no plain)', adf.vals.length === 2 && adf.vals.indexOf('plain') === -1 && adf.vals.indexOf('ldaps') >= 0 && adf.vals.indexOf('starttls') >= 0, JSON.stringify(adf));
    await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
    // V12: record sync — edit one user, server must have it (and only it changed)
    await ev(`(function(){
      var u = users.find(function(x){ return x.id === 'U-P001'; });
      u.lastName = 'همدانی-تست-v2';
      store.save();
      return 'ok';
    })()`);
    await sleep(3500);
    const rec = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok));
    const uRec = (rec.body.records || []).find(function (r) { return r.collection === 'users' && r.id === 'U-P001'; });
    const uData = uRec ? (typeof uRec.data === 'string' ? JSON.parse(uRec.data) : uRec.data) : null;
    check('V12 record sync: edited user reaches the server', !!uData && uData.lastName === 'همدانی-تست-v2', 'server lastName=' + (uData && uData.lastName));
    // MZ9: mizito record sync — project + task created in the UI reach the server
    const mz9 = await evj(`(function(){
      document.getElementById('mzProjectAddBtn').click();
      return new Promise(function(res){ setTimeout(function(){
        document.getElementById('pName').value = 'پروژه زنده میزیتو';
        document.getElementById('projectSaveBtn').click();
        setTimeout(function(){
          var p = projects.find(function(x){ return x.name === 'پروژه زنده میزیتو'; });
          if (!p) return res(JSON.stringify({project: false}));
          document.getElementById('mzTaskAddBtn').click();
          setTimeout(function(){
            document.getElementById('mzTitle').value = 'وظیفه زنده میزیتو';
            document.getElementById('mzProject').value = p.id;
            document.getElementById('mzAssignee').value = 'U-P001';
            document.getElementById('taskSaveBtn').click();
            setTimeout(function(){
              var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; });
              res(JSON.stringify({project: p.code, task: t ? t.code : '', taskProject: t ? t.projectId : ''}));
            }, 900);
          }, 400);
        }, 900);
      }, 400); });
    })()`);
    await sleep(3500);
    // v2.13: scalar collections (userStatuses) carry bare-string data
    // («مأموریت») — an unconditional JSON.parse throws and kills the
    // driver. Parse defensively; a scalar record simply never matches.
    const mz9rec = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok));
    const mz9p = (mz9rec.body.records || []).find(function (r) { var d = {}; try { d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}; } catch (e) { d = {}; } return r.collection === 'projects' && d.code === mz9.project; });
    const mz9t = (mz9rec.body.records || []).find(function (r) { var d = {}; try { d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}; } catch (e) { d = {}; } return r.collection === 'tasks' && d.code === mz9.task; });
    check('MZ9 mizito record sync: UI-created project + task reach the server', !!mz9.project && !!mz9.task && !!mz9p && !!mz9t, JSON.stringify({ project: mz9.project, task: mz9.task, p: !!mz9p, t: !!mz9t }));

    // V13: conflict — force a server change, then edit locally and save
    await srvCall('/api/records', { token: tok, force: true, records: [{ collection: 'users', id: 'U-P001', data: Object.assign({}, uData, { lastName: 'سرور-تازه' }), baseVersion: 0 }] });
    await ev(`(function(){
      var u = users.find(function(x){ return x.id === 'U-P001'; });
      u.lastName = 'محلی-کهنه';
      store.save();
      return 'ok';
    })()`);
    await sleep(3500);
    const conf = await evj(`(function(){
      var bar = document.getElementById('v2ConflictBar');
      var u = users.find(function(x){ return x.id === 'U-P001'; });
      return JSON.stringify({bar: !!bar, lastName: u ? u.lastName : ''});
    })()`);
    check('V13 conflict: server wins, conflict bar offers restore', conf.bar && conf.lastName === 'سرور-تازه', JSON.stringify(conf));
    // MZ10: task conflict — server wins, conflict bar offers restore (409 path for tasks)
    const mz10task = await evj(`(function(){ var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; }); return JSON.stringify(t || null); })()`);
    const mz10data = mz10task || {}; /*v2.3: evj already returns the parsed object — JSON.parse(mz10task) threw "[object Object]" is not valid JSON and killed the driver right after V13 */
    await srvCall('/api/records', { token: tok, force: true, records: [{ collection: 'tasks', id: mz10data.id, data: Object.assign({}, mz10data, { title: 'سرور-تازه-وظیفه' }), baseVersion: 0 }] });
    await ev(`(function(){
      var t = tasks.find(function(x){ return x.title === 'وظیفه زنده میزیتو'; });
      t.title = 'محلی-کهنه-وظیفه';
      store.save();
      return 'ok';
    })()`);
    await sleep(3500);
    const mz10 = await evj(`(function(){
      var bar = document.getElementById('v2ConflictBar');
      var t = tasks.find(function(x){ return x.id === ${J(mz10data.id)}; });
      return JSON.stringify({bar: !!bar, title: t ? t.title : ''});
    })()`);
    check('MZ10 task conflict: server wins, conflict bar offers restore', mz10.bar && mz10.title === 'سرور-تازه-وظیفه', JSON.stringify(mz10));

    // V14: server search — v2.32: the server-results section arrives
    // async; under full-battery load the old fixed 1500ms sleep raced it
    // (local results render first, "نتایج سرور" follows). Poll instead.
    await ev(`(function(){
      var inp = document.getElementById('headLookup');
      inp.value = 'علی';
      renderGlobalSearch('علی');
      return 'ok';
    })()`);
    let gs = { text: '', shown: false };
    const gsOk = await waitFor(async () => {
      gs = await evj(`(function(){
        var box = document.getElementById('globalSearchResults');
        return JSON.stringify({text: box ? box.textContent : '', shown: box ? box.style.display !== 'none' : false});
      })()`);
      return gs.shown && /نتایج سرور/.test(gs.text);
    }, 10000, 'server search results for علی');
    check('V14 server search returns results for "علی"', gsOk, JSON.stringify(gs).slice(0, 200));
    // V14b/V14c (v2.69-SEARCH-ENTER): global-search Enter must drill down to
    // the delivery detail — the old row.click() only expanded the inline row
    // (same trap as v2.62-DASH-LINKS). Live: type a real asset number from
    // the pilot deliveries into #headLookup and press Enter.
    const d0 = await evj(`(function(){ var d = (deliveries||[]).find(function(x){ return (x.items||[]).some(function(it){ return it.asset || it.serial; }); }); if (!d) return JSON.stringify(null); var it = d.items.find(function(x){ return x.asset || x.serial; }); return JSON.stringify({ id: d.id, key: it.asset || it.serial }); })()`);
    let enterOk = false, enterSt = {};
    if (d0 && d0.id) {
      await ev(`(function(){ var inp = document.getElementById('headLookup'); inp.value = ${J(d0.key)}; inp.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true})); return 'ok'; })()`);
      enterOk = await waitFor(async () => {
        enterSt = await evj(`(function(){ return JSON.stringify({ view: view, deliv: currentDelivId, on: !!document.querySelector('#view-delivdetail.on') }); })()`);
        return enterSt.view === 'delivdetail' && enterSt.deliv === d0.id && enterSt.on === true;
      }, 10000, 'global-search Enter drills to delivdetail');
    }
    check('V14c global-search Enter drills to the delivery detail', enterOk, JSON.stringify({ want: d0, got: enterSt }));
    // V14d (v2.72-SETUP-LOOPBACK): /api/admin/setup accepts the
    // supervisor password only from loopback (or a remote client with the
    // one-time -setup-token). The staging server already has a supervisor
    // password, so a loopback setup must reach the "already set" branch
    // (proving it passed the new guard).
    const setupSalt = crypto.randomBytes(16).toString('hex');
    const setupPw = 'SetupCheck12345';
    const setupBody = { sup: { salt: setupSalt, hash: crypto.createHash('sha256').update(setupSalt + '\n' + setupPw).digest('hex') }, password: setupPw, pwLen: setupPw.length };
    const setupLoop = await srvCall('/api/admin/setup', setupBody);
    check('V14d admin setup from loopback passes the loopback guard (already set)', setupLoop.status === 403 && setupLoop.body.error === 'supervisor password already set', JSON.stringify(setupLoop.body).slice(0, 200));
    // NOTE (v2.72-SETUP-LOOPBACK): a live remote-rejection check is not
    // possible in this sandbox — the VM's only non-loopback IP (198.19.0.2)
    // is routed to the egress proxy (HTTP/0.9 garbage back), IPv6 egress
    // is EPERM, and adding an alias IP is RTNETLINK-denied. The remote
    // cases (rejected without token, allowed with X-Setup-Token) are
    // covered live by the Go handler tests, and the guard's presence is
    // pinned by static check V227-8g.
    // V15: SSO bind against slapd. SEC-AUDIT-C4: SSO issues a token only
    // for roster members — seed the AD test user into the roster first
    // (as a supervisor would), then prove a non-roster AD user is refused.
    const opSalt = crypto.randomBytes(16).toString('hex');
    const opPw = 'MhmdianPass123';
    const opHash = crypto.createHash('sha256').update(opSalt + '\n' + opPw).digest('hex');
    const addOp = await srvCall('/api/admin/roster/add', { token: tok, entry: { id: 'op-mhmdian', name: 'مسعود محمدیان', username: 'm.mhmdian', roleId: 'role-op', salt: opSalt, hash: opHash }, password: opPw, pwLen: opPw.length });
    check('V15a roster: m.mhmdian added for SSO (SEC-AUDIT-C4)', addOp.status === 200 && addOp.body.ok === true, JSON.stringify(addOp.body).slice(0, 200));
    const ssoRes = await srvCall('/api/admin/verify-ad', { username: 'm.mhmdian', password: 'UserPass123!' });
    check('V15 SSO: AD bind for m.mhmdian succeeds', ssoRes.body.ok === true && !!ssoRes.body.token, JSON.stringify({ ok: ssoRes.body.ok, fromAD: ssoRes.body.fromAD }));
    const ssoNoRoster = await srvCall('/api/admin/verify-ad', { username: 'a.tbrizi', password: 'UserPass123!' });
    check('V15b SSO: valid AD user NOT in roster gets no token (SEC-AUDIT-C4)', ssoNoRoster.body.ok === false && !ssoNoRoster.body.token && ssoNoRoster.body.code === 'ad_auth_failed', JSON.stringify(ssoNoRoster.body).slice(0, 200));
    // V16: AD mgmt search from the UI
    await ev(`(function(){ showView('settings'); refreshAdminSettings(); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ document.getElementById('v2AdQ').value = 'مسعود'; document.getElementById('v2AdSearch').click(); return 'ok'; })()`);
    await sleep(2000);
    const adRes = await evj(`(function(){ var b = document.getElementById('v2AdResults'); return JSON.stringify({text: b ? b.textContent : ''}); })()`);
    check('V16 AD mgmt search finds m.mhmdian in the UI', /m\.mhmdian/.test(adRes.text), JSON.stringify(adRes).slice(0, 200));
    // V17: directory endpoint (open, no national IDs; v2.33: no q = empty,
    // server search from 3 chars, no reverse search)
    const dir = await srvCall('/api/directory');
    const dirLeak = JSON.stringify(dir.body).indexOf('nationalId') >= 0;
    const dirQ = await srvCall('/api/directory?q=' + encodeURIComponent('مسعود'));
    const dirQLeak = JSON.stringify(dirQ.body).indexOf('nationalId') >= 0;
    check('V17 /api/directory: no q = 0 entries, q=مسعود > 0, no national IDs', dir.status === 200 && dir.body.count === 0 && !dirLeak && dirQ.status === 200 && dirQ.body.count > 0 && !dirQLeak, 'count=' + dir.body.count + ' qCount=' + dirQ.body.count + ' leak=' + dirLeak);
    // V18: encrypted backup file exists on the server dir
    const bk = await srvCall('/api/admin/backup', { token: tok });
    await sleep(1000);
    let encBackup = false;
    try {
      const files = fs.readdirSync(SRV_DIR + '/backups');
      encBackup = files.some(function (f) { return /\.db\.enc$/.test(f); });
    } catch (e) {}
    check('V18 encrypted backup (.db.enc) is written', bk.body.ok === true && encBackup, JSON.stringify({ ok: bk.body.ok, encBackup: encBackup }));

    // ---- Part C: merged employee login + desktop download (web-first) ----
    // v2.40-PORTALMERGE: the portal is gone — the employee logs in through
    // the main login (verify-ad) and works inside the app as role-emp.
    const pilotUsers = JSON.parse(fs.readFileSync(__dirname + '/../pilot-data/users.json', 'utf8'));
    const pu = pilotUsers[0]; // U-P001 حسین همدانی
    // V19: /portal redirects to the main login
    const portalPage = await srvCall('/portal', null);
    check('V19 /portal redirects to / (302, merged login)', portalPage.status === 302, JSON.stringify({ status: portalPage.status }));
    // V20 (v2.40-PORTALMERGE): merged login is AD-backed — the AD test user
    // (LDAP-seeded, record created below) logs in with username+password
    // and gets a role-emp token + accountId.
    await loginAs('supervisor', '1234', 'sup');
    const adRec = await evj(`(async function(){ try { const r = await store._fetch('/api/records', { method:'POST', body: JSON.stringify({ token: admin.token, records: [{ collection:'users', id:'U-AD238', data: { id:'U-AD238', firstName:'تستی', lastName:'ای‌دی', nationalId:'0099887721', unit:'فناوری اطلاعات', internalPhone:'2101' }, baseVersion: 0 }] }) }, 8000); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ ok: r.ok, status: r.status, j: j }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
    const wrongLogin = await srvCall('/api/admin/verify-ad', { username: '0099887721', password: 'WrongPass!' });
    const goodLogin = await srvCall('/api/admin/verify-ad', { username: '0099887721', password: 'UserPass123!' });
    const pTok = goodLogin.body.token || '';
    check('V20 merged login: wrong password is ad_auth_failed; AD username+password returns a role-emp token + accountId', wrongLogin.body.ok === false && wrongLogin.body.code === 'ad_auth_failed' && !wrongLogin.body.token && adRec.ok === true && goodLogin.body.ok === true && pTok.length >= 32 && goodLogin.body.roleId === 'role-emp' && goodLogin.body.accountId === 'U-AD238' && goodLogin.body.employee === true, JSON.stringify({ wrong: wrongLogin.body.code, rec: adRec, ok: goodLogin.body.ok, roleId: goodLogin.body.roleId, accountId: goodLogin.body.accountId }));
    // V21: the employee state shows only their own tickets, users reduced (no nationalId)
    const empState = await srvCall('/api/state?token=' + encodeURIComponent(pTok), null);
    const empBody = JSON.stringify(empState.body || {});
    const empTickets = (((empState.body || {}).state || empState.body || {}).tickets || []);
    const ownOnly = empTickets.every(function (t) { return t.requesterId === 'U-AD238'; });
    check('V21 employee state: only own tickets, no nationalId anywhere', empState.status === 200 && ownOnly && empBody.indexOf('nationalId') === -1, JSON.stringify({ n: empTickets.length, hasNid: empBody.indexOf('nationalId') >= 0 }));
    // V22: the employee creates a ticket via records; a forged requesterId is refused (403)
    const forged = await srvCall('/api/records', { token: pTok, records: [{ collection: 'tickets', id: 'T-V22-FORGED', data: { id: 'T-V22-FORGED', title: 'جعلی', requesterId: pilotUsers[1].id }, baseVersion: 0 }] }, pTok);
    const created = await srvCall('/api/records', { token: pTok, records: [{ collection: 'tickets', id: 'T-V22-OWN', data: { id: 'T-V22-OWN', title: 'تست کارمند', desc: 'اینترنت قطع است', categoryId: '', requesterId: 'U-AD238' }, baseVersion: 0 }] }, pTok);
    const stAfter = await evj(`(function(){ return store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 5000).then(function(r){ return r.json(); }).then(function(d){ var ts = (d.state || d).tickets || []; var t = ts.find(function(x){ return x.id === 'T-V22-OWN'; }); var f = ts.find(function(x){ return x.id === 'T-V22-FORGED'; }); return JSON.stringify({ found: !!t, requester: t ? t.requesterId : null, forgedFound: !!f }); }).catch(function(e){ return JSON.stringify({ err: String(e) }); }); })()`);
    check('V22 employee ticket: forged requesterId refused (403), own ticket created with requester = session user', forged.status === 403 && created.status === 200 && stAfter.found === true && stAfter.requester === 'U-AD238' && stAfter.forgedFound === false, JSON.stringify({ forged: forged.status, created: created.status, stAfter: stAfter }));    // V23: desktop download endpoints were removed with the cancelled desktop app (fix round) — they must 404
    const dlGone = await srvCall('/api/desktop-link', null);
    const dlFileGone = await srvCall('/download/desktop', null);
    check('V23 desktop download endpoints removed (404)', dlGone.status === 404 && dlFileGone.status === 404, JSON.stringify({ link: dlGone.status, file: dlFileGone.status }));
    // V24: web root serves the operator app HTML (app.html next to the exe)
    const rootPage = await srvCall('/', null);
    check('V24 GET / serves the operator web app', rootPage.status === 200, JSON.stringify({ status: rootPage.status }));
    // V25: browser mode — loading the server root auto-connects (serverUrl defaults to origin)
    // Clear any saved server URL first, so the origin default is genuinely exercised.
    await ev(`(function(){ try { localStorage.removeItem('kb-server-url-v3'); } catch(e){} return 'ok'; })()`);
    await win.loadURL(SRV);
    await sleep(3000);
    const webMode = await evj(`(function(){ return JSON.stringify({ mode: store.mode, online: store.online, version: store.version, hasDl: !!document.getElementById('v2DeskDl') }); })()`);
    check('V25 browser mode: served app auto-connects to its own origin (network mode)', webMode.mode === 'network' && webMode.online === true, JSON.stringify(webMode));
  }

  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('V2-DONE passes=' + passes + ' failures=' + failures);
  await app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 && !/Security Warning|Content[- ]Security/.test(msg)) { fs.appendFileSync(LOG, 'CONSOLE-ERROR ' + msg + '\n'); log('CONSOLE-ERROR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(1500);
  // v2.4.3b: 180s -> 720s. The 66-check driver does a save (pure-JS AES
  // ~500ms per 360KB persist) + a server POST (~600ms) + a render per
  // mutation, so it needs ~11 min on this 2-core VM. The run_driver
  // timeout in run-v2.sh is raised to match (780s).
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 720000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
  clearTimeout(watchdog);
  await app.quit();
});

// v2.38-PORTALAD
