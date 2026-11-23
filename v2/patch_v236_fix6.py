#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix6 v2.36 — نمای ذهن: چیدمان پخش‌شده (نقد ۱۲:۲۰ EST).
ریشه: دنیای ذهن ثابت ۱۲۴۰×۵۶۰ بود و همه ۹۲ گره در یک دیسک ۴۶۰px وسط
شروع می‌شدند؛ ۳۶۴ فنر هم آن‌ها را به مرکز می‌کشید → توده وسط + برچسب روی هم.
رفع: (۱) ارتفاع جهان با شمار گره مقیاس می‌خورد (N×۱۸)؛ (۲) شروع یکنواخت
در کل جهان؛ (۳) دفع قوی‌تر (شعاع ۲۰۰) + فنر بلندتر (۱۷۰) + جاذبه کمتر؛
(۴) پاس جداسازی حداقلی: هیچ دو گرهی نزدیک‌تر از ۱۵۰px نمی‌مانند (گره
پین‌شده تکان نمی‌خورد)؛ (۵) برچسب ذهن ۲۲→۱۸ نویسه.
Idempotent + fail-loud؛ مارکر v2.36-TOPOVIEW.
"""
import re, sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

def rep_span(t, start, end, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    i = t.find(start)
    if i < 0: raise SystemExit('FAIL ' + name + ': start anchor missing')
    j = t.find(end, i)
    if j < 0: raise SystemExit('FAIL ' + name + ': end anchor missing')
    j += len(end)
    return t[:i] + new + t[j:], True

def rep(t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d' % t.count(old))
    return t.replace(old, new), True

NEW_MIND = '''// چیدمان آزاد نمای ذهن — شبیه‌سازی نیروی فنری قطعی؛ جای ذخیره‌شده پین می‌شود. /*v2.36-TOPOVIEW*/
// Free mind-view layout: deterministic force simulation; saved positions pin nodes.
function topoLayoutMind(g) {
  const sig = g.nodes.map(function (n) { return n.id; }).join('|') + '##' + g.edges.map(function (e) { return e.from + '>' + e.to; }).join('|') + '##' + (topoState.collapsed ? Object.keys(topoState.collapsed).filter(function (k) { return topoState.collapsed[k]; }).join(',') : '');
  if (topoMindCache.sig === sig && topoMindCache.layout) return topoMindCache;
  const rng = topoMulberry32(20261122);
  const N = g.nodes.length || 1;
  const W = TOPO_W, H = Math.max(560, Math.ceil(N * 18));
  const pts = {};
  g.nodes.forEach(function (n) {
    const saved = (typeof mapPositions !== 'undefined' ? mapPositions : []).find(function (p) { return p.id === n.id; });
    if (saved && typeof saved.x === 'number') pts[n.id] = { x: saved.x, y: saved.y, pinned: true };
    else pts[n.id] = { x: 70 + rng() * (W - 140), y: 70 + rng() * (H - 140), pinned: false };
  });
  const adj = {};
  g.edges.forEach(function (e) { (adj[e.from] = adj[e.from] || []).push(e.to); (adj[e.to] = adj[e.to] || []).push(e.from); });
  const ids = Object.keys(pts);
  for (let it = 0; it < 400; it++) {
    const fx = {}, fy = {};
    ids.forEach(function (id) { fx[id] = 0; fy[id] = 0; });
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j], dx = pts[a].x - pts[b].x, dy = pts[a].y - pts[b].y;
      let d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d < 200) { const f = (200 - d) * 0.12; fx[a] += dx / d * f; fy[a] += dy / d * f; fx[b] -= dx / d * f; fy[b] -= dy / d * f; }
    }
    g.edges.forEach(function (e) {
      const a = e.from, b = e.to;
      if (!pts[a] || !pts[b]) return;
      const dx = pts[b].x - pts[a].x, dy = pts[b].y - pts[a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 170) * 0.015;
      fx[a] += dx / d * f; fy[a] += dy / d * f; fx[b] -= dx / d * f; fy[b] -= dy / d * f;
    });
    ids.forEach(function (id) {
      if (pts[id].pinned) return;
      fx[id] += (W / 2 - pts[id].x) * 0.006; fy[id] += (H / 2 - pts[id].y) * 0.006;
      pts[id].x += Math.max(-8, Math.min(8, fx[id]));
      pts[id].y += Math.max(-8, Math.min(8, fy[id]));
    });
  }
  // جداسازی حداقلی — هیچ دو گرهی نزدیک‌تر از ۱۵۰ پیکسل نمی‌مانند (گره پین‌شده تکان نمی‌خورد). /*v2.36-TOPOVIEW*/
  // Minimum-distance relaxation: no two nodes end up closer than 150px.
  const MIN_D = 150;
  for (let pass = 0; pass < 100; pass++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pts[ids[i]], b = pts[ids[j]];
      let dx = b.x - a.x, dy = b.y - a.y;
      let d = Math.sqrt(dx * dx + dy * dy);
      if (d >= MIN_D) continue;
      let ux = 1, uy = 0;
      if (d >= 0.01) { ux = dx / d; uy = dy / d; } else { d = 0.01; }
      const push = (MIN_D - d) / 2;
      const wA = a.pinned ? 0 : (b.pinned ? 2 : 1);
      const wB = b.pinned ? 0 : (a.pinned ? 2 : 1);
      if (wA) { a.x -= ux * push * wA; a.y -= uy * push * wA; moved = true; }
      if (wB) { b.x += ux * push * wB; b.y += uy * push * wB; moved = true; }
    }
    ids.forEach(function (id) { pts[id].x = Math.max(34, Math.min(W - 34, pts[id].x)); pts[id].y = Math.max(34, Math.min(H - 34, pts[id].y)); });
    if (!moved) break;
  }
  const layout = {};
  g.nodes.forEach(function (n) { const p = pts[n.id]; layout[n.id] = { x: Math.max(0, Math.min(W - 68, p.x - 34)), y: Math.max(0, Math.min(H - 68, p.y - 34)), w: 68, h: 68 }; });
  topoMindCache = { sig: sig, layout: layout, H: H };
  return topoMindCache;
}'''

t = open(TPL, encoding='utf-8').read()
n = 0
t, ok = rep_span(t,
    'function topoLayoutMind(g) {',
    '  topoMindCache = { sig: sig, layout: layout, H: H };\n  return topoMindCache;\n}',
    NEW_MIND, 'mind-layout-spread')
n += ok
t, ok = rep(t,
    "    if (label.length > 22) label = label.slice(0, 21) + '…';\n    if (sub.length > 26) sub = sub.slice(0, 25) + '…';",
    "    if (label.length > 18) label = label.slice(0, 17) + '…';\n    if (sub.length > 22) sub = sub.slice(0, 21) + '…';",
    'mind-label-shorter')
n += ok
open(TPL, 'w', encoding='utf-8').write(t)
print('OK %d' % n)
