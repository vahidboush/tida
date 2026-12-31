// check-v659.js — v6.59 driver (marker v6.59-MERGE-SERVER-CARRY):
// mergeTickets carries messages+history+routingLog+ccIds+assetRef
// from the merged duplicate but dropped its serverId, so when the
// survivor had no server the merged ticket lost the server/system
// link (detail سرور line, server related-tickets, export, map R3).
// Fix: if keep.serverId empty and other.serverId set, carry it;
// keep's own serverId and the duplicate original untouched.
// Pre-fix: V659-0c/5/8 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.58 pre, 6.59 post).
// Usage: EXPECTED_VER=6.59 bash v2/driver/run-one.sh v659 check-v659.js profile-v659
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v659');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.58';
const LOG = OUT + '/v659-console.log';
const JSON_OUT = OUT + '/v659-results.json';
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
// Local-only scenario: survivor without server + duplicate with
// serverId, a second pair where the survivor already has its own
// serverId, and an unrelated ticket; run the real mergeTickets.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V659') !== 0; });
  var keep = normalizeTicket({ id: 'T-V659-KEEP', code: 'T-659-KEEP', title: 'ZZتیکت اصلی659', status: 'open', serverId: '', assetRef: { delivId: 'ZZ-DELIV-KEEP659', itemId: 'ZZ-ITEM-KEEP659', label: 'ZZدارایی اصلی659' }, messages: [{ id: 'M659K', author: 'ZZ', kind: 'public', text: 'پیام اصلی659', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-KEEP659'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی اصلی659', assigneeId: '' }] });
  var other = normalizeTicket({ id: 'T-V659-DUP', code: 'T-659-DUP', title: 'ZZتیکت تکراری659', status: 'open', serverId: 'ZZ-SRV659', assetRef: { delivId: 'ZZ-DELIV659', itemId: 'ZZ-ITEM659', label: 'ZZدارایی659 — ZZ-SN659' }, messages: [{ id: 'M659D', author: 'ZZ', kind: 'public', text: 'پیام تکراری659', ts: new Date().toISOString() }], history: [], ccIds: ['ZZ-CC-DUP659'], routingLog: [{ ts: new Date().toISOString(), actor: 'ZZ', how: 'مسیریابی تکراری659', assigneeId: '' }] });
  var keep2 = normalizeTicket({ id: 'T-V659-KEEP2', code: 'T-659-KEEP2', title: 'ZZتیکت اصلی659ب', status: 'open', serverId: 'ZZ-SRV-OWN659', assetRef: { delivId: 'ZZ-DELIV-OWN659', itemId: 'ZZ-ITEM-OWN659', label: 'ZZدارایی خود659' }, messages: [], history: [], ccIds: [], routingLog: [] });
  var other2 = normalizeTicket({ id: 'T-V659-DUP2', code: 'T-659-DUP2', title: 'ZZتیکت تکراری659ب', status: 'open', serverId: 'ZZ-SRV-OTHER659', assetRef: { delivId: 'ZZ-DELIV-OTHER659', itemId: 'ZZ-ITEM-OTHER659', label: 'ZZدارایی دیگر659' }, messages: [], history: [], ccIds: [], routingLog: [] });
  var unrel = normalizeTicket({ id: 'T-V659-UNREL', code: 'T-659-UNREL', title: 'ZZتیکت نامرتبط659', status: 'open', serverId: '', assetRef: null, messages: [], history: [], ccIds: ['ZZ-CC-UNREL659'], routingLog: [] });
  servers = servers.filter(function(x){ return (x.id || '').indexOf('ZZ-SRV') !== 0; });
  servers.unshift({ id: 'ZZ-SRV659', name: 'ZZسرور659' }, { id: 'ZZ-SRV-OWN659', name: 'ZZسرور خود659' }, { id: 'ZZ-SRV-OTHER659', name: 'ZZسرور دیگر659' });
  tickets.unshift(keep, other, keep2, other2, unrel);
  mergeTickets(keep, other);
  var keepServerName = (servers.find(function(s){ return s.id === keep.serverId; }) || {}).name || '—';
  var keepLabelAfter = ticketAssetLabel(keep);
  mergeTickets(keep2, other2);
  var out = {
    keep: { id: keep.id, code: keep.code, status: keep.status, mergedInto: keep.mergedInto || '', serverId: keep.serverId || '', serverName: keepServerName, asset: keep.assetRef ? (keep.assetRef.delivId + '|' + keep.assetRef.itemId) : '', labelBeforeMutate: keepLabelAfter, msgs: (keep.messages || []).map(function(m){ return m.text; }).join(' | '), hist: (keep.history || []).map(function(h){ return h.text; }).join(' | '), routing: (keep.routingLog || []).map(function(e){ return e.how; }).join(' | '), cc: (keep.ccIds || []).join(',') },
    other: { id: other.id, code: other.code, status: other.status, mergedInto: other.mergedInto || '', serverId: other.serverId || '', asset: other.assetRef ? (other.assetRef.delivId + '|' + other.assetRef.itemId + '|' + other.assetRef.label) : '', hist: (other.history || []).map(function(h){ return h.text; }).join(' | ') },
    keep2: { status: keep2.status, serverId: keep2.serverId || '', asset: keep2.assetRef ? (keep2.assetRef.delivId + '|' + keep2.assetRef.itemId + '|' + keep2.assetRef.label) : '' },
    other2: { status: other2.status, mergedInto: other2.mergedInto || '', serverId: other2.serverId || '', asset: other2.assetRef ? (other2.assetRef.delivId + '|' + other2.assetRef.itemId) : '' },
    unrel: { status: unrel.status, mergedInto: unrel.mergedInto || '', serverId: unrel.serverId || '', asset: unrel.assetRef ? 'set' : 'null', histCount: (unrel.history || []).length, msgCount: (unrel.messages || []).length, cc: (unrel.ccIds || []).join(',') },
    logCount: changeLog.length,
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V659-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.59-MERGE-SERVER-CARRY';
  const cnt = m => tpl.split(m).length - 1;
  check('V659-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V659-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function mergeTickets(');
  const j = tpl.indexOf('function toLocalInput(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V659-0c marker v6.59-MERGE-SERVER-CARRY once in template, inside mergeTickets', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V659-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V659-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V659-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ tickets: tickets.length, fn: typeof mergeTickets, vis: typeof notifVisible }); })()`);
  check('V659-4 mergeTickets + notifVisible present, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.vis === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V659-5 THE BUG: duplicate serverId carried to server-less survivor (id + server name), asset/cc/routing intact', r.keep.serverId === 'ZZ-SRV659' && r.keep.serverName === 'ZZسرور659' && r.keep.asset === 'ZZ-DELIV-KEEP659|ZZ-ITEM-KEEP659' && r.keep.cc === 'ZZ-CC-KEEP659,ZZ-CC-DUP659' && r.keep.routing.indexOf('[از ' + r.other.code + '] مسیریابی تکراری659') >= 0, JSON.stringify(r.keep));
  check('V659-6 duplicates merged away and closed, messages+history carried, duplicate serverId/assetRef original unchanged', r.other.mergedInto === r.keep.id && r.other.status === 'closed' && r.keep.status === 'open' && r.keep.msgs.indexOf('[از ' + r.other.code + '] پیام تکراری659') >= 0 && r.keep.hist.indexOf('در این تیکت ادغام شد') >= 0 && r.other.serverId === 'ZZ-SRV659' && r.other.asset === 'ZZ-DELIV659|ZZ-ITEM659|ZZدارایی659 — ZZ-SN659', JSON.stringify(r));
  check('V659-7 exactly 2 notifications and 2 log entries for two merges', r.notifCount === 2 && r.logCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V659-8 THE BUG: survivor own serverId untouched; duplicate2 serverId untouched; unrelated untouched', r.keep.serverId === 'ZZ-SRV659' && r.keep2.serverId === 'ZZ-SRV-OWN659' && r.keep2.asset === 'ZZ-DELIV-OWN659|ZZ-ITEM-OWN659|ZZدارایی خود659' && r.other2.serverId === 'ZZ-SRV-OTHER659' && r.other2.asset === 'ZZ-DELIV-OTHER659|ZZ-ITEM-OTHER659' && r.unrel.status === 'open' && r.unrel.mergedInto === '' && r.unrel.serverId === '' && r.unrel.asset === 'null' && r.unrel.cc === 'ZZ-CC-UNREL659' && r.unrel.histCount === 0 && r.unrel.msgCount === 0, JSON.stringify(r));
  check('V659-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
