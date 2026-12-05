// check-v343.js — v3.43 drivercheck (marker v3.43-RESREQ-DECIDE-BADGES):
// decideResourceRequest(rrId, status) resolves the linked ticket directly
// (open -> resolved, open count -1) but NEVER called updateNotifBadges(),
// while every sibling ticket status path (tDetailResolve, tDetailReopen /
// tDetailReopenClosed, ticketCloseWithReason, ticketBulkClose/Reopen/
// Resolve, bulkApply, tDetailSave, mergeTickets, trashRestore) refreshes
// the badges. Deciding a resource request therefore left #ticketBadge stale
// until the next reload/refresh. This cycle adds the same updateNotifBadges()
// call inside decideResourceRequest's .then, right after
// renderResourceRequests (one save + one render + badge refresh).
// registerResourceRequest does NOT refresh the badge either, but that is a
// different piece and is NOT touched here — the driver re-syncs the badge
// (badgeNow) after each registration to establish the baseline.
// Server-side state is verified via /api/records after each decision; badge
// deltas are measured against a re-synced baseline before each action
// (everything runs as supervisor, so the scope never changes, except the
// negative-gate section which logs in as a denied op and reads no badge).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.43).
// Writes v343-results.json + v343-console.log
// Usage: bash v2/driver/run-one.sh v343 check-v343.js profile-v343 [EXPECTED_VER=3.43]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v343');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.43';
const LOG = OUT + '/v343-console.log';
const JSON_OUT = OUT + '/v343-results.json';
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
      solution:t.solution||'', closedAt:t.closedAt||'', resolvedAt:t.resolvedAt||''});
  })()`);
}

// Server-side ticket state (proves the decision pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', solution:d.solution||'', resolvedAt:d.resolvedAt||''});
  })()`);
}

// Local + server-side resource-request state for one server record.
async function rrState(rrId) {
  return evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    if(!s) return JSON.stringify({foundServer:false});
    var rr=((s.resourceRequests||[]).find(function(x){ return x.id===${J(rrId)}; }))||null;
    if(!rr) return JSON.stringify({foundServer:true, found:false, n:(s.resourceRequests||[]).length});
    return JSON.stringify({foundServer:true, found:true, id:rr.id, status:rr.status, ticketId:rr.ticketId||'',
      note:rr.note||'', decidedBy:rr.decidedBy||'', decidedAt:rr.decidedAt||'', n:(s.resourceRequests||[]).length});
  })()`);
}
async function serverRrState(rrId) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'servers' && it.id === 'SV-V343'; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    var rr=((d.resourceRequests||[]).find(function(x){ return x.id===${J(rrId)}; }))||null;
    if(!rr) return JSON.stringify({found:true, foundRr:false, n:(d.resourceRequests||[]).length});
    return JSON.stringify({found:true, foundRr:true, id:rr.id, status:rr.status, ticketId:rr.ticketId||'',
      note:rr.note||'', decidedBy:rr.decidedBy||'', decidedAt:rr.decidedAt||'', n:(d.resourceRequests||[]).length});
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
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

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V343-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.43-RESREQ-DECIDE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const fnIdx = tpl.indexOf('function decideResourceRequest(');
  const rrIdx = tpl.indexOf('renderResourceRequests(rec);', fnIdx);
  const updIdx = tpl.indexOf('updateNotifBadges();', rrIdx);
  const m1 = tpl.indexOf(marker);
  const toastIdx = tpl.indexOf("toast(status === 'approved'", fnIdx);
  // The decision must call updateNotifBadges() after renderResourceRequests,
  // before the toast, inside decideResourceRequest (marker comment on the
  // same statement). NOTE: the JS minifier strips comments, so the marker
  // comment never lands in built HTML (v332 checked its marker in the
  // template only, same reason).
  check('V343-0 built HTML shows ' + EXPECTED_VER + ' + decide-badge marker once in template (in decideResourceRequest, after renderResourceRequests, before toast)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && fnIdx > 0 && rrIdx > fnIdx && updIdx > rrIdx && updIdx < m1 && m1 < toastIdx, 'markerTpl=' + markerCount + ' fn=' + (fnIdx > 0) + ' rr=' + (rrIdx > fnIdx) + ' upd=' + (updIdx > rrIdx) + ' upd<m1=' + (updIdx < m1) + ' m1<toast=' + (m1 < toastIdx));
  check('V343-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V343-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V343-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const supAccountId = sup.accountId || '';
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const netId = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  check('V343-3 roster synced (14 entries) + a network expert exists for resreq tickets', ros === true && !!netId.net, 'roster>=14: ' + ros + ' firstNet=' + netId.net);

  // ================= fixtures (supervisor scope: every ticket is in scope) =================
  const fx = await evj(`(function(){
    var u = users[0];
    return JSON.stringify({ requesterId: u ? u.id : null });
  })()`);
  if (!fx.requesterId) { check('V343-4 fixture: a requester exists', false, 'no users'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v343 (' + id + ')', desc: 'فیکسچر درایور v343', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: ${J(fx.requesterId)}, assigneeId: '', createdAt: new Date().toISOString() })); } };
    mk('T-V343-GATE', 'medium', 'open');
    if (!servers.some(function(s){ return s.id==='SV-V343'; })) {
      servers.push(normalizeServer({ id: 'SV-V343', name: 'سرور تستی v343', kind: 'server', host: '127.0.0.1', port: 80, status: 'up', unit: '', resourceRequests: [] }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    return JSON.stringify({ gate: tickets.some(function(t){ return t.id==='T-V343-GATE'; }), srv: !!s, srvName: s ? s.name : '' });
  })()`);
  const srvFx = await serverRrState('RR-NONE');
  const gateFx = await serverTicketState('T-V343-GATE');
  // serverRrState('RR-NONE') proves the server record itself is on the server (found=true).
  await openServerForm('SV-V343');
  const boxOn = await evj(`(function(){
    var box=document.getElementById('sResReqBox');
    var add=document.getElementById('sResReqAdd');
    return JSON.stringify({box: !!box, add: !!add, hasTitle: box ? box.textContent.indexOf('درخواست افزایش منابع')>=0 : false});
  })()`);
  check('V343-4 fixtures: GATE ticket + server SV-V343 on the server, edit form shows the resource-request box with the add button', ids.gate === true && ids.srv === true && srvFx.found === true && gateFx.found === true && gateFx.status === 'open' && boxOn.box === true && boxOn.add === true && boxOn.hasTitle === true, JSON.stringify({ local: ids, serverSrv: srvFx.found, serverGate: gateFx.status, box: boxOn }));

  // ================= baseline badge (supervisor scope) =================
  // Measured here and asserted inside V343-5 (one check, not two).
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  const baseline = base.n;
  const baselineOk = base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 1;

  // ================= RR1: register via UI, then APPROVE via UI =================
  await registerResReq('۳۲ گیگ رم + ۲ ترابایت دیسک (v343-RR1)', 'پیمانکار تستی v343');
  const rr1 = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    var rr=(s.resourceRequests||[]).slice(-1)[0]||null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||''} : {id:''});
  })()`);
  const rr1Ticket = rr1.ticketId ? await ticketState(rr1.ticketId) : { found: false };
  const rr1SrvTicket = rr1.ticketId ? await serverTicketState(rr1.ticketId) : { found: false };
  const rawAfterReg1 = await badgeVal(); // NOTE: registerResourceRequest does NOT refresh the badge (out of scope for this cycle) — raw read is stale here; baseline re-syncs below.
  const b1 = (await badgeNow()).n;
  const rr1Id = rr1.id;
  check('V343-5 register RR1 via UI: baseline badge (sup) shows the scoped open count, then rr pending with a linked open ticket (local + server); re-synced badge +1 (register itself does not refresh — raw badge ' + rawAfterReg1.n + ' before sync)', baselineOk === true && rr1.status === 'pending' && !!rr1.ticketId && rr1Ticket.found === true && rr1Ticket.status === 'open' && rr1SrvTicket.found === true && rr1SrvTicket.status === 'open' && b1 === baseline + 1, 'baseline=' + base.text + ' (' + baseline + ') scopedOpen=' + cnt0.n + ' rr=' + rr1Id + ' ticket=' + rr1.ticketId + ' badge ' + baseline + '→' + b1 + ' (raw after register ' + rawAfterReg1.n + ')');
  await setResReqNote(rr1Id, 'تأیید برای تست v343');
  const before = b1;
  await clickResReqBtn(rr1Id, 'approve');
  const rr1After = await rrState(rr1Id);
  const t1After = await ticketState(rr1.ticketId);
  const badgeAppr1 = await badgeVal();
  let tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT1 = await serverTicketState(rr1.ticketId);
  const svRr1 = await serverRrState(rr1Id);
  check('V343-6 THE BUG: approve RR1 via UI — linked ticket resolved with solution + resolvedAt (local + server), rr approved, badge -1 WITHOUT manual sync, toast «تأیید شد»', rr1After.status === 'approved' && t1After.status === 'resolved' && t1After.solution.indexOf('تأیید شد') >= 0 && !!t1After.resolvedAt && svT1.status === 'resolved' && svT1.solution.indexOf('تأیید شد') >= 0 && !!svT1.resolvedAt && svRr1.status === 'approved' && badgeAppr1.n === before - 1 && tt.indexOf('تأیید شد') >= 0, 'rr=' + rr1After.status + ' ticket=' + t1After.status + ' serverTicket=' + svT1.status + ' badge ' + before + '→' + badgeAppr1.n + ' toast=' + tt);

  // ================= RR2: register via UI, then REJECT via UI =================
  await openServerForm('SV-V343');
  await registerResReq('ارتقای CPU (v343-RR2)', 'پیمانکار تستی v343');
  const rr2 = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    var rr=(s.resourceRequests||[]).slice(-1)[0]||null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||''} : {id:''});
  })()`);
  const b2 = (await badgeNow()).n;
  const rr2Id = rr2.id;
  const before2 = b2;
  await clickResReqBtn(rr2Id, 'reject');
  const rr2After = await rrState(rr2Id);
  const t2After = await ticketState(rr2.ticketId);
  const badgeRej2 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT2 = await serverTicketState(rr2.ticketId);
  const svRr2 = await serverRrState(rr2Id);
  check('V343-7 reject RR2 via UI: linked ticket resolved with «رد شد» solution (local + server), rr rejected, badge -1 WITHOUT manual sync, toast «رد شد»', rr2.status === 'pending' && !!rr2.ticketId && b2 === before - 1 + 1 && rr2After.status === 'rejected' && t2After.status === 'resolved' && t2After.solution.indexOf('رد شد') >= 0 && !!t2After.resolvedAt && svT2.status === 'resolved' && svT2.solution.indexOf('رد شد') >= 0 && svRr2.status === 'rejected' && badgeRej2.n === before2 - 1 && tt.indexOf('رد شد') >= 0, 'rr2=' + rr2Id + ' badge ' + before2 + '→' + badgeRej2.n + ' toast=' + tt);

  // ================= RR3: ticket pre-resolved — decide must NOT move the badge =================
  await openServerForm('SV-V343');
  await registerResReq('دیسک اضافه (v343-RR3)', 'پیمانکار تستی v343');
  const rr3 = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    var rr=(s.resourceRequests||[]).slice(-1)[0]||null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||''} : {id:''});
  })()`);
  const rr3Id = rr3.id;
  await ev(`(function(){
    var t=tickets.find(function(x){ return x.id===${J(rr3.ticketId)}; });
    if(t){ t.status='resolved'; t.solution='حل دستی پیش از تصمیم v343'; t.resolvedAt='2026-01-05T10:00:00.000Z'; }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  const b3 = (await badgeNow()).n;
  const before3 = b3;
  await openServerForm('SV-V343');
  await clickResReqBtn(rr3Id, 'approve');
  const rr3After = await rrState(rr3Id);
  const t3After = await ticketState(rr3.ticketId);
  const badgeAppr3 = await badgeVal();
  tt = await toastText();
  check('V343-8 decide on RR3 whose ticket was ALREADY resolved: badge unchanged, rr approved, ticket stays resolved', rr3.status === 'pending' && !!rr3.ticketId && b3 === before2 - 1 + 1 - 1 && rr3After.status === 'approved' && t3After.status === 'resolved' && badgeAppr3.n === before3 && tt.indexOf('تأیید شد') >= 0, 'rr3=' + rr3Id + ' ticket=' + t3After.status + ' badge ' + before3 + '→' + badgeAppr3.n + ' toast=' + tt);

  // ================= RR4: pending, for the negative gate =================
  await openServerForm('SV-V343');
  await registerResReq('رم اضافه (v343-RR4)', 'پیمانکار تستی v343');
  const rr4 = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V343'; });
    var rr=(s.resourceRequests||[]).slice(-1)[0]||null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||''} : {id:''});
  })()`);
  const rr4Id = rr4.id;
  const b4 = (await badgeNow()).n;

  // ================= negative gate: op with servers.manage denied cannot decide =================
  await ev(`(function(){
    var e=(admin.roster||[]).find(function(r){ return r.id==='1149495006'; });
    if(e) e.permDeny=['servers.manage'];
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const op = await loginAs('1149495006', '1234', 'op');
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced for op');
  // The roster merge refreshes this.permDeny from the server copy (line 23404) — wait until it lands.
  await waitFor(async () => { const g = await evj(`(function(){ return JSON.stringify({d: admin.permDeny||[]}); })()`); return (g.d || []).indexOf('servers.manage') >= 0; }, 20000, 'op permDeny landed');
  const opGate = await evj(`(function(){
    return JSON.stringify({canDecide: canDecideResReq(), permDeny: admin.permDeny||[], level: admin.level, roleId: admin.roleId||''});
  })()`);
  await openServerForm('SV-V343');
  const opBtns = await evj(`(function(){
    var box=document.getElementById('sResReqBox');
    var ap=box ? box.querySelectorAll('[data-resreq-approve]').length : -1;
    var rj=box ? box.querySelectorAll('[data-resreq-reject]').length : -1;
    return JSON.stringify({approveBtns: ap, rejectBtns: rj});
  })()`);
  check('V343-9 gate negative: op with servers.manage denied (roster permDeny) — canDecideResReq() false, NO approve/reject buttons render for pending RR4', op.level === 'op' && op.roleId === 'role-op' && opGate.canDecide === false && (opGate.permDeny || []).indexOf('servers.manage') >= 0 && opBtns.approveBtns === 0 && opBtns.rejectBtns === 0, JSON.stringify({ op: op, gate: opGate, btns: opBtns }));

  // ================= restore the op's perms, back as sup, approve RR4 =================
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){
    var e=(admin.roster||[]).find(function(r){ return r.id==='1149495006'; });
    if(e) e.permDeny=[];
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const restored = await evj(`(function(){
    var e=(admin.roster||[]).find(function(r){ return r.id==='1149495006'; });
    return JSON.stringify({permDeny: e ? (e.permDeny||[]) : null, canDecide: canDecideResReq()});
  })()`);
  const supBaseline = (await badgeNow()).n;
  const before4 = supBaseline;
  await openServerForm('SV-V343');
  await clickResReqBtn(rr4Id, 'approve');
  const rr4After = await rrState(rr4Id);
  const t4After = await ticketState(rr4.ticketId);
  const badgeAppr4 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT4 = await serverTicketState(rr4.ticketId);
  check('V343-10 perms restored + back as sup: op permDeny cleared, sup can decide again, approve RR4 — ticket resolved (local + server), badge -1 WITHOUT manual sync', sup2.level === 'sup' && (restored.permDeny || []).length === 0 && restored.canDecide === true && supBaseline === b4 && rr4After.status === 'approved' && t4After.status === 'resolved' && svT4.status === 'resolved' && badgeAppr4.n === before4 - 1 && tt.indexOf('تأیید شد') >= 0, 'restored=' + JSON.stringify(restored) + ' supBaseline=' + supBaseline + ' (b4=' + b4 + ') badge ' + before4 + '→' + badgeAppr4.n + ' toast=' + tt);

  // ================= RR1 decision fields (local + server) =================
  const rr1Full = await rrState(rr1Id);
  const svRr1Full = await serverRrState(rr1Id);
  check('V343-11 RR1 decision fields kept: status approved, note «تأیید برای تست v343», decidedBy = supervisor account, decidedAt set (local + server)', rr1Full.status === 'approved' && rr1Full.note === 'تأیید برای تست v343' && rr1Full.decidedBy === supAccountId && !!rr1Full.decidedAt && svRr1Full.status === 'approved' && svRr1Full.note === 'تأیید برای تست v343' && svRr1Full.decidedBy === supAccountId && !!svRr1Full.decidedAt, 'local=' + JSON.stringify({note: rr1Full.note, by: rr1Full.decidedBy, at: !!rr1Full.decidedAt}) + ' server=' + JSON.stringify({note: svRr1Full.note, by: svRr1Full.decidedBy, at: !!svRr1Full.decidedAt}) + ' sup=' + supAccountId);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  const beforeG = (await badgeNow()).n;
  await openDetail('T-V343-GATE');
  await setDetailSolution('راه‌حل تستی v343');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V343-GATE');
  const svG = await serverTicketState('T-V343-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V343-12 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === beforeG - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + beforeG + '→' + badgeG.n + ' toast=' + tt);

  // ================= final: badge agrees with the scoped open count (sup scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the sup baseline: registers +4 (RR1..RR4), decisions -4 (approve RR1, reject RR2, pre-resolve T3, approve RR4), RR3 decide 0, GATE resolve -1 => baseline - 1.
  check('V343-13 final badge agrees with the scoped open count (sup scope) and equals baseline -1 (registers +4, decisions -4, GATE resolve -1) and the sup baseline after re-login', fin.present === true && fin.n === cntF.n && fin.n === baseline - 1 && fin.n === supBaseline - 2, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline + ' baseline=' + baseline);
  check('V343-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
