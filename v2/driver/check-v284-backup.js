// check-v284-backup.js — v4.06 drivercheck (marker v2.84-BACKUP-KEEP):
// the backup slice of Settings: restore-points list (create/pin/
// preview/restore/delete), the auto-point schedule, retention policy
// (backupKeep/backupIntervalH), the manual encrypted backup (API + the
// «پشتیبان فوری» button), the prune honoring backupKeep, and the
// server-down behaviour of the backup controls.
// The real bug fixed here: backupEncryptedLocked pruned to a hardcoded
// 30 files, so the supervisor-set «نگه‌داشتن پشتیبان‌ها» (backupKeep)
// never took effect.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   SRV_DIR=<server dir> (run-one.sh passes it; backups live under it),
//   PROFILE fresh, HTML=file://.../built-v2.html.
// Writes v284-backup-results.json + v284-backup-console.log
// Usage: bash v2/driver/run-one.sh v284-backup check-v284-backup.js profile-v284-backup
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v284-backup');
const SRV = process.env.SRV || '';
const SRV_DIR = process.env.SRV_DIR || '';
const LOG = OUT + '/v284-backup-console.log';
const JSON_OUT = OUT + '/v284-backup-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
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
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

async function backupSectionState() {
  return evj(`(function(){
    var sec=document.querySelector('.set-sec[data-setsec="backup"]');
    var card=document.querySelector('.set-card[data-setsec="backup"]');
    var list=document.getElementById('restorePtsList');
    var sum=document.getElementById('rpSummary');
    return JSON.stringify({ secOn: sec ? sec.classList.contains('on') : null,
      cardVis: card ? (card.getBoundingClientRect().width>0 && getComputedStyle(card).display!=='none') : null,
      listHtml: list ? list.innerHTML.slice(0, 2000) : null,
      summary: sum ? sum.textContent : null });
  })()`);
}

function backupFiles() {
  try { return fs.readdirSync(path.join(SRV_DIR, 'backups')).filter(n => n.indexOf('kb-data-') === 0).sort(); }
  catch (e) { return []; }
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V284-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the bump + markers =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const storeGo = fs.readFileSync(path.join(__dirname, '..', 'work', 'store.go'), 'utf8');
  check('V284-0 built HTML shows v4.06 + backup markers (fix marker lives in store.go)', built.indexOf('APP_VERSION="4.06"') >= 0 && built.indexOf('v4.06 • شبکه‌ای') >= 0 && built.indexOf('v2BackupNow') >= 0 && built.indexOf('loadRestorePts') >= 0 && storeGo.indexOf('v2.84-BACKUP-KEEP') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="4.06"') >= 0));
  check('V284-0b clean build has no pilot names and shows 4.06', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="4.06"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V284-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V284-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V284-3 supervisor session token issued', !!tok, 'len=' + tok.length);

  // ================= settings backup section =================
  await openSettings('backup');
  const sec0 = await backupSectionState();
  check('V284-4 backup card visible to sup + section opens with empty restore-points list', sec0.cardVis === true && sec0.secOn === true && sec0.listHtml && sec0.listHtml.indexOf('هنوز نقطه بازیابی ساخته نشده است') >= 0 && sec0.summary && sec0.summary.indexOf('۰ نقطه') >= 0, JSON.stringify(sec0));

  // ================= create / pin / preview / restore / delete =================
  await ev(`(function(){ window.__promptQueue=['نقطه تست بکاپ','یادداشت تست']; document.getElementById('rpCreateBtn').click(); return 'ok'; })()`);
  const created = await waitFor(async () => {
    const s = await backupSectionState();
    return s.listHtml && s.listHtml.indexOf('نقطه تست بکاپ') >= 0;
  }, 10000, 'restore point appears in list');
  const sec1 = await backupSectionState();
  check('V284-5 create restore point via UI (prompt stub) → appears in list, summary ۱ نقطه', created && sec1.summary && sec1.summary.indexOf('۱ نقطه') >= 0, JSON.stringify(sec1));
  await ev(`(function(){ var b=[...document.querySelectorAll('#restorePtsList button')].find(x=>x.textContent.trim()==='پین'); if(b) b.click(); return 'ok'; })()`);
  const pinned = await waitFor(async () => {
    const s = await backupSectionState();
    return s.listHtml && s.listHtml.indexOf('پین') >= 0 && s.listHtml.indexOf('برداشتن پین') >= 0;
  }, 10000, 'pin label appears');
  check('V284-6 pin toggle: point shows «پین» + «برداشتن پین»', pinned, '');
  await ev(`(function(){ document.getElementById('rpSchedHour').value='3'; document.getElementById('rpSchedSaveBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const schedToast = await toastText();
  check('V284-7 save auto-point schedule (hour 3) → toast «زمان‌بندی نقطه بازیابی ثبت شد.»', schedToast.indexOf('زمان‌بندی نقطه بازیابی ثبت شد') >= 0, schedToast);
  const sched = await srvCall('/api/admin/restore-points/settings?token=' + encodeURIComponent(tok), null, null);
  check('V284-8 schedule persisted server-side (hour 3)', sched.status === 200 && sched.body.schedule && sched.body.schedule.hour === 3, JSON.stringify(sched.body));
  await ev(`(function(){ var b=[...document.querySelectorAll('#restorePtsList button')].find(x=>x.textContent.trim()==='پیش‌نمایش'); if(b) b.click(); return 'ok'; })()`);
  const pv = await waitFor(async () => {
    const d = await evj(`(function(){ var dlg=document.getElementById('rpPreviewDlg'); var b=document.getElementById('rpPreviewBody'); return JSON.stringify({open: dlg ? !!dlg.open : null, body: b ? b.textContent.slice(0,120) : ''}); })()`);
    return d.open === true && d.body.length > 0;
  }, 10000, 'preview dialog opens');
  check('V284-9 preview dialog opens with content', pv, '');
  await ev(`(function(){ document.getElementById('rpPreviewApplyBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const restoreToast = await toastText();
  check('V284-10 restore via preview apply → toast «تنظیمات بازیابی شد.»', restoreToast.indexOf('تنظیمات بازیابی شد') >= 0, restoreToast);
  await ev(`(function(){ var b=[...document.querySelectorAll('#restorePtsList button')].find(x=>x.textContent.trim()==='حذف'); if(b) b.click(); return 'ok'; })()`);
  const deleted = await waitFor(async () => {
    const s = await backupSectionState();
    return s.listHtml && s.listHtml.indexOf('هنوز نقطه بازیابی ساخته نشده است') >= 0;
  }, 10000, 'point deleted from list');
  check('V284-11 delete restore point → list empty again', deleted, '');

  // ================= retention policy =================
  const rt0 = await srvCall('/api/admin/retention?token=' + encodeURIComponent(tok), null, null);
  check('V284-12 retention GET returns defaults (backupKeep 30, interval 6h)', rt0.status === 200 && rt0.body.retention && rt0.body.retention.backupKeep === 30 && rt0.body.retention.backupIntervalH === 6, JSON.stringify(rt0.body));
  const rtSet = await srvCall('/api/admin/retention', { token: tok, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 7, backupIntervalH: 3 }, null);
  const rt1 = await srvCall('/api/admin/retention?token=' + encodeURIComponent(tok), null, null);
  check('V284-13 retention POST backupKeep=7 / interval=3h persists', rtSet.status === 200 && rtSet.body.ok === true && rt1.body.retention && rt1.body.retention.backupKeep === 7 && rt1.body.retention.backupIntervalH === 3, JSON.stringify(rt1.body));

  // ================= manual encrypted backup =================
  // The backup filename is minute-stamped, so a manual backup in the
  // same minute as the server-startup backup overwrites the same file:
  // the count may not grow — the fresh write shows up as a new mtime.
  const bkT0 = Date.now();
  const before = backupFiles();
  const bk = await srvCall('/api/admin/backup', { token: tok }, null);
  await sleep(500);
  const after = backupFiles();
  const newestMtime = after.reduce((m, n) => { try { return Math.max(m, fs.statSync(path.join(SRV_DIR, 'backups', n)).mtimeMs); } catch (e) { return m; } }, 0);
  check('V284-14 manual backup via API → ok + a backup file freshly written in the server backups dir', bk.status === 200 && bk.body.ok === true && after.length >= before.length && newestMtime >= bkT0 - 1000, 'before=' + before.length + ' after=' + after.length + ' newestMtime=' + new Date(newestMtime).toISOString());
  // The v2 admin panel (rendered by showView('settings')) holds the manual button.
  const hasBtn = await ev(`(function(){ var b=document.getElementById('v2BackupNow'); if(!b && typeof v2RenderAdminPanels==='function') v2RenderAdminPanels(); b=document.getElementById('v2BackupNow'); return b ? 'yes' : 'no'; })()`);
  await ev(`(function(){ var b=document.getElementById('v2BackupNow'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
  const bkToast = await toastText();
  check('V284-15 manual backup via UI button «پشتیبان فوری» → toast «پشتیبان رمزنگاری‌شده گرفته شد.»', hasBtn === 'yes' && bkToast.indexOf('پشتیبان رمزنگاری‌شده گرفته شد') >= 0, 'btn=' + hasBtn + ' toast=' + bkToast);

  // ================= prune honors backupKeep (live) =================
  const rtKeep2 = await srvCall('/api/admin/retention', { token: tok, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 2, backupIntervalH: 3 }, null);
  for (const n of ['kb-data-2020-01-01-0000.db.enc', 'kb-data-2020-01-02-0000.db.enc', 'kb-data-2020-01-03-0000.db.enc']) {
    try { fs.writeFileSync(path.join(SRV_DIR, 'backups', n), 'fake-old-backup'); } catch (e) { note('seed fake backup failed: ' + n + ' ' + e.message); }
  }
  const bk2 = await srvCall('/api/admin/backup', { token: tok }, null);
  await sleep(500);
  const pruned = backupFiles();
  const oldestGone = pruned.every(n => n > 'kb-data-2020-01-02-0000.db.enc');
  check('V284-16 prune honors backupKeep=2 live: 2 oldest fakes gone, only 2 files remain', rtKeep2.status === 200 && bk2.status === 200 && bk2.body.ok === true && pruned.length === 2 && oldestGone, 'files=' + JSON.stringify(pruned));
  await srvCall('/api/admin/retention', { token: tok, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 30, backupIntervalH: 6 }, null);

  // ================= auth + validation =================
  const noTok = await srvCall('/api/admin/backup', {}, null);
  check('V284-17 manual backup without token → 401', noTok.status === 401, 'status=' + noTok.status);
  const badKeep = await srvCall('/api/admin/retention', { token: tok, archiveAfterDays: 180, purgeTrashAfterDays: 30, backupKeep: 0, backupIntervalH: 6 }, null);
  check('V284-18 retention POST backupKeep=0 → 400 (out of range)', badKeep.status === 400, 'status=' + badKeep.status);

  // ================= server down (last: the client must degrade gracefully) =================
  await ev(`(function(){ store.setServerUrl('http://127.0.0.1:11999'); return 'ok'; })()`);
  await ev(`(function(){ var b=document.getElementById('v2BackupNow'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  const downToast = await toastText();
  await ev(`(function(){ loadRestorePts(); return 'ok'; })()`);
  await sleep(1500);
  const secDown = await backupSectionState();
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); loadRestorePts(); return 'ok'; })()`);
  await sleep(1200);
  const secBack = await backupSectionState();
  check('V284-19 server down: manual backup toasts «سرور در دسترس نیست.» + restore-points list shows the load failure, and it recovers when the server is back', downToast.indexOf('سرور در دسترس نیست') >= 0 && secDown.listHtml && secDown.listHtml.indexOf('بارگیری نقاط بازیابی ناموفق بود') >= 0 && secBack.listHtml && secBack.listHtml.indexOf('هنوز نقطه بازیابی ساخته نشده است') >= 0, 'toast=' + downToast + ' down=' + (secDown.listHtml || '').slice(0, 80));
}

app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
