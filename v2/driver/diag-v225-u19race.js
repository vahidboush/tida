// diag-v225-u19race.js — deterministic reproduction of the U19 flake.
//
// Hypothesis: a 5s records-pull whose request was SENT while the client
// version was still stale (a record save's POST response not yet processed)
// returns the ticket's pre-resolve server copy, and its response — arriving
// after the local resolve mutation — overwrites the local ticket with the
// open copy (v2ApplyRecordToGlobals is unconditional) and regresses
// store.version. The 600ms U19 read then sees open + empty solution.
//
// The probe makes the interleaving deterministic instead of waiting for a
// ~5% flake:
//  * wrap store._fetch to observe pull SEND times (predict the next fire),
//    and to hold ONE record-POST response (+800ms) and ONE pull response
//    (+300ms) — the holds reproduce a slow save + slow pull, they do not
//    change what is sent or the order of application;
//  * arm the holds 350ms before the predicted pull, send a ticket message
//    (save #1: server ticket -> v2, client still v1 because the POST
//    response is held), let the pull fire with since=v1 (it returns the
//    ticket v2 = open), click resolve +50ms, read at +650ms.
// Pre-fix expectation: RACE-REPRODUCED (status open at +600ms, pull log
// shows the ticket arriving open). Post-fix: NOT-REPRODUCED.
// Kept as the regression probe for v2.25-U19-PULL (do not delete).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const FX_PW = 'FixtureOp1234'; // v2.74-HASH-ONLY: roster/add fixture temp password, also >= 10 runes
const LOG = OUT + '/diag-v225-u19race.log';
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
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-u19race', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + sup.level);
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedOk = await waitFor(async () => {
    const r = await api('/api/admin/roster', tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  log('seed pushed (14): ' + seedOk);
  const fsalt = crypto.randomBytes(16).toString('hex');
  const fhash = crypto.createHash('sha256').update(fsalt + '\n' + FX_PW).digest('hex');
  const fr = await api('/api/admin/roster/add', tok, { token: tok, entry: { id: 'R-P02', name: 'وحید اصفهانی', username: 'وحید اصفهانی', roleId: 'role-op', salt: fsalt, hash: fhash, mustChange: false, scopes: ['منطقه ۱'], responsibilities: [] , pwLen: FX_PW.length } });
  log('fixture R-P02: ' + fr.status + ' ' + JSON.stringify(fr.body));
  await ev(win, `(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  const op = await loginAs(win, 'وحید اصفهانی', FX_PW, 'op');
  log('op login: ' + JSON.stringify({ level: op.level, roleId: op.roleId }));
  // --- fetch wrapper: observe pull sends, hold one POST + one pull response, log ticket records
  await ev(win, `(function(){
    window.__t0 = Date.now();
    window.__pullSends = [];
    window.__raceLog = [];
    window.__delayPostMs = 0;
    window.__delayPullMs = 0;
    window.__raceTid = '';
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const isPull = url.indexOf('/api/records?since=') === 0;
      const isPost = url === '/api/records' && opts && opts.method === 'POST';
      // only timer pulls (since>0) count for phase prediction — the
      // establish snapshot (since=0) is not on the 5s period and would
      // corrupt the interval measurement (it did: 4464ms instead of 5000).
      if (isPull) { window.__pullSeen = (window.__pullSeen || 0) + 1; const m = url.match(/since=([0-9]+)/); if (m && +m[1] > 0) { window.__pullSends.push(Date.now()); (window.__pullDbg = window.__pullDbg || []).push(url); } }
      const r = await orig(url, opts, timeout);
      try {
        if (isPost && window.__delayPostMs > 0) { const d = window.__delayPostMs; window.__delayPostMs = 0; await new Promise(res => setTimeout(res, d)); }
        if (isPull && window.__delayPullMs > 0) { const d = window.__delayPullMs; window.__delayPullMs = 0; await new Promise(res => setTimeout(res, d)); }
        if (isPost) {
          const b = opts && opts.body ? JSON.parse(opts.body) : null;
          const tk = b && b.records ? b.records.find(function(x){ return x.collection === 'tickets' && x.id === window.__raceTid; }) : null;
          let resp = null; try { resp = await r.clone().json(); } catch(e){}
          const conf = resp && resp.conflicts ? resp.conflicts.filter(function(c){ return c.collection === 'tickets' && c.id === window.__raceTid; }) : [];
          window.__raceLog.push({ kind: 'POST', dt: Date.now() - window.__t0, status: r.status, nRecs: b ? b.records.length : -1, tkBv: tk ? tk.baseVersion : 'absent', tkStatus: tk && tk.data ? tk.data.status : '', conflicts: conf });
        } else if (isPull) {
          let resp = null; try { resp = await r.clone().json(); } catch(e){}
          const tk = resp && resp.records ? resp.records.find(function(x){ return x.collection === 'tickets' && x.id === window.__raceTid; }) : null;
          window.__raceLog.push({ kind: 'PULL', dt: Date.now() - window.__t0, status: r.status, nRecs: resp && resp.records ? resp.records.length : -1, tkInPull: !!tk, tkStatus: tk && tk.data ? tk.data.status : '', tkVer: tk ? tk.version : '', srvVer: resp ? resp.version : '' });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  // --- create the race ticket directly (same fields as a UI-created one)
  const tid = await evj(win, `(function(){
    const seed = tickets[0] || {};
    const t = normalizeTicket({ code: ticketCodeNext(), title: 'پروب مسابقه U19', desc: 'پروب', type: seed.type || 'hardware', categoryId: seed.categoryId || '', priority: 'medium', requesterId: (users[0]||{}).id || '', assigneeId: 'R-P02', status: 'open' });
    tickets.unshift(t);
    window.__raceTid = t.id;
    store.save();
    return JSON.stringify({ id: t.id });
  })()`);
  log('ticket created: ' + tid.id);
  const settled = await waitFor(async () => {
    const r = await api('/api/records?since=0', tok);
    const tk = (r.body.records || []).find(x => x.collection === 'tickets' && x.id === tid.id);
    if (!tk) return false;
    const cv = await evj(win, `(function(){ return JSON.stringify({ v: store.version }); })()`);
    return cv.v === r.body.version;
  }, 15000, 'ticket settled');
  log('ticket settled: ' + settled);
  const srvV = await api('/api/records?since=0', tok);
  const tkSrv = (srvV.body.records || []).find(x => x.collection === 'tickets' && x.id === tid.id);
  log('server ticket: ' + JSON.stringify({ v: tkSrv ? tkSrv.version : null, global: srvV.body.version }));
  await ev(win, `(function(){ openTicketDetail(${J(tid.id)}); return 'ok'; })()`);
  await sleep(600);
  const hasBtn = await evj(win, `(function(){ return JSON.stringify({ resolve: !!document.getElementById('tDetailResolve'), send: !!document.getElementById('tMsgSendBtn') }); })()`);
  log('detail buttons: ' + JSON.stringify(hasBtn));
  // --- observe 2 pull sends, predict the next fire
  const pullsOk = await waitFor(async () => {
    const n = await evj(win, `(function(){ return JSON.stringify({ n: (window.__pullSends||[]).length }); })()`);
    return n.n >= 2;
  }, 15000, 'two pulls observed');
  log('two pulls observed: ' + pullsOk);
  const dbg = await evj(win, `(function(){ return JSON.stringify({ seen: window.__pullSeen || 0, dbg: window.__pullDbg || [], logN: (window.__raceLog||[]).length }); })()`);
  log('pull debug: ' + JSON.stringify(dbg));
  const sends = await evj(win, `(function(){ return JSON.stringify(window.__pullSends || []); })()`);
  log('pull sends: ' + JSON.stringify(sends));
  const iv = sends[1] - sends[0];
  const nextPull = sends[sends.length - 1] + iv;
  log('predicted next pull in ' + (nextPull - Date.now()) + 'ms (interval ' + iv + ')');
  const until = ms => sleep(Math.max(0, ms - Date.now()));
  // arm holds 350ms before the pull; message (save #1) 250ms before; resolve +50ms
  await until(nextPull - 350);
  await ev(win, `(function(){ window.__delayPostMs = 800; window.__delayPullMs = 300; return 'ok'; })()`);
  await until(nextPull - 250);
  await ev(win, `(function(){ document.getElementById('tMsgText').value = 'در حال بررسی پرینتر هستم؛ لطفاً کابل را چک کنید.'; document.getElementById('tMsgSendBtn').click(); return 'ok'; })()`);
  await until(nextPull + 50);
  await ev(win, `(function(){ document.getElementById('tDetailSolution').value = 'درایور پرینتر دوباره نصب شد.'; document.getElementById('tDetailResolve').click(); return 'ok'; })()`);
  const readAt = async (label) => {
    const r = await evj(win, `(function(){ var t = tickets.find(function(x){ return x.id === window.__raceTid; }); return JSON.stringify({ status: t ? t.status : '', solution: t ? (t.solution || '') : '', msgs: t ? (t.messages||[]).length : -1, ver: store.version }); })()`);
    log(label + ': ' + JSON.stringify(r));
    return r;
  };
  await until(nextPull + 650);
  const r600 = await readAt('read +600ms');
  await sleep(2000);
  await readAt('read +2.6s');
  const flog = await ev(win, `(function(){ return JSON.stringify(window.__raceLog || []); })()`);
  log('race log: ' + flog);
  const srvAfter = await api('/api/records?since=0', tok);
  const tkAfter = (srvAfter.body.records || []).find(x => x.collection === 'tickets' && x.id === tid.id);
  log('server ticket after: ' + JSON.stringify(tkAfter ? { v: tkAfter.version, status: tkAfter.data.status, solution: tkAfter.data.solution || '', msgs: (tkAfter.data.messages||[]).length } : null));
  log(r600.status === 'open' ? 'RACE-REPRODUCED' : 'NOT-REPRODUCED');
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
