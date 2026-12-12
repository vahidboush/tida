// check-v217.js — v2.17: coverage & access (items 4, 11, 2).
// - Item 4 «من کجام» only covered places: scoped operator sees only their
//   coverage; an operator with no scopes sees NOTHING (empty = no coverage).
// - Item 11 key-field lock: key fields (name, nationalId, post, unit, ou,
//   office) read-only for operators without the supervisor's grant — UI,
//   client guard, and server (both save paths).
// - Item 2 roster/roles settings are dropdowns (one operator / one role).
// - v2.16-REFER-SCOPE exception must survive: the assignee always sees
//   their own ticket, even when «من کجام» points elsewhere.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v217'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v4.20 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v217-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + ' :: ' + (extra || '')); }
}
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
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
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 9) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function scopeDump() {
  return await evj(`(function(){
    var sel = document.getElementById('myUnitSel');
    var opts = sel ? Array.from(sel.options).map(function(o){ return o.textContent; }) : [];
    return JSON.stringify({ roleId: admin.roleId||'', scopes: admin.scopes||[], scopeActive: scopeActive(),
      coverage: coverageUnits(), myUnitDisabled: sel ? !!sel.disabled : null, myUnitOpts: opts,
      usersTotal: users.length, usersScoped: scopedUsers().length,
      delivTotal: deliveries.length, delivScoped: scopedDeliveries().length,
      tickTotal: tickets.length, tickScoped: scopedTickets().length,
      tickScopedIds: scopedTickets().map(function(t){ return t.id; }),
      srvTotal: servers.length, srvScoped: scopedServers().length,
      netEqTotal: (typeof netEquip !== 'undefined' ? netEquip.length : -1),
      netEqScoped: (typeof scopedNetEq === 'function' ? scopedNetEq().length : -1),
      note: scopeFilterNote() });
  })()`);
}
async function waitSettled(timeoutMs) {
  const t0 = Date.now();
  let prev = '';
  while (Date.now() - t0 < (timeoutMs || 20000)) {
    const cur = JSON.stringify(await scopeDump());
    if (cur === prev) return JSON.parse(cur);
    prev = cur;
    await sleep(700);
  }
  log('waitSettled timed out, last=' + prev.slice(0, 300));
  return JSON.parse(prev);
}
async function userViaAPI(token, userId) {
  const r = await api('/api/records?since=0', token);
  const rec = ((r.body && r.body.records) || []).find(x => x.collection === 'users' && x.id === userId);
  return rec ? { data: rec.data, version: rec.version } : null;
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V217-0 SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V217-1 built HTML shows v4.20', built.indexOf('v4.20 • شبکه‌ای') >= 0);
  check('V217-2 built HTML has zero «یوزرنیم»', built.indexOf('یوزرنیم') < 0, 'count=' + (built.split('یوزرنیم').length - 1));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V217-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V217-4 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  // ---- v2.25-REALISTIC-ROSTER: scoped fixtures R-P07/R-P12/R-P22 ----
  // The old demo seed provided these three scoped operators (5/4/3 units);
  // the realistic seed has no scoped operator (every op covers all 28
  // units), so this driver creates them as its own fixtures via
  // via the roster/sync bulk push with the EXACT old scopes (recovered
  // from the deterministic gen_pilot.py seed). Same ids keep the ticket
  // linkage (T-P07 -> R-P07, T-P12 -> R-P12). v2.73-HASH-ONLY: roster/add
  // rejects hash-only entries now; the 4-char pilot password '1234'
  // stays — login/verify paths are never length-checked.
  const FIXTURES = [
    { id: 'R-P07', name: 'محمود رضوی', roleId: 'role-op', scopes: ['ارتباطات و امور بین‌الملل', 'امور زیربنایی و حمل‌ونقل شهری', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'مدیریت آرامستان‌ها', 'برنامه‌ریزی و توسعه سرمایه انسانی'] },
    { id: 'R-P12', name: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'] },
    { id: 'R-P22', name: 'نسرین هاشمی', roleId: 'role-net', scopes: ['بازرسی', 'فناوری اطلاعات و ارتباطات', 'منطقه ۲'] },
  ];
  let fixturesOk = true;
  {
    const cur = await api('/api/admin/roster', supTok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await api('/api/admin/roster/sync', supTok, { token: supTok, roster: entries, rosterVersion: ver + 1 });
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('V217-4b scoped fixtures created (R-P07/R-P12/R-P22)', fixturesOk);
  // Sync so the client roster (dropdown, pick list) learns the fixtures.
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === 'R-P07' || r.id === 'R-P12' || r.id === 'R-P22'; }).length }); })()`);
    return n.n === 3;
  }, 30000, 'fixtures synced to client');
  check('V217-4c fixtures synced to the client roster', fixturesLearned);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V217-5 footer + sidebar show v2.40', ver.side.indexOf('v4.20') >= 0 && ver.foot.indexOf('v4.20') >= 0, JSON.stringify(ver));
  const supDump = await waitSettled();
  check('V217-6 supervisor sees all units in «من کجام» (29 options)', supDump.myUnitOpts.length === 29 && supDump.myUnitOpts[0] === 'همه واحدها', 'n=' + supDump.myUnitOpts.length);
  check('V217-7 supervisor sees all personnel (100/100)', supDump.usersScoped === 100 && supDump.usersTotal === 100, JSON.stringify({ s: supDump.usersScoped, t: supDump.usersTotal }));

  // ---- item 4: scoped operator R-P07 (5 units) ----
  const op7 = await loginAs('محمود رضوی', '1234', 'op');
  check('V217-8 R-P07 login', op7.level === 'op' && op7.accountId === 'R-P07', JSON.stringify(op7));
  const d7 = await waitSettled();
  check('V217-9 R-P07 «من کجام» lists only covered places (6 options)', d7.myUnitOpts.length === 6 && d7.myUnitOpts[0] === 'همه تحت پوشش', JSON.stringify(d7.myUnitOpts));
  check('V217-10 R-P07 sees only covered personnel (18/100)', d7.usersScoped === 18 && d7.usersTotal === 100, JSON.stringify({ s: d7.usersScoped, t: d7.usersTotal }));
  check('V217-11 R-P07 sees only covered deliveries (6/30)', d7.delivScoped === 6 && d7.delivTotal === 30, JSON.stringify({ s: d7.delivScoped, t: d7.delivTotal }));
  check('V217-12 R-P07 sees only own ticket (1/15, T-P07)', d7.tickScoped === 1 && d7.tickScopedIds.indexOf('T-P07') >= 0, JSON.stringify(d7.tickScopedIds));
  check('V217-13 R-P07 sees no servers (0/20, op has no server domain)', d7.srvScoped === 0, 'srvScoped=' + d7.srvScoped);
  check('V217-14 R-P07 home note lists covered units', d7.note.indexOf('نمایش محدود به واحدهای شما') === 0, d7.note.slice(0, 80));

  // ---- v2.16-REFER-SCOPE must survive: assignee sees own ticket even when «من کجام» points elsewhere ----
  const exc = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-P07'; });
    var req = t ? users.find(function(u){ return u.id === t.requesterId; }) : null;
    var reqUnit = req ? (req.unit || '') : '';
    var other = (admin.scopes || []).find(function(u){ return u !== reqUnit; }) || '';
    return JSON.stringify({ reqUnit: reqUnit, other: other });
  })()`);
  check('V217-15 T-P07 requester unit known, another covered unit exists', !!exc.reqUnit && !!exc.other, JSON.stringify(exc));
  await ev(`(function(){ var s=document.getElementById('myUnitSel'); s.value=${J(exc.other)}; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(1200);
  const d7b = await waitSettled();
  check('V217-16 assignee still sees own ticket when «من کجام» points elsewhere (v2.16-REFER-SCOPE intact)', d7b.tickScopedIds.indexOf('T-P07') >= 0, JSON.stringify(d7b.tickScopedIds));
  check('V217-17 with «من کجام» narrowed, personnel narrows to that place', d7b.usersScoped < d7.usersScoped && d7b.usersScoped > 0, 'before=' + d7.usersScoped + ' after=' + d7b.usersScoped);
  await shot('v217-myunit-op.png');
  // back to «همه تحت پوشش» for the key-lock tests
  await ev(`(function(){ var s=document.getElementById('myUnitSel'); s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(900);

  // ---- item 11: key-field lock UI (as R-P07, no grant) ----
  const subj = await evj(`(function(){ var u = scopedUsers()[0]; return JSON.stringify({ id: u.id, firstName: u.firstName, lastName: u.lastName, nid: u.nationalId || '', unit: u.unit || '', post: u.post || '', ou: u.ou || '', office: u.office || '', phone: u.internalPhone || '' }); })()`);
  // the operator client never sees nationalIds (server strips them for op views),
  // so the true original NID for the server-side key-lock checks comes from the supervisor API
  const origRec = await userViaAPI(supTok, subj.id);
  check('V217-18 a covered user exists for the key-lock test', !!subj.id && !!origRec && !!origRec.data, JSON.stringify({ subj: subj, origNid: origRec && origRec.data && origRec.data.nationalId }));
  await ev(`(function(){ editUser(${J(subj.id)}); return 'ok'; })()`);
  await sleep(900);
  const lockState = await evj(`(function(){
    var ids = ['uNid', 'uFirstName', 'uLastName', 'uPost', 'uUnit', 'uOu', 'uOffice'];
    var dis = {};
    ids.forEach(function(id){ var el = document.getElementById(id); dis[id] = el ? !!el.disabled : null; });
    var note = document.getElementById('userKeyLockNote');
    var phone = document.getElementById('uInternalPhone');
    return JSON.stringify({ disabled: dis, noteVisible: note ? note.style.display !== 'none' : null, phoneDisabled: phone ? !!phone.disabled : null });
  })()`);
  check('V217-19 key fields are disabled for an operator without the grant (v2.32 option B: post left the key lock and is governed by the field table, so it stays editable)', ['uNid', 'uFirstName', 'uLastName', 'uUnit', 'uOu', 'uOffice'].every(function(k){ return lockState.disabled[k] === true; }) && lockState.disabled.uPost === false, JSON.stringify(lockState.disabled));
  check('V217-20 lock note is visible, non-key field (phone) stays editable', lockState.noteVisible === true && lockState.phoneDisabled === false, JSON.stringify(lockState));
  await shot('v217-keylock.png');
  // tamper: re-enable via JS, change key fields + phone, save
  await ev(`(function(){
    ['uNid','uFirstName','uLastName','uPost','uUnit','uOu','uOffice'].forEach(function(id){ var el=document.getElementById(id); if(el) el.disabled=false; });
    document.getElementById('uFirstName').value = 'نام‌دست‌کاری‌شده';
    document.getElementById('uNid').value = '0012345678';
    document.getElementById('uUnit').value = 'مالی و اقتصادی';
    document.getElementById('uInternalPhone').value = '9999';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const savedOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('کاربر به‌روز شد') >= 0;
  }, 10000, 'tampered user save toast');
  check('V217-21 tampered save completes (client guard restores key fields)', savedOk);
  await sleep(800);
  const afterTamper = await evj(`(function(){ var u = users.find(function(x){ return x.id === ${J(subj.id)}; }); return JSON.stringify({ firstName: u.firstName, nid: u.nationalId || '', unit: u.unit || '', phone: u.internalPhone || '' }); })()`);
  // the op client never holds the NID (server strips it for op views), so the
  // client-side guard only proves the visible key fields; the real NID is proved server-side in V217-25
  check('V217-22 client guard: key fields kept stored values, phone changed', afterTamper.firstName === subj.firstName && afterTamper.nid === '' && afterTamper.unit === subj.unit && afterTamper.phone === '9999', JSON.stringify(afterTamper));

  // ---- item 11: server-side, raw POST /api/records (bypasses the client) ----
  const opTok = (await evj(`(function(){ return JSON.stringify({ token: admin.token || '' }); })()`)).token;
  // v2.28-FIX (V217-24 flake): the V217-21 UI save flushes async — the
  // 'کاربر به‌روز شد' toast fires when store.save() is CALLED, not when
  // the server confirms — so the record version can still move after
  // the toast + 800ms sleep. Drain the save chain, then read the
  // version twice until it is stable, before using it as baseVersion.
  await ev(`(async function(){ try { if (typeof store !== 'undefined' && store._saveChain) await store._saveChain; } catch(e){} return 'drained'; })()`);
  let recBefore = await userViaAPI(opTok, subj.id);
  for (let i = 0; i < 10; i++) {
    await sleep(300);
    const again = await userViaAPI(opTok, subj.id);
    if (again && recBefore && again.version === recBefore.version) { recBefore = again; break; }
    recBefore = again;
  }
  check('V217-23 raw API: current record version readable', !!recBefore && typeof recBefore.version === 'number', JSON.stringify({ v: recBefore && recBefore.version }));
  const tamperedData = Object.assign({}, recBefore.data, { firstName: 'نام‌سروری', nationalId: '0099887766', unit: 'مالی و اقتصادی' });
  const postRes = await api('/api/records', opTok, { token: opTok, records: [{ collection: 'users', id: subj.id, data: tamperedData, baseVersion: recBefore.version }] });
  check('V217-24 raw API: record POST applies (no conflict)', postRes.status === 200 && ((postRes.body.applied || []).length === 1) && ((postRes.body.conflicts || []).length === 0), JSON.stringify({ st: postRes.status, body: postRes.body }));
  const srvAfter = await userViaAPI(supTok, subj.id);
  check('V217-25 server wins: key fields unchanged after raw API tamper', srvAfter && srvAfter.data.firstName === subj.firstName && srvAfter.data.nationalId === origRec.data.nationalId && srvAfter.data.unit === subj.unit, JSON.stringify({ srv: srvAfter && srvAfter.data, origNid: origRec.data.nationalId }));

  // ---- item 4: operator with NO scopes sees nothing ----
  const top = await loginAs('7950095938', '1234', 'op');
  check('V217-26 guest (no coverage) login', top.level === 'op' && top.accountId === '7950095938', JSON.stringify(top));
  const dTop = await waitSettled();
  check('V217-27 guest «من کجام» shows only the no-coverage line, disabled', dTop.myUnitOpts.length === 1 && dTop.myUnitOpts[0].indexOf('محدوده‌ای برای شما تعیین نشده') === 0 && dTop.myUnitDisabled === true, JSON.stringify(dTop.myUnitOpts));
  check('V217-28 guest sees no personnel (0/100)', dTop.usersScoped === 0 && dTop.usersTotal === 100, JSON.stringify({ s: dTop.usersScoped, t: dTop.usersTotal }));
  check('V217-29 guest sees no deliveries/tickets/servers/netEq (0)', dTop.delivScoped === 0 && dTop.tickScoped === 0 && dTop.srvScoped === 0 && dTop.netEqScoped === 0, JSON.stringify({ d: dTop.delivScoped, t: dTop.tickScoped, s: dTop.srvScoped, n: dTop.netEqScoped }));
  check('V217-30 guest note says no coverage is set', dTop.note.indexOf('محدوده‌ای برای شما تعیین نشده') === 0, dTop.note.slice(0, 80));

  // ---- item 4: software expert — serverScope empty = all servers STAYS ----
  const sw = await loginAs('عبدالله صادقی', '1234', 'op');
  check('V217-31 R-P12 (sw) login', sw.level === 'op' && sw.accountId === 'R-P12', JSON.stringify(sw));
  const dSw = await waitSettled();
  check('V217-32 R-P12 «من کجام» lists only covered places (5 options)', dSw.myUnitOpts.length === 5 && dSw.myUnitOpts[0] === 'همه تحت پوشش', JSON.stringify(dSw.myUnitOpts));
  check('V217-33 R-P12 sees only covered personnel (12/100)', dSw.usersScoped === 12, 'usersScoped=' + dSw.usersScoped);
  check('V217-34 R-P12 sees ALL servers (20/20 — empty serverScope still means all servers)', dSw.srvScoped === 20 && dSw.srvTotal === 20, JSON.stringify({ s: dSw.srvScoped, t: dSw.srvTotal }));
  check('V217-35 R-P12 sees own ticket (1/1, T-P12)', dSw.tickScoped === 1 && dSw.tickScopedIds.indexOf('T-P12') >= 0, JSON.stringify(dSw.tickScopedIds));

  // ---- item 4: network expert ----
  const net = await loginAs('نسرین هاشمی', '1234', 'op');
  check('V217-36 R-P22 (net) login', net.level === 'op' && net.accountId === 'R-P22', JSON.stringify(net));
  const dNet = await waitSettled();
  check('V217-37 R-P22 «من کجام» lists only covered places (4 options)', dNet.myUnitOpts.length === 4 && dNet.myUnitOpts[0] === 'همه تحت پوشش', JSON.stringify(dNet.myUnitOpts));
  check('V217-38 R-P22 sees only covered personnel (12/100)', dNet.usersScoped === 12, 'usersScoped=' + dNet.usersScoped);
  const t39 = await evj(`(function(){ var sc = scopedTickets(); return JSON.stringify({ n: sc.length, unassigned: sc.filter(function(t){ return !t.assigneeId; }).length, ids: sc.map(function(t){ return t.id; }) }); })()`);
  check('V217-39 R-P22 sees in-scope ticket T-P12 under the v2.34 expert rule (requester U-P075 unit بازرسی in R-P22 scopes; assigned to R-P12, still visible under the scope leg)', t39.n === 1 && t39.unassigned === 0 && t39.ids.indexOf('T-P12') >= 0, JSON.stringify(t39));

  // ---- item 2: roster/roles dropdowns (as supervisor) ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V217-40 supervisor re-login', sup2.level === 'sup', JSON.stringify(sup2));
  await openRosterSettings();
  const dd = await evj(`(function(){
    var sel = document.getElementById('rosterPickSel');
    var rows = document.querySelectorAll('#adminRosterList [data-roster-row]');
    var rsel = document.getElementById('rolePickSel');
    return JSON.stringify({ rosterOpts: sel ? sel.options.length : -1, rowsShown: rows.length,
      firstRowId: rows.length ? rows[0].getAttribute('data-roster-row') : '',
      roleOpts: rsel ? rsel.options.length : -1, roleRowsShown: document.querySelectorAll('#rolesMgr .mgr-row').length });
  })()`);
  check('V217-41 roster dropdown lists all 17 operators (14 seed + 3 scoped fixtures), shows exactly 1 row', dd.rosterOpts === 17 && dd.rowsShown === 1, JSON.stringify(dd));
  check('V217-42 roles dropdown exists and shows exactly 1 role row', dd.roleOpts >= 6 && dd.roleRowsShown === 1, JSON.stringify(dd));
  await shot('v217-roster-dropdown.png');
  await ev(`(function(){ pickRosterEntry('R-P07'); return 'ok'; })()`);
  await sleep(700);
  const pick = await evj(`(function(){
    var rows = Array.from(document.querySelectorAll('#adminRosterList [data-roster-row]')).map(function(r){ return r.getAttribute('data-roster-row'); });
    var row = document.querySelector('[data-roster-row="R-P07"]');
    var ke = row ? row.querySelector('.roster-keyedit') : null;
    var sum = row ? (row.querySelector('.scope-row-summary') || { textContent: '' }).textContent : '';
    return JSON.stringify({ rows: rows, hasKeyEdit: !!ke, keyEditChecked: ke ? !!ke.checked : null, scopeSummary: sum });
  })()`);
  check('V217-43 picking R-P07 shows only R-P07 row, with the key-edit checkbox (unchecked)', pick.rows.length === 1 && pick.rows[0] === 'R-P07' && pick.hasKeyEdit === true && pick.keyEditChecked === false, JSON.stringify(pick));
  check('V217-44 scope summary for R-P07 shows 5 covered units', pick.scopeSummary.indexOf('۵ واحد') >= 0, pick.scopeSummary);
  await ev(`(function(){ pickRoleEntry('role-sw'); return 'ok'; })()`);
  await sleep(500);
  const rolePick = await evj(`(function(){ var rows = Array.from(document.querySelectorAll('#rolesMgr .mgr-row')); return JSON.stringify({ n: rows.length, txt: rows.length ? rows[0].textContent.slice(0, 60) : '' }); })()`);
  check('V217-45 picking role-sw shows only the software-expert role row', rolePick.n === 1 && rolePick.txt.indexOf('نرم افزار') >= 0, JSON.stringify(rolePick));

  // ---- item 11: grant the permission, then it works ----
  await ev(`(function(){ pickRosterEntry('R-P07'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="R-P07"]'); var cb = row ? row.querySelector('.roster-keyedit') : null; if (cb) cb.checked = true; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster grant save toast');
  check('V217-46 supervisor grants key-edit to R-P07 (save toast)', grantOk);
  await sleep(800);
  const rosterSrv = await api('/api/admin/roster', supTok);
  const grantedEntry = ((rosterSrv.body && rosterSrv.body.roster) || []).find(function(r){ return r.id === 'R-P07'; });
  check('V217-47 server roster has allowKeyEdit=true for R-P07', !!grantedEntry && grantedEntry.allowKeyEdit === true, JSON.stringify(grantedEntry));
  await closeSettings();
  const op7g = await loginAs('محمود رضوی', '1234', 'op');
  check('V217-48 R-P07 re-login after grant', op7g.level === 'op', JSON.stringify(op7g));
  await ev(`(function(){ editUser(${J(subj.id)}); return 'ok'; })()`);
  await sleep(900);
  const lockState2 = await evj(`(function(){
    var ids = ['uNid', 'uFirstName', 'uLastName', 'uPost', 'uUnit', 'uOu', 'uOffice'];
    var dis = {};
    ids.forEach(function(id){ var el = document.getElementById(id); dis[id] = el ? !!el.disabled : null; });
    var note = document.getElementById('userKeyLockNote');
    return JSON.stringify({ disabled: dis, noteVisible: note ? note.style.display !== 'none' : null });
  })()`);
  check('V217-49 with the grant, key fields are enabled and the note hides', Object.keys(lockState2.disabled).every(function(k){ return lockState2.disabled[k] === false; }) && lockState2.noteVisible === false, JSON.stringify(lockState2));
  await ev(`(function(){ document.getElementById('uFirstName').value = 'نام‌با‌مجوز'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  const savedOk2 = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('کاربر به‌روز شد') >= 0;
  }, 10000, 'granted user save toast');
  check('V217-50 granted save completes', savedOk2);
  // v2.32-V217-51: the save POST is async — under full-battery load it can
  // land after the old fixed 800ms sleep, so poll the server instead of
  // asserting on a single read (the product stores the change; the check
  // was timing-flaky, passing 53/53 when run alone).
  let srvAfterGrant = null;
  const grantLanded = await waitFor(async () => {
    srvAfterGrant = await userViaAPI(supTok, subj.id);
    return !!(srvAfterGrant && srvAfterGrant.data && srvAfterGrant.data.firstName === 'نام‌با‌مجوز');
  }, 15000, 'granted key-field change on server');
  check('V217-51 server stored the granted key-field change', grantLanded, JSON.stringify(srvAfterGrant && srvAfterGrant.data && srvAfterGrant.data.firstName));

  log('V217 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('V217 ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
