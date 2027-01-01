// check-v673.js — v6.73 driver (marker v6.73-MERGE-PRIORITY-CARRY):
// mergeTickets carries messages+history+routingLog+ccIds+assetRef+serverId+
// categoryId/topicId+assigneeId+requesterId+slaResolveDue+accessKey+followUpOf+
// solution+ablagh identity from the merged duplicate but dropped its priority,
// so an urgent/high duplicate merged into a lower-priority survivor lost its
// urgency: header urgent badge/panel (urgentItems: open incident high/urgent),
// ticket list priority column and detail priority line stayed low.
// Fix: survivor priority rises to the higher of the two (low<medium<high<
// urgent); survivor own higher/equal priority and duplicate original untouched.
// Pre-fix: V673-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.72 pre, 6.73 post).
// Usage: EXPECTED_VER=6.73 bash v2/driver/run-one.sh v673 check-v673.js profile-v673
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v673');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.72';
const LOG = OUT + '/v673-console.log';
const JSON_OUT = OUT + '/v673-results.json';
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
// Local-only scenario: medium incident survivor + urgent incident duplicate,
// urgent survivor + low duplicate (own priority stays), unrelated medium
// ticket; run real mergeTickets.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V673') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE673';
  var keep = normalizeTicket({ id: 'T-V673-KEEP', code: 'T-673-KEEP', title: 'ZZتیکت باقی673', status: 'open', type: 'incident', priority: 'medium', origin: '', accessKey: '', solution: 'ZZراه‌حل673', assigneeId: keepAssignee, categoryId: 'ZZ-CAT-KEEP673', serverId: 'ZZ-SRV-KEEP673', messages: [{ id: 'M673K', author: 'ZZ', kind: 'public', text: 'پیام اصلی673', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP673'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی673', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V673-DUP', code: 'T-673-DUP', title: 'ZZتیکت فوری673', status: 'open', type: 'incident', priority: 'urgent', origin: 'ablagh', ablaghRef: 'ZZ-AB673', ablaghDate: '2027-01-01', ablaghAction: 'grant', accessKey: 'a01', messages: [{ id: 'M673D', author: 'ZZ', kind: 'public', text: 'پیام تکراری673', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP673'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری673', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V673-KEEP2', code: 'T-673-KEEP2', title: 'ZZتیکت باقی673ب', status: 'open', type: 'incident', priority: 'urgent', origin: 'ablagh', ablaghRef: 'ZZ-AB673B', ablaghDate: '2026-12-31', ablaghAction: 'revoke', accessKey: 'a01', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V673-DUP2', code: 'T-673-DUP2', title: 'ZZتیکت کم673ب', status: 'open', type: 'incident', priority: 'low', origin: 'ablagh', ablaghRef: 'ZZ-AB673C', ablaghDate: '2026-12-30', ablaghAction: 'block', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V673-UNREL', code: 'T-673-UNREL', title: 'ZZتیکت نامرتبط673', status: 'open', type: 'incident', priority: 'medium', origin: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL673'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepBox = ablaghTicketBoxHtml(keep); var urgentIds = urgentItems().filter(function(x){ return x.kind === 'ticket'; }).map(function(x){ return x.id; });
  mergeTickets(keep2, other2);
  var out = {
    keepAssignee: keepAssignee, keepCanAblagh: canAblaghTicket(keep), urgentIds: urgentIds.join(','), keepPrioFa: TICKET_PRIO_FA[keep.priority] || '', keepBoxHasRef: keepBox.indexOf('ZZ-AB673') >= 0, keepBoxHasGrant: keepBox.indexOf('اضافه شود') >= 0,
    keep: { id: keep.id, code: keep.code, status: keep.status, type: keep.type || '', priority: keep.priority || '', mergedInto: keep.mergedInto || '', origin: keep.origin || '', ablaghRef: keep.ablaghRef || '', ablaghDate: keep.ablaghDate || '', ablaghAction: keep.ablaghAction || '', accessKey: keep.accessKey || '', solution: keep.solution || '', assigneeId: keep.assigneeId || '', categoryId: keep.categoryId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { id: other.id, code: other.code, status: other.status, type: other.type || '', priority: other.priority || '', mergedInto: other.mergedInto || '', origin: other.origin || '', ablaghRef: other.ablaghRef || '', ablaghAction: other.ablaghAction || '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { status: keep2.status, priority: keep2.priority || '', origin: keep2.origin || '', ablaghRef: keep2.ablaghRef || '', ablaghDate: keep2.ablaghDate || '', ablaghAction: keep2.ablaghAction || '' },
    other2: { status: other2.status, priority: other2.priority || '', mergedInto: other2.mergedInto || '', origin: other2.origin || '', ablaghRef: other2.ablaghRef || '', ablaghAction: other2.ablaghAction || '' },
    unrel: { status: unrel.status, priority: unrel.priority || '', mergedInto: unrel.mergedInto || '', origin: unrel.origin || '', ablaghRef: unrel.ablaghRef || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V673-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.73-MERGE-PRIORITY-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V673-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V673-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V673-0c marker v6.73-MERGE-PRIORITY-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V673-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V673-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V673-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, acc: typeof canAblaghTicket, urg: typeof urgentItems, vis: typeof notifVisible }); })()`);
  check('V673-4 mergeTickets + canAblaghTicket + urgentItems + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.acc === 'function' && fx.urg === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V673-5 THE BUG: priority rises medium->urgent from duplicate, urgentItems includes survivor not duplicate, ablagh/access/solution/assignee/category/server/cc/routing intact', r.keep.priority === 'urgent' && r.keepPrioFa === 'فوری' && r.keep.type === 'incident' && r.urgentIds.split(',').indexOf(r.keep.id) >= 0 && r.urgentIds.split(',').indexOf(r.other.id) < 0 && r.keep.origin === 'ablagh' && r.keep.ablaghRef === 'ZZ-AB673' && r.keepCanAblagh === true && r.keepBoxHasRef && r.keepBoxHasGrant && r.keep.accessKey === 'a01' && r.keep.solution === 'ZZراه‌حل673' && r.keep.assigneeId === r.keepAssignee && r.keep.categoryId === 'ZZ-CAT-KEEP673' && r.keep.serverId === 'ZZ-SRV-KEEP673' && r.keep.cc === 'ZZ-CC-KEEP673,ZZ-CC-DUP673' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری673') >= 0, JSON.stringify(r.keep) + ' urgent=' + r.urgentIds);
  check('V673-6 duplicates merged away and closed, messages+history carried, duplicate priority/ablagh original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری673') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.priority === 'urgent' && r.other.origin === 'ablagh' && r.other.ablaghRef === 'ZZ-AB673' && r.other.ablaghAction === 'grant', JSON.stringify(r));
  check('V673-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V673-8 THE BUG: survivor priority urgent; urgent survivor own priority untouched vs low duplicate; duplicate2 low untouched; unrelated medium untouched', r.keep.priority === 'urgent' && r.keep2.priority === 'urgent' && r.keep2.origin === 'ablagh' && r.keep2.ablaghRef === 'ZZ-AB673B' && r.other2.priority === 'low' && r.other2.ablaghRef === 'ZZ-AB673C' && r.unrel.priority === 'medium' && r.unrel.origin === '' && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.cc === 'ZZ-CC-UNREL673' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V673-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ closeDrawers(); if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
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
