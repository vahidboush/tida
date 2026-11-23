#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v237_fix5.py — بامپ APP_VERSION به 2.37 در قالب + main.go + assertهای build_v2.py + assertهای درایورها.
فقط مقدار نسخه در خط‌های assert عوض می‌شود؛ مارکرهای قابلیت (v2.36-...) دست نمی‌خورند.
اجرا از ~/workspace/kb-app/v2: python3 patch_v237_fix5.py
"""
import glob
import sys

MARK = 'v2.37-BUMP'


def rep_file(path, pairs):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    orig = t
    for old, new in pairs:
        n = t.count(old)
        if n == 0:
            print('NOTE %s: not found: %r' % (path, old[:70]))
            continue
        t = t.replace(old, new)
        print('  %s: %d x %r -> %r' % (path, n, old[:50], new[:50]))
    if t != orig:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(t)
    return t


def main():
    # قالب
    rep_file('work/template-v2.html', [
        ("const APP_VERSION = '2.36'; /*v2.36*/", "const APP_VERSION = '2.37'; /*v2.37*/"),
        ('<div class="side-ver">v2.36 • شبکه‌ای</div>', '<div class="side-ver">v2.37 • شبکه‌ای</div>'),
        ('v2.36 • <span id="footStats"></span>', 'v2.37 • <span id="footStats"></span>'),
    ])
    # main.go
    rep_file('work/main.go', [
        ('const appVersion = "2.36" /*v2.36*/', 'const appVersion = "2.37" /*v2.37*/'),
    ])
    # build_v2.py
    rep_file('build_v2.py', [
        ("assert 'v2.36 • شبکه‌ای' in tpl  # v2.36", "assert 'v2.37 • شبکه‌ای' in tpl  # v2.37"),
        ('assert "const APP_VERSION = \'2.36\';" in tpl  # v2.36', 'assert "const APP_VERSION = \'2.37\';" in tpl  # v2.37'),
    ])
    # درایورها: فقط مقدار نسخه در assertها.
    total = 0
    for path in sorted(glob.glob('driver/check-*.js')):
        with open(path, encoding='utf-8') as f:
            t = f.read()
        orig = t
        for old, new in [
            ("appVersion === '2.36'", "appVersion === '2.37'"),
            ('APP_VERSION=\\"2.36\\"', 'APP_VERSION=\\"2.37\\"'),
            ('APP_VERSION="2.36"', 'APP_VERSION="2.37"'),
            ("'v2.36 • شبکه‌ای'", "'v2.37 • شبکه‌ای'"),
            ('v2.36 • شبکه‌ای', 'v2.37 • شبکه‌ای'),
            ('appVersion 2.36', 'appVersion 2.37'),
            ('shows v2.36 (APP_VERSION', 'shows v2.37 (APP_VERSION'),
        ]:
            n = t.count(old)
            if n:
                t = t.replace(old, new)
                total += n
                print('  %s: %d x %r' % (path, n, old[:50]))
        if t != orig:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(t)
    print('driver version-value replacements: %d' % total)
    print('patch_v237_fix5 OK (%s)' % MARK)


if __name__ == '__main__':
    main()
