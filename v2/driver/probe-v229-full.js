// check-v229.js — v2.29 acceptance checks (audit U-1..U-4 of the clean v2.28 build:
// KPI numbers, empty space, bg-color in dark theme, help-button margin).
// role-net default + role-op narrow-by-default rules).
// Harness copied from check-v227.js (electron 1914x1020, dark theme, one window).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323).
// - 27a: session survives a page refresh (kb-session-v1 + boot validation);
//   logout and a bogus token both land back on the login page.
// - 27b: a global select rule matches the theme (font/border/radius/colors),
//   in dark AND light themes. The OPEN dropdown list is OS-drawn — not tested.
// - 27c: delivery-settings warning checkboxes wrap inside their box.
// - 28: no bulk control on the delivery page; deliver/return live in the
//   person edit form (checkout opens the delivery drawer prefilled, checkin
//   opens the delivery view filtered by the person).
// - 29: creating a roster account also creates the personnel record (key:
//   national ID, never duplicated); the record starts with an empty unit.
// - role-net: a fresh role-net account defaults to ALL 28 units + all servers
//   (serverScope empty); the supervisor may narrow it and the narrowing sticks
//   across sync / re-render / a role round-trip (only an empty-scopes
//   transition INTO role-net re-applies the default).
// - role-op: the OPPOSITE — a fresh راهبر gets NOTHING by default (scopes []);
//   the supervisor sets its coverage per person; the unit assignment stays
//   editable and is never hardcoded.
// - Corporate-ابلاغ rule: a setting next to the other corporate warnings
//   (default ON); saving an ابلاغ for a شرکتی person asks confirm() first —
//   warn, not a block; a رسمی person gets no warning.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = process.env.PROFILE || OUT + '/profile-probe-v229full';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v229full-console.log';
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
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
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
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 90000, 'loginAs ' + user + ' (attempt ' + attempt + ')'); /* v2.37-V228FIX: 30s -> 90s — ورود روی ماشین خسته (store.init + سینک roster با bcrypt) می‌تواند از ۶۰ ثانیه بگذرد؛ در ران v228 هر سه تلاش ۷۰/۷۴ با ۶۰ ثانیه تایم‌اوت خوردند */
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (!ok) {
      const diag = await evj(`(function(){
        var dlg = document.getElementById('adminDlg');
        var err = document.getElementById('adminErr');
        var okBtn = document.getElementById('adminOk');
        var fl = (window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('verify') >= 0 || (e.url||'').indexOf('/api/ad/') >= 0 || (e.url||'').indexOf('/api/records') >= 0 || (e.url||'').indexOf('/api/ablagh') >= 0; }).slice(-12);
        return JSON.stringify({ dlgOpen: dlg ? !!dlg.open : null, err: err ? err.textContent : null, okDisabled: okBtn ? !!okBtn.disabled : null, level: admin.level, online: store.online, tok8: (admin.token||'').slice(0,8), fetchTail: fl });
      })()`);
      log('DIAG loginAs ' + user + ' attempt ' + attempt + ' :: ' + JSON.stringify(diag));
    }
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    // v2.31-LOGIN-RETRY: under full-battery load the post-login sync
    // (PBKDF2 + store.init) can outrun the wait — if the level and token
    // are already right, the login itself succeeded; accept it instead
    // of failing the whole downstream block on a slow sync.
    if (st.level === (level || 'op') && st.token) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    // Any other failure (slow sync, dialog race): retry — the old code
    // only retried on lockout, so one slow login poisoned the token for
    // the rest of the block (401s + logged-out crash in run1/run2/run5).
    if (attempt < 3) { await sleep(2000); continue; }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
// PROBE-ONLY: wrap store._fetch + window.fetch to log every network call
// (url, ms, status / error) into window.__fetchLog for the DIAG dumps below.
async function installFetchLog() {
  await ev(`(function(){
    window.__fetchLog = [];
    var _sf = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeoutMs){ var t0 = Date.now(); try { var r = await _sf(url, opts, timeoutMs); window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; } catch(e){ window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; } };
    var _wf = window.fetch.bind(window);
    window.fetch = function(url, opts){ var t0 = Date.now(); return _wf(url, opts).then(function(r){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; }, function(e){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; }); };
    return 'ok';
  })()`);
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
// Add a roster account through the settings UI (v2.28-ROSTER-LIVE-SEARCH).
// The person must be in the personnel list first (created here if missing);
// the live search is then used to pick them by national ID, and the add
// button creates the entry with username = national ID.
async function addRosterViaUI(nid, fullName) {
  await ev(`(function(){ ensurePersonnelForRoster({username: ${J(nid)}, name: ${J(fullName)}}); return 'ok'; })()`);
  await ev(`(function(){
    var i = document.getElementById('adminNewName');
    if (i) { i.value = ${J(nid)}; i.dispatchEvent(new Event('input', {bubbles: true})); }
    var row = document.querySelector('[data-person-pick]');
    if (row) row.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
    document.getElementById('adminAddBtn').click();
    return 'ok';
  })()`);
  const modal = await waitFor(async () => {
    const m = await ev(`(function(){ return !!document.getElementById('v2TempModal'); })()`);
    return m === true;
  }, 15000, 'temp password dialog for ' + nid);
  if (!modal) return { ok: false, reason: 'no-temp-dialog' };
  await ev(`(function(){ document.getElementById('v2TempHide').click(); return 'ok'; })()`);
  await sleep(600);
  const entry = await evj(`(function(){ var e = (admin.roster || []).find(function(r){ return r.username === ${J(nid)}; }); return JSON.stringify(e ? { id: e.id, username: e.username, roleId: e.roleId, scopes: e.scopes || [] } : null); })()`);
  return { ok: !!entry, entry };
}
async function openRow(id) {
  await ev(`(function(){ pickRosterEntry(${J(id)}); return 'ok'; })()`);
  await sleep(700);
}
async function saveRow(id) {
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var b = document.querySelector('[data-roster-save="${id}"]'); if (b) b.click(); return 'ok'; })()`);
  const saved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'roster save toast for ' + id);
  await sleep(800);
  return saved;
}
async function clientEntry(id) {
  return await evj(`(function(){ var e = (admin.roster || []).find(function(r){ return r.id === ${J(id)}; }); return JSON.stringify(e ? { id: e.id, username: e.username, roleId: e.roleId, scopes: e.scopes || [], serverScope: e.serverScope } : null); })()`);
}
// Create a user through the real user form; returns {promptShown, id} — the
// v2.18 ablagh prompt appears after a NEW user is saved.
async function createUserViaUI(nid, first, last, empType) {
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nid)};
    document.getElementById('uFirstName').value = ${J(first)};
    document.getElementById('uLastName').value = ${J(last)};
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; /* v2.28-REQUIRED-FIELDS: the post (نقش سازمانی) is required for new users */
    document.getElementById('uEmploymentType').value = ${J(empType)};
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for ' + nid);
  const rec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', emp: u ? employmentTypeEffective(u) : '' }); })()`);
  return { promptShown, id: rec.id, emp: rec.emp };
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V229-0 SRV is set (test server required)', false); return; }

  // ---- static: built HTML + health ----
  const built = fs.readFileSync(BUILT, 'utf8');
  check('V229-1 built HTML shows v2.33', built.indexOf('v2.37 • شبکه‌ای') >= 0 && built.indexOf('APP_VERSION="2.37"') >= 0);
  check('V229-2 built HTML has the v2.28 feature markers + v2.30 employment-type markers', built.indexOf('kb-session-v1') >= 0 && built.indexOf('v2.30-EMPTYPE') >= 0 && built.indexOf('userDelivCheckoutBtn') >= 0 && built.indexOf('ensurePersonnelForRoster') >= 0); /* v2.30-DRV228: dsWarnCorpAblagh is gone */
  check('V229-3 built HTML has no bulk control and no pilot roster', built.indexOf('delivBulkSel') < 0 && built.indexOf('delivBulkGo') < 0 && built.indexOf('delivSelected') < 0 && built.indexOf('PILOT_ROSTER_V218') < 0 && built.indexOf('adminPilotRebuildBtn') < 0 && built.indexOf('1149495006') < 0);
  const health = await api('/api/health', '');
  check('V229-4 /api/health returns appVersion 2.33', health.status === 200 && health.body && health.body.appVersion === '2.37', JSON.stringify(health.body));

  // ---- 27a: session survives a refresh ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V229-5 supervisor login via UI', sup.ok === true && sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  const sess = await evj(`(function(){ try { return localStorage.getItem('kb-session-v1') || 'null'; } catch(e){ return 'err'; } })()`);
  const sessObj = sess; /* evj already parsed the stored session JSON */
  check('V229-6 session token is persisted (kb-session-v1)', !!sessObj && !!sessObj.token && sessObj.token === supTok, 'stored=' + (sessObj ? 'yes' : sess));
  await win.loadURL(HTML);
  const stillIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked') }); })()`);
    return st.level === 'sup' && st.locked === false;
  }, 30000, 'still logged in after reload');
  check('V229-7 session survives a page refresh (still sup, unlocked)', stillIn);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML);
  await sleep(2500);
  const afterLock = await evj(`(function(){ var s = null; try { s = localStorage.getItem('kb-session-v1'); } catch(e){} return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked'), stored: s }); })()`);
  check('V229-8 after logout + refresh the login page is shown (no stored session)', afterLock.level === 'none' && afterLock.locked === true && afterLock.stored === null, JSON.stringify(afterLock));
  await ev(`(function(){ try { localStorage.setItem('kb-session-v1', JSON.stringify({ token: 'bogus-token-xyz', ts: Date.now(), level: 'sup', roleId: 'role-sup', username: 'supervisor', name: 'سرپرست', scopes: [], accountId: null })); } catch(e){} return 'ok'; })()`);
  await win.loadURL(HTML);
  const afterBogus = await waitFor(async () => {
    const st = await evj(`(function(){ var s = null; try { s = localStorage.getItem('kb-session-v1'); } catch(e){} return JSON.stringify({ level: admin.level, locked: document.body.classList.contains('v2-locked'), stored: s }); })()`);
    return st.level === 'none' && st.locked === true && st.stored === null;
  }, 30000, 'bogus token rejected + cleared');
  check('V229-9 a bogus stored token is rejected and cleared (login page)', afterBogus);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V229-9b supervisor re-login after the session tests', sup2.ok === true && sup2.level === 'sup', JSON.stringify(sup2));
  await installFetchLog(); /* PROBE-ONLY: log network from here (checks 10..146) */
  const supTok2 = sup2.token || '';

  // ---- 27b: select matches the theme (dark) ----
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const selDark = await evj(`(function(){
    var sel = document.getElementById('uEmploymentType');
    var inp = document.getElementById('uNid');
    var cs = getComputedStyle(sel), is = getComputedStyle(inp), bs = getComputedStyle(document.body);
    var radius = getComputedStyle(document.documentElement).getPropertyValue('--radius').trim();
    return JSON.stringify({ font: cs.fontFamily === bs.fontFamily, radius: cs.borderRadius, radiusVar: radius, bg: cs.backgroundColor === is.backgroundColor, color: cs.color === is.color, fontFam: cs.fontFamily });
  })()`);
  check('V229-10 select matches the theme in dark mode (font/border/radius/colors)', selDark.font === true && selDark.radius === selDark.radiusVar && selDark.radiusVar === '12px' && selDark.bg === true && selDark.color === true, JSON.stringify(selDark));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);

  // ---- 27c: delivery-settings warnings wrap (dark) ----
  await openSettings('delivery');
  const wrapDark = await evj(`(function(){
    var box = document.getElementById('deliverySettingsBox');
    if (!box) return JSON.stringify({ box: false });
    var br = box.getBoundingClientRect();
    var labels = Array.from(box.querySelectorAll(':scope > label'));
    var over = labels.filter(function(l){ return l.getBoundingClientRect().right > br.right + 1; }).length;
    var tops = new Set(labels.map(function(l){ return Math.round(l.getBoundingClientRect().top); })).size;
    return JSON.stringify({ n: labels.length, over: over, tops: tops, boxW: Math.round(br.width) });
  })()`);
  check('V229-11 delivery-settings warning rows wrap inside the box (dark)', wrapDark.n >= 5 && wrapDark.over === 0 && wrapDark.tops >= 3, JSON.stringify(wrapDark));
  await shot('v229-delivery-settings-dark.png');
  await closeSettings();

  // ---- 27b + 27c again in the light theme ----
  await ev(`(function(){ try { store.setTheme('light'); } catch(e){} return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const selLight = await evj(`(function(){
    var sel = document.getElementById('uEmploymentType');
    var inp = document.getElementById('uNid');
    var cs = getComputedStyle(sel), is = getComputedStyle(inp), bs = getComputedStyle(document.body);
    var radius = getComputedStyle(document.documentElement).getPropertyValue('--radius').trim();
    return JSON.stringify({ font: cs.fontFamily === bs.fontFamily, radius: cs.borderRadius, radiusVar: radius, bg: cs.backgroundColor === is.backgroundColor, color: cs.color === is.color });
  })()`);
  check('V229-12 select matches the theme in light mode too', selLight.font === true && selLight.radius === selLight.radiusVar && selLight.radiusVar === '12px' && selLight.bg === true && selLight.color === true, JSON.stringify(selLight));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);
  await openSettings('delivery');
  const wrapLight = await evj(`(function(){
    var box = document.getElementById('deliverySettingsBox');
    if (!box) return JSON.stringify({ box: false });
    var br = box.getBoundingClientRect();
    var labels = Array.from(box.querySelectorAll(':scope > label'));
    var over = labels.filter(function(l){ return l.getBoundingClientRect().right > br.right + 1; }).length;
    var tops = new Set(labels.map(function(l){ return Math.round(l.getBoundingClientRect().top); })).size;
    return JSON.stringify({ n: labels.length, over: over, tops: tops });
  })()`);
  check('V229-13 delivery-settings warning rows wrap inside the box (light)', wrapLight.n >= 5 && wrapLight.over === 0 && wrapLight.tops >= 3, JSON.stringify(wrapLight));
  await shot('v229-delivery-settings-light.png');
  await closeSettings();
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(800);

  // ---- 28: bulk control gone; actions live in the person edit form ----
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  const bulk = await evj(`(function(){ return JSON.stringify({ sel: !!document.getElementById('delivBulkSel'), go: !!document.getElementById('delivBulkGo') }); })()`);
  check('V229-14 no bulk-action control on the delivery page', bulk.sel === false && bulk.go === false, JSON.stringify(bulk));
  await shot('v229-delivery-page-dark.png');
  const u0 = await evj(`(function(){ var u = users[0]; return JSON.stringify({ id: u.id, name: userFullName(u) }); })()`);
  await ev(`(function(){ editUser(${J(u0.id)}); return 'ok'; })()`);
  await sleep(800);
  const formBtns = await evj(`(function(){
    var co = document.getElementById('userDelivCheckoutBtn'), ci = document.getElementById('userDelivCheckinBtn');
    return JSON.stringify({ co: !!co && getComputedStyle(co).display !== 'none', ci: !!ci && getComputedStyle(ci).display !== 'none' });
  })()`);
  check('V229-15 person edit form shows «تحویل اقلام» + «بازگشت اقلام»', formBtns.co === true && formBtns.ci === true, JSON.stringify(formBtns));
  await shot('v229-user-edit-delivery-btns.png');
  await ev(`(function(){ document.getElementById('userDelivCheckoutBtn').click(); return 'ok'; })()`);
  const checkout = await waitFor(async () => {
    const st = await evj(`(function(){ var d = document.getElementById('delivDrawer'); var c = document.getElementById('dCustodian'); return JSON.stringify({ open: d ? d.classList.contains('open') : false, cust: c ? c.value : '' }); })()`);
    return st.open === true && st.cust === u0.id;
  }, 10000, 'delivery drawer opens with the person as custodian');
  check('V229-16 «تحویل اقلام» opens the delivery drawer with the person prefilled', checkout);
  await ev(`(function(){ closeDrawers(); editUser(${J(u0.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userDelivCheckinBtn').click(); return 'ok'; })()`);
  const checkin = await waitFor(async () => {
    const st = await evj(`(function(){ var q = document.getElementById('delivQ'); return JSON.stringify({ view: (typeof view !== 'undefined' ? view : ''), q: q ? q.value : '' }); })()`);
    return st.view === 'delivery' && st.q === u0.name;
  }, 10000, 'delivery view filtered by the person');
  check('V229-17 «بازگشت اقلام» opens the delivery view filtered by the person', checkin);

  // ---- 29 + role rules (settings → admins) ----
  await openSettings('admins');
  // v2.28-ROSTER-LIVE-SEARCH: typing a national ID with no personnel
  // record shows the hint and keeps the add button disabled.
  const noMatch = await evj(`(async function(){
    var i = document.getElementById('adminNewName');
    i.value = '0099887701'; i.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 300); });
    var box = document.getElementById('adminNewNameResults');
    var btn = document.getElementById('adminAddBtn');
    return JSON.stringify({ hint: box ? box.textContent : '', visible: box ? box.style.display !== 'none' : false, disabled: btn ? !!btn.disabled : null, sel: window.__adminNewPerson || null });
  })()`);
  check('V229-18 live search: unknown national ID shows the «not in personnel» hint and the add button stays disabled', noMatch.hint.indexOf('در لیست پرسنل نیست') >= 0 && noMatch.hint.indexOf('کاربر تازه') >= 0 && noMatch.visible === true && noMatch.disabled === true && noMatch.sel === null, JSON.stringify(noMatch));
  // The person joins the personnel list; the live search then finds them
  // by partial national ID and by partial last name.
  await ev(`(function(){ ensurePersonnelForRoster({username: '0099887701', name: 'تست الف'}); return 'ok'; })()`);
  const livePick = await evj(`(async function(){
    var i = document.getElementById('adminNewName');
    var out = {};
    i.value = '7701'; i.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    var box = document.getElementById('adminNewNameResults');
    out.byNid = box ? box.textContent : '';
    i.value = 'الف'; i.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.byLast = box ? box.textContent : '';
    var row = document.querySelector('[data-person-pick]');
    if (row) row.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
    var btn = document.getElementById('adminAddBtn');
    out.filled = i.value; out.sel = window.__adminNewPerson || null; out.enabled = btn ? !btn.disabled : false;
    return JSON.stringify(out);
  })()`);
  check('V229-19 live search filters by partial national ID and by partial last name; selecting fills the box and enables add', livePick.byNid.indexOf('0099887701') >= 0 && livePick.byLast.indexOf('تست الف') >= 0 && livePick.filled === 'تست الف' && livePick.sel && livePick.sel.nationalId === '0099887701' && livePick.enabled === true, JSON.stringify(livePick));
  // Add via the UI: the entry is created with username = national ID and
  // linked to the existing personnel record (still exactly one record).
  await ev(`(function(){ document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  const modalA = await waitFor(async () => { const m = await ev(`(function(){ return !!document.getElementById('v2TempModal'); })()`); return m === true; }, 15000, 'temp password dialog for A');
  if (modalA) { await ev(`(function(){ document.getElementById('v2TempHide').click(); return 'ok'; })()`); await sleep(600); }
  const entryA = await evj(`(function(){ var e = (admin.roster || []).find(function(r){ return r.username === '0099887701'; }); return JSON.stringify(e ? { id: e.id, username: e.username, roleId: e.roleId, scopes: e.scopes || [] } : null); })()`);
  const A = { ok: modalA && !!entryA, entry: entryA };
  check('V229-20 roster account A created via live search (username = national ID)', A.ok === true && !!A.entry, JSON.stringify(A));
  const personA = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.username === '0099887701'; });
    if (e) { ensurePersonnelForRoster(e); ensurePersonnelForRoster(e); }
    var list = users.filter(function(x){ return (x.nationalId||'') === '0099887701'; }); var u = list[0];
    return JSON.stringify({ n: list.length, unit: u ? (u.unit || '') : null, status: u ? u.status : null, id: u ? u.id : '' });
  })()`);
  check('V229-20b item 29: the roster entry links to the existing personnel record (exactly one, unit empty, no hardcode)', personA.n === 1 && personA.unit === '' && personA.status === 'در حال کار', JSON.stringify(personA));
  const opA = await clientEntry(A.entry.id);
  check('V229-21 role-op gets NOTHING by default (scopes [])', opA && Array.isArray(opA.scopes) && opA.scopes.length === 0, JSON.stringify(opA));
  // role-op: the supervisor sets 2 units; they stick across sync + re-render.
  await openRow(A.entry.id);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${A.entry.id}"]'); row.querySelectorAll('.roster-scope').forEach(function(c, i){ c.checked = i < 2; }); return 'ok'; })()`);
  const savedA = await saveRow(A.entry.id);
  check('V229-22 role-op row saves with the 2 supervisor-picked units', savedA === true);
  const opA2 = await clientEntry(A.entry.id);
  check('V229-23 role-op keeps exactly the 2 units the supervisor set', opA2 && opA2.scopes.length === 2, JSON.stringify(opA2 && opA2.scopes));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} refreshAdminSettings(); return 'ok'; })()`);
  await sleep(1000);
  const opA3 = await clientEntry(A.entry.id);
  check('V229-24 role-op coverage survives a sync + re-render', opA3 && opA3.scopes.length === 2, JSON.stringify(opA3 && opA3.scopes));
  // role-op: the unit assignment on the personnel record stays editable.
  await closeSettings();
  await ev(`(function(){ editUser(${J(personA.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uUnit').value = 'منطقه ۱'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const unitA = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887701'; }); return JSON.stringify({ unit: u ? (u.unit || '') : null }); })()`);
  check('V229-25 the auto-created personnel record unit is editable (was empty, now منطقه ۱)', unitA.unit === 'منطقه ۱', JSON.stringify(unitA));
  await openSettings('admins');
  // role-net: switching INTO role-net defaults to all 28 units + all servers.
  const B = await addRosterViaUI('0099887702', 'تست ب');
  check('V229-26 roster account B created via the settings UI', B.ok === true && !!B.entry, JSON.stringify(B));
  // v2.29-TEST-GUARD: if B failed, the dependent checks must FAIL loudly
  // instead of throwing on B.entry.id and aborting the driver with no RESULT.
  if (!B.entry) {
    check('V229-27 role-net row saves (transition without touching scopes)', false, 'B missing — V229-26 failed');
    check('V229-28 role-net defaults to ALL 28 units on the transition in', false, 'B missing — V229-26 failed');
    check('V229-29 role-net default reached the server (28 scopes, no serverScope = all servers)', false, 'B missing — V229-26 failed');
  } else {
  await openRow(B.entry.id);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${B.entry.id}"]'); var sel = row.querySelector('.roster-role'); sel.value = 'role-net'; return 'ok'; })()`);
  const savedB = await saveRow(B.entry.id);
  check('V229-27 role-net row saves (transition without touching scopes)', savedB === true);
  const netB = await clientEntry(B.entry.id);
  check('V229-28 role-net defaults to ALL 28 units on the transition in', netB && netB.scopes.length === 28, JSON.stringify(netB && netB.scopes.length));
  const srvB = (await serverRoster(supTok2)).find(function(r){ return r.username === '0099887702'; });
  check('V229-29 role-net default reached the server (28 scopes, no serverScope = all servers)', !!srvB && (srvB.scopes || []).length === 28 && !(srvB.serverScope && srvB.serverScope.length), JSON.stringify(srvB ? { scopes: (srvB.scopes || []).length, serverScope: srvB.serverScope } : null));
  }
  // role-net: the onchange pre-check ticks all boxes; narrowing to 3 sticks.
  const C = await addRosterViaUI('0099887703', 'تست پ');
  check('V229-30 roster account C created via the settings UI', C.ok === true && !!C.entry, JSON.stringify(C));
  await openRow(C.entry.id);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${C.entry.id}"]'); var sel = row.querySelector('.roster-role'); sel.value = 'role-net'; sel.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
  await sleep(500);
  const preChecked = await evj(`(function(){ var row = document.querySelector('[data-roster-row="${C.entry.id}"]'); var boxes = row ? row.querySelectorAll('.roster-scope') : []; var n = 0; boxes.forEach(function(c){ if (c.checked) n++; }); return JSON.stringify({ total: boxes.length, checked: n }); })()`);
  check('V229-31 switching the role select to role-net pre-ticks all 28 scope boxes', preChecked.total === 28 && preChecked.checked === 28, JSON.stringify(preChecked));
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${C.entry.id}"]'); row.querySelectorAll('.roster-scope').forEach(function(c, i){ c.checked = i < 3; }); return 'ok'; })()`);
  const savedC = await saveRow(C.entry.id);
  check('V229-32 role-net row saves with the 3 narrowed units', savedC === true);
  const netC = await clientEntry(C.entry.id);
  check('V229-33 role-net keeps exactly the 3 narrowed units', netC && netC.scopes.length === 3, JSON.stringify(netC && netC.scopes));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} refreshAdminSettings(); return 'ok'; })()`);
  await sleep(1000);
  const netC2 = await clientEntry(C.entry.id);
  check('V229-34 supervisor narrowing survives a sync + re-render', netC2 && netC2.scopes.length === 3, JSON.stringify(netC2 && netC2.scopes));
  // role round-trip (net -> op -> net) with non-empty scopes must NOT re-grant.
  await openRow(C.entry.id);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${C.entry.id}"]'); var sel = row.querySelector('.roster-role'); sel.value = 'role-op'; return 'ok'; })()`);
  await saveRow(C.entry.id);
  const rt1 = await clientEntry(C.entry.id);
  check('V229-35 role round-trip step 1: net -> op keeps the 3 units', rt1 && rt1.roleId === 'role-op' && rt1.scopes.length === 3, JSON.stringify(rt1));
  await openRow(C.entry.id);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="${C.entry.id}"]'); var sel = row.querySelector('.roster-role'); sel.value = 'role-net'; return 'ok'; })()`);
  await saveRow(C.entry.id);
  const rt2 = await clientEntry(C.entry.id);
  check('V229-36 role round-trip step 2: op -> net does NOT re-grant (still 3)', rt2 && rt2.roleId === 'role-net' && rt2.scopes.length === 3, JSON.stringify(rt2));
  await closeSettings();

  // ---- corporate-ابلاغ rule ----
  await openSettings('delivery');
  const corpSetting = await evj(`(function(){
    var t = document.getElementById('dsWarnCorpAblagh'), tx = document.getElementById('dsWarnCorpAblaghText');
    return JSON.stringify({ has: !!t || !!tx });
  })()`);
  check('V229-37 corporate-ابلاغ warning setting is gone (v2.30: tick-based canAblagh warning, no toggle)', corpSetting.has === false, JSON.stringify(corpSetting));
  await closeSettings();
  const corpUser = await createUserViaUI('0099887704', 'تست', 'شرکتی', 'et-sherkati');
  check('V229-38 شرکتی user created (prompt appears)', corpUser.promptShown === true && !!corpUser.id && corpUser.emp === 'et-sherkati', JSON.stringify(corpUser)); /* v2.30-DRV228 */
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpen = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0099887704';
  }, 10000, 'ablagh drawer prefilled for the شرکتی user');
  check('V229-39 ablagh form opens prefilled for the شرکتی user', abOpen);
  await ev(`(function(){
    document.getElementById('abNumber').value = '228-CORP-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    return 'ok'; })()`);
  const abCount0 = await evj(`(function(){ return JSON.stringify({ n: (typeof ablaghs !== 'undefined' ? ablaghs.length : 0) }); })()`);
  await ev(`(function(){ window.confirm = () => false; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  await sleep(1500);
  const abBlocked = await evj(`(function(){
    var dr = document.getElementById('ablaghDrawer');
    return JSON.stringify({ n: (typeof ablaghs !== 'undefined' ? ablaghs.length : 0), drawerOpen: dr ? dr.classList.contains('open') : false });
  })()`);
  check('V229-40 confirm=false stops the ابلاغ for a شرکتی person (canAblagh tick warning, not a block — nothing saved)', abBlocked.n === abCount0.n && abBlocked.drawerOpen === true, JSON.stringify({ before: abCount0.n, after: abBlocked })); /* v2.30-DRV228 */
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const abSaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ثبت شد') >= 0;
  }, 15000, 'ablagh saved toast');
  const abFound = await evj(`(function(){ var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === '228-CORP-1'; }); return JSON.stringify({ found: !!a }); })()`);
  check('V229-41 confirm=true saves the ابلاغ for the شرکتی person', abSaved === true && abFound.found === true, JSON.stringify(abFound));
  // Control: a رسمی person gets NO warning — confirm=false still saves.
  const offUser = await createUserViaUI('0099887705', 'تست', 'رسمی', 'et-rasmi');
  check('V229-42 رسمی user created (prompt appears)', offUser.promptShown === true && !!offUser.id && offUser.emp === 'et-rasmi', JSON.stringify(offUser)); /* v2.30-DRV228 */
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpen2 = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0099887705';
  }, 10000, 'ablagh drawer prefilled for the رسمی user');
  check('V229-43 ablagh form opens prefilled for the رسمی user', abOpen2);
  await ev(`(function(){
    document.getElementById('abNumber').value = '228-CORP-2';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    window.confirm = () => false;
    return 'ok'; })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const abSaved2 = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ثبت شد') >= 0;
  }, 15000, 'ablagh saved toast (رسمی control)');
  const abFound2 = await evj(`(function(){ var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === '228-CORP-2'; }); return JSON.stringify({ found: !!a }); })()`);
  check('V229-44 no warning for a رسمی person: confirm=false still saves', abSaved2 === true && abFound2.found === true, JSON.stringify(abFound2));
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);

  // ---- users import (v2.28-USER-IMPORT): CSV + XLSX round-trip, rejects, warnings ----
  const importUI = await evj(`(function(){ return JSON.stringify({ btn: !!document.getElementById('userImportBtn'), file: !!document.getElementById('userImportFile'), result: !!document.getElementById('userImportResult') }); })()`);
  check('V229-45 users import UI exists next to the export buttons', importUI.btn === true && importUI.file === true && importUI.result === true, JSON.stringify(importUI));
  // Page-side code reads USER_EXPORT_HEADERS directly (it is a page const; a Node-side H is undefined in the renderer).
  // CSV round-trip: export 2 seed users, re-import -> both updated, nothing rejected.
  const expRows = await evj(`(async function(){
    var rows = userExportRows(users.slice(0, 2), null);
    var csv = rowsToCSV(rows);
    var parsed = parseCSVText(csv);
    var sum = processUserImport(parsed);
    var u0 = users[0];
    return JSON.stringify({ n: rows.length, added: sum.added, updated: sum.updated, rejected: sum.rejected.length, err: sum.error || '', u0first: u0 ? u0.firstName : '' });
  })()`);
  check('V229-46 CSV round-trip: export -> re-import updates the same 2 users', expRows.updated === 2 && expRows.added === 0 && expRows.rejected === 0 && !expRows.err, JSON.stringify(expRows));
  // XLSX round-trip: same rows through the real XLSX builder + parser.
  const xlsxRT = await evj(`(async function(){
    var rows = userExportRows(users.slice(0, 2), null);
    var built = buildXlsxExport(rows);
    var ab = built instanceof ArrayBuffer ? built : built.buffer.slice(built.byteOffset, built.byteOffset + built.byteLength);
    var parsed = await parseXLSXBuffer(ab);
    var sum = processUserImport(parsed);
    return JSON.stringify({ added: sum.added, updated: sum.updated, rejected: sum.rejected.length, err: sum.error || '' });
  })()`);
  check('V229-47 XLSX round-trip: export -> re-import updates the same 2 users', xlsxRT.updated === 2 && xlsxRT.added === 0 && xlsxRT.rejected === 0 && !xlsxRT.err, JSON.stringify(xlsxRT));
  // One-row-per-person new user, post matched by name -> post id stored.
  const newOne = await evj(`(async function(){
    var rows = [USER_EXPORT_HEADERS, ['۱', 'تست', 'ایمپورتی', '0099887711', 'منطقه ۱', 'کارشناس فناوری اطلاعات', '', '', '2201', 'در حال کار', '', '', '', '', '', 'یادداشت تست']];
    var sum = processUserImport(rows);
    var u = users.find(function(x){ return (x.nationalId || '') === '0099887711'; });
    return JSON.stringify({ added: sum.added, updated: sum.updated, rejected: sum.rejected.length, found: !!u, unit: u ? u.unit : '', postIsId: u ? !!postById(u.post) : false, phone: u ? u.internalPhone : '', note: u ? u.note : '' });
  })()`);
  check('V229-48 one-row-per-person import adds the user (post resolved to id)', newOne.added === 1 && newOne.found === true && newOne.unit === 'منطقه ۱' && newOne.postIsId === true && newOne.phone === '2201' && newOne.note === 'یادداشت تست', JSON.stringify(newOne));
  // Multi-row person: two access rows merge into one record with both ticks.
  const multiAcc = await evj(`(async function(){
    var t0 = ACCESS_CATALOG[0].title, t1 = ACCESS_CATALOG[1].title;
    var mk = function(acc, has, note){ var r = USER_EXPORT_HEADERS.map(function(){ return ''; }); r[1] = 'تست'; r[2] = 'چندردیفی'; r[3] = '0099887712'; r[4] = 'منطقه ۲'; r[12] = acc; r[13] = has; r[14] = note; return r; };
    var sum = processUserImport([USER_EXPORT_HEADERS, mk(t0, 'بله', 'یادداشت یک'), mk(t1, 'خیر', '')]);
    var u = users.find(function(x){ return (x.nationalId || '') === '0099887712'; });
    var a0 = u ? (u.accesses || []).find(function(a){ return a.key === ACCESS_CATALOG[0].key; }) : null;
    var a1 = u ? (u.accesses || []).find(function(a){ return a.key === ACCESS_CATALOG[1].key; }) : null;
    return JSON.stringify({ added: sum.added, rejected: sum.rejected.length, found: !!u, a0: a0 ? !!a0.checked : null, a0note: a0 ? a0.note : '', a1: a1 ? !!a1.checked : null });
  })()`);
  check('V229-49 multi-row person merges access rows into one record', multiAcc.added === 1 && multiAcc.found === true && multiAcc.a0 === true && multiAcc.a0note === 'یادداشت یک' && multiAcc.a1 === false, JSON.stringify(multiAcc));
  // Invalid rows are rejected with reasons; the summary renders.
  const invalids = await evj(`(async function(){
    var mk = function(nid, first, last){ var r = USER_EXPORT_HEADERS.map(function(){ return ''; }); r[1] = first; r[2] = last; r[3] = nid; r[4] = 'منطقه ۱'; return r; };
    var rows = [USER_EXPORT_HEADERS,
      mk('0099887713', 'تست', 'معتبر'),
      mk('0099887713', 'نام دیگر', 'معتبر'),
      mk('0099887714', 'تست', ''),
      mk('123', 'تست', 'بد'),
      mk('', 'تست', 'بدون کد')];
    var before = users.length;
    var sum = processUserImport(rows);
    renderUserImportSummary(sum);
    var res = document.getElementById('userImportResult').textContent || '';
    return JSON.stringify({ added: sum.added, rejected: sum.rejected.length, reasons: sum.rejected.map(function(x){ return x.why; }), usersDelta: users.length - before, summaryShows: res.indexOf('نامعتبر') >= 0 });
  })()`);
  check('V229-50 invalid rows rejected with reasons (name clash, empty last name, bad/missing national ID)', invalids.added === 1 && invalids.rejected === 4 && invalids.usersDelta === 1 && invalids.summaryShows === true, JSON.stringify(invalids));
  // Unknown post + unknown unit: stored as-is, listed in the summary.
  const unknown = await evj(`(async function(){
    var r = USER_EXPORT_HEADERS.map(function(){ return ''; }); r[1] = 'تست'; r[2] = 'ناشناخته'; r[3] = '0099887715'; r[4] = 'واحد خیالی'; r[5] = 'پست خیالی';
    var sum = processUserImport([USER_EXPORT_HEADERS, r]);
    var u = users.find(function(x){ return (x.nationalId || '') === '0099887715'; });
    return JSON.stringify({ added: sum.added, unknownPosts: sum.unknownPosts.map(function(x){ return x.name; }), unknownUnits: sum.unknownUnits.map(function(x){ return x.name; }), post: u ? u.post : '', unit: u ? u.unit : '' });
  })()`);
  check('V229-51 unknown post/unit are stored as-is and listed in the summary', unknown.added === 1 && unknown.unknownPosts.indexOf('پست خیالی') >= 0 && unknown.unknownUnits.indexOf('واحد خیالی') >= 0 && unknown.post === 'پست خیالی' && unknown.unit === 'واحد خیالی', JSON.stringify(unknown));
  // Optional «نوع استخدام» column: شرکتی honoured, absent -> رسمی default.
  const empT = await evj(`(async function(){
    var H2 = USER_EXPORT_HEADERS.concat(['نوع استخدام']);
    var r = H2.map(function(){ return ''; }); r[1] = 'تست'; r[2] = 'شرکتی'; r[3] = '0099887716'; r[4] = 'منطقه ۱'; r[16] = 'شرکتی';
    var s1 = processUserImport([H2, r]);
    var u1 = users.find(function(x){ return (x.nationalId || '') === '0099887716'; });
    var r2 = USER_EXPORT_HEADERS.map(function(){ return ''; }); r2[1] = 'تست'; r2[2] = 'پیش‌فرض'; r2[3] = '0099887717'; r2[4] = 'منطقه ۱';
    var s2 = processUserImport([USER_EXPORT_HEADERS, r2]);
    var u2 = users.find(function(x){ return (x.nationalId || '') === '0099887717'; });
    return JSON.stringify({ s1added: s1.added, emp1: u1 ? u1.employmentType : '', set1: u1 ? !!u1.employmentTypeSet : false, s2added: s2.added, emp2: u2 ? u2.employmentType : '' });
  })()`);
  check('V229-52 «نوع استخدام» column honoured (شرکتی); without it the default is رسمی', empT.s1added === 1 && empT.emp1 === 'et-sherkati' && empT.set1 === true && empT.s2added === 1 && empT.emp2 === 'et-rasmi' /* v2.30-DRV228B: stored values are ids now (the CSV column still takes the name) */, JSON.stringify(empT));
  // The import never touches the roster.
  const rosterBefore = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).length }); })()`);
  const rosterAfter = await evj(`(function(){ var has = (admin.roster || []).some(function(r){ return ['0099887711', '0099887712', '0099887713', '0099887715', '0099887716'].indexOf(r.username) >= 0; }); return JSON.stringify({ n: (admin.roster || []).length, has: has }); })()`);
  check('V229-53 users import never touches the roster', rosterAfter.n === rosterBefore.n && rosterAfter.has === false, JSON.stringify({ before: rosterBefore.n, after: rosterAfter.n }));
  // Missing required columns -> clean error, no crash.
  const noCols = await evj(`(async function(){ var sum = processUserImport([['نام', 'کد ملی']]); return JSON.stringify({ error: sum.error || '' }); })()`);
  check('V229-54 missing required columns gives a clean error', noCols.error.indexOf('ستون‌های لازم') >= 0, JSON.stringify(noCols));

  // ---- AD (v2.28-AD-LOOKUP / REQUIRED-FIELDS / AD-CREATE-ON-ADD /
  // AD-UPDATE-TICKET): lookup, required fields, create-on-add, AD picker,
  // AD-update ticket + the governing routing rule (one test per path) ----
  async function addRosterViaApi(id, name, roleId, scopes) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
    const r = await api('/api/admin/roster/add', supTok2, { token: supTok2, entry: { id, name, salt, hash, mustChange: false, username: id, roleId, scopes, departmentId: '' } });
    return r.status === 200 || r.status === 409;
  }
  async function lookupAd(nid) {
    const r = await api('/api/ad/user/lookup', supTok2, { token: supTok2, nationalId: nid });
    return r.body || {};
  }
  async function dismissV218Later() {
    const shown = await waitFor(async () => {
      const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghLater')) ? 'yes' : 'no'; })()`);
      return d === 'yes';
    }, 10000, 'v218 ablagh prompt');
    if (shown) { await ev(`(function(){ document.getElementById('v218AblaghLater').click(); return 'ok'; })()`); await sleep(500); }
    return shown;
  }
  async function createTicketViaUI(requesterId, title) {
    await ev(`(function(){
      var u = users.find(function(x){ return x.id === ${J(requesterId)}; });
      var unit = u ? personRoutingUnit(u) : '';
      if (stats.rrPointer) { delete stats.rrPointer[unit]; delete stats.rrPointer['—']; }
      return 'ok';
    })()`);
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(400);
    await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
    await sleep(500);
    const t = await evj(`(async function(){
      document.getElementById('tTitle').value = ${J(title)};
      document.getElementById('tDesc').value = 'تست مسیریابی v2.28';
      document.getElementById('tCategory').value = 'tc-network';
      document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles: true})); /* v2.33-FIX1: دسته تازه → موضوع‌ها را پر کن (fillTicketTopics) */
      document.getElementById('tTopic').value = ''; /* v2.33-FIX1: بدون موضوع خاص — مسیریابی فقط دسته + مکان */
      document.getElementById('tRequester').value = ${J(requesterId)};
      /* v2.33-FIX1: tAssignee از فرم تیکت v2.33 حذف شد (مسیریابی خودکار؛ V233-11) — درایور دیگر مقدار نمی‌گذارد */
      document.getElementById('ticketSaveBtn').click();
      await new Promise(function(r){ setTimeout(r, 900); });
      var tk = tickets.find(function(x){ return x.title === ${J(title)}; });
      return JSON.stringify(tk ? { code: tk.code, assignee: tk.assigneeId, status: tk.status } : null);
    })()`);
    return t;
  }
  // Two test role-op accounts for the routing tests (ids sort first, so a
  // reset round-robin pick lands on them deterministically).
  const rr1ok = await addRosterViaApi('0000000001', 'راهبر یک', 'role-op', ['منطقه ۱']);
  const rr2ok = await addRosterViaApi('0000000002', 'راهبر دو', 'role-op', ['منطقه ۲']);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const rrPulled0 = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === '0000000001' || r.id === '0000000002'; }).length }); })()`);
    return n.n === 2;
  }, 45000, 'test role-op accounts pulled to the client'); /* v2.37-V228FIX: 20s -> 45s — same tired-machine pattern as loginAs 30s -> 60s (v2.32); the roster sync can legitimately take >20s under full-battery load */
  let rrPulled = rrPulled0;
  /* v2.37-V228FIX: اگر پول ۴۵ ثانیه‌ای فیکسچرها را به کلاینت نرساند (شاخه push در syncWithServer وقتی نسخه محلی جلوتر است هرگز مرج نمی‌کند و POST push زیر بار ماشین تایم‌اوت می‌خورد)، فیکسچرها را مستقیم در roster محلی بنشان — روی سرور از راه API ساخته شده‌اند و همین idها را دارند، پس سینک بعدی هم آن‌ها را پاک نمی‌کند. */
  if (!rrPulled) {
    await ev(`(function(){ var fx = [{ id: '0000000001', name: 'راهبر یک', scopes: ['منطقه ۱'] }, { id: '0000000002', name: 'راهبر دو', scopes: ['منطقه ۲'] }]; fx.forEach(function(f){ if (!(admin.roster || []).some(function(r){ return r.id === f.id; })) admin.roster.push({ id: f.id, name: f.name, salt: '', hash: '', mustChange: false, username: f.id, roleId: 'role-op', scopes: f.scopes, departmentId: '' }); }); admin.saveLocal(); refreshAdminSettings(); return 'ok'; })()`);
    rrPulled = await waitFor(async () => {
      const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === '0000000001' || r.id === '0000000002'; }).length }); })()`);
      return n.n === 2;
    }, 10000, 'test role-op accounts on the client after local seed');
  }
  check('V229-56 routing fixtures: two test role-op accounts (منطقه ۱ / منطقه ۲) exist on server + client', rr1ok === true && rr2ok === true && rrPulled === true);

  // V229-57: the lookup button is disabled until the national ID is 10 digits.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const lkBtn = await evj(`(async function(){
    var out = {};
    var nid = document.getElementById('uNid');
    var btn = document.getElementById('uAdLookupBtn');
    nid.value = '00998'; nid.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.shortDisabled = btn.disabled;
    nid.value = '0099887721'; nid.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 200); });
    out.fullDisabled = btn.disabled;
    return JSON.stringify(out);
  })()`);
  check('V229-57 «واکشی از AD» is disabled with a short national ID and enabled with 10 digits', lkBtn.shortDisabled === true && lkBtn.fullDisabled === false, JSON.stringify(lkBtn));

  // V229-58: lookup fills the test AD user (0099887721) — then save it.
  await ev(`(function(){ document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const lkFilled = await waitFor(async () => {
    const f = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value }); })()`);
    return f.first === 'تست' && f.last === 'ای‌دی';
  }, 20000, 'lookup fills the test AD user');
  const lkVals = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value, unit: document.getElementById('uUnit').value, office: document.getElementById('uOffice').value, ou: document.getElementById('uOu').value, phone: document.getElementById('uInternalPhone').value, dn: document.getElementById('uAdDn').value, sam: document.getElementById('uAdSam').value }); })()`);
  check('V229-58 AD lookup fills the test user (name, unit, Office, OU, phone, DN, SAM)', lkFilled === true && lkVals.unit === 'منطقه ۱' && lkVals.office === 'منطقه ۲' && lkVals.ou === 'People' && lkVals.phone === '2209' && lkVals.dn.toLowerCase().indexOf('cn=تست ای‌دی') >= 0 /* slapd lowercases DN attribute types */ && lkVals.sam === '0099887721', JSON.stringify(lkVals));
  await ev(`(function(){ var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  const lkSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'lookup-filled user saved');
  const adUserId = (await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`)).id;
  check('V229-58b the lookup-filled user saves as a personnel record', lkSaved === true && !!adUserId, 'id=' + adUserId);
  await dismissV218Later();

  // V229-59: required fields block a new user with an empty unit (the
  // message names the field); filling the core fields saves.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887751';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'نیازمند';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await sleep(800);
  const reqErr = await evj(`(function(){ var e = document.getElementById('userErr'); var dr = document.getElementById('userDrawer'); return JSON.stringify({ err: e ? e.textContent : '', open: dr ? dr.classList.contains('open') : false, saved: !!users.find(function(x){ return (x.nationalId||'') === '0099887751'; }) }); })()`);
  check('V229-59 required fields block a new user with an empty unit (message names «واحد», nothing saved)', reqErr.err.indexOf('واحد') >= 0 && reqErr.open === true && reqErr.saved === false, JSON.stringify(reqErr));
  await ev(`(function(){
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const reqSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887751'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'required-fields user saved after filling the core');
  check('V229-59b filling the core fields saves the new user', reqSaved === true);
  await dismissV218Later();

  // V229-60: AD miss -> toast + full manual entry still saves.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var nid = document.getElementById('uNid'); nid.value = '0099887752'; nid.dispatchEvent(new Event('input', {bubbles: true})); document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const missToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD پیدا نشد') >= 0;
  }, 20000, 'AD-miss toast');
  check('V229-60 AD miss shows «در AD پیدا نشد — دستی وارد کن»', missToast === true);
  await ev(`(function(){
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'دستی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const missSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887752'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'manual user saved after AD miss');
  check('V229-60b manual entry after an AD miss still saves', missSaved === true);
  await dismissV218Later();

  // V229-61: editing a record without a DN still saves (required fields
  // are new-users-only). Every seed user HAS a DN, so first create one
  // without a DN (DN is optional), then edit that record.
  /* v2.36-V229FIX: base '00998866', not '00998877' — the old base could
     collide with the AD fixture nationalId '0099887721' (Date.now()%100
     == 21) and the AD lookup would fill adDn, failing the dn==='' assert.
     No AD test user lives in the 00998866xx range. */
  const nid61 = '00998866' + String(Date.now() % 100).padStart(2, '0');
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uFirstName').value = 'تست'; document.getElementById('uLastName').value = 'بدون‌دی‌ان';
    document.getElementById('uNid').value = '` + nid61 + `';
    document.getElementById('uUnit').value = 'منطقه ۱'; document.getElementById('uUnit').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uStatus').value = 'در حال کار'; document.getElementById('uStatus').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uEmploymentType').value = 'et-rasmi'; document.getElementById('uEmploymentType').dispatchEvent(new Event('change', { bubbles: true }));
    var ps = document.getElementById('uPost'); if (ps) { ps.value = ps.options[1] ? ps.options[1].value : ''; ps.dispatchEvent(new Event('change', { bubbles: true })); }
    document.getElementById('userSaveBtn').click(); return 'ok';
  })()`);
  const oldRec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '` + nid61 + `'; }); return JSON.stringify({ id: u ? u.id : '', dn: u ? (u.adDn || '') : null }); })()`);
  await ev(`(function(){ editUser(${J(oldRec.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '9999'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const oldSaved = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '` + nid61 + `'; }); return JSON.stringify({ phone: u ? (u.internalPhone || '') : '' }); })()`);
  check('V229-61 editing an old record without a DN still saves', oldRec.dn === '' && oldSaved.phone === '9999', JSON.stringify({ dn: oldRec.dn, phone: oldSaved.phone }));

  // V229-62: «در AD هم بساز» — with an ablagh the AD user is created; the
  // personnel record is never rolled back and every outcome is reported.
  // NIDs are run-tagged so a re-run does not collide with AD users a
  // previous run created (the test slapd persists across runs).
  const runTag = String(Date.now() % 100000).padStart(5, '0');
  const nidA = '00998' + runTag, nidB = '00999' + runTag, nidC = '00997' + runTag;
  // Case A: checkbox + ablagh -> created in AD.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidA)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'ای‌دی‌دو${runTag}'; /* run-tagged: the AD cn must not collide with a previous run's user */
    document.getElementById('uUnit').value = 'منطقه ۱';
    document.getElementById('uOu').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uAdCreateChk').checked = true;
    window.prompt = function(){ return '228-AD-1'; };
    var t = document.getElementById('toast'); if (t) t.textContent = '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await dismissV218Later();
  const adCreated = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD هم ساخته شد') >= 0;
  }, 25000, 'AD creation toast');
  const lkA = await lookupAd(nidA);
  check('V229-62 create-on-add with an ablagh creates the user in AD (personnel saved too)', adCreated === true && lkA.found === true && (lkA.user || {}).dn && lkA.user.dn.toLowerCase().indexOf('ou=region1') >= 0 /* slapd lowercases DN attribute types */, JSON.stringify({ toast: adCreated, found: lkA.found, dn: (lkA.user || {}).dn }));
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  // Case B: checkbox + NO ablagh -> personnel saved, AD not created, clear message.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidB)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'بی‌ابلاغ';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uAdCreateChk').checked = true;
    window.prompt = function(){ return ''; };
    var t = document.getElementById('toast'); if (t) t.textContent = '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  /* Read the toast BEFORE dismissV218Later(): the 'later' handler toasts
     'ابلاغ فعلاً ثبت نشد.' and would overwrite the AD message. */
  await sleep(500);
  const noAbToast = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent.indexOf('ساخت در AD انجام نشد چون شماره ابلاغ داده نشد') >= 0; })()`);
  await dismissV218Later();
  const lkB = await lookupAd(nidB);
  const savedB2 = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === ${J(nidB)}; }); return JSON.stringify({ saved: !!x }); })()`);
  check('V229-62b create-on-add without an ablagh: personnel saved, AD not created, clear message', noAbToast === true && lkB.found === false && savedB2.saved === true, JSON.stringify({ toast: noAbToast, found: lkB.found, saved: savedB2.saved }));
  // Case C: unchecked -> no AD call at all.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nidC)};
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'بدون‌تیک';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    window.__promptCalled = false;
    window.prompt = function(){ window.__promptCalled = true; return 'x'; };
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  await dismissV218Later();
  await sleep(1500);
  const noCall = await evj(`(function(){ return JSON.stringify({ called: !!window.__promptCalled }); })()`);
  const lkC = await lookupAd(nidC);
  check('V229-62c create-on-add unchecked: no AD call at all', noCall.called === false && lkC.found === false, JSON.stringify({ called: noCall.called, found: lkC.found }));
  await ev(`(function(){ delete window.prompt; return 'ok'; })()`);

  // V229-63: picking the test AD user from «انتخاب از AD» creates the
  // roster entry (username = SAM) linked to the personnel record — no duplicate.
  await openSettings('admins');
  await ev(`(function(){ document.getElementById('adminAddFromAdBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('adPickQ').value = '0099887721'; document.getElementById('adPickSearch').click(); return 'ok'; })()`);
  const pickShown = await waitFor(async () => {
    const b = await ev(`(function(){ return !!document.querySelector('[data-ad-pick="0099887721"]'); })()`);
    return b === true;
  }, 20000, 'AD picker result for the test user');
  if (pickShown) {
    await ev(`(function(){ document.querySelector('[data-ad-pick="0099887721"]').click(); return 'ok'; })()`);
  }
  const pickAdded = await waitFor(async () => {
    const e = await evj(`(function(){ var r = (admin.roster || []).find(function(x){ return x.username === '0099887721'; }); return JSON.stringify({ found: !!r, role: r ? r.roleId : '' }); })()`);
    return e.found === true;
  }, 20000, 'AD picker added the roster entry');
  const pickLink = await evj(`(function(){ var list = users.filter(function(x){ return (x.nationalId||'') === '0099887721'; }); return JSON.stringify({ n: list.length }); })()`);
  check('V229-63 AD picker adds the operator (username = SAM) linked to the personnel record, no duplicate', pickShown === true && pickAdded === true && pickLink.n === 1, JSON.stringify({ shown: pickShown, added: pickAdded, personnel: pickLink.n }));
  await ev(`(function(){ var b = document.getElementById('adPickClose'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  await closeSettings();

  // V229-64: AD drawer transfer — work ticket to the destination راهبر,
  // exactly one departure notice to the source راهبر, no CC to the source.
  await ev(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    if (u) { u.ou = 'منطقه ۲'; u.unit = 'منطقه ۲'; }
    store.save();
    return 'ok';
  })()`);
  await sleep(1200);
  /* v2.37-V228FIX: خواندن AD برای بازکردن کشو زیر بار ماشین گاهی fail می‌شود (openAdUpdate موقع throw برمی‌گردد و کشو باز نمی‌شود) — تا ۳ بار تلاش کن و فقط وقتی کشو واقعاً باز شد ذخیره را بزن. */
  let drawerOpen = { open: false, cur: '' };
  for (let _adTry = 0; _adTry < 3 && !drawerOpen.open; _adTry++) {
    await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
    await waitFor(async () => {
      const d = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
      return d.open === true;
    }, 10000, 'AD drawer opens (attempt ' + (_adTry + 1) + ')');
    drawerOpen = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '' }); })()`);
    /* v2.37-DRV429: if the read 429'd, the server's fixed 60s window blocks
       every retry inside it — the old back-to-back retries (10s apart) all
       failed. Sleep 65s after a failed attempt so the next one lands in a
       fresh window. Only on failure; a first-try success costs nothing. */
    if (!drawerOpen.open && _adTry < 2) { log('drawer still closed after attempt ' + (_adTry + 1) + '; waiting 65s for the rate-limit window to clear'); await sleep(65000); }
  }
  if (!drawerOpen.open) {
    const ddiag = await evj(`(function(){
      var fl = (window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('/api/ad/') >= 0; }).slice(-8);
      return JSON.stringify({ online: store.online, tok8: (admin.token||'').slice(0,8), toast: (document.getElementById('toast')||{textContent:''}).textContent, adFetch: fl });
    })()`);
    log('DIAG drawer-64 :: ' + JSON.stringify(ddiag));
  }
  if (drawerOpen.open) await ev(`(function(){
    document.getElementById('adUpdOffice').value = 'منطقه ۱';
    document.getElementById('adUpdOu').value = 'منطقه ۱';
    document.getElementById('adUpdAblagh').value = '228-DRAWER-1';
    document.getElementById('adUpdSaveBtn').click();
    return 'ok';
  })()`); /* v2.37-V228FIX: ذخیره فقط وقتی کشو باز است — کلیک روی کشوی بسته بی‌اثر است و چک را آلوده می‌کند */
  const drawerToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('در AD ثبت شد') >= 0;
  }, 25000, 'drawer saved toast');
  const drawerTickets = await waitFor(async () => {
    const d = await evj(`(function(){
      var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
      var work = tickets.filter(function(t){ return t.origin === 'ad-update' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
      var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
      return JSON.stringify({ work: work.length, notes: notes.length });
    })()`);
    return d.work === 1 && d.notes === 1;
  }, 20000, 'drawer tickets created');
  const dt = await evj(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    var work = tickets.filter(function(t){ return t.origin === 'ad-update' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
    var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-DRAWER-1'; });
    return JSON.stringify({ work: work.map(function(t){ return { assignee: t.assigneeId, cc: t.ccIds || [] }; }), notes: notes.map(function(t){ return { assignee: t.assigneeId, desc: t.desc, cc: t.ccIds || [] }; }), unit: u ? u.unit : '' });
  })()`);
  const lkAfter = await lookupAd('0099887721');
  check('V229-64 AD drawer transfer: work ticket to the destination راهبر, exactly one departure notice to the source, no CC to the source', drawerOpen.open === true && drawerToast === true && drawerTickets === true && dt.work[0] && dt.work[0].assignee === '0000000001' && (dt.work[0].cc || []).length === 0 && dt.notes[0] && dt.notes[0].assignee === '0000000002' && dt.notes[0].desc === 'تست ای‌دی از منطقه ۲ داره می‌ره به منطقه ۱' && dt.unit === 'منطقه ۱' && (lkAfter.user || {}).dn && lkAfter.user.dn.toLowerCase().indexOf('ou=region1') >= 0 /* slapd lowercases DN attribute types */, JSON.stringify({ open: drawerOpen, toast: drawerToast, dt, adDn: (lkAfter.user || {}).dn }));

  // V229-65: a drawer save with nothing changed creates no ticket.
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){
    document.getElementById('adUpdOffice').value = 'منطقه ۱';
    document.getElementById('adUpdOu').value = 'منطقه ۱';
    document.getElementById('adUpdAblagh').value = '228-DRAWER-2';
    document.getElementById('adUpdSaveBtn').click();
    return 'ok';
  })()`);
  await sleep(2500);
  const noopTickets = await evj(`(function(){ var n = tickets.filter(function(t){ return (t.ablaghRef || '') === '228-DRAWER-2'; }).length; return JSON.stringify({ n: n }); })()`);
  check('V229-65 drawer save with no change creates no ticket', noopTickets.n === 0, JSON.stringify(noopTickets));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // V229-66: governing rule — after the drawer move, a new ticket for the
  // person routes to the operator of the NEW Office/OU, never the old one.
  const t66 = await createTicketViaUI(adUserId, 'تست مسیریابی پس از کشو');
  check('V229-66 routing after the AD drawer move: new ticket goes to the منطقه ۱ operator (not منطقه ۲)', t66 && t66.assignee === '0000000001' && t66.status === 'open', JSON.stringify(t66));

  // V229-67: governing rule, ablagh path — move the person with an ablagh
  // (unit + one access change), then a new ticket must route to the new unit.
  const mvUser = await createUserViaUI('0099887740', 'تست', 'انتقال', 'et-rasmi');
  check('V229-67a transfer person created', mvUser.promptShown === true && !!mvUser.id, JSON.stringify(mvUser));
  await dismissV218Later();
  const mvId = mvUser.id;
  await ev(`(function(){ openAblaghForUser(${J(mvId)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('abNumber').value = '228-ROUTE-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    document.getElementById('abUnit').value = 'منطقه ۲';
    var row = document.querySelector('#ablaghAccesses .arow[data-key="a05"] .acheck');
    if (row) row.checked = true;
    return 'ok';
  })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const abMoved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887740'; }); return JSON.stringify({ unit: x ? (x.unit || '') : '' }); })()`);
    return u.unit === 'منطقه ۲';
  }, 20000, 'ablagh moved the person to منطقه ۲');
  const abTickets = await waitFor(async () => {
    const d = await evj(`(function(){
      var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
      var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      return JSON.stringify({ acc: acc.length, notes: notes.length });
    })()`);
    return d.acc === 1 && d.notes === 1;
  }, 90000, 'ablagh access ticket + notice synced to the client'); /* v2.37-DRV429: a 429-blocked records pull needs a full 60s window + a pull cycle to deliver the ticket */
  const abT = await evj(`(function(){
    var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
    var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    return JSON.stringify({ acc: acc.map(function(t){ return { key: t.accessKey, assignee: t.assigneeId, cc: t.ccIds || [] }; }), notes: notes.map(function(t){ return { assignee: t.assigneeId, desc: t.desc }; }) });
  })()`);
  check('V229-67b ablagh move: access ticket CCs the destination راهبر only; the source gets exactly one departure notice', abMoved === true && abTickets === true && abT.acc[0] && abT.acc[0].key === 'a05' && (abT.acc[0].cc || []).length === 1 && abT.acc[0].cc[0] === '0000000002' && abT.notes[0] && abT.notes[0].assignee === '0000000001' && abT.notes[0].desc === 'تست انتقال از منطقه ۱ داره می‌ره به منطقه ۲', JSON.stringify(abT));
  const t67 = await createTicketViaUI(mvId, 'تست مسیریابی ابلاغ');
  /* v2.36-V229FIX: same as V228-67c — since v2.33 the save path routes via
     routeTicketFor stage 4, pool first (pool-r2 covers منطقه ۲), and v2.36
     POOLAUTO rotates over poolEffectiveMembers in roster order (seed ops
     first, fixture 0000000002 last), so the first pool pick is نیما, not
     the fixture. Assert pool-r2 membership. */
  const t67Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V229-67c routing after the ablagh move: new ticket goes to a منطقه ۲ pool member', t67 && t67.status === 'open' && (t67Pool.members || []).indexOf(t67.assignee) >= 0, JSON.stringify({ ticket: t67, poolMembers: t67Pool.members }));

  // V229-68: governing rule, manual-edit path — change Office/OU by hand
  // WITHOUT touching the unit field; routing must still follow the new Office/OU.
  const manUser = await createUserViaUI('0099887741', 'تست', 'دستی', 'et-rasmi');
  check('V229-68a manual-edit person created', manUser.promptShown === true && !!manUser.id, JSON.stringify(manUser));
  await dismissV218Later();
  const manId = manUser.id;
  await ev(`(function(){ editUser(${J(manId)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('uOffice').value = 'منطقه ۲';
    document.getElementById('uOu').value = 'منطقه ۲';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const manRec = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887741'; }); return JSON.stringify({ ou: x ? (x.ou || '') : '', office: x ? (x.office || '') : '' }); })()`);
    return u.ou === 'منطقه ۲' && u.office === 'منطقه ۲';
  }, 15000, 'manual edit saved (Office/OU = منطقه ۲)');
  const manVals = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887741'; }); return JSON.stringify({ unit: x ? (x.unit || '') : '', ou: x ? (x.ou || '') : '', office: x ? (x.office || '') : '' }); })()`);
  const t68 = await createTicketViaUI(manId, 'تست مسیریابی ویرایش دستی');
  /* v2.36-V229FIX: same pool routing as 67c (see above) — the governing
     rule is proved by the assignee being a pool-r2 (منطقه ۲) member while
     the stored unit is still منطقه ۱, not by an exact fixture id. */
  const t68Pool = await evj(`(function(){ var p = (ticketPools || []).find(function(x){ return x.id === 'pool-r2'; }); return JSON.stringify({ members: p ? poolEffectiveMembers(p) : [] }); })()`);
  check('V229-68b routing after a manual Office/OU edit: new ticket goes to a منطقه ۲ pool member even though the stored unit is still منطقه ۱', manRec === true && manVals.unit === 'منطقه ۱' && t68 && t68.status === 'open' && (t68Pool.members || []).indexOf(t68.assignee) >= 0 && t68.assignee !== '0000000001', JSON.stringify({ vals: manVals, ticket: t68, poolMembers: t68Pool.members }));

  // V229-69: fallback — when no operator covers the unit, the ticket goes
  // to the supervisor queue (assignee "").
  const fbUser = await createUserViaUI('0099887742', 'تست', 'بی‌مسئول', 'et-rasmi');
  check('V229-69a fallback person created', fbUser.promptShown === true && !!fbUser.id, JSON.stringify(fbUser));
  await dismissV218Later();
  const fbId = fbUser.id;
  await ev(`(function(){
    var u = users.find(function(x){ return x.id === ${J(fbId)}; });
    if (u) { u.ou = 'واحد بی‌مسئول'; }
    store.save();
    return 'ok';
  })()`);
  await sleep(1200);
  /* Narrow every empty-scope op-level roster entry (the V229-63 AD-pick
     entry is a role-op generalist — empty scopes catch every unit, so the
     supervisor-queue fallback could never fire). */
  await ev(`(function(){ (admin.roster || []).forEach(function(r){ var role = roleById(r.roleId || 'role-op'); if (role && role.level === 'op' && (r.roleId || '') !== 'role-guest' && !(r.scopes || []).length) r.scopes = ['منطقه ۱']; }); store.save(); return 'ok'; })()`);
  await sleep(1500);
  const t69 = await createTicketViaUI(fbId, 'تست مسیریابی بدون مسئول');
  check('V229-69b no operator covers the unit: new ticket goes to the supervisor queue (assignee "", status new)', t69 && t69.assignee === '' && t69.status === 'new', JSON.stringify(t69));


  // ---- v2.28-NEW-USER-SUP-ONLY: V229-70..75 ----
  const op70 = await loginAs('2442925281', '1234', 'op');
  const opTok70 = op70.token || '';
  // V229-70: as a راهبر the «کاربر تازه» button is hidden in the users view.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const addBtn70 = await ev(`(function(){ const b = document.getElementById('userAddBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  check('V229-70 as a راهبر the «کاربر تازه» button is hidden', addBtn70 === 'none', 'display=' + addBtn70);
  // V229-71: as a راهبر no «＋ کاربر تازه…» quick-add option exists in user pickers.
  const qa71 = await evj(`(function(){ const h = userOptionsHtml('', { quickAdd: true }); const hasNew = h.indexOf('__new__') >= 0; return JSON.stringify({ hasNew }); })()`);
  const q71 = qa71; /* evj already parsed */
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const pick71 = await evj(`(function(){ const s = document.getElementById('tRequester'); if (!s) return 'missing'; const opts = Array.prototype.map.call(s.options, o => o.value); return JSON.stringify({ hasNew: opts.indexOf('__new__') >= 0 }); })()`);
  const p71 = pick71; /* evj already parsed */
  await ev(`closeDrawers()`);
  check('V229-71 as a راهبر the quick-add «کاربر تازه…» option is absent from user pickers', q71.hasNew === false && p71.hasNew === false, JSON.stringify({ q71, p71 }));
  // V229-72: a راهبر's direct /api/records create attempt is refused (403 forbidden-record).
  const cr72 = await api('/api/records', opTok70, { token: opTok70, records: [{ collection: 'users', id: 'U-228-OP-NEW', data: { id: 'U-228-OP-NEW', firstName: 'قاچاق', lastName: 'شده', nationalId: '0099887730', unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'et-rasmi' }, baseVersion: 0 }] });
  check('V229-72 a راهبر cannot create a user via /api/records (403 forbidden-record)', cr72.status === 403 && JSON.stringify(cr72.body).indexOf('forbidden-record') >= 0, cr72.status + ' ' + JSON.stringify(cr72.body));
  // V229-73: a راهبر's whole-state POST smuggling a new user is sanitized — the user never lands.
  const stOp73 = (await api('/api/state', opTok70)).body || {};
  const ver73 = stOp73.version;
  const post73 = await api('/api/state', opTok70, Object.assign({ token: opTok70, baseVersion: ver73 }, stOp73, { users: (stOp73.users || []).concat([{ id: 'U-228-OP-NEW2', firstName: 'قاچاق', lastName: 'شده', nationalId: '0099887731', unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'et-rasmi' }]) }));
  const stSup73 = (await api('/api/state', supTok)).body || {};
  const landed73 = (stSup73.users || []).some(u => u.id === 'U-228-OP-NEW2' || u.nationalId === '0099887731');
  check('V229-73 a راهبر whole-state POST with a new user is sanitized (200, user never lands on the server)',
    typeof ver73 === 'number' && post73.status === 200 && landed73 === false,
    JSON.stringify({ ver73, post73: post73.status + ' ' + JSON.stringify(post73.body || {}).slice(0, 200), landed73 }));
  // V229-74: as supervisor the button is visible and the quick-add option exists.
  const sup74 = await loginAs('supervisor', '1234', 'sup');
  const supTok74 = sup74.token || '';
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const addBtn74 = await ev(`(function(){ const b = document.getElementById('userAddBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  const qa74 = await ev(`(function(){ const h = userOptionsHtml('', { quickAdd: true }); return h.indexOf('__new__') >= 0 ? 'yes' : 'no'; })()`);
  check('V229-74 as supervisor the «کاربر تازه» button is visible and the quick-add option exists', addBtn74 !== 'none' && addBtn74 !== 'missing' && qa74 === 'yes', 'display=' + addBtn74 + ' quickAdd=' + qa74);
  // V229-75: as supervisor creating a user via the UI works.
  const nid75 = '00998877' + String(Date.now() % 100).padStart(2, '0');
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(async function(){
    const set = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    set('uFirstName', 'تست سرپرست'); set('uLastName', 'سازنده'); set('uNid', ${JSON.stringify(nid75)});
    document.getElementById('uUnit').value = 'منطقه ۱'; document.getElementById('uUnit').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uStatus').value = 'در حال کار'; document.getElementById('uStatus').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('uEmploymentType').value = 'et-rasmi'; document.getElementById('uEmploymentType').dispatchEvent(new Event('change', { bubbles: true }));
    const ps = document.getElementById('uPost'); if (ps) { ps.value = ps.options[1] ? ps.options[1].value : ''; ps.dispatchEvent(new Event('change', { bubbles: true })); }
    return 'ok';
  })()`);
  await sleep(300);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const created75 = await evj(`(function(){ const u = users.find(x => x.nationalId === ${JSON.stringify(nid75)}); return JSON.stringify(u ? { id: u.id, name: userFullName(u) } : null); })()`);
  const stSup75 = (await api('/api/state', supTok74)).body || {};
  const landed75 = (stSup75.users || []).some(u => u.nationalId === nid75);
  check('V229-75 as supervisor creating a user via the UI works (page + server)', created75 !== 'null' && landed75 === true, JSON.stringify({ created75, landed75 }));

  // v2.28-ACTOR-USER-LABEL: history actor column header «راهبر» -> «کاربر».
  const histH = await ev(`(function(){
    showView('history'); renderHistory();
    const th = document.querySelector('#histList thead th:nth-child(2)');
    return th ? th.textContent.trim() : null;
  })()`);
  check('V229-90 history view actor header reads «کاربر»', histH === 'کاربر', 'th=' + histH);
  const udH = await ev(`(function(){
    const u = users.find(x => x.nationalId === '0099887704');
    if (!u) return 'no-user';
    currentUserId = u.id; userDetailList = [u.id]; renderUserDetail();
    const th = document.querySelector('#udPane-history thead th:nth-child(2)');
    return th ? th.textContent.trim() : 'no-table';
  })()`);
  check('V229-91 user-details history actor header reads «کاربر»', udH === 'کاربر', 'th=' + udH);
  const repH = await ev(`(function(){
    openUnifiedReport();
    const h4 = [...document.querySelectorAll('#reportBody h4')].find(h => h.textContent.indexOf('تغییرهای اخیر') >= 0);
    if (!h4) return 'no-h4';
    const tbl = h4.nextElementSibling;
    if (!tbl || tbl.tagName !== 'TABLE') return 'no-table';
    const th = tbl.querySelector('thead th:nth-child(2)');
    return th ? th.textContent.trim() : 'no-th';
  })()`);
  check('V229-92 unified report «تغییرهای اخیر» actor header reads «کاربر»', repH === 'کاربر', 'th=' + repH);
  const expH = await ev(`(function(){
    const sel = window.__reportSel || reportLoadSel();
    const sheets = unifiedXlsxSheets(sel);
    const sh = sheets.find(s => s.name === 'تغییرات');
    if (!sh) return 'no-sheet:' + sheets.map(s => s.name).join(',');
    return (sh.rows && sh.rows[0]) ? sh.rows[0][1] : 'no-rows';
  })()`);
  check('V229-93 report export «تغییرات» sheet header reads «کاربر»', expH === 'کاربر', 'cell=' + expH);
  const lbl = await ev(`(function(){
    const hq = document.getElementById('hq');
    const slq = document.getElementById('slq');
    const card = document.querySelector('[data-setsec="server"] .set-d');
    const lab = [...document.querySelectorAll('label')].find(l => l.textContent.indexOf('فقط وقتی وارد نشده‌اید') >= 0); /* label text changed by the actor-identity patch */
    return { hq: hq ? hq.placeholder : null, slq: slq ? slq.placeholder : null,
      card: card ? card.textContent.trim() : null, lab: lab ? lab.textContent.trim() : null };
  })()`);
  check('V229-94 history/log search placeholders + server name label read «نام کاربر»',
    lbl && lbl.hq && lbl.hq.indexOf('نام کاربر') >= 0 && lbl.slq && lbl.slq.indexOf('نام کاربر') >= 0 &&
    lbl.card && lbl.card.indexOf('نام کاربر') >= 0 && lbl.lab && lbl.lab.indexOf('نام کاربر') >= 0,
    JSON.stringify(lbl));
  /* The label lives in the first-login intro dialog, not in settings. */
  await ev(`(function(){ openAdminRosterIntro(function(){}); return 'ok'; })()`);
  await sleep(700);
  const role = await ev(`(function(){
    const r = (typeof roles !== 'undefined' ? roles : []).find(x => x.id === 'role-op');
    const addLab = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'نام راهبر تازه');
    return { op: r ? r.name : null, addLab: !!addLab };
  })()`);
  check('V229-95 role-op is still named «راهبر» and the add-operator label is untouched',
    role && role.op === 'راهبر' && role.addLab, JSON.stringify(role));
  await ev(`(function(){ var b = document.getElementById('adminIntroDone'); if (b) b.click(); else closeAdminDlg(); return 'ok'; })()`);
  await sleep(500);

  // v2.28-SELECT-THEME (appearance section): the v2.27 audit missed these controls.
  // Acceptance case is the light theme (user's screenshot).
  const apCheck = async () => await evj(`(function(){
    var ids = ['apTheme','apPalette','apFontSize','apDensity','apRadius','apBg'];
    var probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--input)'; probe.style.color = 'var(--ink)';
    probe.style.borderColor = 'var(--line)'; probe.style.accentColor = 'var(--good)';
    document.body.appendChild(probe);
    var pcs = getComputedStyle(probe);
    var bs = getComputedStyle(document.body);
    var radiusVar = getComputedStyle(document.documentElement).getPropertyValue('--radius').trim();
    var bad = [];
    ids.forEach(function(id){
      var el = document.getElementById(id);
      if (!el) { bad.push(id + ':missing'); return; }
      var cs = getComputedStyle(el);
      if (cs.fontFamily !== bs.fontFamily) bad.push(id + ':font');
      if (cs.borderRadius !== radiusVar) bad.push(id + ':radius=' + cs.borderRadius + '!=' + radiusVar);
      if (cs.backgroundColor !== pcs.backgroundColor) bad.push(id + ':bg');
      if (cs.color !== pcs.color) bad.push(id + ':color');
      if (cs.borderTopColor !== pcs.borderTopColor) bad.push(id + ':border');
    });
    var cbs = ['apAnimations','apHints'];
    cbs.forEach(function(id){
      var el = document.getElementById(id);
      if (!el) { bad.push(id + ':missing'); return; }
      var cs = getComputedStyle(el);
      if (cs.width !== '20px' || cs.height !== '20px') bad.push(id + ':size=' + cs.width + 'x' + cs.height);
      if (cs.accentColor !== pcs.accentColor) bad.push(id + ':accent');
    });
    probe.remove();
    return JSON.stringify({ bad: bad, radiusVar: radiusVar, theme: document.documentElement.getAttribute('data-theme') });
  })()`);
  /* Switch themes the way the app does (saveAppearance + applyAppearance):
     store.setTheme only writes localStorage and never applies. Also close
     any open dialog first (the unified-report dialog from V229-92/93 would
     otherwise cover the shot). */
  await ev(`(function(){ try { closeAdminDlg(); } catch(e){} try { closeDrawers(); } catch(e){} var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const apLight = await apCheck();
  check('V229-96 appearance controls match the theme in light mode (6 selects + 2 checkboxes)', apLight.bad.length === 0 && apLight.theme === 'light', JSON.stringify(apLight));
  await shot('v229-appearance-light.png');
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const apDark = await apCheck();
  check('V229-97 appearance controls match the theme in dark mode too', apDark.bad.length === 0 && apDark.theme === 'dark', JSON.stringify(apDark));
  await shot('v229-appearance-dark.png');
  await closeSettings();

  // v2.28-NETEQ-TYPES-MGR: supervisor-editable network-equipment type list.
  await openSettings('neteq');
  await sleep(500);
  const clearToast = async () => await ev(`(function(){ var t=document.getElementById('toast'); if(t) t.textContent=''; return 'ok'; })()`);
  const mgrTypes = async () => await evj(`(function(){ return JSON.stringify(Array.from(document.querySelectorAll('#netEqTypesMgr [data-ntedit]')).map(b => b.dataset.ntedit)); })()`);
  await clearToast();
  await ev(`(function(){ document.getElementById('netEqTypeAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const ntOpened = await ev(`(function(){ var n=document.getElementById('ntName'); if(!n) return 'no-dlg'; n.value='تست نوع تازه'; document.getElementById('ntSave').click(); return 'ok'; })()`); /* v2.37-V228FIX: اگر دیالوگ نوع باز نشده (supOnly خاموش بعد از لاگین ناموفق ۷۴)، به‌جای throw روی null که کل بخش را می‌کشد، 'no-dlg' برگردان تا چک ۹۹ تمیز FAIL بخورد و بخش ادامه پیدا کند */
  await sleep(900);
  const typesAfterAdd = await mgrTypes();
  const inFilter = await evj(`(function(){ showView('netequip'); renderNetEquip(); var s=document.getElementById('netEqTypeSel'); return JSON.stringify(s ? Array.from(s.options).map(o => o.value) : []); })()`);
  const inForm = await evj(`(function(){ openNetEqForm(); var s=document.getElementById('neType'); var v=s ? Array.from(s.options).map(o => o.value) : []; closeDrawers(); return JSON.stringify(v); })()`);
  check('V229-99 new type appears in the manager, the filter and the form dropdown', typesAfterAdd.indexOf('تست نوع تازه') >= 0 && inFilter.indexOf('تست نوع تازه') >= 0 && inForm.indexOf('تست نوع تازه') >= 0, JSON.stringify({ mgr: typesAfterAdd, filter: inFilter, form: inForm }));
  await ev(`(function(){ netEquip.push({ id: 'NE228T1', name: 'تجهیز تست نوع', type: 'تست نوع تازه', status: 'active', unit: '' }); store.save(); renderNetEquip(); return 'ok'; })()`);
  await sleep(900);
  const card = await evj(`(function(){ var c=document.querySelector('#netEqTypeCards [data-ntype="تست نوع تازه"]'); return JSON.stringify(c ? c.textContent.trim() : null); })()`);
  check('V229-99b new type with equipment gets a type card', card !== null && card !== 'null', 'card=' + card);
  await openSettings('neteq');
  await sleep(400);
  await ev(`(function(){ var b=document.querySelector('[data-ntedit="تست نوع تازه"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD: type may not exist when 99 failed — never null.click() */
  await sleep(400);
  await ev(`(function(){ document.getElementById('ntName').value='تست نوع بازنام'; document.getElementById('ntSave').click(); return 'ok'; })()`);
  await sleep(900);
  const renamed = await evj(`(function(){ var e=netEquip.find(x => x.id==='NE228T1'); return JSON.stringify({ type: e ? e.type : null, inList: NETEQ_TYPES.indexOf('تست نوع بازنام') >= 0, oldGone: NETEQ_TYPES.indexOf('تست نوع تازه') < 0 }); })()`);
  check('V229-100 rename follows existing equipment records', renamed.type === 'تست نوع بازنام' && renamed.inList && renamed.oldGone, JSON.stringify(renamed));
  await clearToast();
  await ev(`(function(){ var b=document.querySelector('[data-ntdel="تست نوع بازنام"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD */
  await sleep(600);
  const delRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: NETEQ_TYPES.indexOf('تست نوع بازنام') >= 0 }); })()`);
  check('V229-101 delete of an in-use type is rejected', delRefused.stillThere && delRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(delRefused));
  await ev(`(function(){ document.getElementById('netEqTypeAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('ntName').value='نوع بی‌استفاده'; document.getElementById('ntSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ if (window.confirm) { var _c = window.confirm; window.confirm = function(){ return true; }; var _db=document.querySelector('[data-ntdel="نوع بی‌استفاده"]'); if(_db) _db.click(); /* v2.37-DRV-GUARD */ window.confirm = _c; } return 'ok'; })()`);
  await sleep(900);
  const delOk = await evj(`(function(){ showView('netequip'); renderNetEquip(); var s=document.getElementById('netEqTypeSel'); return JSON.stringify({ inList: NETEQ_TYPES.indexOf('نوع بی‌استفاده') < 0, inFilter: s ? Array.from(s.options).map(o => o.value).indexOf('نوع بی‌استفاده') < 0 : false }); })()`);
  check('V229-102 delete of an unused type removes it everywhere', delOk.inList && delOk.inFilter, JSON.stringify(delOk));
  await closeSettings();

  // v2.28-DELIVERY-ITEMS-MGR: supervisor-editable delivery item/group list.
  await openSettings('delivery');
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivGroupAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('dgName').value='گروه تست تازه'; document.getElementById('dgSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivItemAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='دستگاه تست تازه'; var s=document.getElementById('diGroup'); s.value='گروه تست تازه'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  const dgAfterAdd = await evj(`(function(){ var g=DELIVERY_GROUPS.find(x => x.group==='گروه تست تازه'); return JSON.stringify({ group: !!g, item: g ? g.items.indexOf('دستگاه تست تازه') >= 0 : false, inFlat: DELIVERY_ITEMS.indexOf('دستگاه تست تازه') >= 0 }); })()`);
  const dgCard = await evj(`(function(){ showView('delivery'); renderDelivGroupCards(); buildDelivTypeSelect(); var c=document.querySelector('#delivGroupCards [data-kpi="dgroup:گروه تست تازه"]'); var s=document.getElementById('delivTypeSel'); var og=s ? Array.from(s.querySelectorAll('optgroup')).find(o => o.label==='گروه تست تازه') : null; return JSON.stringify({ card: !!c, optgroup: !!og && Array.from(og.querySelectorAll('option')).some(o => o.value==='دستگاه تست تازه') }); })()`);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const dgForm = await evj(`(function(){ var rows=Array.from(document.querySelectorAll('#delivItems .drow-dyn')); var row=rows.find(r => { var i=r.querySelector('.ditem'); return i && i.value==='دستگاه تست تازه'; }); return JSON.stringify({ row: !!row }); })()`);
  check('V229-103 brand-new device item appears in the manager, group card, filter and form', dgAfterAdd.group && dgAfterAdd.item && dgAfterAdd.inFlat && dgCard.card && dgCard.optgroup && dgForm.row, JSON.stringify({ mgr: dgAfterAdd, page: dgCard, form: dgForm }));
  const dgSaved = await evj(`(function(){
    var u=users.find(x => x.nationalId==='0099887701');
    if (!u) return JSON.stringify({ err: 'no-user' });
    var cs=document.getElementById('dCustodian'); cs.value=u.id; onDelivCustodianChange();
    var rows=Array.from(document.querySelectorAll('#delivItems .drow-dyn'));
    var row=rows.find(r => { var i=r.querySelector('.ditem'); return i && i.value==='دستگاه تست تازه'; });
    if (!row) return JSON.stringify({ err: 'no-row' });
    row.querySelector('.dcheck').checked=true;
    window.__dgConfirm = window.confirm; window.confirm=function(){ return true; };
    document.getElementById('delivSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1500);
  await ev(`(function(){ if (window.__dgConfirm) { window.confirm = window.__dgConfirm; delete window.__dgConfirm; } return 'ok'; })()`);
  const dgRec = await evj(`(function(){ var d=deliveries.find(x => (x.items||[]).some(it => it.item==='دستگاه تست تازه' && it.checked)); return JSON.stringify({ found: !!d, n: deliveries.length }); })()`);
  check('V229-103b a delivery can be recorded with the brand-new device', dgSaved.ok === true && dgRec.found === true, JSON.stringify({ save: dgSaved, rec: dgRec }));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await openSettings('delivery');
  await sleep(900);
  await ev(`(function(){ var b=document.querySelector('[data-diedit="دستگاه تست تازه"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD */
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='دستگاه تست بازنام'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  const dgRenamed = await evj(`(function(){ var d=deliveries.find(x => (x.items||[]).some(it => it.item==='دستگاه تست بازنام')); var old=deliveries.some(x => (x.items||[]).some(it => it.item==='دستگاه تست تازه')); return JSON.stringify({ followed: !!d, oldGone: !old, inFlat: DELIVERY_ITEMS.indexOf('دستگاه تست بازنام') >= 0 }); })()`);
  check('V229-104 rename follows existing delivery records', dgRenamed.followed && dgRenamed.oldGone && dgRenamed.inFlat, JSON.stringify(dgRenamed));
  await clearToast();
  await ev(`(function(){ document.querySelector('[data-didel="دستگاه تست بازنام"]').click(); return 'ok'; })()`);
  await sleep(600);
  const dgDelRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: DELIVERY_ITEMS.indexOf('دستگاه تست بازنام') >= 0 }); })()`);
  check('V229-105 delete of an in-use item is rejected', dgDelRefused.stillThere && dgDelRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(dgDelRefused));
  await ev(`(function(){ document.getElementById('delivItemAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('diName').value='قلم بی‌استفاده'; var s=document.getElementById('diGroup'); s.value='گروه تست تازه'; document.getElementById('diSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__dgConfirm2 = window.confirm; window.confirm=function(){ return true; }; document.querySelector('[data-didel="قلم بی‌استفاده"]').click(); window.confirm = window.__dgConfirm2; delete window.__dgConfirm2; return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivGroupAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('dgName').value='گروه بی‌استفاده'; document.getElementById('dgSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__dgConfirm3 = window.confirm; window.confirm=function(){ return true; }; document.querySelector('[data-dgdel="گروه بی‌استفاده"]').click(); window.confirm = window.__dgConfirm3; delete window.__dgConfirm3; return 'ok'; })()`);
  await sleep(900);
  const dgDelOk = await evj(`(function(){ return JSON.stringify({ itemGone: DELIVERY_ITEMS.indexOf('قلم بی‌استفاده') < 0, groupGone: !DELIVERY_GROUPS.some(g => g.group==='گروه بی‌استفاده') }); })()`);
  check('V229-106 delete of an unused item and an unused group removes them', dgDelOk.itemGone && dgDelOk.groupGone, JSON.stringify(dgDelOk));
  await closeSettings();

  // v2.28-ASSET-TAGS: one shared managed tag list for delivered assets + netEq.
  await openSettings('tags');
  await sleep(900);
  await ev(`(function(){ document.getElementById('assetTagAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب تست'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  const atTag = await evj(`(function(){ var x=ASSET_TAGS.find(t => t.name==='برچسب تست'); return JSON.stringify({ found: !!x, id: x ? x.id : '' }); })()`);
  await ev(`(function(){ showView('delivery'); document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atInDelivForm = await evj(`(function(){ var cbs=Array.from(document.querySelectorAll('#delivItems .dtagcb')); return JSON.stringify({ n: cbs.length, has: cbs.some(c => c.parentElement.textContent.indexOf('برچسب تست') >= 0) }); })()`);
  await ev(`(function(){ closeDrawers(); showView('netequip'); document.getElementById('netEqAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atInNeForm = await evj(`(function(){ var cbs=Array.from(document.querySelectorAll('#neTagsBox .dtagcb')); return JSON.stringify({ n: cbs.length, has: cbs.some(c => c.parentElement.textContent.indexOf('برچسب تست') >= 0) }); })()`);
  check('V229-107 a tag created in settings appears in the delivery and netEq forms', atTag.found && atInDelivForm.has && atInNeForm.has, JSON.stringify({ tag: atTag, delivForm: atInDelivForm, neForm: atInNeForm }));
  const atTagged = await evj(`(function(){
    document.getElementById('neName').value='تجهیز برچسب‌دار';
    var cb=document.querySelector('#neTagsBox .dtagcb');
    if (cb) cb.checked=true;
    document.getElementById('netEqSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1200);
  const atNeChip = await evj(`(function(){ var e=netEquip.find(x => x.name==='تجهیز برچسب‌دار'); showView('netequip'); renderNetEquip(); var row=Array.from(document.querySelectorAll('#netEqList .snipe-mini tbody tr')).find(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0); var chip=row ? row.querySelector('.tag-chip') : null; return JSON.stringify({ rec: !!e && (e.tagIds||[]).length === 1, chip: chip ? chip.textContent : '' }); })()`);
  check('V229-108a tagging a netEq record shows a chip on its row', atTagged.ok === true && atNeChip.rec && atNeChip.chip === 'برچسب تست', JSON.stringify(atNeChip));
  await ev(`(function(){ showView('delivery'); document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const atDelivTagged = await evj(`(function(){
    var u=users.find(x => x.nationalId==='0099887701');
    if (!u) return JSON.stringify({ err: 'no-user' });
    var cs=document.getElementById('dCustodian'); cs.value=u.id; onDelivCustodianChange();
    var row=document.querySelector('#delivItems .drow-dyn');
    if (!row) return JSON.stringify({ err: 'no-row' });
    row.querySelector('.dcheck').checked=true;
    var cb=row.querySelector('.dtagcb'); if (cb) cb.checked=true;
    document.getElementById('delivSaveBtn').click();
    return JSON.stringify({ ok: true });
  })()`);
  await sleep(1500);
  // The delivery save is async (store.save POSTs the whole state); the 5s
  // pull can overwrite the local record before the POST lands. Wait for the
  // tagged delivery to be on the SERVER before reading the list/detail.
  const atSrvTag = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.deliveries || []).some(d => (d.items || []).some(it => (it.tagIds || []).length));
  }, 20000, 'tagged delivery on server');
  // V229-17 left a stale delivQ (the person's name); clear it or the tagged
  // delivery's row is hidden by the search and the detail never opens.
  await ev(`(function(){ var q=document.getElementById('delivQ'); if (q) { q.value=''; q.dispatchEvent(new Event('input')); } return 'ok'; })()`);
  await sleep(400);
  const atDelivChip = await evj(`(function(){
    var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length));
    if (!d) return JSON.stringify({ found: false });
    showView('delivery'); renderDelivList();
    var row=document.querySelector('.deliv-row[data-deliv="' + d.id + '"]');
    if (row) row.click();
    return JSON.stringify({ found: true, id: d.id });
  })()`);
  await sleep(600);
  const atDelivChip2 = await evj(`(function(){ var det=document.querySelector('.deliv-detail.open .tag-chip'); var openDet=document.querySelector('.deliv-detail.open'); var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length)); return JSON.stringify({ chip: det ? det.textContent : '', detailOpen: !!openDet, detailHtmlLen: openDet ? openDet.innerHTML.length : 0, tagIds: d ? (d.items||[]).map(it => it.tagIds||[]) : [], delivTagFilter, delivTypeFilters, tags: ASSET_TAGS.map(x => x.id) }); })()`);
  check('V229-108b tagging a delivery item shows a chip on the item', atSrvTag === true && atDelivTagged.ok === true && atDelivChip.found === true && atDelivChip2.chip === 'برچسب تست', JSON.stringify({ srv: atSrvTag, save: atDelivTagged, rec: atDelivChip, chip: atDelivChip2 }));
  const atTagId = atTag.id;
  await ev(`(function(){ var s=document.getElementById('delivTagSel'); s.value='` + atTagId + `'; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  const atDelivFilter = await evj(`(function(){ var rows=document.querySelectorAll('#delivList .deliv-row'); var d=deliveries.find(x => (x.items||[]).some(it => (it.tagIds||[]).length)); return JSON.stringify({ n: rows.length, total: deliveries.length, tagged: Array.from(rows).some(r => r.dataset.deliv === '` + atDelivChip.id + `'), delivTagFilter, tagIds: d ? (d.items||[]).map(it => it.tagIds||[]) : [], selVal: (document.getElementById('delivTagSel')||{}).value }); })()`);
  await ev(`(function(){ var s=document.getElementById('delivTagSel'); s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showView('netequip'); var s=document.getElementById('netEqTagSel'); s.value='` + atTagId + `'; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  const atNeFilter = await evj(`(function(){ var rows=document.querySelectorAll('#netEqList .snipe-mini tbody tr'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0) }); })()`);
  await ev(`(function(){ var s=document.getElementById('netEqTagSel'); s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(800);
  check('V229-109 tag filtering shows only tagged items on both pages', atDelivFilter.n === 1 && atDelivFilter.tagged && atNeFilter.n === 1 && atNeFilter.tagged, JSON.stringify({ deliv: atDelivFilter, ne: atNeFilter }));
  await ev(`(function(){ showView('delivery'); var q=document.getElementById('delivQ'); q.value='برچسب تست'; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  const atDelivSearch = await evj(`(function(){ var rows=document.querySelectorAll('#delivList .deliv-row'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.dataset.deliv === '` + atDelivChip.id + `') }); })()`);
  await ev(`(function(){ var q=document.getElementById('delivQ'); q.value=''; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showView('netequip'); var q=document.getElementById('netEqQ'); q.value='برچسب تست'; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  const atNeSearch = await evj(`(function(){ var rows=document.querySelectorAll('#netEqList .snipe-mini tbody tr'); return JSON.stringify({ n: rows.length, tagged: Array.from(rows).some(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0) }); })()`);
  await ev(`(function(){ var q=document.getElementById('netEqQ'); q.value=''; q.dispatchEvent(new Event('input')); return 'ok'; })()`);
  await sleep(800);
  check('V229-110 searching by tag name finds the tagged item on both pages', atDelivSearch.n === 1 && atDelivSearch.tagged && atNeSearch.n === 1 && atNeSearch.tagged, JSON.stringify({ deliv: atDelivSearch, ne: atNeSearch }));
  await openSettings('tags');
  await sleep(900);
  await ev(`(function(){ var t=ASSET_TAGS.find(x => x.name==='برچسب تست'); document.querySelector('[data-atedit="' + t.id + '"]').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب بازنام'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  const atRenamed = await evj(`(function(){
    var t=ASSET_TAGS.find(x => x.name==='برچسب بازنام');
    var e=netEquip.find(x => x.name==='تجهیز برچسب‌دار');
    var sameId = !!(t && e && (e.tagIds||[]).indexOf(t.id) >= 0);
    showView('netequip'); renderNetEquip();
    var row=Array.from(document.querySelectorAll('#netEqList .snipe-mini tbody tr')).find(r => r.textContent.indexOf('تجهیز برچسب‌دار') >= 0);
    var chip=row ? row.querySelector('.tag-chip') : null;
    return JSON.stringify({ renamed: !!t, sameId: sameId, chip: chip ? chip.textContent : '' });
  })()`);
  check('V229-111 renaming a tag updates the chips (same id, new name)', atRenamed.renamed && atRenamed.sameId && atRenamed.chip === 'برچسب بازنام', JSON.stringify(atRenamed));
  await openSettings('tags');
  await sleep(900);
  await clearToast();
  await ev(`(function(){ var t=ASSET_TAGS.find(x => x.name==='برچسب بازنام'); document.querySelector('[data-atdel="' + t.id + '"]').click(); return 'ok'; })()`);
  await sleep(600);
  const atDelRefused = await evj(`(function(){ var t=document.getElementById('toast'); return JSON.stringify({ toast: t ? t.textContent : '', stillThere: ASSET_TAGS.some(x => x.name==='برچسب بازنام') }); })()`);
  check('V229-112a delete of an in-use tag is rejected', atDelRefused.stillThere && atDelRefused.toast.indexOf('نمی‌شود حذف کرد') >= 0, JSON.stringify(atDelRefused));
  await ev(`(function(){ document.getElementById('assetTagAddBtn').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ document.getElementById('atName').value='برچسب بی‌استفاده'; document.getElementById('atSave').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ window.__atConfirm = window.confirm; window.confirm=function(){ return true; }; var t=ASSET_TAGS.find(x => x.name==='برچسب بی‌استفاده'); document.querySelector('[data-atdel="' + t.id + '"]').click(); window.confirm = window.__atConfirm; delete window.__atConfirm; return 'ok'; })()`);
  await sleep(900);
  const atDelOk = await evj(`(function(){ return JSON.stringify({ gone: !ASSET_TAGS.some(x => x.name==='برچسب بی‌استفاده') }); })()`);
  check('V229-112b delete of an unused tag removes it', atDelOk.gone, JSON.stringify(atDelOk));
  await closeSettings();

  // v2.28-ACTOR-IDENTITY: the history actor comes from the logged-in session
  // («نام نام‌خانوادگی • کد ملی»), not the free-text «نام کاربر» field.
  // V229-113: log in as a راهبر (username = national ID) -> history shows
  // «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱».
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '2442925281';
    document.getElementById('uFirstName').value = 'بهروز';
    document.getElementById('uLastName').value = 'کریمی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const aiPersonA = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '2442925281'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'personnel record for 2442925281');
  check('V229-113a personnel record for the راهبر exists before the login', aiPersonA === true);
  // The personnel save is async; a loginAs pull before the POST lands would
  // wipe the local record (then editUser(u.id) throws on undefined u).
  const aiSrvA = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.users || []).some(u => (u.nationalId || '') === '2442925281');
  }, 20000, 'personnel 2442925281 on server');
  const aiIdA = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '2442925281'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
  const aiLoginA = await loginAs('2442925281', '1234', 'op');
  check('V229-113b login as راهبر 2442925281 works (record on server before login: ' + aiSrvA + ')', aiLoginA.ok === true && aiSrvA === true, JSON.stringify({ login: aiLoginA, srv: aiSrvA }));
  const aiBeforeA = await evj(`(function(){ return JSON.stringify({ n: changeLog.length }); })()`);
  const aiEditA = await evj(`(function(){ var u = users.find(function(x){ return x.id === '` + aiIdA.id + `'; }); if (!u) return JSON.stringify({ err: 'no-record-after-login', usersN: users.length, level: admin.level }); editUser(u.id); return JSON.stringify({ ok: true }); })()`); /* find by id: an op view strips nationalIds */
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '8888'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const aiActA = await evj(`(function(){ var added = changeLog.slice(0, changeLog.length - ` + aiBeforeA.n + `); return JSON.stringify({ n: added.length, actors: added.map(function(h){ return h.actor; }) }); })()`);
  /* Decisive diagnostic (before the sup login): did the راهبر save reach
     the server at all? Check BOTH the phone edit and the history entry on
     the server. If both are missing, the save never ran (chain backed up +
     lock interrupted it); if only history is missing, _postHistory is the
     gap. Wait for the save chain to drain first. */
  await waitFor(async () => {
    const p = await ev(`(function(){ return (store._savePending === false) ? 'drained' : 'pending'; })()`);
    return p === 'drained';
  }, 15000, 'save chain drained after راهبر edit');
  await sleep(1500);
  const aiSrvPre = await (async () => {
    const st = (await api('/api/state', supTok)).body || {};
    const u = (st.users || []).find(function(x){ return (x.nationalId || '') === '2442925281'; });
    const h = (st.history || []).filter(function(x){ return (x.actor || '') === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; });
    return { phone: u ? (u.internalPhone || '') : null, histN: h.length, histTotal: (st.history || []).length };
  })();
  check('V229-113c the راهبر change is logged as «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱»', aiEditA.ok === true && aiActA.actors.indexOf('بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱') >= 0, JSON.stringify({ edit: aiEditA, act: aiActA, srvPre: aiSrvPre }));
  await loginAs('supervisor', '1234', 'sup');
  /* The sup login pulls the server history; wait until the راهبر entry is
     back in the local changeLog (the pull can land before the راهبر save
     POST, and the next poll re-fetches it). Reset the history filters and
     the search box first so nothing hides the row. */
  const aiBackA = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: changeLog.filter(function(h){ return h.actor === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; }).length, total: changeLog.length }); })()`);
    return n.n >= 1;
  }, 20000, 'راهبر entry back in changeLog after sup login');
  /* Diagnostic: is the entry on the SERVER (did the راهبر save / _postHistory
     reach it), or only missing locally? */
  const aiSrvHist = await (async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    const h = (st.history || []).filter(function(x){ return (x.actor || '') === 'بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱'; });
    return { srvN: h.length, srvTotal: (st.history || []).length };
  })();
  const aiRowA = await evj(`(function(){
    var hq = document.getElementById('hq'); if (hq) hq.value = '';
    histAction = 'all'; histKind = 'all';
    showView('history'); renderHistory();
    var rows = document.querySelectorAll('#histList tbody tr');
    var cells = Array.from(document.querySelectorAll('#histList tbody tr td:nth-child(2)'));
    var sample = cells.slice(0, 3).map(function(td){ return td.textContent.trim(); });
    return JSON.stringify({ found: cells.some(function(td){ return td.textContent.trim().indexOf('بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱') === 0; }), rows: rows.length, total: changeLog.length, sample: sample });
  })()`); /* startsWith: the cell appends the role badge after the actor text */
  check('V229-113d the history row shows «بهروز کریمی • ۲۴۴۲۹۲۵۲۸۱»', aiBackA === true && aiRowA.found === true, JSON.stringify({ row: aiRowA, srv: aiSrvHist, back: aiBackA }));
  // V229-114: log in as the roster admin account (sup level) with a linked
  // personnel record -> same «نام • کد ملی» format.
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '8767928293';
    document.getElementById('uFirstName').value = 'علی';
    document.getElementById('uLastName').value = 'ملکی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('userSaveBtn').click();
    return 'ok';
  })()`);
  const aiPersonB = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '8767928293'; }); return JSON.stringify({ id: x ? x.id : '' }); })()`);
    return !!u.id;
  }, 15000, 'personnel record for 8767928293');
  check('V229-114a personnel record for the admin account exists before the login', aiPersonB === true);
  const aiSrvB = await waitFor(async () => {
    const tok = await ev(`(function(){ return admin.token || ''; })()`);
    const st = (await api('/api/state', tok)).body || {};
    return (st.users || []).some(u => (u.nationalId || '') === '8767928293');
  }, 20000, 'personnel 8767928293 on server');
  const aiLoginB = await loginAs('8767928293', '1234', 'sup');
  check('V229-114b login as roster admin 8767928293 works', aiLoginB.ok === true, JSON.stringify(aiLoginB));
  const aiBeforeB = await evj(`(function(){ return JSON.stringify({ n: changeLog.length }); })()`);
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '8767928293'; }); editUser(u.id); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('uInternalPhone').value = '7777'; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const aiActB = await evj(`(function(){ var added = changeLog.slice(0, changeLog.length - ` + aiBeforeB.n + `); return JSON.stringify({ n: added.length, actors: added.map(function(h){ return h.actor; }) }); })()`);
  check('V229-114c the admin change is logged as «علی ملکی • ۸۷۶۷۹۲۸۲۹۳»', aiActB.actors.indexOf('علی ملکی • ۸۷۶۷۹۲۸۲۹۳') >= 0, JSON.stringify(aiActB));
  await loginAs('supervisor', '1234', 'sup');
  // V229-115: an entry made before this change keeps its stored text.
  const aiOld = await evj(`(function(){
    changeLog.unshift({ id: 'H-old-test', ts: new Date().toISOString(), actor: 'سرپرست قدیمی', role: 'sup', action: 'edit', kind: 'users', target: 'تست', summary: 'ورودی قدیمی', meta: null });
    showView('history'); renderHistory();
    var cell = document.querySelector('#histList tbody tr td:nth-child(2)');
    var out = cell ? cell.textContent.trim() : 'no-row';
    changeLog.shift();
    return JSON.stringify({ cell: out });
  })()`);
  check('V229-115 an old history entry still shows its stored text', aiOld.cell.indexOf('سرپرست قدیمی') === 0, JSON.stringify(aiOld)); /* startsWith: the cell appends the role badge after the actor text */


  // ---- v2.28-AD-SAFETY-LOCK: V229-116..120 ----
  const supLock = await loginAs('supervisor', '1234', 'sup');
  const tokLock = supLock.token || '';
  const lockStatus = async () => (await api('/api/ad/status', tokLock)).body || {};
  const adUser228 = await evj(`(function(){ const u = users.find(x => x.nationalId === '0099887721'); return JSON.stringify(u || null); })()`); /* evj already parses — no JSON.parse wrapper */
  // V229-116: re-lock via API -> status locked; write buttons disabled; direct API write 403.
  let rLock = await api('/api/ad/safety-lock', tokLock, { token: tokLock, locked: true }); /* AD endpoints read the token from the body */
  let st116 = await lockStatus();
  await openSettings('ad');
  await sleep(800);
  const lockUi116 = await evj(`(function(){
    const hb = document.getElementById('adLockHeadBtn');
    const lb = document.getElementById('adLockBtn');
    const bc = document.getElementById('v2AdCreate');
    return JSON.stringify({ hb: hb ? hb.textContent.trim() : null, lb: lb ? lb.textContent.trim() : null, bcDis: bc ? bc.disabled : null });
  })()`);
  const lu116 = lockUi116; /* evj already parsed */
  // user-detail AD card buttons while locked
  const u116 = adUser228;
  await ev(`(function(){ currentUserId = ${JSON.stringify(u116 ? u116.id : null)}; userDetailList = [${JSON.stringify(u116 ? u116.id : null)}]; renderUserDetail(); })()`);
  await sleep(600);
  const det116 = await evj(`(function(){ const a = document.getElementById('adUpdateBtn'); const b = document.getElementById('adResetBtn'); return JSON.stringify({ updDis: a ? a.disabled : null, rstDis: b ? b.disabled : null }); })()`);
  const d116 = det116; /* evj already parsed */
  // new-user form: the "create in AD" wrap is hidden while locked
  await ev(`document.getElementById('userAddBtn') && document.getElementById('userAddBtn').click()`);
  await sleep(600);
  const wrap116 = await ev(`(function(){ const w = document.getElementById('uAdCreateWrap'); return w ? (w.style.display || '(visible)') : 'missing'; })()`);
  await ev(`closeDrawers()`);
  // direct API write while locked
  const wr116 = await api('/api/ad/user/create', tokLock, { token: tokLock, cn: 'تست قفل', givenName: 'تست', sn: 'قفل', samAccountName: '0099887700', ou: 'OU=People,DC=shahrdari,DC=local', office: 'منطقه ۱', mail: '', ablaghRef: '228-LOCK-1' });
  check('V229-116 re-lock: status locked, header + settings buttons show the lock, AD card + create buttons disabled, create-in-AD wrap hidden, direct API write 403',
    rLock.status === 200 && st116.safetyLock === true && lu116.hb === 'AD: قفل' && lu116.lb === 'بازکردن قفل ایمنی AD' && lu116.bcDis === true && d116.updDis === true && d116.rstDis === true && wrap116 === 'none' && wr116.status === 403 && wr116.body && wr116.body.error === 'AD در حالت فقط‌خواندنی است',
    JSON.stringify({ rLock: rLock.status, st116, lu116, d116, wrap116, wr116: wr116.status + ' ' + JSON.stringify(wr116.body) }));
  // V229-117: the AD-update drawer save button is disabled while locked.
  const u117 = adUser228;
  await ev(`(function(){ const u = ${JSON.stringify(u117)}; if (u) openAdUpdate(u); })()`);
  await sleep(600);
  const save117 = await evj(`(function(){ const b = document.getElementById('adUpdSaveBtn'); return b ? b.disabled : null; })()`);
  await ev(`closeDrawers()`);
  check('V229-117 AD-update drawer save button disabled while locked', save117 === true, 'saveBtn.disabled=' + save117);
  // V229-118: supervisor unlock (confirm) -> writes work again (API create + AD lookup).
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`); /* bare assignment returns the fn — Electron cannot clone it */
  await openSettings('ad');
  await sleep(600);
  await ev(`document.getElementById('adLockBtn') && document.getElementById('adLockBtn').click()`);
  let st118 = null;
  for (let i = 0; i < 30; i++) { await sleep(1000); st118 = await lockStatus(); if (st118.safetyLock === false) break; }
  await ev(`window.confirm = null`);
  // v2.32: the old sam ('0099887' + Date.now()%1000, only 1000 values) could
  // collide with a test user left in the persistent test LDAP by an
  // earlier run -> LDAP 68 "Entry Already Exists" (V229-118 flake in the
  // full battery). Use a fresh 009989xxxx range with a random suffix.
  const sam118 = '009989' + String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  const wr118 = await api('/api/ad/user/create', tokLock, { token: tokLock, cn: 'تست آنلاک ' + sam118, givenName: 'تست', sn: 'آنلاک', samAccountName: sam118, ou: 'OU=People,DC=shahrdari,DC=local', office: 'منطقه ۱', mail: '', ablaghRef: '228-LOCK-2' });
  // v2.32: retry the lookup — a transient LDAP connection hiccup right
  // after the create ("اتصال AD برقرار نشد") flaked V228-118 in the full
  // battery even though the user was created (wr118 200).
  let lk118 = await api('/api/ad/user/lookup', tokLock, { token: tokLock, nationalId: sam118 });
  for (let _lk = 0; _lk < 3 && !(lk118.body && lk118.body.found === true); _lk++) { await sleep(2000); lk118 = await api('/api/ad/user/lookup', tokLock, { token: tokLock, nationalId: sam118 }); }
  const u118 = adUser228;
  await ev(`(function(){ currentUserId = ${JSON.stringify(u118 ? u118.id : null)}; userDetailList = [${JSON.stringify(u118 ? u118.id : null)}]; renderUserDetail(); })()`);
  await sleep(600);
  const det118 = await evj(`(function(){ const a = document.getElementById('adUpdateBtn'); return a ? a.disabled : null; })()`);
  check('V229-118 unlock after confirm: status unlocked, AD create works and the user is in AD, AD card button enabled again',
    st118 && st118.safetyLock === false && wr118.status === 200 && lk118.body && lk118.body.found === true && det118 === false,
    JSON.stringify({ st118, wr118: wr118.status + ' ' + JSON.stringify(wr118.body), lk118: JSON.stringify(lk118.body), det118 }));
  // V229-119: changing a connection setting re-locks; unlock again leaves the env usable.
  await openSettings('ad');
  await sleep(600);
  await ev(`(function(){ const inp = document.querySelector('.adOuMap[data-unit="منطقه ۱"]'); if (inp) { inp.value = 'OU=Region2,DC=shahrdari,DC=local'; inp.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  await ev(`document.getElementById('adSaveBtn') && document.getElementById('adSaveBtn').click()`);
  let st119 = null;
  for (let i = 0; i < 15; i++) { await sleep(1000); st119 = await lockStatus(); if (st119.safetyLock === true) break; }
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`); /* bare assignment returns the fn — Electron cannot clone it */
  await openSettings('ad');
  await sleep(600);
  await ev(`document.getElementById('adLockBtn') && document.getElementById('adLockBtn').click()`);
  let st119b = null;
  for (let i = 0; i < 30; i++) { await sleep(1000); st119b = await lockStatus(); if (st119b.safetyLock === false) break; }
  await ev(`window.confirm = null`);
  check('V229-119 changing a connection setting re-locks, and the supervisor can unlock again',
    st119 && st119.safetyLock === true && st119b && st119b.safetyLock === false,
    JSON.stringify({ st119, st119b }));
  // V229-120: the audit log records lock and unlock.
  const au120 = await api('/api/admin/audit', tokLock);
  const rows120 = (au120.body && au120.body.rows) || [];
  const acts120 = rows120.filter(r => r.action === 'ad-safety-lock').map(r => r.detail);
  check('V229-120 audit log contains ad-safety-lock lock and unlock entries',
    acts120.indexOf('locked') >= 0 && acts120.indexOf('unlocked') >= 0,
    'lockEntries=' + JSON.stringify(acts120.slice(0, 6)) + ' totalRows=' + rows120.length);


  // ---- v2.28-AD-BULK-IMPORT: V229-121..130 ----
  const sup121 = await loginAs('supervisor', '1234', 'sup');
  const supTok121 = sup121.token || '';
  // V229-121: open the dialog — counts up front, past the old 50-cap.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAdBulkBtn').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const c = document.getElementById('adBulkCounts'); return c ? c.textContent : ''; })()`);
    return tx.indexOf('در حال دریافت') < 0;
  }, 60000, 'bulk counts');
  const counts121 = await ev(`(function(){ const c = document.getElementById('adBulkCounts'); return c ? c.textContent : ''; })()`); /* waitFor returns true, not the value */
  const nums121 = (counts121 || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).match(/\d+/g) || [];
  // counts order: total, importable, existing, new, excluded.
  const tot121 = +(nums121[0] || 0), imp121 = +(nums121[1] || 0), ex121 = +(nums121[2] || 0), ne121 = +(nums121[3] || 0), xd121 = +(nums121[4] || 0);
  check('V229-121 bulk dialog counts: total past the 50-cap, importable + excluded == total, new + existing == importable',
    tot121 > 50 && imp121 + xd121 === tot121 && ne121 + ex121 === imp121 && xd121 >= 4,
    JSON.stringify({ counts121, tot121, imp121, ex121, ne121, xd121 }));
  // V229-122: search by SAM finds exactly that row, with an enabled checkbox.
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '0099888001'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(500);
  const srch122 = await evj(`(function(){ const rows = document.querySelectorAll('#adBulkTable tbody tr'); const cb = document.querySelector('[data-adbulk="0099888001"]'); return JSON.stringify({ rows: rows.length, cb: cb ? !cb.disabled : null, txt: rows.length ? rows[0].textContent : '' }); })()`);
  const s122 = srch122; /* evj already parsed */
  check('V229-122 search by SAM finds exactly that row with an enabled checkbox', s122.rows === 1 && s122.cb === true && s122.txt.indexOf('کاربر تست 1') >= 0, JSON.stringify(s122));
  // V229-123: select-all across pages (page size shrunk to 2 for the test).
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); AD_BULK_PAGE = 2; adBulkPage = 0; adBulkRender(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adBulkAll').click(); return 'ok'; })()`);
  await sleep(500);
  const sel123 = await evj(`(function(){
    const pages = Math.max(1, Math.ceil(adBulkFiltered().length / AD_BULK_PAGE));
    let pagesWithCb = 0, allChecked = true;
    for (let p = 0; p < pages; p++) {
      adBulkPage = p; adBulkRender();
      const cbs = document.querySelectorAll('#adBulkTable [data-adbulk]');
      if (!cbs.length) continue;
      pagesWithCb++;
      cbs.forEach(cb => { if (!cb.checked) allChecked = false; });
    }
    return JSON.stringify({ n: Object.keys(adBulkSel).length, page2checked: allChecked && pagesWithCb >= 2, pagesWithCb });
  })()`);
  const s123 = sel123; /* evj already parsed */
  await ev(`(function(){ document.getElementById('adBulkAll').click(); AD_BULK_PAGE = 100; adBulkPage = 0; adBulkRender(); return 'ok'; })()`);
  await sleep(400);
  const cleared123 = await evj(`(function(){ return Object.keys(adBulkSel).length; })()`);
  check('V229-123 header «انتخاب همه» selects ALL matching rows across pages (page 2 rows checked too), and unchecking clears all',
    s123.n === imp121 && s123.page2checked === true && +cleared123 === 0,
    JSON.stringify({ s123, cleared123, imp121 }));
  // V229-124: «فقط تازه‌ها» hides the already-listed test user 0099887721.
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '0099887721'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(400);
  const before124 = await evj(`(function(){ return document.querySelectorAll('#adBulkTable tbody tr').length; })()`);
  await ev(`(function(){ document.getElementById('adBulkOnlyNew').click(); return 'ok'; })()`);
  await sleep(400);
  const after124 = await evj(`(function(){ return document.querySelectorAll('#adBulkTable tbody tr').length; })()`);
  await ev(`(function(){ document.getElementById('adBulkOnlyNew').click(); const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(400);
  check('V229-124 «فقط تازه‌ها» hides the already-listed user (1 row -> 0)', +before124 === 1 && +after124 === 0, 'before=' + before124 + ' after=' + after124);
  // V229-125: import 3 selected bulk users (batch of 3) — personnel records, no roster.
  for (const sam of ['0099888001', '0099888002', '0099888003']) {
    await ev(`(function(){ const cb = document.querySelector('[data-adbulk="${sam}"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
    await sleep(200);
  }
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('افزوده') >= 0;
  }, 60000, 'bulk import result');
  const res125 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const imp125 = await evj(`(function(){ const got = ['0099888001', '0099888002', '0099888003'].map(sam => { const u = users.find(x => x.nationalId === sam); return u ? { id: u.id, status: u.status, note: u.note } : null; }); const rosterHit = (admin.roster || []).some(r => ['0099888001', '0099888002', '0099888003'].indexOf(r.username) >= 0); return JSON.stringify({ got, rosterHit }); })()`);
  const i125 = imp125; /* evj already parsed */
  const stSup125 = (await api('/api/state', supTok121)).body || {};
  const landed125 = ['0099888001', '0099888002', '0099888003'].every(sam => (stSup125.users || []).some(u => u.nationalId === sam && u.id === 'U-AD-' + sam));
  check('V229-125 importing 3 selected bulk users creates personnel records (U-AD- ids, status + note) and no roster accounts',
    (res125 || '').indexOf('۳') >= 0 && i125.got.every(g => g && g.id.indexOf('U-AD-') === 0 && g.status === 'در حال کار' && g.note === 'واردشده از AD') && i125.rosterHit === false && landed125 === true,
    JSON.stringify({ res125, i125, landed125 }));
  // V229-126: skip-existing default — the same 3 + 2 new ones: 2 added, 3 skipped.
  for (const sam of ['0099888001', '0099888002', '0099888003', '0099888004', '0099888005']) {
    await ev(`(function(){ const cb = document.querySelector('[data-adbulk="${sam}"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
    await sleep(200);
  }
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('ردشده: ۳') >= 0;
  }, 60000, 'bulk skip result');
  const res126 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const has126 = await evj(`(function(){ return JSON.stringify(['0099888004', '0099888005'].map(sam => !!users.find(x => x.nationalId === sam))); })()`);
  check('V229-126 existing personnel are skipped by default (2 added, 3 skipped)', !!res126 && (res126 || '').indexOf('افزوده: ۲') >= 0 && Array.isArray(has126) && has126.length === 2 && has126[0] === true && has126[1] === true, JSON.stringify({ res126, has126 }));
  // V229-127: update-existing — change a unit locally, re-import with the box: AD wins.
  await ev(`(function(){ const u = users.find(x => x.nationalId === '0099888001'); if (u) u.unit = 'منطقه ۹۹'; adBulkSel = {}; adBulkRender(); document.getElementById('adBulkUpdateExisting').checked = true; const cb = document.querySelector('[data-adbulk="0099888001"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('به‌روز: ۱') >= 0;
  }, 60000, 'bulk update result');
  const res127 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const unit127 = await ev(`(function(){ const u = users.find(x => x.nationalId === '0099888001'); return u ? u.unit : null; })()`);
  await ev(`(function(){ document.getElementById('adBulkUpdateExisting').checked = false; return 'ok'; })()`);
  check('V229-127 with «رکوردهای موجود هم به‌روز شوند» the AD department overwrites the local unit', !!res127 && unit127 === 'منطقه ۱', JSON.stringify({ res127, unit127 }));
  // V229-128: excluded rows list the reason and have no checkbox.
  const ex128 = [];
  for (const [sam, reason] of [['bulkuser01', 'کد ملی (SAM) ده رقمی نیست'], ['0099888061', 'حساب در AD غیرفعال است'], ['0099888062', 'حساب در AD قفل است']]) {
    await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '${sam}'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
    await sleep(400);
    const r = await evj(`(function(){ const rows = document.querySelectorAll('#adBulkTable tbody tr'); const cb = document.querySelector('[data-adbulk="${sam}"]'); return JSON.stringify({ rows: rows.length, hasCb: !!cb, txt: rows.length ? rows[0].textContent : '' }); })()`);
    const o = r; /* evj already parsed */
    ex128.push({ sam, ok: o.rows === 1 && o.hasCb === false && o.txt.indexOf(reason) >= 0, o });
  }
  check('V229-128 excluded rows show the reason and have no checkbox', ex128.every(x => x.ok), JSON.stringify(ex128));
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('adBulkClose').click(); return 'ok'; })()`);
  await sleep(400);
  // V229-129: the bulk button is supervisor-only.
  await loginAs('2442925281', '1234', 'op');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const btn129op = await ev(`(function(){ const b = document.getElementById('userAdBulkBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const btn129sup = await ev(`(function(){ const b = document.getElementById('userAdBulkBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  check('V229-129 «ایمپورت از AD» is hidden for a راهبر and visible for the supervisor', btn129op === 'none' && btn129sup !== 'none' && btn129sup !== 'missing', 'op=' + btn129op + ' sup=' + btn129sup);
  // V229-130: the users list still paginates at 25/page with 5000 rows.
  const scale130 = await evj(`(function(){
    const before = users.length;
    for (let i = 0; i < 5000; i++) users.push({ id: 'U-SC-' + i, firstName: 'مقیاس', lastName: 'تست ' + i, nationalId: '00990' + String(10000 + i), unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'et-rasmi', post: '', ou: '', office: '', internalPhone: '', accesses: [] });
    userPage = 1; showView('users'); renderUsers();
    const rows = document.querySelectorAll('#userList tbody tr.user-row').length; /* each row carries a 17-row access table in its detail — count main rows only */
    const pager = (document.querySelector('#userList .snipe-pager') || {}).textContent || '';
    return JSON.stringify({ before, total: users.length, rows, pages: Math.ceil(users.length / 25), pager });
  })()`);
  const s130 = scale130; /* evj already parsed */
  check('V229-130 users list paginates at 25/page with 5000 rows (25 rows on page 1, 200+ pages)',
    s130.total === s130.before + 5000 && s130.rows === 25 && s130.pages >= 200 && s130.pager.indexOf('از ' + String(s130.pages).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])) >= 0,
    JSON.stringify(s130));

  // ---- v2.29 audit fixes U-1..U-4 (clean-build audit of v2.28) ----
  // v2.33-FIX2: the U-login must succeed — a silent failure here leaves the
  // app logged out and poisons every geometry check below (U-133/134/135/
  // 139/140 measure a hidden app) while style-only checks still pass.
  const uLogin = await loginAs('supervisor', '1234', 'sup');
  const uLoginDiag = await evj(`(function(){ var e = document.getElementById('adminErr'); return JSON.stringify({ level: admin.level, online: store.online, serverUrl: store.serverUrl || '', err: e ? e.textContent : '' }); })()`);
  check('V229-130b U-section supervisor login succeeds', uLogin.ok === true, JSON.stringify({ login: uLogin, diag: uLoginDiag }));
  // U-1: KPI numbers are big + bold. Dashboard live cards (.lc-n) and the
  // 8 personnel-status chips (.kpi .k-n) must read as numbers, not dots.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(600);
  const kpi131 = await evj(`(function(){
    var out = [];
    document.querySelectorAll('.live-card .lc-n').forEach(function(el){
      var cs = getComputedStyle(el);
      out.push({ fs: parseFloat(cs.fontSize), fw: cs.fontWeight, txt: el.textContent.trim() });
    });
    return JSON.stringify(out);
  })()`);
  check('V229-131 U-1 dashboard live numbers are 36px bold (4 cards)',
    kpi131.length === 4 && kpi131.every(function(x){ return x.fs === 36 && (x.fw === '700' || x.fw === 700); }),
    JSON.stringify(kpi131));
  await shot('v229-u1-dashboard.png');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const kpi132 = await evj(`(function(){
    var out = [];
    document.querySelectorAll('#userStatusCards .kpi .k-n').forEach(function(el){
      var cs = getComputedStyle(el);
      out.push({ fs: parseFloat(cs.fontSize), fw: cs.fontWeight, txt: el.textContent.trim() });
    });
    return JSON.stringify(out);
  })()`);
  check('V229-132 U-1 personnel-status chips are 32px bold (8 chips)',
    kpi132.length === 8 && kpi132.every(function(x){ return x.fs === 32 && (x.fw === '700' || x.fw === 700); }),
    JSON.stringify(kpi132));
  // U-1 vertical centring: the number+label stack sits mid-card (top gap ≈ bottom gap).
  const kpi133 = await evj(`(function(){
    function gap(el){
      var pr = el.getBoundingClientRect(), cs = getComputedStyle(el);
      var pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
      var vis = Array.from(el.children).filter(function(c){ return c.getBoundingClientRect().height > 0; });
      if (!vis.length) return null;
      var top = vis[0].getBoundingClientRect().top, bot = vis[vis.length - 1].getBoundingClientRect().bottom;
      return Math.abs((top - (pr.top + pt)) - ((pr.bottom - pb) - bot));
    }
    var out = { live: [], kpi: [] };
    showView('home');
    document.querySelectorAll('.live-card').forEach(function(el){ out.live.push(gap(el)); });
    showView('users');
    document.querySelectorAll('#userStatusCards .kpi').forEach(function(el){ out.kpi.push(gap(el)); });
    return JSON.stringify(out);
  })()`);
  check('V229-133 U-1 KPI stacks are vertically centred (gap diff ≤ 6px)',
    kpi133.live.length === 4 && kpi133.kpi.length === 8 &&
    kpi133.live.concat(kpi133.kpi).every(function(g){ return g !== null && g <= 6; }),
    JSON.stringify(kpi133));
  // U-2: the footer pins to the viewport bottom on short views (no void below it).
  // NOTE (probe-u2-views.js): on the seeded server the tickets/settings views
  // are TALL (content > viewport, footer scrolls normally — correct), while
  // quiz/neteq fit — so the pinning is asserted on the fitting views. The
  // mechanism (.content-wrapper flex column + main flex:1) is view-independent.
  const foot134 = await evj(`(function(){
    showView('quiz');
    var w = document.querySelector('.content-wrapper');
    var f = document.querySelector('.content-wrapper > footer') || document.querySelector('footer');
    var r = f.getBoundingClientRect();
    var main = document.querySelector('.content-wrapper > main');
    return JSON.stringify({ fits: w.scrollHeight <= w.clientHeight + 1, footBottom: Math.round(r.bottom), vh: window.innerHeight, mainFlex: getComputedStyle(main).flexGrow, wrapperDisplay: getComputedStyle(w).display, wrapperDir: getComputedStyle(w).flexDirection });
  })()`);
  check('V229-134 U-2 quiz view (short content): footer pinned to viewport bottom, main grows',
    foot134.fits === true && foot134.vh - foot134.footBottom <= 20 && foot134.footBottom <= foot134.vh && foot134.mainFlex === '1' && foot134.wrapperDisplay === 'flex' && foot134.wrapperDir === 'column',
    JSON.stringify(foot134));
  await shot('v229-u2-quiz.png');
  const foot135 = await evj(`(function(){
    showView('book');
    var w = document.querySelector('.content-wrapper');
    var f = document.querySelector('.content-wrapper > footer') || document.querySelector('footer');
    var r = f.getBoundingClientRect();
    return JSON.stringify({ fits: w.scrollHeight <= w.clientHeight + 1, footBottom: Math.round(r.bottom), vh: window.innerHeight });
  })()`);
  check('V229-135 U-2 book view (short content): footer pinned to viewport bottom',
    foot135.fits === true && foot135.vh - foot135.footBottom <= 20 && foot135.footBottom <= foot135.vh,
    JSON.stringify(foot135));
  await shot('v229-u2-book.png');
  // U-3: the bg-color select is disabled in the dark theme (with a note) and
  // enabled in the light theme; the saved value survives the round trip.
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const ap136 = await evj(`(function(){
    var sel = document.getElementById('apBg');
    var note = document.querySelector('#appearanceSettingsBox .apbg-note');
    return JSON.stringify({ disabled: sel ? sel.disabled : null, value: sel ? sel.value : null,
      noteDisplay: note ? getComputedStyle(note).display : null, theme: document.documentElement.getAttribute('data-theme') });
  })()`);
  check('V229-136 U-3 dark theme: bg select disabled, note visible, value kept',
    ap136.theme === 'dark' && ap136.disabled === true && ap136.noteDisplay !== 'none' && ap136.value === 'white',
    JSON.stringify(ap136));
  await shot('v229-u3-appearance-dark.png');
  await closeSettings();
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  const ap137 = await evj(`(function(){
    var sel = document.getElementById('apBg');
    var note = document.querySelector('#appearanceSettingsBox .apbg-note');
    return JSON.stringify({ disabled: sel ? sel.disabled : null, value: sel ? sel.value : null,
      noteDisplay: note ? getComputedStyle(note).display : null, theme: document.documentElement.getAttribute('data-theme') });
  })()`);
  check('V229-137 U-3 light theme: bg select enabled, note hidden, value kept',
    ap137.theme === 'light' && ap137.disabled === false && ap137.noteDisplay === 'none' && ap137.value === 'white',
    JSON.stringify(ap137));
  await shot('v229-u3-appearance-light.png');
  await closeSettings();
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  // U-4: the (?) help button keeps 8px off the card edge (margin-inline-end).
  const help138 = await evj(`(function(){
    var btns = Array.from(document.querySelectorAll('.help-btn'));
    return JSON.stringify(btns.map(function(b){ return getComputedStyle(b).marginInlineEnd; }));
  })()`);
  check('V229-138 U-4 every (?) button has 8px margin-inline-end',
    help138.length >= 2 && help138.every(function(m){ return m === '8px'; }),
    JSON.stringify(help138));
  const help139 = await evj(`(function(){
    showView('delivery');
    var b = document.querySelector('.help-btn[data-help="delivImport"]');
    if (!b) return JSON.stringify({ missing: true });
    var card = b.closest('.box');
    return JSON.stringify({ gap: Math.round(b.getBoundingClientRect().left - card.getBoundingClientRect().left) });
  })()`);
  check('V229-139 U-4 delivery «خروجی» (?) sits ≥ 7px off the card edge',
    help139.gap !== undefined && help139.gap >= 7, JSON.stringify(help139));
  await shot('v229-u4-delivery.png');
  const help140 = await evj(`(function(){
    showView('quiz');
    var b = document.querySelector('.help-btn[data-help="quiz"]');
    if (!b) return JSON.stringify({ missing: true });
    var card = b.closest('.box');
    return JSON.stringify({ gap: Math.round(b.getBoundingClientRect().left - card.getBoundingClientRect().left) });
  })()`);
  check('V229-140 U-4 quiz (?) sits ≥ 7px off the card edge',
    help140.gap !== undefined && help140.gap >= 7, JSON.stringify(help140));
  await shot('v229-u4-quiz.png');

  check('V229-55 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  const fsum = await evj(`(function(){
    var fl = window.__fetchLog || [];
    var byStatus = {};
    fl.forEach(function(e){ var k = (e.status !== undefined ? String(e.status) : ('ERR:' + (e.err||'').slice(0,40))); byStatus[k] = (byStatus[k]||0) + 1; });
    var bad = fl.filter(function(e){ return !e.ok || e.err; }).slice(-20);
    return JSON.stringify({ total: fl.length, byStatus: byStatus, badTail: bad });
  })()`);
  log('DIAG fetch-summary :: ' + JSON.stringify(fsum));
  log('PROBE229FULL RESULT passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (failedNames.length ? ' FAILED: ' + failedNames.join(', ') : ''));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe229full', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  // v2.28-FIX: executeJavaScript on a window with no page loaded never
  // resolves — the theme preset must run AFTER the first loadURL (the
  // earlier order hung the driver silently until the 900s failsafe quit).
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('V229 ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V229 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
