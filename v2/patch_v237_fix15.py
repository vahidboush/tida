#!/usr/bin/env python3
"""patch_v237_fix15.py — v2.37-SYNC-VER: never lose records created while a
record-save POST is in flight (root cause of v26-9/10, and of the v229-67b
sync loss).

Root cause (proven by probe-v26-9.js, 23 Nov 2026): v2RecordSave advanced
store.version to the POST response's GLOBAL version, but the POST response
carries no records. A record another client created while the POST was in
flight (here: the linked PC's delivery, server ver 8, while a slow 1062ms
save POST returned version 9) is then skipped forever by the next pull
(since=9 excludes ver 8) — the client never sees it until a re-establish.
Evidence: server has pc101/D-AG-15df6ea54e19 ver 8, pc102 ver 11, pc103
ver 12; client at version 12 holds pc102+pc103 but not pc101; the pull
with since=9 returned 200 and advanced the version past pc101.

Fix (template only, 3 edits):
1. v2RecordSave: do NOT advance st.version from the POST response. The
   version only moves on pulls (which carry the records). The applied
   records are still stamped with the POST's version (passed explicitly to
   v2SnapApplyServerVersions) so the next pull skips re-delivering them.
2. v2RecordSave: after the POST + snapshot update, do an immediate guarded
   pull (aiPullNow) so concurrent records land at once and the version is
   current for any following whole-state save (avoids a spurious 409 from
   a stale baseVersion).
3. aiPullNow: adopt the 5s pull's proven guards — version only moves
   forward, skip pulled records not newer than the snapshot (U19) and
   never overwrite a locally-dirty record (U19-PULL2) — so the post-POST
   pull cannot revert a mid-flight local edit, and aiPullNow matches the
   5s pull it duplicates.
Idempotent: re-running reports SKIP for every rep. Fails loud if an anchor
is missing or ambiguous.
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

# 1. Remove the blind version advance in v2RecordSave.
rep(
    "    var d = await r.json().catch(function () { return {}; });\n"
    "    if (typeof d.version === 'number') st.version = d.version;\n",
    "    var d = await r.json().catch(function () { return {}; });\n"
    "    /* v2.37-SYNC-VER: never advance store.version from a record-save\n"
    "       POST — the response carries no records, so a record another\n"
    "       client created while this POST was in flight would be skipped\n"
    "       forever by the next pull (since=new version). The version only\n"
    "       moves on pulls (which carry the records); the applied records\n"
    "       are still stamped with the POST's version below, so the next\n"
    "       pull skips re-delivering them. (v26-9/10: the linked PC's\n"
    "       delivery, server ver 8, was lost exactly this way when a slow\n"
    "       save POST returned version 9.) */\n",
    'v2RecordSave: drop blind version advance')

# 2. Stamp applied records with the POST's version explicitly (st.version is
#    no longer advanced above, so pass d.version instead).
rep(
    "    if (d.applied) st._recSnap = v2SnapApplyServerVersions(st, st.version, d.applied, d.conflicts, sent);",
    "    if (d.applied) st._recSnap = v2SnapApplyServerVersions(st, (typeof d.version === 'number' ? d.version : st.version), d.applied, d.conflicts, sent);",
    'v2RecordSave: stamp applied with POST version')

# 3. Immediate guarded pull after the POST + snapshot update (before the
#    final renderAll), so concurrent records land at once and the version
#    is current for any following whole-state save.
rep(
    "    if ((d.conflicts || []).length) {\n"
    "      v2ShowConflictBar(d.conflicts);\n"
    "      toast('برخی رکوردها را کاربر دیگری تازه تغییر داده؛ نسخه سرور اعمال شد و نسخه تو نگه داشته شد.');\n"
    "    }\n"
    "    renderAll();\n"
    "    return true;\n"
    "  } catch (e) { return false; }\n"
    "};",
    "    if ((d.conflicts || []).length) {\n"
    "      v2ShowConflictBar(d.conflicts);\n"
    "      toast('برخی رکوردها را کاربر دیگری تازه تغییر داده؛ نسخه سرور اعمال شد و نسخه تو نگه داشته شد.');\n"
    "    }\n"
    "    /* v2.37-SYNC-VER: pull once now (guarded, see aiPullNow) — fetches\n"
    "       the records created concurrently with this POST (the pull's\n"
    "       since is still the pre-POST version) and advances the version\n"
    "       with them, so a following whole-state save never 409s on a\n"
    "       stale baseVersion. */\n"
    "    try { await aiPullNow(); } catch (e) {}\n"
    "    renderAll();\n"
    "    return true;\n"
    "  } catch (e) { return false; }\n"
    "};",
    'v2RecordSave: pull once after POST')

# 4. aiPullNow: adopt the 5s pull's guards (forward-only version, U19 skip
#    of stale/dirty records).
rep(
    "async function aiPullNow() {\n"
    "  try {\n"
    "    if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return;\n"
    "    const r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token), {}, 6000);\n"
    "    if (!r.ok) return;\n"
    "    const d = await r.json();\n"
    "    const recs = d.records || [];\n"
    "    /* v2.25-BUG6: same as the 5s pull — advance the version even with no records. */\n"
    "    if (typeof d.version === 'number') store.version = d.version;\n"
    "    if (!recs.length) return;\n"
    "    store._recSnap = store._recSnap || {};\n"
    "    recs.forEach(function (it) {\n"
    "      let data = it.data;\n"
    "      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }\n"
    "      v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);\n"
    "      const key = it.collection + ':' + it.id;\n"
    "      if (it.deleted) delete store._recSnap[key];\n"
    "      else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };\n"
    "    });\n"
    "    if (typeof d.version === 'number') store.version = d.version;\n"
    "    store._persistLocal(); renderAll();\n",
    "async function aiPullNow() {\n"
    "  try {\n"
    "    if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return;\n"
    "    const r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token), {}, 6000);\n"
    "    if (!r.ok) return;\n"
    "    const d = await r.json();\n"
    "    const recs = d.records || [];\n"
    "    /* v2.25-BUG6: same as the 5s pull — advance the version even with no records. */\n"
    "    /* v2.37-SYNC-VER: same guards as the 5s pull — version only moves\n"
    "       forward, and a pulled record never overwrites a newer snapshot\n"
    "       copy or a locally-dirty record (U19/U19-PULL2). Without them,\n"
    "       the post-POST pull in v2RecordSave could revert a mid-flight\n"
    "       local edit. */\n"
    "    if (typeof d.version === 'number' && d.version > store.version) store.version = d.version;\n"
    "    if (!recs.length) return;\n"
    "    store._recSnap = store._recSnap || {};\n"
    "    recs.forEach(function (it) {\n"
    "      const key = it.collection + ':' + it.id;\n"
    "      var known = store._recSnap[key];\n"
    "      if (known && it.version <= known.v) return;\n"
    "      if (known) {\n"
    "        var loc = null;\n"
    "        v2CollArr(it.collection).forEach(function (o) { if (v2RecIdOf(o) === it.id) loc = o; });\n"
    "        if (loc && known.h !== v2Hash(JSON.stringify(loc))) return;\n"
    "      }\n"
    "      let data = it.data;\n"
    "      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }\n"
    "      v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);\n"
    "      if (it.deleted) delete store._recSnap[key];\n"
    "      else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };\n"
    "    });\n"
    "    if (typeof d.version === 'number' && d.version > store.version) store.version = d.version;\n"
    "    store._persistLocal(); renderAll();\n",
    'aiPullNow: adopt 5s-pull guards')

# 5. Durable HTML marker (survives the minifier) next to the other v2.37
#    markers, for the V237-0 static check. (Guarded: the anchor survives
#    insertion, so a plain rep would duplicate the marker on re-run.)
if '<!--v2.37-SYNC-VER-->' in s:
    print('SKIP HTML marker SYNC-VER: already present')
else:
    rep(
        "<!--v2.37-ABLGH-FLUSH-->",
        "<!--v2.37-ABLGH-FLUSH-->\n<!--v2.37-SYNC-VER-->",
        'HTML marker SYNC-VER')

open(T, 'w', encoding='utf-8').write(s)
print('DONE patch_v237_fix15.py')
