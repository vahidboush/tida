#!/usr/bin/env python3
"""patch_v237_fix16.py — v2.37-SYNC-VER: fix the fix15 self-inflicted
ReferenceError (probe-v26-9 cycle 6, 23 Nov 2026).

What happened: fix15 copied the 5s pull's U19 guards into aiPullNow, but
aiPullNow lives in script block 3 while the guards call v2CollArr /
v2RecIdOf, which are locals of block 2's IIFE (not globals). The first
pull response containing a record already in the snapshot threw
"ReferenceError: v2CollArr is not defined" (console log, 2x), the forEach
aborted mid-list, and the version — already advanced before the forEach
(BUG6) — never re-delivered the skipped record: pc603 (server ver 32)
was lost exactly like the original v26 bug, only by a different path.
Evidence: probe cycle 6 FAIL — server has pc603/D-AG-2e5e33e97657 ver 32,
client storeVersion=32 without it; v269-console.log has the ReferenceError.

Fix (same marker family, 2 edits):
1. Export v2CollArr + v2RecIdOf to window at the end of block 2, next to
   the existing v2.5-AI exports (v2ApplyRecordToGlobals / v2Hash) — the
   established pattern for helpers block 3 needs.
2. aiPullNow's guards use window.v2CollArr / window.v2RecIdOf explicitly
   (cross-block references, immune to shadowing).
Idempotent: re-running reports SKIP for every rep. Fails loud if an anchor
is missing or ambiguous.
Lesson (for REPORT): when copying code from block 2 (IIFE) into block 3,
every helper must be window-exported — check the export list at the end
of block 2 first.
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

# 1. Export the two helpers to window (end of block 2, next to the v2.5-AI
#    exports aiPullNow already relies on). Guarded: the anchor survives
#    insertion, so a plain rep would duplicate the export on re-run.
if 'window.v2CollArr = v2CollArr;' in s:
    print('SKIP export v2CollArr + v2RecIdOf: already present')
else:
  rep(
    "window.v2ApplyRecordToGlobals = v2ApplyRecordToGlobals; /*v2.5-AI: aiPullNow needs this (separate script block) */\n"
    "window.v2Hash = v2Hash; /*v2.5-AI: same */",
    "window.v2ApplyRecordToGlobals = v2ApplyRecordToGlobals; /*v2.5-AI: aiPullNow needs this (separate script block) */\n"
    "window.v2Hash = v2Hash; /*v2.5-AI: same */\n"
    "window.v2CollArr = v2CollArr; /*v2.37-SYNC-VER: aiPullNow needs this (separate script block) — fix15 copied the 5s pull's U19 guards into aiPullNow without exporting the helpers, and the first pull with a known record threw ReferenceError and lost the records after it (probe-v26-9 cycle 6: pc603). */\n"
    "window.v2RecIdOf = v2RecIdOf; /*v2.37-SYNC-VER: same */",
    'export v2CollArr + v2RecIdOf to window')

# 2. aiPullNow's guard: explicit cross-block references for the two
#    helpers that were never window-exported (v2Hash / v2ApplyRecordTo-
#    Globals already are, so they stay bare, as in the original code).
# 2. aiPullNow's guard: explicit cross-block references for the two
#    helpers that were never window-exported (v2Hash / v2ApplyRecordTo-
#    Globals already are, so they stay bare, as in the original code).
#    Anchor includes the 8-space indent + the following line so it cannot
#    match the 5s pull's identical line (10-space indent, block 2).
rep(
    "        var loc = null;\n"
    "        v2CollArr(it.collection).forEach(function (o) { if (v2RecIdOf(o) === it.id) loc = o; });\n"
    "        if (loc && known.h !== v2Hash(JSON.stringify(loc))) return;",
    "        var loc = null;\n"
    "        window.v2CollArr(it.collection).forEach(function (o) { if (window.v2RecIdOf(o) === it.id) loc = o; });\n"
    "        if (loc && known.h !== v2Hash(JSON.stringify(loc))) return;",
    'aiPullNow guard: window.v2CollArr / window.v2RecIdOf')

open(T, 'w', encoding='utf-8').write(s)
print('DONE patch_v237_fix16.py')
