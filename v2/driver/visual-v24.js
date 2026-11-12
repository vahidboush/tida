// v2.4 visual QA: Gantt, monitoring, templates, task drawer (new fields),
// task detail (reports), guest view — 1914x1020, dark theme.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron visual-v24.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual-v24');
const SHOTS = OUT + '/1914x1020';
const LOG = OUT + '/visual-v24-console.log';
const JSON_OUT = OUT + '/visual-v24-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0 };
const check = (name, ok, extra) => {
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
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('visual-v24: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(700);

  // 15. Gantt view (scroll the chart itself into view — it sits below the
  // always-visible KPIs + monitoring box)
  await ev(`(function(){ var b=document.getElementById('mzViewGantt'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const g = await evj(`(function(){ var el=document.getElementById('mzGantt'); return JSON.stringify({bars: document.querySelectorAll('#mzGantt .mz-bar').length, vis: el ? getComputedStyle(el).display !== 'none' : false}); })()`);
  check('visual-v24: Gantt renders bars', g.bars > 0 && g.vis, JSON.stringify(g));
  await ev(`(function(){ var el=document.getElementById('mzGantt'); if(el) el.scrollIntoView({block:'start'}); return 'ok'; })()`);
  await sleep(400);
  await shot('15-mizito-gantt.png');

  // 16. monitoring box (back to board, scroll to it)
  await ev(`(function(){ document.getElementById('mzViewBoard').click(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var el=document.getElementById('mzMonitor'); if(el) el.scrollIntoView({block:'start'}); window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(500);
  const m = await evj(`(function(){ return JSON.stringify({projs: document.querySelectorAll('#mzMonitor .mz-mon-proj').length, overdue: document.querySelectorAll('#mzMonitor .mz-mon-overdue').length}); })()`);
  check('visual-v24: monitoring box renders projects + overdue list', m.projs > 0 && m.overdue > 0, JSON.stringify(m));
  await shot('16-mizito-monitor.png');

  // 17. templates box
  await ev(`(function(){ var el=document.getElementById('mzTemplateList'); if(el) el.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(500);
  const t = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('#mzTemplateList [data-mztpluse]').length}); })()`);
  check('visual-v24: templates box lists seed templates', t.n >= 2, JSON.stringify(t));
  await shot('17-mizito-templates.png');

  // 18. task drawer with v2.4 fields
  await ev(`(function(){ window.scrollTo(0,0); var b=document.getElementById('mzTaskAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const d = await evj(`(function(){ return JSON.stringify({tpl: !!document.getElementById('mzTemplate'), phase: !!document.getElementById('mzPhase'), appr: !!document.getElementById('mzApprover'), start: !!document.getElementById('mzStart'), dep: !!document.getElementById('mzDepends')}); })()`);
  check('visual-v24: task drawer has template/phase/approver/start/depends', d.tpl && d.phase && d.appr && d.start && d.dep, JSON.stringify(d));
  await shot('18-mizito-task-drawer-v24.png');
  await ev(`(function(){ var b=document.querySelector('#taskDrawer .drawer-close, #taskDrawer [data-close]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(400);

  // 19. task detail (reports section)
  await ev(`(function(){ openTaskDetail('TSK-1405-001'); return 'ok'; })()`);
  await sleep(700);
  const td = await evj(`(function(){ var t=document.body.textContent||''; return JSON.stringify({hasReports: t.indexOf('گزارش‌ها')>=0, hasStart: t.indexOf('شروع')>=0}); })()`);
  check('visual-v24: task detail shows reports section', td.hasReports, JSON.stringify(td));
  await shot('19-mizito-task-detail.png');

  // 20. guest view — first set it up like MZ16c/d (supervisor adds the
  // guest to P1 and assigns TSK-1405-001 to him), then sign in as guest
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(500);
  const setup = await evj(`(function(){
    var btn = document.querySelector('[data-mzpedit="PJT-1405-001"]');
    if (!btn) return JSON.stringify({editBtn: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      var m = document.querySelector('#pMembers input[value="U-P046"]');
      if (m) m.checked = true;
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        openTaskDrawer('TSK-1405-001');
        setTimeout(function(){
          var asg = document.getElementById('mzAssignee');
          if (asg) asg.value = 'U-P046';
          document.getElementById('taskSaveBtn').click();
          setTimeout(function(){
            var t = tasks.find(function(x){ return x.id === 'TSK-1405-001'; });
            res(JSON.stringify({assignee: t ? t.assigneeId : ''}));
          }, 900);
        }, 400);
      }, 900);
    }, 400); });
  })()`);
  check('visual-v24: guest setup (member of P1 + owns TSK-1405-001)', setup.assignee === 'U-P046', JSON.stringify(setup));
  const guest = await loginAs('اصغر نجفی', '1234', 'op');
  check('visual-v24: guest login lands as role-guest', guest.roleId === 'role-guest', JSON.stringify(guest));
  await sleep(700);
  const gv = await evj(`(function(){ return JSON.stringify({view: view, cards: document.querySelectorAll('#mzBoard .mz-card').length}); })()`);
  check('visual-v24: guest sees only his own task (1 board card)', gv.view === 'mizito' && gv.cards === 1, JSON.stringify(gv));
  await shot('20-mizito-guest.png');

  check('no console errors during visual-v24 run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('VISUAL-V24-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: visual-v24 hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
