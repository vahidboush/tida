#!/usr/bin/env python3
"""Patch v2.4.4 — V8 root-cause fix: normalize posts/roles on load.

Root cause (12 Nov 2026, full-suite run): the v2 driver failed V8
("AD connection form offers only LDAPS/StartTLS", vals:[]) because
renderSettingsManagers() threw an uncaught TypeError BEFORE rendering
the AD form:
  "Cannot read properties of undefined (reading 'length')"
  at renderPostsMgr — p.accessKeys.length (line ~7009).

The offending record was the v244 driver's own migration marker
{ id: 'post-v244-mig', title, body, ts } — pushed raw into `posts`
by V244-36 with NO `name` and NO `accessKeys`, then synced to the
server (later store.save) and pulled back by the next client.
`normalizePost` (which defaults a missing accessKeys to
['a01','a04','a10']) existed but was NEVER called anywhere: every
other collection is normalized on load (tickets/servers/netEquip/
projects/tasks/... all `.map(normalizeX)` in reloadLocal, the sync
apply and the state load) — posts and roles were the odd ones out,
assigned raw in all six places. The import path passed `null` as
the normalizer for posts/roles too.

This patch wires normalizePost/normalizeRole into all six load
points (template) + the V2_COLLS setters (the IDB-restore path,
in both the template's inlined copy and v2-client.js, which must
stay in sync). It does NOT change the renderer: a malformed record
can no longer reach it from any load path. A direct in-memory push
of a raw object (what V244-36 did) still bypasses normalization —
that test is fixed separately (well-formed marker + cleanup).

Usage: python3 apply_patch_v244_v8.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
V2JS = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/v2-client.js')
fails = []


def rep_file(path, old, new, expected=1, tag='', marker=None):
    text = path.read_text(encoding='utf-8')
    if marker and marker in text:
        print(f'SKIP (already applied): {tag or old[:60]!r}')
        return
    if new in text and old not in text:
        print(f'SKIP (already applied): {tag or old[:60]!r}')
        return
    count = text.count(old)
    if count != expected:
        print(f'FAIL: expected {expected}x {tag or old[:70]!r}, found {count}x in {path.name}')
        fails.append(tag or old[:60])
        return
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {tag or old[:60]!r} ({count}x) in {path.name}')


def rep(old, new, expected=1, tag='', marker=None):
    rep_file(TPL, old, new, expected, tag, marker)


# 1) V2_COLLS setters — the IDB-restore path (v2ApplyIdbData calls
#    V2_COLLS[coll].set(arr)). normalizePost/normalizeRole are global
#    function declarations in the main script, so they are defined by
#    the time any setter runs (after full page load).
rep("  posts:          { get: function () { return posts; },          set: function (v) { posts = v; } },",
    "  posts:          { get: function () { return posts; },          set: function (v) { posts = (v || []).map(normalizePost); } }, /* V8-v2.4.4: normalize posts on set (IDB restore) */",
    tag='V2_COLLS posts setter normalizes',
    marker='V8-v2.4.4: normalize posts on set (IDB restore)')
rep("  roles:          { get: function () { return roles; },          set: function (v) { roles = v; } },",
    "  roles:          { get: function () { return roles; },          set: function (v) { roles = (v || []).map(normalizeRole); } }, /* V8-v2.4.4: normalize roles on set (IDB restore) */",
    tag='V2_COLLS roles setter normalizes',
    marker='V8-v2.4.4: normalize roles on set (IDB restore)')
rep_file(V2JS,
    "  posts:          { get: function () { return posts; },          set: function (v) { posts = v; } },",
    "  posts:          { get: function () { return posts; },          set: function (v) { posts = (v || []).map(normalizePost); } }, /* V8-v2.4.4: normalize posts on set (IDB restore) */",
    tag='v2-client.js V2_COLLS posts setter normalizes',
    marker='V8-v2.4.4: normalize posts on set (IDB restore)')
rep_file(V2JS,
    "  roles:          { get: function () { return roles; },          set: function (v) { roles = v; } },",
    "  roles:          { get: function () { return roles; },          set: function (v) { roles = (v || []).map(normalizeRole); } }, /* V8-v2.4.4: normalize roles on set (IDB restore) */",
    tag='v2-client.js V2_COLLS roles setter normalizes',
    marker='V8-v2.4.4: normalize roles on set (IDB restore)')

# 2) Sync apply — server state -> globals (the cross-client vector:
#    a malformed post synced by another client used to crash settings).
rep("      if (st.posts.length) posts = st.posts;",
    "      if (st.posts.length) posts = st.posts.map(normalizePost); /* V8-v2.4.4: normalize posts from server */",
    tag='sync-apply posts normalizes',
    marker='V8-v2.4.4: normalize posts from server')
rep("      if (st.roles.length) roles = st.roles;",
    "      if (st.roles.length) roles = st.roles.map(normalizeRole); /* V8-v2.4.4: normalize roles from server */",
    tag='sync-apply roles normalizes',
    marker='V8-v2.4.4: normalize roles from server')

# 3) State load (initial server-state application).
rep("  posts = st.posts || [];",
    "  posts = (st.posts || []).map(normalizePost); /* V8-v2.4.4: state-load posts */",
    tag='state-load posts normalizes',
    marker='V8-v2.4.4: state-load posts')
rep("  roles = st.roles || [];",
    "  roles = (st.roles || []).map(normalizeRole); /* V8-v2.4.4: state-load roles */",
    tag='state-load roles normalizes',
    marker='V8-v2.4.4: state-load roles')

# 4) Boot declarations (loadColl from localStorage).
rep("let posts = loadColl(KEY_PST, POST_SEED);",
    "let posts = loadColl(KEY_PST, POST_SEED).map(normalizePost); /* V8-v2.4.4: normalizePost is a hoisted function declaration, defined before this runs */",
    tag='boot posts normalizes',
    marker='V8-v2.4.4: normalizePost is a hoisted function declaration')
rep("let roles = loadColl(KEY_ROL, ROLE_SEED);",
    "let roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); /* V8-v2.4.4: boot roles */",
    tag='boot roles normalizes',
    marker='V8-v2.4.4: boot roles')

# 5) reloadLocal (re-read after unlock).
rep("    try { posts = loadColl(KEY_PST, POST_SEED); } catch (e) {}",
    "    try { posts = loadColl(KEY_PST, POST_SEED).map(normalizePost); } catch (e) {} /* V8-v2.4.4: reloadLocal posts */",
    tag='reloadLocal posts normalizes',
    marker='V8-v2.4.4: reloadLocal posts')
rep("    try { roles = loadColl(KEY_ROL, ROLE_SEED); } catch (e) {}",
    "    try { roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); } catch (e) {} /* V8-v2.4.4: reloadLocal roles */",
    tag='reloadLocal roles normalizes',
    marker='V8-v2.4.4: reloadLocal roles')

# 6) Import — posts/roles passed null as the normalizer; every other
#    normalized collection passes its normalizer here.
rep('    _imp.posts = _impColl(Array.isArray(d) ? [] : (d.posts || []), posts, x => x.id, null, "پست");',
    '    _imp.posts = _impColl(Array.isArray(d) ? [] : (d.posts || []), posts, x => x.id, normalizePost, "پست"); /* V8-v2.4.4: import posts */',
    tag='import posts normalizes',
    marker='V8-v2.4.4: import posts')
rep('    _imp.roles = _impColl(Array.isArray(d) ? [] : (d.roles || []), roles, x => x.id, null, "نقش");',
    '    _imp.roles = _impColl(Array.isArray(d) ? [] : (d.roles || []), roles, x => x.id, normalizeRole, "نقش"); /* V8-v2.4.4: import roles */',
    tag='import roles normalizes',
    marker='V8-v2.4.4: import roles')

if fails:
    print(f'\nFAILED ({len(fails)}): {fails}')
    sys.exit(1)
print('\nAll V8 anchors applied.')
