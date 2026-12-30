// check-v653.js — v6.53 driver (marker v6.53-ABLAGH-PREV-ASSIGNEE):
// ablagh unit-change reassignment routingLog how (v6.28) named only
// unit + new راهبر, never who held the ticket before (history did) —
// unlike escalate v6.41, bulkApply v6.43, detail-save v6.44,
// unit-change v6.46, AI triage v6.47, take v6.49, refer v6.50,
// AI assign v6.52. Fix: how appends '— قبلاً: «oldName»' in
// v2/work/ablagh.go (oldName already computed). Fixtures A-I from
// v628. Pre-fix: V653-0c/5/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (6.52 pre, 6.53 post).
// Usage: EXPECTED_VER=6.53 bash v2/driver/run-one.sh v653 check-v653.js profile-v653
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v653');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '6.52';
const LOG = OUT + '/v653-console.log';
const JSON_OUT = OUT + '/v653-results.json';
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
  if (!SRV) { check('V653-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const cnt = m => tpl.split(m).length - 1;
  check('V653-0 built HTML shows ' + EXPECTED_VER, built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0, EXPECTED_VER);
  check('V653-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const ablaghGo = fs.readFileSync(path.join(__dirname, '..', 'work', 'ablagh.go'), 'utf8');
  const marker = 'v6.53-ABLAGH-PREV-ASSIGNEE';
  check('V653-0c marker v6.53-ABLAGH-PREV-ASSIGNEE once in ablagh.go; how appends previous assignee', ablaghGo.split(marker).length - 1 === 1 && ablaghGo.indexOf('» — قبلاً: «" + oldName + "»') >= 0, 'markerAblaghGo=' + (ablaghGo.split(marker).length - 1));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V653-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V653-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V653-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var ops = (admin.roster || []).filter(r => r.roleId === 'role-op').slice().sort((a,b)=>a.id<b.id?-1:1);
    var rrPick = function(unit){ for (var i=0;i<ops.length;i++){ var sc=ops[i].scopes||[]; if(!sc.length || !unit || sc.indexOf(unit)>=0) return ops[i]; } return null; };
    var user = users.find(x => x.nationalId && String(x.nationalId).replace(/[^0-9]/g,'').length===10 && x.unit && (!x.ou || x.ou===x.unit) && x.firstName && x.lastName);
    var otherUser = users.find(x => user && x.id !== user.id);
    var units = [];
    (admin.roster||[]).forEach(r=>(r.scopes||[]).forEach(s=>{ if(units.indexOf(s)<0) units.push(s); }));
    users.forEach(x=>{ if(x.unit && units.indexOf(x.unit)<0) units.push(x.unit); });
    units.push('واحد مقصد ۶۵۳');
    var newUnit='', rr=null;
    for (var i=0;i<units.length;i++){ if(!user || units[i]===user.unit) continue; var p=rrPick(units[i]); if(p){ newUnit=units[i]; rr=p; break; } }
    var oldOp = ops.find(r => rr && r.id !== rr.id);
    var expert = (admin.roster || []).find(r => r.roleId && r.roleId !== 'role-op' && r.roleId !== 'role-sup' && r.roleId !== 'role-guest');
    var accesses = user ? (user.accesses||[]).filter(a=>a.checked).map(a=>a.key) : [];
    return JSON.stringify({ userId: user?user.id:'', nid: user?String(user.nationalId).replace(/[^0-9]/g,''):'', firstName: user?user.firstName:'', lastName: user?user.lastName:'', post: user?(user.post||''):'', office: user?(user.office||''):'', oldUnit: user?user.unit:'', otherUserId: otherUser?otherUser.id:'', newUnit: newUnit, rrId: rr?rr.id:'', rrName: rr?rr.name:'', oldOpId: oldOp?oldOp.id:'', oldOpName: oldOp?oldOp.name:'', expertId: expert?expert.id:'', expertName: expert?expert.name:'', accesses: accesses });
  })()`);
  check('V653-4 fixtures planned: person with nationalId+unit, destination unit with a راهبر distinct from old assignee, expert present', fx.userId !== '' && fx.newUnit !== '' && fx.newUnit !== fx.oldUnit && fx.rrId !== '' && fx.oldOpId !== '' && fx.rrId !== fx.oldOpId && fx.expertId !== '' && fx.otherUserId !== '', JSON.stringify(fx));
  if (!fx.userId || !fx.rrId || !fx.oldOpId) return;
  await ev(`(function(){
    var mk = function(id, extra){
      var t = tickets.find(function(x){ return x.id===id; });
      if (!t) { t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v653 (' + id + ')', desc: 'فیکسچر درایور v653', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(fx.userId)}, assigneeId: ${J(fx.oldOpId)}, createdAt: new Date().toISOString() }); tickets.push(t); }
      t.status='open'; t.requesterId=${J(fx.userId)}; t.assigneeId=${J(fx.oldOpId)}; t.origin='manual'; t.archived=false; t.mergedInto=''; t.routingLog=[]; t.history=[]; t.solution='';
      Object.assign(t, extra || {});
      return t;
    };
    mk('T-V653-A', {});
    mk('T-V653-B', { assigneeId: ${J(fx.rrId)} });
    mk('T-V653-C', { assigneeId: '' });
    mk('T-V653-D', { assigneeId: ${J(fx.expertId)} });
    mk('T-V653-E', { status: 'closed', solution: 'راه‌حل قبلی' });
    mk('T-V653-F', { origin: 'transfer-notice' });
    mk('T-V653-G', { archived: true });
    mk('T-V653-H', { mergedInto: 'T-V653-A' });
    mk('T-V653-I', { requesterId: ${J(fx.otherUserId)} });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const number = '۶۵۳-' + Date.now();
  const post = await evj(`(async function(){
    var r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number: ${J(number)}, date: '۱۴۰۵/۱۰/۰۷', nationalId: ${J(fx.nid)}, firstName: ${J(fx.firstName)}, lastName: ${J(fx.lastName)}, newPost: ${J(fx.post)}, newPostName: ${J(fx.post)}, unit: ${J(fx.newUnit)}, office: ${J(fx.office)}, ou: ${J(fx.newUnit)}, action: 'update', accesses: ${J(fx.accesses)} }) }, 10000);
    return JSON.stringify({ status: r.status, ok: !!(r.data && r.data.ok), reassigned: r.data ? r.data.reassigned : -1, createdUser: r.data ? !!r.data.createdUser : null, personId: r.data ? (r.data.personId||'') : '', tickets: r.data && r.data.tickets ? r.data.tickets.length : -1, err: r.data ? (r.data.error||'') : '' });
  })()`);
  await sleep(800);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const A = await ticketState('T-V653-A');
  check('V653-5 THE BUG: ablagh unit-change moves open ticket oldOp->new راهبر and appends one routingLog entry (assigneeId=rr, how names ablagh+unit+rr+previous assignee (قبلاً), actor+ts set) + history', post.ok === true && post.createdUser === false && A.assigneeId === fx.rrId && A.routingLen === 1 && A.lastRouting && A.lastRouting.assigneeId === fx.rrId && A.lastRouting.how.indexOf('ابلاغ ' + number) >= 0 && A.lastRouting.how.indexOf(fx.newUnit) >= 0 && A.lastRouting.how.indexOf(fx.rrName) >= 0 && A.lastRouting.how.indexOf('— قبلاً: «' + fx.oldOpName + '»') >= 0 && A.lastRouting.actor !== '' && A.lastRouting.ts !== '' && A.hist.indexOf('منتقل شد') >= 0, JSON.stringify({ post: post, A: A }));
  const B = await ticketState('T-V653-B'), C = await ticketState('T-V653-C'), D = await ticketState('T-V653-D'), E = await ticketState('T-V653-E'), F = await ticketState('T-V653-F'), I = await ticketState('T-V653-I');
  check('V653-6 skipped tickets untouched, no routingLog: same-راهبر, unassigned, expert assignee, closed, transfer-notice, other requester', B.assigneeId === fx.rrId && C.assigneeId === '' && D.assigneeId === fx.expertId && E.assigneeId === fx.oldOpId && E.status === 'closed' && F.assigneeId === fx.oldOpId && I.assigneeId === fx.oldOpId && [B,C,D,E,F,I].every(t => t.routingLen === 0), JSON.stringify({ B:B, C:C, D:D, E:E, F:F, I:I }));
  const G = await ticketState('T-V653-G'), H = await ticketState('T-V653-H');
  check('V653-7 THE BUG: archived and merged open tickets are NOT moved by the ablagh reassignment (assignee stays oldOp, no routingLog/history)', G.assigneeId === fx.oldOpId && H.assigneeId === fx.oldOpId && G.routingLen === 0 && H.routingLen === 0 && G.hist.indexOf('منتقل شد') < 0 && H.hist.indexOf('منتقل شد') < 0, JSON.stringify({ G:G, H:H }));
  const detail = await evj(`(function(){
    var t = tickets.find(x=>x.id==='T-V653-A');
    var html = ticketRoutingLogHtml(t);
    var u = users.find(x=>x.id===${J(fx.userId)});
    return JSON.stringify({ hasAblagh: html.indexOf('ابلاغ') >= 0, hasRr: html.indexOf(${J(fx.rrName)}) >= 0, hasOld: html.indexOf('قبلاً: «' + ${J(fx.oldOpName)} + '»') >= 0, unit: u ? (u.unit||'') : '' });
  })()`);
  check('V653-8 THE BUG: detail routing log shows the ablagh entry with previous assignee; reassigned count is exactly 1; person unit updated to destination', detail.hasAblagh === true && detail.hasRr === true && detail.hasOld === true && post.reassigned === 1 && detail.unit === fx.newUnit, JSON.stringify({ detail: detail, post: post }));
  check('V653-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
