// check-v607.js — v6.07 driver (marker v6.07-TRASH-RESTORE-ROSTER-NOTIF):
// restoring a mistakenly-deleted operator (راهبر) from the recycle
// bin (trashRestore, kind 'roster') put the entry back into
// admin.roster recording only logChange + toast — restoring a
// ticket got its notification in v5.77, delivery v5.92, server
// v5.93, neteq v5.96, user v5.98, project v5.99, task v6.01,
// entry v6.02, lesson v6.04 and task template v6.05, but a
// restored operator still recorded no pushNotif, so the bell
// silently missed the operator coming back while tickets and
// assignments point at them again. Fix: trashRestore now
// pushNotif('roster', ...) once per restored record, naming it
// and ref-ing its id, plus a 'roster' branch in notifVisible
// (entry must still exist; the roster is global, no unit scope)
// so a stale ref stays hidden instead of fail-open —
// non-roster restores, id-clash refusals and unknown ids notify
// nothing extra, restore/log/badge/toast untouched. This was
// the last trash kind without a restore notification; the
// v592/v593/v596 silent-path expectations moved to delta=1.
// Driven live with synthetic trash items in memory (store.save
// and admin.saveLocal stubbed, notifs=[], changeLog=[], trash=[]):
// two roster restores + silent paths + visibility.
// Pre-fix: V607-0c/5/6/8 fail (marker + restore notifs missing,
// unknown-kind visibility fail-open).
// Env: SRV, EXPECTED_VER (6.06 pre, 6.07 post).
// Writes v607-results.json + v607-console.log
// Usage: EXPECTED_VER=6.07 bash v2/driver/run-one.sh v607 check-v607.js profile-v607
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v607');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.06';
const LOG = OUT + '/v607-console.log';
const JSON_OUT = OUT + '/v607-results.json';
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
// Local-only scenario: synthetic trash items in memory (store.save
// stubbed, notifs=[], changeLog=[], trash=[]): two template
// restores + silent paths + visibility.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  trash = [];
  admin.saveLocal = function(){};
  function mkOp(id, name) {
    var d = JSON.parse(JSON.stringify(admin.roster[0] || {}));
    d.id = id; d.name = name; d.username = id.toLowerCase();
    return d;
  }
  function mkTrash(id, kind, data, name) {
    return { id: id, kind: kind, recordId: String(data.id || data.code || data.num), name: name, data: data,
      deletedAt: new Date().toISOString(), deletedBy: 'تست',
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() };
  }
  var sA = mkOp('RO-V607-A', 'راهبر برگردان تست');
  var sB = mkOp('RO-V607-B', 'راهبر برگردان دوم');
  trash = [mkTrash('TR-V607-A', 'roster', sA, 'راهبر برگردان تست'),
           mkTrash('TR-V607-B', 'roster', sB, 'راهبر برگردان دوم')];
  trashRestore('TR-V607-A');
  var afterA = notifs.filter(function(n){ return n.kind === 'roster'; }).length;
  var notifA = notifs.find(function(n){ return n.kind === 'roster'; });
  var backA = admin.roster.find(function(x){ return x.id === 'RO-V607-A'; });
  var visSup = notifA ? notifVisible(notifA) : false;
  trashRestore('TR-V607-B');
  var afterB = notifs.filter(function(n){ return n.kind === 'roster'; }).length;
  var notifB = notifs.find(function(n){ return n.kind === 'roster' && n !== notifA; });
  var backB = admin.roster.find(function(x){ return x.id === 'RO-V607-B'; });
  var logText = changeLog.map(function(c){ return (c.action || '') + '/' + (c.kind || '') + ':' + (c.target || '') + ':' + (c.summary || ''); }).join(' | ');
  var out = {
    afterA: afterA, refA: notifA ? String(notifA.ref) : '', textA: notifA ? notifA.text : '',
    backA: !!backA, nameA: backA ? backA.name : '', visSup: visSup,
    afterB: afterB, refB: notifB ? String(notifB.ref) : '', textB: notifB ? notifB.text : '',
    backB: !!backB, trashLeft: trash.length,
    totalTpl: notifs.filter(function(n){ return n.kind === 'roster'; }).length,
    logText: logText, logCount: changeLog.length
  };
  // silent paths: non-roster restore (taskTemplate, v6.05), id-clash, unknown id
  var ls = JSON.parse(JSON.stringify(taskTemplates[0] || {}));
  ls.id = 'TTPL-V607-L'; ls.name = 'الگوی برگردان بی‌صدا'; ls.title = ls.name;
  trash.push(mkTrash('TR-V607-L', 'taskTemplate', ls, 'الگوی برگردان بی‌صدا'));
  var clash = mkOp('RO-V607-A', 'تکراری برگردان');
  trash.push(mkTrash('TR-V607-C', 'roster', clash, 'تکراری برگردان'));
  var beforeSilent = notifs.length;
  trashRestore('TR-V607-L');
  out.lessonBack = !!taskTemplates.find(function(x){ return x.id === 'TTPL-V607-L'; });
  out.lessonNotifDelta = notifs.length - beforeSilent;
  trashRestore('TR-V607-C');
  trashRestore('TR-V607-GONE');
  out.silentDelta = notifs.length - beforeSilent - out.lessonNotifDelta;
  out.clashStillInTrash = !!trash.find(function(x){ return x.id === 'TR-V607-C'; });
  out.totalTplAfter = notifs.filter(function(n){ return n.kind === 'roster'; }).length;
  // visibility: roster is global (op any scope sees it), stale ref hidden
  var origLevel = admin.level, origScopes = admin.scopes, origMyUnit = myUnit, origRole = admin.roleId;
  var probe = notifA || { kind: 'roster', ref: 'RO-V607-A' };
  admin.level = 'op'; admin.roleId = 'role-op'; myUnit = '';
  admin.scopes = ['واحد نامرتبط تست'];
  out.visOpGlobal = notifVisible(probe);
  out.visStaleRef = notifVisible({ kind: 'roster', ref: 'RO-V607-GONE' });
  admin.level = origLevel; admin.scopes = origScopes; myUnit = origMyUnit; admin.roleId = origRole;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V607-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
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
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'), m587: cnt('v5.87-DELIVERY-SAVE-NOTIF'), m588: cnt('v5.88-AUDIT'), m589: cnt('v5.89-DELIVERY-TOGGLE-NOTIF'), m590: cnt('v5.90-DELIVERY-IMPORT-NOTIF'), m591: cnt('v5.91-AUDIT'), m592: cnt('v5.92-TRASH-RESTORE-DELIVERY-NOTIF'), m593: cnt('v5.93-TRASH-RESTORE-SERVER-NOTIF'), m594: cnt('v5.94-AUDIT'), m595: cnt('v5.95-TRASH-RESTORE-TASKTEMPLATE'), m596: cnt('v5.96-TRASH-RESTORE-NETEQ-NOTIF'), m597: cnt('v5.97-AUDIT'), m598: cnt('v5.98-TRASH-RESTORE-USER-NOTIF'), m599: cnt('v5.99-TRASH-RESTORE-PROJECT-NOTIF'), m600: cnt('v6.00-AUDIT'), m601: cnt('v6.01-TRASH-RESTORE-TASK-NOTIF'), m602: cnt('v6.02-TRASH-RESTORE-ENTRY-NOTIF'), m603: cnt('v6.03-AUDIT'), m604: cnt('v6.04-TRASH-RESTORE-LESSON-NOTIF'), m605: cnt('v6.05-TRASH-RESTORE-TASKTEMPLATE-NOTIF'), m606: cnt('v6.06-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1, m587: 1, m588: 0, m589: 1, m590: 1, m591: 0, m592: 1, m593: 1, m594: 0, m595: 1, m596: 1, m597: 0, m598: 1, m599: 1, m600: 0, m601: 1, m602: 1, m603: 0, m604: 1, m605: 1, m606: 0 };
  check('V607-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V607-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = (from, to) => { const i = tpl.indexOf(from); const j = tpl.indexOf(to, i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const trSlice = sliceOf('function trashRestore', 'function trashPurge');
  const nvSlice = sliceOf('function notifVisible', 'function markNotifsRead');
  check('V607-0c marker v6.07-TRASH-RESTORE-ROSTER-NOTIF once in template; trashRestore pushNotif roster + taskTemplate + lesson + entry + task + project + user + neteq + server + delivery + ticket; notifVisible roster branch', cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF') === 1 && trSlice.indexOf('v6.07-TRASH-RESTORE-ROSTER-NOTIF') >= 0 && trSlice.indexOf("pushNotif('roster'") >= 0 && trSlice.indexOf("pushNotif('taskTemplate'") >= 0 && trSlice.indexOf("pushNotif('lesson'") >= 0 && trSlice.indexOf("pushNotif('entry'") >= 0 && trSlice.indexOf("pushNotif('task'") >= 0 && trSlice.indexOf("pushNotif('project'") >= 0 && trSlice.indexOf("pushNotif('user'") >= 0 && trSlice.indexOf("pushNotif('neteq'") >= 0 && trSlice.indexOf("pushNotif('server'") >= 0 && trSlice.indexOf("pushNotif('delivery'") >= 0 && trSlice.indexOf("pushNotif('ticket'") >= 0 && nvSlice.indexOf("n.kind === 'roster'") >= 0, 'markerTpl=' + cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF'));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V607-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V607-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V607-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    return JSON.stringify({ fn: typeof trashRestore, fn2: typeof moveToTrash, level: admin.level, users: users.length, lessons: lessons.length, taskTemplates: taskTemplates.length });
  })()`);
  check('V607-4 trashRestore/moveToTrash present, supervisor session, users+lessons+taskTemplates loaded', fx.fn === 'function' && fx.fn2 === 'function' && fx.level === 'sup' && fx.users > 0 && fx.lessons > 0 && fx.taskTemplates > 0, JSON.stringify(fx));
  const r = await scenario();
  check('V607-5 THE BUG: restoring an operator from trash records ONE roster notification (ref = restored id), visible to supervisor', r.afterA === 1 && r.refA === 'RO-V607-A' && r.textA.indexOf('برگردانده') >= 0 && r.visSup === true, JSON.stringify(r));
  check('V607-6 second operator restore records ONE more roster notification ref-ing its id', r.afterB === 2 && r.refB === 'RO-V607-B' && r.textB.indexOf('راهبر برگردان دوم') >= 0 && r.totalTpl === 2, JSON.stringify(r));
  check('V607-7 behaviour untouched: both records back in list, trash emptied of them, both restores change-logged like before', r.backA === true && r.backB === true && r.trashLeft === 0 && r.logCount >= 2 && (r.logText.split('از سطل بازیافت برگردانده شد').length - 1) >= 2, r.logText);
  check('V607-8 taskTemplate restore still notifies once (v6.05), id-clash refusal and unknown id notify nothing; roster visibility: global roster shown to op, stale ref hidden', r.lessonBack === true && r.lessonNotifDelta === 1 && r.silentDelta === 0 && r.clashStillInTrash === true && r.totalTplAfter === 2 && r.visOpGlobal === true && r.visStaleRef === false, JSON.stringify(r));
  check('V607-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
