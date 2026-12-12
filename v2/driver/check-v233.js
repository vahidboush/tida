// check-v233.js — v2.33 driver: ticket routing + management (item 46),
// categories/topics, phonebook standards, org/personal mobile, new AD
// fields + write-back, AI agent mode (item 45). Runs in the Electron
// harness (run-v2.sh: fresh server, pilot state, sup 1234, AD -> local
// slapd, safety lock OFF). Usage: node driver/run-one.js check-v233.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v233';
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
  console.log('=== v233 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V233-0 built HTML shows v4.23 (side-ver + APP_VERSION)', built.indexOf('APP_VERSION="4.23"') >= 0 && built.indexOf('4.23') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="4.23"') >= 0));
  check('V233-0b 9 categories with topics in the seed (tc-timecard/tc-training/tc-suggest/tc-sibna + tc-timecard-1)', built.indexOf('tc-timecard') >= 0 && built.indexOf('tc-training') >= 0 && built.indexOf('tc-suggest') >= 0 && built.indexOf('tc-sibna') >= 0 && built.indexOf('tc-timecard-1') >= 0 && built.indexOf('کارت ساعت') >= 0 && built.indexOf('سیبنا') >= 0, 'tc-timecard=' + built.indexOf('tc-timecard') + ' tc-sibna=' + built.indexOf('tc-sibna'));
  check('V233-0c clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v233' } });
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') {
      try { win.webContents.executeJavaScript(`(function(){ window.__testConsoleErrors=window.__testConsoleErrors||[]; window.__testConsoleErrors.push(${J(e.message || 'console error')}); return 'ok'; })()`); } catch (err) {}
    }
  });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- phonebook OFFLINE (fresh profile, no server init yet) ----
  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const off = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||''}); })()`);
  check('V233-1 offline phonebook: empty + connection message, no rows', off.rows === 0 && off.empty.indexOf('سرور وصل') >= 0, JSON.stringify(off));
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V233-2 login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health', '');
  check('V233-3 /api/health returns appVersion 4.23', health.status === 200 && health.data && health.data.appVersion === '4.23', JSON.stringify(health.data || health));

  // ---- phonebook NEW standards: empty by default, >=3 chars, server search ----
  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const pb0 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||'', ph: (document.getElementById('pbSearch')||{}).placeholder||''}); })()`);
  // v2.68-AUDIT: since v2.64-PHONEBOOK the phonebook opens with the first 50
  // contacts by default; the v2.33 "empty + guide" open state is gone.
  // The >=3-char rule still holds: a 2-char query does not search, so the
  // default 50-row list stays shown.
  check('V233-4 phonebook opens with the first 50 contacts by default (v2.64)', pb0.rows === 50, JSON.stringify(pb0));
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حس'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(900);
  const pb2 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||''}); })()`);
  check('V233-5 2-char query does not search (default 50-row list stays)', pb2.rows === 50, JSON.stringify(pb2));
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حسین همدانی'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  const pb3ok = await waitFor(async () => {
    const n = await ev(`(function(){ return document.querySelectorAll('#pbList .pb-row').length; })()`);
    return Number(n) === 1;
  }, 15000, 'phonebook search 1 row');
  const pb3 = await evj(`(function(){ var r=document.querySelector('#pbList .pb-row'); return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, mark: !!document.querySelector('#pbList mark'), text: r ? r.textContent : ''}); })()`);
  check('V233-6 search «حسین همدانی» finds 1 row with highlighted match + 2101', pb3ok && pb3.rows === 1 && pb3.mark === true && pb3.text.indexOf('2101') >= 0, JSON.stringify(pb3));
  await shot('v233-phonebook-search.png');
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='۲۱۰۱'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(1200);
  const pb4 = await ev(`(function(){ return document.querySelectorAll('#pbList .pb-row').length; })()`);
  check('V233-7 NO reverse search: «۲۱۰۱» finds 0 rows', Number(pb4) === 0, 'rows=' + pb4);
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حسین'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(1200);
  const pb5 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, count: (document.getElementById('pbCount')||{}).textContent||''}); })()`);
  check('V233-8 search «حسین»: rows capped at 50', pb5.rows <= 50, JSON.stringify(pb5));
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);
  // Direct API: no q -> empty; q=2101 -> empty (no reverse search server-side).
  const dNoQ = await api('/api/directory', '');
  const dQ = await api('/api/directory?q=' + encodeURIComponent('حسین'), '');
  const dNum = await api('/api/directory?q=2101', '');
  check('V233-9 /api/directory: no q = empty, q=حسین > 0, q=2101 = empty', dNoQ.status === 200 && Array.isArray(dNoQ.data.entries) && dNoQ.data.entries.length === 0 && dQ.status === 200 && dQ.data.entries.length > 0 && dQ.data.entries.length <= 50 && Array.isArray(dNum.data.entries) && dNum.data.entries.length === 0, JSON.stringify({ noQ: dNoQ.data.entries && dNoQ.data.entries.length, q: dQ.data.entries && dQ.data.entries.length, num: dNum.data.entries && dNum.data.entries.length }));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V233-10 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  const supToken = sup.token || '';
  await setTheme(true);
  await shot('v233-login-dark.png');
  await setTheme(false);

  // ---- ticket form: 9 categories, two-step (category -> topic), no assignee ----
  await ev(`(function(){ showView('tickets'); resetTicketForm(); return 'ok'; })()`);
  await sleep(1200);
  const form0 = await evj(`(function(){ return JSON.stringify({cats: document.getElementById('tCategory').options.length, assignee: !!document.getElementById('tAssignee'), topics: document.getElementById('tTopic').options.length}); })()`);
  check('V233-11 ticket form: 9 categories, no tAssignee field', form0.cats === 9 && form0.assignee === false, JSON.stringify(form0));
  await ev(`(function(){ var c=document.getElementById('tCategory'); c.value='tc-timecard'; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(800);
  const form1 = await evj(`(function(){ var opts=[...document.getElementById('tTopic').options].map(o=>o.textContent); return JSON.stringify({n: opts.length, hasClock: opts.join(' ').indexOf('تعریف چهره') >= 0, hint: (document.getElementById('tRrHint')||{}).textContent||''}); })()`);
  check('V233-12 category tc-timecard fills 2 topics incl. «تعریف چهره»', form1.n === 3 && form1.hasClock === true, JSON.stringify(form1));
  await ev(`(function(){ var rq=document.getElementById('tRequester'); rq.value='U-P023'; var t=document.getElementById('tTopic'); t.value='tc-timecard-1'; t.dispatchEvent(new Event('change', {bubbles:true})); updateTicketRrHint(); return 'ok'; })()`);
  await sleep(800);
  const hint1 = await ev(`(function(){ return (document.getElementById('tRrHint')||{}).textContent||''; })()`);
  check('V233-13 topic hint shows a routing preview (no pointer advance)', hint1.indexOf('مسیریابی') >= 0 || hint1.indexOf('صف سرپرست') >= 0 || hint1.indexOf('می‌رسد') >= 0, hint1);

  // ---- routing engine: set up data through the app's own state, then test ----
  // Topic owner: کارت ساعت -> بهروز کریمی (roster op 2442925281).
  // Pool منطقه ۲: نیما عسگری + بهروز کریمی. Rule: موضوع tc-training-1 -> pool-r2.
  const setup = await evj(`(function(){
    var cat = ticketCatById('tc-timecard');
    var tp = cat.topics.find(function(x){ return x.id === 'tc-timecard-1'; });
    tp.ownerRule = { kind: 'person', id: '2442925281' };
    var pool = ticketPools.find(function(p){ return p.id === 'pool-r2'; });
    pool.memberIds = ['1149495006', '2442925281'];
    routingRules.push({ id: 'RR-TEST-1', subjectKind: 'topic', subjectId: 'tc-training-1', destKind: 'pool', destId: 'pool-r2' });
    store.save();
    return JSON.stringify({owner: tp.ownerRule, members: pool.memberIds, rules: routingRules.length});
  })()`);
  check('V233-14 routing fixtures set (topic owner + pool members + rule)', setup.owner && setup.owner.id === '2442925281' && setup.members && setup.members.length === 2 && setup.rules >= 1, JSON.stringify(setup));
  const rOwner = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-timecard', topicId: 'tc-timecard-1' }, false); return JSON.stringify(r); })()`);
  check('V233-15 topic owner wins: کارت ساعت -> بهروز کریمی (مالک موضوع)', rOwner.assigneeId === '2442925281' && (rOwner.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(rOwner));
  const rRule = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-training', topicId: 'tc-training-1' }, false); return JSON.stringify(r); })()`);
  check('V233-16 general rule wins: tc-training-1 -> pool-r2 member (قانون ارجاع)', (rRule.assigneeId === '1149495006' || rRule.assigneeId === '2442925281') && (rRule.how || '').indexOf('قانون ارجاع') >= 0, JSON.stringify(rRule));
  const rRot = await evj(`(function(){
    var a = routePoolPick(ticketPools.find(function(p){ return p.id === 'pool-r2'; }), true);
    var b = routePoolPick(ticketPools.find(function(p){ return p.id === 'pool-r2'; }), true);
    return JSON.stringify({a: a, b: b});
  })()`);
  check('V233-17 pool rotation alternates between the two members', rRot.a !== rRot.b && ((rRot.a === '1149495006' && rRot.b === '2442925281') || (rRot.a === '2442925281' && rRot.b === '1149495006')), JSON.stringify(rRot));
  /* v2.36-POOLAUTO: چرخش روی اعضای مؤثر زنده است (poolEffectiveMembers) — در فیکسچر همه راهبرها ALL_UNITS دارند، پس عضو pool-r2 فقط دو نفره نیست */
  const rLoc = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest', requesterId: 'U-P023' }, false); var eff = poolEffectiveMembers(ticketPools.find(function(p){ return p.id === 'pool-r2'; })); return JSON.stringify({ assigneeId: r.assigneeId, how: r.how, eff: eff }); })()`);
  check('V233-18 location routing: requester U-P023 (منطقه ۲) -> pool-r2 effective member (گروه)', rLoc.eff.indexOf(rLoc.assigneeId) >= 0 && (rLoc.how || '').indexOf('گروه') >= 0, JSON.stringify(rLoc));
  const rAbs = await evj(`(function(){
    var today = new Date(); var d = function(off){ var t = new Date(today.getTime() + off*86400000); return t.toISOString().slice(0,10); };
    absences.push({ id: 'AB-TEST-1', personId: '1149495006', kind: 'مرخصی', from: d(-1), to: d(1), substituteId: '2442925281' });
    store.save();
    var sub = routeSubstituteFor('1149495006');
    var pick = routePoolPick(ticketPools.find(function(p){ return p.id === 'pool-r2'; }), false);
    var eff = poolEffectiveMembers(ticketPools.find(function(p){ return p.id === 'pool-r2'; }));
    return JSON.stringify({sub: sub, pick: pick, eff: eff});
  })()`);
  /* v2.36-POOLAUTO: pick باید عضو مؤثر باشد و غایب (نیما) را رد کند — نه لزوماً بهروز، چون چرخش روی همه اعضای مؤثر است */
  check('V233-19 absence: نیما غایب -> substitute بهروز, pool pick skips him', rAbs.sub === '2442925281' && rAbs.eff.indexOf(rAbs.pick) >= 0 && rAbs.pick !== '1149495006', JSON.stringify(rAbs));
  await ev(`(function(){ absences = absences.filter(function(a){ return a.id !== 'AB-TEST-1'; }); store.save(); return 'ok'; })()`);
  const rQueue = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest' }, false); return JSON.stringify(r); })()`);
  check('V233-20 no coverage -> supervisor queue', rQueue.assigneeId === '' && (rQueue.how || '').indexOf('صف سرپرست') >= 0, JSON.stringify(rQueue));

  // ---- saveTicket end-to-end: topic + routing log land on the ticket ----
  await ev(`(function(){ showView('tickets'); resetTicketForm(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('tTitle').value = 'تست v233 کارت ساعت';
    var c = document.getElementById('tCategory'); c.value = 'tc-timecard'; c.dispatchEvent(new Event('change', {bubbles:true}));
    var t = document.getElementById('tTopic'); t.value = 'tc-timecard-1';
    document.getElementById('tRequester').value = 'U-P023';
    document.getElementById('tDesc').value = 'کارت ساعت منطقه ۲ کار نمی‌کند — تست v233';
    document.getElementById('ticketSaveBtn').click(); return 'ok';
  })()`);
  await sleep(2000);
  const created = await evj(`(function(){ var t = tickets.find(function(x){ return x.title === 'تست v233 کارت ساعت'; }); return JSON.stringify(t ? {id: t.id, code: t.code, topicId: t.topicId, assigneeId: t.assigneeId, log: (t.routingLog||[]).length, how: ((t.routingLog||[])[0]||{}).how || ''} : null); })()`);
  check('V233-21 saveTicket: topic + owner assignee + routing log on the ticket', created && created.topicId === 'tc-timecard-1' && created.assigneeId === '2442925281' && created.log >= 1 && (created.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(created));
  const tId = created ? created.id : '';
  // Detail drawer shows the topic + routing log.
  await ev(`(function(){ openTicketDetail(${J(tId)}); return 'ok'; })()`);
  await sleep(1200);
  const det = await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); return JSON.stringify({txt: d ? d.textContent : '', topicSel: (document.getElementById('tDetailTopic')||{}).value || ''}); })()`);
  check('V233-22 ticket detail shows topic + routing log (مالک موضوع -> بهروز کریمی)', det.txt.indexOf('کارت ساعت') >= 0 && det.txt.indexOf('مالک موضوع') >= 0 && det.txt.indexOf('بهروز کریمی') >= 0 && det.topicSel === 'tc-timecard-1', JSON.stringify({ topicSel: det.topicSel, hasLog: det.txt.indexOf('مالک موضوع') >= 0 }));
  await shot('v233-ticket-detail.png');

  // ---- ticket management: edit / reassign with reason / close+reopen / merge / bulk / filter ----
  await ev(`(function(){
    document.getElementById('tDetailTitle').value = 'تست v233 کارت ساعت (ویرایش‌شده)';
    document.getElementById('tDetailSave').click(); return 'ok';
  })()`);
  await sleep(1500);
  const edited = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); return JSON.stringify(t ? {title: t.title, hist: (t.history||[]).map(function(h){ return h.text; }).join(' | ')} : null); })()`);
  check('V233-23 edit after submit: title changed + history entry', edited && edited.title === 'تست v233 کارت ساعت (ویرایش‌شده)' && (edited.hist || '').indexOf('عنوان از') >= 0, JSON.stringify(edited));
  await ev(`(function(){ openTicketDetail(${J(tId)}); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){
    var a = document.getElementById('tDetailAssignee'); a.value = '1149495006';
    document.getElementById('tDetailReassignReason').value = 'تست جابه‌جایی v233';
    document.getElementById('tDetailSave').click(); return 'ok';
  })()`);
  await sleep(1500);
  const reassigned = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); return JSON.stringify(t ? {a: t.assigneeId, log: (t.routingLog||[]).map(function(e){ return e.how; }).join(' | ')} : null); })()`);
  check('V233-24 reassign with reason: assignee changes + manual-move routing log', reassigned && reassigned.a === '1149495006' && (reassigned.log || '').indexOf('جابه‌جایی دستی') >= 0 && (reassigned.log || '').indexOf('تست جابه‌جایی v233') >= 0, JSON.stringify(reassigned));
  await ev(`(function(){ window.prompt = function(){ return 'تست بستن v233'; }; var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); ticketCloseWithReason(t); return 'ok'; })()`);
  await sleep(1500);
  const closed = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); return JSON.stringify(t ? {st: t.status, hist: (t.history||[]).map(function(h){ return h.text; }).join(' | ')} : null); })()`);
  check('V233-25 close with reason: status closed + reason in history', closed && closed.st === 'closed' && (closed.hist || '').indexOf('تست بستن v233') >= 0, JSON.stringify(closed));
  await ev(`(function(){ openTicketDetail(${J(tId)}); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ document.getElementById('tDetailStatus').value = 'open'; document.getElementById('tDetailSave').click(); return 'ok'; })()`);
  await sleep(1500);
  const reopened = await ev(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); return t ? t.status : 'missing'; })()`);
  check('V233-26 reopen from the detail editor works', reopened === 'open', 'status=' + reopened);
  // Merge: a duplicate ticket, then merge it into the first one.
  const dup = await evj(`(function(){
    var keep = tickets.find(function(x){ return x.id === ${J(tId)}; });
    var other = { id: 'T-V233-DUP', code: 'T-V233-DUP', title: 'تست v233 کارت ساعت (تکراری)', desc: 'تکراری', type: 'incident', categoryId: 'tc-timecard', topicId: 'tc-timecard-1', priority: 'medium', status: 'new', requesterId: 'U-P023', assigneeId: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [{ text: 'پیام تکراری' }], history: [{ text: 'تاریخچه تکراری' }], routingLog: [] };
    tickets.push(other); store.save();
    mergeTickets(keep, other); store.save();
    return JSON.stringify({mergedInto: other.mergedInto, otherSt: other.status, keepMsgs: keep.messages.length, keepHist: keep.history.length});
  })()`);
  check('V233-27 merge duplicate: other closed with mergedInto, messages+history kept', dup && dup.mergedInto === tId && dup.otherSt === 'closed' && dup.keepMsgs >= 1 && dup.keepHist >= 2, JSON.stringify(dup));
  // Bulk action: select the kept ticket + one pilot ticket, set priority high.
  const bulk = await evj(`(function(){
    showView('tickets'); ticketViewMode = 'table'; renderTicketList();
    ticketBulkSel.clear(); ticketBulkSel.add(${J(tId)});
    var other = tickets.find(function(t){ return t.id !== ${J(tId)} && t.status !== 'closed'; });
    if (other) ticketBulkSel.add(other.id);
    renderTicketList();
    var bar = document.getElementById('ticketBulkBar');
    if (!bar) return JSON.stringify({bar: false});
    document.getElementById('bulkPrio').value = 'high';
    document.getElementById('bulkApplyBtn').click();
    return JSON.stringify({bar: true, otherId: other ? other.id : ''});
  })()`);
  await sleep(1500);
  const bulkAfter = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === ${J(tId)}; }); var o = ${J(bulk.otherId || '')} ? tickets.find(function(x){ return x.id === ${J(bulk.otherId || '')}; }) : null; return JSON.stringify({t: t ? t.priority : '', o: o ? o.priority : ''}); })()`);
  check('V233-28 bulk action: priority high applied to both selected tickets', bulk && bulk.bar === true && bulkAfter.t === 'high' && bulkAfter.o === 'high', JSON.stringify({ bulk: bulk, after: bulkAfter }));
  // Advanced filter: requester + date range.
  const filt = await evj(`(function(){
    ticketRequesterFilter = 'U-P023'; ticketDateFrom = ''; ticketDateTo = '';
    var list = ticketFilteredList();
    var allMine = list.every(function(t){ return t.requesterId === 'U-P023'; });
    ticketDateFrom = '2999-01-01';
    var none = ticketFilteredList().length;
    ticketRequesterFilter = ''; ticketDateFrom = ''; ticketDateTo = '';
    return JSON.stringify({n: list.length, allMine: allMine, none: none});
  })()`);
  check('V233-29 advanced filter: requester filter narrows, future date range empties', filt && filt.n >= 1 && filt.allMine === true && filt.none === 0, JSON.stringify(filt));

  // ---- routing admin UI: section + simulator + category editor guard ----
  await openSettings('routing');
  const rMgr = await evj(`(function(){ var el=document.querySelector('.set-sec[data-setsec="routing"]'); return JSON.stringify({vis: el ? getComputedStyle(el).display : 'missing', txt: el ? el.textContent : '', sim: !!document.getElementById('routingSimBtn')}); })()`);
  check('V233-30 routing admin section (sup): pools + rules + absences + simulator', rMgr.vis !== 'none' && rMgr.txt.indexOf('شهرداری مرکز') >= 0 && rMgr.txt.indexOf('منطقه ۲') >= 0 && rMgr.sim === true, JSON.stringify({ vis: rMgr.vis, sim: rMgr.sim }));
  await shot('v233-routing-admin.png');
  await ev(`(function(){
    document.getElementById('simCat').value = 'tc-timecard';
    document.getElementById('simCat').dispatchEvent(new Event('change', {bubbles:true}));
    document.getElementById('simTopic').value = 'tc-timecard-1';
    document.getElementById('simRequester').value = 'U-P023';
    document.getElementById('routingSimBtn').click(); return 'ok';
  })()`);
  await sleep(800);
  const simOut = await ev(`(function(){ return (document.getElementById('routingSimOut')||{}).textContent||''; })()`);
  check('V233-31 simulator: «تیکت کارت ساعت از منطقه ۳ کجا می‌ره؟» -> بهروز کریمی (مالک موضوع)', simOut.indexOf('بهروز کریمی') >= 0 && simOut.indexOf('مالک موضوع') >= 0, simOut);
  // Category editor: deleting a topic that has tickets is refused.
  await ev(`(function(){ openCatEditor('tc-timecard'); return 'ok'; })()`);
  await sleep(1000);
  const catEd = await evj(`(function(){
    var rows = document.querySelectorAll('.cat-topic-row').length;
    var toastBefore = (document.getElementById('toast')||{}).textContent||'';
    var row = document.querySelector('.cat-topic-row[data-tid="tc-timecard-1"]');
    var btn = row ? row.querySelector('.cat-topic-del') : null;
    if (btn) btn.click();
    return JSON.stringify({rows: rows, hasBtn: !!btn});
  })()`);
  await sleep(800);
  const catEdAfter = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('.cat-topic-row').length, toast: (document.getElementById('toast')||{}).textContent||''}); })()`);
  check('V233-32 category editor: deleting a topic with tickets is refused (row stays)', catEd.rows === 2 && catEd.hasBtn === true && catEdAfter.rows === 2 && catEdAfter.toast.indexOf('نمی‌شود حذفش کرد') >= 0, JSON.stringify({ before: catEd, after: catEdAfter }));
  await ev(`(function(){ var b=document.getElementById('catCancel'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- AD fields in the user form + mobilePersonal in the directory ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const uForm = await evj(`(function(){
    var ids = ['uMobile','uMobilePersonal','uIpPhone','uEmployeeID','uDisplayName','uDescription','uUserPrincipalName','uManager','uMemberOf','uCompany','uDivision','uWhenCreated','uLastLogon'];
    var out = {};
    ids.forEach(function(id){ var e = document.getElementById(id); out[id] = e ? {dis: !!e.disabled} : 'missing'; });
    return JSON.stringify(out);
  })()`);
  check('V233-33 user form has all 13 new AD fields (7 editable + 6 display-only)', uForm.uMobile && uForm.uMobile.dis === false && uForm.uMobilePersonal && uForm.uMobilePersonal.dis === false && uForm.uIpPhone && uForm.uIpPhone.dis === false && uForm.uEmployeeID && uForm.uEmployeeID.dis === false && uForm.uDisplayName && uForm.uDisplayName.dis === false && uForm.uDescription && uForm.uDescription.dis === false && uForm.uUserPrincipalName && uForm.uUserPrincipalName.dis === true && uForm.uManager && uForm.uManager.dis === true && uForm.uMemberOf && uForm.uMemberOf.dis === true && uForm.uCompany && uForm.uCompany.dis === true && uForm.uDivision && uForm.uDivision.dis === true && uForm.uWhenCreated && uForm.uWhenCreated.dis === true && uForm.uLastLogon && uForm.uLastLogon.dis === true, JSON.stringify(uForm));
  await shot('v233-user-form-ad-fields.png');
  await ev(`(function(){
    document.getElementById('uMobile').value = '09120001111';
    document.getElementById('uMobilePersonal').value = '09120002222';
    document.getElementById('uIpPhone').value = '4101';
    document.getElementById('uEmployeeID').value = '77881';
    document.getElementById('userSaveBtn').click(); return 'ok';
  })()`);
  await sleep(2000);
  const uSaved = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); return JSON.stringify(u ? {mobile: u.mobile, mp: u.mobilePersonal, ip: u.ipPhone, eid: u.employeeID} : null); })()`);
  check('V233-34 user save persists mobile/mobilePersonal/ipPhone/employeeID', uSaved && uSaved.mobile === '09120001111' && uSaved.mp === '09120002222' && uSaved.ip === '4101' && uSaved.eid === '77881', JSON.stringify(uSaved));
  const dirTok = await api('/api/directory?q=' + encodeURIComponent('حسین همدانی') + '&token=' + encodeURIComponent(supToken), '');
  const dirNoTok = await api('/api/directory?q=' + encodeURIComponent('حسین همدانی'), '');
  const eTok = dirTok.data.entries && dirTok.data.entries[0];
  const eNoTok = dirNoTok.data.entries && dirNoTok.data.entries[0];
  check('V233-35 directory: with token shows personal mobile, without token hides it (org mobile in both)', dirTok.status === 200 && eTok && eTok.mobilePersonal === '09120002222' && eTok.mobile === '09120001111' && dirNoTok.status === 200 && eNoTok && !eNoTok.mobilePersonal && eNoTok.mobile === '09120001111', JSON.stringify({ tok: eTok, noTok: eNoTok }));
  // AD settings: 23 show ticks (11 old + 12 new), 19 sync ticks.
  await openSettings('ad');
  const adUi = await evj(`(function(){ return JSON.stringify({show: document.querySelectorAll('.adFieldShow').length, sync: document.querySelectorAll('.adFieldSync').length}); })()`);
  check('V233-36 AD settings field table: 23 show ticks + 19 sync ticks (display-only have no sync)', adUi.show === 23 && adUi.sync === 19, JSON.stringify(adUi));

  // ---- write-back: direct API on the AD test user + client trigger ----
  const wb1 = await api('/api/ad/user/write-fields', supToken, { token: supToken, nationalId: '0099887721', fields: { mobile: '09120001122' } });
  const lk1 = await api('/api/ad/user/lookup', supToken, { token: supToken, nationalId: '0099887721' });
  check('V233-37 write-back API writes mobile to AD (lookup confirms)', wb1.status === 200 && wb1.data && wb1.data.ok === true && (wb1.data.changed || []).indexOf('mobile') >= 0 && lk1.status === 200 && lk1.data && lk1.data.user && lk1.data.user.mobile === '09120001122', JSON.stringify({ wb: wb1.data, lk: lk1.data && lk1.data.user && lk1.data.user.mobile }));
  const wbClient = await evj(`(function(){
    return adWriteBackUser({ adDn: 'CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local', nationalId: '0099887721', mobile: '09120003344', adWriteBackAt: {} }, { mobile: '' }).then(function(){
      return JSON.stringify({called: true});
    }).catch(function(e){ return JSON.stringify({called: false, err: String(e)}); });
  })()`);
  await sleep(1500);
  const lk2 = await api('/api/ad/user/lookup', supToken, { token: supToken, nationalId: '0099887721' });
  check('V233-38 client adWriteBackUser writes the changed field to AD', wbClient.called === true && lk2.status === 200 && lk2.data && lk2.data.user && lk2.data.user.mobile === '09120003344', JSON.stringify({ client: wbClient, lk: lk2.data && lk2.data.user && lk2.data.user.mobile }));
  // Restore the AD test user, then the lock gate: locked -> 403.
  await api('/api/ad/user/write-fields', supToken, { token: supToken, nationalId: '0099887721', fields: { mobile: '' } });
  const lockOn = await api('/api/ad/safety-lock', supToken, { token: supToken, locked: true });
  const wbLocked = await api('/api/ad/user/write-fields', supToken, { token: supToken, nationalId: '0099887721', fields: { mobile: '09120009999' } });
  const lockOff = await api('/api/ad/safety-lock', supToken, { token: supToken, locked: false });
  const lk3 = await api('/api/ad/user/lookup', supToken, { token: supToken, nationalId: '0099887721' });
  check('V233-39 safety lock ON: write-back 403 + AD unchanged; lock restored OFF', lockOn.status === 200 && wbLocked.status === 403 && lockOff.status === 200 && lk3.data && lk3.data.user && (lk3.data.user.mobile || '') === '', JSON.stringify({ lockOn: lockOn.status, wb: wbLocked.status, lockOff: lockOff.status, mobile: lk3.data && lk3.data.user && lk3.data.user.mobile }));

  // ---- AI: agent-mode switch in settings + API round-trip ----
  await openSettings('ai');
  const aiUi = await evj(`(function(){ return JSON.stringify({has: !!document.getElementById('aiAgentMode'), checked: (document.getElementById('aiAgentMode')||{}).checked === true}); })()`);
  check('V233-40 AI settings show the agent-mode switch (default off)', aiUi.has === true && aiUi.checked === false, JSON.stringify(aiUi));
  const aiGet1 = await api('/api/ai/settings?token=' + encodeURIComponent(supToken), '');
  const aiSet = await api('/api/ai/settings', '', { token: supToken, enabled: false, agentMode: true, ollamaUrl: 'http://localhost:11434', model: 'qwen3.5:4b', timeoutSec: 120, embedModel: 'bge-m3', whisperCmd: '' });
  const aiGet2 = await api('/api/ai/settings?token=' + encodeURIComponent(supToken), '');
  const aiBack = await api('/api/ai/settings', '', { token: supToken, enabled: false, agentMode: false, ollamaUrl: 'http://localhost:11434', model: 'qwen3.5:4b', timeoutSec: 120, embedModel: 'bge-m3', whisperCmd: '' });
  check('V233-41 AI settings API: agentMode round-trips (false -> true -> false)', aiGet1.status === 200 && aiGet1.data && aiGet1.data.agentMode === false && aiSet.status === 200 && aiGet2.status === 200 && aiGet2.data && aiGet2.data.agentMode === true && aiBack.status === 200, JSON.stringify({ g1: aiGet1.data && aiGet1.data.agentMode, set: aiSet.status, g2: aiGet2.data && aiGet2.data.agentMode, back: aiBack.status }));

  // ---- console errors ----
  const nErr = await errCount();
  check('V233-42 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`RESULT v233 checks=${checks} failures=${fails} seconds=${secs}`);
  console.log('=== v233 driver done ===');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
