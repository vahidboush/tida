// check-v236.js — v2.36 driver: system topology map (n8n-style SVG canvas,
// canvas|mind view toggle, live-canvas rules) + server/system identity
// fields (5 groups, Excel names) + automatic ticket-pool membership.
// Runs in the Electron harness (run-v2.sh: fresh server, pilot state,
// sup 1234). Usage: node driver/run-one.js check-v236.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236';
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
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + '),'}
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
  console.log('=== v236 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tplSrc = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8'); /* v2.54-MAP-PERF: JS comments are minified away, so the version marker is asserted on the template source, not the build */

  // ---- static checks on the built HTML (no server needed) ----
  // NOTE: JS /* */ comments are stripped by the build minifier (v2.34 lesson),
  // so only code strings + the HTML comment marker are asserted here.
  check('V236-0 built HTML shows v3.70 (APP_VERSION + topomap view + markers)', built.indexOf('APP_VERSION="3.70"') >= 0 && built.indexOf('v3.70 • شبکه‌ای') >= 0 && built.indexOf('v2.36-TOPOMAP') >= 0 && built.indexOf('topoViewCanvasBtn') >= 0 && built.indexOf('topoSavePos') >= 0 && built.indexOf('sysCode') >= 0 && built.indexOf('poolDerivedMembers') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.70"') >= 0));
  check('V236-0b clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  check('V236-45 visual pass: separate mind renderer + HTML node cards + scaled world + side panel', built.indexOf('topoLayoutMind') >= 0 && built.indexOf('topoRenderMind') >= 0 && built.indexOf('topoNodeCardHtml') >= 0 && built.indexOf('topoWorld') >= 0 && built.indexOf('topoSideLegend') >= 0, 'mind=' + built.indexOf('topoRenderMind'));
  check('V236-45b semantic zoom symbols present in build', built.indexOf('topoMindZoom') >= 0 && built.indexOf('topoMindZoomTo') >= 0 && built.indexOf('topo-dot') >= 0 && built.indexOf('topoZoomFit') >= 0, 'zoom=' + built.indexOf('topoMindZoomTo'));

  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236' } });
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') {
      try { win.webContents.executeJavaScript(`(function(){ window.__testConsoleErrors=window.__testConsoleErrors||[]; window.__testConsoleErrors.push(${J(e.message || 'console error')}); return 'ok'; })()`); } catch (err) {}
    }
  });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V236-1 login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health', '');
  check('V236-2 /api/health returns appVersion 3.70', health.status === 200 && health.data && health.data.appVersion === '3.70', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V236-3 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));

  // ---- topology map: view renders ----
  const topo0 = await evj(`(function(){
    var menu = !!document.querySelector('[data-view="topomap"]');
    showView('topomap');
    var wrap = document.getElementById('view-topomap');
    var nodes = document.querySelectorAll('.topo-node').length;
    var legends = document.querySelectorAll('.topo-leg-row').length;
    var chips = document.querySelectorAll('.topo-chip').length;
    var viewToggle = !!document.getElementById('topoViewCanvasBtn') && !!document.getElementById('topoViewMindBtn');
    return JSON.stringify({menu: menu, on: wrap ? wrap.classList.contains('on') : false, nodes: nodes, legends: legends, chips: chips, viewToggle: viewToggle});
  })()`);
  await sleep(900);
  check('V236-4 topomap view renders (menu + nodes + 9 legend rows + 4 health chips + view toggle)', topo0.menu === true && topo0.on === true && topo0.nodes > 20 && topo0.legends === 9 && topo0.chips === 4 && topo0.viewToggle === true, JSON.stringify(topo0));

  // ---- graph counts: units 28, categories 9, accesses 17 ----
  const g = await evj(`(function(){
    var gr = topoBuildGraph();
    return JSON.stringify({units: gr.nodes.filter(function(n){ return n.kind === 'unit'; }).length, cats: gr.nodes.filter(function(n){ return n.kind === 'category'; }).length, accs: gr.nodes.filter(function(n){ return n.kind === 'access'; }).length, persons: gr.nodes.filter(function(n){ return n.kind === 'person'; }).length, servers: gr.nodes.filter(function(n){ return n.kind === 'server'; }).length, edges: gr.edges.length, depUnit: gr.edges.filter(function(e){ return e.kind === 'depends' && e.from.indexOf('unit:') === 0; }).length});
  })()`);
  check('V236-5 graph: 28 units + 9 categories + 17 accesses + persons + servers + edges', g.units === 28 && g.cats === 9 && g.accs === 17 && g.persons > 0 && g.servers > 0 && g.edges > 0, JSON.stringify(g));
  check('V236-5b graph: 16 unit->server depends edges (v2.40-DATA D8: R1 8 + R2 2 + R3 6)', g.depUnit === 16, JSON.stringify({depUnit: g.depUnit}));

  // ---- SYSID: open the server form, set identity fields, save ----
  const srv0 = await evj(`(function(){
    var s = servers[0];
    openServerForm(s.id);
    var hasCode = !!document.getElementById('sysCode');
    var hasVer = !!document.getElementById('sysVersion');
    var hasCat = !!document.getElementById('sysCategory');
    var hasLife = !!document.getElementById('sysLifecycle');
    document.getElementById('sysCode').value = 'SYS-V236-1';
    document.getElementById('sysVersion').value = '2.36';
    document.getElementById('sysLifecycle').value = sysRefLists.find(function(r){ return r.list === 'lifecycle'; }).id;
    var rec = saveServerDraft();
    return JSON.stringify({hasCode: hasCode, hasVer: hasVer, hasCat: hasCat, hasLife: hasLife, code: rec ? rec.sysCode : '', ver: rec ? rec.sysVersion : '', upd: rec ? rec.sysUpdatedAt : '', id: s.id});
  })()`);
  await sleep(1500);
  const today = new Date().toISOString().slice(0, 10);
  check('V236-6 SYSID: identity fields exist on the server form and save (code + version + updatedAt today)', srv0.hasCode === true && srv0.hasVer === true && srv0.hasCat === true && srv0.hasLife === true && srv0.code === 'SYS-V236-1' && srv0.ver === '2.36' && (srv0.upd || '').slice(0, 10) === today, JSON.stringify(srv0));

  // ---- SYSID: kind filter — version row hidden for kind=server, shown for system ----
  const kindF = await evj(`(function(){
    openServerForm(servers[0].id);
    var k = document.getElementById('sKind');
    k.value = 'server'; k.dispatchEvent(new Event('change', {bubbles:true}));
    var hiddenSrv = document.getElementById('sysVersion').closest('.sysid-field').style.display === 'none';
    k.value = 'system'; k.dispatchEvent(new Event('change', {bubbles:true}));
    var shownSys = document.getElementById('sysVersion').closest('.sysid-field').style.display !== 'none';
    var codeShown = document.getElementById('sysCode').closest('.sysid-field').style.display !== 'none';
    return JSON.stringify({hiddenSrv: hiddenSrv, shownSys: shownSys, codeShown: codeShown});
  })()`);
  check('V236-7 SYSID: version row hidden for kind=server, shown for kind=system; code shown for both', kindF.hiddenSrv === true && kindF.shownSys === true && kindF.codeShown === true, JSON.stringify(kindF));
  await ev(`(function(){ var b=document.getElementById('serverCancel'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);

  // ---- SYSID: detail card shows the identity section ----
  const det = await evj(`(function(){
    openServerDetail(servers[0].id);
    var html = document.getElementById('serverDetailBody').innerHTML;
    return JSON.stringify({hasSection: html.indexOf('شناسنامه سامانه') >= 0, hasCode: html.indexOf('SYS-V236-1') >= 0});
  })()`);
  check('V236-8 SYSID: server detail card shows «شناسنامه سامانه» with the saved code', det.hasSection === true && det.hasCode === true, JSON.stringify(det));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(700);

  // ---- SYSID: reference lists manager (sup-only) ----
  await openSettings('sysref');
  const ref0 = await evj(`(function(){
    var rows = document.querySelectorAll('#sysRefMgr .sysref-row, #sysRefMgr tr').length;
    return JSON.stringify({rows: rows, lists: sysRefLists.length});
  })()`);
  check('V236-9 SYSID: reference manager lists the 25 seeded ref rows', ref0.lists === 25, JSON.stringify(ref0));
  const refAdd = await evj(`(function(){
    openSysRefEditor('', 'category');
    var nm = document.getElementById('srName'); if (!nm) return JSON.stringify({err: 'no-srName'});
    nm.value = 'تست v236';
    document.getElementById('srSave').click();
    var n = sysRefLists.filter(function(r){ return r.list === 'category'; }).length;
    return JSON.stringify({catCount: n});
  })()`);
  await sleep(1200);
  check('V236-10 SYSID: supervisor adds a category ref item (9 -> 10)', refAdd.catCount === 10, JSON.stringify(refAdd));
  await ev(`(function(){ sysRefLists = sysRefLists.filter(function(r){ return !(r.list === 'category' && r.name === 'تست v236'); }); store.save(); return 'ok'; })()`);
  await sleep(1200);

  // ---- POOLAUTO: derived membership from scope ----
  const pool = await evj(`(function(){
    ticketPools.push(normalizeTicketPool({id: 'POOL-V236', name: 'تست v236', coverage: ['منطقه ۲']}));
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = []; /* فیکسچر پایلوت به او همه ۲۸ واحد را داده (V218-32) — اول خالی کن */
    refreshAllPoolMembers();
    var before = poolDerivedMembers(ticketPools.find(function(p){ return p.id === 'POOL-V236'; }));
    op.scopes = ['منطقه ۲'];
    refreshAllPoolMembers();
    var derived = poolDerivedMembers(ticketPools.find(function(p){ return p.id === 'POOL-V236'; }));
    var eff = poolEffectiveMembers(ticketPools.find(function(p){ return p.id === 'POOL-V236'; }));
    return JSON.stringify({beforeHas: before.indexOf('1149495006') >= 0, derivedHas: derived.indexOf('1149495006') >= 0, effHas: eff.indexOf('1149495006') >= 0, opScopes: op.scopes});
  })()`);
  check('V236-11 POOLAUTO: scope change derives membership (op without scope -> in pool after scope=منطقه ۲)', pool.beforeHas === false && pool.derivedHas === true && pool.effHas === true, JSON.stringify(pool));

  // ---- POOLAUTO: manual exception overrides the derived member ----
  const exc = await evj(`(function(){
    var p = ticketPools.find(function(x){ return x.id === 'POOL-V236'; });
    p.memberRemove = ['1149495006'];
    refreshPoolMembers(p);
    var afterRemove = poolEffectiveMembers(p);
    var op = admin.roster.find(function(r){ return r.id === '2442925281'; });
    p.memberAdd = ['2442925281'];
    refreshPoolMembers(p);
    var afterAdd = poolEffectiveMembers(p);
    return JSON.stringify({removed: afterRemove.indexOf('1149495006') < 0, added: afterAdd.indexOf('2442925281') >= 0});
  })()`);
  check('V236-12 POOLAUTO: manual exception beats derived (remove hides, add includes)', exc.removed === true && exc.added === true, JSON.stringify(exc));
  await ev(`(function(){ var p = ticketPools.find(function(x){ return x.id === 'POOL-V236'; }); p.memberRemove = []; p.memberAdd = []; refreshPoolMembers(p); store.save(); return 'ok'; })()`);
  await sleep(1200);

  // ---- POOLAUTO: role owner routes to a holder of that role ----
  const roleR = await evj(`(function(){
    var cat = ticketCatById('tc-software');
    var tp = cat.topics[0];
    tp.ownerRule = { kind: 'role', id: 'role-sw' };
    store.save();
    var r = routeTicketFor({ categoryId: 'tc-software', topicId: tp.id }, false);
    var who = admin.roster.find(function(x){ return x.id === r.assigneeId; });
    return JSON.stringify({topic: tp.id, assigneeId: r.assigneeId, roleId: who ? who.roleId : '', how: r.how || ''});
  })()`);
  check('V236-13 POOLAUTO: topic owner role-sw routes to a role-sw roster member (rotating)', roleR.roleId === 'role-sw' && (roleR.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(roleR));
  await ev(`(function(){ var cat = ticketCatById('tc-software'); cat.topics[0].ownerRule = null; store.save(); return 'ok'; })()`);
  await sleep(1000);

  // ---- topomap: node drag persists position ----
  const pos = await evj(`(function(){
    topoSavePos('person:1149495006', 111, 222);
    var rec = mapPositions.find(function(p){ return p.id === 'person:1149495006'; });
    var viaLoad = [];
    try { viaLoad = loadColl(KEY_MAPPOS, []); } catch(e){}
    return JSON.stringify({inMem: rec ? [rec.x, rec.y] : null, inLs: viaLoad.some(function(p){ return p.id === 'person:1149495006'; })});
  })()`);
  check('V236-14 topomap: topoSavePos persists node position (memory + localStorage)', pos.inMem && pos.inMem[0] === 111 && pos.inMem[1] === 222 && pos.inLs === true, JSON.stringify(pos));

  // ---- view toggle: canvas | mind, per-user record on the server ----
  const vw = await evj(`(function(){
    topoViewSet('mind');
    var wrap = document.getElementById('topoWrap');
    var rec = topoPrefs.find(function(p){ return p.id === topoViewId(); });
    var mindClass = wrap.className.indexOf('topo-mind') >= 0; /* پیش از برگشت کپچر شود — ارجاع زنده است */
    var recView = rec ? rec.view : '';
    topoViewSet('canvas');
    var back = document.getElementById('topoWrap').className;
    return JSON.stringify({mindClass: mindClass, recView: recView, backCanvas: back.indexOf('topo-mind') < 0});
  })()`);
  await sleep(800);
  check('V236-15 topomap: mind view toggles class + topoPrefs record (view=mind), back to canvas', vw.mindClass === true && vw.recView === 'mind' && vw.backCanvas === true, JSON.stringify(vw));

  // ---- mind view: a real ticket becomes a moving pulse ----
  const pulse = await evj(`(function(){
    var cat = ticketCatById('tc-software');
    var tp = cat.topics[0];
    tp.ownerRule = { kind: 'person', id: '3033414540' };
    tickets.push(normalizeTicket({ id: 'T-V236-PULSE', code: 'T-V236-PULSE', title: 'تیکت پالس v236', desc: 'تست پالس', type: 'incident', categoryId: 'tc-software', topicId: tp.id, priority: 'medium', status: 'open', requesterId: 'U-P023', assigneeId: '3033414540', createdAt: new Date().toISOString() }));
    topoViewSet('mind');
    renderTopoMap();
    var pulses = document.querySelectorAll('.topo-pulse').length;
    topoViewSet('canvas');
    renderTopoMap();
    var pulsesCanvas = document.querySelectorAll('.topo-pulse').length;
    return JSON.stringify({pulses: pulses, pulsesCanvas: pulsesCanvas});
  })()`);
  await sleep(800);
  check('V236-16 mind view: real ticket = moving pulse (mind > 0, canvas = 0)', pulse.pulses > 0 && pulse.pulsesCanvas === 0, JSON.stringify(pulse));
  await ev(`(function(){ tickets = tickets.filter(function(t){ return t.id !== 'T-V236-PULSE'; }); var cat = ticketCatById('tc-software'); cat.topics[0].ownerRule = null; store.save(); return 'ok'; })()`);
  await sleep(1000);

  // ---- health spotlight + group collapse ----
  const spot = await evj(`(function(){
    showView('topomap');
    var chip = document.querySelector('[data-spot="uncovered"]');
    if (chip) chip.click();
    var spotlight = topoState.spotlight;
    var dimmed = document.querySelectorAll('.topo-dim').length;
    if (chip) chip.click();
    var cleared = topoState.spotlight;
    return JSON.stringify({spotlight: spotlight, dimmed: dimmed, cleared: cleared});
  })()`);
  check('V236-17 topomap: health chip spotlights uncovered units (dims the rest), second click clears', spot.spotlight === 'uncovered' && spot.dimmed > 0 && spot.cleared === null, JSON.stringify(spot));
  const grp = await evj(`(function(){
    var t = document.querySelector('.grp-btn[data-grp="POOL-V236"]');
    if (!t) return JSON.stringify({err: 'no-toggle'});
    t.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    var collapsed = !!topoState.collapsed['POOL-V236'];
    t.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    var reopened = !topoState.collapsed['POOL-V236'];
    return JSON.stringify({collapsed: collapsed, reopened: reopened});
  })()`);
  check('V236-18 topomap: group node collapses and reopens', grp.collapsed === true && grp.reopened === true, JSON.stringify(grp));

  // ---- card: click a person node opens the floating card ----
  const card = await evj(`(function(){
    var n = document.querySelector('.topo-node[data-id="person:1149495006"]');
    if (!n) return JSON.stringify({err: 'no-node'});
    var r0 = n.getBoundingClientRect();
    n.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, clientX: r0.x + 20, clientY: r0.y + 20, pointerId: 1}));
    n.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, clientX: r0.x + 20, clientY: r0.y + 20, pointerId: 1}));
    var c = document.getElementById('topoCard');
    var vis = c && c.style.display !== 'none';
    var txt = c ? c.textContent : '';
    return JSON.stringify({vis: vis, hasName: txt.indexOf('نیما') >= 0 || txt.indexOf('1149495006') >= 0});
  })()`);
  check('V236-19 topomap: clicking a person node opens the floating card with that person', card.vis === true && card.hasName === true, JSON.stringify(card));
  await ev(`(function(){ topoCloseCard(); return 'ok'; })()`);
  await sleep(500);

  // ---- wire connect: drag a coverage line writes the scope ----
  const wire = await evj(`(async function(){
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = [];
    var r = await topoConnect('person:1149495006', 'unit:منطقه ۲', 'coverage');
    var after = admin.roster.find(function(x){ return x.id === '1149495006'; }).scopes || [];
    return JSON.stringify({ok: r, scopes: after});
  })()`);
  await sleep(1500);
  check('V236-20 topomap: connecting person -> unit (coverage) writes the scope', wire.ok === true && (wire.scopes || []).indexOf('منطقه ۲') >= 0, JSON.stringify(wire));

  // ---- screenshots: map in both views + both themes ----
  await ev(`(function(){ showView('topomap'); topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  await shot('v236-map-canvas-light.png');
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  await shot('v236-map-mind-light.png');
  await setTheme(true);
  await ev(`(function(){ showView('topomap'); topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  await shot('v236-map-canvas-dark.png');
  const darkOk = await evj(`(function(){ return JSON.stringify({nodes: document.querySelectorAll('.topo-node').length}); })()`);
  check('V236-21 topomap renders in the dark theme', darkOk.nodes > 20, JSON.stringify(darkOk));
  await setTheme(false);
  await ev(`(function(){ showView('topomap'); return 'ok'; })()`);
  await sleep(800);

  // ---- role scope: an operator sees only their own person node ----
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V236-22 operator login (1149495006) lands as role-op', op1.ok && op1.level === 'op' && op1.roleId === 'role-op', JSON.stringify({ ok: op1.ok, level: op1.level, roleId: op1.roleId, err: op1.err || '' }));
  const opMap = await evj(`(function(){
    showView('topomap');
    var persons = document.querySelectorAll('.topo-node.topo-k-person').length;
    var mine = !!document.querySelector('.topo-node[data-id="person:1149495006"]');
    var menu = !!document.querySelector('[data-view="topomap"]');
    return JSON.stringify({persons: persons, mine: mine, menu: menu});
  })()`);
  await sleep(900);
  check('V236-23 op scope: operator sees only their own person node on the map', opMap.persons === 1 && opMap.mine === true && opMap.menu === true, JSON.stringify(opMap));
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V236-24 supervisor re-login works after the op pass', sup2.ok && sup2.level === 'sup', JSON.stringify({ ok: sup2.ok, level: sup2.level, err: sup2.err || '' }));

  // ---- unregistered scope name: its own grey node + coverage edge ----
  const unreg = await evj(`(function(){
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = ['کوه مستوفی'];
    renderTopoMap(); /* وگرنه topoGraph کهنه است و کارت گره تازه را پیدا نمی‌کند */
    var g = topoBuildGraph();
    var node = g.nodes.find(function(x){ return x.id === 'unreg:کوه مستوفی'; });
    var edge = g.edges.find(function(e){ return e.from === 'person:1149495006' && e.to === 'unreg:کوه مستوفی' && e.kind === 'coverage'; });
    topoOpenCard('unreg:کوه مستوفی');
    var c = document.getElementById('topoCard');
    var cardTxt = c ? c.textContent : '';
    var hasRegBtn = !!c && !!c.querySelector('[data-card-act="unit"]');
    return JSON.stringify({nodeKind: node ? node.kind : '', hasEdge: !!edge, cardVis: c && c.style.display !== 'none', hasUnreg: cardTxt.indexOf('ثبت نشده') >= 0, hasRegBtn: hasRegBtn, unregCount: (g.unreg || []).length});
  })()`);
  check('V236-26 unreg: scope «کوه مستوفی» gets its own grey node + coverage edge + card with «ثبت نشده»', unreg.nodeKind === 'unreg' && unreg.hasEdge === true && unreg.cardVis === true && unreg.hasUnreg === true && unreg.hasRegBtn === true && unreg.unregCount >= 1, JSON.stringify(unreg));
  await ev(`(function(){ topoCloseCard(); var op = admin.roster.find(function(r){ return r.id === '1149495006'; }); if (op) op.scopes = []; renderTopoMap(); return 'ok'; })()`);
  await sleep(800);

  // ---- group node lists ALL effective members (no «… و N نفر دیگر») ----
  const grpAll = await evj(`(function(){
    var p = ticketPools.find(function(x){ return x.id === 'POOL-V236'; });
    var ops = admin.roster.filter(function(r){ return r.roleId === 'role-op'; }).map(function(r){ return r.id; }).slice(0, 8);
    p.memberAdd = ops;
    refreshPoolMembers(p);
    renderTopoMap();
    var svg = document.getElementById('topoNodes').innerHTML;
    var names = ops.map(function(id){ var r = admin.roster.find(function(x){ return x.id === id; }); return r ? r.name : id; });
    var shown = names.filter(function(nm){ return svg.indexOf(nm) >= 0; }).length;
    return JSON.stringify({eff: poolEffectiveMembers(p).length, ops: ops.length, shown: shown, hasMore: svg.indexOf('نفر دیگر') >= 0});
  })()`);
  check('V236-27 group node lists ALL effective members (no «نفر دیگر» truncation)', grpAll.eff >= 7 && grpAll.shown === grpAll.ops && grpAll.hasMore === false, JSON.stringify(grpAll));

  // ---- column headers + mind halo + health badges ----
  const cols = await evj(`(function(){ return JSON.stringify({heads: document.querySelectorAll('.topo-col-head').length, texts: Array.prototype.map.call(document.querySelectorAll('.topo-col-head'), function(e){ return e.textContent; }).join('|')}); })()`);
  check('V236-28 topomap has 4 column headers (persons | units | servers | categories)', cols.heads === 4 && cols.texts.indexOf('اشخاص') >= 0 && cols.texts.indexOf('واحدها') >= 0 && cols.texts.indexOf('سرورها') >= 0 && cols.texts.indexOf('دسته‌ها') >= 0, JSON.stringify(cols));
  const mindFx = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var halosFar = document.querySelectorAll('.topo-halo').length;
    var nodesFar = document.querySelectorAll('.topo-node').length;
    var labelsFar = document.querySelectorAll('.topo-mlabel').length;
    topoMindZoomTo(2.4);
    var halosNear = document.querySelectorAll('.topo-halo').length;
    var labelsNear = document.querySelectorAll('.topo-mlabel').length;
    topoMindZoomReset();
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({halosFar: halosFar, nodesFar: nodesFar, labelsFar: labelsFar, halosNear: halosNear, labelsNear: labelsNear});
  })()`);
  check('V236-29 semantic zoom: far view halos only on anchors (~20, < nodes); near view halo on every node', mindFx.halosFar >= 10 && mindFx.halosFar <= 40 && mindFx.halosFar < mindFx.nodesFar && mindFx.halosNear === mindFx.nodesFar && mindFx.labelsNear === mindFx.nodesFar, JSON.stringify(mindFx));
  const badges = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.topo-chip .n').length, chips: document.querySelectorAll('.topo-chip').length}); })()`);
  check('V236-30 health chips carry count badges (4 badges on 4 chips)', badges.n === 4 && badges.chips === 4, JSON.stringify(badges));

  // ---- semantic zoom tiers (v2.36-MINDZOOM) ----
  const zoomFar = await evj(`(function(){
    topoViewSet('mind');
    topoMindZoomReset();
    var nodes = document.querySelectorAll('#topoSvg .topo-node').length;
    var dots = document.querySelectorAll('#topoSvg .topo-dot').length;
    var labels = document.querySelectorAll('#topoSvg .topo-mlabel').length;
    return JSON.stringify({nodes: nodes, dots: dots, labels: labels, z: topoMindZoom.z});
  })()`);
  check('V236-46 far zoom (fit): ~20 labeled anchors, every other node present as a dot (nothing hidden)', zoomFar.nodes >= 90 && zoomFar.labels >= 15 && zoomFar.labels <= 30 && zoomFar.dots === zoomFar.nodes - zoomFar.labels && zoomFar.z === 1, JSON.stringify(zoomFar));
  const zoomNear = await evj(`(function(){
    topoMindZoomTo(2.4);
    var nodes = document.querySelectorAll('#topoSvg .topo-node').length;
    var labels = Array.prototype.map.call(document.querySelectorAll('#topoSvg .topo-mlabel'), function(e){ var r = e.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height}; });
    var overlap = 0;
    for (var i = 0; i < labels.length; i++) for (var j = i + 1; j < labels.length; j++) {
      var a = labels[i], b = labels[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlap++;
    }
    var subs = document.querySelectorAll('#topoSvg .topo-msub').length;
    topoMindZoomReset();
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({nodes: nodes, labels: labels.length, overlap: overlap, subs: subs, z: topoMindZoom.z});
  })()`);
  check('V236-47 near zoom (z=2.4): every node labeled, zero label overlaps', zoomNear.labels === zoomNear.nodes && zoomNear.nodes >= 90 && zoomNear.overlap === 0, JSON.stringify(zoomNear));
  const zoomCtl = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var visMind = document.getElementById('topoZoomCtl').style.display !== 'none';
    var hasBtns = !!document.getElementById('topoZoomIn') && !!document.getElementById('topoZoomOut') && !!document.getElementById('topoZoomFit');
    topoMindZoomTo(2);
    var z2 = topoMindZoom.z, pct2 = document.getElementById('topoZoomPct').textContent;
    topoMindZoomReset();
    var z1 = topoMindZoom.z, pct1 = document.getElementById('topoZoomPct').textContent;
    topoViewSet('canvas');
    renderTopoMap();
    var visCanvas = document.getElementById('topoZoomCtl').style.display !== 'none';
    return JSON.stringify({visMind: visMind, hasBtns: hasBtns, z2: z2, pct2: pct2, z1: z1, pct1: pct1, visCanvas: visCanvas});
  })()`);
  check('V236-48 zoom controls: visible in mind + canvas views (not org); zoomTo(2) sets z=2 + pct; reset returns to 100%', zoomCtl.visMind === true && zoomCtl.hasBtns === true && zoomCtl.z2 === 2 && zoomCtl.z1 === 1 && zoomCtl.visCanvas === true, JSON.stringify(zoomCtl));

  // ---- TOPOVISUAL: thin/faint edges + soft halos like the mockups ----
  check('V236-49 static: dot-halo + topo toggle symbols present in build', built.indexOf('topo-dot-halo') >= 0 && built.indexOf('__v2TopoEnabled') >= 0 && built.indexOf('apTopoMap') >= 0 && built.indexOf('topoMapEnabled') >= 0, 'halo=' + built.indexOf('topo-dot-halo'));
  const cv = await evj(`(function(){
    showView('topomap'); topoViewSet('canvas'); renderTopoMap();
    var e = document.querySelector('#topoSvg .topo-edge');
    if (!e) return JSON.stringify({n: 0});
    var cs = getComputedStyle(e);
    return JSON.stringify({n: document.querySelectorAll('#topoSvg .topo-edge').length, w: cs.strokeWidth, o: cs.strokeOpacity});
  })()`);
  check('V236-50 canvas edges are thin + faint like the mockup (1.5px / 0.6)', cv.n > 0 && cv.w === '1.5px' && cv.o === '0.6', JSON.stringify(cv));
  const mv = await evj(`(function(){
    topoViewSet('mind'); topoMindZoomReset(); renderTopoMap();
    var dots = document.querySelectorAll('#topoSvg .topo-dot').length;
    var halos = document.querySelectorAll('#topoSvg .topo-dot-halo').length;
    var e = document.querySelector('#topoSvg .topo-edge');
    var cs = e ? getComputedStyle(e) : null;
    var stroke = cs ? cs.stroke : '', w = cs ? cs.strokeWidth : ''; /* snapshot NOW: getComputedStyle is live — after the view switches back the element is detached and reads "" */
    var op0 = 0, emptyStroke = 0, greenStroke = 0;
    document.querySelectorAll('#topoSvg .topo-edge').forEach(function(p){ if (p.getAttribute('opacity') === '0.15') op0++; var s = getComputedStyle(p).stroke; if (s === '') emptyStroke++; else if (s === 'rgb(34, 211, 238)') greenStroke++; });
    var viewGet = (typeof topoViewGet === 'function' ? topoViewGet() : '?');
    topoViewSet('canvas'); renderTopoMap();
    return JSON.stringify({dots: dots, halos: halos, stroke: stroke, w: w, op0: op0, viewGet: viewGet, emptyStroke: emptyStroke, greenStroke: greenStroke});
  })()`);
  check('V236-51 mind: soft halo on every dot; edges galactic cyan (#22d3ee, 1.4px); weight-0 edges faint (0.15)', mv.dots > 0 && mv.halos === mv.dots && mv.stroke === 'rgb(34, 211, 238)' && mv.w === '1.4px' && mv.op0 > 0, JSON.stringify(mv));

  // ---- TOPOTOGGLE: map on/off switch (supervisor-only, server-wide) ----
  const offApi = await api('/api/admin/server-config', sup2.token, { token: sup2.token, topoMapEnabled: false });
  check('V236-52a toggle off via API as supervisor returns 200', offApi.status === 200 && offApi.data && offApi.data.ok === true, JSON.stringify(offApi.data || offApi));
  const offHealth = await api('/api/health', '');
  check('V236-52b /api/health reports topoMapEnabled=false', offHealth.status === 200 && offHealth.data && offHealth.data.topoMapEnabled === false, JSON.stringify(offHealth.data || offHealth));
  await ev(`(async function(){ const j = await (await fetch(${J(SRV)} + '/api/health')).json(); if (typeof j.topoMapEnabled === 'boolean') __v2TopoEnabled = j.topoMapEnabled; updateSupLogNav(); return 'ok'; })()`);
  await sleep(400);
  const offUi = await evj(`(function(){
    var li = document.querySelector('.sidebar-menu [data-view="topomap"]');
    var hidden = li ? li.closest('li').style.display === 'none' : false;
    var cv = canView('topomap');
    showView('topomap');
    var landed = view;
    var home = topoHomeView('home');
    return JSON.stringify({hidden: hidden, canView: cv, landed: landed, home: home});
  })()`);
  check('V236-52 toggle off: menu hidden, canView false, direct nav lands on home, landing is home', offUi.hidden === true && offUi.canView === false && offUi.landed === 'home' && offUi.home === 'home', JSON.stringify(offUi));
  await openSettings('appearance');
  const onRow = await evj(`(function(){
    var cb = document.getElementById('apTopoMap');
    return JSON.stringify({exists: !!cb, checked: cb ? cb.checked : null, disabled: cb ? cb.disabled : null});
  })()`);
  check('V236-53a appearance shows the map toggle, unchecked + enabled for supervisor', onRow.exists === true && onRow.checked === false && onRow.disabled === false, JSON.stringify(onRow));
  await ev(`(function(){ var cb = document.getElementById('apTopoMap'); cb.checked = true; cb.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(1500);
  const onHealth = await api('/api/health', '');
  const onUi = await evj(`(function(){
    updateSupLogNav();
    var li = document.querySelector('.sidebar-menu [data-view="topomap"]');
    var visible = li ? li.closest('li').style.display !== 'none' : false;
    showView('topomap');
    return JSON.stringify({flag: __v2TopoEnabled, visible: visible, landed: view, canView: canView('topomap'), home: topoHomeView('home')});
  })()`);
  check('V236-53 toggle on via UI: health true, menu visible, nav + landing go to the map', onHealth.data && onHealth.data.topoMapEnabled === true && onUi.flag === true && onUi.visible === true && onUi.landed === 'topomap' && onUi.canView === true && onUi.home === 'topomap', JSON.stringify({health: onHealth.data, ui: onUi}));
  const op2 = await loginAs('1149495006', '1234', 'op');
  check('V236-54a operator login works', op2.ok && !!op2.token, JSON.stringify({ ok: op2.ok, level: op2.level, err: op2.err || '' }));
  const opPost = await api('/api/admin/server-config', op2.token, { token: op2.token, topoMapEnabled: false });
  check('V236-54b operator toggle POST is refused', opPost.status !== 200, JSON.stringify(opPost));
  const opUi = await evj(`(function(){
    var li = document.querySelector('.sidebar-menu [data-view="topomap"]');
    return JSON.stringify({menuVisible: li ? li.closest('li').style.display !== 'none' : false, canView: canView('topomap'), canSettings: canView('settings'), isSup: isSupervisor()});
  })()`);
  check('V236-54 operator: map visible while on, settings unreachable, not supervisor', opUi.menuVisible === true && opUi.canView === true && opUi.canSettings === false && opUi.isSup === false, JSON.stringify(opUi));
  const offApi2 = await api('/api/admin/server-config', sup2.token, { token: sup2.token, topoMapEnabled: false });
  await ev(`(async function(){ const j = await (await fetch(${J(SRV)} + '/api/health')).json(); if (typeof j.topoMapEnabled === 'boolean') __v2TopoEnabled = j.topoMapEnabled; updateSupLogNav(); return 'ok'; })()`);
  await sleep(400);
  const opOff = await evj(`(function(){ var li = document.querySelector('.sidebar-menu [data-view="topomap"]'); return JSON.stringify({menuVisible: li ? li.closest('li').style.display !== 'none' : false, canView: canView('topomap')}); })()`);
  check('V236-55 toggle off hides the map menu for the operator too', offApi2.status === 200 && opOff.menuVisible === false && opOff.canView === false, JSON.stringify(opOff));
  await api('/api/admin/server-config', sup2.token, { token: sup2.token, topoMapEnabled: true });
  await ev(`(async function(){ const j = await (await fetch(${J(SRV)} + '/api/health')).json(); if (typeof j.topoMapEnabled === 'boolean') __v2TopoEnabled = j.topoMapEnabled; updateSupLogNav(); return 'ok'; })()`);
  await sleep(400);
  await setTheme(true);
  const darkUi = await evj(`(function(){
    showView('topomap'); topoViewSet('mind'); renderTopoMap();
    var e = document.querySelector('#topoSvg .topo-edge');
    var cs = e ? getComputedStyle(e) : null;
    var stroke = cs ? cs.stroke : '', w = cs ? cs.strokeWidth : ''; /* snapshot before switching back — live declaration on a detached element reads "" */
    var emptyStroke = 0, greenStroke = 0, otherStroke = {};
    document.querySelectorAll('#topoSvg .topo-edge').forEach(function(p){ var s = getComputedStyle(p).stroke; if (s === '') emptyStroke++; else if (s === 'rgb(34, 211, 238)') greenStroke++; else otherStroke[s] = (otherStroke[s] || 0) + 1; });
    var viewGet = (typeof topoViewGet === 'function' ? topoViewGet() : '?');
    var li = document.querySelector('.sidebar-menu [data-view="topomap"]');
    var menuVisible = li ? li.closest('li').style.display !== 'none' : false;
    topoViewSet('canvas'); renderTopoMap();
    return JSON.stringify({menuVisible: menuVisible, stroke: stroke, w: w, theme: document.documentElement.getAttribute('data-theme'), viewGet: viewGet, emptyStroke: emptyStroke, greenStroke: greenStroke, otherStroke: otherStroke});
  })()`);
  check('V236-56 dark theme: map on + menu visible, mind edges galactic cyan (#22d3ee)', darkUi.theme === 'dark' && darkUi.menuVisible === true && darkUi.stroke === 'rgb(34, 211, 238)', JSON.stringify(darkUi));
  await setTheme(false);

  // ---- v2.45-SAVELAYOUT: save layout / restore on load / reset to default ----
  check('V236-57 static: save-layout + reset-layout buttons and functions present in build', built.indexOf('topoSaveLayoutBtn') >= 0 && built.indexOf('topoResetLayoutBtn') >= 0 && built.indexOf('topoSaveLayout') >= 0 && built.indexOf('topoResetLayout') >= 0 && built.indexOf('topoClearSavedPositions') >= 0 && built.indexOf('ذخیره چیدمان') >= 0 && built.indexOf('بازنشانی چیدمان') >= 0, 'saveBtn=' + built.indexOf('topoSaveLayoutBtn'));
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  const before = await evj(`(function(){
    showView('topomap'); topoViewSet('canvas'); renderTopoMap();
    var ids = Object.keys(topoLayout || {});
    var sampleId = ids.length ? ids[0] : '';
    var s = sampleId ? topoLayout[sampleId] : null;
    var drag = topoLayout['person:1149495006'] || null;
    return JSON.stringify({n: ids.length, sampleId: sampleId, sx: s ? s.x : -1, sy: s ? s.y : -1, dragX: drag ? drag.x : -1, dragY: drag ? drag.y : -1, hasSaveBtn: !!document.getElementById('topoSaveLayoutBtn'), hasResetBtn: !!document.getElementById('topoResetLayoutBtn')});
  })()`);
  await ev(`(function(){ document.getElementById('topoSaveLayoutBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const saved = await evj(`(function(){
    var rec = mapPositions.find(function(p){ return p.id === 'person:1149495006'; });
    var sm = mapPositions.find(function(p){ return p.id === ${J(before.sampleId)}; });
    var viaLoad = []; try { viaLoad = loadColl(KEY_MAPPOS, []); } catch(e){}
    return JSON.stringify({n: mapPositions.length, drag: rec ? [rec.x, rec.y] : null, sampleOk: !!(sm && sm.x === ${before.sx} && sm.y === ${before.sy}), inLs: viaLoad.length});
  })()`);
  await sleep(2000);
  let srvState = await api('/api/state', sup3.token);
  let srvMp = (srvState.data && srvState.data.mapPositions) || [];
  if (srvMp.length < before.n) { await sleep(3000); srvState = await api('/api/state', sup3.token); srvMp = (srvState.data && srvState.data.mapPositions) || []; }
  check('V236-58 save layout: button snapshots the shown layout (memory + localStorage + server)', sup3.ok && before.n > 20 && before.hasSaveBtn === true && before.hasResetBtn === true && before.dragX === 111 && before.dragY === 222 && saved.n >= before.n && saved.drag && saved.drag[0] === 111 && saved.drag[1] === 222 && saved.sampleOk === true && saved.inLs >= before.n && srvMp.length >= before.n, JSON.stringify({before: before, saved: saved, srvMp: srvMp.length}));
  // prove the restore comes from the SERVER, not localStorage: drop the local copy, reload
  const errBeforeReload = await errCount();
  await ev(`(function(){ try { localStorage.removeItem(KEY_MAPPOS); } catch(e){} return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  // v2.28: the session survives a reload (token in kb-session-v1 + boot
  // validation), so after reload the page may land on the dashboard with
  // the sup session already restored instead of on the login page — wait
  // for either state, then loginAs (it locks first) either way.
  const locked2 = await waitFor(async () => {
    const s = await evj(`(function(){ var v=document.getElementById('loginView'); var d = v ? getComputedStyle(v).display : ''; return JSON.stringify({login: d, level: (typeof admin !== 'undefined' ? admin.level : '')}); })()`);
    return s.login === 'flex' || s.level === 'sup';
  }, 30000, 'login page or restored session after reload');
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  const restored = await evj(`(function(){
    showView('topomap'); topoViewSet('canvas'); renderTopoMap();
    var rec = mapPositions.find(function(p){ return p.id === 'person:1149495006'; });
    var L = topoLayout['person:1149495006'] || null;
    return JSON.stringify({mem: rec ? [rec.x, rec.y] : null, lay: L ? [L.x, L.y] : null, n: mapPositions.length});
  })()`);
  check('V236-59 restore on load: saved layout returns from the server after reload (localStorage dropped)', locked2 && sup4.ok && Number(errBeforeReload) === 0 && restored.mem && restored.mem[0] === 111 && restored.mem[1] === 222 && restored.lay && restored.lay[0] === 111 && restored.lay[1] === 222 && restored.n >= before.n, JSON.stringify({restored: restored, errBeforeReload: errBeforeReload}));
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('topoResetLayoutBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const cleared = await evj(`(function(){
    var viaLoad = []; try { viaLoad = loadColl(KEY_MAPPOS, []); } catch(e){}
    var L = topoLayout['person:1149495006'] || null;
    topoViewSet('mind'); renderTopoMap();
    var M = topoLayout['person:1149495006'] || null;
    topoViewSet('canvas'); renderTopoMap();
    return JSON.stringify({n: mapPositions.length, ls: viaLoad.length, lay: L ? [L.x, L.y] : null, mind: M ? [M.x, M.y] : null});
  })()`);
  await sleep(2000);
  let srvState2 = await api('/api/state', sup4.token);
  let srvMp2 = (srvState2.data && srvState2.data.mapPositions) || [];
  if (srvMp2.length !== 0) { await sleep(3000); srvState2 = await api('/api/state', sup4.token); srvMp2 = (srvState2.data && srvState2.data.mapPositions) || []; }
  check('V236-60 reset to default: saved positions cleared (memory + localStorage + server) and the dragged node returns to its computed place (canvas + mind)', cleared.n === 0 && cleared.ls === 0 && cleared.lay && !(cleared.lay[0] === 111 && cleared.lay[1] === 222) && cleared.mind && !(cleared.mind[0] === 77 && cleared.mind[1] === 188) && srvMp2.length === 0, JSON.stringify({cleared: cleared, srvMp: srvMp2.length}));

  // ---- v2.46-FULLSCREEN: fullscreen button + Esc exit, both views, zoom visible ----
  // requestFullscreen needs a real user gesture: synthetic .click() via
  // executeJavaScript has no transient activation, so click with real input
  // events at the button's centre; Esc likewise via a real key event.
  check('V236-61 static: fullscreen button + functions present in build', built.indexOf('topoFsBtn') >= 0 && built.indexOf('topoToggleFullscreen') >= 0 && built.indexOf('topoSyncFsBtn') >= 0 && built.indexOf('fullscreenchange') >= 0 && built.indexOf('تمام‌صفحه') >= 0 && built.indexOf('view-topomap:fullscreen') >= 0, 'fsBtn=' + built.indexOf('topoFsBtn'));
  async function clickEl(id) {
    const r = await evj(`(function(){ var b=document.getElementById(${J(id)}); if(!b) return JSON.stringify({ok:false}); var rc=b.getBoundingClientRect(); return JSON.stringify({ok:true, x: rc.left + rc.width/2, y: rc.top + rc.height/2}); })()`);
    if (!r.ok) return false;
    const x = Math.round(r.x), y = Math.round(r.y);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: x, y: y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: x, y: y, button: 'left', clickCount: 1 });
    return true;
  }
  async function pressEsc() {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape', key: 'Escape', code: 'Escape' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape', key: 'Escape', code: 'Escape' });
  }
  async function fsState() {
    return evj(`(function(){ var z=document.getElementById('topoZoomCtl'); var b=document.getElementById('topoFsBtn'); return JSON.stringify({fs: document.fullscreenElement ? document.fullscreenElement.id : '', zoomVis: z ? (getComputedStyle(z).display !== 'none') : false, btn: b ? b.textContent : '', view: (typeof topoViewGet==='function'?topoViewGet():''), hasSave: !!document.getElementById('topoSaveLayoutBtn'), hasReset: !!document.getElementById('topoResetLayoutBtn')}); })()`);
  }
  await ev(`(function(){ showView('topomap'); topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  await sleep(600);
  const fsPre = await fsState();
  const fsClicked = await clickEl('topoFsBtn');
  const fsOn = await waitFor(async () => { const s = await fsState(); return s.fs === 'view-topomap'; }, 8000, 'fullscreen on (canvas)');
  const fsCanvas = await fsState();
  check('V236-62 canvas: fullscreen button enters fullscreen on the map section, zoom control visible, save/reset buttons present', fsPre.view === 'canvas' && fsPre.zoomVis === true && fsPre.hasSave === true && fsPre.hasReset === true && fsClicked === true && fsOn === true && fsCanvas.fs === 'view-topomap' && fsCanvas.zoomVis === true && fsCanvas.btn === 'خروج از تمام‌صفحه', JSON.stringify({pre: fsPre, clicked: fsClicked, on: fsOn, after: fsCanvas}));
  await pressEsc();
  const fsOff = await waitFor(async () => { const s = await fsState(); return s.fs === ''; }, 8000, 'Esc exits fullscreen (canvas)');
  const fsAfterEsc = await fsState();
  check('V236-63 Esc exits fullscreen (canvas) and the button label returns', fsOff === true && fsAfterEsc.fs === '' && fsAfterEsc.btn === 'تمام‌صفحه', JSON.stringify({off: fsOff, after: fsAfterEsc}));
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(600);
  const fsMindPre = await fsState();
  await clickEl('topoFsBtn');
  const fsMindOn = await waitFor(async () => { const s = await fsState(); return s.fs === 'view-topomap'; }, 8000, 'fullscreen on (mind)');
  const fsMind = await fsState();
  await pressEsc();
  const fsMindOff = await waitFor(async () => { const s = await fsState(); return s.fs === ''; }, 8000, 'Esc exits fullscreen (mind)');
  check('V236-64 mind: zoom control visible, fullscreen enters and Esc exits', fsMindPre.view === 'mind' && fsMindPre.zoomVis === true && fsMindOn === true && fsMind.fs === 'view-topomap' && fsMind.btn === 'خروج از تمام‌صفحه' && fsMindOff === true, JSON.stringify({pre: fsMindPre, on: fsMindOn, after: fsMind, off: fsMindOff}));
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('topoSaveLayoutBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const fsSaved = await evj(`(function(){ return JSON.stringify({n: mapPositions.length}); })()`);
  await ev(`(function(){ document.getElementById('topoResetLayoutBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const fsCleared = await evj(`(function(){ return JSON.stringify({n: mapPositions.length}); })()`);
  check('V236-65 save/reset buttons still work after the fullscreen cycle', fsSaved.n >= before.n && fsCleared.n === 0, JSON.stringify({saved: fsSaved, cleared: fsCleared, beforeN: before.n}));
  await ev(`(function(){ topoViewSet('org'); renderTopoMap(); return 'ok'; })()`);
  await sleep(600);
  const fsOrgPre = await fsState();
  await clickEl('topoFsBtn');
  const fsOrgOn = await waitFor(async () => { const s = await fsState(); return s.fs === 'view-topomap'; }, 8000, 'fullscreen on (org)');
  await pressEsc();
  const fsOrgOff = await waitFor(async () => { const s = await fsState(); return s.fs === ''; }, 8000, 'Esc exits fullscreen (org)');
  await ev(`(function(){ topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  check('V236-66 org view: zoom control hidden (org has no zoom), fullscreen still works and Esc exits', fsOrgPre.view === 'org' && fsOrgPre.zoomVis === false && fsOrgOn === true && fsOrgOff === true, JSON.stringify({pre: fsOrgPre, on: fsOrgOn, off: fsOrgOff}));

  // ---- v2.54-MAP-PERF: search / drag / live update without a full rebuild ----
  // NOTE (check setup): no showView/topoViewSet here — the view is already
  // topomap/canvas from V236-66, and topoViewSet calls store.save(), whose
  // completion renderAll + the 5s pull re-render would move the counter for
  // reasons unrelated to the action under test. renderTopoMap() alone saves
  // nothing, so the counter is stable until the tested action runs.
  // The live monitor is also stopped for these checks: every probe
  // completion calls applyCheckResult -> store.save() -> renderAll, which
  // rebuilds the map (+1, plus +1 more when the pull re-applies the saved
  // record) — that is background noise, not the tested action. It is
  // restarted after V236-69.
  await ev(`(function(){ if (typeof stopMonitor === 'function') stopMonitor(); return 'ok'; })()`);
  await sleep(1000); /* let in-flight monitor probes finish so the counter is quiet */
  const s67 = await evj(`(function(){
    renderTopoMap();
    var q = document.getElementById('topoSearch');
    var before = topoFullRenderCount;
    var nodes = document.querySelectorAll('.topo-node').length;
    var person = topoGraph.nodes.filter(function(n){ return n.kind === 'person'; })[0];
    var q0 = person ? person.label.split(' ')[0] : '';
    q.value = q0; q.dispatchEvent(new Event('input', { bubbles: true }));
    return JSON.stringify({before: before, nodes: nodes, q: q.value, q0: q0});
  })()`);
  await sleep(700); /* debounce 200ms + apply */
  const s67b = await evj(`(function(){
    var hits = document.querySelectorAll('.topo-node.topo-hit').length;
    var dims = document.querySelectorAll('.topo-node.topo-dim').length;
    var nodes = document.querySelectorAll('.topo-node').length;
    var edgeDims = document.querySelectorAll('#topoSvg [data-edge].topo-dim').length;
    return JSON.stringify({after: topoFullRenderCount, hits: hits, dims: dims, nodes: nodes, edgeDims: edgeDims, search: topoState.search});
  })()`);
  check('V236-67 v2.54-MAP-PERF search: typing filters in place — no full rebuild, node count stable, hits highlighted + rest dimmed', s67b.after === s67.before && s67b.nodes === s67.nodes && s67.q0.length >= 2 && s67b.hits > 0 && s67b.dims > 0 && s67b.edgeDims > 0 && s67b.search === s67.q0, JSON.stringify({before: s67, after: s67b}));
  await ev(`(function(){ var q = document.getElementById('topoSearch'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(700);
  const s67c = await evj(`(function(){
    return JSON.stringify({after: topoFullRenderCount, hits: document.querySelectorAll('.topo-node.topo-hit').length, dims: document.querySelectorAll('.topo-node.topo-dim').length});
  })()`);
  check('V236-67b v2.54-MAP-PERF search clear: highlight/dim classes removed, still no full rebuild', s67c.after === s67.before && s67c.hits === 0 && s67c.dims === 0, JSON.stringify(s67c));
  const d68a = await evj(`(function(){
    renderTopoMap();
    var id = 'person:1149495006';
    var el = document.querySelector('#topoNodes [data-id="' + id + '"]');
    if (!el) return JSON.stringify({ok: false});
    var r = el.getBoundingClientRect();
    var e = topoGraph.edges.filter(function(x){ return x.from === id || x.to === id; })[0];
    var p = e ? document.querySelector('#topoSvg [data-edge="' + CSS.escape(e.id) + '"]') : null;
    return JSON.stringify({ok: true, id: id, x: r.left + r.width / 2, y: r.top + r.height / 2, left: el.style.left, top: el.style.top, edgeId: e ? e.id : '', d0: p ? p.getAttribute('d') : '', count: topoFullRenderCount});
  })()`);
  if (d68a.ok) {
    await ev(`(function(){ var el = document.querySelector('#topoNodes [data-id="person:1149495006"]'); var r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1})); return 'ok'; })()`);
    await sleep(100);
    await ev(`(function(){ var w = document.getElementById('topoWorld'); var el = document.querySelector('#topoNodes [data-id="person:1149495006"]'); var r = el.getBoundingClientRect(); w.dispatchEvent(new PointerEvent('pointermove', {bubbles: true, cancelable: true, clientX: r.left + r.width / 2 + 60, clientY: r.top + r.height / 2 + 40, pointerId: 1})); return 'ok'; })()`);
    await sleep(400); /* rAF fires, topoMoveNodeEdges runs */
  }
  const d68b = await evj(`(function(){
    var id = 'person:1149495006';
    var el = document.querySelector('#topoNodes [data-id="' + id + '"]');
    var e = topoGraph.edges.filter(function(x){ return x.from === id || x.to === id; })[0];
    var p = e ? document.querySelector('#topoSvg [data-edge="' + CSS.escape(e.id) + '"]') : null;
    return JSON.stringify({count: topoFullRenderCount, left: el ? el.style.left : '', top: el ? el.style.top : '', d1: p ? p.getAttribute('d') : '', drag: !!topoDrag, moved: topoDrag ? topoDrag.moved : -1});
  })()`);
  check('V236-68 v2.54-MAP-PERF drag: a drag frame moves only the dragged node + its edges — no full rebuild', d68a.ok === true && d68b.count === d68a.count && d68b.left !== d68a.left && d68b.d1 !== '' && d68b.d1 !== d68a.d0 && d68b.drag === true && d68b.moved >= 4, JSON.stringify({before: d68a, after: d68b}));
  await ev(`(function(){ var w = document.getElementById('topoWorld'); var el = document.querySelector('#topoNodes [data-id="person:1149495006"]'); if (el) { var r = el.getBoundingClientRect(); w.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1})); } return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ topoClearSavedPositions(); renderTopoMap(); return 'ok'; })()`); /* drag test saved a moved position — restore the clean state V236-60 left */
  await sleep(5500); /* the clear (and the drag-end save) complete async: their renderAll + the 5s pull re-apply must land BEFORE the next counter capture, not inside it */
  const s69 = await evj(`(function(){
    renderTopoMap();
    var srv = null;
    topoGraph.nodes.forEach(function(n){ if (!srv && n.kind === 'server' && document.querySelector('#topoNodes [data-id="' + CSS.escape(n.id) + '"]')) srv = n; });
    if (!srv) return JSON.stringify({ok: false});
    var before = topoFullRenderCount;
    var prevLive = JSON.parse(JSON.stringify(topoLive));
    var prevAt = topoLiveAt;
    topoLive[srv.dataId] = { id: srv.dataId, status: 'down' };
    topoLiveAt = Date.now(); topoLiveComplete = true;
    topoApplyLive();
    var el = document.querySelector('#topoNodes [data-id="' + CSS.escape(srv.id) + '"]');
    var tag = el ? el.querySelector('.tag.live-down') : null;
    var strip = (document.getElementById('topoHealth') || {}).textContent || '';
    var r = {ok: true, before: before, after: topoFullRenderCount, hasTag: !!tag, tagText: tag ? tag.textContent : '', stripDown: strip.indexOf('قطع') >= 0, srvId: srv.id};
    topoLive = prevLive; topoLiveAt = prevAt; topoApplyLive();
    return JSON.stringify(r);
  })()`);
  check('V236-69 v2.54-MAP-PERF live update: topoApplyLive changes only the health strip + the server live tag — no full rebuild', s69.ok === true && s69.after === s69.before && s69.hasTag === true && s69.tagText.indexOf('قطع') >= 0 && s69.stripDown === true, JSON.stringify(s69));
  await ev(`(function(){ if (typeof startMonitor === 'function') startMonitor(); return 'ok'; })()`); /* restart the live monitor stopped for the counter checks */
  check('V236-70 v2.54-MAP-PERF static: incremental functions + counter + marker present (marker comment asserted on the template source — JS comments are minified out of the build, v2.34 lesson)', built.indexOf('topoApplySearch') >= 0 && built.indexOf('topoApplyLive') >= 0 && built.indexOf('topoMoveNodeEdges') >= 0 && built.indexOf('topoFullRenderCount') >= 0 && tplSrc.indexOf('v2.54-MAP-PERF') >= 0 && built.indexOf('topoApplySearch,200') >= 0, 'applySearch=' + built.indexOf('topoApplySearch') + ' marker=' + tplSrc.indexOf('v2.54-MAP-PERF'));

  // ---- v2.56-MAP-PERF5: probe completion must not rebuild the map ----
  // The fifth rebuild path (§44): every probe completion ran
  // applyCheckResult -> store.save() -> v2RecordSave -> unconditional
  // renderAll -> renderTopoMap. After the fix the trailing render runs
  // only when a change actually arrived from the server, so a probe
  // completion leaves the counter alone. The monitor stays stopped
  // for this check (same isolation as V236-67..69) and the probe is
  // driven exactly the way startMonitor drives it.
  await ev(`(function(){ if (typeof stopMonitor === 'function') stopMonitor(); return 'ok'; })()`);
  await sleep(1000); /* let in-flight monitor probes finish so the counter is quiet */
  const s71 = await evj(`(function(){
    renderTopoMap();
    var srv = null;
    topoGraph.nodes.forEach(function(n){ if (!srv && n.kind === 'server') srv = n; });
    if (!srv) return JSON.stringify({ok: false});
    var s = servers.find(function(x){ return x.id === srv.dataId; });
    /* NOTE: no regex literal here — inside this template literal a
       \/ escape collapses to / and breaks the evaluated code
       (SyntaxError); slice(0,4) is the same probeable-address test. */
    if (!s || (!s.host && (s.address || '').slice(0, 4) !== 'http')) return JSON.stringify({ok: false, noProbe: true});
    window.__v71srv = s.id;
    var before = topoFullRenderCount;
    var prevCheck = s.lastCheck || '';
    probeServer(s).then(function(r){ applyCheckResult(s, r); });
    return JSON.stringify({ok: true, before: before, prevCheck: prevCheck, srvId: s.id});
  })()`);
  let s71done = false;
  if (s71.ok) {
    s71done = await waitFor(async () => {
      const cur = await evj(`(function(){ var s = servers.find(function(x){ return x.id === window.__v71srv; }); return JSON.stringify({lc: (s && s.lastCheck) || ''}); })()`);
      return cur.lc && cur.lc !== s71.prevCheck;
    }, 12000, 'V236-71 probe completion');
    await sleep(3000); /* record-save POST + post-POST pull + one 5s poll tick must all land inside the window */
  }
  const s71b = await evj(`(function(){
    var s = servers.find(function(x){ return x.id === window.__v71srv; });
    return JSON.stringify({after: topoFullRenderCount, status: s ? s.status : '', lastCheck: (s && s.lastCheck) || ''});
  })()`);
  check('V236-71 v2.56-MAP-PERF5 probe: a monitoring-probe completion while the live map is open does NOT rebuild the map (counter stable, probe result landed)', s71.ok === true && s71done === true && s71b.after === s71.before && s71b.lastCheck !== '' && s71b.lastCheck !== s71.prevCheck, JSON.stringify({before: s71, done: s71done, after: s71b}));

  // ---- v2.56-MAP-PERF5: a local edit + save still refreshes its own view ----
  // The audit behind the fix: every edit flow renders its own view
  // synchronously (saveServer -> renderServerList), so gating the
  // save's trailing renderAll cannot hide a local edit. Proved here
  // through the real server-form flow: rename a server, save, the
  // servers list shows the new name at once, and the record reaches
  // the server (the record save still works after the gating).
  const s72a = await evj(`(function(){
    showView('servers'); renderServerList();
    var s = servers[0];
    if (!s) return JSON.stringify({ok: false});
    window.__v72srv = s.id; window.__v72old = s.name || '';
    var btn = document.querySelector('[data-sact="edit"][data-id="' + CSS.escape(s.id) + '"]');
    if (!btn) return JSON.stringify({ok: false, noBtn: true});
    btn.click();
    return JSON.stringify({ok: true, id: s.id, old: s.name || ''});
  })()`);
  await sleep(800);
  const s72b = await evj(`(function(){
    var inp = document.getElementById('sName');
    if (!inp) return JSON.stringify({ok: false, noForm: true, dlg: !!document.getElementById('adminDlg')});
    var nv = (window.__v72old || 'server') + ' (72)';
    inp.value = nv; window.__v72new = nv;
    var saveBtn = document.getElementById('serverSaveBtn');
    if (!saveBtn) return JSON.stringify({ok: false, noSave: true});
    saveBtn.click();
    return JSON.stringify({ok: true, nv: nv});
  })()`);
  await sleep(500);
  const s72c = await evj(`(function(){
    var list = document.getElementById('serverList');
    var txt = list ? list.textContent : '';
    return JSON.stringify({shown: txt.indexOf(window.__v72new || '') >= 0, view: (typeof view !== 'undefined' ? view : '')});
  })()`);
  let s72persist = false;
  if (s72b.ok && s72c.shown) {
    await sleep(3000); /* the async record save must reach the server */
    const tok = await ev(`(function(){ return (typeof admin !== 'undefined' && admin.token) || ''; })()`);
    const recs = await api('/api/records?since=0&token=' + encodeURIComponent(tok));
    try {
      const arr = (recs.data && recs.data.records) || [];
      s72persist = arr.some(function (r) { return r.collection === 'servers' && r.id === s72a.id && r.data && r.data.name === s72b.nv; });
    } catch (e) { s72persist = false; }
  }
  check('V236-72 v2.56-MAP-PERF5 local edit: renaming a server through the real form refreshes the servers list at once and the record still reaches the server', s72a.ok === true && s72b.ok === true && s72c.shown === true && s72persist === true, JSON.stringify({open: s72a, save: s72b, list: s72c, persisted: s72persist}));
  /* restore the old name (direct mutation + save + list render, the same calls saveServer makes) so later checks see the pilot state */
  await ev(`(function(){ var s = servers.find(function(x){ return x.id === window.__v72srv; }); if (s) { s.name = window.__v72old; } store.save(); renderServerList(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(function(){ if (typeof startMonitor === 'function') startMonitor(); return 'ok'; })()`); /* restart the live monitor stopped for V236-71 */

  // ---- v2.63-MAP-EXPORT: live-map image export (standalone SVG + PNG raster) ----
  check('V236-73 static: export button + functions + marker present in build', built.indexOf('topoExportBtn') >= 0 && built.indexOf('topoExportImage') >= 0 && built.indexOf('topoExportSvgString') >= 0 && built.indexOf('خروجی تصویر') >= 0 && built.indexOf('topoLastExport') >= 0 && tplSrc.indexOf('v2.63-MAP-EXPORT') >= 0, 'btn=' + built.indexOf('topoExportBtn'));
  await ev(`(function(){ showView('topomap'); topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  await sleep(800);
  const exSvg = await evj(`(function(){ var s = topoExportSvgString(); if (!s) return JSON.stringify({ok:false}); return JSON.stringify({ok:true, len: s.length, hasSvg: s.indexOf('<svg') === 0, hasTitle: s.indexOf('نقشه سامانه') >= 0, nodes: (s.match(/data-node="/g)||[]).length, paths: (s.match(/<path /g)||[]).length, w: s.indexOf('width="1240"') >= 0}); })()`);
  check('V236-74 canvas: topoExportSvgString builds a standalone SVG (title, node rects, edge paths, 1240 wide)', exSvg.ok === true && exSvg.hasSvg === true && exSvg.hasTitle === true && exSvg.nodes >= 10 && exSvg.paths >= 5 && exSvg.w === true, JSON.stringify(exSvg));
  const exSvgDl = await evj(`(async function(){ window.topoLastExport = null; var ok = await topoExportImage('svg'); return JSON.stringify({ok: ok, last: window.topoLastExport}); })()`);
  check('V236-75 canvas: topoExportImage(svg) downloads an SVG and records topoLastExport', exSvgDl.ok === true && exSvgDl.last && exSvgDl.last.format === 'svg' && exSvgDl.last.ok === true && exSvgDl.last.bytes > 1000 && (exSvgDl.last.name || '').indexOf('tida-map-') === 0, JSON.stringify(exSvgDl));
  const exPng = await evj(`(async function(){ window.topoLastExport = null; var ok = await topoExportImage('png'); return JSON.stringify({ok: ok, last: window.topoLastExport}); })()`);
  check('V236-76 canvas: topoExportImage(png) rasterizes to a real PNG blob (bytes>0, 2x canvas dims)', exPng.ok === true && exPng.last && exPng.last.format === 'png' && exPng.last.ok === true && exPng.last.bytes > 1000 && exPng.last.w === 2480, JSON.stringify(exPng));
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(800);
  const exMind = await evj(`(async function(){ var s = topoExportSvgString(); window.topoLastExport = null; var ok = await topoExportImage('svg'); return JSON.stringify({svg: !!s, circles: s ? (s.match(/<circle /g)||[]).length : 0, labels: s ? s.indexOf('نمای زنده') >= 0 : false, ok: ok, last: window.topoLastExport}); })()`);
  check('V236-77 mind: export SVG has node circles + labels and SVG download works in mind view', exMind.svg === true && exMind.circles >= 10 && exMind.labels === true && exMind.ok === true && exMind.last && exMind.last.format === 'svg', JSON.stringify(exMind));
  await ev(`(function(){ topoViewSet('canvas'); renderTopoMap(); window.topoLastExport = null; return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('topoExportBtn').click(); return 'ok'; })()`);
  // v2.68-AUDIT: the button fires topoExportImage('png') un-awaited and the
  // 2x rasterization is async — a fixed 1500ms sleep raced it under load
  // (battery3 read {}); poll for topoLastExport instead.
  let exBtn = {};
  await waitFor(async () => {
    const r = await evj(`(function(){ return JSON.stringify(window.topoLastExport || {}); })()`);
    if (r.format === 'png' && r.ok === true && r.bytes > 1000) { exBtn = r; return true; }
    return false;
  }, 15000, 'toolbar export PNG');
  check('V236-78 toolbar: the export button downloads a PNG of the current map', exBtn.format === 'png' && exBtn.ok === true && exBtn.bytes > 1000, JSON.stringify(exBtn));
  await ev(`(function(){ topoViewSet('org'); renderTopoMap(); return 'ok'; })()`);
  await sleep(600);
  const exOrg = await evj(`(function(){ return JSON.stringify({svg: topoExportSvgString(), btn: !!document.getElementById('topoExportBtn')}); })()`);
  await ev(`(function(){ topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  check('V236-79 org: export is not available in the org view (null SVG) but the button stays', exOrg.svg === null && exOrg.btn === true, JSON.stringify(exOrg));

  // ---- v2.70-MAP-MINIMAP: mini-map overview + keyboard shortcuts ----
  check('V236-80 static: mini-map element + functions + marker present in build', built.indexOf('topoMiniMap') >= 0 && built.indexOf('topoMiniSvg') >= 0 && built.indexOf('topoMiniSync') >= 0 && built.indexOf('topoMiniPanTo') >= 0 && built.indexOf('topoMapKeys') >= 0 && built.indexOf('topoMiniView') >= 0 && tplSrc.indexOf('v2.70-MAP-MINIMAP') >= 0, 'mini=' + built.indexOf('topoMiniMap') + ' keys=' + built.indexOf('topoMapKeys'));
  // v2.71-AUDIT: mini-map radii must follow the var(--radius) system (V224-2) — v2.75 shipped px radii here.
  check('V236-85 static: mini-map radii use var(--radius), no px radius in .topo-minimap rules', built.indexOf('.topo-minimap{') >= 0 && built.indexOf('border-radius:var(--radius)') >= 0 && built.indexOf('border-radius:calc(var(--radius)/4)') >= 0 && !/\.topo-minimap[^{]*\{[^}]*border-radius:[0-9]+px/.test(built), 'mini=' + built.indexOf('.topo-minimap{'));
  await ev(`(function(){ topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  await sleep(800);
  const mmCanvas = await evj(`(function(){
    var mm = document.getElementById('topoMiniMap');
    if (!mm) return JSON.stringify({ok: false, noMm: true});
    var cs = getComputedStyle(mm);
    var svg = document.getElementById('topoMiniSvg');
    var vw = document.getElementById('topoMiniView');
    var dots = svg ? (svg.innerHTML.match(/<circle /g) || []).length : 0;
    return JSON.stringify({ok: true, shown: cs.display !== 'none', w: mm.clientWidth, h: mm.clientHeight, dots: dots, vwW: vw ? vw.clientWidth : 0, vwH: vw ? vw.clientHeight : 0, viewBox: svg ? svg.getAttribute('viewBox') : ''});
  })()`);
  check('V236-81 canvas: mini-map is visible with node dots + a viewport rectangle', mmCanvas.ok === true && mmCanvas.shown === true && mmCanvas.w >= 170 && mmCanvas.w <= 185 && mmCanvas.h >= 110 && mmCanvas.h <= 125 && mmCanvas.dots >= 10 && mmCanvas.vwW > 20 && mmCanvas.vwH > 20 && (mmCanvas.viewBox || '').indexOf('0 0 1240 ') === 0, JSON.stringify(mmCanvas));
  const mmPan = await evj(`(function(){
    var zm = topoZoomCur();
    var before = {x: zm.x, y: zm.y, z: zm.z};
    var mm = document.getElementById('topoMiniMap');
    var r = mm.getBoundingClientRect();
    var cx = r.left + r.width * 0.25, cy = r.top + r.height * 0.25;
    mm.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: cx, clientY: cy}));
    var after = {x: topoZoomCur().x, y: topoZoomCur().y, z: topoZoomCur().z};
    return JSON.stringify({before: before, after: after});
  })()`);
  check('V236-82 canvas: clicking the top-left quarter of the mini-map pans the main view toward that point', mmPan.after.x > mmPan.before.x && mmPan.after.y > mmPan.before.y && mmPan.after.z === mmPan.before.z, JSON.stringify(mmPan));
  await ev(`(function(){ topoMindZoomReset(); return 'ok'; })()`);
  await sleep(400);
  const mmKeys = await evj(`(function(){
    var z0 = topoZoomCur();
    var before = {x: z0.x, y: z0.y, z: z0.z};
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
    var panned = {x: topoZoomCur().x, y: topoZoomCur().y, z: topoZoomCur().z};
    document.dispatchEvent(new KeyboardEvent('keydown', {key: '+', bubbles: true, cancelable: true}));
    var zoomed = {x: topoZoomCur().x, y: topoZoomCur().y, z: topoZoomCur().z};
    document.dispatchEvent(new KeyboardEvent('keydown', {key: '0', bubbles: true, cancelable: true}));
    var fitted = {x: topoZoomCur().x, y: topoZoomCur().y, z: topoZoomCur().z};
    var ids = Object.keys(topoLayout || {});
    var cardOpen = false, cardClosed = false;
    if (ids.length) { topoOpenCard(ids[0]); cardOpen = document.getElementById('topoCard').style.display !== 'none'; }
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    cardClosed = document.getElementById('topoCard').style.display === 'none';
    return JSON.stringify({before: before, panned: panned, zoomed: zoomed, fitted: fitted, cardOpen: cardOpen, cardClosed: cardClosed});
  })()`);
  check('V236-83 canvas: keyboard shortcuts — ArrowRight pans 80px, + zooms in, 0 fits, Esc closes the node card', mmKeys.panned.x === mmKeys.before.x - 80 && mmKeys.panned.y === mmKeys.before.y && mmKeys.zoomed.z > mmKeys.panned.z && mmKeys.fitted.z === 1 && mmKeys.fitted.x === 0 && mmKeys.fitted.y === 0 && mmKeys.cardOpen === true && mmKeys.cardClosed === true, JSON.stringify(mmKeys));
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(800);
  const mmMind = await evj(`(function(){
    var mm = document.getElementById('topoMiniMap');
    var svg = document.getElementById('topoMiniSvg');
    var vw = document.getElementById('topoMiniView');
    if (!mm || !svg) return JSON.stringify({ok: false});
    var cs = getComputedStyle(mm);
    return JSON.stringify({ok: true, shown: cs.display !== 'none', dots: (svg.innerHTML.match(/<circle /g) || []).length, vwW: vw ? vw.clientWidth : 0, vwH: vw ? vw.clientHeight : 0});
  })()`);
  await ev(`(function(){ topoViewSet('canvas'); renderTopoMap(); return 'ok'; })()`);
  check('V236-84 mind: mini-map stays visible in the live view with node dots + viewport rectangle', mmMind.ok === true && mmMind.shown === true && mmMind.dots >= 10 && mmMind.vwW > 20 && mmMind.vwH > 20, JSON.stringify(mmMind));

  // ---- v2.81-MAP-LIVE: manual live refresh + stale-data warning + busy-flag recovery ----
  check('V236-89 static: live-refresh button + functions + stale marker present in build', built.indexOf('topoLiveRefreshBtn') >= 0 && built.indexOf('topoFetchLive') >= 0 && built.indexOf('topoLiveSummaryHtml') >= 0 && built.indexOf('به‌روز کن') >= 0 && built.indexOf('live-stale') >= 0 && tplSrc.indexOf('v2.81-MAP-LIVE') >= 0, 'btn=' + built.indexOf('topoLiveRefreshBtn') + ' marker=' + tplSrc.indexOf('v2.81-MAP-LIVE'));
  const liveRef = await evj(`(async function(){
    var b = document.getElementById('topoLiveRefreshBtn');
    if (!b) return JSON.stringify({ok: false});
    var t0 = Date.now();
    while (topoLiveBusy && Date.now() - t0 < 5000) await new Promise(function(r){ setTimeout(r, 200); });
    b.click();
    await new Promise(function(r){ setTimeout(r, 3000); });
    var strip = (document.getElementById('topoHealth') || {}).textContent || '';
    return JSON.stringify({ok: true, btn: true, ageMs: Date.now() - topoLiveAt, busy: topoLiveBusy, staleShown: strip.indexOf('داده قدیمی است') >= 0});
  })()`);
  check('V236-90 live: refresh button triggers a fresh live fetch (topoLiveAt recent, not busy, no stale warning)', liveRef.ok === true && liveRef.btn === true && liveRef.ageMs < 10000 && liveRef.busy === false && liveRef.staleShown === false, JSON.stringify(liveRef));
  const liveStale = await evj(`(function(){
    topoLiveAt = Date.now() - 180000;
    topoRenderHealth(topoGraph);
    var strip = (document.getElementById('topoHealth') || {}).textContent || '';
    var shown = strip.indexOf('داده قدیمی است') >= 0;
    topoFetchLive();
    return JSON.stringify({shown: shown});
  })()`);
  await sleep(3000);
  check('V236-91 live: live data older than 2 minutes shows the «داده قدیمی است» warning in the health strip', liveStale.shown === true, JSON.stringify(liveStale));
  const liveBusy = await evj(`(async function(){
    var orig = store._fetch;
    store._fetch = function(){ return Promise.resolve({status: 500}); };
    topoLiveBusy = false;
    try { await topoFetchLive(); } catch (e) {}
    var busyAfter = topoLiveBusy;
    store._fetch = orig;
    topoFetchLive();
    return JSON.stringify({busyAfter: busyAfter});
  })()`);
  await sleep(2500);
  check('V236-92 live: a failed live fetch releases the busy flag (polling survives the failure)', liveBusy.busyAfter === false, JSON.stringify(liveBusy));

  // ---- cleanup: remove the staged pool + sysCode, restore scopes ----
  await ev(`(function(){
    ticketPools = ticketPools.filter(function(p){ return p.id !== 'POOL-V236'; });
    var s = servers[0]; if (s) { s.sysCode = ''; s.sysVersion = ''; s.sysUpdatedAt = ''; }
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; }); if (op) op.scopes = [];
    store.save();
    return 'ok';
  })()`);
  await sleep(1500);

  // ---- console errors ----
  const nErr = await errCount();
  check('V236-25 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`RESULT v236 checks=${checks} failures=${fails} seconds=${secs}`);
  console.log('=== v236 driver done ===');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
