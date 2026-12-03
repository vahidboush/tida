// check-v314.js — v3.14 drivercheck (marker v3.14-TICKET-BULK-TAKE):
// «ارجاع انتخاب‌شده‌ها به من» button in the ticket bulk bar: takes all
// selected tickets (ticketBulkSel from v3.13) at once for the current
// operator/expert — same gate (canTakeTicket) + same path as v3.11
// (no reassignment reason, new -> open, history + routingLog entry).
// Only unassigned + open/new/pending tickets are taken; assigned or
// resolved/closed selections are skipped and counted in the toast.
// One save + one render for the whole batch; selection is cleared.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.14).
// Writes v314-results.json + v314-console.log
// Usage: bash v2/driver/run-one.sh v314 check-v314.js profile-v314 [EXPECTED_VER=3.13]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v314');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.14';
const LOG = OUT + '/v314-console.log';
const JSON_OUT = OUT + '/v314-results.json';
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
    var row=document.querySelector('[data-ticket=${J(id)}]');
    return JSON.stringify({found:true, status:t.status, assigneeId:t.assigneeId||'',
      assignee: ticketAssigneeName(t),
      hist:(t.history||[]).map(h=>h.text||'').slice(0,3),
      route:(t.routingLog||[]).map(r=>r.how||'').slice(-1),
      rowTake: row ? !!row.querySelector('[data-tact="take"]') : null});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      takeBtn: !!document.getElementById('bulkTakeBtn') });
  })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V314-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V314-0 built HTML shows ' + EXPECTED_VER + ' + bulk-take (bulkTakeBtn, ticketBulkTakeByMe, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkTakeBtn') >= 0 && built.indexOf('function ticketBulkTakeByMe') >= 0 && tpl.indexOf('v3.14-TICKET-BULK-TAKE') >= 0, 'bulkTakeBtn in built=' + (built.indexOf('bulkTakeBtn') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.14-TICKET-BULK-TAKE') >= 0));
  check('V314-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V314-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V314-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V314-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311): scoped software expert R-P12.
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
  if (!sw) { check('V314-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V314-4 unlock as role-sw (R-P12, 4 scopes)', sw.roleId === 'role-sw' && sw.level === 'op', sw.name + ' / ' + sw.id);

  // ================= fixtures: 2 unassigned new + 1 unassigned open + assigned + resolved =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    var otherOp = (admin.roster || []).find(r => r.id !== ${J(sw.id)} && ['role-op','role-net','role-sw'].indexOf(r.roleId) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null, otherOpId: otherOp ? otherOp.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V314-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  if (!fx.otherOpId) { check('V314-5b fixture: another operator exists for the assigned control', false, 'no other op'); return; }
  await ev(`(function(){
    var mk = function(id, st, asg){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v314 (' + id + ')', desc: 'فیکسچر درایور v314', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: st, requesterId: ${J(fx.inScopeUserId)}, assigneeId: asg || '', createdAt: new Date().toISOString() })); };
    mk('T-V314-NEW1', 'new', ''); mk('T-V314-NEW2', 'new', '');
    mk('T-V314-OPEN1', 'open', ''); mk('T-V314-ASG', 'open', ${J(fx.otherOpId)});
    mk('T-V314-RES', 'resolved', '');
    return 'ok'; })()`);
  const ids = await evj(`(function(){
    var all = ['T-V314-NEW1','T-V314-NEW2','T-V314-OPEN1','T-V314-ASG','T-V314-RES'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  check('V314-5 fixtures resolved (2 unassigned new + 1 unassigned open + 1 assigned + 1 resolved)', ids.all === true, JSON.stringify(ids));
  if (!ids.all) return;

  // ================= gate unit checks (function level) =================
  const gate = await evj(`(function(){
    return JSON.stringify({ bulkFn: typeof ticketBulkTakeByMe === 'function',
      openUn: canTakeTicket({assigneeId:'', status:'open'}),
      newUn: canTakeTicket({assigneeId:'', status:'new'}),
      asg: canTakeTicket({assigneeId:'R-X', status:'open'}),
      res: canTakeTicket({assigneeId:'', status:'resolved'}) });
  })()`);
  check('V314-6 ticketBulkTakeByMe exists; canTakeTicket gate: open/new unassigned true; assigned/resolved false', gate.bulkFn === true && gate.openUn === true && gate.newUn === true && gate.asg === false && gate.res === false, JSON.stringify(gate));

  // ================= list view: select the 2 new fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V314-NEW1');
  await clickRowCheckbox('T-V314-NEW2');
  let bs = await bulkState();
  check('V314-7 selecting 2 new fixtures shows the bulk bar (۲) with the «ارجاع انتخاب‌شده‌ها به من» button', bs.selSize === 2 && bs.bar === true && bs.takeBtn === true && bs.barText.indexOf('۲') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, takeBtn: bs.takeBtn, text: bs.barText.slice(0, 60) }));

  // ================= bulk take: both assigned to me, new -> open, audited =================
  await ev(`(function(){ var b=document.getElementById('bulkTakeBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1000);
  const s1 = await ticketState('T-V314-NEW1');
  const s2 = await ticketState('T-V314-NEW2');
  bs = await bulkState();
  check('V314-8 bulk take assigns both new fixtures to me (assigneeId = my accountId)', s1.assigneeId === sw.id && s2.assigneeId === sw.id, 'n1=' + s1.assigneeId + ' n2=' + s2.assigneeId + ' me=' + sw.id);
  check('V314-9 bulk take moves new -> open and writes «برداشت» history + routingLog on both', s1.status === 'open' && s2.status === 'open' && (s1.hist || []).some(h => h.indexOf('برداشت') >= 0) && (s2.hist || []).some(h => h.indexOf('برداشت') >= 0) && (s1.route || []).some(h => h.indexOf('برداشتن') >= 0) && (s2.route || []).some(h => h.indexOf('برداشتن') >= 0), 's1=' + JSON.stringify({ st: s1.status, hist: s1.hist, route: s1.route }));
  check('V314-10 after bulk take the selection is cleared, the bulk bar is gone, and the row take buttons are gone', bs.selSize === 0 && bs.bar === false && bs.takeBtn === false && s1.rowTake === false && s2.rowTake === false && s1.assignee === sw.name, JSON.stringify({ sel: bs.selSize, bar: bs.bar, rowTake: s1.rowTake, assignee: s1.assignee }));

  // ================= negative controls: assigned + resolved are skipped =================
  await clickRowCheckbox('T-V314-ASG');
  await clickRowCheckbox('T-V314-RES');
  bs = await bulkState();
  const negBar = bs.selSize === 2 && bs.bar === true && bs.takeBtn === true;
  await ev(`(function(){ var b=document.getElementById('bulkTakeBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1000);
  const sA = await ticketState('T-V314-ASG');
  const sR = await ticketState('T-V314-RES');
  bs = await bulkState();
  check('V314-11 negative: assigned + resolved selected, bulk bar + take button shown (2 selected)', negBar === true, JSON.stringify({ sel: bs.selSize }));
  check('V314-12 negative: bulk take skips both — assignee unchanged, resolved stays resolved/unassigned, selection cleared', sA.assigneeId === fx.otherOpId && sA.status === 'open' && sR.status === 'resolved' && sR.assigneeId === '' && bs.selSize === 0 && bs.bar === false, JSON.stringify({ asg: sA.assigneeId, asgSt: sA.status, resSt: sR.status, resAsg: sR.assigneeId, sel: bs.selSize }));

  // ================= open fixture: taken, status stays open =================
  await clickRowCheckbox('T-V314-OPEN1');
  await ev(`(function(){ var b=document.getElementById('bulkTakeBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1000);
  const sO = await ticketState('T-V314-OPEN1');
  check('V314-13 unassigned open fixture is taken (assigned to me, status stays open, history written)', sO.assigneeId === sw.id && sO.status === 'open' && (sO.hist || []).some(h => h.indexOf('برداشت') >= 0), JSON.stringify({ asg: sO.assigneeId, st: sO.status, hist: sO.hist }));

  // ================= no selection -> no bulk bar / no take button =================
  bs = await bulkState();
  check('V314-14 with nothing selected there is no bulk bar and no bulk-take button', bs.selSize === 0 && bs.bar === false && bs.takeBtn === false, JSON.stringify(bs));
  check('V314-15 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
