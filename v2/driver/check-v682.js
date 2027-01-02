// check-v682.js — v6.82 driver (marker v6.82-MERGE-CREATED-CARRY):
// mergeTickets carries many fields from the merged duplicate (latest:
// ablaghId v6.80) but NOT createdAt. ticketDue computes first/resolve SLA
// deadlines from t.createdAt, so merging an OLDER duplicate into a NEWER
// survivor reset the SLA clock to the survivor later creation time and
// could hide a breach. Fix: if other.createdAt is earlier than
// keep.createdAt, keep.createdAt = other.createdAt; survivor earlier/equal
// and duplicate original untouched.
// Pre-fix: V682-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.81 pre, 6.82 post).
// Usage: EXPECTED_VER=6.82 bash v2/driver/run-one.sh v682 check-v682.js profile-v682
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v682');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.81';
const LOG = OUT + '/v682-console.log';
const JSON_OUT = OUT + '/v682-results.json';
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
// Local-only scenario: survivor created 2h ago, duplicate created 30h ago
// (resolve due 24h default = 6h ago, breached on the duplicate clock;
// answered 29h ago, on time); survivor2 created 40h ago (earlier than its
// duplicate2 created 10h ago, own createdAt must stay); unrelated ticket.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V682') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE682';
  var keepCreated = new Date(Date.now() - 2*3600000).toISOString();
  var dupCreated = new Date(Date.now() - 30*3600000).toISOString();
  var keepFirst = new Date(Date.now() - 1*3600000).toISOString();
  var dupFirst = new Date(Date.now() - 29*3600000).toISOString();
  var keep2Created = new Date(Date.now() - 40*3600000).toISOString();
  var dup2Created = new Date(Date.now() - 10*3600000).toISOString();
  var keep2First = new Date(Date.now() - 39*3600000).toISOString();
  var dup2First = new Date(Date.now() - 9*3600000).toISOString();
  var unrelCreated = new Date(Date.now() - 5*3600000).toISOString();
  var keep = normalizeTicket({ id: 'T-V682-KEEP', code: 'T-682-KEEP', title: 'ZZتیکت باقی682', desc: '', status: 'open', type: 'incident', priority: 'medium', createdAt: keepCreated, firstResponseAt: keepFirst, slaPausedMs: 0, origin: '', accessKey: '', solution: 'ZZراه‌حل682', assigneeId: keepAssignee, categoryId: '', serverId: 'ZZ-SRV-KEEP682', messages: [{ id: 'M682K', author: 'ZZ', kind: 'public', text: 'پیام اصلی682', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP682'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی682', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V682-DUP', code: 'T-682-DUP', title: 'ZZتیکت قدیمی682', desc: 'ZZشرح تکراری682', status: 'open', type: 'incident', priority: 'urgent', createdAt: dupCreated, firstResponseAt: dupFirst, slaPausedMs: 0, categoryId: '', origin: 'ablagh', ablaghId: 'ZZ-ABID682', ablaghRef: 'ZZ-AB682', ablaghDate: '2027-01-01', ablaghAction: 'grant', accessKey: 'a01', messages: [{ id: 'M682D', author: 'ZZ', kind: 'public', text: 'پیام تکراری682', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP682'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری682', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V682-KEEP2', code: 'T-682-KEEP2', title: 'ZZتیکت باقی682ب', desc: 'ZZشرح خود682ب', status: 'open', type: 'incident', priority: 'urgent', createdAt: keep2Created, firstResponseAt: keep2First, slaPausedMs: 0, origin: 'ablagh', ablaghId: 'ZZ-ABID682B', ablaghRef: 'ZZ-AB682B', ablaghDate: '2026-12-31', ablaghAction: 'revoke', accessKey: 'a01', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V682-DUP2', code: 'T-682-DUP2', title: 'ZZتیکت تازه682ب', desc: 'ZZشرح دیگر682ب', status: 'open', type: 'incident', priority: 'low', createdAt: dup2Created, firstResponseAt: dup2First, slaPausedMs: 0, origin: 'ablagh', ablaghId: 'ZZ-ABID682C', ablaghRef: 'ZZ-AB682C', ablaghDate: '2026-12-30', ablaghAction: 'block', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V682-UNREL', code: 'T-682-UNREL', title: 'ZZتیکت نامرتبط682', desc: 'ZZشرح نامرتبط682', status: 'open', type: 'incident', priority: 'medium', createdAt: unrelCreated, firstResponseAt: '', slaPausedMs: 0, origin: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL682'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepDueResolve = ticketDue(keep, 'resolve');
  var keepDueFirst = ticketDue(keep, 'first');
  var urgentIds = urgentItems().filter(function(x){ return x.kind === 'ticket'; }).map(function(x){ return x.id; });
  mergeTickets(keep2, other2);
  var out = {
    keepAssignee: keepAssignee, keepCreated: keepCreated, dupCreated: dupCreated, keepFirst: keepFirst, dupFirst: dupFirst, keep2Created: keep2Created, dup2Created: dup2Created, keep2First: keep2First, dup2First: dup2First, unrelCreated: unrelCreated,
    keepDueResolve: keepDueResolve, keepDueFirst: keepDueFirst,
    expDueResolve: new Date(dupCreated).getTime() + 24*3600000,
    expDueFirst: new Date(dupCreated).getTime() + 4*3600000,
    keepSla: ticketSlaState(keep), keep2Sla: ticketSlaState(keep2), urgentIds: urgentIds.join(','),
    keep: { createdAt: keep.createdAt || '', desc: keep.desc || '', id: keep.id, code: keep.code, status: keep.status, type: keep.type || '', priority: keep.priority || '', firstResponseAt: keep.firstResponseAt || '', mergedInto: keep.mergedInto || '', origin: keep.origin || '', ablaghId: keep.ablaghId || '', ablaghRef: keep.ablaghRef || '', accessKey: keep.accessKey || '', solution: keep.solution || '', assigneeId: keep.assigneeId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { createdAt: other.createdAt || '', desc: other.desc || '', id: other.id, code: other.code, status: other.status, priority: other.priority || '', firstResponseAt: other.firstResponseAt || '', mergedInto: other.mergedInto || '', origin: other.origin || '', ablaghId: other.ablaghId || '' },
    keep2: { createdAt: keep2.createdAt || '', desc: keep2.desc || '', status: keep2.status, firstResponseAt: keep2.firstResponseAt || '', priority: keep2.priority || '', ablaghId: keep2.ablaghId || '' },
    other2: { createdAt: other2.createdAt || '', desc: other2.desc || '', status: other2.status, firstResponseAt: other2.firstResponseAt || '', priority: other2.priority || '', mergedInto: other2.mergedInto || '', ablaghId: other2.ablaghId || '' },
    unrel: { createdAt: unrel.createdAt || '', desc: unrel.desc || '', status: unrel.status, firstResponseAt: unrel.firstResponseAt || '', priority: unrel.priority || '', mergedInto: unrel.mergedInto || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V682-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.82-MERGE-CREATED-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V682-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V682-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V682-0c marker v6.82-MERGE-CREATED-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V682-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V682-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V682-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, due: typeof ticketDue, sla: typeof ticketSlaState, vis: typeof notifVisible }); })()`);
  check('V682-4 mergeTickets + ticketDue + ticketSlaState + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.due === 'function' && fx.sla === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V682-5 THE BUG: earliest createdAt carried from older duplicate, SLA dues on duplicate clock, breached, other carries intact', r.keep.createdAt === r.dupCreated && r.keepDueResolve === r.expDueResolve && r.keepDueFirst === r.expDueFirst && r.keepSla === 'breached' && r.keep.status === 'open' && r.keep.desc === 'ZZشرح تکراری682' && r.keep.firstResponseAt === r.dupFirst && r.keep.priority === 'urgent' && r.urgentIds.split(',').indexOf(r.keep.id) >= 0 && r.keep.origin === 'ablagh' && r.keep.ablaghId === 'ZZ-ABID682' && r.keep.ablaghRef === 'ZZ-AB682' && r.keep.accessKey === 'a01' && r.keep.solution === 'ZZراه‌حل682' && r.keep.assigneeId === r.keepAssignee && r.keep.serverId === 'ZZ-SRV-KEEP682' && r.keep.cc === 'ZZ-CC-KEEP682,ZZ-CC-DUP682' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری682') >= 0, JSON.stringify(r.keep) + ' sla=' + r.keepSla + ' dueR=' + r.keepDueResolve + ' expR=' + r.expDueResolve);
  check('V682-6 duplicates merged away and closed, messages+history carried, duplicate createdAt/priority/ablagh original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری682') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.createdAt === r.dupCreated && r.other.firstResponseAt === r.dupFirst && r.other.priority === 'urgent' && r.other.origin === 'ablagh' && r.other.ablaghId === 'ZZ-ABID682', JSON.stringify(r));
  check('V682-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V682-8 THE BUG: survivor createdAt carried; survivor2 own earlier createdAt untouched vs duplicate2 newer, duplicates closed with createdAt original, unrelated createdAt untouched', r.keep.createdAt === r.dupCreated && r.keep2.createdAt === r.keep2Created && r.other.createdAt === r.dupCreated && r.other2.createdAt === r.dup2Created && r.unrel.createdAt === r.unrelCreated && r.unrel.status === 'open' && r.keep.desc === 'ZZشرح تکراری682' && r.keep2.desc === 'ZZشرح خود682ب' && r.other2.desc === 'ZZشرح دیگر682ب' && r.unrel.desc === 'ZZشرح نامرتبط682' && r.keep.firstResponseAt === r.dupFirst && r.keep2.firstResponseAt === r.keep2First && r.keep2Sla === 'breached' && r.keep2.priority === 'urgent' && r.keep.ablaghId === 'ZZ-ABID682' && r.keep2.ablaghId === 'ZZ-ABID682B' && r.other2.ablaghId === 'ZZ-ABID682C' && r.other2.firstResponseAt === r.dup2First && r.other2.priority === 'low' && r.unrel.firstResponseAt === '' && r.unrel.priority === 'medium' && r.unrel.mergedInto === '' && r.unrel.cc === 'ZZ-CC-UNREL682' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V682-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
