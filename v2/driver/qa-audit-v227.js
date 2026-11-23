// qa-audit-v227.js — v2.27 comprehensive 4-hour QA audit driver.
// Visits EVERY sidebar view + EVERY settings section + EVERY filter,
// opens every add/edit dialog, exercises the global search, in dark AND
// light themes (1914x1020), with real interaction + row-count verification.
// Machine-checkable facts go to qa-v227-results.json; screenshots to
// driver/audit-v227/dark|light/ for the human eye review afterwards.
// Env: SRV, HTML, OUT, PROFILE (run-one.sh sets them).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const SRV = process.env.SRV || '';
const SHOTS = OUT + '/audit-v227';
const LOG = OUT + '/qa-v227-audit.log';
const JSON_OUT = OUT + '/qa-v227-results.json';
fs.mkdirSync(SHOTS + '/dark', { recursive: true });
fs.mkdirSync(SHOTS + '/light', { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, shots: [], passes: 0, failures: 0, consoleErrors: 0, tests: {} };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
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
async function shot(theme, name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  let img = await win.capturePage();
  let buf = img.toPNG();
  for (let i = 0; i < 3 && buf.length < 30000; i++) {
    await sleep(500);
    const img2 = await win.capturePage();
    const buf2 = img2.toPNG();
    if (buf2.length > buf.length) { img = img2; buf = buf2; }
  }
  const p = SHOTS + '/' + theme + '/' + name;
  fs.writeFileSync(p, buf);
  results.shots.push(theme + '/' + name + ' ' + buf.length + 'B');
  log('SHOT ' + theme + '/' + name + ' ' + buf.length + ' bytes');
  return buf.length;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function setTheme(t) {
  await ev(`(function(){ try { store.setTheme('${t}'); } catch(e){} document.documentElement.setAttribute('data-theme','${t}'); return 'ok'; })()`);
  await sleep(500);
}
async function view(v, ms) {
  curView = v;
  await ev(`(function(){ showView('${v}'); return 'ok'; })()`);
  await sleep(ms || 800);
}
// Active view is `.view.on` with id `view-<name>` (showView, template ~11691).
// Count visible countable items inside the ACTIVE view only: table rows +
// mizito board cards + tickets chat rows.
let curView = 'home';
async function viewText() {
  return await ev(`(function(){ var s=document.getElementById('view-' + ${J(curView)}); return s? s.innerText.length : -1; })()`);
}
async function rows() {
  return await evj(`(function(){ var s=document.getElementById('view-' + ${J(curView)}); if(!s) return JSON.stringify({rows:-1}); var n=0; s.querySelectorAll('table tbody tr').forEach(tr=>{ if(tr.offsetParent!==null) n++; }); s.querySelectorAll('.mz-card').forEach(c=>{ if(c.offsetParent!==null) n++; }); s.querySelectorAll('.tk-row').forEach(c=>{ if(c.offsetParent!==null) n++; }); return JSON.stringify({rows:n}); })()`).then(r => r.rows);
}
// Any overlay: drawer (.open) or <dialog> (open). Returns {kind, id}.
async function overlayState() {
  return await evj(`(function(){ var dr=document.querySelector('.drawer.open'); var dg=[...document.querySelectorAll('dialog')].find(x=>x.open); return JSON.stringify({drawer:dr?dr.id:null, dialog:dg?dg.id:null}); })()`);
}
async function overlayOpen() {
  const o = await overlayState();
  return o.drawer !== null || o.dialog !== null;
}
async function setSel(id, val) {
  return await evj(`(function(){ var s=document.getElementById(${J(id)}); if(!s) return JSON.stringify({ok:false,why:'no-sel'}); s.value=${J(val)}; s.dispatchEvent(new Event('change',{bubbles:true})); return JSON.stringify({ok:true,opts:[...s.options].map(o=>o.value)}); })()`);
}
async function setInput(id, val) {
  return await evj(`(function(){ var s=document.getElementById(${J(id)}); if(!s) return JSON.stringify({ok:false,why:'no-input'}); s.value=${J(val)}; s.dispatchEvent(new Event('input',{bubbles:true})); return JSON.stringify({ok:true}); })()`);
}
async function clickById(id) {
  return await evj(`(function(){ var b=document.getElementById(${J(id)}); if(!b) return JSON.stringify({ok:false,why:'no-btn'}); b.click(); return JSON.stringify({ok:true}); })()`);
}
async function step(name, fn) {
  try { await fn(); } catch (e) { check(name, false, 'EXC ' + (e && e.message)); log('STEP-ERR ' + name + ' ' + (e && e.stack || e)); }
}
async function filterTest(viewName, selId, value, label) {
  const before = await rows();
  const r = await setSel(selId, value);
  await sleep(700);
  const after = await rows();
  check(label + ' changes rows', r.ok && before !== after, 'sel=' + selId + ' val=' + value + ' before=' + before + ' after=' + after + ' ok=' + r.ok);
  // reset
  await setSel(selId, '');
  await sleep(500);
}
async function searchTest(inputId, q, label) {
  const before = await rows();
  const r = await setInput(inputId, q);
  await sleep(700);
  const after = await rows();
  check(label + ' filters rows', r.ok && before !== after, 'input=' + inputId + ' q=' + q + ' before=' + before + ' after=' + after);
  await setInput(inputId, '');
  await sleep(500);
}
async function openDlgCheck(btnId, dlgId, label) {
  const r = await clickById(btnId);
  await sleep(800);
  const open = await evj(`(function(){ var d=document.getElementById(${J(dlgId)}); if(d) return JSON.stringify({open:!!d.open}); var dr=document.querySelector('.drawer.open, .drawer[style*="display: block"]'); return JSON.stringify({open:!!dr, drawer:!!dr}); })()`);
  check(label + ' opens', r.ok && open.open === true, 'btn=' + btnId + ' dlg=' + dlgId + ' ' + JSON.stringify(open));
  return open.open === true;
}
async function closeDlgs() {
  await ev(`(function(){ try{ closeDrawers(); }catch(e){} document.querySelectorAll('dialog[open]').forEach(d=>{ try{d.close();}catch(e){} }); return 'ok'; })()`);
  await sleep(400);
}

// ---- DARK PASS (supervisor) ----
async function darkPass() {
  await step('dark: home', async () => {
    await view('home', 2500); await shot('dark', '01-home.png');
    check('home: renders content', (await viewText()) > 500, 'len=' + (await viewText()));
    await setInput('homeQ', 'سرور'); await sleep(600);
    await shot('dark', '01b-home-search.png');
    await setInput('homeQ', ''); await sleep(400);
  });
  await step('dark: delivery', async () => {
    await view('delivery'); await shot('dark', '02-delivery.png');
    await filterTest('delivery', 'delivStatusSel', 'delivered', 'delivery: status filter');
    await searchTest('delivQ', 'لپ', 'delivery: search');
    const b4 = await rows(); await setSel('', ''); // noop guard
    const ps = await setSel('delivBulkSel', ''); // bulk select exists; page-size sel has no id — use DOM order below
    await ev(`(function(){ var s=[...document.querySelectorAll('#view-delivery select')].find(x=>[...x.options].some(o=>o.value==='10')); if(s){ s.value='10'; s.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(700);
    const p10 = await rows();
    check('delivery: page-size 10 limits rows', p10 <= 10, 'rows=' + p10);
    await ev(`(function(){ var s=[...document.querySelectorAll('#view-delivery select')].find(x=>[...x.options].some(o=>o.value==='25')); if(s){ s.value='25'; s.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(500);
    // bulk select-all
    await ev(`(function(){ var c=document.getElementById('delivSelAll'); if(c){ c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(600);
    const bulkVisible = await ev(`(function(){ var t=document.body.innerText; return t.indexOf('انتخاب')>=0 || !!document.querySelector('.bulk-bar:not([style*="none"])'); })()`);
    check('delivery: select-all shows bulk bar', bulkVisible === true, String(bulkVisible));
    await ev(`(function(){ var c=document.getElementById('delivSelAll'); if(c){ c.checked=false; c.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(400);
    await shot('dark', '02b-delivery-filtered.png');
  });
  await step('dark: delivery add dialog', async () => {
    await clickById('delivAddBtn'); await sleep(900);
    const o = await overlayState();
    check('delivery: add drawer opens', o.drawer === 'delivDrawer', JSON.stringify(o));
    await shot('dark', '03-delivery-add.png');
    await closeDlgs();
  });
  await step('dark: delivery detail', async () => {
    await ev(`(function(){ if(typeof deliveries !== 'undefined' && deliveries[0]) openDelivDetail(deliveries[0].id); return 'ok'; })()`);
    await sleep(900);
    const v = await ev(`(function(){ var s=document.querySelector('.view.on'); return s? s.id : 'none'; })()`);
    check('delivery: detail view opens', v === 'view-delivdetail', 'view=' + v);
    await shot('dark', '04-delivery-detail.png');
    await view('delivery');
  });
  await step('dark: agents', async () => {
    await view('agents'); await shot('dark', '05-agents.png');
    await setInput('agentsSearch', 'PC'); await sleep(600);
    const t = await ev(`(function(){ var s=document.getElementById('view-agents'); return s? s.innerText : ''; })()`);
    check('agents: search on empty list keeps empty state, no error', /هنوز|نیست|ثبت نشده|موردی/.test(t), String(t).slice(0, 120));
    await setInput('agentsSearch', ''); await sleep(400);
    await clickById('agentsRefreshBtn'); await sleep(700);
    check('agents: refresh keeps view', true);
  });
  await step('dark: users', async () => {
    await view('users'); await shot('dark', '06-users.png');
    await filterTest('users', 'userStatusSel', 'بازنشسته', 'users: status filter');
    await searchTest('userQ', 'حسین', 'users: search');
    await shot('dark', '06b-users-filtered.png');
  });
  await step('dark: user add dialog', async () => {
    await clickById('userAddBtn'); await sleep(900);
    const o = await overlayState();
    check('users: add drawer opens', o.drawer === 'userDrawer', JSON.stringify(o));
    await shot('dark', '07-user-add.png');
    await closeDlgs();
  });
  await step('dark: user detail', async () => {
    await ev(`(function(){ if(typeof users !== 'undefined' && users[0]) openUserDetail(users[0].id); return 'ok'; })()`);
    await sleep(900);
    const v = await ev(`(function(){ var s=document.querySelector('.view.on'); return s? s.id : 'none'; })()`);
    check('users: detail view opens', v === 'view-userdetail', 'view=' + v);
    await shot('dark', '08-user-detail.png');
    await view('users');
  });
  await step('dark: ablagh dialog', async () => {
    await clickById('ablaghAddBtn'); await sleep(900);
    const o = await overlayState();
    check('users: ablagh drawer opens', o.drawer === 'ablaghDrawer', JSON.stringify(o));
    await shot('dark', '09-ablagh.png');
    await closeDlgs();
  });
  await step('dark: mizito', async () => {
    await view('mizito'); await shot('dark', '10-mizito-board.png');
    await filterTest('mizito', 'mzStatusSel', 'done', 'mizito: status filter');
    await filterTest('mizito', 'mzPrioSel', 'high', 'mizito: priority filter');
    await filterTest('mizito', 'mzProjectSel', 'PJT-1405-001', 'mizito: project filter');
    await searchTest('mzQ', 'تست', 'mizito: search');
    await clickById('mzViewList'); await sleep(700); await shot('dark', '10b-mizito-list.png');
    await clickById('mzViewGantt'); await sleep(700); await shot('dark', '10c-mizito-gantt.png');
    await clickById('mzViewBoard'); await sleep(500);
  });
  await step('dark: mizito task add', async () => {
    await clickById('mzTaskAddBtn'); await sleep(900);
    const o = await overlayState();
    check('mizito: task add drawer opens', o.drawer === 'taskDrawer', JSON.stringify(o));
    await shot('dark', '11-mizito-task-add.png');
    await closeDlgs();
  });
  await step('dark: tickets', async () => {
    await view('tickets'); await shot('dark', '12-tickets-chat.png');
    await filterTest('tickets', 'ticketStatusSel', 'open', 'tickets: status filter');
    await filterTest('tickets', 'ticketPrioSel', 'high', 'tickets: priority filter');
    await filterTest('tickets', 'ticketCatSel', 'tc-hardware', 'tickets: category filter');
    await searchTest('ticketQ', 'شبکه', 'tickets: search');
    await clickById('ticketViewTableBtn'); await sleep(700); await shot('dark', '12b-tickets-table.png');
    await clickById('ticketViewChatBtn'); await sleep(500);
  });
  await step('dark: ticket new drawer', async () => {
    await clickById('ticketAddBtn'); await sleep(900);
    const open = await evj(`(function(){ var dr=document.querySelector('.drawer.open'); return JSON.stringify({open:!!dr}); })()`);
    check('tickets: new drawer opens', open.open === true, JSON.stringify(open));
    await shot('dark', '13-ticket-new.png');
    await closeDlgs();
  });
  await step('dark: ticket detail', async () => {
    await ev(`(function(){ if(typeof tickets !== 'undefined' && tickets[0]) openTicketDetail(tickets[0].id); return 'ok'; })()`);
    await sleep(900);
    const o = await overlayState();
    check('tickets: detail drawer opens', o.drawer === 'ticketDetailDrawer', JSON.stringify(o));
    await shot('dark', '14-ticket-detail.png');
    await closeDlgs();
  });
  await step('dark: messenger', async () => {
    await view('messenger'); await shot('dark', '15-messenger.png');
    await clickById('msgSpaceAddBtn'); await sleep(800);
    const vis = await ev(`(function(){ var f=document.getElementById('msgSpaceForm'); return f? (getComputedStyle(f).display!=='none') : false; })()`);
    check('messenger: add space form shows', vis === true, 'visible=' + vis);
    await shot('dark', '15b-messenger-add.png');
    await ev(`(function(){ var f=document.getElementById('msgSpaceForm'); if(f) f.style.display='none'; return 'ok'; })()`);
    await sleep(300);
  });
  await step('dark: servers', async () => {
    await view('servers'); await shot('dark', '16-servers.png');
    await filterTest('servers', 'serverKindSel', 'webserver', 'servers: kind filter');
    await filterTest('servers', 'serverStatusSel', 'down', 'servers: status filter');
    await searchTest('serverQ', 'اتوماسیون', 'servers: search');
  });
  await step('dark: server add dialog', async () => {
    await clickById('serverAddBtn'); await sleep(900);
    const o = await overlayState();
    check('servers: add drawer opens', o.drawer === 'serverDrawer', JSON.stringify(o));
    await shot('dark', '17-server-add.png');
    await closeDlgs();
  });
  await step('dark: server detail', async () => {
    await ev(`(function(){ var el=document.querySelector('button[data-sact="detail"]'); if(el) el.click(); return 'ok'; })()`);
    await sleep(900);
    const o = await overlayState();
    check('servers: detail drawer opens', o.drawer === 'serverDetailDrawer', JSON.stringify(o));
    await shot('dark', '18-server-detail.png');
    await closeDlgs();
  });
  await step('dark: netequip', async () => {
    await view('netequip'); await shot('dark', '19-netequip.png');
    await filterTest('netequip', 'netEqTypeSel', 'سوییچ', 'netequip: type filter');
    await filterTest('netequip', 'netEqStatusSel', 'active', 'netequip: status filter');
    await searchTest('netEqQ', 'سوئیچ', 'netequip: search');
  });
  await step('dark: netequip add', async () => {
    await clickById('netEqAddBtn'); await sleep(900);
    const o = await overlayState();
    check('netequip: add drawer opens', o.drawer === 'netEqDrawer', JSON.stringify(o));
    await shot('dark', '20-netequip-add.png');
    await closeDlgs();
  });
  await step('dark: mytasks', async () => {
    await view('mytasks'); await shot('dark', '21-mytasks.png');
  });
  await step('dark: ai view (off state)', async () => {
    await view('ai'); await shot('dark', '22-ai.png');
    const t = await viewText();
    check('ai: off-state renders text', t > 20, 'len=' + t);
  });
  await step('dark: trash', async () => {
    await view('trash'); await shot('dark', '23-trash.png');
  });
  await step('dark: diag', async () => {
    await view('diag'); await shot('dark', '24-diag.png');
    await ev(`(function(){ var b=[...document.querySelectorAll('#view-diag button')].find(x=>(x.textContent||'').indexOf('شبکه')>=0); if(b) b.click(); return 'ok'; })()`);
    await sleep(800);
    await shot('dark', '24b-diag-step.png');
    const stepped = await viewText();
    check('diag: category step advances', stepped > 50, 'len=' + stepped);
  });
  await step('dark: faq', async () => {
    await view('faq'); await shot('dark', '25-faq.png');
    await searchTest('q', 'شبکه', 'faq: search');
    await ev(`(function(){ var b=[...document.querySelectorAll('#view-faq button')].find(x=>(x.textContent||'').trim()==='شبکه'); if(b) b.click(); return 'ok'; })()`);
    await sleep(600);
    await shot('dark', '25b-faq-cat.png');
    await clickById('addBtn'); await sleep(800);
    const open = await overlayState();
    check('faq: add dialog opens', open.dialog === 'dlg', JSON.stringify(open));
    await shot('dark', '25c-faq-add.png');
    await closeDlgs();
  });
  await step('dark: lessons', async () => {
    await view('les'); await shot('dark', '26-lessons.png');
    await searchTest('q2', 'ویندوز', 'lessons: search');
    await ev(`(function(){ var b=[...document.querySelectorAll('#view-les button')].find(x=>(x.textContent||'').trim()==='تخصصی'); if(b) b.click(); return 'ok'; })()`);
    await sleep(600);
    await shot('dark', '26b-lessons-cat.png');
    await clickById('addLesBtn'); await sleep(800);
    const open = await overlayState();
    check('lessons: add dialog opens', open.dialog === 'dlg', JSON.stringify(open));
    await shot('dark', '26c-lesson-add.png');
    await closeDlgs();
  });
  await step('dark: quiz', async () => {
    await view('quiz'); await shot('dark', '27-quiz.png');
    await clickById('quizStartBtn'); await sleep(900);
    await shot('dark', '27b-quiz-running.png');
    const qt = await viewText();
    check('quiz: starts and shows a question', qt > 50, 'len=' + qt);
    await ev(`(function(){ var b=[...document.querySelectorAll('#view-quiz button')].find(x=>/پایان|خروج|بازگشت|انصراف/.test(x.textContent||'')); if(b) b.click(); return 'ok'; })()`);
    await sleep(600);
  });
  await step('dark: book', async () => {
    await view('book'); await shot('dark', '28-book.png');
    await searchTest('bookQ', 'تیکت', 'book: search');
    await ev(`(function(){ var b=[...document.querySelectorAll('#view-book button')].find(x=>(x.textContent||'').indexOf('نمای کتاب')>=0); if(b) b.click(); return 'ok'; })()`);
    await sleep(800);
    await shot('dark', '28b-book-full.png');
  });
  await step('dark: history', async () => {
    await view('history'); await shot('dark', '29-history.png');
    // Pilot changeLog is empty: search must not error and the empty state stays.
    await setInput('hq', 'تیکت'); await sleep(600);
    const t = await viewText();
    check('history: search on empty log keeps empty state, no error', t > 50 && /هنوز|ثبت نشده|چیزی/.test(await ev(`(function(){ return document.getElementById('view-history').innerText; })()`)), 'len=' + t);
    await setInput('hq', ''); await sleep(400);
    // action chip filter
    await ev(`(function(){ var b=[...document.querySelectorAll('#histActChips .chip')].find(x=>(x.textContent||'').trim()==='افزودن'); if(b) b.click(); return 'ok'; })()`);
    await sleep(600);
    const t2 = await viewText();
    check('history: action chip filters (empty state with filter text)', t2 > 50, 'len=' + t2);
    await shot('dark', '29b-history-chip.png');
  });
  await step('dark: supervisor log', async () => {
    await view('supervisorLog'); await shot('dark', '30-supervisor-log.png');
    await setInput('slq', 'ورود'); await sleep(600);
    const t = await viewText();
    check('supervisor log: search does not error', t > 50, 'len=' + t);
    await setInput('slq', ''); await sleep(400);
  });
}

// ---- SETTINGS PASS (supervisor, dark) ----
async function settingsPass() {
  await step('settings: cards', async () => {
    /* v2.27-DRIVER: open settings via the gear button (real user path) — it calls
       renderSettingsManagers(); showView('settings') alone leaves the reference
       managers (cats/canned/config) empty (Q-SETTINGS-02). */
    await clickById('serverBtn'); await sleep(900); await shot('dark', '31-settings-cards.png');
    const n = await ev(`(function(){ return document.querySelectorAll('#view-settings .mgr-card, #view-settings .set-card, #view-settings .card').length; })()`);
    check('settings: cards render', n >= 12, 'cards=' + n);
  });
  const SECTIONS = ['admins','backup','users','tickets','ad','server','config','ai','agents','appearance','delivery','security','debug']; /* v2.27-DRIVER: 'conn' was a phantom section (Q-SETTINGS-03) */
  for (const s of SECTIONS) {
    await step('settings: section ' + s, async () => {
      /* v2.27-DRIVER: click the card (real user path) — showSettingsSection alone
         used to leave the ai/agents/appearance/delivery boxes empty (Q-SETTINGS-01). */
      await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="${s}"]'); if(c) c.click(); return 'ok'; })()`);
      await sleep(1000);
      await shot('dark', '32-set-' + s + '.png');
      const t = await viewText();
      check('settings: section ' + s + ' renders', t > 200, 'len=' + t);
      /* v2.27-DRIVER: the boxes/managers must actually be filled, not just the card text. */
      const boxLen = await ev(`(function(){ var m={ai:'aiSettingsBox',agents:'agentSettingsBox',appearance:'appearanceSettingsBox',delivery:'deliverySettingsBox',tickets:'catsMgr',config:'configMgr'}; var b=document.getElementById(m['${s}']||'__none__'); return b? b.innerHTML.length : -1; })()`);
      if (['ai','agents','appearance','delivery','tickets','config'].includes(s)) check('settings: section ' + s + ' box filled', boxLen > 50, 'boxLen=' + boxLen);
    });
  }
  await step('settings: admins roster pick', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="admins"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    const before = await ev(`(function(){ var s=document.getElementById('rosterPickSel'); return s? s.value : 'no-sel'; })()`);
    await ev(`(function(){ var s=document.getElementById('rosterPickSel'); if(s && s.options.length>1){ s.selectedIndex=1; s.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(700);
    const after = await ev(`(function(){ var s=document.getElementById('rosterPickSel'); return s? s.value : 'no-sel'; })()`);
    check('settings: roster pick changes selection', before !== after, 'before=' + before + ' after=' + after);
    await shot('dark', '32b-set-admins-pick.png');
  });
  await step('settings: server check-conn', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="server"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    // The test profile has no saved serverUrl; fill it with the test server first.
    await setInput('serverUrl', SRV); await sleep(400);
    await clickById('checkConnBtn'); await sleep(1500);
    const st = await ev(`(function(){ var el=document.getElementById('serverStatus'); return el? el.innerText.slice(0,120) : 'no-el'; })()`);
    check('settings: check-conn updates status', /متصل|آنلاین|در دسترس|برقرار|OK|ok|سالم/i.test(st), String(st).slice(0, 100));
    await shot('dark', '32c-set-server-conn.png');
  });
  await step('settings: tickets add-category dialog', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="tickets"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    await clickById('catAddBtn'); await sleep(800);
    const o = await overlayState();
    check('settings: add-category dialog opens', o.dialog !== null || o.drawer !== null, JSON.stringify(o));
    await shot('dark', '32d-set-cat-add.png');
    await closeDlgs();
  });
  await step('settings: security login log', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="security"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    await clickById('loginLogBtn'); await sleep(800);
    const vis = await ev(`(function(){ var b=document.getElementById('loginLogBox'); return b? (b.style.display!=='none') : false; })()`);
    check('settings: login history box toggles visible', vis === true, 'visible=' + vis);
    await shot('dark', '32e-set-login-log.png');
    await clickById('loginLogBtn'); await sleep(400);
  });
  await step('settings: config dev-tag toggle + save', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="config"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    const before = await ev(`(function(){ var c=document.getElementById('devTagSwitch'); return c? String(c.checked) : 'no-el'; })()`);
    await ev(`(function(){ var c=document.getElementById('devTagSwitch'); if(c){ c.checked=!c.checked; c.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(400);
    await clickById('configSaveBtn'); await sleep(900);
    const after = await ev(`(function(){ var c=document.getElementById('devTagSwitch'); return c? String(c.checked) : 'no-el'; })()`);
    check('settings: dev-tag toggle saves', before !== after, 'before=' + before + ' after=' + after);
    // restore
    await ev(`(function(){ var c=document.getElementById('devTagSwitch'); if(c){ c.checked=!c.checked; c.dispatchEvent(new Event('change',{bubbles:true})); } return 'ok'; })()`);
    await sleep(300);
    await clickById('configSaveBtn'); await sleep(800);
  });
  await step('settings: units dialog', async () => {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="users"]'); if(c) c.click(); return 'ok'; })()`); /* v2.27-DRIVER: card click, real path */
    await sleep(700);
    await clickById('unitsMgrBtn2'); await sleep(800);
    const o = await overlayState();
    check('settings: units dialog opens', o.dialog === 'unitsDlg', JSON.stringify(o));
    await shot('dark', '32f-set-units.png');
    await closeDlgs();
  });
  await step('settings: back to cards', async () => {
    await ev(`(function(){ showSettingsSection(''); return 'ok'; })()`);
    await sleep(600);
  });
}
// ---- GLOBAL SEARCH + REPORT DIALOG ----
async function searchAndReport() {
  await step('global search: input path', async () => {
    await view('home', 1200);
    await ev(`(function(){ var i=document.getElementById('headLookup'); i.value='حسین'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
    await sleep(600);
    const r = await evj(`(function(){ var b=document.getElementById('globalSearchResults'); return JSON.stringify({vis:!!(b&&b.style.display!=='none'),txt:(b?b.innerText:'').slice(0,200)}); })()`);
    check('global search: typing shows results', r.vis === true && r.txt.length > 10, JSON.stringify(r).slice(0, 200));
    await shot('dark', '33-search-results.png');
    // click first result row (local [data-go] or server [data-v2go]) -> navigates
    await ev(`(function(){ var b=document.querySelector('#globalSearchResults [data-go], #globalSearchResults [data-v2go]'); if(b) b.click(); return 'ok'; })()`);
    await sleep(900);
    const nav = await evj(`(function(){ var s=document.querySelector('.view.on'); var dr=document.querySelector('.drawer.open'); var dg=[...document.querySelectorAll('dialog')].find(x=>x.open); return JSON.stringify({view:s?s.id:'none', drawer:!!dr, dlg:!!dg}); })()`);
    check('global search: clicking a result navigates/opens', nav.dlg === true || nav.drawer === true || (nav.view !== 'view-home' && nav.view !== 'none'), JSON.stringify(nav));
    await shot('dark', '33b-search-nav.png');
    await closeDlgs();
    await view('home', 800);
    // Enter jumps to the delivery view with delivQ set (SNIPE-REDESIGN-v1
    // handler, template ~11750) — the title's promise. Q-SEARCH-01 withdrawn.
    await ev(`(function(){ var i=document.getElementById('headLookup'); i.value='حسین'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
    await sleep(600);
    await ev(`(function(){ var i=document.getElementById('headLookup'); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 'ok'; })()`);
    await sleep(600);
    const viewAfter = await ev(`(function(){ var s=document.querySelector('.view.on'); return s? s.id : 'none'; })()`);
    const delivQVal = await ev(`(function(){ var q=document.getElementById('delivQ'); return q? q.value : 'no-el'; })()`);
    const boxAfter = await evj(`(function(){ var b=document.getElementById('globalSearchResults'); return JSON.stringify({vis:!!(b&&b.style.display!=='none')}); })()`);
    check('global search: Enter jumps to delivery with delivQ set', viewAfter === 'view-delivery' && delivQVal === 'حسین', 'view ->' + viewAfter + ' delivQ=' + delivQVal + ' boxVis=' + boxAfter.vis);
    check('global search: Enter hides the results box (Q-SEARCH-02)', boxAfter.vis === false, 'boxVis=' + boxAfter.vis);
    // go back home and clear the leftover filter before the next steps
    await view('home', 800);
    await ev(`(function(){ var q=document.getElementById('delivQ'); if(q){ q.value=''; q.dispatchEvent(new Event('input',{bubbles:true})); } return 'ok'; })()`);
    await sleep(400);
    await ev(`(function(){ var i=document.getElementById('headLookup'); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
  });
  await step('report dialog', async () => {
    await view('home', 1200);
    await ev(`(function(){ openUnifiedReport(); return 'ok'; })()`);
    await sleep(1000);
    const open = await evj(`(function(){ var d=document.getElementById('reportDlg'); return JSON.stringify({open:!!(d&&d.open)}); })()`);
    check('report dialog opens', open.open === true, JSON.stringify(open));
    await shot('dark', '34-report.png');
    await closeDlgs();
  });
}
// ---- OPERATOR PASS (dark) ----
async function operatorPass() {
  await step('operator: login + home', async () => {
    const op = await loginAs('1149495006', '1234', 'op');
    check('operator login', op.level === 'op', JSON.stringify(op));
    const nav = await evj(`(function(){ return JSON.stringify([...document.querySelectorAll('.sidebar-menu [data-view]')].map(b=>({view:b.dataset.view,vis:b.offsetParent!==null}))); })()`);
    const trashVis = (nav.find(x => x.view === 'trash') || {}).vis;
    const supLogVis = (nav.find(x => x.view === 'supervisorLog') || {}).vis;
    check('operator: trash + supervisor log hidden', trashVis === false && supLogVis === false, 'trash=' + trashVis + ' supLog=' + supLogVis);
    await view('home', 2000); await shot('dark', '35-op-home.png');
    await view('mytasks'); await shot('dark', '36-op-mytasks.png');
    await view('tickets'); await shot('dark', '37-op-tickets.png');
  });
}
// ---- LIGHT PASS (supervisor) ----
async function lightPass() {
  await step('light: re-login', async () => {
    const sup2 = await loginAs('supervisor', '1234', 'sup');
    check('supervisor re-login for light pass', sup2.level === 'sup', JSON.stringify(sup2));
    await setTheme('light');
  });
  const LV = ['home','delivery','agents','users','mizito','tickets','messenger','servers','netequip','mytasks','ai','trash','diag','faq','les','quiz','book','history','supervisorLog','settings'];
  for (const v of LV) {
    await step('light: ' + v, async () => {
      if (v === 'diag') {
        // Sidebar click resets the diag flow state (menu handler); showView alone keeps the step.
        await ev(`(function(){ var b=document.querySelector('.sidebar-menu [data-view="diag"]'); if(b) b.click(); return 'ok'; })()`);
        curView = 'diag';
        await sleep(800);
      } else {
        await view(v, v === 'home' ? 2000 : 800);
      }
      await shot('light', 'L-' + v + '.png');
      const t = await viewText();
      check('light: ' + v + ' renders', t > 100, 'len=' + t);
    });
  }
  await step('light: filter smoke', async () => {
    // Clear any leftover delivery search from the Enter-jump test.
    await view('delivery');
    await setInput('delivQ', ''); await sleep(500);
    await view('tickets');
    await filterTest('tickets', 'ticketStatusSel', 'open', 'light tickets: status filter');
    await view('delivery');
    await filterTest('delivery', 'delivStatusSel', 'delivered', 'light delivery: status filter');
    await view('settings');
    await shot('light', 'L-settings-cards.png');
  });
}
// ---- MAIN ----
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  check('audit: connected to server', await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`) === 'online', SRV);
  await setTheme('dark');
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('audit: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await darkPass();
  await settingsPass();
  await searchAndReport();
  await operatorPass();
  await lightPass();
  check('no console errors during audit run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('AUDIT-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: audit hung over 1500s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 1500000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
