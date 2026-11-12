// Targeted re-run of the 4 failed interactive checks (row-targeted clicks +
// operator login via #adminWho select).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'http://127.0.0.1:3323/';
const PROFILE = OUT + '/profile-final-interactive3';
const LOG = OUT + '/final-interactive3-console.log';
const JSON_OUT = OUT + '/final-interactive3-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { passes: 0, failures: 0, tests: {}, consoleErrors: 0 };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra).slice(0, 400) };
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

async function loginSup() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function loginOp(rosterId, pw) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
  await sleep(500);
  const r = await evj(`(function(){
    var who = document.getElementById('adminWho');
    if (!who) return JSON.stringify({hasWho: false});
    who.value = ${J(rosterId)};
    document.getElementById('adminPw').value = ${J(pw)};
    document.getElementById('adminOk').click();
    return JSON.stringify({hasWho: true, whoVal: who.value});
  })()`);
  await sleep(1200);
  const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);
  return { ...r, ...st };
}
// Click the button with given data-attr/value INSIDE the row of a record id.
async function clickRowBtn(rootSel, attr, val, recId) {
  return await evj(`(function(){
    var root = document.querySelector(${J(rootSel)});
    if (!root) return JSON.stringify({clicked: false, why: 'no-root'});
    var row = root.querySelector('[data-ticket="' + ${J(recId)} + '"], [data-server="' + ${J(recId)} + '"], [data-ne="' + ${J(recId)} + '"], tr[data-id="' + ${J(recId)} + '"]');
    if (!row) {
      var btns = root.querySelectorAll('button[' + ${J(attr)} + '="' + ${J(val)} + '"]');
      if (!btns.length) return JSON.stringify({clicked: false, why: 'no-btn'});
      btns[0].click(); return JSON.stringify({clicked: true, via: 'first-btn'});
    }
    var b = row.querySelector('button[' + ${J(attr)} + '="' + ${J(val)} + '"]');
    if (!b) return JSON.stringify({clicked: false, why: 'no-btn-in-row'});
    b.click(); return JSON.stringify({clicked: true, via: 'row'});
  })()`);
}

async function run() {
  const sup = await loginSup();
  check('login supervisor', sup.level === 'sup', JSON.stringify(sup));

  // ticket close, row-targeted (T-P02 is open)
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const tClick = await clickRowBtn('#ticketList', 'data-tact', 'close', 'T-P02');
  await sleep(1200);
  const tAfter = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-P02'; }); return JSON.stringify({status: t ? t.status : 'gone'}); })()`);
  check('§21 close ticket from row (row-targeted)', tClick.clicked && tAfter.status === 'closed', JSON.stringify({ click: tClick, after: tAfter }));

  // server retire, row-targeted (SV-P03 — SV-P01 is in trash, SV-P02 in sw scope)
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const sClick = await clickRowBtn('#serverList', 'data-sact', 'retire', 'SV-P03');
  await sleep(1200);
  const sAfter = await evj(`(function(){ var s = servers.find(function(x){ return x.id === 'SV-P03'; }); var kpis = document.getElementById('serverKpis') ? document.getElementById('serverKpis').textContent : ''; return JSON.stringify({retired: !!(s && s.retired), kpiHasRetired: kpis.indexOf('خارج از سرویس') >= 0}); })()`);
  check('§21 retire server (row-targeted)', sClick.clicked && sAfter.retired && sAfter.kpiHasRetired, JSON.stringify({ click: sClick, after: sAfter }));

  // neteq scrap, row-targeted (NE-P02 — NE-P01 was scrapped in run 2)
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  const nClick = await clickRowBtn('#netEqList', 'data-neact', 'del', 'NE-P02');
  await sleep(1200);
  const nAfter = await evj(`(function(){ var n = netEquip.find(function(x){ return x.id === 'NE-P02'; }); return JSON.stringify({status: n ? n.status : 'gone'}); })()`);
  check('§21 scrap netequip (row-targeted)', nClick.clicked && nAfter.status === 'retired', JSON.stringify({ click: nClick, after: nAfter }));

  // operator login via #adminWho + serverScope (R-P12 scope was saved in run 2)
  const sw = await loginOp('R-P12', '1234');
  check('login as sw R-P12 via #adminWho', sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1000);
  const swSrv = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#serverList tbody > tr').length, ids: servers.map(function(s){ return s.id; })}); })()`);
  // SV-P01 is in trash (mistaken-delete in run 2), so the scope-visible set is {SV-P02}
  check('serverScope round-trip: sw sees only SV-P02 (SV-P01 trashed)', swSrv.rows === 1 && swSrv.ids.length === 1 && swSrv.ids[0] === 'SV-P02', JSON.stringify(swSrv));

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  log('FINAL-DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 && !/Security Warning|Content[- ]Security/.test(msg)) { consoleErrors++; log('CONSOLE-ERROR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 180000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
  clearTimeout(watchdog);
  await app.quit();
});
