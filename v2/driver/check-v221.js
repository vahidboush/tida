// check-v221.js — v2.21 «سرورها، سامانه‌ها و وب‌سرویس‌ها»:
// - Item 3: web servers as a third kind (server/system/webserver) — same
//   capabilities: kind filter + KPI, list row, detail card, hosted systems,
//   export + unified report.
// - Item 5: SSL expiry + contract start/end on systems/web servers
//   (date inputs, status text, expiring-SSL badge in the list, export
//   columns, unified-report columns).
// - Item 6: resource-increase requests on the server form — filed by a
//   software expert (contractor request) -> routed ticket (origin resreq)
//   to a hardware expert -> approve/reject with a note; the decision
//   resolves the ticket. The request lives on the server record.
// - Item 2: setup projects (server/system rollout) — a software expert
//   may create one without the general projects.create grant (server-side
//   gate + kind lock); target server, contractor, linked ticket, declared
//   resources (software/hardware/versions/Windows/Linux).
// - Item 14: settings become the full-page «پنل تنظیمات» (#view-settings);
//   the old #serverDlg is gone; every setting stays.
// - Item 15: login busy state — «در حال ورود…» + locked form while the
//   cache derives and the store syncs; a wrong password reopens the form.
// - Item 16: always-live page — /api/health returns appVersion, the app
//   page is served no-store, the client polls and shows an update banner.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v221'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.14 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v221-console.log';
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
      /* v2.95-AUDIT: buf += c decodes each TCP chunk separately, so a
         multi-byte char split across chunks corrupts (V221-13: 'وب‌سرور تست'
         arrived as 'وب‌سرور تس��'); collect Buffers and decode once. */
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks).toString('utf8');
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
function rawGet(path) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET' }, (res) => {
      const chunks = []; /* v2.95-AUDIT: same chunk-split UTF-8 fix as api() */
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', e => resolve({ status: 0, headers: {}, body: String(e) }));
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
async function serverRoster(token) {
  const r = await api('/api/admin/roster', token);
  return (r.body && r.body.roster) || [];
}
async function serverTickets(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'tickets').map(x => x.data);
}
async function serverProjects(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'projects').map(x => x.data);
}
async function serverServers(token) {
  const r = await api('/api/records?since=0', token);
  const recs = (r.body && r.body.records) || [];
  return recs.filter(x => x.collection === 'servers').map(x => x.data);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V221-0 SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V221-1 built HTML shows v3.14', built.indexOf('v3.14 • شبکه‌ای') >= 0);
  check('V221-2 built HTML has the v2.23 code (webserver/SSL/resreq/setup/panel/busy/live)', built.indexOf('serverKindFa') >= 0 && built.indexOf('sslExpiry') >= 0 && built.indexOf('renderResourceRequests') >= 0 && built.indexOf('canCreateSetupProject') >= 0 && built.indexOf('view-settings') >= 0 && built.indexOf('setLoginBusy') >= 0 && built.indexOf('checkAppVersion') >= 0 && built.indexOf('updateBanner') >= 0);

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V221-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V221-4 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V221-5 footer + sidebar show v2.40', ver.side.indexOf('v3.14') >= 0 && ver.foot.indexOf('v3.14') >= 0, JSON.stringify(ver));

  // ---- v2.28: no pilot rebuild — the test roster is pulled, not rebuilt ----
  await openRosterSettings();
  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the client pulled them on login. Wait for the pull. ----
  const rosterPulled = await waitFor(async () => {
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'client roster pulled (14)');
  check('V221-6 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);
  let roster = await serverRoster(supTok);
  check('V221-7 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length);

  // ---- item 3+5: create a web server with SSL + contract from the UI ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('serverAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const formOk = await evj(`(function(){
    document.getElementById('sName').value = 'وب‌سرور تست';
    var k = document.getElementById('sKind'); k.value = 'webserver'; k.dispatchEvent(new Event('change'));
    document.getElementById('sHost').value = '192.168.1.50';
    var ssl = document.getElementById('sSslExpiry'), cs = document.getElementById('sContractStart'), ce = document.getElementById('sContractEnd');
    setJalaliInput(ssl, '2026-12-20'); setJalaliInput(cs, '2026-11-01'); setJalaliInput(ce, '2027-11-01');
    var rowVis = Array.from(document.querySelectorAll('.ssl-contract-field')).every(l => l.style.display !== 'none');
    return JSON.stringify({ sslRow: rowVis, sslVal: jalaliInputISO(ssl), ceVal: jalaliInputISO(ce), sslDisp: ssl.value, ceDisp: ce.value });
  })()`);
  check('V221-8 webserver form shows the SSL/contract row', formOk.sslRow === true && formOk.sslVal === '2026-12-20' && formOk.ceVal === '2027-11-01', JSON.stringify(formOk));
  await ev(`(function(){ document.getElementById('serverSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const ws = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.name === 'وب‌سرور تست'); return JSON.stringify(s || null); })()`);
  check('V221-9 web server saved with kind webserver + SSL/contract', !!ws && ws.kind === 'webserver' && ws.sslExpiry === '2026-12-20' && ws.contractStart === '2026-11-01' && ws.contractEnd === '2027-11-01', JSON.stringify(ws));
  const wsId = ws ? ws.id : '';
  const kpi = await evj(`(function(){ var els = Array.from(document.querySelectorAll('.kpi .k-l')).map(e => e.textContent); return JSON.stringify({ labels: els, hasWeb: els.some(t => t.indexOf('وب‌سرور') >= 0) }); })()`);
  check('V221-10 servers view has a «وب‌سرور» KPI', kpi.hasWeb === true, JSON.stringify(kpi.labels));
  await ev(`(function(){ openServerDetail(${J(wsId)}); return 'ok'; })()`);
  await sleep(700);
  const det = await ev(`(function(){ var b = document.getElementById('serverDetailBody'); return b ? b.textContent : ''; })()`);
  check('V221-11 detail card shows «وب‌سرور» + SSL + contract', det.indexOf('وب‌سرور') >= 0 && det.indexOf('گواهی SSL') >= 0 && det.indexOf('قرارداد') >= 0, det.slice(0, 200));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v221-webserver-detail.png');
  win.setSize(W, H);
  await sleep(500);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- a system may live on the web server ----
  await ev(`(function(){ document.getElementById('serverAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('sName').value = 'سامانه تست روی وب‌سرور';
    var k = document.getElementById('sKind'); k.value = 'system'; k.dispatchEvent(new Event('change'));
    document.getElementById('sLinkedServer').value = ${J(wsId)};
    document.getElementById('serverSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const sys = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.name === 'سامانه تست روی وب‌سرور'); return JSON.stringify(s || null); })()`);
  check('V221-12 system saved on the web server (linkedServerId)', !!sys && sys.kind === 'system' && sys.linkedServerId === wsId, JSON.stringify(sys));
  const srvOnSrv = await serverServers(supTok);
  check('V221-13 both records reached the server', srvOnSrv.some(s => s.name === 'وب‌سرور تست' && s.kind === 'webserver') && srvOnSrv.some(s => s.name === 'سامانه تست روی وب‌سرور' && s.linkedServerId === wsId), 'n=' + srvOnSrv.length);

  // ---- item 6: two resource requests as 3033414540 ----
  const sw = await loginAs('3033414540', '1234', 'op');
  check('V221-14 3033414540 login', sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  await ev(`(function(){ openServerForm(${J(wsId)}); return 'ok'; })()`);
  await sleep(900);
  const rrBox = await evj(`(function(){ var b = document.getElementById('sResReqBox'); return JSON.stringify({ hasBox: !!b, hasAdd: !!document.getElementById('sResReqAdd'), title: b ? b.textContent.indexOf('درخواست افزایش منابع') >= 0 : false }); })()`);
  check('V221-15 3033414540 sees the resource-request box with the file form', rrBox.hasBox === true && rrBox.hasAdd === true && rrBox.title === true, JSON.stringify(rrBox));
  async function fileRequest(contractor, details) {
    await ev(`(function(){ document.getElementById('sResReqContractor').value = ${J(contractor)}; document.getElementById('sResReqDetails').value = ${J(details)}; document.getElementById('sResReqAdd').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
      return tx.indexOf('درخواست ثبت شد') >= 0;
    }, 15000, 'resreq toast');
    await sleep(600);
    return ok;
  }
  check('V221-16 first request filed (toast)', await fileRequest('پیمانکار نمونه', '۳۲ گیگ رم + ۲ ترابایت دیسک'));
  check('V221-17 second request filed (toast)', await fileRequest('مشاور شبکه', 'کارت شبکه ۱۰ گیگ'));
  const rrAfter = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.id === ${J(wsId)}); return JSON.stringify((s && s.resourceRequests) || []); })()`);
  check('V221-18 two pending requests on the record', rrAfter.length === 2 && rrAfter.every(r => r.status === 'pending') && rrAfter.every(r => r.ticketId), JSON.stringify(rrAfter));
  const tkts = await serverTickets(supTok);
  const rrTkts = tkts.filter(t => t.origin === 'resreq');
  const netIds = roster.filter(r => r.roleId === 'role-net').map(r => r.id);
  check('V221-19 two routed tickets on the server (origin resreq, assignee net)', rrTkts.length === 2 && rrTkts.every(t => netIds.indexOf(t.assigneeId) >= 0), JSON.stringify(rrTkts.map(t => ({ id: t.id, origin: t.origin, assigneeId: t.assigneeId }))));

  // ---- decide both as 1753895707: approve one, reject one ----
  const net = await loginAs('1753895707', '1234', 'op');
  check('V221-20 1753895707 login', net.level === 'op' && net.roleId === 'role-net', JSON.stringify(net));
  await ev(`(function(){ openServerForm(${J(wsId)}); return 'ok'; })()`);
  await sleep(900);
  const dec = await evj(`(function(){ var b = document.getElementById('sResReqBox'); return JSON.stringify({ approve: b ? b.querySelectorAll('[data-resreq-approve]').length : -1, reject: b ? b.querySelectorAll('[data-resreq-reject]').length : -1 }); })()`);
  check('V221-21 1753895707 sees approve/reject on both pending requests', dec.approve === 2 && dec.reject === 2, JSON.stringify(dec));
  await ev(`(function(){ var b = document.querySelector('[data-resreq-approve]'); if (b) b.click(); return 'ok'; })()`);
  const appr = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('تأیید شد') >= 0;
  }, 15000, 'approve toast');
  check('V221-22 first request approved (toast)', appr);
  await sleep(800);
  await ev(`(function(){ var b = document.querySelector('[data-resreq-reject]'); if (b) b.click(); return 'ok'; })()`);
  const rej = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('رد شد') >= 0;
  }, 15000, 'reject toast');
  check('V221-23 second request rejected (toast)', rej);
  await sleep(800);
  const rrFinal = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.id === ${J(wsId)}); return JSON.stringify((s && s.resourceRequests) || []); })()`);
  check('V221-24 one approved + one rejected on the record', rrFinal.length === 2 && rrFinal.some(r => r.status === 'approved') && rrFinal.some(r => r.status === 'rejected'), JSON.stringify(rrFinal.map(r => r.status)));
  const tkts2 = await serverTickets(supTok);
  const rrTkts2 = tkts2.filter(t => t.origin === 'resreq');
  check('V221-25 both routed tickets resolved on the server', rrTkts2.length === 2 && rrTkts2.every(t => t.status === 'resolved'), JSON.stringify(rrTkts2.map(t => t.status)));

  // ---- item 2: setup project as 3033414540 (general project stays closed) ----
  const sw2 = await loginAs('3033414540', '1234', 'op');
  check('V221-26 3033414540 login again', sw2.level === 'op', JSON.stringify(sw2));
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(900);
  const mzBtns = await evj(`(function(){ var g = document.getElementById('mzProjectAddBtn'); var s = document.getElementById('mzSetupProjectBtn'); return JSON.stringify({ generalHidden: g ? g.style.display === 'none' : false, setupVisible: s ? s.style.display !== 'none' : false }); })()`);
  check('V221-27 3033414540: general project button hidden, setup button visible', mzBtns.generalHidden === true && mzBtns.setupVisible === true, JSON.stringify(mzBtns));
  await ev(`(function(){ openProjectDrawer(null); return 'ok'; })()`);
  await sleep(600);
  const blocked = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
  check('V221-28 3033414540 cannot open a general project (toast)', blocked.indexOf('فقط با سرپرست و راهبرهاست') >= 0, blocked);
  await ev(`(function(){ document.getElementById('mzSetupProjectBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const setupForm = await evj(`(function(){ return JSON.stringify({ hasServer: !!document.getElementById('mzSetupServer'), hasContractor: !!document.getElementById('mzSetupContractor'), hasTicket: !!document.getElementById('mzSetupTicket'), hasRes: !!document.getElementById('mzSetupResSw') && !!document.getElementById('mzSetupResHw') && !!document.getElementById('mzSetupResVer') && !!document.getElementById('mzSetupResWin') && !!document.getElementById('mzSetupResLin'), title: (document.getElementById('projectDrawerTitle')||{}).textContent || '' }); })()`);
  check('V221-29 setup drawer shows target/contractor/ticket/5 resource fields', setupForm.hasServer === true && setupForm.hasContractor === true && setupForm.hasTicket === true && setupForm.hasRes === true && setupForm.title.indexOf('راه‌اندازی') >= 0, JSON.stringify(setupForm));
  await ev(`(function(){
    document.getElementById('pName').value = 'راه‌اندازی وب‌سرور تست';
    document.getElementById('mzSetupServer').value = ${J(wsId)};
    document.getElementById('mzSetupContractor').value = 'پیمانکار نمونه';
    document.getElementById('mzSetupResSw').value = 'Nginx 1.26 + PHP 8.3';
    document.getElementById('mzSetupResHw').value = '۴ هسته + ۱۶ گیگ رم';
    document.getElementById('mzSetupResVer').value = 'Ubuntu 24.04';
    document.getElementById('mzSetupResWin').value = '—';
    document.getElementById('mzSetupResLin').value = 'Ubuntu 24.04 LTS';
    document.getElementById('projectSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const pj = await evj(`(function(){ var p = (typeof projects !== 'undefined' ? projects : []).find(x => x.name === 'راه‌اندازی وب‌سرور تست'); return JSON.stringify(p || null); })()`);
  check('V221-30 setup project saved (kind setup, server, contractor, resources)', !!pj && pj.kind === 'setup' && pj.serverId === wsId && pj.contractor === 'پیمانکار نمونه' && pj.resSoftware === 'Nginx 1.26 + PHP 8.3' && pj.resLinux === 'Ubuntu 24.04 LTS', JSON.stringify(pj));
  const card = await ev(`(function(){ var els = Array.from(document.querySelectorAll('.mz-card')); var c = els.find(e => e.textContent.indexOf('راه‌اندازی وب‌سرور تست') >= 0); return c ? c.textContent : ''; })()`);
  check('V221-31 project card shows the setup badge + summary', card.indexOf('راه‌اندازی سرور/سامانه') >= 0 && card.indexOf('وب‌سرور تست') >= 0, card.slice(0, 200));
  /* The project save is async (record sync via the serialized save
     chain); a single server read 1500ms after the click is not a valid
     assertion for server arrival — wait for it (same race as V228-113d). */
  const srvPj32 = await waitFor(async () => {
    const ps = await serverProjects(supTok);
    return ps.some(p => p.name === 'راه‌اندازی وب‌سرور تست' && p.kind === 'setup');
  }, 25000, 'setup project on server');
  const srvPjs = await serverProjects(supTok);
  check('V221-32 setup project reached the server', srvPj32 === true, 'n=' + srvPjs.length);

  // ---- item 14: the management panel ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V221-33 supervisor login again', sup2.level === 'sup', JSON.stringify(sup2));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const panel = await evj(`(function(){
    var v = document.getElementById('view-settings');
    var head = document.getElementById('pageTitle'); /* v2.26-SETTINGS-H2: the duplicate h2 inside .mgmt-head was removed; the page title now comes only from the shared #pageTitle header */
    var cards = document.querySelectorAll('#view-settings #settingsCards .set-card').length;
    var noDlg = !document.getElementById('serverDlg');
    return JSON.stringify({ on: v ? v.classList.contains('on') : false, head: head ? head.textContent : '', cards: cards, noDlg: noDlg, hash: location.hash });
  })()`);
  check('V221-34 «پنل تنظیمات» opens as a full page (no serverDlg)', panel.on === true && panel.head === 'پنل تنظیمات' && panel.cards >= 5 && panel.noDlg === true, JSON.stringify(panel));
  const panelTxt = await ev(`(function(){ var v = document.getElementById('view-settings'); return v ? v.textContent : ''; })()`);
  check('V221-35 panel keeps every settings area (security/roster/backup/tickets/AD/server/AI)', panelTxt.indexOf('کارشناسان و راهبرها') >= 0 && panelTxt.indexOf('پشتیبان') >= 0 && panelTxt.indexOf('اکتیو دایرکتوری') >= 0 && panelTxt.indexOf('هوش مصنوعی') >= 0, panelTxt.slice(0, 150));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v221-mgmt-panel.png');
  win.setSize(W, H);
  await sleep(500);

  // ---- item 15: login busy state (live) + wrong password reopens ----
  await paceAuth();
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  // requireAdmin awaits a server roster sync before opening the dialog
  // (seconds) — wait for the dialog instead of a fixed sleep, or the
  // fill/click below lands on stale elements from the previous login.
  const dlgOpened36 = await waitFor(async () => {
    const o = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({ open: d ? !!d.open : false }); })()`);
    return o.open === true;
  }, 15000, 'login dialog opens');
  await ev(`(function(){ document.getElementById('adminUser').value = 'supervisor'; document.getElementById('adminPw').value = '1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const busySeen = await waitFor(async () => {
    const b = await evj(`(function(){ var ok = document.getElementById('adminOk'); return JSON.stringify({ disabled: ok ? !!ok.disabled : false, label: ok ? ok.textContent : '' }); })()`);
    return b.disabled === true && b.label.indexOf('در حال ورود') >= 0;
  }, 3000, 'busy state appears');
  check('V221-36 during login the form locks with «در حال ورود…»', busySeen, JSON.stringify({ dlgOpened: dlgOpened36 }));
  const loggedIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ level: admin.level }); })()`);
    return st.level === 'sup';
  }, 20000, 'supervisor login completes after busy state');
  check('V221-37 login completes after the busy state', loggedIn);
  // The login above runs store.init() in the background; verifyPassword
  // refuses while the client still thinks it is offline, so wait until
  // the client is back online before the wrong-password attempt below.
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ online: !!store.online, url: !!store.serverUrl }); })()`);
    return st.online === true && st.url === true;
  }, 15000, 'client back online after login');
  await paceAuth();
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  // requireAdmin awaits a server roster sync before opening the dialog
  // (seconds) — wait for the dialog instead of a fixed sleep, or the
  // fill/click below lands on stale elements from the previous login.
  const dlgOpened38 = await waitFor(async () => {
    const o = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({ open: d ? !!d.open : false }); })()`);
    return o.open === true;
  }, 15000, 'login dialog opens');
  const preOnline38 = await evj(`(function(){ return JSON.stringify({ online: !!store.online, url: !!store.serverUrl }); })()`);
  await ev(`(function(){ document.getElementById('adminUser').value = 'supervisor'; document.getElementById('adminPw').value = 'wrong-pw'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  const wrongPw = await evj(`(function(){ var ok = document.getElementById('adminOk'); var err = document.getElementById('adminErr'); var dlg = document.getElementById('adminDlg'); return JSON.stringify({ open: dlg ? !!dlg.open : false, disabled: ok ? !!ok.disabled : null, err: err ? err.textContent : '' }); })()`);
  check('V221-38 wrong password reopens the form with the error (not stuck busy)', wrongPw.open === true && wrongPw.disabled === false && wrongPw.err.indexOf('رمز اشتباه') >= 0, JSON.stringify({ dlgOpened: dlgOpened38, preOnline: preOnline38, ...wrongPw }));
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 16: health appVersion + no-store + update banner ----
  const health = await api('/api/health', '');
  check('V221-39 /api/health returns appVersion 3.14', health.status === 200 && health.body && health.body.appVersion === '3.14', JSON.stringify(health.body));
  const root = await rawGet('/');
  check('V221-40 GET / is served no-store', root.status === 200 && (root.headers['cache-control'] || '').indexOf('no-store') >= 0 && root.headers['pragma'] === 'no-cache', JSON.stringify(root.headers['cache-control']));
  // v3.00-AUDIT: '3.14' was hardcoded as the "newer" server version, but the
  // client itself is now 3.14, so 3.14 is no longer newer and the banner
  // correctly stays off (V221-41 failed twice, 41/1). Derive the newer
  // version from the built APP_VERSION instead, so the check survives
  // future bumps; V221-42 now passes the real current version.
  const mV = built.match(/APP_VERSION=["']([0-9]+)\.([0-9]+)["']/);
  const curV = mV ? (mV[1] + '.' + mV[2]) : '3.14';
  let majV = mV ? parseInt(mV[1], 10) : 2, minV = mV ? parseInt(mV[2], 10) : 99;
  minV += 1; if (minV > 99) { majV += 1; minV = 0; }
  const newerV = majV + '.' + String(minV).padStart(2, '0');
  const bannerOn = await evj(`(function(){ checkAppVersion({appVersion:'${newerV}'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false, text: b ? b.textContent : '' }); })()`);
  check('V221-41 newer server version shows the update banner', bannerOn.on === true && bannerOn.text.indexOf(newerV) >= 0, JSON.stringify(bannerOn));
  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'${curV}'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);
  check('V221-42 same version hides the update banner', bannerOff.on === false, JSON.stringify(bannerOff));

  await shot('v221-final.png');
  log('V221 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { log('[console] ' + message); });
  try {
    await win.loadURL(HTML);
    await sleep(1200);
    await run();
  } catch (e) {
    log('V221 ERROR ' + (e && e.stack || e));
    app.quit();
  }
});
process.on('uncaughtException', (e) => { log('V221 UNCAUGHT ' + (e && e.stack || e)); try { app.quit(); } catch (x) {} });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
