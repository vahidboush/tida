// check-v587.js — v5.87 driver (marker v5.87-DELIVERY-SAVE-NOTIF):
// delivery record-level actions (saveDelivery create/edit and
// confirmDeliveryReceipt) registered/changed a delivery or closed
// its receipt loop with only logChange + toast — item lifecycle
// actions got their delivery notification in v5.86, but creating a
// delivery, editing it (custodian change / items removed) or
// confirming receipt still recorded no pushNotif, so the bell
// silently missed a whole new asset delivery and nobody but the
// actor learned assets were handed over, reassigned or received.
// Fix: saveDelivery pushNotif('delivery', ...) on create and on
// edit (one per save, naming custodian + checked item count, plus
// custodian-change / removed-items notes on edit) and
// confirmDeliveryReceipt pushNotif('delivery', ...) ref-ing the
// delivery (scoped 'delivery' visibility from v5.86 already covers
// it). Validation refusals, confirm-cancel, already-received and
// unknown delivery stay silent; save/receipt/logChange/toast
// behaviour untouched.
// Driven live on the real delivery form with synthetic custodians
// in memory (store.save stubbed, notifs=[], changeLog=[]):
// create + edit (custodian change, item removed) + receipt +
// silent paths + scope visibility.
// Pre-fix: V587-0c/5/6/8 fail (marker + delivery notifs missing).
// Env: SRV, EXPECTED_VER (5.86 pre, 5.87 post).
// Writes v587-results.json + v587-console.log
// Usage: EXPECTED_VER=5.87 bash v2/driver/run-one.sh v587 check-v587.js profile-v587
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v587');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.86';
const LOG = OUT + '/v587-console.log';
const JSON_OUT = OUT + '/v587-results.json';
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
// Local-only scenario: real delivery form, synthetic custodians in
// memory (store.save stubbed, notifs=[], changeLog=[]): create +
// edit + receipt + silent paths + scope visibility.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  users.unshift({ id: 'U-V587-B', firstName: 'گیرنده', lastName: 'دوم تحویل', nationalId: '0098765432', unit: 'فناوری اطلاعات و ارتباطات', status: '', accesses: [] });
  users.unshift({ id: 'U-V587-A', firstName: 'تست', lastName: 'تحویل', nationalId: '0012345678', unit: 'فناوری اطلاعات و ارتباطات', status: '', accesses: [] });
  var fillForm = function(custId, items){
    var dc = document.getElementById('dCustodian');
    dc.innerHTML = '<option value=""></option><option value="U-V587-A">تست تحویل</option><option value="U-V587-B">گیرنده دوم تحویل</option>';
    dc.value = custId;
    var ben = document.getElementById('dBeneficiary');
    if (ben) { ben.innerHTML = '<option value=""></option>'; ben.value = ''; }
    document.getElementById('dRegion').value = '';
    document.getElementById('dOrg').value = '';
    var du = document.getElementById('dUnit');
    du.innerHTML = '<option value="فناوری اطلاعات و ارتباطات">فناوری اطلاعات و ارتباطات</option>';
    du.value = 'فناوری اطلاعات و ارتباطات';
    document.getElementById('dLocation').value = '';
    document.getElementById('dNote').value = '';
    document.getElementById('dDate').value = todayJalaliStr();
    delivFillItems(items);
  };
  // create: 2 checked items to custodian A
  editingDelivId = null;
  fillForm('U-V587-A', [
    { item: 'مانیتور تست تحویل', checked: true, serial: 'SN-V587-1', asset: 'V587A1' },
    { item: 'کیس تست تحویل', checked: true, serial: 'SN-V587-2', asset: 'V587A2' }
  ]);
  saveDelivery();
  var rec = deliveries.find(function(d){ return d.custodianId === 'U-V587-A'; });
  var afterCreate = notifs.filter(function(n){ return n.kind === 'delivery'; }).length;
  var createNotif = notifs.find(function(n){ return n.kind === 'delivery'; });
  var visSup = createNotif ? notifVisible(createNotif) : false;
  // edit: custodian A -> B, one item removed (keep the monitor, with its itemId)
  var keep = rec ? (rec.items || []).find(function(i){ return i.serial === 'SN-V587-1'; }) : null;
  editingDelivId = rec ? rec.id : null;
  fillForm('U-V587-B', [
    { item: 'مانیتور تست تحویل', checked: true, serial: 'SN-V587-1', asset: 'V587A1', itemId: keep ? keep.itemId : '' }
  ]);
  saveDelivery();
  var afterEdit = notifs.filter(function(n){ return n.kind === 'delivery'; }).length;
  var editNotif = notifs.find(function(n){ return n.kind === 'delivery' && n.text.indexOf('ویرایش شد') >= 0; });
  var recAfter = rec ? deliveries.find(function(d){ return d.id === rec.id; }) : null;
  // receipt confirmation (confirm stubbed true by run())
  if (rec) confirmDeliveryReceipt(rec.id);
  var afterReceipt = notifs.filter(function(n){ return n.kind === 'delivery'; }).length;
  var receiptNotif = notifs.find(function(n){ return n.kind === 'delivery' && n.text.indexOf('تأیید') >= 0; });
  var logText = changeLog.map(function(c){ return (c.action || '') + '/' + (c.kind || '') + ':' + (c.summary || '') + ':' + (c.detail || ''); }).join(' | ');
  var out = {
    recId: rec ? rec.id : '', afterCreate: afterCreate,
    createRef: createNotif ? createNotif.ref : '', createText: createNotif ? createNotif.text : '', visSup: visSup,
    afterEdit: afterEdit, editRef: editNotif ? editNotif.ref : '', editText: editNotif ? editNotif.text : '',
    custAfter: recAfter ? recAfter.custodianId : '', itemsAfter: recAfter ? (recAfter.items || []).length : -1,
    unitAfter: recAfter ? recAfter.unit : '',
    afterReceipt: afterReceipt, receiptRef: receiptNotif ? receiptNotif.ref : '', receiptText: receiptNotif ? receiptNotif.text : '',
    receivedAt: recAfter ? (recAfter.receivedAt || '') : '',
    totalDelivery: notifs.filter(function(n){ return n.kind === 'delivery'; }).length,
    logText: logText, logCount: changeLog.length
  };
  // silent paths: already-received, unknown delivery, confirm-cancel, validation refusal
  var beforeSilent = notifs.length;
  if (rec) confirmDeliveryReceipt(rec.id);
  confirmDeliveryReceipt('D-V587-NOPE');
  var d2 = normalizeDelivery({ id: 'D-V587-C', custodianId: 'U-V587-A', firstName: 'تست', lastName: 'تحویل', nationalId: '0012345678', unit: 'فناوری اطلاعات و ارتباطات', date: '2026-12-25', items: [] });
  d2.unit = 'فناوری اطلاعات و ارتباطات';
  deliveries.unshift(d2);
  var origConfirm = window.confirm;
  window.confirm = function(){ return false; };
  confirmDeliveryReceipt(d2.id);
  window.confirm = origConfirm;
  out.cancelReceivedAt = d2.receivedAt || '';
  editingDelivId = null;
  fillForm('', [{ item: 'قلم بی‌تحویل‌گیرنده', checked: true, serial: 'SN-V587-X', asset: 'V587AX' }]);
  saveDelivery();
  out.validationErr = document.getElementById('delivErr').textContent || '';
  out.silentDelta = notifs.length - beforeSilent;
  // scope visibility as an operator (restore sup afterwards)
  var origLevel = admin.level, origScopes = admin.scopes, origMyUnit = myUnit;
  var probe = createNotif || { kind: 'delivery', ref: out.recId };
  admin.level = 'op'; myUnit = '';
  admin.scopes = ['واحد نامرتبط تست'];
  out.visOutScope = notifVisible(probe);
  admin.scopes = ['فناوری اطلاعات و ارتباطات'];
  out.visInScope = notifVisible(probe);
  out.visStaleRef = notifVisible({ kind: 'delivery', ref: 'D-V587-GONE' });
  admin.level = origLevel; admin.scopes = origScopes; myUnit = origMyUnit;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V587-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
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
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1 };
  check('V587-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V587-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = (from, to) => { const i = tpl.indexOf(from); const j = tpl.indexOf(to, i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const sdSlice = sliceOf('function saveDelivery', 'function editDelivery');
  const crSlice = sliceOf('function confirmDeliveryReceipt', 'function printDeliveryReceipt');
  const marker = 'v5.87-DELIVERY-SAVE-NOTIF';
  check('V587-0c marker v5.87-DELIVERY-SAVE-NOTIF once in template; saveDelivery create+edit and confirmDeliveryReceipt pushNotif delivery', cnt(marker) === 1 && sdSlice.indexOf(marker) >= 0 && (sdSlice.split("pushNotif('delivery'").length - 1) >= 2 && (crSlice.split("pushNotif('delivery'").length - 1) >= 1, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V587-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V587-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V587-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    return JSON.stringify({ fn: typeof saveDelivery, fn2: typeof confirmDeliveryReceipt, level: admin.level, users: users.length, deliveries: deliveries.length });
  })()`);
  check('V587-4 saveDelivery/confirmDeliveryReceipt present, supervisor session, users+deliveries loaded', fx.fn === 'function' && fx.fn2 === 'function' && fx.level === 'sup' && fx.users > 0 && fx.deliveries > 0, JSON.stringify(fx));
  const r = await scenario();
  check('V587-5 THE BUG: creating a delivery records ONE delivery notification (custodian + item count, ref = delivery id), visible to supervisor', r.afterCreate === 1 && r.createRef === r.recId && r.recId !== '' && r.createText.indexOf('تست تحویل') >= 0 && r.createText.indexOf('ثبت شد') >= 0 && r.visSup === true, JSON.stringify(r));
  check('V587-6 editing (custodian change + item removed) and receipt confirmation each record ONE delivery notification ref-ing the delivery', r.afterEdit === 2 && r.editRef === r.recId && r.editText.indexOf('ویرایش شد') >= 0 && r.editText.indexOf('تحویل‌گیرنده عوض شد') >= 0 && r.afterReceipt === 3 && r.receiptRef === r.recId && r.receiptText.indexOf('تأیید') >= 0 && r.totalDelivery === 3, JSON.stringify(r));
  check('V587-7 behaviour untouched: custodian/items/unit/receivedAt as saved, create+edit+receipt change-logged like before', r.custAfter === 'U-V587-B' && r.itemsAfter === 1 && r.unitAfter === 'فناوری اطلاعات و ارتباطات' && r.receivedAt !== '' && r.logCount >= 3 && r.logText.indexOf('قلم تحویل شد') >= 0 && r.logText.indexOf('ویرایش شد') >= 0 && r.logText.indexOf('تأیید دریافت') >= 0, r.logText);
  check('V587-8 already-received/unknown/confirm-cancel/validation refusal notify nothing; delivery visibility is scope-bound (out-of-scope op hidden, in-scope shown, stale ref hidden)', r.silentDelta === 0 && r.cancelReceivedAt === '' && r.validationErr.length > 0 && r.visOutScope === false && r.visInScope === true && r.visStaleRef === false, JSON.stringify(r));
  check('V587-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
