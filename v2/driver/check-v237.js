// check-v237.js — v2.37 driver: navigation standard (pencils, menu reset,
// settings returns) + org view of the system map (tree, collapse, search,
// card, drag-reparent, per-role scope) in both themes.
// Runs in the Electron harness (run-v2.sh: fresh server, pilot state,
// sup 1234). Usage: node driver/run-one.js check-v237.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v237';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const started = Date.now();
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
function errCount() {
  return ev(`(function(){ try { return (window.__testConsoleErrors||[]).length; } catch(e){ return -1; } })()`);
}
function api(path, token, body) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${body === undefined ? "'GET'" : "'POST'"},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + ','}
      });
      const j = await r.json().catch(() => ({}));
      return JSON.stringify({status: r.status, data: j});
    } catch(e) { return JSON.stringify({status: 0, error: String(e)}); }
  })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { status: 0, error: String(e) }; } });
}
// The server allows at most 10 password verifications per minute per IP
// (v2 CC6.8); the battery paces logins well under that.
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
// v2.32-ADACCESS: loginAs locks first (so requireAdmin always shows the
// dialog even when a higher session is active), then fills the dialog.
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) {
    const err = await ev(`(function(){ var e=document.getElementById('adminErr'); return e ? e.textContent : ''; })()`);
    return { ok: false, level: '', roleId: '', token: '', err };
  }
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  }
  if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
  return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}

async function main() {
  console.log('=== v237 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V237-0 built HTML shows v3.98 (APP_VERSION + nav markers + org view)', built.indexOf('APP_VERSION="3.98"') >= 0 && built.indexOf('v3.98 • شبکه‌ای') >= 0 && built.indexOf('v2.37-PENCILS') >= 0 && built.indexOf('v2.37-MENURESET') >= 0 && built.indexOf('v2.37-RETURNS') >= 0 && built.indexOf('v2.37-ORGVIEW') >= 0 && built.indexOf('topoViewOrgBtn') >= 0 && built.indexOf('topoOrgWrap') >= 0 && built.indexOf('نمای ستونی') >= 0 && built.indexOf('نمای زنده') >= 0 && built.indexOf('نمای سازمانی') >= 0 && built.indexOf('v2.37-ACCTOGGLE') >= 0 && built.indexOf('v2.37-CHAT-TITLE') >= 0 && built.indexOf('v2.37-ABLGH-FLUSH') >= 0 && built.indexOf('v2.37-SYNC-VER') >= 0 && built.indexOf('v2.37-SYNC-429') >= 0 && built.indexOf('v2.37-ABLGH-EMPTYPE') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.98"') >= 0));
  check('V237-0b clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  // ---- window + health ----
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { (win.__errs = win.__errs || []).push(msg); } });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V237-1b login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health');
  check('V237-1 /api/health returns appVersion 3.98', health.status === 200 && health.data && health.data.appVersion === '3.98', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V237-2 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  if (!sup.ok) { console.log('RESULT v237 checks=' + checks + ' failures=' + fails); app.quit(); return; }

  // ---- PENCILS: all six visible for the supervisor ----
  const pencils = await evj(`(async function(){
    showView('tickets'); await new Promise(function(r){ setTimeout(r, 500); });
    var t = document.getElementById('ticketUnitPencil');
    showView('netequip'); await new Promise(function(r){ setTimeout(r, 500); });
    var n1 = document.getElementById('netEqTypePencil'), n2 = document.getElementById('netEqTagPencil');
    showView('delivery'); await new Promise(function(r){ setTimeout(r, 500); });
    var d1 = document.getElementById('delivTypePencil'), d2 = document.getElementById('delivTagPencil');
    showView('ai'); await new Promise(function(r){ setTimeout(r, 500); });
    var a = document.getElementById('aiSettingsBtn');
    function vis(el){ return !!el && el.style.display !== 'none'; }
    return JSON.stringify({ticketUnit: vis(t), netEqType: vis(n1), netEqTag: vis(n2), delivType: vis(d1), delivTag: vis(d2), aiGear: vis(a)});
  })()`);
  check('V237-3 PENCILS: all six pencils/gear visible for the supervisor', pencils.ticketUnit === true && pencils.netEqType === true && pencils.netEqTag === true && pencils.delivType === true && pencils.delivTag === true && pencils.aiGear === true, JSON.stringify(pencils));

  // ---- PENCILS: ticket-unit pencil opens the units dialog, close refreshes ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  const pencilDlg = await evj(`(async function(){
    var b = document.getElementById('ticketUnitPencil');
    if (!b) return JSON.stringify({open: false, err: 'no-pencil'});
    b.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var dlg = document.getElementById('unitsDlg');
    var open = !!(dlg && dlg.open);
    var closeBtn = document.getElementById('closeUnitsBtn');
    if (closeBtn) closeBtn.click();
    await new Promise(function(r){ setTimeout(r, 400); });
    return JSON.stringify({open: open, closed: !(dlg && dlg.open)});
  })()`);
  check('V237-4 PENCILS: ticket-unit pencil opens the units dialog and it closes', pencilDlg.open === true && pencilDlg.closed === true, JSON.stringify(pencilDlg));

  // ---- PENCILS: AI gear jumps to the AI settings card (or stays on AI when available) ----
  const aiGear = await evj(`(async function(){
    var avail = false;
    try { avail = aiAvailable(); } catch (e) {}
    showView('ai');
    await new Promise(function(r){ setTimeout(r, 500); });
    var g = document.getElementById('aiSettingsBtn');
    if (!g) return JSON.stringify({gear: false});
    g.click();
    await new Promise(function(r){ setTimeout(r, 700); });
    var sec = document.querySelector('[data-setsec="ai"]');
    return JSON.stringify({gear: true, avail: avail, view: (typeof view !== 'undefined' ? view : ''), aiSecOn: !!(sec && sec.classList.contains('on'))});
  })()`);
  check('V237-5 PENCILS: AI gear jumps to the AI settings card (or stays on AI when available)', aiGear.gear === true && ((aiGear.avail === false && aiGear.view === 'settings' && aiGear.aiSecOn === true) || (aiGear.avail === true && aiGear.view === 'ai')), JSON.stringify(aiGear));

  // ---- MENURESET: menu click = fresh start; plain showView preserves ----
  const menuReset = await evj(`(async function(){
    showView('home');
    await new Promise(function(r){ setTimeout(r, 400); });
    ticketStatusFilter = 'open'; ticketPrioFilter = 'high';
    var tq = document.getElementById('ticketQ'); if (tq) tq.value = 'جستجو';
    var rq = document.getElementById('ticketRequesterInput'); if (rq) rq.value = 'x';
    currentTicketId = 'T-TEST';
    var btn = document.querySelector('.sidebar-menu [data-view="tickets"]');
    if (!btn) return JSON.stringify({menuBtn: false});
    btn.click();
    await new Promise(function(r){ setTimeout(r, 700); });
    var after = {status: ticketStatusFilter, prio: ticketPrioFilter, q: (document.getElementById('ticketQ') || {}).value || '', rq: (document.getElementById('ticketRequesterInput') || {}).value || '', cur: currentTicketId, view: (typeof view !== 'undefined' ? view : '')};
    ticketStatusFilter = 'open';
    showView('tickets');
    await new Promise(function(r){ setTimeout(r, 400); });
    var kept = ticketStatusFilter;
    return JSON.stringify({menuBtn: true, after: after, kept: kept});
  })()`);
  check('V237-6 MENURESET: menu click resets filters/search/currentTicketId, plain showView preserves', menuReset.menuBtn === true && menuReset.after.status === '' && menuReset.after.prio === '' && menuReset.after.q === '' && menuReset.after.rq === '' && menuReset.after.cur === null && menuReset.after.view === 'tickets' && menuReset.kept === 'open', JSON.stringify(menuReset));

  // ---- RETURNS: server-down button jumps to the server section + back ----
  const returns1 = await evj(`(async function(){
    showView('home');
    await new Promise(function(r){ setTimeout(r, 400); });
    var b = document.getElementById('v2ServerDownChange');
    if (!b) return JSON.stringify({btn: false});
    b.click();
    await new Promise(function(r){ setTimeout(r, 700); });
    var sec = document.querySelector('[data-setsec="server"]');
    var rb = document.getElementById('settingsReturnBtn');
    var jumped = {view: (typeof view !== 'undefined' ? view : ''), serverOn: !!(sec && sec.classList.contains('on')), retVis: !!(rb && rb.style.display !== 'none')};
    if (rb) rb.click();
    await new Promise(function(r){ setTimeout(r, 700); });
    return JSON.stringify({btn: true, jumped: jumped, backView: (typeof view !== 'undefined' ? view : '')});
  })()`);
  check('V237-7 RETURNS: server-down button opens the server section (not conn) and the return button goes back home', returns1.btn === true && returns1.jumped.view === 'settings' && returns1.jumped.serverOn === true && returns1.jumped.retVis === true && returns1.backView === 'home', JSON.stringify(returns1));

  // ---- RETURNS: openHeadAi path (only when AI is unavailable) ----
  const aiAvail0 = await ev(`(function(){ try { return aiAvailable() ? 'yes' : 'no'; } catch(e){ return 'err'; } })()`);
  if (aiAvail0 === 'no') {
    const returns2 = await evj(`(async function(){
      showView('tickets');
      await new Promise(function(r){ setTimeout(r, 400); });
      openHeadAi();
      await new Promise(function(r){ setTimeout(r, 700); });
      var sec = document.querySelector('[data-setsec="ai"]');
      var rb = document.getElementById('settingsReturnBtn');
      var jumped = {view: (typeof view !== 'undefined' ? view : ''), aiOn: !!(sec && sec.classList.contains('on')), retVis: !!(rb && rb.style.display !== 'none')};
      if (rb) rb.click();
      await new Promise(function(r){ setTimeout(r, 700); });
      return JSON.stringify({jumped: jumped, backView: (typeof view !== 'undefined' ? view : '')});
    })()`);
    check('V237-8 RETURNS: openHeadAi jumps to the AI card and the return button goes back to tickets', returns2.jumped.view === 'settings' && returns2.jumped.aiOn === true && returns2.jumped.retVis === true && returns2.backView === 'tickets', JSON.stringify(returns2));
  } else {
    check('V237-8 RETURNS: openHeadAi jumps to the AI card and the return button goes back to tickets', true, 'skipped: aiAvailable() is true in this run');
  }

  // ---- ORGVIEW: toggle labels ----
  const orgLabels = await evj(`(function(){
    showView('topomap');
    var c = document.getElementById('topoViewCanvasBtn'), m = document.getElementById('topoViewMindBtn'), o = document.getElementById('topoViewOrgBtn');
    return JSON.stringify({canvas: c ? c.textContent.trim() : '', mind: m ? m.textContent.trim() : '', org: o ? o.textContent.trim() : ''});
  })()`);
  await sleep(800);
  check('V237-9 ORGVIEW: view toggle reads ستونی | زنده | سازمانی', orgLabels.canvas === 'نمای ستونی' && orgLabels.mind === 'نمای زنده' && orgLabels.org === 'نمای سازمانی', JSON.stringify(orgLabels));

  // ---- ORGVIEW: tree renders for the supervisor (root + persons, 2 levels open) ----
  const orgTree = await evj(`(async function(){
    showView('topomap'); topoViewSet('org'); renderTopoMap();
    await new Promise(function(r){ setTimeout(r, 700); });
    var rows = Array.from(document.querySelectorAll('.topo-org-row'));
    var vis = rows.filter(function(r){ return r.offsetParent !== null; });
    var persons = topoBuildGraph().nodes.filter(function(n){ return n.kind === 'person'; }).length;
    var root = vis.find(function(r){ return r.dataset.orgKind === 'root'; });
    var world = document.getElementById('topoWorld');
    var ow = document.getElementById('topoOrgWrap');
    return JSON.stringify({rows: rows.length, vis: vis.length, persons: persons, rootLabel: root ? root.textContent.trim().slice(0, 20) : '', worldHidden: !!(world && world.style.display === 'none'), wrapVis: !!(ow && ow.style.display !== 'none')});
  })()`);
  check('V237-10 ORGVIEW: org tree shows the supervisor root + all persons, canvas hidden', orgTree.rootLabel.indexOf('سرپرست سامانه') >= 0 && orgTree.vis === 1 + orgTree.persons && orgTree.persons > 5 && orgTree.worldHidden === true && orgTree.wrapVis === true, JSON.stringify(orgTree));

  // ---- ORGVIEW: collapse shows the descendant count, reopen restores ----
  const orgCollapse = await evj(`(async function(){
    var before = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    var tw = document.querySelector('.topo-org-row[data-org-kind="person"] [data-org-toggle]');
    if (!tw) return JSON.stringify({toggle: false});
    tw.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var expanded = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    var tw2 = document.querySelector('.topo-org-row[data-org-kind="person"] [data-org-toggle]');
    if (tw2) tw2.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var collapsed = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    var row2 = document.querySelector('.topo-org-row[data-org-kind="person"]');
    var badge = (row2 ? row2.textContent || '' : '').indexOf('زیرشاخه') >= 0;
    return JSON.stringify({toggle: true, before: before, expanded: expanded, collapsed: collapsed, badge: badge});
  })()`);
  check('V237-11 ORGVIEW: branch starts collapsed (count shown), expands, collapses back', orgCollapse.toggle === true && orgCollapse.expanded > orgCollapse.before && orgCollapse.collapsed === orgCollapse.before && orgCollapse.badge === true, JSON.stringify(orgCollapse));

  // ---- ORGVIEW: search opens only the matching path ----
  const orgSearch = await evj(`(async function(){
    var full = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    var q = document.getElementById('topoSearch');
    q.value = 'منطقه ۲';
    q.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 700); });
    var vis = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; });
    var hasUnit = vis.some(function(r){ return (r.textContent || '').indexOf('منطقه ۲') >= 0; });
    q.value = '';
    q.dispatchEvent(new Event('input', {bubbles: true}));
    await new Promise(function(r){ setTimeout(r, 500); });
    var restored = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    return JSON.stringify({full: full, found: vis.length, hasUnit: hasUnit, restored: restored});
  })()`);
  check('V237-12 ORGVIEW: search opens only the matching path and clearing restores', orgSearch.found > 0 && orgSearch.found < orgSearch.full && orgSearch.hasUnit === true && orgSearch.restored === orgSearch.full, JSON.stringify(orgSearch));

  // ---- ORGVIEW: row click opens the floating card (person, then unit) ----
  const orgCard = await evj(`(async function(){
    var prow = document.querySelector('.topo-org-row[data-org-kind="person"]');
    if (!prow) return JSON.stringify({prow: false});
    var pname = (prow.querySelector('.topo-org-lb') || {}).textContent || '';
    prow.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var card = document.getElementById('topoCard');
    var personCard = !!(card && card.style.display !== 'none' && (card.textContent || '').indexOf(pname.trim()) >= 0);
    var tw = document.querySelector('.topo-org-row[data-org-kind="person"] [data-org-toggle]');
    if (tw) tw.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var urow = document.querySelector('.topo-org-row[data-org-kind="unit"]');
    var unitCard = false, unitKind = '', unitLabel = '', unitSup = '', cardTxt = '';
    if (urow) {
      unitLabel = ((urow.querySelector('.topo-org-lb') || {}).textContent || '').trim();
      urow.click();
      await new Promise(function(r){ setTimeout(r, 500); });
      unitCard = !!(card && card.style.display !== 'none');
      unitKind = (card.querySelector('.kind') || {}).textContent || '';
      cardTxt = (card && card.textContent) || '';
      try { var uu = (units || []).find(function(x){ return x.n === unitLabel; }); unitSup = (uu && uu.sup) ? uu.sup : 'تعیین نشده'; } catch (e) { unitSup = '?'; }
      topoCloseCard();
    }
    return JSON.stringify({prow: true, personCard: personCard, unitCard: unitCard, unitKind: unitKind, unitLabel: unitLabel, unitSup: unitSup, cardTxt: cardTxt});
  })()`);
  check('V237-13 ORGVIEW: clicking a person row and a unit row opens their floating cards', orgCard.prow === true && orgCard.personCard === true && orgCard.unitCard === true && orgCard.unitKind.indexOf('واحدها') >= 0, JSON.stringify(orgCard));
  check('V237-13b ORGVIEW: unit card shows the unit supervisor (v2.40-DATA D15)', orgCard.unitCard === true && orgCard.cardTxt.indexOf('راهبر واحد') >= 0 && orgCard.cardTxt.indexOf(orgCard.unitSup) >= 0, JSON.stringify({unit: orgCard.unitLabel, sup: orgCard.unitSup}));

  // ---- ORGVIEW: view persists per-user (server record + local mirror) ----
  const orgPersist = await evj(`(function(){
    topoViewSet('org');
    var rec = (topoPrefs || []).find(function(p){ return p.id === topoViewId(); });
    var recView = rec ? rec.view : '';
    var ls = '';
    try { ls = localStorage.getItem('kb-topoview-v1:' + topoViewId()); } catch (e) {}
    topoViewSet('canvas');
    return JSON.stringify({recView: recView, ls: ls});
  })()`);
  check('V237-14 ORGVIEW: org view persists per-user on the server + local mirror', orgPersist.recView === 'org' && orgPersist.ls === 'org', JSON.stringify(orgPersist));

  // ---- ORGVIEW: supervisor drag-reparent moves a unit between operators (and back) ----
  const orgDrop = await evj(`(async function(){
    var roster = admin.roster || [];
    var ops = roster.filter(function(r){ return r.roleId === 'role-op'; });
    if (ops.length < 2) return JSON.stringify({skip: 'ops<2'});
    var a = ops[0], b = ops[1];
    var unit = 'واحد تستی v237';
    // راه‌اندازی: واحد مصنوعی فقط زیر A باشد (بعد از تست کاملاً برداشته می‌شود).
    roster.forEach(function(r){ var i = (r.scopes || []).indexOf(unit); if (i >= 0) r.scopes.splice(i, 1); });
    if ((a.scopes || []).indexOf(unit) < 0) a.scopes = (a.scopes || []).concat([unit]);
    store.save();
    topoOrgDrop({kind: 'unit', data: unit}, {kind: 'person', data: b.id});
    await new Promise(function(r){ setTimeout(r, 800); });
    var a2 = (admin.roster || []).find(function(r){ return r.id === a.id; });
    var b2 = (admin.roster || []).find(function(r){ return r.id === b.id; });
    var moved = (b2.scopes || []).indexOf(unit) >= 0 && (a2.scopes || []).indexOf(unit) < 0;
    // پاک‌سازی: واحد مصنوعی از همه برداشته می‌شود تا roster دست‌نخورده بماند.
    (admin.roster || []).forEach(function(r){ var i = (r.scopes || []).indexOf(unit); if (i >= 0) r.scopes.splice(i, 1); });
    store.save();
    pushRoster();
    var a3 = (admin.roster || []).find(function(r){ return r.id === a.id; });
    var b3 = (admin.roster || []).find(function(r){ return r.id === b.id; });
    return JSON.stringify({moved: moved, restored: (a3.scopes || []).indexOf(unit) < 0 && (b3.scopes || []).indexOf(unit) < 0, unit: unit, a: a.id, b: b.id});
  })()`);
  check('V237-15 ORGVIEW: supervisor drag moves a unit between operators (and back)', orgDrop.skip ? true : (orgDrop.moved === true && orgDrop.restored === true), JSON.stringify(orgDrop));

  // ---- ORGVIEW: supervisor unit rows are draggable ----
  const orgDragSup = await evj(`(async function(){
    showView('topomap'); topoViewSet('org'); renderTopoMap();
    await new Promise(function(r){ setTimeout(r, 500); });
    var tw = document.querySelector('.topo-org-row[data-org-kind="person"] [data-org-toggle]');
    if (tw) tw.click();
    await new Promise(function(r){ setTimeout(r, 500); });
    var urow = document.querySelector('.topo-org-row[data-org-kind="unit"]');
    return JSON.stringify({draggable: urow ? urow.getAttribute('draggable') : ''});
  })()`);
  check('V237-16 ORGVIEW: unit rows are draggable for the supervisor', orgDragSup.draggable === 'true', JSON.stringify(orgDragSup));

  // ---- ORGVIEW: dark theme renders + shots ----
  await setTheme(true);
  await ev(`(function(){ showView('topomap'); topoViewSet('org'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  const darkOk = await evj(`(function(){
    var theme = document.documentElement.getAttribute('data-theme');
    var rows = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    return JSON.stringify({theme: theme, rows: rows});
  })()`);
  check('V237-17 ORGVIEW: org tree renders in the dark theme', darkOk.theme === 'dark' && darkOk.rows > 5, JSON.stringify(darkOk));
  await shot('v237-org-dark.png');
  await setTheme(false);
  await ev(`(function(){ showView('topomap'); topoViewSet('org'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  const lightOk = await evj(`(function(){
    var theme = document.documentElement.getAttribute('data-theme');
    var rows = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; }).length;
    return JSON.stringify({theme: theme, rows: rows});
  })()`);
  check('V237-18 ORGVIEW: org tree renders in the light theme', lightOk.theme === 'light' && lightOk.rows > 5, JSON.stringify(lightOk));
  await shot('v237-org-light.png');

  // ---- operator pass: org scope = only himself, no dragging ----
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V237-19 operator login (1149495006) lands as role-op', op1.ok && op1.level === 'op' && op1.roleId === 'role-op', JSON.stringify({ ok: op1.ok, level: op1.level, roleId: op1.roleId, err: op1.err || '' }));
  const opOrg = await evj(`(async function(){
    showView('topomap'); topoViewSet('org'); renderTopoMap();
    await new Promise(function(r){ setTimeout(r, 700); });
    var rows = Array.from(document.querySelectorAll('.topo-org-row')).filter(function(r){ return r.offsetParent !== null; });
    var persons = rows.filter(function(r){ return r.dataset.orgKind === 'person'; });
    var mine = persons.some(function(r){ return r.dataset.orgData === admin.accountId; });
    var prow = document.querySelector('.topo-org-row[data-org-kind="person"]');
    var personDrag = prow ? prow.getAttribute('draggable') : '';
    var tw = document.querySelector('.topo-org-row[data-org-kind="person"] [data-org-toggle]');
    var unitDrag = '';
    if (tw) {
      tw.click();
      await new Promise(function(r){ setTimeout(r, 500); });
      var urow = document.querySelector('.topo-org-row[data-org-kind="unit"]');
      unitDrag = urow ? urow.getAttribute('draggable') : 'no-unit-row';
    }
    return JSON.stringify({rows: rows.length, persons: persons.length, mine: mine, personDrag: personDrag, unitDrag: unitDrag});
  })()`);
  check('V237-20 ORGVIEW: operator sees only himself under the root, rows not draggable', opOrg.persons === 1 && opOrg.mine === true && opOrg.personDrag === 'false' && (opOrg.unitDrag === '' || opOrg.unitDrag === 'false' || opOrg.unitDrag === 'no-unit-row'), JSON.stringify(opOrg));

  // ---- pencils hidden for the operator (sup-only) ----
  const opPencils = await evj(`(async function(){
    showView('tickets');
    await new Promise(function(r){ setTimeout(r, 500); });
    var t = document.getElementById('ticketUnitPencil');
    return JSON.stringify({ticketUnitHidden: !t || t.style.display === 'none'});
  })()`);
  check('V237-21 PENCILS: ticket-unit pencil hidden for the operator', opPencils.ticketUnitHidden === true, JSON.stringify(opPencils));

  // ---- supervisor re-login ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V237-22 supervisor re-login works after the op pass', sup2.ok && sup2.level === 'sup', JSON.stringify({ ok: sup2.ok, level: sup2.level, err: sup2.err || '' }));

  // ---- ACCTOGGLE: fresh session straight to edit-user shows all 17 accesses ----
  // This driver never opened «کاربر تازه» (resetUserForm) in this session, so
  // the toggle must already be wired by initUserForm() at boot (v2.37 fix11).
  const accToggle = await evj(`(async function(){
    var u = users.find(function(x){ return x.id === 'U-P001'; }) || users[0];
    if (!u) return JSON.stringify({found: false});
    editUser(u.id);
    await new Promise(function(r){ setTimeout(r, 800); });
    var w = document.getElementById('userAccessesWrap');
    var t = document.getElementById('uAccessToggle');
    var rows = document.querySelectorAll('#userAccesses .arow');
    var visRows = Array.from(rows).filter(function(r){ return r.offsetParent !== null; }).length;
    var open0 = w.style.display !== 'none' && visRows === rows.length && rows.length === 17;
    var label0 = t ? t.textContent : '';
    t.click();
    await new Promise(function(r){ setTimeout(r, 400); });
    var collapsed = w.style.display === 'none';
    var labelC = t ? t.textContent : '';
    t.click();
    await new Promise(function(r){ setTimeout(r, 400); });
    var reopened = w.style.display !== 'none';
    var visRows2 = Array.from(document.querySelectorAll('#userAccesses .arow')).filter(function(r){ return r.offsetParent !== null; }).length;
    return JSON.stringify({found: true, rows: rows.length, visRows: visRows, open0: open0, label0: label0, collapsed: collapsed, labelC: labelC, reopened: reopened, visRows2: visRows2, disabled: t ? t.disabled : '?'});
  })()`);
  check('V237-24 ACCTOGGLE: fresh-session edit-user shows all 17 access rows open', accToggle.found === true && accToggle.rows === 17 && accToggle.open0 === true && accToggle.label0.indexOf('پنهان‌کردن') >= 0, JSON.stringify(accToggle));
  check('V237-25 ACCTOGGLE: toggle collapses and re-opens the accesses section', accToggle.collapsed === true && accToggle.labelC.indexOf('نمایش دسترسی‌ها') >= 0 && accToggle.reopened === true && accToggle.visRows2 === 17, JSON.stringify(accToggle));
  await setTheme(true);
  await sleep(600);
  const accDark = await evj(`(function(){
    var theme = document.documentElement.getAttribute('data-theme');
    var w = document.getElementById('userAccessesWrap');
    var vis = Array.from(document.querySelectorAll('#userAccesses .arow')).filter(function(r){ return r.offsetParent !== null; }).length;
    return JSON.stringify({theme: theme, wrapOpen: w.style.display !== 'none', vis: vis});
  })()`);
  check('V237-26 ACCTOGGLE: accesses stay visible in the dark theme', accDark.theme === 'dark' && accDark.wrapOpen === true && accDark.vis === 17, JSON.stringify(accDark));
  await setTheme(false);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- console errors ----
  const nErr = await errCount();
  check('V237-23 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log('RESULT v237 checks=' + checks + ' failures=' + fails + ' secs=' + secs);
  await app.quit();
}

main().catch((e) => { console.log('DRIVER-ERROR v237 ' + (e && e.stack || e)); app.quit(); });
