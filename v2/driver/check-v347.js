// check-v347.js — v3.47 drivercheck (marker v3.47-REFER-BADGES):
// Referring a ticket moves it out of the referrer's scope when it was
// visible ONLY via the assignee rule (v2.16-REFER-SCOPE) — a net/sw expert
// sees a ticket assigned to them even when its requester is outside their
// coverage (v2.17: a requester with no unit/ou/office is in no operator's
// coverage). Referring it away (assigneeId changes, status stays open)
// drops the scoped open count by 1, but NEITHER refer path called
// updateNotifBadges(): the single-ticket detail-box refer
// (bindReferTicketBox) ends with aiPullNow() + renderTicketDetail() +
// renderTicketList(), and the bulk refer (ticketBulkRefer) ends with
// aiPullNow() + renderTicketList() — and renderAll() (called by aiPullNow
// when records land) never calls updateNotifBadges(). So #ticketBadge stayed
// stale until the next reload/refresh. This cycle adds the same
// updateNotifBadges() call to both refer paths, right after aiPullNow()
// (one pull + one render + badge refresh). Sibling status paths (resolve,
// reopen, bulk close/reopen/resolve, bulkApply, detail save, merge, decide/
// register RR, setup ticket) already refresh the badges and are NOT touched.
// NOTE on the harness: the server filters /api/state + /api/records per
// role (SEC-v2: role-net sees only its own tickets, and a live record
// outside the caller's view is delivered as a tombstone, so the client
// drops it instead of keeping a stale copy). After a refer, the ticket is
// therefore GONE from the referrer's local snapshot (found:false) — the
// driver asserts the drop + badge delta as net1, and the server-side
// assignee (NET2) as sup afterwards. The gate ticket is requested BY the
// signed-in expert (requester == operatorID) so it survives the server
// filter, is in scope, but is not referable (assignee is someone else).
// Server-side state is verified via /api/records after each refer; badge
// deltas are measured against a re-synced baseline before each action.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.47).
// Writes v347-results.json + v347-console.log
// Usage: bash v2/driver/run-one.sh v347 check-v347.js profile-v347 [EXPECTED_VER=3.47]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v347');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.47';
const LOG = OUT + '/v347-console.log';
const JSON_OUT = OUT + '/v347-results.json';
const NET1 = '1753895707'; // مریم رستمی — role-net (referrer)
const NET2 = '3640751744'; // الهه زارعی — role-net (refer destination)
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

// Local + server-side resource-request state for one server record.
async function rrState(rrId) {
  return evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V347'; });
    if(!s) return JSON.stringify({foundServer:false});
    var rr=((s.resourceRequests||[]).find(function(x){ return x.id===${J(rrId)}; }))||null;
    if(!rr) return JSON.stringify({foundServer:true, found:false, n:(s.resourceRequests||[]).length});
    return JSON.stringify({foundServer:true, found:true, id:rr.id, status:rr.status, ticketId:rr.ticketId||'',
      note:rr.note||'', decidedBy:rr.decidedBy||'', decidedAt:rr.decidedAt||'', requestedBy:rr.requestedBy||'',
      requestedByName:rr.requestedByName||'', createdAt:rr.createdAt||'', ticketStatus:rr.ticketStatus||'', n:(s.resourceRequests||[]).length});
  })()`);
}
async function serverRrState(rrId) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'servers' && it.id === 'SV-V347'; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    var rr=((d.resourceRequests||[]).find(function(x){ return x.id===${J(rrId)}; }))||null;
    if(!rr) return JSON.stringify({found:true, foundRr:false, n:(d.resourceRequests||[]).length});
    return JSON.stringify({found:true, foundRr:true, id:rr.id, status:rr.status, ticketId:rr.ticketId||'',
      note:rr.note||'', decidedBy:rr.decidedBy||'', decidedAt:rr.decidedAt||'', requestedBy:rr.requestedBy||'',
      requestedByName:rr.requestedByName||'', createdAt:rr.createdAt||'', ticketStatus:rr.ticketStatus||'', n:(d.resourceRequests||[]).length});
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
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

async function openServerForm(id) {
  await ev(`(function(){ openServerForm(${J(id)}); return 'ok'; })()`);
  await sleep(900);
}

async function registerResReq(details, contractor) {
  await ev(`(function(){
    var d=document.getElementById('sResReqDetails'); if(d) d.value=${J(details)};
    var c=document.getElementById('sResReqContractor'); if(c) c.value=${J(contractor)};
    var b=document.getElementById('sResReqAdd'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1800);
}

async function setResReqNote(rrId, text) {
  await ev(`(function(){ var n=document.getElementById('rrNote-' + ${J(rrId)}); if(n) n.value=${J(text)}; return 'ok'; })()`);
  await sleep(300);
}

async function clickResReqBtn(rrId, kind) {
  // kind: 'approve' | 'reject'
  await ev(`(function(){ var b=document.querySelector('[data-resreq-' + ${J(kind)} + '="' + ${J(rrId)} + '"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
}

async function openDetail(id) {
  await ev(`(function(){ openTicketDetail(${J(id)}); return 'ok'; })()`);
  await sleep(900);
}

async function clickDetailBtn(btnId) {
  await ev(`(function(){ var b=document.getElementById(${J(btnId)}); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setDetailSolution(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailSolution'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function lastRr() {
  return evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V347'; });
    var rr=s ? (s.resourceRequests||[]).slice(-1)[0]||null : null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||'', n:(s.resourceRequests||[]).length} : {id:'', n: s ? (s.resourceRequests||[]).length : -1});
  })()`);
}

// ================= single-ticket refer flow (the piece under test) =================
async function referBoxState() {
  return evj(`(function(){
    var sel=document.getElementById('referToSel');
    var btn=document.getElementById('referTicketBtn');
    var opts=sel ? Array.from(sel.options).map(function(o){ return o.value; }) : [];
    return JSON.stringify({sel: !!sel, btn: !!btn, opts: opts, val: sel ? sel.value : ''});
  })()`);
}

async function referTicketTo(toId, noteText) {
  await clearToastLog();
  await ev(`(function(){
    var s=document.getElementById('referToSel'); if(s) s.value=${J(toId)};
    var n=document.getElementById('referNoteInp'); if(n) n.value=${J(noteText || '')};
    var b=document.getElementById('referTicketBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(3000);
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
  if (!SRV) { check('V347-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.47-REFER-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  // Single refer: bindReferTicketBox must call updateNotifBadges() after its
  // aiPullNow(); bulk refer: ticketBulkRefer must do the same. The marker
  // comment sits on the same statement in both places.
  const bi = tpl.indexOf('function bindReferTicketBox');
  const biPull = bi >= 0 ? tpl.indexOf('await aiPullNow();', bi) : -1;
  const biUpd = biPull >= 0 ? tpl.indexOf('updateNotifBadges();', biPull) : -1;
  const biM = biUpd >= 0 ? tpl.indexOf(marker, biUpd) : -1;
  const ti = tpl.indexOf('async function ticketBulkRefer');
  const tiPull = ti >= 0 ? tpl.indexOf('await aiPullNow();', ti) : -1;
  const tiUpd = tiPull >= 0 ? tpl.indexOf('updateNotifBadges();', tiPull) : -1;
  const tiM = tiUpd >= 0 ? tpl.indexOf(marker, tiUpd) : -1;
  // The bulk-refer update must come before the next function (bulkResolve).
  const tiNext = ti >= 0 ? tpl.indexOf('function ticketBulkResolve', ti) : -1;
  check('V347-0 built HTML shows ' + EXPECTED_VER + ' + refer-badge marker twice in template (single refer + bulk refer, each after aiPullNow)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 2 && bi > 0 && biPull > bi && biUpd > biPull && biM > biUpd && biM - biUpd < 400 && ti > 0 && tiPull > ti && tiUpd > tiPull && tiUpd < tiNext && tiM > tiUpd && tiM - tiUpd < 400 && tiUpd < tiNext, 'markerTpl=' + markerCount + ' single=' + (biUpd > biPull) + ' bulk=' + (tiUpd > tiPull) + ' bulkBeforeResolve=' + (tiUpd < tiNext));
  check('V347-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V347-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V347-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const supAccountId = sup.accountId || '';
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const nets = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(NET1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(NET2)}; });
    return JSON.stringify({n1: r1 ? r1.roleId||'' : '', n2: r2 ? r2.roleId||'' : ''});
  })()`);
  check('V347-3 roster synced (14 entries) + both net experts exist (role-net)', ros === true && nets.n1 === 'role-net' && nets.n2 === 'role-net', 'roster>=14: ' + ros + ' net1=' + nets.n1 + ' net2=' + nets.n2);

  // ================= fixtures (as sup) =================
  // Unit-less requester (v2.17): in no operator's coverage, so a ticket of
  // theirs is in a net expert's scope ONLY while assigned to that expert.
  const fx = await evj(`(function(){
    var u = users[0];
    return JSON.stringify({ requesterId: u ? u.id : null });
  })()`);
  if (!fx.requesterId) { check('V347-4 fixture: a requester exists', false, 'no users'); return; }
  await ev(`(function(){
    if (!users.some(function(u){ return u.id==='U-V347'; })) {
      users.push({ id: 'U-V347', firstName: 'کاربر', lastName: 'بی‌واحد v347', nationalId: '0000000000', unit: '', ou: '', office: '', status: 'active' });
    }
    var mk = function(id, prio, status, assignee){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v347 (' + id + ')', desc: 'فیکسچر درایور v347', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: 'U-V347', assigneeId: assignee, createdAt: new Date().toISOString() })); } };
    mk('T-V347-REFER', 'medium', 'open', ${J(NET1)});
    mk('T-V347-BULK', 'medium', 'open', ${J(NET1)});
    // Gate ticket: requested BY the signed-in expert (requester == operatorID)
    // so it survives the server's mine-only /api/state filter and is in
    // scope, but it is assigned to NET2 so net1 cannot refer it.
    if (!tickets.some(function(t){ return t.id==='T-V347-OTHER'; })) { tickets.push(normalizeTicket({ id: 'T-V347-OTHER', code: 'T-V347-OTHER', title: 'تیکت تستی v347 (T-V347-OTHER)', desc: 'فیکسچر درایور v347', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(NET1)}, assigneeId: ${J(NET2)}, createdAt: new Date().toISOString() })); }
    mk('T-V347-RESOLVED', 'medium', 'resolved', ${J(NET1)});
    if (!tickets.some(function(t){ return t.id==='T-V347-GATE'; })) { tickets.push(normalizeTicket({ id: 'T-V347-GATE', code: 'T-V347-GATE', title: 'تیکت تستی v347 (GATE)', desc: 'فیکسچر درایور v347', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(fx.requesterId)}, assigneeId: '', createdAt: new Date().toISOString() })); }
    if (!servers.some(function(s){ return s.id==='SV-V347'; })) {
      servers.push(normalizeServer({ id: 'SV-V347', name: 'سرور تستی v347', kind: 'server', host: '127.0.0.1', port: 80, status: 'up', unit: '', resourceRequests: [] }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V347'; });
    var u=users.find(function(x){ return x.id==='U-V347'; });
    return JSON.stringify({ refer: tickets.some(function(t){ return t.id==='T-V347-REFER'; }), bulk: tickets.some(function(t){ return t.id==='T-V347-BULK'; }),
      other: tickets.some(function(t){ return t.id==='T-V347-OTHER'; }), resolved: tickets.some(function(t){ return t.id==='T-V347-RESOLVED'; }),
      gate: tickets.some(function(t){ return t.id==='T-V347-GATE'; }), srv: !!s, user: !!u, userUnit: u ? (u.unit||'') : '?' });
  })()`);
  const srvRefer = await serverRec('tickets', 'T-V347-REFER');
  const srvUser = await serverRec('users', 'U-V347');
  const srvGate = await serverRec('tickets', 'T-V347-GATE');
  check('V347-4 fixtures: unit-less requester U-V347 + 4 refer tickets + GATE + server SV-V347 on the server', ids.refer === true && ids.bulk === true && ids.other === true && ids.resolved === true && ids.gate === true && ids.srv === true && ids.user === true && ids.userUnit === '' && srvRefer.found === true && srvRefer.assigneeId === NET1 && srvRefer.status === 'open' && srvUser.found === true && srvUser.unit === '' && srvGate.found === true && srvGate.status === 'open', JSON.stringify({ local: ids, serverRefer: srvRefer.assigneeId + '/' + srvRefer.status, serverUser: srvUser.found + '/' + srvUser.unit, serverGate: srvGate.status }));

  // ================= login as the net expert; scope facts =================
  const net1 = await loginAs(NET1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for net1');
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V347'; });
    var t=tickets.find(function(x){ return x.id==='T-V347-REFER'; });
    var t2=tickets.find(function(x){ return x.id==='T-V347-OTHER'; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      referInScope: t ? inScopeTicket(t) : null, otherInScope: t2 ? inScopeTicket(t2) : null,
      canReferRefer: t ? canReferTicket(t) : null, canReferOther: t2 ? canReferTicket(t2) : null});
  })()`);
  const netBase = await badgeNow();
  const netCnt0 = await scopedOpenCount();
  const netBaseline = netBase.n;
  const netBaselineOk = net1.level === 'op' && net1.roleId === 'role-net' && net1.accountId === NET1 && scopeFx.scopeActive === true && scopeFx.userInScope === false && scopeFx.referInScope === true && scopeFx.otherInScope === true && scopeFx.canReferRefer === true && scopeFx.canReferOther === false && netBase.present === true && netBase.visible === true && netBase.n === netCnt0.n && netCnt0.n >= 2;
  if (!netBaselineOk) { check('V347-5 net1 scope baseline (unit-less requester out of scope; REFER visible only via assignee rule; OTHER in scope via requester==me but not referable)', false, JSON.stringify({ net1: net1, scope: scopeFx, badge: netBase, scopedOpen: netCnt0 })); }
  else { note('net1 baseline ok: badge=' + netBase.text + ' (' + netBaseline + ') scopedOpen=' + netCnt0.n + ' scope=' + JSON.stringify(scopeFx)); }

  // ================= THE BUG: single refer — badge must move -1 WITHOUT manual sync =================
  // After the refer the server delivers the ticket as a tombstone (it left
  // net1's view), so the local ticket is GONE (found:false) — not updated.
  // The server-side assignee (NET2) is verified as sup in V347-13.
  let bug5ok = false, bug5extra = '';
  if (netBaselineOk) {
    await openDetail('T-V347-REFER');
    const box = await referBoxState();
    await referTicketTo(NET2, 'ارجاع تستی v347 (تک)');
    const tAfter = await ticketState('T-V347-REFER');
    const rawAfter = await badgeVal(); // bindReferTicketBox now refreshes the badge itself — raw read must already be baseline-1.
    const cntAfter = await scopedOpenCount();
    const tlog5 = await toastLog();
    bug5ok = box.sel === true && box.btn === true && box.opts.indexOf(NET2) >= 0 && tAfter.found === false && rawAfter.n === netBaseline - 1 && cntAfter.n === netBaseline - 1 && tlog5.some(function (m) { return m.indexOf('تیکت ارجاع داده شد') >= 0; });
    bug5extra = 'box=' + JSON.stringify(box) + ' local ticket dropped=' + (tAfter.found === false) + ' badge ' + netBaseline + '→' + rawAfter.n + ' (raw, no sync) scopedOpen=' + cntAfter.n + ' toasts=' + JSON.stringify(tlog5);
  }
  check('V347-5 THE BUG: single refer via detail box — ticket leaves net1 scope (dropped from the local snapshot as a tombstone), badge -1 WITHOUT manual sync, toast «تیکت ارجاع داده شد»', bug5ok, bug5extra);

  // ================= negative: no destination — refer must be rejected, badge unchanged =================
  const bBefore6 = (await badgeNow()).n;
  const tBulkBefore6 = await ticketState('T-V347-BULK');
  await openDetail('T-V347-BULK');
  const box6 = await referBoxState();
  await clearToastLog();
  await ev(`(function(){ var s=document.getElementById('referToSel'); if(s) s.value=''; var b=document.getElementById('referTicketBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  const bAfter6 = await badgeVal();
  const tBulkAfter6 = await ticketState('T-V347-BULK');
  const tlog6 = await toastLog();
  check('V347-6 negative no-destination: empty refer target — refer rejected, assignee stays NET1, badge unchanged, toast «مقصد ارجاع را انتخاب کن»', box6.sel === true && box6.btn === true && tBulkBefore6.assigneeId === NET1 && tBulkAfter6.assigneeId === NET1 && bAfter6.n === bBefore6 && tlog6.some(function (m) { return m.indexOf('مقصد ارجاع را انتخاب کن') >= 0; }), 'assignee ' + tBulkBefore6.assigneeId + '→' + tBulkAfter6.assigneeId + ' badge ' + bBefore6 + '→' + bAfter6.n + ' toasts=' + JSON.stringify(tlog6));

  // ================= bulk refer — badge must move -1 WITHOUT manual sync =================
  // The tickets view must be active AND in table mode: #ticketList (and the
  // bulk bar) only render there — the chat-first default (v2.8) delegates
  // renderTicketList() to renderTicketChat(), which has no bulk bar, so
  // calling renderTicketList() from another view/mode leaves no
  // #bulkAssignee in the DOM. The referred ticket is dropped locally as a
  // tombstone (same as the single refer); the server assignee is verified
  // as sup in V347-13.
  const bBefore7 = (await badgeNow()).n;
  await ev(`(function(){ closeDrawers(); showView('tickets'); ticketViewMode='table'; ticketBulkSel.add('T-V347-BULK'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  const bulkBar = await evj(`(function(){
    var sel=document.getElementById('bulkAssignee');
    var btn=document.getElementById('bulkReferBtn');
    return JSON.stringify({sel: !!sel, btn: !!btn, opts: sel ? Array.from(sel.options).map(function(o){ return o.value; }) : []});
  })()`);
  await clearToastLog();
  await ev(`(function(){ var s=document.getElementById('bulkAssignee'); if(s) s.value=${J(NET2)}; var b=document.getElementById('bulkReferBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(3500);
  const tBulkAfter = await ticketState('T-V347-BULK');
  const rawAfter7 = await badgeVal();
  const cntAfter7 = await scopedOpenCount();
  const tlog7 = await toastLog();
  check('V347-7 bulk refer via bulk bar — ticket leaves net1 scope (dropped from the local snapshot as a tombstone), badge -1 WITHOUT manual sync, toast «ارجاع شد»', bulkBar.sel === true && bulkBar.btn === true && bulkBar.opts.indexOf(NET2) >= 0 && tBulkAfter.found === false && rawAfter7.n === bBefore7 - 1 && cntAfter7.n === bBefore7 - 1 && tlog7.some(function (m) { return m.indexOf('ارجاع شد') >= 0; }), 'local ticket dropped=' + (tBulkAfter.found === false) + ' badge ' + bBefore7 + '→' + rawAfter7.n + ' (raw, no sync) scopedOpen=' + cntAfter7.n + ' toasts=' + JSON.stringify(tlog7));

  // ================= negative: bulk refer of a resolved ticket — skipped, badge unchanged =================
  const bBefore8 = (await badgeNow()).n;
  await ev(`(function(){ closeDrawers(); showView('tickets'); ticketViewMode='table'; ticketBulkSel.add('T-V347-RESOLVED'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clearToastLog();
  await ev(`(function(){ var s=document.getElementById('bulkAssignee'); if(s) s.value=${J(NET2)}; var b=document.getElementById('bulkReferBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(3500);
  const tResAfter = await ticketState('T-V347-RESOLVED');
  const bAfter8 = await badgeVal();
  const tlog8 = await toastLog();
  check('V347-8 negative bulk resolved: resolved ticket in the selection — skipped (assignee stays NET1, status resolved), badge unchanged, toast «رد شد»', tResAfter.found === true && tResAfter.status === 'resolved' && tResAfter.assigneeId === NET1 && bAfter8.n === bBefore8 && tlog8.some(function (m) { return m.indexOf('رد شد') >= 0; }), 'assignee=' + tResAfter.assigneeId + ' status=' + tResAfter.status + ' badge ' + bBefore8 + '→' + bAfter8.n + ' toasts=' + JSON.stringify(tlog8));

  // ================= gate: a ticket assigned to someone else cannot be referred by net1 =================
  await openDetail('T-V347-OTHER');
  const gate9 = await evj(`(function(){
    var t=tickets.find(function(x){ return x.id==='T-V347-OTHER'; });
    var btn=document.getElementById('referTicketBtn');
    var sel=document.getElementById('referToSel');
    var ttl=document.getElementById('ticketDetailTitle');
    return JSON.stringify({canRefer: t ? canReferTicket(t) : null, btn: !!btn, sel: !!sel, inScope: t ? inScopeTicket(t) : null, title: ttl ? ttl.textContent : ''});
  })()`);
  const bAfter9 = await badgeVal();
  check('V347-9 gate negative: ticket assigned to NET2 (requested by net1) — canReferTicket() false for net1, no refer box renders in the detail, badge unchanged', gate9.canRefer === false && gate9.btn === false && gate9.sel === false && gate9.inScope === true && gate9.title.indexOf('T-V347-OTHER') >= 0 && bAfter9.n === bBefore8, JSON.stringify({ gate: gate9, badge: bAfter9.n + ' (was ' + bBefore8 + ')' }));

  // ================= back as sup: siblings =================
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for sup2');
  const supBaseline = (await badgeNow()).n;

  // ================= sibling (v3.44): registerResourceRequest still refreshes the badge +1 =================
  const before10 = supBaseline;
  await openServerForm('SV-V347');
  await registerResReq('۳۲ گیگ رم + ۲ ترابایت دیسک (v347-RR1)', 'پیمانکار تستی v347');
  const rr1 = await lastRr();
  const rr1Ticket = rr1.ticketId ? await ticketState(rr1.ticketId) : { found: false };
  const rawAfterRr = await badgeVal();
  const tt10 = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const rr1SrvTicket = rr1.ticketId ? await serverRec('tickets', rr1.ticketId) : { found: false };
  const rr1Id = rr1.id;
  check('V347-10 sibling v3.44: register RR1 via UI — rr pending with a linked open ticket (local + server), badge +1 WITHOUT manual sync, toast «ثبت شد»', sup2.level === 'sup' && rr1.status === 'pending' && !!rr1.ticketId && rr1Ticket.found === true && rr1Ticket.status === 'open' && rr1SrvTicket.found === true && rr1SrvTicket.status === 'open' && rawAfterRr.n === before10 + 1 && tt10.indexOf('ثبت شد') >= 0, 'rr=' + rr1Id + ' ticket=' + rr1.ticketId + ' badge ' + before10 + '→' + rawAfterRr.n + ' toast=' + tt10);

  // ================= sibling (v3.43): approve RR1 still refreshes the badge -1 =================
  const before11 = (await badgeNow()).n;
  await setResReqNote(rr1Id, 'تأیید برای تست v347');
  await clickResReqBtn(rr1Id, 'approve');
  const rr1After = await rrState(rr1Id);
  const t1After = await ticketState(rr1.ticketId);
  const badgeAppr1 = await badgeVal();
  const tt11 = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT1 = await serverRec('tickets', rr1.ticketId);
  const svRr1 = await serverRrState(rr1Id);
  check('V347-11 sibling v3.43: approve RR1 via UI — linked ticket resolved with solution + resolvedAt (local + server), rr approved, badge -1 WITHOUT manual sync, toast «تأیید شد»', rr1After.status === 'approved' && t1After.status === 'resolved' && t1After.solution.indexOf('تأیید شد') >= 0 && !!t1After.resolvedAt && svT1.status === 'resolved' && svT1.solution.indexOf('تأیید شد') >= 0 && !!svT1.resolvedAt && svRr1.status === 'approved' && badgeAppr1.n === before11 - 1 && tt11.indexOf('تأیید شد') >= 0, 'rr=' + rr1After.status + ' ticket=' + t1After.status + ' serverTicket=' + svT1.status + ' badge ' + before11 + '→' + badgeAppr1.n + ' toast=' + tt11);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  const beforeG = (await badgeNow()).n;
  await openDetail('T-V347-GATE');
  await setDetailSolution('راه‌حل تستی v347');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V347-GATE');
  const svG = await serverRec('tickets', 'T-V347-GATE');
  const badgeG = await badgeVal();
  const ttG = await toastText();
  check('V347-12 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === beforeG - 1 && ttG.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + beforeG + '→' + badgeG.n + ' toast=' + ttG);

  // ================= final: badge agrees with the scoped open count (sup scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the sup baseline: RR register +1, RR approve -1, GATE resolve -1 => baseline-1. The net1 refers do not move the sup badge (sup sees every unit; refer changes assignee, not status).
  // Server-side proof of the two refers (as sup, full view): both tickets are now assigned to NET2.
  const svReferFin = await serverRec('tickets', 'T-V347-REFER');
  const svBulkFin = await serverRec('tickets', 'T-V347-BULK');
  check('V347-13 final badge agrees with the scoped open count (sup scope) and equals baseline-1 (RR +1, approve -1, GATE resolve -1); both referred tickets are assigned to NET2 on the server', fin.present === true && fin.n === cntF.n && fin.n === supBaseline - 1 && svReferFin.found === true && svReferFin.assigneeId === NET2 && svBulkFin.found === true && svBulkFin.assigneeId === NET2, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + supBaseline + ' serverREFER=' + svReferFin.assigneeId + ' serverBULK=' + svBulkFin.assigneeId);
  check('V347-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
