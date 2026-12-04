// check-v326.js — v3.26 drivercheck (marker v3.26-TICKET-BULK-ASSIGNEE-SKIP):
// bulk assignee change in the ticket bulk bar: the #bulkAssignee select already
// existed and bulkApply already applied it — but with NO skip rule for
// resolved/closed tickets: a resolved/closed ticket got a pointless assignee
// write (and a misleading history line). This cycle adds the same skip rule
// v3.23 added for priority and v3.25 for category: resolved/closed tickets
// are skipped for the assignee change (no new history for them) and the
// skipped count is reported in the toast; a ticket already assigned to the
// target was already skipped by the existing na !== t.assigneeId check and
// stays so. Otherwise the same single-ticket path as before: ticketHist
// «مسئول به … تغییر کرد (دسته‌جمعی)» + assigneeId, same op gate, one save +
// one render for the whole batch. The other bulk fields and buttons are
// untouched; a ticket's other requested fields still apply. Server-side state
// is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.25).
// Writes v326-results.json + v326-console.log
// Usage: bash v2/driver/run-one.sh v326 check-v326.js profile-v326 [EXPECTED_VER=3.25]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v326');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.25';
const LOG = OUT + '/v326-console.log';
const JSON_OUT = OUT + '/v326-results.json';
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

async function setBulkAssignee(id) {
  await ev(`(function(){ var s=document.getElementById('bulkAssignee'); if(s) s.value=${J(id)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V326-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V326-0 built HTML shows ' + EXPECTED_VER + ' + bulk assignee skip (bulkAssignee, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkAssignee') >= 0 && built.indexOf('id="bulkAssignee"') >= 0 && tpl.indexOf('v3.26-TICKET-BULK-ASSIGNEE-SKIP') >= 0 && tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'") >= 0, 'bulkAssignee in built=' + (built.indexOf('bulkAssignee') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.26-TICKET-BULK-ASSIGNEE-SKIP') >= 0));
  check('V326-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V326-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V326-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V326-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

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
  if (!sw) { check('V326-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V326-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 open unassigned + 1 resolved + 1 closed + 1 already R-P12 + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V326-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status, topic, assignee){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v326 (' + id + ')', desc: 'فیکسچر درایور v326', type: 'incident', categoryId: 'tc-software', topicId: topic || '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: assignee || '', createdAt: new Date().toISOString() })); };
    mk('T-V326-OPEN1', 'medium', 'open', 'tc-software-1'); mk('T-V326-OPEN2', 'medium', 'open');
    mk('T-V326-RESOLVED', 'medium', 'resolved'); mk('T-V326-CLOSED', 'medium', 'closed');
    mk('T-V326-SAME', 'high', 'open', '', 'R-P12');
    mk('T-V326-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V326-OPEN1','T-V326-OPEN2','T-V326-RESOLVED','T-V326-CLOSED','T-V326-SAME','T-V326-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V326-OPEN1');
  check('V326-5 fixtures created (2 open unassigned + 1 resolved + 1 closed + 1 already R-P12 + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.assigneeId === '' && srvFx.status === 'open', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers the assignee select with one option per non-guest roster entry =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V326-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V326-OPEN1');
    var parts = h.split('id="bulkAssignee"');
    var seg = parts.length > 1 ? parts[1].split('</select>')[0] : '';
    return JSON.stringify({ hasAssignee: h.indexOf('id="bulkAssignee"') >= 0, hasR12: h.indexOf('value="R-P12"') >= 0,
      hasEmpty: h.indexOf('— بدون تغییر —') >= 0,
      nOpts: (seg.match(/<option/g) || []).length, nRoster: admin.roster.filter(function(r){ return (r.roleId||'') !== 'role-guest'; }).length });
  })()`);
  check('V326-6 bulk bar offers a «مسئول» select with one option per non-guest roster entry + «— بدون تغییر —»', gate.hasAssignee === true && gate.hasR12 === true && gate.hasEmpty === true && gate.nOpts === gate.nRoster + 1 && gate.nRoster >= 2, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V326-OPEN1');
  await clickRowCheckbox('T-V326-OPEN2');
  let bs = await bulkState();
  check('V326-7 selecting 2 fixtures shows the bulk bar (۲) with the «مسئول» select', bs.selSize === 2 && bs.bar === true && bs.assigneeSel === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('مسئول') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, assigneeSel: bs.assigneeSel, text: bs.barText.slice(0, 80) }));

  // ================= negative: nothing chosen in any of the four selects -> toast, selection stays =================
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V326-OPEN1');
  check('V326-8 nothing chosen: toast asks to choose something and the selection stays (2), assignees unchanged', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.assigneeId === '', 'toast=' + tt + ' sel=' + bs.selSize + ' assignee=' + sE1.assigneeId);

  // ================= bulk assignee change to R-P12 =================
  await setBulkAssignee('R-P12');
  await clickBulkApply();
  const assLocal = await waitFor(async () => {
    const s1 = await ticketState('T-V326-OPEN1');
    const s2 = await ticketState('T-V326-OPEN2');
    return s1.assigneeId === 'R-P12' && s2.assigneeId === 'R-P12';
  }, 20000, 'bulk assignee applied locally');
  const s1 = await ticketState('T-V326-OPEN1');
  const s2 = await ticketState('T-V326-OPEN2');
  const svAss = await waitFor(async () => {
    const v1 = await serverTicketState('T-V326-OPEN1');
    const v2 = await serverTicketState('T-V326-OPEN2');
    return v1.assigneeId === 'R-P12' && v2.assigneeId === 'R-P12';
  }, 20000, 'bulk assignee applied on the server');
  const sv1 = await serverTicketState('T-V326-OPEN1');
  const sv2 = await serverTicketState('T-V326-OPEN2');
  bs = await bulkState();
  check('V326-9 bulk assignee change moves both fixtures to R-P12 (local + server)', assLocal === true && svAss === true && s1.assigneeId === 'R-P12' && s2.assigneeId === 'R-P12' && sv1.assigneeId === 'R-P12' && sv2.assigneeId === 'R-P12', 'local=' + s1.assigneeId + '/' + s2.assigneeId + ' server=' + sv1.assigneeId + '/' + sv2.assigneeId);
  check('V326-10 bulk assignee writes «مسئول به «عبدالله صادقی» تغییر کرد» in history locally and on the server, and leaves the old topic untouched', (s1.hist || []).some(h => h.indexOf('مسئول به «عبدالله صادقی» تغییر کرد') >= 0) && (s2.hist || []).some(h => h.indexOf('مسئول به «عبدالله صادقی» تغییر کرد') >= 0) && (sv1.hist || []).some(h => h.indexOf('مسئول به «عبدالله صادقی» تغییر کرد') >= 0) && s1.topicId === 'tc-software-1', 's1=' + JSON.stringify(s1.hist) + ' topic=' + s1.topicId + ' sv1=' + JSON.stringify(sv1.hist));
  check('V326-11 after bulk apply the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.assigneeSel === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: resolved + closed + already-R-P12 are skipped for assignee =================
  await clickRowCheckbox('T-V326-RESOLVED');
  await clickRowCheckbox('T-V326-CLOSED');
  await clickRowCheckbox('T-V326-SAME');
  bs = await bulkState();
  const negBar = bs.selSize === 3 && bs.bar === true && bs.assigneeSel === true;
  await setBulkAssignee('R-P12');
  await clickBulkApply();
  await sleep(1500);
  const sR = await ticketState('T-V326-RESOLVED');
  const sC = await ticketState('T-V326-CLOSED');
  const sS = await ticketState('T-V326-SAME');
  bs = await bulkState();
  tt = await toastText();
  check('V326-12 negative: resolved + closed are skipped for assignee (no new «مسئول به» history, assignees stay) and counted in the toast (۲); the already-R-P12 ticket stays R-P12 with no new history either (pre-existing silent skip, not counted), selection cleared', negBar === true && sR.assigneeId === '' && sC.assigneeId === '' && sS.assigneeId === 'R-P12' && !(sR.hist || []).some(h => h.indexOf('مسئول به') >= 0) && !(sC.hist || []).some(h => h.indexOf('مسئول به') >= 0) && !(sS.hist || []).some(h => h.indexOf('مسئول به') >= 0) && bs.selSize === 0 && bs.bar === false && tt.indexOf('۲ تیکت برای مسئول رد شد') >= 0, 'assignee=' + sR.assigneeId + '/' + sC.assigneeId + '/' + sS.assigneeId + ' toast=' + tt);

  // ================= mixed batch: one open changes, one resolved is skipped =================
  await clickRowCheckbox('T-V326-GATE');
  await clickRowCheckbox('T-V326-RESOLVED');
  await setBulkAssignee('R-P12');
  await clickBulkApply();
  const mixLocal = await waitFor(async () => {
    const g = await ticketState('T-V326-GATE');
    const r = await ticketState('T-V326-RESOLVED');
    return g.assigneeId === 'R-P12' && r.assigneeId === '';
  }, 20000, 'mixed batch applied locally');
  const sG2 = await ticketState('T-V326-GATE');
  const sR2 = await ticketState('T-V326-RESOLVED');
  tt = await toastText();
  check('V326-13 mixed batch: the open fixture moves to R-P12, the resolved one stays unassigned, toast counts both (۲ به‌روز شد + ۱ رد شد)', mixLocal === true && sG2.assigneeId === 'R-P12' && sR2.assigneeId === '' && tt.indexOf('۲ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای مسئول رد شد') >= 0, 'gate=' + sG2.assigneeId + ' resolved=' + sR2.assigneeId + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v326', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V326-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V326-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.assigneeId === 'R-P12' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateAssignee: sG.assigneeId, level: sup2.level }));

  // ================= no selection -> no bulk bar / no category select =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V326-15 with nothing selected there is no bulk bar and no bulk-assignee select', bs.selSize === 0 && bs.bar === false && bs.assigneeSel === false, JSON.stringify(bs));
  check('V326-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
