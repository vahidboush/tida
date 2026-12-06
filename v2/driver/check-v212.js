// v2.12 checks: roster-sync warnings — offline add/remove/edit must warn
// (toast + temp-password dialog), the roster row gets a «فقط محلی» badge,
// the login dialog gives a precise message when the operator is local-only,
// and a supervisor login syncs the local roster to the server (GET
// /api/admin/roster) so the operator can then log in. The old "no such
// user" message stays for operators that exist nowhere.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v212-results.json + v212-console.log + shots v212-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v212');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v212-console.log';
const JSON_OUT = OUT + '/v212-results.json';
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
  results.shots.push(name);
  log('SHOT ' + name);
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
  // v2.33-HARNESS: the verify runs under the server's global mutex (bcrypt),
  // so under load the 4s client timeout can abort one attempt while the
  // dialog stays open — retry the submit while the dialog is still open.
  // (A real user just retries; the dialog stays open with an error.)
  for (let att = 0; att < 4; att++) {
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const done = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 5000, 'loginAs ' + user + ' attempt ' + att);
    if (done) break;
    const st = await evj(`(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({open: d ? !!d.open : false, err: (document.getElementById('adminErr')||{}).textContent || ''}); })()`);
    if (!st.open) break; // dialog closed (success path) or never opened — stop retrying
    if ((st.err || '').indexOf('قفل') >= 0 || (st.err || '').indexOf('صبر کنید') >= 0) break; // real lockout — retrying is useless
  }
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

// One login attempt that does NOT wait for success: returns the dialog
// error text (if any), the level, and whether the force-change dialog opened.
async function attemptLogin(user, pw) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1500);
  return await evj(`(function(){
    var err = document.getElementById('adminErr');
    var nw = document.getElementById('adminNew');
    return JSON.stringify({ err: err ? err.textContent : '', level: admin.level, forceChange: !!nw });
  })()`);
}

async function closeLoginDlg() {
  await ev(`(function(){ var b=document.getElementById('adminCancel'); if (b) b.click(); else closeAdminDlg(); return 'ok'; })()`);
  await sleep(400);
}

async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}

async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V212-0 SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V212-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V212-2 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));

  // Sync the pilot roster to the test server (awaited: an un-awaited push
  // lets its older POST response arrive after a newer local bump and rewind
  // the local rosterVersion — see v2.12-ROSTER-SYNC fix (a)).
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  const roster0 = await srvCall('/api/admin/roster', null, tok);
  check('V212-3 roster synced (14 entries)', roster0.status === 200 && Array.isArray(roster0.body.roster) && roster0.body.roster.length === 14, 'len=' + ((roster0.body || {}).roster || []).length);

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V212-4 footer shows v3.55', foot.indexOf('v3.55') >= 0, foot.slice(0, 80));

  // ---- Offline add: warning + local-only badge ----
  await openRosterSettings();
  // v2.28-ROSTER-LIVE-SEARCH: the name box is a live search over personnel —
  // the person must exist first, then be picked from the results.
  await ev(`(function(){ ensurePersonnelForRoster({username: '0099887799', name: 'راهبر آفلاین'}); return 'ok'; })()`);
  await ev(`(function(){ store.online = false; var i = document.getElementById('adminNewName'); i.value = 'راهبر آفلاین'; i.dispatchEvent(new Event('input', {bubbles: true})); var row = document.querySelector('[data-person-pick]'); if (row) row.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true})); document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const added = await evj(`(function(){
    var m = document.getElementById('v2TempModal');
    var t = document.getElementById('toast');
    var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; });
    return JSON.stringify({
      modal: !!m, modalTxt: m ? m.textContent : '', tempPw: m ? (m.querySelector('input') || {value:''}).value : '',
      toast: t ? t.textContent : '',
      id: e ? e.id : '', localOnly: e ? admin.isRosterLocalOnly(e.id) : false,
      listTxt: (document.getElementById('adminRosterList') || {textContent:''}).textContent
    });
  })()`);
  const tempPw = added.tempPw;
  check('V212-5 offline add: temp dialog warns "روی سرور ثبت نشد"', added.modal === true && added.modalTxt.indexOf('روی سرور ثبت نشد') >= 0 && tempPw.length >= 8, 'tempPwLen=' + tempPw.length);
  check('V212-6 offline add: toast warns "روی سرور ثبت نشد"', added.toast.indexOf('روی سرور ثبت نشد') >= 0, added.toast.slice(0, 120));
  check('V212-7 offline add: roster row shows the «فقط محلی» badge', added.localOnly === true && added.listTxt.indexOf('فقط محلی') >= 0, 'localOnly=' + added.localOnly);
  await shot('v212-offline-add.png');
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); return 'ok'; })()`);
  await sleep(300);
  await shot('v212-roster-badge.png');
  await closeSettings();

  // ---- Precise login message while the operator is local-only ----
  await ev(`(function(){ store.online = true; return 'ok'; })()`);
  await sleep(300);
  const att1 = await attemptLogin('0099887799', tempPw); /* v2.28-LOGIN-USERNAME: username = nationalId */
  check('V212-8 login as local-only operator: precise "روی سرور ثبت نشده است" message', att1.err.indexOf('روی سرور ثبت نشده است') >= 0 && att1.level === 'none', JSON.stringify(att1));
  await shot('v212-login-precise.png');
  await closeLoginDlg();
  // The old message stays for an operator that exists nowhere.
  const att0 = await attemptLogin('کاربر ناموجود', 'whatever1234');
  check('V212-9 login as a truly unknown user: old "در لیست راهبرها نیست" message', att0.err.indexOf('در لیست راهبرها نیست') >= 0, JSON.stringify(att0));
  await closeLoginDlg();

  // ---- Supervisor login syncs the local roster to the server ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V212-10 supervisor re-login (triggers sync)', sup2.level === 'sup', JSON.stringify(sup2));
  const tok2 = await ev(`(function(){ return admin.token || ''; })()`);
  // The sync runs fire-and-forget from store.init(): wait until the server
  // actually has the operator (and the local-only set clears) instead of a
  // fixed sleep — the push POST can land a beat after the login returns.
  const syncedOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok2);
    return (r.body && r.body.roster || []).some(x => x.name === 'راهبر آفلاین');
  }, 15000, 'server roster gains the operator');
  const roster1 = await srvCall('/api/admin/roster', null, tok2);
  const synced = (roster1.body && roster1.body.roster || []).find(r => r.name === 'راهبر آفلاین');
  check('V212-11 after supervisor sync the operator IS on the server', syncedOk && roster1.status === 200 && !!synced, 'len=' + ((roster1.body || {}).roster || []).length);
  // v2.13: in the shared-server battery the login push can be
  // stale-rejected (the server is already newer from earlier drivers), so
  // the push branch does not clear the local-only set — and the unmark loop
  // uses the srvRoster snapshot fetched BEFORE the push. The entry is only
  // unmarked on a later sync, and none is scheduled after the login push.
  // Trigger one explicitly now that the server has the operator, then wait
  // for the set to clear.
  await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`);
  const clearedOk = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({ n: (admin.rosterLocalOnly || []).length }); })()`);
    return s.n === 0;
  }, 15000, 'local-only set clears');
  const badgeGone = await evj(`(function(){ return JSON.stringify({ localOnly: (admin.rosterLocalOnly || []).length, listHas: false }); })()`);
  await openRosterSettings();
  const badgeGone2 = await evj(`(function(){ var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; }); return JSON.stringify({ localOnly: (admin.rosterLocalOnly || []).length, badge: e ? admin.isRosterLocalOnly(e.id) : null, listTxt: (document.getElementById('adminRosterList') || {textContent:''}).textContent }); })()`);
  check('V212-12 after sync the «فقط محلی» badge is gone', clearedOk && badgeGone2.localOnly === 0 && badgeGone2.badge === false && badgeGone2.listTxt.indexOf('فقط محلی') < 0, JSON.stringify({ localOnly: badgeGone2.localOnly, badge: badgeGone2.badge }));
  await closeSettings();
  void badgeGone;

  // ---- The operator can now log in (temp password -> forced change) ----
  const att2 = await attemptLogin('0099887799', tempPw); /* v2.28-LOGIN-USERNAME */
  check('V212-13 operator login after sync: force-change dialog opens', att2.forceChange === true && att2.level === 'none', JSON.stringify(att2));
  if (att2.forceChange) {
    await ev(`(function(){ document.getElementById('adminNew').value = 'NewPass1234x'; document.getElementById('adminNew2').value = 'NewPass1234x'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  }
  const op = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
    return st.level === 'op';
  }, 20000, 'operator logged in after force change');
  check('V212-14 operator completes the forced password change and is op', op, 'see v212-console.log');

  // ---- Offline edit (username): warning + badge, then sync ----
  // v2.40-FIX-ROSTER-QUIESCE (V212-16): install a PASSIVE _fetch tap before
  // the login so the login sync's fetches can be watched. It only observes
  // (counts in-flight + last settle time for /api/admin/roster* and
  // /api/state); it never delays or reorders anything, so it cannot change
  // app timing the way the removed 900ms stall wrapper did. The original
  // is captured in a closure (never re-read off window at fire time).
  await ev(`(function(){
    if (window.__r3q) return 'already';
    var orig = store._fetch;
    var q = window.__r3q = { inflight: 0, seen: 0, lastSettle: 0, log: [], orig: orig };
    store._fetch = function(u, o, tt){
      var self = store;
      var watched = (typeof u === 'string') && (u.indexOf('/api/admin/roster') === 0 || u === '/api/state');
      var p;
      if (watched) { q.inflight++; q.seen++; q.log.push({u:u, t:Date.now(), ev:'start'}); }
      try { p = orig.call(self, u, o, tt); } catch (e) { if (watched) { q.inflight--; q.lastSettle = Date.now(); } throw e; }
      if (watched && p && typeof p.then === 'function') {
        p.then(function(){ q.inflight--; q.lastSettle = Date.now(); q.log.push({u:u, t:Date.now(), ev:'ok'}); }, function(){ q.inflight--; q.lastSettle = Date.now(); q.log.push({u:u, t:Date.now(), ev:'err'}); });
      } else if (watched) { q.inflight--; q.lastSettle = Date.now(); }
      return p;
    };
    return 'ok';
  })()`);
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V212-15 supervisor login again', sup3.level === 'sup', JSON.stringify(sup3));
  // v2.40-FIX-ROSTER-QUIESCE (V212-16): wait until the login sync's watched
  // fetches have settled (at least one seen, none in flight, 500ms quiet)
  // before flipping offline. Otherwise the sync can land after the edit,
  // push it (client version > server) and clear the local-only flag before
  // the V212-16 read — the app recovering correctly, the check flaking.
  const quiesced = await waitFor(async () => {
    const q = await evj(`(function(){ var q = window.__r3q; if (!q) return JSON.stringify({inflight:-1, seen:0, lastSettle:0}); return JSON.stringify({inflight:q.inflight, seen:q.seen, lastSettle:q.lastSettle}); })()`);
    return q.seen > 0 && q.inflight === 0 && (Date.now() - q.lastSettle) > 500;
  }, 20000, 'roster/state fetch quiescence after V212-15 login');
  check('V212-15b login sync quiesced before offline edit', quiesced === true, 'quiesced=' + quiesced);
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var inp = row ? row.querySelector('.roster-username') : null;
    if (!inp) return 'noinput';
    store.online = false;
    inp.value = 'raahbar-test';
    window.__r3editT = Date.now();
    row.querySelector('[data-roster-save]').click();
    return 'ok';
  })()`);
  await sleep(1200);
  const edited = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; });
    var t = document.getElementById('toast');
    var q = window.__r3q;
    var qDuring = q ? q.log.filter(function(x){ return x.t > (window.__r3editT || 0) && x.ev === 'start'; }).length : -1;
    return JSON.stringify({ user: e ? e.username : '', localOnly: e ? admin.isRosterLocalOnly(e.id) : false, qDuring: qDuring, toast: t ? t.textContent : '', listTxt: (document.getElementById('adminRosterList') || {textContent:''}).textContent });
  })()`);
  check('V212-16 offline username edit: warning toast + «فقط محلی» badge', edited.user === 'raahbar-test' && edited.localOnly === true && edited.toast.indexOf('روی سرور ثبت نشد') >= 0 && edited.listTxt.indexOf('فقط محلی') >= 0, JSON.stringify(edited).slice(0, 200));
  await ev(`(function(){ var q = window.__r3q; if (q && q.orig) { store._fetch = q.orig; } delete window.__r3q; delete window.__r3editT; return 'ok'; })()`); /* v2.40-FIX-ROSTER-QUIESCE: remove the passive fetch tap — later checks run untapped */
  await closeSettings();
  await ev(`(function(){ store.online = true; return 'ok'; })()`);
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  check('V212-17 supervisor re-login (syncs the edit)', sup4.level === 'sup', JSON.stringify(sup4));
  const tok4 = await ev(`(function(){ return admin.token || ''; })()`);
  const editSynced = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok4);
    const e = (r.body && r.body.roster || []).find(x => x.name === 'راهبر آفلاین');
    return e && e.username === 'raahbar-test';
  }, 15000, 'server roster gains the new username');
  const roster2 = await srvCall('/api/admin/roster', null, tok4);
  const editedSrv = (roster2.body && roster2.body.roster || []).find(r => r.name === 'راهبر آفلاین');
  check('V212-18 after sync the server has the new username', editSynced && roster2.status === 200 && editedSrv && editedSrv.username === 'raahbar-test', JSON.stringify(editedSrv || {}));

  // ---- Offline remove: warning, then sync removes it from the server ----
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    store.online = false;
    row.querySelector('[data-remove]').click();
    return 'ok';
  })()`);
  await sleep(1200);
  const removed = await evj(`(function(){
    var t = document.getElementById('toast');
    var e = admin.roster.find(function(r){ return r.name === 'راهبر آفلاین'; });
    return JSON.stringify({ gone: !e, toast: t ? t.textContent : '' });
  })()`);
  check('V212-19 offline remove: warning toast ("هنوز می‌تواند وارد شود")', removed.gone === true && removed.toast.indexOf('روی سرور ثبت نشد') >= 0 && removed.toast.indexOf('هنوز می‌تواند وارد شود') >= 0, JSON.stringify(removed).slice(0, 200));
  await closeSettings();
  await ev(`(function(){ store.online = true; return 'ok'; })()`);
  const sup5 = await loginAs('supervisor', '1234', 'sup');
  check('V212-20 supervisor re-login (syncs the removal)', sup5.level === 'sup', JSON.stringify(sup5));
  const tok5 = await ev(`(function(){ return admin.token || ''; })()`);
  const goneSynced = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok5);
    return !(r.body && r.body.roster || []).some(x => x.name === 'راهبر آفلاین');
  }, 15000, 'server roster loses the operator');
  const roster3 = await srvCall('/api/admin/roster', null, tok5);
  const goneSrv = (roster3.body && roster3.body.roster || []).find(r => r.name === 'راهبر آفلاین');
  check('V212-21 after sync the server no longer has the operator', goneSynced && roster3.status === 200 && !goneSrv, 'len=' + ((roster3.body || {}).roster || []).length);

  // ---- v2.43-ROSTER-FILTER: text filter over the roster dropdown (name or national ID) ----
  await openRosterSettings();
  const filt0 = await evj(`(function(){
    var f = document.getElementById('rosterPickFilter');
    var sel = document.getElementById('rosterPickSel');
    return JSON.stringify({ hasInput: !!f, opts: sel ? sel.options.length : -1, picked: window.__rosterPickId || '' });
  })()`);
  check('V212-22 roster filter input exists with all 14 options', filt0.hasInput === true && filt0.opts === 14, JSON.stringify(filt0));
  const rosterIds = await evj(`(function(){ return JSON.stringify({ ids: (admin.roster || []).map(function(r){ return r.id; }), picked: window.__rosterPickId || '' }); })()`);
  const targetId = (rosterIds.ids || []).find(function(id){ return id !== rosterIds.picked; }) || '';
  await ev(`(function(){ var f = document.getElementById('rosterPickFilter'); f.value = ${J(targetId)}; f.dispatchEvent(new Event('input', {bubbles: true})); return 'ok'; })()`);
  await sleep(600);
  const filt1 = await evj(`(function(){
    var sel = document.getElementById('rosterPickSel');
    var opts = sel ? Array.from(sel.options).map(function(o){ return o.value; }) : [];
    return JSON.stringify({ n: opts.length, hasTarget: opts.indexOf(${J(targetId)}) >= 0, hasPicked: opts.indexOf(window.__rosterPickId) >= 0, value: sel ? sel.value : '', picked: window.__rosterPickId || '' });
  })()`);
  check('V212-22b filter by national ID leaves only the match + the picked entry', filt1.n === 2 && filt1.hasTarget && filt1.hasPicked && filt1.value === filt1.picked, JSON.stringify(filt1));
  await ev(`(function(){ var f = document.getElementById('rosterPickFilter'); f.value = 'zzz-no-match'; f.dispatchEvent(new Event('input', {bubbles: true})); return 'ok'; })()`);
  await sleep(600);
  const filt2 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); var opts = sel ? Array.from(sel.options).map(function(o){ return o.value; }) : []; return JSON.stringify({ n: opts.length, onlyPicked: opts.length === 1 && opts[0] === window.__rosterPickId, value: sel ? sel.value : '' }); })()`);
  await ev(`(function(){ var f = document.getElementById('rosterPickFilter'); f.value = ''; f.dispatchEvent(new Event('input', {bubbles: true})); return 'ok'; })()`);
  await sleep(600);
  const filt3 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); return JSON.stringify({ n: sel ? sel.options.length : -1 }); })()`);
  check('V212-23 no-match filter keeps only the picked entry; clearing restores all 14', filt2.n === 1 && filt2.onlyPicked && filt3.n === 14, JSON.stringify({ noMatch: filt2, cleared: filt3 }));
  await closeSettings();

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
