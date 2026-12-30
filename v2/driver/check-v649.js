// check-v649.js — v6.49 driver (marker v6.49-TAKE-ROUTING-LOG):
// ticketTakeByMe + ticketBulkTakeByMe routingLog how read only
// 'برداشتن تیکت توسط مسئول' naming neither the taker nor the
// previous state — unlike bulkApply (v6.43), detail-save (v6.44),
// escalate (v6.41), unit-change (v6.46) and AI triage (v6.47).
// Take only ever takes unassigned tickets (canTakeTicket), so the
// previous assignee is always بدون مسئول. Fix: how appends
// '«taker» — قبلاً: «بدون مسئول»' (bulk adds ' (دسته‌جمعی)'),
// keeping the old text as prefix; assigned/resolved/closed/
// archived/merged refusals unchanged.
// Pre-fix: V649-0c/5/6/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.48 pre, 6.49 post).
// Usage: EXPECTED_VER=6.49 bash v2/driver/run-one.sh v649 check-v649.js profile-v649
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v649');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.48';
const OP1 = '1149495006'; // نیما عسگری — role-op
const LOG = OUT + '/v649-console.log';
const JSON_OUT = OUT + '/v649-results.json';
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

const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  renderTicketList = function(){};
  changeLog = [];
  notifs = [];
  users = [];
  window.__toasts = [];
  toast = function(m){ window.__toasts.push(String(m)); };
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V649') === 0; });
  var cat0 = ticketCats[0];
  var me = (admin.roster || []).find(function(r){ return r.id === admin.accountId; });
  var other = (admin.roster || []).find(function(r){ return r.id !== admin.accountId; });
  var mk = function(id, code, extra){
    extra = extra || {};
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { t = normalizeTicket({ id: id, code: code, title: 'ZZبرداشت ' + code, status: 'open', origin: 'manual', requesterId: 'REQ-V649', assigneeId: '', categoryId: cat0.id, topicId: '', priority: 'low', messages: [], history: [] }); tickets.push(t); }
    t.history = []; t.routingLog = [];
    t.status = extra.status || 'open'; t.categoryId = cat0.id; t.priority = 'low';
    t.assigneeId = ('assigneeId' in extra) ? extra.assigneeId : '';
    t.archived = !!extra.archived;
    t.mergedInto = extra.mergedInto || '';
    return t;
  };
  var a = mk('T-V649-A', 'T-649-A', { status: 'new' });
  var b = mk('T-V649-B', 'T-649-B', { assigneeId: other ? other.id : 'X' });
  var c = mk('T-V649-C', 'T-649-C', { status: 'resolved' });
  var d = mk('T-V649-D', 'T-649-D', { archived: true });
  var e = mk('T-V649-E', 'T-649-E', { mergedInto: 'T-V649-A' });
  var f = mk('T-V649-F', 'T-649-F', {});
  var g = mk('T-V649-G', 'T-649-G', { status: 'new' });
  var h = mk('T-V649-H', 'T-649-H', { status: 'closed' });
  var takeA = ticketTakeByMe(a);
  var takeB = ticketTakeByMe(b);
  var takeC = ticketTakeByMe(c);
  var takeD = ticketTakeByMe(d);
  var takeE = ticketTakeByMe(e);
  ticketBulkSel = new Set([f.id, g.id, h.id, b.id]);
  var bulkTaken = ticketBulkTakeByMe();
  var hist = function(t){ return (t.history || []).map(function(x){ return x.text; }).join(' | '); };
  var route = function(t){ var rl = t.routingLog || []; var last = rl.length ? rl[rl.length-1] : null; return { len: rl.length, assigneeId: last ? (last.assigneeId||'') : '', how: last ? (last.how||'') : '', actor: last ? (last.actor||'') : '', ts: last ? (last.ts||'') : '' }; };
  var detailHtml = ticketRoutingLogHtml(a);
  var roundTrip = normalizeTicket(JSON.parse(JSON.stringify(a)));
  var out = {
    myId: admin.accountId || '', myName: me ? me.name : '', otherId: other ? other.id : '', otherName: other ? other.name : '',
    takeA: takeA, takeB: takeB, takeC: takeC, takeD: takeD, takeE: takeE, bulkTaken: bulkTaken,
    aAssignee: a.assigneeId, aStatus: a.status, bAssignee: b.assigneeId, cAssignee: c.assigneeId,
    dAssignee: d.assigneeId, eAssignee: e.assigneeId, fAssignee: f.assigneeId, fStatus: f.status,
    gAssignee: g.assigneeId, gStatus: g.status, hAssignee: h.assigneeId, hStatus: h.status,
    aId: a.id, fId: f.id, gId: g.id,
    histA: hist(a), histB: hist(b), histC: hist(c), histD: hist(d), histE: hist(e), histF: hist(f), histG: hist(g), histH: hist(h),
    logCount: changeLog.length,
    toasts: window.__toasts.join(' | '),
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length,
    routeA: route(a), routeB: route(b), routeC: route(c), routeD: route(d),
    routeE: route(e), routeF: route(f), routeG: route(g), routeH: route(h),
    detailHasTake: detailHtml.indexOf('برداشتن تیکت توسط مسئول') >= 0,
    detailHasPrev: detailHtml.indexOf('قبلاً: «بدون مسئول»') >= 0,
    roundTripRouteLen: (roundTrip.routingLog || []).length,
    roundTripHow: ((roundTrip.routingLog || [])[0] || {}).how || ''
  };
  return JSON.stringify(out);
})()`);

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V649-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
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
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'), m587: cnt('v5.87-DELIVERY-SAVE-NOTIF'), m588: cnt('v5.88-AUDIT'), m589: cnt('v5.89-DELIVERY-TOGGLE-NOTIF'), m590: cnt('v5.90-DELIVERY-IMPORT-NOTIF'), m591: cnt('v5.91-AUDIT'), m592: cnt('v5.92-TRASH-RESTORE-DELIVERY-NOTIF'), m593: cnt('v5.93-TRASH-RESTORE-SERVER-NOTIF'), m594: cnt('v5.94-AUDIT'), m595: cnt('v5.95-TRASH-RESTORE-TASKTEMPLATE'), m596: cnt('v5.96-TRASH-RESTORE-NETEQ-NOTIF'), m597: cnt('v5.97-AUDIT'), m598: cnt('v5.98-TRASH-RESTORE-USER-NOTIF'), m599: cnt('v5.99-TRASH-RESTORE-PROJECT-NOTIF'), m600: cnt('v6.00-AUDIT'), m601: cnt('v6.01-TRASH-RESTORE-TASK-NOTIF'), m602: cnt('v6.02-TRASH-RESTORE-ENTRY-NOTIF'), m603: cnt('v6.03-AUDIT'), m604: cnt('v6.04-TRASH-RESTORE-LESSON-NOTIF'), m605: cnt('v6.05-TRASH-RESTORE-TASKTEMPLATE-NOTIF'), m606: cnt('v6.06-AUDIT'), m607: cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF'), m608: cnt('v6.08-TRASH-PURGE-NOTIF'), m609: cnt('v6.09-AUDIT'), m610: cnt('v6.10-TRASH-EMPTY-NOTIF'), m611: cnt('v6.11-TRASH-EXPIRE-NOTIF'), m612: cnt('v6.12-AUDIT'), m613: cnt('v6.13-TRASH-DELETE-NOTIF'), m614: cnt('v6.14-REFER-CHANGE-LOG'), m615: cnt('v6.15-AUDIT'), m616: cnt('v6.16-ABLAGH-CHANGE-LOG'), m617: cnt('v6.17-ABLAGH-CREATE-CHANGE-LOG'), m618: cnt('v6.18-AUDIT'), m619: cnt('v6.19-AI-COMMAND-CHANGE-LOG'), m620: cnt('v6.20-BULKAPPLY-STATUS-GUARD'), m621: cnt('v6.21-AUDIT'), m622: cnt('v6.22-BULKAPPLY-ROUTING-LOG'), m623: cnt('v6.23-REFER-ROUTING-LOG'), m624: cnt('v6.24-AUDIT'), m625: cnt('v6.25-UNIT-REASSIGN-ROUTING-LOG'), m626: cnt('v6.26-AI-TRIAGE-ROUTING-LOG'), m627: cnt('v6.27-AUDIT'), m628: cnt('v6.28-ABLAGH-ROUTING-LOG'), m629: cnt('v6.29-AUTOTICKET-ROUTING-LOG'), m630: cnt('v6.30-AUDIT'), m631: cnt('v6.31-FOLLOWUP-ROUTING-LOG'), m632: cnt('v6.32-SETUP-ROUTING-LOG'), m633: cnt('v6.33-AUDIT'), m634: cnt('v6.34-RESREQ-ROUTING-LOG'), m635: cnt('v6.35-ADTRANSFER-ROUTING-LOG'), m636: cnt('v6.36-AUDIT'), m637: cnt('v6.37-ABLAGH-CREATE-ROUTING-LOG'), m638: cnt('v6.38-AI-ASSIGN-ROUTING-LOG'), m639: cnt('v6.39-AUDIT'), m640: cnt('v6.40-AI-CREATE-ROUTING-LOG'), m641: cnt('v6.41-ESCALATE-REASON-ROUTING-LOG'), m642: cnt('v6.42-AUDIT'), m643: cnt('v6.43-BULKAPPLY-PREV-ASSIGNEE'), m644: cnt('v6.44-DETAIL-SAVE-ROUTING-LOG'), m645: cnt('v6.45-AUDIT'), m646: cnt('v6.46-UNIT-REASSIGN-ROUTING-LOG'), m647: cnt('v6.47-AI-TRIAGE-PREV-ASSIGNEE'), m648: cnt('v6.48-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1, m587: 1, m588: 0, m589: 1, m590: 1, m591: 0, m592: 1, m593: 1, m594: 0, m595: 1, m596: 1, m597: 0, m598: 1, m599: 1, m600: 0, m601: 1, m602: 1, m603: 0, m604: 1, m605: 1, m606: 0, m607: 1, m608: 1, m609: 0, m610: 1, m611: 1, m612: 0, m613: 1, m614: 1, m615: 0, m616: 1, m617: 1, m618: 0, m619: 1, m620: 1, m621: 0, m622: 1, m623: 0, m624: 0, m625: 1, m626: 1, m627: 0, m628: 0, m629: 1, m630: 0, m631: 1, m632: 1, m633: 0, m634: 1, m635: 1, m636: 0, m637: 0, m638: 0, m639: 0, m640: 0, m641: 1, m642: 0, m643: 1, m644: 1, m645: 0, m646: 1, m647: 1, m648: 0 };
  check('V649-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V649-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const marker = 'v6.49-TAKE-ROUTING-LOG';
  check('V649-0c marker once in template; take+buk take how name taker + قبلاً بدون مسئول (bulk دسته‌جمعی)', cnt(marker) === 1 && tpl.split("how: 'برداشتن تیکت توسط مسئول «' + ticketAssigneeName(t) + '» — قبلاً: «بدون مسئول»").length - 1 === 2 && tpl.indexOf("«بدون مسئول» (دسته‌جمعی)'") >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V649-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V649-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V649-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof ticketTakeByMe, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof ticketTakeByMe, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V649-4 ticketTakeByMe present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V649-5 THE BUG: single take A new->open, assignee me, routingLog how names taker + قبلاً بدون مسئول, actor+ts, history+notif', r.takeA === true && r.aAssignee === r.myId && r.aStatus === 'open' && r.routeA.len === 1 && r.routeA.assigneeId === r.myId && r.routeA.how.indexOf('برداشتن تیکت توسط مسئول «' + r.myName + '»') >= 0 && r.routeA.how.indexOf('قبلاً: «بدون مسئول»') >= 0 && r.routeA.actor !== '' && r.routeA.ts !== '' && r.histA.indexOf('تیکت را برداشت') >= 0 && r.notifs.indexOf('ticket:' + r.aId + ':') >= 0, JSON.stringify(r));
  check('V649-6 THE BUG: bulk take F+G (2 taken), how names taker + قبلاً بدون مسئول + دسته‌جمعی, G new->open, history+notif each', r.bulkTaken === 2 && r.fAssignee === r.myId && r.gAssignee === r.myId && r.gStatus === 'open' && r.routeF.len === 1 && r.routeG.len === 1 && r.routeF.how.indexOf('برداشتن تیکت توسط مسئول «' + r.myName + '»') >= 0 && r.routeF.how.indexOf('قبلاً: «بدون مسئول» (دسته‌جمعی)') >= 0 && r.routeG.how.indexOf('قبلاً: «بدون مسئول» (دسته‌جمعی)') >= 0 && r.histF.indexOf('دسته‌جمعی') >= 0 && r.histG.indexOf('دسته‌جمعی') >= 0 && r.notifs.indexOf('ticket:' + r.fId + ':') >= 0 && r.notifs.indexOf('ticket:' + r.gId + ':') >= 0, JSON.stringify(r));
  check('V649-7 regression: assigned B, resolved C, archived D, merged E single takes refused (unchanged, no history/routingLog); closed H skipped by bulk', r.takeB === false && r.takeC === false && r.takeD === false && r.takeE === false && r.bAssignee === r.otherId && r.cAssignee === '' && r.dAssignee === '' && r.eAssignee === '' && r.routeB.len === 0 && r.routeC.len === 0 && r.routeD.len === 0 && r.routeE.len === 0 && r.histB === '' && r.histC === '' && r.histD === '' && r.histE === '' && r.hAssignee === '' && r.hStatus === 'closed' && r.routeH.len === 0 && r.histH === '', JSON.stringify(r));
  check('V649-8 THE BUG: detail routing log shows taker + قبلاً بدون مسئول; how survives JSON round-trip; 3 notifs, 3 log entries (A,F,G only)', r.detailHasTake === true && r.detailHasPrev === true && r.roundTripRouteLen === 1 && r.roundTripHow.indexOf('قبلاً: «بدون مسئول»') >= 0 && r.notifCount === 3 && r.notifVisibleCount === 3 && r.logCount === 3, JSON.stringify(r));
  check('V649-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
