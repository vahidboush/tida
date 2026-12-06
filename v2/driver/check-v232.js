// check-v232.js — v2.32 driver: live phonebook (item 43), AD auto-sync (44),
// org brand (16), AD group access (2d). Runs in the Electron harness
// (run-v2.sh: fresh server, pilot state, sup 1234, AD -> local slapd).
// Usage (from v2/): node driver/run-one.js check-v232.js (or via run-v2.sh).
// v2.32-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v232';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const started = Date.now();
function log(s) { console.log(s); }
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
function el(sel) { return `document.querySelector(${J(sel)})`; }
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
  // v2.32-LOGIN-TOKEN: the token can lag the level/ran flags under load
  // (PBKDF2 + store.init) — a login that returns an empty token poisons
  // later direct API calls with 401s (V232-29 in the fix3 section run).
  // Poll briefly for the token; never return ok:true with an empty token.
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
function themeNow() {
  return ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
}
function visible(sel) {
  return ev(`(function(){ var e=document.querySelector(${J(sel)}); if(!e) return 'missing'; var r=e.getBoundingClientRect(); var cs=getComputedStyle(e); return JSON.stringify({vis: r.width>0 && r.height>0 && cs.display!=='none' && cs.visibility!=='hidden', w: Math.round(r.width), h: Math.round(r.height)}); })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { vis: false }; } });
}

async function main() {
  console.log('=== v232 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V232-0 built HTML shows v3.47 (side-ver + APP_VERSION)', built.indexOf('APP_VERSION="3.47"') >= 0 && built.indexOf('3.47') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.47"') >= 0));
  check('V232-0b no static phonebook data in either build', built.indexOf('__PHONEBOOK_DATA__') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0 && built.indexOf('__ORG_FAVICON_DATA__') < 0 && builtClean.indexOf('__ORG_FAVICON_DATA__') < 0, 'std=' + built.indexOf('__PHONEBOOK_DATA__') + ' clean=' + builtClean.indexOf('__PHONEBOOK_DATA__'));
  check('V232-0c favicon + apple-touch links exist in the built HTML', built.indexOf('rel="icon"') >= 0 && built.indexOf('apple-touch-icon') >= 0, 'icon=' + built.indexOf('rel="icon"'));
  check('V232-0d clean build has no pilot names (all 6 supervisors + IDs)', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0, 'mhd=' + builtClean.indexOf('محمدیان') + ' hmd=' + builtClean.indexOf('همدانی'));

  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v232' } });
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
  const off = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||'', vis: (document.getElementById('phonebookView')||{style:{}}).style.display}); })()`);
  check('V232-1 offline phonebook: empty + connection message, no rows', off.rows === 0 && off.empty.indexOf('سرور وصل') >= 0, JSON.stringify(off));
  await shot('v232-phonebook-offline.png');
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V232-2 login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health', '');
  check('V232-3 /api/health returns appVersion 3.47', health.status === 200 && health.data && health.data.appVersion === '3.47', JSON.stringify(health.data || health));

  // ---- brand on the login page (item 16) ----
  const brand = await evj(`(function(){ var img=document.querySelector('.login-logo img'); var fav=document.querySelector('link[rel="icon"]'); return JSON.stringify({logo: img ? (img.src||'').slice(0,30) : 'missing', fav: fav ? (fav.href||'').slice(0,30) : 'missing', foot: (document.getElementById('loginVer')||{}).textContent||''}); })()`);
  check('V232-4 login page: org logo img (data jpeg) + favicon link + footer 3.47', brand.logo.indexOf('data:image/jpeg') === 0 && brand.fav.indexOf('data:image/png') === 0 && brand.foot.indexOf('3.47') >= 0, JSON.stringify(brand));
  await setTheme(true);
  await shot('v232-login-dark.png');
  await setTheme(false);

  // ---- phonebook LIVE from the server (item 43; v2.33 standards: server
  // search from 3 chars, no reverse search) — v2.68-AUDIT: since
  // v2.64-PHONEBOOK the phonebook opens with the first 50 contacts by
  // default (pbDefaultRows); the v2.33 "empty by default + guide" is gone.
  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const pb = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||'', data: (typeof PHONEBOOK_DATA!=='undefined') ? PHONEBOOK_DATA.length : 'undef'}); })()`);
  check('V232-5 live phonebook opens with the first 50 contacts by default (v2.64; no static data)', pb.rows === 50 && pb.data !== 100, JSON.stringify(pb));
  await shot('v232-phonebook-light.png');
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حسین همدانی'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  const s1ok = await waitFor(async () => {
    const n = await ev(`(function(){ return document.querySelectorAll('#pbList .pb-row').length; })()`);
    return Number(n) === 1;
  }, 15000, 'phonebook search 1 row');
  const s1 = await evj(`(function(){ var rows=[...document.querySelectorAll('#pbList .pb-row')].map(r=>r.textContent); return JSON.stringify({n: rows.length, t: rows[0]||''}); })()`);
  check('V232-6 phonebook search «حسین همدانی» finds 1 row with 2101', s1ok && s1.n === 1 && s1.t.indexOf('حسین همدانی') >= 0 && s1.t.indexOf('2101') >= 0, JSON.stringify(s1));
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='۲۱۰۱'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(1200);
  const s2 = await ev(`(function(){ return document.querySelectorAll('#pbList .pb-row').length; })()`);
  check('V232-7 phonebook search «۲۱۰۱»: no reverse search in v2.33 (0 rows)', Number(s2) === 0, 'rows=' + s2);
  await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='zzzz-qqq'; s.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(700);
  const s3 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||''}); })()`);
  check('V232-8 phonebook no-match shows the empty message', s3.rows === 0 && s3.empty.indexOf('پیدا نشد') >= 0, JSON.stringify(s3));
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V232-9 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  const supToken = sup.token || '';
  const head = await evj(`(function(){ var img=document.querySelector('.head-logo-img'); return JSON.stringify({icon: img ? (img.src||'').slice(0,30) : 'missing'}); })()`);
  check('V232-10 header shows the org icon (data png)', head.icon.indexOf('data:image/png') === 0, JSON.stringify(head));
  const st0 = await api('/api/ad/status', supToken);
  const supStatus = st0.data || {};
  check('V232-11 /api/ad/status as sup: perms all true + settings (interval 6, mail hidden)', st0.status === 200 && st0.data && st0.data.perms && st0.data.perms.syncNow === true && st0.data.settings && st0.data.settings.syncIntervalHours === 6 && st0.data.settings.fieldShow && st0.data.settings.fieldShow.telephoneNumber === true && st0.data.settings.fieldShow.mail === false, JSON.stringify(st0.data && st0.data.settings || st0));
  await openSettings('ad');
  const adUi = await evj(`(function(){ return JSON.stringify({sec: (document.querySelector('div.set-sec[data-setsec="ad"]')||{style:{}}).style.display, syncSw: !!document.getElementById('adSyncEnabled'), interval: (document.getElementById('adSyncInterval')||{}).value, show: document.querySelectorAll('.adFieldShow').length, sync: document.querySelectorAll('.adFieldSync').length, nowBtn: !!document.getElementById('adSyncNowBtn'), rolePerm: document.querySelectorAll('.adRolePerm').length, fieldPerm: document.querySelectorAll('.adFieldPerm').length}); })()`);
  check('V232-12 AD settings UI (sup): sync section (23 show + 19 sync ticks — display-only have no sync tick, interval 6) + access tables (28 + 76)', adUi.syncSw && Number(adUi.interval) === 6 && adUi.show === 23 && adUi.sync === 19 && adUi.nowBtn && adUi.rolePerm === 28 && adUi.fieldPerm === 76, JSON.stringify(adUi));
  await shot('v232-ad-settings-light.png');
  // (The UI grant to role-op happens after the operator default-perm
  // tests below, in the second supervisor session.)
  // Manual sync: the test server's AD IS configured (setup_server), so
  // this runs a real cycle against the local slapd and must record the
  // outcome (lastSync) instead of hanging.
  await ev(`(function(){ var b=document.getElementById('adSyncNowBtn'); if(b) b.click(); return 'ok'; })()`);
  const syncDone = await waitFor(async () => {
    const s = await api('/api/ad/status', supToken);
    return s.data && s.data.settings && !!s.data.settings.lastSyncAt && !!s.data.settings.lastSyncResult;
  }, 60000, 'lastSync recorded');
  const st2 = await api('/api/ad/status', supToken);
  const ls = st2.data && st2.data.settings;
  check('V232-14 sync-now runs a real cycle and records lastSync (at + result)', syncDone && ls && ls.lastSyncAt && ls.lastSyncResult && ls.lastSyncResult.length > 0, JSON.stringify({ lastSyncAt: ls && ls.lastSyncAt, result: ls && ls.lastSyncResult }));
  await ev(`(function(){ showSettingsSection('ad'); return 'ok'; })()`);
  const lineOk = await waitFor(async () => {
    const l = await ev(`(function(){ return (document.getElementById('adSyncLine')||{}).textContent||''; })()`);
    return l.indexOf('آخرین سینک') >= 0;
  }, 60000, 'adSyncLine shows last sync');
  const line = await ev(`(function(){ return (document.getElementById('adSyncLine')||{}).textContent||''; })()`);
  check('V232-15 AD settings show the last-sync line after the run', lineOk && line.indexOf('آخرین سینک') >= 0, line);

  // ---- operator session #1: default perms (no grants yet) ----
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V232-16 operator login (1149495006) lands as role-op', op1.ok && op1.level === 'op' && op1.roleId === 'role-op', JSON.stringify({ ok: op1.ok, level: op1.level, roleId: op1.roleId, err: op1.err || '' }));
  const opToken = op1.token || '';
  const cacheOk = await waitFor(async () => {
    const c = await evj(`(function(){ return JSON.stringify({has: !!(typeof adStatusCache!=='undefined' && adStatusCache && adStatusCache.perms)}); })()`);
    return c.has === true;
  }, 20000, 'adStatusCache perms for op');
  check('V232-17 operator client loads its AD perms (adStatusCache)', cacheOk, 'cache never got perms');
  const nav = await evj(`(function(){ var b=document.getElementById('serverBtn'); return JSON.stringify({btn: b ? getComputedStyle(b).display : 'missing', canSettings: (typeof canView==='function') ? canView('settings') : 'n/a'}); })()`);
  check('V232-18 operator: settings button hidden + canView(settings) false', nav.btn === 'none' && nav.canSettings === false, JSON.stringify(nav));
  const d403a = await api('/api/ad/sync-now', opToken, { token: opToken });
  // The settings handler validates the connection before the per-part
  // perm checks, so the 403 probe must send a valid full connection body
  // (from the supervisor status) + the changed interval.
  const connBody = { token: opToken, enabled: !!supStatus.enabled, host: supStatus.host || '', domain: supStatus.domain || '', port: supStatus.port || 0, useTLS: !!supStatus.useTLS, startTLS: !!supStatus.startTLS, allowInsecure: !!supStatus.allowInsecure, baseDN: supStatus.baseDN || '', bindDN: supStatus.bindDN || '', ouMap: supStatus.ouMap || {}, syncIntervalHours: 5 };
  const d403b = await api('/api/ad/settings', opToken, connBody);
  const d403c = await api('/api/ad/user/lookup', opToken, { token: opToken, nationalId: '1149495006' });
  const d403d = await api('/api/ad/users/import-list', opToken, { token: opToken });
  check('V232-19 direct calls as operator: sync-now/settings/lookup/import all 403', d403a.status === 403 && d403b.status === 403 && d403c.status === 403 && d403d.status === 403, JSON.stringify({ sync: d403a.status, settings: d403b.status, lookup: d403c.status, bulk: d403d.status }));
  const stOp = await api('/api/ad/status', opToken);
  const opf = stOp.data && stOp.data.fieldPerms;
  check('V232-20 /api/ad/status as op: perms all false, 3 default fields, no settings, fieldShow present', stOp.status === 200 && stOp.data && stOp.data.perms && stOp.data.perms.syncNow === false && stOp.data.perms.viewSettings === false && !('settings' in stOp.data) && stOp.data.fieldShow && stOp.data.fieldShow.telephoneNumber === true && opf && opf.internalPhone === true && opf.post === true && opf.orgTitle === true && opf.status !== true, JSON.stringify({ perms: stOp.data && stOp.data.perms, fieldPerms: opf, hasSettings: stOp.data && ('settings' in stOp.data) }));
  // ---- user-form field perms (default: only internalPhone/post/orgTitle) ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  const formOk = await waitFor(async () => {
    const v = await ev(`(function(){ var e=document.getElementById('uInternalPhone'); return e ? (e.offsetParent!==null) : false; })()`);
    return v === 'true';
  }, 10000, 'user form opens');
  const form1 = await evj(`(function(){
    var g = function(id){ var e=document.getElementById(id); return e ? {dis: !!e.disabled, val: e.value} : 'missing'; };
    var em=document.getElementById('uEmail'); var emLab = em ? em.closest('label') : null;
    var hint=document.getElementById('adSyncHint-internalPhone');
    return JSON.stringify({open: ${formOk}, phone: g('uInternalPhone'), post: g('uPost'), org: g('uOrgTitle'), status: g('uStatus'), emailHidden: emLab ? (emLab.style.display==='none') : 'n/a', hintVis: hint ? (hint.style.display!=='none' && hint.offsetParent!==null) : false, lookupDis: (document.getElementById('uAdLookupBtn')||{}).disabled});
  })()`);
  check('V232-21 user form (op, defaults): phone/post/orgTitle editable, status locked, email hidden, sync hint shown, lookup disabled', form1.open === true && form1.phone.dis === false && form1.post.dis === false && form1.org.dis === false && form1.status.dis === true && form1.emailHidden === true && form1.hintVis === true && form1.lookupDis === true, JSON.stringify(form1));
  await shot('v232-user-form-op-default.png');
  // Tamper-save: change the allowed fields + the locked status (via JS on
  // the disabled field), then re-pull from the server: the server must
  // reinject the old status while keeping the allowed changes.
  const origStatus = form1.status.val;
  const otherStatus = await ev(`(function(){ var s=document.getElementById('uStatus'); var opts=[...s.options].map(o=>o.value).filter(v=>v && v!==${J(origStatus)}); return opts[0]||''; })()`);
  await ev(`(function(){
    document.getElementById('uInternalPhone').value='9999';
    document.getElementById('uOrgTitle').value='مدیر تست';
    document.getElementById('uStatus').value=${J(otherStatus)};
    document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const form2 = await evj(`(function(){
    var g = function(id){ var e=document.getElementById(id); return e ? e.value : 'missing'; };
    return JSON.stringify({phone: g('uInternalPhone'), org: g('uOrgTitle'), status: g('uStatus')});
  })()`);
  check('V232-22 reinject: allowed edits kept (phone 9999, orgTitle), locked status reverted to the server value', form2.phone === '9999' && form2.org === 'مدیر تست' && form2.status === origStatus, JSON.stringify({ form2, origStatus, otherStatus }));
  await ev(`(function(){ if (typeof closeDrawers==='function') closeDrawers(); return 'ok'; })()`);
  await sleep(800);

  // ---- supervisor session #2: grant via the UI matrix ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V232-13a supervisor re-login works', sup2.ok && sup2.level === 'sup' && !!sup2.token, JSON.stringify({ ok: sup2.ok, level: sup2.level, err: sup2.err || '' }));
  const supToken2 = sup2.token || supToken;
  await openSettings('ad');
  await ev(`(function(){
    ['syncNow','viewSettings','changeInterval','fetchSingle','bulkImport','createUser'].forEach(k => { var c=document.querySelector('.adRolePerm[data-role="role-op"][data-key="'+k+'"]'); if(c) c.checked = true; });
    var f=document.querySelector('.adFieldPerm[data-role="role-op"][data-key="status"]'); if(f) f.checked = true;
    var m=document.querySelector('.adFieldShow[data-key="mail"]'); if(m) m.checked = true;
    document.getElementById('adSaveBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  const st1 = await api('/api/ad/status', supToken2);
  const rp = st1.data && st1.data.settings && st1.data.settings.adRolePerms && st1.data.settings.adRolePerms['role-op'];
  const fp = st1.data && st1.data.settings && st1.data.settings.adFieldPerms && st1.data.settings.adFieldPerms['role-op'];
  check('V232-13 UI grant saved: role-op 6 action ticks + status field + mail shown (sync off)', st1.status === 200 && rp && rp.syncNow === true && rp.viewSettings === true && rp.changeInterval === true && rp.fetchSingle === true && rp.bulkImport === true && rp.createUser === true && fp && fp.status === true && st1.data.settings.fieldShow.mail === true && st1.data.settings.fieldSync.mail === false, JSON.stringify({ rp, fp, mail: st1.data && st1.data.settings && st1.data.settings.fieldShow.mail }));

  // ---- operator session #2: after the grant ----
  const op2 = await loginAs('1149495006', '1234', 'op');
  check('V232-23a operator re-login works', op2.ok && op2.level === 'op' && op2.roleId === 'role-op', JSON.stringify({ ok: op2.ok, level: op2.level, roleId: op2.roleId, err: op2.err || '' }));
  const opToken2 = op2.token || opToken;
  await waitFor(async () => {
    const c = await evj(`(function(){ return JSON.stringify({has: !!(typeof adStatusCache!=='undefined' && adStatusCache && adStatusCache.perms && adStatusCache.perms.viewSettings)}); })()`);
    return c.has === true;
  }, 20000, 'adStatusCache viewSettings for op2');
  const nav2 = await evj(`(function(){ var b=document.getElementById('serverBtn'); return JSON.stringify({btn: b ? getComputedStyle(b).display : 'missing', canSettings: (typeof canView==='function') ? canView('settings') : 'n/a'}); })()`);
  check('V232-23 operator: settings button visible + canView(settings) true', nav2.btn !== 'none' && nav2.canSettings === true, JSON.stringify(nav2));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(function(){ var c=document.querySelector('#settingsCards .set-card[data-setsec="ad"]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(1500);
  const adOp = await evj(`(function(){
    var secs=[...document.querySelectorAll('#view-settings .set-sec')].filter(s=>s.classList.contains('on')).map(s=>s.dataset.setsec);
    var cards=[...document.querySelectorAll('#settingsCards .set-card')].filter(c=>getComputedStyle(c).display!=='none').map(c=>c.dataset.setsec);
    var g=function(id){ var e=document.getElementById(id); return e ? !!e.disabled : 'missing'; };
    var fs=document.querySelector('.adFieldShow'); var fy=document.querySelector('.adFieldSync');
    return JSON.stringify({secs: secs, cards: cards, hostDis: g('adHost'), enabledDis: g('adEnabled'), intervalDis: g('adSyncInterval'), intervalVal: (document.getElementById('adSyncInterval')||{}).value, fieldShowDis: fs ? !!fs.disabled : 'missing', fieldSyncDis: fy ? !!fy.disabled : 'missing', rolePerm: document.querySelectorAll('.adRolePerm').length, fieldPerm: document.querySelectorAll('.adFieldPerm').length, nowBtn: !!document.getElementById('adSyncNowBtn')});
  })()`);
  check('V232-24 operator settings: only the AD card/section, connection read-only, interval editable, field ticks locked, no access tables, sync-now shown', adOp.secs.length === 1 && adOp.secs[0] === 'ad' && adOp.cards.length === 1 && adOp.cards[0] === 'ad' && adOp.hostDis === true && adOp.enabledDis === true && adOp.intervalDis === false && adOp.fieldShowDis === true && adOp.fieldSyncDis === true && adOp.rolePerm === 0 && adOp.fieldPerm === 0 && adOp.nowBtn === true, JSON.stringify(adOp));
  // Interval change via the UI (changeInterval tick granted).
  await ev(`(function(){ var i=document.getElementById('adSyncInterval'); i.value='5'; document.getElementById('adSaveBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  const st3 = await api('/api/ad/status', opToken2);
  const adErr1 = await ev(`(function(){ return (document.getElementById('adErr')||{}).textContent||''; })()`);
  check('V232-25 operator changes the sync interval to 5 via the UI', st3.status === 200 && st3.data && st3.data.settings && st3.data.settings.syncIntervalHours === 5 && adErr1 === '', JSON.stringify({ iv: st3.data && st3.data.settings && st3.data.settings.syncIntervalHours, err: adErr1 }));
  await shot('v232-ad-settings-op.png');
  // Field-tick tamper: uncheck a NON-locked field tick without the
  // changeFields tick. (telephoneNumber is show-locked: the server forces
  // it back to true in adSyncDefaults before the perm check, so tampering
  // with it is silently corrected, never 403 — mail is the right target.)
  await ev(`(function(){ var c=document.querySelector('.adFieldShow[data-key="mail"]'); if(c) c.checked=false; document.getElementById('adSaveBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  const adErr2 = await ev(`(function(){ return (document.getElementById('adErr')||{}).textContent||''; })()`);
  const st4 = await api('/api/ad/status', opToken2);
  check('V232-26 operator field-tick change is denied (403) and the server keeps the tick', adErr2.indexOf('ad-perm-denied') >= 0 && st4.data && st4.data.settings && st4.data.settings.fieldShow && st4.data.settings.fieldShow.mail === true, JSON.stringify({ err: adErr2, mail: st4.data && st4.data.settings && st4.data.settings.fieldShow.mail }));
  await ev(`(function(){ if (typeof renderAdSettings==='function') renderAdSettings(); return 'ok'; })()`);
  await sleep(1200);
  await setTheme(true);
  await shot('v232-ad-settings-dark.png');
  await setTheme(false);
  // Status tick (granted) applies; email (shown but not granted) does not.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const form3 = await evj(`(function(){
    var g = function(id){ var e=document.getElementById(id); return e ? {dis: !!e.disabled, val: e.value} : 'missing'; };
    var em=document.getElementById('uEmail'); var emLab = em ? em.closest('label') : null;
    return JSON.stringify({status: g('uStatus'), email: g('uEmail'), emailVis: emLab ? (emLab.style.display!=='none') : false, lookupDis: (document.getElementById('uAdLookupBtn')||{}).disabled, nid: g('uNid')});
  })()`);
  // The lookup button stays disabled for the operator: the server strips
  // nationalIds from every user record for non-supervisor views (SEC-v2),
  // so the form has no nationalId to look up by — correct, not a bug.
  // (The positive case — the button enables when an ID is present — is
  // checked as V232-27b in the supervisor session below.)
  check('V232-27 operator form (after grant): status editable, email visible but locked, lookup disabled (no nationalId visible)', form3.status.dis === false && form3.email.dis === true && form3.emailVis === true && form3.lookupDis === true && form3.nid.val === '', JSON.stringify(form3));
  const newStatus = await ev(`(function(){ var s=document.getElementById('uStatus'); var opts=[...s.options].map(o=>o.value).filter(v=>v && v!==${J(form3.status.val)}); return opts[0]||''; })()`);
  await ev(`(function(){
    document.getElementById('uStatus').value=${J(newStatus)};
    document.getElementById('uEmail').value='tamper@example.com';
    document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const form4 = await evj(`(function(){
    var g = function(id){ var e=document.getElementById(id); return e ? e.value : 'missing'; };
    return JSON.stringify({status: g('uStatus'), email: g('uEmail')});
  })()`);
  check('V232-28 granted status edit applies, tampered email reverts to empty', form4.status === newStatus && (form4.email === '' || form4.email === null), JSON.stringify({ form4, newStatus }));
  await ev(`(function(){ if (typeof closeDrawers==='function') closeDrawers(); return 'ok'; })()`);
  await sleep(800);
  // Direct sync-now with the granted tick.
  const d200 = await api('/api/ad/sync-now', opToken2, { token: opToken2 });
  check('V232-29 direct sync-now as operator (tick granted) returns 200 started', d200.status === 200 && d200.data && d200.data.started === true, JSON.stringify(d200));
  // ---- disconnect (supervisor session #3, the proven v231 UI path:
  // the server-save button is sup-only) -> offline phonebook again ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V232-30a supervisor re-login works', sup3.ok && sup3.level === 'sup', JSON.stringify({ ok: sup3.ok, level: sup3.level, err: sup3.err || '' }));
  // V232-27b (positive case for the lookup button): the supervisor sees
  // nationalIds, so the form has U-P001's ID and the button enables.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const formSup = await evj(`(function(){ var n=document.getElementById('uNid'); var b=document.getElementById('uAdLookupBtn'); return JSON.stringify({nid: n ? n.value : 'missing', lookupDis: b ? !!b.disabled : null}); })()`);
  check('V232-27b supervisor form: nationalId visible and lookup enabled', formSup.nid === '1389296078' && formSup.lookupDis === false, JSON.stringify(formSup));
  await ev(`(function(){ if (typeof closeDrawers==='function') closeDrawers(); return 'ok'; })()`);
  await openSettings('server');
  await ev(`(function(){ window.confirm = () => true; document.getElementById('serverUrl').value = ''; document.getElementById('saveServerBtn').click(); return 'ok'; })()`);
  const single = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ mode: store.mode, url: store.serverUrl }); })()`);
    return !st.url && st.mode === 'offline';
  }, 15000, 'single mode after clearing the address + save');
  check('V232-30 clearing the address + save returns to single mode', single === true, 'single=' + single);
  // v2.32: showPhonebook lives inside the template's first-script IIFE, so a
  // direct call from the console throws ReferenceError — click the wired
  // login-page phonebook button instead (its onclick calls showPhonebook).
  // Clear the leftover 'zzzz-qqq' search from V232-8 first, or the empty
  // message is the no-result one instead of the connection one.
  await ev(`(function(){ var q = document.getElementById('pbSearch'); if (q) q.value = ''; document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const off2 = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||'', online: store.online, url: store.serverUrl, q: (document.getElementById('pbSearch')||{}).value||'', count: (document.getElementById('pbCount')||{}).textContent||''}); })()`);
  check('V232-31 phonebook after disconnect: empty + connection message', off2.rows === 0 && off2.empty.indexOf('سرور وصل') >= 0, JSON.stringify(off2));
  // ---- console errors ----
  const nErr = await errCount();
  check('V232-32 zero console errors during the whole section', Number(nErr) === 0, 'errors=' + nErr);
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`RESULT v232 checks=${checks} failures=${fails} seconds=${secs}`);
  console.log('=== v232 driver done ===');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
