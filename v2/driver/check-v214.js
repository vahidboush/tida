// v2.14 checks: scope picker — separate window with search + region grouping.
// - The roster row has an «انتخاب محدوده» button and a summary line instead of
//   the old flat <details> with ~29 checkboxes.
// - The picker groups the 28 units by the 7 dashboard regions (منطقه ۱..۶ +
//   شهرداری مرکز); units with no region in the data model land in «سایر واحدها».
// - Live search filters units (and matches region names); per-group
//   «انتخاب همه»/«پاک‌کردن» act on the visible (filtered) units; the summary
//   counts the selection; save stages into the row, cancel discards; the
//   row's «ذخیره» button writes the scope to the server (data flow unchanged).
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v214-results.json + v214-console.log + shots v214-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v214');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v214-console.log';
const JSON_OUT = OUT + '/v214-results.json';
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

// Supervisor login with one retry after a 65s wait if the auth rate limiter
// (CC6.8: 10 verify calls per minute per IP) is still hot from the previous
// driver in the battery.
async function loginSup() {
  let sup = await loginAs('supervisor', '1234', 'sup');
  if (sup.level === 'sup') return sup;
  note('supervisor login did not succeed at once; waiting 65s for the rate-limit window and retrying once');
  await ev(`(function(){ var b=document.getElementById('adminCancel'); if (b) b.click(); else closeAdminDlg(); return 'ok'; })()`);
  await sleep(65000);
  return await loginAs('supervisor', '1234', 'sup');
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

// Reads the picker state: open?, title, summary, group heads, visible units,
// checked units (all, not just visible).
async function pickerState() {
  return await evj(`(function(){
    var d = document.getElementById('scopeDlg');
    if (!d) return JSON.stringify({ exists: false });
    var heads = Array.from(document.querySelectorAll('#scopeDlgGroups .scope-group-head > span:first-child')).map(function(s){ return s.textContent; });
    var boxes = Array.from(document.querySelectorAll('#scopeDlgGroups [data-scope-unit]'));
    var checked = boxes.filter(function(c){ return c.checked; }).map(function(c){ return c.dataset.scopeUnit; });
    return JSON.stringify({ exists: true, open: !!d.open, title: (document.getElementById('scopeDlgTitle')||{textContent:''}).textContent, summary: (document.getElementById('scopeDlgSummary')||{textContent:''}).textContent, heads: heads, visible: boxes.length, checked: checked });
  })()`);
}

async function rowInfo(id) {
  return await evj(`(function(){
    var row = document.querySelector('[data-roster-row="' + ${J(id)} + '"]');
    if (!row) return JSON.stringify({ found: false });
    var checked = Array.from(row.querySelectorAll('.roster-scope:checked')).map(function(c){ return c.value; });
    var sum = row.querySelector('.scope-row-summary');
    return JSON.stringify({ found: true, hasPickBtn: !!row.querySelector('[data-scope-pick]'), hasFlatDetails: row.textContent.indexOf('محدوده (واحدها)') >= 0, summary: sum ? sum.textContent : '', checked: checked });
  })()`);
}

async function setSearch(q) {
  await ev(`(function(){ var s=document.getElementById('scopeDlgSearch'); if(!s) return 'noinput'; s.value=${J(q)}; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
}

async function clickPickerBtn(sel) {
  await ev(`(function(){ var b=document.querySelector(${J(sel)}); if(!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(500);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('dir','rtl'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V214-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginSup();
  check('V214-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V214-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // Sync the pilot roster to the test server, then learn the first op (1149495006)
  // (same sequence as the v213 driver: first sync pushes, next sync merges).
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  let learned = false;
  for (let i = 0; i < 8 && !learned; i++) {
    await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`);
    const s = await evj(`(function(){ return JSON.stringify({ has: admin.roster.some(function(r){ return r.username === '1149495006'; }) }); })()`);
    learned = s.has === true;
    if (!learned) await sleep(2000);
  }
  check('V214-3 roster synced incl. first realistic op (1149495006)', learned, 'see v214-console.log');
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
  check('V214 seed roster pushed (14)', seedPushed);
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
  check('V214-3b fixture created (R-P02)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('V214 fixtures synced to the client roster', fixturesLearned);


  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V214-4 footer shows v3.10', foot.indexOf('v3.10') >= 0, foot.slice(0, 80));

  // Test subject: the first plain op-level operator (not AD).
  const subj = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.id === 'R-P02'; }); // v2.25-REALISTIC-ROSTER: the fixture is the v2.24 subject (3 scopes)
    return JSON.stringify(e ? { id: e.id, name: e.name, scopes: e.scopes || [] } : null);
  })()`);
  check('V214-5 test subject found (first plain role-op)', !!subj && !!subj.id, JSON.stringify(subj || {}));
  if (!subj || !subj.id) return;
  const origScopes = (subj.scopes || []).slice();

  await openRosterSettings();
  await ev(`(function(){ pickRosterEntry(${J(subj.id)}); return 'ok'; })()`); /* v2.17-ROSTER-DROPDOWN: pick once — the row stays rendered; picking again would wipe the picker's staged checkboxes */
  await sleep(300);
  const ri0 = await rowInfo(subj.id);
  check('V214-6 row has «انتخاب محدوده» button, no flat scope <details>', ri0.found && ri0.hasPickBtn && !ri0.hasFlatDetails, JSON.stringify(ri0).slice(0, 200));
  const fa = n => String(n).replace(/[0-9]/g, c => '۰۱۲۳۴۵۶۷۸۹'[+c]);
  const expSummary = origScopes.length ? ('محدوده: ' + fa(origScopes.length) + ' واحد انتخاب شده') : 'محدوده: تعیین نشده'; /* v2.17-COVERAGE-SCOPE: empty scopes no longer mean "all units" */
  check('V214-7 row summary matches the entry scopes', ri0.summary === expSummary, JSON.stringify({ summary: ri0.summary, expected: expSummary }));

  // ---- Open the picker ----
  await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
  const p0 = await pickerState();
  check('V214-8 picker opens with the operator name in the title', p0.open === true && p0.title.indexOf(subj.name) >= 0, JSON.stringify({ title: p0.title, open: p0.open }));
  const expHeads = ['منطقه ۱', 'منطقه ۲', 'منطقه ۳', 'منطقه ۴', 'منطقه ۵', 'منطقه ۶', 'شهرداری مرکز', 'سایر واحدها'];
  check('V214-9 picker groups: 7 regions + «سایر واحدها» (8 groups, 28 units)', p0.heads.length === 8 && expHeads.every(function(h){ return p0.heads.indexOf(h) >= 0; }) && p0.visible === 28, JSON.stringify({ heads: p0.heads, visible: p0.visible }));
  check('V214-10 picker pre-checks the entry scopes (' + origScopes.length + ')', p0.checked.length === origScopes.length && origScopes.every(function(u){ return p0.checked.indexOf(u) >= 0; }), JSON.stringify({ checked: p0.checked }));
  check('V214-11 picker summary counts the selection', p0.summary.indexOf('۳ از ۲۸') >= 0, JSON.stringify({ summary: p0.summary }));
  await shot('v214-scope-dialog.png');

  // ---- Live search ----
  await setSearch('پسماند');
  const pS1 = await pickerState();
  check('V214-12 search «پسماند» shows exactly 1 unit', pS1.visible === 1 && pS1.heads.length === 1 && pS1.heads[0] === 'سایر واحدها', JSON.stringify({ visible: pS1.visible, heads: pS1.heads }));
  await shot('v214-scope-search.png');
  await setSearch('منطقه');
  const pS2 = await pickerState();
  check('V214-13 search «منطقه» matches the region names (6 units)', pS2.visible === 6, JSON.stringify({ visible: pS2.visible, heads: pS2.heads }));
  await setSearch('zzz-no-such-unit');
  const pS3 = await pickerState();
  check('V214-14 search with no match shows the empty message', pS3.visible === 0, JSON.stringify({ visible: pS3.visible }));
  await setSearch('');
  const pS4 = await pickerState();
  check('V214-15 clearing the search restores all 28 units', pS4.visible === 28, JSON.stringify({ visible: pS4.visible }));

  // ---- Per-group select-all, then one manual check ----
  await clickPickerBtn('[data-scope-all="شهرداری مرکز"]');
  const pA = await pickerState();
  check('V214-16 select-all «شهرداری مرکز»: 6 in the group, 9 total (3 + 6, no overlap)', pA.checked.length === 9 && pA.summary.indexOf('۹ از ۲۸') >= 0, JSON.stringify({ checked: pA.checked.length, summary: pA.summary }));
  await ev(`(function(){ var c=document.querySelector('[data-scope-unit="منطقه ۳"]'); if(!c) return 'nocheck'; c.checked = true; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  const pB = await pickerState();
  check('V214-17 manual check «منطقه ۳»: 10 total', pB.checked.length === 10 && pB.summary.indexOf('۱۰ از ۲۸') >= 0, JSON.stringify({ checked: pB.checked.length, summary: pB.summary }));

  // ---- Save stages into the row (no server write yet) ----
  await clickPickerBtn('#scopeDlgSave');
  await sleep(400);
  const pC = await pickerState();
  const ri1 = await rowInfo(subj.id);
  check('V214-18 picker save closes the dialog and stages 10 units in the row', pC.open === false && ri1.checked.length === 10 && ri1.summary.indexOf('۱۰ واحد') >= 0, JSON.stringify({ open: pC.open, summary: ri1.summary, checked: ri1.checked.length }));

  // ---- Row save writes the scope to the server ----
  await ev(`(function(){ var row=document.querySelector('[data-roster-row="' + ${J(subj.id)} + '"]'); var b=row ? row.querySelector('[data-roster-save]') : null; if(!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(1500);
  const srvScopes = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    const e = (r.body && r.body.roster || []).find(function(x){ return x.id === subj.id; });
    return e && Array.isArray(e.scopes) && e.scopes.length === 10 && e.scopes.indexOf('منطقه ۳') >= 0;
  }, 15000, 'server roster carries the 10-unit scope');
  const rSrv = await srvCall('/api/admin/roster', null, tok);
  const srvEntry = (rSrv.body && rSrv.body.roster || []).find(function(x){ return x.id === subj.id; });
  check('V214-19 row save writes the 10-unit scope to the server', srvScopes && srvEntry && srvEntry.scopes.length === 10, JSON.stringify({ scopes: srvEntry ? srvEntry.scopes : null }));
  await ev(`(function(){ var row=document.querySelector('[data-roster-row="' + ${J(subj.id)} + '"]'); if(row) row.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(400);
  await shot('v214-scope-summary.png');

  // ---- Reopen: the staged scope is still there ----
  await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
  const pD = await pickerState();
  check('V214-20 reopening the picker shows the saved 10 units checked', pD.open === true && pD.checked.length === 10, JSON.stringify({ checked: pD.checked.length }));

  // ---- Cancel discards: uncheck one, cancel, reopen -> still 10 ----
  await ev(`(function(){ var c=document.querySelector('[data-scope-unit="منطقه ۳"]'); if(!c) return 'nocheck'; c.checked = false; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  await clickPickerBtn('#scopeDlgCancel');
  await sleep(400);
  await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
  const pE = await pickerState();
  check('V214-21 cancel discards the change (still 10 checked)', pE.open === true && pE.checked.length === 10 && pE.checked.indexOf('منطقه ۳') >= 0, JSON.stringify({ checked: pE.checked.length }));
  await clickPickerBtn('#scopeDlgCancel');
  await sleep(400);

  // ---- Clear-all + save -> «همه واحدها», server scopes [] ----
  await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
  await ev(`(function(){ document.querySelectorAll('[data-scope-clear]').forEach(function(b){ b.click(); }); return 'ok'; })()`);
  await sleep(500);
  const pF = await pickerState();
  check('V214-22 clear-all in every group empties the selection', pF.checked.length === 0 && pF.summary.indexOf('۰ از ۲۸') >= 0 && pF.summary.indexOf('خالی = هیچ واحدی') >= 0, JSON.stringify({ checked: pF.checked.length, summary: pF.summary }));
  await clickPickerBtn('#scopeDlgSave');
  await sleep(400);
  const ri2 = await rowInfo(subj.id);
  check('V214-23 after clear-all save the row summary is «محدوده: تعیین نشده»', ri2.checked.length === 0 && ri2.summary === 'محدوده: تعیین نشده', JSON.stringify({ summary: ri2.summary }));
  await ev(`(function(){ var row=document.querySelector('[data-roster-row="' + ${J(subj.id)} + '"]'); var b=row ? row.querySelector('[data-roster-save]') : null; if(!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(1500);
  const cleared = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    const e = (r.body && r.body.roster || []).find(function(x){ return x.id === subj.id; });
    return e && Array.isArray(e.scopes) && e.scopes.length === 0;
  }, 15000, 'server roster scopes cleared');
  check('V214-24 row save writes the empty scope to the server', cleared, 'see v214-console.log');

  // ---- Restore the original scopes (leave no trace) ----
  await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
  for (const u of origScopes) {
    await ev(`(function(){ var c=document.querySelector('[data-scope-unit=' + JSON.stringify(${J(u)}) + ']'); if(!c) return 'nocheck'; c.checked = true; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
    await sleep(150);
  }
  await clickPickerBtn('#scopeDlgSave');
  await sleep(400);
  await ev(`(function(){ var row=document.querySelector('[data-roster-row="' + ${J(subj.id)} + '"]'); var b=row ? row.querySelector('[data-roster-save]') : null; if(!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(1500);
  const restored = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    const e = (r.body && r.body.roster || []).find(function(x){ return x.id === subj.id; });
    return e && Array.isArray(e.scopes) && e.scopes.length === origScopes.length && origScopes.every(function(u){ return e.scopes.indexOf(u) >= 0; });
  }, 15000, 'server roster restores the original scopes');
  check('V214-25 original scopes restored on the server', restored, JSON.stringify({ orig: origScopes }));
  await closeSettings();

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
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); try { app.quit(); } catch (e2) {} }
});
