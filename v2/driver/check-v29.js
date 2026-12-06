// v2.9 checks: ابلاغ با زبان طبیعی (سرتاسر با موک اولاما) + org.chart /
// org.coverage + مسیریابی تریاژ به راهبر محل + bump نسخه به v2.9.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   MOCK=http://127.0.0.1:11434 (mock Ollama, started by run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v29-results.json + v29-console.log + shots v29-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v29');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const LOG = OUT + '/v29-console.log';
const JSON_OUT = OUT + '/v29-results.json';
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

async function aiSettings(tok, body) {
  return srvCall('/api/ai/settings', body ? Object.assign({ token: tok }, body) : null, body ? null : tok);
}

async function pullNow() {
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V29-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V29-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V29-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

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
  check('V29 seed roster pushed (14)', seedPushed);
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
    { id: 'R-P03', name: "مهسا شیرازی", roleId: 'role-op', scopes: ["برنامه و بودجه", "بازرسی", "منطقه ۲", "فناوری اطلاعات و ارتباطات"], resp: [] },
    { id: 'R-P09', name: "آریا حسنی", roleId: 'role-op', scopes: ["مالی و اقتصادی", "منطقه ۲", "خزانه‌داری", "بازرسی", "سیما، منظر و فضای سبز شهری"], resp: [] },
    { id: 'R-P12', name: "عبدالله صادقی", roleId: 'role-sw', scopes: ["درآمدهای عمومی", "سرمایه‌گذاری و مشارکت‌های مردمی", "امور زیربنایی و حمل‌ونقل شهری", "خدمات شهری"], resp: ["a04", "a05"] },
    { id: 'R-P15', name: "سودابه سلطانی", roleId: 'role-sw', scopes: ["مدیریت آرامستان‌ها", "مدیریت پسماند", "فرهنگی، اجتماعی و ورزشی"], resp: ["a03", "a06", "a07"] },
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
  check('V29-2b fixtures created (R-P02/R-P03/R-P09/R-P12/R-P15)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02", "R-P03", "R-P09", "R-P12", "R-P15"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('V29 fixtures synced to the client roster', fixturesLearned);
  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 19;
  }, 15000, 'roster sync to 19 entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)
  const roster = await srvCall('/api/admin/roster', null, tok);
  const r02 = (roster.body && roster.body.roster || []).find(r => r.id === 'R-P02');
  check('V29-3 roster synced (19 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 19 && !!r02 && (r02.scopes || []).indexOf('منطقه ۱') >= 0, 'status=' + roster.status + ' n=' + (roster.body.roster || []).length);

  // v2.25-ROUTE-A (V29-9/12/15/16/17/20/21): the realistic seed operators
  // cover ALL 28 units and their numeric national-ID ids sort before the
  // R-Pxx fixtures, so ablaghRRPick (first role-op covering the unit, by ID
  // order) always picks a seed operator (1149495006) instead of the fixture
  // the checks expect (R-P02/R-P09/R-P03). Narrow the 8 seed operators to
  // the single unit 'حراست' (a real unit no v29 check uses), so the fixtures
  // win the routing for every unit the checks use. Node-side roster/sync
  // round-trip: the server keeps stored salt/hash for entries it already has,
  // so the hash-less public GET can be posted back; rosterVersion must exceed
  // the server's. The client then re-learns the narrowed scopes via
  // admin.syncWithServer (merge by id, carries sr.scopes down).
  const FIXTURE_OPS = ['R-P02', 'R-P03', 'R-P09'];
  const narrowOk = await (async () => {
    const cur = await srvCall('/api/admin/roster', null, tok);
    if (!(cur.status === 200 && Array.isArray(cur.body.roster))) return false;
    const narrowed = cur.body.roster.map(e => {
      if (e.roleId === 'role-op' && FIXTURE_OPS.indexOf(e.id) < 0) return Object.assign({}, e, { scopes: ['حراست'] });
      return e;
    });
    const ver = (cur.body.rosterVersion || 0) + 1;
    const r = await srvCall('/api/admin/roster/sync', { token: tok, roster: narrowed, rosterVersion: ver }, tok);
    return r.status === 200 && r.body && r.body.ok === true && !r.body.stale;
  })();
  check('V29-3b seed operators narrowed to حراست (routing root cause A)', narrowOk);
  const narrowedLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ bad: (admin.roster || []).filter(function(r){ return r.roleId === 'role-op' && ['R-P02','R-P03','R-P09'].indexOf(r.id) < 0 && (r.scopes || []).some(function(s){ return s !== 'حراست'; }); }).length }); })()`);
    return n.bad === 0;
  }, 30000, 'narrowed scopes synced to client');
  check('V29-3c narrowed scopes synced to the client roster', narrowedLearned);

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V29-4 footer shows v3.52', foot.indexOf('v3.52') >= 0, foot.slice(0, 80));

  // Enable AI with the mock Ollama.
  const en = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V29-5 enable AI with mock Ollama -> 200', en.status === 200 && en.body.enabled === true, JSON.stringify(en.body));
  const h1 = await srvCall('/api/ai/health', null, tok);
  check('V29-6 health reachable with mock', h1.status === 200 && h1.body.reachable === true, JSON.stringify(h1.body));

  // ---- org.chart / org.coverage via the command API ----
  const chart = await srvCall('/api/ai/command', { token: tok, text: 'چارت سازمان' });
  const chartUnits = (chart.body && chart.body.result && chart.body.result.units) || [];
  const m1 = chartUnits.find(u => u.name === 'منطقه ۱');
  check('V29-7 org.chart command: units include منطقه ۱ (live)', chart.status === 200 && chart.body.kind === 'result' && chart.body.tool === 'org.chart' && !!m1 && m1.count >= 1, JSON.stringify(chartUnits.slice(0, 3)));
  const cov = await srvCall('/api/ai/command', { token: tok, text: 'پوشش منطقه ۱' });
  const covR = (cov.body && cov.body.result && cov.body.result.rahebaran) || [];
  const covE = (cov.body && cov.body.result && cov.body.result.experts) || [];
  check('V29-8 org.coverage command: راهبر منطقه ۱ = وحید اصفهانی, experts include عبدالله صادقی', cov.status === 200 && cov.body.tool === 'org.coverage' && covR.some(r => r.id === 'R-P02' && r.name === 'وحید اصفهانی') && covE.some(e => e.id === 'R-P12'), 'rahebaran=' + JSON.stringify(covR.map(r => r.name)) + ' experts=' + JSON.stringify(covE.map(e => e.name)));

  // ---- ابلاغ با زبان طبیعی via API: preview, then confirm ----
  const beforeCount = await ev(`(function(){ return tickets.length; })()`);
  const ab = await srvCall('/api/ai/command', { token: tok, text: 'ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات' });
  const abPrev = (ab.body && ab.body.preview) || '';
  check('V29-9 ablagh command: confirm card with person + expert + راهبر (v2.28: source راهبر NOT CC\'d)', ab.status === 200 && ab.body.kind === 'confirm' && ab.body.tool === 'ablagh.create' && !!ab.body.confirmId && abPrev.indexOf('حسین همدانی') >= 0 && abPrev.indexOf('عبدالله صادقی') >= 0 && abPrev.indexOf('وحید اصفهانی') >= 0 && abPrev.indexOf('آریا حسنی') < 0, abPrev.slice(0, 200));
  const countDuring = await ev(`(function(){ return tickets.length; })()`);
  check('V29-10 before confirm: no ticket created yet (human in the loop)', countDuring === beforeCount, 'before=' + beforeCount + ' during=' + countDuring);
  const abConf = await srvCall('/api/ai/command/confirm', { token: tok, confirmId: ab.body.confirmId });
  check('V29-11 confirm ابلاغ: 200 + 1 ticket code', abConf.status === 200 && abConf.body && abConf.body.result && (abConf.body.result.ticketCodes || []).length === 1, JSON.stringify(abConf.body && abConf.body.result));
  await pullNow();
  await sleep(800);
  const t1 = await evj(`(function(){
    var t = (tickets || []).find(function(x){ return x.origin === 'ablagh' && x.accessKey === 'a05' && x.requesterId === 'U-P001'; });
    var n = (tickets || []).find(function(x){ return x.origin === 'transfer-notice' && x.requesterId === 'U-P001'; }); /* v2.28-AD-UPDATE-TICKET: single departure notice to the source operator */
    var u = (users || []).find(function(x){ return x.nationalId === '1389296078'; });
    var pn = (function(){ if (!u) return ''; var ps = (typeof posts !== 'undefined' ? posts : []); var p = ps.find(function(x){ return x.id === u.post; }); return p ? p.name : ''; })(); /* v2.25-V29-12-POSTID */
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', cc: t ? (t.ccIds || []) : [], post: u ? u.post : '', postName: pn, unit: u ? u.unit : '', notice: !!n, noticeAssignee: n ? n.assigneeId : '', noticeDesc: n ? (n.desc || '') : '' });
  })()`);
  /* v2.25-V29-12-POSTID: the record stores the post id (ablagh.go:344; v27-9 precedent) — the old expectation (raw name) only passed while the seed posts never reached the server (lost-save behavior fixed by v2.25-INIT-RACE). The display name is asserted via the client-side resolution the UI uses. */
  check('V29-12 a05 ticket → assignee R-P12 + CC destination only (R-P02, مالی->منطقه ۱) + single departure notice to R-P09, user post/unit updated', t1.has && t1.assignee === 'R-P12' && t1.cc.length === 1 && t1.cc[0] === 'R-P02' && t1.notice && t1.noticeAssignee === 'R-P09' && t1.noticeDesc.indexOf('داره می‌ره به') >= 0 && t1.post === 'post-6' && t1.postName === 'کارشناس فناوری اطلاعات' && t1.unit === 'منطقه ۱', JSON.stringify(t1));

  // ---- ابلاغ با زبان طبیعی via the UI command box (second person) ----
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(600);
  await shot('v29-ai-view.png');
  // v2.83-AUDIT: AI was enabled via API (V29-5), bypassing the settings-save
  // forced refresh — the v2.82 gate reads stale client state, so refresh here
  // (as the UI save does) and wait for the gate to open before sending.
  await ev(`(function(){ refreshAIState(true); return 'ok'; })()`);
  await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ dis: document.getElementById('aiCmdSendBtn').disabled }); })()`);
    return r.dis === false;
  }, 20000, 'AI command box enabled');
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='ابلاغ نسرین هاشمی به منطقه ۱ با نقش کارشناس فناوری اطلاعات'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const uiCard = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasConfirm: !!document.getElementById('aiConfirmBtn'), txt: (document.getElementById('aiCmdResult')||{textContent:''}).textContent }); })()`);
    return r.hasConfirm && r.txt.indexOf('نسرین هاشمی') >= 0 && r.txt.indexOf('سامان‌شهر') >= 0;
  }, 20000, 'UI ablagh confirm card');
  check('V29-13 UI command box: ابلاغ preview card for نسرین هاشمی (a05 + a03)', uiCard, 'see v29-console.log');
  await shot('v29-ablagh-preview.png');
  await ev(`(function(){ document.getElementById('aiConfirmBtn').click(); return 'ok'; })()`);
  const uiCreated = await waitFor(async () => {
    const n = await ev(`(function(){ return tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === 'U-P022'; }).length; })()`);
    return n === 2;
  }, 20000, 'UI ablagh tickets created');
  check('V29-14 UI confirm: 2 ابلاغ tickets for نسرین هاشمی (a05 expert + a03 supervisor queue)', uiCreated, 'see v29-console.log');
  await pullNow();
  await sleep(800);
  const t2 = await evj(`(function(){
    var ts = (tickets || []).filter(function(x){ return x.origin === 'ablagh' && x.requesterId === 'U-P022'; });
    var a03 = ts.find(function(x){ return x.accessKey === 'a03'; });
    var a05 = ts.find(function(x){ return x.accessKey === 'a05'; });
    return JSON.stringify({ n: ts.length, a03assignee: a03 ? a03.assigneeId : '', a03cc: a03 ? (a03.ccIds || []) : [], a05assignee: a05 ? a05.assigneeId : '', a05cc: a05 ? (a05.ccIds || []) : [] });
  })()`);
  check('V29-15 a03 → R-P15 (a03 expert) + CC R-P02, a05 → R-P12 + CC R-P02', t2.n === 2 && t2.a03assignee === 'R-P15' && t2.a03cc.length === 1 && t2.a03cc[0] === 'R-P02' && t2.a05assignee === 'R-P12' && t2.a05cc.length === 1 && t2.a05cc[0] === 'R-P02', JSON.stringify(t2));

  // ---- Triage routes to the راهبر of the ticket's unit (T-P10, منطقه ۱) ----
  const triApi = await srvCall('/api/ai/triage', { token: tok, ticketId: 'T-P10' });
  check('V29-16 triage T-P10 (منطقه ۱): assigneeHint = وحید اصفهانی, assigneeId = R-P02', triApi.status === 200 && triApi.body.assigneeHint === 'وحید اصفهانی' && triApi.body.assigneeId === 'R-P02', JSON.stringify(triApi.body));
  await ev(`(function(){ openTicketDetail('T-P10'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('aiTriageBtn').click(); return 'ok'; })()`);
  const triUI = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasApply: !!document.getElementById('aiApplyTriageBtn'), txt: (document.getElementById('aiTicketResult')||{textContent:''}).textContent }); })()`);
    return r.hasApply && r.txt.indexOf('وحید اصفهانی') >= 0;
  }, 20000, 'triage UI result');
  check('V29-17 triage UI shows راهبر پیشنهادی وحید اصفهانی', triUI, 'see v29-console.log');
  await ev(`(function(){ var p=document.getElementById('aiTicketPanel'); if (p) p.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(400);
  await shot('v29-triage.png');
  await ev(`(function(){ document.getElementById('aiApplyTriageBtn').click(); return 'ok'; })()`);
  const t3imm = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P10';}); return JSON.stringify({ assignee: t ? t.assigneeId : '', ver: store.version }); })()`);
  await sleep(800);
  const t3 = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P10';}); return JSON.stringify({ assignee: t ? t.assigneeId : '', ver: store.version }); })()`);
  const srvT = await srvCall('/api/records?since=0', null, tok);
  const srvAssignee = (function () {
    try {
      const recs = (srvT.body && srvT.body.records) || [];
      const arr = Array.isArray(recs) ? recs : [];
      const hit = arr.find(function (r) { return (r && r.collection === 'tickets' && r.id === 'T-P10'); });
      if (!hit) return 'absent';
      let data = hit.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
      return (data && data.assigneeId) || '';
    } catch (e) { return 'err'; }
  })();
  check('V29-18 apply triage: T-P10 assignee becomes R-P02', t3.assignee === 'R-P02' && srvAssignee === 'R-P02', JSON.stringify({ immediate: t3imm, afterSave: t3, serverAssignee: srvAssignee }));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- Audit trail ----
  const aud = await srvCall('/api/admin/audit?limit=100', null, tok, true);
  const audBody = aud.body || '';
  check('V29-19 audit log contains ai.command.exec + ablagh.create', aud.status === 200 && audBody.indexOf('ai.command.exec') >= 0 && audBody.indexOf('ablagh.create') >= 0, 'status=' + aud.status);

  // ---- v2.28-AD-UPDATE-TICKET: ابلاغ tickets CC the DESTINATION راهبر only; the source راهبر gets exactly ONE departure-notice ticket (origin transfer-notice), never a per-access CC ----
  // Move: U-P001 حسین همدانی (now in منطقه ۱ after the AI ابلاغ, راهبر R-P02 وحید اصفهانی) -> منطقه ۲ (راهبر R-P03 مهسا شیرازی).
  const mv = await srvCall('/api/ablagh', { number: '۹۰۰۲', date: '۱۴۰۵/۰۸/۲۲', nationalId: '1389296078', firstName: 'حسین', lastName: 'همدانی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات', unit: 'منطقه ۲', office: 'ساختمان منطقه ۲', ou: 'منطقه ۲', action: 'update', accesses: ['a01', 'a03', 'a04', 'a05', 'a10'] }, tok);
  const mvT = (mv.body && mv.body.tickets && mv.body.tickets[0]) || {};
  const mvCC = mvT.ccIds || [];
  const stMv = await srvCall('/api/state', null, tok);
  const mvNotice = ((stMv.body || {}).tickets || []).find(function(x){ return x.origin === 'transfer-notice' && x.requesterId === 'U-P001' && x.assigneeId === 'R-P02'; });
  check('V29-20 move منطقه ۱->منطقه ۲: a05 ticket CC destination only (R-P03) + single departure notice to R-P02', mv.status === 200 && (mv.body.tickets || []).length === 1 && mvT.accessKey === 'a05' && mvCC.length === 1 && mvCC[0] === 'R-P03' && !!mvNotice && (mvNotice.desc || '').indexOf('حسین همدانی از منطقه ۱ داره می‌ره به منطقه ۲') >= 0, JSON.stringify({ status: mv.status, assignee: mvT.assigneeId, cc: mvCC, notice: mvNotice ? mvNotice.desc : null }));
  // Same راهبر: U-P022 نسرین هاشمی stays in منطقه ۱ -> exactly one CC (R-P02).
  // Desired accesses = her CURRENT checked set + a02 (the AI ابلاغ above only
  // created tickets; the expert tick-2 confirm has not happened, so a03/a05
  // are still unchecked — read the live set instead of assuming it).
  const stNow = await srvCall('/api/state', null, tok);
  const u22 = ((stNow.body || {}).users || []).find(function (x) { return x.id === 'U-P022'; });
  const cur22 = (u22 && u22.accesses ? u22.accesses.filter(function (a) { return a.checked; }).map(function (a) { return a.key; }) : ['a01', 'a04', 'a10']);
  if (cur22.indexOf('a02') < 0) cur22.push('a02');
  const sm = await srvCall('/api/ablagh', { number: '۹۰۰۳', date: '۱۴۰۵/۰۸/۲۲', nationalId: '9118551095', firstName: 'نسرین', lastName: 'هاشمی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات', unit: 'منطقه ۱', office: 'ساختمان مرکزی', ou: 'منطقه ۱', action: 'update', accesses: cur22 }, tok);
  const smT = (sm.body && sm.body.tickets && sm.body.tickets[0]) || {};
  const smCC = smT.ccIds || [];
  check('V29-21 same unit (منطقه ۱): a02 ticket CC is exactly one (R-P02)', sm.status === 200 && (sm.body.tickets || []).length === 1 && smT.accessKey === 'a02' && smCC.length === 1 && smCC[0] === 'R-P02', JSON.stringify({ status: sm.status, n: (sm.body.tickets || []).length, key: smT.accessKey, assignee: smT.assigneeId, cc: smCC }));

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
