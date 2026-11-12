#!/usr/bin/env python3
"""Patch v2.4.4 (item 1) part 2 — finish the v1 -> v2 migration.

The v244 driver run (12 Nov 2026) showed 4 LS envelopes staying v1
after login: kb-admin-v3, kb-cleared-v3, kb-synced-lens-v3, kb-units-v3
— all written by sync kbCachePut sites OUTSIDE _persistLocal. This
patch converts those sites to fire-and-forget kbCachePutAsync, and
makes admin.saveLocal() re-save async (the sync v1 write stays as the
immediate durable record for the lockout paths).

Deliberately NOT converted: v2LsPut (conflict stash) — v2StashConflict
is called in a loop (read-modify-write in one tick); an async write
would lose stash entries. It stays sync v1 (small, rare).

Usage: python3 apply_patch_v244_gcm2.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
fails = []


def rep(old, new, expected=1, tag='', marker=None):
    global fails
    text = TPL.read_text(encoding='utf-8')
    if marker and marker in text:
        print(f'SKIP (already applied): {tag or old[:60]!r}')
        return
    if new in text and old not in text:
        print(f'SKIP (already applied): {tag or old[:60]!r}')
        return
    count = text.count(old)
    if count != expected:
        print(f'FAIL: expected {expected}x {tag or old[:70]!r}, found {count}x')
        fails.append(tag or old[:60])
        return
    TPL.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {tag or old[:60]!r} ({count}x)')


rep("""    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));
  },""",
    """    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));
    /* CACHE-ENC-v2.4.4: the sync write above is v1 (GCM is async);
       re-save async so the steady state is a v2 envelope. The v1 write
       stays as the immediate durable record (the lockout paths need it
       now, before any await). */
    try { this.saveLocalAsync(); } catch (e) {}
  },""",
    tag='admin.saveLocal: async re-save',
    marker='re-save async so the steady state is a v2 envelope')

# saveColl stays SYNC (v1) on purpose — unlock() logs the login via
# saveColl(KEY_LG) and unlockCache's reloadLocal() re-reads KEY_LG from
# LS right after; an async write races the read and the login event is
# lost (U7 regression in the first v2.4.4 full run). The background
# _persistLocal() re-writes KEY_LG as v2, so the steady state is v2.

rep("    try { kbCachePut(KEY_U, JSON.stringify(units)); } catch (e) {}",
    "    try { kbCachePutAsync(KEY_U, JSON.stringify(units)); } catch (e) {} /* CACHE-ENC-v2.4.4: async (v2) write */",
    tag='KEY_U mirror async (4-space site)')
rep("  try { kbCachePut(KEY_U, JSON.stringify(units)); } catch (e) {}",
    "  try { kbCachePutAsync(KEY_U, JSON.stringify(units)); } catch (e) {} /* CACHE-ENC-v2.4.4: async (v2) write */",
    tag='KEY_U mirror async (2-space site)')

rep("  try { kbCachePut(KEY_CLR, JSON.stringify(clearedAt)); kbCachePut(KEY_SYNCLEN, JSON.stringify(_syncedLens)); } catch (e) {}",
    "  try { kbCachePutAsync(KEY_CLR, JSON.stringify(clearedAt)); kbCachePutAsync(KEY_SYNCLEN, JSON.stringify(_syncedLens)); } catch (e) {} /* CACHE-ENC-v2.4.4: async (v2) writes */",
    tag='KEY_CLR/KEY_SYNCLEN async')

rep("    if (s.length < 4 * 1024 * 1024) kbCachePut(KEY_P409, s);",
    "    if (s.length < 4 * 1024 * 1024) kbCachePutAsync(KEY_P409, s); /* CACHE-ENC-v2.4.4: async (v2) write; the in-memory _pending409 is the same-tick source of truth */",
    tag='KEY_P409 async')

rep("function saveMyUnit() { kbCachePut(myUnitKey(), myUnit); }",
    "function saveMyUnit() { try { kbCachePutAsync(myUnitKey(), myUnit); } catch (e) {} } /* CACHE-ENC-v2.4.4: async (v2) write */",
    tag='saveMyUnit async')

rep("function saveBookTicks() { try { kbCachePut(KEY_BT, JSON.stringify(bookTicks)); } catch (e) {} }",
    "function saveBookTicks() { try { kbCachePutAsync(KEY_BT, JSON.stringify(bookTicks)); } catch (e) {} } /* CACHE-ENC-v2.4.4: async (v2) write */",
    tag='saveBookTicks async')

rep("function v2LsPut(k, s) { try { if (typeof kbCachePut === 'function') { kbCachePut(k, s); return; } localStorage.setItem(k, s); } catch (e) {} }",
    "/* CACHE-ENC-v2.4.4: v2LsPut stays SYNC (v1) on purpose — v2StashConflict\n   is called in a loop (read-modify-write in one tick); an async write\n   would lose stash entries. The conflict stash is small and rare. */\nfunction v2LsPut(k, s) { try { if (typeof kbCachePut === 'function') { kbCachePut(k, s); return; } localStorage.setItem(k, s); } catch (e) {} }",
    tag='v2LsPut stays sync (comment)',
    marker='v2LsPut stays SYNC (v1) on purpose')

if fails:
    print(f'{len(fails)} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v244_gcm2.py: all replacements applied.')
