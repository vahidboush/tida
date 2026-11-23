#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MINDZOOM v2.36 — زوم پلکانی نمای ذهن (تصمیم کاربر ۲۲ نوامبر ۱۲:۲۴ EST).
مکمل fix6 (دفع قوی‌تر)، نه جایگزین آن.
- زوم دور (پیش‌فرض، fit): فقط ~۲۰ گره لنگر برچسب دارند (همه اشخاص + ۷
  گره غیرشخص پرتیکت)؛ بقیه گره‌ها نقطه‌های کوچک بدون برچسب ولی دیده
  می‌شوند — هیچ گرهی حذف/پنهان نمی‌شود.
- زوم میانی (z≥1.5): + همه گره‌های ساختاری (واحد/ساختمان/سرور/دسته/گروه/نقش).
- زوم نزدیک (z≥2.2): همه برچسب‌ها.
- پن/زوم: چرخ موس (دور نشانگر) + دکمه‌های +/− + «نمایش همه» + درگ پس‌زمینه.
- زوم روی transform همان #topoWorld سوار می‌شود؛ topoWorldPoint مقیاس را از
  bounding rect می‌خواند، پس درگ گره زیر زوم هم درست می‌ماند.
Idempotent + fail-loud؛ مارکر v2.36-MINDZOOM.
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

def rep(t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d' % t.count(old))
    return t.replace(old, new), True

def rep_span(t, start, end, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    i = t.find(start)
    if i < 0: raise SystemExit('FAIL ' + name + ': start anchor missing')
    j = t.find(end, i)
    if j < 0: raise SystemExit('FAIL ' + name + ': end anchor missing')
    j += len(end)
    return t[:i] + new + t[j:], True

ZOOM_FUNCS = '''// زوم پلکانی نمای ذهن — دور: فقط لنگرها برچسب دارند؛ نزدیک: همه برچسب‌ها. /*v2.36-MINDZOOM*/
// Semantic zoom for the mind view: far = anchors labeled only; near = all labeled.
let topoMindZoom = { z: 1, x: 0, y: 0 };
let topoPan = null;
// زوم به مقیاس تازه دور نقطه نشانگر (یا مرکز بوم)؛ نقطه زیر نشانگر ثابت می‌ماند. /*v2.36-MINDZOOM*/
function topoMindZoomTo(z2, clientX, clientY) {
  if (topoViewGet() !== 'mind') return;
  const wrap = document.getElementById('topoWrap'), world = document.getElementById('topoWorld');
  if (!wrap || !world || !wrap.clientWidth) return;
  z2 = Math.max(1, Math.min(3, z2));
  const s = Math.min(1.6, wrap.clientWidth / TOPO_W);
  const k1 = s * topoMindZoom.z, k2 = s * z2;
  if (clientX == null) { const r = wrap.getBoundingClientRect(); clientX = r.left + r.width / 2; clientY = r.top + r.height / 2; }
  const w = topoWorldPoint({ clientX: clientX, clientY: clientY });
  topoMindZoom.x += (TOPO_W - w.x) * (k2 - k1);
  topoMindZoom.y += w.y * (k1 - k2);
  topoMindZoom.z = z2;
  const pct = document.getElementById('topoZoomPct');
  if (pct) pct.textContent = faNum(Math.round(z2 * 100)) + '٪';
  renderTopoMap();
}
// برگشت به نمای کامل (زوم دور، بدون جابه‌جایی). /*v2.36-MINDZOOM*/
function topoMindZoomReset() {
  topoMindZoom = { z: 1, x: 0, y: 0 };
  const pct = document.getElementById('topoZoomPct');
  if (pct) pct.textContent = faNum(100) + '٪';
  renderTopoMap();
}
// جهان بوم را به عرض wrap می‌چسباند و ارتفاع wrap را ست می‌کند. /*v2.36-TOPOVIEW*/'''

NEW_NODE_LOOP = '''    const r = 14 + Math.min(10, Math.sqrt(wsum[n.id] || 0) * 2);
    const cxp = L.x + L.w / 2, cyp = L.y + L.h / 2;
    const fresh = g.freshIds[n.dataId] || g.freshIds[n.id];
    const anomaly = g.anomalies.indexOf(n.id) >= 0;
    const dim = (topoState.spotlight && !spotSet[n.id]) || (q && !hitSet[n.id]);
    const sel = topoCardNode === n.id;
    const full = mindTier === 2 || (mindTier === 1 ? (anchorSet[n.id] || mindStruct[n.kind]) : anchorSet[n.id]);
    const gCls = '<g class="topo-node gnode topo-k-' + n.kind + (dim ? ' topo-dim' : '') + (hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" transform="translate(' + cxp + ',' + cyp + ')">';
    if (!full) {
      h += gCls + '<circle class="topo-dot-hit" r="16" fill="transparent"></circle><circle class="topo-dot" r="5" fill="' + (TOPO_KIND_COLOR[n.kind] || '#8a8f98') + '"></circle><title>' + esc(n.label + (n.sub ? ' — ' + n.sub : '')) + '</title></g>';
      return;
    }
    let label = n.label, sub = n.sub || '';
    if (label.length > 18) label = label.slice(0, 17) + '…';
    if (sub.length > 18) sub = sub.slice(0, 17) + '…';
    h += gCls
      + '<circle class="topo-halo" r="26"></circle>'
      + '<circle class="topo-core" r="' + r.toFixed(1) + '"></circle>'
      + (fresh ? '<circle class="topo-fresh-ring" r="' + (r + 4).toFixed(1) + '"></circle>' : '')
      + (anomaly ? '<circle class="topo-anom-ring" r="' + (r + 5).toFixed(1) + '"></circle>' : '')
      + '<title>' + esc(n.label + (n.sub ? ' — ' + n.sub : '')) + '</title>'
      + '<text class="topo-mlabel" y="' + (r + 20).toFixed(1) + '" text-anchor="middle">' + esc(label) + '</text>'
      + (sub ? '<text class="topo-msub" y="' + (r + 36).toFixed(1) + '" text-anchor="middle">' + esc(sub) + '</text>' : '')
      + '</g>';
  });'''

t = open(TPL, encoding='utf-8').read()
n = 0

# ۱) دکمه‌های زوم در نوار ابزار (فقط در نمای ذهن دیده می‌شوند).
t, ok = rep(t,
  '''          <button class="btn ghost btn-sm" id="topoAutoBtn" type="button">چیدمان خودکار</button>''',
  '''          <button class="btn ghost btn-sm" id="topoAutoBtn" type="button">چیدمان خودکار</button>
          <span id="topoZoomCtl" class="topo-zoomctl" style="display:none"><button class="btn ghost btn-sm" id="topoZoomOut" type="button" title="کوچک‌نمایی">−</button><span id="topoZoomPct" class="topo-zoom-pct">۱۰۰٪</span><button class="btn ghost btn-sm" id="topoZoomIn" type="button" title="بزرگ‌نمایی">＋</button><button class="btn ghost btn-sm" id="topoZoomFit" type="button">نمایش همه</button></span>''',
  'zoom-controls-html')
n += ok

# ۲) CSS کنترل زوم + نقطه ذهن.
t, ok = rep(t,
  ".topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}",
  ".topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}\n.topo-zoomctl{display:inline-flex;align-items:center;gap:4px}\n.topo-zoom-pct{min-width:46px;text-align:center;font-weight:700;font-size:12.5px}\n.topo-node .topo-dot{stroke:var(--card);stroke-width:1.5px}",
  'zoom-css')
n += ok

# ۳) توابع زوم + state (پیش از topoFitWorld).
t, ok = rep(t,
  "// جهان بوم را به عرض wrap می‌چسباند و ارتفاع wrap را ست می‌کند. /*v2.36-TOPOVIEW*/",
  ZOOM_FUNCS,
  'zoom-funcs')
n += ok

# ۴) topoFitWorld: ترکیب translate + scale در نمای ذهن.
t, ok = rep(t,
  """  const s = Math.min(1.6, wrap.clientWidth / TOPO_W);
  world.style.transform = 'scale(' + s + ')';""",
  """  const s = Math.min(1.6, wrap.clientWidth / TOPO_W);
  if (topoViewGet() === 'mind') {
    world.style.transform = 'translate(' + topoMindZoom.x + 'px,' + topoMindZoom.y + 'px) scale(' + (s * topoMindZoom.z) + ')';
  } else {
    world.style.transform = 'scale(' + s + ')';
  }""",
  'fitworld-zoom')
n += ok

# ۵) لنگرها + پلکان زوم در topoRenderMind (بعد از wsum).
t, ok = rep(t,
  """  const wsum = {};
  g.edges.forEach(function (e) { if (e.weight) { wsum[e.from] = (wsum[e.from] || 0) + e.weight; wsum[e.to] = (wsum[e.to] || 0) + e.weight; } });""",
  """  const wsum = {};
  g.edges.forEach(function (e) { if (e.weight) { wsum[e.from] = (wsum[e.from] || 0) + e.weight; wsum[e.to] = (wsum[e.to] || 0) + e.weight; } });
  // لنگرهای زوم دور: همه اشخاص + ۷ گره غیرشخص پرتیکت (جمع ~۲۰)؛ بقیه نقطه‌اند. /*v2.36-MINDZOOM*/
  // Far-zoom anchors: all persons + the 7 busiest non-person nodes (~20 total).
  const anchorSet = {};
  g.nodes.forEach(function (n) { if (n.kind === 'person') anchorSet[n.id] = true; });
  g.nodes.filter(function (n) { return n.kind !== 'person'; })
    .sort(function (a, b) { return (wsum[b.id] || 0) - (wsum[a.id] || 0) || (a.id < b.id ? -1 : 1); })
    .slice(0, 7).forEach(function (n) { anchorSet[n.id] = true; });
  const mindTier = topoMindZoom.z >= 2.2 ? 2 : (topoMindZoom.z >= 1.5 ? 1 : 0);
  const mindStruct = { unit: 1, building: 1, server: 1, category: 1, group: 1, role: 1 };""",
  'mind-anchors')
n += ok

# ۶) حلقه گره ذهن: نقطه برای غیرلنگرها در زوم دور/میانی + برچسب کوتاه‌تر.
t, ok = rep_span(t,
  "    const r = 14 + Math.min(10, Math.sqrt(wsum[n.id] || 0) * 2);",
  "      + '</g>';\n  });",
  NEW_NODE_LOOP,
  'mind-node-tiers')
n += ok

# ۷) پن با درگ پس‌زمینه در نمای ذهن (pointerdown).
t, ok = rep(t,
  """    const g = ev.target.closest('.topo-node');
    if (!g) { topoCloseCard(); return; }""",
  """    const g = ev.target.closest('.topo-node');
    if (!g) {
      topoCloseCard();
      if (topoViewGet() === 'mind') {
        topoPan = { x: ev.clientX, y: ev.clientY, ox: topoMindZoom.x, oy: topoMindZoom.y, moved: 0 };
        try { world.setPointerCapture(ev.pointerId); } catch (e) {}
        ev.preventDefault();
      }
      return;
    }""",
  'pan-start')
n += ok

# ۸) pointermove: پن پیش از درگ گره.
t, ok = rep(t,
  """    if (!topoDrag) return;
    const p = topoWorldPoint(ev);""",
  """    if (topoPan) {
      const dx = ev.clientX - topoPan.x, dy = ev.clientY - topoPan.y;
      topoPan.moved = Math.max(topoPan.moved, Math.abs(dx) + Math.abs(dy));
      topoMindZoom.x = topoPan.ox + dx;
      topoMindZoom.y = topoPan.oy + dy;
      topoFitWorld();
      return;
    }
    if (!topoDrag) return;
    const p = topoWorldPoint(ev);""",
  'pan-move')
n += ok

# ۹) endDrag + pointercancel: پاک‌کردن پن.
t, ok = rep(t,
  """  const endDrag = function (ev) {
    if (topoWire) {""",
  """  const endDrag = function (ev) {
    if (topoPan) { topoPan = null; return; }
    if (topoWire) {""",
  'pan-end')
n += ok
t, ok = rep(t,
  "  world.addEventListener('pointercancel', function () { topoDrag = null; topoWire = null;",
  "  world.addEventListener('pointercancel', function () { topoDrag = null; topoWire = null; topoPan = null;",
  'pan-cancel')
n += ok

# ۱۰) چرخ موس = زوم دور نشانگر (فقط نمای ذهن).
t, ok = rep(t,
  """  wrap.addEventListener('drop', function (ev) {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData('text/topo-kind');
    if (kind) topoCreateNode(kind);
  });""",
  """  wrap.addEventListener('drop', function (ev) {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData('text/topo-kind');
    if (kind) topoCreateNode(kind);
  });
  wrap.addEventListener('wheel', function (ev) {
    if (topoViewGet() !== 'mind') return;
    ev.preventDefault();
    const f = ev.deltaY < 0 ? 1.25 : 1 / 1.25;
    topoMindZoomTo(topoMindZoom.z * f, ev.clientX, ev.clientY);
  }, { passive: false });""",
  'wheel-zoom')
n += ok

# ۱۱) بایند دکمه‌های زوم در topoInit.
t, ok = rep(t,
  "  const gs = document.getElementById('topoGoServers');",
  """  const zi = document.getElementById('topoZoomIn');
  if (zi) zi.onclick = function () { topoMindZoomTo(topoMindZoom.z * 1.4); };
  const zo = document.getElementById('topoZoomOut');
  if (zo) zo.onclick = function () { topoMindZoomTo(topoMindZoom.z / 1.4); };
  const zf = document.getElementById('topoZoomFit');
  if (zf) zf.onclick = topoMindZoomReset;
  const gs = document.getElementById('topoGoServers');""",
  'zoom-buttons-bind')
n += ok

# ۱۲) نمایش کنترل زوم فقط در نمای ذهن.
t, ok = rep(t,
  "  if (mb) mb.classList.toggle('on', v === 'mind');\n}",
  """  if (mb) mb.classList.toggle('on', v === 'mind');
  const zc = document.getElementById('topoZoomCtl');
  if (zc) zc.style.display = v === 'mind' ? '' : 'none';
}""",
  'zoom-ctl-visibility')
n += ok

open(TPL, 'w', encoding='utf-8').write(t)
print('OK %d' % n)
