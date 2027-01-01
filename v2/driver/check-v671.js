// check-v671.js — v6.71 driver (marker v6.71-MERGE-ABLAGH-CARRY):
// mergeTickets carries messages+history+routingLog+ccIds+assetRef+serverId+
// categoryId/topicId+assigneeId+requesterId+slaResolveDue+accessKey+followUpOf+
// solution from the merged duplicate but dropped its ablagh identity
// (origin/ablaghRef/ablaghDate/ablaghAction), so an ablagh duplicate merged
// into a plain survivor lost the ablagh confirm/cut box (canAblaghTicket
// requires origin==='ablagh') and the server refused confirm/cut.
// Fix: if keep.origin empty and other.origin==='ablagh', carry origin and
// fill empty ablaghRef/ablaghDate/ablaghAction; survivor own ablagh identity
// and the duplicate original untouched.
// Pre-fix: V671-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.70 pre, 6.71 post).
// Usage: EXPECTED_VER=6.71 bash v2/driver/run-one.sh v671 check-v671.js profile-v671
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v671');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.70';
const LOG = OUT + '/v671-console.log';
const JSON_OUT = OUT + '/v671-results.json';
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
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V671') !== 0; });
  var rosterIds = (admin.roster || []).map(function(r){ return r.id; }).filter(Boolean);
  var keepAssignee = rosterIds[0] || 'ZZ-ASSIGNEE671';
  var keep = normalizeTicket({ id: 'T-V671-KEEP', code: 'T-671-KEEP', title: 'ZZتیکت باقی671', status: 'open', origin: '', accessKey: '', solution: 'ZZراه‌حل671', assigneeId: keepAssignee, categoryId: 'ZZ-CAT-KEEP671', serverId: 'ZZ-SRV-KEEP671', messages: [{ id: 'M671K', author: 'ZZ', kind: 'public', text: 'پیام اصلی671', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP671'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی671', assigneeId: keepAssignee }] });
  var other = normalizeTicket({ id: 'T-V671-DUP', code: 'T-671-DUP', title: 'ZZتیکت ابلاغ671', status: 'open', origin: 'ablagh', ablaghRef: 'ZZ-AB671', ablaghDate: '2027-01-01', ablaghAction: 'grant', accessKey: 'a01', messages: [{ id: 'M671D', author: 'ZZ', kind: 'public', text: 'پیام تکراری671', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP671'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری671', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V671-KEEP2', code: 'T-671-KEEP2', title: 'ZZتیکت باقی671ب', status: 'open', origin: 'ablagh', ablaghRef: 'ZZ-AB671B', ablaghDate: '2026-12-31', ablaghAction: 'revoke', accessKey: 'a01', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V671-DUP2', code: 'T-671-DUP2', title: 'ZZتیکت ابلاغ671ب', status: 'open', origin: 'ablagh', ablaghRef: 'ZZ-AB671C', ablaghDate: '2026-12-30', ablaghAction: 'block', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V671-UNREL', code: 'T-671-UNREL', title: 'ZZتیکت نامرتبط671', status: 'open', origin: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL671'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepBox = ablaghTicketBoxHtml(keep);
  mergeTickets(keep2, other2);
  var out = {
    keepAssignee: keepAssignee, keepCanAblagh: canAblaghTicket(keep), keepBoxHasRef: keepBox.indexOf('ZZ-AB671') >= 0, keepBoxHasGrant: keepBox.indexOf('اضافه شود') >= 0,
    keep: { id: keep.id, code: keep.code, status: keep.status, mergedInto: keep.mergedInto || '', origin: keep.origin || '', ablaghRef: keep.ablaghRef || '', ablaghDate: keep.ablaghDate || '', ablaghAction: keep.ablaghAction || '', accessKey: keep.accessKey || '', solution: keep.solution || '', assigneeId: keep.assigneeId || '', categoryId: keep.categoryId || '', serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { id: other.id, code: other.code, status: other.status, mergedInto: other.mergedInto || '', origin: other.origin || '', ablaghRef: other.ablaghRef || '', ablaghAction: other.ablaghAction || '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { status: keep2.status, origin: keep2.origin || '', ablaghRef: keep2.ablaghRef || '', ablaghDate: keep2.ablaghDate || '', ablaghAction: keep2.ablaghAction || '' },
    other2: { status: other2.status, mergedInto: other2.mergedInto || '', origin: other2.origin || '', ablaghRef: other2.ablaghRef || '', ablaghAction: other2.ablaghAction || '' },
    unrel: { status: unrel.status, mergedInto: unrel.mergedInto || '', origin: unrel.origin || '', ablaghRef: unrel.ablaghRef || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V671-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.71-MERGE-ABLAGH-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V671-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V671-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V671-0c marker v6.71-MERGE-ABLAGH-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V671-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V671-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V671-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, acc: typeof canAblaghTicket, vis: typeof notifVisible }); })()`);
  check('V671-4 mergeTickets + canAblaghTicket + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.acc === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V671-5 THE BUG: ablagh identity carried to plain survivor, box renders with ref+grant, access/solution/assignee/category/server/cc/routing intact', r.keep.origin === 'ablagh' && r.keep.ablaghRef === 'ZZ-AB671' && r.keep.ablaghDate === '2027-01-01' && r.keep.ablaghAction === 'grant' && r.keepCanAblagh === true && r.keepBoxHasRef && r.keepBoxHasGrant && r.keep.accessKey === 'a01' && r.keep.solution === 'ZZراه‌حل671' && r.keep.assigneeId === r.keepAssignee && r.keep.categoryId === 'ZZ-CAT-KEEP671' && r.keep.serverId === 'ZZ-SRV-KEEP671' && r.keep.cc === 'ZZ-CC-KEEP671,ZZ-CC-DUP671' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری671') >= 0, JSON.stringify(r.keep));
  check('V671-6 duplicates merged away and closed, messages+history carried, duplicate ablagh identity original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری671') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.origin === 'ablagh' && r.other.ablaghRef === 'ZZ-AB671' && r.other.ablaghAction === 'grant', JSON.stringify(r));
  check('V671-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V671-8 THE BUG: survivor own ablagh identity untouched; duplicate2 ablagh identity untouched; unrelated untouched', r.keep.origin === 'ablagh' && r.keep2.origin === 'ablagh' && r.keep2.ablaghRef === 'ZZ-AB671B' && r.keep2.ablaghDate === '2026-12-31' && r.keep2.ablaghAction === 'revoke' && r.other2.ablaghRef === 'ZZ-AB671C' && r.other2.ablaghAction === 'block' && r.unrel.origin === '' && r.unrel.ablaghRef === '' && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.cc === 'ZZ-CC-UNREL671' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V671-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
