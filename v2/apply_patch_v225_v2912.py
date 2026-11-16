#!/usr/bin/env python3
"""apply_patch_v225_v2912.py — v2.25-V29-12-POSTID test fix (driver only).

Root cause (proven, not a flake — standalone v29 re-run reproduces 25/1
with the identical signature, and the server DB proves the mechanism):
  1. The v29 flow now seeds the template posts to the server (all 8,
     post-1..post-8, in staging/v2test-server/kb-data.db after the run).
     Before v2.25-INIT-RACE the seed posts never reached the server: a
     save during store.init() went local-only with no retry, and the
     landing GET's _applyState wiped the local seed posts. The fix
     flushes/skips correctly, so the posts arrive — as they do in
     production, where the server always knows the posts.
  2. With post-6 known, aiResolvePost('کارشناس فناوری اطلاعات') returns
     the id ('post-6'), and ablagh.go stores it: user["post"] = 'post-6'.
  3. That is the DESIGNED behavior: ablagh.go:344 — "the record stores
     the post id" (NewPostName carries the display name for ticket text),
     ablaghPostName(id) resolves it back, and the UI resolves it
     everywhere it displays (template lines 14943/11954/15030:
     (postById(u.post)||{}).name || u.post). The codebase agrees:
     check-v27.js:224 (v27-9) and check-unified.js:260/461 (U9/U28)
     all assert the stored post is the ID ('post-6'/'post-1'/'post-2').
  4. V29-12 was the ONLY check asserting the display name on the RAW
     stored value — correct only while the server did not know the post.
     Batteries 4/5 passed it for that reason, not because the product
     stored the name.

Fix (driver/check-v29.js only; no product change):
  - V29-12 asserts the stored value is the id ('post-6') AND that the
    client's posts collection resolves it to 'کارشناس فناوری اطلاعات'
    (the same resolution the product UI uses via postById).

Anchor-based, idempotent (SKIP when the new text is already present),
fail-loud (non-zero exit when an anchor is missing or ambiguous).
Usage: python3 apply_patch_v225_v2912.py
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
V29 = U / 'driver' / 'check-v29.js'

MARK = 'v2.25-V29-12-POSTID'


def rep(path, old, new, name):
    text = path.read_text()
    if new in text:
        print(f'SKIP {name}: already applied')
        return
    n = text.count(old)
    if n != 1:
        print(f'FAIL {name}: anchor found {n} times (expected 1)')
        sys.exit(1)
    path.write_text(text.replace(old, new))
    print(f'OK {name}')


# 1. Resolve the display name in the V29-12 probe (same resolution the
#    product UI uses: postById(u.post).name), guarded with typeof so a
#    missing `posts` binding cannot break the probe.
rep(V29,
    """    var u = (users || []).find(function(x){ return x.nationalId === '1389296078'; });
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', cc: t ? (t.ccIds || []) : [], post: u ? u.post : '', unit: u ? u.unit : '' });""",
    """    var u = (users || []).find(function(x){ return x.nationalId === '1389296078'; });
    var pn = (function(){ if (!u) return ''; var ps = (typeof posts !== 'undefined' ? posts : []); var p = ps.find(function(x){ return x.id === u.post; }); return p ? p.name : ''; })(); /* v2.25-V29-12-POSTID */
    return JSON.stringify({ has: !!t, assignee: t ? t.assigneeId : '', cc: t ? (t.ccIds || []) : [], post: u ? u.post : '', postName: pn, unit: u ? u.unit : '' });""",
    'v29-12-probe-postname')

# 2. Assert the stored id + the resolved display name (design: the record
#    stores the post id, ablagh.go:344; v27-9 precedent: post === 'post-6').
rep(V29,
    """  check('V29-12 a05 ticket → assignee R-P12 + CC both راهبران (R-P02 destination + R-P09 source, مالی->منطقه ۱), user post/unit updated', t1.has && t1.assignee === 'R-P12' && t1.cc.length === 2 && t1.cc.indexOf('R-P02') >= 0 && t1.cc.indexOf('R-P09') >= 0 && t1.post === 'کارشناس فناوری اطلاعات' && t1.unit === 'منطقه ۱', JSON.stringify(t1));""",
    """  /* v2.25-V29-12-POSTID: the record stores the post id (ablagh.go:344; v27-9 precedent) — the old expectation (raw name) only passed while the seed posts never reached the server (lost-save behavior fixed by v2.25-INIT-RACE). The display name is asserted via the client-side resolution the UI uses. */
  check('V29-12 a05 ticket → assignee R-P12 + CC both راهبران (R-P02 destination + R-P09 source, مالی->منطقه ۱), user post/unit updated', t1.has && t1.assignee === 'R-P12' && t1.cc.length === 2 && t1.cc.indexOf('R-P02') >= 0 && t1.cc.indexOf('R-P09') >= 0 && t1.post === 'post-6' && t1.postName === 'کارشناس فناوری اطلاعات' && t1.unit === 'منطقه ۱', JSON.stringify(t1));""",
    'v29-12-assert-postid')

print('done.')
