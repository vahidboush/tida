// check-v235.js — v2.35 driver: ticket categories = legacy system structure
// (9 cats / 52 topics, راه ب) + migration of old tickets, searchable
// requester combo in the ticket list. Runs in the Electron harness
// (run-v2.sh: fresh server, pilot state, sup 1234). Usage:
// node driver/run-one.js check-v235.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v235';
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
  console.log('=== v235 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  // NOTE: JS /* */ comments are stripped by the build minifier (v2.34 lesson),
  // so only code strings + the HTML comment marker are asserted here.
  check('V235-0 built HTML shows v4.11 (APP_VERSION + migration fn + combo + new cat ids)', built.indexOf('APP_VERSION="4.11"') >= 0 && built.indexOf('migrateTicketCatsV235') >= 0 && built.indexOf('v2.35-REQFILTER') >= 0 && built.indexOf('tc-sibna') >= 0 && built.indexOf('tc-timecard-1') >= 0 && built.indexOf('ticketRequesterInput') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="4.11"') >= 0));
  check('V235-0b clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v235' } });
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
  check('V235-1 login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health', '');
  check('V235-2 /api/health returns appVersion 4.11', health.status === 200 && health.data && health.data.appVersion === '4.11', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V235-3 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));

  // ---- in-page seed: 9 categories / 52 topics, no old ids ----
  const seed = await evj(`(function(){
    var oldIds = ['tc-hw','tc-sw','tc-net','tc-sys','tc-acc','tc-sec','tc-com','tc-edu','tc-req'];
    var topics = ticketCats.reduce(function(a,c){ return a + ((c.topics||[]).length); }, 0);
    var hasOld = oldIds.some(function(id){ return ticketCats.some(function(c){ return c.id === id; }); });
    var hasNew = ['tc-internet','tc-saman','tc-hardware','tc-network','tc-software','tc-timecard','tc-training','tc-suggest','tc-sibna'].every(function(id){ return ticketCats.some(function(c){ return c.id === id; }); });
    return JSON.stringify({cats: ticketCats.length, topics: topics, hasOld: hasOld, hasNew: hasNew});
  })()`);
  check('V235-0c live ticketCats: 9 categories / 52 topics, no old-seed ids', seed.cats === 9 && seed.topics === 52 && seed.hasOld === false && seed.hasNew === true, JSON.stringify(seed));

  // ---- ticket form: 9 categories, two-step (category -> topic) ----
  await ev(`(function(){ showView('tickets'); resetTicketForm(); return 'ok'; })()`);
  await sleep(1200);
  const form0 = await evj(`(function(){ return JSON.stringify({cats: document.getElementById('tCategory').options.length, assignee: !!document.getElementById('tAssignee')}); })()`);
  check('V235-4 ticket form: 9 categories, no tAssignee field', form0.cats === 9 && form0.assignee === false, JSON.stringify(form0));
  const formTopics = await evj(`(function(){
    var out = {};
    var c = document.getElementById('tCategory');
    ['tc-software','tc-saman','tc-sibna','tc-timecard'].forEach(function(id){
      c.value = id; c.dispatchEvent(new Event('change', {bubbles:true}));
      var opts = [...document.getElementById('tTopic').options].map(function(o){ return o.textContent; });
      out[id] = {n: opts.length, names: opts.join('|')};
    });
    return JSON.stringify(out);
  })()`);
  check('V235-5 category tc-software fills 13 topics', formTopics['tc-software'] && formTopics['tc-software'].n === 14, JSON.stringify(formTopics['tc-software']));
  check('V235-6 category tc-saman fills 10 topics', formTopics['tc-saman'] && formTopics['tc-saman'].n === 11, JSON.stringify(formTopics['tc-saman']));
  check('V235-7 category tc-sibna fills 3 topics incl. «بودجه»', formTopics['tc-sibna'] && formTopics['tc-sibna'].n === 4 && formTopics['tc-sibna'].names.indexOf('بودجه') >= 0, JSON.stringify(formTopics['tc-sibna']));
  check('V235-8 category tc-timecard fills 2 topics incl. «تعریف چهره»', formTopics['tc-timecard'] && formTopics['tc-timecard'].n === 3 && formTopics['tc-timecard'].names.indexOf('تعریف چهره') >= 0, JSON.stringify(formTopics['tc-timecard']));

  // ---- routing engine: topic owners on the new topics ----
  // Topic owner: سیبنا — بودجه -> آرش نظری (roster role-sw 3033414540، کارشناس نرم‌افزار).
  // Topic owner: نظام پیشنهادات — درخواست صدور گواهی -> بهروز کریمی (roster op 2442925281)
  // as a stand-in fixture: the real owner (کارشناس اداره آموزش) is set by the
  // supervisor in Settings; the check proves the topic-owner mechanism on the new topic.
  const setup = await evj(`(function(){
    var catS = ticketCatById('tc-sibna');
    var tpS = catS.topics.find(function(x){ return x.id === 'tc-sibna-1'; });
    tpS.ownerRule = { kind: 'person', id: '3033414540' };
    var catG = ticketCatById('tc-suggest');
    var tpG = catG.topics.find(function(x){ return x.id === 'tc-suggest-2'; });
    tpG.ownerRule = { kind: 'person', id: '2442925281' };
    store.save();
    return JSON.stringify({sibna: tpS.ownerRule, suggest: tpG.ownerRule});
  })()`);
  check('V235-9 routing fixtures set (topic owners on tc-sibna-1 + tc-suggest-2)', setup.sibna && setup.sibna.id === '3033414540' && setup.suggest && setup.suggest.id === '2442925281', JSON.stringify(setup));
  const rSibna = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-sibna', topicId: 'tc-sibna-1' }, false); return JSON.stringify(r); })()`);
  check('V235-10 topic owner wins: سیبنا — بودجه -> آرش نظری (کارشناس نرم‌افزار، مالک موضوع)', rSibna.assigneeId === '3033414540' && (rSibna.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(rSibna));
  const rSug = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest', topicId: 'tc-suggest-2' }, false); return JSON.stringify(r); })()`);
  check('V235-11 topic owner wins: نظام پیشنهادات — درخواست صدور گواهی -> مالک موضوع', rSug.assigneeId === '2442925281' && (rSug.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(rSug));

  // ---- routing simulator ----
  await openSettings('routing');
  await ev(`(function(){
    document.getElementById('simCat').value = 'tc-sibna';
    document.getElementById('simCat').dispatchEvent(new Event('change', {bubbles:true}));
    document.getElementById('simTopic').value = 'tc-sibna-1';
    document.getElementById('simRequester').value = 'U-P023';
    document.getElementById('routingSimBtn').click(); return 'ok';
  })()`);
  await sleep(800);
  const simOut = await ev(`(function(){ return (document.getElementById('routingSimOut')||{}).textContent||''; })()`);
  check('V235-12 simulator: «تیکت سیبنا — بودجه کجا می‌ره؟» -> آرش نظری (مالک موضوع)', simOut.indexOf('آرش نظری') >= 0 && simOut.indexOf('مالک موضوع') >= 0, simOut);

  // ---- saveTicket end-to-end: topic + routing log land on the ticket ----
  await ev(`(function(){ showView('tickets'); resetTicketForm(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){
    document.getElementById('tTitle').value = 'تست v235 سیبنا بودجه';
    var c = document.getElementById('tCategory'); c.value = 'tc-sibna'; c.dispatchEvent(new Event('change', {bubbles:true}));
    var t = document.getElementById('tTopic'); t.value = 'tc-sibna-1';
    document.getElementById('tRequester').value = 'U-P023';
    document.getElementById('tDesc').value = 'بودجه سیبنا باز نمی‌شود — تست v235';
    document.getElementById('ticketSaveBtn').click(); return 'ok';
  })()`);
  await sleep(2000);
  const created = await evj(`(function(){ var t = tickets.find(function(x){ return x.title === 'تست v235 سیبنا بودجه'; }); return JSON.stringify(t ? {id: t.id, code: t.code, topicId: t.topicId, assigneeId: t.assigneeId, log: (t.routingLog||[]).length, how: ((t.routingLog||[])[0]||{}).how || ''} : null); })()`);
  check('V235-13 saveTicket: topic + owner assignee + routing log on the ticket', created && created.topicId === 'tc-sibna-1' && created.assigneeId === '3033414540' && created.log >= 1 && (created.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(created));

  // ---- migration: stage old data, run migrateTicketCatsV235, assert ----
  const mig = await evj(`(function(){
    ticketCats.push({ id: 'tc-hw', name: 'سخت‌افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: true, topics: [{ id: 'tc-hw-1', name: 'موضوع قدیمی' }] });
    tickets.push(normalizeTicket({ id: 'T-V235-MIG', code: 'T-V235-MIG', title: 'تیکت قدیمی v235', desc: 'صحنه مهاجرت', type: 'incident', categoryId: 'tc-hw', topicId: 'tc-hw-1', priority: 'medium', status: 'open', requesterId: 'U-P023', createdAt: new Date().toISOString() }));
    routingRules.push({ id: 'RR-V235-DEAD1', subjectKind: 'category', subjectId: 'tc-hw', destKind: 'person', destId: '2442925281' });
    routingRules.push({ id: 'RR-V235-DEAD2', subjectKind: 'topic', subjectId: 'tc-com-3', destKind: 'person', destId: '2442925281' });
    try { localStorage.removeItem('kb-seed-mig-v2.35-cats'); } catch (e) {}
    var changed = migrateTicketCatsV235();
    var t = tickets.find(function(x){ return x.id === 'T-V235-MIG'; });
    var hasOldCat = ticketCats.some(function(c){ return c.id === 'tc-hw'; });
    var hasNewCats = ['tc-internet','tc-saman','tc-hardware','tc-network','tc-software','tc-timecard','tc-training','tc-suggest','tc-sibna'].every(function(id){ return ticketCats.some(function(c){ return c.id === id; }); });
    var deadGone = !routingRules.some(function(r){ return r.id === 'RR-V235-DEAD1' || r.id === 'RR-V235-DEAD2'; });
    return JSON.stringify({changed: changed, cat: t ? t.categoryId : '?', topic: t ? t.topicId : '?', hasOldCat: hasOldCat, hasNewCats: hasNewCats, deadGone: deadGone});
  })()`);
  check('V235-14 migration: old ticket remapped (tc-hw -> tc-hardware, topic cleared) + old cat gone + dead rules dropped', mig.changed === true && mig.cat === 'tc-hardware' && mig.topic === '' && mig.hasOldCat === false && mig.hasNewCats === true && mig.deadGone === true, JSON.stringify(mig));
  const mig2 = await ev(`(function(){ return String(migrateTicketCatsV235()); })()`);
  check('V235-15 migration is idempotent (second call changes nothing)', mig2 === 'false', 'second=' + mig2);
  await ev(`(function(){ tickets = tickets.filter(function(t){ return t.id !== 'T-V235-MIG'; }); try { localStorage.setItem('kb-seed-mig-v2.35-cats', '1'); } catch(e){} store.save(); return 'ok'; })()`);
  await sleep(1500);
  const migClean = await ev(`(function(){ return tickets.some(function(t){ return t.id === 'T-V235-MIG'; }) ? 'still-there' : 'gone'; })()`);
  check('V235-16 migration cleanup: staged ticket removed, flag restored', migClean === 'gone', migClean);

  // ---- searchable requester combo (v2.35-REQFILTER) ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(1200);
  const combo0 = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    return JSON.stringify({hasInput: !!inp, hasList: !!list, oldSel: !!document.getElementById('ticketRequesterSel'), ph: inp ? inp.placeholder : ''});
  })()`);
  check('V235-17 combo exists (input + list), old select gone, placeholder «همه درخواست‌کننده‌ها»', combo0.hasInput === true && combo0.hasList === true && combo0.oldSel === false && combo0.ph === 'همه درخواست‌کننده‌ها', JSON.stringify(combo0));
  // Type a full name -> one match -> click it -> filter narrows to his 2 pilot tickets.
  const comboClick = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'کیان نجفی';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var items = Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]')).map(function(el){ return {id: el.dataset.id, txt: el.textContent}; });
    var match = items.filter(function(x){ return x.id; })[0];
    if (match) {
      var el = list.querySelector('.combo-item[data-id="' + match.id + '"]');
      el.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}));
    }
    var filtered = ticketFilteredList();
    return JSON.stringify({items: items, filter: ticketRequesterFilter, n: filtered.length, allMine: filtered.every(function(t){ return t.requesterId === 'U-P075'; }), inputVal: inp.value});
  })()`);
  await sleep(800);
  check('V235-18 combo click: type «کیان نجفی» -> 1 match, click filters to his 2 tickets', comboClick.filter === 'U-P075' && comboClick.n === 2 && comboClick.allMine === true && comboClick.inputVal.indexOf('کیان نجفی') >= 0, JSON.stringify(comboClick));
  // Clear via «همه درخواست‌کننده‌ها».
  const comboClear = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = '';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var all = list.querySelector('.combo-item[data-id=""]');
    if (all) all.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}));
    return JSON.stringify({filter: ticketRequesterFilter, inputVal: inp.value, n: ticketFilteredList().length});
  })()`);
  check('V235-19 combo clear: «همه درخواست‌کننده‌ها» empties the filter', comboClear.filter === '' && comboClear.inputVal === '' && comboClear.n >= 15, JSON.stringify(comboClear));
  // Keyboard: type + ArrowDown x2 + Enter selects the first match.
  const comboKb = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'کیان نجفی';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var firstId = (Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]')).filter(function(x){ return x.dataset.id; })[0] || {}).dataset;
    inp.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    inp.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    inp.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    return JSON.stringify({firstId: firstId ? firstId.id : '', filter: ticketRequesterFilter});
  })()`);
  check('V235-20 combo keyboard: ArrowDown x2 + Enter selects the first match', comboKb.filter === 'U-P075' && comboKb.firstId === 'U-P075', JSON.stringify(comboKb));
  await ev(`(function(){ ticketRequesterFilter = ''; renderTicketList(); return 'ok'; })()`);
  await sleep(600);
  // Cap: a common letter matches 79 users -> 50 items + «دقیق‌تر جستجو کنید».
  const comboCap = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'ا';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var items = Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]')).filter(function(x){ return x.dataset.id; });
    return JSON.stringify({real: items.length, more: (list.textContent || '').indexOf('دقیق‌تر جستجو کنید') >= 0});
  })()`);
  check('V235-21 combo cap: «ا» matches 79 users -> 50 items + «دقیق‌تر جستجو کنید»', comboCap.real === 50 && comboCap.more === true, JSON.stringify(comboCap));
  // No match.
  const comboNo = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'zzz';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var items = Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]')).filter(function(x){ return x.dataset.id; });
    return JSON.stringify({real: items.length, empty: (list.textContent || '').indexOf('موردی پیدا نشد') >= 0});
  })()`);
  check('V235-22 combo no-match: «zzz» -> 0 items + «موردی پیدا نشد»', comboNo.real === 0 && comboNo.empty === true, JSON.stringify(comboNo));
  // Escape closes the list.
  const comboEsc = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    return JSON.stringify({disp: list.style.display});
  })()`);
  check('V235-23 combo Escape closes the list', comboEsc.disp === 'none', JSON.stringify(comboEsc));
  // Dark theme: combo renders + screenshot.
  await setTheme(true);
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(1000);
  const comboDark = await evj(`(function(){
    var inp = document.getElementById('ticketRequesterInput');
    var list = document.getElementById('ticketRequesterList');
    inp.focus();
    inp.value = 'کیان';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    var cs = list ? getComputedStyle(list) : null;
    return JSON.stringify({vis: list ? list.style.display : 'missing', bg: cs ? cs.backgroundColor : ''});
  })()`);
  check('V235-24 combo in dark theme: list opens with a themed background', comboDark.vis !== 'none' && comboDark.bg !== '' && comboDark.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(comboDark));
  await shot('v235-combo-dark.png');
  await setTheme(false);
  await ev(`(function(){ ticketRequesterFilter = ''; renderTickets(); return 'ok'; })()`);
  await sleep(800);

  // ---- category editor: deleting a topic with tickets is refused ----
  await ev(`(function(){ openCatEditor('tc-sibna'); return 'ok'; })()`);
  await sleep(1000);
  const catEd = await evj(`(function(){
    var rows = document.querySelectorAll('.cat-topic-row').length;
    var row = document.querySelector('.cat-topic-row[data-tid="tc-sibna-1"]');
    var btn = row ? row.querySelector('.cat-topic-del') : null;
    if (btn) btn.click();
    return JSON.stringify({rows: rows, hasBtn: !!btn});
  })()`);
  await sleep(800);
  const catEdAfter = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('.cat-topic-row').length, toast: (document.getElementById('toast')||{}).textContent||''}); })()`);
  check('V235-25 category editor: tc-sibna has 3 topic rows; deleting tc-sibna-1 (has tickets) is refused', catEd.rows === 3 && catEd.hasBtn === true && catEdAfter.rows === 3 && catEdAfter.toast.indexOf('نمی‌شود حذفش کرد') >= 0, JSON.stringify({ before: catEd, after: catEdAfter }));
  await ev(`(function(){ var b=document.getElementById('catCancel'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- console errors ----
  const nErr = await errCount();
  check('V235-26 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`RESULT v235 checks=${checks} failures=${fails} seconds=${secs}`);
  console.log('=== v235 driver done ===');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
