// check-v220.js — v2.20: departments (اداره‌ها) + fine-grained per-person
// permissions (دسترسی‌های ریز) + roster card rename + server/system
// coordination row (item 1).
// - Departments: a reference collection (like roles) seeded with the two
//   defaults («اداره سخت‌افزار و شبکه», «اداره نرم‌افزار»); the supervisor
//   adds/edits/deletes them from the settings «کارشناسان و راهبرها» card
//   (manager with edit dialog + sub-department parent; delete refused
//   while members or sub-departments exist). Supervisor-only write.
// - Fine-grained perms: three keys (servers.manage, tickets.manage,
//   projects.create) per roster entry; defaults follow the role (op/net
//   may manage servers/tickets and create projects, sw/guest may not
//   create projects); a deny blocks the write server-side (403 on
//   /api/records, server-wins on whole-state POST), not just the button.
// - Rename: the «لیست راهبرها» card is now «کارشناسان و راهبرها»
//   (button «افزودن کارشناس و راهبر»); the role name «راهبر» stays.
//   Exception (deliberate): the login error string «چنین نام کاربری‌ای
//   در لیست راهبرها نیست» is unchanged — check-v212 asserts it.
// - Coordination (item 1): every server/system card shows a «هماهنگی»
//   row — systems: «مدیریت سامانه: کارشناس نرم‌افزار (…)»; servers:
//   «هماهنگی مشترک: کارشناس نرم‌افزار (…) + کارشناس سخت‌افزار و شبکه (…)»
//   (names from the roster, both roles see it).
// - The test fixture assigns 1753895707/3640751744 to dept-hw-net and
//   3033414540/2152417372 to dept-sw (driver/test-roster-14.json).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v220'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.74 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v220-console.log';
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
    // v2.40-FIX-LOGIN-DLG (V220-41): requireAdmin() awaits admin.syncWithServer()
    // before opening the dialog; under load the sync takes seconds, so the
    // dialog is not open after a fixed 600ms sleep and the fill misses it
    // ('nodlg') — the login never submits and the 20s waitFor times out with
    // an empty error while the dialog sits open (probe: dlgOpen:true,
    // hasUser:true, err:""). Wait for the dialog to actually open (or the
    // level already being the target) instead of sleeping a fixed 600ms.
    await waitFor(async () => {
      const d = await evj(`(function(){ var dd=document.getElementById('adminDlg'); return JSON.stringify({open: dd ? !!dd.open : false, level: admin.level}); })()`);
      return d.open === true || d.level === (level || 'op');
    }, 15000, 'login dialog opens for ' + user);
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
async function serverDepartments(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'departments').map(x => x.data);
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
  if (!SRV) { check('V220-0 SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V220-1 built HTML shows v3.74', built.indexOf('v3.74 • شبکه‌ای') >= 0);
  check('V220-2 built HTML has the departments + perms code', built.indexOf('renderDepartmentsMgr') >= 0 && built.indexOf('DEPARTMENT_SEED') >= 0 && built.indexOf('PERM_CATALOG') >= 0 && built.indexOf('canManageServers') >= 0 && built.indexOf('serverCoordinationText') >= 0 && built.indexOf('v2.20-DEPT') >= 0);

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V220-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V220-4 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V220-5 footer + sidebar show v2.40', ver.side.indexOf('v3.74') >= 0 && ver.foot.indexOf('v3.74') >= 0, JSON.stringify(ver));

  // ---- v2.28: no pilot rebuild — the test roster is pulled, not rebuilt ----
  await openRosterSettings();
  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the client pulled them on login. Wait for the pull. ----
  const rosterPulled = await waitFor(async () => {
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'client roster pulled (14)');
  check('V220-6 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);
  let roster = await serverRoster(supTok);
  check('V220-7 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length);
  const byUser = {};
  roster.forEach(r => { byUser[r.username || r.id] = r; });
  check('V220-8 fixture assigns departments (net→hw-net, sw→sw)', byUser['1753895707'] && byUser['1753895707'].departmentId === 'dept-hw-net' && byUser['3640751744'] && byUser['3640751744'].departmentId === 'dept-hw-net' && byUser['3033414540'] && byUser['3033414540'].departmentId === 'dept-sw' && byUser['2152417372'] && byUser['2152417372'].departmentId === 'dept-sw' && (!byUser['1149495006'].departmentId), JSON.stringify(roster.map(r => [r.username, r.departmentId || ''])));

  // ---- departments seed (client) ----
  const seedOk = await waitFor(async () => {
    const d = await evj(`(function(){ return JSON.stringify({ n: (typeof departments !== 'undefined' ? departments.length : -1), names: (typeof departments !== 'undefined' ? departments.map(x => x.name) : []) }); })()`);
    return d.n === 2;
  }, 10000, 'departments seed');
  const seed = await evj(`(function(){ return JSON.stringify((typeof departments !== 'undefined' ? departments : []).map(x => ({ id: x.id, name: x.name, parentId: x.parentId || '' }))); })()`);
  check('V220-9 departments seeded with the two defaults', seedOk && seed.length === 2 && seed.some(x => x.id === 'dept-hw-net' && x.name === 'اداره سخت‌افزار و شبکه') && seed.some(x => x.id === 'dept-sw' && x.name === 'اداره نرم‌افزار'), JSON.stringify(seed));

  // ---- rename (items 7/8) + departments manager (item 9) ----
  const rename = await evj(`(function(){
    var h4s = Array.from(document.querySelectorAll('#view-settings h4')).map(h => h.textContent);
    var btn = document.getElementById('adminAddBtn');
    var ph = document.getElementById('adminNewName');
    var body = document.body.textContent;
    return JSON.stringify({ h4: h4s, btn: btn ? btn.textContent : '', ph: ph ? ph.placeholder : '', gridTitle: body.indexOf('کارشناسان، راهبرها و نقش‌ها') >= 0, oldCard: h4s.some(t => t.indexOf('لیست راهبرها') >= 0 && t.indexOf('کارشناسان') < 0) });
  })()`);
  check('V220-10 card renamed to «کارشناسان و راهبرها»', rename.h4.some(t => t.indexOf('کارشناسان و راهبرها') >= 0) && rename.oldCard === false, JSON.stringify(rename.h4));
  check('V220-11 button + placeholder renamed («افزودن کارشناس و راهبر» / live search)', rename.btn.indexOf('افزودن کارشناس و راهبر') >= 0 && rename.ph.indexOf('جست‌وجوی پرسنل') >= 0, JSON.stringify({ btn: rename.btn, ph: rename.ph }));
  check('V220-12 settings grid card is «کارشناسان، راهبرها و نقش‌ها»', rename.gridTitle === true);
  const mgr = await evj(`(function(){
    var el = document.getElementById('departmentsMgr');
    var rows = el ? el.querySelectorAll('.mgr-row').length : -1;
    var addBtn = !!document.getElementById('deptAddBtn');
    return JSON.stringify({ rows: rows, addBtn: addBtn, text: el ? el.textContent : '' });
  })()`);
  check('V220-13 departments manager shows the two seed departments', mgr.rows === 2 && mgr.addBtn === true && mgr.text.indexOf('اداره سخت‌افزار و شبکه') >= 0 && mgr.text.indexOf('اداره نرم‌افزار') >= 0, JSON.stringify(mgr));

  // ---- add a sub-department from the UI ----
  await ev(`(function(){ document.getElementById('deptAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('toast').textContent = ''; /* v2.24: clear stale toast text — toast() hides after 2600ms but leaves textContent, so the waitFor below would pass on the previous save's toast */
    document.getElementById('deptName').value = 'واحد فیبر نوری';
    document.getElementById('deptParent').value = 'dept-hw-net';
    document.getElementById('deptSave').click();
    return 'ok'; })()`);
  const deptSaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'department save toast');
  check('V220-14 sub-department «واحد فیبر نوری» added (save toast)', deptSaved);
  await sleep(800);
  const mgr2 = await evj(`(function(){
    var el = document.getElementById('departmentsMgr');
    return JSON.stringify({ rows: el ? el.querySelectorAll('.mgr-row').length : -1, n: departments.length, sub: departments.find(d => d.name === 'واحد فیبر نوری') || null });
  })()`);
  check('V220-15 manager now has 3 rows; sub-department has the hw-net parent', mgr2.rows === 3 && mgr2.n === 3 && !!mgr2.sub && mgr2.sub.parentId === 'dept-hw-net', JSON.stringify(mgr2));
  const srvDepts = await serverDepartments(supTok);
  check('V220-16 new department reached the server (records pull)', srvDepts.length === 3 && srvDepts.some(d => d.name === 'واحد فیبر نوری' && d.parentId === 'dept-hw-net'), 'n=' + srvDepts.length);
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v220-departments-mgr.png');
  win.setSize(W, H);
  await sleep(500);

  // ---- delete refused while in use ----
  await ev(`(function(){ var b = document.querySelector('[data-ddel="dept-hw-net"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(900);
  const refuseTx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
  check('V220-17 delete of an in-use department refused (toast, still 3)', refuseTx.indexOf('نمی‌شود حذف کرد') >= 0 && refuseTx.indexOf('اداره سخت‌افزار و شبکه') >= 0, refuseTx);
  const still3 = await evj(`(function(){ return JSON.stringify({ n: departments.length }); })()`);
  check('V220-18 refused delete leaves 3 departments', still3.n === 3);

  // ---- roster row: department select + fine-grained perms (sup) ----
  await ev(`(function(){ pickRosterEntry('3033414540'); return 'ok'; })()`);
  await sleep(700);
  const rowSw1 = await evj(`(function(){
    var row = document.querySelector('[data-roster-row="3033414540"]');
    if (!row) return JSON.stringify({ hasRow: false });
    var sel = row.querySelector('.roster-dept');
    var perms = Array.from(row.querySelectorAll('.roster-perm')).map(c => ({ k: c.value, checked: !!c.checked }));
    return JSON.stringify({ hasRow: true, deptVal: sel ? sel.value : null, deptOpts: sel ? sel.options.length : 0, perms: perms });
  })()`);
  check('V220-19 3033414540 row: department select (dept-sw) + 3 perms checkboxes', rowSw1.hasRow === true && rowSw1.deptVal === 'dept-sw' && rowSw1.deptOpts === 4 && rowSw1.perms.length === 3, JSON.stringify(rowSw1));
  check('V220-20 3033414540 perms defaults: servers/tickets allowed, projects.create not', rowSw1.perms.some(p => p.k === 'servers.manage' && p.checked) && rowSw1.perms.some(p => p.k === 'tickets.manage' && p.checked) && rowSw1.perms.some(p => p.k === 'projects.create' && !p.checked), JSON.stringify(rowSw1.perms));
  // Deny servers.manage for 3033414540.
  await ev(`(function(){ document.getElementById('toast').textContent = ''; var row = document.querySelector('[data-roster-row="3033414540"]'); var cb = row ? row.querySelector('.roster-perm[value="servers.manage"]') : null; if (cb) cb.checked = false; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const denySaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, '3033414540 deny save toast');
  check('V220-21 supervisor denies servers.manage for 3033414540 (save toast)', denySaved);
  await sleep(800);
  roster = await serverRoster(supTok);
  const sw1Entry = roster.find(r => r.username === '3033414540');
  check('V220-22 server roster has permDeny=[servers.manage] for 3033414540', !!sw1Entry && Array.isArray(sw1Entry.permDeny) && sw1Entry.permDeny.indexOf('servers.manage') >= 0, JSON.stringify(sw1Entry));
  // Grant projects.create to 2152417372.
  await ev(`(function(){ pickRosterEntry('2152417372'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('toast').textContent = ''; var row = document.querySelector('[data-roster-row="2152417372"]'); var cb = row ? row.querySelector('.roster-perm[value="projects.create"]') : null; if (cb) cb.checked = true; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantSaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, '2152417372 grant save toast');
  check('V220-23 supervisor grants projects.create to 2152417372 (save toast)', grantSaved);
  await sleep(800);
  roster = await serverRoster(supTok);
  const sw2Entry = roster.find(r => r.username === '2152417372');
  check('V220-24 server roster has permGrant=[projects.create] for 2152417372', !!sw2Entry && Array.isArray(sw2Entry.permGrant) && sw2Entry.permGrant.indexOf('projects.create') >= 0, JSON.stringify(sw2Entry));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v220-roster-perms.png');
  win.setSize(W, H);
  await sleep(500);
  await closeSettings();

  // ---- 3033414540 (servers.manage denied): UI gate + raw API 403 + project gate ----
  const sw1 = await loginAs('3033414540', '1234', 'op');
  check('V220-25 3033414540 login (denied)', sw1.level === 'op' && sw1.accountId === '3033414540', JSON.stringify(sw1));
  const sw1Tok = sw1.token || '';
  const sw1Gates = await evj(`(function(){ return JSON.stringify({ srv: canManageServers(), tick: canManageTickets(), proj: canCreateProject() }); })()`);
  check('V220-26 3033414540 mirrors: servers denied, tickets allowed, projects denied', sw1Gates.srv === false && sw1Gates.tick === true && sw1Gates.proj === false, JSON.stringify(sw1Gates));
  await ev(`(function(){ document.getElementById('serverAddBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const denyToast = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
  check('V220-27 3033414540 «ثبت سرور/سامانه» blocked with a denial toast', denyToast.indexOf('مدیریت سرورها و سامانه‌ها برای شما مجاز نیست') >= 0, denyToast);
  const srvId = await evj(`(function(){ var s = servers[servers.length - 1]; return JSON.stringify({ id: s ? s.id : '', rec: s || null }); })()`);
  const rawSrv = await api('/api/records', sw1Tok, { token: sw1Tok, records: [{ collection: 'servers', id: srvId.id, data: Object.assign({}, srvId.rec, { name: (srvId.rec.name || '') + ' (ویرایش)' }), baseVersion: 0 }] });
  check('V220-28 3033414540 raw API server write rejected (403)', rawSrv.status === 403, 'status=' + rawSrv.status + ' ' + JSON.stringify(rawSrv.body));
  const rawProjDeny = await api('/api/records', sw1Tok, { token: sw1Tok, records: [{ collection: 'projects', id: 'P-V220-DENIED', data: { id: 'P-V220-DENIED', name: 'پروژه تستی (ردشده)', memberIds: [] }, baseVersion: 0 }] });
  check('V220-29 3033414540 raw API project create rejected (403)', rawProjDeny.status === 403, 'status=' + rawProjDeny.status + ' ' + JSON.stringify(rawProjDeny.body));
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const tickOpen = await evj(`(function(){ var dr = document.getElementById('ticketDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
  check('V220-30 3033414540 ticket creation still allowed (drawer opens)', tickOpen.open === true, JSON.stringify(tickOpen));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);
  // Coordination row is visible to 3033414540 too.
  const coordSw1 = await evj(`(function(){
    var s = servers.find(x => x.kind === 'server');
    if (!s) return JSON.stringify({ none: true });
    openServerDetail(s.id);
    var body = document.getElementById('serverDetailBody');
    return JSON.stringify({ open: currentServerId === s.id, text: body ? body.textContent : '' });
  })()`);
  check('V220-31 3033414540 sees the coordination row on a server card', coordSw1.open === true && coordSw1.text.indexOf('هماهنگی مشترک: کارشناس نرم‌افزار') >= 0 && coordSw1.text.indexOf('کارشناس سخت‌افزار و شبکه') >= 0, JSON.stringify(coordSw1));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);

  // ---- 2152417372 (projects.create granted): create allowed, server write allowed ----
  const sw2 = await loginAs('2152417372', '1234', 'op');
  check('V220-32 2152417372 login (granted)', sw2.level === 'op' && sw2.accountId === '2152417372', JSON.stringify(sw2));
  const sw2Tok = sw2.token || '';
  const sw2Gates = await evj(`(function(){ return JSON.stringify({ srv: canManageServers(), tick: canManageTickets(), proj: canCreateProject() }); })()`);
  check('V220-33 2152417372 mirrors: all three allowed', sw2Gates.srv === true && sw2Gates.tick === true && sw2Gates.proj === true, JSON.stringify(sw2Gates));
  const rawProjOk = await api('/api/records', sw2Tok, { token: sw2Tok, records: [{ collection: 'projects', id: 'P-V220-OK', data: { id: 'P-V220-OK', name: 'پروژه تستی v220', memberIds: [] }, baseVersion: 0 }] });
  check('V220-34 2152417372 raw API project create accepted (200, applied)', rawProjOk.status === 200 && (rawProjOk.body.applied || []).indexOf('projects:P-V220-OK') >= 0, 'status=' + rawProjOk.status + ' ' + JSON.stringify(rawProjOk.body));
  const rawSrvOk = await api('/api/records', sw2Tok, { token: sw2Tok, records: [{ collection: 'servers', id: 'SV-V220-NEW', data: { id: 'SV-V220-NEW', kind: 'server', name: 'سرور تستی v220', host: '', port: 0 }, baseVersion: 0 }] });
  check('V220-35 2152417372 raw API server create accepted (200, applied)', rawSrvOk.status === 200 && (rawSrvOk.body.applied || []).indexOf('servers:SV-V220-NEW') >= 0, 'status=' + rawSrvOk.status + ' ' + JSON.stringify(rawSrvOk.body));

  // ---- coordination row (item 1), as supervisor ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V220-36 supervisor re-login for coordination', sup2.level === 'sup', JSON.stringify(sup2));
  const coordSrv = await evj(`(function(){
    var s = servers.find(x => x.kind === 'server');
    if (!s) return JSON.stringify({ none: true });
    openServerDetail(s.id);
    var body = document.getElementById('serverDetailBody');
    return JSON.stringify({ open: currentServerId === s.id, text: body ? body.textContent : '' });
  })()`);
  check('V220-37 server card coordination row (joint, both expert names)', coordSrv.open === true && coordSrv.text.indexOf('هماهنگی مشترک: کارشناس نرم‌افزار (آرش نظری، جواد کاظمی) + کارشناس سخت‌افزار و شبکه (مریم رستمی، الهه زارعی)') >= 0, JSON.stringify(coordSrv));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);
  const coordSys = await evj(`(function(){
    var s = servers.find(x => x.kind === 'system');
    if (!s) return JSON.stringify({ none: true });
    openServerDetail(s.id);
    var body = document.getElementById('serverDetailBody');
    return JSON.stringify({ open: currentServerId === s.id, text: body ? body.textContent : '' });
  })()`);
  check('V220-38 system card coordination row (software expert manages)', coordSys.open === true && coordSys.text.indexOf('مدیریت سامانه: کارشناس نرم‌افزار (آرش نظری، جواد کاظمی)') >= 0, JSON.stringify(coordSys));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v220-server-coordination.png');
  win.setSize(W, H);
  await sleep(500);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);

  // ---- round-trip: server state + fresh page load ----
  const srvDepts2 = await serverDepartments(supTok);
  check('V220-39 server still has 3 departments after all the flows', srvDepts2.length === 3, 'n=' + srvDepts2.length);
  roster = await serverRoster(supTok);
  const sw1b = roster.find(r => r.username === '3033414540');
  const sw2b = roster.find(r => r.username === '2152417372');
  check('V220-40 server roster keeps the perms (deny + grant) after all the flows', !!sw1b && (sw1b.permDeny || []).indexOf('servers.manage') >= 0 && !!sw2b && (sw2b.permGrant || []).indexOf('projects.create') >= 0, JSON.stringify([sw1b, sw2b]));
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V220-41 supervisor login after reload', sup3.level === 'sup', JSON.stringify(sup3));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const afterReload = await evj(`(function(){ return JSON.stringify({ n: (typeof departments !== 'undefined' ? departments.length : -1), sub: !!(typeof departments !== 'undefined' && departments.find(d => d.name === 'واحد فیبر نوری')) }); })()`);
  check('V220-42 fresh load still has 3 departments incl. the sub-department', afterReload.n === 3 && afterReload.sub === true, JSON.stringify(afterReload));

  // ---- deliberate exception: the login error string is unchanged ----
  check('V220-43 login error string kept («در لیست راهبرها» — check-v212 asserts it)', built.indexOf('چنین نام کاربری‌ای در لیست راهبرها نیست') >= 0);

  log('V220 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('V220 ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
