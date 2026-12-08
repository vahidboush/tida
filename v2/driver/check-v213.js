// v2.13 checks: server-only (no offline mode) + AD roster pick + realistic roster operator.
// - Without a server the app shows "server unavailable" and login is refused
//   (serverdown), never a wrong-password or missing-user message.
// - The page's own address (location.origin) wins over a stale saved address.
// - The supervisor can pick operators/experts from AD (username = SAM, login
//   via AD/SSO, no temp password); password login for them says so exactly.
// - The realistic roster's first operator (1149495006 / 1234, no «تستی» badge)
//   can be disabled/enabled by the supervisor from inside the app.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v213-results.json + v213-console.log + shots v213-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v213');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v213-console.log';
const JSON_OUT = OUT + '/v213-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [], shots: [] };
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
async function shot(name) {
  const img = await win.webContents.capturePage();
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}

// Node-side HTTP helper (main process talks to the test server directly).
function srvCall(path, body, token, raw) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        if (raw) return resolve({ status: res.statusCode, body: buf });
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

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

// One login attempt that does NOT wait for success: returns the dialog
// error text (if any), the level, and whether the force-change dialog opened.
// Retries once after a 65s wait if the answer was a rate-limit/lockout
// message (CC6.8: 10 verify calls per minute per IP — the v212 driver just
// before this one fires 8-10, so the window may still be hot).
async function attemptLogin(user, pw) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    await sleep(1500);
    const r = await evj(`(function(){
      var err = document.getElementById('adminErr');
      var nw = document.getElementById('adminNew');
      return JSON.stringify({ err: err ? err.textContent : '', level: admin.level, forceChange: !!nw });
    })()`);
    if (r.err.indexOf('صبر کنید') < 0 || attempt === 1) return r;
    note('attemptLogin hit the rate limiter; waiting 65s and retrying once');
    await ev(`(function(){ var b=document.getElementById('adminCancel'); if (b) b.click(); else closeAdminDlg(); return 'ok'; })()`);
    await sleep(65000);
  }
  return { err: '', level: 'none', forceChange: false };
}

async function closeLoginDlg() {
  await ev(`(function(){ var b=document.getElementById('adminCancel'); if (b) b.click(); else closeAdminDlg(); return 'ok'; })()`);
  await sleep(400);
}

async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}

async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V213-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V213-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V213-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // Sync the pilot roster to the test server (awaited — see v2.12 fix (a)).
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  // The first realistic operator reaches the client on the NEXT roster sync:
  // the first sync pushed the pilot roster instead of merging (client
  // version 1 > server version 0), so the entry is learned now. In
  // production the client starts empty at version 0 and merges it on the
  // first login; the pilot client just needs one explicit sync.
  // v2.13: one sync is not enough in the shared-server battery — the sync
  // can time out while the server is busy bcrypting a concurrent roster
  // push (serverStatus has a 2.5s timeout), so the merge never runs and a
  // passive wait sees nothing for 15s. Retry the sync until the client
  // learns 1149495006 (or the attempts run out).
  let learned = false;
  for (let i = 0; i < 8 && !learned; i++) {
    await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`);
    const s = await evj(`(function(){ return JSON.stringify({ has: admin.roster.some(function(r){ return r.username === '1149495006'; }) }); })()`);
    learned = s.has === true;
    if (!learned) await sleep(2000);
  }
  check('V213-3b client learns the first realistic op on sync', learned, 'see v213-console.log');
  const roster0 = await srvCall('/api/admin/roster', null, tok);
  const op1 = (roster0.body && roster0.body.roster || []).find(r => r.username === '1149495006');
  check('V213-3 roster synced (14 entries) incl. first realistic op', roster0.status === 200 && Array.isArray(roster0.body.roster) && roster0.body.roster.length === 14 && !!op1 && op1.roleId === 'role-op', 'len=' + ((roster0.body || {}).roster || []).length + ' op1=' + JSON.stringify(op1 || {}));

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V213-4 footer shows v3.73', foot.indexOf('v3.73') >= 0, foot.slice(0, 80));

  // ---- Realistic operator: NO «تستی» badge in the roster settings ----
  await openRosterSettings();
  const badge = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (e) pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null;
    return JSON.stringify({ found: !!e, test: e ? !!e.test : false, rowTxt: row ? row.textContent : '', hasBadge: row ? row.textContent.indexOf('تستی') >= 0 : false });
  })()`);
  check('V213-5 realistic op row shows NO «تستی» badge', badge.found && !badge.test && !badge.hasBadge, JSON.stringify(badge).slice(0, 200));
  // The roster list lives in the "admins" section (the 'security' section
  // shows the supervisor password); switch to it so the row is actually
  // visible, then scroll it into view — the list sits below the fold.
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); var e = admin.roster.find(function(r){ return r.username === '1149495006'; }); if (e) pickRosterEntry(e.id); var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null; if (row) row.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(500);
  await shot('v213-op-row.png');
  await closeSettings();

  // ---- Realistic operator login (1149495006 / 1234, no forced change) ----
  await sleep(8000);
  const opLogin = await loginAs('1149495006', '1234', 'op');
  check('V213-6 op (1149495006) login with 1234 works (no forced change)', opLogin.level === 'op', JSON.stringify(opLogin));

  // ---- Disable the operator: server flag + login refused ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V213-7 supervisor re-login (to disable op 1149495006)', sup2.level === 'sup', JSON.stringify(sup2));
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tok2 = await ev(`(function(){ return admin.token || ''; })()`);
  const disOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok2);
    const e = (r.body && r.body.roster || []).find(x => x.username === '1149495006');
    return e && e.disabled === true;
  }, 15000, 'server roster marks op disabled');
  const roster1 = await srvCall('/api/admin/roster', null, tok2);
  const disSrv = (roster1.body && roster1.body.roster || []).find(r => r.username === '1149495006');
  check('V213-8 disabling op (1149495006) sets disabled:true on the server', disOk && disSrv && disSrv.disabled === true, JSON.stringify(disSrv || {}));
  await closeSettings();
  await sleep(8000);
  const attDis = await attemptLogin('1149495006', '1234');
  check('V213-9 disabled op login: exact \"غیرفعال شده است\" message', attDis.err.indexOf('غیرفعال شده است') >= 0 && attDis.level === 'none', JSON.stringify(attDis));
  await closeLoginDlg();

  // ---- Enable it again: login works ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V213-10 supervisor re-login (to enable op 1149495006)', sup3.level === 'sup', JSON.stringify(sup3));
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tok3 = await ev(`(function(){ return admin.token || ''; })()`);
  const enOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok3);
    const e = (r.body && r.body.roster || []).find(x => x.username === '1149495006');
    return e && e.disabled !== true;
  }, 15000, 'server roster clears op disabled');
  check('V213-11 enabling op (1149495006) clears disabled on the server', enOk, 'see v213-console.log');
  await closeSettings();
  await sleep(8000);
  const opLogin2 = await loginAs('1149495006', '1234', 'op');
  check('V213-12 re-enabled op (1149495006) logs in again', opLogin2.level === 'op', JSON.stringify(opLogin2));

  // ---- Pick an operator from AD (seed user m.mhmdian / مسعود محمدیان) ----
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  check('V213-13 supervisor re-login (AD pick)', sup4.level === 'sup', JSON.stringify(sup4));
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminAddFromAdBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var q = document.getElementById('adPickQ'); if (!q) return 'noinput'; q.value = 'm.mhmdian'; document.getElementById('adPickSearch').click(); return 'ok'; })()`);
  const adFound = await waitFor(async () => {
    const s = await evj(`(function(){ var b = document.getElementById('adPickResults'); return JSON.stringify({ txt: b ? b.textContent : '' }); })()`);
    return s.txt.indexOf('m.mhmdian') >= 0;
  }, 15000, 'AD search returns m.mhmdian');
  check('V213-14 AD search finds the seed user', adFound, 'see shot v213-ad-pick.png');
  await shot('v213-ad-pick.png');
  await ev(`(function(){ var b = document.querySelector('[data-ad-pick="m.mhmdian"]'); if (!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(1500);
  const tok4 = await ev(`(function(){ return admin.token || ''; })()`);
  const adOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok4);
    const e = (r.body && r.body.roster || []).find(x => x.username === 'm.mhmdian');
    return e && e.adLinked === true && e.name === 'مسعود محمدیان';
  }, 15000, 'server roster gains the AD operator');
  const roster2 = await srvCall('/api/admin/roster', null, tok4);
  const adSrv = (roster2.body && roster2.body.roster || []).find(r => r.username === 'm.mhmdian');
  check('V213-15 AD pick adds the operator (username=SAM, adLinked)', adOk && adSrv && adSrv.adLinked === true, JSON.stringify(adSrv || {}));
  const adBadge = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.username === 'm.mhmdian'; });
    if (e) pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null;
    return JSON.stringify({ found: !!e, rowTxt: row ? row.textContent : '', hasBadge: row ? row.textContent.indexOf('AD') >= 0 : false, adLine: row ? row.textContent.indexOf('ورود با رمز AD') >= 0 : false });
  })()`);
  check('V213-16 AD operator row shows the «AD» badge + "ورود با رمز AD"', adBadge.found && adBadge.hasBadge && adBadge.adLine, JSON.stringify(adBadge).slice(0, 200));
  await closeSettings();

  // ---- Password login for the AD operator is refused with the exact message ----
  await sleep(8000);
  const attAd = await attemptLogin('m.mhmdian', 'whatever1234');
  check('V213-17 password login as AD operator: exact "با رمز AD وارد می‌شود" message', attAd.err.indexOf('با رمز AD وارد می‌شود') >= 0 && attAd.level === 'none', JSON.stringify(attAd));
  await closeLoginDlg();

  // ---- SSO login for the AD operator works (seed password UserPass123!) ----
  const sso = await srvCall('/api/admin/verify-ad', { username: 'm.mhmdian', password: 'UserPass123!' });
  check('V213-18 SSO login as the AD operator works (token + role-op)', sso.status === 200 && sso.body && sso.body.ok === true && !!sso.body.token && sso.body.roleId === 'role-op', 'status=' + sso.status + ' ' + JSON.stringify(sso.body || {}).slice(0, 160));

  // ---- Server down: no silent offline, exact message, dialog opens ----
  await ev(`(function(){ store.setServerUrl('http://127.0.0.1:3999'); return store.init(); })()`);
  await sleep(1500);
  const down = await evj(`(function(){ return JSON.stringify({ online: store.online, url: store.serverUrl || '', netTxt: (document.getElementById('netStatus') || {textContent:''}).textContent }); })()`);
  check('V213-19 dead server URL: store stays offline (no local fall-back)', down.online === false, JSON.stringify(down));
  await ev(`(function(){ store.showServerDown(); return 'ok'; })()`);
  await sleep(600);
  const dlg = await evj(`(function(){ var d = document.getElementById('v2ServerDownDlg'); return JSON.stringify({ open: !!(d && d.open), txt: d ? d.textContent : '' }); })()`);
  check('V213-20 server-down dialog opens with the exact title', dlg.open === true && dlg.txt.indexOf('سرور در دسترس نیست') >= 0, JSON.stringify(dlg).slice(0, 200));
  await shot('v213-server-down.png');
  const attDown = await attemptLogin('supervisor', '1234');
  check('V213-21 login with the server down: exact "سرور در دسترس نیست" message (not wrong password)', attDown.err.indexOf('سرور در دسترس نیست') >= 0 && attDown.level === 'none', JSON.stringify(attDown));
  await closeLoginDlg();
  await ev(`(function(){ store.closeServerDown(); store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1200);
  const back = await evj(`(function(){ return JSON.stringify({ online: store.online }); })()`);
  check('V213-22 retry after the server is back: online again', back.online === true, JSON.stringify(back));

  // ---- Origin first: a stale saved address must not strand the app ----
  // Reload the app from the server itself (http://...:3323/ serves app.html)
  // with a DEAD address saved in localStorage: init must connect via
  // location.origin and ignore the stale address.
  await win.loadURL(SRV + '/');
  await sleep(2000);
  await ev(`(function(){ try { localStorage.setItem('kb-server-url-v3', 'http://127.0.0.1:3999'); } catch(e){} return 'ok'; })()`);
  await win.loadURL(SRV + '/');
  await sleep(2500);
  const org = await evj(`(function(){ return JSON.stringify({ online: store.online, url: store.serverUrl || '', origin: location.origin }); })()`);
  check('V213-23 origin-first: stale saved address ignored, connected via origin', org.online === true && org.url === org.origin && org.origin === SRV, JSON.stringify(org));

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level >= 2 && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('did-fail-load', (e, code, desc) => { log('FAIL-LOAD ' + code + ' ' + desc); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); app.quit(); }
});
