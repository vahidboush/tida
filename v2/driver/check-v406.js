// check-v406.js — v4.06 drivercheck (marker v4.06-RESOLVE-WARN-BREACH-GUARD):
// ticketSweeps() warned AFTER a breach notif for the same ticket the same
// day: the <4h resolve-warn branch was the only sweep branch with no
// guard at all — a ticket whose resolve deadline passed got its
// «مهلت حل را رد کرد» notif today from the breach branch; when its
// category was changed the same day (detail save / bulk apply / AI
// triage — ticketDue reads the category's slaResolveH live, so the
// resolve deadline jumps to the new window) with the new due landing
// inside the <4h window, the chain reached the warn branch, which only
// checked its own plain key — never set for a ticket notified for a
// breach — and pushed a second «کمتر از ۴ ساعت تا مهلت حل دارد» notif
// the same day, a warning AFTER the breach notif for the same resolve
// SLA (the exact mirror of the v4.04 first-warn fix). The same for a
// ticket resolved BREACHED (resolved-breach: notif today), reopened and
// re-categorised the same day. The fix adds four guards to the warn
// branch: breach:, resolved-breach:, closed-breach:,
// closed-resolved-breach:. The first-breach:/late-first: keys are
// deliberately NOT required — they belong to the first-response SLA, and
// a resolve-deadline warning after a first-response breach notif is new
// information in the normal sequence (no category change needed), unlike
// the v4.04 case where the warning could only follow the breach via a
// category change.
// HARNESS: supervisor login, fixtures saved to the server like v404, 5s
// pull + 60s sweep timer stopped after login, direct ticketSweeps().
//   A: RW-DB — open, tc-network (first 2h, resolve 8h), created 22h ago,
//      answered on time (+1h), resolve due ~-14h -> sweep 1 exactly 1
//      breach notif; category changed same day to tc-saman (resolve 24h,
//      due ~+2h) -> sweep 2 NO resolve warn (THE BUG: pre-fix 1).
//   B: RW-RB — resolved, tc-network, created 22h ago, answered on time,
//      resolved 1h ago (past the 8h resolve due) -> sweep 1 exactly 1
//      resolved-breach notif; reopened + category tc-saman same day
//      (due ~+2h) -> sweep 2 NO resolve warn (THE BUG: pre-fix 1).
//   C: RW-FRESH — open, tc-saman, created 21h ago, answered on time,
//      due ~+3h -> sweep 1 exactly 1 resolve warn (regression); sweep 2
//      nothing.
//   D: RW-FB — open, tc-training (first 8h, resolve 72h), created 21h
//      ago, NEVER answered -> sweep 1 exactly 1 first-breach notif;
//      category changed to tc-saman (due ~+3h) -> sweep 2 exactly 1
//      resolve warn (first-breach: key deliberately does NOT guard).
//   E: RW-YDAY — open, tc-saman, created 21h ago, answered on time,
//      due ~+3h, breach: key pre-set to YESTERDAY -> sweep 1 exactly 1
//      resolve warn (yesterday's key does not guard).
//   F: B-FRESH — open, tc-network, created 10h ago, answered on time,
//      due ~-2h -> sweep 1 exactly 1 breach notif (regression).
// Pre-fix: V406-0 (version+counts) + V406-0b (version) + V406-0c (marker
// absent) + V406-6b (RW-DB + RW-RB warn on sweep 2) fail = 8/12.
// Post-fix pre-bump: 10/12 (only V406-0 + V406-0b — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323, PROFILE fresh, EXPECTED_VER (4.06).
// Writes v406-results.json + v406-console.log
// Usage: EXPECTED_VER=4.06 bash v2/driver/run-one.sh v406 check-v406.js profile-v406
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v406');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.06';
const LOG = OUT + '/v406-console.log';
const JSON_OUT = OUT + '/v406-results.json';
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
  { id: 'T-V406-RW-DB', code: 'T-V406-RW-DB', ageH: 22, cat: 'tc-network', status: 'open', firstH: 1 },
  { id: 'T-V406-RW-RB', code: 'T-V406-RW-RB', ageH: 22, cat: 'tc-network', status: 'resolved', firstH: 1, resolvedAgoH: 1 },
  { id: 'T-V406-RW-FRESH', code: 'T-V406-RW-FRESH', ageH: 21, cat: CAT, status: 'open', firstH: 1 },
  { id: 'T-V406-RW-FB', code: 'T-V406-RW-FB', ageH: 21, cat: CAT2, status: 'open' },
  { id: 'T-V406-RW-YDAY', code: 'T-V406-RW-YDAY', ageH: 21, cat: CAT, status: 'open', firstH: 1 },
  { id: 'T-V406-B-FRESH', code: 'T-V406-B-FRESH', ageH: 10, cat: 'tc-network', status: 'open', firstH: 1 },
];
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V406-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.06-RESOLVE-WARN-BREACH-GUARD';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m397: cnt('v3.97-DOUBLE-BREACH-FIRST-GUARD'), m398: cnt('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD'),
    m400: cnt('v4.00-FIRST-BREACH-LATE-FIRST-GUARD'), m401: cnt('v4.01-BREACH-FIRST-LATE-GUARD'),
    m403: cnt('v4.03-FOLLOWUP-NOTIF'), m404: cnt('v4.04-FIRST-WARN-BREACH-GUARD'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m364: cnt('v3.64-FIRST-BREACH-NOTIF'),
    m367: cnt('v3.67-FIRST-WARN'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
    m379: cnt('v3.79-CLOSED-BREACH-NOTIF'), m382: cnt('v3.82-CLOSED-RESOLVED-BREACH-NOTIF'),
    m395: cnt('v3.95-REOPEN-OPEN-BREACH-GUARD'), m388: cnt('v3.88-REOPEN-BREACH-GUARD'),
    m389: cnt('v3.89-REOPEN-FIRST-BREACH-GUARD'), m376: cnt('v3.76-LATE-FIRST-NOTIF'),
  };
  // Expected counts: v4.04 baseline, +1 for v3.62 and +1 for v4.04 (both
  // cited once in the new v4.06 marker comment).
  const exp = { m397: 5, m398: 4, m400: 1, m401: 2, m403: 1, m404: 2, m362: 10, m364: 9, m367: 2, m377: 9, m379: 10, m382: 11, m395: 4, m388: 9, m389: 8, m376: 7 };
  check('V406-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v3.97 5x, v3.98 4x, v4.00 1x, v4.01 2x, v4.03 1x, v4.04 2x = own branch + cited in v4.06 comment, v3.62 10x = v4.04 baseline 9 + cited in v4.06 comment, v3.64 9x, v3.67 2x, v3.77 9x, v3.79 10x, v3.82 11x, v3.95 4x, v3.88 9x, v3.89 8x, v3.76 7x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V406-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const markerCount = cnt(marker);
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  let mOk = markerCount === 1;
  const mPos = tpl.indexOf(marker);
  if (mPos < atSweep || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf("stats.slaWarned['breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") < 0 || ml.indexOf('stats.slaWarned[t.id] !== today') < 0 || ml.indexOf('due - now < 4 * 3600000') < 0) mOk = false;
  check('V406-0c marker v4.06-RESOLVE-WARN-BREACH-GUARD once in template, inside ticketSweeps, on the <4h resolve-warn branch line: the marker line carries the four new guards breach:/resolved-breach:/closed-breach:/closed-resolved-breach: + its own plain key + due - now < 4 * 3600000', mOk, 'markerTpl=' + markerCount);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V406-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V406-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V406-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v406 (' + d.id + ')', desc: 'فیکسچر درایور v406', type: 'incident', categoryId: d.cat, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstH) * 3600000).toISOString();
      if (d.resolvedAgoH !== undefined) base.resolvedAt = new Date(now - d.resolvedAgoH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V406') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V406-RW-DB','T-V406-RW-RB','T-V406-RW-FRESH','T-V406-RW-FB','T-V406-RW-YDAY','T-V406-B-FRESH'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['breach:T-V406-RW-YDAY'] = new Date(now - 86400000).toISOString().slice(0, 10); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, firstLate: !!t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t,'first'), firstDueMin: Math.round((ticketDue(t,'first') - Date.now())/60000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), cat: t.categoryId || ''} : {found:false};
    });
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['breach:T-V406-RW-YDAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V406-4 fixtures: 6 tickets on the server with the right SLA math — RW-DB open tc-network answered on time (first due ~-1200min, resolve due ~-14h); RW-RB resolved tc-network answered on time resolved 1h ago (resolve due ~-14h); RW-FRESH open tc-saman answered on time (resolve due ~+3h); RW-FB open tc-training NEVER answered (first due ~-780min, resolve due ~+51h); RW-YDAY open tc-saman answered on time (resolve due ~+3h), breach: key pre-set to yesterday; B-FRESH open tc-network answered on time (resolve due ~-2h)', (function(){
    const specs = [
      ['T-V406-RW-DB', 'open', false, [-1230, -1170], [-15, -13], 'open', 'X', '', 'tc-network'],
      ['T-V406-RW-RB', 'resolved', false, [-1230, -1170], [-15, -13], 'resolved', 'X', 'X', 'tc-network'],
      ['T-V406-RW-FRESH', 'open', false, [-1050, -990], [2, 4], 'open', 'X', '', 'tc-saman'],
      ['T-V406-RW-FB', 'open', false, [-810, -750], [50, 52], 'open', '', '', 'tc-training'],
      ['T-V406-RW-YDAY', 'open', false, [-1050, -990], [2, 4], 'open', 'X', '', 'tc-saman'],
      ['T-V406-B-FRESH', 'open', false, [-510, -450], [-3, -1], 'open', 'X', '', 'tc-network'],
    ];
    const bad = [];
    specs.forEach(function(s){
      const f = fx[s[0]], sv = srvFx[s[0]];
      const has = function(v, want){ return want === 'X' ? v !== '' : v === ''; };
      const ok = f.found === true && f.status === s[1] && f.firstLate === s[2] && f.firstDueMin >= s[3][0] && f.firstDueMin <= s[3][1] && f.dueInH >= s[4][0] && f.dueInH <= s[4][1] && f.cat === s[8] && sv.found === true && sv.status === s[5] && has(sv.firstResponseAt, s[6]) && has(sv.resolvedAt, s[7]) && sv.cat === s[8];
      if (!ok) bad.push(s[0]);
    });
    return fx._oldDayKey === fx._yesterday && bad.length === 0;
  })(), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/cat=' + srvFx[k].cat + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-'); }).join(' '));
  const FRAGS = ['مهلت حل را رد کرد', 'مهلت اولین پاسخ را رد کرد', 'اولین پاسخ را دیر داد', 'کمتر از ۴ ساعت تا مهلت حل دارد', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد', 'با نقض SLA حل شد'];
  const IDS = FIX.map(d => d.id);
  const PAIRS = [];
  IDS.forEach(function(id){ FRAGS.forEach(function(frag){ PAIRS.push([id, frag]); }); });
  const baseN = {};
  async function countAll(into) { for (const [id, frag] of PAIRS) into[id + '|' + frag] = (await notifCount(id, frag)).n; }
  await countAll(baseN);
  check('V406-5a baseline: no V406 notif yet for any fixture', Object.values(baseN).every(function(n){ return n === 0; }), 'base=' + JSON.stringify(baseN));
  const st = await evj(`(function(){
    var out = {};
    ${J(IDS)}.forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    return JSON.stringify(out);
  })()`);
  check('V406-5 state: RW-DB breached, RW-RB breached (resolved past resolve due), RW-FRESH ok, RW-FB breached (first due past, never answered), RW-YDAY ok, B-FRESH breached', st['T-V406-RW-DB'] === 'breached' && st['T-V406-RW-RB'] === 'breached' && st['T-V406-RW-FRESH'] === 'ok' && st['T-V406-RW-FB'] === 'breached' && st['T-V406-RW-YDAY'] === 'ok' && st['T-V406-B-FRESH'] === 'breached', 'states=' + JSON.stringify(st));
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterN = {};
  await countAll(afterN);
  const W = 'کمتر از ۴ ساعت تا مهلت حل دارد', B = 'مهلت حل را رد کرد', FB = 'مهلت اولین پاسخ را رد کرد', RB = 'با نقض SLA حل شد';
  check('V406-6 sweep 1: exactly 1 breach notif RW-DB (no warn), exactly 1 resolved-breach notif RW-RB (no warn), exactly 1 resolve warn RW-FRESH (regression, no breach), exactly 1 first-breach notif RW-FB (no warn), exactly 1 resolve warn RW-YDAY (yesterday breach: key does not guard), exactly 1 breach notif B-FRESH (regression, no warn); warned >= 6', sweep.warned >= 6 && afterN['T-V406-RW-DB|' + B] === 1 && afterN['T-V406-RW-DB|' + W] === 0 && afterN['T-V406-RW-RB|' + RB] === 1 && afterN['T-V406-RW-RB|' + W] === 0 && afterN['T-V406-RW-FRESH|' + W] === 1 && afterN['T-V406-RW-FRESH|' + B] === 0 && afterN['T-V406-RW-FB|' + FB] === 1 && afterN['T-V406-RW-FB|' + W] === 0 && afterN['T-V406-RW-YDAY|' + W] === 1 && afterN['T-V406-RW-YDAY|' + B] === 0 && afterN['T-V406-B-FRESH|' + B] === 1 && afterN['T-V406-B-FRESH|' + W] === 0, 'sweep=' + JSON.stringify(sweep) + ' after=' + JSON.stringify(afterN));
  // Transitions same day: RW-DB category -> tc-saman (due ~+2h);
  // RW-RB reopened + category -> tc-saman (due ~+2h); RW-FB category ->
  // tc-saman (due ~+3h).
  await ev(`(function(){
    var db = tickets.find(function(x){ return x.id === 'T-V406-RW-DB'; });
    if (db) { ticketHist(db, 'دسته از «شبکه» به «سامان شهر» تغییر کرد'); db.categoryId = ${J(CAT)}; db.updatedAt = new Date().toISOString(); }
    var rb = tickets.find(function(x){ return x.id === 'T-V406-RW-RB'; });
    if (rb) { ticketHist(rb, 'تیکت بازگشایی شد و دسته به «سامان شهر» تغییر کرد'); rb.status = 'open'; rb.resolvedAt = ''; rb.closedAt = ''; rb.categoryId = ${J(CAT)}; rb.updatedAt = new Date().toISOString(); }
    var fb = tickets.find(function(x){ return x.id === 'T-V406-RW-FB'; });
    if (fb) { ticketHist(fb, 'دسته از «آموزش» به «سامان شهر» تغییر کرد'); fb.categoryId = ${J(CAT)}; fb.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const chgFx = {};
  for (const id of ['T-V406-RW-DB', 'T-V406-RW-RB', 'T-V406-RW-FB']) chgFx[id] = await serverRec('tickets', id);
  const chgKeys = await evj(`(function(){
    var out = {};
    ['T-V406-RW-DB','T-V406-RW-RB','T-V406-RW-FB'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? {cat: t.categoryId || '', status: t.status, dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), bKey: (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['breach:' + id] || '') : '', rbKey: (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['resolved-breach:' + id] || '') : '', fbKey: (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['first-breach:' + id] || '') : ''} : {};
    });
    out._today = new Date().toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2N = {};
  await countAll(after2N);
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3N = {};
  await countAll(after3N);
  check('V406-6b THE BUG (sweep 2, same day, after category change / reopen): NO resolve warn for RW-DB (breach: key from sweep 1 guards — pre-fix 1 «کمتر از ۴ ساعت تا مهلت حل دارد» after its «مهلت حل را رد کرد») and NO resolve warn for RW-RB (resolved-breach: key guards — pre-fix 1 warn after its «با نقض SLA حل شد»); transitions verified (all three tc-saman on server, RW-RB open again, due ~+2h/+2h/+3h, keys still today); RW-FB gets exactly 1 resolve warn (first-breach: key deliberately does NOT guard the resolve warn); RW-FRESH/RW-YDAY warns stay 1, B-FRESH breach stays 1; sweep 3 pushes nothing new (all counts unchanged)', chgFx['T-V406-RW-DB'].cat === 'tc-saman' && chgFx['T-V406-RW-RB'].cat === 'tc-saman' && chgFx['T-V406-RW-RB'].status === 'open' && chgFx['T-V406-RW-FB'].cat === 'tc-saman' && chgKeys['T-V406-RW-DB'].dueInH >= 1 && chgKeys['T-V406-RW-DB'].dueInH <= 3 && chgKeys['T-V406-RW-RB'].dueInH >= 1 && chgKeys['T-V406-RW-RB'].dueInH <= 3 && chgKeys['T-V406-RW-FB'].dueInH >= 2 && chgKeys['T-V406-RW-FB'].dueInH <= 4 && chgKeys['T-V406-RW-DB'].bKey === chgKeys._today && chgKeys['T-V406-RW-RB'].rbKey === chgKeys._today && chgKeys['T-V406-RW-FB'].fbKey === chgKeys._today && after2N['T-V406-RW-DB|' + W] === 0 && after2N['T-V406-RW-RB|' + W] === 0 && after2N['T-V406-RW-DB|' + B] === 1 && after2N['T-V406-RW-RB|' + RB] === 1 && after2N['T-V406-RW-FB|' + W] === 1 && after2N['T-V406-RW-FB|' + FB] === 1 && after2N['T-V406-RW-FRESH|' + W] === 1 && after2N['T-V406-RW-YDAY|' + W] === 1 && after2N['T-V406-B-FRESH|' + B] === 1 && PAIRS.every(function(p){ return after3N[p[0] + '|' + p[1]] === after2N[p[0] + '|' + p[1]]; }), 'changed=' + JSON.stringify(chgFx) + ' keys=' + JSON.stringify(chgKeys) + ' sweep2=' + JSON.stringify(sweep2) + ' after2=' + JSON.stringify(after2N) + ' sweep3=' + JSON.stringify(sweep3) + ' after3=' + JSON.stringify(after3N));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V406-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
