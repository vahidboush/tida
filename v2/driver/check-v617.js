// check-v617.js — v6.17 driver (marker v6.17-ABLAGH-CREATE-CHANGE-LOG):
// registering an ablagh (saveAblagh, POST /api/ablagh) creates one
// access ticket per changed system server-side and pushNotif per
// created ticket since v5.78, but recorded NO logChange; every
// sibling ticket path records logChange('edit','ticket',...)
// (refer v6.14, ablagh confirm/cut v6.16, take, close, reopen,
// resolve, merge), so the global change log / activity feed
// silently missed every ablagh registration and a supervisor
// auditing who registered an ablagh found nothing. Fix: saveAblagh
// logChange per returned ticket after a successful POST, naming
// the ticket code/title and the access (plus the ablagh number),
// then store.save() after aiPullNow so the history entry persists
// — a failed POST, a zero-ticket success and validation refusals
// log nothing; server/toast/pull/notification behaviour untouched.
// Driven live: saveAblagh with stubbed aiFetchJSON (2 tickets,
// then failed POST, then zero tickets, then validation refusal),
// aiPullNow stubbed.
// Pre-fix: V617-0c/5/6/8 fail (created-ticket log entries missing).
// Env: SRV, EXPECTED_VER (6.16 pre, 6.17 post).
// Writes v617-results.json + v617-console.log
// Usage: EXPECTED_VER=6.17 bash v2/driver/run-one.sh v617 check-v617.js profile-v617
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v617');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.16';
const LOG = OUT + '/v617-console.log';
const JSON_OUT = OUT + '/v617-results.json';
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
// Local-only scenario: saveAblagh driven with stubbed aiFetchJSON
// (successful POST returning 2 ticket summaries, then a failed
// POST, then a zero-ticket success, then a validation refusal);
// aiPullNow stubbed.
const scenario = () => evj(`(async function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V617') === 0; });
  var person = users.find(function(u){ return u && u.id; });
  var pid = person ? person.id : '';
  var calls = [];
  var origFetch = aiFetchJSON, origPull = aiPullNow, origRecSave = window.v2RecordSave;
  var mode = 'two';
  aiFetchJSON = async function(p, o, tmo){
    calls.push(String(p));
    if (mode === 'fail') return { ok: false, status: 0, data: {} };
    if (mode === 'zero') return { ok: true, status: 200, data: { ablagh: { id: 'AB-V617-Z', number: '617-Z' }, tickets: [] } };
    return { ok: true, status: 200, data: { ablagh: { id: 'AB-V617', number: '617' }, tickets: [
      { id: 'T-V617-A', code: 'T-617-A', title: 'ZZابلاغ T-617-A', accessKey: 'a01', action: 'grant', assigneeId: '${OP1}', ccIds: [], status: 'open' },
      { id: 'T-V617-B', code: 'T-617-B', title: 'ZZابلاغ T-617-B', accessKey: 'a02', action: 'revoke', assigneeId: '', ccIds: [], status: 'new' }
    ] } };
  };
  aiPullNow = async function(){ return false; };
  window.v2RecordSave = async function(){ return true; };
  ablaghCurrentPersonId = pid;
  var fill = function(num){
    resetAblaghForm();
    document.getElementById('abNumber').value = num;
    document.getElementById('abDate').value = '1405/10/06';
    document.getElementById('abNid').value = '9999999999';
    document.getElementById('abFirstName').value = 'ZZ';
    document.getElementById('abLastName').value = 'V617';
    var post = document.getElementById('abPost');
    post.innerHTML = '<option value="ZZPOST">ZZPOST</option>'; post.value = 'ZZPOST';
    var unit = document.getElementById('abUnit');
    unit.innerHTML = '<option value="ZZUNIT">ZZUNIT</option>'; unit.value = 'ZZUNIT';
    document.getElementById('abOffice').innerHTML = '<option value="">-</option>';
    document.getElementById('abAction').value = 'block';
    ablaghNameWarnShown = false; ablaghNameWarnConfirmed = false;
    ablaghEmpWarnShown = false; ablaghEmpWarnConfirmed = false;
  };
  var afterTwo = -1, afterTwoLog = -1, afterFail = -1, afterFailLog = -1, afterZero = -1, afterZeroLog = -1, afterRefuseLog = -1, errAfterFail = '', errAfterRefuse = '';
  try {
    fill('617');
    await saveAblagh();
    afterTwo = notifs.length; afterTwoLog = changeLog.length;
    mode = 'fail';
    fill('617');
    await saveAblagh();
    afterFail = notifs.length; afterFailLog = changeLog.length;
    errAfterFail = document.getElementById('ablaghErr').textContent;
    mode = 'zero';
    fill('617-Z');
    await saveAblagh();
    afterZero = notifs.length; afterZeroLog = changeLog.length;
    mode = 'two';
    fill('');
    await saveAblagh();
    afterRefuseLog = changeLog.length;
    errAfterRefuse = document.getElementById('ablaghErr').textContent;
  } finally {
    aiFetchJSON = origFetch; aiPullNow = origPull; window.v2RecordSave = origRecSave;
  }
  var out = {
    accessA: accessTitle('a01'), accessB: accessTitle('a02'),
    afterTwo: afterTwo, afterTwoLog: afterTwoLog, afterFail: afterFail, afterFailLog: afterFailLog,
    afterZero: afterZero, afterZeroLog: afterZeroLog, afterRefuseLog: afterRefuseLog,
    errAfterFail: errAfterFail, errAfterRefuse: errAfterRefuse,
    posts: calls.filter(function(p){ return p === '/api/ablagh'; }).length,
    aBack: tickets.some(function(x){ return x.id === 'T-V617-A'; }),
    bBack: tickets.some(function(x){ return x.id === 'T-V617-B'; }),
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length,
    logCount: changeLog.length,
    logs: changeLog.map(function(c){ return (c.action || '') + '/' + (c.kind || '') + ':' + (c.target || '') + ':' + (c.summary || ''); }).join(' | ')
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V617-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.17-ABLAGH-CREATE-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'), m587: cnt('v5.87-DELIVERY-SAVE-NOTIF'), m588: cnt('v5.88-AUDIT'), m589: cnt('v5.89-DELIVERY-TOGGLE-NOTIF'), m590: cnt('v5.90-DELIVERY-IMPORT-NOTIF'), m591: cnt('v5.91-AUDIT'), m592: cnt('v5.92-TRASH-RESTORE-DELIVERY-NOTIF'), m593: cnt('v5.93-TRASH-RESTORE-SERVER-NOTIF'), m594: cnt('v5.94-AUDIT'), m595: cnt('v5.95-TRASH-RESTORE-TASKTEMPLATE'), m596: cnt('v5.96-TRASH-RESTORE-NETEQ-NOTIF'), m597: cnt('v5.97-AUDIT'), m598: cnt('v5.98-TRASH-RESTORE-USER-NOTIF'), m599: cnt('v5.99-TRASH-RESTORE-PROJECT-NOTIF'), m600: cnt('v6.00-AUDIT'), m601: cnt('v6.01-TRASH-RESTORE-TASK-NOTIF'), m602: cnt('v6.02-TRASH-RESTORE-ENTRY-NOTIF'), m603: cnt('v6.03-AUDIT'), m604: cnt('v6.04-TRASH-RESTORE-LESSON-NOTIF'), m605: cnt('v6.05-TRASH-RESTORE-TASKTEMPLATE-NOTIF'), m606: cnt('v6.06-AUDIT'), m607: cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF'), m608: cnt('v6.08-TRASH-PURGE-NOTIF'), m609: cnt('v6.09-AUDIT'), m610: cnt('v6.10-TRASH-EMPTY-NOTIF'), m611: cnt('v6.11-TRASH-EXPIRE-NOTIF'), m612: cnt('v6.12-AUDIT'), m613: cnt('v6.13-TRASH-DELETE-NOTIF'), m614: cnt('v6.14-REFER-CHANGE-LOG'), m615: cnt('v6.15-AUDIT'), m616: cnt('v6.16-ABLAGH-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1, m587: 1, m588: 0, m589: 1, m590: 1, m591: 0, m592: 1, m593: 1, m594: 0, m595: 1, m596: 1, m597: 0, m598: 1, m599: 1, m600: 0, m601: 1, m602: 1, m603: 0, m604: 1, m605: 1, m606: 0, m607: 1, m608: 1, m609: 0, m610: 1, m611: 1, m612: 0, m613: 1, m614: 1, m615: 0, m616: 1 };
  check('V617-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V617-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = (from, to) => { const i = tpl.indexOf(from); const j = tpl.indexOf(to, i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const saSlice = sliceOf('async function saveAblagh()', '/* ---- chat ticketing');
  check('V617-0c marker v6.17-ABLAGH-CREATE-CHANGE-LOG once in template; saveAblagh logChange edit/ticket per returned ticket and keeps pushNotif', cnt(marker) === 1 && saSlice.indexOf(marker) >= 0 && saSlice.indexOf("logChange('edit', 'ticket'") >= 0 && saSlice.indexOf("pushNotif('ticket'") >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V617-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V617-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V617-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    return JSON.stringify({ tickets: tickets.length, fn: typeof saveAblagh, level: admin.level, can: canAblagh() });
  })()`);
  check('V617-4 saveAblagh present, supervisor can register ablagh, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.level === 'sup' && fx.can === true, JSON.stringify(fx));
  const r = await scenario();
  check('V617-5 THE BUG: successful ablagh POST creating ticket A records ONE edit/ticket change-log entry naming code/title + access + ablagh number (notification kept)', r.aBack === true && r.afterTwo === 2 && r.afterTwoLog === 2 && r.logs.indexOf('edit/ticket:تیکت T-617-A «ZZابلاغ T-617-A»:تیکت ابلاغ تازه ثبت شد — دسترسی «' + r.accessA + '» (ابلاغ 617)') >= 0 && r.notifs.indexOf('ticket:T-V617-A:تیکت ابلاغ تازه T-617-A ثبت شد — دسترسی «' + r.accessA + '» (ابلاغ 617)') >= 0, JSON.stringify(r));
  check('V617-6 THE BUG: successful ablagh POST creating ticket B records an edit/ticket change-log entry naming code/title + access + ablagh number', r.bBack === true && r.logs.indexOf('edit/ticket:تیکت T-617-B «ZZابلاغ T-617-B»:تیکت ابلاغ تازه ثبت شد — دسترسی «' + r.accessB + '» (ابلاغ 617)') >= 0, JSON.stringify(r));
  check('V617-7 failed POST, zero-ticket success and validation refusal log and notify nothing (3 POSTs made, errors shown)', r.posts === 3 && r.afterFail === 2 && r.afterFailLog === 2 && r.afterZero === 2 && r.afterZeroLog === 2 && r.afterRefuseLog === 2 && r.errAfterFail.length > 0 && r.errAfterRefuse.length > 0, JSON.stringify(r));
  check('V617-8 exactly 2 log entries and 2 notifications, both visible', r.logCount === 2 && r.notifCount === 2 && r.notifVisibleCount === 2, JSON.stringify(r));
  check('V617-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
