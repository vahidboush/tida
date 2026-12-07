// check-v358.js — v3.58 drivercheck (marker v3.58-TRIAGE-BADGES):
// aiApplyTriage() (v2/work/template-v2.html, ~line 14648) applies the AI
// triage suggestion — it can change the ticket's assigneeId via
// aiLastTriage.assigneeHint (roster lookup by name). Changing the assignee
// moves the ticket into/out of the current operator's scope (v2.16
// assignee rule: the assignee always sees their own ticket) — but the
// function ended with `store.save(); renderTicketDetail();
// renderTicketList(); toast(...)` and never called updateNotifBadges().
// Every sibling assignee/status path (take v3.50, refer v3.47/v3.49,
// bulkApply v3.34, detail save v3.38, reassign v3.53) refreshes the
// badges. This cycle adds the same updateNotifBadges() call after
// renderTicketList() in aiApplyTriage, with the marker comment; other
// behaviors and gates untouched. V358-7 (apply triage assigning the
// ticket to OP1) is the check that proves the bug pre-fix; V358-9
// (re-assign back to OP2) proves the reverse direction.
// HARNESS: the actor is a role-op operator (OP1, ALL_UNITS coverage).
// The fixture ticket has a unit-less requester (v2.17 — in no operator's
// coverage) and is assigned to OP2, so it is OUT of OP1's scope until
// the triage assigns it to OP1 (v2.16). The server delivers ALL tickets
// to an op view (no ticketsMineOnly), so the out-of-scope fixture IS in
// OP1's local snapshot — the driver calls aiApplyTriage() directly with
// a locally-set aiLastTriage (the real aiTriageCurrent() needs the AI
// server; the triage object is the exact shape it stores), the same way
// v350 proved its gate with a direct API take.
// NOTE on the reverse direction (V358-8): pre-fix it passes by
// coincidence — the stale badge (8, from the V358-6 miss) already equals
// the new count (8) after the ticket leaves scope, the same pattern as
// v356's reverse check. The decisive proof is V358-6 only.
// PULL TIMER: the 5s periodic pull is stopped (clearInterval +
// __v2PullTimer=null) after the OP1 login, so no background refresh can
// mask the stale badge; it is restarted at the end.
// SYNC READ: the decisive badge read is taken IN THE SAME JS task as
// the aiApplyTriage() call (aiApplyTriage is synchronous: it mutates
// the ticket + renders before returning).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.58).
// Writes v358-results.json + v358-console.log
// Usage: EXPECTED_VER=3.57 bash v2/driver/run-one.sh v358 check-v358.js profile-v358
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v358');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.58';
const LOG = OUT + '/v358-console.log';
const JSON_OUT = OUT + '/v358-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (triage target)
const OP2 = '2442925281'; // بهروز کریمی — role-op (fixture assignee)
const RQ = 'U-V358'; // unit-less requester (in no operator's coverage)
const TRI = 'T-V358-TRI'; // fixture ticket: open, assignee OP2, requester RQ
const SIB = 'T-V358-SIB'; // sibling bulk-close fixture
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

// Drive the REAL aiApplyTriage() and read the badge IN THE SAME JS task,
// before any async pull can run. aiApplyTriage is synchronous, so the
// badge must be right the moment it returns. aiLastTriage is set to the
// exact shape aiTriageCurrent() stores (categoryId/category/priority/
// assigneeHint); the driver sets it directly because the AI server call
// is out of scope for this badge check.
async function applyTriageSync(triage, ticketId) {
  await clearToastLog();
  return evj(`(function(){
    currentTicketId = ${J(ticketId)};
    aiLastTriage = ${J(triage)};
    aiApplyTriage();
    var b=document.getElementById('ticketBadge');
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    var tk=tickets.find(function(x){ return x.id===${J(ticketId)}; });
    return JSON.stringify({ok:true,
      badgeSync: n==='' ? 0 : parseInt(n,10),
      found: !!tk, status: tk ? tk.status : '', assigneeId: tk ? (tk.assigneeId||'') : '',
      categoryId: tk ? (tk.categoryId||'') : '', priority: tk ? (tk.priority||'') : '',
      inScope: tk ? inScopeTicket(tk) : false,
      scopedOpen: scopedTickets().filter(function(x){ return x.status==='new'||x.status==='open'||x.status==='pending'; }).length,
      toastsSameTask: (window.__toastLog || []).slice()});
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
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V358-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.58-TRIAGE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker356 = tpl.split('v3.56-IMPORT-BADGES').length - 1;
  const oldMarker355 = tpl.split('v3.55-MYUNIT-BADGES').length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V358-0 built HTML shows ' + EXPECTED_VER + '; v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V358-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside aiApplyTriage (between function aiApplyTriage and
  // the next top-level function), right next to its updateNotifBadges().
  // Pre-fix this is 0 — the marker check itself fails pre-fix, as
  // expected; V358-7/V358-9 are the bug proof.
  const atFn = tpl.indexOf('function aiApplyTriage(');
  const atEnd = tpl.indexOf('\n// پیش‌نویس هوش مصنوعی جاری را برمی‌گرداند.', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf('updateNotifBadges();', atFn) : -1;
  check('V358-0c marker v3.58-TRIAGE-BADGES once in template, inside aiApplyTriage (next to updateNotifBadges)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1000, 'markerTpl=' + markerCount + ' inAiApply=' + (m1 > atFn && m1 < atEnd) + ' updInAiApply=' + (u1 > atFn && u1 < atEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V358-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V358-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V358-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // Unit-less requester RQ (v2.17): in no operator's coverage. TRI is
  // open + assigned to OP2 + requested by RQ — out of OP1's scope until
  // a triage assigns it to OP1 (v2.16 assignee rule).
  await ev(`(function(){
    if (!users.some(function(u){ return u.id===${J(RQ)}; })) {
      users.push({ id: ${J(RQ)}, firstName: 'کاربر', lastName: 'بی‌واحد v358', nationalId: '6666666666', unit: '', ou: '', office: '', status: 'active' });
    }
    if (!tickets.some(function(t){ return t.id===${J(TRI)}; })) {
      tickets.push(normalizeTicket({ id: ${J(TRI)}, code: ${J(TRI)}, title: 'تیکت تستی v358 (تریاژ)', desc: 'فیکسچر درایور v358', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(RQ)}, assigneeId: ${J(OP2)}, createdAt: new Date().toISOString(), closedAt: '' }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var u=users.find(function(x){ return x.id===${J(RQ)}; });
    var t=tickets.find(function(x){ return x.id===${J(TRI)}; });
    return JSON.stringify({ user: !!u, userUnit: u ? (u.unit||'') : '?',
      tri: !!t, triStatus: t ? t.status : '', triAssignee: t ? (t.assigneeId||'') : '', triRequester: t ? (t.requesterId||'') : '' });
  })()`);
  const srvTri = await serverRec('tickets', TRI);
  const srvRq = await serverRec('users', RQ);
  check('V358-4 fixtures: unit-less requester RQ + TRI ticket (open, assignee OP2) on the server', ids.user === true && ids.userUnit === '' && ids.tri === true && ids.triStatus === 'open' && ids.triAssignee === OP2 && ids.triRequester === RQ && srvTri.found === true && srvTri.status === 'open' && srvTri.assigneeId === OP2 && srvTri.requesterId === RQ && srvRq.found === true && srvRq.unit === '', JSON.stringify({ local: ids, server: 'tri=' + srvTri.assigneeId + '/' + srvTri.status + ' rqUnit=' + srvRq.unit }));

  // ================= login as OP1; scope facts =================
  const op1 = await loginAs(OP1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for op1');
  // Stop the 5s periodic pull so no background refresh can mask the
  // stale badge in the bug steps (restarted at the end).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id===${J(RQ)}; });
    var t=tickets.find(function(x){ return x.id===${J(TRI)}; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      triFound: !!t, triInScope: t ? inScopeTicket(t) : null,
      triAssignee: t ? (t.assigneeId||'') : '', triStatus: t ? t.status : ''});
  })()`);
  const opBase = await badgeNow();
  const opCnt0 = await scopedOpenCount();
  check('V358-5 OP1 scope baseline: role-op, TRI found but OUT of scope (unit-less requester, assignee OP2); badge == scoped open count', op1.level === 'op' && op1.roleId === 'role-op' && op1.accountId === OP1 && scopeFx.scopeActive === true && scopeFx.userInScope === false && scopeFx.triFound === true && scopeFx.triInScope === false && scopeFx.triAssignee === OP2 && scopeFx.triStatus === 'open' && opBase.present === true && opBase.visible === true && opBase.n === opCnt0.n && opCnt0.n >= 1, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + opBase.n + ' scopedOpen=' + opCnt0.n);
  const base = opBase.n;

  // ================= THE BUG (apply triage assigning to OP1) =================
  // aiApplyTriage with assigneeHint 'نیما عسگری' (OP1): the ticket's
  // assignee becomes OP1, so it enters OP1's scope via the assignee rule
  // — scoped open count grows by 1; the badge is read IN THE SAME TASK
  // as the aiApplyTriage call: pre-fix it stays at the baseline (stale).
  const tri7 = await applyTriageSync({ categoryId: 'tc-software', category: 'نرم‌افزار', priority: 'high', assigneeHint: 'نیما عسگری' }, TRI);
  const tl7 = await toastLog();
  check('V358-6 THE BUG (triage): apply AI triage with assigneeHint OP1 — ticket lands assigned to OP1 + in scope, toast «پیشنهاد اعمال شد», ticket badge grows to the scoped open count in the SAME task as the apply', tri7.found === true && tri7.status === 'open' && tri7.assigneeId === OP1 && tri7.inScope === true && tri7.toastsSameTask.some(function (m) { return m.indexOf('پیشنهاد اعمال شد') >= 0; }) && tri7.badgeSync === tri7.scopedOpen && tri7.scopedOpen === base + 1, 'badgeSync ' + base + '→' + tri7.badgeSync + ' (same task) scopedOpen=' + tri7.scopedOpen + ' assignee=' + tri7.assigneeId + ' toastsSameTask=' + JSON.stringify(tri7.toastsSameTask) + ' toastsLater=' + JSON.stringify(tl7));
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvTri7 = await serverRec('tickets', TRI);
  check('V358-7 server proof: TRI is assigned to OP1 on the server', srvTri7.found === true && srvTri7.status === 'open' && srvTri7.assigneeId === OP1, 'server=' + srvTri7.assigneeId + '/' + srvTri7.status);

  // ================= reverse (triage back to OP2) =================
  // Apply triage again with assigneeHint 'بهروز کریمی' (OP2): the ticket
  // leaves OP1's scope — scoped open count drops back to the baseline;
  // same-task read again — pre-fix the badge stays at baseline+1.
  const tri9 = await applyTriageSync({ categoryId: 'tc-software', category: 'نرم‌افزار', priority: 'high', assigneeHint: 'بهروز کریمی' }, TRI);
  const tl9 = await toastLog();
  check('V358-8 reverse (triage to OP2): apply AI triage with assigneeHint OP2 — ticket lands assigned to OP2 + out of scope, ticket badge drops back to the baseline in the SAME task as the apply', tri9.found === true && tri9.status === 'open' && tri9.assigneeId === OP2 && tri9.inScope === false && tri9.badgeSync === tri9.scopedOpen && tri9.scopedOpen === base, 'badgeSync ' + (base + 1) + '→' + tri9.badgeSync + ' (same task) scopedOpen=' + tri9.scopedOpen + ' assignee=' + tri9.assigneeId + ' toasts=' + JSON.stringify(tl9));
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvTri9 = await serverRec('tickets', TRI);
  check('V358-9 server proof: TRI is assigned to OP2 on the server', srvTri9.found === true && srvTri9.status === 'open' && srvTri9.assigneeId === OP2, 'server=' + srvTri9.assigneeId + '/' + srvTri9.status);

  // ================= gate: triage with no assigneeHint =================
  // Apply triage with only category + priority (no assigneeHint): the
  // assignee stays OP2 and the scope does not move — the badge must stay
  // exactly put in the same task.
  const bBefore11 = (await badgeNow()).n;
  const gate = await applyTriageSync({ categoryId: 'tc-network', category: 'شبکه', priority: 'low' }, TRI);
  const cnt11 = await scopedOpenCount();
  check('V358-10 gate: apply triage with NO assigneeHint (category + priority only) — assignee stays OP2, scope unchanged, badge UNCHANGED in the same task as the apply', gate.found === true && gate.assigneeId === OP2 && gate.inScope === false && gate.categoryId === 'tc-network' && gate.priority === 'low' && gate.badgeSync === bBefore11 && cnt11.n === bBefore11, 'badgeSync ' + bBefore11 + '→' + gate.badgeSync + ' (same task) scopedOpen=' + cnt11.n + ' assignee=' + gate.assigneeId + ' cat=' + gate.categoryId + ' prio=' + gate.priority);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Create SIB open, assigned to OP1 (in scope via the assignee rule),
  // let the pull refresh the badge (+1), then bulk-close it as OP1 — the
  // v3.16 sibling path must refresh the badge itself.
  await ev(`(function(){
    if (!tickets.some(function(t){ return t.id===${J(SIB)}; })) {
      tickets.push(normalizeTicket({ id: ${J(SIB)}, code: ${J(SIB)}, title: 'تیکت تستی v358 (خواهر)', desc: 'فیکسچر درایور v358', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: new Date().toISOString(), closedAt: '' }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const bBefore12 = (await badgeNow()).n;
  const cntBefore12 = await scopedOpenCount();
  await clearToastLog();
  const bulk12 = await bulkClose([SIB], 'بسته شد — تست v358');
  await sleep(1500);
  const tAfter12 = await ticketState(SIB);
  const rawAfter12 = await badgeVal();
  const cntAfter12 = await scopedOpenCount();
  const tlog12 = await toastLog();
  check('V358-11 sibling bulk close still refreshes the badge: bulk-close SIB (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk12.closed === 1 && tAfter12.found === true && tAfter12.status === 'closed' && !!tAfter12.closedAt && bBefore12 === cntBefore12.n && bBefore12 === base + 1 && rawAfter12.n === bBefore12 - 1 && cntAfter12.n === bBefore12 - 1 && tlog12.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk12) + ' local=' + tAfter12.status + ' badge ' + bBefore12 + '→' + rawAfter12.n + ' (raw, no sync) scopedOpen=' + cntAfter12.n + ' toasts=' + JSON.stringify(tlog12));

  // ================= final badge agrees with the scoped open count =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  const srvSibFin = await serverRec('tickets', SIB);
  check('V358-12 final badge agrees with the scoped open count and equals the baseline (triage to OP1 +1, triage to OP2 -1, gate +0, sibling bulk close -1 after +1 SIB fixture); SIB closed on the server', fin.present === true && fin.n === cntF.n && fin.n === base && srvSibFin.found === true && srvSibFin.status === 'closed', 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + base + ' serverSIB=' + srvSibFin.status);
  note('badge arithmetic: baseline ' + base + ' +1 (V358-6 triage to OP1) -1 (V358-8 triage to OP2) +0 (V358-10 gate) -1 (V358-11 sibling bulk close, after +1 SIB fixture) = ' + base);
  check('V358-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
