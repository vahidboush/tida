// Targeted re-run 4: server retire + neteq scrap by data-id buttons,
// operator login diagnostic + serverScope on the fresh-seeded server.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'http://127.0.0.1:3323/';
const PROFILE = OUT + '/profile-final-interactive4';
const LOG = OUT + '/final-interactive4-console.log';
const JSON_OUT = OUT + '/final-interactive4-results.json';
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

async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level}'); return 'ok'; })()`);
  await sleep(600);
  const r = await evj(`(function(){
    var u = document.getElementById('adminUser');
    if (!u) return JSON.stringify({hasUser: false});
    u.value = ${J(user)}; document.getElementById('adminPw').value = ${J(pw)};
    document.getElementById('adminOk').click();
    return JSON.stringify({hasUser: true});
  })()`);
  await sleep(1200);
  const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', err: (document.getElementById('adminErr')||{}).textContent||'', rosterN: (admin.roster||[]).length, hasR12: !!(admin.roster||[]).find(function(x){ return x.id==='R-P12'; })}); })()`);
  return { ...r, ...st };
}

async function run() {
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login supervisor', sup.level === 'sup', JSON.stringify(sup));

  // server retire by data-id (fresh seed: SV-P01..SV-P20 all present, none retired)
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const sClick = await evj(`(function(){ var b = document.querySelector('#serverList button[data-sact="retire"][data-id="SV-P03"]'); if (!b) return JSON.stringify({clicked:false}); b.click(); return JSON.stringify({clicked:true}); })()`);
  await sleep(1200);
  const sAfter = await evj(`(function(){ var s = servers.find(function(x){ return x.id === 'SV-P03'; }); return JSON.stringify({retired: !!(s && s.retired)}); })()`);
  check('§21 retire server by data-id', sClick.clicked && sAfter.retired, JSON.stringify({ click: sClick, after: sAfter }));

  // neteq scrap by data-id: pick first active item from the array
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  const nPick = await evj(`(function(){ var n = netEquip.find(function(x){ return x.status === 'active'; }); return JSON.stringify({id: n ? n.id : ''}); })()`);
  const nClick = await evj(`(function(){ var b = document.querySelector('#netEqList button[data-neact="del"][data-id="${nPick.id}"]'); if (!b) return JSON.stringify({clicked:false}); b.click(); return JSON.stringify({clicked:true}); })()`);
  await sleep(1200);
  const nAfter = await evj(`(function(){ var n = netEquip.find(function(x){ return x.id === ${J(nPick.id)}; }); return JSON.stringify({status: n ? n.status : 'gone'}); })()`);
  check('§21 scrap netequip by data-id', nClick.clicked && nAfter.status === 'retired', JSON.stringify({ pick: nPick, click: nClick, after: nAfter }));

  // operator login diagnostic + serverScope (fresh seed: SV-P01 present again)
  const sw = await loginAs('عبدالله صادقی', '1234', 'op');
  check('login as sw R-P12 (adminUser dialog)', sw.level === 'op' && sw.roleId === 'role-sw', JSON.stringify(sw));
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1000);
  const swSrv = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#serverList tbody > tr').length, ids: servers.map(function(s){ return s.id; })}); })()`);
  check('serverScope round-trip: sw sees SV-P01+SV-P02 only', swSrv.rows === 2 && swSrv.ids.length === 2 && swSrv.ids.indexOf('SV-P01') >= 0 && swSrv.ids.indexOf('SV-P02') >= 0, JSON.stringify(swSrv));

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
