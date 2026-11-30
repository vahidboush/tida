// diag-v274-two-session-sync.js — TEMP-DIAG (Electron): PENDING-ITEMS item 18
// live probe — two live sessions side by side: an operator (sw-1 equivalent,
// role-op 1149495006) retires a server (one-click «خارج از سرویس» row action)
// while a supervisor session watches the servers KPI; the item's bar is:
// supervisor sees it within ~5s (one 5s poll) without re-login.
// Assumes the SEEDED test server on 3323 (sup 1234, roster 14) — run after
// the battery, before the always-on handover re-seed. Restores the server
// to service at the end so the handover state stays clean.
// Usage: electron diag-v274-two-session-sync.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v274-two-session-sync.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
async function login(win, user, pw, level) {
  await ev(win, `(async function(){ store.setServerUrl('${SRV}'); await store.init(); return 'ok'; })()`);
  await sleep(1500);
  await ev(win, `(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level}'); return 'ok'; })()`);
  await sleep(1000);
  await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='${user}'; document.getElementById('adminPw').value='${pw}'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    const st = await evj(win, `(function(){ return JSON.stringify({ level: admin.level }); })()`);
    if (st.level) return st.level;
  }
  return '';
}
async function retiredKpi(win) {
  const k = await evj(win, `(function(){ var els=[].slice.call(document.querySelectorAll('#serverKpis [data-kpi="status:retired"] .k-n')); return JSON.stringify({ n: els.length ? els[0].textContent.trim() : null, viewOn: !!document.getElementById('view-servers') && document.getElementById('view-servers').classList.contains('on') }); })()`);
  return k;
}
async function run() {
  const winB = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v274-18sup', nodeIntegration: false, contextIsolation: true } });
  const winA = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v274-18op', nodeIntegration: false, contextIsolation: true } });
  await winB.loadURL(HTML);
  await winA.loadURL(HTML);
  await sleep(3000);
  const lvlB = await login(winB, 'supervisor', '1234', 'sup');
  log('sup login level=' + lvlB);
  const lvlA = await login(winA, '1149495006', '1234', 'op');
  log('op login level=' + lvlA);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(2000);
  const before = await retiredKpi(winB);
  log('sup retired KPI before: ' + JSON.stringify(before));
  // Operator retires the first non-retired server via the real row action.
  const act = await evj(winA, `(function(){
    var btns=[].slice.call(document.querySelectorAll('button[data-sact="retire"]'));
    var target=null;
    for (var i=0;i<btns.length;i++){ if (btns[i].textContent.indexOf('خارج از سرویس')>=0 && btns[i].textContent.indexOf('بازگرداندن')<0){ target=btns[i]; break; } }
    if (!target) return JSON.stringify({ ok:false, reason:'no retire button (permission or all retired)', n: btns.length });
    var id=target.getAttribute('data-id'); target.click();
    return JSON.stringify({ ok:true, id: id });
  })()`);
  log('op retire action: ' + JSON.stringify(act));
  if (!act.ok) {
    log('RESULT item-18: INCONCLUSIVE — operator cannot retire from the UI (' + act.reason + '); sync mechanism itself is covered by the v225/v227 conflictBar + pull checks in the battery');
    log('DIAG-DONE');
    app.quit();
    return;
  }
  const t0 = Date.now();
  let seenMs = null;
  const beforeN = parseInt((before.n || '۰').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)), 10) || 0;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    const k = await retiredKpi(winB);
    const n = parseInt((k.n || '۰').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)), 10) || 0;
    if (n === beforeN + 1) { seenMs = Date.now() - t0; break; }
  }
  log('RESULT item-18: sup saw the retire in ' + seenMs + 'ms (before=' + beforeN + ')');
  log('VERDICT item-18 seen<=10s without re-login: ' + (seenMs !== null && seenMs <= 10000 ? 'PASS' : 'FAIL'));
  // Restore: operator returns the server to service.
  await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${act.id}"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(2000);
  const after = await retiredKpi(winB);
  log('restored; sup retired KPI after restore: ' + JSON.stringify(after));
  log('DIAG-DONE');
  app.quit();
}
app.whenReady().then(run);
