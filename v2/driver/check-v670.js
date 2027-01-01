// check-v670.js — v6.70 driver (marker v6.70-MERGE-SOLUTION-CARRY):
// mergeTickets carries messages+history+routingLog+ccIds+assetRef+serverId+
// categoryId/topicId+assigneeId+requesterId+slaResolveDue+accessKey+followUpOf
// from the merged duplicate but dropped its solution, so when the survivor
// had no solution the merged ticket lost the detail راه‌حل line once the
// duplicate closed as merged.
// Fix: if keep.solution empty and other.solution set, carry it;
// keep's own solution and the duplicate original untouched.
// Pre-fix: V670-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.69 pre, 6.70 post).
// Usage: EXPECTED_VER=6.70 bash v2/driver/run-one.sh v670 check-v670.js profile-v670
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v670');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.69';
const LOG = OUT + '/v670-console.log';
const JSON_OUT = OUT + '/v670-results.json';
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
// Local-only scenario: survivor without follow-up link + duplicate that is
// a follow-up of an original ticket, a second pair where the survivor
// already has its own follow-up link, and an unrelated ticket; run real
// mergeTickets.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V670') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE670';
  var orig = normalizeTicket({ id: 'T-V670-ORIG', code: 'T-670-ORIG', title: 'ZZتیکت اصلی670', status: 'closed', messages: [], history: [], ccIds: [], routingLog: [] });
  var orig2 = normalizeTicket({ id: 'T-V670-ORIG2', code: 'T-670-ORIG2', title: 'ZZتیکت اصلی670ب', status: 'closed', messages: [], history: [], ccIds: [], routingLog: [] });
  var keep = normalizeTicket({ id: 'T-V670-KEEP', code: 'T-670-KEEP', title: 'ZZتیکت باقی670', status: 'open', followUpOf: '', solution: '', accessKey: 'a01', assigneeId: keepAssignee, categoryId: 'ZZ-CAT-KEEP670', serverId: 'ZZ-SRV-KEEP670', messages: [{ id: 'M670K', author: 'ZZ', kind: 'public', text: 'پیام اصلی670', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP670'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی670', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V670-DUP', code: 'T-670-DUP', title: 'ZZتیکت تکراری670', status: 'open', followUpOf: orig.id, solution: 'ZZراه‌حل670', messages: [{ id: 'M670D', author: 'ZZ', kind: 'public', text: 'پیام تکراری670', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP670'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری670', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V670-KEEP2', code: 'T-670-KEEP2', title: 'ZZتیکت باقی670ب', status: 'open', followUpOf: orig2.id, solution: 'ZZراه‌حل670ب', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V670-DUP2', code: 'T-670-DUP2', title: 'ZZتیکت تکراری670ب', status: 'open', followUpOf: orig.id, solution: 'ZZراه‌حل670ج', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V670-UNREL', code: 'T-670-UNREL', title: 'ZZتیکت نامرتبط670', status: 'open', followUpOf: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL670'], routingLog: [] });
  tickets.unshift(orig, orig2, keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepFollowCode = (tickets.find(function(x){ return x.id === keep.followUpOf; }) || {}).code || '';
  mergeTickets(keep2, other2);
  var out = {
    origId: orig.id, orig2Id: orig2.id, keepAssignee: keepAssignee, keepFollowCode: keepFollowCode,
    keep: { id: keep.id, code: keep.code, status: keep.status, mergedInto: keep.mergedInto || '', followUpOf: keep.followUpOf || '', solution: keep.solution || '', accessKey: keep.accessKey || '', assigneeId: keep.assigneeId || '', categoryId: keep.categoryId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { id: other.id, code: other.code, status: other.status, mergedInto: other.mergedInto || '', followUpOf: other.followUpOf || '', solution: other.solution || '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { status: keep2.status, followUpOf: keep2.followUpOf || '', solution: keep2.solution || '' },
    other2: { status: other2.status, mergedInto: other2.mergedInto || '', followUpOf: other2.followUpOf || '', solution: other2.solution || '' },
    unrel: { status: unrel.status, mergedInto: unrel.mergedInto || '', followUpOf: unrel.followUpOf || '', solution: unrel.solution || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V670-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.70-MERGE-SOLUTION-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V670-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V670-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V670-0c marker v6.70-MERGE-SOLUTION-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V670-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V670-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V670-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, acc: typeof accessTitle, vis: typeof notifVisible }); })()`);
  check('V670-4 mergeTickets + accessTitle + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.acc === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V670-5 THE BUG: duplicate solution carried to solution-less survivor, followUp/access/assignee/category/server/cc/routing intact', r.keep.solution === 'ZZراه‌حل670' && r.keep.followUpOf === r.origId && r.keepFollowCode === 'T-670-ORIG' && r.keep.accessKey === 'a01' && r.keep.assigneeId === r.keepAssignee && r.keep.categoryId === 'ZZ-CAT-KEEP670' && r.keep.serverId === 'ZZ-SRV-KEEP670' && r.keep.cc === 'ZZ-CC-KEEP670,ZZ-CC-DUP670' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری670') >= 0, JSON.stringify(r.keep));
  check('V670-6 duplicates merged away and closed, messages+history carried, duplicate solution/followUpOf original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری670') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.followUpOf === r.origId && r.other.solution === 'ZZراه‌حل670', JSON.stringify(r));
  check('V670-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V670-8 THE BUG: survivor own solution untouched; duplicate2 solution untouched; unrelated untouched', r.keep.solution === 'ZZراه‌حل670' && r.keep2.solution === 'ZZراه‌حل670ب' && r.other2.solution === 'ZZراه‌حل670ج' && r.unrel.solution === '' && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.followUpOf === '' && r.unrel.cc === 'ZZ-CC-UNREL670' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V670-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
