// Scope + header verification (VISUAL-FIX-v2.1): «من کجام» filters every view,
// header login/logout state, dashboard labels, attention bar, servers load.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... SRV=http://127.0.0.1:3323 ./electron scope-verify.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const PROFILE = OUT + '/profile-scope-verify';
const SHOTS = OUT + '/scope-shots';
const LOG = OUT + '/scope-verify.log';
const JSON_OUT = OUT + '/scope-verify-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { checks: [] };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  results.checks.push({ name, ok: !!ok, extra: extra === undefined ? '' : String(extra) });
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
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1200);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, role: admin.roleName, actor: getActor()}); })()`);
}
const MEASURE = `(function(){
  var q = s => document.querySelector(s);
  var vis = el => !!el && getComputedStyle(el).display !== 'none';
  var sel = document.getElementById('myUnitSel');
  var opts = sel ? Array.from(sel.options).map(o => o.textContent) : [];
  var attn = document.querySelector('.live-attn');
  var note = null;
  document.querySelectorAll('#liveBox .meta').forEach(p => { if (p.textContent.indexOf('نمایش محدود') >= 0) note = p.textContent; });
  var statRow = Array.from(document.querySelectorAll('#statRow .snipe-stat')).map(el => ({ n: (el.querySelector('.num')||{}).textContent, l: (el.querySelector('.lbl')||{}).textContent }));
  return JSON.stringify({
    level: admin.level, role: admin.roleName || '', actor: getActor(),
    headBox: vis(q('#headUserBox')), headLogin: vis(q('#headLoginBtn')),
    headName: (q('#headUserName')||{}).textContent || '', headRole: (q('#headUserRole')||{}).textContent || '',
    hasAdminBadge: !!q('#adminBadge'), hasNavLogin: !!q('#navLoginBtn'),
    myUnitOpts: opts, myUnitVal: sel ? sel.value : null,
    counts: { users: userFilteredList().length, tickets: ticketFilteredList().length, servers: serverFilteredList().length, neteq: netEqFilteredList().length, delivs: delivTypeFilteredList().length },
    serverCards: document.querySelectorAll('#serverList .srv-card').length,
    serverKpis: (q('#serverKpis')||{}).textContent || '',
    neteqCards: document.querySelectorAll('#netEqList .srv-card').length,
    ticketRows: document.querySelectorAll('#ticketList tbody tr').length,
    attn: attn ? attn.textContent.trim() : '',
    scopeNote: note, statRow: statRow,
    loadingLeft: (document.body.innerHTML.match(/در حال بارگذاری…/g) || []).length,
    loadingEls: Array.from(document.querySelectorAll('p.meta')).filter(p => p.textContent.indexOf('در حال بارگذاری') >= 0).map(p => (p.closest('[id]') || {}).id || '?')
  });
})()`;
async function measure() { return await evj(MEASURE); }
async function setMyUnit(v) {
  await ev(`(function(){ var s=document.getElementById('myUnitSel'); s.value=${J(v)}; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(900);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  win.webContents.on('console-message', (e, level) => {
    if (level === 'error' && !String(e.message || '').includes('Electron Security Warning')) { consoleErrors++; log('CONSOLE-ERROR: ' + e.message); }
  });
  await sleep(1500);
  // ---- Phase A: supervisor ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('sup login: ' + JSON.stringify(sup));
  check('sup level', sup.level === 'sup');
  await setMyUnit(''); // deterministic baseline: clear any per-actor persisted place
  await ev(`(function(){ showView('home'); return 'ok'; })()`); await sleep(900);
  let m = await measure();
  check('header box visible for sup', m.headBox && !m.headLogin, 'name=' + m.headName + ' role=' + m.headRole);
  check('no adminBadge element', !m.hasAdminBadge);
  check('no navLoginBtn element', !m.hasNavLogin);
  check('sup myUnit default = همه واحدها', m.myUnitOpts[0] === 'همه واحدها', JSON.stringify(m.myUnitOpts));
  const fa2en = s => String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const attnNums = (fa2en(m.attn).match(/\d+/g) || []).map(Number);
  const attnTotal = attnNums[0], attnSum = attnNums.slice(1).reduce((a, b) => a + b, 0);
  check('attention bar: total == sum of named parts', attnNums.length >= 2 && attnTotal === attnSum, m.attn + ' :: nums=' + JSON.stringify(attnNums));
  const eq = m.statRow.find(r => r.l === 'تجهیزات تحویل‌شده');
  check('dashboard label تجهیزات تحویل‌شده = ۱۲۴', !!eq && eq.n === '۱۲۴', JSON.stringify(m.statRow));
  check('loading placeholders only in unvisited views', m.loadingEls.every(id => ['serverKpis', 'serverList', 'netEqKpis', 'netEqList', 'ticketKpis', 'ticketList'].includes(id)), 'left=' + m.loadingLeft + ' els=' + JSON.stringify(m.loadingEls));
  await shot('a-dashboard-sup.png');
  await ev(`(function(){ showView('servers'); return 'ok'; })()`); await sleep(900);
  m = await measure();
  check('sup servers: 20 cards', m.counts.servers === 20 && m.serverCards === 20, 'filter=' + m.counts.servers + ' dom=' + m.serverCards);
  check('sup server KPIs show counts', m.serverKpis.indexOf('۲۰') >= 0 || m.serverKpis.indexOf('۱۲') >= 0, m.serverKpis.slice(0, 80));
  check('server placeholders replaced after render', !m.loadingEls.includes('serverKpis') && !m.loadingEls.includes('serverList'), 'els=' + JSON.stringify(m.loadingEls));
  await shot('a-servers-sup.png');
  // ---- Phase B: logout via header خروج ----
  await ev(`(function(){ document.getElementById('headLogoutBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const locked = await evj(`(function(){ return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: !!(document.getElementById('adminDlg')||{}).open}); })()`);
  check('logout re-locks gate + login dialog', locked.locked && locked.dlgOpen, JSON.stringify(locked));
  // header ورود button logic: shell open + logged out (simulated by lifting the lock class)
  await ev(`(function(){ document.body.classList.remove('v2-locked'); updateHeadUser(); return 'ok'; })()`);
  await sleep(400);
  m = await measure();
  check('logged out: ورود visible, box hidden', m.headLogin && !m.headBox, 'login=' + m.headLogin + ' box=' + m.headBox);
  await ev(`(function(){ document.getElementById('headLoginBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const dlg = await evj(`(function(){ return JSON.stringify({dlgOpen: !!(document.getElementById('adminDlg')||{}).open}); })()`);
  check('head ورود opens login dialog', dlg.dlgOpen);
  // ---- Phase C: operator مهسا شیرازی (4 scopes incl. 14 servers) ----
  const op = await loginAs('مهسا شیرازی', '1234', 'op');
  log('op login: ' + JSON.stringify(op));
  check('op level', op.level === 'op', JSON.stringify(op));
  await setMyUnit(''); // deterministic baseline: clear any per-actor persisted place
  await ev(`(function(){ showView('home'); return 'ok'; })()`); await sleep(900);
  m = await measure();
  check('op myUnit options = همه تحت پوشش + 4 units', m.myUnitOpts.length === 5 && m.myUnitOpts[0] === 'همه تحت پوشش', JSON.stringify(m.myUnitOpts));
  check('op name/role in header', m.headName === 'مهسا شیرازی', m.headName + ' / ' + m.headRole);
  const base = m.counts;
  check('op baseline counts (all covered)', base.users === 15 && base.tickets === 5 && base.servers === 14 && base.delivs === 4 && base.neteq === 3, JSON.stringify(base));
  // select فناوری اطلاعات و ارتباطات
  await setMyUnit('فناوری اطلاعات و ارتباطات');
  m = await measure();
  check('scope=فناوری: counts narrow', m.counts.users === 3 && m.counts.tickets === 0 && m.counts.servers === 14 && m.counts.delivs === 1 && m.counts.neteq === 3, JSON.stringify(m.counts));
  check('scope note names the place', m.scopeNote === 'نمایش محدود به محل شما: فناوری اطلاعات و ارتباطات', m.scopeNote);
  await shot('c-dashboard-scope-fanavari.png');
  await ev(`(function(){ showView('servers'); return 'ok'; })()`); await sleep(700);
  m = await measure();
  check('scope=فناوری: servers DOM 14 cards', m.serverCards === 14, 'dom=' + m.serverCards);
  await shot('c-servers-scope-fanavari.png');
  // select منطقه ۲ (0 servers, 1 ticket)
  await setMyUnit('منطقه ۲');
  await ev(`(function(){ showView('servers'); return 'ok'; })()`); await sleep(700);
  m = await measure();
  check('scope=منطقه ۲: servers 0 + empty message', m.counts.servers === 0 && m.serverCards === 0, JSON.stringify(m.counts));
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`); await sleep(700);
  m = await measure();
  check('scope=منطقه ۲: tickets 1', m.counts.tickets === 1, JSON.stringify(m.counts));
  await shot('c-tickets-scope-m2.png');
  // back to همه تحت پوشش
  await setMyUnit('');
  await ev(`(function(){ showView('home'); return 'ok'; })()`); await sleep(700);
  m = await measure();
  check('back to همه تحت پوشش = baseline', JSON.stringify(m.counts) === JSON.stringify(base), JSON.stringify(m.counts));
  check('scope note cleared', m.scopeNote === null || m.scopeNote.indexOf('واحدهای شما') >= 0, m.scopeNote);
  // ---- Phase D: second operator وحید اصفهانی (no servers in scope) ----
  const op2 = await loginAs('وحید اصفهانی', '1234', 'op');
  await setMyUnit(''); // deterministic baseline: clear any per-actor persisted place
  await ev(`(function(){ showView('home'); return 'ok'; })()`); await sleep(900);
  m = await measure();
  check('op2 baseline (13/2/0/3/1)', m.counts.users === 13 && m.counts.tickets === 2 && m.counts.servers === 0 && m.counts.delivs === 3 && m.counts.neteq === 1, JSON.stringify(m.counts));
  await setMyUnit('منطقه ۱');
  m = await measure();
  check('op2 scope=منطقه ۱ (7/1/0/1/1)', m.counts.users === 7 && m.counts.tickets === 1 && m.counts.servers === 0 && m.counts.delivs === 1 && m.counts.neteq === 1, JSON.stringify(m.counts));
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`); await sleep(700);
  m = await measure();
  check('op2 tickets DOM shows the 1 scoped ticket', m.ticketRows === 1, 'rows=' + m.ticketRows);
  results.consoleErrors = consoleErrors;
  results.passes = passes; results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level) => {
    if (level === 'error' && !String(e.message || '').includes('Electron Security Warning')) { consoleErrors++; log('CONSOLE-ERROR: ' + e.message); }
  });
  await win.loadURL(SRV + '/');
  await sleep(2000);
  try { await run(); } catch (e) { log('DRIVER ERROR: ' + (e && e.stack || e)); app.quit(); }
});
