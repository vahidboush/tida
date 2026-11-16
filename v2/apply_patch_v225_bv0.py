#!/usr/bin/env python3
"""v2.25-BUG8-BV0: a filtered client's first record save re-sent the whole
world as new with baseVersion 0, got a whole-batch 403, fell back to
whole-state, and 409'd away the user's edit.

Root cause (proven end-to-end by diag-v225-aretire2.js on the v2.25 build,
15 Nov 2026 — probe-v225-bug8b V-A/V-C):
- v2EstablishSnapshot builds the snapshot from GET /api/records?since=0,
  which is ROLE-FILTERED (records.go handleRecordsGet). The client's
  globals come from GET /api/state, which filters differently — so a
  role-sw client holds ~250 records (deliveries, tickets not theirs,
  projects, tasks, netEquip, posts, roles, departments, ...) that never
  enter its snapshot.
- v2RecDiff treated every record missing from the snapshot as NEW and
  sent it with baseVersion 0. The retire save therefore went out as a
  ~250-record batch (only servers:SV-P05@bv=8 was real; the rest bv=0).
- The server refuses the WHOLE batch with 403 when ANY record is in a
  collection the role cannot write (SEC-v2, records.go: roles and
  departments are sup-only, etc.). v2RecordSave returns false, the save
  falls back to a whole-state POST whose baseVersion is the client's
  stale global version — and the supervisor's intervening bare save had
  bumped the server version 8 -> 9, so the whole-state POST answered
  409: server wins, the local retire was reverted, conflict bar + toast.
  V-B passed only because no other window saved first (baseVersion 8
  still matched), so the same fallback happened to apply.
- A bare whole-state save does NOT re-stamp untouched records (proven by
  diag-v225-restamp.js: SV-P05 stayed at version 8 while global went
  8 -> 9), so the 409 was not a version race on the record itself — it
  was the fallback path's stale global baseVersion.

Fix (client, template only): in v2RecDiff, a record that is missing from
the snapshot is sent as new (baseVersion 0) ONLY when the client did not
already have it when the snapshot was taken (i.e. it is not in
_recSnapSeen, the seen-set v2.9 introduced for deletions). A record that
was already in globals at snapshot time but is absent from the snapshot
was loaded from the state GET and withheld by the role-filtered record
GET — it is not new and must never be re-sent with baseVersion 0.

Safety: the server's write gate falls back to its read gate
(roles.go recordWriteCollectionAllowed -> recordCollectionAllowed), so a
record the snapshot withholds is unwritable for this client anyway —
skipping it can never lose a legitimate edit. Records the client
genuinely created after the snapshot (not in the seen-set) are still
sent with baseVersion 0, and records in the snapshot still diff by hash
with their real baseVersion. The deletion side already used the same
seen-set guard (v2.9); this extends the same reasoning to the add side.

Idempotent: re-running prints SKIP and changes nothing.
Fail-loud: any anchor missing or ambiguous exits non-zero.
"""
import pathlib
import sys

T = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
MARK = 'v2.25-BUG8-BV0'

OLD = """  var seen = {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {
      var id = v2RecIdOf(o);
      if (!id) { needWhole = true; return; }
      var key = coll + ':' + id; seen[key] = 1;
      var cur = snap[key];
      if (!cur || cur.h !== v2Hash(JSON.stringify(o))) items.push({ collection: coll, id: id, data: o, baseVersion: cur ? cur.v : 0 });
    });
  });
  /* v2.9 (V27-29): a snapshot key is a deletion ONLY if the client had
     that record in globals when the snapshot was synchronised
     (_recSnapSeen). A key the client never loaded (role-filtered state,
     not-yet-pulled server record) is not a deletion — sending it as
     deleted tombstoned server records the user never touched. */
  var snapSeen = (snapOverride && snapOverride.seen) || store._recSnapSeen || {};
"""

NEW = """  var seen = {};
  /* v2.25-BUG8-BV0: the snapshot is built from the role-filtered record
     GET, but globals come from the state GET, which filters differently —
     so a record can sit in globals without ever entering the snapshot.
     Sending it as new with baseVersion 0 (the old behaviour) made a
     filtered client's first record save a ~250-record batch the server
     refuses wholesale with 403 (SEC-v2: one unwritable collection, e.g.
     roles/departments, rejects the batch); the save then fell back to
     whole-state and 409'd on any concurrent version bump, losing the
     edit (probe-v225-bug8b V-A/V-C: an operator's retire vanished with
     a conflict bar). Only a record the client did NOT have when the
     snapshot was taken is genuinely new. This is safe: the server's
     write gate falls back to its read gate (roles.go
     recordWriteCollectionAllowed -> recordCollectionAllowed), so a
     record the snapshot withholds is unwritable for this client anyway
     — skipping it can never lose a legitimate edit. */
  var snapSeen = (snapOverride && snapOverride.seen) || store._recSnapSeen || {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {
      var id = v2RecIdOf(o);
      if (!id) { needWhole = true; return; }
      var key = coll + ':' + id; seen[key] = 1;
      var cur = snap[key];
      if (cur) { if (cur.h !== v2Hash(JSON.stringify(o))) items.push({ collection: coll, id: id, data: o, baseVersion: cur.v }); return; }
      if (snapSeen[key]) return; /* v2.25-BUG8-BV0: loaded but never in the snapshot — not new, never re-send with baseVersion 0. */
      items.push({ collection: coll, id: id, data: o, baseVersion: 0 });
    });
  });
  /* v2.9 (V27-29): a snapshot key is a deletion ONLY if the client had
     that record in globals when the snapshot was synchronised
     (_recSnapSeen). A key the client never loaded (role-filtered state,
     not-yet-pulled server record) is not a deletion — sending it as
     deleted tombstoned server records the user never touched. */
"""


def rep(text, old, new, name):
    n = text.count(old)
    if n == 0:
        print(f'FAIL {name}: anchor not found')
        sys.exit(1)
    if n != 1:
        print(f'FAIL {name}: anchor found {n} times (want 1)')
        sys.exit(1)
    return text.replace(old, new)


def main():
    text = T.read_text()
    if MARK in text:
        print('SKIP: v2.25-BUG8-BV0 already applied')
        return 0
    text = rep(text, OLD, NEW, 'v2RecDiff add-side guard')
    T.write_text(text)
    print('OK: v2.25-BUG8-BV0 applied (v2RecDiff)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
