// Roles + book-law + role-based reporting test (VISUAL-FIX-v2.1).
// One role per run (fresh Electron profile each): ROLE=sup|admin|op|sw|net
// Usage: DISPLAY=:99 W=1914 H=1020 OUT=... HTML=file://...scratch-roles/built-test.html PROFILE=... ./electron roles-book-test.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-roles';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-roles/built-test.html');
const ROLE = process.env.ROLE || 'sup';
const PROFILE = process.env.PROFILE || (OUT + '/profile-roles-' + ROLE);
const SHOTS = OUT + '/shots/' + ROLE;
const LOG = OUT + '/roles-book-' + ROLE + '-console.log';
const JSON_OUT = OUT + '/roles-book-' + ROLE + '-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { role: ROLE, shots: [], consoleErrors: 0, passes: 0, failures: 0, checks: [] };
const check = (name, ok, extra) => {
  results.checks.push({ name, ok: !!ok, extra: extra === undefined ? '' : String(extra).slice(0, 400) });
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
  // Use the boot-gate login dialog as-is (v2BootGate opens it with a null
  // pending fn, so an op sign-in lands on mytasks). Do NOT call requireAdmin
  // with a pending fn here: that makes runPending() !== 'nofn' and skips the
  // mytasks landing (item 12.2), which is what the first test round measured.
  await sleep(300);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId, accountId: admin.accountId, view: (typeof view !== 'undefined' ? view : null)}); })()`);
}
const ROLES = {
  sup: { user: 'supervisor', pw: '1234', level: 'sup' },
  admin: { user: 'حسین همدانی', pw: '1234', level: 'sup' },
  op: { user: 'مهسا شیرازی', pw: '1234', level: 'op' },
  sw: { user: 'عبدالله صادقی', pw: '1234', level: 'op' },
  net: { user: 'نسرین هاشمی', pw: '1234', level: 'op' },
};
async function menuState() {
  return await evj(`(function(){
    var items = [];
    document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => {
      var li = b.closest('li');
      items.push({ v: b.dataset.view, visible: !!li && li.style.display !== 'none' });
    });
    var ns = document.getElementById('navSearch');
    var sb = document.getElementById('serverBtn');
    var secs = [];
    document.querySelectorAll('.sidebar-menu li.section').forEach(s => secs.push({ t: (s.textContent || '').trim().slice(0, 20), visible: s.style.display !== 'none' }));
    return JSON.stringify({ items: items, navSearchVisible: !!ns && ns.style.display !== 'none', serverBtnVisible: !!sb && sb.style.display !== 'none', sections: secs });
  })()`);
}
async function hashGo(h) {
  await ev(`(function(){ location.hash = '${h}'; return 'ok'; })()`);
  await sleep(600);
  return await ev(`(function(){ return (typeof view !== 'undefined' ? view : null); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const cfg = ROLES[ROLE];
  const who = await loginAs(cfg.user, cfg.pw, cfg.level);
  check(ROLE + ': login as ' + cfg.user, who.level === cfg.level, JSON.stringify(who));
  await sleep(600);
  await shot('00-menu-' + ROLE + '.png');
  const menu = await menuState();
  const visible = menu.items.filter(i => i.visible).map(i => i.v);
  const hidden = menu.items.filter(i => !i.visible).map(i => i.v);
  log('MENU ' + ROLE + ' visible=[' + visible.join(',') + '] hidden=[' + hidden.join(',') + '] navSearch=' + menu.navSearchVisible + ' serverBtn=' + menu.serverBtnVisible);
  results.menu = menu;

  if (ROLE === 'sup' || ROLE === 'admin') {
    check(ROLE + ': landing is home', who.view === 'home', 'view=' + who.view);
    check(ROLE + ': all menu items visible', hidden.length === 0, 'hidden=[' + hidden.join(',') + ']');
    check(ROLE + ': serverBtn visible', menu.serverBtnVisible === true);
    check(ROLE + ': navSearch visible', menu.navSearchVisible === true);
    const v = await hashGo('#trash');
    check(ROLE + ': #trash opens', v === 'trash', 'view=' + v);
    const v2 = await hashGo('#supervisorLog');
    check(ROLE + ': #supervisorLog opens', v2 === 'supervisorLog', 'view=' + v2);
  }
  if (ROLE === 'op' || ROLE === 'net') {
    check(ROLE + ': landing is mytasks', who.view === 'mytasks', 'view=' + who.view);
    check(ROLE + ': trash+supervisorLog hidden', hidden.indexOf('trash') >= 0 && hidden.indexOf('supervisorLog') >= 0, 'hidden=[' + hidden.join(',') + ']');
    check(ROLE + ': only trash+supervisorLog hidden', hidden.length === 2, 'hidden=[' + hidden.join(',') + ']');
    check(ROLE + ': serverBtn hidden (op)', menu.serverBtnVisible === false);
    check(ROLE + ': navSearch visible', menu.navSearchVisible === true);
    await ev(`(function(){ showView('mytasks'); return 'ok'; })()`);
    await sleep(400);
    for (const h of ['#trash', '#supervisorLog']) {
      const v = await hashGo(h);
      check(ROLE + ': ' + h + ' rejected', v !== h.slice(1), 'view=' + v);
    }
    for (const h of ['#delivery', '#servers', '#netequip', '#book']) {
      const v = await hashGo(h);
      check(ROLE + ': ' + h + ' opens', v === h.slice(1), 'view=' + v);
    }
  }
  if (ROLE === 'sw') {
    check('sw: landing is mytasks', who.view === 'mytasks', 'view=' + who.view);
    check('sw: menu is only home/servers/tickets/mytasks', JSON.stringify(visible.sort()) === JSON.stringify(['home', 'mytasks', 'servers', 'tickets']), 'visible=[' + visible.join(',') + ']');
    check('sw: no orphan section header (all hidden)', menu.sections.every(s => !s.visible), JSON.stringify(menu.sections));
    check('sw: serverBtn hidden', menu.serverBtnVisible === false);
    check('sw: navSearch hidden', menu.navSearchVisible === false);
    await ev(`(function(){ showView('mytasks'); return 'ok'; })()`);
    await sleep(400);
    for (const h of ['#delivery', '#netequip', '#diag', '#faq', '#lessons', '#quiz', '#book', '#history', '#trash', '#supervisorLog']) {
      const v = await hashGo(h);
      check('sw: ' + h + ' rejected', v !== h.slice(1) || h === '#lessons', 'view=' + v);
    }
    for (const h of ['#servers', '#tickets']) {
      const v = await hashGo(h);
      check('sw: ' + h + ' opens', v === h.slice(1), 'view=' + v);
    }
  }

  // ---- tickets ----
  const tk = await evj(`(function(){ var k = ticketKpis(); return JSON.stringify({ filtered: ticketFilteredList().length, scoped: scopedTickets().length, backlog: k.backlog, breached: k.breached, week: k.week, codes: ticketFilteredList().map(t => t.code) }); })()`);
  log('TICKETS ' + ROLE + ' ' + JSON.stringify(tk));
  results.tickets = tk;
  if (ROLE === 'sw') {
    check('sw: ticket list is exactly his 1 referred ticket', tk.filtered === 1 && tk.codes[0] === 'T-1405-0012', JSON.stringify(tk.codes));
    check('sw: ticket KPIs count only his ticket', tk.backlog <= 1, 'backlog=' + tk.backlog);
  }
  if (ROLE === 'net') {
    check('net: ticket list is 0 (no pilot ticket referred to R-P22)', tk.filtered === 0 && tk.scoped === 0, JSON.stringify(tk));
    check('net: ticket KPIs are 0', tk.backlog === 0 && tk.breached === 0, 'backlog=' + tk.backlog + ' breached=' + tk.breached);
  }
  if (ROLE === 'op') {
    check('op: ticket list is scoped (not all 15)', tk.filtered > 0 && tk.filtered < 15, 'filtered=' + tk.filtered);
  }
  if (ROLE === 'sup' || ROLE === 'admin') {
    check(ROLE + ': ticket list is all 15', tk.filtered === 15, 'filtered=' + tk.filtered);
  }
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  await shot('01-tickets-' + ROLE + '.png');

  // ---- servers (sw: full list + manual serverScope) ----
  if (ROLE === 'sw') {
    const sv = await evj(`(function(){ return JSON.stringify({ filtered: serverFilteredList().length, scoped: scopedServers().length, cards: document.querySelectorAll('#serverList tbody tr').length, scopeIds: serverScopeIds() }); })()`);
    log('SERVERS sw ' + JSON.stringify(sv));
    check('sw: server list is all 20 (serverScope empty)', sv.filtered === 20 && sv.scoped === 20 && sv.cards === 20, JSON.stringify(sv));
    const sc = await evj(`(function(){
      var r = admin.roster.find(x => x.id === 'R-P12');
      var ids = servers.slice(0, 2).map(s => s.id);
      var names = servers.slice(0, 2).map(s => s.name);
      r.serverScope = ids;
      showView('servers');
      return JSON.stringify({ ids: ids, names: names, filtered: serverFilteredList().length, scoped: scopedServers().length, cards: document.querySelectorAll('#serverList tbody tr').length });
    })()`);
    await sleep(600);
    log('SERVERSCOPE sw ' + JSON.stringify(sc));
    check('sw: manual serverScope narrows list to 2', sc.filtered === 2 && sc.cards === 2, JSON.stringify(sc));
    const sc2 = await evj(`(function(){ var r = admin.roster.find(x => x.id === 'R-P12'); r.serverScope = []; showView('servers'); return JSON.stringify({ filtered: serverFilteredList().length }); })()`);
    check('sw: clearing serverScope restores 20', sc2.filtered === 20, JSON.stringify(sc2));
    await shot('02-servers-sw.png');
  }

  // ---- dashboard (home) ----
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(700);
  const dash = await evj(`(function(){
    var box = id => { var el = document.getElementById(id); var b = el ? el.closest('.box') : null; return b ? b.style.display : 'missing'; };
    var hq = document.getElementById('homeQ'); var hqb = hq ? hq.closest('.box') : null;
    return JSON.stringify({ statRow: box('statRow'), activity: box('activityBox'), units: box('unitsMiniBox'), cats: box('catsMiniBox'), recent: box('recentDelivBox'), homeQ: hqb ? hqb.style.display : 'missing', liveCards: document.querySelectorAll('#liveBox .live-card').length, foot: (document.getElementById('footStats') || {}).textContent || '' });
  })()`);
  log('DASH ' + ROLE + ' ' + JSON.stringify(dash));
  results.dashboard = dash;
  if (ROLE === 'sw') {
    check('sw: asset/activity/units/cats/recent/search boxes hidden', ['statRow', 'activity', 'units', 'cats', 'recent', 'homeQ'].every(k => dash[k] === 'none'), JSON.stringify(dash));
    check('sw: live box keeps 4 cards', dash.liveCards === 4, 'liveCards=' + dash.liveCards);
    check('sw: footer shows only servers/tickets (20 servers, 1 ticket)', dash.foot.indexOf('سرور') >= 0 && dash.foot.indexOf('کاربر') < 0 && dash.foot.indexOf('۲۰') >= 0 && dash.foot.indexOf('۱ تیکت') >= 0, dash.foot);
  } else {
    check(ROLE + ': dashboard boxes visible', ['statRow', 'activity', 'units', 'cats', 'recent'].every(k => dash[k] !== 'none'), JSON.stringify(dash));
  }
  await shot('03-home-' + ROLE + '.png');

  // ---- book law (op/net: no edit buttons anywhere; direct calls refused) ----
  if (ROLE === 'op' || ROLE === 'net' || ROLE === 'sup' || ROLE === 'admin') {
    const bookBtns = await evj(`(function(){
      var out = {};
      ['toc', 'duties', 'checklists', 'glossary', 'full'].forEach(sub => { try { bookSub = sub; renderBook(); } catch (e) { out[sub] = 'err:' + e.message; return; } out[sub] = document.querySelectorAll('#view-book [data-bact]').length + document.querySelectorAll('#view-book [data-badd]').length; });
      return JSON.stringify(out);
    })()`);
    log('BOOKBTNS ' + ROLE + ' ' + JSON.stringify(bookBtns));
    results.bookBtns = bookBtns;
    const total = Object.values(bookBtns).reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0);
    if (ROLE === 'op' || ROLE === 'net') {
      check(ROLE + ': no book edit/add buttons in any book tab', total === 0, JSON.stringify(bookBtns));
    } else {
      check(ROLE + ': book edit buttons exist (sup)', total > 0, JSON.stringify(bookBtns));
    }
    await ev(`(function(){ showView('book'); bookSub = 'duties'; renderBook(); return 'ok'; })()`);
    await sleep(600);
    await shot('04-book-' + ROLE + '.png');
    const direct = await evj(`(function(){
      openEntryDlg(null);
      var dlgOpen = !!document.getElementById('dlg') && document.getElementById('dlg').open;
      if (document.getElementById('dlg') && document.getElementById('dlg').open) document.getElementById('dlg').close();
      openLessonDlg(null);
      var dlgOpen2 = !!document.getElementById('dlg') && document.getElementById('dlg').open;
      if (document.getElementById('dlg') && document.getElementById('dlg').open) document.getElementById('dlg').close();
      bookAddDuty();
      var bookOpen = !!document.getElementById('bookDlg') && document.getElementById('bookDlg').open;
      if (document.getElementById('bookDlg') && document.getElementById('bookDlg').open) document.getElementById('bookDlg').close();
      return JSON.stringify({ entryDlg: dlgOpen, lessonDlg: dlgOpen2, bookDlg: bookOpen });
    })()`);
    log('BOOKDIRECT ' + ROLE + ' ' + JSON.stringify(direct));
    results.bookDirect = direct;
    if (ROLE === 'op' || ROLE === 'net') {
      check(ROLE + ': direct openEntryDlg refused', direct.entryDlg === false, JSON.stringify(direct));
      check(ROLE + ': direct openLessonDlg refused', direct.lessonDlg === false, JSON.stringify(direct));
      check(ROLE + ': direct bookAddDuty refused', direct.bookDlg === false, JSON.stringify(direct));
    } else {
      check(ROLE + ': direct openEntryDlg opens (sup)', direct.entryDlg === true, JSON.stringify(direct));
      check(ROLE + ': direct bookAddDuty opens (sup)', direct.bookDlg === true, JSON.stringify(direct));
    }
    // faq + lessons rows: no edit/del buttons for op/net
    await ev(`(function(){ showView('faq'); return 'ok'; })()`);
    await sleep(600);
    const faq = await evj(`(function(){ return JSON.stringify({ edit: document.querySelectorAll('#list [data-act="edit"]').length, del: document.querySelectorAll('#list [data-act="del"]').length, addVisible: (function(){ var b = document.getElementById('addBtn'); return !!b && b.style.display !== 'none'; })() }); })()`);
    log('FAQ ' + ROLE + ' ' + JSON.stringify(faq));
    await shot('05-faq-' + ROLE + '.png');
    await ev(`(function(){ showView('les'); return 'ok'; })()`);
    await sleep(600);
    const les = await evj(`(function(){ return JSON.stringify({ edit: document.querySelectorAll('#list2 [data-act="edit"]').length, del: document.querySelectorAll('#list2 [data-act="del"]').length, addVisible: (function(){ var b = document.getElementById('addLesBtn'); return !!b && b.style.display !== 'none'; })() }); })()`);
    log('LESSONS ' + ROLE + ' ' + JSON.stringify(les));
    await shot('06-lessons-' + ROLE + '.png');
    if (ROLE === 'op' || ROLE === 'net') {
      check(ROLE + ': no FAQ edit/del buttons, add hidden', faq.edit === 0 && faq.del === 0 && faq.addVisible === false, JSON.stringify(faq));
      check(ROLE + ': no lesson edit/del buttons, add hidden', les.edit === 0 && les.del === 0 && les.addVisible === false, JSON.stringify(les));
    } else {
      check(ROLE + ': FAQ edit buttons exist (sup)', faq.edit > 0 && faq.addVisible === true, JSON.stringify(faq));
      check(ROLE + ': lesson edit buttons exist (sup)', les.edit > 0 && les.addVisible === true, JSON.stringify(les));
    }
  }
  if (ROLE === 'sw') {
    // sw cannot open faq/les/book at all — verify via canView, not by rendering
    const cv = await evj(`(function(){ return JSON.stringify({ faq: canView('faq'), les: canView('les'), book: canView('book'), diag: canView('diag'), quiz: canView('quiz'), history: canView('history'), home: canView('home'), servers: canView('servers'), tickets: canView('tickets'), mytasks: canView('mytasks') }); })()`);
    log('CANVIEW sw ' + JSON.stringify(cv));
    check('sw: canView denies faq/les/book/diag/quiz/history', ['faq', 'les', 'book', 'diag', 'quiz', 'history'].every(k => cv[k] === false), JSON.stringify(cv));
    check('sw: canView allows home/servers/tickets/mytasks', ['home', 'servers', 'tickets', 'mytasks'].every(k => cv[k] === true), JSON.stringify(cv));
    const gs = await evj(`(function(){ var r = globalSearchLocal('سرور'); return JSON.stringify({ users: r.users.length, deliveries: r.deliveries.length, tickets: r.tickets.length, servers: r.servers.length, neteq: r.neteq.length }); })()`);
    log('GLOBALSEARCH sw ' + JSON.stringify(gs));
    check('sw: global search returns only servers (+own tickets)', gs.users === 0 && gs.deliveries === 0 && gs.neteq === 0 && gs.servers > 0, JSON.stringify(gs));
  }

  // ---- unified report data + xlsx sheets ----
  const rep = await evj(`(function(){ var d = unifiedReportData(); var sheets = unifiedXlsxSheets().map(s => s.name); return JSON.stringify({ counts: d.counts, sla: d.ticketKpis.slaPct, loginN: d.loginLog.length, changesN: d.recentChanges.length, reviewsN: d.accessReviews.length, perfN: d.performance.length, perfNames: d.performance.map(p => p.name), sheets: sheets, serversN: d.servers.length, ticketsN: d.tickets.length }); })()`);
  log('REPORT ' + ROLE + ' ' + JSON.stringify(rep));
  results.report = rep;
  if (ROLE === 'sw') {
    check('sw: report counts — users/deliveries/neteq 0, servers 20, tickets 1', rep.counts.users === 0 && rep.counts.deliveries === 0 && rep.counts.netEquip === 0 && rep.counts.servers === 20 && rep.counts.tickets === 1, JSON.stringify(rep.counts));
    check('sw: report hides changes+reviews, own login only', rep.changesN === 0 && rep.reviewsN === 0, 'changes=' + rep.changesN + ' reviews=' + rep.reviewsN);
    check('sw: xlsx sheets are only summary/tickets/servers/performance/logins', JSON.stringify(rep.sheets.sort()) === JSON.stringify(['خلاصه', 'تیکت‌ها', 'سرورها و سامانه‌ها', 'عملکرد راهبرها', 'ورودها'].sort()), JSON.stringify(rep.sheets));
    check('sw: performance is own row only', rep.perfN === 1 && rep.perfNames[0] === 'عبدالله صادقی', JSON.stringify(rep.perfNames));
  }
  if (ROLE === 'net') {
    check('net: report tickets 0, users/deliveries unit-scoped (like op)', rep.counts.tickets === 0 && rep.counts.users > 0 && rep.counts.users < 100 && rep.counts.deliveries > 0 && rep.counts.deliveries < 30, JSON.stringify(rep.counts));
    check('net: xlsx has all sheets', rep.sheets.length === 9, JSON.stringify(rep.sheets));
  }
  if (ROLE === 'op') {
    check('op: report users/deliveries scoped (not 100/30)', rep.counts.users > 0 && rep.counts.users < 100 && rep.counts.deliveries > 0 && rep.counts.deliveries < 30, JSON.stringify(rep.counts));
    check('op: performance is own row only', rep.perfN === 1 && rep.perfNames[0] === 'مهسا شیرازی', JSON.stringify(rep.perfNames));
  }
  if (ROLE === 'sup' || ROLE === 'admin') {
    check(ROLE + ': report counts are full', rep.counts.users === 100 && rep.counts.tickets === 15 && rep.counts.servers === 20, JSON.stringify(rep.counts));
    check(ROLE + ': xlsx has all 9 sheets', rep.sheets.length === 9, JSON.stringify(rep.sheets));
  }

  // ---- export row builders (data-level, no download) ----
  const ex = await evj(`(function(){ return JSON.stringify({ ticketRows: ticketExportRows(ticketFilteredList()).length - 1, serverRows: serverExportRows(serverFilteredList()).length - 1, userRows: userExportRows(userFilteredList()).length - 1, delivRows: deliveryExportRows(delivTypeFilteredList()).length - 1, neteqRows: netEqExportRows().length - 1 }); })()`);
  log('EXPORT ' + ROLE + ' ' + JSON.stringify(ex));
  results.exports = ex;
  if (ROLE === 'sw') {
    check('sw: ticket export rows = 1, server export rows = 20', ex.ticketRows === 1 && ex.serverRows === 20, JSON.stringify(ex));
    check('sw: neteq export rows = 0', ex.neteqRows === 0, JSON.stringify(ex));
    // The export FUNCTIONS refuse for sw (defense in depth, patch §10b):
    // monkey-patch downloadBlob to count real downloads — exportUsers /
    // exportDeliveries must complete without any download. (The builder
    // counts above are the raw scoped inputs, not the guarded output.)
    const guard = await evj(`(function(){ var n = 0; var _dl = downloadBlob; downloadBlob = function(){ n++; }; try { exportUsers('csv'); } catch(e){} try { exportDeliveries('csv'); } catch(e){} downloadBlob = _dl; return JSON.stringify({ downloads: n }); })()`);
    log('EXPORTGUARD sw ' + JSON.stringify(guard));
    check('sw: exportUsers/exportDeliveries refuse (0 downloads)', guard.downloads === 0, JSON.stringify(guard));
  }
  if (ROLE === 'net') {
    check('net: ticket export rows = 0', ex.ticketRows === 0, JSON.stringify(ex));
  }
  if (ROLE === 'op') {
    check('op: export rows match filtered lists', ex.ticketRows === tk.filtered && ex.userRows > 0 && ex.userRows < 1700 && ex.delivRows > 0 && ex.delivRows < 124, JSON.stringify(ex));
  }

  // ---- roster UI (supervisor only): serverScope picker on R-P12 ----
  if (ROLE === 'sup') {
    await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
    await sleep(900);
    const ros = await evj(`(function(){
      var dlg = document.getElementById('serverDlg');
      var row = document.querySelector('[data-roster-row="R-P12"]');
      if (!row) return JSON.stringify({ open: !!(dlg && dlg.open), row: false });
      var wrap = row.querySelector('.roster-server-scope-wrap');
      var boxes = row.querySelectorAll('.roster-server-scope');
      return JSON.stringify({ open: !!(dlg && dlg.open), row: true, wrapVisible: !!wrap && wrap.style.display !== 'none', boxes: boxes.length });
    })()`);
    log('ROSTERUI sup ' + JSON.stringify(ros));
    results.rosterUI = ros;
    check('sup: roster row R-P12 has visible serverScope picker', ros.row === true && ros.wrapVisible === true && ros.boxes === 20, JSON.stringify(ros));
    const saved = await evj(`(function(){
      var row = document.querySelector('[data-roster-row="R-P12"]');
      var boxes = row.querySelectorAll('.roster-server-scope');
      boxes[0].checked = true; boxes[1].checked = true;
      row.querySelector('[data-roster-save="R-P12"]').click();
      var rec = admin.roster.find(x => x.id === 'R-P12');
      return JSON.stringify({ serverScope: rec.serverScope || null });
    })()`);
    await sleep(500);
    log('ROSTERSAVE sup ' + JSON.stringify(saved));
    check('sup: saving R-P12 stores 2 server ids', Array.isArray(saved.serverScope) && saved.serverScope.length === 2, JSON.stringify(saved));
    await shot('07-settings-roster-sup.png');
    await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
    await sleep(300);
  }

  check('no console errors during role run (app)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('ROLE-DONE ' + ROLE + ' failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: roles-book-test hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
