#!/usr/bin/env python3
"""Patch v2.4.4 — U7 root-cause fix: prime the plaintext mirror in
tryAdminUnlock, right after the key is derived and the admin blob opens.

Root cause (12 Nov 2026, full-suite run + diag-u7.js probe): the
operator login succeeded but its loginLog entry vanished from memory
(U7 found:false, logLen stayed 1). The probe's timeline proved it:

  sup login:  saveColl writes KEY_LG as v1 (n=1)
  sup settle: _persistLocal rewrites KEY_LG as v2 (n=1)
  BAD login:  tryAdminUnlock fails -> dropKey() clears the mirror
  op login:   logLoginEvent pushes the entry (memory len 2) ...
  ... but NO v1 (n=2) write ever reaches localStorage, and 108ms
  later reloadLocal() re-reads LS (still n=1) and wipes the entry
  from memory. The op's _persistLocal then writes v2 (n=1): the loss
  is durable.

Why the write never landed: kbCache.put() starts with
`if (!this.canWrite(lsKey)) return false` (silent). canWrite probes
openability with `this.read(cur) !== null`. For a v2 envelope read()
is a MIRROR lookup — and at logLoginEvent time the mirror is still
empty: dropKey() cleared it on the failed login / lock, and
decryptAllToMirror() only runs later, inside unlockCache() (after
unlock() already called logLoginEvent). So canWrite returns false
and the sync write is silently dropped.

In v2.4.3 this worked: read() decrypted v1 envelopes synchronously
with pure JS, so the probe succeeded the moment the key was derived.
The v2.4.4 GCM mirror made the probe mirror-dependent, but nothing
primes the mirror before the first sync write of a login.

Fix: prime the mirror in tryAdminUnlock, after deriveAndSet() and
after the admin blob opens (proving this key is the cache key), and
before returning true. Every sync read / canWrite probe after that
— including logLoginEvent's saveColl — then behaves as in v2.4.3.
unlockCache()'s own decryptAllToMirror() call stays (idempotent
re-prime, harmless). Cost: one GCM pass over the LS/IDB envelopes
(~tens of ms) on the login path, which already pays PBKDF2-100k.

Usage: python3 apply_patch_v244_u7.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
fails = []


def rep(old, new, expected=1, tag='', marker=None):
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


rep("""      if (o.supUsername) admin.supUsername = o.supUsername;
      if (o.lockoutUntil) admin.lockoutUntil = o.lockoutUntil;
      return true;""",
    """      if (o.supUsername) admin.supUsername = o.supUsername;
      if (o.lockoutUntil) admin.lockoutUntil = o.lockoutUntil;
      /* U7-v2.4.4: prime the plaintext mirror NOW, while the key is
         derived and the blob has proven it opens. unlock() runs next
         and logLoginEvent() does a SYNC saveColl (kbCache.put), whose
         canWrite() probe reads v2 envelopes through the mirror — with
         an empty mirror (cleared by dropKey on the previous failed
         login / lock) the probe returns false and the write is silently
         dropped; reloadLocal() in unlockCache() then re-reads the stale
         LS value and wipes the new entry from memory (U7). In v2.4.3
         the probe worked because v1 decryption is synchronous pure JS.
         unlockCache() re-primes below; this call is idempotent. */
      try { await this.decryptAllToMirror(); } catch (e) {}
      return true;""",
    tag='tryAdminUnlock primes mirror after blob opens',
    marker='U7-v2.4.4: prime the plaintext mirror NOW')

if fails:
    print(f'\nFAILED ({len(fails)}): {fails}')
    sys.exit(1)
print('\nAll U7 anchors applied.')
