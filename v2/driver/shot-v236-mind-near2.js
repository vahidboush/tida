// shot-v236-mind-near2.js — شات دوباره نمای ذهن نزدیک (v2.36)، پن وسط خوشه.
// نسخه تغییریافته shot-v236-clean.js: همان مسیر (سرور تازه + ورود سرپرست +
// فرود topomap + نمای ذهن) ولی زوم ۲۴۰٪ دور نقطه مرکزی بوم نیست —
// پن روی گره «جواد کاظمی» (وسط یک خوشه پرگره) قفل می‌شود تا هیچ برچسبی
// در قاب بریده نباشد. فقط شات v236-map-mind-near.png را بازنویسی می‌کند.
// Usage: bash driver/run-one.sh shot-v236-mind-near2 shot-v236-mind-near2.js profile-v236-shot
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-shot';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
let lastAuth = 0;
async function paceAuth() {
  const gap = Math.ceil(60000 / 8);
  const wait = lastAuth + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(200); }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) return { ok: false };
  return { ok: true };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('shot saved:', name);
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-shot' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  const lg = await loginAs('supervisor', '1234', 'sup');
  console.log('sup login:', JSON.stringify(lg));
  await sleep(1500);
  await ev(`(function(){ var cat = ticketCatById('tc-software'); var tp = cat.topics[0]; tp.ownerRule = { kind: 'person', id: '3033414540' }; tickets.push(normalizeTicket({ id: 'T-V236-PULSE', code: 'T-V236-PULSE', title: 'تیکت پالس v236', desc: 'تست پالس', type: 'incident', categoryId: 'tc-software', topicId: tp.id, priority: 'medium', status: 'open', requesterId: 'U-P023', assigneeId: '3033414540', createdAt: new Date().toISOString() })); store.save(); return 'ok'; })()`);
  await sleep(800);
  console.log('landing:', await ev(`(function(){ var v = document.getElementById('view-topomap'); return v && v.classList.contains('on') ? 'topomap' : 'other'; })()`));
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var w = document.getElementById('topoWrap'); var r = w.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + r.height*0.30); return 'ok'; })()`);
  await sleep(500);
  // گره هدف: جواد کاظمی (وسط خوشه پرگره)؛ اگر نبود جواد عسگری.
  const target = await evj(`(function(){
    var gs = Array.from(document.querySelectorAll('#topoSvg .topo-node'));
    var g = gs.find(function(e){ return e.textContent.indexOf('جواد کاظمی') >= 0; })
      || gs.find(function(e){ return e.textContent.indexOf('جواد عسگری') >= 0; });
    if (!g) return { found: false };
    var r = g.getBoundingClientRect();
    var w = document.getElementById('topoWrap').getBoundingClientRect();
    return JSON.stringify({ found: true, label: g.textContent.slice(0, 40), cx: r.left + r.width / 2, cy: r.top + r.height / 2, wrapCx: w.left + w.width / 2, wrapCy: w.top + w.height / 2, wrapW: w.width, wrapH: w.height });
  })()`);
  console.log('target:', JSON.stringify(target));
  if (!target.found) { console.log('FAIL target-node-not-found'); app.quit(); return; }
  // زوم ۲٫۴ دور مرکز بوم، بعد پن تا گره هدف دقیقاً وسط قاب بیاید.
  await ev(`(function(){ var w = document.getElementById('topoWrap'); var r = w.getBoundingClientRect(); topoMindZoomTo(2.4, r.left + r.width / 2, r.top + r.height / 2); return 'ok'; })()`);
  await sleep(900);
  const pan = await evj(`(function(){
    var gs = Array.from(document.querySelectorAll('#topoSvg .topo-node'));
    var g = gs.find(function(e){ return e.textContent.indexOf('جواد کاظمی') >= 0; })
      || gs.find(function(e){ return e.textContent.indexOf('جواد عسگری') >= 0; });
    if (!g) return { ok: false };
    var r = g.getBoundingClientRect();
    var w = document.getElementById('topoWrap').getBoundingClientRect();
    // مرکز ناحیه دیده‌شده بوم (اشتراک بوم با پنجره)، نه مرکز کل بوم —
    // بوم ۱۸۷۱px است و مرکزش زیر پنجره می‌افتد.
    var visTop = Math.max(0, w.top), visBottom = Math.min(window.innerHeight, w.bottom);
    var visLeft = Math.max(0, w.left), visRight = Math.min(window.innerWidth, w.right);
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var tcx = (visLeft + visRight) / 2, tcy = (visTop + visBottom) / 2;
    topoMindZoom.x += (tcx - cx); topoMindZoom.y += (tcy - cy);
    renderTopoMap();
    return JSON.stringify({ ok: true, dx: Math.round(tcx - cx), dy: Math.round(tcy - cy), z: topoMindZoom.z, visCenter: [Math.round(tcx), Math.round(tcy)] });
  })()`);
  console.log('pan:', JSON.stringify(pan));
  await sleep(900);
  // بهینه‌سازی پن: لبه‌های قاب باید در شکاف بین برچسب‌ها بیفتند — جست‌وجوی
  // شبکه‌ای روی جابه‌جایی ±۲۰۰px تا شمار برچسب‌های بریده کمینه شود.
  const opt = await evj(`(function(){
    var w = document.getElementById('topoWrap').getBoundingClientRect();
    var vis = { left: Math.max(0, w.left), right: Math.min(window.innerWidth, w.right), top: Math.max(0, w.top), bottom: Math.min(window.innerHeight, w.bottom) };
    var rects = Array.from(document.querySelectorAll('.topo-mlabel')).map(function(el){
      var b = el.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom, txt: el.textContent.slice(0, 24) };
    }).filter(function(r){ return r.r > r.l && r.b > r.t; });
    var tgt = rects.find(function(r){ return r.txt.indexOf('جواد کاظمی') >= 0; });
    function straddle(dx, dy){
      var c = 0, names = [];
      rects.forEach(function(r){
        var l = r.l + dx, t = r.t + dy, rr = r.r + dx, bb = r.b + dy;
        if (!(rr > vis.left && l < vis.right && bb > vis.top && t < vis.bottom)) return;
        if (l < vis.left || t < vis.top || rr > vis.right || bb > vis.bottom) { c++; names.push(r.txt); }
      });
      return { c: c, names: names };
    }
    function tgtOk(dx, dy){
      if (!tgt) return true;
      var l = tgt.l + dx, t = tgt.t + dy, rr = tgt.r + dx, bb = tgt.b + dy;
      return l >= vis.left && t >= vis.top && rr <= vis.right && bb <= vis.bottom;
    }
    var best = null;
    for (var dx = -200; dx <= 200; dx += 20) for (var dy = -200; dy <= 200; dy += 20) {
      if (!tgtOk(dx, dy)) continue;
      var s = straddle(dx, dy);
      var score = s.c * 1000 + Math.abs(dx) + Math.abs(dy);
      if (!best || score < best.score) best = { dx: dx, dy: dy, c: s.c, names: s.names, score: score };
    }
    if (!best) return { ok: false };
    topoMindZoom.x += best.dx; topoMindZoom.y += best.dy;
    renderTopoMap();
    return JSON.stringify({ ok: true, bestDx: best.dx, bestDy: best.dy, bestClipped: best.c, names: best.names.slice(0, 10) });
  })()`);
  console.log('opt:', JSON.stringify(opt));
  await sleep(900);
  // راستی‌آزمایی: گره هدف وسط قاب است؟ چند برچسب در قاب بریده‌اند؟
  const check = await evj(`(function(){
    var gs = Array.from(document.querySelectorAll('#topoSvg .topo-node'));
    var g = gs.find(function(e){ return e.textContent.indexOf('جواد کاظمی') >= 0; })
      || gs.find(function(e){ return e.textContent.indexOf('جواد عسگری') >= 0; });
    var w = document.getElementById('topoWrap').getBoundingClientRect();
    var visTop = Math.max(0, w.top), visBottom = Math.min(window.innerHeight, w.bottom);
    var visLeft = Math.max(0, w.left), visRight = Math.min(window.innerWidth, w.right);
    var tcx = (visLeft + visRight) / 2, tcy = (visTop + visBottom) / 2;
    var tc = null;
    if (g) { var r = g.getBoundingClientRect(); tc = { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), offX: Math.round((r.left + r.width / 2) - tcx), offY: Math.round((r.top + r.height / 2) - tcy) }; }
    var vw = window.innerWidth, vh = window.innerHeight;
    var wr = document.getElementById('topoWrap').getBoundingClientRect();
    var vis = { left: Math.max(0, wr.left), right: Math.min(vw, wr.right), top: Math.max(0, wr.top), bottom: Math.min(vh, wr.bottom) };
    var clipped = [];
    document.querySelectorAll('.topo-mlabel').forEach(function(el){
      var b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return;
      var vis2 = b.right > vis.left && b.left < vis.right && b.bottom > vis.top && b.top < vis.bottom;
      if (!vis2) return;
      if (b.left < vis.left || b.top < vis.top || b.right > vis.right || b.bottom > vis.bottom) clipped.push(el.textContent.slice(0, 30));
    });
    return JSON.stringify({ targetCenter: tc, z: topoMindZoom.z, pct: (document.getElementById('topoZoomPct') || {}).textContent || '', labelsTotal: document.querySelectorAll('.topo-mlabel').length, clippedCount: clipped.length, clipped: clipped.slice(0, 12) });
  })()`);
  console.log('check:', JSON.stringify(check));
  await shot('v236-map-mind-near.png');
  console.log('SHOTS DONE');
  app.quit();
}
main();
