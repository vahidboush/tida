// check-v227.js — v2.27 acceptance checks (Q-TICKETS-01, Q-SEARCH-02, Q-SEARCH-03, Q-UI-01, Q-SETTINGS-01; v2.25 regression kept).
// Harness copied from check-v224.js (electron 1914x1020, dark theme, two
// windows with separate partitions). Run via run-v2.sh (SRV=http://127.0.0.1:3323).
// Checks: static built-HTML markers, the new login page, the fast login
// dialog (bug 7), the realistic roster (item 21), the empty-pull version
// advance (bug 6, item 12), the resreq ticket in the chat view + the
// ownerless group (bug 10, item 20), the live two-window retire (bug 8,
// item 18), settings compactness + check-connection placement (items 13/14),
// the 12px default radius (item 19), and the password-change re-auth
// (bug 8 REAUTH).
// Windows: B = supervisor (persist:v225-sup), A = sw expert 3033414540 (persist:v225-sw).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v227'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.93 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v227-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let winB, winA;
function mkWin(partition) {
  return new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) {
    const wait = 61000 - (now - authReqTimes[0]);
    if (wait > 0) await sleep(wait);
  }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
// Login via the classic admin dialog (requireAdmin + #adminUser/#adminPw/#adminOk),
// then wait for admin.level. Returns {ok, level, roleId, accountId, token}.
// v2.25-LOGINAS: requireAdmin is async (it awaits admin.syncWithServer()
// while online before opening the dialog), so the dialog must be awaited
// with a sleep before the fields are filled — a synchronous #adminUser
// check right after requireAdmin() always reads 'nodlg' (V225-22/46).
// Same shape as check-v224.js loginAs, win-parameterised for two windows.
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(win, `(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(win, name) {
  await ev(win, `(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster?token=' + encodeURIComponent(token), '');
  return (r.body && r.body.roster) || [];
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  for (const w of [winB, winA]) {
    await ev(w, `(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  }
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  const theme = await ev(winB, `(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  check('V227-0 dark theme applied (data-theme=dark)', theme === 'dark', theme);
  if (!SRV) { check('V227-0b SRV is set (test server required)', false); return; }

  // ---- static: built HTML ----
  const built = fs.readFileSync(BUILT, 'utf8');
  check('V227-1 built HTML shows v3.93', built.indexOf('v3.93 • شبکه‌ای') >= 0 && built.indexOf('APP_VERSION="3.93"') >= 0);
  check('V227-2 radius default is 16px (no 3px left)', built.indexOf('--radius:16px') >= 0 && built.indexOf('--radius:3px') < 0, '16px=' + (built.split('--radius:16px').length - 1) + ' 3px=' + (built.split('--radius:3px').length - 1));
  check('V227-3 settings rows are one-line flex (.mgr-row)', built.indexOf('.mgr-row{display:flex') >= 0);
  check('V227-4 bug-6 code: poll advances store.version on empty pull', built.indexOf('store.version=d.version') >= 0);
  check('V227-5 login page present (loginView + SSO + AD form + AM.LOCAL)', built.indexOf('id="loginView"') >= 0 && built.indexOf('id="loginSsoBtn"') >= 0 && built.indexOf('id="loginAdForm"') >= 0 && built.indexOf('AM.LOCAL') >= 0);
  check('V227-6 chat view has the no-requester group (bug 10)', built.indexOf('بدون درخواست‌کننده') >= 0);
  check('V227-7 built HTML has no test-op left', built.indexOf('test-op') < 0);
  check('V227-8 built HTML does NOT embed the test roster (1149495006)', built.indexOf('1149495006') < 0);
  // ---- v2.27 fixes (static; live verification is in qa-audit-v227.js, 105/0) ----
  check('V227-8a Q-TICKETS-01: chat filters via ticketFilteredList', built.indexOf('_allowed=new Set(ticketFilteredList()') >= 0);
  check('V227-8b Q-SEARCH-03: server collection mapped to singular go', built.indexOf('_v2goMap=') >= 0 && built.indexOf('users:"user"') >= 0);
  check('V227-8c Q-SEARCH-02: Enter handler hides the results box', built.indexOf('_gsBox=document.getElementById("globalSearchResults")') >= 0);
  check('V227-8f Q-SEARCH-02: global-search Enter drills to openDelivDetail (v2.69-SEARCH-ENTER)', built.indexOf('openDelivDetail(hit.id)') >= 0);
  // V227-8g (v2.72-SETUP-LOOPBACK): the admin-setup loopback guard must be
  // present in main.go — loopback-only, one-time -setup-token via the
  // X-Setup-Token header, 403 before any credential check. (A live remote
  // check is impossible in this sandbox: see the V14d note in check-v2.js;
  // the remote cases run live in the Go handler tests.)
  const mainGo = fs.readFileSync(__dirname + '/../work/main.go', 'utf8');
  check('V227-8g admin setup is loopback-or-token gated (v2.72-SETUP-LOOPBACK)', mainGo.indexOf('func (s *server) setupAllowed') >= 0 && mainGo.indexOf('ip.IsLoopback()') >= 0 && mainGo.indexOf('X-Setup-Token') >= 0 && mainGo.indexOf('admin setup is only allowed from this machine') >= 0 && mainGo.indexOf('if !s.setupAllowed(r)') >= 0 && mainGo.indexOf('"setup-token"') >= 0);
  // V227-8h (v2.73-HASH-ONLY): hash-only password submissions are rejected
  // in checkNewPasswordLength (external-audit severe fix #2); the one
  // exception is an AD-linked roster entry, whose hash is a random
  // unusable value (login via AD/SSO only). A live check is not added:
  // the admin-setup endpoint is single-use (already set during seeding),
  // so a live hash-only call would hit the 403 "already set" path, not
  // the 400; the rejection runs live in the Go handler tests.
  const securityGo = fs.readFileSync(__dirname + '/../work/security.go', 'utf8');
  check('V227-8h hash-only password submissions are rejected (v2.73-HASH-ONLY)', securityGo.indexOf('password length attestation required') >= 0 && securityGo.indexOf('if password == "" && pwLen == nil') >= 0 && mainGo.indexOf('if !req.Entry.AdLinked') >= 0);
  check('V227-8d Q-UI-01: user tab reads «تجهیزات تحویل‌شده»', built.indexOf('تجهیزات تحویل‌شده') >= 0);
  check('V227-8e Q-SETTINGS-01: showSettingsSection renders ai/agents/appearance/delivery/debug', built.indexOf('key==="ai")renderAISettings()') >= 0 && built.indexOf('key==="agents")renderAgentSettings()') >= 0 && built.indexOf('key==="appearance")renderAppearanceSettings()') >= 0 && built.indexOf('key==="delivery")renderDeliverySettings()') >= 0 && built.indexOf('key==="debug")renderDebugSection()') >= 0); /* v2.55-AUDIT: the check used to expect a ternary (key==="ai"?renderAISettings()) but showSettingsSection has always been an if/else chain (v2.27-SETTINGS-RENDER, template line ~26027) and esbuild minifies it to key==="ai")renderAISettings(); the behaviour is unchanged — now assert all five branches in their real minified form */

  // ---- health ----
  const health = await api('/api/health', '');
  check('V227-9 /api/health returns appVersion 3.93', health.status === 200 && health.body && health.body.appVersion === '3.93', JSON.stringify(health.body));

  // ---- item 16: login page (winB, fresh, no session) ----
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const lp = await evj(winB, `(function(){ var v=document.getElementById('loginView'); var cs=v?getComputedStyle(v):null; return JSON.stringify({ locked: document.body.classList.contains('v2-locked'), viewDisplay: cs ? cs.display : '', sso: !!document.getElementById('loginSsoBtn'), sup: !!document.getElementById('loginSupBtn'), ver: (document.getElementById('loginVer')||{}).textContent || '' }); })()`);
  check('V227-10 login page is shown while locked', lp.locked === true && lp.viewDisplay === 'flex', JSON.stringify(lp));
  check('V227-11 login page has SSO + supervisor entry', lp.sso === true && lp.sup === true, JSON.stringify(lp));
  check('V227-12 login page footer shows v3.93', lp.ver.indexOf('3.93') >= 0, lp.ver);
  await ev(winB, `(function(){ document.getElementById('loginAdToggle').click(); return 'ok'; })()`);
  await sleep(400);
  const ad = await evj(winB, `(function(){ var f=document.getElementById('loginAdForm'); return JSON.stringify({ formVisible: f ? f.style.display !== 'none' : false, domain: (document.getElementById('loginAdDomain')||{}).value || '', remember: !!(document.getElementById('loginRemember')||{}).checked }); })()`);
  check('V227-13 AD form opens with domain AM.LOCAL + remember checked', ad.formVisible === true && ad.domain === 'AM.LOCAL' && ad.remember === true, JSON.stringify(ad));
  await shot(winB, 'v227-login-page.png');

  // ---- item 17: supervisor login via the page + dialog-close timing ----
  await ev(winB, `(function(){ document.getElementById('loginSupBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const dlgOpen = await ev(winB, `(function(){ var d=document.getElementById('adminDlg'); return d ? !!d.open : false; })()`);
  check('V227-14 supervisor button opens the login dialog', dlgOpen === true);
  const t0 = Date.now();
  await ev(winB, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  let closeMs = -1;
  for (let i = 0; i < 100; i++) {
    const open = await ev(winB, `(function(){ var d=document.getElementById('adminDlg'); return d ? !!d.open : false; })()`);
    if (!open) { closeMs = Date.now() - t0; break; }
    await sleep(100);
  }
  check('V227-15 login dialog closes fast after unlock (bug 7, <2000ms)', closeMs >= 0 && closeMs < 2000, 'closeMs=' + closeMs);
  let supSt = { level: '' };
  const sup = await waitFor(async () => {
    supSt = await evj(winB, `(function(){ return JSON.stringify({level: admin.level}); })()`);
    return supSt.level === 'sup';
  }, 20000, 'supervisor level after page login');
  check('V227-16 supervisor logged in via the login page', sup === true, 'level=' + supSt.level);
  const supTok = await ev(winB, `(function(){ return admin.token || ''; })()`);
  check('V227-17 supervisor session token issued', !!supTok);

  // ---- item 21 (v2.28): no pilot rebuild — the 14 test accounts come from the
  // server fixture; winB pulls them on login. Wait for the pull, then verify. ----
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const rosterPulled = await waitFor(async () => {
    const n = await ev(winB, `(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'winB client roster pulled (14)');
  check('V227-18 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);
  const roster = await serverRoster(supTok);
  const usernames = roster.map(r => r.username || '');
  check('V227-19 server roster is the 14 realistic people', roster.length === 14, 'n=' + roster.length + ' users=' + usernames.join(','));
  check('V227-20 all roster usernames are 10-digit national IDs', usernames.length === 14 && usernames.every(u => /^[0-9]{10}$/.test(u)), usernames.join(','));
  check('V227-21 no test-op in the server roster', !usernames.some(u => u === 'test-op') && !roster.some(r => r.test === true), 'n=' + roster.length);
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);

  // ---- sw window: login as the realistic sw expert ----
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw = await loginAs(winA, '3033414540', '1234', 'op');
  check('V227-22 sw expert (3033414540) login', sw.ok === true && sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  const swTok = sw.token || '';
  const swVer0 = await evj(winA, `(function(){ return JSON.stringify({v: store.version}); })()`);
  log('sw version at login: ' + swVer0.v);

  // ---- item 12 (bug 6): sup changes a record the sw never receives ----
  // bookOverrides is a singleton omitted for role-sw (records.go:429); the
  // sup edits it via /api/records, the server version bumps, but the sw
  // pull carries zero records. The poll must still advance store.version.
  const recs0 = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), supTok);
  const srvVer0 = (recs0.body && recs0.body.version) || 0;
  const bo = ((recs0.body && recs0.body.records) || []).find(r => r.collection === 'singletons' && r.id === 'bookOverrides');
  const boData = (bo && bo.data) ? (typeof bo.data === 'string' ? JSON.parse(bo.data) : bo.data) : {};
  const boVer = (bo && bo.version) || 0;
  const newBo = Object.assign({}, boData, { _v225probe: 1 });
  const postBo = await api('/api/records', supTok, { token: supTok, records: [{ collection: 'singletons', id: 'bookOverrides', data: newBo, baseVersion: boVer }] });
  check('V227-23 sup bookOverrides edit lands (200)', postBo.status === 200, 'status=' + postBo.status + ' ' + JSON.stringify(postBo.body).slice(0, 200));
  const recs1 = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), supTok);
  const srvVer1 = (recs1.body && recs1.body.version) || 0;
  check('V227-24 server version advanced after the filtered edit', srvVer1 > srvVer0, 'v0=' + srvVer0 + ' v1=' + srvVer1);
  await sleep(8000);
  const swVer1 = await evj(winA, `(function(){ return JSON.stringify({v: store.version}); })()`);
  check('V227-25 sw store.version advances on an empty pull (bug 6)', swVer1.v >= srvVer1, 'sw=' + swVer1.v + ' srv=' + srvVer1 + ' (was ' + swVer0.v + ')');
  const bar0 = await evj(winA, `(function(){ var bar=document.getElementById('conflictBar'); return JSON.stringify({visible: !!(bar && bar.style.display !== 'none')}); })()`);
  check('V227-26 no conflict bar on the sw session after the filtered edit', bar0.visible === false, JSON.stringify(bar0));

  // ---- items 20 + 12b: sw files a resource request, it lands in chat view ----
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  const ws = await evj(winA, `(function(){ var s=(servers||[]).find(function(x){return !x.retired;}); return JSON.stringify(s ? {id:s.id, name:s.name} : null); })()`);
  check('V227-27 sw has a live server to file against', !!ws && !!ws.id, JSON.stringify(ws));
  const wsId = ws && ws.id ? ws.id : null;
  if (wsId) {
    await ev(winA, `(function(){ openServerForm(${J(wsId)}); return 'ok'; })()`);
    await sleep(900);
    const rrBox = await evj(winA, `(function(){ return JSON.stringify({ hasBox: !!document.getElementById('sResReqBox'), hasAdd: !!document.getElementById('sResReqAdd') }); })()`);
    check('V227-28 sw sees the resource-request box', rrBox.hasBox === true && rrBox.hasAdd === true, JSON.stringify(rrBox));
    await ev(winA, `(function(){ document.getElementById('toast').textContent = ''; document.getElementById('sResReqContractor').value = 'پیمانکار v225'; document.getElementById('sResReqDetails').value = '۳۲ گیگ رم (تست v225)'; document.getElementById('sResReqAdd').click(); return 'ok'; })()`);
    const rrToast = await waitFor(async () => {
      const tx = await ev(winA, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
      return tx.indexOf('درخواست ثبت شد') >= 0;
    }, 15000, 'resreq toast');
    check('V227-29 resreq filed after the filtered edit (save works, no 409)', rrToast);
    // The resreq ticket must show in the CHAT view (sup window, default mode).
    await ev(winB, `(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(1200);
    const chatSeen = await waitFor(async () => {
      const t = await evj(winB, `(function(){ var w=document.getElementById('ticketChatWrap'); var l=document.getElementById('ticketChatList'); return JSON.stringify({ wrapVisible: w ? w.style.display !== 'none' : false, txt: l ? l.textContent : '' }); })()`);
      return t.wrapVisible === true && t.txt.indexOf('درخواست افزایش منابع') >= 0;
    }, 20000, 'resreq ticket in chat view');
    check('V227-30 resreq ticket is visible in the chat view (bug 10)', chatSeen);
    // An ownerless ticket groups under «بدون درخواست‌کننده» (bug 10 core).
    const nowIso = new Date().toISOString();
    const ghostPost = await api('/api/records', supTok, { token: supTok, records: [{ collection: 'tickets', id: 'T-V225-NONE', data: { id: 'T-V225-NONE', code: 'T-V225-NONE', title: 'تیکت بی‌صاحب v225', desc: 'تیکت آزمایشی v225 برای گروه «بدون درخواست‌کننده»', origin: 'manual', requesterId: 'ghost-v225', assigneeId: '', categoryId: 'tc-network', priority: 'medium', status: 'open', createdAt: nowIso, updatedAt: nowIso, messages: [], history: [] }, baseVersion: 0 }] });
    check('V227-31 ownerless ticket lands on the server (200)', ghostPost.status === 200, 'status=' + ghostPost.status + ' ' + JSON.stringify(ghostPost.body).slice(0, 150));
    const noneSeen = await waitFor(async () => {
      const t = await ev(winB, `(function(){ var l=document.getElementById('ticketChatList'); return l ? l.textContent : ''; })()`);
      return t.indexOf('بدون درخواست‌کننده') >= 0 && t.indexOf('تیکت بی‌صاحب v225') >= 0;
    }, 20000, 'ownerless group in chat view');
    check('V227-32 ownerless ticket groups under «بدون درخواست‌کننده» (bug 10)', noneSeen);
    // Open the ownerless thread (row click) and the filer's thread.
    const noneRow = await ev(winB, `(function(){ var r=document.querySelector('[data-person="__none__"]'); if(!r) return 'norow'; r.click(); return 'ok'; })()`);
    await sleep(900);
    const noneThread = await ev(winB, `(function(){ var b=document.getElementById('personTimelineBody'); return b ? b.textContent : ''; })()`);
    check('V227-33 ownerless thread shows the ticket', noneRow === 'ok' && noneThread.indexOf('تیکت بی‌صاحب v225') >= 0, 'row=' + noneRow + ' thread=' + noneThread.slice(0, 200));
    await ev(winB, `(function(){ openPersonTimeline('3033414540'); return 'ok'; })()`);
    await sleep(900);
    const filerThread = await ev(winB, `(function(){ var b=document.getElementById('personTimelineBody'); return b ? b.textContent : ''; })()`);
    check('V227-34 resreq ticket groups under its filer (آرش نظری)', filerThread.indexOf('درخواست افزایش منابع') >= 0, filerThread.slice(0, 200));
  } else {
    check('V227-28 sw sees the resource-request box', false, 'no live server');
    check('V227-29 resreq filed after the filtered edit (save works, no 409)', false, 'no live server');
    check('V227-30 resreq ticket is visible in the chat view (bug 10)', false, 'no live server');
    check('V227-31 ownerless ticket lands on the server (200)', false, 'no live server');
    check('V227-32 ownerless ticket groups under «بدون درخواست‌کننده» (bug 10)', false, 'no live server');
    check('V227-33 ownerless thread shows the ticket', false, 'no live server');
    check('V227-34 resreq ticket groups under its filer (آرش نظری)', false, 'no live server');
  }

  // ---- item 18 (bug 8): sw retires a server; sup must see it, no revert ----
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  const target = await evj(winA, `(function(){ var s=(servers||[]).find(function(x){return !x.retired && x.id !== ${J(wsId || '')};}); return JSON.stringify(s ? {id:s.id, name:s.name} : null); })()`);
  check('V227-35 sw has a live server to retire', !!target && !!target.id, JSON.stringify(target));
  if (target && target.id) {
    const t0 = Date.now();
    await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${target.id}"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
    await sleep(1500);
    const aAfter = await evj(winA, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
    check('V227-36 sw retire lands locally', aAfter.retired === true, JSON.stringify(aAfter));
    let seenMs = -1;
    for (let i = 0; i < 75; i++) {
      const b = await evj(winB, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
      if (b.retired) { seenMs = Date.now() - t0; break; }
      await sleep(400);
    }
    check('V227-37 sup sees the retire within 30s (bug 8)', seenMs >= 0, 'seenMs=' + seenMs);
    // No revert: two more polls, the server must stay retired (sup + server).
    await sleep(12000);
    const bFinal = await evj(winB, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
    const recsR = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), supTok);
    const srvRec = ((recsR.body && recsR.body.records) || []).find(r => r.collection === 'servers' && r.id === target.id);
    let srvRetired = null;
    if (srvRec) { try { const d = typeof srvRec.data === 'string' ? JSON.parse(srvRec.data) : srvRec.data; srvRetired = !!d.retired; } catch (e) {} }
    check('V227-38 no silent revert: still retired on server + sup after 2 polls (M1)', bFinal.retired === true && srvRetired === true, 'sup=' + JSON.stringify(bFinal) + ' srv=' + srvRetired);
  } else {
    check('V227-36 sw retire lands locally', false, 'no live server to retire');
    check('V227-37 sup sees the retire within 30s (bug 8)', false, 'no live server to retire');
    check('V227-38 no silent revert: still retired on server + sup after 2 polls (M1)', false, 'no live server to retire');
  }

  // ---- items 13/14/19 (live, sup window) ----
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const sec = await evj(winB, `(function(){ var b=document.getElementById('checkConnBtn'); var secEl=b ? b.closest('[data-setsec="server"]') : null; var s=document.querySelector('#view-settings .admin-sec, #view-settings .ss-sec'); if(!s){ var vs=document.getElementById('view-settings'); if(vs){ s=document.createElement('div'); s.className='admin-sec'; vs.appendChild(s); } } var cs=s?getComputedStyle(s):null; var d=document.createElement('div'); d.className='mgr-row'; document.body.appendChild(d); var rc=getComputedStyle(d); var out={ inServerSec: !!secEl, secPad: cs ? cs.padding : '', secPadTop: cs ? cs.paddingTop : '', rowDisplay: rc.display }; d.remove(); return JSON.stringify(out); })()`);
  check('V227-39 «بررسی اتصال» sits in the server section (item 13)', sec.inServerSec === true, JSON.stringify(sec));
  check('V227-40 settings sections are compact (8px/10px padding)', sec.secPadTop === '8px' && sec.secPad === '8px 10px', JSON.stringify(sec));
  check('V227-41 manager rows are one-line flex (item 14)', sec.rowDisplay === 'flex', JSON.stringify(sec));
  await ev(winB, `(function(){ var a=loadAppearance(); a.radius='normal'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(400);
  const rNormal = await evj(winB, `(function(){ var c=document.querySelector('.card'); if(!c) return JSON.stringify({found:false}); return JSON.stringify({found:true, r: getComputedStyle(c).borderRadius, helper: (typeof cardRadius==='function' ? cardRadius('normal') : '?')}); })()`);
  check('V227-42 radius "normal" -> card 16px (item 19)', rNormal.found && rNormal.r.indexOf('16px') === 0, JSON.stringify(rNormal));
  await shot(winB, 'v225-settings-dark.png');

  // ---- item 18 (REAUTH): sup changes own password; session must survive ----
  await ev(winB, `(function(){ document.getElementById('supPwBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const chgOpen = await ev(winB, `(function(){ var d=document.getElementById('adminDlg'); return d ? !!d.open : false; })()`);
  check('V227-43 password-change dialog opens', chgOpen === true);
  await ev(winB, `(function(){ document.getElementById('toast').textContent=''; document.getElementById('adminCurrent').value='1234'; document.getElementById('adminNew').value='NewSupPass123'; document.getElementById('adminNew2').value='NewSupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const chgToast = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('رمز سرپرست عوض شد') >= 0;
  }, 15000, 'password changed toast');
  check('V227-44 supervisor password changed (toast)', chgToast);
  // Two polls: the sup session must NOT fall back to the login page.
  await sleep(12000);
  const reauth = await evj(winB, `(function(){ return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked'), version: store.version }); })()`);
  check('V227-45 session survives the password change (re-auth, still sup)', reauth.level === 'sup' && reauth.locked === false, JSON.stringify(reauth));
  // And the new password actually works for a fresh login.
  await ev(winB, `(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs(winB, 'supervisor', 'NewSupPass123', 'sup');
  check('V227-46 fresh login with the new supervisor password works', sup2.ok === true && sup2.level === 'sup', JSON.stringify(sup2));

  check('V227-47 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('RESULT v227 passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (failedNames.length ? ' FAILED: ' + failedNames.join(', ') : ''));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  winB = mkWin('persist:v225-sup');
  winA = mkWin('persist:v225-sw');
  const onConsole = (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  };
  winB.webContents.on('console-message', onConsole);
  winA.webContents.on('console-message', onConsole);
  try {
    await winB.loadURL(HTML);
    await sleep(1200);
    await winA.loadURL(HTML);
    await sleep(1200);
    await run();
  } catch (e) {
    log('V225 ERROR ' + (e && e.stack ? e.stack : e));
  }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V225 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
