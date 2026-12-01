// v2.7 checks: ابلاغ workflow + chat ticketing + timeline + PC uppercase
// + graceful shutdown (dark theme, 1914x1020). Seeds via the real
// /api/ablagh endpoint and the real form in the UI.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v28repro-results.json + v28repro-console.log + shots 39..47-v28-*.png (v27b adds 36..54)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v28');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v28repro-console.log';
const JSON_OUT = OUT + '/v28repro-results.json';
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
  const sz = fs.statSync(p).size;
  results.shots.push({ name: name, bytes: sz });
  return sz;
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
// POST /api/agents/inventory with the Bearer auth header.
function invCall(agentTok, payload) {
  return new Promise((resolve) => {
    const u = new URL(SRV + '/api/agents/inventory');
    const data = JSON.stringify(payload);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + agentTok } }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    req.write(data);
    req.end();
  });
}
function invPayload(pc, nid, serial) {
  return { hostname: pc, serial: serial || ('SN-' + pc.toUpperCase() + '-001'), agent_version: 'v27-driver',
    collected_at: '2026-11-12T10:00:00Z',
    os: { caption: 'Microsoft Windows 11 Pro', version: '10.0.22631' },
    computer: { manufacturer: 'HP', model: 'OmniBook X 16' },
    cpus: [{ name: 'Snapdragon X Elite', cores: 12 }],
    memory: [{ capacityBytes: 34359738368 }],
    disks: [{ model: 'NVMe 2TB', sizeBytes: 2000000000000 }],
    baseboard: { manufacturer: 'HP', product: '8C5A' },
    bios: { serialNumber: serial || ('SN-' + pc.toUpperCase() + '-001'), version: 'F.01' },
    gpus: [{ name: 'Adreno X1-85' }],
    network: [{ mac: 'AA:BB:CC:DD:EE:01' }],
    loggedInUser: nid || '', loggedUserIsNationalId: true, ou: '' };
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
  const dlgReady = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: !!document.getElementById('adminUser') }); })()`);
    return st.has === true;
  }, 15000, 'login dialog opens for ' + user);
  if (!dlgReady) { note('login dialog never opened for ' + user); return { level: '', roleId: '', accountId: '' }; }
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}

async function pullNow() {
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
}


async function run() {
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  log('REPRO step 0: set server');
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  log('REPRO step 1: login sup');
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('REPRO step 1 done: ' + JSON.stringify(sup));
  check('repro-1 sup login', sup.level === 'sup', JSON.stringify(sup));
  log('REPRO step 2: showView tickets + open thread');
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var it=document.querySelector('#ticketChatList .msg'); if (it) it.click(); return 'ok'; })()`);
  await sleep(900);
  log('REPRO step 2 done: thread=' + await ev(`(function(){ var w=document.getElementById('ticketThreadWrap'); return w ? w.style.display : 'nowrap'; })()`));
  log('REPRO step 3: closeDrawers');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  log('REPRO step 3 done');
  log('REPRO step 4: push T-V27-REF + store.save()');
  await ev(`(function(){
    var t = { id: 'T-V27-REF', code: 'T-V27-REF', title: 'tst', desc: 'tst', status: 'open', priority: 'medium', type: 'request', categoryId: '', requesterId: 'U-P001', assigneeId: 'R-P12', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [], messages: [] };
    if (!(tickets || []).some(function(x){ return x.id === t.id; })) tickets.push(t);
    store.save(); return 'ok';
  })()`);
  log('REPRO step 4 done');
  log('REPRO step 5: pullNow');
  await pullNow();
  log('REPRO step 5 done');
  log('REPRO step 6: openTicketDetail');
  await ev(`(function(){ openTicketDetail('T-V27-REF'); return 'ok'; })()`);
  log('REPRO step 6 done');
  await sleep(900);
  const refBox = await evj(`(function(){ var b=document.getElementById('referTicketBtn'); var s=document.getElementById('referToSel'); return JSON.stringify({ box: !!b, dests: s ? Array.from(s.options).map(function(o){ return o.value; }) : [] }); })()`);
  log('REPRO step 7 done: ' + JSON.stringify(refBox));
  check('repro-7 refer box present', refBox.box, JSON.stringify(refBox));
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error') { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  win.webContents.on('render-process-gone', (e, details) => { log('RENDERER-GONE ' + JSON.stringify(details)); });
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { check('repro: driver crashed', false, String(e && e.stack || e)); }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('repro done: ' + passes + ' pass, ' + failures + ' fail, ' + consoleErrors + ' console errors');
  app.quit();
}
app.whenReady().then(main);
