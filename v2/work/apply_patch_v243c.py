#!/usr/bin/env python3
"""v2.4.3c — fix MZ11b root cause: logLoginEvent() must not store.save().

Root cause (proven by driver/probe-mz11b.js, 12 Nov 2026):
  unlock() runs BEFORE unlockCache() in every login path (dialog sup/op,
  SSO, first-run setup). unlock() calls logLoginEvent(), which called
  store.save(). store.save() queues a _saveOnce microtask; that microtask
  runs _persistLocal() BEFORE unlockCache()'s reloadLocal() reads the
  encrypted cache. At boot the in-memory collections are still the SEEDS
  (the encrypted cache cannot be read until the key is derived and
  reloadLocal() runs), so _persistLocal() overwrote the encrypted LS
  envelopes with the seed collections — destroying every record created
  before the reload (MZ11b: a task created before a reload was lost; the
  LS tasks envelope shrank 8568 -> 8024 bytes and the task was gone after
  re-login, even though the cache key was identical across logins).
  The per-key guard (canWrite) could not stop it: the write used the SAME
  key and the envelope opened fine — it was just STALE (seed) data.

Fix: logLoginEvent() persists ONLY the login log itself (saveColl, direct
single-collection write, encrypted with the key derived in verifyPassword).
The whole-state persist happens in unlockCache()'s background
_persistLocal(), AFTER reloadLocal() — so nothing is lost.

Anchored, idempotent, fail-loud. Run once; re-running is a no-op.
"""
import io, sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

OLD = """    loginLog = loginLog.slice(0, 300);
    saveColl(KEY_LG, loginLog);
    store.save();
  } catch (e) {}
}"""

NEW = """    loginLog = loginLog.slice(0, 300);
    saveColl(KEY_LG, loginLog);
    /*CACHE-ENC-v2.4.3c: NO store.save() here. unlock() runs BEFORE
      unlockCache() in every login path, and the in-memory collections are
      still the boot seeds at this point (the encrypted cache cannot be
      read until the key is derived and reloadLocal() runs inside
      unlockCache). store.save() queues a _saveOnce microtask that runs
      _persistLocal() BEFORE reloadLocal() and overwrites the encrypted
      cache with the seeds — destroying every record created before the
      reload (MZ11b: a task created before a reload was lost this way).
      The login log itself is persisted above via saveColl(); the
      whole-state persist happens in unlockCache's background
      _persistLocal(), after reloadLocal(). */
  } catch (e) {}
}"""

MARKER = 'CACHE-ENC-v2.4.3c: NO store.save() here'

def main():
    s = io.open(P, encoding='utf-8').read()
    if MARKER in s:
        print('v243c: already applied (marker present) — no-op')
        return 0
    n = s.count(OLD)
    if n != 1:
        print(f'v243c: FAIL — anchor found {n} times (expected 1)')
        return 1
    s = s.replace(OLD, NEW, 1)
    io.open(P, 'w', encoding='utf-8').write(s)
    print('v243c: applied (logLoginEvent store.save removed)')
    return 0

if __name__ == '__main__':
    sys.exit(main())
