// v2.4.2 visual QA: new official name, «میزکار» rename, guest fixes —
// 1914x1020, dark theme. Modelled on visual-v24.js.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron visual-v242.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual-v242');
const SHOTS = OUT + '/1914x1020';
const LOG = OUT + '/visual-v242-console.log';
const JSON_OUT = OUT + '/visual-v242-results.json';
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
  check('visual-v242: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // 21. header: new official name in title, logo, footer, side version
  const hd = await evj(`(function(){
    var logo = (document.querySelector('.logo') || {}).textContent || '';
    var foot = (document.querySelector('.main-footer') || {}).textContent || '';
    var ver = (document.querySelector('.side-ver') || {}).textContent || '';
    var menuLbls = Array.prototype.map.call(document.querySelectorAll('.sidebar-menu .lbl'), function(e){ return e.textContent; });
    return JSON.stringify({title: document.title, logo: logo.trim(), foot: foot.trim(), ver: ver.trim(),
      hasMizkarMenu: menuLbls.indexOf('میزکار') >= 0, bodyHasMizito: (document.body.innerText || '').indexOf('میزیتو') >= 0});
  })()`);
  check('visual-v242: document.title has new official name', hd.title.indexOf('سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای') >= 0, hd.title);
  check('visual-v242: logo has new official name', hd.logo.indexOf('سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای') >= 0, hd.logo.slice(0, 80));
  check('visual-v242: footer has new name + v2.4.2', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.4.2') >= 0, hd.foot.slice(0, 120));
  check('visual-v242: side version is v2.4.2', hd.ver.indexOf('v2.4.2') >= 0, hd.ver);
  check('visual-v242: sidebar menu has «میزکار», body has no «میزیتو»', hd.hasMizkarMenu && !hd.bodyHasMizito, JSON.stringify({menu: hd.hasMizkarMenu, mizitoInBody: hd.bodyHasMizito}));
  await ev(`(function(){ window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(300);
  await shot('24-v242-header.png');

  // 22. Mizito view renamed «میزکار»
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(700);
  const mz = await evj(`(function(){
    var h2 = (document.querySelector('#view-mizito h2') || {}).textContent || '';
    var hint = (document.querySelector('#view-mizito .hint, #view-mizito .view-hint') || {}).textContent || '';
    var crumb = (document.querySelector('.breadcrumb, .crumb') || {}).textContent || '';
    return JSON.stringify({h2: h2.trim(), hint: hint.trim(), crumb: crumb.trim()});
  })()`);
  check('visual-v242: Mizito view h2 is «میزکار»', mz.h2 === 'میزکار', JSON.stringify(mz));
  check('visual-v242: Mizito hint mentions «میزکار»', mz.hint.indexOf('میزکار') >= 0, mz.hint.slice(0, 90));
  const prj = await evj(`(function(){
    var p = projects.find(function(x){ return x.id === 'PJT-1405-001'; });
    return JSON.stringify({desc: p ? (p.desc || '') : ''});
  })()`);
  check('visual-v242: pilot project desc says «پروژه پایلوت میزکار»', prj.desc.indexOf('پروژه پایلوت میزکار') === 0, prj.desc.slice(0, 60));
  await shot('25-v242-mizkar.png');

  // 23. ticket assignee dropdowns exclude R-GUEST (filter, form, detail)
  const guestId = await evj(`(function(){
    var g = (admin.roster || []).filter(function(r){ return (r.roleId || '') === 'role-guest'; });
    return JSON.stringify({guestId: g.length ? g[0].id : '', guestName: g.length ? g[0].name : ''});
  })()`);
  check('visual-v242: roster has exactly one role-guest user', !!guestId.guestId, JSON.stringify(guestId));
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  const filt = await evj(`(function(){
    var sel = document.getElementById('ticketAssigneeSel');
    var vals = sel ? Array.prototype.map.call(sel.options, function(o){ return o.value; }) : [];
    return JSON.stringify({n: vals.length, hasGuest: vals.indexOf(${J(guestId.guestId)}) >= 0});
  })()`);
  check('visual-v242: ticket filter dropdown excludes guest', filt.n > 0 && !filt.hasGuest, JSON.stringify(filt));
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const form = await evj(`(function(){
    var sel = document.getElementById('tAssignee');
    var vals = sel ? Array.prototype.map.call(sel.options, function(o){ return o.value; }) : [];
    return JSON.stringify({n: vals.length, hasGuest: vals.indexOf(${J(guestId.guestId)}) >= 0});
  })()`);
  check('visual-v242: new-ticket form assignee dropdown excludes guest', form.n > 0 && !form.hasGuest, JSON.stringify(form));
  await ev(`(function(){ var b=document.querySelector('#ticketDrawer .drawer-close, #ticketDrawer [data-close]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(400);
  const det = await evj(`(function(){
    var id = (tickets && tickets.length) ? tickets[0].id : '';
    if (!id) return JSON.stringify({opened: false});
    openTicketDetail(id);
    return new Promise(function(res){ setTimeout(function(){
      var sel = document.getElementById('tDetailAssignee');
      var vals = sel ? Array.prototype.map.call(sel.options, function(o){ return o.value; }) : [];
      res(JSON.stringify({opened: true, n: vals.length, hasGuest: vals.indexOf(${J(guestId.guestId)}) >= 0}));
    }, 600); });
  })()`);
  check('visual-v242: ticket detail assignee dropdown excludes guest', det.opened && det.n > 0 && !det.hasGuest, JSON.stringify(det));
  await ev(`(function(){ var b=document.querySelector('#ticketDetailDrawer .drawer-close, #ticketDetailClose'); if(b) b.click(); return 'ok'; })()`);
  await sleep(400);

  // 24. guest view — setup like visual-v24 (guest member of P1 + owns TSK-1405-001), then guest login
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
  check('visual-v242: guest setup (member of P1 + owns TSK-1405-001)', setup.assignee === 'U-P046', JSON.stringify(setup));
  const guest = await loginAs('اصغر نجفی', '1234', 'op');
  check('visual-v242: guest login lands as role-guest', guest.roleId === 'role-guest', JSON.stringify(guest));
  await sleep(700);
  const gv = await evj(`(function(){
    var addBtn = document.getElementById('mzTaskAddBtn');
    var projBtn = document.getElementById('mzProjectAddBtn');
    var addDisp = addBtn ? getComputedStyle(addBtn).display : 'missing';
    var projDisp = projBtn ? getComputedStyle(projBtn).display : 'missing';
    return JSON.stringify({view: view, cards: document.querySelectorAll('#mzBoard .mz-card').length, addDisp: addDisp, projDisp: projDisp});
  })()`);
  check('visual-v242: guest sees only his own task (1 board card)', gv.view === 'mizito' && gv.cards === 1, JSON.stringify(gv));
  check('visual-v242: «+ وظیفه تازه» hidden for guest (display none)', gv.addDisp === 'none', JSON.stringify(gv));
  check('visual-v242: «+ پروژه تازه» still hidden for guest', gv.projDisp === 'none', JSON.stringify(gv));
  await shot('26-v242-guest.png');

  check('no console errors during visual-v242 run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('VISUAL-V242-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: visual-v242 hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
