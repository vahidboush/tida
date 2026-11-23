#!/usr/bin/env python3
"""v2.4.3b — check-v2.js fixes for the encrypted cache (L4).

  V5: the old check parsed the raw IndexedDB value as a plaintext JSON
  array (idbUsers === 100). Since v2.4.3 the IDB holds encrypted envelopes,
  so JSON.parse gives an object and .length is undefined -> the check fails
  even though the data is there. New expectation: the IDB value is an
  envelope ({"v":1,...) and the LS key is freed; the user COUNT is verified
  by the following check (V5 reload: 100 users survive via IndexedDB),
  which passed.
  Watchdog: 180s -> 360s. The pure-JS AES costs ~500ms per 360KB
  persist/decrypt on this 2-core VM, so the 66-check v2 driver (many saves
  + logins) no longer fits in 180s. run-v2.sh run_driver timeout is raised
  400s -> 600s to match.
"""
import sys

def patch(fname, old, new):
    with open(fname, encoding='utf-8') as f:
        src = f.read()
    n = src.count(old)
    if n != 1:
        print(f'FAIL {fname}: anchor {n}x: {old[:70]!r}')
        return False
    with open(fname, 'w', encoding='utf-8') as f:
        f.write(src.replace(old, new))
    print(f'OK: {fname}: {old[:60]!r} (1x)')
    return True

ok = True
ok &= patch('check-v2.js',
"""        g.onsuccess = function(){ var n = 0; try { n = JSON.parse(g.result || '[]').length; } catch (e) {}
          resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbUsers: n, idbOn: !!window.__v2IdbOn})); };
        g.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbUsers: -1, idbOn: !!window.__v2IdbOn})); };
      };
      rq.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbUsers: -2, idbOn: !!window.__v2IdbOn})); };""",
"""        // v2.4.3b: the IDB value is an encrypted envelope now (L4) — a
        // plaintext JSON.parse would give an object with no .length. The
        // user count is verified by the following reload check.
        g.onsuccess = function(){ var raw = g.result || ''; var isEnv = raw.indexOf('{"v":1') === 0;
          resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: isEnv, idbOn: !!window.__v2IdbOn})); };
        g.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: false, idbOn: !!window.__v2IdbOn})); };
      };
      rq.onerror = function(){ resolve(JSON.stringify({lsUsersGone: lsUsers === null, idbIsEnv: false, idbOn: !!window.__v2IdbOn})); };""")
ok &= patch('check-v2.js',
"""  check('V5 IndexedDB holds users and localStorage key is freed', idb.idbUsers === 100 && idb.lsUsersGone, JSON.stringify(idb));""",
"""  check('V5 IndexedDB holds users (encrypted envelope) and localStorage key is freed', idb.idbIsEnv === true && idb.lsUsersGone, JSON.stringify(idb));""")
ok &= patch('check-v2.js',
"""  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 180000);""",
"""  // v2.4.3b: 180s -> 360s (pure-JS AES ~500ms per 360KB persist/decrypt
  // on this VM; the 66-check driver with many saves + logins needs it).
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 360000);""")
ok &= patch('../run-v2.sh',
"""    timeout 400 "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$DRIVER/run-$name.log" 2>&1""",
"""    timeout 600 "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$DRIVER/run-$name.log" 2>&1""")

if not ok:
    print('patch_v2_driver_v243b.py: FAILED')
    sys.exit(1)
print('patch_v2_driver_v243b.py: all replacements applied.')
