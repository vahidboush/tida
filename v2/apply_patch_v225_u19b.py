#!/usr/bin/env python3
"""v2.25-U19-PULL v2 — the v1 guard was insufficient (product fix, template only).

v1 (apply_patch_v225_u19.py) blocked only pulled copies OLDER than the
snapshot (it.version <= snap.v). The race probe (diag-v225-u19race.js,
post-fix run) REPRODUCED the revert on the v1 build: the stale pull
carried tkVer=9 against a v8 snapshot — NEWER than the snapshot, so v1 let
it through — while the resolve edit was still unsaved (save #2 queued
behind save #1, whose POST response was held). The pull overwrote the
local resolved ticket with the v9 open copy; the 600ms read saw open with
an empty solution, the next save found no diff, and the edit was lost
server-side too (server ticket stayed v9 open).

v2 adds the missing guard: never overwrite a LOCALLY-DIRTY record. A
record is dirty when its local hash differs from the snapshot hash — the
exact comparison v2RecDiff uses to decide what the next save sends. The
pulled copy predates those unsaved edits whatever its version is. The
pending save then pushes the local version with the snapshot's
baseVersion; if the server has moved on, the save conflicts and the
designed conflict path (server wins + stash) handles it — the pull must
not decide that on its own. (v2EstablishSnapshot needs no guard: it only
rebuilds the snapshot and never applies records to globals.)

Fail-loud: every replacement must match exactly once. Idempotent: the
v2.25-U19-PULL2 marker must not already be present.
"""
import sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
assert 'v2.25-U19-PULL' in s, 'v1 marker missing — apply v1 first'
assert 'v2.25-U19-PULL2' not in s, 'v2 marker already present — patch already applied?'

old = """        var known = store._recSnap[key];
        if (known && it.version <= known.v) return;
        var data = it.data;"""
new = """        var known = store._recSnap[key];
        if (known && it.version <= known.v) return;
        /* v2.25-U19-PULL2: never overwrite a locally-dirty record — the
           client has unsaved edits (local hash != snapshot hash, the same
           comparison v2RecDiff uses to decide what the next save sends).
           The pulled copy predates those edits even when its version is
           NEWER than the snapshot: the probe showed the revert coming from
           a v9 copy against a v8 snapshot while the resolve edit was still
           unsaved (save #2 queued behind save #1). The pending save pushes
           the local version with the snapshot's baseVersion; if the server
           has moved on, the save conflicts and the designed conflict path
           (server wins + stash) handles it. */
        if (known) {
          var loc = null;
          v2CollArr(it.collection).forEach(function (o) { if (v2RecIdOf(o) === it.id) loc = o; });
          if (loc && known.h !== v2Hash(JSON.stringify(loc))) return;
        }
        var data = it.data;"""
assert s.count(old) == 1, 'dirty-guard anchor count != 1: %d' % s.count(old)
s = s.replace(old, new)
open(P, 'w', encoding='utf-8').write(s)
print('v2.25-U19-PULL v2 applied OK')
