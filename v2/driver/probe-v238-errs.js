// check-v238.js — v2.38 driver: dashboard widgets (add/remove/reorder,
// per-user persistence, supervisor default, role scope, empty dashboard,
// both themes) + portal login with AD + SSO (legacy rejection, AD
// wrong/right password, own tickets, negotiate without/with ticket,
// browser auto-login on the portal page, M6 lockout last).
// Runs in the Electron harness (run-v2.sh: fresh server, pilot state,
// sup 1234, LDAP seeded, KDC + keytab). Usage: node driver/run-one.js check-v238.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const { execSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v238';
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
function api(path, token, body) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${body === undefined ? "'GET'" : "'POST'"},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + ','}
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
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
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
// Portal HTTP from Node (no page session needed). Returns {status, body, text, headers}.
async function portalCall(path, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' } }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', (c) => { chunks.push(c); });
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); let j = {}; try { j = JSON.parse(buf || '{}'); } catch (e) {} resolve({ status: res.statusCode, body: j, text: buf, headers: res.headers }); });
    });
    req.on('error', (e) => resolve({ status: 0, body: { error: String(e) }, text: '', headers: {} }));
    if (data) req.write(data);
    req.end();
  });
}
// Kerberos ticket helpers (real MIT KDC, realm KB.TEST — see run-v2.sh).
function kinit(user, pw) {
  try { execSync('kinit ' + user + '@KB.TEST', { input: pw + '\n', stdio: ['pipe', 'ignore', 'ignore'] }); return true; }
  catch (e) { return false; }
}
function kdestroy() {
  try { execSync('kdestroy', { stdio: 'ignore' }); return true; } catch (e) { return false; }
}
// Visible dashboard widgets in DOM order (v2.38-DASHWIDGETS).
async function dashLayout() {
  return evj(`(function(){ var els = Array.prototype.slice.call(document.querySelectorAll('#homeWidgets [data-widget]')).filter(function(el){ return el.style.display !== 'none'; }); return JSON.stringify({ order: els.map(function(el){ return el.dataset.widget; }), empty: (function(){ var m = document.getElementById('dashEmptyMsg'); return !!m && m.style.display !== 'none'; })() }); })()`);
}
// Creates a Users record from the page (sup token, record-level save).
async function addUserRecord(id, nationalId, firstName, lastName) {
  return evj(`(async function(){ try { const r = await store._fetch('/api/records', { method:'POST', body: JSON.stringify({ token: admin.token, records: [{ collection:'users', id:${J(id)}, data: { id:${J(id)}, firstName:${J(firstName)}, lastName:${J(lastName)}, nationalId:${J(nationalId)}, unit:'فناوری اطلاعات', internalPhone:'2101' }, baseVersion: 0 }] }) }, 8000); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ ok: r.ok, status: r.status, j: j }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
}
async function openDashEdit() {
  await ev(`(function(){ document.getElementById('dashEditBtn').click(); return 'ok'; })()`);
  await sleep(700);
  return evj(`(function(){ var d = document.getElementById('dashEditDlg'); return JSON.stringify({ open: !!(d && d.open), rows: document.querySelectorAll('#dashEditRows .dash-edit-row').length }); })()`);
}

async function main() {
  console.log('=== v238 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const portalHtml = fs.readFileSync(path.join(__dirname, '..', 'work', 'portal.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V238-0 built HTML shows v2.38 + widget markers + portal markers', built.indexOf('APP_VERSION="2.38"') >= 0 && built.indexOf('v2.38 • شبکه‌ای') >= 0 && built.indexOf('dashLayoutGet') >= 0 && built.indexOf('DASH_WIDGETS') >= 0 && built.indexOf('dashEditDlg') >= 0 && built.indexOf('dashpref:') >= 0 && built.indexOf('homeWidgets') >= 0 && built.indexOf('myTicketsBox') >= 0 && built.indexOf('serverStatusBox') >= 0 && portalHtml.indexOf('id="pUser"') >= 0 && portalHtml.indexOf('id="pPass"') >= 0 && portalHtml.indexOf('/api/portal/negotiate') >= 0 && portalHtml.indexOf('applyLogin') >= 0 && portalHtml.indexOf('id="nid"') < 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="2.38"') >= 0) + ' portal=' + (portalHtml.indexOf('id="pUser"') >= 0));
  check('V238-0b clean build has no pilot names and shows 2.38', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('APP_VERSION="2.38"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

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
  check('V238-1b login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health');
  check('V238-1 /api/health returns appVersion 2.38', health.status === 200 && health.data && health.data.appVersion === '2.38', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V238-2 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  if (!sup.ok) { console.log('RESULT v238 checks=' + checks + ' failures=' + fails); app.quit(); return; }

  // ---- portal test users (AD + Kerberos principals need a Users record) ----
  const adRec = await addUserRecord('U-AD238', '0099887721', 'تستی', 'ای‌دی');
  check('V238-2b AD test user record created (nationalId 0099887721)', adRec.ok === true, JSON.stringify(adRec));
  const krbRec = await addUserRecord('U-KRB238', '2222222222', 'کربرس', 'تستی');
  check('V238-2c Kerberos test user record created (nationalId 2222222222)', krbRec.ok === true, JSON.stringify(krbRec));

  // ---- dashboard: default layout ----
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const CATALOG = ['live', 'attention', 'ticketstats', 'assets', 'units', 'activity', 'mytickets', 'serverstatus'];
  const def = await dashLayout();
  check('V238-3 default dashboard shows all 8 widgets in catalog order', JSON.stringify(def.order) === JSON.stringify(CATALOG) && def.empty === false, JSON.stringify(def));
  const widgets = await evj(`(function(){ var live = !!document.querySelector('#liveBox .live-head'); var attnSlot = !!document.getElementById('attentionBox'); var cards = document.querySelectorAll('#ticketStatsBox .live-card').length; var myT = document.getElementById('myTicketsBox'); var srv = document.getElementById('serverStatusBox'); return JSON.stringify({ live: live, attnSlot: attnSlot, cards: cards, myT: myT ? myT.innerHTML.length : -1, srv: srv ? srv.innerHTML.length : -1 }); })()`);
  check('V238-4 live widget + attention slot + 4 ticket-stat cards render', widgets.live === true && widgets.attnSlot === true && widgets.cards === 4, JSON.stringify(widgets));
  check('V238-5 my-tickets + server-status widgets render content', widgets.myT > 0 && widgets.srv > 0, JSON.stringify(widgets));

  // ---- dashboard: edit dialog — uncheck units, move live down, save ----
  const dlg = await openDashEdit();
  check('V238-6a edit dialog opens with 8 rows', dlg.open === true && dlg.rows === 8, JSON.stringify(dlg));
  await shot('v238-dash-edit.png');
  await ev(`(function(){ var cb = document.querySelector('[data-wcb="units"]'); if (cb) cb.click(); var mv = document.querySelector('[data-mv="down"][data-w="live"]'); if (mv) mv.click(); document.getElementById('dashEditSave').click(); return 'ok'; })()`);
  await sleep(1200);
  const edited = await dashLayout();
  check('V238-6b edit saves: units hidden, live moved down one', edited.order.indexOf('units') < 0 && edited.order[0] === 'attention' && edited.order[1] === 'live' && edited.order.length === 7, JSON.stringify(edited));
  // v2.38-DASHWIDGETS-FIX7: the first v238 run flaked V238-6c — the reload
  // fired on a fixed 1200ms sleep while the record POST was still in flight
  // (cold server: ~1s). Wait for the record to actually sit on the server
  // before reloading, so 6c tests persistence, not save timing.
  await waitFor(async () => {
    const s = await evj(`(async function(){ try { const r = await store._fetch('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 5000); const d = await r.json().catch(function(){ return {}; }); return JSON.stringify({ n: (d.records || []).filter(function(x){ return x.collection === 'dashPrefs' && x.id === 'dashpref:supervisor'; }).length }); } catch(e){ return JSON.stringify({ n: 0 }); } })()`);
    return s.n === 1;
  }, 10000, 'dashPrefs record on server before reload');
  // ---- persistence across reload + re-login ----
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page after reload');
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  // v2.38-DASHWIDGETS-FIX7: poll for the restored layout instead of a fixed
  // sleep — the post-login init (GET /api/state, ~205 records) can outlast it.
  await waitFor(async () => {
    const p = await dashLayout();
    return JSON.stringify(p.order) === JSON.stringify(edited.order);
  }, 10000, 'restored layout after re-login');
  const persisted = await dashLayout();
  check('V238-6c edited layout survives reload + re-login', sup2.ok === true && JSON.stringify(persisted.order) === JSON.stringify(edited.order), JSON.stringify(persisted));

  // ---- dashboard: empty, then reset to default ----
  await openDashEdit();
  await ev(`(function(){ document.querySelectorAll('#dashEditRows [data-wcb]').forEach(function(cb){ if (cb.checked) cb.click(); }); document.getElementById('dashEditSave').click(); return 'ok'; })()`);
  await sleep(1200);
  const empty = await dashLayout();
  check('V238-7a empty dashboard shows the guide message', empty.order.length === 0 && empty.empty === true, JSON.stringify(empty));
  await openDashEdit();
  await ev(`(function(){ document.getElementById('dashEditReset').click(); return 'ok'; })()`);
  await sleep(1200);
  const reset = await dashLayout();
  check('V238-7b reset restores the full catalog layout', JSON.stringify(reset.order) === JSON.stringify(CATALOG) && reset.empty === false, JSON.stringify(reset));

  // ---- dashboard: both themes + shots ----
  await setTheme(true);
  const darkOk = await evj(`(function(){ var theme = document.documentElement.getAttribute('data-theme'); var vis = document.querySelectorAll('#homeWidgets [data-widget]').length; return JSON.stringify({theme: theme, widgets: vis}); })()`);
  check('V238-8 dashboard renders in the dark theme', darkOk.theme === 'dark' && darkOk.widgets === 8, JSON.stringify(darkOk));
  await shot('v238-dash-dark.png');
  await setTheme(false);
  const lightOk = await evj(`(function(){ var theme = document.documentElement.getAttribute('data-theme'); return JSON.stringify({theme: theme}); })()`);
  check('V238-8b dashboard renders in the light theme', lightOk.theme === 'light', JSON.stringify(lightOk));
  await shot('v238-dash-light.png');

  // ---- dashboard: role-sw scope (hides asset/activity/units boxes) ----
  const sw = await loginAs('3033414540', '1234', 'op');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const swDash = await evj(`(function(){ function boxHidden(id){ var el = document.getElementById(id); var box = el ? el.closest('.box') : null; return box ? box.style.display === 'none' : null; } return JSON.stringify({ roleId: admin.roleId || '', statHidden: boxHidden('statRow'), actHidden: boxHidden('activityBox'), unitsHidden: boxHidden('unitsMiniBox'), liveVisible: (function(){ var el = document.getElementById('liveBox'); return !!el && el.style.display !== 'none'; })() }); })()`);
  check('V238-9 role-sw dashboard hides asset/activity/units boxes, keeps the live box', sw.ok === true && swDash.roleId === 'role-sw' && swDash.statHidden === true && swDash.actHidden === true && swDash.unitsHidden === true && swDash.liveVisible === true, JSON.stringify(swDash));

  // ---- portal: legacy body rejected ----
  await paceAuth();
  const legacy = await portalCall('/api/portal/login', { nationalId: '0099887721', internalPhone: '2101' });
  check('V238-10 portal login: legacy nationalId+phone body is 400 legacy_auth_removed', legacy.status === 400 && legacy.body.error === 'legacy_auth_removed', JSON.stringify({ status: legacy.status, body: legacy.body }));
  // ---- portal: AD wrong password ----
  await paceAuth();
  const wrong = await portalCall('/api/portal/login', { username: '0099887721', password: 'WrongPass!' });
  check('V238-11 portal AD login: wrong password is 200 ad_auth_failed, no token', wrong.status === 200 && wrong.body.ok === false && wrong.body.code === 'ad_auth_failed' && !wrong.body.token, JSON.stringify(wrong.body));
  // ---- portal: AD right password ----
  await paceAuth();
  const good = await portalCall('/api/portal/login', { username: '0099887721', password: 'UserPass123!' });
  const pTok = (good.body || {}).token || '';
  check('V238-12 portal AD login: right password returns a token + name + categories', good.status === 200 && good.body.ok === true && pTok.length >= 32 && !!good.body.name && Array.isArray(good.body.categories), JSON.stringify({ status: good.status, ok: good.body.ok, name: good.body.name, cats: (good.body.categories || []).length }));
  // ---- portal: own tickets with the AD token ----
  let pTokOk = false;
  if (pTok) {
    const mine = await evj(`(async function(){ try { const r = await fetch(${J(SRV)} + '/api/portal/tickets', { headers: { 'X-Portal-Token': ${J(pTok)} } }); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ status: r.status, ok: j.ok, n: (j.tickets || []).length }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
    pTokOk = mine.status === 200 && mine.ok === true && typeof mine.n === 'number';
    check('V238-13 portal tickets with the AD token: 200 ok, own list', pTokOk, JSON.stringify(mine));
  } else {
    check('V238-13 portal tickets with the AD token: 200 ok, own list', false, 'no token from V238-12');
  }
  // ---- portal: page serves the new login form ----
  const page = await portalCall('/portal', null);
  check('V238-14 /portal serves the new AD login form (no old nid/phone inputs)', page.status === 200 && page.text.indexOf('id="pUser"') >= 0 && page.text.indexOf('id="pPass"') >= 0 && page.text.indexOf('id="nid"') < 0, 'status=' + page.status + ' len=' + page.text.length);

  // ---- portal: negotiate without a ticket -> 401 + Negotiate ----
  kdestroy();
  await paceAuth(2);
  const noTicket = await portalCall('/api/portal/negotiate', null);
  check('V238-15 portal negotiate without a ticket: 401 + WWW-Authenticate Negotiate', noTicket.status === 401 && String((noTicket.headers || {})['www-authenticate'] || '').indexOf('Negotiate') === 0, 'status=' + noTicket.status + ' www-auth=' + ((noTicket.headers || {})['www-authenticate'] || ''));

  // ---- portal: browser auto-login (SSO) on the portal page ----
  const kin = kinit('2222222222', 'krb-test-215');
  check('V238-16a kinit as 2222222222 works', kin === true, 'kinit=' + kin);
  await paceAuth(2);
  await win.loadURL(SRV + '/portal');
  await sleep(3000);
  const sso = await evj(`(function(){ var app = document.getElementById('appCard'); var who = document.getElementById('whoName'); return JSON.stringify({ appVisible: !!(app && !app.classList.contains('hidden')), who: who ? who.textContent : '' }); })()`);
  check('V238-16b portal page auto-logs in with the Kerberos ticket', sso.appVisible === true && sso.who.indexOf('کربرس') >= 0, JSON.stringify(sso));
  await shot('v238-portal-sso.png');
  // Portal page (light theme, single theme) shot of the manual form:
  // log out in the page, then shoot the login card.
  await ev(`(function(){ var b = document.getElementById('logoutBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(800);
  await shot('v238-portal.png');

  // ---- portal: M6 lockout (LAST — locks the IP for 60s) ----
  // V238-11 spent 1 failure, but the V238-12 success reset the counter,
  // so this is a fresh count: 5 wrong passwords, the 6th gets 429.
  let lockFails = 0;
  for (let i = 0; i < 5; i++) {
    await paceAuth();
    const w = await portalCall('/api/portal/login', { username: '0099887721', password: 'WrongPass!' });
    if (w.status === 200 && w.body.code === 'ad_auth_failed') lockFails++;
  }
  await paceAuth();
  const lockedOut = await portalCall('/api/portal/login', { username: '0099887721', password: 'UserPass123!' });
  check('V238-17 portal M6 lockout: 5 wrong passwords, then even the right one gets 429 locked_out', lockFails === 5 && lockedOut.status === 429 && lockedOut.body.error === 'locked_out', JSON.stringify({ lockFails: lockFails, status: lockedOut.status, body: lockedOut.body }));

  const errs = (win.__errs || []).length;
  console.log('ERRLIST ' + JSON.stringify(win.__errs || []));
  console.log('RESULT v238 checks=' + checks + ' failures=' + fails + ' consoleErrors=' + errs + ' ms=' + (Date.now() - started));
  app.quit();
}

app.on('window-all-closed', () => {});
main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); });
