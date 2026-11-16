#!/usr/bin/env python3
"""Bump current-version asserts in driver/*.js from 2.25 to 2.26.
Only the patterns that assert the CURRENT displayed version are replaced;
historical markers (v2.25-REALISTIC-ROSTER, v2.25-INIT-RACE, v2.25-PUSH-RACE,
v2.25-LOGIN-PAGE, v2.25-ROUTE-A, v2.25-V29-12-POSTID, file headers, the
'(v2.25 removed it)' check name) are left untouched on purpose.
Usage: python3 bump_v226_drivers.py
"""
import glob
import re

PAIRS = [
    ("indexOf('v2.25')", "indexOf('v2.26')"),
    ('indexOf("v2.25")', 'indexOf("v2.26")'),
    ("indexOf('2.25')", "indexOf('2.26')"),
    ('indexOf("2.25")', 'indexOf("2.26")'),
    ("appVersion === '2.25'", "appVersion === '2.26'"),
    ("appVersion:'2.25'", "appVersion:'2.26'"),
    ("'v2.25 • شبکه‌ای'", "'v2.26 • شبکه‌ای'"),
    ('APP_VERSION=\\"2.25\\"', 'APP_VERSION=\\"2.26\\"'),
    ('APP_VERSION="2.25"', 'APP_VERSION="2.26"'),
    ('footer shows v2.25', 'footer shows v2.26'),
    ('footer + sidebar show v2.25', 'footer + sidebar show v2.26'),
    ('built HTML shows v2.25', 'built HTML shows v2.26'),
    ('/api/health returns appVersion 2.25', '/api/health returns appVersion 2.26'),
    ('update banner stays off for appVersion 2.25', 'update banner stays off for appVersion 2.26'),
    ('footer version v2.25', 'footer version v2.26'),
    ('side version is v2.25', 'side version is v2.26'),
    ('footer has new name + v2.25', 'footer has new name + v2.26'),
    ('side version v2.25', 'side version v2.26'),
]

total = 0
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    n = 0
    for old, new in PAIRS:
        c = text.count(old)
        if c:
            text = text.replace(old, new)
            n += c
    if n:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        print('%-32s %d' % (path, n))
        total += n
print('total replaced:', total)

# Review: every remaining 2.25 in the drivers must be a historical reference.
print('--- remaining 2.25 lines (must all be historical) ---')
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f, 1):
            if '2.25' in line:
                print('%s:%d: %s' % (path, i, line.rstrip()[:160]))
