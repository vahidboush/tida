// check-v322.js — v3.23 drivercheck (marker v3.23-TICKET-BULK-PRIORITY):
// bulk priority change in the ticket bulk bar: the #bulkPrio select already
// existed (v3.11 era) and bulkApply already applied it — but with NO skip
// rule: resolved/closed tickets and tickets already at the target priority
// got a pointless priority write. This cycle adds the skip rule to the
// priority path of bulkApply: resolved/closed or already-same-priority
// tickets are skipped for the priority change (no new history for them) and
// the skipped count is reported in the toast; otherwise the same
// single-ticket path as the detail edit (tDetailPrio): ticketHist
// «اولویت از … به … تغییر کرد (دسته‌جمعی)» + priority, same op gate,
// one save + one render for the whole batch. The other bulk fields and
// buttons are untouched; a ticket's other requested fields still apply.
// Server-side state is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.23).
// Writes v322-results.json + v322-console.log
// Usage: bash v2/driver/run-one.sh v322 check-v322.js profile-v322 [EXPECTED_VER=3.22]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v322');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.23';
const LOG = OUT + '/v322-console.log';
const JSON_OUT = OUT + '/v322-results.json';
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
    return JSON.stringify({found:true, status:t.status, priority:t.priority||'',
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
    return JSON.stringify({found:true, status:d.status||'', priority:d.priority||'',
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,3)});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      prioSel: !!document.getElementById('bulkPrio') });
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

async function setBulkPrio(prio) {
  await ev(`(function(){ var s=document.getElementById('bulkPrio'); if(s) s.value=${J(prio)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V322-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V322-0 built HTML shows ' + EXPECTED_VER + ' + bulk priority (bulkPrio, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkPrio') >= 0 && built.indexOf('id="bulkPrio"') >= 0 && tpl.indexOf('v3.23-TICKET-BULK-PRIORITY') >= 0 && tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'") >= 0, 'bulkPrio in built=' + (built.indexOf('bulkPrio') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.23-TICKET-BULK-PRIORITY') >= 0));
  check('V322-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V322-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V322-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V322-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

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
  if (!sw) { check('V322-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V322-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 open medium + 1 resolved + 1 closed + 1 already high + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V322-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, prio, status){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v322 (' + id + ')', desc: 'فیکسچر درایور v322', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() })); };
    mk('T-V322-OPEN1', 'medium', 'open'); mk('T-V322-OPEN2', 'medium', 'open');
    mk('T-V322-RESOLVED', 'medium', 'resolved'); mk('T-V322-CLOSED', 'medium', 'closed');
    mk('T-V322-SAME', 'high', 'open'); mk('T-V322-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V322-OPEN1','T-V322-OPEN2','T-V322-RESOLVED','T-V322-CLOSED','T-V322-SAME','T-V322-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V322-OPEN1');
  check('V322-5 fixtures created (2 open medium + 1 resolved + 1 closed + 1 already high + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.priority === 'medium' && srvFx.status === 'open', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers every TICKET_PRIO_FA priority =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V322-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V322-OPEN1');
    return JSON.stringify({ hasPrio: h.indexOf('id="bulkPrio"') >= 0, hasHigh: h.indexOf('value="high"') >= 0,
      hasUrgent: h.indexOf('فوری') >= 0, hasEmpty: h.indexOf('— بدون تغییر —') >= 0,
      nOpts: (h.match(/<option value="(low|medium|high|urgent)"/g) || []).length, nKeys: Object.keys(TICKET_PRIO_FA).length });
  })()`);
  check('V322-6 bulk bar offers an «اولویت» select with one option per priority + «— بدون تغییر —»', gate.hasPrio === true && gate.hasHigh === true && gate.hasUrgent === true && gate.hasEmpty === true && gate.nOpts === 4 && gate.nOpts === gate.nKeys, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V322-OPEN1');
  await clickRowCheckbox('T-V322-OPEN2');
  let bs = await bulkState();
  check('V322-7 selecting 2 fixtures shows the bulk bar (۲) with the «اولویت» select', bs.selSize === 2 && bs.bar === true && bs.prioSel === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('اولویت') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, prioSel: bs.prioSel, text: bs.barText.slice(0, 80) }));

  // ================= negative: nothing chosen in any of the four selects -> toast, selection stays =================
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V322-OPEN1');
  check('V322-8 nothing chosen: toast asks to choose something and the selection stays (2), priorities unchanged', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.priority === 'medium', 'toast=' + tt + ' sel=' + bs.selSize + ' prio=' + sE1.priority);

  // ================= bulk priority change to high =================
  await setBulkPrio('high');
  await clickBulkApply();
  const prioLocal = await waitFor(async () => {
    const s1 = await ticketState('T-V322-OPEN1');
    const s2 = await ticketState('T-V322-OPEN2');
    return s1.priority === 'high' && s2.priority === 'high';
  }, 20000, 'bulk priority applied locally');
  const s1 = await ticketState('T-V322-OPEN1');
  const s2 = await ticketState('T-V322-OPEN2');
  const svPrio = await waitFor(async () => {
    const v1 = await serverTicketState('T-V322-OPEN1');
    const v2 = await serverTicketState('T-V322-OPEN2');
    return v1.priority === 'high' && v2.priority === 'high';
  }, 20000, 'bulk priority applied on the server');
  const sv1 = await serverTicketState('T-V322-OPEN1');
  const sv2 = await serverTicketState('T-V322-OPEN2');
  bs = await bulkState();
  check('V322-9 bulk priority change moves both fixtures to high (local + server)', prioLocal === true && svPrio === true && s1.priority === 'high' && s2.priority === 'high' && sv1.priority === 'high' && sv2.priority === 'high', 'local=' + s1.priority + '/' + s2.priority + ' server=' + sv1.priority + '/' + sv2.priority);
  check('V322-10 bulk priority writes «اولویت از «معمولی» به «زیاد» تغییر کرد» in history locally and on the server', (s1.hist || []).some(h => h.indexOf('اولویت از «معمولی» به «زیاد» تغییر کرد') >= 0) && (s2.hist || []).some(h => h.indexOf('اولویت از «معمولی» به «زیاد» تغییر کرد') >= 0) && (sv1.hist || []).some(h => h.indexOf('اولویت از «معمولی» به «زیاد» تغییر کرد') >= 0), 's1=' + JSON.stringify(s1.hist) + ' sv1=' + JSON.stringify(sv1.hist));
  check('V322-11 after bulk apply the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.prioSel === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: resolved + closed + already-high are skipped for priority =================
  await clickRowCheckbox('T-V322-RESOLVED');
  await clickRowCheckbox('T-V322-CLOSED');
  await clickRowCheckbox('T-V322-SAME');
  bs = await bulkState();
  const negBar = bs.selSize === 3 && bs.bar === true && bs.prioSel === true;
  await setBulkPrio('high');
  await clickBulkApply();
  await sleep(1500);
  const sR = await ticketState('T-V322-RESOLVED');
  const sC = await ticketState('T-V322-CLOSED');
  const sS = await ticketState('T-V322-SAME');
  bs = await bulkState();
  tt = await toastText();
  check('V322-12 negative: resolved + closed + already-high are skipped for priority (no new «اولویت از» history, priorities stay), toast counts all 3 skipped, selection cleared', negBar === true && sR.priority === 'medium' && sC.priority === 'medium' && sS.priority === 'high' && !(sR.hist || []).some(h => h.indexOf('اولویت از') >= 0) && !(sC.hist || []).some(h => h.indexOf('اولویت از') >= 0) && !(sS.hist || []).some(h => h.indexOf('اولویت از') >= 0) && bs.selSize === 0 && bs.bar === false && tt.indexOf('۳ تیکت برای اولویت رد شد') >= 0, 'prio=' + sR.priority + '/' + sC.priority + '/' + sS.priority + ' toast=' + tt);

  // ================= mixed batch: one open changes, one resolved is skipped =================
  await clickRowCheckbox('T-V322-GATE');
  await clickRowCheckbox('T-V322-RESOLVED');
  await setBulkPrio('high');
  await clickBulkApply();
  const mixLocal = await waitFor(async () => {
    const g = await ticketState('T-V322-GATE');
    const r = await ticketState('T-V322-RESOLVED');
    return g.priority === 'high' && r.priority === 'medium';
  }, 20000, 'mixed batch applied locally');
  const sG2 = await ticketState('T-V322-GATE');
  const sR2 = await ticketState('T-V322-RESOLVED');
  tt = await toastText();
  check('V322-13 mixed batch: the open fixture moves to high, the resolved one stays medium, toast counts both (۲ به‌روز شد + ۱ رد شد)', mixLocal === true && sG2.priority === 'high' && sR2.priority === 'medium' && tt.indexOf('۲ تیکت به‌روز شد') >= 0 && tt.indexOf('۱ تیکت برای اولویت رد شد') >= 0, 'gate=' + sG2.priority + ' resolved=' + sR2.priority + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v322', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V322-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V322-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.priority === 'high' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gatePrio: sG.priority, level: sup2.level }));

  // ================= no selection -> no bulk bar / no priority select =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V322-15 with nothing selected there is no bulk bar and no bulk-priority select', bs.selSize === 0 && bs.bar === false && bs.prioSel === false, JSON.stringify(bs));
  check('V322-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
