// check-v331.js — v3.31 drivercheck (marker v3.31-TICKET-BULK-ASSIGNEE-SAME-SKIP-COUNT):
// bulkApply in the ticket bulk bar: an open ticket already assigned to the
// target assignee was silently skipped (no history, no count) and its skip
// never appeared in the toast — unlike the other three fields, which count
// their same-value skips (§144 note). This cycle counts it: the assignee
// branch now counts resolved/closed OR already-same-assignee tickets in
// skippedAssignee, and the toast fragment reads «(حل‌شده/بسته یا از قبل
// هم‌مسئول)». The v3.29 `applied` flag still gates updatedAt + logChange +
// n++ (a fully-skipped ticket leaves no trace). The other bulk fields and
// buttons are untouched; same op gate, one save + one render for the batch.
// Server-side state is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.30).
// Writes v331-results.json + v331-console.log
// Usage: bash v2/driver/run-one.sh v331 check-v331.js profile-v331 [EXPECTED_VER=3.30]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v331');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.30';
const LOG = OUT + '/v331-console.log';
const JSON_OUT = OUT + '/v331-results.json';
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
      updatedAt:t.updatedAt||'', histLen:(t.history||[]).length,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,5)});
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
      updatedAt:d.updatedAt||'', histLen:(d.history||[]).length,
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,4)});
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

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkApply() {
  await ev(`(function(){ var b=document.getElementById('bulkApplyBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setBulk(selId, val) {
  await ev(`(function(){ var s=document.getElementById(${J(selId)}); if(s) s.value=${J(val)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V331-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V331-0 built HTML shows ' + EXPECTED_VER + ' + bulk assignee same-skip-count marker + «هم‌مسئول» toast text', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkApply') >= 0 && tpl.indexOf('v3.31-TICKET-BULK-ASSIGNEE-SAME-SKIP-COUNT') >= 0 && built.indexOf('از قبل هم‌مسئول') >= 0 && tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'") >= 0, 'marker in tpl=' + (tpl.indexOf('v3.31-TICKET-BULK-ASSIGNEE-SAME-SKIP-COUNT') >= 0) + ' toastFrag=' + (built.indexOf('از قبل هم‌مسئول') >= 0));
  check('V331-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V331-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V331-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V331-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329): scoped software expert R-P12.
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
  if (!sw) { check('V331-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V331-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 open + 1 already-assigned + 1 resolved + 1 closed + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V331-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status, topic, assignee){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v331 (' + id + ')', desc: 'فیکسچر درایور v331', type: 'incident', categoryId: 'tc-software', topicId: topic || '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: assignee || '', createdAt: new Date().toISOString() })); };
    mk('T-V331-SAME', 'medium', 'open', '', 'R-P12'); mk('T-V331-OPEN1', 'medium', 'open'); mk('T-V331-OPEN2', 'medium', 'open');
    mk('T-V331-RESOLVED', 'medium', 'resolved'); mk('T-V331-CLOSED', 'medium', 'closed');
    mk('T-V331-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V331-SAME','T-V331-OPEN1','T-V331-OPEN2','T-V331-RESOLVED','T-V331-CLOSED','T-V331-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V331-SAME');
  check('V331-5 fixtures created (1 already-assigned + 2 open + 1 resolved + 1 closed + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'open' && srvFx.assigneeId === 'R-P12', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers all four selects =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V331-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V331-OPEN1');
    return JSON.stringify({ hasStatus: h.indexOf('id="bulkStatus"') >= 0, hasPrio: h.indexOf('id="bulkPrio"') >= 0,
      hasCat: h.indexOf('id="bulkCat"') >= 0, hasAssignee: h.indexOf('id="bulkAssignee"') >= 0,
      hasEmpty: h.indexOf('— بدون تغییر —') >= 0, hasApply: h.indexOf('id="bulkApplyBtn"') >= 0 });
  })()`);
  check('V331-6 bulk bar offers all four selects (وضعیت/اولویت/دسته/مسئول) + «— بدون تغییر —» + apply button', gate.hasStatus === true && gate.hasPrio === true && gate.hasCat === true && gate.hasAssignee === true && gate.hasEmpty === true && gate.hasApply === true, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V331-OPEN1');
  await clickRowCheckbox('T-V331-OPEN2');
  let bs = await bulkState();
  check('V331-7 selecting 2 fixtures shows the bulk bar (۲) with all four selects', bs.selSize === 2 && bs.bar === true && bs.statusSel === true && bs.prioSel === true && bs.catSel === true && bs.assigneeSel === true && bs.barText.indexOf('۲') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, statusSel: bs.statusSel, prioSel: bs.prioSel, catSel: bs.catSel, assigneeSel: bs.assigneeSel }));

  // ================= negative: nothing chosen in any of the four selects -> toast, selection stays =================
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V331-OPEN1');
  check('V331-8 nothing chosen: toast asks to choose something and the selection stays (2), statuses unchanged', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.status === 'open', 'toast=' + tt + ' sel=' + bs.selSize + ' status=' + sE1.status);

  // ================= full skip, single field: open ticket already assigned to R-P12 + assignee R-P12 =================
  await ev(`(function(){ ticketBulkSel.clear(); renderTicketList(); return 'ok'; })()`);
  await sleep(600);
  const beforeS = await ticketState('T-V331-SAME');
  const beforeSLog = await bulkLogCount('T-V331-SAME');
  await clickRowCheckbox('T-V331-SAME');
  await setBulk('bulkAssignee', 'R-P12');
  await clickBulkApply();
  const afterS = await ticketState('T-V331-SAME');
  const afterSLog = await bulkLogCount('T-V331-SAME');
  bs = await bulkState();
  tt = await toastText();
  check('V331-9 full skip (single field): open ticket already assigned to R-P12 asked for the same assignee counts ۰ updated + ۱ assignee skip «(حل‌شده/بسته یا از قبل هم‌مسئول)», and leaves NO trace — updatedAt + history length unchanged, no «اقدام دسته‌جمعی» log entry', tt.indexOf('۰ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای مسئول رد شد (حل‌شده/بسته یا از قبل هم‌مسئول)') >= 0 && afterS.assigneeId === 'R-P12' && afterS.updatedAt === beforeS.updatedAt && afterS.histLen === beforeS.histLen && afterSLog.n === beforeSLog.n && bs.selSize === 0 && bs.bar === false, 'toast=' + tt + ' updatedAt=' + beforeS.updatedAt + '->' + afterS.updatedAt + ' histLen=' + beforeS.histLen + '->' + afterS.histLen + ' log=' + beforeSLog.n + '->' + afterSLog.n);

  // ================= mixed batch: one already-assigned skips, one open applies =================
  await clickRowCheckbox('T-V331-SAME');
  await clickRowCheckbox('T-V331-OPEN1');
  const beforeS2 = await ticketState('T-V331-SAME');
  const beforeS2Log = await bulkLogCount('T-V331-SAME');
  await setBulk('bulkAssignee', 'R-P12');
  await clickBulkApply();
  const s1 = await ticketState('T-V331-OPEN1');
  const sS2 = await ticketState('T-V331-SAME');
  const sS2Log = await bulkLogCount('T-V331-SAME');
  const s1Log = await bulkLogCount('T-V331-OPEN1');
  const sv1 = await serverTicketState('T-V331-OPEN1');
  bs = await bulkState();
  tt = await toastText();
  check('V331-10 mixed batch (assignee only): OPEN1 applies (assignee → R-P12, history «مسئول به», log entry, server R-P12) while the already-assigned SAME ticket is skipped and counted — toast ۱ updated + ۱ assignee skip «هم‌مسئول», SAME updatedAt/history/log unchanged', s1.assigneeId === 'R-P12' && (s1.hist || []).some(h => h.indexOf('مسئول به') >= 0) && s1Log.n >= 1 && sv1.assigneeId === 'R-P12' && sS2.assigneeId === 'R-P12' && sS2.updatedAt === beforeS2.updatedAt && sS2.histLen === beforeS2.histLen && sS2Log.n === beforeS2Log.n && bs.selSize === 0 && tt.indexOf('۱ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای مسئول رد شد (حل‌شده/بسته یا از قبل هم‌مسئول)') >= 0, 'open=' + s1.assigneeId + ' same=' + sS2.assigneeId + ' toast=' + tt + ' openLog=' + s1Log.n + ' sameLog=' + beforeS2Log.n + '->' + sS2Log.n);

  // ================= full skip, combined fields: resolved + closed, prio + cat + assignee =================
  await clickRowCheckbox('T-V331-RESOLVED');
  await clickRowCheckbox('T-V331-CLOSED');
  const beforeRC = await ticketState('T-V331-RESOLVED');
  const beforeCC = await ticketState('T-V331-CLOSED');
  const beforeRCLog = await bulkLogCount('T-V331-RESOLVED');
  const beforeCCLog = await bulkLogCount('T-V331-CLOSED');
  await setBulk('bulkPrio', 'high');
  await setBulk('bulkCat', 'tc-hardware');
  await setBulk('bulkAssignee', 'R-P12');
  await clickBulkApply();
  const afterRC = await ticketState('T-V331-RESOLVED');
  const afterCC = await ticketState('T-V331-CLOSED');
  const afterRCLog = await bulkLogCount('T-V331-RESOLVED');
  const afterCCLog = await bulkLogCount('T-V331-CLOSED');
  bs = await bulkState();
  tt = await toastText();
  check('V331-11 full skip (combined fields): resolved + closed asked for priority + category + assignee count ۰ updated + ۲ skips per field, and leave NO trace — updatedAt + history length unchanged, no log entries', tt.indexOf('۰ تیکت به‌روز شد') >= 0 && tt.indexOf('۲ تیکت برای اولویت رد شد') >= 0 && tt.indexOf('۲ تیکت برای دسته رد شد') >= 0 && tt.indexOf('۲ تیکت برای مسئول رد شد (حل‌شده/بسته یا از قبل هم‌مسئول)') >= 0 && afterRC.updatedAt === beforeRC.updatedAt && afterCC.updatedAt === beforeCC.updatedAt && afterRC.histLen === beforeRC.histLen && afterCC.histLen === beforeCC.histLen && afterRCLog.n === beforeRCLog.n && afterCCLog.n === beforeCCLog.n && bs.selSize === 0, 'toast=' + tt + ' resHist=' + beforeRC.histLen + '->' + afterRC.histLen + ' closedHist=' + beforeCC.histLen + '->' + afterCC.histLen);

  // ================= partial apply: OPEN1 already R-P12 (skip) + status pending (apply) =================
  await clickRowCheckbox('T-V331-OPEN1');
  const beforeO1 = await ticketState('T-V331-OPEN1');
  const assigneeHistBefore = (beforeO1.hist || []).filter(h => h.indexOf('مسئول به') >= 0).length;
  await setBulk('bulkAssignee', 'R-P12');
  await setBulk('bulkStatus', 'pending');
  await clickBulkApply();
  const afterO1 = await ticketState('T-V331-OPEN1');
  const assigneeHistAfter = (afterO1.hist || []).filter(h => h.indexOf('مسئول به') >= 0).length;
  const svO1 = await serverTicketState('T-V331-OPEN1');
  bs = await bulkState();
  tt = await toastText();
  check('V331-12 partial apply: OPEN1 already assigned to R-P12 (assignee skipped, no new «مسئول به» history) but status applies to pending — toast ۱ updated + ۱ assignee skip «هم‌مسئول», server pending', afterO1.status === 'pending' && afterO1.assigneeId === 'R-P12' && assigneeHistAfter === assigneeHistBefore && (afterO1.hist || []).some(h => h.indexOf('وضعیت از «باز» به «در انتظار کاربر» تغییر کرد') >= 0) && svO1.status === 'pending' && bs.selSize === 0 && tt.indexOf('۱ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای مسئول رد شد (حل‌شده/بسته یا از قبل هم‌مسئول)') >= 0, 'status=' + afterO1.status + ' assigneeHist=' + assigneeHistBefore + '->' + assigneeHistAfter + ' toast=' + tt);

  // ================= combined apply: all four fields on OPEN2 =================
  await clickRowCheckbox('T-V331-OPEN2');
  await setBulk('bulkStatus', 'pending');
  await setBulk('bulkPrio', 'high');
  await setBulk('bulkCat', 'tc-hardware');
  await setBulk('bulkAssignee', 'R-P12');
  await clickBulkApply();
  const s2 = await ticketState('T-V331-OPEN2');
  const sv2 = await serverTicketState('T-V331-OPEN2');
  const s2Log = await bulkLogCount('T-V331-OPEN2');
  bs = await bulkState();
  tt = await toastText();
  check('V331-13 combined apply: OPEN2 gets all four fields (pending + high + tc-hardware + R-P12, topic reset) local + server, with history + log entry, toast ۱ updated and no skip fragment', s2.status === 'pending' && s2.priority === 'high' && s2.categoryId === 'tc-hardware' && s2.topicId === '' && s2.assigneeId === 'R-P12' && sv2.status === 'pending' && sv2.priority === 'high' && sv2.categoryId === 'tc-hardware' && sv2.assigneeId === 'R-P12' && (s2.hist || []).some(h => h.indexOf('وضعیت از') >= 0) && (s2.hist || []).some(h => h.indexOf('اولویت از') >= 0) && (s2.hist || []).some(h => h.indexOf('دسته از') >= 0) && (s2.hist || []).some(h => h.indexOf('مسئول به') >= 0) && s2Log.n >= 1 && bs.selSize === 0 && tt.indexOf('۱ تیکت به‌روز شد') >= 0 && tt.indexOf('رد شد') < 0, 'local=' + s2.status + '/' + s2.priority + '/' + s2.categoryId + '/' + s2.assigneeId + ' server=' + sv2.status + '/' + sv2.priority + '/' + sv2.categoryId + '/' + sv2.assigneeId + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v331', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V331-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V331-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'open' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateStatus: sG.status, level: sup2.level }));

  // ================= no selection -> no bulk bar / no selects =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V331-15 with nothing selected there is no bulk bar and no bulk selects', bs.selSize === 0 && bs.bar === false && bs.statusSel === false && bs.prioSel === false && bs.catSel === false && bs.assigneeSel === false, JSON.stringify(bs));
  check('V331-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
