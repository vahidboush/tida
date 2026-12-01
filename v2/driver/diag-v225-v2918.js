// diag-v225-v2918.js — pin down V29-18: after aiApplyTriage sets T-P10's
// assignee to R-P02, the save reverts it to R-P10 (server also R-P10).
// Replicates the v29 driver flow up to the apply, with fetch logging:
// for every POST /api/records, log T-P10's baseVersion (or 'absent') and
// the server's response (conflicts); for every POST /api/state, log status.
// Also logs the server's T-P10 version and the client's snapshot entry
// right before the apply, and the assignee immediately / +800ms / +3s.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const SUP_PW = 'DiagSup1234'; // v2.74-HASH-ONLY: setup rejects hash-only; sup password must attest >= 10 runes
const FX_PW = 'FixtureOp1234'; // v2.74-HASH-ONLY: roster/add fixture temp password, also >= 10 runes
const MOCK = 'http://127.0.0.1:11434';
const LOG = OUT + '/diag-v225-v2918.log';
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
const FIXTURES = [
  { id: 'R-P02', name: "وحید اصفهانی", roleId: 'role-op', scopes: ["عمران و بازآفرینی فضاهای شهری", "خزانه‌داری", "منطقه ۱"], resp: [] },
  { id: 'R-P03', name: "مهسا شیرازی", roleId: 'role-op', scopes: ["برنامه و بودجه", "بازرسی", "منطقه ۲", "فناوری اطلاعات و ارتباطات"], resp: [] },
  { id: 'R-P09', name: "آریا حسنی", roleId: 'role-op', scopes: ["مالی و اقتصادی", "منطقه ۲", "خزانه‌داری", "بازرسی", "سیما، منظر و فضای سبز شهری"], resp: [] },
  { id: 'R-P12', name: "عبدالله صادقی", roleId: 'role-sw', scopes: ["درآمدهای عمومی", "سرمایه‌گذاری و مشارکت‌های مردمی", "امور زیربنایی و حمل‌ونقل شهری", "خدمات شهری"], resp: ["a04", "a05"] },
  { id: 'R-P15', name: "سودابه سلطانی", roleId: 'role-sw', scopes: ["مدیریت آرامستان‌ها", "مدیریت پسماند", "فرهنگی، اجتماعی و ورزشی"], resp: ["a03", "a06", "a07"] },
];
async function run() {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + SUP_PW).digest('hex');
  const s = await api('/api/admin/setup', null, { sup: { salt, hash }, pwLen: SUP_PW.length });
  log('setup: ' + s.status);
  const v = await api('/api/admin/verify', null, { username: 'supervisor', hash });
  const tok = (v.body && v.body.token) || '';
  log('verify: ' + v.status + ' tok=' + tok.substring(0, 8));
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-v2918', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(win, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(win, 'supervisor', SUP_PW, 'sup');
  log('sup login: ' + JSON.stringify({ level: sup.level }));
  // seed push (awaited) + confirm 14 on server
  await ev(win, `(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedOk = await waitFor(async () => {
    const r = await api('/api/admin/roster', tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  log('seed pushed (14): ' + seedOk);
  // fixtures
  let fxOk = true;
  for (const fx of FIXTURES) {
    const fsalt = crypto.randomBytes(16).toString('hex');
    const fhash = crypto.createHash('sha256').update(fsalt + '\n' + FX_PW).digest('hex');
    const r = await api('/api/admin/roster/add', tok, { token: tok, entry: { id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: fsalt, hash: fhash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp , pwLen: FX_PW.length } });
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fxOk = false; log('fixture add failed: ' + fx.id + ' ' + JSON.stringify(r)); }
  }
  log('fixtures: ' + fxOk);
  // narrow seed ops to حراست (v2.25-ROUTE-A)
  const narrowOk = await (async () => {
    const cur = await api('/api/admin/roster', tok);
    if (!(cur.status === 200 && Array.isArray(cur.body.roster))) return false;
    const narrowed = cur.body.roster.map(e => {
      if (e.roleId === 'role-op' && ['R-P02', 'R-P03', 'R-P09'].indexOf(e.id) < 0) return Object.assign({}, e, { scopes: ['حراست'] });
      return e;
    });
    const ver = (cur.body.rosterVersion || 0) + 1;
    const r = await api('/api/admin/roster/sync', tok, { token: tok, roster: narrowed, rosterVersion: ver });
    return r.status === 200 && r.body && r.body.ok === true && !r.body.stale;
  })();
  log('narrowed: ' + narrowOk);
  await ev(win, `(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  // enable AI with the mock
  const en = await api('/api/ai/settings', null, { token: tok, enabled: true, ollamaUrl: MOCK, model: 'qwen3.5:4b', timeoutSec: 30 });
  log('ai enable: ' + en.status + ' ' + JSON.stringify(en.body));
  // instrument fetch BEFORE the ablagh (captures its save too)
  await ev(win, `(function(){
    window.__fetchLog = [];
    const orig = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout){
      const r = await orig(url, opts, timeout);
      try {
        const b = opts && opts.body ? JSON.parse(opts.body) : null;
        if (url === '/api/records' && opts && opts.method === 'POST') {
          const t10 = b && b.records ? b.records.find(function(x){ return x.collection === 'tickets' && x.id === 'T-P10'; }) : null;
          let resp = null;
          try { resp = await r.clone().json(); } catch(e){}
          window.__fetchLog.push({ url, status: r.status, nRecs: b.records.length, t10bv: t10 ? t10.baseVersion : 'absent', t10assignee: t10 && t10.data ? t10.data.assigneeId : '', resp: resp });
        } else if (url === '/api/state' && opts && opts.method === 'POST') {
          window.__fetchLog.push({ url, status: r.status, baseVersion: b ? b.baseVersion : null });
        }
      } catch(e){}
      return r;
    };
    return 'ok';
  })()`);
  // ablagh via AI command + confirm (creates the a05 ticket, bumps version)
  const ab = await api('/api/ai/command', tok, { token: tok, text: 'ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات' });
  log('ablagh cmd: ' + ab.status + ' kind=' + (ab.body && ab.body.kind) + ' confirmId=' + (ab.body && ab.body.confirmId));
  if (ab.body && ab.body.confirmId) {
    const abConf = await api('/api/ai/command/confirm', tok, { token: tok, confirmId: ab.body.confirmId });
    log('ablagh confirm: ' + abConf.status + ' ' + JSON.stringify(abConf.body && abConf.body.result));
  }
  await ev(win, `(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
  // server + client snapshot state for T-P10 BEFORE the triage apply
  const srvBefore = await api('/api/records?since=0', tok);
  const t10srv = (srvBefore.body.records || []).find(r => r.collection === 'tickets' && r.id === 'T-P10');
  log('server T-P10 before: ' + JSON.stringify(t10srv ? { v: t10srv.version, assignee: t10srv.data.assigneeId } : null));
  const snapBefore = await evj(win, `(function(){ var t = tickets.find(function(x){ return x.id === 'T-P10'; }); var snap = (store._recSnap || {})['tickets:T-P10']; return JSON.stringify({ local: t ? t.assigneeId : '', snapV: snap ? snap.v : null, snapFull: !!store._recSnapFull, storeVer: store.version }); })()`);
  log('client T-P10 before: ' + JSON.stringify(snapBefore));
  // triage UI path (faithful): open ticket, run triage, apply
  await ev(win, `(function(){ openTicketDetail('T-P10'); return 'ok'; })()`);
  await sleep(800);
  await ev(win, `(function(){ document.getElementById('aiTriageBtn').click(); return 'ok'; })()`);
  const triUI = await waitFor(async () => {
    const r = await evj(win, `(function(){ return JSON.stringify({ hasApply: !!document.getElementById('aiApplyTriageBtn'), txt: (document.getElementById('aiTicketResult')||{textContent:''}).textContent }); })()`);
    return r.hasApply && r.txt.indexOf('وحید اصفهانی') >= 0;
  }, 20000, 'triage UI result');
  log('triage UI: ' + triUI);
  await ev(win, `(function(){ document.getElementById('aiApplyTriageBtn').click(); return 'ok'; })()`);
  const readT = async (label) => {
    const t = await evj(win, `(function(){ var t = tickets.find(function(x){ return x.id === 'T-P10'; }); return JSON.stringify({ assignee: t ? t.assigneeId : '', ver: store.version }); })()`);
    log(label + ': ' + JSON.stringify(t));
  };
  await readT('immediately after apply click');
  await sleep(800);
  await readT('at +800ms');
  await sleep(2200);
  await readT('at +3s');
  const flog = await ev(win, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`);
  log('fetch log: ' + flog);
  const srvAfter = await api('/api/records?since=0', tok);
  const t10after = (srvAfter.body.records || []).find(r => r.collection === 'tickets' && r.id === 'T-P10');
  log('server T-P10 after: ' + JSON.stringify(t10after ? { v: t10after.version, assignee: t10after.data.assigneeId } : null));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
