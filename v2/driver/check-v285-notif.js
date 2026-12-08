// check-v285-notif.js — v3.80 drivercheck (marker v2.85-NOTIF-NAV):
// clicking a notification row in the header panel opens its target —
// ticket detail, server card, or the access-review list (settings ->
// users). Unknown kinds and stale refs stay put (panel stays open, no
// navigation). Guards the v2.42 dismiss/clear-all/read-all behaviour.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html.
// Writes v285-notif-results.json + v285-notif-console.log
// Usage: bash v2/driver/run-one.sh v285-notif check-v285-notif.js profile-v285-notif
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v285-notif');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v285-notif-console.log';
const JSON_OUT = OUT + '/v285-notif-results.json';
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
    var rows=[...document.querySelectorAll('#headNotifList .hp-row')].map(r=>({kind:r.dataset.nkind||'', ref:r.dataset.nref||'', cursor:r.style.cursor||'', text:r.textContent.slice(0,60)}));
    var b=document.getElementById('headNotifBadge');
    return JSON.stringify({ hidden: p ? !!p.hidden : null, rows: rows,
      badgeHidden: b ? b.style.display==='none' : null, badge: b ? b.textContent : '' });
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V285-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the bump + marker =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V285-0 built HTML shows v3.80 + clickable rows (marker lives in the template source: minifier strips JS comments)', built.indexOf('APP_VERSION="3.80"') >= 0 && built.indexOf('v3.80 • شبکه‌ای') >= 0 && built.indexOf('data-nkind') >= 0 && tpl.indexOf('v2.85-NOTIF-NAV') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.80"') >= 0));
  check('V285-0b clean build has no pilot names and shows 3.80', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="3.80"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V285-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V285-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));

  // ================= seed three notifs against real refs =================
  // The review seed lives only in memory (no store.save): it must render
  // in the panel and in the settings review list, then is removed again.
  const refs = await evj(`(function(){
    var t=(tickets||[])[0], s=(servers||[])[0];
    window.__t285={ tid: t?t.id:'', tcode: t?(t.code||''):'', sid: s?s.id:'', sname: s?(s.name||''):'' };
    accessReviews.unshift({id:'RV-T285', status:'pending', userId:'', userName:'کاربر تست', createdAt:new Date().toISOString(), oldPostName:'', newPostName:'', oldUnit:'واحد الف', newUnit:'واحد ب', createdBy:'تست', accesses:[], assets:[]});
    if(window.__t285.tid) pushNotif('ticket', 'تیکت تست اعلان ' + window.__t285.tcode, window.__t285.tid);
    if(window.__t285.sid) pushNotif('server', 'سرور تست اعلان ' + window.__t285.sname, window.__t285.sid);
    pushNotif('review', 'بررسی تست اعلان', 'RV-T285');
    return JSON.stringify(window.__t285);
  })()`);
  check('V285-3 seed data has a visible ticket + server for the notif refs', !!refs.tid && !!refs.sid, JSON.stringify(refs));
  await openHeadPanel();
  const st0 = await panelState();
  const kinds = st0.rows.map(r => r.kind).sort().join(',');
  check('V285-4 panel lists all three seeded notifs as clickable rows (cursor pointer, data-nkind)', st0.hidden === false && st0.rows.length >= 3 && kinds.indexOf('review') >= 0 && kinds.indexOf('server') >= 0 && kinds.indexOf('ticket') >= 0 && st0.rows.every(r => r.cursor === 'pointer'), JSON.stringify(st0.rows));
  check('V285-5 unread badge shows the seeded notifs', st0.badgeHidden === false && st0.badge !== '', 'badge=' + st0.badge);

  // ================= ticket row -> ticket detail =================
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='ticket'); if(r) r.click(); return 'ok'; })()`);
  await sleep(900);
  const tk = await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); return JSON.stringify({ open: !!(d && d.classList.contains('open')), title: (document.getElementById('ticketDetailTitle')||{textContent:''}).textContent, code: window.__t285.tcode }); })()`);
  check('V285-6 click ticket row → tickets view + that ticket detail drawer opens', tk.open === true && tk.title.indexOf(tk.code) >= 0 && tk.code !== '', JSON.stringify(tk));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ================= server row -> server card =================
  await openHeadPanel();
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='server'); if(r) r.click(); return 'ok'; })()`);
  await sleep(900);
  const sv = await evj(`(function(){ var d=document.getElementById('serverDetailDrawer'); return JSON.stringify({ open: !!(d && d.classList.contains('open')), title: (document.getElementById('serverDetailTitle')||{textContent:''}).textContent, name: window.__t285.sname }); })()`);
  check('V285-7 click server row → that server card drawer opens', sv.open === true && sv.title.indexOf(sv.name) >= 0 && sv.name !== '', JSON.stringify(sv));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ================= review row -> settings / users =================
  // The review seed lives only in memory: the 5s server poll overwrites
  // accessReviews from the server and drops it. Re-seed + open the panel
  // + click the row + read the result in ONE synchronous block, so no
  // poll can interleave (the earlier split version failed V285-8 this way).
  const rv = await evj(`(function(){
    if(!accessReviews.some(r=>r.id==='RV-T285')) accessReviews.unshift({id:'RV-T285', status:'pending', userId:'', userName:'کاربر تست', createdAt:new Date().toISOString(), oldPostName:'', newPostName:'', oldUnit:'واحد الف', newUnit:'واحد ب', createdBy:'تست', accesses:[], assets:[]});
    var _p=document.getElementById('headNotifPanel');
    if(_p && _p.hidden) document.getElementById('headNotifBtn').click(); else if(_p) renderHeadNotifPanel();
    var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='review');
    if(!r) return JSON.stringify({found:false});
    r.click();
    var sec=document.querySelector('.set-sec[data-setsec="users"]');
    var mgr=document.getElementById('accessReviewsMgr');
    return JSON.stringify({found:true, usersOn: sec ? sec.classList.contains('on') : null, mgr: !!mgr, mgrHasTest: mgr ? mgr.textContent.indexOf('کاربر تست') >= 0 : false});
  })()`);
  check('V285-8 click review row → settings opens on the users section with the review list', rv.found === true && rv.usersOn === true && rv.mgr === true && rv.mgrHasTest === true, JSON.stringify(rv));
  // Remove the in-memory review seed again so nothing fake lingers.
  await ev(`(function(){ var i=accessReviews.findIndex(r=>r.id==='RV-T285'); if(i>=0) accessReviews.splice(i,1); return 'ok'; })()`);
  await sleep(400);

  // ================= unknown kind: no-op, panel stays open =================
  await ev(`(function(){ showView('home'); pushNotif('mystery', 'اعلان ناشناخته تست', ''); return 'ok'; })()`);
  await sleep(400);
  await openHeadPanel();
  const before = await panelState();
  await ev(`(function(){ var r=[...document.querySelectorAll('#headNotifList .hp-row')].find(x=>x.dataset.nkind==='mystery'); if(r) r.click(); return 'ok'; })()`);
  await sleep(700);
  const after = await evj(`(function(){ var p=document.getElementById('headNotifPanel'); var d=document.querySelectorAll('.drawer.open').length; return JSON.stringify({ panelOpen: p ? !p.hidden : null, drawersOpen: d }); })()`);
  check('V285-9 click unknown-kind row → no navigation: panel stays open, no drawer opens', before.rows.some(r => r.kind === 'mystery') && after.panelOpen === true && after.drawersOpen === 0, 'before=' + JSON.stringify(before.rows) + ' after=' + JSON.stringify(after));

  // ================= v2.42 guards: dismiss / read-all / clear-all =================
  const badgeBefore = await panelState();
  await ev(`(function(){ var b=document.querySelector('#headNotifList .hp-row[data-nkind="mystery"] .hp-x'); if(b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const afterDismiss = await panelState();
  check('V285-10 dismiss (×) still removes one row (v2.42 guard)', afterDismiss.rows.length === badgeBefore.rows.length - 1 && !afterDismiss.rows.some(r => r.kind === 'mystery'), 'before=' + badgeBefore.rows.length + ' after=' + afterDismiss.rows.length);
  await ev(`(function(){ document.getElementById('headNotifReadAll').click(); return 'ok'; })()`);
  await sleep(600);
  const afterRead = await panelState();
  check('V285-11 read-all still clears the unread badge', afterRead.badgeHidden === true, 'badgeHidden=' + afterRead.badgeHidden);
  await ev(`(function(){ document.getElementById('headNotifClearAll').click(); return 'ok'; })()`);
  await sleep(600);
  const afterClear = await panelState();
  check('V285-12 clear-all still empties the panel to «اعلانی نیست» + badge hidden', afterClear.rows.length === 0 && afterClear.badgeHidden === true, JSON.stringify(afterClear));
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
