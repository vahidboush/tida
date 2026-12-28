// check-v625.js — v6.25 driver (marker v6.25-UNIT-REASSIGN-ROUTING-LOG):
// reassignTicketsForUser (requester unit change -> round-robin move
// of their open tickets) recorded ticketHist + logChange (v5.11) +
// pushNotif (v5.65) but never appended a routingLog entry — unlike
// its sisters take, bulkApply reassignment (v6.22), refer (v6.23),
// detail-save reassignment and escalation, which all record
// {ts, actor, how, assigneeId}. So the detail drawer's routing log
// (ticketRoutingLogHtml) silently missed unit-change reassignments.
// Fix: only the moved branch (next && next !== t.assigneeId) appends
// the same entry (how: تغییر واحد درخواست‌کننده به «unit» — تخصیص
// چرخشی به «name»); same-operator/no-operator keep branches and
// resolved/closed/archived/merged/other-requester tickets get none.
// Driven live like v565: roster scopes pinned for a deterministic
// round-robin, fixtures + reassignTicketsForUser twice.
// Pre-fix: V625-0c/5/6/8 fail (routingLen 0). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.24 pre, 6.25 post).
// Writes v625-results.json + v625-console.log
// Usage: EXPECTED_VER=6.25 bash v2/driver/run-one.sh v625 check-v625.js profile-v625
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v625');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.24';
const LOG = OUT + '/v625-console.log';
const JSON_OUT = OUT + '/v625-results.json';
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
// Local-only scenario: roster scopes pinned for a deterministic
// round-robin, moved/resolved/closed/archived/merged/other-requester/
// keep fixtures, reassignTicketsForUser twice, report state.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  users = [];
  stats.rrPointer = {};
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V625') === 0; });
  var UNIT = 'واحد تازه ۶۲۵';
  var ops = (admin.roster || []).filter(function(r){
    var role = roleById(r.roleId || 'role-op');
    return role && role.level === 'op' && (r.roleId || '') !== 'role-guest';
  }).sort(function(a, b){ return a.id.localeCompare(b.id); });
  var opA = ops[0], opB = ops[1];
  (admin.roster || []).forEach(function(r){
    r.scopes = (r.id === opA.id || r.id === opB.id) ? [UNIT] : ['واحد دیگر ۶۲۵'];
  });
  var cat = ticketCats[0];
  var mk = function(id, code, extra){
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { t = normalizeTicket(Object.assign({ id: id, code: code, title: 'ZZتغییرواحد ' + code, status: 'open', requesterId: 'REQ-V625', assigneeId: opA.id, categoryId: cat.id, topicId: '', priority: 'medium', messages: [], history: [] }, extra || {})); tickets.push(t); }
    t.history = [];
    t.routingLog = [];
    t.status = (extra && extra.status) || 'open';
    t.requesterId = (extra && extra.requesterId) || 'REQ-V625';
    t.assigneeId = (extra && extra.assigneeId) || opA.id;
    t.archived = !!(extra && extra.archived);
    t.mergedInto = (extra && extra.mergedInto) || '';
    return t;
  };
  var a = mk('T-V625-A', 'T-625-A', { assigneeId: opB.id });
  var b = mk('T-V625-B', 'T-625-B', { status: 'pending', assigneeId: opA.id });
  var c = mk('T-V625-C', 'T-625-C', { status: 'resolved', assigneeId: opB.id });
  var d = mk('T-V625-D', 'T-625-D', { status: 'closed', assigneeId: opB.id });
  var e = mk('T-V625-E', 'T-625-E', { archived: true, assigneeId: opB.id });
  var f = mk('T-V625-F', 'T-625-F', { mergedInto: 'T-V625-A', assigneeId: opB.id });
  var g = mk('T-V625-G', 'T-625-G', { requesterId: 'REQ-OTHER-V625', assigneeId: opB.id });
  var h = mk('T-V625-H', 'T-625-H', { assigneeId: opA.id });
  var i2 = mk('T-V625-I', 'T-625-I', { requesterId: 'REQ2-V625', assigneeId: opA.id });
  var n1 = reassignTicketsForUser('REQ-V625', UNIT);
  var afterFirst = notifs.length;
  var n2 = reassignTicketsForUser('REQ2-V625', 'واحد بی‌راهبر ۶۲۵');
  var hist = function(t){ return (t.history || []).map(function(x){ return x.text; }).join(' | '); };
  var route = function(t){ var rl = t.routingLog || []; var last = rl.length ? rl[rl.length-1] : null; return { len: rl.length, assigneeId: last ? (last.assigneeId||'') : '', how: last ? (last.how||'') : '', actor: last ? (last.actor||'') : '', ts: last ? (last.ts||'') : '' }; };
  var detailHtml = ticketRoutingLogHtml(a);
  var roundTrip = normalizeTicket(JSON.parse(JSON.stringify(a)));
  var out = {
    unit: UNIT, opA: opA.id, opB: opB.id, opAName: opA.name, opBName: opB.name,
    n1: n1, n2: n2, afterFirst: afterFirst,
    aAssignee: a.assigneeId, bAssignee: b.assigneeId, cAssignee: c.assigneeId,
    dAssignee: d.assigneeId, eAssignee: e.assigneeId, fAssignee: f.assigneeId,
    gAssignee: g.assigneeId, hAssignee: h.assigneeId, iAssignee: i2.assigneeId,
    aCode: a.code, bCode: b.code, aId: a.id, bId: b.id,
    histA: hist(a), histB: hist(b), histC: hist(c), histD: hist(d),
    histE: hist(e), histF: hist(f), histG: hist(g), histH: hist(h), histI: hist(i2),
    logCount: changeLog.length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length,
    routeA: route(a), routeB: route(b), routeC: route(c), routeD: route(d),
    routeE: route(e), routeF: route(f), routeG: route(g), routeH: route(h), routeI: route(i2),
    detailHasUnit: detailHtml.indexOf('تغییر واحد درخواست‌کننده') >= 0,
    detailHasOpA: detailHtml.indexOf(opA.name) >= 0,
    roundTripRouteLen: (roundTrip.routingLog || []).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V625-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v6.25-UNIT-REASSIGN-ROUTING-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'), m587: cnt('v5.87-DELIVERY-SAVE-NOTIF'), m588: cnt('v5.88-AUDIT'), m589: cnt('v5.89-DELIVERY-TOGGLE-NOTIF'), m590: cnt('v5.90-DELIVERY-IMPORT-NOTIF'), m591: cnt('v5.91-AUDIT'), m592: cnt('v5.92-TRASH-RESTORE-DELIVERY-NOTIF'), m593: cnt('v5.93-TRASH-RESTORE-SERVER-NOTIF'), m594: cnt('v5.94-AUDIT'), m595: cnt('v5.95-TRASH-RESTORE-TASKTEMPLATE'), m596: cnt('v5.96-TRASH-RESTORE-NETEQ-NOTIF'), m597: cnt('v5.97-AUDIT'), m598: cnt('v5.98-TRASH-RESTORE-USER-NOTIF'), m599: cnt('v5.99-TRASH-RESTORE-PROJECT-NOTIF'), m600: cnt('v6.00-AUDIT'), m601: cnt('v6.01-TRASH-RESTORE-TASK-NOTIF'), m602: cnt('v6.02-TRASH-RESTORE-ENTRY-NOTIF'), m603: cnt('v6.03-AUDIT'), m604: cnt('v6.04-TRASH-RESTORE-LESSON-NOTIF'), m605: cnt('v6.05-TRASH-RESTORE-TASKTEMPLATE-NOTIF'), m606: cnt('v6.06-AUDIT'), m607: cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF'), m608: cnt('v6.08-TRASH-PURGE-NOTIF'), m609: cnt('v6.09-AUDIT'), m610: cnt('v6.10-TRASH-EMPTY-NOTIF'), m611: cnt('v6.11-TRASH-EXPIRE-NOTIF'), m612: cnt('v6.12-AUDIT'), m613: cnt('v6.13-TRASH-DELETE-NOTIF'), m614: cnt('v6.14-REFER-CHANGE-LOG'), m615: cnt('v6.15-AUDIT'), m616: cnt('v6.16-ABLAGH-CHANGE-LOG'), m617: cnt('v6.17-ABLAGH-CREATE-CHANGE-LOG'), m618: cnt('v6.18-AUDIT'), m619: cnt('v6.19-AI-COMMAND-CHANGE-LOG'), m620: cnt('v6.20-BULKAPPLY-STATUS-GUARD'), m621: cnt('v6.21-AUDIT'), m622: cnt('v6.22-BULKAPPLY-ROUTING-LOG'), m623: cnt('v6.23-REFER-ROUTING-LOG'), m624: cnt('v6.24-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1, m587: 1, m588: 0, m589: 1, m590: 1, m591: 0, m592: 1, m593: 1, m594: 0, m595: 1, m596: 1, m597: 0, m598: 1, m599: 1, m600: 0, m601: 1, m602: 1, m603: 0, m604: 1, m605: 1, m606: 0, m607: 1, m608: 1, m609: 0, m610: 1, m611: 1, m612: 0, m613: 1, m614: 1, m615: 0, m616: 1, m617: 1, m618: 0, m619: 1, m620: 1, m621: 0, m622: 1, m623: 0, m624: 0 };
  check('V625-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V625-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function reassignTicketsForUser(');
  const j = tpl.indexOf('function sendTicketMessage(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V625-0c marker v6.25-UNIT-REASSIGN-ROUTING-LOG once in template, inside reassignTicketsForUser (routingLog concat, how تغییر واحد درخواست‌کننده)', cnt(marker) === 1 && slice.indexOf(marker) >= 0 && slice.indexOf('t.routingLog = (t.routingLog || []).concat') >= 0 && slice.indexOf('تغییر واحد درخواست‌کننده به') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V625-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V625-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V625-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof reassignTicketsForUser, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof reassignTicketsForUser, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V625-4 reassignTicketsForUser present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V625-5 THE BUG: open ticket A moves opB -> opA on requester unit change and appends one routingLog entry (assigneeId=opA, how names new unit + round-robin to opA, actor+ts set) + notif', r.n1 === 2 && r.aAssignee === r.opA && r.routeA.len === 1 && r.routeA.assigneeId === r.opA && r.routeA.how.indexOf('تغییر واحد درخواست‌کننده به «' + r.unit + '»') >= 0 && r.routeA.how.indexOf('تخصیص چرخشی به «' + r.opAName + '»') >= 0 && r.routeA.actor !== '' && r.routeA.ts !== '' && r.afterFirst === 3 && r.notifs.indexOf('ticket:' + r.aId + ':') >= 0, JSON.stringify(r));
  check('V625-6 THE BUG: pending ticket B moves opA -> opB on requester unit change and appends one routingLog entry (assigneeId=opB, how names new unit + round-robin to opB)', r.bAssignee === r.opB && r.routeB.len === 1 && r.routeB.assigneeId === r.opB && r.routeB.how.indexOf('تغییر واحد درخواست‌کننده به «' + r.unit + '»') >= 0 && r.routeB.how.indexOf('تخصیص چرخشی به «' + r.opBName + '»') >= 0 && r.routeB.actor !== '' && r.routeB.ts !== '', JSON.stringify(r));
  check('V625-7 resolved, closed, archived, merged and other-requester tickets stay untouched, gain no history and no routingLog entry', r.cAssignee === r.opB && r.dAssignee === r.opB && r.eAssignee === r.opB && r.fAssignee === r.opB && r.gAssignee === r.opB && r.histC === '' && r.histD === '' && r.histE === '' && r.histF === '' && r.histG === '' && r.routeC.len === 0 && r.routeD.len === 0 && r.routeE.len === 0 && r.routeF.len === 0 && r.routeG.len === 0, JSON.stringify(r));
  check('V625-8 THE BUG: same-operator and no-operator keep branches keep assignee + history + notif but append NO routingLog entry; detail routing log shows the unit-change entry; routingLog survives JSON round-trip; 4 notifs, 4 log entries', r.n2 === 0 && r.hAssignee === r.opA && r.iAssignee === r.opA && r.routeH.len === 0 && r.routeI.len === 0 && r.histH.indexOf('مسئول همان') >= 0 && r.histI.indexOf('راهبری برای واحد تازه پیدا نشد') >= 0 && r.detailHasUnit === true && r.detailHasOpA === true && r.roundTripRouteLen === 1 && r.notifCount === 4 && r.notifVisibleCount === 4 && r.logCount === 4 && r.histA.indexOf('تخصیص چرخشی به') >= 0 && r.histB.indexOf('تخصیص چرخشی به') >= 0, JSON.stringify(r));
  check('V625-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
