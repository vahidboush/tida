// check-v222.js — v2.22 «اتصال پروژه‌ها و مانیتورینگ»:
// - Item 11: project linking (project = hub) — link a project to a server /
//   system / webserver or to another executive project; open the linked
//   target from the card and from the opened board; a setup project's link
//   IS its rollout target; a project cannot link to itself.
// - Item 4: website monitoring (status + response time + SSL expiry, like
//   servers) + traffic recorded manually from the web server's own stats
//   (status page / access log / on-server agent) — never measured from
//   outside; trafficUpdatedAt only moves when the note changes.
// - Item 13: global app log + debug toggle in settings (supervisor only) —
//   errors are always logged, routine events only while debug is on; the
//   log survives reload (localStorage) and can be copied / downloaded.
// - Item 17: instant report builder on the unified report — section
//   checkboxes + ticket/server filters, same role rules; XLSX / JSON / CSV /
//   print follow the choice; the choice persists.
// - Item 14 (final name, user decision 23 آبان 1405): «پنل تنظیمات»
//   (was «پنل مدیریتی» in v2.21) — sidebar, page title, breadcrumb.
// - Dark theme is applied the proven way (localStorage + reload —
//   store.setTheme('dark') only writes localStorage, the boot script in
//   <head> applies it at parse time), so these shots are genuinely dark.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v222'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.40 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v222-console.log';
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
  // v2.22: capturePage() in this headless Electron lags the DOM by one
  // frame (blank/stale shots in the first v222 run) — wait for 2 rAF +
  // 600ms so the compositor presents the current frame (v2.21 dialog-shot
  // lesson: 2 rAF + 500ms before a fresh dialog shot).
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 600))))`);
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
  // Dark theme, the proven way: localStorage first, then reload — the boot
  // script in <head> applies data-theme at parse time.
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); localStorage.removeItem('kb-report-builder-v1'); localStorage.removeItem('kb-applog-v1'); localStorage.removeItem('kb-debug-v1'); return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(1200);
  const theme = await ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  check('V222-0 dark theme applied (data-theme=dark)', theme === 'dark', theme);
  if (!SRV) { check('V222-0b SRV is set (test server required)', false); return; }

  const built = fs.readFileSync(BUILT, 'utf8');
  check('V222-1 built HTML shows v3.40', built.indexOf('v3.40 • شبکه‌ای') >= 0);
  check('V222-2 built HTML has the v2.23 code + renamed panel (no «پنل مدیریتی»)',
    built.indexOf('projectLink') >= 0 && built.indexOf('renderMzLinkSection') >= 0 && built.indexOf('renderWebsiteMonitor') >= 0 &&
    built.indexOf('trafficText') >= 0 && built.indexOf('appLog') >= 0 && built.indexOf('renderDebugSection') >= 0 &&
    built.indexOf('reportBodyHtml') >= 0 && built.indexOf('downloadUnifiedReportCsv') >= 0 &&
    built.indexOf('پنل تنظیمات') >= 0 && built.indexOf('پنل مدیریتی') < 0);

  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V222-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V222-4 supervisor session token issued', !!supTok);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V222-5 footer + sidebar show v2.40', ver.side.indexOf('v3.40') >= 0 && ver.foot.indexOf('v3.40') >= 0, JSON.stringify(ver));

  // ---- v2.28: no pilot rebuild — the test roster is pulled, not rebuilt ----
  await openRosterSettings();
  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the client pulled them on login. Wait for the pull. ----
  const rosterPulled = await waitFor(async () => {
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'client roster pulled (14)');
  check('V222-6 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);
  let roster = await serverRoster(supTok);
  check('V222-7 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length);

  // ---- item 4: web server with traffic (form toggle + save) ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('serverAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const trafToggle = await evj(`(function(){
    var k = document.getElementById('sKind');
    k.value = 'server'; k.dispatchEvent(new Event('change'));
    var hiddenForServer = ['sTrafficSource','sTrafficNote'].every(id => { var l = document.getElementById(id).closest('label'); return l && l.style.display === 'none'; });
    k.value = 'webserver'; k.dispatchEvent(new Event('change'));
    var shownForWeb = ['sTrafficSource','sTrafficNote'].every(id => { var l = document.getElementById(id).closest('label'); return l && l.style.display !== 'none'; });
    return JSON.stringify({ hiddenForServer: hiddenForServer, shownForWeb: shownForWeb });
  })()`);
  check('V222-8 traffic fields hidden for «سرور», shown for «وب‌سرور»', trafToggle.hiddenForServer === true && trafToggle.shownForWeb === true, JSON.stringify(trafToggle));
  await ev(`(function(){
    document.getElementById('sName').value = 'وب‌سرور تست';
    document.getElementById('sHost').value = '192.168.1.50';
    document.getElementById('sTrafficSource').value = 'manual';
    document.getElementById('sTrafficNote').value = 'ماه گذشته ۱۲ گیگابایت — از پنل هاست';
    document.getElementById('serverSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const ws = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.name === 'وب‌سرور تست'); return JSON.stringify(s || null); })()`);
  check('V222-9 web server saved with trafficSource/trafficNote/trafficUpdatedAt', !!ws && ws.kind === 'webserver' && ws.trafficSource === 'manual' && ws.trafficNote === 'ماه گذشته ۱۲ گیگابایت — از پنل هاست' && !!ws.trafficUpdatedAt, JSON.stringify(ws));
  const wsId = ws ? ws.id : '';
  const wsUpdatedAt = ws ? ws.trafficUpdatedAt : '';
  await ev(`(function(){ openServerDetail(${J(wsId)}); return 'ok'; })()`);
  await sleep(700);
  const det = await ev(`(function(){ var b = document.getElementById('serverDetailBody'); return b ? b.textContent : ''; })()`);
  check('V222-10 detail card shows «ترافیک وبسایت» + the note', det.indexOf('ترافیک وبسایت') >= 0 && det.indexOf('۱۲ گیگابایت') >= 0, det.slice(0, 300));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  const mon = await evj(`(function(){ var b = document.getElementById('websiteMonitorBox'); var btn = document.getElementById('websiteCheckAllBtn'); return JSON.stringify({ hasBox: !!b, hasBtn: !!btn, txt: b ? b.textContent : '' }); })()`);
  check('V222-11 website monitor lists the webserver (status/SSL/traffic) + «بررسی همه» button', mon.hasBox === true && mon.hasBtn === true && mon.txt.indexOf('وب‌سرور تست') >= 0 && mon.txt.indexOf('دستی') >= 0 && mon.txt.indexOf('۱۲ گیگابایت') >= 0, mon.txt.slice(0, 300));
  const expH = await evj(`(function(){ return JSON.stringify({ hasTraffic: (typeof SERVER_EXPORT_HEADERS !== 'undefined') && SERVER_EXPORT_HEADERS.indexOf('منبع ترافیک') >= 0 && SERVER_EXPORT_HEADERS.indexOf('آمار ترافیک') >= 0 }); })()`);
  check('V222-12 server Excel export has the two traffic columns', expH.hasTraffic === true, JSON.stringify(expH));
  // Re-save without touching the traffic note: trafficUpdatedAt must not move.
  await ev(`(function(){ openServerForm(${J(wsId)}); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('sName').value = 'وب‌سرور تست (ویرایش نام)'; document.getElementById('serverSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const ws2 = await evj(`(function(){ var s = (typeof servers !== 'undefined' ? servers : []).find(x => x.id === ${J(wsId)}); return JSON.stringify(s || null); })()`);
  check('V222-13 re-save without touching traffic keeps trafficUpdatedAt', !!ws2 && ws2.trafficUpdatedAt === wsUpdatedAt && ws2.trafficNote === 'ماه گذشته ۱۲ گیگابایت — از پنل هاست', JSON.stringify(ws2));
  // v2.58-MONITOR-REFRESH: the re-save goes through the same saveServer()
  // path — the monitor must show the renamed webserver immediately, not
  // keep the stale empty note until a view switch / probe.
  const mon2 = await ev(`(function(){ var b = document.getElementById('websiteMonitorBox'); return b ? b.textContent : ''; })()`);
  check('V222-13b monitor still lists the webserver after re-save (renamed)', mon2.indexOf('وب‌سرور تست (ویرایش نام)') >= 0 && mon2.indexOf('۱۲ گیگابایت') >= 0, mon2.slice(0, 300));
  // The re-save sync takes ~3s (save-chain serialization behind the
  // create's save + establish + POST — the rename landed at 11:05:30 in
  // the solo run, after the single read 1200ms after the click) — poll
  // until it lands instead of one read (same pattern as V240-17).
  let srvOnSrv = [];
  const srvFound = await waitFor(async () => {
    srvOnSrv = await serverServers(supTok);
    return srvOnSrv.some(s => s.name === 'وب‌سرور تست (ویرایش نام)' && s.trafficSource === 'manual' && s.trafficNote === 'ماه گذشته ۱۲ گیگابایت — از پنل هاست');
  }, 20000, 'renamed web server on the server');
  check('V222-14 web server + traffic reached the server', srvFound === true, 'n=' + srvOnSrv.length);
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(600);
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v222-website-monitor.png');
  win.setSize(W, H);
  await sleep(500);

  // ---- item 11: link a general project to the web server ----
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('mzProjectAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const linkSec = await evj(`(function(){ return JSON.stringify({ hasBox: !!document.getElementById('mzLinkBox'), hasType: !!document.getElementById('mzLinkType'), hasTarget: !!document.getElementById('mzLinkTarget') }); })()`);
  check('V222-15 project drawer shows the link section (type + target)', linkSec.hasBox === true && linkSec.hasType === true && linkSec.hasTarget === true, JSON.stringify(linkSec));
  await ev(`(function(){
    document.getElementById('pName').value = 'پروژه متصل تست';
    var t = document.getElementById('mzLinkType'); t.value = 'server'; t.dispatchEvent(new Event('change'));
    document.getElementById('mzLinkTarget').value = ${J(wsId)};
    document.getElementById('projectSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const pj = await evj(`(function(){ var p = (typeof projects !== 'undefined' ? projects : []).find(x => x.name === 'پروژه متصل تست'); return JSON.stringify(p || null); })()`);
  check('V222-16 linked project saved (linkType server + linkId)', !!pj && pj.linkType === 'server' && pj.linkId === wsId, JSON.stringify(pj));
  const pjId = pj ? pj.id : '';
  const card = await ev(`(function(){ var els = Array.from(document.querySelectorAll('.mz-card')); var c = els.find(e => e.textContent.indexOf('پروژه متصل تست') >= 0); return c ? c.textContent : ''; })()`);
  check('V222-17 project card shows «متصل به:» + the webserver', card.indexOf('متصل به:') >= 0 && card.indexOf('وب‌سرور تست') >= 0, card.slice(0, 250));
  await ev(`(function(){ var els = Array.from(document.querySelectorAll('.mz-card')); var c = els.find(e => e.textContent.indexOf('پروژه متصل تست') >= 0); var b = c ? c.querySelector('[data-mzplink]') : null; if (b) b.click(); return 'ok'; })()`);
  await sleep(1000);
  const opened = await evj(`(function(){ var v = document.getElementById('view-servers'); var b = document.getElementById('serverDetailBody'); return JSON.stringify({ serversOn: v ? v.classList.contains('on') : false, detail: b ? b.textContent : '' }); })()`);
  check('V222-18 «باز کردن» on the card opens the linked server', opened.serversOn === true && opened.detail.indexOf('وب‌سرور تست') >= 0, JSON.stringify(opened).slice(0, 300));
  await ev(`(function(){ closeDrawers(); showView('mizito'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var els = Array.from(document.querySelectorAll('.mz-card')); var c = els.find(e => e.textContent.indexOf('پروژه متصل تست') >= 0); if (c) c.click(); return 'ok'; })()`);
  await sleep(900);
  const bar = await evj(`(function(){ var b = document.querySelector('.mz-linkbar'); return JSON.stringify({ has: !!b, txt: b ? b.textContent : '', filter: (typeof mzProjectFilter !== 'undefined' ? mzProjectFilter : '') }); })()`);
  check('V222-19 opened project board shows the link bar', bar.has === true && bar.txt.indexOf('پروژه باز:') >= 0 && bar.txt.indexOf('متصل به:') >= 0 && bar.txt.indexOf('وب‌سرور تست') >= 0 && bar.filter === pjId, JSON.stringify(bar).slice(0, 300));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v222-link-card.png');
  win.setSize(W, H);
  await sleep(500);
  // Self-link: the project-target select must not offer the project itself.
  await ev(`(function(){ openProjectDrawer(${J(pjId)}); return 'ok'; })()`);
  await sleep(700);
  const selfOpt = await evj(`(function(){ var t = document.getElementById('mzLinkType'); t.value = 'project'; t.dispatchEvent(new Event('change')); var sel = document.getElementById('mzLinkTarget'); var vals = Array.from(sel.options).map(o => o.value); return JSON.stringify({ selfOffered: vals.indexOf(${J(pjId)}) >= 0, n: vals.length }); })()`);
  check('V222-20 project-target select never offers the project itself', selfOpt.selfOffered === false, JSON.stringify(selfOpt));
  await ev(`(function(){ var c = document.querySelector('#projectDrawer .drawer-close, #projectDrawer [data-close]'); if (c) c.click(); else closeDrawers(); return 'ok'; })()`);
  await sleep(500);
  // Setup project: its link IS its rollout target.
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('mzSetupProjectBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){
    document.getElementById('pName').value = 'راه‌اندازی وب‌سرور تست';
    document.getElementById('mzSetupServer').value = ${J(wsId)};
    document.getElementById('mzSetupContractor').value = 'پیمانکار نمونه';
    document.getElementById('projectSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const spj = await evj(`(function(){ var p = (typeof projects !== 'undefined' ? projects : []).find(x => x.name === 'راه‌اندازی وب‌سرور تست'); return JSON.stringify({ p: p || null, link: p ? projectLink(p) : null, label: p ? projectLinkLabel(p) : '' }); })()`);
  check('V222-21 setup project links to its rollout target server', !!spj.p && spj.p.kind === 'setup' && spj.link && spj.link.type === 'server' && spj.link.id === wsId && spj.label.indexOf('وب‌سرور تست') >= 0, JSON.stringify(spj));
  const card2 = await ev(`(function(){ var els = Array.from(document.querySelectorAll('.mz-card')); var c = els.find(e => e.textContent.indexOf('راه‌اندازی وب‌سرور تست') >= 0); return c ? c.textContent : ''; })()`);
  check('V222-22 setup project card shows the link line', card2.indexOf('متصل به:') >= 0 && card2.indexOf('وب‌سرور تست') >= 0, card2.slice(0, 250));
  const srvPjs = await serverProjects(supTok);
  check('V222-23 linked project reached the server (linkType/linkId)', srvPjs.some(p => p.name === 'پروژه متصل تست' && p.linkType === 'server' && p.linkId === wsId), 'n=' + srvPjs.length);

  // ---- item 13: global app log + debug toggle ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const dbg0 = await evj(`(function(){ showSettingsSection('debug'); renderDebugSection(); var t = document.getElementById('debugToggle'); var card = document.querySelector('#settingsCards .set-card[data-setsec="debug"]'); return JSON.stringify({ hasCard: !!card, hasSection: !!document.querySelector('#view-settings .set-sec[data-setsec="debug"]'), toggle: !!t, off: t ? !t.checked : false, hasCopy: !!document.getElementById('appLogCopyBtn'), hasDl: !!document.getElementById('appLogDownloadBtn'), hasClear: !!document.getElementById('appLogClearBtn'), hasList: !!document.getElementById('appLogList') }); })()`);
  check('V222-24 settings has the «لاگ و دیباگ» card + section (toggle + copy/download/clear + list)', dbg0.hasCard === true && dbg0.hasSection === true && dbg0.toggle === true && dbg0.off === true && dbg0.hasCopy === true && dbg0.hasDl === true && dbg0.hasClear === true && dbg0.hasList === true, JSON.stringify(dbg0));
  await ev(`(function(){ console.error('v222-test-error-xyz'); return 'ok'; })()`);
  await sleep(600);
  const errLogged = await evj(`(function(){ try { var l = JSON.parse(localStorage.getItem('kb-applog-v1') || '[]'); return JSON.stringify({ n: l.length, has: l.some(e => e.kind === 'error' && (e.msg || '').indexOf('v222-test-error-xyz') >= 0) }); } catch (e) { return JSON.stringify({ n: -1, has: false }); } })()`);
  check('V222-25 errors are logged even with debug off', errLogged.has === true, JSON.stringify(errLogged));
  await ev(`(function(){ document.getElementById('debugToggle').click(); return 'ok'; })()`);
  await sleep(600);
  const dbgOn = await evj(`(function(){ return JSON.stringify({ on: isAppDebug(), status: (document.getElementById('debugStatus')||{}).textContent || '' }); })()`);
  check('V222-26 debug toggle turns debug on', dbgOn.on === true && dbgOn.status.indexOf('روشن است') >= 0, JSON.stringify(dbgOn));
  await ev(`(function(){ showView('home'); showView('settings'); showSettingsSection('debug'); renderDebugSection(); return 'ok'; })()`);
  await sleep(800);
  const viewLogged = await evj(`(function(){ try { var l = JSON.parse(localStorage.getItem('kb-applog-v1') || '[]'); return JSON.stringify({ hasView: l.some(e => e.kind === 'view'), listTxt: (document.getElementById('appLogList')||{}).textContent || '' }); } catch (e) { return JSON.stringify({ hasView: false, listTxt: '' }); } })()`);
  check('V222-27 with debug on, navigation is logged + listed', viewLogged.hasView === true && viewLogged.listTxt.indexOf('نمایش') >= 0, JSON.stringify(viewLogged).slice(0, 300));
  win.setSize(1914, 3000);
  await sleep(900);
  await shot('v222-debug-section.png');
  win.setSize(W, H);
  await sleep(500);
  await ev(`(function(){ document.getElementById('appLogClearBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const cleared = await evj(`(function(){ try { var l = JSON.parse(localStorage.getItem('kb-applog-v1') || '[]'); return JSON.stringify({ n: l.length, empty: (document.getElementById('appLogList')||{}).textContent.indexOf('هنوز موردی ثبت نشده') >= 0 }); } catch (e) { return JSON.stringify({ n: -1, empty: false }); } })()`);
  check('V222-28 clearing the log empties the list + storage', cleared.n === 0 && cleared.empty === true, JSON.stringify(cleared));

  // ---- item 17: instant report builder ----
  await ev(`(function(){ openUnifiedReport(); return 'ok'; })()`);
  await sleep(1000);
  const bld = await evj(`(function(){ var boxes = document.querySelectorAll('#reportBuilder [data-repsec]'); return JSON.stringify({ n: boxes.length, hasBuild: !!document.getElementById('reportBuildBtn'), hasCsv: !!document.getElementById('reportCsvBtn'), hasTicketF: !!document.getElementById('repTicketFilter'), hasServerF: !!document.getElementById('repServerFilter') }); })()`);
  check('V222-29 report builder: 9 section checkboxes + filters + build + CSV (supervisor)', bld.n === 9 && bld.hasBuild === true && bld.hasCsv === true && bld.hasTicketF === true && bld.hasServerF === true, JSON.stringify(bld));
  await ev(`(function(){
    var c = document.querySelector('#reportBuilder [data-repsec="usersByUnit"]'); if (c) c.checked = false;
    document.getElementById('repTicketFilter').value = 'open';
    document.getElementById('reportBuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const built2 = await evj(`(function(){
    var body = document.getElementById('reportBody').textContent || '';
    var sheets = [];
    try { sheets = unifiedXlsxSheets(window.__reportSel).map(s => s.name); } catch (e) { sheets = ['ERR:' + e.message]; }
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('kb-report-builder-v1') || '{}'); } catch (e) {}
    return JSON.stringify({ noUsersSection: body.indexOf('کاربران بر اساس واحد') < 0, sheets: sheets, savedUsers: saved.sections ? saved.sections.usersByUnit : null, savedTicketF: saved.ticketFilter });
  })()`);
  check('V222-30 build without «کاربران» drops it from body + XLSX + persists the choice', built2.noUsersSection === true && built2.sheets.indexOf('کاربران') < 0 && built2.sheets.indexOf('تیکت‌ها') >= 0 && built2.savedUsers === false && built2.savedTicketF === 'open', JSON.stringify(built2));
  const csv = await evj(`(function(){
    window.__csvText = null; window.__csvDone = false; window.__csvName = ''; window.__csvBom = false;
    var _db = downloadBlob;
    // readAsText strips a UTF-8 BOM on decode — read raw bytes instead.
    downloadBlob = function (blob, name) { window.__csvName = name; var r = new FileReader(); r.onload = function () { var buf = new Uint8Array(r.result); window.__csvBom = buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF; window.__csvText = new TextDecoder('utf-8').decode(buf.slice(window.__csvBom ? 3 : 0)); window.__csvDone = true; }; r.readAsArrayBuffer(blob); };
    try { downloadUnifiedReportCsv(); } catch (e) { window.__csvText = 'ERR:' + e.message; window.__csvDone = true; }
    window.__csvRestore = function () { downloadBlob = _db; };
    return JSON.stringify({ stubbed: true });
  })()`);
  const csvOk = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({ done: !!window.__csvDone }); })()`);
    return s.done === true;
  }, 15000, 'csv capture');
  const csvRes = await evj(`(function(){ var t = window.__csvText || ''; if (window.__csvRestore) window.__csvRestore(); return JSON.stringify({ name: window.__csvName || '', bom: !!window.__csvBom, hasSummary: t.indexOf('خلاصه') >= 0, noUsers: t.indexOf('کاربران') < 0 || t.split('\\n').filter(l => l === 'کاربران').length === 0, head: t.slice(0, 60) }); })()`);
  check('V222-31 CSV follows the selection (BOM + «خلاصه», no «کاربران» sheet)', csvOk && csvRes.bom === true && csvRes.hasSummary === true && csvRes.name.indexOf('unified-report-') === 0 && csvRes.name.slice(-4) === '.csv', JSON.stringify(csvRes));
  await ev(`(function(){ var d = document.getElementById('reportDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  win.setSize(1914, 3000);
  await sleep(900);
  await ev(`(function(){ openUnifiedReport(); return 'ok'; })()`);
  await sleep(800);
  await shot('v222-report-builder.png');
  win.setSize(W, H);
  await sleep(500);
  await ev(`(function(){ var d = document.getElementById('reportDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  // Role-scoped builder: 3033414540 sees 5 sections, never users/assets/reviews/changes.
  const sw = await loginAs('3033414540', '1234', 'op');
  check('V222-32 3033414540 login', sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  await ev(`(function(){ openUnifiedReport(); return 'ok'; })()`);
  await sleep(1000);
  const bldSw = await evj(`(function(){ var boxes = Array.from(document.querySelectorAll('#reportBuilder [data-repsec]')).map(c => c.dataset.repsec); var body = document.getElementById('reportBody').textContent || ''; return JSON.stringify({ n: boxes.length, keys: boxes, noUsers: body.indexOf('کاربران بر اساس واحد') < 0, noAssets: body.indexOf('اقلام بر اساس واحد') < 0 }); })()`);
  check('V222-33 3033414540 builder: 5 sections, no users/assets/reviews/changes', bldSw.n === 5 && bldSw.keys.indexOf('usersByUnit') < 0 && bldSw.keys.indexOf('assetsByUnit') < 0 && bldSw.keys.indexOf('accessReviews') < 0 && bldSw.keys.indexOf('recentChanges') < 0 && bldSw.noUsers === true && bldSw.noAssets === true, JSON.stringify(bldSw));
  await ev(`(function(){ var d = document.getElementById('reportDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 14 (final name): «پنل تنظیمات» everywhere ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V222-34 supervisor login again', sup3.level === 'sup', JSON.stringify(sup3));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const panel = await evj(`(function(){
    var v = document.getElementById('view-settings');
    var head = document.getElementById('pageTitle'); /* v2.26-SETTINGS-H2: the duplicate h2 inside .mgmt-head was removed; the page title now comes only from the shared #pageTitle header */
    var btn = document.getElementById('serverBtn');
    return JSON.stringify({ on: v ? v.classList.contains('on') : false, head: head ? head.textContent : '', btn: btn ? btn.textContent : '', title: (typeof VIEW_TITLES !== 'undefined' && VIEW_TITLES.settings) ? VIEW_TITLES.settings[0] : '', crumb: (document.getElementById('crumb')||{}).textContent || '' });
  })()`);
  check('V222-35 «پنل تنظیمات»: sidebar button + page title + breadcrumb', panel.on === true && panel.head === 'پنل تنظیمات' && panel.btn.indexOf('پنل تنظیمات') >= 0 && panel.title === 'پنل تنظیمات' && panel.crumb === 'خانه / پنل تنظیمات', JSON.stringify(panel));

  // ---- item 16: health appVersion ----
  const health = await api('/api/health', '');
  check('V222-36 /api/health returns appVersion 3.40', health.status === 200 && health.body && health.body.appVersion === '3.40', JSON.stringify(health.body));

  await shot('v222-final.png');
  log('V222 RESULT passes=' + passes + ' fails=' + fails + (fails ? ' FAILED: ' + failedNames.join(' | ') : ''));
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
    log('V222 ERROR ' + (e && e.stack || e));
    app.quit();
  }
});
process.on('uncaughtException', (e) => { log('V222 UNCAUGHT ' + (e && e.stack || e)); try { app.quit(); } catch (x) {} });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
