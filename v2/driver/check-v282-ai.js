// check-v282-ai.js — v3.86 drivercheck (marker v2.82-AI-CMD-GATE):
// the AI command box (input + send + voice) must be disabled while AI is
// off or Ollama is down, and aiSendCommand/aiVoiceToggle must refuse
// early instead of sending the user into a 120s wait for a 503.
// The AI menu entry opens the AI view even when AI is off, so the gate
// has to live in updateAIVisibility, not on the opener.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   MOCK=http://127.0.0.1:11434 (mock Ollama; start it before run-one.sh,
//   like run-v25-only.sh does), PROFILE fresh, HTML=file://.../built-v2.html.
// Writes v282-ai-results.json + v282-ai-console.log
// Usage: (python3 v2/work/mock_ollama.py --port 11434 &) then
//   bash v2/driver/run-one.sh v282-ai check-v282-ai.js profile-v282-ai MOCK=http://127.0.0.1:11434
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v282-ai');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const LOG = OUT + '/v282-ai-console.log';
const JSON_OUT = OUT + '/v282-ai-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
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

async function cmdBoxState() {
  return evj(`(function(){
    var i=document.getElementById('aiCmdInput'), s=document.getElementById('aiCmdSendBtn'),
        v=document.getElementById('aiVoiceBtn'), h=document.getElementById('aiHealthLine'),
        b=document.getElementById('aiCmdResult');
    return JSON.stringify({ inputDisabled: i ? !!i.disabled : null, sendDisabled: s ? !!s.disabled : null,
      voiceDisabled: v ? !!v.disabled : null, health: h ? h.textContent : '',
      result: b ? b.textContent : '', avail: (typeof aiAvailable==='function') ? aiAvailable() : null });
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V282-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V282-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V282-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V282-3 supervisor session token issued', !!tok, 'token=' + (tok || '').slice(0, 8) + '...');

  // ================= AI OFF: command box gated =================
  const s0 = await aiSettings(tok);
  check('V282-4 AI starts off (enabled=false)', s0.status === 200 && s0.body.enabled === false, JSON.stringify(s0.body));
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(400);
  const off = await cmdBoxState();
  check('V282-5 AI off: input+send+voice disabled, health line says off', off.inputDisabled === true && off.sendDisabled === true && off.voiceDisabled === true && off.avail === false && off.health.indexOf('خاموش است') >= 0, JSON.stringify(off));
  // Guard: sending while off must not touch the result box (no 120s wait, no 503).
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); if(i) i.value='ثبت تیکت تست'; return 'ok'; })()`);
  await ev(`(async function(){ await aiSendCommand(); return 'ok'; })()`);
  await sleep(400);
  const offSend = await cmdBoxState();
  check('V282-6 aiSendCommand while off: result box untouched (no fetch, no 503)', offSend.result.indexOf('در حال بررسی') < 0 && offSend.result.indexOf('خطا') < 0, JSON.stringify(offSend));
  const recOff = await evj(`(function(){ return JSON.stringify({rec: (typeof aiVoiceRec !== 'undefined') ? !!aiVoiceRec : 'undef'}); })()`);
  await ev(`(async function(){ await aiVoiceToggle(); return 'ok'; })()`);
  await sleep(400);
  const recAfter = await evj(`(function(){ return JSON.stringify({rec: (typeof aiVoiceRec !== 'undefined') ? !!aiVoiceRec : 'undef'}); })()`);
  check('V282-7 aiVoiceToggle while off: no recording starts', recOff.rec === false && recAfter.rec === false, JSON.stringify(recAfter));

  // ================= AI ON (mock Ollama): gate opens =================
  const en = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V282-8 enable AI with mock Ollama', en.status === 200 && en.body.enabled === true, JSON.stringify(en.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(400);
  const on = await cmdBoxState();
  check('V282-9 AI on + Ollama reachable: input+send+voice enabled, health says connected', on.inputDisabled === false && on.sendDisabled === false && on.voiceDisabled === false && on.avail === true && on.health.indexOf('متصل') >= 0, JSON.stringify(on));

  // ================= Ollama DOWN: gate closes again =================
  const dead = await aiSettings(tok, { enabled: true, ollamaUrl: 'http://127.0.0.1:11999', model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V282-10 point Ollama at dead port', dead.status === 200, JSON.stringify(dead.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(400);
  const down = await cmdBoxState();
  check('V282-11 Ollama down: input+send+voice disabled again, health says unreachable', down.inputDisabled === true && down.sendDisabled === true && down.voiceDisabled === true && down.avail === false && down.health.indexOf('در دسترس نیست') >= 0, JSON.stringify(down));
  // Re-render of the AI view must keep the gate closed (renderAI -> updateAIVisibility).
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(400);
  const downRe = await cmdBoxState();
  check('V282-12 gate survives re-render of the AI view while Ollama down', downRe.inputDisabled === true && downRe.sendDisabled === true && downRe.voiceDisabled === true, JSON.stringify(downRe));

  // ================= restore: mock Ollama back, AI on =================
  const back = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V282-13 restore mock Ollama settings', back.status === 200 && back.body.ollamaUrl === MOCK, JSON.stringify(back.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(400);
  const restored = await cmdBoxState();
  check('V282-14 restored: command box enabled again', restored.inputDisabled === false && restored.sendDisabled === false && restored.voiceDisabled === false && restored.avail === true, JSON.stringify(restored));
}

app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
