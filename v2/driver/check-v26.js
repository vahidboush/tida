// v2.6 checks: inventory-agents view (dark theme, 1914x1020) — seeded
// assets via the real endpoint, table columns, menu badge, alert resolve
// buttons IN THE UI (temporary + transfer), settings token card.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v26-results.json + v26-console.log + shots 35..38-v26-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v26');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v26-console.log';
const JSON_OUT = OUT + '/v26-results.json';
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
// POST /api/agents/inventory with the Bearer agent token.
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
  return { hostname: pc, serial: serial || ('SN-' + pc.toUpperCase() + '-001'), agent_version: 'v26-driver',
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
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

// Read the agents table as [{pc, nid, person, place, seen, status, hasTemp, hasTransfer}]
async function readAgentsTable() {
  return await evj(`(function(){
    var rows = [];
    document.querySelectorAll('#agentsTableWrap tbody tr').forEach(function(tr){
      var td = tr.querySelectorAll('td');
      if (td.length < 7) return;
      rows.push({ pc: td[0].textContent.trim(), nid: td[1].textContent.trim(),
        person: td[2].textContent.trim(), place: td[3].textContent.trim(),
        seen: td[4].textContent.trim(), status: td[5].textContent.trim(),
        hasTemp: !!Array.from(tr.querySelectorAll('button')).find(function(b){ return b.textContent.trim() === 'موقت است'; }),
        hasTransfer: !!Array.from(tr.querySelectorAll('button')).find(function(b){ return b.textContent.trim() === 'منتقل شود'; }) });
    });
    return JSON.stringify(rows);
  })()`);
}
async function clickRowButton(pc, label) {
  return await ev(`(function(){
    var trs = document.querySelectorAll('#agentsTableWrap tbody tr');
    for (var i = 0; i < trs.length; i++) {
      var td = trs[i].querySelectorAll('td');
      if (td.length && td[0].textContent.trim() === '${pc}') {
        var b = Array.from(trs[i].querySelectorAll('button')).find(function(x){ return x.textContent.trim() === '${label}'; });
        if (b) { b.click(); return 'clicked'; }
        return 'no-button';
      }
    }
    return 'no-row';
  })()`);
}
async function refreshAgents() {
  await ev(`(async function(){ await aiPullNow(); showView('agents'); return 'ok'; })()`);
  await sleep(700);
  // v2.31-V26-RACE: under full-battery load the pull + render can outrun
  // the fixed 700ms sleep (run1/run5: seeds on the server, table short
  // one row — the linked PC1001). Wait until the table actually renders.
  // v2.32: the old "> 0" check passed with a PARTIAL render (2 rows);
  // this driver always seeds exactly 3 PCs, so wait for all 3.
  await waitFor(async () => {
    const n = await ev(`(function(){ return document.querySelectorAll('#agentsTableWrap tbody tr').length; })()`);
    return (parseInt(n, 10) || 0) >= 3;
  }, 15000, 'agents table renders 3 rows');
}

async function run() {
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('v26: SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('v26-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('v26-2 supervisor session token issued', !!tok, 'token=' + (tok || '').slice(0, 8) + '...');

  // Seed via the real endpoint: pc1001 linked, pc1002 pending alert, pc1003 discovered.
  const at = await srvCall('/api/agents/token', null, tok);
  const agentTok = at.body && at.body.token;
  check('v26-3 agent token readable by supervisor (64 hex)', at.status === 200 && typeof agentTok === 'string' && agentTok.length === 64, 'status=' + at.status + ' len=' + (agentTok || '').length);
  const r1 = await invCall(agentTok, invPayload('pc1001', '1389296078'));
  check('v26-4 seed pc1001 linked (حسین همدانی)', r1.status === 200 && r1.body.matched === 'created' && r1.body.owner && r1.body.owner.name === 'حسین همدانی', JSON.stringify(r1.body));
  await invCall(agentTok, invPayload('pc1002', '1389296078'));
  const r2 = await invCall(agentTok, invPayload('pc1002', '1186335116'));
  check('v26-5 seed pc1002 pending alert (وحید اصفهانی)', r2.status === 200 && r2.body.alert && r2.body.alert.pending === true && r2.body.alert.newName === 'وحید اصفهانی', JSON.stringify(r2.body.alert));
  const r3 = await invCall(agentTok, invPayload('pc1003', ''));
  check('v26-6 seed pc1003 discovered (no owner)', r3.status === 200 && r3.body.matched === 'created' && r3.body.owner && r3.body.owner.found === false, JSON.stringify(r3.body));

  // Agents view: pull fresh state first (seeds were posted after login;
  // the page's local state is stale until aiPullNow runs).
  await refreshAgents();
  const menu = await evj(`(function(){ var b=document.querySelector('button[data-view="agents"]'); var g=document.getElementById('agentsBadge'); return JSON.stringify({ menu: !!b, label: b ? b.textContent.trim() : '', badgeDisp: (g||{style:{}}).style.display, badgeTxt: (g||{textContent:''}).textContent.trim(), ver: (document.querySelector('.side-ver')||{textContent:''}).textContent }); })()`);
  check('v26-7 menu «موجودی سیستم‌ها» + badge visible (1 pending)', menu.menu && menu.label.indexOf('موجودی سیستم‌ها') >= 0 && menu.badgeDisp !== 'none' && menu.badgeTxt !== '', JSON.stringify(menu));
  check('v26-8 footer version v3.50', menu.ver.indexOf('v3.50') >= 0, menu.ver);
  const rows = await readAgentsTable();
  const byPc = {};
  rows.forEach(r => { byPc[r.pc] = r; });
  check('v26-9 table has 3 PCs', rows.length === 3, JSON.stringify(rows.map(r => r.pc)));
  const p1 = byPc['PC1001'] || {};
  check('v26-10 PC1001 row: کد ملی + نام + واحد/محل + متصل', p1.nid === '۱۳۸۹۲۹۶۰۷۸' && p1.person === 'حسین همدانی' && p1.place.indexOf('مالی و اقتصادی') >= 0 && p1.place.indexOf('ساختمان منطقه ۲') >= 0 && p1.status === 'متصل' && p1.seen !== '' && p1.seen !== '—', JSON.stringify(p1));
  const p2 = byPc['PC1002'] || {};
  check('v26-11 PC1002 row: هشدار انتقال + نام تازه + هر دو دکمه', p2.status === 'هشدار انتقال' && p2.hasTemp === true && p2.hasTransfer === true, JSON.stringify(p2));
  const p3 = byPc['PC1003'] || {};
  check('v26-12 PC1003 row: کشف‌شده', p3.status === 'کشف‌شده', JSON.stringify(p3));
  const s1 = await shot('35-v26-agents-view.png');
  check('v26-13 shot 35 agents view captured', s1 > 30000, s1 + ' bytes');

  // UI flow 1: «موقت است» on pc1002 (this caught the missing-deliveryId 404).
  const c1 = await clickRowButton('PC1002', 'موقت است');
  check('v26-14 click «موقت است» on PC1002', c1 === 'clicked', c1);
  const t1 = await waitFor(async () => {
    const rs = await readAgentsTable();
    const r = rs.find(x => x.pc === 'PC1002');
    return r && r.status === 'متصل' && !r.hasTemp && !r.hasTransfer;
  }, 15000, 'temporary resolve in UI');
  check('v26-15 after temporary: PC1002 متصل, buttons gone', t1, 'see v26-console.log');
  const badge1 = await evj(`(function(){ var g=document.getElementById('agentsBadge'); return JSON.stringify({ disp: (g||{style:{}}).style.display }); })()`);
  check('v26-16 badge hidden after temporary (no pending)', badge1.disp === 'none', JSON.stringify(badge1));
  const s2 = await shot('36-v26-after-temporary.png');
  check('v26-17 shot 36 after temporary captured', s2 > 30000, s2 + ' bytes');

  // UI flow 2: «منتقل شود» on pc1001 (new nid مهسا شیرازی).
  const r4 = await invCall(agentTok, invPayload('pc1001', '2879326026'));
  check('v26-18 seed pc1001 pending alert (مهسا شیرازی)', r4.status === 200 && r4.body.alert && r4.body.alert.pending === true, JSON.stringify(r4.body.alert));
  await refreshAgents();
  const c2 = await clickRowButton('PC1001', 'منتقل شود');
  check('v26-19 click «منتقل شود» on PC1001', c2 === 'clicked', c2);
  const t2 = await waitFor(async () => {
    const rs = await readAgentsTable();
    const r = rs.find(x => x.pc === 'PC1001');
    return r && r.person === 'مهسا شیرازی' && r.status === 'متصل';
  }, 15000, 'transfer in UI');
  check('v26-20 after transfer: owner مهسا شیرازی, متصل', t2, 'see v26-console.log');
  const s3 = await shot('37-v26-after-transfer.png');
  check('v26-21 shot 37 after transfer captured', s3 > 30000, s3 + ' bytes');

  // Settings token card (LAST: regenerate invalidates the token used above).
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ showSettingsSection('agents'); renderAgentSettings(); return 'ok'; })()`);
  await sleep(600);
  const tokV = await evj(`(function(){ var i=document.getElementById('agentTokenInput'); return JSON.stringify({ v: i ? i.value : '', hasCopy: !!document.getElementById('agentTokenCopyBtn'), hasRegen: !!document.getElementById('agentTokenRegenBtn') }); })()`);
  check('v26-22 settings token card shows the 64-hex token', tokV.v === agentTok && tokV.hasCopy && tokV.hasRegen, 'len=' + tokV.v.length);
  // Regen asks a native confirm() which blocks the Electron renderer with
  // no handler — stub it to accept before clicking.
  await ev(`(function(){ window.confirm = function(){ return true; }; return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('agentTokenRegenBtn').click(); return 'ok'; })()`);
  const regen = await waitFor(async () => {
    const v = await evj(`(function(){ var i=document.getElementById('agentTokenInput'); return JSON.stringify({ v: i ? i.value : '' }); })()`);
    return v.v && v.v.length === 64 && v.v !== agentTok;
  }, 15000, 'token regenerate in UI');
  check('v26-23 regenerate issues a new 64-hex token', regen, 'see v26-console.log');
  const s4 = await shot('38-v26-settings-token.png');
  check('v26-24 shot 38 settings token captured', s4 > 30000, s4 + ' bytes');

  // Search filter still works on the seeded rows.
  await ev(`(function(){ showView('agents'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var s=document.getElementById('agentsSearch'); s.value='pc1003'; s.dispatchEvent(new Event('input', {bubbles:true})); renderAgents(); return 'ok'; })()`);
  await sleep(400);
  const frows = await readAgentsTable();
  check('v26-25 search filters to PC1003', frows.length === 1 && frows[0].pc === 'PC1003', JSON.stringify(frows.map(r => r.pc)));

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
