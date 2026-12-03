// v2.5 visual pass (dark theme, 1914x1020): AI off dashboard, ticket AI
// panel with a triage suggestion, command view with a confirm card,
// dashboard AI alerts, settings AI section.
// Env: SRV (test server, required), MOCK (mock Ollama, default 11434),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Shots: driver/shots/30..34-v25-*.png. Writes visual-v25-results.json.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v25-visual');
const SRV = process.env.SRV || '';
const MOCK = process.env.MOCK || 'http://127.0.0.1:11434';
const LOG = OUT + '/visual-v25-console.log';
const JSON_OUT = OUT + '/visual-v25-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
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
  // v2.13: capturePage right after a login/navigation can catch the page
  // before its first paint (a blank dark 7,765-byte shot). Wait for two
  // animation frames + a beat, like visual-v244 does — and use the
  // window-level capturePage (visual-v244's shots pass with it, the
  // webContents one hands back a stale blank frame for an idle window).
  // If the frame is still blank, retry a few times and keep the largest.
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  let img = await win.capturePage();
  let buf = img.toPNG();
  for (let i = 0; i < 3 && buf.length < 30000; i++) {
    await sleep(500);
    const img2 = await win.capturePage();
    const buf2 = img2.toPNG();
    if (buf2.length > buf.length) { img = img2; buf = buf2; }
  }
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, buf);
  const sz = fs.statSync(p).size;
  results.shots.push({ name: name, bytes: sz });
  log('SHOT ' + name + ' ' + sz + ' bytes');
  return sz;
}
function srvCall(path, body, token) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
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

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('visual-v25: SRV is set (test server required)', false); return; }

  // Server mode FIRST, then login (a local-mode token is not valid on the
  // server — logging in first makes every API call "not authorized").
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('visual-v25: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ showView('home'); window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(600);

  // 1. AI off by default: no AI menu item, no alerts box (classic behavior)
  const off = await evj(`(function(){ var b=document.getElementById('aiMenuBtn'); return JSON.stringify({ menu: b?b.style.display:'', off: b?b.classList.contains('off'):false, alerts: (document.getElementById('aiAlertsBox')||{style:{}}).style.display, ver: (document.querySelector('.side-ver')||{textContent:''}).textContent }); })()`);
  check('visual-v25: AI off — menu dimmed (off class), alerts hidden, side version v3.18', off.menu !== 'none' && off.off === true && off.alerts === 'none' && off.ver.indexOf('v3.18') >= 0, JSON.stringify(off));
  const s1 = await shot('30-v25-dashboard-ai-off.png');
  check('visual-v25: shot 30 dashboard (AI off) captured', s1 > 30000, s1 + ' bytes');

  // 2. Enable AI (mock) -> ticket detail with the AI panel + triage suggestion
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  const en = await srvCall('/api/ai/settings', { token: tok, enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  check('visual-v25: AI enabled via settings API', en.status === 200 && en.body.enabled === true, JSON.stringify(en.body));
  await ev(`(async function(){ await refreshAIState(true); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ openTicketDetail('T-P01'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('aiTriageBtn').click(); return 'ok'; })()`);
  const sug = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasApply: !!document.getElementById('aiApplyTriageBtn'), txt: (document.getElementById('aiTicketResult')||{textContent:''}).textContent }); })()`);
    return r.hasApply && r.txt.indexOf('سخت افزار') >= 0; /*v2.35-MOCK: نام تازه دسته*/
  }, 20000, 'triage suggestion for screenshot');
  check('visual-v25: triage suggestion rendered in ticket panel', sug, 'see visual-v25-console.log');
  await sleep(400);
  const s2 = await shot('31-v25-ticket-ai-panel.png');
  check('visual-v25: shot 31 ticket AI panel captured', s2 > 30000, s2 + ' bytes');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 3. Command view with a confirm card (human in the loop, before confirm)
  await ev(`(function(){ showView('ai'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var i=document.getElementById('aiCmdInput'); i.value='ثبت تیکت: اسکنر طبقه اول کار نمی‌کند'; document.getElementById('aiCmdSendBtn').click(); return 'ok'; })()`);
  const conf = await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify({ hasConfirm: !!document.getElementById('aiConfirmBtn'), txt: (document.getElementById('aiCmdResult')||{textContent:''}).textContent }); })()`);
    return r.hasConfirm && r.txt.indexOf('اسکنر طبقه اول') >= 0;
  }, 20000, 'confirm card for screenshot');
  check('visual-v25: command confirm card rendered', conf, 'see visual-v25-console.log');
  await sleep(400);
  const s3 = await shot('32-v25-ai-command.png');
  check('visual-v25: shot 32 AI command + confirm card captured', s3 > 30000, s3 + ' bytes');
  await ev(`(function(){ document.getElementById('aiCancelBtn').click(); return 'ok'; })()`);
  await sleep(400);

  // 4. Dashboard alerts box (pilot overdue task)
  await ev(`(function(){ showView('home'); window.scrollTo(0,0); return 'ok'; })()`);
  const al = await waitFor(async () => {
    const r = await evj(`(function(){ var b=document.getElementById('aiAlertsBox'); return JSON.stringify({ disp: (b||{style:{}}).style.display, n: (b ? b.querySelectorAll('.ai-alert').length : 0) }); })()`);
    return r.disp !== 'none' && r.n >= 1;
  }, 15000, 'alerts box for screenshot');
  check('visual-v25: dashboard AI alerts box visible with >=1 alert', al, 'see visual-v25-console.log');
  await sleep(400);
  const s4 = await shot('33-v25-dashboard-alerts.png');
  check('visual-v25: shot 33 dashboard alerts captured', s4 > 30000, s4 + ' bytes');

  // 5. Settings AI section (switch on, model qwen3.5:4b)
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('ai'); renderAISettings(); return 'ok'; })()`);
  await sleep(500);
  const setV = await evj(`(function(){ var m=document.getElementById('aiModel'); var e=document.getElementById('aiEnabled'); return JSON.stringify({ model: m ? m.value : '', enabled: e ? e.checked : null }); })()`);
  check('visual-v25: settings AI section shows model qwen3.5:4b, switch on', setV.model === 'qwen3.5:4b' && setV.enabled === true, JSON.stringify(setV));
  const s5 = await shot('34-v25-settings-ai.png');
  check('visual-v25: shot 34 settings AI section captured', s5 > 30000, s5 + ' bytes');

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
