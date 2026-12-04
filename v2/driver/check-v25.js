// v2.5 checks: AI optional (unified) — switch, health, triage/draft,
// command confirm flow, alerts, Ollama-down graceful off, audit.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   MOCK=http://127.0.0.1:11434 (mock Ollama, started by run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v25-results.json + v25-console.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v25');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const LOG = OUT + '/v25-console.log';
const JSON_OUT = OUT + '/v25-results.json';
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

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V25-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= 0. connect + supervisor login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V25-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V25-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V25-3 supervisor session token issued', !!tok, 'token=' + (tok || '').slice(0, 8) + '...');

  // ================= 1. AI OFF by default: gates + hidden UI =================
  const unauthS = await srvCall('/api/ai/settings');
  check('V25-4 GET /api/ai/settings (no token): 401', unauthS.status === 401, 'status=' + unauthS.status);
  const unauthH = await srvCall('/api/ai/health');
  check('V25-5 GET /api/ai/health (no token): 401', unauthH.status === 401, 'status=' + unauthH.status);
  const s0 = await aiSettings(tok);
  check('V25-6 settings default: enabled=false, model=qwen3.5:4b, ollamaUrl=localhost:11434', s0.status === 200 && s0.body.enabled === false && s0.body.model === 'qwen3.5:4b' && s0.body.ollamaUrl === 'http://localhost:11434', JSON.stringify(s0.body));
  const h0 = await srvCall('/api/ai/health', null, tok);
  check('V25-7 health when off: enabled=false, reachable=false', h0.status === 200 && h0.body.enabled === false && h0.body.reachable === false, JSON.stringify(h0.body));
  const trOff = await srvCall('/api/ai/triage', { token: tok, ticketId: 'T-P01' });
  const drOff = await srvCall('/api/ai/draft-reply', { token: tok, ticketId: 'T-P01' });
  const cmdOff = await srvCall('/api/ai/command', { token: tok, text: 'ثبت تیکت تست' });
  const alOff = await srvCall('/api/ai/alerts', null, tok);
  check('V25-8 triage/draft/command/alerts when off: all 503 ai disabled', trOff.status === 503 && drOff.status === 503 && cmdOff.status === 503 && alOff.status === 503, [trOff.status, drOff.status, cmdOff.status, alOff.status].join('/'));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  const offUI = await evj(`(function(){ var b=document.getElementById('aiMenuBtn'); return JSON.stringify({ menu: b?b.style.display:'', off: b?b.classList.contains('off'):false, alerts: (document.getElementById('aiAlertsBox')||{style:{}}).style.display, footer: (document.querySelector('.main-footer')||{textContent:''}).textContent }); })()`);
  check('V25-9 AI off: menu dimmed (off class), alerts box hidden, footer shows v3.22', offUI.menu !== 'none' && offUI.off === true && offUI.alerts === 'none' && offUI.footer.indexOf('v3.22') >= 0, JSON.stringify(offUI));

  // ================= 2. Enable AI (mock Ollama) + model change =================
  const en = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V25-10 POST /api/ai/settings (sup): enable with mock URL -> 200', en.status === 200 && en.body.enabled === true, JSON.stringify(en.body));
  const h1 = await srvCall('/api/ai/health', null, tok);
  check('V25-11 health when on: reachable=true, model=qwen3.5:4b, latencyMs present', h1.status === 200 && h1.body.reachable === true && h1.body.model === 'qwen3.5:4b' && typeof h1.body.latencyMs === 'number', JSON.stringify(h1.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  const onUI = await evj(`(function(){ return JSON.stringify({ menu: (document.getElementById('aiMenuBtn')||{style:{}}).style.display, avail: (typeof aiAvailable === 'function') ? aiAvailable() : null, model: (typeof aiState !== 'undefined') ? aiState.model : '' }); })()`);
  check('V25-12 AI on: menu visible, aiAvailable()=true, model=qwen3.5:4b', onUI.menu !== 'none' && onUI.avail === true && onUI.model === 'qwen3.5:4b', JSON.stringify(onUI));
  // Model is changeable in settings (never hardcoded): switch + health reports it.
  const chModel = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'llama3.2:3b', timeoutSec: 30 });
  const h2 = await srvCall('/api/ai/health', null, tok);
  check('V25-13 model change via settings: health reports llama3.2:3b', chModel.status === 200 && h2.body.model === 'llama3.2:3b', JSON.stringify(h2.body));
  const backModel = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('V25-14 model restored to qwen3.5:4b', backModel.status === 200 && backModel.body.model === 'qwen3.5:4b', JSON.stringify(backModel.body));
  // Settings card UI (sup): dialog + AI section renders with the model value.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('ai'); renderAISettings(); return 'ok'; })()`);
  const setUI = await waitFor(async () => {
    const s = await evj(`(function(){ var m=document.getElementById('aiModel'); var e=document.getElementById('aiEnabled'); return JSON.stringify({ model: m ? m.value : '', enabled: e ? e.checked : null, save: !!document.getElementById('aiSaveBtn') }); })()`);
    return s.model === 'qwen3.5:4b' && s.enabled === true && s.save === true;
  }, 10000, 'settings card renders');
  check('V25-15 settings card: model input=qwen3.5:4b, enabled checked, save button (sup)', setUI, 'see v25-console.log');
  await ev(`(function(){ document.getElementById('closeServerBtn').click(); return 'ok'; })()`);
  await sleep(400);

  // ================= 3. Ticket panel: triage + draft =================
  const t0 = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P01';}); return JSON.stringify({id: t.id, code: t.code, cat: t.categoryId, prio: t.priority}); })()`);
  check('V25-16 pilot ticket T-P01 present (tc-hardware/high)', t0.id === 'T-P01' && t0.code === 'T-1405-0001', JSON.stringify(t0));
  await ev(`(function(){ openTicketDetail('T-P01'); return 'ok'; })()`);
  await sleep(800);
  const panelVis = await evj(`(function(){ return JSON.stringify({ disp: (document.getElementById('aiTicketPanel')||{style:{}}).style.display }); })()`);
  check('V25-17 AI panel visible in ticket detail when AI is on', panelVis.disp !== 'none', JSON.stringify(panelVis));
  await ev(`(function(){ document.getElementById('aiTriageBtn').click(); return 'ok'; })()`);
  const tri = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasApply: !!document.getElementById('aiApplyTriageBtn'), txt: (document.getElementById('aiTicketResult')||{textContent:''}).textContent }); })()`);
    return r.hasApply && r.txt.indexOf('سخت افزار') >= 0;
  }, 20000, 'triage suggestion');
  check('V25-18 triage suggests سخت افزار with an apply button', tri, 'see v25-console.log');
  await ev(`(function(){ document.getElementById('aiApplyTriageBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const t1 = await evj(`(function(){ var t=tickets.find(function(x){return x.id==='T-P01';}); return JSON.stringify({cat: t.categoryId, prio: t.priority}); })()`);
  check('V25-19 apply triage: ticket priority becomes medium (mock: no فوری), category stays tc-hardware', t1.cat === 'tc-hardware' && t1.prio === 'medium', JSON.stringify(t1));
  await ev(`(function(){ document.getElementById('aiDraftBtn').click(); return 'ok'; })()`);
  const drf = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasInsert: !!document.getElementById('aiInsertDraftBtn'), txt: (document.getElementById('aiTicketResult')||{textContent:''}).textContent }); })()`);
    return r.hasInsert && r.txt.indexOf('پیش‌نویس') >= 0;
  }, 20000, 'draft reply');
  check('V25-20 draft reply renders with an insert button', drf, 'see v25-console.log');
  await ev(`(function(){ document.getElementById('aiInsertDraftBtn').click(); return 'ok'; })()`);
  await sleep(400);
  const msgTxt = await ev(`(function(){ return (document.getElementById('tMsgText')||{value:''}).value; })()`);
  check('V25-21 insert draft: reply textarea filled with the draft', typeof msgTxt === 'string' && msgTxt.length > 10, (msgTxt || '').slice(0, 60));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ================= 4. Command view: create+confirm, weekly, vague, cancel =================
  const beforeCount = await ev(`(function(){ return tickets.length; })()`);
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(600);
  const aiView = await evj(`(function(){ return JSON.stringify({ health: (document.getElementById('aiHealthLine')||{textContent:''}).textContent, input: !!document.getElementById('aiCmdInput') }); })()`);
  check('V25-22 AI view: health line shows model qwen3.5:4b, command input present', aiView.input === true && aiView.health.indexOf('qwen3.5:4b') >= 0, JSON.stringify(aiView));
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='ثبت تیکت: اسکنر طبقه اول کار نمی‌کند'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const confCard = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasConfirm: !!document.getElementById('aiConfirmBtn'), txt: (document.getElementById('aiCmdResult')||{textContent:''}).textContent }); })()`);
    return r.hasConfirm && r.txt.indexOf('اسکنر طبقه اول') >= 0 && r.txt.indexOf('فوری') >= 0;
  }, 20000, 'command confirm card');
  check('V25-23 command create: preview card shows the scanner ticket (urgent), nothing executed yet', confCard, 'see v25-console.log');
  const countDuring = await ev(`(function(){ return tickets.length; })()`);
  check('V25-24 before confirm: ticket count unchanged (human in the loop)', countDuring === beforeCount, 'before=' + beforeCount + ' during=' + countDuring);
  await ev(`(function(){ document.getElementById('aiConfirmBtn').click(); return 'ok'; })()`);
  const created = await waitFor(async () => {
    const n = await ev(`(function(){ return tickets.filter(function(t){ return (t.title||'').indexOf('اسکنر') >= 0; }).length; })()`);
    return n === 1;
  }, 20000, 'ticket created after confirm');
  check('V25-25 after confirm: the scanner ticket exists in the client', created, 'see v25-console.log');
  const recs = await srvCall('/api/records?since=0', null, tok);
  const onServer = JSON.stringify(recs.body || {}).indexOf('اسکنر طبقه اول') >= 0;
  check('V25-26 confirmed ticket reached the server (records sync)', recs.status === 200 && onServer, 'records status=' + recs.status);
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='گزارش هفتگی تیکت‌ها'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const weekly = await waitFor(async () => {
    const txt = await ev(`(function(){ return (document.getElementById('aiCmdResult')||{textContent:''}).textContent; })()`);
    return txt.indexOf('byStatus') >= 0;
  }, 20000, 'weekly report');
  check('V25-27 weekly report command returns byStatus JSON', weekly, 'see v25-console.log');
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='سلام چطوری؟'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const vague = await waitFor(async () => {
    const txt = await ev(`(function(){ return (document.getElementById('aiCmdResult')||{textContent:''}).textContent; })()`);
    return txt.indexOf('سؤال:') >= 0;
  }, 20000, 'vague question');
  check('V25-28 vague sentence gets a clarifying question, no action', vague, 'see v25-console.log');
  const cntBeforeCancel = await ev(`(function(){ return tickets.length; })()`);
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='ثبت تیکت: تست لغو فرمان'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const cancelCard = await waitFor(async () => !!await ev(`(function(){ return !!document.getElementById('aiConfirmBtn'); })()`), 20000, 'cancel card');
  if (cancelCard) await ev(`(function(){ document.getElementById('aiCancelBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const cntAfterCancel = await ev(`(function(){ return tickets.length; })()`);
  check('V25-29 cancel: confirm card shown, then no ticket created', cancelCard === true && cntAfterCancel === cntBeforeCancel, 'before=' + cntBeforeCancel + ' after=' + cntAfterCancel);

  // ================= 5. Alerts: overdue task present, dismiss works =================
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  const alertsShown = await waitFor(async () => {
    const r = await evj(`(function(){ var b=document.getElementById('aiAlertsBox'); return JSON.stringify({ disp: (b||{style:{}}).style.display, n: (b ? b.querySelectorAll('.ai-alert').length : 0), txt: (b||{textContent:''}).textContent }); })()`);
    return r.disp !== 'none' && r.n >= 1;
  }, 15000, 'alerts box');
  check('V25-30 dashboard AI alerts box visible with >=1 alert (pilot overdue task)', alertsShown, 'see v25-console.log');
  const alertsApi = await srvCall('/api/ai/alerts', null, tok);
  const hasOverdue = Array.isArray(alertsApi.body.alerts) && alertsApi.body.alerts.some(a => a.kind === 'overdue-task');
  check('V25-31 /api/ai/alerts includes an overdue-task alert', alertsApi.status === 200 && hasOverdue, JSON.stringify((alertsApi.body.alerts || []).map(a => a.kind)));
  const nBefore = await ev(`(function(){ return document.querySelectorAll('#aiAlertsBox .ai-alert').length; })()`);
  await ev(`(function(){ var b=document.querySelector('#aiAlertsBox .ai-dismiss-btn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ var row=document.querySelector('#aiAlertsBox .ai-alert'); var inp=row ? row.querySelector('.ai-dismiss-reason input') : null; if(inp) inp.value='تست درایور'; var ok=row ? row.querySelector('.ai-dismiss-ok') : null; if(ok) ok.click(); return 'ok'; })()`);
  const nAfter = await waitFor(async () => {
    const n = await ev(`(function(){ return document.querySelectorAll('#aiAlertsBox .ai-alert').length; })()`);
    return n === nBefore - 1;
  }, 10000, 'alert dismissed');
  check('V25-32 dismiss alert with reason: count drops by 1', nAfter === true, 'before=' + nBefore);

  // ================= 6. Ollama down -> AI hides again (graceful off) =================
  const dead = await aiSettings(tok, { enabled: true, ollamaUrl: 'http://127.0.0.1:11999', model: 'qwen3.5:4b', timeoutSec: 30 });
  const hDead = await srvCall('/api/ai/health', null, tok);
  check('V25-33 Ollama down: health reachable=false', dead.status === 200 && hDead.body.reachable === false, JSON.stringify(hDead.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  const downUI = await evj(`(function(){ var b=document.getElementById('aiMenuBtn'); return JSON.stringify({ menu: b?b.style.display:'', off: b?b.classList.contains('off'):false, alerts: (document.getElementById('aiAlertsBox')||{style:{}}).style.display }); })()`);
  check('V25-34 Ollama down: menu dimmed again (off class), alerts hidden', downUI.menu !== 'none' && downUI.off === true && downUI.alerts === 'none', JSON.stringify(downUI));
  const trDead = await srvCall('/api/ai/triage', { token: tok, ticketId: 'T-P01' });
  check('V25-35 triage with Ollama down: 503 ollama unreachable', trDead.status === 503, 'status=' + trDead.status);
  const back = await aiSettings(tok, { enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  const hBack = await srvCall('/api/ai/health', null, tok);
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  const backUI = await evj(`(function(){ return JSON.stringify({ menu: (document.getElementById('aiMenuBtn')||{style:{}}).style.display }); })()`);
  check('V25-36 Ollama back: health reachable, menu visible again', back.status === 200 && hBack.body.reachable === true && backUI.menu !== 'none', JSON.stringify({ h: hBack.body, ui: backUI }));

  // ================= 7. Audit trail has the AI actions =================
  const aud = await srvCall('/api/admin/audit?limit=100', null, tok, true);
  const audBody = aud.body || '';
  const hasActions = ['ai.triage', 'ai.draft', 'ai.command', 'ai.command.exec', 'ai.settings', 'ai.alert.dismiss'].every(a => audBody.indexOf(a) >= 0);
  check('V25-37 audit log contains ai.triage/draft/command/exec/settings/dismiss', aud.status === 200 && hasActions, 'status=' + aud.status);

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
