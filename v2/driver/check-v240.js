// check-v240.js — v2.40 driver: settings restore points (manual + scheduled,
// cap + pin, preview + restore, sup-only) + merged employee login
// (verify-ad role-emp, employee view, locked requester, Kerberos SSO, M6
// lockout last). Runs in the Electron harness (run-v2.sh: fresh server,
// pilot state, sup 1234, LDAP seeded, KDC + keytab).
// Usage: node driver/run-one.js check-v240.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v240';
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
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
function api(path, token, body, method) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${J(method || (body === undefined ? 'GET' : 'POST'))},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + '),' }
      });
      const j = await r.json().catch(() => ({}));
      return JSON.stringify({status: r.status, data: j});
    } catch(e) { return JSON.stringify({status: 0, error: String(e)}); }
  })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { status: 0, error: String(e) }; } });
}
// The server allows at most 10 password verifications per minute per IP
// (v2 CC6.8); the battery paces logins well under that.
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label, stepMs) {
  // v2.40-FIX-POLL429 (battery 1): the default 200ms poll fires general-API
  // requests at 5/s; a long wait (V240-8, up to 75s x2) fills the server's
  // 300/min general-API bucket and the next calls 429. The scheduler ticks
  // once a minute, so V240-8 polls every 2s instead (~38 req per 75s).
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(stepMs || 200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
// v2.32-ADACCESS: loginAs locks first (so requireAdmin always shows the
// dialog even when a higher session is active), then fills the dialog.
async function loginAs(user, pw, level) {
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
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  }
  if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
  return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}
// Kerberos ticket helpers (real MIT KDC, realm KB.TEST — see run-v2.sh).
function kinit(user, pw) {
  try { execSync('kinit ' + user + '@KB.TEST', { input: pw + '\n', stdio: ['pipe', 'ignore', 'ignore'] }); return true; }
  catch (e) { return false; }
}
function kdestroy() {
  try { execSync('kdestroy', { stdio: 'ignore' }); return true; } catch (e) { return false; }
}
// Creates a Users record from the page (sup token, record-level save).
async function addUserRecord(id, nationalId, firstName, lastName) {
  return evj(`(async function(){ try { const r = await store._fetch('/api/records', { method:'POST', body: JSON.stringify({ token: admin.token, records: [{ collection:'users', id:${J(id)}, data: { id:${J(id)}, firstName:${J(firstName)}, lastName:${J(lastName)}, nationalId:${J(nationalId)}, unit:'فناوری اطلاعات', internalPhone:'2101' }, baseVersion: 0 }] }) }, 8000); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ ok: r.ok, status: r.status, j: j }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
}
// Restore-points list via the API (sup token).
async function rpList(tok) {
  const r = await api('/api/admin/restore-points?token=' + encodeURIComponent(tok), tok);
  return (r.data || {}).points || [];
}

async function main() {
  console.log('=== v240 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V240-0 built HTML shows v3.52 + restore-point + employee markers', built.indexOf('APP_VERSION="3.52"') >= 0 && built.indexOf('v3.52 • شبکه‌ای') >= 0 && built.indexOf('restorePtsList') >= 0 && built.indexOf('rpSummary') >= 0 && built.indexOf('rpCreateBtn') >= 0 && built.indexOf('rpPreviewDlg') >= 0 && built.indexOf('loadRestorePts') >= 0 && built.indexOf('rpSchedHour') >= 0 && built.indexOf('role-emp') >= 0 && built.indexOf('v2.40-PORTALMERGE') >= 0 && built.indexOf('/api/portal/') < 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.52"') >= 0) + ' rp=' + (built.indexOf('restorePtsList') >= 0) + ' emp=' + (built.indexOf('role-emp') >= 0));
  check('V240-0b clean build has no pilot names and shows 3.52', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('APP_VERSION="3.52"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  // ---- window + health ----
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { (win.__errs = win.__errs || []).push(msg); } });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V240-1b login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health');
  check('V240-1 /api/health returns appVersion 3.52', health.status === 200 && health.data && health.data.appVersion === '3.52', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V240-2 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  if (!sup.ok) { console.log('RESULT v240 checks=' + checks + ' failures=' + fails); app.quit(); return; }
  const supTok = sup.token;

  // ---- restore points: settings UI block ----
  await ev(`(function(){ showView('settings'); showSettingsSection('backup'); return 'ok'; })()`);
  await sleep(1200);
  const rpUI = await evj(`(function(){ var b = document.getElementById('rpCreateBtn'); var h = document.getElementById('rpSchedHour'); var e = document.getElementById('rpSchedEnabled'); return JSON.stringify({ btnVisible: b ? getComputedStyle(b).display !== 'none' : null, hourOpts: h ? h.options.length : -1, schedOn: e ? e.checked : null }); })()`);
  check('V240-3 backup settings show the restore-points block (create btn + 24-hour select + schedule on)', rpUI.btnVisible === true && rpUI.hourOpts === 24 && rpUI.schedOn === true, JSON.stringify(rpUI));
  await shot('v240-rp-light.png');

  // ---- restore points: default schedule ----
  const sched0 = await api('/api/admin/restore-points/settings?token=' + encodeURIComponent(supTok), supTok);
  const sch0 = (sched0.data || {}).schedule || {};
  check('V240-4 default schedule is daily 02:00, enabled', sched0.status === 200 && sch0.enabled === true && sch0.freq === 'daily' && sch0.hour === 2, JSON.stringify(sch0));

  // ---- restore points: create a manual point, see it in the UI list ----
  // retention is written explicitly first so the point snapshot carries the
  // retention rows (a fresh server only has Go defaults, not meta rows);
  // otherwise the preview would list the bump under Removed, not Changed.
  const ret0 = await api('/api/admin/retention?token=' + encodeURIComponent(supTok), supTok);
  const rt0 = (ret0.data || {}).retention || {};
  const seeded = await api('/api/admin/retention', supTok, { token: supTok, archiveAfterDays: rt0.archiveAfterDays || 180, purgeTrashAfterDays: rt0.purgeTrashAfterDays || 30, backupKeep: rt0.backupKeep || 30, backupIntervalH: rt0.backupIntervalH || 6 });
  const created = await api('/api/admin/restore-points', supTok, { token: supTok, name: 'v240-test' });
  const ptId = ((created.data || {}).point || {}).id || '';
  check('V240-5a manual restore point created via API', seeded.status === 200 && created.status === 201 && ptId !== '', JSON.stringify({ seeded: seeded.status, status: created.status, ptId: ptId }));
  await ev(`(function(){ showView('settings'); showSettingsSection('backup'); return 'ok'; })()`);
  await sleep(1200);
  const listShown = await ev(`(function(){ var l = document.getElementById('restorePtsList'); return l ? l.textContent : ''; })()`);
  check('V240-5b the new point appears in the settings list', ptId !== '' && listShown.indexOf('v240-test') >= 0, 'list=' + listShown.slice(0, 120));
  // ---- v2.44-RP-SUMMARY: count + latest-point time in the settings card ----
  const ptsNow = await rpList(supTok);
  const faN = function (n) { return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); };
  const sumTxt = await ev(`(function(){ var s = document.getElementById('rpSummary'); return s ? s.textContent : ''; })()`);
  check('V240-5c restore-points summary shows the saved count + latest-point time', sumTxt.indexOf(faN(ptsNow.length) + ' نقطه ذخیره شده است') >= 0 && sumTxt.indexOf('آخرین نقطه:') >= 0, JSON.stringify({ n: ptsNow.length, sum: sumTxt }));

  // ---- restore points: preview + restore round-trip (retention) ----
  const bumped = await api('/api/admin/retention', supTok, { token: supTok, archiveAfterDays: (rt0.archiveAfterDays || 180) + 1, purgeTrashAfterDays: rt0.purgeTrashAfterDays || 30, backupKeep: rt0.backupKeep || 30, backupIntervalH: rt0.backupIntervalH || 6 });
  const pv = await api('/api/admin/restore-points/' + ptId + '/preview?token=' + encodeURIComponent(supTok), supTok);
  const pvMeta = ((pv.data || {}).preview || {}).meta || {};
  const pvChanged = pvMeta.changed || [];
  check('V240-6a preview shows the retention change after the point', bumped.status === 200 && pv.status === 200 && pvChanged.indexOf('retention.archiveAfterDays') >= 0, JSON.stringify({ bumped: bumped.status, changed: pvChanged }));
  const restored = await api('/api/admin/restore-points/' + ptId + '/restore', supTok, { token: supTok });
  const ret1 = await api('/api/admin/retention?token=' + encodeURIComponent(supTok), supTok);
  const rt1 = (ret1.data || {}).retention || {};
  check('V240-6b restore brings retention back to the point value', restored.status === 200 && restored.data.ok === true && rt1.archiveAfterDays === rt0.archiveAfterDays, JSON.stringify({ restored: restored.status, before: rt0.archiveAfterDays, after: rt1.archiveAfterDays }));

  // ---- restore points: pin + delete ----
  const pinned = await api('/api/admin/restore-points/' + ptId + '/pin', supTok, { token: supTok, pinned: true });
  const listPinned = await rpList(supTok);
  const pinOk = listPinned.some(function (p) { return p.id === ptId && p.pinned === true; });
  check('V240-7a pin sticks on the point', pinned.status === 200 && pinOk === true, JSON.stringify({ pinned: pinned.status, pinOk: pinOk }));
  const deleted = await api('/api/admin/restore-points/' + ptId, supTok, { token: supTok }, 'DELETE');
  const listAfterDel = await rpList(supTok);
  check('V240-7b delete removes the point', deleted.status === 200 && deleted.data.ok === true && !listAfterDel.some(function (p) { return p.id === ptId; }), JSON.stringify({ deleted: deleted.status, n: listAfterDel.length }));
  // ---- v2.44-RP-SUMMARY: summary count follows the delete ----
  await ev(`(function(){ showView('settings'); showSettingsSection('backup'); return 'ok'; })()`);
  await sleep(1200);
  const ptsAfter = await rpList(supTok);
  const sumTxt2 = await ev(`(function(){ var s = document.getElementById('rpSummary'); return s ? s.textContent : ''; })()`);
  check('V240-5d restore-points summary count drops after delete', sumTxt2.indexOf(faN(ptsAfter.length) + ' نقطه ذخیره شده است') >= 0, JSON.stringify({ n: ptsAfter.length, sum: sumTxt2 }));

  // ---- restore points: the scheduler creates one automatic point a day ----
  // The scheduler only fires when the hour matches (it ticks every minute),
  // so point the schedule at the current hour first; re-point once mid-wait
  // in case the hour rolls over during the poll.
  async function setRpHour() {
    const h = new Date().getHours();
    await api('/api/admin/restore-points/settings', supTok, { token: supTok, enabled: true, hour: h, freq: 'daily', weekday: 0 });
    return h;
  }
  await setRpHour();
  let autoOk = await waitFor(async () => {
    const pts = await rpList(supTok);
    return pts.some(function (p) { return p.auto === true; });
  }, 75000, 'automatic restore point', 2000);
  if (!autoOk) {
    await setRpHour();
    autoOk = await waitFor(async () => {
      const pts = await rpList(supTok);
      return pts.some(function (p) { return p.auto === true; });
    }, 75000, 'automatic restore point (retry)', 2000);
  }
  check('V240-8 scheduler created an automatic point (daily 02:00)', autoOk === true, 'auto point appeared');

  // ---- restore points: schedule save/read ----
  const schedSaved = await api('/api/admin/restore-points/settings', supTok, { token: supTok, enabled: true, hour: 5, freq: 'weekly', weekday: 0 });
  const sched1 = await api('/api/admin/restore-points/settings?token=' + encodeURIComponent(supTok), supTok);
  const sch1 = (sched1.data || {}).schedule || {};
  check('V240-9 schedule save/read round-trip (weekly, hour 5)', schedSaved.status === 200 && sched1.status === 200 && sch1.freq === 'weekly' && sch1.hour === 5 && sch1.weekday === 0, JSON.stringify(sch1));

  // ---- restore points: non-supervisor is refused ----
  // (The employee token below is a real non-sup session; checked after login.)
  // ---- employee test users (AD + Kerberos principals need a Users record) ----
  const adRec = await addUserRecord('U-AD240', '0099887721', 'تستی', 'ای‌دی');
  check('V240-10a AD test user record created (nationalId 0099887721)', adRec.ok === true, JSON.stringify(adRec));
  const krbRec = await addUserRecord('U-KRB240', '2222222222', 'کربرس', 'تستی');
  check('V240-10b Kerberos test user record created (nationalId 2222222222)', krbRec.ok === true, JSON.stringify(krbRec));

  // ---- merged login: verify-ad wrong/right password ----
  await paceAuth();
  const wrong = await api('/api/admin/verify-ad', '', { username: '0099887721', password: 'WrongPass!' });
  check('V240-11 verify-ad: wrong password is 200 ad_auth_failed, no token', wrong.status === 200 && wrong.data.ok === false && wrong.data.code === 'ad_auth_failed' && !wrong.data.token, JSON.stringify(wrong.data));
  await paceAuth();
  const good = await api('/api/admin/verify-ad', '', { username: '0099887721', password: 'UserPass123!' });
  const empTok = (good.data || {}).token || '';
  check('V240-12 verify-ad: right password returns a role-emp token + accountId + employee flag', good.status === 200 && good.data.ok === true && empTok.length >= 32 && good.data.roleId === 'role-emp' && good.data.accountId === 'U-AD240' && good.data.employee === true, JSON.stringify(good.data || good));
  if (!empTok) { console.log('RESULT v240 checks=' + checks + ' failures=' + fails); app.quit(); return; }

  // ---- employee token: state has only own tickets, no nationalId ----
  const empState = await api('/api/state?token=' + encodeURIComponent(empTok), empTok);
  const empBody = JSON.stringify(empState.data || {});
  const empSt = ((empState.data || {}).state || empState.data || {});
  const empTickets = empSt.tickets || [];
  const ownOnly = empTickets.every(function (t) { return t.requesterId === 'U-AD240'; });
  check('V240-13 employee state: only own tickets, no nationalId anywhere', empState.status === 200 && ownOnly === true && empBody.indexOf('nationalId') === -1, JSON.stringify({ n: empTickets.length, hasNid: empBody.indexOf('nationalId') >= 0 }));
  // ---- restore points: the employee token is refused (403) ----
  const empRp = await api('/api/admin/restore-points?token=' + encodeURIComponent(empTok), empTok);
  check('V240-14 restore points are supervisor-only (employee token gets 403)', empRp.status === 403, 'status=' + empRp.status);

  // ---- employee UI login via the SSO dialog ----
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ window.v2SsoLogin('test', function(){}); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var u=document.getElementById('v2SsoUser'); if(!u) return 'nodlg'; u.value='0099887721'; document.getElementById('v2SsoPw').value='UserPass123!'; document.getElementById('v2SsoOk').click(); return 'ok'; })()`);
  const empIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
    return st.level === 'op' && st.roleId === 'role-emp' && st.accountId === 'U-AD240';
  }, 30000, 'employee SSO login');
  const empView = await waitFor(async () => {
    const v = await ev(`(function(){ var t=document.getElementById('view-tickets'); return t ? getComputedStyle(t).display : ''; })()`);
    return v !== 'none';
  }, 10000, 'employee lands on tickets');
  const empMenu = await evj(`(function(){ function vis(v){ var b=document.querySelector('button[data-view="'+v+'"]'); var li=b?b.closest('li'):null; return li?getComputedStyle(li).display!=='none':null; } var sb=document.getElementById('serverBtn'); return JSON.stringify({ tickets: vis('tickets'), mytasks: vis('mytasks'), home: vis('home'), servers: vis('servers'), settingsHidden: sb ? getComputedStyle(sb).display === 'none' : null }); })()`);
  check('V240-15 employee SSO login: role-emp, lands on tickets, menu shows only tickets/mytasks', empIn === true && empView === true && empMenu.tickets === true && empMenu.mytasks === true && empMenu.home === false && empMenu.servers === false && empMenu.settingsHidden === true, JSON.stringify({ empIn: empIn, empView: empView, menu: empMenu }));
  await shot('v240-emp-tickets.png');

  // ---- ticket form: requester is locked to the employee ----
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const reqLock = await evj(`(function(){ var s=document.getElementById('tRequester'); if(!s) return JSON.stringify({found:false}); var inp=s.parentNode?s.parentNode.querySelector('.person-picker-input'):null; return JSON.stringify({found:true, value:s.value, disabled:!!s.disabled, inpDisabled: inp?!!inp.disabled:null}); })()`);
  check('V240-16 ticket form requester is locked to the employee (disabled, value U-AD240)', reqLock.found === true && reqLock.value === 'U-AD240' && reqLock.disabled === true, JSON.stringify(reqLock));

  // ---- employee creates a ticket via the UI; server records it as their own ----
  // The form defaults to the alphabetically-first category after the server
  // sync reorders ticketCats (tc-hardware, which requires an asset), so the
  // category is set explicitly (tc-internet) and the typed values are verified
  // before clicking save; #ticketErr is dumped if the save does not land.
  await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('tCategory').value='tc-internet'; document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(500);
  const formVals = await evj(`(function(){ return JSON.stringify({ title: (document.getElementById('tTitle')||{}).value || '', desc: (document.getElementById('tDesc')||{}).value || '' }); })()`);
  if (formVals.title !== 'تست v240 کارمند' || formVals.desc !== 'اینترنت قطع است') {
    await ev(`(function(){ document.getElementById('tTitle').value='تست v240 کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('tCategory').value='tc-internet'; document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
    await sleep(500);
  }
  await ev(`(function(){ document.getElementById('ticketSaveBtn').click(); return 'ok'; })()`);
  const ticketInList = await waitFor(async () => {
    const t = await ev(`(function(){ var v=document.getElementById('view-tickets'); return v ? v.textContent.indexOf('تست v240 کارمند') >= 0 : false; })()`);
    return t === 'true';
  }, 15000, 'new ticket in the employee list');
  const saveDiag = await evj(`(function(){ return JSON.stringify({ err: (document.getElementById('ticketErr')||{}).textContent || '', n: (typeof tickets !== 'undefined' ? tickets.length : -1) }); })()`);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  // The record sync is async (store.save() posts /api/records, then the
  // server applies it) — poll the server state until the ticket lands
  // instead of a single read right after the sup login (run4: the local
  // list had it but the server read came back before the sync arrived).
  let stAfter = { found: false, requester: null };
  for (let i = 0; i < 10 && stAfter.found !== true; i++) {
    stAfter = await evj(`(function(){ return store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 5000).then(function(r){ return r.json(); }).then(function(d){ var ts=((d.state||d).tickets||[]); var t=ts.find(function(x){ return x.title==='تست v240 کارمند'; }); return JSON.stringify({found:!!t, requester:t?t.requesterId:null}); }).catch(function(e){ return JSON.stringify({err:String(e)}); }); })()`);
    if (stAfter.found !== true) await sleep(2000);
  }
  check('V240-17 employee ticket is created and recorded with requester = session user', ticketInList === true && sup2.ok === true && stAfter.found === true && stAfter.requester === 'U-AD240', JSON.stringify({ inList: ticketInList, stAfter: stAfter, diag: saveDiag }));
  await setTheme(true);
  await ev(`(function(){ showView('settings'); showSettingsSection('backup'); return 'ok'; })()`);
  await sleep(1200);
  const rpDark = await evj(`(function(){ var b = document.getElementById('rpCreateBtn'); return JSON.stringify({theme: document.documentElement.getAttribute('data-theme'), btnVisible: b ? getComputedStyle(b).display !== 'none' : null}); })()`);
  check('V240-18 restore-points block renders in the dark theme', rpDark.theme === 'dark' && rpDark.btnVisible === true, JSON.stringify(rpDark));
  await shot('v240-rp-dark.png');
  await setTheme(false);

  // ---- Kerberos auto-login as the second employee ----
  kdestroy();
  const kin = kinit('2222222222', 'krb-test-215');
  check('V240-19a kinit as 2222222222 works', kin === true, 'kinit=' + kin);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ window.v2KerberosAutoLogin(true); return 'ok'; })()`);
  const krbIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
    return st.level === 'op' && st.roleId === 'role-emp' && st.accountId === 'U-KRB240';
  }, 30000, 'kerberos employee login');
  check('V240-19b Kerberos auto-login signs in as role-emp (accountId U-KRB240)', krbIn === true, 'krbIn=' + krbIn);

  // ---- merged login: M6 lockout (LAST — locks the IP for 60s) ----
  // V240-11 spent 1 failure, but the V240-12 success reset the counter,
  // so this is a fresh count: 5 wrong passwords, then the right one gets
  // 429 + the unified lockout body (v2.90-AUTH-LOCKOUT: every login path
  // answers a locked-out IP with HTTP 429 + code "locked" + messageFa).
  // fix11: wait out the auth rate-limit window (10 verify calls/min/IP)
  // before the loop — see the long comment in the patch script.
  await sleep(70000);
  let lockFails = 0;
  for (let i = 0; i < 5; i++) {
    await paceAuth();
    const w = await api('/api/admin/verify-ad', '', { username: '0099887721', password: 'WrongPass!' });
    if (w.status === 200 && w.data.code === 'ad_auth_failed') lockFails++;
  }
  await paceAuth();
  const lockedOut = await api('/api/admin/verify-ad', '', { username: '0099887721', password: 'UserPass123!' });
  check('V240-20 verify-ad M6 lockout: 5 wrong passwords, then even the right one gets 429 locked', lockFails === 5 && lockedOut.status === 429 && lockedOut.data.ok === false && lockedOut.data.code === 'locked' && lockedOut.data.messageFa === 'تلاش‌های ناموفق زیاد است؛ ۶۰ ثانیه صبر کنید.' && lockedOut.data.fallback === false, JSON.stringify({ lockFails: lockFails, status: lockedOut.status, code: (lockedOut.data || {}).code }));

  const errs = (win.__errs || []).length;
  console.log('RESULT v240 checks=' + checks + ' failures=' + fails + ' consoleErrors=' + errs + ' ms=' + (Date.now() - started));
  app.quit();
}

app.on('window-all-closed', () => {});
main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); });
