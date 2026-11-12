// Dashboard rearrangement verification (v2.1) + "last activity" feed probe.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=http://127.0.0.1:3323 ./electron dash-verify.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-dash-verify');
const SHOTS = OUT + '/dash-verify';
const LOG = OUT + '/dash-verify-console.log';
const JSON_OUT = OUT + '/dash-verify-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { checks: [], consoleErrors: 0, passes: 0, failures: 0 };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  results.checks.push({ name, ok, extra: extra === undefined ? '' : String(extra) });
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  // login as supervisor
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1200);
  const lv = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
  check('supervisor login', lv.level === 'sup', JSON.stringify(lv));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);

  // --- activity feed probe: fresh state ---
  const fresh = await evj(`(function(){
    var box = document.getElementById('activityBox');
    return JSON.stringify({ changeLogLen: (typeof changeLog !== 'undefined' ? changeLog.length : -1), boxText: (box ? box.textContent.trim() : 'NO-BOX').slice(0, 120), hasTable: !!(box && box.querySelector('table')) });
  })()`);
  log('ACTIVITY-FRESH ' + JSON.stringify(fresh));
  check('activity: fresh state shows empty-state text (seed history is empty)', fresh.changeLogLen === 0 && fresh.boxText.indexOf('هنوز فعالیتی') >= 0, JSON.stringify(fresh));

  // --- do a logged action, save, re-render ---
  const afterLog = await evj(`(function(){
    logChange('edit', 'ticket', 'تیکت پروب فعالیت', 'پروب دستی — ویرایش آزمایشی', {});
    store.save();
    renderHome();
    var box = document.getElementById('activityBox');
    return JSON.stringify({ changeLogLen: changeLog.length, boxText: (box ? box.textContent.trim() : 'NO-BOX').slice(0, 200), hasTable: !!(box && box.querySelector('table')) });
  })()`);
  log('ACTIVITY-AFTER-LOG ' + JSON.stringify(afterLog));
  check('activity: after logChange+save the feed shows the row', afterLog.changeLogLen >= 1 && afterLog.boxText.indexOf('پروب فعالیت') >= 0, JSON.stringify(afterLog));
  await sleep(1500); // let the POST /api/state flush

  // --- reload: persistence ---
  await win.webContents.reload();
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);
  const persist = await evj(`(function(){
    var box = document.getElementById('activityBox');
    return JSON.stringify({ changeLogLen: changeLog.length, boxText: (box ? box.textContent.trim() : 'NO-BOX').slice(0, 200) });
  })()`);
  log('ACTIVITY-PERSIST ' + JSON.stringify(persist));
  check('activity: probe row survives reload (server round-trip)', persist.changeLogLen >= 1 && persist.boxText.indexOf('پروب فعالیت') >= 0, JSON.stringify(persist));

  // --- dashboard layout ---
  const dash = await evj(`(function(){
    var cards = Array.from(document.querySelectorAll('#liveBox .live-card')).map(c => c.textContent.replace(/\\s+/g,' ').trim());
    var stats = Array.from(document.querySelectorAll('#statRow .snipe-stat')).map(c => c.textContent.replace(/\\s+/g,' ').trim());
    var donut = document.getElementById('donutBox');
    var assetsBox = donut ? donut.closest('.box.box-primary') : null;
    var assetsHasStatRow = !!(assetsBox && assetsBox.querySelector('#statRow'));
    var liveGridCols = getComputedStyle(document.querySelector('#liveBox .live-grid')).gridTemplateColumns.split(' ').length;
    var attn = document.querySelector('#liveBox .live-attn');
    var attnStyle = attn ? getComputedStyle(attn) : null;
    var expectedSysProb = servers.filter(s => s.kind === 'system' && s.status !== 'up').length;
    var expectedDown = servers.filter(s => s.status === 'down').length;
    var expectedUnassigned = tickets.filter(t => t.status === 'new' && !t.assigneeId).length;
    var expectedOpen = tickets.filter(t => ['new','open','pending'].indexOf(t.status) >= 0).length;
    return JSON.stringify({ cards: cards, stats: stats, topBox: !!document.getElementById('topBox'), donutInAssetsBox: assetsHasStatRow, liveGridCols: liveGridCols, attnFontSize: attnStyle ? attnStyle.fontSize : '', attnFontWeight: attnStyle ? attnStyle.fontWeight : '', expected: { sysProb: expectedSysProb, down: expectedDown, unassigned: expectedUnassigned, open: expectedOpen } });
  })()`);
  log('DASH ' + JSON.stringify(dash));
  check('dash: 4 operational live cards', dash.cards.length === 4, JSON.stringify(dash.cards));
  check('dash: card labels are the 4 operational ones', dash.cards.join('|').indexOf('تیکت‌های باز') >= 0 && dash.cards.join('|').indexOf('سرورهای قطع') >= 0 && dash.cards.join('|').indexOf('سامانه‌های مشکل‌دار') >= 0 && dash.cards.join('|').indexOf('تیکت‌های بدون مسئول') >= 0, JSON.stringify(dash.cards));
  check('dash: no users/deliveries/solutions/people cards in live grid', dash.cards.join('|').indexOf('کاربران') < 0 && dash.cards.join('|').indexOf('تحویل‌ها') < 0 && dash.cards.join('|').indexOf('راه‌حل') < 0 && dash.cards.join('|').indexOf('افراد دارای تجهیز') < 0, JSON.stringify(dash.cards));
  check('dash: live grid is 4 columns', dash.liveGridCols === 4, 'cols=' + dash.liveGridCols);
  check('dash: assets box has 4 stats only', dash.stats.length === 4, JSON.stringify(dash.stats));
  check('dash: donut is inside the assets box', dash.donutInAssetsBox === true, '');
  check('dash: topBox element is gone', dash.topBox === false, '');
  check('dash: attention bar is prominent (15px bold)', dash.attnFontSize === '15px' && (dash.attnFontWeight === '700' || dash.attnFontWeight === 'bold'), dash.attnFontSize + '/' + dash.attnFontWeight);
  await shot('dash-home.png');

  // --- card click navigation ---
  async function clickLive(label) {
    return await evj(`(function(){
      var b = Array.from(document.querySelectorAll('#liveBox .live-card')).find(c => c.textContent.indexOf(${J(label)}) >= 0);
      if (!b) return JSON.stringify({ found: false });
      b.click();
      return JSON.stringify({ found: true });
    })()`);
  }
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(600);
  let r = await clickLive('تیکت‌های بدون مسئول');
  await sleep(800);
  let st = await evj(`(function(){ return JSON.stringify({ view: document.querySelector('.view.on') ? document.querySelector('.view.on').id : '', queue: ticketQueue, rows: document.querySelectorAll('#ticketListBody tr, #ticketList tr').length }); })()`);
  check('nav: unassigned card -> tickets view, queue=unassigned', r.found && st.view === 'view-tickets' && st.queue === 'unassigned', JSON.stringify(st));
  await shot('dash-nav-unassigned.png');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(600);
  r = await clickLive('تیکت‌های باز');
  await sleep(800);
  st = await evj(`(function(){ return JSON.stringify({ view: document.querySelector('.view.on') ? document.querySelector('.view.on').id : '', queue: ticketQueue }); })()`);
  check('nav: open-tickets card -> tickets view, queue=open', r.found && st.view === 'view-tickets' && st.queue === 'open', JSON.stringify(st));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(600);
  r = await clickLive('سرورهای قطع');
  await sleep(800);
  st = await evj(`(function(){ return JSON.stringify({ view: document.querySelector('.view.on') ? document.querySelector('.view.on').id : '', statusFilter: serverStatusFilter, selVal: (document.getElementById('serverStatusSel')||{}).value }); })()`);
  check('nav: down-servers card -> servers view, status=down, select synced', r.found && st.view === 'view-servers' && st.statusFilter === 'down' && st.selVal === 'down', JSON.stringify(st));
  await shot('dash-nav-down.png');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(600);
  r = await clickLive('سامانه‌های مشکل‌دار');
  await sleep(800);
  st = await evj(`(function(){ return JSON.stringify({ view: document.querySelector('.view.on') ? document.querySelector('.view.on').id : '', kindFilter: serverKindFilter, selVal: (document.getElementById('serverKindSel')||{}).value }); })()`);
  check('nav: problem-systems card -> servers view, kind=system, select synced', r.found && st.view === 'view-servers' && st.kindFilter === 'system' && st.selVal === 'system', JSON.stringify(st));

  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  setTimeout(() => process.exit(failures ? 1 : 0), 500);
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + msg); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); setTimeout(() => process.exit(2), 500); }
});
