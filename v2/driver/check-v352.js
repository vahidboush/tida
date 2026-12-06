// check-v352.js — v3.52 drivercheck (marker v3.52-PULL-BADGES):
// Both record-pull paths in v2/work/template-v2.html apply fresh records
// and renderAll() but never called updateNotifBadges() (renderAll never
// refreshes the badges — v3.49 note): the 5s periodic pull
// window.v2StartRecPull (~line 4017, «if (applied > 0) renderAll();»)
// and aiPullNow (~line 14830, same pattern). So a ticket change made by
// another operator / the AI assistant / a second session left #ticketBadge
// stale until the user did something local. This cycle adds the same
// updateNotifBadges() call after renderAll() in both spots, with the
// marker comment; other behaviors and gates untouched.
// NOTE on the harness: the «second session» is the driver itself (Node
// main process): it captures the sup token + the fixture ticket objects
// while logged in as sup, then POSTs a changed ticket record straight to
// /api/records — exactly what another session's save does (same shape as
// the client's own record-diff POST, and the same shape the ablagh code
// uses). The op1 window under test then pulls it — via aiPullNow (V352-6)
// or via the 5s periodic pull (V352-7) — and the badge is read RAW (no
// manual sync), so a missing refresh is caught. pushNotif refreshes the
// badges itself, so the sendTicketMessage path is already covered and is
// not touched here; ticketSweeps only runs at load and is out of scope.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.52).
// Writes v352-results.json + v352-console.log
// Usage: bash v2/driver/run-one.sh v352 check-v352.js profile-v352 [EXPECTED_VER=3.52]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v352');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.52';
const LOG = OUT + '/v352-console.log';
const JSON_OUT = OUT + '/v352-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op
const OP2 = '2442925281'; // بهروز کریمی — role-op (out-of-scope assignee)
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

// ---- second session (Node side): POST one changed record to the server ----
let supToken = '';
const remoteTickets = {}; // id -> ticket object captured while sup
async function remotePost(coll, id, data) {
  const r = await fetch(SRV + '/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: supToken, force: true, records: [{ collection: coll, id: id, data: data, baseVersion: 0 }] }) });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) {}
  return { ok: r.ok, status: r.status, json: j, text: t.slice(0, 200) };
}
async function remoteCloseTicket(id) {
  const base = remoteTickets[id];
  if (!base) return { ok: false, status: 0, text: 'no captured ticket ' + id };
  const d = Object.assign({}, base, { status: 'closed', closedAt: new Date().toISOString() });
  return remotePost('tickets', id, d);
}
async function remoteReopenTicket(id) {
  const base = remoteTickets[id];
  if (!base) return { ok: false, status: 0, text: 'no captured ticket ' + id };
  const d = Object.assign({}, base, { status: 'open', closedAt: '', resolvedAt: '' });
  return remotePost('tickets', id, d);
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
      assigneeId:t.assigneeId||'', requesterId:t.requesterId||'', inScope: inScopeTicket(t), canTake: canTakeTicket(t), closedAt:t.closedAt||''});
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
async function scopedOpenCount() {
  return evj(`(function(){
    var n=scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length;
    return JSON.stringify({n:n});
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
  if (!SRV) { check('V352-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.52-PULL-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  // One marker inside the 5s pull (window.v2StartRecPull, before
  // window.v2ApplyRecordToGlobals) and one inside aiPullNow — each right
  // next to its updateNotifBadges() call.
  const pullFn = tpl.indexOf('window.v2StartRecPull = function');
  const pullEnd = tpl.indexOf('window.v2ApplyRecordToGlobals', pullFn);
  const aiFn = tpl.indexOf('async function aiPullNow()');
  const m1 = pullFn >= 0 ? tpl.indexOf(marker, pullFn) : -1;
  const m2 = aiFn >= 0 ? tpl.indexOf(marker, aiFn) : -1;
  const u1 = pullFn >= 0 ? tpl.indexOf('updateNotifBadges();', pullFn) : -1;
  const u2 = aiFn >= 0 ? tpl.indexOf('updateNotifBadges();', aiFn) : -1;
  check('V352-0 built HTML shows ' + EXPECTED_VER + ' + pull-badges marker twice in template (once in the 5s pull, once in aiPullNow, each next to updateNotifBadges); v3.50 marker twice, v3.49 once, v3.47 twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2 && pullFn > 0 && pullEnd > pullFn && aiFn > pullEnd && m1 > pullFn && m1 < pullEnd && m2 > aiFn && m2 < aiFn + 4000 && u1 > pullFn && u1 < pullEnd && u2 > aiFn && u2 < aiFn + 4000 && Math.abs(m1 - u1) < 400 && Math.abs(m2 - u2) < 400, 'markerTpl=' + markerCount + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347 + ' pullUpd=' + (u1 > pullFn && u1 < pullEnd) + ' aiUpd=' + (u2 > aiFn && u2 < aiFn + 4000));
  check('V352-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V352-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V352-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? r1.roleId||'' : '', o2: r2 ? r2.roleId||'' : ''});
  })()`);
  check('V352-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op' && ops.o2 === 'role-op', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // CLOSE: open + assigned to OP1 (in scope via the v2.16 assignee rule)
  //   — the second session closes it remotely (V352-6).
  // REOPEN: closed + assigned to OP1 (in scope) — the second session
  //   reopens it remotely (V352-7).
  // KEEP: open + assigned to OP1 — untouched by the remote side; the
  //   sibling local bulk close uses it (V352-8).
  // OUT: open + assigned to OP2, unit-less requester (out of OP1's
  //   coverage, v2.17) — the second session closes it remotely; OP1's
  //   badge must NOT move (V352-9).
  await ev(`(function(){
    if (!users.some(function(u){ return u.id==='U-V352'; })) {
      users.push({ id: 'U-V352', firstName: 'کاربر', lastName: 'بی‌واحد v352', nationalId: '0000000000', unit: '', ou: '', office: '', status: 'active' });
    }
    var mk = function(id, status, assignee){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v352 (' + id + ')', desc: 'فیکسچر درایور v352', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: status, requesterId: 'U-V352', assigneeId: assignee, createdAt: new Date().toISOString(), closedAt: status === 'closed' ? new Date().toISOString() : '' })); } };
    mk('T-V352-CLOSE', 'open', ${J(OP1)});
    mk('T-V352-REOPEN', 'closed', ${J(OP1)});
    mk('T-V352-KEEP', 'open', ${J(OP1)});
    mk('T-V352-OUT', 'open', ${J(OP2)});
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V352'; });
    return JSON.stringify({ close: tickets.some(function(t){ return t.id==='T-V352-CLOSE'; }), reopen: tickets.some(function(t){ return t.id==='T-V352-REOPEN'; }),
      keep: tickets.some(function(t){ return t.id==='T-V352-KEEP'; }), out: tickets.some(function(t){ return t.id==='T-V352-OUT'; }),
      user: !!u, userUnit: u ? (u.unit||'') : '?' });
  })()`);
  const srvClose = await serverRec('tickets', 'T-V352-CLOSE');
  const srvReopen = await serverRec('tickets', 'T-V352-REOPEN');
  const srvKeep = await serverRec('tickets', 'T-V352-KEEP');
  const srvOut = await serverRec('tickets', 'T-V352-OUT');
  const srvUser = await serverRec('users', 'U-V352');
  check('V352-4 fixtures: unit-less requester U-V352 + CLOSE (open/OP1) / REOPEN (closed/OP1) / KEEP (open/OP1) / OUT (open/OP2) tickets on the server', ids.close === true && ids.reopen === true && ids.keep === true && ids.out === true && ids.user === true && ids.userUnit === '' && srvClose.found === true && srvClose.assigneeId === OP1 && srvClose.status === 'open' && srvReopen.found === true && srvReopen.assigneeId === OP1 && srvReopen.status === 'closed' && srvKeep.found === true && srvKeep.assigneeId === OP1 && srvKeep.status === 'open' && srvOut.found === true && srvOut.assigneeId === OP2 && srvOut.status === 'open' && srvUser.found === true && srvUser.unit === '', JSON.stringify({ local: ids, server: 'close=' + srvClose.assigneeId + '/' + srvClose.status + ' reopen=' + srvReopen.assigneeId + '/' + srvReopen.status + ' keep=' + srvKeep.assigneeId + '/' + srvKeep.status + ' out=' + srvOut.assigneeId + '/' + srvOut.status }));
  // Capture the sup token + the fixture ticket objects for the Node-side
  // second session (it POSTs changed records straight to /api/records).
  supToken = await ev(`(function(){ return admin.token || ''; })()`);
  const cap = await evj(`(function(){
    var pick = function(id){ var t=tickets.find(function(x){ return x.id===id; }); return t ? JSON.parse(JSON.stringify(t)) : null; };
    return JSON.stringify({ close: pick('T-V352-CLOSE'), reopen: pick('T-V352-REOPEN'), out: pick('T-V352-OUT') });
  })()`);
  remoteTickets['T-V352-CLOSE'] = cap.close;
  remoteTickets['T-V352-REOPEN'] = cap.reopen;
  remoteTickets['T-V352-OUT'] = cap.out;
  note('second session ready: supToken=' + (supToken ? supToken.slice(0, 8) + '...' : 'MISSING') + ' captured=' + Object.keys(remoteTickets).filter(function (k) { return !!remoteTickets[k]; }).join(','));

  // ================= login as op1; scope facts + baseline =================
  const op1 = await loginAs(OP1, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for op1');
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id==='U-V352'; });
    var tC=tickets.find(function(x){ return x.id==='T-V352-CLOSE'; });
    var tR=tickets.find(function(x){ return x.id==='T-V352-REOPEN'; });
    var tK=tickets.find(function(x){ return x.id==='T-V352-KEEP'; });
    var tO=tickets.find(function(x){ return x.id==='T-V352-OUT'; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      closeFound: !!tC, reopenFound: !!tR, keepFound: !!tK, outFound: !!tO,
      closeInScope: tC ? inScopeTicket(tC) : null, reopenInScope: tR ? inScopeTicket(tR) : null,
      keepInScope: tK ? inScopeTicket(tK) : null, outInScope: tO ? inScopeTicket(tO) : null,
      closeStatus: tC ? tC.status : '', reopenStatus: tR ? tR.status : '',
      keepStatus: tK ? tK.status : '', outStatus: tO ? tO.status : ''});
  })()`);
  const opBase = await badgeNow();
  const opCnt0 = await scopedOpenCount();
  const opBaseline = opBase.n;
  check('V352-5 op1 scope baseline (unit-less requester out of coverage; CLOSE/REOPEN/KEEP in scope via the assignee rule, OUT out of scope; badge == scoped open count)', op1.level === 'op' && op1.roleId === 'role-op' && op1.accountId === OP1 && scopeFx.scopeActive === true && scopeFx.userInScope === false && scopeFx.closeFound === true && scopeFx.reopenFound === true && scopeFx.keepFound === true && scopeFx.outFound === true && scopeFx.closeInScope === true && scopeFx.reopenInScope === true && scopeFx.keepInScope === true && scopeFx.outInScope === false && scopeFx.closeStatus === 'open' && scopeFx.reopenStatus === 'closed' && scopeFx.keepStatus === 'open' && scopeFx.outStatus === 'open' && opBase.present === true && opBase.visible === true && opBase.n === opCnt0.n && opCnt0.n >= 2, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + opBase.n + ' scopedOpen=' + opCnt0.n);

  // ================= THE BUG (aiPullNow path): remote close =================
  // The second session closes CLOSE (open -> closed, in OP1's scope), so
  // the scoped open count drops by 1. OP1 calls aiPullNow(): the pull
  // applies the record + renderAll — and (post-fix) refreshes the badge.
  // The badge is read RAW: pre-fix it stays at the baseline (stale).
  const post6 = await remoteCloseTicket('T-V352-CLOSE');
  await sleep(500);
  const srvClose6 = await serverRec('tickets', 'T-V352-CLOSE');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(1200);
  const tAfter6 = await ticketState('T-V352-CLOSE');
  const rawAfter6 = await badgeVal();
  const cntAfter6 = await scopedOpenCount();
  check('V352-6 THE BUG (aiPullNow): second session closes CLOSE remotely — server holds closed, OP1 pull applies it (local closed), ticket badge -1 WITHOUT manual sync', post6.ok === true && srvClose6.found === true && srvClose6.status === 'closed' && tAfter6.found === true && tAfter6.status === 'closed' && rawAfter6.n === opBaseline - 1 && cntAfter6.n === opBaseline - 1, 'post=' + post6.status + ' server=' + srvClose6.status + ' local=' + tAfter6.status + ' badge ' + opBaseline + '→' + rawAfter6.n + ' (raw, no sync) scopedOpen=' + cntAfter6.n);

  // ================= THE BUG (5s periodic pull path): remote reopen =================
  // The second session reopens REOPEN (closed -> open, in OP1's scope),
  // so the scoped open count grows by 1. OP1 does NOT call aiPullNow:
  // the test waits until the periodic pull applies the record (the local
  // ticket turns open), then reads the badge RAW — pre-fix it stays stale.
  const bBefore7 = (await badgeNow()).n;
  const cntBefore7 = await scopedOpenCount();
  const post7 = await remoteReopenTicket('T-V352-REOPEN');
  await sleep(500);
  const srvReopen7 = await serverRec('tickets', 'T-V352-REOPEN');
  const pulled7 = await waitFor(async () => { const t = await ticketState('T-V352-REOPEN'); return t.found === true && t.status === 'open'; }, 30000, 'periodic pull applies the remote reopen');
  const tAfter7 = await ticketState('T-V352-REOPEN');
  const rawAfter7 = await badgeVal();
  const cntAfter7 = await scopedOpenCount();
  check('V352-7 THE BUG (5s periodic pull): second session reopens REOPEN remotely — server holds open, the periodic pull applies it (local open, no aiPullNow call), ticket badge +1 WITHOUT manual sync', post7.ok === true && srvReopen7.found === true && srvReopen7.status === 'open' && pulled7 === true && tAfter7.found === true && tAfter7.status === 'open' && rawAfter7.n === bBefore7 + 1 && cntAfter7.n === bBefore7 + 1 && cntBefore7.n === bBefore7, 'post=' + post7.status + ' server=' + srvReopen7.status + ' pulled=' + pulled7 + ' local=' + tAfter7.status + ' badge ' + bBefore7 + '→' + rawAfter7.n + ' (raw, no sync) scopedOpen=' + cntAfter7.n);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Bulk-close KEEP (open -> closed) as OP1 — the v3.16 sibling path must
  // refresh the badge itself.
  const bBefore8 = (await badgeNow()).n;
  await clearToastLog();
  const bulk8 = await bulkClose(['T-V352-KEEP'], 'بسته شد — تست v352');
  await sleep(1500);
  const tAfter8 = await ticketState('T-V352-KEEP');
  const rawAfter8 = await badgeVal();
  const cntAfter8 = await scopedOpenCount();
  const tlog8 = await toastLog();
  check('V352-8 sibling bulk close still refreshes the badge: bulk-close KEEP (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk8.closed === 1 && tAfter8.found === true && tAfter8.status === 'closed' && !!tAfter8.closedAt && rawAfter8.n === bBefore8 - 1 && cntAfter8.n === bBefore8 - 1 && tlog8.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk8) + ' local=' + tAfter8.status + ' badge ' + bBefore8 + '→' + rawAfter8.n + ' (raw, no sync) scopedOpen=' + cntAfter8.n + ' toasts=' + JSON.stringify(tlog8));

  // ================= gate: remote close of an OUT-OF-SCOPE ticket =================
  // The second session closes OUT (assigned to OP2, out of OP1's scope).
  // The pull applies it locally (op view delivers all tickets) but the
  // scoped open count does not move — the badge must stay exactly put.
  const bBefore9 = (await badgeNow()).n;
  const post9 = await remoteCloseTicket('T-V352-OUT');
  await sleep(500);
  const srvOut9 = await serverRec('tickets', 'T-V352-OUT');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(1200);
  const tAfter9 = await ticketState('T-V352-OUT');
  const rawAfter9 = await badgeVal();
  const cntAfter9 = await scopedOpenCount();
  check('V352-9 gate: second session closes OUT (out of OP1 scope) remotely — server holds closed, OP1 pull applies it (local closed), badge UNCHANGED without manual sync', post9.ok === true && srvOut9.found === true && srvOut9.status === 'closed' && tAfter9.found === true && tAfter9.status === 'closed' && rawAfter9.n === bBefore9 && cntAfter9.n === bBefore9, 'post=' + post9.status + ' server=' + srvOut9.status + ' local=' + tAfter9.status + ' badge ' + bBefore9 + '→' + rawAfter9.n + ' (raw, no sync) scopedOpen=' + cntAfter9.n);

  // ================= final badge agrees with the scoped open count (op1 scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  check('V352-10 final badge agrees with the scoped open count (op1 scope) and equals op1 baseline-1 (remote close -1, remote reopen +1, sibling bulk close -1, out-of-scope close +0)', fin.present === true && fin.n === cntF.n && fin.n === opBaseline - 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' opBaseline=' + opBaseline);
  note('badge arithmetic: baseline ' + opBaseline + ' -1 (V352-6 remote close) +1 (V352-7 remote reopen) -1 (V352-8 sibling bulk close) +0 (V352-9 out-of-scope close) = ' + (opBaseline - 1));

  // ================= role gate: a guest cannot take =================
  const guest = await loginAs(GUEST, '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const bBefore11 = (await badgeNow()).n;
  const guestGate = await evj(`(function(){
    var r1 = ticketTakeByMe({id:'T-V352-GUEST-SYN', assigneeId: ${J(OP2)}, status: 'open'});
    var r2 = ticketTakeByMe({id:'T-V352-GUEST-SYN2', assigneeId: '', status: 'resolved'});
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      canTakeAssigned: canTakeTicket({assigneeId: ${J(OP2)}, status: 'open'}),
      canTakeResolved: canTakeTicket({assigneeId: '', status: 'resolved'}),
      takeAssigned: r1, takeResolved: r2});
  })()`);
  await sleep(800);
  const bAfter11 = await badgeVal();
  check('V352-11 role gate negative: guest (role-guest, level op) — canTakeTicket() false for an assigned ticket and for a resolved ticket, ticketTakeByMe() returns false for both, badge unchanged', guest.level === 'op' && guest.roleId === 'role-guest' && guest.accountId === GUEST && guestGate.canTakeAssigned === false && guestGate.canTakeResolved === false && guestGate.takeAssigned === false && guestGate.takeResolved === false && bAfter11.n === bBefore11, 'guest=' + JSON.stringify(guest) + ' gate=' + JSON.stringify(guestGate) + ' badge ' + bBefore11 + '→' + bAfter11.n);

  // ================= back as sup: server-side proof =================
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for sup2');
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svCloseFin = await serverRec('tickets', 'T-V352-CLOSE');
  const svReopenFin = await serverRec('tickets', 'T-V352-REOPEN');
  const svKeepFin = await serverRec('tickets', 'T-V352-KEEP');
  const svOutFin = await serverRec('tickets', 'T-V352-OUT');
  check('V352-12 server proof (as sup, full view): CLOSE closed (remote), REOPEN open (remote), KEEP closed (sibling bulk close persisted), OUT closed (remote)', svCloseFin.found === true && svCloseFin.status === 'closed' && svReopenFin.found === true && svReopenFin.status === 'open' && svKeepFin.found === true && svKeepFin.status === 'closed' && svOutFin.found === true && svOutFin.status === 'closed', 'serverCLOSE=' + svCloseFin.status + ' serverREOPEN=' + svReopenFin.status + ' serverKEEP=' + svKeepFin.status + ' serverOUT=' + svOutFin.status);
  check('V352-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
