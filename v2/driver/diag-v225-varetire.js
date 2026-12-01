// diag-v225-varetire.js — TEMP-DIAG: why does window A's retire in bug8b V-A
// (right after the supervisor password change) never reach the server,
// while V-B/V-C pass? Instruments A's _fetch + v2ReauthOnce + token/hash
// state around the click. Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-varetire5.log';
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
    authReqTimes = authReqTimes.filter(t => Date.now() - authReqTimes[0] < 60000);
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
function mkWin(partition) {
  return new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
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
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return st;
    if (attempt === 1 && st.locked) { await sleep((st.lockLeft + 2) * 1000); continue; }
    return st;
  }
}
async function aState(win, id) {
  return evj(win, `(function(){
    var s=(servers||[]).find(function(x){return x.id==="${id}";});
    var e=(admin.roster||[]).find(function(x){return x.id===admin.accountId;});
    return JSON.stringify({retired: !!(s&&s.retired), version: store.version, level: admin.level,
      tok8: (admin.token||'').slice(0,8), online: store.online, mode: store.mode,
      entryHash: !!(e&&e.hash), entrySalt: !!(e&&e.salt),
      reauthNB: admin._reauthNotBefore||0, reauthP: !!admin._reauthPromise,
      dlgOpen: !!(document.getElementById('adminDlg')||{}).open,
      toast: (document.getElementById('toast')||{textContent:''}).textContent});
  })()`);
}

async function ufp(win, label) {
  const x = await evj(win, `(function(){
    var ids = users.map(function(u){ return u.id; });
    var um = ids.filter(function(id){ return id.indexOf('Umwhp') === 0; }).length;
    var dups = 0; var seen = {};
    ids.forEach(function(id){ if (seen[id]) dups++; seen[id] = 1; });
    return JSON.stringify({n: ids.length, um: um, dups: dups, ver: store.version});
  })()`);
  log('UFP ' + label + ': ' + JSON.stringify(x));
}

async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:diag-v225r9-sup');
  const winA = mkWin('persist:diag-v225r9-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor'); app.quit(); return; }
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  if (sw1.level !== 'op') { log('VERDICT SETUP-FAIL sw'); app.quit(); return; }
  await ufp(winA, 'A-after-login');
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  // Instrument A: _fetch + v2ReauthOnce.
  await ev(winA, `(function(){
    window.__fetchLog = [];
    var orig = store._fetch;
    store._fetch = function(url, opts, timeout){
      var t0 = Date.now();
      var bodyItems = null;
      if (typeof url === 'string' && url.indexOf('/api/records') === 0 && opts && opts.method === 'POST') {
        try {
          var recs = JSON.parse(opts.body).records || [];
          bodyItems = recs.map(function(it){ return it.collection + ':' + it.id + '@bv=' + it.baseVersion + (it.deleted ? ':DEL' : ''); });
          window.__umData = recs.filter(function(it){ return it.id && it.id.indexOf('Umwhp') === 0; }).map(function(it){ return JSON.stringify({id: it.id, del: !!it.deleted, bv: it.baseVersion, nid: (it.data && it.data.nationalId) || '', name: ((it.data && it.data.firstName) || '') + ' ' + ((it.data && it.data.lastName) || '')}); });
          window.__delItems = recs.filter(function(it){ return it.deleted; }).map(function(it){ return it.collection + ':' + it.id + '@bv=' + it.baseVersion; });
        } catch (e) {}
      }
      return orig.call(store, url, opts, timeout).then(function(r){
        var entry = {t: t0, url: url, method: (opts&&opts.method)||'GET', status: r.status, tok8: (admin.token||'').slice(0,8)};
        if (bodyItems) entry.items = bodyItems;
        if (r.status === 403) { var c2 = r.clone(); c2.text().then(function(t){ entry.body403 = t; window.__fetchLog.push(JSON.stringify(entry)); }).catch(function(){}); return r; }
        window.__fetchLog.push(JSON.stringify(entry));
        return r;
      });
    };
    var origRe = window.v2ReauthOnce;
    window.v2ReauthOnce = function(){
      window.__fetchLog.push(JSON.stringify({t: Date.now(), reauth: 'enter', level: admin.level, hasEntry: !!((admin.roster||[]).find(function(x){return x.id===admin.accountId;})||{}).hash}));
      return origRe().then(function(ok){
        window.__fetchLog.push(JSON.stringify({t: Date.now(), reauth: 'exit', ok: ok, tok8: (admin.token||'').slice(0,8)}));
        return ok;
      });
    };
    return 'instrumented';
  })()`);
  log('A pre-change: ' + JSON.stringify(await aState(winA, 'SV-P03')));
  // B changes the supervisor password (same flow as bug8b V-A).
  await ev(winB, `(function(){ openAdminChange(); return 'ok'; })()`);
  await sleep(700);
  await ev(winB, `(function(){ document.getElementById('adminCurrent').value='1234'; document.getElementById('adminNew').value='NewSupPass123'; document.getElementById('adminNew2').value='NewSupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const changed = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('رمز سرپرست عوض شد') >= 0;
  }, 15000, 'sup password change toast');
  log('B password change toast: ' + changed);
  await sleep(400);
  log('A post-change: ' + JSON.stringify(await aState(winA, 'SV-P03')));
  await ufp(winA, 'A-post-change');
  const rC = await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="SV-P03"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  log('A retire SV-P03 click: ' + rC + ' at t=' + Date.now());
  await sleep(3000);
  log('A +3s: ' + JSON.stringify(await aState(winA, 'SV-P03')));
  await ufp(winA, 'A-plus-3s');
  await sleep(9000);
  log('A +12s: ' + JSON.stringify(await aState(winA, 'SV-P03')));
  const uinfo = await evj(winA, `(function(){
    var dups = {};
    users.forEach(function(u){ dups[u.id] = (dups[u.id]||0)+1; });
    var dupIds = Object.keys(dups).filter(function(k){ return dups[k] > 1; });
    var um = users.filter(function(u){ return u.id.indexOf('Umwhp') === 0; });
    var first = um[0] || null;
    var snapKeys = Object.keys(store._recSnap || {});
    return JSON.stringify({usersTotal: users.length, dupCount: dupIds.length, dupSample: dupIds.slice(0,5),
      umCount: um.length, firstUm: first ? {id: first.id, nid: first.nationalId || '', name: (first.firstName||'') + ' ' + (first.lastName||'')} : null,
      firstUmInSnap: first ? !!store._recSnap['users:' + first.id] : false,
      firstUmInSeen: first ? !!store._recSnapSeen['users:' + first.id] : false,
      snapSize: snapKeys.length});
  })()`);
  log('A users info: ' + JSON.stringify(uinfo));
  log('A umData: ' + JSON.stringify(await ev(winA, `(function(){ return JSON.stringify(window.__umData || []); })()`)));
  log('A delItems: ' + JSON.stringify(await ev(winA, `(function(){ return JSON.stringify(window.__delItems || []); })()`)));
  log('A fetch log: ' + JSON.stringify(await ev(winA, `(function(){ return JSON.stringify(window.__fetchLog || []); })()`)));
  // Server state via a fresh node-side verify with the NEW sup password.
  const crypto = require('crypto');
  const saltR = await api('/api/admin/salt', null, { username: 'supervisor' });
  const salt = saltR.body && saltR.body.salt;
  let supTok2 = null;
  if (salt) {
    const h = crypto.createHash('sha256').update(salt + '\n' + 'NewSupPass123').digest('hex');
    const v = await api('/api/admin/verify', null, { which: 'sup', hash: h });
    supTok2 = v.body && v.body.token;
  }
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok2 || ''), null);
  const r = ((recs.body && recs.body.records) || []).find(x => x.collection === 'servers' && x.id === 'SV-P03');
  let retired = null;
  if (r) { try { retired = JSON.parse(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).retired; } catch (e) {} }
  log('server SV-P03: ' + JSON.stringify({ retired, version: r ? r.version : null, global: recs.body ? recs.body.version : null, status: recs.status }));
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
