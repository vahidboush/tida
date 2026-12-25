// check-v584.js — v5.84 driver (marker v5.84-REVIEW-APPLY-NOTIF):
// ticketing notification paths are exhausted (create/refer/take/
// close/resolve/reopen/merge/escalate/edit/bulk/ablagh/AI-command/
// JSON-import/trash-restore/unarchive + sweeps all notify; archive
// and trash-delete are deliberately silent), so this piece comes
// from assets (next standing priority): applying an access review
// after a post/unit move (applyAccessReview) changed the person's
// accesses and moved/stocked/kept their delivered assets with only
// a toast — creating the review notifies ('review', pending-only
// visibility) but applying it recorded no pushNotif, and a
// stock-returned item got no logChange either (transfer did), so
// the bell and the change log silently missed an access/asset
// decision. Fix: applyAccessReview logChange for stock returns
// like transfers, and pushNotif('review-done', ...) naming the
// person + stocked/moved/kept/access counts; notifVisible gains a
// scoped 'review-done' branch (decided + reviewInScope, extracted
// from myPendingReviews) and the header-panel click navigates like
// 'review'. Dismiss (no change) stays silent; creation 'review'
// notifs stay pending-only.
// Driven live on synthetic in-memory user/delivery/review
// (store.save stubbed, notifs=[]): apply with stock+transfer+keep
// + one access removed, dismiss a second review, scope visibility.
// Pre-fix: V584-0c/5/6/8 fail (marker + apply notif + stock log
// missing).
// Env: SRV, EXPECTED_VER (5.83 pre, 5.84 post).
// Writes v584-results.json + v584-console.log
// Usage: EXPECTED_VER=5.84 bash v2/driver/run-one.sh v584 check-v584.js profile-v584
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v584');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.83';
const LOG = OUT + '/v584-console.log';
const JSON_OUT = OUT + '/v584-results.json';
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
// Local-only scenario: synthetic user/delivery/review in memory
// (store.save stubbed, notifs=[], changeLog=[]): apply a review
// with stock+transfer+keep assets and one access removed, dismiss
// a second review, then probe notifVisible under op scopes.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  var u1 = { id: 'U-V584-A', firstName: 'تست', lastName: 'جابه‌جایی', nationalId: '0012345678', unit: 'واحد مقصد تست',
    accesses: [{ key: 'k1', title: 'دسترسی یک', checked: true }, { key: 'k2', title: 'دسترسی دو', checked: true }] };
  var u2 = { id: 'U-V584-B', firstName: 'گیرنده', lastName: 'تست', nationalId: '0098765432', unit: 'واحد مقصد تست', accesses: [] };
  users.push(u1); users.push(u2);
  var d1 = normalizeDelivery({ id: 'D-V584', custodianId: u1.id, firstName: u1.firstName, lastName: u1.lastName, nationalId: u1.nationalId, date: '2026-12-25',
    items: [
      { itemId: 'IT-V584-STOCK', item: 'مانیتور تست', serial: 'SN-STOCK', asset: '1001', status: 'delivered', checked: true },
      { itemId: 'IT-V584-MOVE', item: 'کیس تست', serial: 'SN-MOVE', asset: '1002', status: 'delivered', checked: true },
      { itemId: 'IT-V584-KEEP', item: 'چاپگر تست', serial: 'SN-KEEP', asset: '1003', status: 'delivered', checked: true }
    ] });
  deliveries.unshift(d1);
  var r = normalizeAccessReview({ id: 'AR-V584', userId: u1.id, userName: 'تست جابه‌جایی', oldUnit: 'واحد مبدأ تست', newUnit: 'واحد مقصد تست',
    accesses: [{ key: 'k1', title: 'دسترسی یک' }, { key: 'k2', title: 'دسترسی دو' }], accessDecisions: ['k1'],
    assets: [
      { delivId: d1.id, itemId: 'IT-V584-STOCK', label: 'مانیتور تست', decision: 'stock' },
      { delivId: d1.id, itemId: 'IT-V584-MOVE', label: 'کیس تست', decision: 'transfer', transferTo: u2.id },
      { delivId: d1.id, itemId: 'IT-V584-KEEP', label: 'چاپگر تست', decision: 'keep' }
    ], status: 'pending' });
  accessReviews.unshift(r);
  var pendingBefore = myPendingReviews().some(function(x){ return x.id === r.id; });
  applyAccessReview(r.id, 'set');
  var done = notifs.filter(function(n){ return n.kind === 'review-done'; });
  var itStock = (d1.items.find(function(x){ return x.itemId === 'IT-V584-STOCK'; }) || {}).status;
  var itKeep = (d1.items.find(function(x){ return x.itemId === 'IT-V584-KEEP'; }) || {}).status;
  var movedTo = deliveries.find(function(d){ return d.custodianId === u2.id && (d.items || []).some(function(x){ return x.itemId === 'IT-V584-MOVE' && x.status === 'delivered'; }); });
  var logText = changeLog.map(function(c){ return (c.action || '') + '/' + (c.kind || '') + ':' + (c.target || '') + ':' + (c.summary || ''); }).join(' | ');
  var out = {
    pendingBefore: pendingBefore, status: r.status, note: r.note,
    doneCount: done.length, doneRef: done.length ? done[0].ref : '', doneText: done.length ? done[0].text : '',
    doneVisibleSup: done.length ? notifVisible(done[0]) : false,
    createVisibleAfter: notifVisible({ kind: 'review', ref: r.id }),
    k1: u1.accesses[0].checked, k2: u1.accesses[1].checked,
    itStock: itStock, itKeep: itKeep, moved: !!movedTo, logText: logText
  };
  var r2 = normalizeAccessReview({ id: 'AR-V584-D', userId: u1.id, userName: 'تست جابه‌جایی', oldUnit: 'واحد مبدأ تست', newUnit: 'واحد مقصد تست', status: 'pending' });
  accessReviews.unshift(r2);
  var beforeDismiss = notifs.length;
  dismissReview(r2.id);
  out.dismissNotifs = notifs.length - beforeDismiss;
  out.dismissStatus = r2.status;
  // scope visibility as an operator (restore sup afterwards)
  var origLevel = admin.level, origScopes = admin.scopes, origMyUnit = myUnit;
  admin.level = 'op'; myUnit = '';
  admin.scopes = ['واحد نامرتبط تست'];
  out.doneVisibleOutScope = done.length ? notifVisible(done[0]) : false;
  var r3 = normalizeAccessReview({ id: 'AR-V584-P', userId: u1.id, userName: 'تست جابه‌جایی', oldUnit: 'واحد مبدأ تست', newUnit: 'واحد مقصد تست', status: 'pending' });
  accessReviews.unshift(r3);
  out.pendingOutScope = myPendingReviews().some(function(x){ return x.id === r3.id; });
  admin.scopes = ['واحد مقصد تست'];
  out.doneVisibleInScope = done.length ? notifVisible(done[0]) : false;
  out.pendingInScope = myPendingReviews().some(function(x){ return x.id === r3.id; });
  admin.level = origLevel; admin.scopes = origScopes; myUnit = origMyUnit;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V584-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1 };
  check('V584-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V584-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = (from, to) => { const i = tpl.indexOf(from); const j = tpl.indexOf(to, i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const arSlice = sliceOf('function applyAccessReview', 'function dismissReview');
  const nvSlice = sliceOf('function notifVisible', 'function markNotifsRead');
  const marker = 'v5.84-REVIEW-APPLY-NOTIF';
  check('V584-0c marker v5.84-REVIEW-APPLY-NOTIF once in template; applyAccessReview pushNotif review-done + stock logChange; notifVisible scoped review-done branch', cnt(marker) === 1 && arSlice.indexOf(marker) >= 0 && arSlice.indexOf("pushNotif('review-done'") >= 0 && nvSlice.indexOf("'review-done'") >= 0 && nvSlice.indexOf('reviewInScope') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V584-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V584-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V584-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    return JSON.stringify({ fn: typeof applyAccessReview, fn2: typeof dismissReview, level: admin.level, users: users.length, deliveries: deliveries.length });
  })()`);
  check('V584-4 applyAccessReview/dismissReview present, supervisor session, users+deliveries loaded', fx.fn === 'function' && fx.fn2 === 'function' && fx.level === 'sup' && fx.users > 0 && fx.deliveries > 0, JSON.stringify(fx));
  const r = await scenario();
  check('V584-5 THE BUG: applying a review records ONE review-done notification (person + اعمال شد, ref = review id), visible to supervisor; creation review notif stays pending-only', r.pendingBefore === true && r.status === 'decided' && r.doneCount === 1 && r.doneRef === 'AR-V584' && r.doneText.indexOf('تست جابه‌جایی') >= 0 && r.doneText.indexOf('اعمال شد') >= 0 && r.doneVisibleSup === true && r.createVisibleAfter === false, JSON.stringify(r));
  check('V584-6 stock return is change-logged like transfer (both in changeLog), access removal logged', r.logText.indexOf('به انبار برگشت') >= 0 && r.logText.indexOf('منتقل شد') >= 0 && r.logText.indexOf('دسترسی‌ها پس از جابه‌جایی') >= 0, r.logText);
  check('V584-7 apply behaviour untouched: k1 kept, k2 removed, stock item stocked, transferred item delivered to target, kept item untouched, note counts', r.k1 === true && r.k2 === false && r.itStock === 'stock' && r.moved === true && r.itKeep === 'delivered' && r.note.indexOf('اعمال شد') >= 0, JSON.stringify(r));
  check('V584-8 dismiss (no change) notifies nothing; review-done visibility is scope-bound (out-of-scope op hidden, in-scope op shown); myPendingReviews scope behaviour unchanged', r.dismissNotifs === 0 && r.dismissStatus === 'decided' && r.doneVisibleOutScope === false && r.doneVisibleInScope === true && r.pendingOutScope === false && r.pendingInScope === true, JSON.stringify(r));
  check('V584-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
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
