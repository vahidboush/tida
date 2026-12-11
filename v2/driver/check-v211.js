// v2.11 checks: ablagh search + diff box + name-match warning + userdetail
// ablagh button; merge duplicate nationalIds (synthetic); employment type
// (select + default badge + save); delivery settings API + beneficiary
// select + warnings; appearance card (theme/palette/font); mz project
// cards clickable; personnel stats cards (without/with retirees);
// server-side nationalId uniqueness (records conflict).
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v211-results.json + v211-console.log + shots v211-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v211');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v211-console.log';
const JSON_OUT = OUT + '/v211-results.json';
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

async function pullNow() {
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V211-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V211-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V211-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // Sync the pilot roster (with responsibilities) to the test server.
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('V211 seed roster pushed (14)', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via the roster/sync bulk push with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now, so fixtures
  // go through the supervisor bulk push (roster/sync) — the same path the
  // seed and the client pushRoster use. The 4-char pilot password '1234'
  // stays: login/verify paths are never length-checked. The public roster
  // entries read back carry no salt/hash; the server refills them.
  const FIXTURES = [
    { id: 'R-P02', name: "وحید اصفهانی", roleId: 'role-op', scopes: ["عمران و بازآفرینی فضاهای شهری", "خزانه‌داری", "منطقه ۱"], resp: [] },
  ];
  let fixturesOk = true;
  {
    const cur = await srvCall('/api/admin/roster', null, tok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await srvCall('/api/admin/roster/sync', { token: tok, roster: entries, rosterVersion: ver + 1 }, tok);
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('V211-2b fixtures created (R-P02)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('V211 fixtures synced to the client roster', fixturesLearned);
  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 15;
  }, 15000, 'roster sync to 15 entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)
  const roster = await srvCall('/api/admin/roster', null, tok);
  const r02 = (roster.body && roster.body.roster || []).find(r => r.id === 'R-P02');
  check('V211-3 roster synced (15 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 15 &&
    r02 && (r02.scopes || []).join(',').indexOf('منطقه ۱') >= 0, 'len=' + ((roster.body || {}).roster || []).length);

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V211-4 footer shows v4.13', foot.indexOf('v4.13') >= 0, foot.slice(0, 80));

  // ---- Personnel stats cards (item 7) ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  const stats = await evj(`(function(){
    var box = document.getElementById('userStatusCards');
    var total = scopedUsers().length;
    var retired = scopedUsers().filter(function(u){ return u.status === 'بازنشسته'; }).length;
    return JSON.stringify({ txt: box ? box.textContent : '', total: total, retired: retired, active: total - retired });
  })()`);
  check('V211-5 stats cards: "کلیه کاربران" (no retirees) + "با احتساب بازنشسته‌ها" present', stats.txt.indexOf('کلیه کاربران') >= 0 && stats.txt.indexOf('با احتساب بازنشسته‌ها') >= 0, JSON.stringify(stats));
  await shot('v211-stats.png');
  await ev(`(function(){ var k = document.querySelector('[data-kpi="ustatus:__active__"]'); if (k) k.click(); return 'ok'; })()`);
  await sleep(700);
  const filt = await evj(`(function(){ return JSON.stringify({ filter: userStatusFilter, hasRetired: userFilteredList().some(function(u){ return u.status === 'بازنشسته'; }), n: userFilteredList().length }); })()`);
  check('V211-6 "کلیه کاربران" card filters out retirees', filt.filter === '__active__' && filt.hasRetired === false, JSON.stringify(filt));
  await ev(`(function(){ var k = document.querySelector('[data-kpi="ustatus:__all__"]'); if (k) k.click(); return 'ok'; })()`);
  await sleep(700);
  const filt2 = await evj(`(function(){ return JSON.stringify({ filter: userStatusFilter }); })()`);
  check('V211-7 "با احتساب بازنشسته‌ها" card clears the filter', filt2.filter === '', JSON.stringify(filt2));

  // ---- Ablagh search + diff box + name-match warning (item 1) ----
  await ev(`(function(){ openDrawer('ablaghDrawer'); resetAblaghForm(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var s = document.getElementById('abSearch'); s.focus(); document.execCommand('insertText', false, 'حسین'); return 'ok'; })()`);
  const found = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('#abSearchResults .sr-row').length, txt: (document.getElementById('abSearchResults')||{textContent:''}).textContent }); })()`);
    return r.n >= 1 && r.txt.indexOf('همدانی') >= 0;
  }, 15000, 'ablagh search results');
  check('V211-8 ablagh search by name finds حسین همدانی', found, 'see v211-console.log');
  await shot('v211-ablagh-search.png');
  await ev(`(function(){ var b = document.querySelector('#abSearchResults .sr-row'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const looked = await evj(`(function(){ return JSON.stringify({ nid: document.getElementById('abNid').value, fn: document.getElementById('abFirstName').value, ln: document.getElementById('abLastName').value }); })()`);
  check('V211-9 ablagh search pick fills the form (U-P001)', looked.nid === '1389296078' && looked.fn === 'حسین' && looked.ln === 'همدانی', JSON.stringify(looked));
  // Uncheck one current access -> the diff box must list it as removed.
  await ev(`(function(){ var c = document.querySelector('#ablaghAccesses .acheck:checked'); if (c) c.click(); return 'ok'; })()`);
  await sleep(500);
  const diff = await evj(`(function(){ var b = document.getElementById('ablaghDiffBox'); return JSON.stringify({ vis: !!b && b.style.display !== 'none', txt: b ? b.textContent : '' }); })()`);
  check('V211-10 diff box shows the removed access before submit', diff.vis && diff.txt.indexOf('حذف می‌شود') >= 0, diff.txt.slice(0, 120));
  await ev(`(function(){ var c = document.querySelector('#ablaghAccesses .acheck:not(:checked)'); if (c) c.click(); return 'ok'; })()`);
  // Name-match warning: a fresh nationalId with an existing person's name.
  await ev(`(function(){
    var set = function(id, v){ var el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); };
    set('abNid', '1111111111'); set('abFirstName', 'حسین'); set('abLastName', 'همدانی');
    return 'ok'; })()`);
  await sleep(500);
  const warn = await evj(`(function(){ var w = document.getElementById('ablaghNameWarn'); return JSON.stringify({ vis: !!w && w.style.display !== 'none', txt: w ? w.textContent : '' }); })()`);
  check('V211-11 name-match warning shows for a fresh nid + existing name', warn.vis && warn.txt.indexOf('همدانی') >= 0, warn.txt.slice(0, 100));
  await ev(`(function(){ resetAblaghForm(); closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- User detail: ablagh button (item 1c) ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var a = document.querySelector('.user-link[data-id="U-P001"]'); if (a) a.click(); return 'ok'; })()`);
  const ud = await waitFor(async () => {
    const r = await evj(`(function(){ var b = document.getElementById('udAblaghBtn'); return JSON.stringify({ vis: !!b && b.style.display !== 'none', title: (document.getElementById('udTitle')||{textContent:''}).textContent }); })()`);
    return r.vis && r.title.indexOf('همدانی') >= 0;
  }, 15000, 'userdetail ablagh button');
  check('V211-12 user detail shows the "ابلاغ جدید" button (sup)', ud, 'see v211-console.log');
  await ev(`(function(){ var b = document.getElementById('udAblaghBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const udAb = await evj(`(function(){ return JSON.stringify({ nid: document.getElementById('abNid').value }); })()`);
  check('V211-13 userdetail ablagh button opens the form for that person', udAb.nid === '1389296078', JSON.stringify(udAb));
  await ev(`(function(){ resetAblaghForm(); closeDrawers(); showView('users'); return 'ok'; })()`);
  await sleep(400);

  // ---- Employment type (item 3): default badge -> explicit choice ----
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(600);
  const emp0 = await evj(`(function(){ return JSON.stringify({ val: document.getElementById('uEmploymentType').value, badge: document.getElementById('uEmpDefaultBadge').style.display !== 'none', note: document.getElementById('uEmpDefaultNote').style.display !== 'none' }); })()`);
  check('V211-14 employment type defaults to et-rasmi (رسمی) with the "پیش‌فرض" badge (seed record)', emp0.val === 'et-rasmi' && emp0.badge === true && emp0.note === true, JSON.stringify(emp0)); /* v2.30-DRV211: select values are ids now */
  await ev(`(function(){ var s = document.getElementById('uEmploymentType'); s.value = 'et-sherkati'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`); /* v2.30-DRV211 */
  await sleep(300);
  const emp1 = await evj(`(function(){ return JSON.stringify({ badge: document.getElementById('uEmpDefaultBadge').style.display !== 'none' }); })()`);
  check('V211-15 choosing a type hides the default badge', emp1.badge === false, JSON.stringify(emp1));
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const emp2 = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); return JSON.stringify({ t: u ? u.employmentType : '', set: !!(u && u.employmentTypeSet) }); })()`);
  check('V211-16 saved: U-P001 is et-sherkati (شرکتی) + explicit', emp2.t === 'et-sherkati' && emp2.set === true, JSON.stringify(emp2)); /* v2.30-DRV211 */

  // ---- Delivery settings API (item 3) ----
  const dsGet = await srvCall('/api/delivery-settings?token=' + encodeURIComponent(tok));
  check('V211-17 GET /api/delivery-settings: 200 + safe defaults, removed keys absent (v2.30)', dsGet.status === 200 && dsGet.body.allowCorpCustodian === undefined && dsGet.body.warnCorpCustodianText === undefined && dsGet.body.warnCorpAblagh === undefined && dsGet.body.warnOfficialBeneficiary === true && dsGet.body.beneficiaryRequired === false, JSON.stringify(dsGet.body));
  const dsPost = await srvCall('/api/delivery-settings', { token: tok, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'متن تستی رسمی', warnRetiredCustodianText: 'متن تستی بازنشسته' }); /* v2.30-DRV211: removed keys dropped */
  check('V211-18 POST /api/delivery-settings as sup -> 200', dsPost.status === 200 && dsPost.body.ok === true, JSON.stringify(dsPost.body));
  const dsGet2 = await srvCall('/api/delivery-settings?token=' + encodeURIComponent(tok));
  check('V211-19 settings round-trip (custom texts persisted)', dsGet2.status === 200 && dsGet2.body.warnOfficialBeneficiaryText === 'متن تستی رسمی' && dsGet2.body.warnRetiredCustodianText === 'متن تستی بازنشسته', JSON.stringify(dsGet2.body)); /* v2.30-DRV211 */
  // Restore safe defaults for the warning test below.
  await srvCall('/api/delivery-settings', { token: tok, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' });
  await ev(`(function(){ refreshDeliverySettings(); return 'ok'; })()`);
  await sleep(500);

  // ---- Delivery save with warnings (item 3): شرکتی custodian + رسمی beneficiary ----
  const benId = await evj(`(function(){ var u = users.find(function(x){ return x.id !== 'U-P001' && employmentTypeEffective(x) === 'et-rasmi' && x.nationalId; }); return JSON.stringify({ id: u ? u.id : '' }); })()`);
  const benId2 = await evj(`(function(){ var u = users.find(function(x){ return x.id !== 'U-P001' && x.id !== ${J(benId.id)} && employmentTypeEffective(x) === 'et-rasmi' && x.nationalId; }); return JSON.stringify({ id: u ? u.id : '' }); })()`); /* v2.30-DRV211: a second رسمی user — U-P001 is شرکتی now, so the custodian must be an eligible (رسمی) user and the beneficiary another رسمی user */
  await ev(`(function(){ openDrawer('delivDrawer'); resetDelivForm(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){
    var c = document.getElementById('dCustodian'); c.value = ${J(benId.id)}; c.dispatchEvent(new Event('change', {bubbles:true}));
    var b = document.getElementById('dBeneficiary'); b.value = ${J(benId2.id)}; b.dispatchEvent(new Event('change', {bubbles:true}));
    return 'ok'; })()`);
  await sleep(500);
  const benSel = await evj(`(function(){ var b = document.getElementById('dBeneficiary'); return JSON.stringify({ tag: b ? b.tagName : '', val: b ? b.value : '', opts: b ? b.options.length : 0 }); })()`);
  check('V211-20 beneficiary is a personnel select (not free text)', benSel.tag === 'SELECT' && benSel.opts > 10 && benSel.val === benId2.id, JSON.stringify(benSel)); /* v2.30-DRV211 */
  const delivBefore = await ev(`(function(){ return deliveries.length; })()`);
  await ev(`(function(){ document.getElementById('delivSaveBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const delivAfter = await evj(`(function(){ var d = deliveries[0]; return JSON.stringify({ n: deliveries.length, cust: d ? d.custodianId : '', benId: d ? (d.beneficiaryId || '') : '', ben: d ? d.beneficiary : '' }); })()`);
  check('V211-21 delivery saved with eligible custodian + official-beneficiary warning confirmed (human confirm stubbed)', delivAfter.n === delivBefore + 1 && delivAfter.cust === benId.id && delivAfter.benId === benId2.id, JSON.stringify(delivAfter)); /* v2.30-DRV211: U-P001 is شرکتی (ineligible) now — the corp-custodian warning is gone, replaced by the hard gate */

  // ---- Beneficiary-required switch (item 3) ----
  await srvCall('/api/delivery-settings', { token: tok, warnOfficialBeneficiary: true, beneficiaryRequired: true, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' });
  await ev(`(function(){ refreshDeliverySettings(); openDrawer('delivDrawer'); resetDelivForm(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var c = document.getElementById('dCustodian'); c.value = ${J(benId.id)}; c.dispatchEvent(new Event('change', {bubbles:true})); document.getElementById('delivSaveBtn').click(); return 'ok'; })()`); /* v2.30-DRV211: eligible custodian, so only the beneficiary-required error fires */
  await sleep(700);
  const reqErr = await evj(`(function(){ return JSON.stringify({ err: (document.getElementById('delivErr')||{textContent:''}).textContent }); })()`);
  check('V211-22 beneficiary-required: save without a beneficiary shows the error', reqErr.err.indexOf('بهره‌بردار') >= 0, JSON.stringify(reqErr));
  await srvCall('/api/delivery-settings', { token: tok, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' });
  await ev(`(function(){ refreshDeliverySettings(); resetDelivForm(); closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- Appearance card (item 5) ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ showSettingsSection('appearance'); renderAppearanceSettings(); return 'ok'; })()`);
  const ap = await waitFor(async () => {
    const r = await evj(`(function(){ var p = document.getElementById('apPalette'); return JSON.stringify({ has: !!p, val: p ? p.value : '' }); })()`);
    return r.has && r.val === 'blue';
  }, 20000, 'appearance settings fields');
  check('V211-23 appearance card renders (palette defaults to blue)', ap, 'see v211-console.log');
  await ev(`(function(){ var p = document.getElementById('apPalette'); p.value = 'green'; p.dispatchEvent(new Event('change', {bubbles:true})); var f = document.getElementById('apFontSize'); f.value = 'large'; f.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(500);
  const ap2 = await evj(`(function(){ return JSON.stringify({ accent: document.documentElement.style.getPropertyValue('--accent'), fsLg: document.documentElement.classList.contains('fs-lg'), stored: localStorage.getItem('kb-appearance-v1') || '' }); })()`);
  check('V211-24 green palette + large font apply live (CSS vars + class)', (ap2.accent === '#6ee7b7') && ap2.fsLg === true && ap2.stored.indexOf('green') >= 0, JSON.stringify(ap2));
  await shot('v211-appearance.png');
  await ev(`(function(){ var p = document.getElementById('apPalette'); p.value = 'blue'; p.dispatchEvent(new Event('change', {bubbles:true})); var f = document.getElementById('apFontSize'); f.value = 'normal'; f.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  const ap3 = await evj(`(function(){ return JSON.stringify({ accent: document.documentElement.style.getPropertyValue('--accent'), fsLg: document.documentElement.classList.contains('fs-lg') }); })()`);
  check('V211-25 appearance resets to blue / normal', (ap3.accent === '#67e8f9') && ap3.fsLg === false, JSON.stringify(ap3));
  // Settings cards for both new sections exist (sup sees both).
  const cards = await evj(`(function(){ return JSON.stringify({ ap: !!document.querySelector('[data-setsec="appearance"]'), dl: !!document.querySelector('[data-setsec="delivery"]') }); })()`);
  check('V211-26 settings cards: appearance + delivery present', cards.ap === true && cards.dl === true, JSON.stringify(cards));
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);

  // ---- MZ project card click (item 6) ----
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(900);
  const mz = await evj(`(function(){ var c = document.querySelector('.mz-card[data-mzproject]'); return JSON.stringify({ has: !!c, id: c ? c.dataset.mzproject : '' }); })()`);
  check('V211-27 mz project cards carry data-mzproject', mz.has === true && !!mz.id, JSON.stringify(mz));
  if (mz.has) {
    await ev(`(function(){ var c = document.querySelector('.mz-card[data-mzproject]'); if (c) c.click(); return 'ok'; })()`);
    await sleep(700);
    const mz2 = await evj(`(function(){ return JSON.stringify({ filter: mzProjectFilter, sel: (document.getElementById('mzProjectSel')||{value:''}).value }); })()`);
    check('V211-28 clicking a project card filters the board to that project', mz2.filter === mz.id, JSON.stringify(mz2));
  }

  // ---- Server-side nationalId uniqueness (item 4) ----
  const dup = await srvCall('/api/records', { token: tok, records: [{ collection: 'users', id: 'U-2X', data: { id: 'U-2X', firstName: 'تست', lastName: 'تکراری', nationalId: '1389296078' }, baseVersion: 0 }] });
  const dupC = (dup.body && dup.body.conflicts) || [];
  check('V211-29 duplicate nationalId via API: conflict with the owner as serverData, nothing applied', dup.status === 200 && (dup.body.applied || []).length === 0 && dupC.length === 1 && dupC[0].id === 'U-2X' && JSON.stringify(dupC[0].serverData || '').indexOf('1389296078') >= 0, JSON.stringify(dup.body).slice(0, 200));

  // ---- Merge duplicate nationalIds, synthetic (item 2) ----
  const mg = await evj(`(function(){
    users.push({ id: 'U-DUP1', firstName: 'تست', lastName: 'تکراری', nationalId: '9999999999', unit: '', post: '', status: 'در حال کار', accesses: ACCESS_CATALOG.map(function(c){ return { key: c.key, title: c.title, checked: c.key === 'a01' || c.key === 'a02', note: '' }; }) });
    users.push({ id: 'U-DUP2', firstName: '', lastName: '', nationalId: '9999999999', unit: '', post: '', status: 'در حال کار', accesses: [] });
    var n = mergeDuplicateNationalIds();
    var left = users.filter(function(u){ return (u.nationalId || '') === '9999999999'; });
    var kept = left[0] || {};
    var checked = (kept.accesses || []).filter(function(a){ return a.checked; }).length;
    return JSON.stringify({ merged: n, left: left.length, keptId: kept.id || '', checked: checked, firstName: kept.firstName || '' });
  })()`);
  check('V211-30 merge: 2 synthetic dupes -> 1 record, accesses + name kept', mg.merged === 1 && mg.left === 1 && mg.checked === 2 && mg.firstName === 'تست', JSON.stringify(mg));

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
