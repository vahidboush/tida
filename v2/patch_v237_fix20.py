#!/usr/bin/env python3
"""patch_v237_fix20.py — v2.37-SUPLOG-HIST: merge (don't wholesale-replace)
changeLog when server/LS state lands (V230-105 mode B, 23 Nov 2026).

Root cause (proven by probe-v230-105.js batch 7, run 7: final
{view:'supervisorLog', rows:0, hist:0}): logChange() only unshifts into
the in-memory changeLog — it persists nothing. The supervisor-log row the
check writes just before lock() is therefore memory-only. During the
second login, store.init() -> _applyState() replaces changeLog wholesale
with the server's history (template ~4964); the server hasn't received
the entry yet (the debounced save races the GET), so the entry is wiped
and renderSupLog shows 0 rows even though the view landed correctly.
The same wipe exists in reloadLocal() (template ~21561), which re-reads
changeLog from localStorage right after unlock.
Fix (template, helper + 2 call sites + marker): a mergeChangeLog()
helper (same pattern as the loginLog merge in _applyState) — incoming
(server/LS) entries plus memory-only entries not present there, deduped
by id (else by ts|action|kind|target), newest-first, capped at
HISTORY_MAX. Used by _applyState's history branch and by reloadLocal().
The deliberate-clear branch (st.cleared.history) is untouched, matching
loginLog's semantics.
Idempotent: re-running reports SKIP. Fails loud on a missing/ambiguous
anchor.
"""
import sys

T = 'work/template-v2.html'
s = open(T, encoding='utf-8').read()

def rep(old, new, what):
    global s
    n = s.count(old)
    if n == 0:
        print(f'SKIP {what}: anchor not found (already applied?)')
        return False
    if n != 1:
        print(f'FATAL {what}: anchor found {n}x (want 1)')
        sys.exit(1)
    s = s.replace(old, new)
    print(f'OK {what}')
    return True

# 1) Helper next to logChange (top-level function: hoisted, visible from
#    both _applyState (store method) and reloadLocal()).
# Guard: the anchor survives the edit (helper is prepended), so re-runs
# must check the marker instead of the anchor (idempotency lesson).
if 'function mergeChangeLog(' in s:
    print('SKIP helper mergeChangeLog: already applied')
else:
    rep(
    "function logChange(action, kind, target, summary, meta) {",
    "// کلید یکتایی ورودی تاریخچه برای حذف تکرار در ادغام (id وگرنه محتوا).\n"
    "// Dedupe key for a history entry (id, else content).\n"
    "function mergeChangeLogKey(h) { return (h && h.id) || ((h.ts || '') + '|' + (h.action || '') + '|' + (h.kind || '') + '|' + (h.target || '')); }\n"
    "// تاریخچه ورودی (سرور/LS) را با ورودی‌های فقط-حافظه‌ای ادغام می‌کند.\n"
    "// Merges incoming (server/LS) history with memory-only entries.\n"
    "/* v2.37-SUPLOG-HIST: ورودی‌ای که تازه با logChange نوشته شده هنوز روی سرور/LS نرفته است؛ جایگزینی کامل changeLog با رسیدن وضعیت سرور آن را گم می‌کند و پنل سرپرست بلافاصله بعد از ورود خالی می‌ماند (V230-105 حالت B؛ دور ۷ پروب: hist=0 با وجود logChange). الگو مثل ادغام loginLog در _applyState. */\n"
    "function mergeChangeLog(incoming, current) {\n"
    "  const list = (Array.isArray(incoming) ? incoming : []).filter(h => h && typeof h === 'object' && h.ts && h.action && h.kind);\n"
    "  const seen = {};\n"
    "  list.forEach(h => { seen[mergeChangeLogKey(h)] = 1; });\n"
    "  (Array.isArray(current) ? current : []).forEach(h => { if (h && typeof h === 'object' && h.ts && h.action && h.kind && !seen[mergeChangeLogKey(h)]) { seen[mergeChangeLogKey(h)] = 1; list.push(h); } });\n"
    "  return list.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || ''))).slice(0, HISTORY_MAX);\n"
    "}\n"
    "function logChange(action, kind, target, summary, meta) {",
    'helper mergeChangeLog')

# 2) _applyState history branch: merge instead of wholesale replace.
rep(
    "      if (st.history.length) changeLog = st.history.filter(h => h && typeof h === 'object' && h.ts && h.action && h.kind).slice(0, HISTORY_MAX);",
    "      if (st.history.length) changeLog = mergeChangeLog(st.history, changeLog); /* v2.37-SUPLOG-HIST: ادغام به‌جای جایگزینی کامل (مثل loginLog بالا) — ورودی فقط-حافظه‌ایِ تازه با رسیدن وضعیت سرور گم نشود. */",
    '_applyState history: merge')

# 3) reloadLocal: same merge when re-reading LS after login.
rep(
    "    try { changeLog = store.loadHistory(); } catch (e) {}",
    "    try { changeLog = mergeChangeLog(store.loadHistory(), changeLog); } catch (e) {} /* v2.37-SUPLOG-HIST: مثل _applyState — بازخوانی LS بعد از ورود، ورودی فقط-حافظه‌ای را پاک نکند. */",
    'reloadLocal history: merge')

# Durable HTML marker next to the other v2.37 markers.
if '<!--v2.37-SUPLOG-HIST-->' in s:
    print('SKIP HTML marker SUPLOG-HIST: already present')
else:
    rep(
        "<!--v2.37-LOCKVIEW-->",
        "<!--v2.37-LOCKVIEW-->\n<!--v2.37-SUPLOG-HIST-->",
        'HTML marker SUPLOG-HIST')

open(T, 'w', encoding='utf-8').write(s)
print('fix20 done')
