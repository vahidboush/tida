# -*- coding: utf-8 -*-
"""v2.36 fix5 — رفع کرش نمای ذهن + خط آویخته + ارتفاع واقعی کارت‌ها (۲۲ نوامبر ۲۰۲۶).

تریاژ با پروب driver/probe-v236-mind.js + probe-v236-dangle.js:
- F-A (کرش — باگ واقعی): topoLayoutMind در حلقه فنر روی خطی می‌افتاد که
  یک سرش گره ندارد (Cannot read properties of undefined reading 'x')؛
  رندر کهنه بوم چنین خطی را بی‌صدا رد می‌کرد ولی شبیه‌سازی نیرو نه.
  منشأ خط آویخته: گروه pool-center پوشش «شهرداری مرکز» دارد — که نام
  ساختمان/منطقه است نه واحد؛ خط گروه→پوشش بی‌قید «unit:» + نام را هدف
  می‌گرفت و گره unit:شهرداری مرکز وجود ندارد.
- F-B: همان خط حالا به گره ساختمان هدف می‌گیرد (buildings از قبل در
  topoBuildGraph ساخته می‌شود) — رابطه واقعی دیده می‌شود، نه حذف.
- F-C (دفاع عمقی): addEdge خطی که سرش گره ندارد را به آرایه خط‌ها
  اضافه نمی‌کند (شیء برگشتی برای سازگاری با صدازننده‌ها خالی برمی‌گردد)؛
  و حلقه فنر topoLayoutMind هم سرهای ناموجود را رد می‌کند.
- F-D: چیدمان ستونی ارتفاع اندازه‌گرفته‌شده کارت را می‌گرفت ولی استفاده
  نمی‌کرد (پارامتر heights در topoLayoutGraph نبود) — کارت تیتر دوخطی
  ~۲۰px روی کارت زیرش می‌افتاد. حالا heights بر nodeH می‌چربد.

اجرا:  python3 patch_v236_fix5.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(old, new, must=1):
    t = T.read_text(encoding='utf-8')
    if new in t:
        print('skip:', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL: anchor count %d != %d: %r' % (c, must, old[:90]))
    T.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK:', old[:60].replace('\n', ' '), '-> ...'); return 1


n = 0
# F-B: خط پوشش گروه به ساختمان هدف می‌گیرد وقتی نام، ساختمان است نه واحد.
n += rep(
    "      const e = addEdge('group:' + p.id, (unregNames[u] ? 'unreg:' + u : 'unit:' + u), 'coverage');",
    "      const e = addEdge('group:' + p.id, (unregNames[u] ? 'unreg:' + u : (buildings[u] ? 'building:' + u : 'unit:' + u)), 'coverage');")
# F-C: addEdge خط بی‌گره را به آرایه اضافه نمی‌کند (شیء خالی برای صدازننده‌ها).
n += rep(
    """  const addEdge = function (from, to, kind, label) {
    const e = { id: from + '>' + to + ':' + kind, from: from, to: to, kind: kind, label: label || '', weight: 0, lastUsed: 0, ticketIds: [] };""",
    """  const nodeIds = {};
  nodes.forEach(function (nd) { nodeIds[nd.id] = true; });
  const addEdge = function (from, to, kind, label) {
    const e = { id: from + '>' + to + ':' + kind, from: from, to: to, kind: kind, label: label || '', weight: 0, lastUsed: 0, ticketIds: [] };
    if (!nodeIds[from] || !nodeIds[to]) return e; /* خط بی‌گره (مثل پوشش به نام ساختمان) رسم نمی‌شود */""")
# F-C: حلقه فنر نمای ذهن هم سرهای ناموجود را رد می‌کند.
n += rep(
    """    g.edges.forEach(function (e) {
      const a = e.from, b = e.to, dx = pts[b].x - pts[a].x, dy = pts[b].y - pts[a].y;""",
    """    g.edges.forEach(function (e) {
      const a = e.from, b = e.to;
      if (!pts[a] || !pts[b]) return;
      const dx = pts[b].x - pts[a].x, dy = pts[b].y - pts[a].y;""")
# F-D: ارتفاع اندازه‌گرفته‌شده کارت در چیدمان ستونی استفاده شود.
n += rep(
    "function topoLayoutGraph(g) {",
    "function topoLayoutGraph(g, heights) {")
n += rep(
    """  const nodeH = function (n) {
    if (n.kind !== 'group' || topoState.collapsed[n.dataId]) return TOPO_NODE_H;""",
    """  const nodeH = function (n) {
    if (heights && heights[n.id]) return heights[n.id]; /* ارتفاع واقعی کارت (تیتر دوخطی) */
    if (n.kind !== 'group' || topoState.collapsed[n.dataId]) return TOPO_NODE_H;""")
print('fix5: %d OK' % n)
