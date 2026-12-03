// check-v316.js — v3.16 drivercheck (marker v3.16-TICKET-BULK-CLOSE):
// «بستن انتخاب‌شده‌ها» button in the ticket bulk bar: closes all selected
// tickets at once with ONE shared reason (prompted once) — same op gate as
// the bulk apply + same path as the single-ticket ticketCloseWithReason
// (reason in history + logChange, status closed with closedAt from
// setTicketStatus). Only non-closed tickets are closed; already-closed
// selections are skipped and counted in the toast. Cancelling the prompt
// or an empty reason changes nothing and keeps the selection.
// One save + one render for the whole batch; selection is cleared.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.16).
// Writes v316-results.json + v316-console.log
// Usage: bash v2/driver/run-one.sh v316 check-v316.js profile-v316 [EXPECTED_VER=3.15]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v316');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.16';
const LOG = OUT + '/v316-console.log';
const JSON_OUT = OUT + '/v316-results.json';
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
    return JSON.stringify({found:true, status:t.status,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,4),
      closedAt: t.closedAt || ''});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      closeBtn: !!document.getElementById('bulkCloseBtn') });
  })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkClose() {
  await ev(`(function(){ var b=document.getElementById('bulkCloseBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1000);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V316-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V316-0 built HTML shows ' + EXPECTED_VER + ' + bulk-close (bulkCloseBtn, ticketBulkClose, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkCloseBtn') >= 0 && built.indexOf('function ticketBulkClose') >= 0 && tpl.indexOf('v3.16-TICKET-BULK-CLOSE') >= 0, 'bulkCloseBtn in built=' + (built.indexOf('bulkCloseBtn') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.16-TICKET-BULK-CLOSE') >= 0));
  check('V316-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V316-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V316-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V316-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level });
  })()`);
  if (!sw) { check('V316-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V316-4 unlock as role-sw (R-P12, 4 scopes)', sw.roleId === 'role-sw' && sw.level === 'op', sw.name + ' / ' + sw.id);

  // ================= fixtures: 1 open + 1 new + 1 already-closed + 1 open (cancel/empty) =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V316-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, st){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v316 (' + id + ')', desc: 'فیکسچر درایور v316', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: st, requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() })); };
    mk('T-V316-OPEN1', 'open'); mk('T-V316-NEW1', 'new');
    mk('T-V316-CLOSED1', 'closed'); mk('T-V316-OPEN2', 'open');
    return 'ok'; })()`);
  const ids = await evj(`(function(){
    var all = ['T-V316-OPEN1','T-V316-NEW1','T-V316-CLOSED1','T-V316-OPEN2'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  check('V316-5 fixtures created (1 open + 1 new + 1 already-closed + 1 open for cancel/empty)', ids.all === true, JSON.stringify(ids));
  if (!ids.all) return;

  // ================= gate unit check (function level) =================
  const gate = await evj(`(function(){
    return JSON.stringify({ bulkFn: typeof ticketBulkClose === 'function' });
  })()`);
  check('V316-6 ticketBulkClose exists', gate.bulkFn === true, JSON.stringify(gate));

  // ================= list view: select the open + new fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V316-OPEN1');
  await clickRowCheckbox('T-V316-NEW1');
  let bs = await bulkState();
  check('V316-7 selecting 2 fixtures shows the bulk bar (۲) with the «بستن انتخاب‌شده‌ها» button', bs.selSize === 2 && bs.bar === true && bs.closeBtn === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('بستن انتخاب‌شده‌ها') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, closeBtn: bs.closeBtn, text: bs.barText.slice(0, 80) }));

  // ================= bulk close with a shared reason =================
  await ev(`(function(){ window.__promptQueue=['دلیل تستی بستن دسته‌ای']; return 'ok'; })()`);
  await clickBulkClose();
  const s1 = await ticketState('T-V316-OPEN1');
  const s2 = await ticketState('T-V316-NEW1');
  bs = await bulkState();
  check('V316-8 bulk close closes both fixtures (status closed, closedAt set)', s1.status === 'closed' && s2.status === 'closed' && !!s1.closedAt && !!s2.closedAt, 'o1=' + s1.status + '/' + s1.closedAt + ' n1=' + s2.status + '/' + s2.closedAt);
  check('V316-9 bulk close writes the shared reason in history on both («بسته شد — دلیل: دلیل تستی…»)', (s1.hist || []).some(h => h.indexOf('بسته شد') >= 0 && h.indexOf('دلیل تستی بستن دسته‌ای') >= 0) && (s2.hist || []).some(h => h.indexOf('بسته شد') >= 0 && h.indexOf('دلیل تستی بستن دسته‌ای') >= 0), 's1=' + JSON.stringify(s1.hist));
  check('V316-10 after bulk close the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.closeBtn === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: already-closed is skipped, no new history =================
  await clickRowCheckbox('T-V316-CLOSED1');
  bs = await bulkState();
  const negBar = bs.selSize === 1 && bs.bar === true && bs.closeBtn === true;
  await ev(`(function(){ window.__promptQueue=['دلیل تستی دوم']; return 'ok'; })()`);
  await clickBulkClose();
  const sC = await ticketState('T-V316-CLOSED1');
  bs = await bulkState();
  check('V316-11 negative: already-closed selected, bulk bar + close button shown (1 selected)', negBar === true, JSON.stringify({ sel: bs.selSize }));
  check('V316-12 negative: bulk close skips the already-closed ticket — no «بسته شد» history written, selection cleared', sC.status === 'closed' && !(sC.hist || []).some(h => h.indexOf('بسته شد') >= 0) && bs.selSize === 0 && bs.bar === false, JSON.stringify({ st: sC.status, hist: sC.hist, sel: bs.selSize }));

  // ================= cancel: prompt returns null -> nothing changes, selection kept =================
  await clickRowCheckbox('T-V316-OPEN2');
  await ev(`(function(){ window.__promptQueue=[]; window.prompt = function(){ return null; }; return 'ok'; })()`);
  await clickBulkClose();
  const sO1 = await ticketState('T-V316-OPEN2');
  bs = await bulkState();
  check('V316-13 cancel: prompt cancelled -> ticket stays open and the selection is kept', sO1.status === 'open' && !(sO1.hist || []).some(h => h.indexOf('بسته شد') >= 0) && bs.selSize === 1 && bs.bar === true && bs.closeBtn === true, JSON.stringify({ st: sO1.status, sel: bs.selSize, bar: bs.bar }));

  // ================= empty reason: nothing changes, selection kept =================
  await ev(`(function(){ window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await clickBulkClose();
  const sO2 = await ticketState('T-V316-OPEN2');
  bs = await bulkState();
  check('V316-14 empty reason: ticket stays open and the selection is kept', sO2.status === 'open' && !(sO2.hist || []).some(h => h.indexOf('بسته شد') >= 0) && bs.selSize === 1 && bs.bar === true, JSON.stringify({ st: sO2.status, sel: bs.selSize }));

  // ================= no selection -> no bulk bar / no close button =================
  await clickRowCheckbox('T-V316-OPEN2');
  bs = await bulkState();
  check('V316-15 with nothing selected there is no bulk bar and no bulk-close button', bs.selSize === 0 && bs.bar === false && bs.closeBtn === false, JSON.stringify(bs));
  check('V316-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
