// Final interactive verification v2 (fixed): button finder matches text OR title,
// confirm re-stubbed after every reload, activity probe waits for the server
// to actually hold the row before reloading.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || 'http://127.0.0.1:3323/';
const PROFILE = process.env.PROFILE || (OUT + '/profile-final-interactive2');
const LOG = OUT + '/final-interactive2-console.log';
const JSON_OUT = OUT + '/final-interactive2-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { passes: 0, failures: 0, tests: {}, consoleErrors: 0 };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra).slice(0, 500) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function stubConfirm() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan}); })()`);
}
// Buttons are icon-only in tickets/users (label lives in title attr); text in servers/neteq.
async function clickBtn(rootSel, text) {
  return await evj(`(function(){
    var root = document.querySelector(${J(rootSel)}) || document;
    var els = root.querySelectorAll('button');
    for (var i = 0; i < els.length; i++) {
      var b = els[i];
      var label = ((b.textContent || '') + ' ' + (b.getAttribute('title') || '')).trim();
      if (label.indexOf(${J(text)}) >= 0 && b.offsetParent !== null) {
        b.click(); return JSON.stringify({clicked: true, label: label.slice(0, 50)});
      }
    }
    return JSON.stringify({clicked: false});
  })()`);
}
async function serverHistoryLen() {
  return await evj(`(function(){
    return fetch('/api/state?token=' + encodeURIComponent(admin.token)).then(function(r){ return r.json(); }).then(function(d){ return JSON.stringify({n: (d.history || []).length, has: (d.history || []).some(function(h){ return (h.target || '').indexOf('پروب فعالیت e2e') >= 0; })}); }).catch(function(e){ return JSON.stringify({n: -1, err: String(e)}); });
  })()`);
}

async function run() {
  await stubConfirm();
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login supervisor', sup.level === 'sup', JSON.stringify(sup));

  // ---- §7 activity e2e: log, save, WAIT until the server holds the row, then reload ----
  await ev(`(function(){ logChange('test', 'ticket', 'پروب فعالیت e2e', 'ردیف پروب نهایی'); store.save(); return 'ok'; })()`);
  let held = { n: -1, has: false };
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    held = await serverHistoryLen();
    if (held.has) break;
  }
  check('§7 probe row reached the server (POST /api/history or whole-state)', held.has, JSON.stringify(held));
  await win.loadURL(HTML);
  await sleep(2500);
  await stubConfirm();
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('re-login after reload', sup2.level === 'sup', JSON.stringify(sup2));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);
  const act = await evj(`(function(){ var b = document.getElementById('activityBox'); var t = b ? b.textContent : ''; return JSON.stringify({has: t.indexOf('پروب فعالیت e2e') >= 0, text: t.slice(0, 150)}); })()`);
  check('§7 activity probe row survives reload in #activityBox', act.has, JSON.stringify(act));

  // ---- §21 ticket close from row (icon button, title attr) ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const tBefore = await evj(`(function(){ var t = tickets.find(function(x){ return x.status === 'open'; }); return JSON.stringify({id: t ? t.id : '', code: t ? t.code : ''}); })()`);
  const tClick = await clickBtn('#ticketList', 'بستن تیکت');
  await sleep(900);
  const tAfter = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tBefore.id)}; }); return JSON.stringify({status: t ? t.status : 'gone', stillListed: ticketFilteredList().some(function(x){ return x.id === ${J(tBefore.id)}; })}); })()`);
  check('§21 close ticket from row: stays listed with status closed', tClick.clicked && tAfter.status === 'closed' && tAfter.stillListed, JSON.stringify({ before: tBefore, click: tClick, after: tAfter }));

  // ---- §21 retire a user ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  const uBefore = await evj(`(function(){ var u = users.find(function(x){ return x.status === 'در حال کار'; }); return JSON.stringify({id: u ? u.id : '', access: u ? userCheckedCount(u) : -1}); })()`);
  const uClick = await clickBtn('#userList', 'بازنشسته کردن');
  await sleep(900);
  const uAfter = await evj(`(function(){ var u = users.find(function(x){ return x.id === ${J(uBefore.id)}; }); return JSON.stringify({status: u ? u.status : 'gone', access: u ? userCheckedCount(u) : -1}); })()`);
  check('§21 retire user: status retired, access count unchanged', uClick.clicked && uAfter.status === 'بازنشسته' && uAfter.access === uBefore.access && uBefore.access > 0, JSON.stringify({ before: uBefore, click: uClick, after: uAfter }));

  // ---- §21 retire a server ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const sBefore = await evj(`(function(){ var s = servers.find(function(x){ return !x.retired; }); return JSON.stringify({id: s ? s.id : '', name: s ? s.name : ''}); })()`);
  const sClick = await clickBtn('#serverList', 'خارج از سرویس');
  await sleep(900);
  const sAfter = await evj(`(function(){ var s = servers.find(function(x){ return x.id === ${J(sBefore.id)}; }); var kpis = document.getElementById('serverKpis') ? document.getElementById('serverKpis').textContent : ''; return JSON.stringify({retired: !!(s && s.retired), kpiHasRetired: kpis.indexOf('خارج از سرویس') >= 0}); })()`);
  check('§21 retire server: retired flag + KPI خارج از سرویس', sClick.clicked && sAfter.retired && sAfter.kpiHasRetired, JSON.stringify({ before: sBefore, click: sClick, after: sAfter }));

  // ---- §21 scrap a network equipment item ----
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  const nBefore = await evj(`(function(){ var n = netEquip.find(function(x){ return x.status !== 'retired'; }); return JSON.stringify({id: n ? n.id : ''}); })()`);
  const nClick = await clickBtn('#netEqList', 'اسقاط');
  await sleep(900);
  const nAfter = await evj(`(function(){ var n = netEquip.find(function(x){ return x.id === ${J(nBefore.id)}; }); return JSON.stringify({status: n ? n.status : 'gone'}); })()`);
  check('§21 scrap netequip: status retired', nClick.clicked && nAfter.status === 'retired', JSON.stringify({ before: nBefore, click: nClick, after: nAfter }));

  // ---- §21 mistaken-delete: server detail -> trash ----
  const trashBefore = await evj(`(function(){ return JSON.stringify({n: (trash || []).length}); })()`);
  await ev(`(function(){ var s = servers.find(function(x){ return x.id === ${J(sBefore.id)}; }); openServerDetail(s.id); return 'ok'; })()`);
  await sleep(900);
  const dClick = await clickBtn('body', 'حذف رکورد اشتباه');
  await sleep(900);
  const trashAfter = await evj(`(function(){ return JSON.stringify({n: (trash || []).length}); })()`);
  check('§21 mistaken delete: server goes to trash (recoverable)', dClick.clicked && trashAfter.n === trashBefore.n + 1, JSON.stringify({ before: trashBefore, click: dClick, after: trashAfter }));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  // ---- §8 remaining KPI clicks ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const kUp = await evj(`(function(){ var k = document.querySelector('#serverKpis [data-kpi="status:up"]'); if (!k) return JSON.stringify({found: false}); k.click(); return JSON.stringify({found: true}); })()`);
  await sleep(700);
  const kUpRows = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#serverList tbody > tr').length, up: servers.filter(function(s){ return serverEffStatus(s) === 'up'; }).length}); })()`);
  check('§8 servers KPI در دسترس filters the list', kUp.found && kUpRows.rows === kUpRows.up && kUpRows.up > 0, JSON.stringify({ k: kUp, rows: kUpRows }));
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const kBr = await evj(`(function(){ var ks = document.querySelectorAll('#ticketKpis [data-kpi]'); for (var i=0;i<ks.length;i++){ if ((ks[i].textContent||'').indexOf('نقض')>=0){ ks[i].click(); return JSON.stringify({found:true}); } } return JSON.stringify({found:false}); })()`);
  await sleep(700);
  const kBrRows = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#ticketList tbody > tr').length, queue: ticketQueue}); })()`);
  check('§8 tickets KPI نقض SLA filters to breached queue', kBr.found && kBrRows.queue === 'breached' && kBrRows.rows > 0, JSON.stringify({ k: kBr, rows: kBrRows }));

  // ---- serverScope round-trip ----
  await ev(`(function(){ var r = admin.roster.find(function(x){ return x.id === 'R-P12'; }); if (r) { r.serverScope = ['SV-P01', 'SV-P02']; } pushRoster(); return 'ok'; })()`);
  await sleep(2000);
  const sw = await loginAs('عبدالله صادقی', '1234', 'op');
  check('login as sw (R-P12)', sw.roleId === 'role-sw', JSON.stringify(sw));
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const swSrv = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#serverList tbody > tr').length, ids: servers.map(function(s){ return s.id; })}); })()`);
  check('serverScope round-trip: sw sees only SV-P01/SV-P02', swSrv.rows === 2 && swSrv.ids.indexOf('SV-P01') >= 0 && swSrv.ids.indexOf('SV-P02') >= 0, JSON.stringify(swSrv));

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  log('FINAL-DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 && !/Security Warning|Content[- ]Security/.test(msg)) { consoleErrors++; log('CONSOLE-ERROR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
  clearTimeout(watchdog);
  await app.quit();
});
