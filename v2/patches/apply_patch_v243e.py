#!/usr/bin/env python3
"""v2.4.3e — admin.lock(): flush pending IndexedDB writes before dropping
the cache key.

Root cause (found 12 Nov 2026; MZ17c failed in both v243c and v243d full
runs, passed standalone):
  v2IdbSaveSoon debounces the IDB flush by 800ms. An edit made shortly
  before a re-login can still be pending when the next login's
  v2ApplyIdbData restores the (stale) IDB copy — the edit is then lost
  (MZ17c: orgTitle saved as sup, empty in the drawer for the op after
  re-login; the probe proved the value IS in the IDB 900ms after the save
  on an idle machine, but under full-suite CPU load the 800ms debounce
  had not fired before the login's restore).
  The lock is the session-end point (like beforeunload, which already
  flushes): flushing here, while the key is still set so the write is
  encrypted, closes the window. Best-effort and async — the login dialog
  + PBKDF2 + verify take seconds, the flush ~100ms. v2IdbFlush's own
  guard (never overwrite a locked/foreign encrypted cache) still applies.

Anchored, idempotent, fail-loud. Run once; re-running is a no-op.
"""
import io, sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

OLD = """  lock() {
    /*CACHE-ENC-v2.4.3: drop the cache key — the cache locks again. */
    try { kbCache.dropKey(); } catch (e) {}"""

NEW = """  lock() {
    /*CACHE-ENC-v2.4.3e: flush pending IndexedDB writes BEFORE dropping the
      key. v2IdbSaveSoon debounces the IDB flush by 800ms, so an edit made
      shortly before a re-login could still be pending when the next login's
      v2ApplyIdbData restores the (stale) IDB copy — the edit is then lost
      (MZ17c: orgTitle saved as sup, empty for the op after re-login).
      The lock is the session-end point (like beforeunload, which already
      flushes); flushing here, while the key is still set so the write is
      encrypted, closes that window. Best-effort and async — the login
      dialog + PBKDF2 + verify take seconds, the flush ~100ms. */
    try { if (window.v2IdbFlush) v2IdbFlush(); } catch (e) {}
    /*CACHE-ENC-v2.4.3: drop the cache key — the cache locks again. */
    try { kbCache.dropKey(); } catch (e) {}"""

MARKER = 'CACHE-ENC-v2.4.3e'

def main():
    s = io.open(P, encoding='utf-8').read()
    if MARKER in s:
        print('v243e: already applied (marker present) — no-op')
        return 0
    n = s.count(OLD)
    if n != 1:
        print(f'v243e: FAIL — anchor found {n} times (expected 1)')
        return 1
    s = s.replace(OLD, NEW, 1)
    io.open(P, 'w', encoding='utf-8').write(s)
    print('v243e: applied (IDB flush on lock)')
    return 0

if __name__ == '__main__':
    sys.exit(main())
