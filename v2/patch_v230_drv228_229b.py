#!/usr/bin/env python3
# patch_v230_drv228_229b.py — second pass on check-v228.js / check-v229.js:
# V-52 import assertion reads ids now; the two UI select sets use
# 'et-rasmi'; the API/scale fixtures use the id too.
import sys

MARK = 'v2.30-DRV228B'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def rep_all(s, old, new, what):
    n = s.count(old)
    if n == 0:
        if new in s:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    print(f'OK {what} (x{n})')
    return s.replace(old, new)


def patch(path, v):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            f"""empT.s1added === 1 && empT.emp1 === 'شرکتی' && empT.set1 === true && empT.s2added === 1 && empT.emp2 === 'رسمی'""",
            f"""empT.s1added === 1 && empT.emp1 === 'et-sherkati' && empT.set1 === true && empT.s2added === 1 && empT.emp2 === 'et-rasmi' /* v2.30-DRV228B: stored values are ids now (the CSV column still takes the name) */""",
            f'drv{v}-52')
    s = rep_all(s,
                """document.getElementById('uEmploymentType').value = 'رسمی';""",
                """document.getElementById('uEmploymentType').value = 'et-rasmi';""",
                f'drv{v}-select-set')
    s = rep_all(s,
                """employmentType: 'رسمی'""",
                """employmentType: 'et-rasmi'""",
                f'drv{v}-fixture-ids')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/driver')
    patch('check-v228.js', 228)
    patch('check-v229.js', 229)
    print(f'patch_v230_drv228_229b ({MARK}) DONE')
