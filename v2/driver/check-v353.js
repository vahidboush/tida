// check-v353.js — v3.53 drivercheck (marker v3.53-REASSIGN-BADGES):
// The user-edit save path in v2/work/template-v2.html (saveUser, edit
// branch ~line 19302) calls reassignTicketsForUser(u.id, unit) when the
// unit changes — the requester's open tickets move to the round-robin
// operator of the new unit, so a ticket can move into/out of the current
// operator's scope (v2.16 assignee rule; the requester's own coverage
// changes too) and the scoped open count moves — but the save path never
// called updateNotifBadges() after the reassign. SUBTLE ORDERING: the
// save DOES refresh the badge once, but via createAccessReview (called
// before the reassign), whose pushNotif calls updateNotifBadges(). In
// the IN direction that refresh is NOT too early — the unit mutation
// (u.unit = unit) already ran, so the ticket is already in scope via
// the requester rule when the refresh computes the count. In the OUT
// direction it IS too early: at refresh time the ticket is still in
// scope via the assignee rule (reassign has not run), the reassign
// then moves it out, and nothing refreshes again — the badge stays
// stale (and the post-POST aiPullNow in v2RecordSave does not save it:
// the save's own records are skipped by the U19 guards, applied=0).
// This cycle adds the same updateNotifBadges() call after
// renderUserList() in the edit branch, with the marker comment; other
// behaviors and gates untouched. V353-7 (OUT) is the check that proves
// the bug pre-fix; V353-6 (IN) passes pre-fix too and pins the end state.
// GRANT: an operator cannot change key fields (unit) without the
// supervisor-granted allowKeyEdit — the client restores the stored unit
// AND the server reinjects it on save (records.go v2.17-KEY-LOCK). So
// the supervisor first grants OP1 allowKeyEdit via the real roster path
// (pushRoster, sup-only) and the driver restores it (false) at the end,
// verified by a fresh OP1 login. The grant flip is server-side state,
// not an in-window hack, so the save under test is the real one.
// PULL TIMER: the 5s periodic pull is stopped (clearInterval +
// __v2PullTimer=null) after the OP1 login, so no background refresh can
// mask the stale badge; it is restarted at the end. aiPullNow is used
// for the explicit pulls.
// SYNC READ: the decisive badge read is taken IN THE SAME JS task as
// the save click (saveUserUnit returns badgeSync): the save path is
// synchronous, so the badge must be right the moment saveUser returns.
// WHY V353-6 PASSES PRE-FIX (read this before "fixing" the driver):
// the unit mutation (u.unit = unit) runs BEFORE createAccessReview, so
// at the pushNotif refresh inside createAccessReview the IN ticket is
// ALREADY in scope via the requester rule (its requester's unit just
// entered OP1's coverage) — the incidental refresh computes the
// post-change count even though the reassign has not run yet. The IN
// direction is therefore covered pre-fix by accident of ordering, NOT
// by the fix. The OUT direction (V353-7) is the real proof: at the
// pushNotif refresh the OUT ticket is still in scope via the assignee
// rule (reassign has not run), the reassign then moves it out, and
// nothing refreshes again — badgeSync stays stale pre-fix. (The async
// post-POST aiPullNow in v2RecordSave, v2.37-SYNC-VER, does not save
// it either: the save's own records are skipped by the U19 guards, so
// applied=0 and no refresh — V353-7's settled badge stayed 11
// pre-fix.) The fix (one updateNotifBadges after renderUserList in
// the edit branch) covers both directions, and V353-7 is the check
// that flips pre-fix -> post-fix.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.53).
// Writes v353-results.json + v353-console.log
// Usage: EXPECTED_VER=3.52 bash v2/driver/run-one.sh v353 check-v353.js profile-v353
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v353');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.53';
const LOG = OUT + '/v353-console.log';
const JSON_OUT = OUT + '/v353-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op
const OP2 = '2442925281'; // بهروز کریمی — role-op (round-robin peer)
const UNIT1 = 'مالی و اقتصادی';
const UA = 'U-V353-A'; // requester: unit '' -> UNIT1 (IN ticket enters OP1 scope)
const UB = 'U-V353-B'; // requester: unit UNIT1 -> '' (OUT ticket leaves OP1 scope)
const UC = 'U-V353-C'; // requester: unit '' -> UNIT1, NO tickets (gate: badge unchanged)
const UD = 'U-V353-D'; // requester: unit UNIT1, never edited (KEEP ticket lives here)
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
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', allowKeyEdit: !!admin.allowKeyEdit}); })()`);
}

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'',
      assigneeId:t.assigneeId||'', requesterId:t.requesterId||'', inScope: inScopeTicket(t), closedAt:t.closedAt||''});
  })()`);
}

// Server-side state of one record (proves what the server holds, not a local mutation).
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'',
      requesterId:d.requesterId||'', unit:d.unit||''});
  })()`);
}

async function toastLog() {
  return evj(`(function(){ return JSON.stringify(window.__toastLog || []); })()`);
}
async function clearToastLog() {
  await ev(`(function(){ window.__toastLog.length = 0; return 'ok'; })()`);
}

// #ticketBadge as the user sees it: visible text (Persian digits) + parsed count.
// NOTE: the badge stays empty until the first updateNotifBadges() (v334
// lesson) — badgeNow() syncs first, badgeVal() reads raw (so a missing
// refresh in the action under test is caught).
async function badgeVal() {
  return evj(`(function(){
    var b=document.getElementById('ticketBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function badgeNow() {
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  return badgeVal();
}
async function scopedOpenCount() {
  return evj(`(function(){
    var n=scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length;
    return JSON.stringify({n:n});
  })()`);
}

// Round-robin eligibles for a unit, mirroring ticketRRPick() exactly
// (same role/availability/scope filters, same id sort) — so the driver
// can pin the pointer and predict the next pick.
async function rrEligible(unit) {
  return evj(`(function(){
    var unit = ${J(unit)};
    var elig = admin.roster.filter(function(r){
      var role = roleById(r.roleId || 'role-op');
      if (!role || role.level !== 'op') return false;
      if ((r.roleId || '') === 'role-guest') return false;
      if (!operatorAvailable(r)) return false;
      var sc = r.scopes || [];
      return !sc.length || !unit || sc.indexOf(unit) >= 0;
    }).sort(function(a,b){ return a.id.localeCompare(b.id); });
    return JSON.stringify({ids: elig.map(function(r){ return r.id; })});
  })()`);
}
async function setRRPointer(unitKey, lastId) {
  await ev(`(function(){ stats.rrPointer = stats.rrPointer || {}; stats.rrPointer[${J(unitKey)}] = ${J(lastId)}; return 'ok'; })()`);
}

// Drive the REAL user-save path: editUser() fills the form, the unit
// select is set, the save button is clicked (requireAdmin 'op' — the
// logged-in operator is already unlocked for it) — and the badge is read
// IN THE SAME JS task, before any async save/pull can run (see the SYNC
// READ note above). Falls back to a direct saveUser() call if the unit
// did not land (e.g. a login dialog opened).
async function saveUserUnit(userId, newUnit) {
  await clearToastLog();
  const readBadgeSync = `var _b=document.getElementById('ticketBadge'); var _t=(_b.textContent||'').trim(); var _n=_t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }); return _n==='' ? 0 : parseInt(_n,10);`;
  let sync = await evj(`(function(){
    editUser(${J(userId)});
    var s=document.getElementById('uUnit'); if(!s) return JSON.stringify({ok:false, err:'nouunit'});
    s.value=${J(newUnit)};
    document.getElementById('userSaveBtn').click();
    return JSON.stringify({ok:true, badgeSync: (function(){ ${readBadgeSync}; })()});
  })()`);
  let changed = await waitFor(async () => {
    const u = await evj(`(function(){ var u=users.find(function(x){ return x.id===${J(userId)}; }); return JSON.stringify({unit: u ? (u.unit||'') : null}); })()`);
    return u.unit === newUnit;
  }, 15000, 'user unit saved via UI ' + userId + ' -> ' + (newUnit || '(empty)'));
  if (!changed) {
    note('saveUserUnit fallback: direct saveUser() for ' + userId);
    sync = await evj(`(function(){
      saveUser();
      return JSON.stringify({ok:true, badgeSync: (function(){ ${readBadgeSync}; })()});
    })()`);
    changed = await waitFor(async () => {
      const u = await evj(`(function(){ var u=users.find(function(x){ return x.id===${J(userId)}; }); return JSON.stringify({unit: u ? (u.unit||'') : null}); })()`);
      return u.unit === newUnit;
    }, 15000, 'user unit saved via direct saveUser ' + userId);
  }
  await sleep(900); // let the async save + post-POST pull settle; the settled badge is informational
  const tl = await toastLog();
  const settled = await badgeVal();
  return { changed, toasts: tl, badgeSync: sync.badgeSync, badgeSettled: settled.n };
}

async function bulkClose(ids, reason) {
  await ev(`(function(){ window.__promptQueue=[${J(reason)}]; return 'ok'; })()`);
  return evj(`(function(){
    ticketBulkSel.clear();
    ${J(ids)}.forEach(function(id){ ticketBulkSel.add(id); });
    var n=ticketBulkClose();
    return JSON.stringify({closed:n});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  // Intercept toast() for the op1 steps (the map view's supOnly toast
  // overwrites #toast text ~30ms later — the intercepted log records
  // every toast() call; see v352).
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V353-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.53-REASSIGN-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  // One marker inside saveUser's edit branch (between function saveUser
  // and the userSaveBtn binding), right next to its updateNotifBadges().
  const svFn = tpl.indexOf('function saveUser()');
  const svEnd = tpl.indexOf("document.getElementById('userSaveBtn').onclick", svFn);
  const m1 = svFn >= 0 ? tpl.indexOf(marker, svFn) : -1;
  const u1 = svFn >= 0 ? tpl.indexOf('updateNotifBadges();', svFn) : -1;
  check('V353-0 built HTML shows ' + EXPECTED_VER + ' + reassign-badges marker once in saveUser edit branch (next to updateNotifBadges); v3.52-PULL-BADGES marker twice, v3.50 twice, v3.49 once, v3.47 twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2 && svFn > 0 && svEnd > svFn && m1 > svFn && m1 < svEnd && u1 > svFn && u1 < svEnd && Math.abs(m1 - u1) < 400, 'markerTpl=' + markerCount + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347 + ' inSaveUser=' + (m1 > svFn && m1 < svEnd) + ' updInSaveUser=' + (u1 > svFn && u1 < svEnd));
  check('V353-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V353-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V353-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? r1.roleId||'' : '', o2: r2 ? r2.roleId||'' : '', grant1: !!(r1 && r1.allowKeyEdit)});
  })()`);
  check('V353-3 roster synced (14 entries) + OP1/OP2 are role-op, OP1 has NO key-edit grant yet', ros === true && ops.o1 === 'role-op' && ops.o2 === 'role-op' && ops.grant1 === false, 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2 + ' grant1=' + ops.grant1);

  // ================= grant OP1 the key-edit permission (real roster path) =================
  const grant = await evj(`(async function(){
    var e = admin.roster.find(function(r){ return r.id===${J(OP1)}; });
    if (!e) return JSON.stringify({ok:false, err:'no roster entry'});
    e.allowKeyEdit = true;
    var pushed = await pushRoster();
    return JSON.stringify({ok:true, pushed: pushed});
  })()`);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const grantFx = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    return JSON.stringify({grant1: !!(r1 && r1.allowKeyEdit)});
  })()`);
  check('V353-3b supervisor grants OP1 allowKeyEdit via pushRoster (server accepts; re-sync shows the grant)', grant.ok === true && grant.pushed === true && grantFx.grant1 === true, 'grant=' + JSON.stringify(grant) + ' resync=' + JSON.stringify(grantFx));

  // ================= fixtures (as sup) =================
  // IN: open + requester A (unit-less, out of OP1 coverage) + assignee OP2
  //   — out of OP1 scope; A's unit change to UNIT1 pulls it in (+1).
  // OUT: open + requester B (UNIT1, in OP1 coverage) + assignee OP1
  //   — in scope via assignee + requester; B's unit change to '' pushes
  //   it out (requester out of coverage, RR reassigns to OP2, -1).
  // KEEP: open + requester D (UNIT1, never edited) + assignee OP1
  //   — in scope; the sibling bulk close uses it (V353-12).
  // C: unit-less requester with NO tickets — a unit change with nothing
  //   to reassign must leave the badge put (V353-8).
  await ev(`(function(){
    var mkUser = function(id, nid, unit){ if (!users.some(function(u){ return u.id===id; })) { users.push({ id: id, firstName: 'کاربر', lastName: 'تستی v353 (' + id + ')', nationalId: nid, unit: unit, ou: '', office: '', status: 'در حال کار' }); } };
    mkUser(${J(UA)}, '1111111111', '');
    mkUser(${J(UB)}, '2222222222', ${J(UNIT1)});
    mkUser(${J(UC)}, '3333333333', '');
    mkUser(${J(UD)}, '4444444444', ${J(UNIT1)});
    var mk = function(id, status, assignee, requester){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v353 (' + id + ')', desc: 'فیکسچر درایور v353', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: status, requesterId: requester, assigneeId: assignee, createdAt: new Date().toISOString(), closedAt: status === 'closed' ? new Date().toISOString() : '' })); } };
    mk('T-V353-IN', 'open', ${J(OP2)}, ${J(UA)});
    mk('T-V353-OUT', 'open', ${J(OP1)}, ${J(UB)});
    mk('T-V353-KEEP', 'open', ${J(OP1)}, ${J(UD)});
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var uA=users.find(function(x){ return x.id===${J(UA)}; });
    var uB=users.find(function(x){ return x.id===${J(UB)}; });
    var uC=users.find(function(x){ return x.id===${J(UC)}; });
    var uD=users.find(function(x){ return x.id===${J(UD)}; });
    return JSON.stringify({ a: !!uA, aUnit: uA ? (uA.unit||'') : '?', b: !!uB, bUnit: uB ? (uB.unit||'') : '?',
      c: !!uC, cUnit: uC ? (uC.unit||'') : '?', d: !!uD, dUnit: uD ? (uD.unit||'') : '?',
      inT: tickets.some(function(t){ return t.id==='T-V353-IN'; }), outT: tickets.some(function(t){ return t.id==='T-V353-OUT'; }),
      keepT: tickets.some(function(t){ return t.id==='T-V353-KEEP'; }) });
  })()`);
  const srvIn = await serverRec('tickets', 'T-V353-IN');
  const srvOut = await serverRec('tickets', 'T-V353-OUT');
  const srvKeep = await serverRec('tickets', 'T-V353-KEEP');
  const srvUA = await serverRec('users', UA);
  const srvUB = await serverRec('users', UB);
  check('V353-4 fixtures: requesters A/C unit-less, B/D on UNIT1 + IN (open/OP2/A) / OUT (open/OP1/B) / KEEP (open/OP1/D) tickets on the server', ids.a === true && ids.aUnit === '' && ids.b === true && ids.bUnit === UNIT1 && ids.c === true && ids.cUnit === '' && ids.d === true && ids.dUnit === UNIT1 && ids.inT === true && ids.outT === true && ids.keepT === true && srvIn.found === true && srvIn.assigneeId === OP2 && srvIn.status === 'open' && srvOut.found === true && srvOut.assigneeId === OP1 && srvOut.status === 'open' && srvKeep.found === true && srvKeep.assigneeId === OP1 && srvKeep.status === 'open' && srvUA.found === true && srvUA.unit === '' && srvUB.found === true && srvUB.unit === UNIT1, JSON.stringify({ local: ids, server: 'in=' + srvIn.assigneeId + '/' + srvIn.status + ' out=' + srvOut.assigneeId + '/' + srvOut.status + ' keep=' + srvKeep.assigneeId + '/' + srvKeep.status }));

  // ================= login as op1; scope facts + baseline =================
  const op1 = await loginAs(OP1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for op1');
  // Stop the 5s periodic pull so no background refresh can mask the
  // stale badge in the bug steps (restarted at the end).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const scopeFx = await evj(`(function(){
    var uA=users.find(function(x){ return x.id===${J(UA)}; });
    var uB=users.find(function(x){ return x.id===${J(UB)}; });
    var tI=tickets.find(function(x){ return x.id==='T-V353-IN'; });
    var tO=tickets.find(function(x){ return x.id==='T-V353-OUT'; });
    var tK=tickets.find(function(x){ return x.id==='T-V353-KEEP'; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', grant: !!admin.allowKeyEdit,
      scopeActive: scopeActive(), aInScope: uA ? inScopeUser(uA) : null, bInScope: uB ? inScopeUser(uB) : null,
      inFound: !!tI, outFound: !!tO, keepFound: !!tK,
      inInScope: tI ? inScopeTicket(tI) : null, outInScope: tO ? inScopeTicket(tO) : null, keepInScope: tK ? inScopeTicket(tK) : null,
      inStatus: tI ? tI.status : '', outStatus: tO ? tO.status : '', keepStatus: tK ? tK.status : ''});
  })()`);
  const opBase = await badgeNow();
  const opCnt0 = await scopedOpenCount();
  const opBaseline = opBase.n;
  check('V353-5 op1 scope baseline (grant live in the fresh login; A out of coverage, B in coverage; IN out of scope, OUT/KEEP in scope via assignee; badge == scoped open count)', op1.level === 'op' && op1.roleId === 'role-op' && op1.accountId === OP1 && op1.allowKeyEdit === true && scopeFx.scopeActive === true && scopeFx.aInScope === false && scopeFx.bInScope === true && scopeFx.inFound === true && scopeFx.outFound === true && scopeFx.keepFound === true && scopeFx.inInScope === false && scopeFx.outInScope === true && scopeFx.keepInScope === true && scopeFx.inStatus === 'open' && scopeFx.outStatus === 'open' && scopeFx.keepStatus === 'open' && opBase.present === true && opBase.visible === true && opBase.n === opCnt0.n && opCnt0.n >= 2, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + opBase.n + ' scopedOpen=' + opCnt0.n);

  // ================= in-direction: unit change pulls IN into scope =================
  // Edit A ('' -> UNIT1) through the real save path. Pin the round-robin
  // pointer so the reassign picks OP1 (eligibles sorted by id; OP1 is
  // first, so the pointer is set to the last eligible). After the save
  // the ticket is in scope (requester in coverage + assignee OP1) and
  // the scoped open count is baseline+1. NOTE: this direction passes
  // even PRE-fix — the unit mutation runs before createAccessReview,
  // so the incidental pushNotif refresh already sees the ticket in
  // scope via the requester rule (see the SYNC READ note in the
  // header). It pins the correct end state; V353-7 is the check that
  // proves the bug.
  const elig1 = await rrEligible(UNIT1);
  await setRRPointer(UNIT1, elig1.ids[elig1.ids.length - 1]);
  const save6 = await saveUserUnit(UA, UNIT1);
  const tAfter6 = await ticketState('T-V353-IN');
  const rawAfter6 = await badgeVal();
  const cntAfter6 = await scopedOpenCount();
  const srvUA6 = await serverRec('users', UA);
  const srvIn6 = await serverRec('tickets', 'T-V353-IN');
  check('V353-6 in-direction: edit requester A unit "" -> UNIT1 via the real save path — server holds the new unit + RR assignee OP1, ticket in scope, ticket badge +1 in the SAME task as the save (passes pre-fix too: the pushNotif refresh inside createAccessReview already sees the ticket in scope via the requester rule)', save6.changed === true && save6.toasts.some(function (m) { return m.indexOf('کاربر به‌روز شد.') >= 0; }) && tAfter6.found === true && tAfter6.status === 'open' && tAfter6.assigneeId === OP1 && tAfter6.inScope === true && save6.badgeSync === opBaseline + 1 && cntAfter6.n === opBaseline + 1 && srvUA6.found === true && srvUA6.unit === UNIT1 && srvIn6.found === true && srvIn6.assigneeId === OP1 && srvIn6.status === 'open', 'saved=' + save6.changed + ' assignee=' + tAfter6.assigneeId + ' (rrFirst=' + elig1.ids[0] + ') badgeSync ' + opBaseline + '→' + save6.badgeSync + ' (same task) settled=' + save6.badgeSettled + ' raw=' + rawAfter6.n + ' scopedOpen=' + cntAfter6.n + ' serverUnit=' + srvUA6.unit + ' serverAssignee=' + srvIn6.assigneeId);

  // ================= THE BUG (out-direction): unit change pushes OUT of scope =================
  // Edit B (UNIT1 -> '') through the real save path. Pin the round-robin
  // pointer for the empty-unit key ('—') so the reassign picks a
  // non-OP1 operator (eligibles[2]). After the save the requester is out
  // of coverage and the assignee is no longer OP1, so the ticket leaves
  // OP1's scope and the scoped open count is baseline again. The badge
  // is read in the SAME task as the save (badgeSync): pre-fix it stays
  // at the post-V353-6 value (stale).
  const bBefore7 = (await badgeNow()).n;
  const elig0 = await rrEligible('');
  await setRRPointer('—', elig0.ids[1]);
  const save7 = await saveUserUnit(UB, '');
  const tAfter7 = await ticketState('T-V353-OUT');
  const rawAfter7 = await badgeVal();
  const cntAfter7 = await scopedOpenCount();
  const srvUB7 = await serverRec('users', UB);
  const srvOut7 = await serverRec('tickets', 'T-V353-OUT');
  check('V353-7 THE BUG (out): edit requester B unit UNIT1 -> "" via the real save path — server holds the empty unit + RR assignee (not OP1), ticket out of scope, ticket badge -1 in the SAME task as the save (no async pull involved)', save7.changed === true && save7.toasts.some(function (m) { return m.indexOf('کاربر به‌روز شد.') >= 0; }) && tAfter7.found === true && tAfter7.status === 'open' && tAfter7.assigneeId === elig0.ids[2] && tAfter7.assigneeId !== OP1 && tAfter7.inScope === false && save7.badgeSync === bBefore7 - 1 && cntAfter7.n === bBefore7 - 1 && srvUB7.found === true && srvUB7.unit === '' && srvOut7.found === true && srvOut7.assigneeId === elig0.ids[2] && srvOut7.status === 'open', 'saved=' + save7.changed + ' assignee=' + tAfter7.assigneeId + ' (rrNext=' + elig0.ids[2] + ') badgeSync ' + bBefore7 + '→' + save7.badgeSync + ' (same task) settled=' + save7.badgeSettled + ' raw=' + rawAfter7.n + ' scopedOpen=' + cntAfter7.n + ' serverUnit="' + srvUB7.unit + '" serverAssignee=' + srvOut7.assigneeId);

  // ================= gate: unit change with no tickets to reassign =================
  // Edit C ('' -> UNIT1): no open tickets belong to C, so the reassign
  // moves nothing and the scoped open count does not move — the badge
  // must stay exactly put.
  const bBefore8 = (await badgeNow()).n;
  const save8 = await saveUserUnit(UC, UNIT1);
  const rawAfter8 = await badgeVal();
  const cntAfter8 = await scopedOpenCount();
  const srvUC8 = await serverRec('users', UC);
  check('V353-8 gate: edit requester C (no tickets) unit "" -> UNIT1 — server holds the new unit, badge UNCHANGED in the same task as the save', save8.changed === true && save8.toasts.some(function (m) { return m.indexOf('کاربر به‌روز شد.') >= 0; }) && save8.badgeSync === bBefore8 && cntAfter8.n === bBefore8 && srvUC8.found === true && srvUC8.unit === UNIT1, 'saved=' + save8.changed + ' badgeSync ' + bBefore8 + '→' + save8.badgeSync + ' (same task) settled=' + save8.badgeSettled + ' raw=' + rawAfter8.n + ' scopedOpen=' + cntAfter8.n + ' serverUnit=' + srvUC8.unit);

  // ================= gate: save with the unit unchanged =================
  // Edit A again but change only the last name (unit stays UNIT1): no
  // reassign runs and the scoped open count does not move — the badge
  // must stay exactly put.
  const bBefore9 = (await badgeNow()).n;
  await clearToastLog();
  const sync9 = await evj(`(function(){
    editUser(${J(UA)});
    document.getElementById('uLastName').value = 'تستی v353 (ویرایش دوم)';
    document.getElementById('userSaveBtn').click();
    var _b=document.getElementById('ticketBadge'); var _t=(_b.textContent||'').trim(); var _n=_t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({badgeSync: _n==='' ? 0 : parseInt(_n,10)});
  })()`);
  const saved9 = await waitFor(async () => {
    const u = await evj(`(function(){ var u=users.find(function(x){ return x.id===${J(UA)}; }); return JSON.stringify({ln: u ? (u.lastName||'') : ''}); })()`);
    return u.ln === 'تستی v353 (ویرایش دوم)';
  }, 15000, 'last-name-only save');
  await sleep(900);
  const rawAfter9 = await badgeVal();
  const cntAfter9 = await scopedOpenCount();
  const tl9 = await toastLog();
  check('V353-9 gate: last-name-only save (unit unchanged, no reassign) — saved, toast «کاربر به‌روز شد.», badge UNCHANGED in the same task as the save', saved9 === true && tl9.some(function (m) { return m.indexOf('کاربر به‌روز شد.') >= 0; }) && sync9.badgeSync === bBefore9 && cntAfter9.n === bBefore9, 'saved=' + saved9 + ' badgeSync ' + bBefore9 + '→' + sync9.badgeSync + ' (same task) raw=' + rawAfter9.n + ' scopedOpen=' + cntAfter9.n);

  // ================= back as sup: server-side proof + restore the grant =================
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for sup2');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svInFin = await serverRec('tickets', 'T-V353-IN');
  const svOutFin = await serverRec('tickets', 'T-V353-OUT');
  const svKeepFin = await serverRec('tickets', 'T-V353-KEEP');
  const svUAFin = await serverRec('users', UA);
  const svUBFin = await serverRec('users', UB);
  const svUCFin = await serverRec('users', UC);
  check('V353-10 server proof (as sup, full view): IN open/OP1, OUT open/not-OP1, KEEP open/OP1; users A/C on UNIT1, B unit-less', svInFin.found === true && svInFin.status === 'open' && svInFin.assigneeId === OP1 && svOutFin.found === true && svOutFin.status === 'open' && svOutFin.assigneeId !== OP1 && svKeepFin.found === true && svKeepFin.status === 'open' && svKeepFin.assigneeId === OP1 && svUAFin.found === true && svUAFin.unit === UNIT1 && svUBFin.found === true && svUBFin.unit === '' && svUCFin.found === true && svUCFin.unit === UNIT1, 'serverIN=' + svInFin.assigneeId + '/' + svInFin.status + ' serverOUT=' + svOutFin.assigneeId + '/' + svOutFin.status + ' serverKEEP=' + svKeepFin.assigneeId + '/' + svKeepFin.status + ' users A=' + svUAFin.unit + ' B="' + svUBFin.unit + '" C=' + svUCFin.unit);
  const ungrant = await evj(`(async function(){
    var e = admin.roster.find(function(r){ return r.id===${J(OP1)}; });
    if (!e) return JSON.stringify({ok:false, err:'no roster entry'});
    e.allowKeyEdit = false;
    var pushed = await pushRoster();
    return JSON.stringify({ok:true, pushed: pushed});
  })()`);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ungrantFx = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    return JSON.stringify({grant1: !!(r1 && r1.allowKeyEdit)});
  })()`);
  const op1b = await loginAs(OP1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  check('V353-11 grant restored: supervisor sets OP1 allowKeyEdit=false via pushRoster (server accepts); a fresh OP1 login carries no grant', ungrant.ok === true && ungrant.pushed === true && ungrantFx.grant1 === false && op1b.level === 'op' && op1b.roleId === 'role-op' && op1b.accountId === OP1 && op1b.allowKeyEdit === false, 'ungrant=' + JSON.stringify(ungrant) + ' resync=' + JSON.stringify(ungrantFx) + ' freshLoginGrant=' + op1b.allowKeyEdit);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Bulk-close KEEP (open -> closed) as OP1 — the v3.16 sibling path must
  // refresh the badge itself.
  const bBefore12 = (await badgeNow()).n;
  await clearToastLog();
  const bulk12 = await bulkClose(['T-V353-KEEP'], 'بسته شد — تست v353');
  await sleep(1500);
  const tAfter12 = await ticketState('T-V353-KEEP');
  const rawAfter12 = await badgeVal();
  const cntAfter12 = await scopedOpenCount();
  const tlog12 = await toastLog();
  check('V353-12 sibling bulk close still refreshes the badge: bulk-close KEEP (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk12.closed === 1 && tAfter12.found === true && tAfter12.status === 'closed' && !!tAfter12.closedAt && rawAfter12.n === bBefore12 - 1 && cntAfter12.n === bBefore12 - 1 && tlog12.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk12) + ' local=' + tAfter12.status + ' badge ' + bBefore12 + '→' + rawAfter12.n + ' (raw, no sync) scopedOpen=' + cntAfter12.n + ' toasts=' + JSON.stringify(tlog12));

  // ================= final badge agrees with the scoped open count (op1 scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  check('V353-13 final badge agrees with the scoped open count (op1 scope) and equals op1 baseline-1 (IN +1, OUT -1, C +0, no-change save +0, sibling bulk close -1)', fin.present === true && fin.n === cntF.n && fin.n === opBaseline - 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' opBaseline=' + opBaseline);
  note('badge arithmetic: baseline ' + opBaseline + ' +1 (V353-6 IN) -1 (V353-7 OUT) +0 (V353-8 C, no tickets) +0 (V353-9 no-change save) -1 (V353-12 sibling bulk close) = ' + (opBaseline - 1));
  check('V353-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ closeDrawers(); if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
  await sleep(400);
}

app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
