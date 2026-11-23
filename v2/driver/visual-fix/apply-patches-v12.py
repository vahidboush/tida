#!/usr/bin/env python3
"""V12 race fix (Go notes §7.1): v2RecordSave stamped the snapshot with the
hash of the LIVE object after the POST returned — an edit made while the POST
was in flight got stamped as "already on the server", so the next diff
thought it was sent and dropped it (lost update). Fix: hash the data actually
sent in diff.items (captured in the same synchronous tick as the POST body),
and stamp the snapshot from that. Applies to the template AND to the
standalone v2-client.js module (same code, kept in sync). Aborts without
writing if any anchor is not unique."""
import sys

FILES = [
    '/home/hatch/workspace/kb-app/v2/work/template-v2.html',
    '/home/hatch/workspace/kb-app/v2/work/v2-client.js',
]

OLD_FN = "function v2SnapApplyServerVersions(st, newVer, applied, conflicts) {"
NEW_FN = """function v2SnapApplyServerVersions(st, newVer, applied, conflicts, sent) {
  /* V12: `sent` (optional) maps record key -> {h} of the data actually POSTed.
     When present, stamp from it — the live object may have been edited while
     the POST was in flight, and stamping from the live object would mark the
     mid-flight edit as already synced (lost update). */"""

OLD_STAMP = "if (loc) snap[key] = { v: newVer, h: v2Hash(JSON.stringify(loc)) };"
NEW_STAMP = "if (loc) snap[key] = { v: newVer, h: (sent && sent[key]) ? sent[key].h : v2Hash(JSON.stringify(loc)) };"

OLD_DIFF = """  var diff = v2RecDiff(st);
  if (diff.needWhole || !diff.items.length) return false;"""
NEW_DIFF = """  var diff = v2RecDiff(st);
  if (diff.needWhole || !diff.items.length) return false;
  /* V12: capture the hash of the data actually about to be sent, in the same
     synchronous tick as the POST body below — no await in between, so the
     hash matches the bytes on the wire even if the user edits mid-flight. */
  var sent = {};
  diff.items.forEach(function (it) { if (!it.deleted) sent[it.collection + ':' + it.id] = { h: v2Hash(JSON.stringify(it.data)) }; });"""

OLD_APPLY = "if (d.applied) st._recSnap = v2SnapApplyServerVersions(st, st.version, d.applied, d.conflicts);"
NEW_APPLY = "if (d.applied) st._recSnap = v2SnapApplyServerVersions(st, st.version, d.applied, d.conflicts, sent);"

for path in FILES:
    t = open(path, encoding='utf-8').read()
    for name, old, new in [
        ('fn signature', OLD_FN, NEW_FN),
        ('stamp from sent', OLD_STAMP, NEW_STAMP),
        ('capture sent hashes', OLD_DIFF, NEW_DIFF),
        ('pass sent to apply', OLD_APPLY, NEW_APPLY),
    ]:
        n = t.count(old)
        assert n == 1, f'{path} :: {name}: anchor occurs {n}x (want 1)'
        t = t.replace(old, new)
        print(f'OK {path.split("/")[-1]} :: {name} x1')
    open(path, 'w', encoding='utf-8').write(t)
    print(f'WROTE {path}')
