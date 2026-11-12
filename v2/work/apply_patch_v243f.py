#!/usr/bin/env python3
"""v2.4.3f — invalidate the cached IDB read snapshot after every IDB write.

Root cause (found 12 Nov 2026; MZ17c failed in v243c/v243d/v243e runs):
  v2IdbReadAll() caches its promise (v2IdbDataPromise) for the lifetime of
  the page, so v2ApplyIdbData() — called on EVERY login inside unlockCache
  — restores the BOOT-time IDB snapshot, not the current IDB. Any edit to
  a big collection (users/tickets/servers/...) followed by a re-login
  WITHOUT a page reload is therefore clobbered by the stale snapshot, and
  unlockCache's background _persistLocal then writes the stale data back,
  cementing the loss (MZ17c: orgTitle saved as sup, empty for the op
  after re-login; the suite reloads at MZ11b, so the snapshot predates
  the MZ17b edit, while a no-reload probe passed because its snapshot
  was empty and never overwrote the in-memory edit).
  Fix: after every successful IDB write (the immediate v2IdbFlush and
  the debounced v2IdbSaveSoon flush), set v2IdbDataPromise = null so the
  next read is fresh. The lock-time flush (v243e) plus this make the
  login restore see the latest IDB state.
  Applied to BOTH template-v2.html and v2-client.js (the IDB code is
  duplicated; both end up in the built HTML).

Anchored, idempotent, fail-loud. Run once; re-running is a no-op.
"""
import io, sys

FILES = [
    '/home/hatch/workspace/kb-app/v2/work/template-v2.html',
    '/home/hatch/workspace/kb-app/v2/work/v2-client.js',
]

OLD_FLUSH = """      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
        resolve(true);
      };"""

NEW_FLUSH = """      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
        /*IDB-CACHE-v2.4.3f: the read snapshot (v2IdbDataPromise) is cached
          for the page lifetime — after this write it is stale, and the next
          login's v2ApplyIdbData would restore the stale copy over fresh
          in-memory edits (MZ17c). Invalidate it so the next read is fresh. */
        v2IdbDataPromise = null;
        resolve(true);
      };"""

OLD_SOON = """      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
      };"""

NEW_SOON = """      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
        /*IDB-CACHE-v2.4.3f: invalidate the cached read snapshot (see above). */
        v2IdbDataPromise = null;
      };"""

MARKER = 'IDB-CACHE-v2.4.3f'

def main():
    for p in FILES:
        s = io.open(p, encoding='utf-8').read()
        if MARKER in s:
            print(f'v243f: {p} already applied — no-op')
            continue
        n1 = s.count(OLD_FLUSH)
        n2 = s.count(OLD_SOON)
        if n1 != 1 or n2 != 1:
            print(f'v243f: FAIL {p} — flush anchor {n1}, soon anchor {n2} (expected 1, 1)')
            return 1
        s = s.replace(OLD_FLUSH, NEW_FLUSH, 1)
        s = s.replace(OLD_SOON, NEW_SOON, 1)
        io.open(p, 'w', encoding='utf-8').write(s)
        print(f'v243f: applied to {p}')
    return 0

if __name__ == '__main__':
    sys.exit(main())
