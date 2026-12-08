// check-v230.js — v2.30 acceptance checks.
// Items: 3 post pencils; 4 chapter-based quiz (12 Qs, 2/chapter, no «درس N»
// labels); 10 book gate (role-sw/guest); 11 server role seed; 16 login
// background + AD settings from the supervisor settings; 22 multi-select
// delivery filter; 7 supervisor-log panel (hash-first login); employment
// types (two ticks, delivery gate, prev-type warning); supervisor
// self-sufficiency (poll interval, backup interval, session timeout,
// default ticket priority, lessons manager).
// Harness copied from check-v229.js (electron 1914x1020, dark theme).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323, fresh server).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v230'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.82 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v230-console.log';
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
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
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
// Create a user through the real user form; returns {promptShown, id, emp}.
// The v2.18 ablagh prompt after a NEW user is dismissed with «فعلا نه».
async function createUserViaUI(nid, first, last, empType) {
  await ev(`(function(){ showView('users'); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nid)};
    document.getElementById('uFirstName').value = ${J(first)};
    document.getElementById('uLastName').value = ${J(last)};
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = ${J(empType)};
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for ' + nid);
  if (promptShown) {
    await ev(`(function(){ var b = document.getElementById('v218AblaghLater'); if (b) b.click(); return 'ok'; })()`);
    await sleep(500);
  }
  const rec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', emp: u ? employmentTypeEffective(u) : '' }); })()`);
  return { promptShown, id: rec.id, emp: rec.emp };
}

async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V230-0 SRV is set (test server required)', false); return; }

  // ---- static: built HTML + health ----
  const built = fs.readFileSync(BUILT, 'utf8');
  check('V230-1 built HTML shows v3.82', built.indexOf('v3.82 • شبکه‌ای') >= 0 && built.indexOf('APP_VERSION="3.82"') >= 0);
  // v2.30-SELFSUP and v2.30-SUPLOG are comment-only markers (the minifier
  // strips them from built-v2.html); their behaviour is covered by the
  // checks below. Only markers that survive minification are asserted here.
  check('V230-2 built HTML has the v2.30 feature markers', ['v2.30-EMPTYPE', 'v2.30-QUIZ-CH', 'v2.30-DELIV-MULTI', 'v2.30-POST-PENCIL'].every(m => built.indexOf(m) >= 0));
  const health = await api('/api/health', '');
  check('V230-3 /api/health returns appVersion 3.82 + AD domain am.local', health.status === 200 && health.body && health.body.appVersion === '3.82' && String(health.body.adDomain || '').toLowerCase() === 'am.local', JSON.stringify(health.body));

  // ---- sup login + roster push ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V230-4 supervisor login via UI', sup.ok === true && sup.level === 'sup', JSON.stringify(sup));
  const tok = sup.token || '';
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await api('/api/admin/roster', tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('V230-5 seed roster pushed (14)', seedPushed);

  // ---- item 4: chapter-based quiz ----
  await ev(`(function(){ showView('quiz'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('quizStartBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const quizMeta = await evj(`(function(){ if (!quiz || !quiz.qs) return JSON.stringify({ n: 0, chs: [] }); return JSON.stringify({ n: quiz.qs.length, chs: quiz.qs.map(function(q){ return q.ch; }) }); })()`);
  const chCounts = {};
  (quizMeta.chs || []).forEach(c => { chCounts[c] = (chCounts[c] || 0) + 1; });
  check('V230-10 quiz has 12 questions, 2 per chapter (0..5)', quizMeta.n === 12 && [0, 1, 2, 3, 4, 5].every(c => chCounts[c] === 2), JSON.stringify(quizMeta));
  let quizLabelsOk = true, quizSeen = '';
  for (let i = 0; i < 12; i++) {
    const step = await evj(`(function(){ var s = document.querySelector('#quizBox .qstep'); var box = document.getElementById('quizBox'); return JSON.stringify({ step: s ? s.textContent : '', hasLessonLabel: box ? /درس\\s*[۰-۹0-9]/.test(box.textContent) : true }); })()`);
    quizSeen += '|' + (step.step || '');
    if (!step.step || step.step.indexOf('فصل ') < 0 || step.hasLessonLabel) quizLabelsOk = false;
    await ev(`(function(){ var o = document.querySelector('#quizBox .quiz-opt[data-i="0"]'); if (o) o.click(); return 'ok'; })()`);
    await sleep(200);
    if (i < 11) { await ev(`(function(){ var n = document.getElementById('quizNext'); if (n) n.click(); return 'ok'; })()`); await sleep(300); }
  }
  check('V230-11 every question shows «فصل N — عنوان» and no «درس N» label', quizLabelsOk, quizSeen.slice(0, 200));
  const quizMap = await evj(`(function(){ return JSON.stringify({ t1: quizChapterTitle(1), id1: quizChapterId(1), t0: quizChapterTitle(0), id0: quizChapterId(0), t5: quizChapterTitle(5), id5: quizChapterId(5) }); })()`);
  check('V230-11b quiz chapter titles resolve (fa titles + book ids)', quizMap.t1.indexOf('کاتالوگ خدمات') === 0 && quizMap.id1 === 'c2' && quizMap.t0.indexOf('شروع از صفر') === 0 && quizMap.id0 === 'c0' && quizMap.id5 === 'c14' && quizMap.t5.indexOf('آموزش') >= 0, JSON.stringify(quizMap)); /* v2.30-QUIZ-TITLE */
  await ev(`(function(){ var f = document.getElementById('quizFinish'); if (f) f.click(); return 'ok'; })()`);
  await sleep(900);
  const quizDone = await evj(`(function(){ var box = document.getElementById('quizBox'); return JSON.stringify({ done: !!(quiz && quiz.done), score: quiz ? quiz.score : -1, chBtns: box ? box.querySelectorAll('[data-ch]').length : 0 }); })()`);
  check('V230-12 quiz finishes with a score and «مراجعه به فصل» buttons for wrong answers', quizDone.done === true && quizDone.score >= 0 && quizDone.score <= 12 && quizDone.chBtns >= 1, JSON.stringify(quizDone));
  await ev(`(function(){ var b = document.querySelector('#quizBox [data-ch]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(900);
  const quizGo = await evj(`(function(){ return JSON.stringify({ view: view, bookOpen: !!document.querySelector('#view-book.on') }); })()`);
  check('V230-13 «مراجعه به فصل» opens the book view', quizGo.view === 'book' && quizGo.bookOpen === true, JSON.stringify(quizGo));
  await shot('v230-quiz-book.png');

  // ---- employment types manager (settings > users) ----
  await openSettings('users');
  const etMgr = await evj(`(function(){ var rows = document.querySelectorAll('#employmentTypesMgr .mgr-row'); return JSON.stringify({ n: rows.length, names: Array.prototype.map.call(rows, function(r){ return r.textContent; }).join(' | ').slice(0, 300) }); })()`);
  check('V230-20 employment-types manager lists the 11 seeded types with both ticks', etMgr.n === 11 && etMgr.names.indexOf('رسمی') >= 0 && etMgr.names.indexOf('شرکتی') >= 0 && etMgr.names.indexOf('ابلاغ: دارد') >= 0 && etMgr.names.indexOf('تحویل: دارد') >= 0, JSON.stringify(etMgr));
  await ev(`(function(){ document.getElementById('empTypeAddBtn').click(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){
    document.getElementById('etName').value = 'آزمایشی v230';
    document.getElementById('etAblagh').checked = false;
    document.getElementById('etDeliver').checked = true;
    document.getElementById('etSave').click();
    return 'ok'; })()`);
  await sleep(800);
  const etAdded = await evj(`(function(){ var rows = document.querySelectorAll('#employmentTypesMgr .mgr-row'); var hit = null; rows.forEach(function(r){ if (r.textContent.indexOf('آزمایشی v230') >= 0) hit = r.textContent; }); return JSON.stringify({ n: rows.length, hit: hit }); })()`);
  check('V230-21 adding a type with (ابلاغ: ندارد، تحویل: دارد) works', etAdded.n === 12 && !!etAdded.hit && etAdded.hit.indexOf('ابلاغ: ندارد') >= 0 && etAdded.hit.indexOf('تحویل: دارد') >= 0, JSON.stringify(etAdded));
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var b = document.querySelector('[data-etdel="et-rasmi"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const etRefuse = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
  check('V230-22 deleting an in-use type (et-rasmi) is refused with the users named', etRefuse.indexOf('نمی‌شود حذف کرد') >= 0, etRefuse.slice(0, 150));
  const etNewId = await evj(`(function(){ var t = employmentTypes.find(function(x){ return x.name === 'آزمایشی v230'; }); return JSON.stringify({ id: t ? t.id : '' }); })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; var b = document.querySelector('[data-etdel="${etNewId.id}"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(800);
  const etGone = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('#employmentTypesMgr .mgr-row').length, left: !!employmentTypes.find(function(x){ return x.name === 'آزمایشی v230'; }) }); })()`);
  check('V230-23 deleting the unused new type works (back to 11)', etGone.n === 11 && etGone.left === false, JSON.stringify(etGone));
  await closeSettings();

  // ---- user-form hint for the two ticks ----
  const uCorp = await createUserViaUI('0099887701', 'تست', 'شرکتی', 'et-sherkati');
  check('V230-24 شرکتی user created via UI (prompt appears)', uCorp.promptShown === true && !!uCorp.id && uCorp.emp === 'et-sherkati', JSON.stringify(uCorp));
  await ev(`(function(){ editUser(${J(uCorp.id)}); return 'ok'; })()`);
  await sleep(700);
  const hintCorp = await ev(`(function(){ return (document.getElementById('uEmpHint')||{textContent:''}).textContent; })()`);
  check('V230-25 hint for شرکتی: no ابلاغ, no delivery (beneficiary only)', hintCorp.indexOf('ابلاغ دریافت نمی‌کند') >= 0 && hintCorp.indexOf('فقط بهره‌بردار می‌شود') >= 0, hintCorp);
  await ev(`(function(){ var s = document.getElementById('uEmploymentType'); s.value = 'et-rasmi'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  const hintOff = await ev(`(function(){ return (document.getElementById('uEmpHint')||{textContent:''}).textContent; })()`);
  check('V230-26 hint for رسمی: ابلاغ + تحویل both yes', hintOff.indexOf('ابلاغ دریافت می‌کند') >= 0 && hintOff.indexOf('تحویل دارایی دارد') >= 0, hintOff);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- ablagh warnings: canAblagh + previous-type ----
  await ev(`(function(){ openAblaghForUser(${J(uCorp.id)}); return 'ok'; })()`);
  await sleep(700);
  const abWarn0 = await evj(`(function(){ var w = document.getElementById('ablaghEmpWarn'); return JSON.stringify({ vis: !!w && w.style.display !== 'none', txt: w ? w.textContent : '' }); })()`);
  check('V230-30 ablagh for a شرکتی person shows the canAblagh warning', abWarn0.vis === true && abWarn0.txt.indexOf('ابلاغ دریافت نمی‌کند') >= 0, JSON.stringify(abWarn0));
  await ev(`(function(){ var s = document.getElementById('abEmploymentType'); s.value = 'et-rasmi'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  const abWarn1 = await evj(`(function(){ var w = document.getElementById('ablaghEmpWarn'); return JSON.stringify({ vis: !!w && w.style.display !== 'none', txt: w ? w.textContent : '' }); })()`);
  check('V230-31 changing the type in the ablagh warns with the previous type', abWarn1.vis === true && abWarn1.txt.indexOf('نوع استخدام قبلی') >= 0 && abWarn1.txt.indexOf('شرکتی') >= 0 && abWarn1.txt.indexOf('رسمی') >= 0, JSON.stringify(abWarn1));
  await ev(`(function(){
    document.getElementById('abNumber').value = '230-PREV-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    return 'ok'; })()`);
  const abCount0 = await evj(`(function(){ return JSON.stringify({ n: (typeof ablaghs !== 'undefined' ? ablaghs.length : 0) }); })()`);
  await ev(`(function(){ window.confirm = () => false; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  await sleep(1200);
  const abBlocked = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ n: (typeof ablaghs !== 'undefined' ? ablaghs.length : 0), drawerOpen: dr ? dr.classList.contains('open') : false }); })()`);
  check('V230-32 confirm=false stops the ابلاغ on the previous-type warning (nothing saved)', abBlocked.n === abCount0.n && abBlocked.drawerOpen === true, JSON.stringify({ before: abCount0.n, after: abBlocked }));
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const abSaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ثبت شد') >= 0;
  }, 15000, 'ablagh saved toast');
  // the server applies the type change; the client picks it up on the
  // next record pull (≤ 5 s), so poll for it instead of reading instantly.
  const ab33ok = await waitFor(async () => {
    const f = await evj(`(function(){ var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === '230-PREV-1'; }); var u = users.find(function(x){ return x.id === ${J(uCorp.id)}; }); return JSON.stringify({ found: !!a, emp: u ? employmentTypeEffective(u) : '' }); })()`);
    return f.found === true && f.emp === 'et-rasmi';
  }, 15000, 'user type becomes et-rasmi after ablagh');
  const abFound = await evj(`(function(){ var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === '230-PREV-1'; }); var u = users.find(function(x){ return x.id === ${J(uCorp.id)}; }); return JSON.stringify({ found: !!a, emp: u ? employmentTypeEffective(u) : '' }); })()`);
  check('V230-33 confirm=true saves the ابلاغ and the user type becomes رسمی', abSaved === true && ab33ok === true && abFound.found === true && abFound.emp === 'et-rasmi', JSON.stringify(abFound));
  await ev(`(function(){ closeDrawers(); window.confirm = () => true; return 'ok'; })()`);
  await sleep(400);

  // ---- delivery custodian gate (two ticks) ----
  const uOff = await createUserViaUI('0099887702', 'تست', 'رسمی', 'et-rasmi');
  const uMova = await createUserViaUI('0099887704', 'تست', 'موقت', 'et-movaqqat');
  // uCorp (0099887701) became et-rasmi in the ablagh test (V230-33), so a
  // FRESH شرکتی user is needed as the ineligible custodian below.
  const uCorp2 = await createUserViaUI('0099887705', 'تست', 'شرکتی۲', 'et-sherkati');
  check('V230-40b fresh شرکتی user created for the delivery gate', !!uCorp2.id && uCorp2.emp === 'et-sherkati', JSON.stringify(uCorp2));
  check('V230-40 رسمی + قرارداد موقت users created', !!uOff.id && uOff.emp === 'et-rasmi' && !!uMova.id && uMova.emp === 'et-movaqqat', JSON.stringify({ uOff, uMova }));
  await ev(`(function(){ openDrawer('delivDrawer'); resetDelivForm(); return 'ok'; })()`);
  await sleep(600);
  const custOpts = await evj(`(function(){ var c = document.getElementById('dCustodian'); var b = document.getElementById('dBeneficiary'); var vals = function(s){ return Array.prototype.map.call(s.options, function(o){ return o.value; }); }; return JSON.stringify({ cust: vals(c), ben: vals(b) }); })()`);
  check('V230-41 custodian picker lists رسمی but NOT شرکتی/موقت; beneficiary picker lists شرکتی', custOpts.cust.indexOf(uOff.id) >= 0 && custOpts.cust.indexOf(uCorp2.id) < 0 && custOpts.cust.indexOf(uMova.id) < 0 && custOpts.ben.indexOf(uCorp2.id) >= 0, JSON.stringify(custOpts));
  await ev(`(function(){
    var c = document.getElementById('dCustodian'); c.value = ${J(uOff.id)}; c.dispatchEvent(new Event('change', {bubbles:true}));
    var b = document.getElementById('dBeneficiary'); b.value = ${J(uCorp2.id)}; b.dispatchEvent(new Event('change', {bubbles:true}));
    return 'ok'; })()`);
  await sleep(400);
  const delivBefore = await ev(`(function(){ return deliveries.length; })()`);
  await ev(`(function(){ document.getElementById('delivSaveBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const delivAfter = await evj(`(function(){ var d = deliveries[0]; return JSON.stringify({ n: deliveries.length, cust: d ? d.custodianId : '', benId: d ? (d.beneficiaryId || '') : '' }); })()`);
  check('V230-42 delivery to رسمی custodian + شرکتی beneficiary saves', delivAfter.n === delivBefore + 1 && delivAfter.cust === uOff.id && delivAfter.benId === uCorp2.id, JSON.stringify(delivAfter));
  // Client hard gate: inject the ineligible custodian option, then save.
  await ev(`(function(){ openDrawer('delivDrawer'); resetDelivForm(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){
    var c = document.getElementById('dCustodian');
    var o = document.createElement('option'); o.value = ${J(uCorp2.id)}; o.textContent = 'تست شرکتی (injected)'; c.appendChild(o);
    c.value = ${J(uCorp2.id)}; c.dispatchEvent(new Event('change', {bubbles:true}));
    document.getElementById('delivSaveBtn').click();
    return 'ok'; })()`);
  await sleep(800);
  const gateErr = await evj(`(function(){ return JSON.stringify({ err: (document.getElementById('delivErr')||{textContent:''}).textContent, n: deliveries.length }); })()`);
  check('V230-43 client hard gate blocks a شرکتی custodian with a clear message', gateErr.err.indexOf('امکان تحویل دارایی ندارد') >= 0 && gateErr.n === delivAfter.n, JSON.stringify(gateErr));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  // Server backstop via /api/records.
  const apiDeliv = async (id, custId, nid) => api('/api/records', tok, { token: tok, records: [{ collection: 'deliveries', id, data: { id, firstName: 'تست', lastName: 'ای‌پی‌آی', nationalId: nid, custodianId: custId, unit: 'منطقه ۱', date: '2026-11-16', items: [{ item: 'موس', checked: true }] }, baseVersion: 0 }] });
  const srvCorp = await apiDeliv('D-V230-CORP', uCorp2.id, '0099887705');
  check('V230-44 server refuses a شرکتی custodian (403 delivery-custodian-ineligible)', srvCorp.status === 403 && JSON.stringify(srvCorp.body).indexOf('delivery-custodian-ineligible') >= 0, srvCorp.status + ' ' + JSON.stringify(srvCorp.body));
  const srvMova = await apiDeliv('D-V230-MOVA', uMova.id, '0099887704');
  check('V230-45 server refuses a قرارداد موقت custodian (403)', srvMova.status === 403 && JSON.stringify(srvMova.body).indexOf('delivery-custodian-ineligible') >= 0, srvMova.status + ' ' + JSON.stringify(srvMova.body));
  const srvOff = await apiDeliv('D-V230-OFF', uOff.id, '0099887702');
  check('V230-46 server accepts a رسمی custodian (200)', srvOff.status === 200, srvOff.status + ' ' + JSON.stringify(srvOff.body));

  // ---- item 22: multi-select delivery filter ----
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  const filt0 = await evj(`(function(){ return JSON.stringify({ types: delivTypeFilters, groups: delivGroupFilters, rows: document.querySelectorAll('#delivList tbody tr.deliv-row').length }); })()`);
  check('V230-50 delivery opens with no type/group filter', filt0.types.length === 0 && filt0.groups.length === 0 && filt0.rows > 0, JSON.stringify(filt0));
  await ev(`(function(){ var b = document.querySelector('#delivTypeChips .chip[data-type="موس"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var b = document.querySelector('#delivTypeChips .chip[data-type="کیبورد"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(500);
  const filt1 = await evj(`(function(){
    var exp = deliveries.filter(function(d){ return (d.items||[]).some(function(it){ return it.checked && (delivItemType(it.item)==='موس' || delivItemType(it.item)==='کیبورد'); }); }).length;
    var rows = document.querySelectorAll('#delivList tbody tr.deliv-row').length;
    var on = Array.prototype.map.call(document.querySelectorAll('#delivTypeChips .chip.on'), function(b){ return b.dataset.type; });
    var info = (document.getElementById('delivTypeInfo')||{textContent:''}).textContent;
    return JSON.stringify({ types: delivTypeFilters, on: on, exp: exp, rows: rows, info: info });
  })()`);
  check('V230-51 two chips toggle on together; the table shows the union (موس + کیبورد)', filt1.types.length === 2 && filt1.on.length === 2 && filt1.rows === Math.min(25, filt1.exp) && filt1.exp > 0 && filt1.info.indexOf('موس') >= 0 && filt1.info.indexOf('کیبورد') >= 0, JSON.stringify(filt1));
  await shot('v230-deliv-filter.png');
  await ev(`(function(){ document.getElementById('delivTypeClearBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const filt2 = await evj(`(function(){ return JSON.stringify({ types: delivTypeFilters, groups: delivGroupFilters, rows: document.querySelectorAll('#delivList tbody tr.deliv-row').length }); })()`);
  check('V230-52 «پاک‌کردن فیلتر» clears both sets (rows back to the unfiltered page)', filt2.types.length === 0 && filt2.groups.length === 0 && filt2.rows === filt0.rows, JSON.stringify({ before: filt0.rows, after: filt2.rows }));
  const grp = await evj(`(function(){ var k = document.querySelector('#delivGroupCards .kpi'); return JSON.stringify({ has: !!k, g: k ? k.dataset.kpi : '' }); })()`);
  await ev(`(function(){ var k = document.querySelector('#delivGroupCards .kpi'); if (k) k.click(); return 'ok'; })()`);
  await sleep(500);
  const filt3 = await evj(`(function(){ var k = document.querySelector('#delivGroupCards .kpi.active'); return JSON.stringify({ groups: delivGroupFilters, active: !!k }); })()`);
  check('V230-53 group card toggles (active class + group set)', grp.has === true && filt3.groups.length === 1 && filt3.active === true, JSON.stringify({ grp, filt3 }));
  await ev(`(function(){ document.getElementById('delivTypeClearBtn').click(); return 'ok'; })()`);
  await sleep(400);
  // Select adds to the set (does not replace).
  await ev(`(function(){ var s = document.getElementById('delivTypeSel'); s.value = 'هدست'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(500);
  const filt4 = await evj(`(function(){ return JSON.stringify({ types: delivTypeFilters }); })()`);
  check('V230-54 the type select ADDS to the set', filt4.types.indexOf('هدست') >= 0, JSON.stringify(filt4));
  await ev(`(function(){ document.getElementById('delivTypeClearBtn').click(); return 'ok'; })()`);
  await sleep(400);
  // Dashboard card replaces the filter with that one type.
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var c = document.querySelector('#statRow .snipe-stat[data-filter="تبلت"]'); if (c) c.click(); return 'ok'; })()`);
  await sleep(800);
  const filt5 = await evj(`(function(){ return JSON.stringify({ view: view, types: delivTypeFilters }); })()`);
  check('V230-55 dashboard card replaces the filter with that one type', filt5.view === 'delivery' && filt5.types.length === 1 && filt5.types[0] === 'تبلت', JSON.stringify(filt5));
  await ev(`(function(){ document.getElementById('delivTypeClearBtn').click(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 3: post pencils in both forms ----
  await ev(`(function(){ editUser(${J(uOff.id)}); return 'ok'; })()`);
  await sleep(700);
  const pen1 = await evj(`(function(){ var p = document.getElementById('uPostPencil'); return JSON.stringify({ vis: !!p && p.style.display !== 'none' }); })()`);
  check('V230-60 post pencil is visible in the user form (sup)', pen1.vis === true, JSON.stringify(pen1));
  await ev(`(function(){ document.getElementById('uPostPencil').click(); return 'ok'; })()`);
  await sleep(700);
  const pen1dlg = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({ open: !!(d && d.open), hasName: !!document.getElementById('postName') }); })()`);
  check('V230-61 user-form pencil opens the post editor', pen1dlg.open === true && pen1dlg.hasName === true, JSON.stringify(pen1dlg));
  await ev(`(function(){ closeAdminDlg(); closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ openAblaghForUser(${J(uOff.id)}); return 'ok'; })()`);
  await sleep(700);
  const pen2 = await evj(`(function(){ var p = document.getElementById('abPostPencil'); return JSON.stringify({ vis: !!p && p.style.display !== 'none' }); })()`);
  check('V230-62 post pencil is visible in the ablagh form (sup)', pen2.vis === true, JSON.stringify(pen2));
  await ev(`(function(){ document.getElementById('abPostPencil').click(); return 'ok'; })()`);
  await sleep(700);
  const pen2dlg = await evj(`(function(){ var d = document.getElementById('adminDlg'); return JSON.stringify({ open: !!(d && d.open), hasName: !!document.getElementById('postName') }); })()`);
  check('V230-63 ablagh-form pencil opens the post editor', pen2dlg.open === true && pen2dlg.hasName === true, JSON.stringify(pen2dlg));
  await ev(`(function(){ closeAdminDlg(); closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 16: login background + AD settings ----
  const TEST_BG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await ev(`(function(){ if (!stats) stats = {}; stats.loginBg = ${J(TEST_BG)}; store.save(); return 'ok'; })()`);
  const bgSet = await waitFor(async () => {
    const r = await api('/api/login-bg', '');
    return r.status === 200 && r.body && r.body.loginBg === TEST_BG;
  }, 20000, 'login-bg synced to the server');
  check('V230-70 login background syncs to the server (/api/login-bg)', bgSet);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(2500);
  const bgShown = await evj(`(function(){ var b = document.getElementById('loginBg'); return JSON.stringify({ img: b ? b.style.backgroundImage : '' }); })()`);
  check('V230-71 login page shows the custom background', bgShown.img.indexOf('data:image') >= 0, bgShown.img.slice(0, 80));
  await shot('v230-login-bg.png');
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V230-72 supervisor re-login after the bg test', sup2.ok === true && sup2.level === 'sup', JSON.stringify(sup2));
  const tok2 = sup2.token || tok;
  await openSettings('config');
  await ev(`(function(){ document.getElementById('loginBgResetBtn').click(); return 'ok'; })()`);
  const bgReset = await waitFor(async () => {
    const r = await api('/api/login-bg', '');
    return r.status === 200 && r.body && r.body.loginBg === '';
  }, 20000, 'login-bg reset');
  check('V230-73 «بازگشت به پیش‌فرض» clears the custom background', bgReset);
  await closeSettings();
  await openSettings('ad');
  // the AD settings form renders after an async settings fetch — wait for
  // the domain field before reading it (else '' on a fresh render).
  await waitFor(() => ev(`!!document.getElementById('adDomain')`), 15000, 'adDomain field rendered');
  const ad0 = await evj(`(function(){ return JSON.stringify({ dom: (document.getElementById('adDomain')||{value:''}).value, base: (document.getElementById('adBaseDN')||{value:''}).value }); })()`);
  check('V230-74 AD form shows the default domain am.local', ad0.dom === 'am.local', JSON.stringify(ad0));
  await ev(`(function(){
    document.getElementById('adDomain').value = 'test.local';
    document.getElementById('adBaseDN').value = '';
    document.getElementById('adSaveBtn').click();
    return 'ok'; })()`);
  await sleep(1500);
  const health2 = await api('/api/health', '');
  check('V230-75 AD domain saves; /api/health reports test.local', health2.status === 200 && String(health2.body.adDomain || '').toLowerCase() === 'test.local', JSON.stringify(health2.body));
  await openSettings('ad');
  await waitFor(() => ev(`!!document.getElementById('adBaseDN') && document.getElementById('adBaseDN').value !== ''`), 15000, 'adBaseDN filled after save');
  const ad1 = await evj(`(function(){ return JSON.stringify({ base: (document.getElementById('adBaseDN')||{value:''}).value }); })()`);
  check('V230-76 Base DN is derived from the domain (DC=test,DC=local)', ad1.base === 'DC=test,DC=local', JSON.stringify(ad1));
  await ev(`(function(){
    document.getElementById('adDomain').value = 'am.local';
    document.getElementById('adBaseDN').value = '';
    document.getElementById('adSaveBtn').click();
    return 'ok'; })()`);
  await sleep(1200);
  await closeSettings();

  // ---- supervisor self-sufficiency: config ----
  await openSettings('config');
  await ev(`(function(){
    document.getElementById('cfgPollSec').value = '10';
    var pr = document.getElementById('cfgTicketPrio'); pr.value = 'high';
    document.getElementById('cfgSessionMin').value = '60';
    document.getElementById('configSaveBtn').click();
    return 'ok'; })()`);
  await sleep(1200);
  const cfg1 = await evj(`(function(){ return JSON.stringify({ poll: stats.pollSec, pollFn: v2PollSec(), prio: stats.ticketDefaultPrio, sess: __v2ServerCfg.sessionTimeoutMin, timer: !!window.__v2PullTimer }); })()`);
  check('V230-80 poll 10s + default prio high + session 60min save from Settings', cfg1.poll === 10 && cfg1.pollFn === 10 && cfg1.prio === 'high' && cfg1.sess === 60 && cfg1.timer === true, JSON.stringify(cfg1));
  const sessCfg = await api('/api/admin/server-config?token=' + encodeURIComponent(tok2), tok2);
  check('V230-81 /api/admin/server-config round-trips the 60min timeout', sessCfg.status === 200 && sessCfg.body && sessCfg.body.sessionTimeoutMin === 60, JSON.stringify(sessCfg.body));
  await ev(`(function(){ resetTicketForm(); return 'ok'; })()`);
  await sleep(400);
  const tPrio = await ev(`(function(){ return document.getElementById('tPriority').value; })()`);
  check('V230-82 a new ticket form defaults to the configured priority (high)', tPrio === 'high', tPrio);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  const retPost = await api('/api/admin/retention', tok2, { token: tok2, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 30, backupIntervalH: 12 });
  const retGet = await api('/api/admin/retention?token=' + encodeURIComponent(tok2), tok2);
  check('V230-83 backup interval 12h round-trips through /api/admin/retention', retPost.status === 200 && retGet.status === 200 && retGet.body && retGet.body.retention && retGet.body.retention.backupIntervalH === 12, JSON.stringify(retGet.body));
  await api('/api/admin/retention', tok2, { token: tok2, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 30, backupIntervalH: 6 });
  // Restore the config defaults.
  await ev(`(function(){
    document.getElementById('cfgPollSec').value = '5';
    var pr = document.getElementById('cfgTicketPrio'); pr.value = 'medium';
    document.getElementById('cfgSessionMin').value = '30';
    document.getElementById('configSaveBtn').click();
    return 'ok'; })()`);
  await sleep(1000);
  const cfg2 = await evj(`(function(){ return JSON.stringify({ poll: stats.pollSec, prio: stats.ticketDefaultPrio }); })()`);
  check('V230-84 config restored to poll 5s + prio medium', cfg2.poll === 5 && cfg2.prio === 'medium', JSON.stringify(cfg2));
  await closeSettings();

  // ---- lessons manager: book read-only, custom editable ----
  await ev(`(function(){ showView('les'); return 'ok'; })()`);
  await sleep(800);
  const lesBook = await evj(`(function(){ var a = document.querySelector('.acc[data-num="1"]'); if (!a) return JSON.stringify({ missing: true }); return JSON.stringify({ edit: !!a.querySelector('[data-act="edit"]'), del: !!a.querySelector('[data-act="del"]'), badge: a.textContent.indexOf('کتاب') >= 0 }); })()`);
  check('V230-90 book lesson 1 is read-only (no edit/del buttons, «کتاب» badge)', lesBook.edit === false && lesBook.del === false && lesBook.badge === true, JSON.stringify(lesBook));
  await ev(`(function(){ document.getElementById('addLesBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('fTitle').value = 'درس تستی v230';
    document.getElementById('fBody').value = 'متن تستی درس سفارشی.';
    var c = document.getElementById('fLCat'); if (c && c.options.length) c.value = c.options[0].value;
    document.getElementById('saveBtn').click();
    return 'ok'; })()`);
  await sleep(900);
  const lesNew = await evj(`(function(){ var accs = Array.prototype.slice.call(document.querySelectorAll('.acc')); var hit = null; accs.forEach(function(a){ if (a.textContent.indexOf('درس تستی v230') >= 0) hit = a; }); if (!hit) return JSON.stringify({ missing: true }); return JSON.stringify({ num: hit.dataset.num, edit: !!hit.querySelector('[data-act="edit"]'), del: !!hit.querySelector('[data-act="del"]'), custom: !!lessons.find(function(l){ return l.num === +hit.dataset.num && l.custom === true; }) }); })()`);
  check('V230-91 a custom lesson is added with edit/del buttons (custom:true)', lesNew.edit === true && lesNew.del === true && lesNew.custom === true, JSON.stringify(lesNew));
  const lesRefs = await evj(`(function(){ return JSON.stringify({ refs: lessonQuizRefs(1) }); })()`);
  check('V230-92 lessonQuizRefs(1) is 0 (chapter-based bank references no lesson)', lesRefs.refs === 0, JSON.stringify(lesRefs));
  await ev(`(function(){ var accs = Array.prototype.slice.call(document.querySelectorAll('.acc')); var hit = null; accs.forEach(function(a){ if (a.textContent.indexOf('درس تستی v230') >= 0) hit = a; }); if (hit) { var b = hit.querySelector('[data-act="del"]'); if (b) b.click(); } return 'ok'; })()`);
  await sleep(900);
  const lesGone = await evj(`(function(){ return JSON.stringify({ left: lessons.some(function(l){ return l.title === 'درس تستی v230'; }) }); })()`);
  check('V230-93 the custom lesson deletes cleanly', lesGone.left === false, JSON.stringify(lesGone));

  // ---- item 11: server role seed + item 10: book gate ----
  const stSup = await api('/api/state', tok2);
  const roleIds = ((stSup.body && stSup.body.roles) || []).map(r => r.id);
  check('V230-95 fresh server seeds the 8 login roles', roleIds.length === 8 && ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw', 'role-topic', 'role-guest', 'role-emp'].every(id => roleIds.indexOf(id) >= 0), JSON.stringify(roleIds));
  const sw = await loginAs('3033414540', '1234', 'op');
  check('V230-96 role-sw login (آرش نظری)', sw.ok === true && sw.roleId === 'role-sw', JSON.stringify(sw));
  const swTok = sw.token || '';
  const swMenu = await evj(`(function(){ var b = document.querySelector('.sidebar-menu [data-view="book"]'); var li = b ? b.closest('li') : null; return JSON.stringify({ disp: b ? b.style.display : 'missing', liDisp: li ? li.style.display : 'missing' }); })()`);
  check('V230-97 book menu is hidden for role-sw', swMenu.disp === 'none' || swMenu.liDisp === 'none', JSON.stringify(swMenu));
  const stSw = await api('/api/state', swTok);
  check('V230-98 server state for role-sw has no lessons (book gate)', stSw.status === 200 && Array.isArray(stSw.body.lessons) && stSw.body.lessons.length === 0, 'lessons=' + ((stSw.body && stSw.body.lessons) || []).length);
  const guest = await loginAs('7950095938', '1234', 'op');
  check('V230-99 guest login (ساسان رحیمی)', guest.ok === true && guest.roleId === 'role-guest', JSON.stringify(guest));
  const guestTok = guest.token || '';
  const stGuest = await api('/api/state', guestTok);
  check('V230-100 server state for guest has no lessons (book gate)', stGuest.status === 200 && Array.isArray(stGuest.body.lessons) && stGuest.body.lessons.length === 0, 'lessons=' + ((stGuest.body && stGuest.body.lessons) || []).length);
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V230-101 supervisor re-login; book visible again', sup3.ok === true && sup3.level === 'sup', JSON.stringify(sup3));
  const stSup2 = await api('/api/state', sup3.token || tok2);
  check('V230-102 server state for sup HAS lessons', stSup2.status === 200 && Array.isArray(stSup2.body.lessons) && stSup2.body.lessons.length > 0, 'lessons=' + ((stSup2.body && stSup2.body.lessons) || []).length);

  // ---- item 7: supervisor-log panel, hash-first login ----
  await ev(`(function(){ try { logChange('add', 'user', 'تست لاگ v230', 'ردیف لاگ برای آزمون پنل سرپرست'); } catch(e){} return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML + '#supervisorLog');
  await sleep(2000);
  const preGate = await evj(`(function(){ var lvl = admin.level; renderSupLog(); return JSON.stringify({ level: lvl, act: document.querySelectorAll('#slActChips .chip').length, kind: document.querySelectorAll('#slKindChips .chip').length }); })()`);
  check('V230-103 logged-out renderSupLog still builds the filter chips in the DOM (6 action + 5 kind)', preGate.level === 'none' && preGate.act === 6 && preGate.kind === 5, JSON.stringify(preGate));
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  check('V230-104 supervisor login from the #supervisorLog deep link', sup4.ok === true && sup4.level === 'sup', JSON.stringify(sup4));
  const hashView = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ view: view, act: document.querySelectorAll('#slActChips .chip').length, kind: document.querySelectorAll('#slKindChips .chip').length, rows: document.querySelectorAll('#slList table tbody tr').length }); })()`);
    return st.view === 'supervisorLog' && st.act === 6 && st.kind === 5 && st.rows >= 1;
  }, 15000, 'supervisorLog view after hash-first login');
  const hashState = await evj(`(function(){ return JSON.stringify({ view: view, act: document.querySelectorAll('#slActChips .chip').length, kind: document.querySelectorAll('#slKindChips .chip').length, rows: document.querySelectorAll('#slList table tbody tr').length }); })()`);
  check('V230-105 hash-first login lands on supervisorLog with chips + rows', hashView === true, JSON.stringify(hashState));
  await shot('v230-suplog.png');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML + '#supervisorLog');
  await sleep(2000);
  const opH = await loginAs('1149495006', '1234', 'op');
  check('V230-106 operator login from the #supervisorLog deep link', opH.ok === true && opH.level === 'op', JSON.stringify(opH));
  /* v2.36-V230FIX: wait for the TOPOHOME landing — the redirect to the map
     happens after the health/toggle fetch, so an immediate read can still
     see 'home' under full-battery load (full3 flaked exactly this way;
     the isolated v230 re-run was green 70/0). */
  const opLanded = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
    return st.view === 'topomap';
  }, 15000, 'operator lands on the map after #supervisorLog login');
  const opView = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
  /* v2.36-TOPOHOME: فرود پیش‌فرض بعد از ورود برای نقش‌های مجاز نقشه است، نه خانه — غیرسرپرست فقط نباید به لاگ سرپرست برسد */
  check('V230-107 non-supervisor with #supervisorLog lands on the map (TOPOHOME default)', opLanded === true && opView.view === 'topomap', JSON.stringify(opView));
  const sup5 = await loginAs('supervisor', '1234', 'sup');
  check('V230-108 final supervisor login', sup5.ok === true && sup5.level === 'sup', JSON.stringify(sup5));

  check('V230-110 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('RESULT v230 passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (failedNames.length ? ' FAILED: ' + failedNames.join(', ') : ''));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v230', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('V230 ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V230 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
