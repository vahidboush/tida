// check-v551.js — v5.51 driver (marker v5.51-PRIORITY-NOTIF):
// changing a ticket's priority — single via the detail-drawer save
// (tDetailSave tDetailPrio select) and bulk via bulkApply's priority
// field — recorded ticketHist + logChange but NO pushNotif; every
// sibling ticket action that changes what must be done first / who
// must act notifies (creation paths, follow-up, escalate, reply,
// setup v5.38, resource request v5.39, AD transfer v5.41, merge
// v5.42, take v5.44, close v5.45, resolve v5.47, reopen v5.48,
// reassign v5.50), so the notification bell silently missed a
// priority change — the assignee never learned their ticket became
// urgent (or stopped being urgent). Fix: both priority paths
// pushNotif('ticket', ..., t.id) naming old -> new, bulk with the
// (دسته‌جمعی) suffix. Single paths driven live through the UI
// (openTicketDetail + tDetailPrio + click tDetailSave, raise then
// lower); bulk through the bulk bar (bulkPrio + bulkApplyBtn).
// Pre-fix: V551-0c/5/6/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.50 pre, 5.51 post).
// Writes v551-results.json + v551-console.log
// Usage: EXPECTED_VER=5.51 bash v2/driver/run-one.sh v551 check-v551.js profile-v551
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v551');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.50';
const LOG = OUT + '/v551-console.log';
const JSON_OUT = OUT + '/v551-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op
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
// Local-only scenario: raise then lower fixture A live through the
// detail drawer, then bulk-raise B (C closed / D archived / E already
// urgent must be skipped with no notification).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V551') !== 0; });
  var mk = function(id, code, status, prio, archived){
    var t = normalizeTicket({ id: id, code: code, title: 'ZZتیکت ' + code, status: status, assigneeId: '1149495006', categoryId: (ticketCats[0] || {}).id || '', priority: prio, messages: [], history: [] });
    if (archived) { t.archived = true; t.archivedAt = new Date().toISOString(); }
    tickets.unshift(t); return t;
  };
  var a = mk('T-V551-A', 'T-551-A', 'open', 'medium', false);
  var b = mk('T-V551-B', 'T-551-B', 'open', 'medium', false);
  var c = mk('T-V551-C', 'T-551-C', 'closed', 'medium', false);
  var d = mk('T-V551-D', 'T-551-D', 'open', 'medium', true);
  var e = mk('T-V551-E', 'T-551-E', 'open', 'urgent', false);
  openTicketDetail(a.id);
  var hasSave = !!document.getElementById('tDetailSave');
  document.getElementById('tDetailPrio').value = 'urgent';
  document.getElementById('tDetailSave').click();
  var afterRaise = notifs.length;
  var aPrio1 = a.priority || '';
  document.getElementById('tDetailPrio').value = 'high';
  document.getElementById('tDetailSave').click();
  var afterLower = notifs.length;
  closeDrawers();
  ticketBulkSel = new Set(['T-V551-B', 'T-V551-C', 'T-V551-D', 'T-V551-E']);
  ticketViewMode = 'table';
  renderTicketList();
  var bs = document.getElementById('bulkStatus'); if (bs) bs.value = '';
  var bp = document.getElementById('bulkPrio'); if (bp) bp.value = 'urgent';
  var bc = document.getElementById('bulkCat'); if (bc) bc.value = '';
  var ba = document.getElementById('bulkAssignee'); if (ba) ba.value = '';
  var bulkBtn = document.getElementById('bulkApplyBtn');
  var hasBulkBtn = !!bulkBtn;
  if (bulkBtn) bulkBtn.click();
  var afterBulk = notifs.length;
  var info = function(t){ return { id: t.id, code: t.code, status: t.status, priority: t.priority || '', archived: !!t.archived, hist: (t.history || []).map(function(h){ return h.text; }).join(' | ') }; };
  var out = {
    hasSave: hasSave, hasBulkBtn: hasBulkBtn, aPrio1: aPrio1,
    afterRaise: afterRaise, afterLower: afterLower, afterBulk: afterBulk,
    a: info(a), b: info(b), c: info(c), d: info(d), e: info(e),
    logCount: changeLog.length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V551-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.51-PRIORITY-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1 };
  check('V551-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V551-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf("const saveBtn = document.getElementById('tDetailSave');");
  const j = tpl.indexOf("document.getElementById('tDetailCat').onchange", i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  const bi = tpl.indexOf("const ap = document.getElementById('bulkApplyBtn');");
  const bj = tpl.indexOf("const tk = document.getElementById('bulkTakeBtn');", bi);
  const bslice = (bi >= 0 && bj > bi) ? tpl.slice(bi, bj) : '';
  check('V551-0c marker v5.51-PRIORITY-NOTIF once in template, inside priority paths (detail save + bulkApply pushNotif)', cnt(marker) === 1 && slice.indexOf(marker) >= 0 && slice.indexOf("pushNotif('ticket'") >= 0 && bslice.indexOf("pushNotif('ticket'") >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V551-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V551-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V551-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof renderTicketDetail, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof renderTicketDetail, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V551-4 detail drawer present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V551-5 THE BUG: single priority raise via UI medium->urgent records a ticket notification naming old and new', r.hasSave === true && r.aPrio1 === 'urgent' && r.afterRaise === 1 && r.notifs.indexOf('ticket:' + r.a.id + ':تیکت ' + r.a.code + ' اولویتش از «معمولی» به «فوری» تغییر کرد') >= 0, JSON.stringify(r));
  check('V551-6 THE BUG: single priority lower via UI urgent->high records a ticket notification naming old and new', r.a.priority === 'high' && r.afterLower === 2 && r.notifs.indexOf('ticket:' + r.a.id + ':تیکت ' + r.a.code + ' اولویتش از «فوری» به «زیاد» تغییر کرد') >= 0, JSON.stringify(r));
  check('V551-7 THE BUG: bulk priority apply raises B, skips C closed / D archived / E same-priority, records 1 more notification (دسته‌جمعی)', r.hasBulkBtn === true && r.b.priority === 'urgent' && r.c.priority === 'medium' && r.d.priority === 'medium' && r.d.archived === true && r.e.priority === 'urgent' && r.afterBulk === 3 && r.notifs.indexOf('ticket:' + r.b.id + ':تیکت ' + r.b.code + ' اولویتش از «معمولی» به «فوری» تغییر کرد (دسته‌جمعی)') >= 0, JSON.stringify(r));
  check('V551-8 exactly 3 visible notifications and exactly 3 edit/ticket log entries; skipped tickets give none, history names both changes', r.notifCount === 3 && r.notifVisibleCount === 3 && r.logCount === 3 && r.a.hist.indexOf('اولویت از «معمولی» به «فوری» تغییر کرد') >= 0 && r.a.hist.indexOf('اولویت از «فوری» به «زیاد» تغییر کرد') >= 0 && r.b.hist.indexOf('اولویت از «معمولی» به «فوری» تغییر کرد (دسته‌جمعی)') >= 0, JSON.stringify(r));
  check('V551-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
