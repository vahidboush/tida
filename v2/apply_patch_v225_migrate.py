# -*- coding: utf-8 -*-
"""v2.25-BUG8-MIGRATE + v2.25-BUG8-CONFLICT-ID — minimal product fixes for
the 403-on-record-path root cause (bug 8, item 18).

Root cause chain (proven by diags diag-v225-utrace / diag-v225-usample /
diag-v225-uids / diag-v225-ids2 on build 6f23b7a5):
 1. migrateSeedCustodians runs after every _applyState. For a filtered view
    (role-sw/net/op) the server strips nationalIds from users while the
    local seed deliveries keep theirs (SYNC-FIX-v1 keeps local deliveries
    when the server sends []), so the name|NID key AND the NID lookup both
    miss -> 30 phantom users (U + Date.now base36) are created for the
    delivery custodians (exactly U-P032..U-P061).
 2. The next record save sends the phantoms as new records (bv=0); the
    server reports duplicate-NID conflicts with serverData = the real user.
    The conflict handler applied the server data UNDER THE PHANTOM'S id
    (v2ApplyRecordToGlobals with c.id) -> the phantom slot became a second
    copy of the real user (130 users, 30 dups of U-P032..U-P061).
 3. v2SnapApplyServerVersions records the phantom id in _recSnap with v=0;
    the next diff sends it as deleted:true, baseVersion:0 -> user deletion
    is sup-only -> the server 403s the WHOLE batch -> save falls back to
    whole-state -> 409 on the stale global version -> the edit is lost
    (the exact bug-8 symptom: a retire in window A never reaches the server).

Fix 1 (migrateSeedCustodians): fall back to the full name alone when the
NID comparison is unavailable on at least one side. Safe: the supervisor /
full view still matches by name|NID first; when both sides carry a
(different) NID they are different people and a new user is still created.

Fix 2 (v2RecordSave conflict loop): when the server record's id differs
from the local record's id, remove the local id first and upsert the server
record under ITS OWN id, so no duplicate is created. The stash already
saved the local copy before this point, so the conflict bar is unaffected.
The removal also drops the phantom from _recSnapSeen, so the next diff
does not send it as a deletion.

Idempotent: re-running reports 0 reps. Fail-loud: a missing anchor aborts.
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'


def rep(text, old, new, name):
    if new in text:
        print('SKIP (already applied): ' + name)
        return text, False
    if old not in text:
        print('FAIL: anchor not found: ' + name)
        sys.exit(1)
    if text.count(old) != 1:
        print('FAIL: anchor not unique (%d): %s' % (text.count(old), name))
        sys.exit(1)
    print('OK: ' + name)
    return text.replace(old, new, 1), True


def main():
    with open(TPL, encoding='utf-8') as f:
        text = f.read()
    changed = False

    # --- Fix 1a: byName index next to byKey in migrateSeedCustodians ---
    old1a = """  const byKey = {};
  users.forEach(u => { byKey[norm(userFullName(u)) + '|' + normNationalId(u.nationalId || '')] = u; });"""
    new1a = old1a + """
  const byName = {};
  users.forEach(u => { const k = norm(userFullName(u)); if (k && !byName[k]) byName[k] = u; }); /* v2.25-BUG8-MIGRATE: first wins; names are unique in the seed */"""
    text, c = rep(text, old1a, new1a, 'migrate-byName-index')
    changed = changed or c

    # --- Fix 1b: name-only fallback after the NID lookup ---
    old1b = """    if (!u && normNationalId(d.nationalId || '')) u = users.find(x => normNationalId(x.nationalId || '') === normNationalId(d.nationalId || ''));"""
    new1b = old1b + """
    /*v2.25-BUG8-MIGRATE: filtered views strip nationalIds from users (roles.go
      filterStateForView) while the local seed deliveries keep theirs — so the
      name|NID key and the NID lookup above both miss and a phantom user is
      created for every custodian (30 Umwhp users), which then poisons every
      record save (duplicate-NID conflicts, phantom deletions -> whole-batch
      403 -> whole-state fallback -> 409). Fall back to the full name alone,
      but only when the NID comparison is unavailable on at least one side
      (delivery NID empty, or candidate user NID empty): when both sides
      carry a (different) NID they are different people and a new user is
      still created. Names are unique in the seed; the name is the only
      stable key a stripped view has. */
    if (!u) { const cand = byName[norm(name)]; if (cand && (!normNationalId(d.nationalId || '') || !normNationalId(cand.nationalId || ''))) u = cand; }"""
    text, c = rep(text, old1b, new1b, 'migrate-name-only-fallback')
    changed = changed or c

    # --- Fix 2: conflict apply under the server record's own id ---
    old2 = """      if (loc) stashItems.push({ collection: c.collection, id: c.id, data: loc });
      if (srv) v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted, c.id);"""
    new2 = """      if (loc) stashItems.push({ collection: c.collection, id: c.id, data: loc });
      if (srv) {
        /*v2.25-BUG8-CONFLICT-ID: the server record may carry a different id
          than the local record (e.g. duplicate-nationalId: a local phantom
          user conflicts with the server's real user). Applying the server
          data under the local id duplicates the record (the phantom slot
          becomes a second copy of the real user). Remove the local id first
          (this also drops it from _recSnapSeen, so the next diff does not
          send it as a deletion), then upsert the server record under its
          own id. */
        const srvId = v2RecIdOf(srv);
        if (srvId && srvId !== c.id) {
          v2ApplyRecordToGlobals(c.collection, null, true, c.id);
          v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted);
        } else {
          v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted, c.id);
        }
      }"""
    text, c = rep(text, old2, new2, 'conflict-apply-own-id')
    changed = changed or c

    if changed:
        with open(TPL, 'w', encoding='utf-8') as f:
            f.write(text)
        print('WROTE ' + TPL)
    else:
        print('NO CHANGES (all already applied)')


if __name__ == '__main__':
    main()
