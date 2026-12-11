// check-v403.js — v4.03 drivercheck (marker v4.03-FOLLOWUP-NOTIF):
// sendTicketMessage() opened a follow-up ticket when a CLOSED ticket was
// answered (~template-v2.html:10609-10617) but pushed NO notif for it — the
// only ticket-creation path that stayed silent (manual create at line 8207
// pushes «تیکت تازه ... ثبت شد», the auto server-down ticket at line 11426
// pushes its own notif; the follow-up only toasted the replier, with no
// notif and no badge bump for the assignee/supervisor). The fix adds one
// pushNotif('ticket', 'تیکت پیگیری تازه ' + f.code + ' ثبت شد: پیگیری ' +
// (t.code || ''), f.id) right after tickets.unshift(f); store.save(); in
// that branch — exactly one new notif, nothing else touched.
// HARNESS: supervisor login, tc-hardware fixtures, saved to the server
// like v401, 5s pull + 60s sweep timer stopped after login, direct
// sendTicketMessage() / saveTicket() calls with the DOM fields set.
//   A: FU-CLOSED — closed, created 10h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 5h after, closedAt 8h after ->
//      replying creates a follow-up (status open, followUpOf = the closed
//      id, title 'پیگیری: ...') + exactly 1 «تیکت پیگیری» notif carrying
//      the follow-up code (THE BUG: pre-fix 0 notifs).
//   B: FU-OPEN — open, created 1h ago, never answered -> replying appends
//      the message, creates NO ticket and NO «تیکت پیگیری» notif (control).
//   C: FU-MANUAL — manual create via saveTicket() (tc-software, no asset)
//      -> exactly 1 «تیکت تازه» notif (regression: the manual path is
//      intact) and the «تیکت پیگیری» count stays 1.
// Pre-fix: V403-0 fails (built still shows 4.02) + V403-0c fails (marker
// absent) + V403-6 fails (0 «تیکت پیگیری» notifs) = 9/12.
// Post-fix: 12/12.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 4.03).
// Writes v403-results.json + v403-console.log
// Usage: EXPECTED_VER=4.03 bash v2/driver/run-one.sh v403 check-v403.js profile-v403
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v403');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.03';
const LOG = OUT + '/v403-console.log';
const JSON_OUT = OUT + '/v403-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-hardware'; // first 4h, resolve 24h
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
    return JSON.stringify({found:true, status:d.status||'', followUpOf:d.followUpOf||'', title:d.title||'', code:d.code||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||'', closedAt:d.closedAt||''});
  })()`);
}
// Notifs whose text contains a fragment (optionally also a code).
async function notifCount(frag, code) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(frag)})>=0 && (!${J(code)} || (n.text||'').indexOf(${J(code)})>=0); });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}
const FIX = [
  { id: 'T-V403-CLOSED', code: 'T-V403-CLOSED', ageH: 10, status: 'closed', firstAfterH: 2, resolvedAfterH: 5, closedAfterH: 8 },
  { id: 'T-V403-OPEN', code: 'T-V403-OPEN', ageH: 1, status: 'open' },
];
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V403-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.03-FOLLOWUP-NOTIF';
  const counts = {};
  ['v3.97-DOUBLE-BREACH-FIRST-GUARD', 'v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD', 'v4.00-FIRST-BREACH-LATE-FIRST-GUARD', 'v4.01-BREACH-FIRST-LATE-GUARD', 'v3.95-REOPEN-OPEN-BREACH-GUARD', 'v3.94-REOPEN-RESOLVED-BREACH-GUARD-2', 'v3.92-REOPEN-RESOLVED-BREACH-GUARD', 'v3.92-REOPEN-CLOSED-BREACH-GUARD-3', 'v3.91-REOPEN-CLOSED-BREACH-GUARD-2', 'v3.89-REOPEN-FIRST-BREACH-GUARD', 'v3.88-REOPEN-BREACH-GUARD', 'v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD', 'v3.85-REOPEN-CLOSED-BREACH-GUARD', 'v3.83-REOPEN-LATE-FIRST-GUARD', 'v3.82-CLOSED-RESOLVED-BREACH-NOTIF', 'v3.80-CLOSED-LATE-RESOLVE', 'v3.79-CLOSED-BREACH-NOTIF', 'v3.77-RESOLVED-BREACH-NOTIF', 'v3.76-LATE-FIRST-NOTIF', 'v3.74-LATE-FIRST', 'v3.73-RESOLVED-NO-DATE', 'v3.71-SWEEP-BOOT', 'v3.70-SWEEP-PERIODIC', 'v3.68-MANUAL-DUE-PAUSE', 'v3.67-FIRST-WARN', 'v3.65-SWEEP-BADGES', 'v3.64-FIRST-BREACH-NOTIF', 'v3.62-SLA-BREACH-NOTIF'].forEach(function(m) { counts[m] = tpl.split(m).length - 1; });
  const want = { 'v3.97-DOUBLE-BREACH-FIRST-GUARD': 4, 'v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD': 3, 'v4.00-FIRST-BREACH-LATE-FIRST-GUARD': 1, 'v4.01-BREACH-FIRST-LATE-GUARD': 1, 'v3.95-REOPEN-OPEN-BREACH-GUARD': 4, 'v3.94-REOPEN-RESOLVED-BREACH-GUARD-2': 1, 'v3.92-REOPEN-RESOLVED-BREACH-GUARD': 2, 'v3.92-REOPEN-CLOSED-BREACH-GUARD-3': 1, 'v3.91-REOPEN-CLOSED-BREACH-GUARD-2': 4, 'v3.89-REOPEN-FIRST-BREACH-GUARD': 8, 'v3.88-REOPEN-BREACH-GUARD': 9, 'v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD': 3, 'v3.85-REOPEN-CLOSED-BREACH-GUARD': 7, 'v3.83-REOPEN-LATE-FIRST-GUARD': 5, 'v3.82-CLOSED-RESOLVED-BREACH-NOTIF': 11, 'v3.80-CLOSED-LATE-RESOLVE': 2, 'v3.79-CLOSED-BREACH-NOTIF': 10, 'v3.77-RESOLVED-BREACH-NOTIF': 9, 'v3.76-LATE-FIRST-NOTIF': 7, 'v3.74-LATE-FIRST': 1, 'v3.73-RESOLVED-NO-DATE': 1, 'v3.71-SWEEP-BOOT': 1, 'v3.70-SWEEP-PERIODIC': 4, 'v3.68-MANUAL-DUE-PAUSE': 1, 'v3.67-FIRST-WARN': 1, 'v3.65-SWEEP-BADGES': 1, 'v3.64-FIRST-BREACH-NOTIF': 8, 'v3.62-SLA-BREACH-NOTIF': 8 };
  const countsOk = Object.keys(want).every(function(m) { return counts[m] === want[m]; });
  check('V403-0 built HTML shows ' + EXPECTED_VER + ' + old markers intact (v3.97 4x, v3.98 3x, v4.00 1x, v4.01 1x, v3.95 4x, v3.94 1x, v3.92-resolved 2x, v3.92-closed 1x, v3.91 4x, v3.89 8x, v3.88 9x, v3.86 3x, v3.85 7x, v3.83 5x, v3.82 11x, v3.80 2x, v3.79 10x, v3.77 9x, v3.76 7x, v3.74 1x, v3.73 1x, v3.71 1x, v3.70 4x, v3.68 1x, v3.67 1x, v3.65 1x, v3.64 8x, v3.62 8x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && countsOk, 'counts=' + JSON.stringify(counts));
  // No version assertion here by design (v401 pattern): the clean build
  // carries no pilot names pre- and post-fix, so this stays green pre-fix
  // and the pre-fix run fails exactly V403-0 + V403-0c + V403-6 (9/12).
  check('V403-0b clean build has no pilot names', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the pushNotif
  // line inside sendTicketMessage's closed-ticket branch (the line carries
  // the exact call pushNotif('ticket', 'تیکت پیگیری تازه ' + f.code +
  // ' ثبت شد: پیگیری ' + (t.code || ''), f.id)). Pre-fix it is 0.
  const markerCount = tpl.split(marker).length - 1;
  const atFn = tpl.indexOf('function sendTicketMessage(');
  const atEnd = tpl.indexOf('\nfunction ', atFn + 1);
  let mOk = markerCount === 1;
  let mPos = tpl.indexOf(marker);
  if (mPos < atFn || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf("pushNotif('ticket', 'تیکت پیگیری تازه ' + f.code") < 0 || ml.indexOf("f.id)") < 0) mOk = false;
  check('V403-0c marker v4.03-FOLLOWUP-NOTIF once in template, inside sendTicketMessage, on the pushNotif line: the marker line carries pushNotif(\'ticket\', \'تیکت پیگیری تازه \' + f.code + \' ثبت شد: پیگیری \' + (t.code || \'\'), f.id)', mOk, 'markerTpl=' + markerCount);
  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V403-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V403-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V403-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline.
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  // ================= fixtures (as sup) =================
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v403 (' + d.id + ')', desc: 'فیکسچر درایور v403', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('تیکت پیگیری') < 0; }); saveColl(KEY_NOTIF, notifs); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, first: !!t.firstResponseAt, res: !!t.resolvedAt, cl: !!t.closedAt} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V403-4 fixtures: closed + open tickets on the server (assignee OP1) — T-V403-CLOSED closed with firstResponseAt + resolvedAt + closedAt, T-V403-OPEN open with none of them', fx['T-V403-CLOSED'].found === true && fx['T-V403-CLOSED'].status === 'closed' && fx['T-V403-CLOSED'].first === true && fx['T-V403-CLOSED'].res === true && fx['T-V403-CLOSED'].cl === true && fx['T-V403-OPEN'].found === true && fx['T-V403-OPEN'].status === 'open' && fx['T-V403-OPEN'].first === false && fx['T-V403-OPEN'].res === false && fx['T-V403-OPEN'].cl === false && srvFx['T-V403-CLOSED'].found === true && srvFx['T-V403-CLOSED'].status === 'closed' && srvFx['T-V403-CLOSED'].firstResponseAt !== '' && srvFx['T-V403-CLOSED'].resolvedAt !== '' && srvFx['T-V403-CLOSED'].closedAt !== '' && srvFx['T-V403-OPEN'].found === true && srvFx['T-V403-OPEN'].status === 'open' && srvFx['T-V403-OPEN'].firstResponseAt === '' && srvFx['T-V403-OPEN'].resolvedAt === '' && srvFx['T-V403-OPEN'].closedAt === '', 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  // ================= baseline notifs (timers already stopped) =================
  const baseFollow = await notifCount('تیکت پیگیری', 'T-V403-CLOSED');
  const baseFresh = await notifCount('تیکت تازه', 'تیکت دستی تستی v403');
  check('V403-5 baseline: no «تیکت پیگیری» notif yet for T-V403-CLOSED and no «تیکت تازه» notif yet for the manual title', baseFollow.n === 0 && baseFresh.n === 0, 'follow=' + JSON.stringify(baseFollow) + ' fresh=' + JSON.stringify(baseFresh));
  // ================= THE BUG: reply to the closed ticket =================
  const nBefore = await evj(`(function(){ return JSON.stringify({n: tickets.length}); })()`);
  await ev(`(function(){
    currentTicketId = 'T-V403-CLOSED';
    document.getElementById('tMsgKind').value = 'public';
    document.getElementById('tMsgText').value = 'پیگیری تستی v403';
    sendTicketMessage();
    return 'ok'; })()`);
  await sleep(800);
  const fu = await evj(`(function(){
    var f = tickets.find(function(x){ return x.followUpOf === 'T-V403-CLOSED'; });
    var c = tickets.find(function(x){ return x.id === 'T-V403-CLOSED'; });
    return JSON.stringify({found: !!f, id: f ? f.id : '', code: f ? (f.code || '') : '', status: f ? f.status : '', title: f ? (f.title || '') : '', followUpOf: f ? (f.followUpOf || '') : '', n: tickets.length, closedStillClosed: c ? c.status : '?'});
  })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvFu = fu.found ? await serverRec('tickets', fu.id) : { found: false };
  const fuNotifs = fu.found ? await notifCount('تیکت پیگیری', fu.code) : { n: 0, texts: [] };
  const fuAll = await notifCount('تیکت پیگیری', '');
  const fuTextOk = fuNotifs.n === 1 && fuNotifs.texts[0] === 'تیکت پیگیری تازه ' + fu.code + ' ثبت شد: پیگیری T-V403-CLOSED';
  check('V403-6 THE BUG (reply to a closed ticket): a follow-up ticket is created (status open, followUpOf = T-V403-CLOSED, title «پیگیری: ...», on the server too; the closed ticket stays closed) + exactly 1 «تیکت پیگیری» notif with the exact text «تیکت پیگیری تازه <code> ثبت شد: پیگیری T-V403-CLOSED» (pre-fix: the follow-up is created but 0 notifs)', fu.found === true && fu.n === nBefore.n + 1 && fu.status === 'open' && fu.followUpOf === 'T-V403-CLOSED' && fu.title.indexOf('پیگیری: ') === 0 && fu.code !== '' && fu.closedStillClosed === 'closed' && srvFu.found === true && srvFu.status === 'open' && srvFu.followUpOf === 'T-V403-CLOSED' && fuAll.n === 1 && fuTextOk, 'nBefore=' + nBefore.n + ' local=' + JSON.stringify(fu) + ' server=' + JSON.stringify(srvFu) + ' notifs=' + JSON.stringify(fuNotifs) + ' all=' + JSON.stringify(fuAll));
  // ================= control: reply to the open ticket =================
  const openBefore = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V403-OPEN'; });
    return JSON.stringify({n: tickets.length, msgs: t ? t.messages.length : -1});
  })()`);
  await ev(`(function(){
    currentTicketId = 'T-V403-OPEN';
    document.getElementById('tMsgKind').value = 'public';
    document.getElementById('tMsgText').value = 'پاسخ تستی به تیکت باز v403';
    sendTicketMessage();
    return 'ok'; })()`);
  await sleep(800);
  const openAfter = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V403-OPEN'; });
    var f = tickets.find(function(x){ return x.followUpOf === 'T-V403-OPEN'; });
    return JSON.stringify({n: tickets.length, msgs: t ? t.messages.length : -1, lastText: t && t.messages.length ? (t.messages[t.messages.length - 1].text || '') : '', status: t ? t.status : '?', followUp: !!f});
  })()`);
  const fuAll2 = await notifCount('تیکت پیگیری', '');
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvOpen = await serverRec('tickets', 'T-V403-OPEN');
  check('V403-6b control (reply to an open ticket): NO new ticket is created (count unchanged, no followUpOf = T-V403-OPEN), the message is appended to the open ticket (still open, on the server too) and NO new «تیکت پیگیری» notif appears (count unchanged from after V403-6)', openAfter.n === openBefore.n && openAfter.followUp === false && openAfter.msgs === openBefore.msgs + 1 && openAfter.lastText === 'پاسخ تستی به تیکت باز v403' && openAfter.status === 'open' && srvOpen.found === true && srvOpen.status === 'open' && fuAll2.n === fuAll.n, 'before=' + JSON.stringify(openBefore) + ' after=' + JSON.stringify(openAfter) + ' server=' + JSON.stringify(srvOpen) + ' followNotifs=' + JSON.stringify(fuAll2));
  // ================= control: manual ticket create still notifies =================
  const manForm = await evj(`(function(){
    resetTicketForm(); /* populates the tCategory / tRequester / tAsset / tServer / tAccess options */
    document.getElementById('tTitle').value = 'تیکت دستی تستی v403';
    document.getElementById('tDesc').value = 'شرح تستی درایور v403';
    document.getElementById('tType').value = 'incident';
    document.getElementById('tCategory').value = 'tc-software';
    document.getElementById('tTopic').value = '';
    document.getElementById('tPriority').value = 'medium';
    document.getElementById('tRequester').value = ${J(RQ)};
    document.getElementById('tAsset').value = '';
    document.getElementById('tServer').value = '';
    document.getElementById('tAccess').value = '';
    return JSON.stringify({cat: document.getElementById('tCategory').value, req: document.getElementById('tRequester').value});
  })()`);
  await ev(`(function(){ saveTicket(); return 'ok'; })()`);
  await sleep(800);
  const man = await evj(`(function(){
    var t = tickets.find(function(x){ return x.title === 'تیکت دستی تستی v403'; });
    return JSON.stringify({found: !!t, id: t ? t.id : '', code: t ? (t.code || '') : '', status: t ? t.status : ''});
  })()`);
  const manNotifs = man.found ? await notifCount('تیکت تازه', man.code) : { n: 0, texts: [] };
  const fuAll3 = await notifCount('تیکت پیگیری', '');
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvMan = man.found ? await serverRec('tickets', man.id) : { found: false };
  check('V403-6c control (manual create via saveTicket, tc-software): the ticket is created (on the server too) + exactly 1 «تیکت تازه <code> ثبت شد» notif for it (regression: the manual path still notifies) and the «تیکت پیگیری» count is unchanged from after V403-6', manForm.cat === 'tc-software' && manForm.req === RQ && man.found === true && (man.status === 'open' || man.status === 'new') && srvMan.found === true && manNotifs.n === 1 && manNotifs.texts[0].indexOf('تیکت تازه ' + man.code + ' ثبت شد') === 0 && fuAll3.n === fuAll.n, 'form=' + JSON.stringify(manForm) + ' local=' + JSON.stringify(man) + ' server=' + JSON.stringify(srvMan) + ' notifs=' + JSON.stringify(manNotifs) + ' followNotifs=' + JSON.stringify(fuAll3));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  // ================= final: no console errors =================
  check('V403-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
