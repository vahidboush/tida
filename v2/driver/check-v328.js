// check-v328.js — v3.28 drivercheck (marker v3.28-TICKET-BULK-STATUS-SKIP):
// bulk status change in the ticket bulk bar: the #bulkStatus select already
// existed and bulkApply already applied it — but with NO skip rule for
// tickets already at the target status: such a ticket got a pointless
// setTicketStatus call (a no-op by itself) and still counted as updated.
// This cycle adds the skip rule for status: a ticket already at the target
// status is skipped (no setTicketStatus call, no new history) and the
// skipped count is reported in the toast. Resolved/closed tickets are NOT
// skipped for status — changing their status is the reopen path
// (resolved/closed to open). Otherwise the same single-ticket path as
// before: setTicketStatus (ticketHist «وضعیت از … به … تغییر کرد» +
// resolvedAt/closedAt/pending handling), same op gate, one save + one
// render for the whole batch. The other bulk fields and buttons are
// untouched; a ticket's other requested fields still apply. Server-side state
// is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.27).
// Writes v328-results.json + v328-console.log
// Usage: bash v2/driver/run-one.sh v328 check-v328.js profile-v328 [EXPECTED_VER=3.27]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v328');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.27';
const LOG = OUT + '/v328-console.log';
const JSON_OUT = OUT + '/v328-results.json';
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
      hist:(t.history||[]).map(h=>h.text||'').slice(0,4)});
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
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,3)});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      statusSel: !!document.getElementById('bulkStatus') });
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkApply() {
  await ev(`(function(){ var b=document.getElementById('bulkApplyBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setBulkStatus(st) {
  await ev(`(function(){ var s=document.getElementById('bulkStatus'); if(s) s.value=${J(st)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V328-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V328-0 built HTML shows ' + EXPECTED_VER + ' + bulk status skip (bulkStatus, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkStatus') >= 0 && built.indexOf('id="bulkStatus"') >= 0 && tpl.indexOf('v3.28-TICKET-BULK-STATUS-SKIP') >= 0 && tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'") >= 0, 'bulkStatus in built=' + (built.indexOf('bulkStatus') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.28-TICKET-BULK-STATUS-SKIP') >= 0));
  check('V328-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V328-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V328-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V328-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321): scoped software expert R-P12.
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
  if (!sw) { check('V328-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V328-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 open + 1 resolved + 1 closed + 1 already open + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V328-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status, topic, assignee){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v328 (' + id + ')', desc: 'فیکسچر درایور v328', type: 'incident', categoryId: 'tc-software', topicId: topic || '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: assignee || '', createdAt: new Date().toISOString() })); };
    mk('T-V328-OPEN1', 'medium', 'open', 'tc-software-1'); mk('T-V328-OPEN2', 'medium', 'open');
    mk('T-V328-RESOLVED', 'medium', 'resolved'); mk('T-V328-CLOSED', 'medium', 'closed');
    mk('T-V328-SAME', 'medium', 'open');
    mk('T-V328-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V328-OPEN1','T-V328-OPEN2','T-V328-RESOLVED','T-V328-CLOSED','T-V328-SAME','T-V328-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V328-OPEN1');
  check('V328-5 fixtures created (2 open + 1 resolved + 1 closed + 1 already open + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'open', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers the status select with one option per TICKET_STATUS + «— بدون تغییر —» =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V328-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V328-OPEN1');
    var parts = h.split('id="bulkStatus"');
    var seg = parts.length > 1 ? parts[1].split('</select>')[0] : '';
    return JSON.stringify({ hasStatus: h.indexOf('id="bulkStatus"') >= 0, hasOpen: h.indexOf('value="open"') >= 0, hasPending: h.indexOf('value="pending"') >= 0,
      hasEmpty: h.indexOf('— بدون تغییر —') >= 0,
      nOpts: (seg.match(/<option/g) || []).length, nStatus: TICKET_STATUS.length });
  })()`);
  check('V328-6 bulk bar offers a «وضعیت» select with one option per TICKET_STATUS + «— بدون تغییر —»', gate.hasStatus === true && gate.hasOpen === true && gate.hasPending === true && gate.hasEmpty === true && gate.nOpts === gate.nStatus + 1 && gate.nStatus === 5, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V328-OPEN1');
  await clickRowCheckbox('T-V328-OPEN2');
  let bs = await bulkState();
  check('V328-7 selecting 2 fixtures shows the bulk bar (۲) with the «وضعیت» select', bs.selSize === 2 && bs.bar === true && bs.statusSel === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('وضعیت') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, statusSel: bs.statusSel, text: bs.barText.slice(0, 80) }));

  // ================= negative: nothing chosen in any of the four selects -> toast, selection stays =================
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V328-OPEN1');
  check('V328-8 nothing chosen: toast asks to choose something and the selection stays (2), statuses unchanged', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.status === 'open', 'toast=' + tt + ' sel=' + bs.selSize + ' status=' + sE1.status);

  // ================= bulk status change to pending =================
  await setBulkStatus('pending');
  await clickBulkApply();
  const stLocal = await waitFor(async () => {
    const s1 = await ticketState('T-V328-OPEN1');
    const s2 = await ticketState('T-V328-OPEN2');
    return s1.status === 'pending' && s2.status === 'pending';
  }, 20000, 'bulk status applied locally');
  const s1 = await ticketState('T-V328-OPEN1');
  const s2 = await ticketState('T-V328-OPEN2');
  const svSt = await waitFor(async () => {
    const v1 = await serverTicketState('T-V328-OPEN1');
    const v2 = await serverTicketState('T-V328-OPEN2');
    return v1.status === 'pending' && v2.status === 'pending';
  }, 20000, 'bulk status applied on the server');
  const sv1 = await serverTicketState('T-V328-OPEN1');
  const sv2 = await serverTicketState('T-V328-OPEN2');
  bs = await bulkState();
  tt = await toastText();
  check('V328-9 bulk status change moves both fixtures to pending (local + server), toast counts ۲ updated with no skip', stLocal === true && svSt === true && s1.status === 'pending' && s2.status === 'pending' && sv1.status === 'pending' && sv2.status === 'pending' && tt.indexOf('۲ تیکت به‌روز شد') >= 0 && tt.indexOf('برای وضعیت رد شد') < 0, 'local=' + s1.status + '/' + s2.status + ' server=' + sv1.status + '/' + sv2.status + ' toast=' + tt);
  check('V328-10 bulk status writes «وضعیت از «باز» به «در انتظار کاربر» تغییر کرد» in history locally and on the server, and leaves the old topic untouched', (s1.hist || []).some(h => h.indexOf('وضعیت از «باز» به «در انتظار کاربر» تغییر کرد') >= 0) && (s2.hist || []).some(h => h.indexOf('وضعیت از «باز» به «در انتظار کاربر» تغییر کرد') >= 0) && (sv1.hist || []).some(h => h.indexOf('وضعیت از «باز» به «در انتظار کاربر» تغییر کرد') >= 0) && s1.topicId === 'tc-software-1', 's1=' + JSON.stringify(s1.hist) + ' topic=' + s1.topicId + ' sv1=' + JSON.stringify(sv1.hist));
  check('V328-11 after bulk apply the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.statusSel === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: already-open is skipped; resolved + closed REOPEN to open (not skipped) =================
  await clickRowCheckbox('T-V328-RESOLVED');
  await clickRowCheckbox('T-V328-CLOSED');
  await clickRowCheckbox('T-V328-SAME');
  bs = await bulkState();
  const negBar = bs.selSize === 3 && bs.bar === true && bs.statusSel === true;
  await setBulkStatus('open');
  await clickBulkApply();
  const svReopen = await waitFor(async () => {
    const vR = await serverTicketState('T-V328-RESOLVED');
    const vC = await serverTicketState('T-V328-CLOSED');
    return vR.status === 'open' && vC.status === 'open';
  }, 20000, 'reopen applied on the server');
  const sR = await ticketState('T-V328-RESOLVED');
  const sC = await ticketState('T-V328-CLOSED');
  const sS = await ticketState('T-V328-SAME');
  const svR = await serverTicketState('T-V328-RESOLVED');
  const svC = await serverTicketState('T-V328-CLOSED');
  bs = await bulkState();
  tt = await toastText();
  check('V328-12 negative: resolved + closed REOPEN to open via setTicketStatus (history «وضعیت از … به «باز» تغییر کرد» local + server) while the already-open ticket is skipped (no new «وضعیت از» history) and counted in the toast (۱ رد شد، ۳ به‌روز شد); selection cleared', negBar === true && svReopen === true && sR.status === 'open' && sC.status === 'open' && sS.status === 'open' && (sR.hist || []).some(h => h.indexOf('وضعیت از «حل‌شده» به «باز» تغییر کرد') >= 0) && (sC.hist || []).some(h => h.indexOf('وضعیت از «بسته» به «باز» تغییر کرد') >= 0) && !(sS.hist || []).some(h => h.indexOf('وضعیت از') >= 0) && svR.status === 'open' && svC.status === 'open' && bs.selSize === 0 && bs.bar === false && tt.indexOf('۳ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای وضعیت رد شد') >= 0, 'status=' + sR.status + '/' + sC.status + '/' + sS.status + ' toast=' + tt);

  // ================= mixed batch: one open changes to pending, one already-open... (GATE open + SAME open, target pending: both change) =================
  await clickRowCheckbox('T-V328-GATE');
  await clickRowCheckbox('T-V328-SAME');
  await setBulkStatus('pending');
  await clickBulkApply();
  const mixLocal = await waitFor(async () => {
    const g = await ticketState('T-V328-GATE');
    const s = await ticketState('T-V328-SAME');
    return g.status === 'pending' && s.status === 'pending';
  }, 20000, 'mixed batch applied locally');
  const sG2 = await ticketState('T-V328-GATE');
  const sS2 = await ticketState('T-V328-SAME');
  tt = await toastText();
  check('V328-13 mixed batch: both open fixtures move to pending (no false skip — target differs), toast counts ۲ updated with no skip fragment', mixLocal === true && sG2.status === 'pending' && sS2.status === 'pending' && tt.indexOf('۲ تیکت به‌روز شد') >= 0 && tt.indexOf('برای وضعیت رد شد') < 0, 'gate=' + sG2.status + ' same=' + sS2.status + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v328', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V328-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V328-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'pending' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateStatus: sG.status, level: sup2.level }));

  // ================= no selection -> no bulk bar / no status select =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V328-15 with nothing selected there is no bulk bar and no bulk-status select', bs.selSize === 0 && bs.bar === false && bs.statusSel === false, JSON.stringify(bs));
  check('V328-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
