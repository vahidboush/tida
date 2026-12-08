// v2.10 checks: ورودی صوتی سرتاسر با موک (multipart -> رونویسی ->
// ابلاغ preview + تأیید) + RAG کتاب و تیکت‌ها با ارجاع منبع
// (API + UI) + فیلدهای تازه تنظیمات + bump نسخه به v2.10.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   MOCK=http://127.0.0.1:11434 (mock Ollama, started by run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v210-results.json + v210-console.log + shots v210-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v210');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const WHISPER = 'python3 ' + __dirname + '/../work/mock_whisper.py {file}'; // v2.77-AUDIT: was hardcoded kb-app path
const LOG = OUT + '/v210-console.log';
const JSON_OUT = OUT + '/v210-results.json';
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

// Multipart POST for /api/ai/voice-intake (fake audio bytes; the mock
// transcriber ignores content and returns a fixed transcript).
function srvCallVoice(token, filename, content) {
  return new Promise((resolve) => {
    const boundary = '----kb210' + Date.now();
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="token"\r\n\r\n' + token + '\r\n--' + boundary + '\r\nContent-Disposition: form-data; name="audio"; filename="' + filename + '"\r\nContent-Type: audio/webm\r\n\r\n');
    const tail = Buffer.from('\r\n--' + boundary + '--\r\n');
    const body = Buffer.concat([head, Buffer.from(content), tail]);
    const u = new URL(SRV + '/api/ai/voice-intake');
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': body.length } }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    req.write(body);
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
  if (!SRV) { check('V210-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V210-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V210-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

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
  check('V210 seed roster pushed (14)', seedPushed);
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
  check('V210-2b fixtures created (R-P02)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P02"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('V210 fixtures synced to the client roster', fixturesLearned);
  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 15;
  }, 15000, 'roster sync to 15 entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)
  const roster = await srvCall('/api/admin/roster', null, tok);
  const r02 = (roster.body && roster.body.roster || []).find(r => r.id === 'R-P02');
  check('V210-3 roster synced (15 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 15 && !!r02 && (r02.scopes || []).indexOf('منطقه ۱') >= 0, 'status=' + roster.status + ' n=' + (roster.body.roster || []).length);

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V210-4 footer shows v3.77', foot.indexOf('v3.77') >= 0, foot.slice(0, 80));

  // Enable AI with the mock Ollama + mock whisper command.
  const en = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30, embedModel: 'bge-m3', whisperCmd: WHISPER });
  check('V210-5 enable AI with mock Ollama + whisperCmd -> 200', en.status === 200 && en.body.enabled === true && en.body.embedModel === 'bge-m3' && (en.body.whisperCmd || '').indexOf('mock_whisper') >= 0, JSON.stringify(en.body));
  const h1 = await srvCall('/api/ai/health', null, tok);
  check('V210-6 health reachable with mock', h1.status === 200 && h1.body.reachable === true, JSON.stringify(h1.body));

  // ---- RAG index (supervisor only) ----
  const idx = await srvCall('/api/ai/index', { token: tok });
  check('V210-7 /api/ai/index: 200, chunks>50, all embedded, 0 failed', idx.status === 200 && idx.body.ok === true && idx.body.chunks > 50 && idx.body.embedded === idx.body.chunks && idx.body.failed === 0 && !!idx.body.hash, JSON.stringify(idx.body));

  // ---- RAG question via the command API ----
  const rag = await srvCall('/api/ai/command', { token: tok, text: 'نصب ویندوز چطور است؟' });
  const ragSrc = (rag.body && rag.body.sources) || [];
  check('V210-8 RAG command: kind answer + book sources attached', rag.status === 200 && rag.body.kind === 'answer' && ragSrc.length >= 1 && ragSrc[0].kind === 'book' && !!ragSrc[0].ref, JSON.stringify(ragSrc.slice(0, 2)));

  // ---- Voice intake via API: transcript -> ablagh preview -> confirm ----
  const beforeCount = await ev(`(function(){ return tickets.length; })()`);
  const vc = await srvCallVoice(tok, 'test.webm', 'fake-webm-audio-bytes');
  const vcPrev = (vc.body && vc.body.preview) || '';
  check('V210-9 voice-intake API: transcript + ablagh.create confirm card', vc.status === 200 && vc.body.transcript === 'ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات' && vc.body.kind === 'confirm' && vc.body.tool === 'ablagh.create' && !!vc.body.confirmId && vcPrev.indexOf('حسین همدانی') >= 0 && vcPrev.indexOf('منطقه ۱') >= 0, (vc.body.transcript || '') + ' :: ' + vcPrev.slice(0, 120));
  const countDuring = await ev(`(function(){ return tickets.length; })()`);
  check('V210-10 before voice confirm: no ticket created yet (human in the loop)', countDuring === beforeCount, 'before=' + beforeCount + ' during=' + countDuring);
  const vcConf = await srvCall('/api/ai/command/confirm', { token: tok, confirmId: vc.body.confirmId });
  check('V210-11 confirm voice ابلاغ: 200 + 1 ticket code', vcConf.status === 200 && vcConf.body && vcConf.body.result && (vcConf.body.result.ticketCodes || []).length === 1, JSON.stringify(vcConf.body && vcConf.body.result));
  await pullNow();
  await sleep(800);
  const t1 = await evj(`(function(){
    var t = (tickets || []).find(function(x){ return x.origin === 'ablagh' && x.accessKey === 'a05' && x.requesterId === 'U-P001'; });
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', cc: t ? (t.ccIds || []) : [] });
  })()`);
  check('V210-12 voice ابلاغ ticket in UI (a05, U-P001)', t1.has, JSON.stringify(t1));
  const vcBad = await srvCallVoice('bad-token', 'test.webm', 'fake-webm-audio-bytes');
  check('V210-13 voice-intake with bad token -> 401', vcBad.status === 401, 'status=' + vcBad.status);

  // ---- UI: AI view + mic button ----
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(600);
  await shot('v210-ai-view.png');
  const uiBtn = await evj(`(function(){
    var vb = document.getElementById('aiVoiceBtn');
    return JSON.stringify({ hasBtn: !!vb, btnText: vb ? vb.textContent : '' });
  })()`);
  check('V210-14 UI: mic button in the command box', uiBtn.hasBtn && uiBtn.btnText.indexOf('ضبط صدا') >= 0, JSON.stringify(uiBtn));

  // ---- UI: new settings fields live in the settings dialog (AI section),
  // not in the command view — open it and wait for the values from server.
  // v2.10-fix: showSettingsSection only toggles classes — the dialog itself
  // must be opened first (serverBtn click -> showModal), otherwise the
  // settings shot is just the AI view behind the closed dialog.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ showSettingsSection('ai'); renderAISettings(); return 'ok'; })()`);
  const uiSet = await waitFor(async () => {
    const r = await evj(`(function(){
      var em = document.getElementById('aiEmbedModel');
      var wc = document.getElementById('aiWhisperCmd');
      return JSON.stringify({ hasEmbed: !!em, embedVal: em ? em.value : '', hasWhisper: !!wc, whisperVal: wc ? wc.value : '' });
    })()`);
    return r.hasEmbed && r.embedVal === 'bge-m3' && r.hasWhisper && r.whisperVal.indexOf('mock_whisper') >= 0;
  }, 20000, 'AI settings fields');
  const uiSetVals = await evj(`(function(){
    var em = document.getElementById('aiEmbedModel');
    var wc = document.getElementById('aiWhisperCmd');
    return JSON.stringify({ hasEmbed: !!em, embedVal: em ? em.value : '', hasWhisper: !!wc, whisperVal: wc ? wc.value : '' });
  })()`);
  check('V210-15 UI: settings dialog AI section shows embedModel + whisperCmd (values from server)', uiSet, JSON.stringify(uiSetVals));
  await shot('v210-ai-settings.png');
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);

  // ---- UI: RAG question in the command box shows sources ----
  // v2.83-AUDIT: AI was enabled via API (V210-5), bypassing the settings-save
  // forced refresh — the v2.82 gate reads stale client state, so refresh here
  // (as the UI save does) and wait for the gate to open before sending.
  await ev(`(function(){ refreshAIState(true); return 'ok'; })()`);
  await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ dis: document.getElementById('aiCmdSendBtn').disabled }); })()`);
    return r.dis === false;
  }, 20000, 'AI command box enabled');
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='نصب ویندوز چطور است؟'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const ragUI = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ txt: (document.getElementById('aiCmdResult')||{textContent:''}).textContent }); })()`);
    return r.txt.indexOf('منابع:') >= 0 && r.txt.indexOf('کتاب —') >= 0;
  }, 20000, 'UI RAG sources');
  check('V210-16 UI command box: RAG answer shows منابع with کتاب ref', ragUI, 'see v210-console.log');
  await shot('v210-rag-answer.png');

  // ---- UI: mic button in headless Electron fails gracefully (no crash) ----
  const errBefore = consoleErrors;
  await ev(`(function(){ document.getElementById('aiVoiceBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  check('V210-17 mic click without microphone: no console errors, button intact', consoleErrors === errBefore && !!(await ev(`(function(){ return !!document.getElementById('aiVoiceBtn'); })()`)), 'consoleErrors=' + consoleErrors);

  // ---- Audit trail ----
  const aud = await srvCall('/api/admin/audit?limit=100', null, tok, true);
  const audBody = aud.body || '';
  check('V210-18 audit log contains ai.voice + ai.rag.index', aud.status === 200 && audBody.indexOf('ai.voice') >= 0 && audBody.indexOf('ai.rag.index') >= 0, 'status=' + aud.status);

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
