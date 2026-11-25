// probe-v228-67.js — replicate V228-67 (ablagh move) exactly, with full logging:
// toast/err after saveAblagh, _fetch log, local user/tickets polling, and a
// direct server-side read of the 228-ROUTE-1 ablagh + user + tickets.
// Not part of the battery.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = process.env.OUT || path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v228probe67');
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { const r = await ev(expr); try { return JSON.parse(r); } catch (e) { return { parseErr: String(r).slice(0, 300) }; } }
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { try { if (await fn()) return true; } catch (e) {} await sleep(250); }
  console.log('TIMEOUT ' + label); return false;
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) console.log('CONSOLE[' + level + '] ' + String(msg).slice(0, 200)); });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push((e.error&&e.error.stack)||e.message||'err'); }); return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('probe', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const loginOk = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, tok: !!admin.token}); })()`);
    return st.level === 'sup' && st.tok === true;
  }, 60000, 'sup login');
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  console.log('PROBE loginOk=' + loginOk + ' tokLen=' + tok.length);
  // فیکسچرهای چک ۵۶ (عین addRosterViaApi) — از Node مستقیم
  const fx = await (async () => {
    const out = {};
    for (const [id, name, scopes] of [['0000000001', 'راهبر یک', ['منطقه ۱']], ['0000000002', 'راهبر دو', ['منطقه ۲']]]) {
      const salt = require('crypto').randomBytes(16).toString('hex');
      const hash = require('crypto').createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      try {
        const r = await fetch(SRV + '/api/admin/roster/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok, entry: { id, name, salt, hash, mustChange: false, username: id, roleId: 'role-op', scopes, departmentId: '' } }) });
        out[id] = r.status;
      } catch (e) { out[id] = 'err:' + String(e); }
    }
    return out;
  })();
  console.log('PROBE fixtures=' + JSON.stringify(fx));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const rrPulled = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === '0000000001' || r.id === '0000000002'; }).length }); })()`);
    return n.n === 2;
  }, 45000, 'fixtures pulled to client');
  console.log('PROBE rrPulled=' + rrPulled);
  // _fetch wrapper: log every call with ms + ok (survives until reload; no reload below)
  await ev(`(function(){ window.__fetchLog = []; var _of = store._fetch.bind(store); store._fetch = async function(url, opts, timeout){ var t0 = Date.now(); try { var r = await _of(url, opts, timeout); window.__fetchLog.push({ u: String(url).slice(0, 80), ms: Date.now() - t0, ok: r.ok, st: r.status }); return r; } catch (e) { window.__fetchLog.push({ u: String(url).slice(0, 80), ms: Date.now() - t0, err: String(e && e.message || e) }); throw e; } }; return 'wrapped'; })()`);
  // عین createUserViaUI('0099887740','تست','انتقال','et-rasmi')
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887740';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'انتقال';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = 'et-rasmi';
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for 0099887740');
  const mv = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887740'; }); return JSON.stringify({ id: u ? u.id : '', unit: u ? u.unit : '' }); })()`);
  console.log('PROBE promptShown=' + promptShown + ' mv=' + JSON.stringify(mv));
  await ev(`(function(){ var b = document.getElementById('v218Later'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ openAblaghForUser(${J(mv.id)}); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('abNumber').value = '228-ROUTE-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    document.getElementById('abUnit').value = 'منطقه ۲';
    var row = document.querySelector('#ablaghAccesses .arow[data-key="a05"] .acheck');
    if (row) row.checked = true;
    return 'ok'; })()`);
  await ev(`(function(){ window.confirm = () => true; var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  const saveRet = await ev(`(async function(){ try { await saveAblagh(); return 'saveOk'; } catch(e) { return 'saveThrow:' + (e && e.stack || e); } })()`);
  const afterSave = await evj(`(function(){ return JSON.stringify({ toast: (document.getElementById('toast')||{textContent:''}).textContent, err: (document.getElementById('ablaghErr')||{textContent:''}).textContent, abN: (typeof ablaghs !== 'undefined' ? ablaghs.length : -1), abHere: !!(typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === '228-ROUTE-1'; }) }); })()`);
  console.log('PROBE saveRet=' + String(saveRet).slice(0, 300));
  console.log('PROBE afterSave=' + JSON.stringify(afterSave));
  const moved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887740'; }); return JSON.stringify({ unit: x ? (x.unit || '') : '' }); })()`);
    return u.unit === 'منطقه ۲';
  }, 40000, 'ablagh moved the person to منطقه ۲');
  const ticketsOk = await waitFor(async () => {
    const d = await evj(`(function(){
      var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
      var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
      return JSON.stringify({ acc: acc.length, notes: notes.length }); })()`);
    return d.acc === 1 && d.notes === 1;
  }, 40000, 'ablagh access ticket + notice synced to the client');
  console.log('PROBE moved=' + moved + ' ticketsOk=' + ticketsOk);
  const clientCounts = await evj(`(function(){
    var u = users.find(function(y){ return (y.nationalId||'') === '0099887740'; });
    var acc = tickets.filter(function(t){ return t.origin === 'ablagh' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    var notes = tickets.filter(function(t){ return t.origin === 'transfer-notice' && t.requesterId === (u ? u.id : '') && (t.ablaghRef || '') === '228-ROUTE-1'; });
    return JSON.stringify({ acc: acc.length, notes: notes.length, accAssignee: acc.map(function(t){ return t.assigneeId; }), notesAssignee: notes.map(function(t){ return t.assigneeId; }) }); })()`);
  console.log('PROBE clientCounts=' + JSON.stringify(clientCounts));
  const fetchLog = await ev(`(function(){ return JSON.stringify((window.__fetchLog || []).slice(-15)); })()`);
  console.log('PROBE fetchLog=' + fetchLog);
  // حقیقت سمت سرور (مستقیم از Node)
  const srv = await (async () => {
    try {
      const r = await fetch(SRV + '/api/records?since=0&token=' + encodeURIComponent(tok));
      const d = await r.json();
      const recs = d.records || [];
      const ab = recs.filter((it) => it.collection === 'ablaghs' && JSON.stringify(it.data || {}).indexOf('228-ROUTE-1') >= 0);
      const us = recs.filter((it) => it.collection === 'users' && JSON.stringify(it.data || {}).indexOf('0099887740') >= 0);
      const tk = recs.filter((it) => it.collection === 'tickets' && JSON.stringify(it.data || {}).indexOf('228-ROUTE-1') >= 0);
      const tkAcc = tk.filter((x) => (x.data || {}).origin === 'ablagh');
      const tkNote = tk.filter((x) => (x.data || {}).origin === 'transfer-notice');
      // roster سرور: فیکسچرها با اسکوپ هست؟ (GET /api/admin/roster)
      let roster = null;
      try {
        const rr = await fetch(SRV + '/api/admin/roster', { headers: { 'X-KB-Token': tok } });
        const rd = await rr.json();
        roster = (rd.roster || []).filter((e) => e.id === '0000000001' || e.id === '0000000002').map((e) => ({ id: e.id, role: e.roleId, scopes: e.scopes }));
      } catch (e) { roster = 'err:' + String(e); }
      return { status: r.status, ablaghN: ab.length, userUnit: us.map((x) => (x.data || {}).unit), ticketN: tk.length, accN: tkAcc.length, accAssignee: tkAcc.map((x) => (x.data || {}).assigneeId), accCc: tkAcc.map((x) => (x.data || {}).ccIds), noteN: tkNote.length, noteAssignee: tkNote.map((x) => (x.data || {}).assigneeId), fixtures: roster };
    } catch (e) { return { err: String(e) }; }
  })();
  console.log('PROBE server=' + JSON.stringify(srv));
  const errs = await ev(`(function(){ return JSON.stringify(window.__errs || []); })()`);
  console.log('PROBE errs=' + errs);
  try { app.quit(); } catch (e) {}
}
app.whenReady().then(main);
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 240000);
