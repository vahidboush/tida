// Organizational scenario battery for v2: one simulated workday with all
// roles (manager, supervisor, operator, software/hardware specialist).
// Runs against a live v2 server (env SRV) + local slapd.
// Each scenario is PASS/FAIL on its own, with evidence in org-results.json.
// Usage (from ~/workspace/kb-app/v2/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=... SRV_DIR=... SRV_BIN=... ./node_modules/.bin/electron check-org.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-org');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const SRV_DIR = process.env.SRV_DIR || '';
const SRV_BIN = process.env.SRV_BIN || require('path').join(__dirname, '..', 'staging', 'bin', 'kb-v2-linux');
const LOG = OUT + '/org-console.log';
const JSON_OUT = OUT + '/org-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const results = { scenarios: {}, notes: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await fn(); if (r) return r; } catch (e) {}
    await sleep(300);
  }
  return null;
}
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
const scen = (id, title, ok, evidence) => {
  results.scenarios[id] = { title, ok: !!ok, evidence: evidence === undefined ? '' : String(evidence) };
  log((ok ? 'SCEN-PASS ' : 'SCEN-FAIL ') + id + ' ' + title + ' :: ' + (evidence || ''));
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };

async function loginAs(user, pw, level) {
  // v2.25-ORG-LOGIN: v224-style — requireAdmin syncs with the server first,
  // so a fixed 500ms sleep races the dialog and the fill lands on nothing
  // (the battery-1 org abort: 'supervisor login failed'). Wait for the dialog
  // and for the level instead of fixed sleeps. Confirm stubbed (v2.25 trap:
  // a native confirm() freezes the renderer mid-driver).
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  const dlgOk = await waitFor(async () => {
    return await ev(`(function(){ var d=document.getElementById('adminDlg'); return !!document.getElementById('adminUser') && !!d && d.open; })()`);
  }, 8000, 'login dialog opens');
  if (!dlgOk) return { level: 'nodlg', ran: false };
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const res = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return s.level !== 'none' ? s : null;
  }, 15000, 'login completes');
  return res || await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
}
/* v2.13-ORG-RETRY: retry on 429 (the auth rate limiter, CC6.8 — 10 verify
   calls per minute per IP). The v212 driver fires 8-10 verify calls in one
   minute, so the org driver right after it hits the limiter and S1 flakes
   (7/7 when run alone). A 429 means the request was refused, never
   executed, so retrying is safe. Delays 15/20/25s cover the 1-minute
   window; the server and the limiter are untouched (deliberate, security). */
async function srvCall(path, body, attempt) {
  attempt = attempt || 0;
  const res = await new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' } }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
  if (res.status === 429 && attempt < 3) {
    await sleep([15000, 20000, 25000][attempt]);
    return srvCall(path, body, attempt + 1);
  }
  return res;
}

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    window.__printed = 0;
    window.print = function(){ window.__printed++; };
    return 'ok'; })()`);
  await sleep(600);

  // Connect to the server + log in as supervisor.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  if (mode.mode !== 'network' || !mode.online) { note('cannot connect to server; scenarios aborted'); Object.keys({}); return; }
  const sup = await loginAs('supervisor', '1234', 'sup');
  if (sup.level !== 'sup') { note('supervisor login failed; scenarios aborted'); return; }
  const tok = await ev(`(function(){ return admin.token || ''; })()`);

  // ============ S1: new employee onboarding ============
  try {
    // (a) create the user in AD (with ablagh reference)
    const created = await srvCall('/api/ad/user/create', { token: tok, cn: 'کارمند تازه سازمانی', givenName: 'کارمند', sn: 'تازه سازمانی', samAccountName: 'new.employee', ou: 'OU=People,DC=shahrdari,DC=local', office: 'فناوری اطلاعات و ارتباطات', mail: 'new.employee@shahrdari.local', ablaghRef: 'ابلاغ تست سازمانی ۱۴۰۵/۱۰۰۱' });
    const tempPw = created.body.tempPassword || '';
    // SEC-AUDIT-C4: SSO issues a token only for roster members — the
    // onboarding flow adds the new operator to the roster first (as the
    // supervisor does when a new operator joins), then SSO works.
    let rosterOk = false;
    if (created.body.ok) {
      const rSalt = crypto.randomBytes(16).toString('hex');
      const rPw = 'NewEmployee123';
      const rHash = crypto.createHash('sha256').update(rSalt + '\n' + rPw).digest('hex');
      const rAdd = await srvCall('/api/admin/roster/add', { token: tok,
        entry: { id: 'op-new-employee', name: 'کارمند تازه سازمانی', username: 'new.employee', roleId: 'role-op', salt: rSalt, hash: rHash },
        password: rPw, pwLen: rPw.length });
      rosterOk = rAdd.body.ok === true;
    }
    // (b) the new AD user can log in with the one-time password (SSO)
    const sso1 = created.body.ok ? await srvCall('/api/admin/verify-ad', { username: 'new.employee', password: tempPw }) : { body: {} };
    // (c) KB user via the form: post template ticks the default accesses
    await ev(`(function(){ showView('users'); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
    await sleep(500);
    const form = await evj(`(function(){
      document.getElementById('uFirstName').value = 'کارمند';
      document.getElementById('uLastName').value = 'تازه سازمانی';
      document.getElementById('uNid').value = '0491234567'; /* new users require a national ID */
      var uSel = document.getElementById('uUnit');
      uSel.value = uSel.options[1] ? uSel.options[1].value : '';
      var pSel = document.getElementById('uPost');
      pSel.value = 'post-1'; /* options[0] is the empty placeholder */
      pSel.dispatchEvent(new Event('change', { bubbles: true }));
      var checked = document.querySelectorAll('#userAccesses input[type=checkbox]:checked').length;
      document.getElementById('userSaveBtn').click();
      return JSON.stringify({post: pSel.value, checked: checked});
    })()`);
    await sleep(800);
    const kbUser = await evj(`(function(){
      var u = users.find(function(x){ return x.firstName === 'کارمند' && x.lastName === 'تازه سازمانی'; });
      return JSON.stringify({found: !!u, accesses: u ? (u.accesses || []).filter(function(a){ return a.checked; }).length : 0, post: u ? u.post : ''});
    })()`);
    // (d) Office/OU change in AD + (e) password reset; new temp pw works, old one does not
    const upd = created.body.ok ? await srvCall('/api/ad/user/update', { token: tok, dn: created.body.dn, office: 'فناوری اطلاعات و ارتباطات', ou: 'OU=Region1,DC=shahrdari,DC=local', ablaghRef: 'ابلاغ تست سازمانی ۱۴۰۵/۱۰۰۲' }) : { body: {} };
    /* (e) password reset — after the OU move the old DN is stale: re-search
       AD for the current DN (fallback: rewrite the OU in the old DN). */
    let dnNow = created.body.dn;
    if (upd.body.ok) {
      const f = await srvCall('/api/ad/users/search', { token: tok, query: 'new.employee' });
      const hit = ((f.body.users || []).find(u => u.sam === 'new.employee') || (f.body.users || [])[0]);
      if (hit && hit.dn) dnNow = hit.dn;
      else if (dnNow) dnNow = dnNow.replace(/OU=People/i, 'OU=Region1');
    }
    const rst = created.body.ok ? await srvCall('/api/ad/user/reset-password', { token: tok, dn: dnNow }) : { body: {} };
    const sso2 = rst.body.ok ? await srvCall('/api/admin/verify-ad', { username: 'new.employee', password: rst.body.tempPassword }) : { body: {} };
    const ssoOld = rst.body.ok ? await srvCall('/api/admin/verify-ad', { username: 'new.employee', password: tempPw }) : { body: {} };
    const ok = created.body.ok && rosterOk && tempPw.length === 12 && sso1.body.ok === true && kbUser.found && kbUser.accesses > 0 && kbUser.accesses === form.checked && upd.body.ok === true && rst.body.ok === true && sso2.body.ok === true && ssoOld.body.ok === false;
    scen('S1', 'ورود کارمند تازه: ساخت در AD + ورود SSO + قالب پست + تغییر Office/OU + ریست رمز', ok,
      JSON.stringify({ adCreate: created.body.ok, roster: rosterOk, sso1: sso1.body.ok, kbUser: kbUser, templateChecked: form.checked, adUpdate: upd.body.ok, reset: rst.body.ok, ssoNew: sso2.body.ok, ssoOldRejected: ssoOld.body.ok === false }));
  } catch (e) { scen('S1', 'ورود کارمند تازه', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S2: ticket lifecycle ============
  try {
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(400);
    const before = await evj(`(function(){ return JSON.stringify({n: tickets.length}); })()`);
    await ev(`(function(){
      resetTicketForm();
      document.getElementById('tCategory').value = 'tc-software'; /* tc-hardware (default) requires a linked asset */
      document.getElementById('tTitle').value = 'تست سازمانی: پرینتر طبقه دوم چاپ نمی‌کند';
      document.getElementById('tDesc').value = 'از صبح چاپ نمی‌کند؛ چراغ خطا روشن است.';
      var rq = document.getElementById('tRequester');
      rq.value = rq.options[1] ? rq.options[1].value : rq.value;
      document.getElementById('ticketSaveBtn').click();
      return 'ok';
    })()`);
    await sleep(800);
    const created = await evj(`(function(){
      var t = tickets.find(function(x){ return x.title.indexOf('تست سازمانی') === 0; });
      return JSON.stringify({found: !!t, id: t ? t.id : '', assignee: t ? t.assigneeId : '', status: t ? t.status : ''});
    })()`);
    // conversation + resolve with a solution
    let msgOk = false, resOk = false, closeOk = false;
    if (created.found) {
      await ev(`(function(){ openTicketDetail(${J(created.id)}); return 'ok'; })()`);
      await sleep(500);
      await ev(`(function(){
        document.getElementById('tMsgText').value = 'در حال بررسی؛ کابل شبکه پرینتر را چک می‌کنم.';
        document.getElementById('tMsgSendBtn').click();
        return 'ok';
      })()`);
      await sleep(600);
      msgOk = await ev(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(created.id)}; }); return (t.messages || []).length > 0; })()`);
      await ev(`(function(){
        document.getElementById('tDetailSolution').value = 'کابل شبکه تعویض شد؛ چاپ تست موفق بود.';
        var b = document.getElementById('tDetailResolve'); if (b) b.click();
        return 'ok';
      })()`);
      await sleep(600);
      resOk = await ev(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(created.id)}; }); return t.status === 'resolved' && !!t.solution; })()`);
      // auto-close: resolved 10 days ago -> sweep closes it (autoCloseDays=4)
      await ev(`(function(){
        var t = tickets.find(function(x){ return x.id === ${J(created.id)}; });
        t.resolvedAt = new Date(Date.now() - 10 * 86400000).toISOString();
        var r = ticketSweeps();
        return JSON.stringify(r);
      })()`);
      await sleep(400);
      closeOk = await ev(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(created.id)}; }); return t.status === 'closed'; })()`);
      await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
    }
    const ok = created.found && !!created.assignee && msgOk && resOk && closeOk;
    scen('S2', 'تیکت کارمند: ثبت + تخصیص چرخشی + گفت‌وگو + حل با راه‌حل + بستن خودکار', ok,
      JSON.stringify({ created: created, msg: msgOk, resolved: resOk, autoClosed: closeOk, before: before.n }));
  } catch (e) { scen('S2', 'تیکت کارمند', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S3: a server goes down ============
  try {
    const down = await evj(`(function(){
      var s = servers.find(function(x){ return x.host; }) || servers[0];
      var beforeTickets = tickets.length;
      applyCheckResult(s, { ok: false, error: 'تست قطع (شبیه‌سازی)' });
      var t = tickets.find(function(x){ return x.serverId === s.id && ['new','open','pending'].indexOf(x.status) >= 0; });
      /* pushNotif unshifts: the new notif is at index 0, not at slice(before) */
      var n = notifs.filter(function(x){ return x.kind === 'server' && x.ref === s.id && (x.text || '').indexOf('قطع شد') >= 0; });
      return JSON.stringify({server: s.name, status: s.status, autoTicket: !!t, ticketCode: t ? t.code : '', notif: n.length > 0, ticketsDelta: tickets.length - beforeTickets});
    })()`);
    const ok = down.status === 'down' && down.autoTicket && down.notif;
    scen('S3', 'قطع سرور: اعلان + تیکت خودکار', ok, JSON.stringify(down));
  } catch (e) { scen('S3', 'قطع سرور', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S4: post/unit change -> manager review ============
  try {
    const rev = await evj(`(function(){
      var u = users.find(function(x){ return userDeliveredItems(x.id).length > 0; }) || users[0];
      var r = createAccessReview(u, u.post || '', (posts[1] || {}).id || u.post, u.unit || '', 'واحد تازه تستی');
      var n = notifs.filter(function(x){ return x.kind === 'review' && (x.ref === (r && r.id)); }).length;
      return JSON.stringify({review: !!r, id: r ? r.id : '', assets: r ? r.assets.length : 0, notif: n > 0, pending: accessReviews.filter(function(x){ return x.status === 'pending'; }).length});
    })()`);
    // wait for the create-save to reach the server first: applying while the
    // create is still in flight 409s and the server's 'pending' record wins.
    if (rev.review) {
      for (let i = 0; i < 10; i++) {
        await sleep(500);
        const onSrv = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok));
        const found = (onSrv.body.records || []).some(function (r) { return r.collection === 'accessReviews' && r.id === rev.id; });
        if (found) break;
      }
    }
    // manager (supervisor) decides: keep the first asset, then approve & apply
    let decided = false;
    if (rev.review) {
      await ev(`(function(){ showView('home'); return 'ok'; })()`);
      await sleep(600);
      decided = await evj(`(function(){
        var r = accessReviews.find(function(x){ return x.id === ${J(rev.id)}; });
        if (!r) return JSON.stringify({ok: false, why: 'no-review'});
        var card = document.getElementById('rev-home-' + r.id);
        if (!card) return JSON.stringify({ok: false, why: 'no-card-by-id', anyCard: !!document.querySelector('.rev-card'), pending: accessReviews.filter(function(x){ return x.status === 'pending'; }).length});
        var sels = card.querySelectorAll('.rev-asset-dec');
        sels.forEach(function(sel){ sel.value = 'keep'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
        var applyBtn = card.querySelector('[data-rev-apply]');
        if (!applyBtn) return JSON.stringify({ok: false, why: 'no-apply-btn', isSup: admin.levelRank(admin.level) >= 2});
        applyBtn.click();
        return JSON.stringify({ok: true});
      })()`);
      var decWhy = decided.why || '';
      decided = decided.ok === true;
      await sleep(800);
      const after = await evj(`(function(){
        var r = accessReviews.find(function(x){ return x.id === ${J(rev.id)}; });
        return JSON.stringify({status: r ? r.status : '', decidedBy: r ? r.decidedBy : ''});
      })()`);
      decided = decided && after.status === 'decided';
      scen('S4', 'تغییر پست/واحد: هشدار مدیر با فهرست دارایی‌ها + تأیید و اعمال', decided, JSON.stringify({ created: rev, decided: decided, why: decWhy, after: after }));
    } else {
      scen('S4', 'تغییر پست/واحد', false, JSON.stringify(rev));
    }
  } catch (e) { scen('S4', 'تغییر پست/واحد', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S5: delivery + printed receipt + receipt confirmation ============
  try {
    const del = await evj(`(function(){
      var d = deliveries.find(function(x){ return (x.items || []).length > 0; }) || deliveries[0];
      openDelivDetail(d.id);
      window.__printed0 = window.__printed;
      var pb = document.getElementById('ddPrintBtn'); if (pb) pb.click();
      return JSON.stringify({id: d.id, hasPrintBtn: !!pb, hasReceiptBtn: !!document.getElementById('ddReceiptBtn'), hasConfirmBtn: !!document.getElementById('ddConfirmBtn')});
    })()`);
    await sleep(500); /* printDelivery calls window.print() in a 60ms setTimeout */
    const printed = await evj(`(function(){ return JSON.stringify({printed: window.__printed - (window.__printed0 || 0)}); })()`);
    await ev(`(function(){ var rb = document.getElementById('ddReceiptBtn'); if (rb) rb.click(); return 'ok'; })()`);
    await sleep(300);
    del.printed = printed.printed;
    let confirmed = false;
    let confDiag = { hasBtn: del.hasConfirmBtn, before: '' };
    if (del.hasConfirmBtn) {
      confDiag.before = await ev(`(function(){
        var d = deliveries.find(function(x){ return x.id === ${J(del.id)}; });
        return d ? (d.receivedAt || '') : 'MISSING';
      })()`);
      await ev(`(function(){ var b = document.getElementById('ddConfirmBtn'); if (b) b.click(); return 'ok'; })()`);
      await sleep(600);
      confirmed = await ev(`(function(){
        var d = deliveries.find(function(x){ return x.id === ${J(del.id)}; });
        return !!(d && (d.receivedAt || (d.items || []).some(function(it){ return it.receivedAt; })));
      })()`);
    }
    const ok = del.printed >= 1 && confirmed;
    scen('S5', 'تحویل تجهیز: رسید چاپی + تأیید دریافت توسط راهبر', ok, JSON.stringify({ printed: del.printed, confirmed: confirmed, diag: confDiag }));
  } catch (e) { scen('S5', 'تحویل تجهیز', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S6: daily backup + restore from backup ============
  try {
    await ev(`(function(){ showView('settings'); refreshAdminSettings(); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var b = document.getElementById('v2BackupNow'); if (b) b.click(); return 'ok'; })()`);
    await sleep(1500);
    let encFiles = [];
    try { encFiles = fs.readdirSync(SRV_DIR + '/backups').filter(function (f) { return /\.db\.enc$/.test(f); }); } catch (e) {}
    // restore: copy the server dir, wipe the live DB, boot a second server -> it must restore from the backup
    const restoreDir = OUT + '/restore-test';
    try { fs.rmSync(restoreDir, { recursive: true, force: true }); } catch (e) {}
    fs.mkdirSync(restoreDir, { recursive: true });
    fs.cpSync(SRV_DIR, restoreDir, { recursive: true });
    try { fs.unlinkSync(restoreDir + '/kb-data.db'); } catch (e) {}
    try { fs.unlinkSync(restoreDir + '/kb-data.db-shm'); } catch (e) {}
    try { fs.unlinkSync(restoreDir + '/kb-data.db-wal'); } catch (e) {}
    /* the server reads data next to its EXE (not the cwd): the restore dir
       must hold its own copy of the binary, like a real second machine */
    fs.copyFileSync(SRV_BIN, restoreDir + '/kb-server');
    try { fs.chmodSync(restoreDir + '/kb-server', 0o755); } catch (e) {}
    const t0 = Date.now();
    const child = spawn(restoreDir + '/kb-server', ['-port', '3324'], { cwd: restoreDir, stdio: 'ignore' });
    let restored = null;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const h = await new Promise((resolve) => {
        const req = http.get('http://127.0.0.1:3324/api/health', (res) => {
          const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */ res.on('data', c => chunks.push(c)); res.on('end', () => { const b = Buffer.concat(chunks).toString('utf8'); try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } });
        });
        req.on('error', () => resolve(null));
      });
      if (h && h.ok) { restored = h; break; }
    }
    const rtoMs = Date.now() - t0;
    try { child.kill(); } catch (e) {}
    const ok = encFiles.length > 0 && !!restored && restored.records >= 100;
    scen('S6', 'پشتیبان روزانه + بازیابی از بکاپ رمزنگاری‌شده', ok,
      JSON.stringify({ encBackups: encFiles.length, restoredRecords: restored ? restored.records : 0, rtoMs: rtoMs }));
  } catch (e) { scen('S6', 'پشتیبان + بازیابی', false, 'exception: ' + (e && e.stack || e)); }

  // ============ S7: 60 concurrent users, real scenarios ============
  try {
    const N = 60;
    const jobs = [];
    for (let i = 0; i < N; i++) {
      jobs.push((async function (k) {
        const st = await srvCall('/api/state?token=' + encodeURIComponent(tok));
        const rec = { collection: 'users', id: 'U-CONC-' + String(k).padStart(3, '0'), baseVersion: 0,
          data: { id: 'U-CONC-' + String(k).padStart(3, '0'), firstName: 'همزمان', lastName: 'کاربر ' + k, unit: 'فناوری اطلاعات و ارتباطات', internalPhone: String(3000 + k), nationalId: String(2000000000 + k), post: 'کارشناس فناوری اطلاعات', status: 'در حال کار' } };
        const put = await srvCall('/api/records', { token: tok, records: [rec] });
        const srch = await srvCall('/api/search?q=' + encodeURIComponent('همزمان') + '&token=' + encodeURIComponent(tok));
        return { st: st.status, put: put.status, applied: (put.body.applied || []).length, conflicts: (put.body.conflicts || []).length, srch: srch.status };
      })(i));
    }
    const res = await Promise.all(jobs);
    const okCalls = res.filter(function (r) { return r.st === 200 && r.put === 200 && r.applied === 1 && r.conflicts === 0 && r.srch === 200; }).length;
    const pull = await srvCall('/api/records?since=0&token=' + encodeURIComponent(tok));
    const present = (pull.body.records || []).filter(function (r) { return r.collection === 'users' && r.id.indexOf('U-CONC-') === 0; }).length;
    const ok = okCalls === N && present === N;
    scen('S7', '۶۰ کاربر هم‌زمان با سناریوهای واقعی (خواندن + ثبت رکورد + جست‌وجو) بدون از دست رفتن دیتا', ok,
      JSON.stringify({ okCalls: okCalls + '/' + N, present: present + '/' + N }));
  } catch (e) { scen('S7', '۶۰ کاربر هم‌زمان', false, 'exception: ' + (e && e.stack || e)); }

  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  const nPass = Object.values(results.scenarios).filter(function (s) { return s.ok; }).length;
  log('ORG-DONE ' + nPass + '/' + Object.keys(results.scenarios).length + ' scenarios passed');
  await app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 && !/Security Warning|Content[- ]Security/.test(msg)) { fs.appendFileSync(LOG, 'CONSOLE-ERROR ' + msg + '\n'); log('CONSOLE-ERROR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 300000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
  clearTimeout(watchdog);
  await app.quit();
});
