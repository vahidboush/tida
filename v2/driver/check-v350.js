// check-v350.js — v3.50 drivercheck (marker v3.50-TAKE-BADGES):
// «ارجاع به من» (ticketTakeByMe, v3.11) and «ارجاع انتخاب‌شده‌ها به من»
// (ticketBulkTakeByMe, v3.14) never called updateNotifBadges(): after a
// take they saved + re-rendered the ticket list + toasted and returned —
// while every sibling status path (resolve, reopen, bulk close/reopen/
// resolve, bulkApply, detail save, merge, refer, setup ticket, resreq
// decide/register, trash restore, ablagh confirm/cut) refreshes the
// badges. A take pulls the ticket INTO the taker's scope: an unassigned
// ticket whose requester is outside the taker's coverage (v2.17 — a
// unit-less requester is in no operator's coverage) is invisible to them
// until the take makes them its assignee (v2.16 assignee rule), so the
// scoped open count grows by 1 per taken ticket (status new -> open is
// counted either way — the badge counts new/open/pending). This cycle
// adds the same updateNotifBadges() call to both take paths, right after
// renderTicketList() (one save + one render + badge refresh).
// NOTE on the harness: the taker is a role-op operator (OP1, ALL_UNITS
// coverage). The server delivers ALL tickets to an op view (no
// ticketsMineOnly), so an out-of-scope unassigned fixture IS in OP1's
// local snapshot while inScopeTicket() is false for it — the take button
// never renders for it in the list (the list is scope-filtered), so the
// driver calls ticketTakeByMe()/ticketBulkTakeByMe() directly, the same
// way v349 proved its gate with a direct API refer. A role-net taker
// cannot be used: the server tombstones out-of-scope tickets for
// ticketsMineOnly views, so the fixture would not be in their snapshot
// at all. The badge is read RAW (no manual sync) after each take — a
// missing refresh is caught. Server-side proof is the standard one:
// op/net carry tickets.manage by default (roles.go — the per-person
// permission resolution defaults op/net to yes), so the takes and the
// bulk close persist via state sync and are asserted as sup in V350-13.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.50).
// Writes v350-results.json + v350-console.log
// Usage: bash v2/driver/run-one.sh v350 check-v350.js profile-v350 [EXPECTED_VER=3.50]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v350');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.50';
const LOG = OUT + '/v350-console.log';
const JSON_OUT = OUT + '/v350-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (taker)
const OP2 = '2442925281'; // بهروز کریمی — role-op (other assignee for GATE)
const NET2 = '3640751744'; // الهه زارعی — role-net
const GUEST = '7950095938'; // ساسان رحیمی — role-guest (no take permission)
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'',
      origin:t.origin||'', categoryId:t.categoryId||'', priority:t.priority||'',
      assigneeId:t.assigneeId||'', solution:t.solution||'', closedAt:t.closedAt||'',
      resolvedAt:t.resolvedAt||'', requesterId:t.requesterId||'', inScope: inScopeTicket(t), canTake: canTakeTicket(t)});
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
      requesterId:d.requesterId||'', unit:d.unit||'', solution:d.solution||'', resolvedAt:d.resolvedAt||''});
  })()`);
}

// Toast interception: the map view (topomap, the default view) calls
// supOnly() on every renderAll, so as a non-sup user its toast overwrites
// the action toast ~30ms later. #toast text is therefore unreliable for
// the op1 steps — the intercepted log records every toast() call.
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
async function urgentVal() {
  return evj(`(function(){
    var b=document.getElementById('headUrgentBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function scopedOpenCount() {
  return evj(`(function(){
    var n=scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length;
    return JSON.stringify({n:n});
  })()`);
}

// Direct take calls (the take button never renders for an out-of-scope
// ticket — the list is scope-filtered — so the driver calls the function,
// the same way v349 proved its gate with a direct API refer).
async function takeOne(id) {
  return evj(`(function(){
    var t=tickets.find(function(x){ return x.id===${J(id)}; });
    if(!t) return JSON.stringify({found:false, ret:false});
    var r=ticketTakeByMe(t);
    return JSON.stringify({found:true, ret:r, status:t.status, assigneeId:t.assigneeId||'', inScope: inScopeTicket(t)});
  })()`);
}
async function bulkTake(ids) {
  return evj(`(function(){
    ticketBulkSel.clear();
    ${J(ids)}.forEach(function(id){ ticketBulkSel.add(id); });
    var n=ticketBulkTakeByMe();
    return JSON.stringify({taken:n});
  })()`);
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
  // Intercept toast() for the op1 steps (see toastLog() above).
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V350-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.50-TAKE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  // One marker call inside ticketTakeByMe (before ticketBulkTakeByMe) and
  // one inside ticketBulkTakeByMe (before ticketBulkClose).
  const takeFn = tpl.indexOf('function ticketTakeByMe');
  const bulkTakeFn = tpl.indexOf('function ticketBulkTakeByMe');
  const bulkCloseFn = tpl.indexOf('function ticketBulkClose');
  const m1 = takeFn >= 0 ? tpl.indexOf(marker, takeFn) : -1;
  const m2 = bulkTakeFn >= 0 ? tpl.indexOf(marker, bulkTakeFn) : -1;
  const u1 = takeFn >= 0 ? tpl.indexOf('updateNotifBadges();', takeFn) : -1;
  const u2 = bulkTakeFn >= 0 ? tpl.indexOf('updateNotifBadges();', bulkTakeFn) : -1;
  check('V350-0 built HTML shows ' + EXPECTED_VER + ' + take-badges marker twice in template (once in ticketTakeByMe, once in ticketBulkTakeByMe, each next to updateNotifBadges); v3.49 marker once, v3.47 twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 2 && oldMarker349 === 1 && oldMarker347 === 2 && takeFn > 0 && bulkTakeFn > takeFn && bulkCloseFn > bulkTakeFn && m1 > takeFn && m1 < bulkTakeFn && m2 > bulkTakeFn && m2 < bulkCloseFn && u1 > takeFn && u1 < bulkTakeFn && u2 > bulkTakeFn && u2 < bulkCloseFn && Math.abs(m1 - u1) < 400 && Math.abs(m2 - u2) < 400, 'markerTpl=' + markerCount + ' old349=' + oldMarker349 + ' old347=' + oldMarker347 + ' takeUpd=' + (u1 > takeFn && u1 < bulkTakeFn) + ' bulkUpd=' + (u2 > bulkTakeFn && u2 < bulkCloseFn));
  check('V350-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V350-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V350-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    var n2=(admin.roster||[]).find(function(r){ return r.id===${J(NET2)}; });
    return JSON.stringify({o1: r1 ? r1.roleId||'' : '', o2: r2 ? r2.roleId||'' : '', n2: n2 ? n2.roleId||'' : ''});
  })()`);
  check('V350-3 roster synced (14 entries) + OP1/OP2 are role-op, NET2 role-net', ros === true && ops.o1 === 'role-op' && ops.o2 === 'role-op' && ops.n2 === 'role-net', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2 + ' net2=' + ops.n2);

  // ================= fixtures (as sup) =================
  // Unit-less requester (v2.17): in no operator's coverage, so a ticket of
  // theirs is in an op's scope ONLY once assigned to that op (v2.16).
  // TAKE/TAKE2: new + unassigned + unit-less requester (the bug case).
  // INSCOPE: new + unassigned but requested BY OP1 — in scope already
  // (no users[] entry for the op id, so the requester fall-through is
  // in-scope; the take must NOT move the badge). GATE: assigned to OP2
  // (not takeable). RESOLVED: resolved + unassigned (not takeable).
  await ev(`(function(){
    if (!users.some(function(u){ return u.id==='U-V350'; })) {
      users.push({ id: 'U-V350', firstName: 'کاربر', lastName: 'بی‌واحد v350', nationalId: '0000000000', unit: '', ou: '', office: '', status: 'active' });
    }
    var mk = function(id, type, prio, status, assignee, requester){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v350 (' + id + ')', desc: 'فیکسچر درایور v350', type: type, categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: requester, assigneeId: assignee, createdAt: new Date().toISOString() })); } };
    mk('T-V350-TAKE', 'incident', 'high', 'new', '', 'U-V350');
    mk('T-V350-TAKE2', 'incident', 'medium', 'new', '', 'U-V350');
    mk('T-V350-INSCOPE', 'incident', 'medium', 'new', '', ${J(OP1)});
    mk('T-V350-GATE', 'incident', 'medium', 'open', ${J(OP2)}, 'U-V350');
    mk('T-V350-RESOLVED', 'incident', 'medium', 'resolved', '', 'U-V350');
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V350'; });
    return JSON.stringify({ take: tickets.some(function(t){ return t.id==='T-V350-TAKE'; }), take2: tickets.some(function(t){ return t.id==='T-V350-TAKE2'; }),
      inscope: tickets.some(function(t){ return t.id==='T-V350-INSCOPE'; }), gate: tickets.some(function(t){ return t.id==='T-V350-GATE'; }),
      resolved: tickets.some(function(t){ return t.id==='T-V350-RESOLVED'; }),
      user: !!u, userUnit: u ? (u.unit||'') : '?' });
  })()`);
  const srvTake = await serverRec('tickets', 'T-V350-TAKE');
  const srvTake2 = await serverRec('tickets', 'T-V350-TAKE2');
  const srvInscope = await serverRec('tickets', 'T-V350-INSCOPE');
  const srvGate = await serverRec('tickets', 'T-V350-GATE');
  const srvResolved = await serverRec('tickets', 'T-V350-RESOLVED');
  const srvUser = await serverRec('users', 'U-V350');
  check('V350-4 fixtures: unit-less requester U-V350 + TAKE/TAKE2/INSCOPE/GATE/RESOLVED tickets on the server', ids.take === true && ids.take2 === true && ids.inscope === true && ids.gate === true && ids.resolved === true && ids.user === true && ids.userUnit === '' && srvTake.found === true && srvTake.assigneeId === '' && srvTake.status === 'new' && srvTake2.found === true && srvTake2.assigneeId === '' && srvTake2.status === 'new' && srvInscope.found === true && srvInscope.assigneeId === '' && srvInscope.status === 'new' && srvGate.found === true && srvGate.assigneeId === OP2 && srvGate.status === 'open' && srvResolved.found === true && srvResolved.assigneeId === '' && srvResolved.status === 'resolved' && srvUser.found === true && srvUser.unit === '', JSON.stringify({ local: ids, server: 'take=' + srvTake.assigneeId + '/' + srvTake.status + ' take2=' + srvTake2.assigneeId + '/' + srvTake2.status + ' inscope=' + srvInscope.assigneeId + '/' + srvInscope.status + ' gate=' + srvGate.assigneeId + '/' + srvGate.status + ' resolved=' + srvResolved.assigneeId + '/' + srvResolved.status }));
  // Sup baseline (fixtures already saved; nothing below changes a status
  // as sup, so the sup badge is only noted, not asserted at the end).
  const supBaseline = (await badgeNow()).n;
  const supCnt0 = await scopedOpenCount();
  note('sup baseline: badge=' + supBaseline + ' scopedOpen=' + supCnt0.n);

  // ================= login as the op taker; scope facts =================
  const op1 = await loginAs(OP1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for op1');
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V350'; });
    var tT=tickets.find(function(x){ return x.id==='T-V350-TAKE'; });
    var tT2=tickets.find(function(x){ return x.id==='T-V350-TAKE2'; });
    var tI=tickets.find(function(x){ return x.id==='T-V350-INSCOPE'; });
    var tG=tickets.find(function(x){ return x.id==='T-V350-GATE'; });
    var tR=tickets.find(function(x){ return x.id==='T-V350-RESOLVED'; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      takeFound: !!tT, take2Found: !!tT2, inscopeFound: !!tI, gateFound: !!tG, resolvedFound: !!tR,
      takeInScope: tT ? inScopeTicket(tT) : null, take2InScope: tT2 ? inScopeTicket(tT2) : null,
      inscopeInScope: tI ? inScopeTicket(tI) : null, gateInScope: tG ? inScopeTicket(tG) : null, resolvedInScope: tR ? inScopeTicket(tR) : null,
      canTakeTake: tT ? canTakeTicket(tT) : null, canTakeTake2: tT2 ? canTakeTicket(tT2) : null,
      canTakeInscope: tI ? canTakeTicket(tI) : null, canTakeGate: tG ? canTakeTicket(tG) : null, canTakeResolved: tR ? canTakeTicket(tR) : null});
  })()`);
  const opBase = await badgeNow();
  const opUrgBase = await urgentVal();
  const opCnt0 = await scopedOpenCount();
  const opBaseline = opBase.n;
  const opUrgBaseline = opUrgBase.n;
  check('V350-5 op1 scope baseline (unit-less requester out of coverage; all 5 fixtures in the op local snapshot — op view delivers all tickets — but only INSCOPE is in scope; TAKE/TAKE2/INSCOPE takeable, GATE/RESOLVED not; badge == scoped open count)', op1.level === 'op' && op1.roleId === 'role-op' && op1.accountId === OP1 && scopeFx.scopeActive === true && scopeFx.userInScope === false && scopeFx.takeFound === true && scopeFx.take2Found === true && scopeFx.inscopeFound === true && scopeFx.gateFound === true && scopeFx.resolvedFound === true && scopeFx.takeInScope === false && scopeFx.take2InScope === false && scopeFx.inscopeInScope === true && scopeFx.gateInScope === false && scopeFx.resolvedInScope === false && scopeFx.canTakeTake === true && scopeFx.canTakeTake2 === true && scopeFx.canTakeInscope === true && scopeFx.canTakeGate === false && scopeFx.canTakeResolved === false && opBase.present === true && opBase.visible === true && opBase.n === opCnt0.n && opCnt0.n >= 1 && opUrgBase.present === true, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + opBase.n + ' scopedOpen=' + opCnt0.n + ' urgent=' + opUrgBase.n);

  // ================= THE BUG: single take pulls the ticket into scope =================
  // After the take the ticket is assigned to OP1 (assignee rule) and open,
  // so the scoped open count grows by 1 — and TAKE is incident/high, so the
  // header urgent badge grows by 1 too. Both must move WITHOUT manual sync.
  await clearToastLog();
  const take1 = await takeOne('T-V350-TAKE');
  await sleep(2000);
  const tAfter6 = await ticketState('T-V350-TAKE');
  const rawAfter6 = await badgeVal(); // take now refreshes the badge itself — raw read must already be baseline+1.
  const urgAfter6 = await urgentVal();
  const cntAfter6 = await scopedOpenCount();
  const tlog6 = await toastLog();
  check('V350-6 THE BUG: single take («ارجاع به من») — ticket enters op1 scope (assignee OP1, status new->open, inScope true), ticket badge +1 AND header urgent badge +1 WITHOUT manual sync, toast «تیکت به شما ارجاع شد»', take1.found === true && take1.ret === true && take1.status === 'open' && take1.assigneeId === OP1 && take1.inScope === true && tAfter6.found === true && tAfter6.assigneeId === OP1 && tAfter6.status === 'open' && tAfter6.inScope === true && rawAfter6.n === opBaseline + 1 && cntAfter6.n === opBaseline + 1 && urgAfter6.n === opUrgBaseline + 1 && tlog6.some(function (m) { return m.indexOf('تیکت به شما ارجاع شد') >= 0; }), 'take=' + JSON.stringify(take1) + ' local=' + tAfter6.assigneeId + '/' + tAfter6.status + '/inScope=' + tAfter6.inScope + ' badge ' + opBaseline + '→' + rawAfter6.n + ' (raw, no sync) urgent ' + opUrgBaseline + '→' + urgAfter6.n + ' scopedOpen=' + cntAfter6.n + ' toasts=' + JSON.stringify(tlog6));

  // ================= bulk take: one takeable + one skipped =================
  await clearToastLog();
  const bBefore7 = (await badgeNow()).n;
  const bulk7 = await bulkTake(['T-V350-TAKE2', 'T-V350-GATE']);
  await sleep(2000);
  const tTake2After = await ticketState('T-V350-TAKE2');
  const tGateAfter = await ticketState('T-V350-GATE');
  const rawAfter7 = await badgeVal();
  const cntAfter7 = await scopedOpenCount();
  const tlog7 = await toastLog();
  check('V350-7 bulk take («ارجاع انتخاب‌شده‌ها به من», TAKE2 + GATE) — taken 1, skipped 1 (GATE assigned to OP2); TAKE2 assigned to OP1 + open + in scope, GATE unchanged; badge +1 WITHOUT manual sync; toast «۱ تیکت به شما ارجاع شد» + «۱ تیکت رد شد»', bulk7.taken === 1 && tTake2After.found === true && tTake2After.assigneeId === OP1 && tTake2After.status === 'open' && tTake2After.inScope === true && tGateAfter.found === true && tGateAfter.assigneeId === OP2 && tGateAfter.status === 'open' && rawAfter7.n === bBefore7 + 1 && cntAfter7.n === bBefore7 + 1 && tlog7.some(function (m) { return m.indexOf('۱ تیکت به شما ارجاع شد') >= 0; }) && tlog7.some(function (m) { return m.indexOf('۱ تیکت رد شد') >= 0; }), 'bulk=' + JSON.stringify(bulk7) + ' take2=' + tTake2After.assigneeId + '/' + tTake2After.status + '/inScope=' + tTake2After.inScope + ' gate=' + tGateAfter.assigneeId + '/' + tGateAfter.status + ' badge ' + bBefore7 + '→' + rawAfter7.n + ' (raw, no sync) scopedOpen=' + cntAfter7.n + ' toasts=' + JSON.stringify(tlog7));

  // ================= in-scope take: badge must NOT move =================
  // INSCOPE was already in scope (requester fall-through), so taking it
  // changes no scoped count — the badge must stay exactly where it was.
  await clearToastLog();
  const bBefore8 = (await badgeNow()).n;
  const take8 = await takeOne('T-V350-INSCOPE');
  await sleep(1500);
  const tAfter8 = await ticketState('T-V350-INSCOPE');
  const rawAfter8 = await badgeVal();
  const cntAfter8 = await scopedOpenCount();
  const tlog8 = await toastLog();
  check('V350-8 in-scope take — ticket already in op1 scope, assignee OP1 + open, badge UNCHANGED without manual sync, toast «تیکت به شما ارجاع شد»', take8.found === true && take8.ret === true && take8.status === 'open' && take8.assigneeId === OP1 && tAfter8.found === true && tAfter8.assigneeId === OP1 && tAfter8.status === 'open' && rawAfter8.n === bBefore8 && cntAfter8.n === bBefore8 && tlog8.some(function (m) { return m.indexOf('تیکت به شما ارجاع شد') >= 0; }), 'take=' + JSON.stringify(take8) + ' local=' + tAfter8.assigneeId + '/' + tAfter8.status + ' badge ' + bBefore8 + '→' + rawAfter8.n + ' (raw, no sync) scopedOpen=' + cntAfter8.n + ' toasts=' + JSON.stringify(tlog8));

  // ================= negatives: assigned / resolved cannot be taken =================
  await clearToastLog();
  const bBefore9 = (await badgeNow()).n;
  const negGate = await takeOne('T-V350-GATE');
  const negResolved = await takeOne('T-V350-RESOLVED');
  const bulkNeg = await bulkTake(['T-V350-GATE']);
  await sleep(1200);
  const tGate9 = await ticketState('T-V350-GATE');
  const tResolved9 = await ticketState('T-V350-RESOLVED');
  const rawAfter9 = await badgeVal();
  const cntAfter9 = await scopedOpenCount();
  const tlog9 = await toastLog();
  check('V350-9 negatives: take on GATE (assigned to OP2) and on RESOLVED both return false, assignees/statuses unchanged; bulk take of only GATE takes 0 and toasts «۰ تیکت»; badge unchanged, no take toast for the single attempts', negGate.ret === false && negResolved.ret === false && bulkNeg.taken === 0 && tGate9.assigneeId === OP2 && tGate9.status === 'open' && tResolved9.assigneeId === '' && tResolved9.status === 'resolved' && rawAfter9.n === bBefore9 && cntAfter9.n === bBefore9 && !tlog9.some(function (m) { return m.indexOf('تیکت به شما ارجاع شد') >= 0 && m.indexOf('۰ تیکت') < 0; }) && tlog9.some(function (m) { return m.indexOf('۰ تیکت به شما ارجاع شد') >= 0; }), 'gateTake=' + JSON.stringify(negGate) + ' resolvedTake=' + JSON.stringify(negResolved) + ' bulk=' + JSON.stringify(bulkNeg) + ' gate=' + tGate9.assigneeId + '/' + tGate9.status + ' resolved=' + tResolved9.assigneeId + '/' + tResolved9.status + ' badge ' + bBefore9 + '→' + rawAfter9.n + ' toasts=' + JSON.stringify(tlog9));

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Bulk-close INSCOPE (open -> closed), so the scoped open count drops
  // by 1 — the v3.16 sibling path must refresh the badge itself.
  const bBefore10 = (await badgeNow()).n;
  await clearToastLog();
  const bulk10 = await bulkClose(['T-V350-INSCOPE'], 'بسته شد — تست v350');
  await sleep(1500);
  const tAfter10 = await ticketState('T-V350-INSCOPE');
  const rawAfter10 = await badgeVal();
  const cntAfter10 = await scopedOpenCount();
  const tlog10 = await toastLog();
  check('V350-10 sibling bulk close still refreshes the badge: bulk-close INSCOPE (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk10.closed === 1 && tAfter10.found === true && tAfter10.status === 'closed' && !!tAfter10.closedAt && rawAfter10.n === bBefore10 - 1 && cntAfter10.n === bBefore10 - 1 && tlog10.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk10) + ' local=' + tAfter10.status + ' badge ' + bBefore10 + '→' + rawAfter10.n + ' (raw, no sync) scopedOpen=' + cntAfter10.n + ' toasts=' + JSON.stringify(tlog10));

  // ================= final badge agrees with the scoped open count (op1 scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  check('V350-11 final badge agrees with the scoped open count (op1 scope) and equals op1 baseline+1 (two out-of-scope takes pulled tickets in, bulk close took one back)', fin.present === true && fin.n === cntF.n && fin.n === opBaseline + 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' opBaseline=' + opBaseline);
  note('badge arithmetic: baseline ' + opBaseline + ' +1 (V350-6 take) +1 (V350-7 bulk take) +0 (V350-8 in-scope take) +0 (V350-9 negatives) -1 (V350-10 bulk close) = ' + (opBaseline + 1));

  // ================= role gate: a guest cannot take =================
  const guest = await loginAs(GUEST, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const bBefore12 = (await badgeNow()).n;
  const guestGate = await evj(`(function(){
    var r1 = ticketTakeByMe({id:'T-V350-GUEST-SYN', assigneeId: ${J(OP2)}, status: 'open'});
    var r2 = ticketTakeByMe({id:'T-V350-GUEST-SYN2', assigneeId: '', status: 'resolved'});
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      canTakeAssigned: canTakeTicket({assigneeId: ${J(OP2)}, status: 'open'}),
      canTakeResolved: canTakeTicket({assigneeId: '', status: 'resolved'}),
      takeAssigned: r1, takeResolved: r2});
  })()`);
  await sleep(800);
  const bAfter12 = await badgeVal();
  check('V350-12 role gate negative: guest (role-guest, level op) — canTakeTicket() false for an assigned ticket and for a resolved ticket, ticketTakeByMe() returns false for both, badge unchanged', guest.level === 'op' && guest.roleId === 'role-guest' && guest.accountId === GUEST && guestGate.canTakeAssigned === false && guestGate.canTakeResolved === false && guestGate.takeAssigned === false && guestGate.takeResolved === false && bAfter12.n === bBefore12, 'guest=' + JSON.stringify(guest) + ' gate=' + JSON.stringify(guestGate) + ' badge ' + bBefore12 + '→' + bAfter12.n);

  // ================= back as sup: server-side proof =================
  // Op/net carry tickets.manage by default (roles.go per-person
  // permission resolution), so the takes and the bulk close persist via
  // state sync — asserted as sup with the full view.
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for sup2');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svTakeFin = await serverRec('tickets', 'T-V350-TAKE');
  const svTake2Fin = await serverRec('tickets', 'T-V350-TAKE2');
  const svInscopeFin = await serverRec('tickets', 'T-V350-INSCOPE');
  const svGateFin = await serverRec('tickets', 'T-V350-GATE');
  const svResolvedFin = await serverRec('tickets', 'T-V350-RESOLVED');
  check('V350-13 server proof (as sup, full view): both taken tickets are assigned to OP1 and open, INSCOPE is assigned to OP1 and closed (bulk close persisted), GATE still assigned to OP2/open, RESOLVED untouched', svTakeFin.found === true && svTakeFin.assigneeId === OP1 && svTakeFin.status === 'open' && svTake2Fin.found === true && svTake2Fin.assigneeId === OP1 && svTake2Fin.status === 'open' && svInscopeFin.found === true && svInscopeFin.assigneeId === OP1 && svInscopeFin.status === 'closed' && svGateFin.found === true && svGateFin.assigneeId === OP2 && svGateFin.status === 'open' && svResolvedFin.found === true && svResolvedFin.assigneeId === '' && svResolvedFin.status === 'resolved', 'serverTAKE=' + svTakeFin.assigneeId + '/' + svTakeFin.status + ' serverTAKE2=' + svTake2Fin.assigneeId + '/' + svTake2Fin.status + ' serverINSCOPE=' + svInscopeFin.assigneeId + '/' + svInscopeFin.status + ' serverGATE=' + svGateFin.assigneeId + '/' + svGateFin.status + ' serverRESOLVED=' + svResolvedFin.assigneeId + '/' + svResolvedFin.status);
  check('V350-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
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
