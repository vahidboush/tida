#!/usr/bin/env python3
# patch_v237_fix8.py — v2.37-V228FIX (product): optimistic local apply of the
# just-saved ابلاغ in saveAblagh().
# Root cause (proved 23 Nov 2026): after POST /api/ablagh succeeds, the
# client only learns the new record via aiPullNow()'s delta pull
# (/api/records?since=, 6s timeout). On a tired machine that pull can
# return early (timeout / empty delta) while the toast still shows — the
# list then lacks the just-saved record until the next 5s poll. The POST
# response already carries the saved record (same shape as stored), so
# apply it locally at once; the pull still reconciles everything after.
# Idempotent: run twice -> the anchor (with the marker comment) is found
# once, second run reports SKIP. Fail-loud: missing anchor exits 1.
import pathlib, sys

P = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
text = P.read_text(encoding='utf-8')
MARK = 'v2.37-ABLGH-OPT'
if MARK in text:
    print('SKIP: ' + MARK + ' already present')
    sys.exit(0)

old = """  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses, employmentType: _abEmpType }) }, 10000); /* v2.30-EMPTYPE */
  if (!r.ok) { err.textContent = 'ناموفق: ' + aiErrText(r); return; }
  await aiPullNow();"""
new = """  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses, employmentType: _abEmpType }) }, 10000); /* v2.30-EMPTYPE */
  if (!r.ok) { err.textContent = 'ناموفق: ' + aiErrText(r); return; }
  /* v2.37-ABLGH-OPT: پاسخ POST خود رکورد ذخیره‌شده را دارد — همان لحظه در آرایه محلی بنشان (جایگزین با id یا unshift مثل سرور) تا نمایش ابلاغ تازه به پول پس‌زمینه وابسته نباشد؛ aiPullNow بعدش همه‌چیز را همگام می‌کند. */
  if (r.data && r.data.ablagh && typeof ablaghs !== 'undefined') { var _ab = r.data.ablagh, _ai = -1; ablaghs.forEach(function (o, i) { if (o && o.id === _ab.id) _ai = i; }); if (_ai >= 0) ablaghs[_ai] = _ab; else ablaghs.unshift(_ab); }
  await aiPullNow();"""
assert text.count(old) == 1, 'anchor count=%d' % text.count(old)
P.write_text(text.replace(old, new, 1), encoding='utf-8')
print('OK: ' + MARK + ' applied')
