#!/usr/bin/env python3
"""Dedupe the 5 append-style replacements of apply_patch_v244_gcm.py.

The rep() SKIP check failed for replacements whose NEW text contains
the OLD text as a substring: the second run of the patch re-applied
them, so the inserted block now appears twice in a row. This script
removes the SECOND copy of each of the 5 blocks (fail-loud unless each
appears exactly 2x). Run once, then re-run the patch script (fixed
SKIP logic) — it must SKIP everything.
"""
import pathlib
import sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
tpl = TPL.read_text(encoding='utf-8')
fails = 0

# 1. L4 header paragraph (exact inserted chunk)
CHUNK1 = """   CACHE-ENC-v2.4.4: when WebCrypto subtle is available the envelopes are
   v2 (AES-256-GCM, ~0.9ms per 360KB instead of ~500ms); without subtle
   (plain-HTTP LAN origin) the v1 pure-JS envelope stays the fallback. A
   v2 envelope cannot be opened synchronously, so the login decrypts all
   v2 values once into kbCache.mirror and sync reads hit it; v1 envelopes
   keep the old sync path, and the first v2.4.4 login re-writes every
   collection as v2 (migration). A v2 envelope can only exist where
   subtle exists (localStorage is per-origin), so a no-subtle origin
   never meets a v2 value it cannot open.
"""
# 2. kbCache mirror field block
CHUNK2 = """  /* CACHE-ENC-v2.4.4: plaintext mirror for v2 (GCM) envelopes. GCM is
     async but read() is sync, so after a login the v2 envelopes are
     decrypted once into this Map (exact envelope string -> plaintext)
     and sync reads hit it. Rebuilt on every unlockCache, cleared on
     dropKey; it holds only values this key opened. */
  mirror: new Map(),
"""
# 5. the three async wrappers
CHUNK5 = """async function kbCacheReadAsync(raw) { try { if (typeof kbCache === 'undefined' || !kbCache) return raw; } catch (e) { return raw; } return kbCache.readAsync(raw); }
async function kbCacheWriteAsync(plain) { try { if (typeof kbCache === 'undefined' || !kbCache) return plain; } catch (e) { return plain; } return kbCache.writeAsync(plain); }
async function kbCachePutAsync(lsKey, plain) { try { if (typeof kbCache === 'undefined' || !kbCache) { try { localStorage.setItem(lsKey, plain); } catch (e) {} return true; } } catch (e) {} return kbCache.putAsync(lsKey, plain); }
"""


def dedupe_chunk(text, chunk, name):
    global fails
    n = text.count(chunk)
    if n == 1:
        print(f'SKIP (already single): {name}')
        return text
    if n != 2:
        print(f'FAIL: {name}: expected 2x, found {n}x')
        fails += 1
        return text
    first = text.index(chunk)
    second = text.index(chunk, first + len(chunk))
    text = text[:second] + text[second + len(chunk):]
    print(f'OK: deduped {name} (removed 2nd copy)')
    return text


tpl = dedupe_chunk(tpl, CHUNK1, 'L4 header paragraph')
tpl = dedupe_chunk(tpl, CHUNK2, 'kbCache mirror field')
tpl = dedupe_chunk(tpl, CHUNK5, 'kbCache*Async wrappers')

# 3. writeAsync + putAsync + decryptAllToMirror block: span from the
# async-write comment to the end of decryptAllToMirror (2 occurrences).
S3 = '  /* CACHE-ENC-v2.4.4: async write — a v2 (AES-256-GCM) envelope when'
E3 = '    return this.mirror.size;\n  },'
if tpl.count(S3) == 2 and tpl.count(E3) == 2:
    s1 = tpl.index(S3)
    e1 = tpl.index(E3, s1) + len(E3)
    s2 = tpl.index(S3, e1)
    e2 = tpl.index(E3, s2) + len(E3)
    # the two copies must be adjacent (only whitespace/newlines between)
    between = tpl[e1:s2]
    if between.strip() == '':
        tpl = tpl[:s2] + tpl[e2:]
        print('OK: deduped writeAsync/putAsync/decryptAllToMirror block (removed 2nd copy)')
    else:
        print('FAIL: writeAsync block copies are not adjacent')
        fails += 1
elif tpl.count(S3) == 1 and tpl.count(E3) == 1:
    print('SKIP (already single): writeAsync/putAsync/decryptAllToMirror block')
else:
    print(f'FAIL: writeAsync block markers: start {tpl.count(S3)}x, end {tpl.count(E3)}x')
    fails += 1

# 4. admin.saveLocalAsync block: span from its comment to its closing.
S4 = '  /* CACHE-ENC-v2.4.4: async save — the admin blob becomes a v2 envelope'
E4 = "    try { await kbCachePutAsync(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername })); } catch (e) {}\n  },"
if tpl.count(S4) == 2 and tpl.count(E4) == 2:
    s1 = tpl.index(S4)
    e1 = tpl.index(E4, s1) + len(E4)
    s2 = tpl.index(S4, e1)
    e2 = tpl.index(E4, s2) + len(E4)
    between = tpl[e1:s2]
    if between.strip() == '':
        tpl = tpl[:s2] + tpl[e2:]
        print('OK: deduped admin.saveLocalAsync block (removed 2nd copy)')
    else:
        print('FAIL: saveLocalAsync block copies are not adjacent')
        fails += 1
elif tpl.count(S4) == 1 and tpl.count(E4) == 1:
    print('SKIP (already single): admin.saveLocalAsync block')
else:
    print(f'FAIL: saveLocalAsync block markers: start {tpl.count(S4)}x, end {tpl.count(E4)}x')
    fails += 1

if fails:
    print(f'{fails} dedupe(s) FAILED — template NOT written!')
    sys.exit(1)
TPL.write_text(tpl, encoding='utf-8')
print('dedupe_v244_gcm.py: template written, all blocks single.')
