// shot-v236-clean.js — شات‌های تمیز نقشه v2.36 برای پاس چشمی برابری با موکاپ‌ها.
// بدون هیچ داده staged (علت باکس «تست v236» در شات‌های ۱۰:۵۶ همین بود):
// سرور تازه + ورود سرپرست (فرود خودکار روی نقشه با TOPOHOME) + ۴ شات
// (بوم/ذهن × روشن/تاریک) + یک شات نقشه اسکوپ‌شده راهبر.
// Usage: bash driver/run-one.sh shot-v236-clean shot-v236-clean.js profile-v236-shot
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
  const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||''}); })()`);
  return { ok: true, level: st.level, roleId: st.roleId };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('shot saved:', name);
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236-shot' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  await sleep(2500);
  // اتصال به سرور تست پیش از ورود — بدون store.init ورود ناموفق می‌ماند.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  const lg = await loginAs('supervisor', '1234', 'sup');
  console.log('sup login:', JSON.stringify(lg));
  await sleep(1500);
  // یک تیکت واقعی تازه تا پالس‌های نمای ذهن دیده شوند (مثل V236-16؛ هیچ
  // باکس «تست» نمی‌سازد — فقط نقطه نورانی روی خط).
  await ev(`(function(){ var cat = ticketCatById('tc-software'); var tp = cat.topics[0]; tp.ownerRule = { kind: 'person', id: '3033414540' }; tickets.push(normalizeTicket({ id: 'T-V236-PULSE', code: 'T-V236-PULSE', title: 'تیکت پالس v236', desc: 'تست پالس', type: 'incident', categoryId: 'tc-software', topicId: tp.id, priority: 'medium', status: 'open', requesterId: 'U-P023', assigneeId: '3033414540', createdAt: new Date().toISOString() })); store.save(); return 'ok'; })()`);
  await sleep(800);
  console.log('landing:', await ev(`(function(){ var v = document.getElementById('view-topomap'); return v && v.classList.contains('on') ? 'topomap' : 'other'; })()`));
  console.log('counts:', await ev(`(function(){ return 'nodes=' + document.querySelectorAll('.topo-node').length + ' edges=' + document.querySelectorAll('.topo-edge').length + ' theme=' + document.documentElement.getAttribute('data-theme'); })()`));
  await shot('v236-map-canvas-light.png');
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  console.log('mind counts:', await ev(`(function(){ return 'nodes=' + document.querySelectorAll('.topo-node').length + ' halos=' + document.querySelectorAll('.topo-halo').length + ' pulses=' + document.querySelectorAll('.topo-pulse').length; })()`));
  console.log('mind mindist:', await ev(`(function(){ var ns = Array.from(document.querySelectorAll('#topoSvg .topo-node')).map(function(e){ var m = /translate\\(([\\d.]+),([\\d.]+)\\)/.exec(e.getAttribute('transform')||''); return m ? [+m[1], +m[2]] : null; }).filter(Boolean); var min = 1e9; for (var i=0;i<ns.length;i++) for (var j=i+1;j<ns.length;j++){ var d = Math.hypot(ns[i][0]-ns[j][0], ns[i][1]-ns[j][1]); if (d<min) min=d; } return 'minCenterDist=' + min.toFixed(1) + ' worldH=' + (document.getElementById('topoWorld').getBoundingClientRect().height); })()`));
  await ev(`(function(){ var w = document.getElementById('topoWrap'); var r = w.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + r.height*0.30); return 'ok'; })()`);
  await sleep(500);
  await shot('v236-map-mind-light.png');
  await ev(`(function(){
    /* نزدیک: زوم به‌سمت مرکزی‌ترین گره لنگر + پن تکراری تا هیچ برچسب دیده‌شده‌ای لب قاب نبرند (clippedCount=0) */
    var wrap = document.getElementById('topoWrap').getBoundingClientRect();
    var cx = wrap.left + wrap.width / 2, cy = wrap.top + wrap.height / 2, best = null, bd = 1e9;
    document.querySelectorAll('#topoSvg .topo-node').forEach(function(n){
      var r = n.getBoundingClientRect(); var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var d = Math.hypot(x - cx, y - cy); if (d < bd) { bd = d; best = { x: x, y: y }; }
    });
    if (best) topoMindZoomTo(2.4, best.x, best.y); else topoMindZoomTo(2.4);
    /* جست‌وجوی شبکه‌ای قطعی پن: مستطیل برچسب‌ها با پن دقیقاً همان‌قدر
       جابه‌جا می‌شود (x/y واحد صفحه‌اند)، پس بهترین پن را با حساب روی
       مستطیل‌های یک‌بارخوانده‌شده پیدا می‌کنیم — بدون رندر تکراری و بدون
       نوسان حلقه تعقیب. */
    var M = 8, clipped = -1, iters = 0;
    var wr0 = document.getElementById('topoWrap').getBoundingClientRect();
    var rects = [];
    document.querySelectorAll('#topoSvg .topo-mlabel').forEach(function(l){
      var r = l.getBoundingClientRect();
      rects.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, t: l.textContent });
    });
    function scorePan(dx, dy) {
      var c = 0, area = 0;
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        var L = r.left + dx, R = r.right + dx, T = r.top + dy, B = r.bottom + dy;
        var inside = L >= wr0.left + M && R <= wr0.right - M && T >= wr0.top + M && B <= wr0.bottom - M;
        var outside = R <= wr0.left || L >= wr0.right || B <= wr0.top || T >= wr0.bottom;
        if (!inside && !outside) {
          c++;
          var cw = Math.min(R, wr0.right - M) - Math.max(L, wr0.left + M);
          var ch = Math.min(B, wr0.bottom - M) - Math.max(T, wr0.top + M);
          area += Math.max(0, cw) * Math.max(0, ch);
        }
      }
      return { c: c, area: area };
    }
    var best = { dx: 0, dy: 0, c: 1e9, area: 1e18, dist: 1e18 };
    for (var gx = -400; gx <= 400; gx += 20) {
      for (var gy = -400; gy <= 400; gy += 20) {
        var s = scorePan(gx, gy);
        var d = Math.abs(gx) + Math.abs(gy);
        if (s.c < best.c || (s.c === best.c && (s.area < best.area || (s.area === best.area && d < best.dist)))) {
          best = { dx: gx, dy: gy, c: s.c, area: s.area, dist: d };
        }
      }
    }
    /* پالایش ریز (گام ۴px دور بهترین نقطه درشت) — راهروی باریک صفربرش */
    for (var fx = best.dx - 24; fx <= best.dx + 24; fx += 4) {
      for (var fy = best.dy - 24; fy <= best.dy + 24; fy += 4) {
        var s2 = scorePan(fx, fy);
        var d2 = Math.abs(fx) + Math.abs(fy);
        if (s2.c < best.c || (s2.c === best.c && (s2.area < best.area || (s2.area === best.area && d2 < best.dist)))) {
          best = { dx: fx, dy: fy, c: s2.c, area: s2.area, dist: d2 };
        }
      }
    }
    if (best.dx !== 0 || best.dy !== 0) { topoMindZoom.x += best.dx; topoMindZoom.y += best.dy; renderTopoMap(); }
    /* راستی‌آزمایی بعد از رندر (مستطیل‌های واقعی، نه حساب‌شده) */
    var wr = document.getElementById('topoWrap').getBoundingClientRect();
    var names = [];
    clipped = 0;
    document.querySelectorAll('#topoSvg .topo-mlabel').forEach(function(l){
      var r = l.getBoundingClientRect();
      var inside = r.left >= wr.left + M && r.right <= wr.right - M && r.top >= wr.top + M && r.bottom <= wr.bottom - M;
      var outside = r.right <= wr.left || r.left >= wr.right || r.bottom <= wr.top || r.top >= wr.bottom;
      if (!inside && !outside) { clipped++; names.push(l.textContent); }
    });
    window.__nearClipNames = names;
    iters = 1;
    window.__nearClip = { clipped: clipped, iters: iters };
    return 'ok';
  })()`);
  await sleep(900);
  console.log('mind near:', await ev(`(function(){ return 'labels=' + document.querySelectorAll('.topo-mlabel').length + ' z=' + topoMindZoom.z + ' pct=' + document.getElementById('topoZoomPct').textContent + ' nearClip=' + JSON.stringify(window.__nearClip || {}) + ' names=' + JSON.stringify(window.__nearClipNames || []); })()`));
  await shot('v236-map-mind-near.png');
  await ev(`(function(){ topoMindZoomReset(); return 'ok'; })()`);
  await sleep(500);
  await setTheme(true);
  await ev(`(function(){ showView('topomap'); topoViewSet('canvas'); renderTopoMap(); window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(900);
  await shot('v236-map-canvas-dark.png');
  await ev(`(function(){ topoViewSet('mind'); renderTopoMap(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var w = document.getElementById('topoWrap'); var r = w.getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + r.height*0.30); return 'ok'; })()`);
  await sleep(500);
  await shot('v236-map-mind-dark.png');
  await setTheme(false);
  const op = await loginAs('1149495006', '1234', 'op');
  console.log('op login:', JSON.stringify(op));
  await sleep(1500);
  console.log('op landing:', await ev(`(function(){ var v = document.getElementById('view-topomap'); return v && v.classList.contains('on') ? 'topomap' : 'other'; })()`));
  console.log('op counts:', await ev(`(function(){ return 'nodes=' + document.querySelectorAll('.topo-node').length + ' persons=' + document.querySelectorAll('.topo-node.topo-k-person').length; })()`));
  await ev(`(function(){ window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(400);
  await shot('v236-map-op-canvas-light.png');
  console.log('SHOTS DONE');
  app.quit();
}
main();
