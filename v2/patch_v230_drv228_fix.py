#!/usr/bin/env python3
"""Fix v228/v229 drivers after the v2.30 item-22 rename (patch_v230_drv228_fix.py).

Root cause (battery run1, 16 Nov 2026): item 22 replaced the single-string
global `delivTypeFilter` with the array `delivTypeFilters`. The v228/v229
drivers still referenced the bare singular name inside one evj() diagnostic
object (check V228-108b / V229-108b area). In the renderer that throws
`Uncaught ReferenceError: delivTypeFilter is not defined`, executeJavaScript
rejects, run() aborts, and the driver exits with NO RESULT line — so both
sections silently produced no results in battery run1 (the log tail only
showed the ERROR + AD reset + health JSON).

The check itself never asserted on that field (it asserts on the tag chip
text), so the fix is a pure rename of the diagnostic field to the array.
delivTagFilter still exists (template line 14852) and is untouched.

Idempotent: replaces only the exact broken token; second run finds nothing
and skips. Fail-loud: exactly 1 occurrence expected per driver file.
Usage: python3 patch_v230_drv228_fix.py   (from ~/workspace/kb-app/v2)
"""
import sys

FILES = {
    'driver/check-v228.js': "delivTagFilter, delivTypeFilter, tags: ASSET_TAGS.map(x => x.id)",
    'driver/check-v229.js': "delivTagFilter, delivTypeFilter, tags: ASSET_TAGS.map(x => x.id)",
}


def main():
    for path, old in FILES.items():
        with open(path, encoding='utf-8') as f:
            s = f.read()
        new = old.replace('delivTypeFilter,', 'delivTypeFilters,')
        if new in s:
            print('SKIP %s (already fixed)' % path)
            continue
        n = s.count(old)
        if n != 1:
            sys.exit('FAIL %s: expected exactly 1 occurrence of the broken token, found %d' % (path, n))
        s = s.replace(old, new)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(s)
        print('OK %s (1 occurrence fixed)' % path)


if __name__ == '__main__':
    main()
