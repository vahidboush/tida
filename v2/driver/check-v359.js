// check-v359.js — v3.59 drivercheck (marker v3.59-AD-BADGES):
// saveAdUpdate() (v2/work/template-v2.html, ~line 14046) changes a
// person's Office/OU in AD and creates one or two fresh OPEN tickets
// (the destination work ticket, origin 'ad-update', plus a departure
// notice, origin 'transfer-notice', when source and destination
// operators differ) — but the function ended with `store.save();
// closeDrawers(); renderUserDetail(); toast(...)` and never called
// updateNotifBadges(). The new tickets land in the acting operator's
// scope (OP1 covers ALL units, so the requester's unit is in scope;
// the work ticket is also assigned to OP1, the v2.16 assignee rule) —
// the scoped open count grows, but the badge stays stale. Every
// sibling ticket-creation path (UI creation v3.47-era, bulk ops,
// detail save) refreshes the badges. This cycle adds the same
// updateNotifBadges() call after store.save() in saveAdUpdate, with
// the marker comment; other behaviors and gates untouched. V359-6
// (transfer to منطقه ۱) is the check that proves the bug pre-fix;
// V359-8 (transfer back to منطقه ۲) proves the reverse direction;
// V359-10 (no-change save) proves the gate.
// HARNESS: the actor is the SUPERVISOR. The drawer itself is op-gated
// in the UI (requireAdmin 'op'), but the server-side update endpoint is
// sup-only (v2.34-AD-UPDATE-SUP: an op's /api/ad/user/update call is
// rejected) — so the transfer must run as sup. For sup, scopeActive()
// is false and the badge counts ALL open tickets, so a transfer that
// creates one fresh open ticket still grows the badge by 1; the bug
// (no updateNotifBadges in saveAdUpdate) shows exactly the same way.
// The fixture user is the real AD test user 0099887721 (تست ای‌دی,
// DN CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local; canonical office
// منطقه ۲, OU People) — the driver creates the local personnel record
// directly (v358 fixture style) with unit/ou/office منطقه ۲, then
// drives the REAL drawer (openAdUpdate + adUpdSaveBtn click, the same
// way v228-64 did) against the live test slapd. ouMap on the rig maps
// only منطقه ۱ -> OU=Region1, so transfer 1 moves Office+OU to
// منطقه ۱, and the reverse moves Office back to منطقه ۲ while OU stays
// منطقه ۱ (ouDn still mapped) — both create exactly one work ticket
// (srcId == destId == OP1, so the departure notice is skipped by the
// samePerson rule, as designed).
// PULL TIMER: the 5s periodic pull is stopped (clearInterval +
// __v2PullTimer=null) after the supervisor baseline, so no background
// refresh can mask the stale badge; it is restarted at the end.
// BADGE READ: the decisive badge read is taken right after the drawer
// save toast appears (the toast fires in the same synchronous block as
// the fix's updateNotifBadges call, after store.save()) — pre-fix it
// stays at the baseline (stale) while the scoped open count has grown.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.59).
// Writes v359-results.json + v359-console.log
// Usage: EXPECTED_VER=3.58 bash v2/driver/run-one.sh v359 check-v359.js profile-v359
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v359');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.59';
const LOG = OUT + '/v359-console.log';
const JSON_OUT = OUT + '/v359-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (transfer target)
const OP2 = '2442925281'; // بهروز کریمی — role-op (fixture assignee check)
const NID = '0099887721'; // تست ای‌دی — real AD test user
const AD_DN = 'CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local';
const AB1 = '359-DRAWER-1'; // transfer 1: منطقه ۲ -> منطقه ۱
const AB2 = '359-DRAWER-2'; // reverse: منطقه ۱ -> منطقه ۲ (Office only)
const AB3 = '359-DRAWER-3'; // gate: no-change save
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
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'',
      assigneeId:t.assigneeId||'', requesterId:t.requesterId||'', inScope: inScopeTicket(t), closedAt:t.closedAt||''});
  })()`);
}

// Server-side state of one record (proves what the server holds, not a local mutation).
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'',
      requesterId:d.requesterId||'', unit:d.unit||''});
  })()`);
}

async function toastLog() {
  return evj(`(function(){ return JSON.stringify(window.__toastLog || []); })()`);
}
async function clearToastLog() {
  await ev(`(function(){ window.__toastLog.length = 0; return 'ok'; })()`);
}

// #ticketBadge as the user sees it: visible text (Persian digits) + parsed count.
// NOTE: the badge stays empty until the first updateNotifBadges() (v334
// lesson) — badgeNow() syncs first, badgeVal() reads raw (so a missing
// refresh in the action under test is caught).
async function badgeVal() {
  return evj(`(function(){
    var b=document.getElementById('ticketBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function badgeNow() {
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  return badgeVal();
}
async function scopedOpenCount() {
  return evj(`(function(){
    var n=scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length;
    return JSON.stringify({n:n});
  })()`);
}

// Tickets created by one drawer save (by ablagh ref). The fixture user
// is found by its stable id: after the OP1 login the server strips
// nationalId from user records (v2.25-NID-KEEP — op view), so a
// nationalId lookup misses; the id + adDn survive the strip.
const UID = 'U-V359';
async function ticketsByAblagh(ab) {
  return evj(`(function(){
    var list=tickets.filter(function(t){ return (t.ablaghRef||'')===${J(ab)}; });
    return JSON.stringify({uid: ${J(UID)}, work: list.filter(function(t){ return t.origin==='ad-update'; }).map(function(t){ return {id:t.id, assignee:t.assigneeId||'', status:t.status}; }),
      notes: list.filter(function(t){ return t.origin==='transfer-notice'; }).map(function(t){ return {id:t.id, assignee:t.assigneeId||'', status:t.status}; }),
      other: list.filter(function(t){ return t.origin!=='ad-update' && t.origin!=='transfer-notice'; }).length});
  })()`);
}

// Live AD state of the test user (proves the LDAP write, not a local mutation).
// Reads by the user's CURRENT adDn: saveAdUpdate rewrites u.adDn when the
// entry moves OU, so the original People DN 404s after transfer 1.
async function adRead() {
  return evj(`(async function(){
    try {
      var u=users.find(function(x){ return x.id===${J(UID)}; });
      var dn=(u && u.adDn) ? u.adDn : ${J(AD_DN)};
      var j = await adCall('/api/ad/user/read', {dn: dn});
      return JSON.stringify({ok:true, office:j.office||'', ou:j.ou||'', dn:j.dn||''});
    } catch (e) { return JSON.stringify({ok:false, err:String(e && e.message || e)}); }
  })()`);
}

// Open the AD update drawer for the test user (v228-64 retry loop:
// the AD read can 429 under load; retry up to 3 times, 65s apart so a
// failed attempt lands in a fresh rate-limit window).
async function openAdDrawer() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const hasUser = await evj(`(function(){ var u=users.find(function(x){ return x.id===${J(UID)}; }); return JSON.stringify({found: !!u}); })()`);
    if (!hasUser.found) return false;
    await ev(`(function(){ delete adInfoCache[users.find(function(x){ return x.id===${J(UID)}; }).id]; return 'ok'; })()`);
    await ev(`(function(){ var u = users.find(function(x){ return x.id===${J(UID)}; }); openAdUpdate(u); return 'ok'; })()`);
    const opened = await waitFor(async () => {
      const d = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
      return d.open === true;
    }, 10000, 'AD drawer opens (attempt ' + (attempt + 1) + ')');
    if (opened) return true;
    if (attempt < 2) { log('drawer still closed after attempt ' + (attempt + 1) + '; waiting 65s for the rate-limit window to clear'); await sleep(65000); }
  }
  return false;
}

// Fill the drawer fields, click save, wait for the 'در AD ثبت شد' toast.
async function saveAdDrawer(office, ou, ablagh) {
  await clearToastLog();
  await ev(`(function(){
    document.getElementById('adUpdOffice').value = ${J(office)};
    document.getElementById('adUpdOu').value = ${J(ou)};
    document.getElementById('adUpdAblagh').value = ${J(ablagh)};
    document.getElementById('adUpdSaveBtn').click();
    return 'ok';
  })()`);
  const toasted = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD ثبت شد') >= 0;
  }, 40000, 'drawer saved toast (' + ablagh + ')');
  await sleep(1200);
  return toasted;
}

async function bulkClose(ids, reason) {
  await ev(`(function(){ window.__promptQueue=[${J(reason)}]; return 'ok'; })()`);
  return evj(`(function(){
    ticketBulkSel.clear();
    ${J(ids)}.forEach(function(id){ ticketBulkSel.add(id); });
    var n=ticketBulkClose();
    return JSON.stringify({closed:n});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V359-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.59-AD-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker358 = tpl.split('v3.58-TRIAGE-BADGES').length - 1;
  const oldMarker356 = tpl.split('v3.56-IMPORT-BADGES').length - 1;
  const oldMarker355 = tpl.split('v3.55-MYUNIT-BADGES').length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V359-0 built HTML shows ' + EXPECTED_VER + '; v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker358 === 1 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old358=' + oldMarker358 + ' old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V359-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside saveAdUpdate (between async function saveAdUpdate
  // and the next top-level function adResetForUser), right next to its
  // updateNotifBadges(). Pre-fix this is 0 — the marker check itself
  // fails pre-fix, as expected; V359-6/V359-8 are the bug proof.
  const atFn = tpl.indexOf('async function saveAdUpdate(');
  const atEnd = tpl.indexOf('async function adResetForUser(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf('updateNotifBadges();', atFn) : -1;
  check('V359-0c marker v3.59-AD-BADGES once in template, inside saveAdUpdate (next to updateNotifBadges)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1000, 'markerTpl=' + markerCount + ' inSaveAdUpdate=' + (m1 > atFn && m1 < atEnd) + ' updInSaveAdUpdate=' + (u1 > atFn && u1 < atEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V359-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V359-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V359-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // Local personnel record for the real AD test user, canonical at
  // منطقه ۲ (v228-64 sets the same fields before opening the drawer).
  await ev(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'')===${J(NID)}; });
    if (!u) {
      u = { id: 'U-V359', firstName: 'تست', lastName: 'ای‌دی', nationalId: ${J(NID)}, unit: 'منطقه ۲', ou: 'منطقه ۲', office: 'منطقه ۲', status: 'در حال کار', adDn: ${J(AD_DN)}, adSam: ${J(NID)} };
      users.push(u);
    } else {
      u.unit = 'منطقه ۲'; u.ou = 'منطقه ۲'; u.office = 'منطقه ۲';
      if (!u.adDn) u.adDn = ${J(AD_DN)};
      if (!u.adSam) u.adSam = ${J(NID)};
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var u=users.find(function(x){ return (x.nationalId||'')===${J(NID)}; });
    return JSON.stringify({found: !!u, unit: u ? (u.unit||'') : '', ou: u ? (u.ou||'') : '', office: u ? (u.office||'') : '', adDn: u ? (u.adDn||'') : ''});
  })()`);
  const adFx = await adRead();
  const srvU = await serverRec('users', 'U-V359');
  check('V359-4 fixtures: local user 0099887721 at منطقه ۲ (unit/ou/office) with the real AD DN; AD canonical (office منطقه ۲, OU People); user on the server', fx.found === true && fx.unit === 'منطقه ۲' && fx.ou === 'منطقه ۲' && fx.office === 'منطقه ۲' && fx.adDn === AD_DN && adFx.ok === true && adFx.office === 'منطقه ۲' && (adFx.ou || '').toLowerCase().indexOf('people') >= 0 && srvU.found === true, JSON.stringify({ local: fx, ad: adFx, serverUser: srvU.found }));

  // ================= baseline as supervisor; scope facts =================
  // The AD update endpoint is sup-only (v2.34-AD-UPDATE-SUP), so the
  // transfers run as sup. For sup, scopeActive() is false and the badge
  // counts ALL open tickets; adUpdatePick still returns OP1 (first-by-id).
  // Stop the 5s periodic pull so no background refresh can mask the
  // stale badge in the bug steps (restarted at the end).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const scopeFx = await evj(`(function(){
    var u=users.find(function(x){ return x.id===${J(UID)}; });
    return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'',
      scopeActive: scopeActive(), userInScope: u ? inScopeUser(u) : null,
      adPick: adUpdatePick('منطقه ۱'), adPick2: adUpdatePick('منطقه ۲')});
  })()`);
  const opBase = await badgeNow();
  const opCnt0 = await scopedOpenCount();
  check('V359-5 supervisor scope baseline: sup, test user in scope (scope inactive for sup), adUpdatePick(منطقه ۱) == adUpdatePick(منطقه ۲) == OP1 (first-by-id); badge == scoped open count', sup.level === 'sup' && sup.roleId === 'role-sup' && scopeFx.scopeActive === false && scopeFx.userInScope === true && scopeFx.adPick === OP1 && scopeFx.adPick2 === OP1 && opBase.present === true && opBase.visible === true && opBase.n === opCnt0.n && opCnt0.n >= 1, 'scope=' + JSON.stringify(scopeFx) + ' badge=' + opBase.n + ' scopedOpen=' + opCnt0.n);
  const base = opBase.n;

  // ================= THE BUG (transfer to منطقه ۱) =================
  // The drawer save creates exactly one fresh open work ticket
  // (assignee OP1 — the notice is skipped: srcId == destId == OP1) and
  // the scoped open count grows by 1; the badge is read RAW right after
  // the save toast (pull stopped): pre-fix it stays at the baseline.
  const drawer1 = await openAdDrawer();
  let t1 = { toasted: false };
  if (drawer1) t1.toasted = await saveAdDrawer('منطقه ۱', 'منطقه ۱', AB1);
  const raw1 = await badgeVal();
  const cnt1 = await scopedOpenCount();
  const tk1 = await ticketsByAblagh(AB1);
  const tl1 = await toastLog();
  check('V359-6 THE BUG (AD transfer): drawer save منطقه ۲ -> منطقه ۱ creates exactly 1 fresh open work ticket (assignee OP1, no notice — samePerson) + toast «در AD ثبت شد», and the ticket badge grows to the scoped open count WITHOUT manual sync', drawer1 === true && t1.toasted === true && tk1.work.length === 1 && tk1.work[0].assignee === OP1 && tk1.work[0].status === 'open' && tk1.notes.length === 0 && tk1.other === 0 && tl1.some(function (m) { return m.indexOf('در AD ثبت شد') >= 0; }) && raw1.n === cnt1.n && cnt1.n === base + 1, 'drawer=' + drawer1 + ' toasted=' + t1.toasted + ' work=' + JSON.stringify(tk1.work) + ' notes=' + tk1.notes.length + ' badge ' + base + '→' + raw1.n + ' (raw, no sync) scopedOpen=' + cnt1.n + ' toasts=' + JSON.stringify(tl1));
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvTk1 = tk1.work.length ? await serverRec('tickets', tk1.work[0].id) : { found: false };
  const adAfter1 = await adRead();
  check('V359-7 server proof: work ticket on the server (open, assignee OP1); AD moved (office منطقه ۱, OU Region1)', srvTk1.found === true && srvTk1.status === 'open' && srvTk1.assigneeId === OP1 && adAfter1.ok === true && adAfter1.office === 'منطقه ۱' && (adAfter1.ou || '').toLowerCase().indexOf('region1') >= 0, 'server=' + srvTk1.assigneeId + '/' + srvTk1.status + ' ad=' + JSON.stringify(adAfter1));

  // ================= reverse (transfer back to منطقه ۲) =================
  // Office back to منطقه ۲, OU stays منطقه ۱ (ouMap has no منطقه ۲, so
  // only the Office changes) — again exactly one fresh open work ticket
  // to OP1; the badge must grow by 1 again without manual sync.
  const drawer2 = await openAdDrawer();
  let t2 = { toasted: false };
  if (drawer2) t2.toasted = await saveAdDrawer('منطقه ۲', 'منطقه ۱', AB2);
  const raw2 = await badgeVal();
  const cnt2 = await scopedOpenCount();
  const tk2 = await ticketsByAblagh(AB2);
  check('V359-8 reverse (AD transfer back): drawer save منطقه ۱ -> منطقه ۲ (Office only) creates exactly 1 fresh open work ticket (assignee OP1) + toast, and the ticket badge grows to the scoped open count WITHOUT manual sync', drawer2 === true && t2.toasted === true && tk2.work.length === 1 && tk2.work[0].assignee === OP1 && tk2.work[0].status === 'open' && tk2.notes.length === 0 && tk2.other === 0 && raw2.n === cnt2.n && cnt2.n === base + 2, 'drawer=' + drawer2 + ' toasted=' + t2.toasted + ' work=' + JSON.stringify(tk2.work) + ' notes=' + tk2.notes.length + ' badge ' + (base + 1) + '→' + raw2.n + ' (raw, no sync) scopedOpen=' + cnt2.n);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvTk2 = tk2.work.length ? await serverRec('tickets', tk2.work[0].id) : { found: false };
  const adAfter2 = await adRead();
  check('V359-9 server proof: second work ticket on the server (open, assignee OP1); AD office back to منطقه ۲ (OU still Region1)', srvTk2.found === true && srvTk2.status === 'open' && srvTk2.assigneeId === OP1 && adAfter2.ok === true && adAfter2.office === 'منطقه ۲' && (adAfter2.ou || '').toLowerCase().indexOf('region1') >= 0, 'server=' + srvTk2.assigneeId + '/' + srvTk2.status + ' ad=' + JSON.stringify(adAfter2));

  // ================= gate: no-change save creates no ticket =================
  // Save again with the same values (Office منطقه ۲, OU منطقه ۱):
  // changed=[] so no ticket is created and the badge must stay put.
  const drawer3 = await openAdDrawer();
  let t3 = { toasted: false };
  if (drawer3) t3.toasted = await saveAdDrawer('منطقه ۲', 'منطقه ۱', AB3);
  const raw3 = await badgeVal();
  const cnt3 = await scopedOpenCount();
  const tk3 = await ticketsByAblagh(AB3);
  check('V359-10 gate: drawer save with NO change (same Office/OU) — toast «در AD ثبت شد» but no ticket is created and the badge is UNCHANGED (raw, no sync)', drawer3 === true && t3.toasted === true && tk3.work.length === 0 && tk3.notes.length === 0 && tk3.other === 0 && raw3.n === base + 2 && cnt3.n === base + 2, 'drawer=' + drawer3 + ' toasted=' + t3.toasted + ' tickets=' + JSON.stringify(tk3) + ' badge ' + (base + 2) + '→' + raw3.n + ' (raw, no sync) scopedOpen=' + cnt3.n);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Bulk-close the first work ticket (open, assigned to OP1, in scope)
  // — the v3.16 sibling path must refresh the badge itself.
  const w1id = tk1.work.length ? tk1.work[0].id : '';
  const bBefore11 = (await badgeNow()).n;
  const cntBefore11 = await scopedOpenCount();
  await clearToastLog();
  const bulk11 = await bulkClose([w1id], 'بسته شد — تست v359');
  await sleep(1500);
  const tAfter11 = await ticketState(w1id);
  const rawAfter11 = await badgeVal();
  const cntAfter11 = await scopedOpenCount();
  const tlog11 = await toastLog();
  check('V359-11 sibling bulk close still refreshes the badge: bulk-close the first work ticket (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', w1id !== '' && bulk11.closed === 1 && tAfter11.found === true && tAfter11.status === 'closed' && !!tAfter11.closedAt && bBefore11 === cntBefore11.n && bBefore11 === base + 2 && rawAfter11.n === bBefore11 - 1 && cntAfter11.n === bBefore11 - 1 && tlog11.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk11) + ' local=' + tAfter11.status + ' badge ' + bBefore11 + '→' + rawAfter11.n + ' (raw, no sync) scopedOpen=' + cntAfter11.n + ' toasts=' + JSON.stringify(tlog11));

  // ================= final badge agrees with the scoped open count =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  const srvW1Fin = w1id ? await serverRec('tickets', w1id) : { found: false };
  check('V359-12 final badge agrees with the scoped open count and equals baseline+1 (transfer +1, reverse +1, gate +0, sibling bulk close -1); first work ticket closed on the server', fin.present === true && fin.n === cntF.n && fin.n === base + 1 && srvW1Fin.found === true && srvW1Fin.status === 'closed', 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + base + ' serverW1=' + srvW1Fin.status);
  note('badge arithmetic: baseline ' + base + ' +1 (V359-6 transfer to منطقه ۱) +1 (V359-8 transfer back) +0 (V359-10 gate) -1 (V359-11 sibling bulk close) = ' + (base + 1));
  check('V359-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
