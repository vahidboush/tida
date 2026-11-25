#!/usr/bin/env python3
"""patch_v237_fix18.py — v2.37-ABLGH-EMPTYPE: the ablagh's employment-type
change must also land on the LOCAL user record in the optimistic apply
(V230-33 regression, 23 Nov 2026).

Root cause (proven by probe-v230-33.js): the server DOES apply the type
change (server user ver=11, emp=et-rasmi) but the client never picks it
up — local stays et-sherkati, snapshot {v:9}, storeVer=11. Mechanism:
  (1) saveAblagh's optimistic apply (fix9) writes the ablagh's unit/ou/
      office/post onto the local user — but NOT the employmentType the
      ablagh carries (_abEmpType). The local user is now DIRTY vs its
      snapshot (the post changed) while still et-sherkati.
  (2) aiPullNow (fix15 gave it the 5s pull's U19-PULL2 dirty check) sees
      the local record dirty and SKIPS the server's et-rasmi copy, to
      preserve the local edit — so the type change never lands. Worse,
      the next v2RecordSave would send the dirty local user (et-sherkati)
      and revert the type server-side too.
  Before fix15 aiPullNow applied unconditionally, so the type landed (and
  V230-33 passed in full6/full7); the fix15 guards exposed this gap.
Fix (template, 1 edit + marker): in the fix9 optimistic apply, also set
_u.employmentType (+ employmentTypeSet) from _abEmpType when the ablagh
carries a new type — the optimistic apply must mirror EVERYTHING the
server writes to the user record (its own comment's principle). Then the
local user IS et-rasmi at once (no pull needed), the dirty check is
consistent, and no revert happens.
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

rep(
    "  if (typeof users !== 'undefined') { var _u = users.find(function (x) { return (x.nationalId || '') === nid; }); if (_u) { if (unit) { _u.unit = unit; _u.ou = unit; } if (office) _u.office = office; if (postId) _u.post = postId; } }",
    "  if (typeof users !== 'undefined') { var _u = users.find(function (x) { return (x.nationalId || '') === nid; }); if (_u) { if (unit) { _u.unit = unit; _u.ou = unit; } if (office) _u.office = office; if (postId) _u.post = postId; /* v2.37-ABLGH-EMPTYPE: the ablagh's employment-type change must land locally too — the server writes it (ablagh.go:681-684) and the optimistic apply must mirror everything the server writes; without this the local user stays et-sherkati while dirty (post changed), so aiPullNow's U19 dirty check skips the server's et-rasmi copy and the type never lands (V230-33), and the next save would even revert it server-side. */ if (typeof _abEmpType !== 'undefined' && _abEmpType) { _u.employmentType = _abEmpType; _u.employmentTypeSet = true; } } }",
    'optimistic apply: employmentType')

# Durable HTML marker next to the other ablagh markers.
if '<!--v2.37-ABLGH-EMPTYPE-->' in s:
    print('SKIP HTML marker ABLGH-EMPTYPE: already present')
else:
    rep(
        "<!--v2.37-ABLGH-FLUSH-->",
        "<!--v2.37-ABLGH-FLUSH-->\n<!--v2.37-ABLGH-EMPTYPE-->",
        'HTML marker ABLGH-EMPTYPE')

open(T, 'w', encoding='utf-8').write(s)
print('DONE patch_v237_fix18.py')
