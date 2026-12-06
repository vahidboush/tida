// check-v346.js — v3.46 drivercheck (marker v3.46-SETUP-TICKET-BADGES):
// The «ثبت تیکت تازه برای کارشناس سخت‌افزار» button in the project drawer's
// setup section (renderMzSetupSection / mzSetupNewTicket) creates a fresh
// open ticket (tickets.push(t) with status 'open', open count +1) but NEVER
// called updateNotifBadges() — in store.save().then(...) it only updated the
// linked-ticket select + toast, while every sibling ticket-creation path
// refreshes the badges (ticket form ~8178, sendTicketMessage ~10544,
// autoTicketForDownServer ~11356, ablagh ~8508, registerResourceRequest
// v3.44, decideResourceRequest v3.43). Creating a setup ticket therefore
// left #ticketBadge stale until the next reload/refresh. This cycle adds the
// same updateNotifBadges() call inside mzSetupNewTicket's .then, right after
// the toast (one save + select update + toast + badge refresh).
// registerResourceRequest is NOT touched here (its v3.44 badge refresh stays
// as the sibling guard); the driver registers an RR to prove it still works.
// Server-side state is verified via /api/records after each creation;
// badge deltas are measured against a re-synced baseline before each action
// (everything runs as supervisor, so the scope never changes).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.46).
// Writes v346-results.json + v346-console.log
// Usage: bash v2/driver/run-one.sh v346 check-v346.js profile-v346 [EXPECTED_VER=3.46]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v346');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.46';
const LOG = OUT + '/v346-console.log';
const JSON_OUT = OUT + '/v346-results.json';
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
      resolvedAt:t.resolvedAt||''});
  })()`);
}

// Server-side ticket state (proves the creation pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', origin:d.origin||'',
      categoryId:d.categoryId||'', priority:d.priority||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', resolvedAt:d.resolvedAt||''});
  })()`);
}

// Local + server-side resource-request state for one server record.
async function rrState(rrId) {
  return evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V346'; });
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
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'servers' && it.id === 'SV-V346'; });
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
    var s=servers.find(function(x){ return x.id==='SV-V346'; });
    var rr=s ? (s.resourceRequests||[]).slice(-1)[0]||null : null;
    return JSON.stringify(rr ? {id:rr.id, status:rr.status, ticketId:rr.ticketId||'', n:(s.resourceRequests||[]).length} : {id:'', n: s ? (s.resourceRequests||[]).length : -1});
  })()`);
}

// ================= setup-ticket flow (the piece under test) =================
async function openSetupDrawer() {
  await ev(`(function(){ openProjectDrawer(null, true); return 'ok'; })()`);
  await sleep(900);
}

async function setupDrawerState() {
  return evj(`(function(){
    var box=document.getElementById('mzSetupBox');
    var srv=document.getElementById('mzSetupServer');
    var nt=document.getElementById('mzSetupNewTicket');
    var sel=document.getElementById('mzSetupTicket');
    return JSON.stringify({box: !!box, hasTitle: box ? box.textContent.indexOf('راه‌اندازی سرور/سامانه')>=0 : false,
      srv: !!srv, srvOpts: srv ? srv.options.length : -1, nt: !!nt,
      ntLabel: nt ? nt.textContent : '', sel: !!sel});
  })()`);
}

async function createSetupTicket(serverId) {
  await ev(`(function(){
    var s=document.getElementById('mzSetupServer'); if(s) s.value=${J(serverId)};
    var b=document.getElementById('mzSetupNewTicket'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1800);
}

async function lastSetupTicket() {
  return evj(`(function(){
    var list=tickets.filter(function(t){ return t.origin==='setup'; });
    var t=list.slice(-1)[0]||null;
    return JSON.stringify(t ? {id:t.id, status:t.status, title:t.title||'', origin:t.origin||'',
      categoryId:t.categoryId||'', priority:t.priority||'', assigneeId:t.assigneeId||'', n:list.length}
      : {id:'', n:list.length});
  })()`);
}

async function setupTicketSelectState(ticketId) {
  return evj(`(function(){
    var sel=document.getElementById('mzSetupTicket');
    if(!sel) return JSON.stringify({present:false});
    var opt=null;
    for (var i=0; i<sel.options.length; i++) { if (sel.options[i].value===${J(ticketId)}) { opt=sel.options[i]; break; } }
    return JSON.stringify({present:true, hasOpt: !!opt, selected: sel.value, optText: opt ? opt.textContent : ''});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V346-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.46-SETUP-TICKET-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const hIdx = tpl.indexOf("getElementById('mzSetupNewTicket')");
  const toastIdx = tpl.indexOf("toast('تیکت به کارشناس سخت‌افزار رفت')", hIdx);
  const updIdx = tpl.indexOf('updateNotifBadges();', toastIdx);
  const m1 = tpl.indexOf(marker);
  // The setup-ticket handler must call updateNotifBadges() after the toast,
  // inside mzSetupNewTicket's .then (marker comment on the same statement).
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V346-0 built HTML shows ' + EXPECTED_VER + ' + setup-badge marker once in template (in mzSetupNewTicket handler, after toast)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && hIdx > 0 && toastIdx > hIdx && updIdx > toastIdx && updIdx < m1, 'markerTpl=' + markerCount + ' h=' + (hIdx > 0) + ' toast=' + (toastIdx > hIdx) + ' upd=' + (updIdx > toastIdx) + ' upd<m1=' + (updIdx < m1));
  check('V346-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V346-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V346-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const supAccountId = sup.accountId || '';
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const netId = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  check('V346-3 roster synced (14 entries) + a network expert exists for setup tickets', ros === true && !!netId.net, 'roster>=14: ' + ros + ' firstNet=' + netId.net);

  // ================= fixtures (supervisor scope: every ticket is in scope) =================
  const fx = await evj(`(function(){
    var u = users[0];
    return JSON.stringify({ requesterId: u ? u.id : null });
  })()`);
  if (!fx.requesterId) { check('V346-4 fixture: a requester exists', false, 'no users'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v346 (' + id + ')', desc: 'فیکسچر درایور v346', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, requesterId: ${J(fx.requesterId)}, assigneeId: '', createdAt: new Date().toISOString() })); } };
    mk('T-V346-GATE', 'medium', 'open');
    if (!servers.some(function(s){ return s.id==='SV-V346'; })) {
      servers.push(normalizeServer({ id: 'SV-V346', name: 'سرور تستی v346', kind: 'server', host: '127.0.0.1', port: 80, status: 'up', unit: '', resourceRequests: [] }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var s=servers.find(function(x){ return x.id==='SV-V346'; });
    return JSON.stringify({ gate: tickets.some(function(t){ return t.id==='T-V346-GATE'; }), srv: !!s, srvName: s ? s.name : '' });
  })()`);
  const srvFx = await serverRrState('RR-NONE');
  const gateFx = await serverTicketState('T-V346-GATE');
  // serverRrState('RR-NONE') proves the server record itself is on the server (found=true).
  await openSetupDrawer();
  const drawer = await setupDrawerState();
  check('V346-4 fixtures: GATE ticket + server SV-V346 on the server, setup drawer shows the rollout section with server select + new-ticket button', ids.gate === true && ids.srv === true && srvFx.found === true && gateFx.found === true && gateFx.status === 'open' && drawer.box === true && drawer.hasTitle === true && drawer.srv === true && drawer.srvOpts >= 1 && drawer.nt === true && drawer.ntLabel.indexOf('ثبت تیکت تازه') >= 0 && drawer.sel === true, JSON.stringify({ local: ids, serverSrv: srvFx.found, serverGate: gateFx.status, drawer: drawer }));

  // ================= baseline badge (supervisor scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  const baseline = base.n;
  const baselineOk = base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 1;

  // ================= setup ticket 1: create via UI — THE BUG: badge must move +1 WITHOUT manual sync =================
  await createSetupTicket('SV-V346');
  const st1 = await lastSetupTicket();
  const st1Local = st1.id ? await ticketState(st1.id) : { found: false };
  const st1Srv = st1.id ? await serverTicketState(st1.id) : { found: false };
  const sel1 = st1.id ? await setupTicketSelectState(st1.id) : { present: false };
  const rawAfter1 = await badgeVal(); // mzSetupNewTicket now refreshes the badge itself — raw read must already be baseline+1.
  let tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V346-5 THE BUG: setup ticket 1 via UI — open setup ticket (local + server), badge +1 WITHOUT manual sync, toast «تیکت به کارشناس سخت‌افزار رفت», linked-ticket select gains + selects it', baselineOk === true && st1.n === 1 && !!st1.id && st1.status === 'open' && st1Local.found === true && st1Local.status === 'open' && st1Srv.found === true && st1Srv.status === 'open' && rawAfter1.n === baseline + 1 && tt.indexOf('تیکت به کارشناس سخت‌افزار رفت') >= 0 && sel1.present === true && sel1.hasOpt === true && sel1.selected === st1.id, 'baseline=' + base.text + ' (' + baseline + ') scopedOpen=' + cnt0.n + ' ticket=' + st1.id + ' badge ' + baseline + '→' + rawAfter1.n + ' (raw, no sync) toast=' + tt + ' sel=' + JSON.stringify(sel1));
  const st1Id = st1.id;

  // ================= setup ticket 2: create via UI again — badge +1 again, no manual sync =================
  const before2 = rawAfter1.n;
  await openSetupDrawer();
  await createSetupTicket('SV-V346');
  const st2 = await lastSetupTicket();
  const st2Local = st2.id ? await ticketState(st2.id) : { found: false };
  const rawAfter2 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const st2Srv = st2.id ? await serverTicketState(st2.id) : { found: false };
  const st2Id = st2.id;
  check('V346-6 setup ticket 2 via UI: open setup ticket (local + server), badge +1 again WITHOUT manual sync', st2.n === 2 && !!st2.id && st2.id !== st1Id && st2.status === 'open' && st2Local.found === true && st2Local.status === 'open' && st2Srv.found === true && st2Srv.status === 'open' && rawAfter2.n === before2 + 1 && tt.indexOf('تیکت به کارشناس سخت‌افزار رفت') >= 0, 'ticket2=' + st2Id + ' badge ' + before2 + '→' + rawAfter2.n + ' toast=' + tt);

  // ================= negative: no server selected — creation must be rejected, badge unchanged =================
  const nBefore7 = (await lastSetupTicket()).n;
  const bBefore7 = (await badgeNow()).n;
  await openSetupDrawer();
  await ev(`(function(){ var b=document.getElementById('mzSetupNewTicket'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  const nAfter7 = (await lastSetupTicket()).n;
  const bAfter7 = await badgeVal();
  tt = await toastText();
  check('V346-7 negative no-server: no target server selected — creation rejected, no new setup ticket, badge unchanged, toast «اول سرور/سامانه هدف را انتخاب کنید»', nAfter7 === nBefore7 && bAfter7.n === bBefore7 && tt.indexOf('اول سرور/سامانه هدف را انتخاب کنید') >= 0, 'setupTickets ' + nBefore7 + '→' + nAfter7 + ' badge ' + bBefore7 + '→' + bAfter7.n + ' toast=' + tt);

  // ================= negative: no network expert — creation must be rejected, badge unchanged =================
  const nBefore8 = (await lastSetupTicket()).n;
  const bBefore8 = (await badgeNow()).n;
  await ev(`(function(){
    (admin.roster||[]).forEach(function(r){ if(r.roleId==='role-net'){ r.disabled=true; } });
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const netGone = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  await openSetupDrawer();
  await createSetupTicket('SV-V346');
  const nAfter8 = (await lastSetupTicket()).n;
  const bAfter8 = await badgeVal();
  tt = await toastText();
  // Restore the network experts (local + server) whatever happened.
  await ev(`(function(){
    (admin.roster||[]).forEach(function(r){ if(r.roleId==='role-net'){ r.disabled=false; } });
    return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const netBack = await evj(`(function(){ return JSON.stringify({net: firstNetRosterId()||''}); })()`);
  check('V346-8 negative no-expert: all role-net roster entries disabled — creation rejected, no new setup ticket, badge unchanged, toast «کارشناس سخت‌افزار فعالی پیدا نشد», experts restored', netGone.net === '' && nAfter8 === nBefore8 && bAfter8.n === bBefore8 && tt.indexOf('کارشناس سخت‌افزار فعالی پیدا نشد') >= 0 && !!netBack.net, 'net before=' + JSON.stringify(netGone) + ' setupTickets ' + nBefore8 + '→' + nAfter8 + ' badge ' + bBefore8 + '→' + bAfter8.n + ' toast=' + tt + ' netBack=' + netBack.net);

  // ================= sibling (v3.44): registerResourceRequest still refreshes the badge +1 =================
  const before9 = (await badgeNow()).n;
  await openServerForm('SV-V346');
  await registerResReq('۳۲ گیگ رم + ۲ ترابایت دیسک (v346-RR1)', 'پیمانکار تستی v346');
  const rr1 = await lastRr();
  const rr1Ticket = rr1.ticketId ? await ticketState(rr1.ticketId) : { found: false };
  const rawAfterRr = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const rr1SrvTicket = rr1.ticketId ? await serverTicketState(rr1.ticketId) : { found: false };
  const rr1Id = rr1.id;
  check('V346-9 sibling v3.44: register RR1 via UI — rr pending with a linked open ticket (local + server), badge +1 WITHOUT manual sync, toast «ثبت شد»', rr1.status === 'pending' && !!rr1.ticketId && rr1Ticket.found === true && rr1Ticket.status === 'open' && rr1SrvTicket.found === true && rr1SrvTicket.status === 'open' && rawAfterRr.n === before9 + 1 && tt.indexOf('ثبت شد') >= 0, 'rr=' + rr1Id + ' ticket=' + rr1.ticketId + ' badge ' + before9 + '→' + rawAfterRr.n + ' toast=' + tt);

  // ================= sibling (v3.43): approve RR1 still refreshes the badge -1 =================
  const before10 = (await badgeNow()).n;
  await setResReqNote(rr1Id, 'تأیید برای تست v346');
  await clickResReqBtn(rr1Id, 'approve');
  const rr1After = await rrState(rr1Id);
  const t1After = await ticketState(rr1.ticketId);
  const badgeAppr1 = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svT1 = await serverTicketState(rr1.ticketId);
  const svRr1 = await serverRrState(rr1Id);
  check('V346-10 sibling v3.43: approve RR1 via UI — linked ticket resolved with solution + resolvedAt (local + server), rr approved, badge -1 WITHOUT manual sync, toast «تأیید شد»', rr1After.status === 'approved' && t1After.status === 'resolved' && t1After.solution.indexOf('تأیید شد') >= 0 && !!t1After.resolvedAt && svT1.status === 'resolved' && svT1.solution.indexOf('تأیید شد') >= 0 && !!svT1.resolvedAt && svRr1.status === 'approved' && badgeAppr1.n === before10 - 1 && tt.indexOf('تأیید شد') >= 0, 'rr=' + rr1After.status + ' ticket=' + t1After.status + ' serverTicket=' + svT1.status + ' badge ' + before10 + '→' + badgeAppr1.n + ' toast=' + tt);

  // ================= setup ticket 2 fields kept (local + server) =================
  const st2Full = await ticketState(st2Id);
  const st2SrvFull = await serverTicketState(st2Id);
  check('V346-11 setup ticket 2 fields kept: origin setup, category tc-network, priority high, assignee = network expert, title «راه‌اندازی» (local + server)', st2Full.origin === 'setup' && st2Full.categoryId === 'tc-network' && st2Full.priority === 'high' && st2Full.assigneeId === netId.net && st2Full.title.indexOf('راه‌اندازی') >= 0 && st2SrvFull.origin === 'setup' && st2SrvFull.categoryId === 'tc-network' && st2SrvFull.priority === 'high' && st2SrvFull.assigneeId === netId.net, 'local=' + JSON.stringify({origin: st2Full.origin, cat: st2Full.categoryId, prio: st2Full.priority, assignee: st2Full.assigneeId}) + ' server=' + JSON.stringify({origin: st2SrvFull.origin, cat: st2SrvFull.categoryId, prio: st2SrvFull.priority, assignee: st2SrvFull.assigneeId}) + ' net=' + netId.net);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  const beforeG = (await badgeNow()).n;
  await openDetail('T-V346-GATE');
  await setDetailSolution('راه‌حل تستی v346');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V346-GATE');
  const svG = await serverTicketState('T-V346-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V346-12 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === beforeG - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + beforeG + '→' + badgeG.n + ' toast=' + tt);

  // ================= final: badge agrees with the scoped open count (sup scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the sup baseline: setup tickets +2, RR register +1, RR approve -1, GATE resolve -1 => baseline+1.
  check('V346-13 final badge agrees with the scoped open count (sup scope) and equals baseline+1 (setup +2, RR +1, approve -1, GATE resolve -1)', fin.present === true && fin.n === cntF.n && fin.n === baseline + 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + baseline);
  check('V346-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
