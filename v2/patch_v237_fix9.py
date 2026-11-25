#!/usr/bin/env python3
# patch_v237_fix9.py — v2.37-ABLGH-OPT2 (product): extend saveAblagh's optimistic
# apply (fix8) to the POST-returned tickets + the person's new unit/ou/office/post.
# Root cause (proved 23 Nov 2026, probe-v228-67): after a successful ابلاغ move,
# the client only learns the new tickets + the moved unit via the background
# pull; on a tired machine the pull can lag >40s (V228-67b waits expired while
# the server HAD minted everything). The POST response already carries the
# tickets, and the form values are exactly what the server writes on the user
# record (ablagh.go: unit/office/ou/post, only when non-empty) — apply both
# locally at once; the pull still reconciles afterwards.
# Idempotent: marker present -> SKIP. Fail-loud: anchor missing -> exit 1.
import pathlib, sys

P = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
text = P.read_text(encoding='utf-8')
MARK = 'v2.37-ABLGH-OPT2'
if MARK in text:
    print('SKIP: ' + MARK + ' already present')
    sys.exit(0)

old = """  if (r.data && r.data.ablagh && typeof ablaghs !== 'undefined') { var _ab = r.data.ablagh, _ai = -1; ablaghs.forEach(function (o, i) { if (o && o.id === _ab.id) _ai = i; }); if (_ai >= 0) ablaghs[_ai] = _ab; else ablaghs.unshift(_ab); }
  await aiPullNow();"""
new = """  if (r.data && r.data.ablagh && typeof ablaghs !== 'undefined') { var _ab = r.data.ablagh, _ai = -1; ablaghs.forEach(function (o, i) { if (o && o.id === _ab.id) _ai = i; }); if (_ai >= 0) ablaghs[_ai] = _ab; else ablaghs.unshift(_ab); }
  /* v2.37-ABLGH-OPT2: تیکت‌های برگشتی POST و واحد/محل/سمت تازه شخص را هم همان لحظه بنشان — پاسخ همان نقشه‌های ذخیره‌شده سرور است و فرم دقیقاً همان مقادیری را دارد که سرور روی رکورد کاربر می‌نویسد؛ پول پس‌زمینه بعدش همه‌چیز را همگام می‌کند. */
  if (r.data && Array.isArray(r.data.tickets) && typeof tickets !== 'undefined') { r.data.tickets.forEach(function (t) { if (!t || !t.id) return; var _ti = -1; tickets.forEach(function (o, i) { if (o && o.id === t.id) _ti = i; }); if (_ti >= 0) tickets[_ti] = t; else tickets.unshift(t); }); }
  if (typeof users !== 'undefined') { var _u = users.find(function (x) { return (x.nationalId || '') === nid; }); if (_u) { if (unit) { _u.unit = unit; _u.ou = unit; } if (office) _u.office = office; if (postId) _u.post = postId; } }
  await aiPullNow();"""
assert text.count(old) == 1, 'anchor count=%d' % text.count(old)
text = text.replace(old, new, 1)
old2 = '<aside id="ablaghDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="ablaghDrawerTitle"><!--v2.37-ABLGH-OPT-->'
assert text.count(old2) == 1, 'drawer anchor count=%d' % text.count(old2)
text = text.replace(old2, old2 + '<!--v2.37-ABLGH-OPT2-->', 1)
P.write_text(text, encoding='utf-8')
print('OK: ' + MARK + ' applied')
