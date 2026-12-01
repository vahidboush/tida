// diag-v225-u19.js — pin down U19: after resolving a ticket with a
// solution, the ticket reverts to open with an empty solution within 600ms.
// Replicates the unified driver's ticket flow (find the printer ticket,
// send 2 messages, then resolve) with fetch logging (record POSTs: the
// ticket's bv + the server's applied/conflicts) and status sampling every
// 200ms around the resolve click.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const FX_PW = 'FixtureOp1234'; // v2.74-HASH-ONLY: roster/add fixture temp password, also >= 10 runes
const LOG = OUT + '/diag-v225-u19.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers }, (res) => {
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
  log('waitFor timed out: ' + label);
  return false;
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth();
    await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
    if (ok) return st;
    return st;
  }
}
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup: ' + s.status);
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  log('verify: ' + v.status + ' tok=' + tok.substring(0, 8));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-u19', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level }));
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1000);
  // fixture R-P02 (username = name, like the unified driver) so the op
  // login as 'وحید اصفهانی' works with the realistic roster.
  const fsalt = crypto.randomBytes(16).toString('hex');
  const fhash = crypto.createHash('sha256').update(fsalt + '\n' + FX_PW).digest('hex');
  const fx = await api('/api/admin/roster/add', tok, { token: tok, entry: { id: 'R-P02', name: "وحید اصفهانی", username: "وحید اصفهانی", roleId: 'role-op', salt: fsalt, hash: fhash, mustChange: false, scopes: ["عمران و بازآفرینی فضاهای شهری", "خزانه‌داری", "منطقه ۱"], responsibilities: [] , pwLen: FX_PW.length } });
  log('fixture R-P02: ' + fx.status + ' ' + JSON.stringify(fx.body));
  await ev(win, `(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  // log in as the operator (like U5: وحید اصفهانی, role-op)
  const op = await loginAs(win, 'وحید اصفهانی', FX_PW, 'op');
  log('op login: ' + JSON.stringify({ level: op.level, roleId: op.roleId }));
  // instrument fetch: log record POSTs (the ticket's bv + response conflicts)
  // and state POSTs, with timestamps relative to the resolve click.
  await ev(win, `(function(){
    window.__fetchLog = [];
    window.__t0 = 0;
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const r = await orig(url, opts, timeout);
      try {
        const b = opts && opts.body ? JSON.parse(opts.body) : null;
        if (url === '/api/records' && opts && opts.method === 'POST') {
          const tk = b && b.records ? b.records.find(function(x){ return x.collection === 'tickets' && x.id === window.__tId; }) : null;
          let resp = null;
          try { resp = await r.clone().json(); } catch(e){}
          const conf = resp && resp.conflicts ? resp.conflicts.filter(function(c){ return c.collection === 'tickets' && c.id === window.__tId; }) : [];
          window.__fetchLog.push({ dt: Date.now() - window.__t0, url, status: r.status, nRecs: b.records.length, tkBv: tk ? tk.baseVersion : 'absent', tkStatus: tk && tk.data ? tk.data.status : '', applied: resp ? (resp.applied || []).length : null, conflicts: conf });
        } else if (url === '/api/state' && opts && opts.method === 'POST') {
          window.__fetchLog.push({ dt: Date.now() - window.__t0, url, status: r.status, baseVersion: b ? b.baseVersion : null });
        } else if (url.indexOf('/api/records?since=') === 0) {
          window.__fetchLog.push({ dt: Date.now() - window.__t0, url: 'GET-records', status: r.status });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  const tId = await evj(win, `(function(){ const t = tickets.find(x => x.title.indexOf('پرینتر واحد منطقه ۱') === 0); window.__tId = t.id; return JSON.stringify({id: t.id, status: t.status}); })()`);
  log('ticket: ' + JSON.stringify(tId));
  await ev(win, `(function(){ openTicketDetail(${J(tId.id)}); return 'ok'; })()`);
  await sleep(500);
  // U17: public reply
  await ev(win, `(function(){
    document.getElementById('tMsgText').value = 'در حال بررسی پرینتر هستم؛ لطفاً کابل را چک کنید.';
    document.getElementById('tMsgSendBtn').click();
    return 'ok'; })()`);
  await sleep(600);
  // U18: internal note
  await ev(win, `(function(){
    document.getElementById('tMsgKind').value = 'internal';
    document.getElementById('tMsgText').value = 'یادداشت داخلی: قطعه یدکی لازم است.';
    document.getElementById('tMsgSendBtn').click();
    return 'ok'; })()`);
  await sleep(600);
  const before = await evj(win, `(function(){ var t = tickets.find(x => x.id === window.__tId); var snap = (store._recSnap || {})['tickets:' + window.__tId]; return JSON.stringify({ status: t.status, msgs: (t.messages||[]).length, snapV: snap ? snap.v : null, snapFull: !!store._recSnapFull, storeVer: store.version }); })()`);
  log('before resolve: ' + JSON.stringify(before));
  const srvBefore = await api('/api/records?since=0', tok);
  const tSrv = (srvBefore.body.records || []).find(r => r.collection === 'tickets' && r.id === tId.id);
  log('server ticket before: ' + JSON.stringify(tSrv ? { v: tSrv.version, status: tSrv.data.status, msgs: (tSrv.data.messages||[]).length } : null));
  // U19: resolve with a solution
  await ev(win, `(function(){ window.__t0 = Date.now(); return 'ok'; })()`);
  await ev(win, `(function(){
    document.getElementById('tDetailSolution').value = 'درایور پرینتر دوباره نصب شد.';
    document.getElementById('tDetailResolve').click();
    return 'ok'; })()`);
  const readT = async (label) => {
    const t = await evj(win, `(function(){ var t = tickets.find(x => x.id === window.__tId); return JSON.stringify({ status: t.status, solution: t.solution || '', msgs: (t.messages||[]).length, ver: store.version }); })()`);
    log(label + ': ' + JSON.stringify(t));
  };
  await readT('immediately after resolve click');
  for (let i = 1; i <= 10; i++) { await sleep(200); await readT('at +' + (i * 200) + 'ms'); }
  const flog = await ev(win, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`);
  log('fetch log: ' + flog);
  const srvAfter = await api('/api/records?since=0', tok);
  const tAfter = (srvAfter.body.records || []).find(r => r.collection === 'tickets' && r.id === tId.id);
  log('server ticket after: ' + JSON.stringify(tAfter ? { v: tAfter.version, status: tAfter.data.status, solution: tAfter.data.solution || '' } : null));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
