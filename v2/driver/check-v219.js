// check-v219.js — v2.19: ablagh gate (supervisor-only prompt + grant from settings).
// - The «ثبت ابلاغ برای کاربر تازه» prompt after «کاربر تازه» shows only
//   for the supervisor (or a granted operator); an ungranted operator sees
//   no prompt at all. The gate is on the registration itself, not just the
//   prompt: every ablagh entry point (manual form, «ابلاغ جدید» in person
//   details, the prompt button, the form save button, the AI ablagh.create
//   tool, POST /api/ablagh) checks the same permission.
// - The supervisor grants «ثبت ابلاغ» per operator from the settings
//   «لیست راهبرها» card (checkbox next to «ویرایش آیتم‌های کلیدی»,
//   roster field allowAblagh, default false). A granted operator sees the
//   prompt, opens the form and registers the ablagh; a raw API attempt
//   without the grant is rejected server-side (401). Revoking the grant
//   closes the prompt and the API again.
// - The 14 test accounts come from the server fixture (setup_server), so 1149495006 exists.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v219'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.41 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v219-console.log';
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
const PILOT = [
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
  if (!SRV) { check('V219-0 SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V219-1 built HTML shows v3.41', built.indexOf('v3.41 • شبکه‌ای') >= 0);
  check('V219-2 built HTML has the ablagh gate code', built.indexOf('canAblagh') >= 0 && built.indexOf('roster-ablagh') >= 0 && built.indexOf('allowAblagh') >= 0 && built.indexOf('requireAblagh') >= 0);

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V219-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V219-4 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V219-5 footer + sidebar show v2.40', ver.side.indexOf('v3.41') >= 0 && ver.foot.indexOf('v3.41') >= 0, JSON.stringify(ver));

  // ---- v2.28: no pilot rebuild — the test roster is pulled, not rebuilt ----
  await openRosterSettings();
  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the client pulled them on login. Wait for the pull. ----
  const rosterPulled = await waitFor(async () => {
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'client roster pulled (14)');
  check('V219-6 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);
  let roster = await serverRoster(supTok);
  check('V219-7 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length);
  await closeSettings();

  // ---- shared helpers for the ablagh scenarios ----
  async function createUserExpectPrompt(nid, first, last) {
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
    const id = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);
    return { promptShown: ok, id: id.id };
  }
  async function createUserNoPrompt(nid, first, last) {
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
    // v2.24-FLAKE: poll for the saved user instead of a fixed 2500ms sleep
    // (the save round-trip can exceed 2.5s under VM load; V219-13 flaked).
    await waitFor(async () => {
      const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
      return !!u.id;
    }, 10000, 'user saved ' + nid);
    const st = await evj(`(function(){ var dlg = document.getElementById('adminDlg'); return JSON.stringify({ open: dlg ? !!dlg.open : false, hasBtn: !!document.getElementById('v218AblaghNow') }); })()`);
    const id = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);
    return { noPrompt: st.open === false && st.hasBtn === false, id: id.id };
  }
  function rawAblagh(token, number, nid) {
    return api('/api/ablagh', token, { number: number, date: '۱۴۰۵/۰۸/۲۳', nationalId: nid, firstName: 'تست', lastName: 'ابلاغی', newPost: 'مسئول اتوماسیون', unit: 'منطقه ۱', office: '', ou: '', action: 'update', accesses: [] });
  }
  async function ablaghOnServer(number) {
    const r = await api('/api/ablagh', supTok);
    return JSON.stringify(r.body || {}).indexOf(number) >= 0;
  }

  // ---- supervisor: the prompt shows and the form opens ----
  const uSup = await createUserExpectPrompt('0012345011', 'تست', 'سرپرستی');
  check('V219-8 supervisor: new user saved', !!uSup.id, JSON.stringify(uSup));
  check('V219-9 supervisor sees the ablagh prompt', uSup.promptShown === true);
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); }); })()`);
  await sleep(500);
  await shot('v219-ablagh-prompt-sup.png');
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpenSup = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0012345011';
  }, 10000, 'ablagh drawer prefilled (supervisor)');
  check('V219-10 supervisor «ثبت ابلاغ» opens the form prefilled', abOpenSup);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(600);

  // ---- 1149495006 WITHOUT the grant: no prompt, no form, no raw API ----
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V219-11 1149495006 login (no grant)', op1.level === 'op' && op1.accountId === '1149495006', JSON.stringify(op1));
  const op1Tok = op1.token || '';
  const gate0 = await evj(`(function(){ var b = document.getElementById('ablaghAddBtn'); return JSON.stringify({ can: canAblagh(), allow: !!admin.allowAblagh, btnDisplay: b ? b.style.display : 'missing' }); })()`);
  check('V219-12 1149495006 has no ablagh permission («ابلاغ جدید» hidden)', gate0.can === false && gate0.allow === false && gate0.btnDisplay === 'none', JSON.stringify(gate0));
  const uOp1 = await createUserNoPrompt('0012345012', 'تست', 'بدون‌مجوز');
  check('V219-13 1149495006 (no grant): new user saved', !!uOp1.id, JSON.stringify(uOp1));
  check('V219-14 1149495006 (no grant): NO ablagh prompt after the new user', uOp1.noPrompt === true, JSON.stringify(uOp1));
  const raw0 = await rawAblagh(op1Tok, '۹۰۲۹', '0012345012');
  check('V219-15 1149495006 (no grant): raw API ablagh rejected (401)', raw0.status === 401, 'status=' + raw0.status + ' ' + JSON.stringify(raw0.body));
  // Direct call to the form opener: the drawer must stay closed and the
  // denial toast shows (openAblaghForUser gates on canAblagh directly —
  // no supervisor-upgrade dialog is offered from this path).
  await ev(`(function(){ openAblaghForUser(${J(uOp1.id)}); return 'ok'; })()`);
  await sleep(900);
  const direct0 = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); var d = document.getElementById('adminDlg'); var tx = (document.getElementById('toast')||{textContent:''}).textContent; return JSON.stringify({ drawerOpen: dr ? dr.classList.contains('open') : false, dlgOpen: d ? !!d.open : false, toast: tx, level: admin.level }); })()`);
  check('V219-16 1149495006 (no grant): direct form open blocked (drawer closed, denial toast)', direct0.drawerOpen === false && direct0.dlgOpen === false && direct0.toast.indexOf('فقط با دسترسی سرپرست') >= 0 && direct0.level === 'op', JSON.stringify(direct0));

  // ---- supervisor grants «ثبت ابلاغ» to 1149495006 from the settings UI ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V219-17 supervisor re-login for the grant', sup2.level === 'sup', JSON.stringify(sup2));
  await openRosterSettings();
  await ev(`(function(){ pickRosterEntry('1149495006'); return 'ok'; })()`);
  await sleep(700);
  const pick = await evj(`(function(){
    var row = document.querySelector('[data-roster-row="1149495006"]');
    var cb = row ? row.querySelector('.roster-ablagh') : null;
    var lbl = cb && cb.parentElement ? cb.parentElement.textContent : '';
    return JSON.stringify({ hasRow: !!row, hasCb: !!cb, checked: cb ? !!cb.checked : null, label: lbl });
  })()`);
  check('V219-18 grant UI: 1149495006 row shows the «ثبت ابلاغ» checkbox (unchecked)', pick.hasRow === true && pick.hasCb === true && pick.checked === false && pick.label.indexOf('ثبت ابلاغ') >= 0, JSON.stringify(pick));
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="1149495006"]'); var cb = row ? row.querySelector('.roster-ablagh') : null; if (cb) cb.checked = true; if (row) row.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(700);
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v219-roster-ablagh-grant.png');
  win.setSize(W, H);
  await sleep(500);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="1149495006"]'); var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster grant save toast');
  check('V219-19 supervisor grants ablagh to 1149495006 (save toast)', grantOk);
  await sleep(800);
  roster = await serverRoster(supTok);
  const grantedEntry = roster.find(function(r){ return r.username === '1149495006'; });
  check('V219-20 server roster has allowAblagh=true for 1149495006', !!grantedEntry && grantedEntry.allowAblagh === true, JSON.stringify(grantedEntry));
  await closeSettings();

  // ---- 1149495006 WITH the grant: prompt, form, raw API all work ----
  const op1g = await loginAs('1149495006', '1234', 'op');
  check('V219-21 1149495006 re-login after grant', op1g.level === 'op' && op1g.accountId === '1149495006', JSON.stringify(op1g));
  const op1gTok = op1g.token || '';
  const gate1 = await evj(`(function(){ var b = document.getElementById('ablaghAddBtn'); return JSON.stringify({ can: canAblagh(), allow: !!admin.allowAblagh, btnDisplay: b ? b.style.display : 'missing' }); })()`);
  check('V219-22 granted 1149495006: canAblagh true, «ابلاغ جدید» visible', gate1.can === true && gate1.allow === true && gate1.btnDisplay !== 'none', JSON.stringify(gate1));
  const uOp1g = await createUserExpectPrompt('0012345013', 'تست', 'بامجوز');
  check('V219-23 granted 1149495006: new user saved', !!uOp1g.id, JSON.stringify(uOp1g));
  check('V219-24 granted 1149495006 sees the ablagh prompt', uOp1g.promptShown === true);
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); }); })()`);
  await sleep(500);
  await shot('v219-ablagh-prompt-op1.png');
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpenOp = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0012345013';
  }, 10000, 'ablagh drawer prefilled (granted 1149495006)');
  check('V219-25 granted 1149495006 «ثبت ابلاغ» opens the form prefilled', abOpenOp);
  await ev(`(function(){
    document.getElementById('abNumber').value = '۹۰۳۰';
    document.getElementById('abDate').value = '۱۴۰۵/۰۸/۲۳';
    var post = document.getElementById('abPost');
    if (post && !post.value) { for (var i = 0; i < post.options.length; i++) { if (post.options[i].value) { post.value = post.options[i].value; break; } } }
    document.getElementById('ablaghSaveBtn').click();
    return 'ok'; })()`);
  const savedToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ابلاغ ۹۰۳۰ ثبت شد') >= 0;
  }, 15000, 'granted ablagh save toast');
  check('V219-26 granted 1149495006 submits the ablagh form (success toast)', savedToast);
  await sleep(1000);
  const onSrv = await ablaghOnServer('۹۰۳۰');
  check('V219-27 granted 1149495006 ablagh ۹۰۳۰ is on the server', onSrv);
  const raw1 = await rawAblagh(op1gTok, '۹۰۳۱', '0012345013');
  check('V219-28 granted 1149495006 raw API ablagh accepted (200)', raw1.status === 200, 'status=' + raw1.status + ' ' + JSON.stringify(raw1.body));
  const onSrv1 = await ablaghOnServer('۹۰۳۱');
  check('V219-29 granted 1149495006 raw ablagh ۹۰۳۱ is on the server', onSrv1);

  // ---- supervisor revokes the grant: everything closes again ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V219-30 supervisor re-login for the revoke', sup3.level === 'sup', JSON.stringify(sup3));
  await openRosterSettings();
  await ev(`(function(){ pickRosterEntry('1149495006'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="1149495006"]'); var cb = row ? row.querySelector('.roster-ablagh') : null; if (cb) cb.checked = false; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const revokeOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster revoke save toast');
  check('V219-31 supervisor revokes the grant (save toast)', revokeOk);
  await sleep(800);
  roster = await serverRoster(supTok);
  const revokedEntry = roster.find(function(r){ return r.username === '1149495006'; });
  check('V219-32 server roster has allowAblagh=false for 1149495006', !!revokedEntry && revokedEntry.allowAblagh === false, JSON.stringify(revokedEntry));
  await closeSettings();
  const op1r = await loginAs('1149495006', '1234', 'op');
  check('V219-33 1149495006 re-login after revoke', op1r.level === 'op' && op1r.accountId === '1149495006', JSON.stringify(op1r));
  const op1rTok = op1r.token || '';
  const gate2 = await evj(`(function(){ return JSON.stringify({ can: canAblagh(), allow: !!admin.allowAblagh }); })()`);
  check('V219-34 revoked 1149495006: canAblagh false again', gate2.can === false && gate2.allow === false, JSON.stringify(gate2));
  const uOp1r = await createUserNoPrompt('0012345014', 'تست', 'پس‌گرفته');
  check('V219-35 revoked 1149495006: new user saved', !!uOp1r.id, JSON.stringify(uOp1r));
  check('V219-36 revoked 1149495006: NO ablagh prompt again', uOp1r.noPrompt === true, JSON.stringify(uOp1r));
  const raw2 = await rawAblagh(op1rTok, '۹۰۳۲', '0012345014');
  check('V219-37 revoked 1149495006: raw API ablagh rejected again (401)', raw2.status === 401, 'status=' + raw2.status + ' ' + JSON.stringify(raw2.body));

  log('V219 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('V219 ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
