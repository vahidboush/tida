// check-v308.js — v3.08 drivercheck (marker v3.08-NOTIF-READ-ONE):
// clicking a notification row in the header panel marks that ONE item
// read (badge decrements, row loses its bold unread style) — while
// navigation (v2.85-NOTIF-NAV), dismiss/clear-all/read-all (v2.42) keep
// working. Unknown kinds and stale refs stay put (panel stays open, no
// navigation) but are still marked read (they were seen).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.08).
// Writes v308-results.json + v308-console.log
// Usage: bash v2/driver/run-one.sh v308 check-v308.js profile-v308 [EXPECTED_VER=3.07]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v308');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.08';
const LOG = OUT + '/v308-console.log';
const JSON_OUT = OUT + '/v308-results.json';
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
    var rows=[...document.querySelectorAll('#headNotifList .hp-row')].map(r=>({kind:r.dataset.nkind||'', ref:r.dataset.nref||'', nid:r.dataset.nid||'', unread:r.classList.contains('unread'), bold:getComputedStyle(r).fontWeight, cursor:r.style.cursor||'', text:r.textContent.slice(0,60)}));
    var b=document.getElementById('headNotifBadge');
    return JSON.stringify({ hidden: p ? !!p.hidden : null, rows: rows,
      badgeHidden: b ? b.style.display==='none' : null, badge: b ? b.textContent : '', unread: (typeof unreadNotifCount==='function') ? unreadNotifCount() : -1 });
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V308-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V308-0 built HTML shows ' + EXPECTED_VER + ' + per-item read (data-nid rows, unread class, markNotifRead)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('data-nid') >= 0 && built.indexOf(' unread') >= 0 && built.indexOf('markNotifRead') >= 0 && tpl.indexOf('v3.08-NOTIF-READ-ONE') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0));
  check('V308-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V308-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V308-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));

  // ================= seed three notifs against real refs =================
  const refs = await evj(`(function(){
    var t=(tickets||[])[0], s=(servers||[])[0];
    window.__t308={ tid: t?t.id:'', tcode: t?(t.code||''):'', sid: s?s.id:'', sname: s?(s.name||''):'' };
    accessReviews.unshift({id:'RV-T308', status:'pending', userId:'', userName:'کاربر تست', createdAt:new Date().toISOString(), oldPostName:'', newPostName:'', oldUnit:'واحد الف', newUnit:'واحد ب', createdBy:'تست', accesses:[], assets:[]});
    if(window.__t308.tid) pushNotif('ticket', 'تیکت تست اعلان ' + window.__t308.tcode, window.__t308.tid);
    if(window.__t308.sid) pushNotif('server', 'سرور تست اعلان ' + window.__t308.sname, window.__t308.sid);
    pushNotif('review', 'بررسی تست اعلان', 'RV-T308');
    return JSON.stringify(window.__t308);
  })()`);
  check('V308-3 seed data has a visible ticket + server for the notif refs', !!refs.tid && !!refs.sid, JSON.stringify(refs));
  await openHeadPanel();
  const st0 = await panelState();
  const kinds = st0.rows.map(r => r.kind).sort().join(',');
  check('V308-4 panel lists all three seeded notifs as unread rows (class unread, data-nid set)', st0.hidden === false && st0.rows.length >= 3 && kinds.indexOf('review') >= 0 && kinds.indexOf('server') >= 0 && kinds.indexOf('ticket') >= 0 && st0.rows.every(r => r.unread === true && r.nid !== ''), JSON.stringify(st0.rows));
  check('V308-5 unread badge shows 3 and unread rows render bold (font-weight 700)', st0.badgeHidden === false && st0.unread === 3 && st0.rows.every(r => r.bold === '700' || r.bold === 700), 'unread=' + st0.unread + ' bold=' + st0.rows.map(r => r.bold).join(','));

  // ================= review row first: the 5s server poll wipes the in-memory
  // review seed, so re-seed + open + click + read in ONE synchronous block
  // (v285-8 pattern) — the click marks the review notif read AND navigates.
  const rv = await evj(`(function(){
    if(!accessReviews.some(r=>r.id==='RV-T308')) accessReviews.unshift({id:'RV-T308', status:'pending', userId:'', userName:'کاربر تست', createdAt:new Date().toISOString(), oldPostName:'', newPostName:'', oldUnit:'واحد الف', newUnit:'واحد ب', createdBy:'تست', accesses:[], assets:[]});
    var _p=document.getElementById('headNotifPanel');
    if(_p && _p.hidden) document.getElementById('headNotifBtn').click(); else if(_p) renderHeadNotifPanel();
    var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='review');
    if(!r) return JSON.stringify({found:false});
    var wasUnread=r.classList.contains('unread');
    r.click();
    var sec=document.querySelector('.set-sec[data-setsec="users"]');
    var mgr=document.getElementById('accessReviewsMgr');
    var n=(notifs||[]).find(x=>x.kind==='review' && x.ref==='RV-T308');
    return JSON.stringify({found:true, wasUnread:wasUnread, usersOn: sec ? sec.classList.contains('on') : null, mgr: !!mgr, mgrHasTest: mgr ? mgr.textContent.indexOf('کاربر تست') >= 0 : false, unread: unreadNotifCount(), reviewRead: n ? !!n.read : null});
  })()`);
  check('V308-6 click review row → settings/users opens AND that one notif is now read (unread 3→2)', rv.found === true && rv.wasUnread === true && rv.usersOn === true && rv.mgrHasTest === true && rv.reviewRead === true && rv.unread === 2, JSON.stringify(rv));
  await ev(`(function(){ var i=accessReviews.findIndex(r=>r.id==='RV-T308'); if(i>=0) accessReviews.splice(i,1); return 'ok'; })()`);
  await sleep(400);

  // ================= ticket row -> ticket detail + that one notif read =================
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await openHeadPanel();
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='ticket'); if(r) r.click(); return 'ok'; })()`);
  await sleep(900);
  const tk = await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); var n=(notifs||[]).find(x=>x.kind==='ticket' && x.ref===window.__t308.tid); return JSON.stringify({ open: !!(d && d.classList.contains('open')), title: (document.getElementById('ticketDetailTitle')||{textContent:''}).textContent, code: window.__t308.tcode, unread: unreadNotifCount(), ticketRead: n ? !!n.read : null }); })()`);
  check('V308-7 click ticket row → detail opens AND that one notif is now read (unread 2→1)', tk.open === true && tk.title.indexOf(tk.code) >= 0 && tk.code !== '' && tk.ticketRead === true && tk.unread === 1, JSON.stringify(tk));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ================= server row -> server card + that one notif read =================
  await openHeadPanel();
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='server'); if(r) r.click(); return 'ok'; })()`);
  await sleep(900);
  const sv = await evj(`(function(){ var d=document.getElementById('serverDetailDrawer'); var n=(notifs||[]).find(x=>x.kind==='server' && x.ref===window.__t308.sid); return JSON.stringify({ open: !!(d && d.classList.contains('open')), title: (document.getElementById('serverDetailTitle')||{textContent:''}).textContent, name: window.__t308.sname, unread: unreadNotifCount(), serverRead: n ? !!n.read : null }); })()`);
  check('V308-8 click server row → card opens AND that one notif is now read (unread 1→0, badge hidden)', sv.open === true && sv.title.indexOf(sv.name) >= 0 && sv.name !== '' && sv.serverRead === true && sv.unread === 0, JSON.stringify(sv));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ================= unknown kind: no navigation, panel stays open, still marked read =================
  await ev(`(function(){ showView('home'); pushNotif('mystery', 'اعلان ناشناخته تست', ''); return 'ok'; })()`);
  await sleep(400);
  await openHeadPanel();
  const before = await panelState();
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='mystery'); if(r) r.click(); return 'ok'; })()`);
  await sleep(700);
  const after = await panelState();
  const myRow = after.rows.find(r => r.kind === 'mystery');
  check('V308-9 click unknown-kind row → no navigation, panel stays open, but the row is marked read (unread 1→0, bold gone)', before.rows.some(r => r.kind === 'mystery' && r.unread === true) && before.unread === 1 && after.hidden === false && after.unread === 0 && myRow && myRow.unread === false && (myRow.bold !== '700' && myRow.bold !== 700), 'beforeHidden=' + before.hidden + ' beforeUnread=' + before.unread + ' afterHidden=' + after.hidden + ' afterUnread=' + after.unread + ' rows=' + JSON.stringify(after.rows));
  // The read state persists across a panel re-render (saved via saveColl).
  await ev(`(function(){ renderHeadNotifPanel(); return 'ok'; })()`);
  await sleep(400);
  const rerender = await panelState();
  check('V308-10 read state persists across panel re-render (mystery row still not-unread)', rerender.rows.some(r => r.kind === 'mystery' && r.unread === false) && rerender.unread === 0, JSON.stringify(rerender.rows));

  // ================= v2.42 guards: dismiss / read-all / clear-all =================
  const badgeBefore = await panelState();
  await ev(`(function(){ var b=document.querySelector('#headNotifList .hp-row[data-nkind="mystery"] .hp-x'); if(b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const afterDismiss = await panelState();
  check('V308-11 dismiss (×) still removes one row (v2.42 guard)', afterDismiss.rows.length === badgeBefore.rows.length - 1 && !afterDismiss.rows.some(r => r.kind === 'mystery'), 'before=' + badgeBefore.rows.length + ' after=' + afterDismiss.rows.length);
  await ev(`(function(){ document.getElementById('headNotifReadAll').click(); return 'ok'; })()`);
  await sleep(600);
  const afterRead = await panelState();
  check('V308-12 read-all still clears the unread badge', afterRead.badgeHidden === true, 'badgeHidden=' + afterRead.badgeHidden);
  await ev(`(function(){ document.getElementById('headNotifClearAll').click(); return 'ok'; })()`);
  await sleep(600);
  const afterClear = await panelState();
  check('V308-13 clear-all still empties the panel to «اعلانی نیست» + badge hidden (panel stays open)', afterClear.rows.length === 0 && afterClear.badgeHidden === true && afterClear.hidden === false, JSON.stringify(afterClear));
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
