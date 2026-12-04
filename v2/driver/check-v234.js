// check-v234.js — v2.34 driver: RD-OP-07b sup-only AD Office/OU update,
// expert ticket scope (own scope + assigned), AD-lock warning at user-form
// save, REFGATE2 server gap (routing pools/rules/absences + deliveryGroups/
// netEqTypes/assetTags), Jalali date picker for all 7 date inputs.
// Runs in the Electron harness (run-v2.sh / run-section.sh: fresh server,
// pilot state, sup 1234, AD -> local slapd, safety lock set explicitly by
// the driver). Usage: bash driver/run-section.sh v234.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v234';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const started = Date.now();
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
function note(s) { console.log('NOTE ' + s); }
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try { return JSON.parse(await ev(expr) || '{}'); }
  catch (e) { return { __err: String(e) }; }
}
function errCount() {
  return ev(`(function(){ try { return (window.__testConsoleErrors||[]).length; } catch(e){ return -1; } })()`);
}
function api(path, token, body) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${body === undefined ? "'GET'" : "'POST'"},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + '),'}
      });
      const j = await r.json().catch(() => ({}));
      return JSON.stringify({status: r.status, data: j});
    } catch(e) { return JSON.stringify({status: 0, error: String(e)}); }
  })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { status: 0, error: String(e) }; } });
}
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
async function loginAs(user, pw, level) {
  // One attempt: lock, fill the dialog, click, wait for the level.
  // On failure, retry once after 62s — the server locks an IP for 60s
  // after 5 wrong tries (adminMaxFails/adminLockoutSecs), and a login
  // that lands in the lockout (or a dialog race) must not kill the section.
  const attempt = async () => {
    await paceAuth();
    await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 30000, 'loginAs ' + user);
    if (!ok) {
      const err = await ev(`(function(){ var e=document.getElementById('adminErr'); return e ? e.textContent : ''; })()`);
      return { ok: false, level: '', roleId: '', token: '', err };
    }
    let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||'', accountId: admin.accountId||''}); })()`);
    if (!st.token) {
      const gotTok = await waitFor(async () => {
        const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
        return !!s2.token;
      }, 8000, 'loginAs token ' + user);
      if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||'', accountId: admin.accountId||''}); })()`);
    }
    if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
    return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name, accountId: st.accountId };
  };
  const first = await attempt();
  if (first.ok) return first;
  console.log('loginAs RETRY ' + user + ' after failure: ' + (first.err || ''));
  await sleep(62000); // past the 60s wrong-tries lockout
  const second = await attempt();
  if (!second.ok) console.log('loginAs FAILED ' + user + ': ' + (second.err || ''));
  return second;
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('SHOT ' + name);
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}
async function waitScopes(expected, ms) {
  return waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({scopes: (admin.scopes || [])}); })()`);
    const arr = s.scopes || [];
    if (Array.isArray(expected)) return JSON.stringify(arr.slice().sort()) === JSON.stringify(expected.slice().sort());
    return arr.length === expected;
  }, ms || 60000, 'waitScopes ' + JSON.stringify(expected));
}
async function reloadApp() {
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
}
async function getState(tok) {
  const r = await api('/api/state?token=' + encodeURIComponent(tok), '');
  const b = r.data || {};
  return (b.state || b);
}
// Ground truth from the test LDAP (same svc bind the seed scripts use).
// Non-ASCII values come back base64 (attr:: b64) — decode them.
function ldapAttrs234(sam) {
  try {
    const out = execSync('ldapsearch -x -LLL -H ldap://127.0.0.1:1389 -D "cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local" -w "SvcPass123!" -b "dc=shahrdari,dc=local" "(sAMAccountName=' + sam + ')" physicalDeliveryOfficeName telephoneNumber mobile', { timeout: 10000 }).toString();
    const get = (name) => {
      const m = out.match(new RegExp('^' + name + '::? (.*)$', 'm'));
      if (!m) return '';
      let v = m[1].trim();
      if (new RegExp('^' + name + ':: ', 'm').test(out)) v = Buffer.from(v, 'base64').toString('utf8');
      return v;
    };
    return { office: get('physicalDeliveryOfficeName'), tel: get('telephoneNumber'), mobile: get('mobile') };
  } catch (e) { return { office: '', tel: '', mobile: '', raw: 'ERR ' + String(e.message || e).slice(0, 120) }; }
}

const OP_USER = '2442925281'; // بهروز کریمی، role-op
const NET_USER = '1753895707'; // مریم رستمی، role-net
const AD_TEST_DN = 'CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local';
const AD_TEST_NID = '0099887721';

// Jalali picker helper: open the popup on an input, navigate to the Jalali
// month of the given ISO date, click the day, return the input's ISO + value.
async function pickJalaliDay(inputId, isoDate) {
  const got = await evj(`(function(){
    var el = document.getElementById(${J(inputId)});
    if (!el) return JSON.stringify({ok:false, why:'no-input'});
    var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(${J(isoDate)} || '');
    if (!m) return JSON.stringify({ok:false, why:'bad-iso'});
    var j = gregorianToJalali(+m[1], +m[2], +m[3]);
    el.click();
    return JSON.stringify({ok:true, jy:j.jy, jm:j.jm, jd:j.jd});
  })()`);
  if (!got.ok) return got;
  await sleep(700);
  const nav = await evj(`(function(){
    var p = document.getElementById('jalaliPop');
    if (!p) return JSON.stringify({ok:false, why:'no-popup'});
    var title = (p.querySelector('.jal-title') || {}).textContent || '';
    var months = JALALI_MONTHS_FA;
    var mi = -1, yy = 0;
    months.forEach(function (mn, i) { if (title.indexOf(mn) >= 0) mi = i; });
    var ym = title.match(/[۰-۹0-9]+/g) || [];
    yy = ym.length ? parseInt(_jalDigits(ym[ym.length - 1]), 10) : 0;
    return JSON.stringify({ok:true, title: title, cy: yy, cm: mi + 1});
  })()`);
  if (!nav.ok) {
    // No custom popup (pre-fix build): dismiss a native date picker if one opened.
    await ev(`(function(){ var a=document.activeElement; if(a&&a.blur) a.blur(); return 'ok'; })()`);
    return nav;
  }
  const delta = (got.jy - nav.cy) * 12 + (got.jm - nav.cm);
  const btn = delta >= 0 ? '.jal-next' : '.jal-prev';
  for (let i = 0; i < Math.abs(delta); i++) {
    await ev(`(function(){ var b=document.querySelector('#jalaliPop ' + ${J(btn)}); if(b) b.click(); return 'ok'; })()`);
    await sleep(250);
  }
  await ev(`(function(){ var d=document.querySelector('#jalaliPop .jal-day[data-jd="${got.jd}"]'); if(d) d.click(); return 'ok'; })()`);
  await sleep(700);
  const back = await evj(`(function(){
    var el = document.getElementById(${J(inputId)});
    if (!el) return JSON.stringify({ok:false, why:'no-input-after'});
    return JSON.stringify({ok:true, iso: el.dataset.iso || '', value: el.value || ''});
  })()`);
  return back;
}

async function main() {
  console.log('=== v234 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  // Static gate uses only strings that survive minification: the JS-comment
  // marker v2.34-EXPERT-SCOPE is stripped, and v2.34-REFGATE2 is Go-only
  // (covered by the API checks, not the built HTML).
  // v2.68-AUDIT: the marker 'v2.34-PHONEBOOK-MENU' never existed in the
  // template (no such string in any version) — the real phonebook menu
  // marker is the navPhonebookBtn id (v2.64-PHONEBOOK sidebar item).
  check('V234-00 built v2.34: APP_VERSION + surviving item markers, no native date inputs left',
    built.indexOf('APP_VERSION="3.28"') >= 0 && built.indexOf('inScopeUser(ue)') >= 0 && built.indexOf('adLockFormNote') >= 0 && built.indexOf('navPhonebookBtn') >= 0 && built.indexOf('jalaliPop') >= 0 && built.indexOf('JALALI_MONTHS_FA') >= 0 && built.indexOf('type="date"') < 0 && built.indexOf('datetime-local') < 0,
    'APP_VERSION=' + (built.indexOf('APP_VERSION="3.28"') >= 0) + ' expert=' + (built.indexOf('inScopeUser(ue)') >= 0) + ' locknote=' + (built.indexOf('adLockFormNote') >= 0) + ' phonebook=' + (built.indexOf('navPhonebookBtn') >= 0) + ' jalaliPop=' + (built.indexOf('jalaliPop') >= 0) + ' months=' + (built.indexOf('JALALI_MONTHS_FA') >= 0) + ' typedate=' + built.indexOf('type="date"') + ' dtlocal=' + built.indexOf('datetime-local'));

  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v234' } });
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') {
      try { win.webContents.executeJavaScript(`(function(){ window.__testConsoleErrors=window.__testConsoleErrors||[]; window.__testConsoleErrors.push(${J(e.message || 'console error')}); return 'ok'; })()`); } catch (err) {}
    }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V234-01 login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health', '');
  check('V234-02 /api/health returns appVersion 3.28', health.status === 200 && health.data && health.data.appVersion === '3.28', JSON.stringify(health.data || health));

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V234-03 supervisor login works', sup.ok && sup.level === 'sup', 'ok=' + sup.ok + ' err=' + (sup.err || ''));
  let supTok = sup.token || '';
  if (!sup.ok || !supTok) {
    console.log('FATAL: supervisor login failed — aborting (harness)');
    try { await win.close(); } catch (e) {}
    app.quit();
    return;
  }

  // ---- shared fixture: app record for the real AD test user ----
  // Created server-side (proper versioning) before item 1, so the UI 403
  // check can use a user with a real DN (the pilot seed users have
  // fictional DNs — the AD read fails and the drawer never opens).
  // The in-page unshift+store.save path left a stale baseVersion and
  // raised the merge-conflict toast, so it is not used.
  {
    // /api/records: a NEW record needs baseVersion 0 (the per-record
    // version, not the state version — a state version conflicts and
    // the record is silently skipped with HTTP 200 + conflicts).
    const fxRec = { id: 'U-V234-AD', nationalId: '0099887721', firstName: 'تست', lastName: 'ای‌دی', unit: 'منطقه ۲', status: 'در حال کار', post: 'post-1', ou: '', office: 'منطقه ۲', internalPhone: '2209', orgTitle: '', email: '', adDn: AD_TEST_DN, adSam: '0099887721', mobile: '', mobilePersonal: '', ipPhone: '', employeeID: '', displayName: '', description: '', accesses: [], note: '', employmentType: 'et-rasmi', employmentTypeSet: true, statusDate: new Date().toISOString().slice(0, 10), returnDate: '' };
    const fxRes = await api('/api/records', supTok, { token: supTok, records: [{ collection: 'users', id: 'U-V234-AD', data: fxRec, baseVersion: 0 }] });
    if (fxRes.status !== 200 || ((fxRes.data || {}).conflicts || []).length) console.log('FIXTURE create status=' + fxRes.status + ' ' + JSON.stringify(fxRes.data || fxRes).slice(0, 300));
    await reloadApp();
    const supA = await loginAs('supervisor', '1234', 'sup');
    if (!supA.ok || !supA.token) { console.log('FATAL: supervisor re-login after fixture failed — aborting'); try { await win.close(); } catch (e) {} app.quit(); return; }
    supTok = supA.token;
  }

  // The in-page AD-lock cache (adStatusCache) only refreshes via
  // adRefreshStatus(); after flipping the lock via API, sync it before
  // any UI assertion, or the form notice / save warning read stale state.
  const syncLock = async () => { await ev(`adRefreshStatus()`); await sleep(600); };

  // ---- item 1: RD-OP-07b — AD Office/OU update is supervisor-only ----
  // Lock OFF first: the update itself needs the lock open (a locked 403
  // would prove nothing about the role gate).
  const lockOff = await api('/api/ad/safety-lock', supTok, { token: supTok, locked: false });
  await syncLock();
  const stLock = await api('/api/ad/status', supTok);
  check('V234-04 AD safety lock OFF at section start', lockOff.status === 200 && (stLock.data || {}).safetyLock === false, 'lockOff=' + lockOff.status + ' status=' + JSON.stringify(stLock.data || {}).safetyLock);
  const read0 = await api('/api/ad/user/read', supTok, { token: supTok, dn: AD_TEST_DN });
  const ldap0 = ldapAttrs234(AD_TEST_NID);
  check('V234-05 AD test user 0099887721 canonical state (office منطقه ۲, tel 2209)', read0.status === 200 && (read0.data || {}).office === 'منطقه ۲' && ldap0.office === 'منطقه ۲' && ldap0.tel === '2209',
    JSON.stringify({ status: read0.status, office: (read0.data || {}).office, ldap: ldap0 }));
  const op = await loginAs(OP_USER, '1234', 'op');
  const opTok = op.token || '';
  check('V234-05b راهبر login works (token for the 403 checks)', op.ok && op.level === 'op' && !!opTok, 'ok=' + op.ok + ' err=' + (op.err || ''));
  const updOp = await api('/api/ad/user/update', opTok, { token: opTok, dn: AD_TEST_DN, office: 'RD-TEST-OFFICE', ablaghRef: 'V234-TEST-1' });
  const ldapOp = ldapAttrs234(AD_TEST_NID);
  check('V234-06 راهبر cannot change Office in AD via API (403, LDAP untouched)', updOp.status === 403 && ldapOp.office === 'منطقه ۲',
    JSON.stringify({ update: updOp.status + ' ' + JSON.stringify(updOp.data || {}).slice(0, 160), ldapOffice: ldapOp.office }));
  const updSup = await api('/api/ad/user/update', supTok, { token: supTok, dn: AD_TEST_DN, office: 'RD-TEST-OFFICE', ablaghRef: 'V234-TEST-2' });
  const ldapSup = ldapAttrs234(AD_TEST_NID);
  const updBack = await api('/api/ad/user/update', supTok, { token: supTok, dn: AD_TEST_DN, office: 'منطقه ۲', ablaghRef: 'V234-RESTORE' });
  const ldapBack = ldapAttrs234(AD_TEST_NID);
  check('V234-07 سرپرست can still change Office in AD (200 + LDAP) and restore it', updSup.status === 200 && (updSup.data || {}).ok === true && ldapSup.office === 'RD-TEST-OFFICE' && ldapBack.office === 'منطقه ۲',
    JSON.stringify({ sup: updSup.status, ldapAfter: ldapSup.office, back: updBack.status, ldapBack: ldapBack.office }));
  // UI: the AD-update drawer save as راهبر shows the 403 (lock is OFF, so
  // the error can only come from the role gate).
  try {
    // Fixture user (real AD DN): openAdUpdate reads from AD first — a
    // fictional DN would fail the read and the drawer would never open.
    const fixUser = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-V234-AD'; }); return JSON.stringify(u || null); })()`);
    await ev(`(function(){ var u = ${J(fixUser)}; if (u) openAdUpdate(u); return 'ok'; })()`);
    const drawerOpen = await waitFor(async () => {
      const t = await ev(`(function(){ var e=document.getElementById('adUpdCurrent'); return e ? e.textContent : ''; })()`);
      return t.indexOf('Office فعلی') >= 0;
    }, 8000, 'adUpdateDrawer opens');
    await ev(`(function(){ var s=document.getElementById('adUpdOffice'); if(s) s.value='منطقه ۳'; var a=document.getElementById('adUpdAblagh'); if(a) a.value='V234-UI-1'; var b=document.getElementById('adUpdSaveBtn'); if(b) b.click(); return 'ok'; })()`);
    const errSeen = await waitFor(async () => {
      const t = await ev(`(function(){ var e=document.getElementById('adUpdErr'); return e ? e.textContent : ''; })()`);
      return t !== '';
    }, 8000, 'adUpdErr shows');
    const uiErr = await ev(`(function(){ var e=document.getElementById('adUpdErr'); return e ? e.textContent : ''; })()`);
    const ldapUi = ldapAttrs234(AD_TEST_NID);
    await shot('v234-op-403.png');
    await ev(`closeDrawers()`);
    check('V234-08 راهبر UI: AD-update drawer save shows the 403 error, LDAP untouched', drawerOpen === true && errSeen === true && uiErr !== '' && ldapUi.office === 'منطقه ۲', 'drawer=' + drawerOpen + ' err=' + JSON.stringify(uiErr) + ' ldapOffice=' + ldapUi.office);
  } catch (e) { check('V234-08 راهبر UI AD-update drawer 403', false, 'ERR ' + e.message); }

  // ---- item 2: expert ticket scope (RD-NET-02) — own scope + assigned ----
  const net = await loginAs(NET_USER, '1234', 'op');
  check('V234-09 کارشناس login works, role-net', net.ok && net.roleId === 'role-net', 'ok=' + net.ok + ' roleId=' + net.roleId + ' err=' + (net.err || ''));
  const netTok = net.token || '';
  const netExpected = async () => evj(`(function(){
    var me = admin.accountId || '';
    var exp = tickets.filter(function(t){
      if ((t.ccIds || []).indexOf(me) >= 0) return true;
      if (t.assigneeId && t.assigneeId === me) return true;
      var u = users.find(function(x){ return x.id === t.requesterId; });
      if (!u) return false;
      return inScopeUser(u);
    });
    var sc = scopedTickets();
    return JSON.stringify({ scoped: sc.length, expected: exp.length,
      scopedCodes: sc.map(function(t){ return t.code; }).sort(),
      expectedCodes: exp.map(function(t){ return t.code; }).sort(),
      myUnit: (typeof myUnit !== 'undefined' ? myUnit : null) });
  })()`);
  const settledFull = await waitScopes(28, 60000);
  const visFull = await netExpected();
  check('V234-10 کارشناس with full scope sees scope + assigned tickets (new rule)', settledFull === true && visFull.scoped === visFull.expected && JSON.stringify(visFull.scopedCodes) === JSON.stringify(visFull.expectedCodes) && !visFull.myUnit,
    JSON.stringify({ settled: settledFull, scoped: visFull.scoped, expected: visFull.expected, scopedCodes: visFull.scopedCodes, expectedCodes: visFull.expectedCodes }));
  await ev(`showView('tickets')`);
  await sleep(800);
  await shot('v234-net-tickets.png');
  // Unassigned in-scope ticket: use a seed one if it exists, else create one.
  let unFull = await evj(`(function(){
    var me = admin.accountId || '';
    var un = tickets.filter(function(t){
      if (t.assigneeId) return false;
      if ((t.ccIds || []).indexOf(me) >= 0) return true;
      var u = users.find(function(x){ return x.id === t.requesterId; });
      return u ? inScopeUser(u) : false;
    });
    var sc = scopedTickets().map(function(t){ return t.code; });
    return JSON.stringify({ codes: un.map(function(t){ return t.code; }), allVisible: un.every(function(t){ return sc.indexOf(t.code) >= 0; }) });
  })()`);
  if (!unFull.codes || unFull.codes.length === 0) {
    const supAgain = await loginAs('supervisor', '1234', 'sup');
    const supTok2 = supAgain.token || '';
    const mk = await evj(`(function(){
      var tpl = tickets[0];
      var rq = users.find(function(x){ return x.unit === 'منطقه ۲'; }) || users[0];
      var nt = Object.assign({}, tpl, { id: 'T-V234-1', code: 'V234-TEST-1', title: 'تیکت تست v234 (بدون مسئول)', assigneeId: '', ccIds: [], requesterId: rq.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      return JSON.stringify({ rec: nt, ver: 0 });
    })()`);
    const addT = await api('/api/records', supTok2, { token: supTok2, records: [{ collection: 'tickets', id: 'T-V234-1', data: mk.rec, baseVersion: 0 }] });
    note('created unassigned test ticket: status=' + addT.status + ' ' + JSON.stringify(addT.data || {}).slice(0, 120));
    await loginAs(NET_USER, '1234', 'op');
    await waitScopes(28, 60000);
    unFull = await evj(`(function(){
      var me = admin.accountId || '';
      var un = tickets.filter(function(t){ return !t.assigneeId; });
      var sc = scopedTickets().map(function(t){ return t.code; });
      return JSON.stringify({ codes: un.filter(function(t){ return t.code === 'V234-TEST-1'; }).map(function(t){ return t.code; }), allVisible: sc.indexOf('V234-TEST-1') >= 0 });
    })()`);
  }
  check('V234-11 تیکت بدون مسئولِ درون‌حوزه برای کارشناس دیده می‌شود', (unFull.codes || []).length > 0 && unFull.allVisible === true, JSON.stringify(unFull));
  // Ensure the shared test ticket exists BEFORE narrowing: the narrowed
  // login below pulls the full state (including it). Creating it after
  // narrowing needed a second login that timed out (runs 4-5).
  {
    const hasT = await evj(`(function(){ return JSON.stringify({ has: tickets.some(function(t){ return t.code === 'V234-TEST-1'; }) }); })()`);
    if (!hasT.has) {
      const mkE = await evj(`(function(){
        var tpl = tickets[0];
        var rq = users.find(function(x){ return x.unit === 'منطقه ۲'; }) || users[0];
        var nt = Object.assign({}, tpl, { id: 'T-V234-1', code: 'V234-TEST-1', title: 'تیکت تست v234 (بدون مسئول)', assigneeId: '', ccIds: [], requesterId: rq.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
        return JSON.stringify({ rec: nt });
      })()`);
      const addE = await api('/api/records', supTok, { token: supTok, records: [{ collection: 'tickets', id: 'T-V234-1', data: mkE.rec, baseVersion: 0 }] });
      note('ensured V234-TEST-1 before narrowing: status=' + addE.status + ' ' + JSON.stringify(addE.data || {}).slice(0, 120));
    }
  }
  // Narrow the کارشناس coverage to منطقه ۲, reload, compare again.
  try {
    const supN = await loginAs('supervisor', '1234', 'sup');
    const supTokN = supN.token || '';
    const rosterBefore = await api('/api/admin/roster', supTokN);
    const rosterArr = ((rosterBefore.data || {}).roster || []).slice();
    const verBefore = (rosterBefore.data || {}).rosterVersion || 0;
    const entry = rosterArr.find((r) => r.username === NET_USER);
    const origScopes = entry ? (entry.scopes || []).slice() : null;
    if (!entry || !origScopes) {
      check('V234-12 narrow کارشناس coverage', false, 'roster entry not found');
    } else {
      entry.scopes = ['منطقه ۲'];
      const sync1 = await api('/api/admin/roster/sync', supTokN, { token: supTokN, roster: rosterArr, rosterVersion: verBefore + 1 });
      const rosterMid = await api('/api/admin/roster', supTokN);
      const midEntry = ((rosterMid.data || {}).roster || []).find((r) => r.username === NET_USER);
      const narrowed = sync1.data && sync1.data.ok === true && !sync1.data.stale && midEntry && JSON.stringify(midEntry.scopes) === JSON.stringify(['منطقه ۲']);
      if (!narrowed) {
        check('V234-12 narrow کارشناس coverage to منطقه ۲', false, 'sync=' + JSON.stringify(sync1.data));
      } else {
        await reloadApp();
        await loginAs(NET_USER, '1234', 'op');
        const settled2 = await waitScopes(['منطقه ۲'], 60000);
        const vis2 = await netExpected();
        check('V234-12 کارشناس with coverage narrowed to منطقه ۲ sees only حوزه + ارجاع‌شده', settled2 === true && vis2.scoped === vis2.expected && JSON.stringify(vis2.scopedCodes) === JSON.stringify(vis2.expectedCodes),
          JSON.stringify({ settled: settled2, scoped: vis2.scoped, expected: vis2.expected, scopedCodes: vis2.scopedCodes, expectedCodes: vis2.expectedCodes }));
        let unNarrow = await evj(`(function(){
          var me = admin.accountId || '';
          var un = tickets.filter(function(t){
            if (t.assigneeId) return false;
            var u = users.find(function(x){ return x.id === t.requesterId; });
            return u ? inScopeUser(u) : false;
          });
          var sc = scopedTickets().map(function(t){ return t.code; });
          return JSON.stringify({ codes: un.map(function(t){ return t.code; }), allVisible: un.every(function(t){ return sc.indexOf(t.code) >= 0; }) });
        })()`);
        check('V234-12b تیکت بدون مسئولِ درون‌حوزه (منطقه ۲) با اسکوپ باریک هم دیده می‌شود', (unNarrow.codes || []).length > 0 && unNarrow.allVisible === true, JSON.stringify(unNarrow));
      }
      const supR = await loginAs('supervisor', '1234', 'sup');
      const supTokR = supR.token || '';
      const rosterAfter = await api('/api/admin/roster', supTokR);
      const arr2 = ((rosterAfter.data || {}).roster || []).slice();
      const verAfter = (rosterAfter.data || {}).rosterVersion || 0;
      const e2 = arr2.find((r) => r.username === NET_USER);
      if (e2) e2.scopes = origScopes;
      const sync2 = await api('/api/admin/roster/sync', supTokR, { token: supTokR, roster: arr2, rosterVersion: verAfter + 1 });
      const rosterFin = await api('/api/admin/roster', supTokR);
      const finEntry = ((rosterFin.data || {}).roster || []).find((r) => r.username === NET_USER);
      check('V234-13 کارشناس scopes restored', sync2.data && sync2.data.ok === true && finEntry && JSON.stringify(finEntry.scopes) === JSON.stringify(origScopes), 'sync2=' + JSON.stringify(sync2.data));
    }
  } catch (e) { check('V234-12 narrow کارشناس coverage test', false, 'ERR ' + e.message); }
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  const supTok3 = sup3.token || '';
  if (!sup3.ok || !supTok3) { console.log('FATAL: supervisor re-login failed — aborting'); try { await win.close(); } catch (e) {} app.quit(); return; }

  // ---- item 3: AD-lock warning at user-form save ----
  // Fixture U-V234-AD was created server-side before item 1 (proper
  // versioning); here just verify it is in the app.
  const fixOk = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-V234-AD'; }); return JSON.stringify({ found: !!u, adDn: u ? u.adDn : '', tel: u ? u.internalPhone : '' }); })()`);
  check('V234-14 fixture user U-V234-AD (AD test user) exists in the app', fixOk.found === true && fixOk.adDn === AD_TEST_DN && fixOk.tel === '2209', JSON.stringify(fixOk));
  const lockOn = await api('/api/ad/safety-lock', supTok3, { token: supTok3, locked: true });
  await syncLock();
  const stOn = await api('/api/ad/status', supTok3);
  check('V234-14b AD safety lock ON', lockOn.status === 200 && (stOn.data || {}).safetyLock === true, 'lockOn=' + lockOn.status);
  const editUserForm = async (fn) => {
    await ev(`(function(){ editUser('U-V234-AD'); return 'ok'; })()`);
    await sleep(700);
    if (fn) await ev(fn);
  };
  const readToastMsg = async () => evj(`(function(){ return JSON.stringify({ toast: (document.getElementById('toast') || {}).textContent || '', msg: (document.getElementById('userMsg') || {}).textContent || '' }); })()`);
  await editUserForm();
  const noteVis = await evj(`(function(){ var n = document.getElementById('adLockFormNote'); return JSON.stringify({ shown: !!n && n.style.display !== 'none', text: n ? n.textContent : '' }); })()`);
  check('V234-15 form notice shows while the AD lock is ON', noteVis.shown === true && noteVis.text.indexOf('قفل ایمنی AD روشن است') >= 0, JSON.stringify(noteVis));
  await shot('v234-adlock.png'); /* v2.34-FIX4: screenshot of the AD-lock form notice */
  // Lock ON + AD field change -> local save OK + warning + LDAP untouched.
  await ev(`(function(){ var e=document.getElementById('uInternalPhone'); if(e) e.value='2299'; var t=document.getElementById('toast'); if(t) t.textContent=''; return 'ok'; })()`);
  await ev(`document.getElementById('userSaveBtn').click()`);
  await sleep(900);
  const w1 = await readToastMsg();
  const ldapW1 = ldapAttrs234(AD_TEST_NID);
  check('V234-16 lock ON + edit تلفن داخلی: ذخیره محلی موفق + هشدار «به AD نرفت» + LDAP عوض نشد', w1.toast.indexOf('به AD نرفت') >= 0 && w1.msg.indexOf('به AD نرفت') >= 0 && ldapW1.tel === '2209',
    JSON.stringify({ toast: w1.toast, msg: w1.msg, ldapTel: ldapW1.tel }));
  // Lock ON + سامانه-only field (note) -> no warning.
  await editUserForm(`(function(){ var e=document.getElementById('uNote'); if(e) e.value='یادداشت تست v234'; var t=document.getElementById('toast'); if(t) t.textContent=''; return 'ok'; })()`);
  await ev(`document.getElementById('userSaveBtn').click()`);
  await sleep(900);
  const w2 = await readToastMsg();
  check('V234-17 lock ON + ویرایش فیلد فقط-سامانه (یادداشت): هشدار نمی‌دهد', w2.toast === 'کاربر به‌روز شد.' && w2.msg === 'کاربر به‌روز شد.', JSON.stringify(w2));
  // Lock OFF -> notice hidden, same edit lands in LDAP without a warning.
  const lockOff2 = await api('/api/ad/safety-lock', supTok3, { token: supTok3, locked: false });
  await syncLock();
  const stOff2 = await api('/api/ad/status', supTok3);
  await editUserForm();
  const noteHid = await ev(`(function(){ var n = document.getElementById('adLockFormNote'); return n ? n.style.display : 'missing'; })()`);
  check('V234-18 lock OFF: notice hidden + lock status OFF', lockOff2.status === 200 && (stOff2.data || {}).safetyLock === false && noteHid === 'none', 'lockOff=' + lockOff2.status + ' noteDisplay=' + noteHid);
  await ev(`(function(){ var e=document.getElementById('uInternalPhone'); if(e) e.value='2298'; var t=document.getElementById('toast'); if(t) t.textContent=''; return 'ok'; })()`);
  await ev(`document.getElementById('userSaveBtn').click()`);
  await sleep(900);
  const w3 = await readToastMsg();
  await sleep(2000); // write-back is fire-and-forget
  const ldapW3 = ldapAttrs234(AD_TEST_NID);
  check('V234-19 lock OFF + edit تلفن داخلی: بدون هشدار و write-back در LDAP نشست', w3.toast.indexOf('به AD نرفت') < 0 && w3.msg === 'کاربر به‌روز شد.' && ldapW3.tel === '2298',
    JSON.stringify({ toast: w3.toast, msg: w3.msg, ldapTel: ldapW3.tel }));
  // Restore the canonical tel + clear the note.
  await editUserForm(`(function(){ var e=document.getElementById('uInternalPhone'); if(e) e.value='2209'; var n=document.getElementById('uNote'); if(n) n.value=''; return 'ok'; })()`);
  await ev(`document.getElementById('userSaveBtn').click()`);
  await sleep(2500);
  const ldapW4 = ldapAttrs234(AD_TEST_NID);
  check('V234-19b تلفن داخلی به 2209 برگشت (LDAP ground truth)', ldapW4.tel === '2209', 'ldapTel=' + ldapW4.tel);

  // ---- item 4: REFGATE2 — routing pools/rules/absences + deliveryGroups/ ----
  // ---- netEqTypes/assetTags are supervisor-only on write ----
  const op2 = await loginAs(OP_USER, '1234', 'op');
  const opTok2 = op2.token || '';
  check('V234-20b راهبر re-login for the REFGATE2 checks', op2.ok && !!opTok2, 'ok=' + op2.ok);
  const snap = await getState(supTok3);
  const snapStr = (c) => JSON.stringify(snap[c] || []);
  const pools0 = snapStr('ticketPools'), rules0 = snapStr('routingRules'), abs0 = snapStr('absences');
  const dg0 = snapStr('deliveryGroups'), ne0 = snapStr('netEqTypes'), at0 = snapStr('assetTags');
  const ver0 = snap.version || 0;
  const stateNow = async () => getState(supTok3);
  const recAdd = (tok, coll, id, data) => api('/api/records', tok, { token: tok, records: [{ collection: coll, id: id, data: data, baseVersion: 0 }] });
  const rPool = await recAdd(opTok2, 'ticketPools', 'V234-POOL', { id: 'V234-POOL', name: 'گروه تست v234', memberIds: [], coverage: [] });
  let sAfter = await stateNow();
  check('V234-20 راهبر cannot add a coverage pool via /api/records (403, unchanged)', rPool.status === 403 && (rPool.data || {}).error === 'forbidden-collection' && JSON.stringify(sAfter.ticketPools || []) === pools0,
    JSON.stringify({ status: rPool.status, err: (rPool.data || {}).error }));
  const rRule = await recAdd(opTok2, 'routingRules', 'V234-RULE', { id: 'V234-RULE', kind: 'topic', subjectId: '', destKind: 'person', destId: '' });
  sAfter = await stateNow();
  check('V234-21 راهبر cannot add a routing rule via /api/records (403, unchanged)', rRule.status === 403 && (rRule.data || {}).error === 'forbidden-collection' && JSON.stringify(sAfter.routingRules || []) === rules0,
    JSON.stringify({ status: rRule.status, err: (rRule.data || {}).error }));
  const rAbs = await recAdd(opTok2, 'absences', 'V234-ABS', { id: 'V234-ABS', personId: '', kind: 'مرخصی', from: '2026-11-22', to: '2026-11-23', substituteId: '' });
  sAfter = await stateNow();
  check('V234-22 راهبر cannot add an absence via /api/records (403, unchanged)', rAbs.status === 403 && (rAbs.data || {}).error === 'forbidden-collection' && JSON.stringify(sAfter.absences || []) === abs0,
    JSON.stringify({ status: rAbs.status, err: (rAbs.data || {}).error }));
  const rDg = await recAdd(opTok2, 'deliveryGroups', 'V234-DG', { id: 'V234-DG', name: 'گروه تست' });
  const rNe = await recAdd(opTok2, 'netEqTypes', 'V234-NE', { id: 'V234-NE', name: 'نوع تست' });
  const rAt = await recAdd(opTok2, 'assetTags', 'V234-AT', { id: 'V234-AT', name: 'تگ تست' });
  sAfter = await stateNow();
  check('V234-23 راهبر cannot add deliveryGroups/netEqTypes/assetTags via /api/records (403 each, unchanged)',
    rDg.status === 403 && rNe.status === 403 && rAt.status === 403 && JSON.stringify(sAfter.deliveryGroups || []) === dg0 && JSON.stringify(sAfter.netEqTypes || []) === ne0 && JSON.stringify(sAfter.assetTags || []) === at0,
    JSON.stringify({ dg: rDg.status, ne: rNe.status, at: rAt.status }));
  // Whole-state POST by راهبر with injected pools/rules/absences -> 200 + unchanged.
  const poolsOrig = JSON.parse(pools0), rulesOrig = JSON.parse(rules0), absOrig = JSON.parse(abs0);
  const poolsInj = poolsOrig.concat([{ id: 'V234-POOL', name: 'گروه تست v234', memberIds: [], coverage: [] }]);
  if (poolsInj.length) poolsInj[0] = Object.assign({}, poolsInj[0], { name: 'مرکز عوض‌شده' });
  // Whole-state POST by راهبر with injected pools/rules/absences -> 200 + unchanged.
  // Fresh state version: the op's own /api/records writes above already
  // bumped it past ver0, and a stale baseVersion answers 409.
  // Full-state body (what the real client posts): a partial body would
  // wipe the collections it omits (orEmpty + replace).
  const stWsOp = await getState(opTok2);
  const bodyOp = Object.assign({}, stWsOp, { token: opTok2, baseVersion: (stWsOp.version || 0) });
  bodyOp.ticketPools = poolsInj;
  bodyOp.routingRules = rulesOrig.concat([{ id: 'V234-RULE', kind: 'topic', subjectId: '', destKind: 'person', destId: '' }]);
  bodyOp.absences = absOrig.concat([{ id: 'V234-ABS', personId: '', kind: 'مرخصی', from: '2026-11-22', to: '2026-11-23', substituteId: '' }]);
  const wsOp = await api('/api/state', opTok2, bodyOp);
  sAfter = await stateNow();
  check('V234-24 راهبر whole-state POST cannot rewrite pools/rules/absences (200 + server-wins)', wsOp.status === 200 && JSON.stringify(sAfter.ticketPools || []) === pools0 && JSON.stringify(sAfter.routingRules || []) === rules0 && JSON.stringify(sAfter.absences || []) === abs0,
    JSON.stringify({ status: wsOp.status, poolsChanged: JSON.stringify(sAfter.ticketPools || []) !== pools0 }));
  note('users after V234-24: ' + ((await getState(supTok3)).users || []).length);
  // Supervisor can still write via /api/records (add + delete round-trip).
  // New record -> baseVersion 0; the delete then uses the fresh state
  // version (which equals the record's version right after its own add).
  const rSupAdd = await api('/api/records', supTok3, { token: supTok3, records: [{ collection: 'ticketPools', id: 'V234-POOL', data: { id: 'V234-POOL', name: 'گروه تست v234', memberIds: [], coverage: [] }, baseVersion: 0 }] });
  sAfter = await stateNow();
  const landed = (sAfter.ticketPools || []).some((p) => p.id === 'V234-POOL');
  // Per-record version for /api/records updates/deletes (the state
  // version is NOT the record version — a stale baseVersion conflicts
  // silently with HTTP 200 + conflicts).
  const recVerOf = async (tok, coll, id) => {
    const r = await api('/api/records?since=0', tok);
    const recs = (r.data || {}).records || [];
    const hit = recs.find((x) => x.collection === coll && x.id === id);
    return hit ? (hit.version || 0) : 0;
  };
  const dvDel = await recVerOf(supTok3, 'ticketPools', 'V234-POOL');
  const rSupDel = await api('/api/records', supTok3, { token: supTok3, records: [{ collection: 'ticketPools', id: 'V234-POOL', deleted: true, baseVersion: dvDel }] });
  sAfter = await stateNow();
  const gone = !(sAfter.ticketPools || []).some((p) => p.id === 'V234-POOL');
  check('V234-25 سرپرست can still add + delete a pool via /api/records', rSupAdd.status === 200 && landed === true && rSupDel.status === 200 && gone === true,
    JSON.stringify({ add: rSupAdd.status, landed: landed, del: rSupDel.status, gone: gone }));
  // Supervisor whole-state POST still writes pools (and restores them).
  const stWs = await getState(supTok3);
  const bodyWs = Object.assign({}, stWs, { token: supTok3, baseVersion: (stWs.version || 0), ticketPools: poolsInj, routingRules: rulesOrig, absences: absOrig });
  const wsSup = await api('/api/state', supTok3, bodyWs);
  sAfter = await stateNow();
  const wsLanded = (sAfter.ticketPools || []).some((p) => p.id === 'V234-POOL');
  const stWs2 = await getState(supTok3);
  const bodyBack = Object.assign({}, stWs2, { token: supTok3, baseVersion: (stWs2.version || 0), ticketPools: poolsOrig, routingRules: rulesOrig, absences: absOrig });
  const wsBack = await api('/api/state', supTok3, bodyBack);
  sAfter = await stateNow();
  check('V234-26 سرپرست whole-state POST writes pools and restores them', wsSup.status === 200 && wsLanded === true && wsBack.status === 200 && JSON.stringify(sAfter.ticketPools || []) === pools0 && JSON.stringify(sAfter.routingRules || []) === rules0 && JSON.stringify(sAfter.absences || []) === abs0,
    JSON.stringify({ sup: wsSup.status, landed: wsLanded, back: wsBack.status }));
  note('users after V234-26: ' + ((await getState(supTok3)).users || []).length);

  // Item 5 needs the supervisor in-page (the absence editor is
  // sup-gated); the last login before here was the op (item 4).
  const sup5 = await loginAs('supervisor', '1234', 'sup');
  const supTok5 = sup5.token || '';
  if (!sup5.ok || !supTok5) { console.log('FATAL: supervisor re-login failed — aborting'); try { await win.close(); } catch (e) {} app.quit(); return; }

  // ---- item 5: Jalali date picker ----
  // Unit test of the converters already in the template (boundary dates).
  const conv = await evj(`(function(){
    var r = {};
    r.a = jalaliToISO(1405, 1, 1); r.b = jalaliToISO(1403, 12, 30); r.c = jalaliToISO(1404, 12, 29); r.d = jalaliToISO(1405, 8, 17);
    r.e = gregorianToJalali(2026, 3, 21); r.f = gregorianToJalali(2026, 3, 20); r.g = gregorianToJalali(2026, 11, 8);
    r.h = isLeapJalaliYear(1403); r.i = isLeapJalaliYear(1404); r.j = jalaliMonthDays(1403, 12); r.k = jalaliMonthDays(1404, 12);
    r.l = fmtJalali('2026-03-21'); r.m = parseJalali('۱۴۰۵/۰۱/۰۱');
    var p = parseJalali('۱۴۰۵/۰۸/۱۷'); r.n = jalaliToISO(p.jy, p.jm, p.jd);
    return JSON.stringify(r);
  })()`);
  check('V234-30 Jalali converters: 1405/01/01, leap-year Esfand end (1403/12/30), 1404/12/29, round-trip',
    conv.a === '2026-03-21' && conv.b === '2025-03-20' && conv.c === '2026-03-20' && conv.d === '2026-11-08' &&
    conv.e && conv.e.jy === 1405 && conv.e.jm === 1 && conv.e.jd === 1 && conv.f && conv.f.jy === 1404 && conv.f.jm === 12 && conv.f.jd === 29 &&
    conv.g && conv.g.jy === 1405 && conv.g.jm === 8 && conv.g.jd === 17 && conv.h === true && conv.i === false && conv.j === 30 && conv.k === 29 &&
    conv.l === '۱۴۰۵/۰۱/۰۱' && conv.m && conv.m.jy === 1405 && conv.m.jm === 1 && conv.m.jd === 1 && conv.n === '2026-11-08',
    JSON.stringify(conv));
  // Tickets filter: pick a real ticket date in the Jalali popup.
  await ev(`showView('tickets')`);
  await sleep(900);
  const target = await evj(`(function(){
    var dates = {};
    tickets.forEach(function (t) { var d = (t.createdAt || '').slice(0, 10); if (d) dates[d] = (dates[d] || 0) + 1; });
    var best = '', n = 0;
    Object.keys(dates).forEach(function (d) { if (dates[d] > n) { n = dates[d]; best = d; } });
    return JSON.stringify({ date: best, count: n, total: tickets.length });
  })()`);
  const pickFrom = await pickJalaliDay('ticketDateFrom', target.date);
  const pickTo = await pickJalaliDay('ticketDateTo', target.date);
  const filt = await evj(`(function(){
    var exp = tickets.filter(function (t) { return (t.createdAt || '').slice(0, 10) === ${J(target.date)}; }).length;
    return JSON.stringify({ filtered: (typeof ticketFilteredList === 'function' ? ticketFilteredList().length : -1), expected: exp, fromIso: (document.getElementById('ticketDateFrom') || {}).dataset ? document.getElementById('ticketDateFrom').dataset.iso : '', fromVal: (document.getElementById('ticketDateFrom') || {}).value || '', fromJalali: fmtJalali(${J(target.date)}) });
  })()`);
  check('V234-31 tickets filter: Jalali popup pick -> ISO ' + target.date + ' + filter shows only that day’s tickets',
    pickFrom.ok === true && pickFrom.iso === target.date && pickFrom.value === filt.fromJalali && pickTo.ok === true && pickTo.iso === target.date && filt.filtered === filt.expected && filt.expected === target.count && target.count > 0,
    JSON.stringify({ pickFrom: pickFrom, pickTo: pickTo, filt: filt, target: target }));
  // Clear both filters via the picker's clear button.
  const clearOne = async (id) => {
    await ev(`(function(){ var el=document.getElementById(${J(id)}); if(el) el.click(); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var b=document.querySelector('#jalaliPop .jal-clear'); if(b) b.click(); return 'ok'; })()`);
    await sleep(500);
  };
  await clearOne('ticketDateFrom');
  await clearOne('ticketDateTo');
  const cleared = await evj(`(function(){ return JSON.stringify({ from: (document.getElementById('ticketDateFrom') || {}).dataset ? document.getElementById('ticketDateFrom').dataset.iso || '' : '', to: (document.getElementById('ticketDateTo') || {}).dataset ? document.getElementById('ticketDateTo').dataset.iso || '' : '', all: (typeof ticketFilteredList === 'function' ? ticketFilteredList().length : -1), total: tickets.length }); })()`);
  check('V234-31b clearing both date filters restores the full ticket list', cleared.from === '' && cleared.to === '' && cleared.all === cleared.total, JSON.stringify(cleared));
  // Absence editor: Jalali popup on absFrom/absTo + save lands with ISO.
  await openSettings('tickets');
  await ev(`(function(){ openAbsenceEditor(); return 'ok'; })()`);
  await sleep(800);
  const absFromPick = await pickJalaliDay('absFrom', target.date);
  const absToDate = await evj(`(function(){ var d = new Date(${J(target.date)} + 'T12:00:00'); d.setDate(d.getDate() + 2); return JSON.stringify({ iso: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }); })()`);
  const absToPick = await pickJalaliDay('absTo', absToDate.iso);
  await ev(`document.getElementById('absSave').click()`);
  await sleep(1000);
  const stAbs = await getState(supTok5);
  const newAbs = (stAbs.absences || []).find((a) => a.from === target.date && a.to === absToDate.iso);
  check('V234-32 absence editor: Jalali picks -> ISO from/to + save lands', absFromPick.ok === true && absFromPick.iso === target.date && absToPick.ok === true && absToPick.iso === absToDate.iso && !!newAbs,
    JSON.stringify({ from: absFromPick, to: absToPick, found: !!newAbs }));
  if (newAbs) {
    await ev(`(function(){ var b=document.querySelector('[data-absdel="${newAbs.id}"]'); if(b) b.click(); return 'ok'; })()`);
    await sleep(800);
    const stAbs2 = await getState(supTok5);
    check('V234-32b test absence deleted again', !(stAbs2.absences || []).some((a) => a.id === newAbs.id), 'id=' + newAbs.id);
  }
  // Ticket due: Jalali date + time in the popup, save stores ISO datetime.
  const dueT = await evj(`(function(){ var t = tickets[0]; return JSON.stringify({ id: t.id, code: t.code, due: t.slaResolveDue || '' }); })()`);
  await ev(`(function(){ openTicketDetail(${J(dueT.id)}); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var el=document.getElementById('tDetailDue'); if(el) el.click(); return 'ok'; })()`);
  await sleep(700);
  const duePop = await evj(`(function(){ var p=document.getElementById('jalaliPop'); if(!p) return JSON.stringify({open:false}); return JSON.stringify({open:true, hasTime: !!p.querySelector('.jal-hour') && !!p.querySelector('.jal-min')}); })()`);
  await ev(`(function(){ var h=document.querySelector('#jalaliPop .jal-hour'); if(h) h.value='14'; var m=document.querySelector('#jalaliPop .jal-min'); if(m) m.value='30'; return 'ok'; })()`);
  await ev(`(function(){ var d=document.querySelector('#jalaliPop .jal-day[data-jd="20"]'); if(d) d.click(); return 'ok'; })()`);
  await sleep(700);
  const dueBack = await evj(`(function(){ var el=document.getElementById('tDetailDue'); if(!el) return JSON.stringify({ok:false}); return JSON.stringify({ok:true, iso: el.dataset.iso || '', value: el.value || ''}); })()`);
  const dueIsoDate = dueBack.iso ? dueBack.iso.slice(0, 10) : '';
  const dueOk = duePop.open === true && duePop.hasTime === true && dueBack.ok === true && dueBack.iso.slice(11) === '14:30' && dueBack.value.indexOf('۱۴:۳۰') >= 0;
  check('V234-33 ticket due: Jalali popup with time row, pick day + 14:30 -> ISO datetime', dueOk, JSON.stringify({ pop: duePop, back: dueBack }));
  if (dueOk) {
    await ev(`document.getElementById('tDetailSave').click()`);
    await sleep(1500);
    const dueSaved = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(dueT.id)}; }); var exp = new Date(${J(dueBack.iso)}).toISOString(); return JSON.stringify({ saved: t ? t.slaResolveDue || '' : '', exp: exp }); })()`);
    check('V234-33b ticket due saved as ISO datetime', dueSaved.saved === dueSaved.exp && dueSaved.saved !== '', JSON.stringify(dueSaved));
    // Restore the original due via a supervisor whole-state POST
    // (/api/records needs the per-record version; whole-state merges).
    // FULL body: a partial body would wipe the collections it omits
    // (orEmpty + replace) — that is what emptied the server users in
    // green runs 1-5 (the restore sent only {tickets}).
    const stDue = await getState(supTok5);
    const bodyDue = Object.assign({}, stDue, { token: supTok5, baseVersion: (stDue.version || 0) });
    bodyDue.tickets = (stDue.tickets || []).map((x) => x.id === dueT.id ? Object.assign({}, x, { slaResolveDue: dueT.due || '' }) : x);
    await api('/api/state', supTok5, bodyDue);
    await sleep(800);
    note('users after V234-33b restore: ' + ((await getState(supTok5)).users || []).length);
  }
  // Both themes: the popup opens and is visible.
  await setTheme(true);
  await ev(`showView('tickets')`);
  await sleep(700);
  await ev(`(function(){ var el=document.getElementById('ticketDateFrom'); if(el) el.click(); return 'ok'; })()`);
  await sleep(700);
  const darkPop = await evj(`(function(){ var p=document.getElementById('jalaliPop'); if(!p) return JSON.stringify({open:false}); var t=(p.querySelector('.jal-title')||{}).textContent||''; var wds=Array.prototype.map.call(p.querySelectorAll('.jal-wd'), function(x){return x.textContent;}); return JSON.stringify({open: p.offsetParent!==null, title:t, firstWd:wds[0]||''}); })()`);
  check('V234-34 dark theme: Jalali popup opens (Persian month, week from شنبه)', darkPop.open === true && /فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند/.test(darkPop.title) && darkPop.firstWd === 'شنبه', JSON.stringify(darkPop));
  await shot('v234-jalali-dark.png');
  await ev(`(function(){ var el=document.getElementById('ticketDateFrom'); if(el) el.click(); return 'ok'; })()`);
  await sleep(500);
  await setTheme(false);
  await ev(`(function(){ var el=document.getElementById('ticketDateFrom'); if(el) el.click(); return 'ok'; })()`);
  await sleep(700);
  const lightPop = await evj(`(function(){ var p=document.getElementById('jalaliPop'); if(!p) return JSON.stringify({open:false}); return JSON.stringify({open: p.offsetParent!==null}); })()`);
  check('V234-35 light theme: Jalali popup opens', lightPop.open === true, JSON.stringify(lightPop));
  await shot('v234-jalali-light.png');
  await ev(`(function(){ var el=document.getElementById('ticketDateFrom'); if(el) el.click(); return 'ok'; })()`);

  // ---- item 6: phonebook in the sidebar menu ----
  // sup is logged in (item 5). Menu item visible, opens the phonebook,
  // server search works, closing returns to the dashboard (home) —
  // v2.68-AUDIT: hidePhonebook() in-shell calls showView('home') and the
  // back button reads «برگشت به داشبورد»; the old "returns to tickets"
  // expectation predates the v2.64 in-shell phonebook.
  const pbSup = await evj(`(function(){ var b=document.getElementById('navPhonebookBtn'); return JSON.stringify({ visible: !!b && b.offsetParent !== null, label: b ? ((b.querySelector('.lbl')||{}).textContent||'') : '' }); })()`);
  check('V234-50 sidebar «دفترچه تلفن» item visible for سرپرست', pbSup.visible === true && pbSup.label === 'دفترچه تلفن', JSON.stringify(pbSup));
  await ev(`showView('tickets')`);
  await sleep(800);
  await ev(`document.getElementById('navPhonebookBtn').click()`);
  await sleep(700);
  const pbOpenSup = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ open: !!v && getComputedStyle(v).display !== 'none' }); })()`);
  // Diagnostic: if the menu click did not open it, is showPhonebook
  // defined, and does a direct call open it?
  const pbDiag = await evj(`(function(){ var v=document.getElementById('phonebookView'); var r={ fn: typeof showPhonebook, afterClick: v ? getComputedStyle(v).display : 'missing' }; try { showPhonebook(); r.direct='ok'; } catch(e){ r.direct='ERR '+e.message; } r.afterDirect = v ? getComputedStyle(v).display : 'missing'; return JSON.stringify(r); })()`);
  // The directory only holds real user records — 'حسین همدانی' is a
  // roster-only portal account, not in the users collection (the server
  // returns 0 rows for it). Take the query from the SERVER state: the
  // in-page users array read 0 here in green runs 4-5 (diagnostic below
  // says whether the server or the client pull lost it).
  const stPb = await getState(supTok5);
  const inPageUsers = await evj(`(function(){ return JSON.stringify({ n: (users || []).length }); })()`);
  const pbQ = (() => {
    const arr = (stPb.users || []);
    const u = arr.find((x) => (((x.firstName || '') + ' ' + (x.lastName || '')).trim().length >= 3));
    return { q: u ? ((u.firstName || '') + ' ' + (u.lastName || '')).trim() : '', nServer: arr.length, nPage: inPageUsers.n, sample: arr.slice(0, 2).map((x) => (x.firstName || '') + ' ' + (x.lastName || '')) };
  })();
  note('phonebook query: ' + JSON.stringify(pbQ));
  await ev(`(function(){ var s=document.getElementById('pbSearch'); if(s){ s.value=${J(pbQ.q)}; s.dispatchEvent(new Event('input',{bubbles:true})); } return 'ok'; })()`);
  const pbFound = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#pbList .pb-row').length, data: (typeof pbRows !== 'undefined' ? pbRows.length : -1) }); })()`);
    return r.rows > 0 || r.data > 0;
  }, 10000, 'phonebook search results');
  // Diagnostic: is the search failing client-side or server-side?
  const pbDiag2 = await evj(`(function(){
    var r = { rows: document.querySelectorAll('#pbList .pb-row').length, data: (typeof pbRows !== 'undefined' ? pbRows.length : -1), offline: (typeof pbOffline !== 'undefined' ? pbOffline : null), count: (document.getElementById('pbCount') || {}).textContent || '', listLen: (document.getElementById('pbList') || {}).innerHTML ? document.getElementById('pbList').innerHTML.length : -1, searchVal: (document.getElementById('pbSearch') || {}).value || '' };
    return JSON.stringify(r);
  })()`);
  const pbDirect = await evj(`(async function(){
    try {
      const res = await fetch(${J(SRV)} + '/api/directory?q=' + encodeURIComponent(${J(pbQ.q)}) + '&token=' + encodeURIComponent(admin.token || ''));
      const j = await res.json().catch(function(){ return {}; });
      return JSON.stringify({ status: res.status, count: j.count, n: (j.entries || []).length });
    } catch (e) { return JSON.stringify({ err: String(e) }); }
  })()`);
  await shot('v234-phonebook.png');
  // v2.68-AUDIT: the pbDiag diagnostic above called showPhonebook()
  // directly, which moves the node out of the shell (pbInShell=false) —
  // the close path below must test the real in-shell flow (menu open ->
  // back), so re-open from the menu first. Without this the back button
  // only hides the overlay and the view stays 'phonebook' with no menu
  // highlight — an artifact of the diagnostic mixing the two open paths,
  // not reachable through the UI (showPhonebook is only wired to the
  // login-page button).
  await ev(`showView('phonebook')`);
  await sleep(700);
  await ev(`document.getElementById('pbBackBtn').click()`);
  await sleep(600);
  const pbClosed = await evj(`(function(){ var v=document.getElementById('phonebookView'); var hb=document.querySelector('.sidebar-menu [data-view="home"]'); return JSON.stringify({ hidden: !!v && getComputedStyle(v).display === 'none', homeOn: !!hb && hb.classList.contains('on') }); })()`);
  check('V234-51 سرپرست: menu opens phonebook, search finds results, close returns to dashboard (home)', pbOpenSup.open === true && pbFound === true && pbClosed.hidden === true && pbClosed.homeOn === true, JSON.stringify({ open: pbOpenSup, found: pbFound, closed: pbClosed, diag: pbDiag, diag2: pbDiag2, direct: pbDirect }));
  // Same for راهبر and کارشناس (the menu item is public for all logged-in roles).
  const op6 = await loginAs(OP_USER, '1234', 'op');
  const pbOp = await evj(`(function(){ var b=document.getElementById('navPhonebookBtn'); return JSON.stringify({ visible: !!b && b.offsetParent !== null }); })()`);
  await ev(`document.getElementById('navPhonebookBtn').click()`);
  await sleep(700);
  const pbOpenOp = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ open: !!v && getComputedStyle(v).display !== 'none' }); })()`);
  await ev(`document.getElementById('pbBackBtn').click()`);
  await sleep(500);
  check('V234-52 راهبر: sidebar phonebook item visible and opens', op6.ok === true && pbOp.visible === true && pbOpenOp.open === true, JSON.stringify({ op: op6.ok, visible: pbOp, open: pbOpenOp }));
  const net6 = await loginAs(NET_USER, '1234', 'op');
  const pbNet = await evj(`(function(){ var b=document.getElementById('navPhonebookBtn'); return JSON.stringify({ visible: !!b && b.offsetParent !== null }); })()`);
  await ev(`document.getElementById('navPhonebookBtn').click()`);
  await sleep(700);
  const pbOpenNet = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ open: !!v && getComputedStyle(v).display !== 'none' }); })()`);
  await ev(`document.getElementById('pbBackBtn').click()`);
  await sleep(500);
  check('V234-52b کارشناس: sidebar phonebook item visible and opens', net6.ok === true && pbNet.visible === true && pbOpenNet.open === true, JSON.stringify({ net: net6.ok, visible: pbNet, open: pbOpenNet }));

  // ---- console errors ----
  const nErr = await errCount();
  check('V234-40 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`RESULT v234 checks=${checks} failures=${fails} seconds=${secs}`);
  console.log('=== v234 driver done ===');
  console.log('LEFTOVERS: fixture app user U-V234-AD (AD test user 0099887721) + test ticket V234-TEST-1 if created; AD test user office/tel restored to canonical (منطقه ۲ / 2209); routing pools/rules/absences restored to the section-start snapshot.');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
