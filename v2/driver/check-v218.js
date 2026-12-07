// check-v218.js — v2.18 (v2.28 rewrite): test roster (item 6) + ablagh prompt (item 8).
// - Item 6 (v2.28): NO pilot roster, NO rebuild — the 14 test accounts live
//   only in the driver-side fixture (driver/test-roster-14.json, seeded onto
//   the test server by setup_server). The client starts with an empty roster
//   and pulls the 14 on login; this driver verifies the pull, the absence of
//   any rebuild UI in the app, and that the built HTML embeds no account.
// - Item 8: after «کاربر تازه» the supervisor is asked to register the
//   ablagh too — «ثبت ابلاغ» opens the ablagh form prefilled, «فعلا نه»
//   logs the refusal in the audit log. No prompt on edit.
// - Every one of the 14 test accounts logs in through the real UI dialog.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v218'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.64 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v218-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + ' :: ' + (extra || '')); }
}
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  // Server allows 10 auth requests / minute / IP (CC6.8); the app makes
  // ~2 auth calls the driver does not count (an extra supervisor verify
  // was seen in the server audit), so pace at 8, not 9 — 8 + 2 = 10.
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  // A 429 from the server (auth rate limit) sets a 60s CLIENT lockout:
  // the next logins never even open the dialog (requireAdmin bails on
  // isLockedOut). If that happens, wait the lockout out and retry once.
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth();
    await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return st;
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return st;
  }
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
// v2.28: the 14 test accounts (server fixture) — NOT a pilot seed in the app.
const TEST14 = [
  { u: '1149495006', role: 'role-op' }, { u: '2442925281', role: 'role-op' },
  { u: '2585187594', role: 'role-op' }, { u: '8919691061', role: 'role-op' },
  { u: '2233846060', role: 'role-op' }, { u: '4360181833', role: 'role-op' },
  { u: '3904267566', role: 'role-op' }, { u: '2697053107', role: 'role-op' },
  { u: '1753895707', role: 'role-net' }, { u: '3640751744', role: 'role-net' },
  { u: '3033414540', role: 'role-sw' }, { u: '2152417372', role: 'role-sw' },
  { u: '8767928293', role: 'role-admin' }, { u: '7950095938', role: 'role-guest' },
];
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V218-0 SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V218-1 built HTML shows v3.64', built.indexOf('v3.64 • شبکه‌ای') >= 0);
  check('V218-2 built HTML has zero «یوزرنیم»', built.indexOf('یوزرنیم') < 0, 'count=' + (built.split('یوزرنیم').length - 1));
  check('V218-3 built HTML does NOT embed the test roster (1149495006)', built.indexOf('1149495006') < 0);
  check('V218-4 built HTML has the ablagh prompt code, no pilot roster / rebuild button', built.indexOf('PILOT_ROSTER_V218') < 0 && built.indexOf('v218AskAblagh') >= 0 && built.indexOf('adminPilotRebuildBtn') < 0);

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V218-5 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V218-6 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  // v2.28: the test server is seeded with the 14 test accounts (fixture);
  // sync once so the settings dropdown lists all 14 operators.
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V218-7 footer + sidebar show v2.40', ver.side.indexOf('v3.64') >= 0 && ver.foot.indexOf('v3.64') >= 0, JSON.stringify(ver));
  let roster = await serverRoster(supTok);
  check('V218-8 test roster seeded on the fresh server (14)', roster.length === 14, 'n=' + roster.length);

  // ---- item 6 (v2.28): no rebuild — verify the pull + the absence of rebuild UI ----
  await openRosterSettings();
  const dd0 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); return JSON.stringify({ opts: sel ? sel.options.length : -1, hasBtn: !!document.getElementById('adminPilotRebuildBtn') }); })()`);
  check('V218-9 roster dropdown lists all 14 test operators + NO rebuild button', dd0.opts === 14 && dd0.hasBtn === false, JSON.stringify(dd0));
  const pulled = await evj(`(function(){ return JSON.stringify({ n: admin.roster.length }); })()`);
  check('V218-10 client roster pulled the 14 test accounts (no rebuild needed)', pulled.n === 14, JSON.stringify(pulled));
  const noRebuild = await evj(`(function(){ return JSON.stringify({ btn: !!document.getElementById('adminPilotRebuildBtn'), confirm: !!document.getElementById('v218PilotConfirm') }); })()`);
  check('V218-11 no rebuild button / confirm dialog exists anywhere in the UI', noRebuild.btn === false && noRebuild.confirm === false, JSON.stringify(noRebuild));
  await sleep(1000);
  roster = await serverRoster(supTok);
  const usernames = roster.map(r => r.username || '');
  const missing = TEST14.filter(p => usernames.indexOf(p.u) < 0).map(p => p.u);
  const wrongRole = TEST14.filter(p => { const e = roster.find(r => r.username === p.u); return !e || e.roleId !== p.role; }).map(p => p.u);
  const nonNational = roster.filter(r => !/^[0-9]{10}$/.test(r.username || '')).map(r => r.username);
  const testOp = roster.find(r => r.test === true); /* v2.25: no entry carries the test flag anymore */
  check('V218-12 server roster is 14 (no test-op)', roster.length === 14, 'n=' + roster.length + ' users=' + usernames.join(','));
  check('V218-13 all 14 test usernames are on the server', missing.length === 0, 'missing=' + missing.join(','));
  check('V218-14 all 14 test roles are correct', wrongRole.length === 0, 'wrongRole=' + wrongRole.join(','));
  check('V218-15 all roster usernames are 10-digit national IDs', nonNational.length === 0, 'nonNational=' + nonNational.join(','));
  check('V218-16 no test-op in the server roster', !testOp, JSON.stringify(testOp && { id: testOp.id, test: testOp.test }));
  const dd1 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); var rows = document.querySelectorAll('#adminRosterList [data-roster-row]'); return JSON.stringify({ opts: sel ? sel.options.length : -1, rowsShown: rows.length }); })()`);
  check('V218-17 settings dropdown now lists 14 operators, shows exactly 1 row', dd1.opts === 14 && dd1.rowsShown === 1, JSON.stringify(dd1));
  // Bring the roster card into view so the shot actually shows the pilot list.
  // capturePage() in this hidden Electron does NOT honour a <dialog>'s
  // internal scroll (probe-scroll.js: scrollTop=418 in the DOM, yet the
  // capture shows scrollTop=0), so resize the window tall instead — the
  // dialog content (2517px) then fits without scrolling. Restored right after.
  await ev(`(function(){ var s = document.getElementById('rosterPickSel'); if (s) s.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(700);
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v218-roster.png');
  win.setSize(W, H);
  await sleep(500);
  await closeSettings();

  // ---- item 6: every test account logs in through the real UI dialog ----
  // 8767928293 (role-admin) unlocks at level 'sup' by design — unlock('sup')
  // always sets accountId null — so its expected level is 'sup', not 'op'.
  for (let i = 0; i < TEST14.length; i++) {
    const p = TEST14[i];
    const expLevel = p.role === 'role-admin' ? 'sup' : 'op';
    const r = await loginAs(p.u, '1234', expLevel);
    const idOk = p.role === 'role-admin' ? true : r.accountId === p.u;
    check('V218-' + (18 + i) + ' test login ' + p.u + ' (1234)', r.level === expLevel && idOk && r.roleId === p.role, JSON.stringify(r));
  }
  // 1149495006 coverage: all 28 units — this is the FIXTURE's explicit
  // supervisor-set coverage (the seeder writes all 28 scopes), NOT an app
  // default: a fresh role-op account starts with empty scopes (v2.28 rule:
  // راهبر gets nothing by default; the supervisor sets its coverage).
  // Re-log in as 1149495006 first — the loop above ended on 7950095938.
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V218-32a 1149495006 re-login for the coverage check', op1.level === 'op' && op1.accountId === '1149495006', JSON.stringify(op1));
  const cov1 = await evj(`(function(){ return JSON.stringify({ cov: coverageUnits(), active: scopeActive() }); })()`);
  check('V218-32 1149495006 covers all 28 units (fixture-set coverage)', cov1.active === true && Array.isArray(cov1.cov) && cov1.cov.length === 28, JSON.stringify({ n: cov1.cov && cov1.cov.length, active: cov1.active }));
  await sleep(1500);
  const shotState = await evj(`(function(){ var d = document.getElementById('adminDlg'); var u = document.getElementById('adminUser'); return JSON.stringify({ dlgOpen: d ? !!d.open : false, user: u ? u.value : '', level: admin.level }); })()`);
  log('shot state before v218-login-op1.png: ' + JSON.stringify(shotState));
  await shot('v218-login-op1.png');

  // ---- item 8: ablagh prompt after «کاربر تازه» ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V218-33 supervisor re-login for the ablagh tests', sup2.level === 'sup', JSON.stringify(sup2));
  await sleep(800);
  async function createUser(nid, first, last) {
    await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
    await sleep(700);
    await ev(`(function(){
      document.getElementById('uNid').value = ${J(nid)};
      document.getElementById('uFirstName').value = ${J(first)};
      document.getElementById('uLastName').value = ${J(last)};
      document.getElementById('uUnit').value = 'منطقه ۱';
      var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; /* v2.28-REQUIRED-FIELDS: the post (نقش سازمانی) is required for new users */
      document.getElementById('userSaveBtn').click();
      return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
      return d === 'yes';
    }, 10000, 'ablagh prompt for ' + nid);
    const id = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', unit: u ? (u.unit||'') : '' }); })()`);
    return { promptShown: ok, id: id.id, unit: id.unit };
  }
  const u1 = await createUser('0012345001', 'تست', 'ابلاغی‌یک');
  check('V218-34 new user 1 saved with the right unit', !!u1.id && u1.unit === 'منطقه ۱', JSON.stringify(u1));
  check('V218-35 ablagh prompt appears after saving user 1', u1.promptShown === true);
  await sleep(800);
  const abShotState = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({ dlgOpen: d ? !!d.open : false, hasBtn: !!document.getElementById('v218AblaghNow') }); })()`);
  log('shot state before v218-ablagh-prompt.png: ' + JSON.stringify(abShotState));
  // Let two frames present first — in this hidden Electron a freshly opened
  // modal can miss the first capturePage (the dialog was open per the state
  // above yet absent from the shot in the first battery run).
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); }); })()`);
  await sleep(500);
  await shot('v218-ablagh-prompt.png');
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpen = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0012345001';
  }, 10000, 'ablagh drawer prefilled');
  check('V218-36 «ثبت ابلاغ» opens the ablagh form prefilled with user 1', abOpen);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(600);
  const u2 = await createUser('0012345002', 'تست', 'ابلاغی‌دو');
  check('V218-37 new user 2 saved', !!u2.id, JSON.stringify(u2));
  check('V218-38 ablagh prompt appears after saving user 2', u2.promptShown === true);
  await ev(`(function(){ document.getElementById('v218AblaghLater').click(); return 'ok'; })()`);
  const laterToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ابلاغ فعلاً ثبت نشد') >= 0;
  }, 10000, 'later toast');
  check('V218-39 «فعلا نه» closes with the right toast', laterToast);
  await sleep(1200);
  const audit = await evj(`(function(){ var e = (typeof changeLog !== 'undefined' ? changeLog : []).find(function(x){ return (x.summary||'').indexOf('فعلا نه') >= 0; }); return JSON.stringify({ found: !!e, kind: e ? e.kind : '', target: e ? e.target : '' }); })()`);
  check('V218-40 «فعلا نه» is recorded in the audit log', audit.found === true && audit.kind === 'user', JSON.stringify(audit));
  // negative: no prompt on EDIT (the button element stays in the closed
  // dialog's footer, so only the dialog being closed proves no prompt).
  await ev(`(function(){ editUser(${J(u1.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uFirstName').value = 'تست‌ویرایش'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const noPrompt = await evj(`(function(){ var dlg = document.getElementById('adminDlg'); return JSON.stringify({ open: dlg ? !!dlg.open : false }); })()`);
  check('V218-41 no ablagh prompt when EDITING a user (only on new users)', noPrompt.open === false, JSON.stringify(noPrompt));

  log('V218 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('V218 ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
