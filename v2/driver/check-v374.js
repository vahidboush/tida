// check-v374.js — v3.74 drivercheck (marker v3.74-LATE-FIRST):
// ticketSlaState() for an OPEN ticket only returns 'breached' when the
// ticket was NEVER answered (!firstResponseAt and now > first due). A
// ticket answered AFTER its first-response deadline — firstResponseAt set
// but later than ticketDue(t,'first') — shows 'ok' while open, and flips
// to 'breached' the moment it is resolved, because the resolved/closed
// branch above already applies the firstOk test (firstResponseAt <=
// ticketDue 'first'). So while the ticket is still open — exactly when
// action is possible — it is invisible in the «نقض SLA» queue, the breach
// counts (dashboard, queue badge, operator breached list) and the CSV
// export, all of which read ticketSlaState(). The fix applies the same
// firstOk test to the open branch: a late first answer is a historical
// breach that stays breached until resolve. The sweep is untouched: its
// first-breach notif still requires !firstResponseAt (no notif for an
// already-answered ticket), and the once-a-day keys are unchanged.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v367, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() call for the sweep regression only — the
// state bug is checked by direct ticketSlaState() eval, no sweep needed.
//   A: open, created 10h ago, firstResponseAt 6h after creation (2h LATE),
//      resolve due in ~14h -> MUST be 'breached' (pre-fix: 'ok' — THE BUG)
//   B: open, created 10h ago, firstResponseAt 2h after creation (on time)
//      -> 'ok' pre and post (control)
//   C: open, created 10h ago, firstResponseAt '' -> 'breached' pre and post
//      (control; also the sweep regression: exactly 1 first-breach notif)
//   D: resolved, created 30h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 20h after creation (inside the 24h resolve due) ->
//      'breached' pre and post (proves the resolved branch already did it)
//   E: pending, created 4h ago, pendingSince 3h ago, firstResponseAt '' ->
//      first due in ~3h (live pause) -> 'ok' pre and post (pause guard)
// Pre-fix: V374-0c fails (marker 0) + V374-5 fails (A is 'ok') = 9/11.
// Post-fix: 11/11. (V374-6's warned total also counts the pilot ticket
// T-1405-0001's first-breach notif — the load-time sweep pushed only its
// resolve-breach, so the direct sweep is the second sweep that pushes its
// first-breach, v367 behavior — so warned is asserted >= 1, not === 1.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.73).
// Writes v374-results.json + v374-console.log
// Usage: EXPECTED_VER=3.73 bash v2/driver/run-one.sh v374 check-v374.js profile-v374
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v374');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.73';
const LOG = OUT + '/v374-console.log';
const JSON_OUT = OUT + '/v374-results.json';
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
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||''});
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
  { id: 'T-V374-LATE', code: 'T-V374-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V374-ONTIME', code: 'T-V374-ONTIME', ageH: 10, firstAfterH: 2, status: 'open' },
  { id: 'T-V374-UNANSWERED', code: 'T-V374-UNANSWERED', ageH: 10, firstAfterH: null, status: 'open' },
  { id: 'T-V374-RESOLVED', code: 'T-V374-RESOLVED', ageH: 30, firstAfterH: 6, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V374-PEND', code: 'T-V374-PEND', ageH: 4, pendingH: 3, firstAfterH: null, status: 'pending' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V374-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.74-LATE-FIRST';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker373 = tpl.split('v3.73-RESOLVED-NO-DATE').length - 1;
  const oldMarker371 = tpl.split('v3.71-SWEEP-BOOT').length - 1;
  const oldMarker370 = tpl.split('v3.70-SWEEP-PERIODIC').length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V374-0 built HTML shows ' + EXPECTED_VER + '; v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V374-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSlaState (between function ticketSlaState and
  // the next top-level function ticketHist), on the new open-branch line
  // that breaches when firstResponseAt is later than the first due.
  // Pre-fix this is 0 — the marker check itself fails pre-fix, as expected.
  const atFn = tpl.indexOf('function ticketSlaState(');
  const atEnd = tpl.indexOf('function ticketHist(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf("t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t, 'first')", atFn) : -1;
  check('V374-0c marker v3.74-LATE-FIRST once in template, inside ticketSlaState (open branch: firstResponseAt later than the first due -> breached)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSlaState=' + (m1 > atFn && m1 < atEnd) + ' lineInSlaState=' + (u1 > atFn && u1 < atEnd));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V374-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V374-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V374-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the five fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V374 notifs + slaWarned
  // keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v374 (' + d.id + ')', desc: 'فیکسچر درایور v374', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V374') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V374-LATE','T-V374-ONTIME','T-V374-UNANSWERED','T-V374-RESOLVED','T-V374-PEND'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, firstLate: !!t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t,'first'), firstDueInH: Math.round((ticketDue(t,'first') - Date.now())/3600000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V374-4 fixtures: 5 tickets on the server (open/pending/resolved, assignee OP1) with the right SLA math — LATE first answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h), ONTIME answered on time (firstLate false), UNANSWERED never answered, RESOLVED answered late + resolved inside the 24h resolve due, PEND pending with the live pause pushing its first due to ~+3h', fx['T-V374-LATE'].found === true && fx['T-V374-LATE'].status === 'open' && fx['T-V374-LATE'].firstLate === true && fx['T-V374-LATE'].firstDueInH <= -5 && fx['T-V374-LATE'].firstDueInH >= -7 && fx['T-V374-LATE'].dueInH >= 13 && fx['T-V374-LATE'].dueInH <= 15 && fx['T-V374-ONTIME'].found === true && fx['T-V374-ONTIME'].status === 'open' && fx['T-V374-ONTIME'].firstLate === false && fx['T-V374-UNANSWERED'].found === true && fx['T-V374-UNANSWERED'].status === 'open' && fx['T-V374-RESOLVED'].found === true && fx['T-V374-RESOLVED'].status === 'resolved' && fx['T-V374-RESOLVED'].firstLate === true && fx['T-V374-PEND'].found === true && fx['T-V374-PEND'].status === 'pending' && fx['T-V374-PEND'].firstDueInH >= 2 && fx['T-V374-PEND'].firstDueInH <= 4 && fx['T-V374-PEND'].dueInH >= 21 && srvFx['T-V374-LATE'].found === true && srvFx['T-V374-LATE'].status === 'open' && srvFx['T-V374-ONTIME'].found === true && srvFx['T-V374-UNANSWERED'].found === true && srvFx['T-V374-RESOLVED'].found === true && srvFx['T-V374-RESOLVED'].status === 'resolved' && srvFx['T-V374-PEND'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseLateFirst = await notifCount('T-V374-LATE', 'مهلت اولین پاسخ را رد کرد');
  const baseLateRes = await notifCount('T-V374-LATE', 'مهلت حل');
  const baseUnFirst = await notifCount('T-V374-UNANSWERED', 'مهلت اولین پاسخ را رد کرد');
  check('V374-5a baseline: no V374 first-breach / resolve notif yet for LATE or UNANSWERED (load-time sweep ran before the fixtures existed)', baseLateFirst.n === 0 && baseLateRes.n === 0 && baseUnFirst.n === 0, 'lateFirst=' + baseLateFirst.n + ' lateRes=' + baseLateRes.n + ' unFirst=' + baseUnFirst.n);

  // ================= THE BUG (direct ticketSlaState eval) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V374-LATE','T-V374-ONTIME','T-V374-UNANSWERED','T-V374-RESOLVED','T-V374-PEND'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasLate = breached.indexOf('T-V374-LATE') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  // Pre-fix: LATE is 'ok' (the open branch never looks at a late
  // firstResponseAt) and is missing from the breached set — the queue /
  // counts / CSV all undercount while the ticket is still open.
  check('V374-5 THE BUG (ticketSlaState): LATE (open, answered 2h after its 4h first-response deadline) is breached — same as RESOLVED (already breached pre-fix: the resolved branch applies the firstOk test) — while ONTIME (answered in time) and PEND (pending pause pushes its first due to ~+3h) stay ok, and UNANSWERED (never answered, first due passed) is breached; the breached set (what the «نقض SLA» queue + counts read) contains LATE', st['T-V374-LATE'] === 'breached' && st['T-V374-ONTIME'] === 'ok' && st['T-V374-UNANSWERED'] === 'breached' && st['T-V374-RESOLVED'] === 'breached' && st['T-V374-PEND'] === 'ok' && st._breachedHasLate === true, 'states=' + JSON.stringify(st));

  // ================= sweep regression (one direct sweep) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterUnFirst = await notifCount('T-V374-UNANSWERED', 'مهلت اولین پاسخ را رد کرد');
  const afterLateFirst = await notifCount('T-V374-LATE', 'مهلت اولین پاسخ را رد کرد');
  const afterLateRes = await notifCount('T-V374-LATE', 'مهلت حل');
  const afterPend = await notifCount('T-V374-PEND', 'مهلت');
  const afterOntime = await notifCount('T-V374-ONTIME', 'مهلت');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V374-6 sweep regression: one ticketSweeps() pushes exactly 1 first-breach notif for UNANSWERED (sweep intact) and NO first-breach / resolve notif for LATE (already answered — the sweep still needs !firstResponseAt; only its state display changed) and none for PEND / ONTIME; warned >= 1 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 1 && afterUnFirst.n === 1 && afterLateFirst.n === 0 && afterLateRes.n === 0 && afterPend.n === 0 && afterOntime.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' unFirst=' + afterUnFirst.n + ' lateFirst=' + afterLateFirst.n + ' lateRes=' + afterLateRes.n + ' pend=' + afterPend.n + ' ontime=' + afterOntime.n + ' pilotFirst=' + afterPilotFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V374-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
