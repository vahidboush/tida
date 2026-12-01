// probe-v26-9.js — reproduce the intermittent v26-9/10 (linked PC missing from
// the agents table) with a full in-page diagnostic at the failure moment.
// Flow per cycle (fresh PC names): seed pcX1 linked + pcX2 (x2, pending alert)
// + pcX3 discovered via the real inventory endpoint, then refreshAgents()
// (aiPullNow + showView('agents')) and wait up to 15s for the 3 new PCs.
// On a miss, dumps: DOM rows, agentPCRows() (render source), local
// deliveries, scopedDeliveries count, store.version, and the /api/records
// fetch tail — to split pull-loss vs scope/render-loss.
// Run via run-one.sh (fresh server 3323): TIMEOUT=900 bash driver/run-one.sh
// probe269 probe-v26-9.js profile-probe-v269
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-probe-v269';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v269-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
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
  return { hostname: pc, serial: serial || ('SN-' + pc.toUpperCase() + '-001'), agent_version: 'v269-probe',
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
  log('TIMEOUT waiting for ' + label);
  return false;
}
function srvCall(path, token) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    req.end();
  });
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  return { ok, level: (await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`)).level };
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // Instrument every network call (store._fetch + window.fetch).
  await ev(`(function(){
    window.__fetchLog = [];
    var _sf = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeoutMs){ var t0 = Date.now(); try { var r = await _sf(url, opts, timeoutMs); window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; } catch(e){ window.__fetchLog.push({via: 'store', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; } };
    var _wf = window.fetch.bind(window);
    window.fetch = function(url, opts){ var t0 = Date.now(); return _wf(url, opts).then(function(r){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, status: r.status, ok: r.ok}); return r; }, function(e){ window.__fetchLog.push({via: 'fetch', url: String(url), ms: Date.now()-t0, err: String(e && e.message || e)}); throw e; }); };
    return 'ok';
  })()`);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login: ' + JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  const at = await srvCall('/api/agents/token', tok);
  const agentTok = at.body && at.body.token;
  log('PROBE agent token: ' + (agentTok ? 'len=' + agentTok.length : 'MISSING ' + JSON.stringify(at)));
  let fails = 0;
  for (let c = 1; c <= 6; c++) {
    const p1 = 'pc' + c + '01', p2 = 'pc' + c + '02', p3 = 'pc' + c + '03';
    const r1 = await invCall(agentTok, invPayload(p1, '1389296078'));
    await invCall(agentTok, invPayload(p2, '1389296078'));
    const r2 = await invCall(agentTok, invPayload(p2, '1186335116'));
    const r3 = await invCall(agentTok, invPayload(p3, ''));
    log('PROBE cycle ' + c + ' seeds: ' + JSON.stringify({ r1: r1.status, r2: r2.status, r3: r3.status }));
    const t0 = Date.now();
    await ev(`(async function(){ await aiPullNow(); showView('agents'); return 'ok'; })()`);
    const want = [p1, p2, p3];
    const got = await waitFor(async () => {
      const rows = await evj(`(function(){ return JSON.stringify(Array.from(document.querySelectorAll('#agentsTableWrap tbody tr')).map(function(tr){ return (tr.querySelectorAll('td')[0]||{textContent:''}).textContent.trim(); })); })()`);
      return want.every(function(p) { return rows.indexOf(p.toUpperCase()) >= 0 || rows.indexOf(p) >= 0; });
    }, 15000, 'cycle ' + c + ' table shows ' + want.join(','));
    const ms = Date.now() - t0;
    if (got) { log('PROBE cycle ' + c + ' PASS ms=' + ms); continue; }
    fails++;
    // Diagnostic: split pull-loss vs scope/render-loss.
    const diag = await evj(`(function(){
      var domRows = Array.from(document.querySelectorAll('#agentsTableWrap tbody tr')).map(function(tr){ return (tr.querySelectorAll('td')[0]||{textContent:''}).textContent.trim(); });
      var localPCs = [];
      try { localPCs = agentPCRows().map(function(r){ return r.item.computerName; }); } catch(e){ localPCs = ['ERR:' + e.message]; }
      var delivs = [];
      try { delivs = deliveries.map(function(d){ return { id: d.id, pcs: (d.items||[]).map(function(it){ return it.computerName; }) }; }); } catch(e){ delivs = ['ERR:' + e.message]; }
      var scoped = 0; try { scoped = scopedDeliveries().length; } catch(e){}
      var recFetch = (window.__fetchLog || []).filter(function(e){ return (e.url||'').indexOf('/api/records') >= 0; });
      return JSON.stringify({ domRows: domRows, localPCs: localPCs, delivs: delivs, scopedCount: scoped, totalDelivs: (typeof deliveries !== 'undefined' ? deliveries.length : -1), storeVersion: store.version, recFetch: recFetch });
    })()`);
    // Server-side truth: does the server have the missing PC's delivery, at
    // which record version, and what is the server's current version?
    const srv = await srvCall('/api/records?since=0', tok);
    let srvInfo = { err: 'no-body' };
    try {
      const recs = (srv.body && srv.body.records) || [];
      const found = [];
      recs.forEach(function(r) {
        if (r.collection !== 'deliveries' || !r.data) return;
        const pcs = ((r.data.items || []).map(function(it) { return it.computerName; }));
        want.forEach(function(p) { if (pcs.indexOf(p) >= 0) found.push({ pc: p, delivId: r.id, ver: r.version }); });
      });
      srvInfo = { serverVersion: srv.body && srv.body.version, totalRecs: recs.length, found: found };
    } catch (e) { srvInfo = { err: String(e) }; }
    log('PROBE cycle ' + c + ' FAIL ms=' + ms + ' :: ' + JSON.stringify(diag));
    log('PROBE cycle ' + c + ' SERVER :: ' + JSON.stringify(srvInfo));
    await sleep(1000);
  }
  log('PROBE RESULT cycles=6 fails=' + fails);
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe269', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
