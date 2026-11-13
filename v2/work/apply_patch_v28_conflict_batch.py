#!/usr/bin/env python3
# v2.8-CONFLICT-BATCH: batch the conflict stash so one save's N conflicts
# cost one read-modify-write instead of N (each re-read, re-decrypted and
# re-encrypted the whole ~700KB v1 stash blob -> ~250s main-thread stall).
# Anchor-based, idempotent, fail-loud. Run from work/.
import pathlib, sys
P = pathlib.Path('template-v2.html')
s = P.read_text(encoding='utf-8')
if 'function v2StashConflicts(items)' in s:
    print('v28 conflict-batch patch already applied; nothing to do')
    sys.exit(0)
def rep(old, new, n=1):
    global s
    c = s.count(old)
    assert c == n, f'anchor count {c} != {n} for: {old[:80]!r}'
    s = s.replace(old, new, 1)

# 1) batch stash function, right after v2StashConflict.
rep("""function v2StashConflict(coll, id, data) {
  var all = {};
  try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}
  all[coll + ':' + id] = { collection: coll, id: id, data: data, ts: new Date().toISOString() };
  v2LsPut('kb-conflicts-v2', JSON.stringify(all));
}""",
"""function v2StashConflict(coll, id, data) {
  var all = {};
  try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}
  all[coll + ':' + id] = { collection: coll, id: id, data: data, ts: new Date().toISOString() };
  v2LsPut('kb-conflicts-v2', JSON.stringify(all));
}
/* v2.8-CONFLICT-BATCH: batch stash for one save's conflict list.
   v2StashConflict does a full read-decrypt-parse + stringify-encrypt-write
   of the whole stash blob per call (the blob is a sync v1 envelope, so a
   ~700KB stash costs ~1-2s per call). When the server returns N conflicts
   for one save, calling it N times is O(N x blob) and froze the renderer
   for ~4 minutes in the driver (repro10-18: a ~250s main-thread stall
   after the supervisor re-login, ~500 v2StashConflict calls on a blob
   growing to ~700KB). This batch version reads once, adds all, writes
   once - O(blob) total. Single stashes still use v2StashConflict. */
function v2StashConflicts(items) {
  if (!items || !items.length) return;
  var all = {};
  try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}
  items.forEach(function (it) {
    all[it.collection + ':' + it.id] = { collection: it.collection, id: it.id, data: it.data, ts: new Date().toISOString() };
  });
  v2LsPut('kb-conflicts-v2', JSON.stringify(all));
}""")

# 2) v2RecordSave: collect stash items, write once after the loop.
rep("""    (d.conflicts || []).forEach(function (c) {
      /* serverData arrives as an embedded JSON object, not a string; the
         server does not send localData — stash the local record from our own
         globals BEFORE the server value overwrites it. */
      var srv = c.serverData;
      if (typeof srv === 'string') { try { srv = JSON.parse(srv); } catch (e) { srv = null; } }
      var loc = null;
      v2CollArr(c.collection).forEach(function (o) { if (v2RecIdOf(o) === c.id) loc = o; });
      if (loc) v2StashConflict(c.collection, c.id, loc);
      if (srv) v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted, c.id);
    });""",
"""    /* v2.8-CONFLICT-BATCH: collect the local copies first, stash them in
       one read-modify-write (see v2StashConflicts) - one call per conflict
       re-read and re-encrypted the whole stash blob and froze the UI. */
    var stashItems = [];
    (d.conflicts || []).forEach(function (c) {
      /* serverData arrives as an embedded JSON object, not a string; the
         server does not send localData — stash the local record from our own
         globals BEFORE the server value overwrites it. */
      var srv = c.serverData;
      if (typeof srv === 'string') { try { srv = JSON.parse(srv); } catch (e) { srv = null; } }
      var loc = null;
      v2CollArr(c.collection).forEach(function (o) { if (v2RecIdOf(o) === c.id) loc = o; });
      if (loc) stashItems.push({ collection: c.collection, id: c.id, data: loc });
      if (srv) v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted, c.id);
    });
    if (stashItems.length) v2StashConflicts(stashItems);""")

# 3) update the v2LsPut comment: the loop call is now the batch version.
rep("""/* CACHE-ENC-v2.4.4: v2LsPut stays SYNC (v1) on purpose — v2StashConflict
   is called in a loop (read-modify-write in one tick); an async write
   would lose stash entries. The conflict stash is small and rare. */""",
"""/* CACHE-ENC-v2.4.4: v2LsPut stays SYNC (v1) on purpose — v2StashConflict(s)
   does a read-modify-write in one tick; an async write would lose stash
   entries. v2.8: one save's conflicts are batched (v2StashConflicts) — one
   call per conflict re-read and re-encrypted the whole blob and froze the
   renderer for ~4 minutes once the stash grew past ~500KB. */""")

P.write_text(s, encoding='utf-8')
print('v28 conflict-batch patch ok')
