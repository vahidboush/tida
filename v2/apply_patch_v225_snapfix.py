#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.25-SNAP-EMPTY — fix the record-save revert after _applyState.

Root cause (proven by driver/diag-v225-v2918.js, 15 Nov 2026): _applyState
empties the per-record snapshot (this._recSnap = {}; _recSnapFull = false,
template ~line 4194) and the 5s record pull only re-adds CHANGED records,
so the snapshot is PARTIAL — a record the server has but no pull returned
since the reset is missing from it. v2RecordSave (v2.25-BUG8-M1) captured
diffSnap from that pre-establish snapshot and diffed against it, so the
save re-sent every missing record with baseVersion 0; each one conflicted
and the server reverted the user's edit (probe: 288-record batch,
T-P10 @bv=0, 87 applied, the rest conflicts, server T-P10 stayed v7/R-P10
while the client briefly showed R-P02).

Fix (minimal, in v2RecordSave only): this branch (!st._recSnapFull) is
entered ONLY when the snapshot is incomplete — a complete snapshot means
_recSnapFull is true and the branch is not taken. So diff against the
freshly established snapshot, which holds the server's current per-record
versions; only the user's own edits are sent, with correct baseVersions.
The M1 protection (diff against the OLD snapshot for 409 semantics on a
concurrently changed record) applies only when the old snapshot is
complete, and then this branch is not taken — the protection is preserved
in the _recSnapFull path (diffSnap stays null, v2RecDiff uses the current
full snapshot).

v2 (15 Nov 2026): the v1 fix only re-captured when the pre-establish
snapshot was COMPLETELY empty; a partial snapshot (the common case after
pulls re-added a few records) still manufactured bv=0 sends. v2 drops
the empty-check and always diffs against the fresh snapshot in this
branch. The script upgrades a v1-patched template in place.

Scope: template-v2.html only. Idempotent, fail-loud.
"""
import sys

PATH = "work/template-v2.html"

V1_OLD = """  var diffSnap = null;
  if (!st._recSnapFull) {
    diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
    /* v2.25-SNAP-EMPTY (V211-16): after a full _applyState the snapshot is
       empty (it is re-established from the server, never stamped with the
       global version). Diffing against that EMPTY pre-establish snapshot
       re-sends the whole database with baseVersion 0 and every pre-existing
       record conflicts, so the edit is reverted by the server (a 290-record
       batch after login). When the pre-establish snapshot carries no keys,
       it holds no baseVersion information — diff against the freshly
       established snapshot instead, so only the user's own edits are sent
       with the server's current baseVersions. The M1 protection (diff
       against the OLD snapshot for 409 semantics on concurrently changed
       records) only applies when an old snapshot actually exists. */
    if (!diffSnap.snap || !Object.keys(diffSnap.snap).length) {
      diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };
    }
  }
  var diff = v2RecDiff(st, diffSnap);"""

V0_OLD = """  var diffSnap = null;
  if (!st._recSnapFull) {
    diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
  }
  var diff = v2RecDiff(st, diffSnap);"""

NEW = """  var diffSnap = null;
  if (!st._recSnapFull) {
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
    /* v2.25-SNAP-EMPTY (V211-16, V29-18): this branch is only entered when
       the snapshot is INCOMPLETE (_applyState emptied it and the 5s pull
       only re-adds changed records, so it holds a PARTIAL set — a record
       the server has but no pull returned since the reset is missing).
       Diffing against that pre-establish snapshot re-sends every missing
       record with baseVersion 0 and each one conflicts, so the user's edit
       is reverted by the server (a 288-record batch, T-P10 @bv=0, V29-18).
       Diff against the freshly established snapshot instead — it holds the
       server's current per-record versions, so only the user's own edits
       are sent, with correct baseVersions. The M1 protection (diff against
       the OLD snapshot for 409 semantics on concurrently changed records)
       applies only when the old snapshot is complete, and then
       _recSnapFull is true and this branch is not taken. */
    diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };
  }
  var diff = v2RecDiff(st, diffSnap);"""

DONE_MARKER = "holds a PARTIAL set"

def main():
    with open(PATH, encoding="utf-8") as f:
        text = f.read()
    if DONE_MARKER in text:
        print("SKIP: v2 fix already present (idempotent re-run)")
        return 0
    if V1_OLD in text:
        text = text.replace(V1_OLD, NEW)
        print("OK: v2.25-SNAP-EMPTY upgraded v1 -> v2 (partial-snapshot fix)")
    elif V0_OLD in text:
        text = text.replace(V0_OLD, NEW)
        print("OK: v2.25-SNAP-EMPTY applied fresh (v2)")
    else:
        print("FAIL: anchor not found (neither v0 nor v1 text present)")
        return 1
    with open(PATH, "w", encoding="utf-8") as f:
        f.write(text)
    return 0

if __name__ == "__main__":
    sys.exit(main())
