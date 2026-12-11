// check-v407.js — v4.07 drivercheck (marker v4.07-SWEEP-ARCHIVED-MERGED-SKIP):
// ticketSweeps() pushed daily SLA notifications for tickets nobody can
// see or act on: an ARCHIVED ticket (hidden from the list unless
// «نمایش بایگانی» is checked — ticketFilteredList filters t.archived)
// still entered every SLA branch, and a MERGED duplicate (mergedInto
// set, status closed by mergeTickets) still entered the closed-breach
// branch — so the operator got a fresh «مهلت حل را رد کرد» /
// «با نقض SLA بسته شد» notif every day for a hidden or merged-away
// ticket, forever (the once-a-day key only caps it at one per day).
// The fix adds !t.archived && !t.mergedInto to the four notification
// branches (resolved-breach, closed-breach, closed-resolved-breach,
// open). The auto-close branch is deliberately NOT guarded: an archived
// resolved ticket still auto-closes on schedule (housekeeping), it just
// stops notifying. Unarchiving re-enables notifs (no key is set while
// archived, so the first sweep after unarchive notifies normally).
// HARNESS: supervisor login, fixtures saved to the server like v407, 5s
// pull + 60s sweep timer stopped after login, direct ticketSweeps().
//   A: ARCH-OPEN — archived, open, tc-network, created 22h ago, answered
//      on time, resolve due ~-14h -> sweep 1 NO breach notif (THE BUG:
//      pre-fix 1).
//   B: MERGED — closed, mergedInto=FRESH, tc-network, created 22h ago,
//      answered on time, closed 1h ago -> sweep 1 NO closed-breach
//      notif (THE BUG: pre-fix 1).
//   C: ARCH-RES — archived, resolved, tc-network, created 22h ago,
//      answered on time, resolved 1h ago -> sweep 1 NO resolved-breach
//      notif (THE BUG: pre-fix 1).
//   D: FRESH — open, tc-network, created 10h ago, answered on time,
//      due ~-2h -> sweep 1 exactly 1 breach notif (regression).
//   E: ARCH-CLOSE — archived, resolved 5d ago (autoCloseDays 4) ->
//      sweep 1 auto-closes it (status closed, closed>=1) with NO
//      resolved-breach notif.
//   F: UNARCH — archived, open, tc-network, created 22h ago, answered
//      on time -> sweep 1 NO notif; unarchived same day -> sweep 2
//      exactly 1 breach notif (key was never set while archived).
// Pre-fix: V407-0 + V407-0b (version) + V407-0c (marker absent) +
// V407-6 + V407-6b (archived/merged notifs) fail = 7/12.
// Post-fix pre-bump: 10/12 (only V407-0 + V407-0b — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323, PROFILE fresh, EXPECTED_VER (4.07).
// Writes v407-results.json + v407-console.log
// Usage: EXPECTED_VER=4.07 bash v2/driver/run-one.sh v407 check-v407.js profile-v407
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v407');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.07';
const LOG = OUT + '/v407-console.log';
const JSON_OUT = OUT + '/v407-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const CAT2 = 'tc-training'; // first 8h, resolve 72h
const RQ = 'U-P046';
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
// Server-side state of one record (proves what the server holds, not a local mutation).
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||'', closedAt:d.closedAt||'', cat:d.categoryId||'', due:d.slaResolveDue||''});
  })()`);
}
// Notifs mentioning one fixture ticket (by code + text fragment).
async function notifCount(code, frag) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(code)})>=0 && (n.text||'').indexOf(${J(frag)})>=0; });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}
const FIX = [
  { id: 'T-V407-ARCH-OPEN', code: 'T-V407-ARCH-OPEN', ageH: 22, cat: 'tc-network', status: 'open', firstH: 1, archived: true },
  { id: 'T-V407-MERGED', code: 'T-V407-MERGED', ageH: 22, cat: 'tc-network', status: 'closed', firstH: 1, closedAgoH: 1, mergedInto: 'T-V407-FRESH' },
  { id: 'T-V407-ARCH-RES', code: 'T-V407-ARCH-RES', ageH: 22, cat: 'tc-network', status: 'resolved', firstH: 1, resolvedAgoH: 1, archived: true },
  { id: 'T-V407-FRESH', code: 'T-V407-FRESH', ageH: 10, cat: 'tc-network', status: 'open', firstH: 1 },
  { id: 'T-V407-ARCH-CLOSE', code: 'T-V407-ARCH-CLOSE', ageH: 240, cat: 'tc-network', status: 'resolved', firstH: 1, resolvedAgoH: 120, archived: true },
  { id: 'T-V407-UNARCH', code: 'T-V407-UNARCH', ageH: 22, cat: 'tc-network', status: 'open', firstH: 1, archived: true },
];
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V407-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.07-SWEEP-ARCHIVED-MERGED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m397: cnt('v3.97-DOUBLE-BREACH-FIRST-GUARD'), m398: cnt('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD'),
    m400: cnt('v4.00-FIRST-BREACH-LATE-FIRST-GUARD'), m401: cnt('v4.01-BREACH-FIRST-LATE-GUARD'),
    m403: cnt('v4.03-FOLLOWUP-NOTIF'), m404: cnt('v4.04-FIRST-WARN-BREACH-GUARD'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m364: cnt('v3.64-FIRST-BREACH-NOTIF'),
    m367: cnt('v3.67-FIRST-WARN'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
    m379: cnt('v3.79-CLOSED-BREACH-NOTIF'), m382: cnt('v3.82-CLOSED-RESOLVED-BREACH-NOTIF'),
    m395: cnt('v3.95-REOPEN-OPEN-BREACH-GUARD'), m388: cnt('v3.88-REOPEN-BREACH-GUARD'), m406: cnt('v4.06-RESOLVE-WARN-BREACH-GUARD'),
    m389: cnt('v3.89-REOPEN-FIRST-BREACH-GUARD'), m376: cnt('v3.76-LATE-FIRST-NOTIF'),
  };
  // Expected counts: v4.04 baseline, +1 for v3.62 and +1 for v4.04 (both
  // cited once in the new v4.06 marker comment).
  const exp = { m397: 5, m398: 4, m400: 1, m401: 2, m403: 1, m404: 2, m362: 10, m364: 9, m367: 2, m377: 9, m379: 10, m382: 11, m395: 4, m388: 9, m389: 8, m376: 7, m406: 1 };
  check('V407-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (incl. v4.06 1x)', built.indexOf('APP_VERSION=\"' + EXPECTED_VER + '\"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V407-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const markerCount = cnt(marker);
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  let mOk = markerCount === 1;
  const mPos = tpl.indexOf(marker);
  if (mPos < atSweep || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf('!t.archived') < 0 || ml.indexOf('!t.mergedInto') < 0) mOk = false;
  check('V407-0c marker v4.07-SWEEP-ARCHIVED-MERGED-SKIP once in template, inside ticketSweeps, on a branch line carrying !t.archived && !t.mergedInto', mOk, 'markerTpl=' + markerCount);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V407-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V407-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V407-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v407 (' + d.id + ')', desc: 'فیکسچر درایور v407', type: 'incident', categoryId: d.cat, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstH) * 3600000).toISOString();
      if (d.resolvedAgoH !== undefined) base.resolvedAt = new Date(now - d.resolvedAgoH * 3600000).toISOString();
      if (d.closedAgoH !== undefined) base.closedAt = new Date(now - d.closedAgoH * 3600000).toISOString();
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V407') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V407-ARCH-OPEN','T-V407-MERGED','T-V407-ARCH-RES','T-V407-FRESH','T-V407-ARCH-CLOSE','T-V407-UNARCH'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, firstLate: !!t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t,'first'), firstDueMin: Math.round((ticketDue(t,'first') - Date.now())/60000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), cat: t.categoryId || '', archived: !!t.archived, mergedInto: t.mergedInto || ''} : {found:false};
    });
    
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V407-4 fixtures: 6 tickets on the server — ARCH-OPEN archived open, MERGED closed+mergedInto, ARCH-RES archived resolved, FRESH open, ARCH-CLOSE archived resolved 5d ago, UNARCH archived open; all tc-network answered on time, resolve due past', (function(){
    const specs = [
      ['T-V407-ARCH-OPEN', 'open', true, '', [-15, -13]],
      ['T-V407-MERGED', 'closed', false, 'T-V407-FRESH', [-15, -13]],
      ['T-V407-ARCH-RES', 'resolved', true, '', [-15, -13]],
      ['T-V407-FRESH', 'open', false, '', [-3, -1]],
      ['T-V407-ARCH-CLOSE', 'resolved', true, '', [-300, -200]],
      ['T-V407-UNARCH', 'open', true, '', [-15, -13]],
    ];
    const bad = [];
    specs.forEach(function(s){
      const f = fx[s[0]], sv = srvFx[s[0]];
      const ok = f.found === true && f.status === s[1] && f.archived === s[2] && f.mergedInto === s[3] && f.firstLate === false && f.dueInH >= s[4][0] && f.dueInH <= s[4][1] && f.cat === 'tc-network' && sv.found === true && sv.status === s[1] && sv.firstResponseAt !== '' && sv.cat === 'tc-network';
      if (!ok) bad.push(s[0]);
    });
    return bad.length === 0;
  })(), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/cat=' + srvFx[k].cat; }).join(' '));
  const FRAGS = ['مهلت حل را رد کرد', 'مهلت اولین پاسخ را رد کرد', 'اولین پاسخ را دیر داد', 'کمتر از ۴ ساعت تا مهلت حل دارد', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد', 'با نقض SLA حل شد', 'با نقض SLA بسته شد'];
  const IDS = FIX.map(d => d.id);
  const PAIRS = [];
  IDS.forEach(function(id){ FRAGS.forEach(function(frag){ PAIRS.push([id, frag]); }); });
  const baseN = {};
  async function countAll(into) { for (const [id, frag] of PAIRS) into[id + '|' + frag] = (await notifCount(id, frag)).n; }
  await countAll(baseN);
  check('V407-5a baseline: no V407 notif yet for any fixture', Object.values(baseN).every(function(n){ return n === 0; }), 'base=' + JSON.stringify(baseN));
  const st = await evj(`(function(){
    var out = {};
    ${J(IDS)}.forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    return JSON.stringify(out);
  })()`);
  check('V407-5 state: all six fixtures breached (ARCH-OPEN/MERGED/ARCH-RES/FRESH/ARCH-CLOSE/UNARCH)', IDS.every(function(id){ return st[id] === 'breached'; }), 'states=' + JSON.stringify(st));
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterN = {};
  await countAll(afterN);
  const W = 'کمتر از ۴ ساعت تا مهلت حل دارد', B = 'مهلت حل را رد کرد', FB = 'مهلت اولین پاسخ را رد کرد', RB = 'با نقض SLA حل شد';
  const CB = 'با نقض SLA بسته شد';
  check('V407-6 THE BUG (sweep 1): NO notif of any kind for ARCH-OPEN (archived open breached — pre-fix 1 breach), MERGED (mergedInto closed breached — pre-fix 1 closed-breach), ARCH-RES (archived resolved breached — pre-fix 1 resolved-breach), UNARCH (archived open breached — pre-fix 1 breach) or ARCH-CLOSE (archived resolved 5d ago); FRESH exactly 1 breach notif (regression); ARCH-CLOSE auto-closed (closed>=1, housekeeping not guarded)', sweep.closed >= 1 && sweep.warned >= 1 && ['T-V407-ARCH-OPEN','T-V407-MERGED','T-V407-ARCH-RES','T-V407-UNARCH','T-V407-ARCH-CLOSE'].every(function(id){ return FRAGS.every(function(f){ return afterN[id + '|' + f] === 0; }); }) && afterN['T-V407-FRESH|' + B] === 1, 'sweep=' + JSON.stringify(sweep) + ' after=' + JSON.stringify(afterN));
  // Transition same day: UNARCH unarchived.
  await ev(`(function(){
    var u = tickets.find(function(x){ return x.id === 'T-V407-UNARCH'; });
    if (u) { u.archived = false; delete u.archivedAt; ticketHist(u, 'از بایگانی بیرون آمد'); u.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const chgFx = await serverRec('tickets', 'T-V407-UNARCH');
  const chgLocal = await evj(`(function(){
    var u = tickets.find(function(x){ return x.id === 'T-V407-UNARCH'; });
    var ac = tickets.find(function(x){ return x.id === 'T-V407-ARCH-CLOSE'; });
    return JSON.stringify({unarchArchived: u ? !!u.archived : null, unarchStatus: u ? u.status : '', archCloseStatus: ac ? ac.status : '', archCloseArchived: ac ? !!ac.archived : null});
  })()`);
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2N = {};
  await countAll(after2N);
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3N = {};
  await countAll(after3N);
  check('V407-6b sweep 2 after unarchive: UNARCH gets exactly 1 breach notif (no key was set while archived); ARCH-OPEN/MERGED/ARCH-RES/ARCH-CLOSE still 0 notifs of every kind; FRESH breach stays 1; ARCH-CLOSE stayed closed+archived (auto-close housekeeping kept); sweep 3 pushes nothing new', chgFx.found === true && chgFx.status === 'open' && chgLocal.unarchArchived === false && chgLocal.archCloseStatus === 'closed' && chgLocal.archCloseArchived === true && after2N['T-V407-UNARCH|' + B] === 1 && ['T-V407-ARCH-OPEN','T-V407-MERGED','T-V407-ARCH-RES','T-V407-ARCH-CLOSE'].every(function(id){ return FRAGS.every(function(f){ return after2N[id + '|' + f] === 0; }); }) && after2N['T-V407-FRESH|' + B] === 1 && PAIRS.every(function(p){ return after3N[p[0] + '|' + p[1]] === after2N[p[0] + '|' + p[1]]; }), 'chg=' + JSON.stringify(chgFx) + ' local=' + JSON.stringify(chgLocal) + ' sweep2=' + JSON.stringify(sweep2) + ' after2=' + JSON.stringify(after2N) + ' sweep3=' + JSON.stringify(sweep3) + ' after3=' + JSON.stringify(after3N));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V407-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
