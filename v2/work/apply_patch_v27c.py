#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""apply_patch_v27c.py — follow-up for apply_patch_v27b.py.

v27b skipped the serverApplyKpiFilter definition because its marker
('serverApplyKpiFilter') collided with the five call sites the earlier
J13 patches had already inserted. This script inserts the missing
function definition before renderServerList(). Anchor-based, idempotent,
fail-loud. Run from ~/workspace/kb-app/v2/work.
"""
TPL = 'template-v2.html'
with open(TPL, encoding='utf-8') as f:
    src = f.read()

MARKER = 'v2.7-KPI-FILTER-FN'
if MARKER in src:
    print('SKIP: marker present')
    raise SystemExit(0)

OLD = """function renderServerList() {"""
NEW = """function serverApplyKpiFilter(dim, val) {
  /* v2.7-KPI-FILTER-FN: single active filter for live server monitoring (item 23) — FA: فقط یک فیلتر در آنِ واحد فعال است؛ کلیک دوباره روی کارت فعال فیلتر را پاک می‌کند؛ کارت «همه» همه را پاک می‌کند؛ EN: at most one filter (kind OR status) is active; re-clicking the active card clears it. */
  if (dim === 'kind') {
    if (val === 'all' || serverKindFilter === val) { serverKindFilter = 'all'; serverStatusFilter = ''; }
    else { serverKindFilter = val; serverStatusFilter = ''; }
  } else {
    if (!val || serverStatusFilter === val) { serverStatusFilter = ''; serverKindFilter = 'all'; }
    else { serverStatusFilter = val; serverKindFilter = 'all'; }
  }
  const ks = document.getElementById('serverKindSel'); if (ks) ks.value = serverKindFilter === 'all' ? '' : serverKindFilter;
  const ss = document.getElementById('serverStatusSel'); if (ss) ss.value = serverStatusFilter;
  renderServerList();
}
function renderServerList() {"""

n = src.count(OLD)
if n != 1:
    raise SystemExit('FAIL: anchor found %dx (want 1)' % n)
src = src.replace(OLD, NEW, 1)
with open(TPL, 'w', encoding='utf-8') as f:
    f.write(src)
print('OK   serverApplyKpiFilter definition inserted')
print('marker count:', src.count(MARKER))
