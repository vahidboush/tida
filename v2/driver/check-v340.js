// check-v340.js — v3.40 drivercheck (marker v3.40-TICKET-MERGE-BADGES):
// mergeTickets(keep, other) closes the merged ticket via setTicketStatus
// (other, 'closed') — open count -1 — but NEVER called updateNotifBadges(),
// while every sibling status path (tDetailResolve, tDetailReopen /
// tDetailReopenClosed, ticketCloseWithReason, ticketBulkClose/Reopen/
// Resolve, bulkApply, tDetailSave) refreshes the badges. Merging an open
// duplicate therefore left #ticketBadge stale until the next reload/
// refresh. This cycle adds the same updateNotifBadges() call inside
// mergeTickets, right after the close (one save + one render + badge
// refresh in the caller). Server-side state is verified via /api/records
// after each merge; badge deltas are measured against a re-synced baseline
// before each action (all merges run as role-sw, so the scope never changes).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.40).
// Writes v340-results.json + v340-console.log
// Usage: bash v2/driver/run-one.sh v340 check-v340.js profile-v340 [EXPECTED_VER=3.40]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v340');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.40';
const LOG = OUT + '/v340-console.log';
const JSON_OUT = OUT + '/v340-results.json';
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
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'', priority:t.priority||'', categoryId:t.categoryId||'', topicId:t.topicId||'', assigneeId:t.assigneeId||'',
      solution:t.solution||'', closedAt:t.closedAt||'', resolvedAt:t.resolvedAt||'',
      mergedInto:t.mergedInto||'', updatedAt:t.updatedAt||'', histLen:(t.history||[]).length,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,6)});
  })()`);
}

// Server-side ticket state (proves the merge pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', title:d.title||'', priority:d.priority||'', categoryId:d.categoryId||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', closedAt:d.closedAt||'', resolvedAt:d.resolvedAt||'', mergedInto:d.mergedInto||'',
      updatedAt:d.updatedAt||'', histLen:(d.history||[]).length,
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,5)});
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
    return JSON.stringify({n:n, badgeText: (function(){ var b=document.getElementById('ticketBadge'); return b ? b.textContent : ''; })()});
  })()`);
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

// Merge flow: the detail «ادغام» button prompts for the duplicate's code.
// The driver stubs window.prompt with a one-shot queue, like v338 did.
async function mergePrompt(code) {
  await ev(`(function(){ window.__promptQueue = [${J(code)}]; return 'ok'; })()`);
  await clickDetailBtn('tDetailMerge');
  await sleep(800);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V340-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.40-TICKET-MERGE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const mgIdx = tpl.indexOf('function mergeTickets(');
  const setIdx = tpl.indexOf("setTicketStatus(other, 'closed');", mgIdx);
  const updIdx = tpl.indexOf('updateNotifBadges();', setIdx);
  const m1 = tpl.indexOf(marker);
  // The merge must call updateNotifBadges() after closing the merged ticket,
  // before the marker comment on the same statement.
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V340-0 built HTML shows ' + EXPECTED_VER + ' + merge-badge marker once in template (in mergeTickets, after setTicketStatus(other, closed))', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && mgIdx > 0 && setIdx > mgIdx && updIdx > setIdx && updIdx < m1 && m1 > mgIdx, 'markerTpl=' + markerCount + ' mg=' + (mgIdx > 0) + ' set=' + (setIdx > mgIdx) + ' upd=' + (updIdx > setIdx) + ' upd<m1=' + (updIdx < m1));
  check('V340-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V340-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V340-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V340-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // SW-scope fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329/v331/v332/v334/v335/v337/v338): scoped software expert R-P12.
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
  if (!sw) { check('V340-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V340-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V340-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var STALE = '2026-01-05T10:00:00.000Z';
    var mk = function(id, prio, status, stamps){ if (!tickets.some(function(t){ return t.id===id; })) { var t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v340 (' + id + ')', desc: 'فیکسچر درایور v340', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() }); if (stamps) { if (stamps.r) t.resolvedAt = STALE; if (stamps.c) t.closedAt = STALE; } tickets.push(t); } };
    mk('T-V340-KEEP', 'medium', 'open');
    mk('T-V340-DUP1', 'medium', 'open');
    mk('T-V340-DUP2', 'medium', 'closed', {c:true});
    mk('T-V340-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V340-KEEP','T-V340-DUP1','T-V340-DUP2','T-V340-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V340-DUP2');
  const srvFx2 = await serverTicketState('T-V340-KEEP');
  check('V340-5 fixtures created (KEEP + DUP1 + GATE open, DUP2 closed with stale stamp) and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'closed' && srvFx.closedAt === '2026-01-05T10:00:00.000Z' && srvFx2.found === true && srvFx2.status === 'open', JSON.stringify({ local: ids, serverDup2: srvFx.closedAt, serverKeep: srvFx2.status }));

  // ================= baseline badge (role-sw scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  check('V340-6 baseline badge (role-sw): #ticketBadge shows the scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 3, 'badge=' + base.text + ' (' + base.n + ') scopedOpen=' + cnt0.n);
  const baseline = base.n;

  // ================= THE BUG: merging an OPEN duplicate must refresh the badge -1 =================
  let before = await badgeNow();
  const keepBefore = await ticketState('T-V340-KEEP');
  let t0 = await ev(`(function(){ return new Date().toISOString(); })()`);
  await openDetail('T-V340-KEEP');
  await mergePrompt('T-V340-DUP1');
  const afterD1 = await ticketState('T-V340-DUP1');
  const svD1 = await serverTicketState('T-V340-DUP1');
  const keepAfter = await ticketState('T-V340-KEEP');
  const badgeD1 = await badgeVal();
  let tt = await toastText();
  check('V340-7 merge of OPEN duplicate DUP1 into KEEP: DUP1 closed with FRESH closedAt + mergedInto=KEEP, KEEP history +1, badge -1 (local + server)', afterD1.status === 'closed' && !!afterD1.closedAt && afterD1.closedAt >= t0 && afterD1.closedAt !== '2026-01-05T10:00:00.000Z' && afterD1.mergedInto === 'T-V340-KEEP' && svD1.status === 'closed' && svD1.mergedInto === 'T-V340-KEEP' && svD1.closedAt === afterD1.closedAt && keepAfter.histLen === keepBefore.histLen + 1 && badgeD1.n === before.n - 1 && tt.indexOf('ادغام شد') >= 0, 'local=' + afterD1.status + '/' + afterD1.closedAt + ' mergedInto=' + afterD1.mergedInto + ' server=' + svD1.status + ' keepHist ' + keepBefore.histLen + '→' + keepAfter.histLen + ' badge ' + before.n + '→' + badgeD1.n + ' toast=' + tt);

  // ================= merging an ALREADY-CLOSED duplicate: no status change, badge unchanged =================
  before = await badgeNow();
  await openDetail('T-V340-KEEP');
  await mergePrompt('T-V340-DUP2');
  const afterD2 = await ticketState('T-V340-DUP2');
  const svD2 = await serverTicketState('T-V340-DUP2');
  const badgeD2 = await badgeVal();
  tt = await toastText();
  check('V340-8 merge of ALREADY-CLOSED duplicate DUP2 into KEEP: still closed with STALE closedAt + mergedInto=KEEP, badge unchanged (local + server)', afterD2.status === 'closed' && afterD2.closedAt === '2026-01-05T10:00:00.000Z' && afterD2.mergedInto === 'T-V340-KEEP' && svD2.status === 'closed' && svD2.mergedInto === 'T-V340-KEEP' && svD2.closedAt === '2026-01-05T10:00:00.000Z' && badgeD2.n === before.n && tt.indexOf('ادغام شد') >= 0, 'local=' + afterD2.status + '/' + afterD2.closedAt + ' mergedInto=' + afterD2.mergedInto + ' server=' + svD2.status + ' badge ' + before.n + '→' + badgeD2.n + ' toast=' + tt);

  // ================= negative: merging a ticket into itself is refused =================
  before = await badgeNow();
  const keepBefore2 = await ticketState('T-V340-KEEP');
  await openDetail('T-V340-KEEP');
  await mergePrompt('T-V340-KEEP');
  const keepSelf = await ticketState('T-V340-KEEP');
  const badgeSelf = await badgeVal();
  tt = await toastText();
  check('V340-9 merge of KEEP into itself refused: KEEP still open, history unchanged, badge unchanged', keepSelf.status === 'open' && !keepSelf.mergedInto && keepSelf.histLen === keepBefore2.histLen && badgeSelf.n === before.n && tt.indexOf('همان تیکت است') >= 0, 'local=' + keepSelf.status + ' histLen=' + keepSelf.histLen + ' badge ' + before.n + '→' + badgeSelf.n + ' toast=' + tt);

  // ================= negative: unknown code is refused =================
  before = await badgeNow();
  await openDetail('T-V340-KEEP');
  await mergePrompt('T-V340-NOPE');
  const keepNope = await ticketState('T-V340-KEEP');
  const badgeNope = await badgeVal();
  tt = await toastText();
  check('V340-10 merge of unknown code refused: KEEP still open, history unchanged, badge unchanged', keepNope.status === 'open' && keepNope.histLen === keepBefore2.histLen && badgeNope.n === before.n && tt.indexOf('تیکتی با این کد پیدا نشد') >= 0, 'local=' + keepNope.status + ' histLen=' + keepNope.histLen + ' badge ' + before.n + '→' + badgeNope.n + ' toast=' + tt);

  // ================= negative: merging an already-merged ticket is refused =================
  before = await badgeNow();
  await openDetail('T-V340-KEEP');
  await mergePrompt('T-V340-DUP1');
  const afterD1b = await ticketState('T-V340-DUP1');
  const badgeD1b = await badgeVal();
  tt = await toastText();
  check('V340-11 merge of already-merged DUP1 refused: DUP1 still closed + mergedInto=KEEP, badge unchanged', afterD1b.status === 'closed' && afterD1b.mergedInto === 'T-V340-KEEP' && badgeD1b.n === before.n && tt.indexOf('قبلاً ادغام شده') >= 0, 'local=' + afterD1b.status + ' mergedInto=' + afterD1b.mergedInto + ' badge ' + before.n + '→' + badgeD1b.n + ' toast=' + tt);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  before = await badgeNow();
  await openDetail('T-V340-GATE');
  await setDetailSolution('راه‌حل تستی v340');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V340-GATE');
  const svG = await serverTicketState('T-V340-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V340-12 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === before.n - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + before.n + '→' + badgeG.n + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v340', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sD2 = await ticketState('T-V340-DUP2');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  const supBaseline = (await badgeNow()).n; // re-sync: sup sees a wider scope than role-sw
  check('V340-13 gate negative: locked requireAdmin(op) does not run and opens the login dialog; merged fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sD2.status === 'closed' && sD2.mergedInto === 'T-V340-KEEP' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, dup2Status: sD2.status, mergedInto: sD2.mergedInto, level: sup2.level }));

  // ================= final: badge agrees with the scoped open count (as sup); net delta from role-sw baseline -2 =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the role-sw baseline: -1 (V340-7) +0 (V340-8) +0 (V340-9) +0 (V340-10) +0 (V340-11) -1 (V340-12) = -2;
  // the final check runs as supervisor (wider scope), so it compares against supBaseline captured after the V340-13 re-login.
  check('V340-14 final badge agrees with the scoped open count (sup scope) and equals the sup baseline (no moves after re-login)', fin.present === true && fin.n === cntF.n && fin.n === supBaseline, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline + ' roleSwBaseline=' + baseline);
  check('V340-15 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
