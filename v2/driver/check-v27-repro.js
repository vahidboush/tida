// Focused repro for v27-29: ابلاغ a08 ticket 404s on cut.
// Probes (client globals + _recSnap + live v2RecDiff + server state with a
// FRESH token) after every step, so we see exactly when/why the server
// loses the ticket. Env: SRV=http://127.0.0.1:3323, PROFILE fresh,
// HTML=file://.../built-v2.html, OUT=driver dir.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v27-repro');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v27-repro.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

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
  log('waitFor timed out: ' + label);
  return false;
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  const dlgReady = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: !!document.getElementById('adminUser') }); })()`);
    return st.has === true;
  }, 15000, 'login dialog opens for ' + user);
  if (!dlgReady) { log('login dialog never opened for ' + user); return { level: '' }; }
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

// One probe: client globals + snapshot + live diff + server (PERSISTENT sup token).
let SUP_TOK = '';
async function probe(label) {
  const c = await evj(`(function(){
    var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
    var snap = store._recSnap || {};
    var snapKeys = Object.keys(snap).filter(function(k){ return k.indexOf('tickets:')===0; });
    var diff=null, del=[], derr='';
    try { var d=v2RecDiff(store); del=(d.items||[]).filter(function(i){ return i.deleted; }).map(function(i){ return i.collection+':'+i.id; }); diff=d.items.length; } catch(e){ diff=-1; derr=String(e && e.message || e); }
    return JSON.stringify({ clientHas: !!t, clientId: t?t.id:'', clientStatus: t?t.status:'', snapTickets: snapKeys.length, snapHasT: t?!!snap['tickets:'+t.id]:false, recSnapFull: !!store._recSnapFull, diffItems: diff, diffErr: derr, diffDeleted: del, tok8: (admin.token||'').slice(0,8), level: admin.level, ver: store.version });
  })()`);
  const tok = SUP_TOK || await ev(`(function(){ return admin.token || ''; })()`);
  const st = await srvCall('/api/state', null, tok);
  const t = ((st.body || {}).tickets || []).find(function (x) { return x.origin === 'ablagh' && x.accessKey === 'a08'; });
  const rc = await srvCall('/api/records?since=0', null, tok);
  const recs = (rc.body && rc.body.records) || [];
  const hit = recs.find(function (r) {
    if (!r || r.collection !== 'tickets' || !r.data) return false;
    const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    return d.accessKey === 'a08' && d.origin === 'ablagh';
  });
  let recInfo = 'MISSING';
  if (hit) { const d = typeof hit.data === 'string' ? JSON.parse(hit.data) : hit.data; recInfo = d.status + ' v' + hit.version + ' del=' + !!hit.deleted + ' id=' + d.id; }
  log('PROBE ' + label + ' :: client=' + JSON.stringify(c) + ' :: server(SUP) http=' + st.status + ' stateTicket=' + (t ? t.status + '/' + t.id : 'MISSING') + ' recTicket=' + recInfo);
}

async function run() {
  await sleep(400);
  if (!SRV) { log('SRV required'); app.quit(); return; }
  win = new BrowserWindow({ width: W, height: H, show: true });
  win.webContents.on('console-message', (e, level, message) => { if (level >= 2) log('CONSOLE-ERR ' + message); });
  await win.loadURL(HTML);
  await sleep(1200);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(sup));
  let tok = await ev(`(function(){ return admin.token || ''; })()`);
  SUP_TOK = tok; // persistent supervisor token for all server probes
  await ev(`(function(){ pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  // ابلاغ #1 (a05) + #2 (a08) via API — same server effect as the UI form.
  const ab1 = await srvCall('/api/ablagh', { number: '۹۰۰۱', date: '۱۴۰۵/۰۸/۱۷', nationalId: '1389296078',
    firstName: 'حسین', lastName: 'همدانی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات',
    unit: 'مالی و اقتصادی', office: 'ساختمان منطقه ۲', ou: 'مالی و اقتصادی', action: 'update',
    accesses: ['a01', 'a03', 'a04', 'a05', 'a10'] }, tok);
  log('ablagh1: status=' + ab1.status + ' tickets=' + JSON.stringify((ab1.body.tickets || []).map(t => t.id + '/' + t.accessKey)));
  const ab2 = await srvCall('/api/ablagh', { number: '۹۰۰۲', date: '۱۴۰۵/۰۸/۱۷', nationalId: '1389296078',
    firstName: 'حسین', lastName: 'همدانی', newPost: 'post-6', newPostName: 'کارشناس فناوری اطلاعات',
    unit: 'مالی و اقتصادی', office: 'ساختمان منطقه ۲', ou: 'مالی و اقتصادی', action: 'update',
    accesses: ['a01', 'a03', 'a04', 'a08', 'a10'] }, tok);
  log('ablagh2: status=' + ab2.status + ' tickets=' + JSON.stringify((ab2.body.tickets || []).map(t => t.id + '/' + t.accessKey + ' assignee=' + t.assigneeId)));
  await pullNow();
  await probe('P0 after ablagh#1+#2 + pull');
  // Operator login (عبدالله صادقی — role-sw, ticketsMineOnly).
  const op = await loginAs('عبدالله صادقی', '1234', 'op');
  log('login op: ' + JSON.stringify(op));
  await probe('P1a after op login, BEFORE pull');
  await pullNow();
  await probe('P1 after op login + pull');
  // Flush the operator session's save chain, then probe again.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1200);
  await probe('P1b after op store.save()');
  // Confirm a05 via API with the operator token.
  const opTok = await ev(`(function(){ return admin.token || ''; })()`);
  const a05id = (ab1.body.tickets || [])[0] && ab1.body.tickets[0].id;
  const cf = await srvCall('/api/ablagh/tickets/' + encodeURIComponent(a05id) + '/confirm', { token: opTok, note: '' }, null);
  log('confirm a05 via API: status=' + cf.status + ' ' + JSON.stringify(cf.body).slice(0, 120));
  await sleep(800);
  await probe('P2 after a05 confirm');
  // Flush the operator save chain again (the confirm may trigger client saves).
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1200);
  await probe('P2b after a05 confirm + op store.save()');
  // Re-login as supervisor.
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  log('re-login sup: ' + JSON.stringify(sup2));
  await pullNow();
  await probe('P3 after sup re-login + pull');
  // Open the a08 ticket detail (as the v27 driver does) and probe pre-cut.
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(800);
  const a08id = await evj(`(function(){ var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; }); return JSON.stringify({ id: t ? t.id : '' }); })()`);
  log('a08 id in client: ' + a08id.id);
  await ev(`(function(){ openTicketDetail(${J(a08id.id)}); return 'ok'; })()`);
  await sleep(900);
  await probe('P4 pre-cut (detail open)');
  // Cut via UI (same wrapper as check-v27.js).
  await ev(`(function(){ window.confirm = function(){ return true; }; window.__origAiFetch = window.aiFetchJSON; window.aiFetchJSON = async function(p, o, t){ var r = await window.__origAiFetch(p, o, t); window.__lastAiFetch = { p: p, status: r.status, ok: r.ok, err: (r.data || {}).error || '' }; return r; }; var b=document.getElementById('abTicketCutBtn'); if (b) b.click(); return 'ok'; })()`);
  const cutDone = await waitFor(async () => {
    const st = await evj(`(function(){
      var t=(tickets||[]).find(function(x){ return x.origin==='ablagh' && x.accessKey==='a08'; });
      var u=(users||[]).find(function(x){ return x.nationalId==='1389296078'; });
      var a=u ? (u.accesses||[]).find(function(x){ return x.key==='a08'; }) : null;
      return JSON.stringify({ resolved: !!t && t.status==='resolved', checked: !!a && !!a.checked });
    })()`);
    return st.resolved && st.checked === false;
  }, 12000, 'cut resolves ticket + a08 stays off');
  const lastFetch = await evj(`(function(){ return JSON.stringify(window.__lastAiFetch || null); })()`);
  log('CUT done=' + cutDone + ' lastFetch=' + lastFetch);
  await probe('P5 after cut');
  log('REPRO DONE cutDone=' + cutDone);
  app.quit();
}

app.whenReady().then(run);
