// check-v349.js — v3.49 drivercheck (marker v3.49-TIMELINE-REFER-BADGES):
// The inline refer in the chat thread (bindTimelineThreadActions) never
// called updateNotifBadges(): after a successful POST /api/tickets/{id}/refer
// it toasted, awaited aiPullNow(), re-rendered the timeline + ticket list
// and returned — while the sibling confirm/cut branch in the SAME function
// calls updateNotifBadges() after its render, and both v3.47 refer paths
// (bindReferTicketBox single refer, ticketBulkRefer bulk refer) do too.
// A refer moves the ticket out of the referrer's scope when it was visible
// ONLY via the assignee rule (v2.16-REFER-SCOPE) — a net/sw expert sees a
// ticket assigned to them even when its requester is outside their coverage
// (v2.17: a requester with no unit/ou/office is in no operator's coverage).
// Referring it away (assigneeId changes, status stays open) drops the scoped
// open count by 1, but the badge stayed stale until the next reload/refresh.
// This cycle adds the same updateNotifBadges() call to the inline timeline
// refer branch, right after renderTicketList() (one pull + one render +
// badge refresh). Sibling paths (confirm/cut, single + bulk refer) are NOT
// touched — confirm/cut is re-verified as a still-green sibling below.
// NOTE on the harness: the server filters /api/state + /api/records per
// role (SEC-v2: role-net sees only its own tickets, and a live record
// outside the caller's view is delivered as a tombstone, so the client
// drops it instead of keeping a stale copy). After an out-of-scope refer,
// the ticket is therefore GONE from the referrer's local snapshot
// (found:false) — the driver asserts the drop + badge delta as net1, and
// the server-side assignee (NET2) as sup afterwards. The in-scope refer
// (requester == net1, v2.52) stays in the snapshot with the new assignee.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.49).
// Writes v349-results.json + v349-console.log
// Usage: bash v2/driver/run-one.sh v349 check-v349.js profile-v349 [EXPECTED_VER=3.49]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v349');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.49';
const LOG = OUT + '/v349-console.log';
const JSON_OUT = OUT + '/v349-results.json';
const NET1 = '1753895707'; // مریم رستمی — role-net (referrer)
const NET2 = '3640751744'; // الهه زارعی — role-net (refer destination)
const GUEST = '7950095938'; // ساسان رحیمی — role-guest (no refer permission)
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
      resolvedAt:t.resolvedAt||'', requesterId:t.requesterId||''});
  })()`);
}

// Server-side state of one record (proves the change pushed, not a local mutation).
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
// the net1 steps — the intercepted log records every toast() call.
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

// ================= timeline (chat thread) helpers =================
async function openTimeline(pid) {
  await ev(`(function(){ openPersonTimeline(${J(pid)}); return 'ok'; })()`);
  await sleep(900);
}
async function tlRowState(tid) {
  return evj(`(function(){
    var btn=document.querySelector('[data-tl-refer="' + ${J(tid)} + '"]');
    var sel=document.querySelector('[data-refer-to="' + ${J(tid)} + '"]');
    var cnf=document.querySelector('[data-tl-confirm="' + ${J(tid)} + '"]');
    var cut=document.querySelector('[data-tl-cut="' + ${J(tid)} + '"]');
    return JSON.stringify({referBtn: !!btn, sel: !!sel,
      opts: sel ? Array.from(sel.options).map(function(o){ return o.value; }) : [],
      confirmBtn: !!cnf, cutBtn: !!cut});
  })()`);
}
async function tlRefer(tid, toId) {
  await clearToastLog();
  await ev(`(function(){
    var s=document.querySelector('[data-refer-to="' + ${J(tid)} + '"]'); if(s) s.value=${J(toId)};
    var b=document.querySelector('[data-tl-refer="' + ${J(tid)} + '"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(3000);
}
async function tlReferNoDest(tid) {
  await clearToastLog();
  await ev(`(function(){
    var s=document.querySelector('[data-refer-to="' + ${J(tid)} + '"]'); if(s) s.value='';
    var b=document.querySelector('[data-tl-refer="' + ${J(tid)} + '"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
}
async function tlConfirm(tid) {
  await clearToastLog();
  await ev(`(function(){ var b=document.querySelector('[data-tl-confirm="' + ${J(tid)} + '"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(3000);
}
// Direct server-side refer attempt (proves the permission gate, not just the hidden button).
async function apiRefer(tid, toId) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/tickets/' + encodeURIComponent(${J(tid)}) + '/refer', { method: 'POST', body: JSON.stringify({ token: admin.token, toId: ${J(toId)}, note: '' }) }, 8000);
    return JSON.stringify({ok: !!r.ok, status: r.status || 0});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  // Intercept toast() for the net1 steps (see toastLog() above).
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V349-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.49-TIMELINE-REFER-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarkerCount = tpl.split('v3.47-REFER-BADGES').length - 1;
  // The inline refer branch in bindTimelineThreadActions must call
  // updateNotifBadges() after its aiPullNow() and BEFORE the sibling
  // confirm/cut branch (which starts at 'const mode =').
  const bi = tpl.indexOf('function bindTimelineThreadActions');
  const biPull = bi >= 0 ? tpl.indexOf('await aiPullNow();', bi) : -1;
  const biMode = bi >= 0 ? tpl.indexOf('const mode =', bi) : -1;
  const biUpd = biPull >= 0 ? tpl.indexOf('updateNotifBadges();', biPull) : -1;
  const biM = biUpd >= 0 ? tpl.indexOf(marker, biUpd) : -1;
  check('V349-0 built HTML shows ' + EXPECTED_VER + ' + timeline-refer marker once in template (inline refer branch, after aiPullNow, before confirm/cut branch); v3.47 marker still twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && oldMarkerCount === 2 && bi > 0 && biPull > bi && biMode > biPull && biUpd > biPull && biUpd < biMode && biM > biUpd && biM - biUpd < 400, 'markerTpl=' + markerCount + ' oldMarker=' + oldMarkerCount + ' inlineUpd=' + (biUpd > biPull && biUpd < biMode));
  check('V349-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V349-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V349-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const nets = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(NET1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(NET2)}; });
    return JSON.stringify({n1: r1 ? r1.roleId||'' : '', n2: r2 ? r2.roleId||'' : ''});
  })()`);
  check('V349-3 roster synced (14 entries) + both net experts exist (role-net)', ros === true && nets.n1 === 'role-net' && nets.n2 === 'role-net', 'roster>=14: ' + ros + ' net1=' + nets.n1 + ' net2=' + nets.n2);

  // ================= fixtures (as sup) =================
  // Unit-less requester (v2.17): in no operator's coverage, so a ticket of
  // theirs is in a net expert's scope ONLY while assigned to that expert.
  // INSCOPE: requested BY net1 (v2.52) so it stays in scope after the refer.
  // GATE: requested by net1, assigned to NET2 — in scope via requester==me
  // but not referable by net1 (canReferTicket false: assignee is someone else).
  // ABLAGH: ablagh ticket (origin ablagh, a05/grant) assigned to NET1 —
  // its timeline row carries confirm/cut buttons AND a refer box.
  await ev(`(function(){
    if (!users.some(function(u){ return u.id==='U-V349'; })) {
      users.push({ id: 'U-V349', firstName: 'کاربر', lastName: 'بی‌واحد v349', nationalId: '0000000000', unit: '', ou: '', office: '', status: 'active' });
    }
    var mk = function(id, prio, status, assignee, requester, extra){ if (!tickets.some(function(t){ return t.id===id; })) { var o = { id: id, code: id, title: 'تیکت تستی v349 (' + id + ')', desc: 'فیکسچر درایور v349', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: requester, assigneeId: assignee, createdAt: new Date().toISOString() }; if (extra) Object.keys(extra).forEach(function(k){ o[k] = extra[k]; }); tickets.push(normalizeTicket(o)); } };
    mk('T-V349-REFER', 'medium', 'open', ${J(NET1)}, 'U-V349');
    mk('T-V349-INSCOPE', 'medium', 'open', ${J(NET1)}, ${J(NET1)});
    mk('T-V349-GATE', 'medium', 'open', ${J(NET2)}, ${J(NET1)});
    mk('T-V349-ABLAGH', 'medium', 'open', ${J(NET1)}, 'U-V349', { origin: 'ablagh', accessKey: 'a05', ablaghAction: 'grant', ablaghRef: 'ابلاغ تست v349', ablaghDate: '1404-09-15' });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V349'; });
    return JSON.stringify({ refer: tickets.some(function(t){ return t.id==='T-V349-REFER'; }), inscope: tickets.some(function(t){ return t.id==='T-V349-INSCOPE'; }),
      gate: tickets.some(function(t){ return t.id==='T-V349-GATE'; }), ablagh: tickets.some(function(t){ return t.id==='T-V349-ABLAGH'; }),
      user: !!u, userUnit: u ? (u.unit||'') : '?' });
  })()`);
  const srvRefer = await serverRec('tickets', 'T-V349-REFER');
  const srvInscope = await serverRec('tickets', 'T-V349-INSCOPE');
  const srvGate = await serverRec('tickets', 'T-V349-GATE');
  const srvAblagh = await serverRec('tickets', 'T-V349-ABLAGH');
  const srvUser = await serverRec('users', 'U-V349');
  check('V349-4 fixtures: unit-less requester U-V349 + REFER/INSCOPE/GATE/ABLAGH tickets on the server', ids.refer === true && ids.inscope === true && ids.gate === true && ids.ablagh === true && ids.user === true && ids.userUnit === '' && srvRefer.found === true && srvRefer.assigneeId === NET1 && srvRefer.status === 'open' && srvInscope.found === true && srvInscope.assigneeId === NET1 && srvGate.found === true && srvGate.assigneeId === NET2 && srvAblagh.found === true && srvAblagh.assigneeId === NET1 && srvAblagh.status === 'open' && srvUser.found === true && srvUser.unit === '', JSON.stringify({ local: ids, server: 'refer=' + srvRefer.assigneeId + ' inscope=' + srvInscope.assigneeId + ' gate=' + srvGate.assigneeId + ' ablagh=' + srvAblagh.assigneeId }));
  // Sup baseline (fixtures already saved): only the ABLAGH confirm below
  // changes a status, so the final sup badge must be baseline-1.
  const supBaseline = (await badgeNow()).n;
  const supCnt0 = await scopedOpenCount();
  note('sup baseline: badge=' + supBaseline + ' scopedOpen=' + supCnt0.n);

  // ================= login as the net expert; scope facts =================
  const net1 = await loginAs(NET1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for net1');
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V349'; });
    var tR=tickets.find(function(x){ return x.id==='T-V349-REFER'; });
    var tI=tickets.find(function(x){ return x.id==='T-V349-INSCOPE'; });
    var tG=tickets.find(function(x){ return x.id==='T-V349-GATE'; });
    var evs=personTimelineEvents(ticketPersonById('U-V349'));
    var eA=evs.find(function(e){ return e.ticketId==='T-V349-ABLAGH'; });
    var eR=evs.find(function(e){ return e.ticketId==='T-V349-REFER'; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      referInScope: tR ? inScopeTicket(tR) : null, inscopeInScope: tI ? inScopeTicket(tI) : null,
      gateInScope: tG ? inScopeTicket(tG) : null,
      canReferRefer: tR ? canReferTicket(tR) : null, canReferInscope: tI ? canReferTicket(tI) : null, canReferGate: tG ? canReferTicket(tG) : null,
      ablaghPending: eA ? !!eA.pendingAblagh : null, ablaghMayAct: eA ? !!eA.mayAct : null, ablaghReferable: eA ? !!eA.referable : null,
      referReferable: eR ? !!eR.referable : null});
  })()`);
  const netBase = await badgeNow();
  const netCnt0 = await scopedOpenCount();
  const netBaseline = netBase.n;
  check('V349-5 net1 scope baseline (unit-less requester out of scope; REFER visible only via assignee rule; INSCOPE/GATE via requester==me; GATE not referable; ABLAGH pending + mayAct + referable; badge == scoped open count)', net1.level === 'op' && net1.roleId === 'role-net' && net1.accountId === NET1 && scopeFx.scopeActive === true && scopeFx.userInScope === false && scopeFx.referInScope === true && scopeFx.inscopeInScope === true && scopeFx.gateInScope === true && scopeFx.canReferRefer === true && scopeFx.canReferInscope === true && scopeFx.canReferGate === false && scopeFx.ablaghPending === true && scopeFx.ablaghMayAct === true && scopeFx.ablaghReferable === true && scopeFx.referReferable === true && netBase.present === true && netBase.visible === true && netBase.n === netCnt0.n && netCnt0.n >= 4, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + netBase.n + ' scopedOpen=' + netCnt0.n);

  // ================= THE BUG: inline refer from the chat thread =================
  // After the refer the server delivers the ticket as a tombstone (it left
  // net1's view), so the local ticket is GONE (found:false) — not updated.
  // The server-side assignee (NET2) is verified as sup in V349-12.
  await openTimeline('U-V349');
  const rowRefer = await tlRowState('T-V349-REFER');
  let bug6ok = false, bug6extra = '';
  if (rowRefer.referBtn === true && rowRefer.sel === true && rowRefer.opts.indexOf(NET2) >= 0 && rowRefer.opts.indexOf(NET1) < 0) {
    await tlRefer('T-V349-REFER', NET2);
    const tAfter = await ticketState('T-V349-REFER');
    const rawAfter = await badgeVal(); // inline refer now refreshes the badge itself — raw read must already be baseline-1.
    const cntAfter = await scopedOpenCount();
    const tlog6 = await toastLog();
    bug6ok = tAfter.found === false && rawAfter.n === netBaseline - 1 && cntAfter.n === netBaseline - 1 && tlog6.some(function (m) { return m.indexOf('تیکت ارجاع داده شد') >= 0; });
    bug6extra = 'row=' + JSON.stringify(rowRefer) + ' local ticket dropped=' + (tAfter.found === false) + ' badge ' + netBaseline + '→' + rawAfter.n + ' (raw, no sync) scopedOpen=' + cntAfter.n + ' toasts=' + JSON.stringify(tlog6);
  } else {
    bug6extra = 'refer row missing for T-V349-REFER: ' + JSON.stringify(rowRefer);
  }
  check('V349-6 THE BUG: inline refer via chat thread — ticket leaves net1 scope (dropped from the local snapshot as a tombstone), badge -1 WITHOUT manual sync, toast «تیکت ارجاع داده شد»', bug6ok, bug6extra);

  // ================= in-scope refer: badge must NOT move =================
  // INSCOPE stays in scope after the refer (requester == net1, v2.52), so
  // the badge must stay exactly where it was — a refresh that recomputes
  // from the same scoped set proves the badge is live, not stale.
  await openTimeline(NET1);
  const rowGate = await tlRowState('T-V349-GATE');
  const rowInscope = await tlRowState('T-V349-INSCOPE');
  const bBefore7 = (await badgeNow()).n;
  let inscopeOk = false, inscopeExtra = '';
  if (rowInscope.referBtn === true && rowInscope.sel === true && rowInscope.opts.indexOf(NET2) >= 0) {
    await tlRefer('T-V349-INSCOPE', NET2);
    const tAfter = await ticketState('T-V349-INSCOPE');
    const rawAfter = await badgeVal();
    const cntAfter = await scopedOpenCount();
    const tlog7 = await toastLog();
    inscopeOk = tAfter.found === true && tAfter.assigneeId === NET2 && tAfter.status === 'open' && rawAfter.n === bBefore7 && cntAfter.n === bBefore7 && tlog7.some(function (m) { return m.indexOf('تیکت ارجاع داده شد') >= 0; });
    inscopeExtra = 'local ticket stays=' + tAfter.found + ' assignee=' + tAfter.assigneeId + ' badge ' + bBefore7 + '→' + rawAfter.n + ' (raw, no sync) scopedOpen=' + cntAfter.n + ' toasts=' + JSON.stringify(tlog7);
  } else {
    inscopeExtra = 'refer row missing for T-V349-INSCOPE: ' + JSON.stringify(rowInscope);
  }
  check('V349-7 in-scope inline refer — ticket stays in net1 scope (requester==me), assignee NET2 locally, badge UNCHANGED without manual sync, toast «تیکت ارجاع داده شد»', inscopeOk, inscopeExtra);

  // ================= negative: no destination — refer must be rejected, badge unchanged =================
  await openTimeline('U-V349');
  const rowAblagh = await tlRowState('T-V349-ABLAGH');
  const bBefore8 = (await badgeNow()).n;
  const tAblaghBefore8 = await ticketState('T-V349-ABLAGH');
  await tlReferNoDest('T-V349-ABLAGH');
  const bAfter8 = await badgeVal();
  const tAblaghAfter8 = await ticketState('T-V349-ABLAGH');
  const tlog8 = await toastLog();
  check('V349-8 negative no-destination: empty refer target on the ABLAGH row — refer rejected, assignee stays NET1, badge unchanged, toast «مقصد ارجاع را انتخاب کن»', rowAblagh.referBtn === true && rowAblagh.sel === true && rowAblagh.confirmBtn === true && tAblaghBefore8.assigneeId === NET1 && tAblaghAfter8.assigneeId === NET1 && bAfter8.n === bBefore8 && tlog8.some(function (m) { return m.indexOf('مقصد ارجاع را انتخاب کن') >= 0; }), 'row=' + JSON.stringify(rowAblagh) + ' assignee ' + tAblaghBefore8.assigneeId + '→' + tAblaghAfter8.assigneeId + ' badge ' + bBefore8 + '→' + bAfter8.n + ' toasts=' + JSON.stringify(tlog8));

  // ================= sibling (confirm/cut): still refreshes the badge -1 =================
  // Confirm resolves the ablagh ticket (open -> resolved), so the scoped
  // open count drops by 1 — the sibling branch must refresh the badge itself.
  const bBefore9 = (await badgeNow()).n;
  await tlConfirm('T-V349-ABLAGH');
  const tAblaghAfter9 = await ticketState('T-V349-ABLAGH');
  const rawAfter9 = await badgeVal();
  const cntAfter9 = await scopedOpenCount();
  const tlog9 = await toastLog();
  check('V349-9 sibling confirm/cut still refreshes the badge: inline «تأیید» on the ABLAGH row resolves the ticket (local), badge -1 WITHOUT manual sync, toast «تأیید شد»', tAblaghAfter9.found === true && tAblaghAfter9.status === 'resolved' && !!tAblaghAfter9.resolvedAt && rawAfter9.n === bBefore9 - 1 && cntAfter9.n === bBefore9 - 1 && tlog9.some(function (m) { return m.indexOf('تأیید شد') >= 0; }), 'local=' + tAblaghAfter9.status + ' badge ' + bBefore9 + '→' + rawAfter9.n + ' (raw, no sync) scopedOpen=' + cntAfter9.n + ' toasts=' + JSON.stringify(tlog9));

  // ================= gate: a ticket assigned to someone else cannot be referred by net1 =================
  // The GATE row rendered in net1's own timeline (requester==me) but with
  // NO refer button (canReferTicket false); a direct API refer is rejected
  // by the server gate (assignee-or-supervisor only).
  const bBefore10 = (await badgeNow()).n;
  const apiGate = await apiRefer('T-V349-GATE', NET1);
  const bAfter10 = await badgeVal();
  check('V349-10 gate negative: GATE ticket (assigned to NET2) — no refer button/select renders in net1 timeline, direct API refer rejected by the server gate, badge unchanged', rowGate.referBtn === false && rowGate.sel === false && apiGate.ok === false && bAfter10.n === bBefore10, 'rowGate=' + JSON.stringify(rowGate) + ' apiRefer=' + JSON.stringify(apiGate) + ' badge ' + bBefore10 + '→' + bAfter10.n);

  // ================= role gate: a role without refer permission cannot refer =================
  const guest = await loginAs(GUEST, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const guestGate = await evj(`(function(){
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      canReferForeign: canReferTicket({assigneeId: ${J(NET1)}, status: 'open'}),
      canReferUnassigned: canReferTicket({assigneeId: '', status: 'open'})});
  })()`);
  const apiGuest = await apiRefer('T-V349-GATE', NET1);
  check('V349-11 role gate negative: guest (role-guest, level op, no scopes) — canReferTicket() false for a ticket assigned to someone else, direct API refer rejected by the server gate', guest.level === 'op' && guest.roleId === 'role-guest' && guest.accountId === GUEST && guestGate.canReferForeign === false && apiGuest.ok === false, 'guest=' + JSON.stringify(guest) + ' gate=' + JSON.stringify(guestGate) + ' apiRefer=' + JSON.stringify(apiGuest));

  // ================= back as sup: server-side proof + final badge =================
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for sup2');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svReferFin = await serverRec('tickets', 'T-V349-REFER');
  const svInscopeFin = await serverRec('tickets', 'T-V349-INSCOPE');
  const svAblaghFin = await serverRec('tickets', 'T-V349-ABLAGH');
  const svGateFin = await serverRec('tickets', 'T-V349-GATE');
  check('V349-12 server proof (as sup, full view): both referred tickets are assigned to NET2, ABLAGH resolved, GATE still assigned to NET2', svReferFin.found === true && svReferFin.assigneeId === NET2 && svReferFin.status === 'open' && svInscopeFin.found === true && svInscopeFin.assigneeId === NET2 && svInscopeFin.status === 'open' && svAblaghFin.found === true && svAblaghFin.status === 'resolved' && svGateFin.found === true && svGateFin.assigneeId === NET2, 'serverREFER=' + svReferFin.assigneeId + '/' + svReferFin.status + ' serverINSCOPE=' + svInscopeFin.assigneeId + '/' + svInscopeFin.status + ' serverABLAGH=' + svAblaghFin.status + ' serverGATE=' + svGateFin.assigneeId);
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  check('V349-13 final badge agrees with the scoped open count (sup scope) and equals sup baseline-1 (only the ABLAGH confirm changed a status; refers change assignee only)', fin.present === true && fin.n === cntF.n && fin.n === supBaseline - 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline);
  check('V349-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
