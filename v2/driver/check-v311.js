// check-v311.js — v3.11 drivercheck (marker v3.11-TICKET-TAKE):
// One-click «ارجاع به من» (take) for an unassigned ticket: a take button
// (data-tact="take") in the ticket list row AND a «ارجاع به من» button in
// the detail drawer, both gated by canTakeTicket (same gate as refer +
// ticket unassigned + status open/new/pending). Clicking assigns the ticket
// to the current operator (admin.accountId), moves new -> open, writes a
// history entry + routingLog entry, saves, re-renders — WITHOUT requiring a
// reassignment reason (taking your own ticket is not a reassignment).
// Guards: no take button on assigned / resolved / closed tickets; the
// detail assignee select + refer box keep working (v27/v240 cover them).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.11).
// Writes v311-results.json + v311-console.log
// Usage: bash v2/driver/run-one.sh v311 check-v311.js profile-v311 [EXPECTED_VER=3.10]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v311');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.11';
const LOG = OUT + '/v311-console.log';
const JSON_OUT = OUT + '/v311-results.json';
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

async function rowState(id) {
  return evj(`(function(){
    var row=document.querySelector('[data-ticket=${J(id)}]');
    if(!row) return JSON.stringify({found:false});
    var t=tickets.find(x=>x.id===${J(id)});
    return JSON.stringify({found:true, take:!!row.querySelector('[data-tact="take"]'),
      assignee: t ? ticketAssigneeName(t) : null, status: t ? t.status : null,
      assigneeId: t ? (t.assigneeId||'') : null,
      hist: t ? (t.history||[]).map(h=>h.text||'').slice(0,3) : [],
      route: t ? (t.routingLog||[]).map(r=>r.how||'').slice(-1) : []});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V311-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V311-0 built HTML shows ' + EXPECTED_VER + ' + take feature (ticketTakeByMe/canTakeTicket)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('function ticketTakeByMe') >= 0 && built.indexOf('function canTakeTicket') >= 0 && tpl.indexOf('v3.11-TICKET-TAKE') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0));
  check('V311-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V311-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V311-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V311-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310): scoped software expert R-P12.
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
  if (!sw) { check('V311-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V311-4 unlock as role-sw (R-P12, 4 scopes)', sw.roleId === 'role-sw' && sw.level === 'op', sw.name + ' / ' + sw.id);
  note('sw fixture: ' + sw.name + ' scopes=[' + (sw.scopes || []).join(',') + ']');

  // ================= fixtures: unassigned x2 + assigned + resolved =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    var otherOp = (admin.roster || []).find(r => r.id !== ${J(sw.id)} && ['role-op','role-net','role-sw'].indexOf(r.roleId) >= 0);
    var un = tickets.filter(t => !t.assigneeId && ['new','open','pending'].indexOf(t.status) >= 0 && inScopeTicket(t));
    var asg = tickets.find(t => t.assigneeId && t.assigneeId !== ${J(sw.id)} && ['new','open','pending'].indexOf(t.status) >= 0 && inScopeTicket(t));
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null,
      otherOpId: otherOp ? otherOp.id : null, unIds: un.slice(0,2).map(t=>t.id), asgId: asg ? asg.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V311-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  if (fx.unIds.length < 2) {
    await ev(`(function(){
      var need = 2 - ${J(fx.unIds)}.length;
      for (var i = 0; i < need; i++) {
        var id = 'T-V311-OPEN' + (i + 1);
        if (!tickets.some(t => t.id === id)) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v311 (بدون مسئول ' + (i + 1) + ')', desc: 'فیکسچر درایور v311', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'new', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() }));
      }
      return 'ok'; })()`);
    note('V311 unassigned fixtures created: T-V311-OPEN1/2 (had ' + fx.unIds.length + ')');
  }
  if (!fx.asgId) {
    if (!fx.otherOpId) { check('V311-5b fixture: another operator exists for the assigned control', false, 'no other op'); return; }
    await ev(`(function(){
      if (!tickets.some(t => t.id === 'T-V311-ASG')) tickets.push(normalizeTicket({ id: 'T-V311-ASG', code: 'T-V311-ASG', title: 'تیکت تستی v311 (مسئول‌دار)', desc: 'فیکسچر درایور v311 — کنترل منفی', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(fx.inScopeUserId)}, assigneeId: ${J(fx.otherOpId)}, createdAt: new Date().toISOString() }));
      return 'ok'; })()`);
    fx.asgId = 'T-V311-ASG';
    note('V311 assigned fixture created: T-V311-ASG');
  }
  const ids = await evj(`(function(){
    var un = tickets.filter(t => !t.assigneeId && ['new','open','pending'].indexOf(t.status) >= 0 && inScopeTicket(t));
    un.sort(function(a,b){ return (a.status==='new'?0:1) - (b.status==='new'?0:1); });
    un = un.slice(0,2).map(t=>t.id);
    return JSON.stringify({ un1: un[0] || null, un2: un[1] || null, asg: ${J(fx.asgId)} });
  })()`);
  check('V311-5 fixtures resolved (2 unassigned + 1 assigned, all in scope)', !!ids.un1 && !!ids.un2 && !!ids.asg, JSON.stringify(ids));
  if (!ids.un1 || !ids.un2) return;

  // ================= gate unit checks (function level) =================
  const gate = await evj(`(function(){
    return JSON.stringify({ openUn: canTakeTicket({assigneeId:'', status:'open'}),
      newUn: canTakeTicket({assigneeId:'', status:'new'}),
      asg: canTakeTicket({assigneeId:'R-X', status:'open'}),
      res: canTakeTicket({assigneeId:'', status:'resolved'}),
      closed: canTakeTicket({assigneeId:'', status:'closed'}) });
  })()`);
  check('V311-6 canTakeTicket gate: open/new unassigned true; assigned/resolved/closed false', gate.openUn === true && gate.newUn === true && gate.asg === false && gate.res === false && gate.closed === false, JSON.stringify(gate));

  // ================= list view: take button present / absent =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  const rUn1 = await rowState(ids.un1);
  const rAsg = await rowState(ids.asg);
  check('V311-7 list row of the unassigned ticket HAS the take button', rUn1.found === true && rUn1.take === true, JSON.stringify(rUn1));
  check('V311-8 list row of the assigned ticket has NO take button (negative control)', rAsg.found === true && rAsg.take === false, JSON.stringify(rAsg));

  // ================= click row take: assign + open + audit =================
  const before = await evj(`(function(){ var t=tickets.find(x=>x.id===${J(ids.un1)}); return JSON.stringify({status:t.status, hist:(t.history||[]).length}); })()`);
  await ev(`(function(){ var b=document.querySelector('[data-ticket=${J(ids.un1)}] [data-tact="take"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(900);
  const after = await rowState(ids.un1);
  check('V311-9 row take assigns the ticket to me (assigneeId = my accountId)', after.assigneeId === sw.id, 'assigneeId=' + after.assigneeId + ' me=' + sw.id);
  check('V311-10 row take moves new -> open (or keeps open/pending) and writes history + routingLog', after.status === (before.status === 'new' ? 'open' : before.status) && (after.hist || []).some(h => h.indexOf('برداشت') >= 0) && (after.route || []).some(h => h.indexOf('برداشتن') >= 0), 'before=' + before.status + ' after=' + after.status + ' hist=' + JSON.stringify(after.hist) + ' route=' + JSON.stringify(after.route));
  check('V311-11 after take the row shows my name and the take button is gone', after.found === true && after.take === false && after.assignee === sw.name, JSON.stringify(after));

  // ================= detail drawer: take button + click =================
  await ev(`(function(){ openTicketDetail(${J(ids.un2)}); return 'ok'; })()`);
  await sleep(900);
  const d0 = await evj(`(function(){
    var b=document.getElementById('tDetailTake');
    var t=tickets.find(x=>x.id===${J(ids.un2)});
    return JSON.stringify({ takeBtn: !!b, assigneeSel: (document.getElementById('tDetailAssignee')||{}).value || '', assigneeId: t ? (t.assigneeId||'') : null });
  })()`);
  check('V311-12 detail drawer of the 2nd unassigned ticket HAS the «ارجاع به من» button', d0.takeBtn === true && d0.assigneeId === '', JSON.stringify(d0));
  await ev(`(function(){ var b=document.getElementById('tDetailTake'); if(b) b.click(); return 'ok'; })()`);
  await sleep(900);
  const d1 = await evj(`(function(){
    var b=document.getElementById('tDetailTake');
    var t=tickets.find(x=>x.id===${J(ids.un2)});
    return JSON.stringify({ takeBtn: !!b, assigneeId: t ? (t.assigneeId||'') : null,
      assigneeSel: (document.getElementById('tDetailAssignee')||{}).value || '',
      hist: t ? (t.history||[]).map(h=>h.text||'').slice(0,2) : [] });
  })()`);
  check('V311-13 detail take assigns to me, re-renders (button gone, select = me)', d1.assigneeId === sw.id && d1.takeBtn === false && d1.assigneeSel === sw.id, JSON.stringify(d1));
  check('V311-14 detail take writes the «برداشت» history entry', (d1.hist || []).some(h => h.indexOf('برداشت') >= 0), JSON.stringify(d1.hist));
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
