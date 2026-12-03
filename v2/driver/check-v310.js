// check-v310.js — v3.10 drivercheck (marker v3.10-NOTIF-READ-ALL-SCOPED):
// «خوانده‌شدن همه» (markNotifsRead) only marks the notifications VISIBLE
// to the current role read — a ticket notif whose ticket is out of scope
// stays unread (its role still sees it as new), while visible notifs
// become read and the badge hides. Both callers get the new behavior:
// the header panel read-all button AND the dashboard ticket-notif box
// button (which calls markNotifsRead on open). Guards: dismiss (v2.42),
// clear-all (v2.42) and the v27-48g info-notif case keep working.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.10).
// Writes v310-results.json + v310-console.log
// Usage: bash v2/driver/run-one.sh v310 check-v310.js profile-v310 [EXPECTED_VER=3.09]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v310');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.10';
const LOG = OUT + '/v310-console.log';
const JSON_OUT = OUT + '/v310-results.json';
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

async function openHeadPanel() {
  await ev(`(function(){ var p=document.getElementById('headNotifPanel'); if(p && p.hidden) document.getElementById('headNotifBtn').click(); else if(p) renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(600);
}

async function panelState() {
  return evj(`(function(){
    var p=document.getElementById('headNotifPanel');
    var rows=[...document.querySelectorAll('#headNotifList .hp-row')].map(r=>({kind:r.dataset.nkind||'', ref:r.dataset.nref||'', nid:r.dataset.nid||'', unread:r.classList.contains('unread'), bold:getComputedStyle(r).fontWeight, text:r.textContent.slice(0,60)}));
    var b=document.getElementById('headNotifBadge');
    return JSON.stringify({ hidden: p ? !!p.hidden : null, rows: rows,
      badgeHidden: b ? b.style.display==='none' : null, badge: b ? b.textContent : '', unread: (typeof unreadNotifCount==='function') ? unreadNotifCount() : -1 });
  })()`);
}

async function notifState() {
  return evj(`(function(){
    return JSON.stringify((notifs||[]).map(n=>({kind:n.kind||'', ref:n.ref||'', read:!!n.read, visible: (typeof notifVisible==='function') ? notifVisible(n) : null})));
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V310-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V310-0 built HTML shows ' + EXPECTED_VER + ' + scoped read-all (markNotifsRead filters notifVisible)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('notifs.filter(notifVisible)') >= 0 && tpl.indexOf('v3.10-NOTIF-READ-ALL-SCOPED') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0));
  check('V310-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V310-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V310-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V310-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level });
  })()`);
  if (!sw) { check('V310-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V310-4 unlock as role-sw (R-P12, 4 scopes)', sw.roleId === 'role-sw' && sw.level === 'op', sw.name + ' / ' + sw.id);
  note('sw fixture: ' + sw.name + ' scopes=[' + (sw.scopes || []).join(',') + ']');

  // ================= resolve mine (visible) vs other (out-of-scope) tickets =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var mine = tickets.find(t => t.assigneeId === ${J(sw.id)});
    var other = tickets.find(t => {
      if (!t.requesterId || t.requesterId === ${J(sw.id)}) return false;
      if (t.assigneeId === ${J(sw.id)}) return false;
      if ((t.ccIds || []).indexOf(${J(sw.id)}) >= 0) return false;
      var ue = users.find(x => x.id === t.requesterId);
      return !!(ue && ue.unit && scopes.indexOf(ue.unit) < 0);
    });
    var outUser = users.find(x => x.unit && scopes.indexOf(x.unit) < 0);
    return JSON.stringify({ mineId: mine ? mine.id : null, mineCode: mine ? (mine.code || '') : '',
      otherId: other ? other.id : null, otherCode: other ? (other.code || '') : '',
      outUserId: outUser ? outUser.id : null, outUserUnit: outUser ? (outUser.unit || '') : '' });
  })()`);
  if (!fx.mineId) {
    await ev(`(function(){
      tickets.push(normalizeTicket({ id: 'T-V310-MINE', code: 'T-V310-MINE', title: 'تیکت تستی v310 (فیکسچر role-sw)', desc: 'فیکسچر درایور v310', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: 'U-P023', assigneeId: ${J(sw.id)}, createdAt: new Date().toISOString() }));
      return 'ok'; })()`);
    fx.mineId = 'T-V310-MINE'; fx.mineCode = 'T-V310-MINE';
    note('V310 mine fixture created: T-V310-MINE');
  }
  if (!fx.otherId) {
    if (!fx.outUserId) { check('V310-5 out-of-scope ticket: an outside-scope requester exists', false, 'no outside-scope user'); return; }
    await ev(`(function(){
      tickets.push(normalizeTicket({ id: 'T-V310-OTHER', code: 'T-V310-OTHER', title: 'تیکت تستی v310 (خارج از محدوده role-sw)', desc: 'فیکسچر درایور v310', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(fx.outUserId)}, assigneeId: '', createdAt: new Date().toISOString() }));
      return 'ok'; })()`);
    fx.otherId = 'T-V310-OTHER'; fx.otherCode = 'T-V310-OTHER';
    note('V310 other fixture created: T-V310-OTHER (requester unit ' + fx.outUserUnit + ')');
  }
  check('V310-5 mine + other tickets resolved (mine visible, other out-of-scope)', !!fx.mineId && !!fx.otherId, 'mine=' + fx.mineCode + ' other=' + fx.otherCode);
  const vis = await evj(`(function(){
    var m = tickets.find(t => t.id === ${J(fx.mineId)});
    var o = tickets.find(t => t.id === ${J(fx.otherId)});
    return JSON.stringify({ mineVisible: m ? inScopeTicket(m) : null, otherVisible: o ? inScopeTicket(o) : null });
  })()`);
  check('V310-6 scope gate: mine ticket visible, other ticket invisible to role-sw', vis.mineVisible === true && vis.otherVisible === false, JSON.stringify(vis));

  // ================= seed: visible ticket + visible info + invisible ticket =================
  await ev(`(function(){
    notifs = [];
    pushNotif('ticket', 'تیکت تازه ' + ${J(fx.mineCode)} + ' ثبت شد: تست', ${J(fx.mineId)});
    pushNotif('info', 'اطلاعیه تست v310 (همه‌قابل‌مشاهده)', '');
    pushNotif('ticket', 'تیکت تازه ' + ${J(fx.otherCode)} + ' ثبت شد: تست', ${J(fx.otherId)});
    return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await openHeadPanel();
  const st0 = await panelState();
  const ns0 = await notifState();
  const kinds0 = st0.rows.map(r => r.kind).sort().join(',');
  check('V310-7 panel lists only the two visible notifs as unread (mine ticket + info); out-of-scope ticket notif hidden from panel', st0.hidden === false && st0.rows.length === 2 && kinds0.indexOf('ticket') >= 0 && kinds0.indexOf('info') >= 0 && st0.rows.every(r => r.unread === true), JSON.stringify(st0.rows));
  check('V310-8 badge counts visible-only unread (2) — the invisible notif is not counted', st0.badgeHidden === false && st0.unread === 2 && ns0.length === 3 && ns0.filter(n => !n.read).length === 3 && ns0.filter(n => !n.read && n.visible).length === 2, 'unread=' + st0.unread + ' notifs=' + JSON.stringify(ns0));

  // ================= read-all (header panel): visible read, invisible stays unread =================
  await ev(`(function(){ document.getElementById('headNotifReadAll').click(); return 'ok'; })()`);
  await sleep(600);
  const st1 = await panelState();
  const ns1 = await notifState();
  const mineN = ns1.find(n => n.kind === 'ticket' && n.ref === fx.mineId);
  const infoN = ns1.find(n => n.kind === 'info');
  const otherN = ns1.find(n => n.kind === 'ticket' && n.ref === fx.otherId);
  check('V310-9 read-all marks the visible ticket + info notifs read', !!(mineN && mineN.read === true && infoN && infoN.read === true), JSON.stringify(ns1));
  check('V310-10 read-all leaves the out-of-scope ticket notif UNREAD (still new for its role)', !!(otherN && otherN.read === false), JSON.stringify(ns1));
  check('V310-11 badge hides after scoped read-all (visible unread 0) and panel rows lose unread', st1.badgeHidden === true && st1.unread === 0 && st1.rows.length === 2 && st1.rows.every(r => r.unread === false), 'badgeHidden=' + st1.badgeHidden + ' unread=' + st1.unread + ' rows=' + JSON.stringify(st1.rows));

  // ================= second caller: dashboard ticket-notif box button =================
  await ev(`(function(){ var b=document.getElementById('ticketNotifBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const ns2 = await notifState();
  const boxVis = await ev(`(function(){ var b=document.getElementById('ticketNotifBox'); return b ? b.style.display : 'nobtn'; })()`);
  const otherN2 = ns2.find(n => n.kind === 'ticket' && n.ref === fx.otherId);
  check('V310-12 ticket-notif box open (2nd markNotifsRead caller) still leaves the out-of-scope notif unread', boxVis !== 'none' && boxVis !== 'nobtn' && !!(otherN2 && otherN2.read === false) && ns2.filter(n => !n.read && n.visible).length === 0, 'box=' + boxVis + ' notifs=' + JSON.stringify(ns2));
  await ev(`(function(){ var b=document.getElementById('ticketNotifBtn'); if(b && document.getElementById('ticketNotifBox').style.display !== 'none') b.click(); return 'ok'; })()`);
  await sleep(400);

  // ================= v2.42 guards: dismiss / clear-all =================
  await openHeadPanel();
  const badgeBefore = await panelState();
  await ev(`(function(){ var b=document.querySelector('#headNotifList .hp-row[data-nkind="info"] .hp-x'); if(b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const afterDismiss = await panelState();
  check('V310-13 dismiss (×) still removes one row (v2.42 guard)', afterDismiss.rows.length === badgeBefore.rows.length - 1 && !afterDismiss.rows.some(r => r.kind === 'info'), 'before=' + badgeBefore.rows.length + ' after=' + afterDismiss.rows.length);
  await ev(`(function(){ document.getElementById('headNotifClearAll').click(); return 'ok'; })()`);
  await sleep(600);
  const afterClear = await panelState();
  check('V310-14 clear-all still empties the panel to «اعلانی نیست» + badge hidden (panel stays open)', afterClear.rows.length === 0 && afterClear.badgeHidden === true && afterClear.hidden === false, JSON.stringify(afterClear));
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
