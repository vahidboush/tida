// check-v661.js — v6.61 driver (marker v6.61-MERGE-CATEGORY-CARRY):
// mergeTickets carries messages+history+routingLog+ccIds+assetRef+serverId
// from the merged duplicate but dropped its categoryId/topicId, so when the
// survivor had no category the merged ticket lost its category/topic
// (detail نوع/دسته/موضوع line, ticket list category column, category filter).
// Fix: if keep.categoryId empty and other.categoryId set, carry categoryId
// and topicId (topic only valid within its category); keep's own
// category+topic and the duplicate original untouched.
// Pre-fix: V661-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.60 pre, 6.61 post).
// Usage: EXPECTED_VER=6.61 bash v2/driver/run-one.sh v661 check-v661.js profile-v661
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v661');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.60';
const LOG = OUT + '/v661-console.log';
const JSON_OUT = OUT + '/v661-results.json';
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
// Local-only scenario: survivor without category + duplicate with
// categoryId/topicId, a second pair where the survivor already has its
// own category+topic, and an unrelated ticket; run real mergeTickets.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V661') !== 0; });
  ticketCats = ticketCats.filter(function(c){ return (c.id || '').indexOf('ZZ-CAT') !== 0; });
  ticketCats.unshift(
    { id: 'ZZ-CAT661', name: 'ZZدسته661', topics: [{ id: 'ZZ-TOPIC661', name: 'ZZموضوع661' }] },
    { id: 'ZZ-CAT-OWN661', name: 'ZZدسته خود661', topics: [{ id: 'ZZ-TOPIC-OWN661', name: 'ZZموضوع خود661' }] },
    { id: 'ZZ-CAT-OTHER661', name: 'ZZدسته دیگر661', topics: [{ id: 'ZZ-TOPIC-OTHER661', name: 'ZZموضوع دیگر661' }] }
  );
  var keep = normalizeTicket({ id: 'T-V661-KEEP', code: 'T-661-KEEP', title: 'ZZتیکت اصلی661', status: 'open', categoryId: '', topicId: '', serverId: 'ZZ-SRV-KEEP661', messages: [{ id: 'M661K', author: 'ZZ', kind: 'public', text: 'پیام اصلی661', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP661'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی661', assigneeId: '' }] });
  var other = normalizeTicket({ id: 'T-V661-DUP', code: 'T-661-DUP', title: 'ZZتیکت تکراری661', status: 'open', categoryId: 'ZZ-CAT661', topicId: 'ZZ-TOPIC661', serverId: '', messages: [{ id: 'M661D', author: 'ZZ', kind: 'public', text: 'پیام تکراری661', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP661'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری661', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V661-KEEP2', code: 'T-661-KEEP2', title: 'ZZتیکت اصلی661ب', status: 'open', categoryId: 'ZZ-CAT-OWN661', topicId: 'ZZ-TOPIC-OWN661', messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V661-DUP2', code: 'T-661-DUP2', title: 'ZZتیکت تکراری661ب', status: 'open', categoryId: 'ZZ-CAT-OTHER661', topicId: 'ZZ-TOPIC-OTHER661', messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V661-UNREL', code: 'T-661-UNREL', title: 'ZZتیکت نامرتبط661', status: 'open', categoryId: '', topicId: '', messages: [], history: [], ccIds: ['ZZ-CC-UNREL661'], routingLog: [] });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepCatName = (ticketCatById(keep.categoryId) || {}).name || '—';
  var keepTopicName = (ticketTopicById(keep.categoryId, keep.topicId) || {}).name || '—';
  mergeTickets(keep2, other2);
  var out = {
    keep: { id: keep.id, code: keep.code, status: keep.status, mergedInto: keep.mergedInto || '', categoryId: keep.categoryId || '', topicId: keep.topicId || '', catName: keepCatName, topicName: keepTopicName, serverId: keep.serverId || '', msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { id: other.id, code: other.code, status: other.status, mergedInto: other.mergedInto || '', categoryId: other.categoryId || '', topicId: other.topicId || '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { status: keep2.status, categoryId: keep2.categoryId || '', topicId: keep2.topicId || '' },
    other2: { status: other2.status, mergedInto: other2.mergedInto || '', categoryId: other2.categoryId || '', topicId: other2.topicId || '' },
    unrel: { status: unrel.status, mergedInto: unrel.mergedInto || '', categoryId: unrel.categoryId || '', topicId: unrel.topicId || '', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V661-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.61-MERGE-CATEGORY-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V661-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V661-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V661-0c marker v6.61-MERGE-CATEGORY-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V661-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V661-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V661-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, vis: typeof notifVisible }); })()`);
  check('V661-4 mergeTickets + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V661-5 THE BUG: duplicate categoryId+topicId carried to category-less survivor (ids + category/topic names for detail/list), server/cc/routing intact', r.keep.categoryId === 'ZZ-CAT661' && r.keep.topicId === 'ZZ-TOPIC661' && r.keep.catName === 'ZZدسته661' && r.keep.topicName === 'ZZموضوع661' && r.keep.serverId === 'ZZ-SRV-KEEP661' && r.keep.cc === 'ZZ-CC-KEEP661,ZZ-CC-DUP661' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری661') >= 0, JSON.stringify(r.keep));
  check('V661-6 duplicates merged away and closed, messages+history carried, duplicate categoryId/topicId original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری661') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.categoryId === 'ZZ-CAT661' && r.other.topicId === 'ZZ-TOPIC661', JSON.stringify(r));
  check('V661-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V661-8 THE BUG: survivor own category+topic untouched; duplicate2 category+topic untouched; unrelated untouched', r.keep.categoryId === 'ZZ-CAT661' && r.keep.topicId === 'ZZ-TOPIC661' && r.keep2.categoryId === 'ZZ-CAT-OWN661' && r.keep2.topicId === 'ZZ-TOPIC-OWN661' && r.other2.categoryId === 'ZZ-CAT-OTHER661' && r.other2.topicId === 'ZZ-TOPIC-OTHER661' && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.categoryId === '' && r.unrel.topicId === '' && r.unrel.cc === 'ZZ-CC-UNREL661' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V661-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
