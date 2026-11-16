#!/usr/bin/env python3
"""v2.25-U19-PULL — fix the U19 flake at its root (product fix, template only).

Root cause (proven by probe driver/diag-v225-u19race.js, 15 Nov 2026):
a 5s records-pull whose request was SENT while the client version was still
stale (a record save's POST response not yet processed) returns the ticket's
pre-save server copy; its response, applied after the local resolve
mutation, overwrites the local ticket with the older OPEN copy through the
unconditional v2ApplyRecordToGlobals, and the pull also regresses
store.version. The 600ms U19 read then sees {"status":"open","solution":""}
and the next record save finds no diff, so the edit is silently lost.
Probe evidence: resolve POST landed (server v10 resolved), pull carried
tkVer=9 open, local read went resolved (+600ms) -> open (+2.6s), version
regressed 10 -> 9.

Fix (in window.v2StartRecPull only):
 1. Skip a pulled record that is not newer than the snapshot entry for that
    key. A returned record with version <= snapshot version can only come
    from a stale pull response (a fresh pull only returns recVer > since,
    and since >= snapshot version once the version is monotonic); applying
    it can only revert a newer local edit. The guard also keeps the
    snapshot from regressing, so the next save keeps a correct baseVersion.
 2. Never regress store.version: only advance it (both assignments in the
    pull). A stale response's older global version made the next pull
    re-fetch records the client already knew.

Fail-loud: every replacement must match exactly once. Idempotent: the
v2.25-U19-PULL marker must not already be present.
"""
import sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
assert 'v2.25-U19-PULL' not in s, 'marker already present — patch already applied?'

old = """      if (typeof d.version === 'number') store.version = d.version;
      if (!recs.length) return;
      store._recSnap = store._recSnap || {};
      recs.forEach(function (it) {
        var data = it.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
        v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);
        var key = it.collection + ':' + it.id;
        if (it.deleted) delete store._recSnap[key];
        else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };
      });
      if (typeof d.version === 'number') store.version = d.version;"""
new = """      /* v2.25-U19-PULL: never regress the version — a stale pull response
         (sent before a save's POST response was processed) carries an older
         global version; assigning it makes the next pull re-fetch records
         the client already knows, and the re-apply below reverts newer
         local edits (U19: the ticket read back open with an empty solution
         after resolve). The version only moves forward. */
      if (typeof d.version === 'number' && d.version > store.version) store.version = d.version;
      if (!recs.length) return;
      store._recSnap = store._recSnap || {};
      recs.forEach(function (it) {
        var key = it.collection + ':' + it.id;
        /* v2.25-U19-PULL: skip a pulled record that is not newer than the
           snapshot — the pull was sent with a stale `since` (a save's POST
           response had not been processed yet), so the server returned the
           pre-save copy. Applying it overwrites a newer local edit with
           the older server copy (U19) and regresses the snapshot, so the
           next save would send a stale baseVersion and conflict. Equal
           version means the same server copy the snapshot already holds. */
        var known = store._recSnap[key];
        if (known && it.version <= known.v) return;
        var data = it.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
        v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);
        if (it.deleted) delete store._recSnap[key];
        else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };
      });
      if (typeof d.version === 'number' && d.version > store.version) store.version = d.version;"""
assert s.count(old) == 1, 'pull anchor count != 1: %d' % s.count(old)
s = s.replace(old, new)
open(P, 'w', encoding='utf-8').write(s)
print('v2.25-U19-PULL applied OK')
