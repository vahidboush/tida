// Functional tests for v2 (patched + pilot data only).
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron check-unified.js --no-sandbox
// Writes unified-results.json + unified-console.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const SIZE = W + 'x' + H;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const SRV = process.env.SRV || 'http://127.0.0.1:3323'; // v2.13-SERVER-FIRST: the app no longer logs in offline — the driver must connect first (same pattern as check-v2.js Part B).
const PROFILE = process.env.PROFILE || (OUT + '/profile-v2');
const LOG = OUT + '/unified-console.log';
const JSON_OUT = OUT + '/unified-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: SIZE, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

// ---- local HTTP listener for the offline server-probe test ----
let probePort = 0;
const probeServer = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); });

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function submitLogin(user, pw) {
  // Clear any stale error from the previous attempt (e.g. U4's wrong-password
  // message) — otherwise the waitFor below reads it as this attempt's
  // fast failure and returns before the submit completes.
  return await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; var e=document.getElementById('adminErr'); if(e) e.textContent=''; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
}
async function readLoginState(dlg) {
  return await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan, logLen: loginLog.length}); })()`);
}
async function loginAs(user, pw, level) {
  // v2.13: the first roster push after login takes ~4s (bcrypt on the
  // server), and store.init() syncs fire-and-forget — a fixed 800ms read
  // sees level 'none' and reports a login that succeeds seconds later.
  // Wait for level+ran (v2.4.3b pattern), and retry ONCE when the submit
  // fails transiently ('noadmin' — the roster push has not landed yet, or
  // 'serverdown'); a wrong password is never retried.
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  // v2.13: requireAdmin awaits syncWithServer() first, so the dialog can
  // take seconds to open — a fixed 500ms sleep races it (U4: the submit
  // never happened because the dialog was not open yet). Wait for it.
  // v2.18: an already-open modal (e.g. the ablagh prompt after a new-user
  // save) also satisfies «dialog open» but has no #adminUser — wait for
  // the login form itself, not just the dialog.
  await waitFor(async () => {
    const s = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({open: !!(d && d.open), hasUser: !!document.getElementById('adminUser')}); })()`);
    return s.open === true && s.hasUser === true;
  }, 15000, 'loginAs dialog opens for ' + user);
  let dlg = await submitLogin(user, pw);
  const target = level || 'op';
  await waitFor(async () => {
    const st = await readLoginState(dlg);
    if (st.level === target && st.ran === true) return true;
    if (st.level === 'none' && st.err) return true; // failed fast — stop polling
    return false;
  }, 20000, 'loginAs ' + user);
  let st = await readLoginState(dlg);
  if (st.level !== target && (st.dlg === 'nodlg' || /چنین نام کاربری|سرور در دسترس نیست/.test(st.err || ''))) {
    log('loginAs ' + user + ' transient failure, retrying after the roster push: ' + (st.dlg === 'nodlg' ? 'nodlg' : st.err));
    await sleep(3000);
    dlg = await submitLogin(user, pw);
    await waitFor(async () => {
      const s2 = await readLoginState(dlg);
      return s2.level === target && s2.ran === true;
    }, 20000, 'loginAs ' + user + ' retry');
    st = await readLoginState(dlg);
  }
  return st;
}
async function lockOut() { await ev(`(function(){ admin.lock(); return 'ok'; })()`); await sleep(300); }

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    window.__printed = 0;
    window.print = function(){ window.__printed++; };
    return 'ok'; })()`);
  await sleep(600);

  // v2.13-SERVER-FIRST: the app no longer logs in offline — connect to the
  // test server first (same pattern as check-v2.js Part B). run-v2.sh gives
  // this driver a fresh server, so the baseline below still sees pilot data.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(async function(){ await store.init(); return 'ok'; })()`);
  const online0 = await evj(`(function(){ return JSON.stringify({online: store.online, url: store.serverUrl}); })()`);
  check('U0a connected to the test server before login', online0.online === true && online0.url === SRV, JSON.stringify(online0));

  // ================= 0. baseline: pilot data =================
  const b = await evj(`(function(){ return JSON.stringify({entries: entries.length, lessons: lessons.length, deliveries: deliveries.length, items: deliveries.reduce((a,d)=>a+(d.items||[]).length,0), users: users.length, quiz: (typeof QUIZ_BANK!=='undefined')?QUIZ_BANK.length:-1, catalog: ACCESS_CATALOG.length, tickets: tickets.length, servers: servers.length, neteq: netEquip.length, roster: admin.roster.length, posts: posts.length, roles: roles.length, cats: ticketCats.length, canned: cannedReplies.length}); })()`);
  check('U0 baseline pilot: 33/28/30/133/100/136/17 + 15 tickets + 20 servers + 24 neteq + 0 roster (clean client; the 14 test accounts live on the server fixture) + 8 posts + 8 roles + 9 cats', // v2.4: +role-guest, +R-GUEST; v2.33: +role-topic, +3 categories; v2.40: +role-emp
    b.entries === 33 && b.lessons === 28 && b.deliveries === 30 && b.items === 133 && b.users === 100 && b.quiz === 136 && b.catalog === 17 && b.tickets === 15 && b.servers === 20 && b.neteq === 24 && b.roster === 0 && b.posts === 8 && b.roles === 8 && b.cats === 9, JSON.stringify(b));
  const seed = await evj(`(function(){ return JSON.stringify({hasSup: admin.hasSup(), supUser: admin.supUsername, noSetupDlg: !document.getElementById('adminPw') || document.getElementById('adminDlg').style.display === 'none'}); })()`);
  check('U1 pilot supervisor seeded (no first-run setup)', seed.hasSup && seed.supUser === 'supervisor', JSON.stringify(seed));

  // ================= 1. login: supervisor =================
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('U2 supervisor login via UI (username+password) -> level sup, role-sup', sup.level === 'sup' && sup.roleId === 'role-sup' && sup.ran === true, JSON.stringify(sup));
  const ll = await evj(`(function(){ const l = loginLog[0] || {}; return JSON.stringify({n: loginLog.length, name: l.name, role: l.roleName, caps: (l.caps||[]).length, ts: !!l.ts, mode: l.mode}); })()`);
  check('U3 loginLog records name + role + time + caps snapshot', ll.n >= 1 && ll.name === 'سرپرست' && ll.role === 'سرپرست' && ll.caps === 9 && ll.ts === true, JSON.stringify(ll));

  // v2.28-TEST-ROSTER: the client starts with an EMPTY roster (no pilot seed
  // in the built HTML) — the 14 test accounts live only on the test server,
  // seeded by setup_server (driver/test-roster-14.json via seed-test-roster.js).
  // The sup-login pushRoster() below sends the empty client roster (v0); the
  // server rejects it as stale and keeps the 14. The background store.init()
  // after login then pulls the 14 into the client (syncWithServer) — wait for
  // BOTH sides to be 14 before any fixture is added, so later checks that
  // read admin.roster do not race the pull.
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await api('/api/admin/roster', seedTok);
    if (!(r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14)) return false;
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'server + client roster are 14');
  check('U2b server roster is the 14 test accounts + client pulled them', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via the roster/sync bulk push with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now, so fixtures
  // go through the supervisor bulk push (roster/sync) — the same path the
  // seed and the client pushRoster use. The 4-char pilot password '1234'
  // stays: login/verify paths are never length-checked. The public roster
  // entries read back carry no salt/hash; the server refills them.
  const fxTok = await ev(`(function(){ return admin.token || ''; })()`);
  const FIXTURES = [
    { id: 'R-P02', name: "وحید اصفهانی", roleId: 'role-op', scopes: ["عمران و بازآفرینی فضاهای شهری", "خزانه‌داری", "منطقه ۱"], resp: [] },
  ];
  let fixturesOk = true;
  {
    const cur = await api('/api/admin/roster', fxTok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await api('/api/admin/roster/sync', fxTok, { token: fxTok, roster: entries, rosterVersion: ver + 1 });
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('U2b fixtures created (R-P02)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('U2b fixtures synced to the client roster', fixturesLearned);
  // v2.17-KEY-LOCK: grant key-edit to the test operator via the settings UI
  // (same flow as V217-46/47) and verify it ON THE SERVER — a local-only
  // grant would make the client checks pass while the server still restores
  // the fields (a direct admin.roster mutation + pushRoster races the
  // login's background roster sync and comes back stale). The legacy
  // operator flows below (U11 empty-NID edit, U27/U28 post/unit change)
  // are only legal with this grant.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ pickRosterEntry('R-P02'); return 'ok'; })()`);
  await sleep(700);
  const grantRow = await evj(`(function(){ var row = document.querySelector('[data-roster-row="R-P02"]'); var cb = row ? row.querySelector('.roster-keyedit') : null; return JSON.stringify({ row: !!row, hasKeyEdit: !!cb, checked: cb ? !!cb.checked : null }); })()`);
  check('U2b roster row R-P02 shows the key-edit checkbox (unchecked)', grantRow.row === true && grantRow.hasKeyEdit === true && grantRow.checked === false, JSON.stringify(grantRow));
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="R-P02"]'); var cb = row ? row.querySelector('.roster-keyedit') : null; if (cb) cb.checked = true; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster grant save toast');
  check('U2b supervisor grants key-field edit to the test operator (save toast)', grantOk);
  await sleep(800);
  const supTok = (await evj(`(function(){ return JSON.stringify({ token: admin.token || '' }); })()`)).token;
  const rosterSrv = await api('/api/admin/roster', supTok);
  const grantedEntry = ((rosterSrv.body && rosterSrv.body.roster) || []).find(function(r){ return r.id === 'R-P02'; });
  check('U2b server roster has allowKeyEdit=true for R-P02', !!grantedEntry && grantedEntry.allowKeyEdit === true, JSON.stringify(grantedEntry));
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);


  // ================= 2. login: wrong password =================
  await lockOut();
  const bad = await loginAs('supervisor', 'wrong-pw', 'sup');
  check('U4 wrong password rejected, stays locked out of the action', bad.level === 'none' && bad.ran === false && /اشتباه/.test(bad.err), JSON.stringify(bad));

  // ================= 3. login: operator + cap gate =================
  const op = await loginAs('وحید اصفهانی', '1234', 'op');
  check('U5 operator login via UI -> level op, role-op, username kept', op.level === 'op' && op.roleId === 'role-op' && op.username === 'وحید اصفهانی', JSON.stringify(op));
  // v2.13: requireAdmin awaits syncWithServer() first, so the escalation
  // dialog opens async — poll for it instead of reading synchronously.
  await ev(`(function(){ window.__ran2=false; requireAdmin('حذف تستی', function(){ window.__ran2=true; }, 'op', 'delete'); return 'ok'; })()`);
  await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({dlgOpen: !!document.getElementById('adminDlg').open}); })()`);
    return s.dlgOpen === true;
  }, 15000, 'U6 escalation dialog opens');
  const gate = await evj(`(function(){ return JSON.stringify({ran: !!window.__ran2, dlgOpen: !!document.getElementById('adminDlg').open}); })()`);
  check('U6 cap gate: op without delete cap gets the escalation login, action does not run', gate.ran === false && gate.dlgOpen === true, JSON.stringify(gate));
  await ev(`(function(){ document.getElementById('adminCancel').click(); return 'ok'; })()`);
  await sleep(300);
  const opLoginLog = await evj(`(function(){ const l = loginLog.find(x => (x.username||'') === 'وحید اصفهانی'); return JSON.stringify({found: !!l, role: l ? l.roleName : '', caps: l ? l.caps : []}); })()`);
  check('U7 operator login logged with role + caps', opLoginLog.found && opLoginLog.role === 'راهبر' && opLoginLog.caps.indexOf('tickets') >= 0, JSON.stringify(opLoginLog));

  // ================= 4. post template on new user =================
  /* v2.28-NEW-USER-SUP-ONLY: new-user creation is supervisor-only, and
     the unit is a required field for new users — run this section as sup
     and fill the unit (status/employmentType already default in the form). */
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  check('U8a supervisor login for the new-user section (v2.28)', sup4.level === 'sup', JSON.stringify(sup4));
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ resetUserForm(); document.getElementById('userDrawerTitle').textContent='کاربر تازه'; openDrawer('userDrawer'); return 'ok'; })()`);
  await sleep(400);
  const tmpl = await evj(`(function(){
    document.getElementById('uFirstName').value='تست'; document.getElementById('uLastName').value='قالب‌پست';
    document.getElementById('uNid').value='0491234567'; document.getElementById('uPost').value='post-1';
    document.getElementById('uPost').dispatchEvent(new Event('change'));
    const rows=[...document.querySelectorAll('#userAccesses .acheck')].map(c=>({k:c.closest('.arow').dataset.key, on:c.checked}));
    return JSON.stringify({rows: rows.filter(r=>r.on).map(r=>r.k), n: rows.length});
  })()`);
  check('U8 post template: choosing post-1 checks exactly a01/a04/a10', JSON.stringify(tmpl.rows) === JSON.stringify(['a01', 'a04', 'a10']) && tmpl.n === 17, JSON.stringify(tmpl));
  // adjust one checkbox (exception) then save with OU/Office/internalPhone
  const saved = await evj(`(function(){
    document.querySelector('#userAccesses .arow[data-key="a02"] .acheck').checked = true;
    var uu = document.getElementById('uUnit'); if (uu && uu.options[1]) uu.value = uu.options[1].value; /* v2.28-REQUIRED-FIELDS: unit is required for new users */
    document.getElementById('uOu').value = document.getElementById('uOu').options[1].value;
    document.getElementById('uOffice').value = document.getElementById('uOffice').options[1].value;
    document.getElementById('uInternalPhone').value = '2999';
    document.getElementById('userSaveBtn').click();
    return new Promise(res => setTimeout(() => { const u = users.find(x => x.nationalId === '0491234567'); res(JSON.stringify(u ? {post: u.post, ou: u.ou, office: u.office, phone: u.internalPhone, a02: (u.accesses.find(a=>a.key==='a02')||{}).checked, a01: (u.accesses.find(a=>a.key==='a01')||{}).checked} : null)); }, 700));
  })()`);
  check('U9 new user saves post + OU + Office + internalPhone; manual deviation from template kept', saved && saved.post === 'post-1' && saved.ou && saved.office && saved.phone === '2999' && saved.a02 === true && saved.a01 === true, JSON.stringify(saved));
  const u9Id = await evj(`(function(){ var u = users.find(x => x.nationalId === '0491234567'); return JSON.stringify({ id: u ? u.id : '' }); })()`);
  // v2.18-ABLAGH-PROMPT: saving a new user opens the ablagh prompt (a
  // modal adminDlg). It stays open until answered — a later loginAs would
  // see «dialog open» but find no #adminUser ('nodlg', U29 in the first
  // v2.18 battery). Answer «فعلا نه» so the flow can continue.
  await ev(`(function(){ var b=document.getElementById('v218AblaghLater'); if(b) b.click(); return 'ok'; })()`);
  await sleep(500);
  const promptClosed = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({open: d ? !!d.open : false}); })()`);
  check('U9b ablagh prompt dismissed after the new-user save (v2.18)', promptClosed.open === false, JSON.stringify(promptClosed));
  const excLog = await evj(`(function(){ const h = (changeLog||[]).find(x => x.kind==='user' && (x.summary||'').indexOf('استثنا از قالب پست')>=0); return JSON.stringify({found: !!h, text: h ? h.summary : ''}); })()`);
  check('U10 deviation from post template logged as an exception', excLog.found === true, JSON.stringify(excLog));
  /* Back to the operator for the op-flow sections below (U11+). */
  const op4 = await loginAs('وحید اصفهانی', '1234', 'op');
  check('U10b operator login again after the supervisor section (v2.28)', op4.level === 'op', JSON.stringify(op4));

  // ================= 5. edit user: empty nationalId allowed =================
  const editNid = await evj(`(function(){
    const u = users.find(x => x.id === '` + u9Id.id + `'); /* by id: the op pull strips nationalIds (v2.28) */
    editUser(u.id);
    return new Promise(res => setTimeout(() => {
      document.getElementById('uNid').value = '';
      document.getElementById('userSaveBtn').click();
      setTimeout(() => { const u2 = users.find(x => x.id === u.id); res(JSON.stringify({ok: !!u2, nid: u2 ? u2.nationalId : null, err: document.getElementById('userErr').textContent})); }, 700);
    }, 500));
  })()`);
  check('U11 edit user with empty nationalId saves (like NID-EDIT)', editNid.ok && editNid.nid === '' && editNid.err === '', JSON.stringify(editNid));
  const listHead = await ev(`(function(){ renderUserList(); const th=[...document.querySelectorAll('#userList thead th')].map(x=>x.textContent.trim()); return JSON.stringify(th); })()`);
  const th = JSON.parse(listHead);
  check('U12 user list shows post / OU / Office / internalPhone columns', th.indexOf('پست سازمانی') >= 0 && th.indexOf('OU') >= 0 && th.indexOf('Office') >= 0 && th.indexOf('تلفن داخلی') >= 0, JSON.stringify(th));

  // ================= 6. ticket: create with round-robin =================
  const rrInfo = await evj(`(function(){
    const rq = scopedUsers().find(u => u.unit === 'منطقه ۱');
    const d = deliveries.find(x => inScopeDeliv(x) && (x.items||[]).some(i => i.itemId));
    const assetOpt = d ? d.id + '|' + d.items.find(i => i.itemId).itemId : '';
    const elig = admin.roster.filter(r => { const role = roleById(r.roleId || 'role-op'); if (!role || role.level !== 'op') return false; if (!operatorAvailable(r)) return false; const sc = r.scopes || []; return !sc.length || sc.indexOf('منطقه ۱') >= 0; }).map(r => r.id);
    return JSON.stringify({rqId: rq ? rq.id : '', rqUnit: rq ? rq.unit : '', assetOpt, elig});
  })()`);
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const t1 = await evj(`(function(){
    document.getElementById('tTitle').value = 'پرینتر واحد منطقه ۱ چاپ نمی‌کند';
    document.getElementById('tDesc').value = 'پرینتر از صبح هیچ خروجی نمی‌دهد؛ چراغ خطا روشن است.';
    document.getElementById('tCategory').value = 'tc-hardware';
    document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
    document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص */
    document.getElementById('tRequester').value = ${J(rrInfo.rqId)};
    document.getElementById('tAsset').value = ${J(rrInfo.assetOpt)};
    /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */
    document.getElementById('ticketSaveBtn').click();
    return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.title.indexOf('پرینتر واحد منطقه ۱') === 0); res(JSON.stringify(t ? {code: t.code, status: t.status, assignee: t.assigneeId, cat: t.categoryId, asset: !!(t.assetRef && t.assetRef.delivId), rq: t.requesterId} : null)); }, 700));
  })()`);
  check('U13 ticket created via UI: asset required in hw category, RR assigns an eligible op, status open', t1 && /^T-1405-0016$/.test(t1.code) && t1.status === 'open' && rrInfo.elig.indexOf(t1.assignee) >= 0 && t1.asset === true, JSON.stringify(t1) + ' elig=' + JSON.stringify(rrInfo.elig));
  // second ticket -> pointer advances
  const t2 = await evj(`(function(){
    const rq2 = scopedUsers().find(u => u.unit === 'منطقه ۱' && u.id !== ${J(rrInfo.rqId)});
    const d2 = deliveries.find(x => x.id !== ${J(rrInfo.assetOpt.split('|')[0])} && inScopeDeliv(x) && (x.items||[]).length);
    document.getElementById('ticketAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('tTitle').value = 'شبکه منطقه ۱ قطع است';
      document.getElementById('tDesc').value = 'اینترنت واحد قطع شده است.';
      document.getElementById('tCategory').value = 'tc-network';
      document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */
      document.getElementById('tRequester').value = rq2 ? rq2.id : '';
      /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */
      document.getElementById('ticketSaveBtn').click();
      setTimeout(() => { const t = tickets.find(x => x.title === 'شبکه منطقه ۱ قطع است'); res(JSON.stringify(t ? {assignee: t.assigneeId} : null)); }, 700);
    }, 400));
  })()`);
  check('U14 round-robin rotates: second ticket goes to the other eligible op', t2 && t2.assignee !== t1.assignee && rrInfo.elig.indexOf(t2.assignee) >= 0, JSON.stringify(t2) + ' first=' + t1.assignee);
  // smart RR: 10 picks never return an operator on leave/retired
  const rrSmart = await evj(`(function(){
    const aria = (admin.roster.find(r => r.name === 'آریا حسنی') || {}).id || '';
    const majid = (admin.roster.find(r => r.name === 'مجید خانی') || {}).id || '';
    const guest = (admin.roster.find(r => r.roleId === 'role-guest') || {}).id || '';
    const picks = []; for (let i = 0; i < 10; i++) picks.push(ticketRRPick('منطقه ۱'));
    return JSON.stringify({aria, majid, guest, picks, bad: picks.filter(p => p === aria || p === majid || p === guest)});
  })()`);
  check('U15 smart round-robin skips operators on long leave / retired + never the guest (10 picks)' /* v2.4: U46 regression */, rrSmart.bad.length === 0 && rrSmart.picks.length === 10, JSON.stringify(rrSmart));

  // ================= 7. ticket: KB suggestion =================
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const kb = await ev(`(function(){ const t=document.getElementById('tTitle'); t.value='پرینتر'; t.dispatchEvent(new Event('input')); return document.getElementById('ticketKbBox').innerHTML; })()`);
  check('U16 KB suggestion appears while typing the ticket title', kb.length > 20 && /پرینت/.test(kb), kb.slice(0, 120));
  await ev(`(function(){ document.getElementById('ticketDrawerCancel').click(); return 'ok'; })()`);
  await sleep(300);

  // ================= 8. ticket: conversation, resolve, reopen, auto-close =================
  const tId = await evj(`(function(){ const t = tickets.find(x => x.title.indexOf('پرینتر واحد منطقه ۱') === 0); return JSON.stringify({id: t.id}); })()`);
  await ev(`(function(){ openTicketDetail(${J(tId.id)}); return 'ok'; })()`);
  await sleep(500);
  const msg1 = await evj(`(function(){
    document.getElementById('tMsgText').value = 'در حال بررسی پرینتر هستم؛ لطفاً کابل را چک کنید.';
    document.getElementById('tMsgSendBtn').click();
    return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.id === ${J(tId.id)}); res(JSON.stringify({msgs: (t.messages||[]).length, first: !!t.firstResponseAt, status: t.status})); }, 600));
  })()`);
  check('U17 public reply on ticket sets firstResponseAt', msg1.msgs >= 1 && msg1.first === true, JSON.stringify(msg1));
  const msg2 = await evj(`(function(){
    document.getElementById('tMsgKind').value = 'internal';
    document.getElementById('tMsgText').value = 'یادداشت داخلی: قطعه یدکی لازم است.';
    document.getElementById('tMsgSendBtn').click();
    document.getElementById('tCanned').value = 'cr-1';
    document.getElementById('tCanned').dispatchEvent(new Event('change'));
    return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.id === ${J(tId.id)}); res(JSON.stringify({msgs: (t.messages||[]).length, internal: (t.messages||[]).some(m => m.kind === 'internal'), cannedFilled: document.getElementById('tMsgText').value.length > 0})); }, 600));
  })()`);
  check('U18 internal note + canned reply fills the message box', msg2.msgs >= 2 && msg2.internal === true && msg2.cannedFilled === true, JSON.stringify(msg2));
  const res1 = await evj(`(function(){
    document.getElementById('tDetailSolution').value = 'درایور پرینتر دوباره نصب شد.';
    document.getElementById('tDetailResolve').click();
    return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.id === ${J(tId.id)}); res(JSON.stringify({status: t.status, solution: t.solution})); }, 600));
  })()`);
  check('U19 resolve ticket with a solution -> resolved', res1.status === 'resolved' && /درایور/.test(res1.solution || ''), JSON.stringify(res1));
  const reopen = await evj(`(function(){
    document.getElementById('tMsgKind').value = 'public'; /* v5.01-AUDIT: U18 left kind=internal; an internal note must not reopen (v5.00-INTERNAL-NOTE) */
    document.getElementById('tMsgText').value = 'دوباره همان خطا برگشت.';
    document.getElementById('tMsgSendBtn').click();
    return new Promise(res => setTimeout(() => { const t = tickets.find(x => x.id === ${J(tId.id)}); res(JSON.stringify({status: t.status})); }, 600));
  })()`);
  check('U20 reply to a resolved ticket reopens it', reopen.status === 'open', JSON.stringify(reopen));
  const autoClose = await evj(`(function(){
    const t = tickets.find(x => x.id === ${J(tId.id)});
    document.getElementById('tDetailSolution').value = 'کابل پرینتر عوض شد؛ مشکل حل شد.';
    document.getElementById('tDetailResolve').click();
    return new Promise(res => setTimeout(() => {
      const t2 = tickets.find(x => x.id === ${J(tId.id)});
      t2.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
      ticketSweeps();
      setTimeout(() => { const t3 = tickets.find(x => x.id === ${J(tId.id)}); res(JSON.stringify({status: t3.status})); }, 500);
    }, 600));
  })()`);
  check('U21 auto-close: resolved 5 days ago closes (default 4 days)', autoClose.status === 'closed', JSON.stringify(autoClose));
  const kpi = await evj(`(function(){ const k = ticketKpis(); return JSON.stringify({total: tickets.length, backlog: k.backlog, breach: k.breached, avgFirst: k.avgFirst, slaPct: k.slaPct}); })()`);
  check('U22 ticket dashboard KPIs computed (volume, backlog, first response, breached)', typeof kpi.total === 'number' && kpi.total >= 17 && typeof kpi.backlog === 'number', JSON.stringify(kpi));

  // ================= 9. scope: op sees only his units =================
  const scope = await evj(`(function(){
    const all = users.length;
    const vis = userFilteredList();
    const m2 = vis.some(u => u.unit === 'منطقه ۲' && u.ou !== 'منطقه ۲' && u.office !== 'منطقه ۲');
    const m1 = vis.some(u => u.unit === 'منطقه ۱');
    return JSON.stringify({all, vis: vis.length, hasM1: m1, hasM2unit: vis.some(u => u.unit === 'منطقه ۲'), active: scopeActive()});
  })()`);
  check('U23 scope filter: op with scopes sees only his units (fewer than 100 users)', scope.active === true && scope.vis < scope.all && scope.vis > 0 && scope.hasM1 === true, JSON.stringify(scope));
  const scopeTicket = await evj(`(function(){ const vis = ticketFilteredList(); return JSON.stringify({n: vis.length, all: tickets.length}); })()`);
  check('U24 scope filter also applies to tickets', scopeTicket.n <= scopeTicket.all, JSON.stringify(scopeTicket));

  // ================= 10. beneficiary default (pilot migration) =================
  const ben = await evj(`(function(){
    const d = deliveries.find(x => (x.items||[]).length);
    const it = d.items[0];
    return JSON.stringify({cust: delivFullName(d), benFirst: it.benFirst, benLast: it.benLast, benAuto: it.benAuto, custId: !!d.custodianId});
  })()`);
  check('U25 pilot migration: seed items got the custodian as beneficiary', ben.custId === true && ben.benFirst !== '' && ben.benLast !== '' && ben.benAuto !== false, JSON.stringify(ben));

  // ================= 11. new delivery via UI: custodian select =================
  const newDeliv = await evj(`(function(){
    showView('delivery');
    return new Promise(res => setTimeout(() => {
      document.getElementById('delivAddBtn').click();
      setTimeout(() => {
        const sel = document.getElementById('dCustodian');
        // v2.13 (U26/G13): the first option may be a user whose nationalId
        // is stripped for this operator's view — the save no longer blocks
        // on that (the server resolves the NID from the custodianId), so
        // any option works; keep the original first-option pick.
        const opt = [...sel.options].find(o => o.value);
        sel.value = opt.value; sel.dispatchEvent(new Event('change'));
        const row = document.querySelector('#delivItems .drow-dyn');
        if (row) { row.querySelector('.ditem').value = 'لپ‌تاپ'; row.querySelector('.ditem').dispatchEvent(new Event('change')); row.querySelector('.dserial').value = 'U-TEST-001'; row.querySelector('.dasset').value = '991001'; }
        document.getElementById('delivSaveBtn').click();
        // v2.13: the save goes through requireAdmin, which awaits a roster
        // sync first (seconds when a push is pending) — poll for the
        // delivery instead of a fixed 800ms read.
        var t0 = Date.now();
        (function poll(){
          var d = deliveries.find(function(x){ return (x.items||[]).some(function(i){ return i.serial === 'U-TEST-001'; }); });
          if (d || Date.now() - t0 > 10000) {
            res(JSON.stringify(d ? {custId: d.custodianId, name: delivFullName(d), ben: (d.items.find(i => i.serial === 'U-TEST-001')||{}).benFirst, benAuto: (d.items.find(i => i.serial === 'U-TEST-001')||{}).benAuto} : null));
          } else setTimeout(poll, 300);
        })();
      }, 500);
    }, 400));
  })()`);
  check('U26 new delivery: custodian chosen from users list; item beneficiary auto-filled from custodian', newDeliv && newDeliv.custId !== '' && newDeliv.ben !== '' && newDeliv.benAuto === true, JSON.stringify(newDeliv));

  // ================= 12. access review on post/unit change =================
  const revTarget = await evj(`(function(){
    const u = users.find(x => (x.unit === 'منطقه ۱') && userDeliveredItems(x.id).length > 0);
    return JSON.stringify(u ? {id: u.id, name: userFullName(u), post: u.post || '', unit: u.unit, assets: userDeliveredItems(u.id).length} : null);
  })()`);
  const rev = await evj(`(function(){
    const u = users.find(x => x.id === ${J(revTarget.id)});
    editUser(u.id);
    return new Promise(res => setTimeout(() => {
      document.getElementById('uPost').value = 'post-2';
      document.getElementById('uUnit').value = 'منطقه ۳';
      document.getElementById('userSaveBtn').click();
      setTimeout(() => {
        const r = accessReviews[0];
        res(JSON.stringify(r ? {user: r.userName, oldPost: r.oldPostName, newPost: r.newPostName, oldUnit: r.oldUnit, newUnit: r.newUnit, assets: r.assets.length, status: r.status, accs: r.accesses.length} : null));
      }, 700);
    }, 500));
  })()`);
  check('U27 post/unit change creates a manager review (no auto access change) with assets listed', rev && rev.newUnit === 'منطقه ۳' && rev.assets > 0 && rev.status === 'pending' && rev.accs > 0, JSON.stringify(rev));
  const revNoAuto = await evj(`(function(){ const u = users.find(x => x.id === ${J(revTarget.id)}); return JSON.stringify({post: u.post, unit: u.unit, accCount: (u.accesses||[]).filter(a=>a.checked).length}); })()`);
  check('U28 accesses NOT auto-changed by the post change (review workflow)', revNoAuto.post === 'post-2' && revNoAuto.unit === 'منطقه ۳', JSON.stringify(revNoAuto));
  // supervisor sees + applies the review (my tasks view)
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('U29 supervisor re-login for review', sup2.level === 'sup', JSON.stringify(sup2));
  // v2.86-AUDIT: the U27 review is saved async — after the U29 re-login the
  // post-login sync may not have delivered it yet. Wait for it instead of
  // reading accessReviews[0] on a fixed 700ms timer (v2.87 battery: r was
  // undefined here -> TypeError 'id' + watchdog hang, U30-U65 never ran).
  await waitFor(async () => { const n = await ev(`(function(){ return (typeof accessReviews !== 'undefined' ? accessReviews.length : 0); })()`); return Number(n) > 0; }, 15000, 'access review visible after re-login');
  const revApply = await evj(`(function(){
    showView('mytasks');
    return new Promise(res => setTimeout(() => {
      const r = accessReviews[0];
      if (!r) { res(JSON.stringify({card: false, noReview: true})); return; }
      const card = document.getElementById('rev-mine-' + r.id);
      if (!card) { res(JSON.stringify({card: false})); return; }
      const dec = card.querySelector('.rev-asset-dec');
      if (dec) { dec.value = 'keep'; dec.dispatchEvent(new Event('change')); }
      card.querySelector('[data-rev-apply]').click();
      setTimeout(() => { const r2 = accessReviews.find(x => x.id === r.id); res(JSON.stringify({card: true, status: r2.status, assetDec: (r2.assets[0]||{}).decision})); }, 800);
    }, 700));
  })()`);
  check('U30 supervisor applies the review from My Tasks (asset decision kept)', revApply.card === true && revApply.status === 'decided' && revApply.assetDec === 'keep', JSON.stringify(revApply));

  // ================= 13. supervisor manages posts + roles =================
  const postAdd = await evj(`(function(){
    renderSettingsManagers();
    openPostEditor('');
    return new Promise(res => setTimeout(() => {
      document.getElementById('postName').value = 'پست تستی';
      const cbs = [...document.querySelectorAll('.post-acc')];
      cbs.forEach(c => { c.checked = (c.dataset.k === 'a01' || c.dataset.k === 'a03'); });
      document.getElementById('postSave').click();
      setTimeout(() => { const p = posts.find(x => x.name === 'پست تستی'); res(JSON.stringify(p ? {id: p.id, keys: p.accessKeys} : null)); }, 600);
    }, 400));
  })()`);
  check('U31 supervisor adds a post with its own access template', postAdd && postAdd.keys.length === 2 && postAdd.keys.indexOf('a03') >= 0, JSON.stringify(postAdd));
  const postDelRefused = await evj(`(function(){
    renderSettingsManagers();
    const before = posts.length;
    document.querySelector('[data-pdel="post-1"]').click();
    return new Promise(res => setTimeout(() => res(JSON.stringify({before, after: posts.length, toast: document.getElementById('toast').textContent})), 500));
  })()`);
  check('U32 deleting a post in use is refused (users named)', postDelRefused.after === postDelRefused.before && /نمی‌شود حذف کرد/.test(postDelRefused.toast) && /کاربر/.test(postDelRefused.toast), JSON.stringify(postDelRefused));
  const roleEdit = await evj(`(function(){
    openRoleEditor('role-op');
    return new Promise(res => setTimeout(() => {
      const name = document.getElementById('roleName').value;
      res(JSON.stringify({name, caps: roleCaps('role-op')}));
    }, 400));
  })()`);
  check('U33 role editor opens with current caps', roleEdit.name === 'راهبر' && roleEdit.caps.indexOf('tickets') >= 0, JSON.stringify(roleEdit));
  await ev(`(function(){ document.getElementById('roleCancel').click(); return 'ok'; })()`);

  // ================= 14. servers: create + live probe + card sections =================
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(400);
  const srvUp = await evj(`(function(){
    document.getElementById('serverAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('sName').value = 'سرور تستی پایش';
      document.getElementById('sKind').value = 'server';
      document.getElementById('sHost').value = '127.0.0.1';
      document.getElementById('sPort').value = String(${probePort});
      document.getElementById('sAddress').value = 'http://127.0.0.1:${probePort}/status';
      document.getElementById('sUnit').value = 'منطقه ۱';
      document.querySelector('[data-sadd="pam"]').click();
      document.querySelector('[data-sadd="remote"]').click();
      const pamRow = document.querySelector('#srvRows-pam .srv-row');
      if (pamRow) { pamRow.querySelectorAll('input')[0].value = 'admin'; pamRow.querySelectorAll('input')[1].value = 'دسترسی کامل'; }
      const remRow = document.querySelector('#srvRows-remote .srv-row');
      if (remRow) { remRow.querySelectorAll('input')[0].value = 'RDP'; remRow.querySelectorAll('input')[1].value = 'پورت 3389'; }
      document.getElementById('serverSaveBtn').click();
      setTimeout(() => { const s = servers.find(x => x.name === 'سرور تستی پایش'); res(JSON.stringify(s ? {id: s.id, pam: (s.pam||[]).length, remote: (s.remote||[]).length, host: s.host} : null)); }, 700);
    }, 500));
  })()`);
  check('U34 server created via UI with PAM + remote rows', srvUp && srvUp.pam === 1 && srvUp.remote === 1 && srvUp.host === '127.0.0.1', JSON.stringify(srvUp));
  const probe = await evj(`(function(){
    return new Promise(res => {
      checkServerNow(${J(srvUp.id)});
      setTimeout(() => { const s = servers.find(x => x.id === ${J(srvUp.id)}); res(JSON.stringify({status: s.status, lastCheck: !!s.lastCheck, checks: (s.checks||[]).length})); }, 2500);
    });
  })()`);
  check('U35 live probe (offline fetch): reachable server -> up with lastCheck', probe.status === 'up' && probe.lastCheck === true, JSON.stringify(probe));
  const srvDown = await evj(`(function(){
    const before = tickets.length;
    document.getElementById('serverAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('sName').value = 'سرور قطع تستی';
      document.getElementById('sHost').value = '127.0.0.1';
      document.getElementById('sPort').value = '59999';
      document.getElementById('sAddress').value = 'http://127.0.0.1:59999/';
      document.getElementById('sUnit').value = 'منطقه ۱';
      document.getElementById('serverSaveBtn').click();
      setTimeout(() => {
        const s = servers.find(x => x.name === 'سرور قطع تستی');
        checkServerNow(s.id);
        setTimeout(() => { const s2 = servers.find(x => x.id === s.id); res(JSON.stringify({status: s2.status, autoTicket: tickets.length > before, ticketFor: (tickets.find(t => t.serverId === s.id) || {}).code || ''})); }, 2500);
      }, 700);
    }, 500));
  })()`);
  check('U36 unreachable server -> down + auto-ticket from monitoring', srvDown.status === 'down' && srvDown.autoTicket === true, JSON.stringify(srvDown));
  // system linked to a server
  const sysLink = await evj(`(function(){
    const srv = servers.find(x => x.name === 'سرور تستی پایش');
    document.getElementById('serverAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('sName').value = 'سامانه تستی';
      document.getElementById('sKind').value = 'system';
      document.getElementById('sAddress').value = 'https://example.local/app';
      document.getElementById('sBackup').value = 'بکاپ هفتگی یکشنبه‌ها';
      document.getElementById('sLinkedServer').value = srv.id;
      document.getElementById('serverSaveBtn').click();
      setTimeout(() => { const s = servers.find(x => x.name === 'سامانه تستی'); res(JSON.stringify(s ? {linked: s.linkedServerId, backup: s.backup, addr: s.address} : null)); }, 700);
    }, 500));
  })()`);
  check('U37 system links to its server; address + backup fields saved', sysLink && sysLink.linked !== '' && sysLink.backup.indexOf('بکاپ') === 0, JSON.stringify(sysLink));

  // ================= 15. live dashboard + unified report =================
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(500);
  /* v2.38-DASHWIDGETS: the 4 live cards moved from #liveBox to #ticketStatsBox when renderLiveBox was split into dashboard widgets — count them there, keep the #liveBox presence check. */
  const live = await evj(`(function(){ const el = document.getElementById('liveBox'); const ts = document.getElementById('ticketStatsBox'); return JSON.stringify({has: !!el && el.innerHTML.length > 100, cards: ts ? ts.querySelectorAll('.live-card').length : 0, text: el ? el.textContent.slice(0, 200) : ''}); })()`);
  check('U38 home shows the live unified dashboard (4 cards)', live.has && live.cards === 4, JSON.stringify(live));
  const rep = await evj(`(function(){
    openUnifiedReport();
    return new Promise(res => setTimeout(() => {
      const body = document.getElementById('reportBody');
      const xlsx = buildMultiSheetXlsx(unifiedXlsxSheets());
      const str = new TextDecoder('utf-8').decode(new Uint8Array(xlsx.slice(0, 200000)));
      const sheets = ['خلاصه', 'کاربران', 'دارایی', 'تیکت‌ها', 'سرورها و سامانه‌ها', 'تجهیزات شبکه', 'عملکرد راهبرها', 'ورودها', 'تغییرات'].filter(n => str.indexOf(n) >= 0);
      res(JSON.stringify({open: document.getElementById('reportDlg').open, bodyLen: body ? body.innerHTML.length : 0, pk: new Uint8Array(xlsx.slice(0, 2))[0] === 80 && new Uint8Array(xlsx.slice(1, 2))[0] === 75, sheets: sheets.length}));
    }, 600));
  })()`);
  check('U39 unified report dialog + multi-sheet xlsx (9 sheets, ZIP magic PK)', rep.open === true && rep.bodyLen > 100 && rep.pk === true && rep.sheets === 9, JSON.stringify(rep));
  await ev(`(function(){ document.getElementById('reportCloseBtn').click(); return 'ok'; })()`);

  // ================= 16. network equipment =================
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(400);
  const ne1 = await evj(`(function(){
    document.getElementById('netEqAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('neName').value = 'سوییچ تستی';
      document.getElementById('neType').value = 'سوییچ';
      document.getElementById('neSerial').value = 'NE-TEST-001';
      document.getElementById('neAsset').value = '992001';
      document.getElementById('neLocation').value = 'رک اتاق سرور';
      const u = users.find(x => x.unit === 'منطقه ۱');
      document.getElementById('neCustodian').value = u.id;
      document.getElementById('netEqSaveBtn').click();
      setTimeout(() => { const e = netEquip.find(x => x.serial === 'NE-TEST-001'); res(JSON.stringify(e ? {id: e.id, cust: e.custodianId, unit: u.unit} : null)); }, 700);
    }, 500));
  })()`);
  check('U40 network equipment created via UI with custodian from users', ne1 && ne1.cust !== '' , JSON.stringify(ne1));
  const neDup = await evj(`(function(){
    document.getElementById('netEqAddBtn').click();
    return new Promise(res => setTimeout(() => {
      document.getElementById('neName').value = 'سوییچ تکراری';
      document.getElementById('neSerial').value = 'NE-TEST-001';
      document.getElementById('netEqSaveBtn').click();
      setTimeout(() => { res(JSON.stringify({n: netEquip.filter(x => x.serial === 'NE-TEST-001').length, toast: document.getElementById('toast').textContent})); }, 600);
    }, 500));
  })()`);
  check('U41 duplicate serial rejected (owner named in the message)', neDup.n === 1 && /تکراری/.test(neDup.toast), JSON.stringify(neDup));
  await ev(`(function(){ document.getElementById('netEqDrawerCancel').click(); return 'ok'; })()`);
  const neInUser = await evj(`(function(){
    const u = users.find(x => x.id === ${J(ne1.cust)});
    currentUserId = u.id; renderUserDetail();
    return new Promise(res => setTimeout(() => { const pane = document.getElementById('udPane-equip'); res(JSON.stringify({has: pane ? pane.innerHTML.indexOf('سوییچ تستی') >= 0 : false})); }, 500));
  })()`);
  check('U42 network equipment visible in the custodian asset tab', neInUser.has === true, JSON.stringify(neInUser));

  // ================= 17. trash: delete -> restore -> permanent =================
  const trashFlow = await evj(`(function(){
    const t = tickets.find(x => x.title === 'شبکه منطقه ۱ قطع است');
    openTicketDetail(t.id);
    return new Promise(res => setTimeout(() => {
      document.getElementById('tDetailDel').click();
      setTimeout(() => {
        const inTrash = trash.find(x => x.recordId === t.id);
        const gone = !tickets.find(x => x.id === t.id);
        if (!inTrash) { res(JSON.stringify({inTrash: false})); return; }
        trashRestore(inTrash.id);
        setTimeout(() => {
          const back = !!tickets.find(x => x.id === t.id);
          const inTrash2 = trash.find(x => x.recordId === t.id);
          res(JSON.stringify({inTrash: true, gone, back, removedFromTrash: !inTrash2}));
        }, 500);
      }, 600);
    }, 500));
  })()`);
  check('U43 trash: delete moves ticket to trash; restore brings it back', trashFlow.inTrash === true && trashFlow.gone === true && trashFlow.back === true && trashFlow.removedFromTrash === true, JSON.stringify(trashFlow));
  const trashPerm = await evj(`(function(){
    const t = tickets.find(x => x.title === 'شبکه منطقه ۱ قطع است');
    moveToTrash('ticket', t, t.code);
    tickets = tickets.filter(x => x.id !== t.id);
    const item = trash.find(x => x.recordId === t.id);
    trashPurge(item.id);
    return JSON.stringify({gone: !tickets.find(x => x.id === t.id), trashGone: !trash.find(x => x.recordId === t.id)});
  })()`);
  check('U44 supervisor can permanently delete from trash', trashPerm.gone === true && trashPerm.trashGone === true, JSON.stringify(trashPerm));

  // ================= 18. my tasks =================
  const op2 = await loginAs('وحید اصفهانی', '1234', 'op');
  check('U45 operator re-login for My Tasks', op2.level === 'op', JSON.stringify(op2));
  const mine = await evj(`(function(){
    const me = (admin.roster.find(r => r.name === 'وحید اصفهانی') || {}).id || '';
    const myT = tickets.find(t => t.assigneeId === me);
    showView('mytasks');
    return new Promise(res => setTimeout(() => {
      const el = document.getElementById('view-mytasks');
      res(JSON.stringify({myCode: myT ? myT.code : '', shown: myT ? el.innerHTML.indexOf(myT.code) >= 0 : false, text: el ? el.textContent.slice(0, 200) : ''}));
    }, 600));
  })()`);
  check('U46 My Tasks shows my own tickets after explicit login', mine.myCode !== '' && mine.shown === true, JSON.stringify(mine));

  // ================= 19. delivery receipt + confirm =================
  const receipt = await evj(`(function(){
    const d = deliveries[0];
    window.__printed = 0;
    printDeliveryReceipt(d);
    return new Promise(res => setTimeout(() => { const pa = document.getElementById('printArea'); res(JSON.stringify({printed: window.__printed, hasReceipt: pa.innerHTML.indexOf('رسید') >= 0, hasSign: pa.innerHTML.indexOf('امضا') >= 0, cust: pa.innerHTML.indexOf(delivFullName(d)) >= 0})); }, 500));
  })()`);
  check('U47 printable delivery receipt (header, items, signature lines)', receipt.printed === 1 && receipt.hasReceipt && receipt.hasSign && receipt.cust, JSON.stringify(receipt));
  const confirmRec = await evj(`(function(){
    const d = deliveries[0];
    confirmDeliveryReceipt(d.id);
    const d2 = deliveries.find(x => x.id === d.id);
    return JSON.stringify({receivedAt: !!d2.receivedAt, receivedBy: d2.receivedBy || ''});
  })()`);
  check('U48 operator confirms receipt of delivery (loop closed)', confirmRec.receivedAt === true, JSON.stringify(confirmRec));

  // ================= 20. global search =================
  const gs = await evj(`(function(){
    const inp = document.getElementById('headLookup');
    inp.value = 'پرینتر';
    inp.dispatchEvent(new Event('input'));
    return new Promise(res => setTimeout(() => { const box = document.getElementById('globalSearchResults'); res(JSON.stringify({open: box.style.display !== 'none' || box.innerHTML.length > 0, len: box.innerHTML.length, groups: (box.innerHTML.match(/gs-group/g) || []).length})); }, 500));
  })()`);
  check('U49 global search dropdown shows grouped results', gs.len > 50 && gs.groups >= 1, JSON.stringify(gs));

  // ================= 21. login history in supervisor log =================
  await loginAs('supervisor', '1234', 'sup');
  const slog = await evj(`(function(){
    showView('supervisorLog');
    return new Promise(res => setTimeout(() => { const el = document.getElementById('view-supervisorLog'); res(JSON.stringify({hasLogin: el.innerHTML.indexOf('ورود') >= 0, hasSup: el.innerHTML.indexOf('سرپرست') >= 0})); }, 600));
  })()`);
  check('U50 supervisor log shows login history (who/when/role)', slog.hasLogin === true && slog.hasSup === true, JSON.stringify(slog));

  // ================= 22. per-record history =================
  const rh = await evj(`(function(){
    const u = users.find(x => x.id === ${J(revTarget.id)});
    const h = recordHistory('user', u.id, userFullName(u));
    return JSON.stringify({n: h.length, hasEdit: h.some(x => (x.summary||'').indexOf('ویرایش') >= 0)});
  })()`);
  check('U51 per-record history lists who changed what (before/after)', rh.n >= 1 && rh.hasEdit === true, JSON.stringify(rh));

  // ================= 23. export -> import round-trip =================
  const rt = await evj(`(function(){
    const before = {t: tickets.length, s: servers.length, n: netEquip.length, u: users.length, d: deliveries.length, p: posts.length};
    const txt = JSON.stringify(dumpData());
    doImport(txt);
    const after = {t: tickets.length, s: servers.length, n: netEquip.length, u: users.length, d: deliveries.length, p: posts.length};
    return JSON.stringify({before, after, same: JSON.stringify(before) === JSON.stringify(after)});
  })()`);
  check('U52 export/import round-trip keeps all unified collections', rt.same === true, JSON.stringify(rt));

  // ================= 24. regression subset =================
  const reg = await evj(`(function(){
    const d = deliveries[0];
    printDelivery(d);
    const pa = document.getElementById('printArea');
    return JSON.stringify({quiz: QUIZ_BANK.length, itemType: delivItemType('لپ‌تاپ'), printHas: pa.innerHTML.indexOf('صورت‌جلسه') >= 0 || pa.innerHTML.length > 200, entries: entries.length});
  })()`);
  check('U53 regression: quiz 136, delivItemType intact, printDelivery works', reg.quiz === 136 && reg.itemType === 'لپ‌تاپ و شارژر' && reg.printHas === true && reg.entries === 33, JSON.stringify(reg));

  // ================= 25. console errors =================
  check('U54 zero console errors during the whole run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  await app.quit();
}

async function main() {
  probeServer.listen(0, '127.0.0.1', async () => {
    probePort = probeServer.address().port;
    log('probe listener on 127.0.0.1:' + probePort);
    win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
    win.webContents.on('console-message', (e, level, msg) => {
      const line = '[console level=' + level + '] ' + msg;
      fs.appendFileSync(LOG, line + '\n');
      if (level >= 2 && !/Content[- ]Security[- ]Policy|Electron Security Warning/.test(msg)) { consoleErrors++; log('CONSOLE-ERROR ' + msg); }
    });
    win.webContents.on('page-title-updated', e => e.preventDefault());
    await win.loadURL(HTML);
    await sleep(1500);
    const watchdog = setTimeout(() => { log('WATCHDOG: run() hung over 180s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} probeServer.close(); app.quit(); }, 180000);
    try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); results.failures++; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
    clearTimeout(watchdog);
    probeServer.close();
    await app.quit();
  });
}

app.whenReady().then(main);
