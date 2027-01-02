// check-v683.js — v6.83 driver (marker v6.83-MERGE-HISTORY-ORDER):
// ticketHist unshifts (ticket history is newest-first and the detail
// renders array order) but mergeTickets concatenated keep.history then
// other.history raw and slice(0,100): duplicate entries NEWER than the
// survivor's rendered below older survivor entries, and a survivor with
// >=100 entries dropped ALL duplicate history at the cap. Fix: sort the
// merged history by ts desc before slice(0,100); duplicate original
// untouched, own entries unprefixed, carried entries keep '[از code] '.
// Pre-fix: V683-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.82 pre, 6.83 post).
// Usage: EXPECTED_VER=6.83 bash v2/driver/run-one.sh v683 check-v683.js profile-v683
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v683');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.82';
const LOG = OUT + '/v683-console.log';
const JSON_OUT = OUT + '/v683-results.json';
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
// Local-only scenario: keep history newest-first [K10 10h, K30 30h],
// duplicate history [D5 5h, D20 20h] -> merged must interleave by ts.
// keep2 has 100 history entries (100h..199h ago), duplicate2 has a 1h-old
// entry that must survive the 100 cap. Unrelated ticket untouched.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V683') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE683';
  var H = function(h, text){ return { ts: new Date(Date.now() - h*3600000).toISOString(), actor: 'ZZ', text: text }; };
  var keepCreated = new Date(Date.now() - 2*3600000).toISOString();
  var dupCreated = new Date(Date.now() - 30*3600000).toISOString();
  var keep = normalizeTicket({ id: 'T-V683-KEEP', code: 'T-683-KEEP', title: 'ZZتیکت باقی683', desc: '', status: 'open', type: 'incident', priority: 'medium', createdAt: keepCreated, firstResponseAt: '', slaPausedMs: 0, origin: '', accessKey: '', solution: 'ZZراه‌حل683', assigneeId: keepAssignee, categoryId: '', serverId: 'ZZ-SRV-KEEP683', messages: [{ id: 'M683K', author: 'ZZ', kind: 'public', text: 'پیام اصلی683', ts: new Date().toISOString() }], history: [H(10,'ZZ-K10'), H(30,'ZZ-K30')], ccIds: ['ZZ-CC-KEEP683'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی683', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V683-DUP', code: 'T-683-DUP', title: 'ZZتیکت تکراری683', desc: 'ZZشرح تکراری683', status: 'open', type: 'incident', priority: 'urgent', createdAt: dupCreated, firstResponseAt: '', slaPausedMs: 0, categoryId: '', origin: 'ablagh', ablaghId: 'ZZ-ABID683', ablaghRef: 'ZZ-AB683', ablaghDate: '2027-01-01', ablaghAction: 'grant', accessKey: 'a01', messages: [{ id: 'M683D', author: 'ZZ', kind: 'public', text: 'پیام تکراری683', ts: new Date().toISOString() }], history: [H(5,'ZZ-D5'), H(20,'ZZ-D20')], ccIds: ['ZZ-CC-DUP683'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری683', assigneeId: '' }] });
  var hist2 = []; for (var i = 0; i < 100; i++) hist2.push(H(100 + i, 'ZZ-K2-' + (100 + i)));
  var keep2 = normalizeTicket({ id: 'T-V683-KEEP2', code: 'T-683-KEEP2', title: 'ZZتیکت باقی683ب', desc: 'ZZشرح خود683ب', status: 'open', type: 'incident', priority: 'urgent', createdAt: new Date(Date.now() - 40*3600000).toISOString(), firstResponseAt: '', slaPausedMs: 0, origin: '', messages: [], history: hist2, ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V683-DUP2', code: 'T-683-DUP2', title: 'ZZتیکت تکراری683ب', desc: 'ZZشرح دیگر683ب', status: 'open', type: 'incident', priority: 'low', createdAt: new Date(Date.now() - 10*3600000).toISOString(), firstResponseAt: '', slaPausedMs: 0, origin: '', messages: [], history: [H(1,'ZZ-D2NEW'), H(300,'ZZ-D2OLD')], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V683-UNREL', code: 'T-683-UNREL', title: 'ZZتیکت نامرتبط683', desc: 'ZZشرح نامرتبط683', status: 'open', type: 'incident', priority: 'medium', createdAt: new Date(Date.now() - 5*3600000).toISOString(), firstResponseAt: '', slaPausedMs: 0, origin: '', messages: [], history: [H(3,'ZZ-U3')], ccIds: ['ZZ-CC-UNREL683'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var urgentIds = urgentItems().filter(function(x){ return x.kind === 'ticket'; }).map(function(x){ return x.id; });
  mergeTickets(keep2, other2);
  var texts = function(t){ return (t.history || []).map(function(h){ return h.text; }); };
  var out = {
    keepAssignee: keepAssignee, keepCreated: keepCreated, dupCreated: dupCreated, urgentIds: urgentIds.join(','),
    keep: { createdAt: keep.createdAt || '', desc: keep.desc || '', id: keep.id, code: keep.code, status: keep.status, priority: keep.priority || '', origin: keep.origin || '', ablaghId: keep.ablaghId || '', accessKey: keep.accessKey || '', solution: keep.solution || '', assigneeId: keep.assigneeId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: texts(keep).join(' | '), histTs: (keep.history || []).map(function(h){ return h.ts; }).join(','), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { createdAt: other.createdAt || '', id: other.id, code: other.code, status: other.status, priority: other.priority || '', mergedInto: other.mergedInto || '', hist: texts(other).join(' | ') },
    keep2: { status: keep2.status, histCount: (keep2.history || []).length, histHead: texts(keep2).slice(0, 4).join(' | '), hasD2New: texts(keep2).some(function(x){ return x.indexOf('ZZ-D2NEW') >= 0; }), hasD2Old: texts(keep2).some(function(x){ return x.indexOf('ZZ-D2OLD') >= 0; }), hasOldest: texts(keep2).some(function(x){ return x === 'ZZ-K2-199'; }), desc: keep2.desc || '' },
    other2: { status: other2.status, mergedInto: other2.mergedInto || '', hist: texts(other2).join(' | ') },
    unrel: { status: unrel.status, mergedInto: unrel.mergedInto || '', hist: texts(unrel).join(' | '), cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V683-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.83-MERGE-HISTORY-ORDER';
  const cnt = m => tpl.split(m).length - 1;
  check('V683-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V683-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V683-0c marker v6.83-MERGE-HISTORY-ORDER once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V683-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V683-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V683-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, due: typeof ticketDue, sla: typeof ticketSlaState, vis: typeof notifVisible }); })()`);
  check('V683-4 mergeTickets + ticketDue + ticketSlaState + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.due === 'function' && fx.sla === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  const histOrder = r.keep.hist.split(' | ');
  check('V683-5 THE BUG: merged history interleaved newest-first by ts (merge entry, D5, K10, D20, K30), other carries intact', histOrder.length === 5 && histOrder[0].indexOf('در این تیکت ادغام شد') >= 0 && histOrder[1] === '[از ' + r.other.code + '] ZZ-D5' && histOrder[2] === 'ZZ-K10' && histOrder[3] === '[از ' + r.other.code + '] ZZ-D20' && histOrder[4] === 'ZZ-K30' && r.keep.createdAt === r.dupCreated && r.keep.status === 'open' && r.keep.desc === 'ZZشرح تکراری683' && r.keep.priority === 'urgent' && r.urgentIds.split(',').indexOf(r.keep.id) >= 0 && r.keep.origin === 'ablagh' && r.keep.ablaghId === 'ZZ-ABID683' && r.keep.accessKey === 'a01' && r.keep.solution === 'ZZراه‌حل683' && r.keep.assigneeId === r.keepAssignee && r.keep.serverId === 'ZZ-SRV-KEEP683' && r.keep.cc === 'ZZ-CC-KEEP683,ZZ-CC-DUP683' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری683') >= 0, r.keep.hist);
  check('V683-6 duplicates merged away and closed, messages carried, duplicate history original unprefixed and unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.other2.mergedInto !== '' && r.other2.status === 'closed' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری683') >= 0 && r.other.hist.endsWith('ZZ-D5 | ZZ-D20') && r.other.hist.indexOf('[از') < 0 && r.other2.hist.endsWith('ZZ-D2NEW | ZZ-D2OLD') && r.other2.hist.indexOf('[از') < 0 && r.other.createdAt === r.dupCreated && r.other.priority === 'urgent', JSON.stringify(r.other) + ' ' + JSON.stringify(r.other2));
  check('V683-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V683-8 THE BUG: duplicate newest history survives 100 cap on full survivor (sorted before slice), oldest dropped, unrelated untouched', r.keep2.hasD2New === true && r.keep2.hasD2Old === false && r.keep2.hasOldest === false && r.keep2.histCount === 100 && r.keep2.histHead.indexOf('در این تیکت ادغام شد') >= 0 && r.keep2.histHead.indexOf('در این تیکت ادغام شد') < r.keep2.histHead.indexOf('ZZ-D2NEW') && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.hist === 'ZZ-U3' && r.unrel.cc === 'ZZ-CC-UNREL683', JSON.stringify(r.keep2) + ' ' + JSON.stringify(r.unrel));
  check('V683-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
