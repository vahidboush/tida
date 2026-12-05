// check-v224.js — v2.24 «فقط رفع باگ» (فریز ویژگی):
// - Bug 1: the units gear is supervisor-only — header unitsMgrBtn hidden
//   for non-supervisors + supOnly() guard on both clicks (header +
//   settings unitsMgrBtn2).
// - Bug 5: server refgate — an op whole-state POST that carries
//   reference data different from the server's is SANITIZED
//   server-wins (200, nothing changes — a 403 here broke legitimate
//   saves: the client boots with seed roles against a fresh server's
//   empty roles, and the failed save showed the sticky "server
//   unavailable" dialog); /api/records reference collections and
//   reference singletons (stats, bookOverrides) get 403
//   forbidden-collection.
// - Bug 2: single radius system — every px border-radius is
//   var(--radius) (normal 3px / round 12px / sharp 0); pills (999px)
//   and circles (50%) keep their shape.
// - Bug 3: .myunit select option colors follow var(--ink)/var(--input);
//   the pager select joins the radius system.
// - Bug 4: the unified-report print window uses Samim (unquoted — it
//   lives inside a single-quoted document.write string).
// - bookAct dispatcher: bookIsOperator() guard (defense in depth).
// - Bug 7 (dark-theme yellow surfaces, found in the visual pass): dark
//   overrides for .tl-chip.*, #updateBanner, .live-attn, .rev-card,
//   #conflictBar — verified live here, not by guessing.
// - Dark theme is applied the proven way (localStorage + reload).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v224'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.32 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v224-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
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
  // capturePage() in this headless Electron lags the DOM by one frame —
  // wait for 2 rAF + 600ms so the compositor presents the current frame.
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 600))))`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  // Dark theme, the proven way: localStorage first, then reload — the boot
  // script in <head> applies data-theme at parse time.
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(1200);
  const theme = await ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  check('V224-0 dark theme applied (data-theme=dark)', theme === 'dark', theme);
  if (!SRV) { check('V224-0b SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V224-1 built HTML shows v3.32', built.indexOf('v3.32 • شبکه‌ای') >= 0 && built.indexOf("APP_VERSION=\"3.32\"") >= 0);
  // Bug 2 (static): the radius system — minified CSS keeps var(--radius);
  // the only px border-radius left is the 999px pills.
  const varRadius = (built.match(/var\(--radius\)/g) || []).length;
  const pxRadii = (built.match(/border-radius:[0-9]+px/g) || []).filter(s => s !== 'border-radius:999px');
  check('V224-2 radius system: >=100 var(--radius), no px radii left but 999px pills',
    varRadius >= 100 && pxRadii.length === 0, 'varRadius=' + varRadius + ' pxRadii=' + JSON.stringify(pxRadii));
  check('V224-3 radius scale: sharp 0 / round 16px / normal 16px',
    built.indexOf('html.rad-sharp{--radius:0}') >= 0 && built.indexOf('html.rad-round{--radius:16px}') >= 0 && built.indexOf('--radius:16px') >= 0);
  check('V224-4 snipe-tabs keep their tab shape (var(--radius) 0 0 var(--radius))',
    built.indexOf('border-radius:var(--radius) 0 0 var(--radius)') >= 0);
  // Bug 4 (static): the unified-report print window uses Samim — unquoted,
  // because it lives inside a single-quoted document.write string.
  check('V224-5 print font: unified report uses Samim (unquoted in document.write)',
    built.indexOf("<title>گزارش یکپارچه</title><style>body{font-family:Samim,Tahoma,sans-serif") >= 0);
  // Bug 3 (static): myunit option colors follow the theme variables.
  check('V224-6 myunit select options follow var(--ink)/var(--input)',
    built.indexOf('.myunit select option,.myunit select optgroup{color:var(--ink);background:var(--input)') >= 0);
  // Bug 7 (static): dark overrides for the yellow surfaces.
  check('V224-7 dark overrides present (tl-chip.warn / updateBanner / rev-card / live-attn / conflictBar)',
    built.indexOf('[data-theme=dark] .tl-chip.warn{background:#4a3a10;color:#ffd970}') >= 0 &&
    built.indexOf('[data-theme=dark] #updateBanner{background:#4a3a10') >= 0 &&
    built.indexOf('[data-theme=dark] .rev-card{background:var(--card)') >= 0 &&
    built.indexOf('[data-theme=dark] .live-attn{background:#4a3a10') >= 0 &&
    built.indexOf('[data-theme=dark] #conflictBar{background:#4a3a10!important') >= 0);
  // Bug 1 + book gate (static, minified JS): supOnly() guards the two
  // units clicks; bookAct is wrapped in bookIsOperator().
  check('V224-8 units clicks guarded by supOnly() (minified)',
    built.indexOf('getElementById("unitsMgrBtn").onclick=()=>{supOnly()&&(') >= 0 &&
    built.indexOf('unitsMgrBtn2",()=>{supOnly()&&(') >= 0);
  check('V224-9 bookAct dispatcher guarded by bookIsOperator()',
    built.indexOf('function bookAct(a,ds){if(bookIsOperator()){') >= 0);
  const togPlain = (built.match(/style\.display=admin\.levelRank\(admin\.level\)>=2\?"":"none"/g) || []).length;
  const togLogged = (built.match(/style\.display=logged&&admin\.levelRank\(admin\.level\)>=2\?"":"none"/g) || []).length;
  check('V224-10 units gear visibility follows levelRank>=2 (3 toggles)',
    togPlain >= 2 && togLogged >= 1, 'plain=' + togPlain + ' logged=' + togLogged);

  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V224-11 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V224-12 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  // v2.28: the 14 test accounts come from the server fixture (setup_server) —
  // no rebuild. Open the roster settings and wait for the client pull.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  const rosterPulled = await waitFor(async () => {
    const has = await ev(`(function(){ return admin.roster.some(function(r){ return r.username === '3033414540'; }); })()`);
    return has === true;
  }, 30000, '3033414540 in client roster');
  check('V224-12b test roster pulled from server fixture (3033414540 exists now)', rosterPulled);
  const rosterSw1 = await api('/api/admin/roster', supTok);
  const hasSw1 = ((rosterSw1.body && rosterSw1.body.roster) || []).some(r => (r.username || '') === '3033414540');
  check('V224-12c 3033414540 is on the server roster', hasSw1);
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V224-13 footer + sidebar show v2.40', ver.side.indexOf('v3.32') >= 0 && ver.foot.indexOf('3.32') >= 0, JSON.stringify(ver));

  // ---- Bug 1 live (supervisor): gear visible, dialog opens ----
  const gearSup = await evj(`(function(){ var b=document.getElementById('unitsMgrBtn'); var cs=b?getComputedStyle(b):null; return JSON.stringify({ exists: !!b, display: b ? b.style.display : '', computed: cs ? cs.display : '' }); })()`);
  check('V224-14 supervisor sees the header units gear', gearSup.exists && gearSup.computed !== 'none', JSON.stringify(gearSup));
  await ev(`(function(){ document.getElementById('unitsMgrBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const dlgSup = await evj(`(function(){ var d=document.getElementById('unitsDlg'); return JSON.stringify({ open: d ? !!d.open : false }); })()`);
  check('V224-15 supervisor click opens the units dialog', dlgSup.open === true, JSON.stringify(dlgSup));
  await shot('v224-units-dlg.png');
  await ev(`(function(){ var c=document.getElementById('closeUnitsBtn'); if(c) c.click(); return 'ok'; })()`);
  await sleep(500);

  // ---- Bug 2 live: the radius setting drives real cards ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const gear2Sup = await evj(`(function(){ var b=document.getElementById('unitsMgrBtn2'); var cs=b?getComputedStyle(b):null; return JSON.stringify({ exists: !!b, computed: cs ? cs.display : '' }); })()`);
  check('V224-16 supervisor sees the settings units button', gear2Sup.exists && gear2Sup.computed !== 'none', JSON.stringify(gear2Sup));
  async function cardRadius() {
    return await evj(`(function(){ var c=document.querySelector('.card'); if(!c) return JSON.stringify({found:false}); return JSON.stringify({found:true, r: getComputedStyle(c).borderRadius}); })()`);
  }
  await ev(`(function(){ var a=loadAppearance(); a.radius='sharp'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(400);
  const rSharp = await cardRadius();
  check('V224-17 radius "sharp" -> card 0px', rSharp.found && (rSharp.r === '0px' || rSharp.r === '0px 0px 0px 0px'), JSON.stringify(rSharp));
  await ev(`(function(){ var a=loadAppearance(); a.radius='round'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(400);
  const rRound = await cardRadius();
  check('V224-18 radius "round" -> card 16px', rRound.found && rRound.r.indexOf('16px') === 0, JSON.stringify(rRound));
  await ev(`(function(){ var a=loadAppearance(); a.radius='normal'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(400);
  const rNormal = await cardRadius();
  check('V224-19 radius "normal" -> card 16px', rNormal.found && rNormal.r.indexOf('16px') === 0, JSON.stringify(rNormal));
  await shot('v224-settings-dark.png');

  // ---- Bug 7 live: the dark overrides really apply ----
  const chip = await evj(`(function(){ var d=document.createElement('div'); d.className='tl-chip warn'; d.textContent='تست'; d.style.position='fixed'; d.style.left='-9999px'; document.body.appendChild(d); var cs=getComputedStyle(d); var out={bg: cs.backgroundColor, color: cs.color}; d.remove(); return JSON.stringify(out); })()`);
  check('V224-20 dark .tl-chip.warn is the muted gold (#4a3a10 / #ffd970)', chip.bg === 'rgb(74, 58, 16)' && chip.color === 'rgb(255, 217, 112)', JSON.stringify(chip));
  const banner = await evj(`(function(){ checkAppVersion({appVersion:'9.99'}); var b=document.getElementById('updateBanner'); var cs=b?getComputedStyle(b):null; var out={on: b ? b.classList.contains('on') : false, bg: cs ? cs.backgroundColor : ''}; checkAppVersion({appVersion:'3.32'}); return JSON.stringify(out); })()`);
  check('V224-21 dark #updateBanner is the muted gold when on', banner.on === true && banner.bg === 'rgb(74, 58, 16)', JSON.stringify(banner));
  const bannerOff = await evj(`(function(){ var b=document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);
  check('V224-22 update banner stays off for appVersion 3.32', bannerOff.on === false, JSON.stringify(bannerOff));
  const health = await api('/api/health', '');
  check('V224-23 /api/health returns appVersion 3.32', health.status === 200 && health.body && health.body.appVersion === '3.32', JSON.stringify(health.body));
  // Bug 3 live: the header select is readable in dark theme (not #333).
  const sel = await evj(`(function(){ var s=document.getElementById('myUnitSel'); if(!s) return JSON.stringify({found:false}); var cs=getComputedStyle(s); return JSON.stringify({found:true, color: cs.color, bg: cs.backgroundColor}); })()`);
  check('V224-24 dark header select text is not the old hardcoded #333', sel.found && sel.color !== 'rgb(51, 51, 51)', JSON.stringify(sel));

  // ---- visual pass (dark, 1914x1020) — home as supervisor ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  await shot('v224-servers-dark.png');

  // ---- Bug 1 live (software expert): gear hidden, click cannot open ----
  // 3033414540's client level is 'op' with roleId 'role-sw' (v218 pattern:
  // only role-admin unlocks at 'sup').
  const sw = await loginAs('3033414540', '1234', 'op');
  check('V224-25 software-expert (3033414540) login', sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  const swTok = sw.token || '';
  check('V224-26 3033414540 session token issued', !!swTok);
  await sleep(800);
  const gearSw = await evj(`(function(){ var b=document.getElementById('unitsMgrBtn'); var cs=b?getComputedStyle(b):null; return JSON.stringify({ exists: !!b, computed: cs ? cs.display : '' }); })()`);
  check('V224-27 3033414540 does NOT see the header units gear', gearSw.exists && gearSw.computed === 'none', JSON.stringify(gearSw));
  await ev(`(function(){ var b=document.getElementById('unitsMgrBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const dlgSw = await evj(`(function(){ var d=document.getElementById('unitsDlg'); return JSON.stringify({ open: d ? !!d.open : false }); })()`);
  check('V224-28 3033414540 click cannot open the units dialog (supOnly guard)', dlgSw.open === false, JSON.stringify(dlgSw));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const gear2Sw = await evj(`(function(){ var b=document.getElementById('unitsMgrBtn2'); var cs=b?getComputedStyle(b):null; return JSON.stringify({ exists: !!b, computed: cs ? cs.display : '' }); })()`);
  check('V224-29 3033414540 does NOT see the settings units button', gear2Sw.exists && gear2Sw.computed === 'none', JSON.stringify(gear2Sw));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await shot('v224-sw1-dark.png');
  // v2.24 false-positive regression: the old 403 whole-state gate failed
  // a legitimate 3033414540 save and showed the sticky "server unavailable"
  // dialog (v2ServerDownDlg). The dialog must stay closed in the 3033414540
  // session and the client must still be online.
  const srvDown = await evj(`(function(){ var d=document.getElementById('v2ServerDownDlg'); return JSON.stringify({ open: d ? !!d.open : false, online: (typeof store !== 'undefined' && store) ? !!store.online : null }); })()`);
  check('V224-29b server-down dialog NOT shown for 3033414540 (false-positive regression)', srvDown.open === false && srvDown.online === true, JSON.stringify(srvDown));

  // ---- Bug 5 live (server): op whole-state units change -> 200 (sanitized server-wins) ----
  if (swTok) {
    const st = await api('/api/state', swTok);
    const ver0 = st.body && typeof st.body.version === 'number' ? st.body.version : 0;
    const body = Object.assign({}, st.body || {}, { baseVersion: ver0, token: swTok });
    const units = ((st.body && st.body.stats && st.body.stats.units) || []).slice();
    units.push({ n: 'واحد تزریقی', g: 'گروه ۱' });
    body.stats = Object.assign({}, st.body && st.body.stats, { units: units });
    const rec = await api('/api/state', swTok, body);
    check('V224-30 op whole-state units change -> 200 (sanitized server-wins)', rec.status === 200, 'status=' + rec.status + ' ' + JSON.stringify(rec.body));
    const st2 = await api('/api/state', swTok);
    const units2 = (st2.body && st2.body.stats && st2.body.stats.units) || [];
    check('V224-31 server units unchanged after the sanitized op POST', !JSON.stringify(units2).includes('واحد تزریقی'), JSON.stringify(units2).slice(0, 200));
    const rec2 = await api('/api/records', swTok, { token: swTok, baseVersion: ver0, records: [{ collection: 'ticketCategories', id: 'C-EVIL', data: { id: 'C-EVIL', name: 'دسته تزریقی' }, baseVersion: ver0 }] });
    check('V224-32 op records POST ticketCategories -> 403 forbidden-collection', rec2.status === 403 && rec2.body && rec2.body.error === 'forbidden-collection', 'status=' + rec2.status + ' ' + JSON.stringify(rec2.body));
  } else {
    check('V224-30 op whole-state units change -> 200 (no op token)', false);
    check('V224-31 server units unchanged (no op token)', false);
    check('V224-32 op records POST ticketCategories -> 403 (no op token)', false);
  }

  check('V224-33 zero console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('V224 RESULT passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { if (level >= 2 && !/Content[- ]Security[- ]Policy|Electron Security Warning/.test(message)) { consoleErrors++; log('CONSOLE-ERROR ' + message); } });
  try {
    await win.loadURL(HTML);
    await sleep(1200);
    await run();
  } catch (e) {
    log('V224 ERROR ' + (e && e.stack || e));
    app.quit();
  }
});
process.on('uncaughtException', (e) => { log('V224 UNCAUGHT ' + (e && e.stack || e)); try { app.quit(); } catch (x) {} });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
