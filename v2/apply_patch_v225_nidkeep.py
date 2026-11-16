#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.25-NID-KEEP — keep the local nationalId when a pull delivers a
stripped record copy (V219-25/26/27).

Root cause (proven by TEMP-DIAG3 samples, 15 Nov 2026): the record GET
strips nationalId/benNid for views without nationalID (the operator's
view has nationalID:false — roles.go; records.go strips the keys), and
v2ApplyRecordToGlobals did a blind replace (arr[idx] = data). So a pull
firing after an operator created a user overwrote the just-typed
nationalId with the stripped copy: the user could no longer be found by
nationalId and openAblaghForUser set abNid to '' — the V219-25 waitFor
(nid === '0012345013') timed out and the ablagh form never submitted.
Flaky (~50%) because it needs a pull to land between the user save and
the ablagh click. It was masked before v2.25 by the giant bv=0 batch /
whole-state fallback, whose merge re-injected the nationalIds.

Fix (minimal, in v2ApplyRecordToGlobals only): when the incoming copy of
a users/deliveries record the client already has lacks nationalId/benNid,
keep the local values — the strip is view-only, the server never blanks a
nationalId on its own (the POST path re-injects it the same way:
reinjectNationalIDsIfBlank). A record the client never saw keeps the
stripped copy (no leak). For the supervisor (nationalID:true) the GET
never strips, so this is a no-op there.

Scope: template-v2.html only. Idempotent, fail-loud.
"""
import sys

PATH = "work/template-v2.html"
MARKER = "v2.25-NID-KEEP"

OLD = """  if (deleted) { if (idx >= 0) arr.splice(idx, 1); }
  else if (data) { if (idx >= 0) arr[idx] = data; else arr.push(data); }"""

NEW = """  if (deleted) { if (idx >= 0) arr.splice(idx, 1); }
  else if (data) {
    if (idx >= 0) {
      /* v2.25-NID-KEEP (V219-25): the record GET strips nationalIds for
         views without nationalID (the operator's view), so a pull can
         deliver a user/delivery whose nationalId key is DELETED and the
         blind replace below would wipe the local nationalId the user just
         typed (the ablagh form then gets an empty nid and the nid lookup
         misses). Keep the local nationalId/benNid when the incoming copy
         lacks it — the strip is view-only, the server never blanks a
         nationalId on its own (the POST path re-injects it the same way).
         Only records the client already has are affected; a record the
         client never saw keeps the stripped copy (no leak). */
      var _old = arr[idx];
      if ((coll === 'users' || coll === 'deliveries') && _old) {
        if (!data.nationalId && _old.nationalId) data.nationalId = _old.nationalId;
        if (!data.benNid && _old.benNid) data.benNid = _old.benNid;
      }
      arr[idx] = data;
    } else arr.push(data);
  }"""

def main():
    with open(PATH, encoding="utf-8") as f:
        text = f.read()
    if MARKER in text:
        print("SKIP: marker already present (idempotent re-run)")
        return 0
    n = text.count(OLD)
    if n != 1:
        print(f"FAIL: anchor found {n} times (expected 1)")
        return 1
    text = text.replace(OLD, NEW)
    with open(PATH, "w", encoding="utf-8") as f:
        f.write(text)
    print("OK: v2.25-NID-KEEP applied (1 rep)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
