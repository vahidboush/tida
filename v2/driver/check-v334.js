// check-v334.js — v3.34 drivercheck (marker v3.34-TICKET-BULK-APPLY-BADGES):
// bulkApply in the ticket bulk bar changed ticket statuses (open count drives
// #ticketBadge) but never refreshed the notification badges — every sibling
// bulk path (ticketBulkClose / ticketBulkReopen / ticketBulkResolve) and the
// single-ticket status paths call updateNotifBadges() after save+render.
// After a bulkApply that closed/resolved tickets the sidebar ticket badge
// kept showing the old open count until something else refreshed it. This
// cycle adds the same updateNotifBadges() call to bulkApply (same one save +
// one render + badge refresh); the other bulk fields and buttons are
// untouched; same op gate.
// Server-side state is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.33).
// Writes v334-results.json + v334-console.log
// Usage: bash v2/driver/run-one.sh v334 check-v334.js profile-v334 [EXPECTED_VER=3.33]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v334');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.33';
const LOG = OUT + '/v334-console.log';
const JSON_OUT = OUT + '/v334-results.json';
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, status:t.status, priority:t.priority||'', categoryId:t.categoryId||'', topicId:t.topicId||'', assigneeId:t.assigneeId||'',
      solution:t.solution||'', closedAt:t.closedAt||'', resolvedAt:t.resolvedAt||'',
      updatedAt:t.updatedAt||'', histLen:(t.history||[]).length,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,6)});
  })()`);
}

// Server-side ticket state (proves the save pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', priority:d.priority||'', categoryId:d.categoryId||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', closedAt:d.closedAt||'', resolvedAt:d.resolvedAt||'',
      updatedAt:d.updatedAt||'', histLen:(d.history||[]).length,
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,5)});
  })()`);
}

// How many «اقدام دسته‌جمعی» logChange entries target this ticket code.
async function bulkLogCount(code) {
  return evj(`(function(){
    var n = (changeLog||[]).filter(function(e){ return (e.summary||'')==='اقدام دسته‌جمعی' && (e.target||'').indexOf(${J(code)})>=0; }).length;
    return JSON.stringify({n:n});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      statusSel: !!document.getElementById('bulkStatus'),
      prioSel: !!document.getElementById('bulkPrio'),
      catSel: !!document.getElementById('bulkCat'),
      assigneeSel: !!document.getElementById('bulkAssignee') });
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

// Sidebar ticket badge: counts role-visible open (new/open/pending) tickets.
async function badgeCount() {
  return evj(`(function(){
    var b=document.getElementById('ticketBadge');
    if (!b) return JSON.stringify({exists:false, n:-1, visible:false, text:''});
    var t=b.textContent||'';
    var n=parseInt(t.replace(/[۰-۹]/g,function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }),10);
    return JSON.stringify({exists:true, n:isNaN(n)?-1:n, visible:b.style.display!=='none', text:t});
  })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkApply() {
  await ev(`(function(){ var b=document.getElementById('bulkApplyBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function clickBulkCloseBtn() {
  await ev(`(function(){ var b=document.getElementById('bulkCloseBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setBulk(selId, val) {
  await ev(`(function(){ var s=document.getElementById(${J(selId)}); if(s) s.value=${J(val)}; return 'ok'; })()`);
  await sleep(300);
}

async function queuePrompt(answers) {
  await ev(`(function(){ window.__promptQueue = ${J(answers)}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
}

async function promptReturnsNull() {
  await ev(`(function(){ window.prompt = function(){ return null; }; return 'ok'; })()`);
}

async function promptCalledFlag() {
  return evj(`(function(){ return JSON.stringify({ called: !!window.__promptCalled }); })()`);
}

async function armPromptSpy() {
  await ev(`(function(){ window.__promptCalled = false; var _p = window.prompt; window.prompt = function(){ window.__promptCalled = true; return _p(); }; return 'ok'; })()`);
}

async function clearSelection() {
  await ev(`(function(){ ticketBulkSel.clear(); renderTicketList(); return 'ok'; })()`);
  await sleep(600);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V334-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const markerIdx = tpl.indexOf('v3.34-TICKET-BULK-APPLY-BADGES');
  const applyIdx = tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'");
  const badgeCallIdx = tpl.indexOf('updateNotifBadges();', applyIdx);
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V334-0 built HTML shows ' + EXPECTED_VER + ' + bulk-apply badge marker (marker in template; updateNotifBadges called inside the bulkApply handler; built HTML carries the call)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerIdx >= 0 && applyIdx >= 0 && badgeCallIdx > applyIdx && built.indexOf('updateNotifBadges') >= 0, 'markerTpl=' + (markerIdx >= 0) + ' badgeCallInHandler=' + (badgeCallIdx > applyIdx) + ' builtHasCall=' + (built.indexOf('updateNotifBadges') >= 0));
  check('V334-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V334-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V334-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V334-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329/v331/v332): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    var tok = admin.token; // capture BEFORE lock() (lock clears the token)
    admin.lock();
    admin.unlock('op', e.name, tok, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level, hasToken: !!admin.token });
  })()`);
  if (!sw) { check('V334-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V334-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 5 open + 1 resolved + 1 closed + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V334-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status, topic, assignee){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v334 (' + id + ')', desc: 'فیکسچر درایور v334', type: 'incident', categoryId: 'tc-software', topicId: topic || '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: assignee || '', createdAt: new Date().toISOString() })); };
    mk('T-V334-OPEN1', 'medium', 'open'); mk('T-V334-OPEN2', 'medium', 'open'); mk('T-V334-OPEN3', 'medium', 'open');
    mk('T-V334-OPEN4', 'medium', 'open'); mk('T-V334-OPEN5', 'medium', 'open');
    mk('T-V334-RESOLVED', 'medium', 'resolved'); mk('T-V334-CLOSED', 'medium', 'closed');
    mk('T-V334-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V334-OPEN1','T-V334-OPEN2','T-V334-OPEN3','T-V334-OPEN4','T-V334-OPEN5','T-V334-RESOLVED','T-V334-CLOSED','T-V334-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V334-OPEN1');
  check('V334-5 fixtures created (5 open + 1 resolved + 1 closed + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'open', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers all four selects =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V334-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V334-OPEN1');
    return JSON.stringify({ hasStatus: h.indexOf('id="bulkStatus"') >= 0, hasPrio: h.indexOf('id="bulkPrio"') >= 0,
      hasCat: h.indexOf('id="bulkCat"') >= 0, hasAssignee: h.indexOf('id="bulkAssignee"') >= 0,
      hasEmpty: h.indexOf('— بدون تغییر —') >= 0, hasApply: h.indexOf('id="bulkApplyBtn"') >= 0 });
  })()`);
  check('V334-6 bulk bar offers all four selects (وضعیت/اولویت/دسته/مسئول) + «— بدون تغییر —» + apply button', gate.hasStatus === true && gate.hasPrio === true && gate.hasCat === true && gate.hasAssignee === true && gate.hasEmpty === true && gate.hasApply === true, JSON.stringify(gate));

  // ================= list view: select two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V334-OPEN1');
  await clickRowCheckbox('T-V334-OPEN2');
  let bs = await bulkState();
  check('V334-7 selecting 2 fixtures shows the bulk bar (۲) with all four selects', bs.selSize === 2 && bs.bar === true && bs.statusSel === true && bs.prioSel === true && bs.catSel === true && bs.assigneeSel === true && bs.barText.indexOf('۲') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, statusSel: bs.statusSel, prioSel: bs.prioSel, catSel: bs.catSel, assigneeSel: bs.assigneeSel }));

  // ================= negative: nothing chosen -> toast, selection stays, badge unchanged, no prompt =================
  // The badge element starts empty until updateNotifBadges() runs once in
  // this session; refresh it before the baseline read (the app calls it on
  // login/render paths — the driver session just had not hit one yet).
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  const badgeBase = await badgeCount();
  await armPromptSpy();
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  let pc = await promptCalledFlag();
  const sE1 = await ticketState('T-V334-OPEN1');
  const badgeAfterNoop = await badgeCount();
  check('V334-8 nothing chosen: toast asks to choose something, the selection stays (2), statuses unchanged, no prompt fires, and the badge is untouched', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.status === 'open' && pc.called === false && badgeBase.exists === true && badgeBase.visible === true && badgeBase.n >= 5 && badgeAfterNoop.n === badgeBase.n, 'toast=' + tt + ' sel=' + bs.selSize + ' status=' + sE1.status + ' promptCalled=' + pc.called + ' badge=' + badgeBase.n + '->' + badgeAfterNoop.n);

  // ================= bulk close 2 open fixtures: badge must drop by exactly 2 =================
  await queuePrompt(['دلیل تستی بستن']);
  const badgeBeforeClose = await badgeCount();
  await setBulk('bulkStatus', 'closed');
  await clickBulkApply();
  const afterC1 = await ticketState('T-V334-OPEN1');
  const afterC2 = await ticketState('T-V334-OPEN2');
  const svC1 = await serverTicketState('T-V334-OPEN1');
  const c1Log = await bulkLogCount('T-V334-OPEN1');
  const badgeAfterClose = await badgeCount();
  bs = await bulkState();
  tt = await toastText();
  check('V334-9 bulk status → closed closes both (closedAt set, history reason, log entry, server closed) AND the sidebar ticket badge drops by exactly 2', afterC1.status === 'closed' && afterC2.status === 'closed' && !!afterC1.closedAt && (afterC1.hist || []).some(h => h.indexOf('بسته شد — دلیل: دلیل تستی بستن (دسته‌جمعی)') >= 0) && c1Log.n >= 1 && svC1.status === 'closed' && bs.selSize === 0 && tt.indexOf('۲ تیکت به‌روز شد') >= 0 && badgeBeforeClose.n - badgeAfterClose.n === 2, 'local=' + afterC1.status + '/' + afterC2.status + ' server=' + svC1.status + ' toast=' + tt + ' badge=' + badgeBeforeClose.n + '->' + badgeAfterClose.n + ' log=' + c1Log.n);

  // ================= priority-only bulk on 2 open fixtures: badge unchanged =================
  await clickRowCheckbox('T-V334-OPEN3');
  await clickRowCheckbox('T-V334-OPEN4');
  const badgeBeforePrio = await badgeCount();
  await setBulk('bulkPrio', 'high');
  await clickBulkApply();
  const afterP3 = await ticketState('T-V334-OPEN3');
  const afterP4 = await ticketState('T-V334-OPEN4');
  const badgeAfterPrio = await badgeCount();
  bs = await bulkState();
  tt = await toastText();
  check('V334-10 priority-only bulk apply changes both priorities (open stays open, toast ۲) and leaves the badge unchanged', afterP3.priority === 'high' && afterP4.priority === 'high' && afterP3.status === 'open' && afterP4.status === 'open' && badgeAfterPrio.n === badgeBeforePrio.n && bs.selSize === 0 && tt.indexOf('۲ تیکت به‌روز شد') >= 0, 'prio=' + afterP3.priority + '/' + afterP4.priority + ' badge=' + badgeBeforePrio.n + '->' + badgeAfterPrio.n + ' toast=' + tt);

  // ================= bulk resolve 1 open fixture: badge drops by 1 =================
  await clickRowCheckbox('T-V334-OPEN3');
  await queuePrompt(['راه‌حل تستی مشترک']);
  const badgeBeforeRes = await badgeCount();
  await setBulk('bulkStatus', 'resolved');
  await clickBulkApply();
  const afterR3 = await ticketState('T-V334-OPEN3');
  const svR3 = await serverTicketState('T-V334-OPEN3');
  const badgeAfterRes = await badgeCount();
  bs = await bulkState();
  tt = await toastText();
  check('V334-11 bulk status → resolved resolves OPEN3 (resolvedAt set, shared solution on the record + server) AND the badge drops by exactly 1', afterR3.status === 'resolved' && !!afterR3.resolvedAt && afterR3.solution === 'راه‌حل تستی مشترک' && svR3.status === 'resolved' && svR3.solution === 'راه‌حل تستی مشترک' && bs.selSize === 0 && tt.indexOf('۱ تیکت به‌روز شد') >= 0 && badgeBeforeRes.n - badgeAfterRes.n === 1, 'local=' + afterR3.status + ' server=' + svR3.status + ' badge=' + badgeBeforeRes.n + '->' + badgeAfterRes.n + ' toast=' + tt);

  // ================= bulk reopen resolved fixture: badge rises by 1 =================
  await clickRowCheckbox('T-V334-RESOLVED');
  const badgeBeforeRe = await badgeCount();
  await setBulk('bulkStatus', 'open');
  await clickBulkApply();
  const afterRe = await ticketState('T-V334-RESOLVED');
  const badgeAfterRe = await badgeCount();
  bs = await bulkState();
  tt = await toastText();
  check('V334-12 bulk status → open reopens the resolved fixture (resolvedAt cleared, no prompt needed) AND the badge rises by exactly 1', afterRe.status === 'open' && !afterRe.resolvedAt && bs.selSize === 0 && tt.indexOf('۱ تیکت به‌روز شد') >= 0 && badgeAfterRe.n - badgeBeforeRe.n === 1, 'status=' + afterRe.status + ' badge=' + badgeBeforeRe.n + '->' + badgeAfterRe.n + ' toast=' + tt);

  // ================= full skip to closed: already-closed ticket, no prompt, badge unchanged =================
  await clickRowCheckbox('T-V334-CLOSED');
  await armPromptSpy();
  const badgeBeforeSkip = await badgeCount();
  const beforeF = await ticketState('T-V334-CLOSED');
  const beforeFLog = await bulkLogCount('T-V334-CLOSED');
  await setBulk('bulkStatus', 'closed');
  await clickBulkApply();
  const afterF = await ticketState('T-V334-CLOSED');
  const afterFLog = await bulkLogCount('T-V334-CLOSED');
  const badgeAfterSkip = await badgeCount();
  pc = await promptCalledFlag();
  bs = await bulkState();
  tt = await toastText();
  check('V334-13 full skip to closed: already-closed ticket counts ۰ updated + ۱ status skip, asks NO prompt, leaves NO trace, and the badge is unchanged', tt.indexOf('۰ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای وضعیت رد شد (از قبل هم‌وضعیت)') >= 0 && pc.called === false && afterF.updatedAt === beforeF.updatedAt && afterF.histLen === beforeF.histLen && afterFLog.n === beforeFLog.n && badgeAfterSkip.n === badgeBeforeSkip.n && bs.selSize === 0, 'toast=' + tt + ' promptCalled=' + pc.called + ' histLen=' + beforeF.histLen + '->' + afterF.histLen + ' badge=' + badgeBeforeSkip.n + '->' + badgeAfterSkip.n);

  // ================= sibling guard: dedicated bulk-close button still refreshes the badge =================
  await clickRowCheckbox('T-V334-OPEN5');
  await queuePrompt(['دلیل تستی بستن دکمه']);
  const badgeBeforeBtn = await badgeCount();
  await clickBulkCloseBtn();
  const afterB5 = await ticketState('T-V334-OPEN5');
  const svB5 = await serverTicketState('T-V334-OPEN5');
  const badgeAfterBtn = await badgeCount();
  bs = await bulkState();
  tt = await toastText();
  check('V334-14 dedicated «بستن انتخاب‌شده‌ها» button still closes OPEN5 (server closed) and refreshes the badge (−۱)', afterB5.status === 'closed' && svB5.status === 'closed' && bs.selSize === 0 && tt.indexOf('۱ تیکت بسته شد') >= 0 && badgeBeforeBtn.n - badgeAfterBtn.n === 1, 'local=' + afterB5.status + ' server=' + svB5.status + ' badge=' + badgeBeforeBtn.n + '->' + badgeAfterBtn.n + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v334', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V334-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V334-15 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'open' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateStatus: sG.status, level: sup2.level }));

  // ================= no selection -> no bulk bar / no selects; no console errors =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V334-16 with nothing selected there is no bulk bar and no bulk selects, and no console errors during the run', bs.selSize === 0 && bs.bar === false && bs.statusSel === false && bs.prioSel === false && bs.catSel === false && bs.assigneeSel === false && consoleErrors === 0, JSON.stringify(bs) + ' consoleErrors=' + consoleErrors);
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
