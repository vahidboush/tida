// check-v680.js — v6.80 driver (marker v6.80-MERGE-ABLAGH-ID-CARRY):
// mergeTickets carries ablagh identity origin/ref/date/action (v6.71) from
// the merged duplicate but dropped its ablaghId, the server-side link to the
// ablagh record (ablagh.go matches tickets by ablaghId+assigneeId for expert
// ablagh visibility), so a plain survivor merged with an ablagh duplicate
// showed the ablagh box but was no longer matched to its ablagh record.
// Fix: if keep.ablaghId is empty and other.ablaghId is set it is carried;
// survivor own ablaghId and duplicate original untouched.
// Pre-fix: V680-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.79 pre, 6.80 post).
// Usage: EXPECTED_VER=6.80 bash v2/driver/run-one.sh v680 check-v680.js profile-v680
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v680');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.79';
const LOG = OUT + '/v680-console.log';
const JSON_OUT = OUT + '/v680-results.json';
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
// Local-only scenario: survivor created 10h ago, no first response (first due
// 4h default passed, resolve 24h not), duplicate answered 9h ago (on time);
// survivor2 own early response vs duplicate2 late response; unrelated ticket.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V680') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE680'; var created = new Date(Date.now() - 30*3600000).toISOString(); var firstEarly = new Date(Date.now() - 29*3600000).toISOString(); var firstLate = new Date(Date.now() - 1*3600000).toISOString(); var pendRecent = firstLate; var pendOld = new Date(Date.now() - 20*3600000).toISOString(); var pendOwn = new Date(Date.now() - 25*3600000).toISOString(); var pendMid = new Date(Date.now() - 5*3600000).toISOString(); var pendUnrel = new Date(Date.now() - 7*3600000).toISOString();
  var keep = normalizeTicket({ id: 'T-V680-KEEP', code: 'T-680-KEEP', title: 'ZZتیکت باقی680', desc: '', status: 'pending', pendingSince: pendRecent, type: 'incident', priority: 'medium', createdAt: created, firstResponseAt: firstEarly, slaPausedMs: 0, origin: '', accessKey: '', solution: 'ZZراه‌حل680', assigneeId: keepAssignee, categoryId: '', serverId: 'ZZ-SRV-KEEP680', messages: [{ id: 'M680K', author: 'ZZ', kind: 'public', text: 'پیام اصلی680', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP680'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی680', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V680-DUP', code: 'T-680-DUP', title: 'ZZتیکت فوری680', desc: 'ZZشرح تکراری680', status: 'pending', pendingSince: pendOld, type: 'incident', priority: 'urgent', createdAt: created, firstResponseAt: firstEarly, slaPausedMs: 0, categoryId: 'ZZ-CAT-DUP680', origin: 'ablagh', ablaghId: 'ZZ-ABID680', ablaghRef: 'ZZ-AB680', ablaghDate: '2027-01-01', ablaghAction: 'grant', accessKey: 'a01', messages: [{ id: 'M680D', author: 'ZZ', kind: 'public', text: 'پیام تکراری680', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP680'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری680', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V680-KEEP2', code: 'T-680-KEEP2', title: 'ZZتیکت باقی680ب', desc: 'ZZشرح خود680ب', status: 'pending', pendingSince: pendOwn, type: 'incident', priority: 'urgent', createdAt: created, firstResponseAt: firstEarly, slaPausedMs: 0, origin: 'ablagh', ablaghId: 'ZZ-ABID680B', ablaghRef: 'ZZ-AB680B', ablaghDate: '2026-12-31', ablaghAction: 'revoke', accessKey: 'a01', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V680-DUP2', code: 'T-680-DUP2', title: 'ZZتیکت کم680ب', desc: 'ZZشرح دیگر680ب', status: 'pending', pendingSince: pendMid, type: 'incident', priority: 'low', createdAt: created, firstResponseAt: firstLate, slaPausedMs: 0, origin: 'ablagh', ablaghId: 'ZZ-ABID680C', ablaghRef: 'ZZ-AB680C', ablaghDate: '2026-12-30', ablaghAction: 'block', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V680-UNREL', code: 'T-680-UNREL', title: 'ZZتیکت نامرتبط680', desc: 'ZZشرح نامرتبط680', status: 'pending', pendingSince: pendUnrel, type: 'incident', priority: 'medium', createdAt: created, firstResponseAt: '', slaPausedMs: 0, origin: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL680'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepBox = ablaghTicketBoxHtml(keep); var urgentIds = urgentItems().filter(function(x){ return x.kind === 'ticket'; }).map(function(x){ return x.id; });
  mergeTickets(keep2, other2);
  var out = {
    keepAssignee: keepAssignee, created: created, firstEarly: firstEarly, firstLate: firstLate, pendRecent: pendRecent, pendOld: pendOld, pendOwn: pendOwn, pendMid: pendMid, pendUnrel: pendUnrel, keepSla: ticketSlaState(keep), keep2Sla: ticketSlaState(keep2), keepCanAblagh: canAblaghTicket(keep), urgentIds: urgentIds.join(','), keepPrioFa: TICKET_PRIO_FA[keep.priority] || '', keepBoxHasRef: keepBox.indexOf('ZZ-AB680') >= 0, keepBoxHasGrant: keepBox.indexOf('اضافه شود') >= 0,
    keep: { pend: keep.pendingSince || '', paused: keep.slaPausedMs || 0, desc: keep.desc || '', id: keep.id, code: keep.code, status: keep.status, type: keep.type || '', priority: keep.priority || '', firstResponseAt: keep.firstResponseAt || '', mergedInto: keep.mergedInto || '', origin: keep.origin || '', ablaghId: keep.ablaghId || '', ablaghRef: keep.ablaghRef || '', ablaghDate: keep.ablaghDate || '', ablaghAction: keep.ablaghAction || '', accessKey: keep.accessKey || '', solution: keep.solution || '', assigneeId: keep.assigneeId || '', categoryId: keep.categoryId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { pend: other.pendingSince || '', paused: other.slaPausedMs || 0, desc: other.desc || '', id: other.id, code: other.code, status: other.status, type: other.type || '', priority: other.priority || '', firstResponseAt: other.firstResponseAt || '', mergedInto: other.mergedInto || '', origin: other.origin || '', ablaghId: other.ablaghId || '', ablaghRef: other.ablaghRef || '', ablaghAction: other.ablaghAction || '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { pend: keep2.pendingSince || '', paused: keep2.slaPausedMs || 0, desc: keep2.desc || '', status: keep2.status, firstResponseAt: keep2.firstResponseAt || '', priority: keep2.priority || '', origin: keep2.origin || '', ablaghId: keep2.ablaghId || '', ablaghRef: keep2.ablaghRef || '', ablaghDate: keep2.ablaghDate || '', ablaghAction: keep2.ablaghAction || '' },
    other2: { pend: other2.pendingSince || '', paused: other2.slaPausedMs || 0, desc: other2.desc || '', status: other2.status, firstResponseAt: other2.firstResponseAt || '', priority: other2.priority || '', mergedInto: other2.mergedInto || '', origin: other2.origin || '', ablaghId: other2.ablaghId || '', ablaghRef: other2.ablaghRef || '', ablaghAction: other2.ablaghAction || '' },
    unrel: { pend: unrel.pendingSince || '', paused: unrel.slaPausedMs || 0, desc: unrel.desc || '', status: unrel.status, firstResponseAt: unrel.firstResponseAt || '', priority: unrel.priority || '', mergedInto: unrel.mergedInto || '', origin: unrel.origin || '', ablaghId: unrel.ablaghId || '', ablaghRef: unrel.ablaghRef || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V680-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.80-MERGE-ABLAGH-ID-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V680-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V680-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V680-0c marker v6.80-MERGE-ABLAGH-ID-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V680-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V680-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V680-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, acc: typeof canAblaghTicket, urg: typeof urgentItems, vis: typeof notifVisible }); })()`);
  check('V680-4 mergeTickets + canAblaghTicket + urgentItems + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.acc === 'function' && fx.urg === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V680-5 THE BUG: earliest pendingSince carried from duplicate, desc/firstResponseAt/SLA intact', r.keep.pend === r.pendOld && r.keep.status === 'pending' && r.keep.desc === 'ZZشرح تکراری680' && r.keep.firstResponseAt === r.firstEarly && r.keepSla === 'ok' && r.keep.priority === 'urgent' && r.keepPrioFa === 'فوری' && r.urgentIds.split(',').indexOf(r.keep.id) >= 0 && r.keep.origin === 'ablagh' && r.keep.ablaghId === 'ZZ-ABID680' && r.keep.ablaghRef === 'ZZ-AB680' && r.keepCanAblagh === true && r.keepBoxHasRef && r.keepBoxHasGrant && r.keep.accessKey === 'a01' && r.keep.solution === 'ZZراه‌حل680' && r.keep.assigneeId === r.keepAssignee && r.keep.categoryId === 'ZZ-CAT-DUP680' && r.keep.serverId === 'ZZ-SRV-KEEP680' && r.keep.cc === 'ZZ-CC-KEEP680,ZZ-CC-DUP680' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری680') >= 0, JSON.stringify(r.keep) + ' sla=' + r.keepSla);
  check('V680-6 duplicates merged away and closed, messages+history carried, duplicate firstResponseAt/priority/ablagh original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'pending' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری680') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.firstResponseAt === r.firstEarly && r.other.priority === 'urgent' && r.other.origin === 'ablagh' && r.other.ablaghRef === 'ZZ-AB680' && r.other.ablaghAction === 'grant', JSON.stringify(r));
  check('V680-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V680-8 THE BUG: survivor pendingSince carried; survivor2 own earlier pendingSince untouched vs duplicate2 later, duplicates closed with pendingSince folded, unrelated pendingSince untouched', r.keep.pend === r.pendOld && r.keep2.pend === r.pendOwn && r.other.pend === '' && r.other2.pend === '' && r.unrel.pend === r.pendUnrel && r.unrel.status === 'pending' && r.keep.desc === 'ZZشرح تکراری680' && r.keep2.desc === 'ZZشرح خود680ب' && r.other2.desc === 'ZZشرح دیگر680ب' && r.unrel.desc === 'ZZشرح نامرتبط680' && r.keep.firstResponseAt === r.firstEarly && r.keep2.firstResponseAt === r.firstEarly && r.keep2Sla === 'ok' && r.keep2.priority === 'urgent' && r.keep2.ablaghRef === 'ZZ-AB680B' && r.keep.ablaghId === 'ZZ-ABID680' && r.keep2.ablaghId === 'ZZ-ABID680B' && r.other.ablaghId === 'ZZ-ABID680' && r.other2.ablaghId === 'ZZ-ABID680C' && r.unrel.ablaghId === '' && r.other2.firstResponseAt === r.firstLate && r.other2.priority === 'low' && r.other2.ablaghRef === 'ZZ-AB680C' && r.unrel.firstResponseAt === '' && r.unrel.priority === 'medium' &&  r.unrel.mergedInto === '' && r.unrel.cc === 'ZZ-CC-UNREL680' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V680-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
