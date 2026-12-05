// check-v344.js — v3.44 drivercheck (marker v3.44-RESREQ-REGISTER-BADGES):
// registerResourceRequest(details, contractor) creates a fresh open ticket
// (tickets.push(t) with status 'open', open count +1) but NEVER called
// updateNotifBadges() — in store.save().then(...) it only called
// renderResourceRequests(rec) + toast, while every sibling ticket-creation
// path refreshes the badges. Registering a resource request therefore left
// #ticketBadge stale until the next reload/refresh. This cycle adds the same
// updateNotifBadges() call inside registerResourceRequest's .then, right
// after renderResourceRequests (one save + one render + badge refresh).
// decideResourceRequest is NOT touched here (its v3.43 badge refresh stays
// as the sibling guard); the driver approves RR1 to prove it still works.
// Server-side state is verified via /api/records after each registration;
// badge deltas are measured against a re-synced baseline before each action
// (everything runs as supervisor, so the scope never changes).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.44).
// Writes v344-results.json + v344-console.log
// Usage: bash v2/driver/run-one.sh v344 check-v344.js profile-v344 [EXPECTED_VER=3.44]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v344');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.44';
const LOG = OUT + '/v344-console.log';
const JSON_OUT = OUT + '/v344-results.json';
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

// Server-side ticket state (proves the registration pushed the change, not a local mutation).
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
    var s=servers.find(function(x){ return x.id==='SV-V344'; });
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
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'servers' && it.id === 'SV-V344'; });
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
    var s=servers.find(function(x){ return x.id==='SV-V344'; });
    var rr=s ? (s.resourceRequests||[]).slice(-1)[0]||null : null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||'', n:(s.resourceRequests||[]).length} : {id:'', n: s ? (s.resourceRequests||[]).length : -1});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V344-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.44-RESREQ-REGISTER-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const fnIdx = tpl.indexOf('function registerResourceRequest(');
  const rrIdx = tpl.indexOf('renderResourceRequests(rec);', fnIdx);
  const updIdx = tpl.indexOf('updateNotifBadges();', rrIdx);
  const m1 = tpl.indexOf(marker);
  const toastIdx = tpl.indexOf("toast('درخواست ثبت شد", fnIdx);
  // The registration must call updateNotifBadges() after renderResourceRequests,
  // before the toast, inside registerResourceRequest (marker comment on the
  // same statement). NOTE: the JS minifier strips comments, so the marker
  // comment never lands in built HTML (v332 checked its marker in the
  // template only, same reason).
  check('V344-0 built HTML shows ' + EXPECTED_VER + ' + register-badge marker once in template (in registerResourceRequest, after renderResourceRequests, before toast)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && fnIdx > 0 && rrIdx > fnIdx && updIdx > rrIdx && updIdx < m1 && m1 < toastIdx, 'markerTpl=' + markerCount + ' fn=' + (fnIdx > 0) + ' rr=' + (rrIdx > fnIdx) + ' upd=' + (updIdx > rrIdx) + ' upd<m1=' + (updIdx < m1) + ' m1<toast=' + (m1 < toastIdx));
  check('V344-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V344-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V344-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const supAccountId = sup.accountId || '';
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const netId = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  check('V344-3 roster synced (14 entries) + a network expert exists for resreq tickets', ros === true && !!netId.net, 'roster>=14: ' + ros + ' firstNet=' + netId.net);

  // ================= fixtures (supervisor scope: every ticket is in scope) =================
  const fx = await evj(`(function(){
    var u = users[0];
    return JSON.stringify({ requesterId: u ? u.id : null });
  })()`);
  if (!fx.requesterId) { check('V344-4 fixture: a requester exists', false, 'no users'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v344 (' + id + ')', desc: 'فیکسچر درایور v344', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: ${J(fx.requesterId)}, assigneeId: '', createdAt: new Date().toISOString() })); } };
    mk('T-V344-GATE', 'medium', 'open');
    if (!servers.some(function(s){ return s.id==='SV-V344'; })) {
      servers.push(normalizeServer({ id: 'SV-V344', name: 'سرور تستی v344', kind: 'server', host: '127.0.0.1', port: 80, status: 'up', unit: '', resourceRequests: [] }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V344'; });
    return JSON.stringify({ gate: tickets.some(function(t){ return t.id==='T-V344-GATE'; }), srv: !!s, srvName: s ? s.name : '' });
  })()`);
  const srvFx = await serverRrState('RR-NONE');
  const gateFx = await serverTicketState('T-V344-GATE');
  // serverRrState('RR-NONE') proves the server record itself is on the server (found=true).
  await openServerForm('SV-V344');
  const boxOn = await evj(`(function(){
    var box=document.getElementById('sResReqBox');
    var add=document.getElementById('sResReqAdd');
    return JSON.stringify({box: !!box, add: !!add, hasTitle: box ? box.textContent.indexOf('درخواست افزایش منابع')>=0 : false});
  })()`);
  check('V344-4 fixtures: GATE ticket + server SV-V344 on the server, edit form shows the resource-request box with the add button', ids.gate === true && ids.srv === true && srvFx.found === true && gateFx.found === true && gateFx.status === 'open' && boxOn.box === true && boxOn.add === true && boxOn.hasTitle === true, JSON.stringify({ local: ids, serverSrv: srvFx.found, serverGate: gateFx.status, box: boxOn }));

  // ================= baseline badge (supervisor scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  const baseline = base.n;
  const baselineOk = base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 1;

  // ================= RR1: register via UI — THE BUG: badge must move +1 WITHOUT manual sync =================
  await registerResReq('۳۲ گیگ رم + ۲ ترابایت دیسک (v344-RR1)', 'پیمانکار تستی v344');
  const rr1 = await lastRr();
  const rr1Ticket = rr1.ticketId ? await ticketState(rr1.ticketId) : { found: false };
  const rr1SrvTicket = rr1.ticketId ? await serverTicketState(rr1.ticketId) : { found: false };
  const rawAfterReg1 = await badgeVal(); // registerResourceRequest now refreshes the badge itself — raw read must already be baseline+1.
  let tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const rr1Srv = await serverRrState(rr1.id);
  const rr1Id = rr1.id;
  check('V344-5 THE BUG: register RR1 via UI — rr pending with a linked open ticket (local + server), badge +1 WITHOUT manual sync, toast «ثبت شد»', baselineOk === true && rr1.status === 'pending' && !!rr1.ticketId && rr1Ticket.found === true && rr1Ticket.status === 'open' && rr1SrvTicket.found === true && rr1SrvTicket.status === 'open' && rr1Srv.foundRr === true && rr1Srv.status === 'pending' && rawAfterReg1.n === baseline + 1 && tt.indexOf('ثبت شد') >= 0, 'baseline=' + base.text + ' (' + baseline + ') scopedOpen=' + cnt0.n + ' rr=' + rr1Id + ' ticket=' + rr1.ticketId + ' badge ' + baseline + '→' + rawAfterReg1.n + ' (raw, no sync) toast=' + tt);

  // ================= RR2: register via UI again — badge +1 again, no manual sync =================
  const before2 = rawAfterReg1.n;
  await openServerForm('SV-V344');
  await registerResReq('ارتقای CPU (v344-RR2)', 'پیمانکار تستی v344');
  const rr2 = await lastRr();
  const rr2Ticket = rr2.ticketId ? await ticketState(rr2.ticketId) : { found: false };
  const rawAfterReg2 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const rr2SrvTicket = rr2.ticketId ? await serverTicketState(rr2.ticketId) : { found: false };
  const rr2Id = rr2.id;
  check('V344-6 register RR2 via UI: rr pending with a linked open ticket (local + server), badge +1 again WITHOUT manual sync', rr2.status === 'pending' && !!rr2.ticketId && rr2Ticket.found === true && rr2Ticket.status === 'open' && rr2SrvTicket.found === true && rr2SrvTicket.status === 'open' && rawAfterReg2.n === before2 + 1 && tt.indexOf('ثبت شد') >= 0, 'rr2=' + rr2Id + ' badge ' + before2 + '→' + rawAfterReg2.n + ' toast=' + tt);

  // ================= negative: no server name — register must be rejected, badge unchanged =================
  const nBefore7 = (await lastRr()).n;
  const bBefore7 = (await badgeNow()).n;
  await openServerForm('SV-V344');
  await ev(`(function(){ var n=document.getElementById('sName'); if(n) n.value=''; return 'ok'; })()`);
  await registerResReq('رم اضافه (v344-NOSRV)', 'پیمانکار تستی v344');
  const nAfter7 = (await lastRr()).n;
  const bAfter7 = await badgeVal();
  tt = await toastText();
  await ev(`(function(){ var n=document.getElementById('sName'); if(n) n.value='سرور تستی v344'; return 'ok'; })()`);
  check('V344-7 negative no-server: empty server name — register rejected, no new rr, badge unchanged, toast «اول نام سرور را بنویسید»', nAfter7 === nBefore7 && bAfter7.n === bBefore7 && tt.indexOf('اول نام سرور را بنویسید') >= 0, 'rrs ' + nBefore7 + '→' + nAfter7 + ' badge ' + bBefore7 + '→' + bAfter7.n + ' toast=' + tt);

  // ================= negative: no network expert — register must be rejected, badge unchanged =================
  const nBefore8 = (await lastRr()).n;
  const bBefore8 = (await badgeNow()).n;
  await ev(`(function(){
    (admin.roster||[]).forEach(function(r){ if(r.roleId==='role-net'){ r.disabled=true; } });
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const netGone = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  await openServerForm('SV-V344');
  await registerResReq('دیسک اضافه (v344-NONET)', 'پیمانکار تستی v344');
  const nAfter8 = (await lastRr()).n;
  const bAfter8 = await badgeVal();
  tt = await toastText();
  // Restore the network experts (local + server) whatever happened.
  await ev(`(function(){
    (admin.roster||[]).forEach(function(r){ if(r.roleId==='role-net'){ r.disabled=false; } });
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const netBack = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  check('V344-8 negative no-expert: all role-net roster entries disabled — register rejected, no new rr, badge unchanged, toast «کارشناس سخت‌افزار فعالی پیدا نشد», experts restored', netGone.net === '' && nAfter8 === nBefore8 && bAfter8.n === bBefore8 && tt.indexOf('کارشناس سخت‌افزار فعالی پیدا نشد') >= 0 && !!netBack.net, 'net before=' + JSON.stringify(netGone) + ' rrs ' + nBefore8 + '→' + nAfter8 + ' badge ' + bBefore8 + '→' + bAfter8.n + ' toast=' + tt + ' netBack=' + netBack.net);

  // ================= negative: empty details — UI guard rejects, badge unchanged =================
  const nBefore9 = (await lastRr()).n;
  const bBefore9 = (await badgeNow()).n;
  await openServerForm('SV-V344');
  await ev(`(function(){
    var d=document.getElementById('sResReqDetails'); if(d) d.value='';
    var c=document.getElementById('sResReqContractor'); if(c) c.value='پیمانکار تستی v344';
    var b=document.getElementById('sResReqAdd'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
  const nAfter9 = (await lastRr()).n;
  const bAfter9 = await badgeVal();
  tt = await toastText();
  check('V344-9 negative empty-details: UI guard rejects, no new rr, badge unchanged, toast «منابع موردنیاز را بنویسید»', nAfter9 === nBefore9 && bAfter9.n === bBefore9 && tt.indexOf('منابع موردنیاز را بنویسید') >= 0, 'rrs ' + nBefore9 + '→' + nAfter9 + ' badge ' + bBefore9 + '→' + bAfter9.n + ' toast=' + tt);

  // ================= sibling (v3.43): approve RR1 still refreshes the badge -1 =================
  const before10 = (await badgeNow()).n;
  await setResReqNote(rr1Id, 'تأیید برای تست v344');
  await clickResReqBtn(rr1Id, 'approve');
  const rr1After = await rrState(rr1Id);
  const t1After = await ticketState(rr1.ticketId);
  const badgeAppr1 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT1 = await serverTicketState(rr1.ticketId);
  const svRr1 = await serverRrState(rr1Id);
  check('V344-10 sibling v3.43: approve RR1 via UI — linked ticket resolved with solution + resolvedAt (local + server), rr approved, badge -1 WITHOUT manual sync, toast «تأیید شد»', rr1After.status === 'approved' && t1After.status === 'resolved' && t1After.solution.indexOf('تأیید شد') >= 0 && !!t1After.resolvedAt && svT1.status === 'resolved' && svT1.solution.indexOf('تأیید شد') >= 0 && !!svT1.resolvedAt && svRr1.status === 'approved' && badgeAppr1.n === before10 - 1 && tt.indexOf('تأیید شد') >= 0, 'rr=' + rr1After.status + ' ticket=' + t1After.status + ' serverTicket=' + svT1.status + ' badge ' + before10 + '→' + badgeAppr1.n + ' toast=' + tt);

  // ================= RR2 registration fields kept (local + server) =================
  const rr2Full = await rrState(rr2Id);
  const svRr2Full = await serverRrState(rr2Id);
  check('V344-11 RR2 registration fields kept: status pending, ticketId linked, requestedBy = supervisor account, createdAt set (local + server)', rr2Full.status === 'pending' && rr2Full.ticketId === rr2.ticketId && rr2Full.requestedBy === supAccountId && !!rr2Full.createdAt && svRr2Full.status === 'pending' && svRr2Full.ticketId === rr2.ticketId && svRr2Full.requestedBy === supAccountId && !!svRr2Full.createdAt, 'local=' + JSON.stringify({by: rr2Full.requestedBy, at: !!rr2Full.createdAt, ticket: rr2Full.ticketId}) + ' server=' + JSON.stringify({by: svRr2Full.requestedBy, at: !!svRr2Full.createdAt, ticket: svRr2Full.ticketId}) + ' sup=' + supAccountId);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  const beforeG = (await badgeNow()).n;
  await openDetail('T-V344-GATE');
  await setDetailSolution('راه‌حل تستی v344');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V344-GATE');
  const svG = await serverTicketState('T-V344-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V344-12 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === beforeG - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + beforeG + '→' + badgeG.n + ' toast=' + tt);

  // ================= final: badge agrees with the scoped open count (sup scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the sup baseline: registers +2 (RR1, RR2), negatives 0, RR1 approve -1, GATE resolve -1 => baseline.
  check('V344-13 final badge agrees with the scoped open count (sup scope) and equals baseline (registers +2, approve -1, GATE resolve -1)', fin.present === true && fin.n === cntF.n && fin.n === baseline, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + baseline);
  check('V344-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
