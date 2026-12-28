// check-v628.js — v6.28 driver (marker v6.28-ABLAGH-ROUTING-LOG):
// ablaghCreateLocked reassigns the person's open tickets to the new
// unit's راهبر (ouChanged/createdUser -> ablaghRRPick) and recorded
// assigneeId + history but never appended a routingLog entry —
// unlike its sisters take, bulkApply (v6.22), refer (v6.23),
// client unit-change (v6.25), AI triage (v6.26), detail-save and
// escalation, which all record {ts, actor, how, assigneeId}. The
// loop also had no archived/merged guard, so an archived open
// ticket / merged duplicate was moved too. Fix: routingLog entry
// on the moved branch only + archived/merged skip. Skipped tickets
// (transfer-notice, unassigned, same راهبر, non-راهبر assignee,
// non-open, other requester) get none. Driven live: fixtures saved
// to the real server, then POST /api/ablagh as sup.
// Pre-fix: V628-0c/5/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.27 pre, 6.28 post).
// Writes v628-results.json + v628-console.log
// Usage: EXPECTED_VER=6.28 bash v2/driver/run-one.sh v628 check-v628.js profile-v628
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v628');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.27';
const LOG = OUT + '/v628-console.log';
const JSON_OUT = OUT + '/v628-results.json';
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
async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    var rl=t.routingLog||[];
    var last=rl.length?rl[rl.length-1]:null;
    return JSON.stringify({found:true, status:t.status, assigneeId:t.assigneeId||'', archived:!!t.archived, mergedInto:t.mergedInto||'',
      hist:(t.history||[]).map(h=>h.text).join(' | '), routingLen:rl.length,
      lastRouting:last?{assigneeId:last.assigneeId||'', how:last.how||'', actor:last.actor||'', ts:last.ts||''}:null});
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V628-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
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
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'), m568: cnt('v5.68-UNARCHIVE-NOTIF'), m569: cnt('v5.69-AI-TRIAGE-NOTIF'), m570: cnt('v5.70-AUDIT'), m571: cnt('v5.71-UNIT-KEEP-NOTIF'), m572: cnt('v5.72-REFER-NOTIF'), m573: cnt('v5.73-AUDIT'), m574: cnt('v5.74-ABLAGH-NOTIF'), m575: cnt('v5.75-TIMELINE-ABLAGH-NOTIF'), m576: cnt('v5.76-AUDIT'), m577: cnt('v5.77-TRASH-RESTORE-TICKET-NOTIF'), m578: cnt('v5.78-ABLAGH-CREATE-NOTIF'), m579: cnt('v5.79-AUDIT'), m580: cnt('v5.80-AI-COMMAND-TICKET-NOTIF'), m581: cnt('v5.81-IMPORT-TICKET-NOTIF'), m582: cnt('v5.82-AUDIT'), m583: cnt('v5.83-SERVER-RECOVERY-NOTIF'), m584: cnt('v5.84-REVIEW-APPLY-NOTIF'), m585: cnt('v5.85-AUDIT'), m586: cnt('v5.86-ASSET-ITEM-NOTIF'), m587: cnt('v5.87-DELIVERY-SAVE-NOTIF'), m588: cnt('v5.88-AUDIT'), m589: cnt('v5.89-DELIVERY-TOGGLE-NOTIF'), m590: cnt('v5.90-DELIVERY-IMPORT-NOTIF'), m591: cnt('v5.91-AUDIT'), m592: cnt('v5.92-TRASH-RESTORE-DELIVERY-NOTIF'), m593: cnt('v5.93-TRASH-RESTORE-SERVER-NOTIF'), m594: cnt('v5.94-AUDIT'), m595: cnt('v5.95-TRASH-RESTORE-TASKTEMPLATE'), m596: cnt('v5.96-TRASH-RESTORE-NETEQ-NOTIF'), m597: cnt('v5.97-AUDIT'), m598: cnt('v5.98-TRASH-RESTORE-USER-NOTIF'), m599: cnt('v5.99-TRASH-RESTORE-PROJECT-NOTIF'), m600: cnt('v6.00-AUDIT'), m601: cnt('v6.01-TRASH-RESTORE-TASK-NOTIF'), m602: cnt('v6.02-TRASH-RESTORE-ENTRY-NOTIF'), m603: cnt('v6.03-AUDIT'), m604: cnt('v6.04-TRASH-RESTORE-LESSON-NOTIF'), m605: cnt('v6.05-TRASH-RESTORE-TASKTEMPLATE-NOTIF'), m606: cnt('v6.06-AUDIT'), m607: cnt('v6.07-TRASH-RESTORE-ROSTER-NOTIF'), m608: cnt('v6.08-TRASH-PURGE-NOTIF'), m609: cnt('v6.09-AUDIT'), m610: cnt('v6.10-TRASH-EMPTY-NOTIF'), m611: cnt('v6.11-TRASH-EXPIRE-NOTIF'), m612: cnt('v6.12-AUDIT'), m613: cnt('v6.13-TRASH-DELETE-NOTIF'), m614: cnt('v6.14-REFER-CHANGE-LOG'), m615: cnt('v6.15-AUDIT'), m616: cnt('v6.16-ABLAGH-CHANGE-LOG'), m617: cnt('v6.17-ABLAGH-CREATE-CHANGE-LOG'), m618: cnt('v6.18-AUDIT'), m619: cnt('v6.19-AI-COMMAND-CHANGE-LOG'), m620: cnt('v6.20-BULKAPPLY-STATUS-GUARD'), m621: cnt('v6.21-AUDIT'), m622: cnt('v6.22-BULKAPPLY-ROUTING-LOG'), m623: cnt('v6.23-REFER-ROUTING-LOG'), m624: cnt('v6.24-AUDIT'), m625: cnt('v6.25-UNIT-REASSIGN-ROUTING-LOG'), m626: cnt('v6.26-AI-TRIAGE-ROUTING-LOG'), m627: cnt('v6.27-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0, m568: 1, m569: 1, m570: 0, m571: 1, m572: 1, m573: 0, m574: 1, m575: 1, m576: 0, m577: 1, m578: 1, m579: 0, m580: 1, m581: 1, m582: 0, m583: 1, m584: 1, m585: 0, m586: 1, m587: 1, m588: 0, m589: 1, m590: 1, m591: 0, m592: 1, m593: 1, m594: 0, m595: 1, m596: 1, m597: 0, m598: 1, m599: 1, m600: 0, m601: 1, m602: 1, m603: 0, m604: 1, m605: 1, m606: 0, m607: 1, m608: 1, m609: 0, m610: 1, m611: 1, m612: 0, m613: 1, m614: 1, m615: 0, m616: 1, m617: 1, m618: 0, m619: 1, m620: 1, m621: 0, m622: 1, m623: 0, m624: 0, m625: 1, m626: 1, m627: 0 };
  check('V628-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V628-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const ablaghGo = fs.readFileSync(path.join(__dirname, '..', 'work', 'ablagh.go'), 'utf8');
  const marker = 'v6.28-ABLAGH-ROUTING-LOG';
  check('V628-0c marker v6.28-ABLAGH-ROUTING-LOG once in ablagh.go; reassignment appends routingLog + archived/merged guard', ablaghGo.split(marker).length - 1 === 1 && ablaghGo.indexOf('m["routingLog"]') >= 0 && ablaghGo.indexOf('m["archived"].(bool)') >= 0, 'markerAblaghGo=' + (ablaghGo.split(marker).length - 1));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V628-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V628-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V628-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var ops = (admin.roster || []).filter(r => r.roleId === 'role-op').slice().sort((a,b)=>a.id<b.id?-1:1);
    var rrPick = function(unit){ for (var i=0;i<ops.length;i++){ var sc=ops[i].scopes||[]; if(!sc.length || !unit || sc.indexOf(unit)>=0) return ops[i]; } return null; };
    var user = users.find(x => x.nationalId && String(x.nationalId).replace(/[^0-9]/g,'').length===10 && x.unit && (!x.ou || x.ou===x.unit) && x.firstName && x.lastName);
    var otherUser = users.find(x => user && x.id !== user.id);
    var units = [];
    (admin.roster||[]).forEach(r=>(r.scopes||[]).forEach(s=>{ if(units.indexOf(s)<0) units.push(s); }));
    users.forEach(x=>{ if(x.unit && units.indexOf(x.unit)<0) units.push(x.unit); });
    units.push('واحد مقصد ۶۲۸');
    var newUnit='', rr=null;
    for (var i=0;i<units.length;i++){ if(!user || units[i]===user.unit) continue; var p=rrPick(units[i]); if(p){ newUnit=units[i]; rr=p; break; } }
    var oldOp = ops.find(r => rr && r.id !== rr.id);
    var expert = (admin.roster || []).find(r => r.roleId && r.roleId !== 'role-op' && r.roleId !== 'role-sup' && r.roleId !== 'role-guest');
    var accesses = user ? (user.accesses||[]).filter(a=>a.checked).map(a=>a.key) : [];
    return JSON.stringify({ userId: user?user.id:'', nid: user?String(user.nationalId).replace(/[^0-9]/g,''):'', firstName: user?user.firstName:'', lastName: user?user.lastName:'', post: user?(user.post||''):'', office: user?(user.office||''):'', oldUnit: user?user.unit:'', otherUserId: otherUser?otherUser.id:'', newUnit: newUnit, rrId: rr?rr.id:'', rrName: rr?rr.name:'', oldOpId: oldOp?oldOp.id:'', oldOpName: oldOp?oldOp.name:'', expertId: expert?expert.id:'', expertName: expert?expert.name:'', accesses: accesses });
  })()`);
  check('V628-4 fixtures planned: person with nationalId+unit, destination unit with a راهبر distinct from old assignee, expert present', fx.userId !== '' && fx.newUnit !== '' && fx.newUnit !== fx.oldUnit && fx.rrId !== '' && fx.oldOpId !== '' && fx.rrId !== fx.oldOpId && fx.expertId !== '' && fx.otherUserId !== '', JSON.stringify(fx));
  if (!fx.userId || !fx.rrId || !fx.oldOpId) return;
  await ev(`(function(){
    var mk = function(id, extra){
      var t = tickets.find(function(x){ return x.id===id; });
      if (!t) { t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v628 (' + id + ')', desc: 'فیکسچر درایور v628', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(fx.userId)}, assigneeId: ${J(fx.oldOpId)}, createdAt: new Date().toISOString() }); tickets.push(t); }
      t.status='open'; t.requesterId=${J(fx.userId)}; t.assigneeId=${J(fx.oldOpId)}; t.origin='manual'; t.archived=false; t.mergedInto=''; t.routingLog=[]; t.history=[]; t.solution='';
      Object.assign(t, extra || {});
      return t;
    };
    mk('T-V628-A', {});
    mk('T-V628-B', { assigneeId: ${J(fx.rrId)} });
    mk('T-V628-C', { assigneeId: '' });
    mk('T-V628-D', { assigneeId: ${J(fx.expertId)} });
    mk('T-V628-E', { status: 'closed', solution: 'راه‌حل قبلی' });
    mk('T-V628-F', { origin: 'transfer-notice' });
    mk('T-V628-G', { archived: true });
    mk('T-V628-H', { mergedInto: 'T-V628-A' });
    mk('T-V628-I', { requesterId: ${J(fx.otherUserId)} });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const number = '۶۲۸-' + Date.now();
  const post = await evj(`(async function(){
    var r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number: ${J(number)}, date: '۱۴۰۵/۱۰/۰۷', nationalId: ${J(fx.nid)}, firstName: ${J(fx.firstName)}, lastName: ${J(fx.lastName)}, newPost: ${J(fx.post)}, newPostName: ${J(fx.post)}, unit: ${J(fx.newUnit)}, office: ${J(fx.office)}, ou: ${J(fx.newUnit)}, action: 'update', accesses: ${J(fx.accesses)} }) }, 10000);
    return JSON.stringify({ status: r.status, ok: !!(r.data && r.data.ok), reassigned: r.data ? r.data.reassigned : -1, createdUser: r.data ? !!r.data.createdUser : null, personId: r.data ? (r.data.personId||'') : '', tickets: r.data && r.data.tickets ? r.data.tickets.length : -1, err: r.data ? (r.data.error||'') : '' });
  })()`);
  await sleep(800);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const A = await ticketState('T-V628-A');
  check('V628-5 THE BUG: ablagh unit-change moves open ticket oldOp->new راهبر and appends one routingLog entry (assigneeId=rr, how names ablagh+unit+rr, actor+ts set) + history', post.ok === true && post.createdUser === false && A.assigneeId === fx.rrId && A.routingLen === 1 && A.lastRouting && A.lastRouting.assigneeId === fx.rrId && A.lastRouting.how.indexOf('ابلاغ ' + number) >= 0 && A.lastRouting.how.indexOf(fx.newUnit) >= 0 && A.lastRouting.how.indexOf(fx.rrName) >= 0 && A.lastRouting.actor !== '' && A.lastRouting.ts !== '' && A.hist.indexOf('منتقل شد') >= 0, JSON.stringify({ post: post, A: A }));
  const B = await ticketState('T-V628-B'), C = await ticketState('T-V628-C'), D = await ticketState('T-V628-D'), E = await ticketState('T-V628-E'), F = await ticketState('T-V628-F'), I = await ticketState('T-V628-I');
  check('V628-6 skipped tickets untouched, no routingLog: same-راهبر, unassigned, expert assignee, closed, transfer-notice, other requester', B.assigneeId === fx.rrId && C.assigneeId === '' && D.assigneeId === fx.expertId && E.assigneeId === fx.oldOpId && E.status === 'closed' && F.assigneeId === fx.oldOpId && I.assigneeId === fx.oldOpId && [B,C,D,E,F,I].every(t => t.routingLen === 0), JSON.stringify({ B:B, C:C, D:D, E:E, F:F, I:I }));
  const G = await ticketState('T-V628-G'), H = await ticketState('T-V628-H');
  check('V628-7 THE BUG: archived and merged open tickets are NOT moved by the ablagh reassignment (assignee stays oldOp, no routingLog/history)', G.assigneeId === fx.oldOpId && H.assigneeId === fx.oldOpId && G.routingLen === 0 && H.routingLen === 0 && G.hist.indexOf('منتقل شد') < 0 && H.hist.indexOf('منتقل شد') < 0, JSON.stringify({ G:G, H:H }));
  const detail = await evj(`(function(){
    var t = tickets.find(x=>x.id==='T-V628-A');
    var html = ticketRoutingLogHtml(t);
    var u = users.find(x=>x.id===${J(fx.userId)});
    return JSON.stringify({ hasAblagh: html.indexOf('ابلاغ') >= 0, hasRr: html.indexOf(${J(fx.rrName)}) >= 0, unit: u ? (u.unit||'') : '' });
  })()`);
  check('V628-8 THE BUG: detail routing log shows the ablagh entry; reassigned count is exactly 1; person unit updated to destination', detail.hasAblagh === true && detail.hasRr === true && post.reassigned === 1 && detail.unit === fx.newUnit, JSON.stringify({ detail: detail, post: post }));
  check('V628-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
