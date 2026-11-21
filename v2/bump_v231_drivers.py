#!/usr/bin/env python3
"""Bump current-version asserts in driver/*.js from 2.30 to 2.31.
Only the patterns that assert the CURRENT displayed version are replaced;
historical markers (v2.30-* feature markers, V230- check names, file
headers, the v2.30 reference in check-v211.js:241) are left untouched on
purpose. Modeled on bump_v229_drivers.py.
Usage: python3 bump_v231_drivers.py
"""
import glob

PAIRS = [
    ("indexOf('v2.30')", "indexOf('v2.31')"),
    ('indexOf("v2.30")', 'indexOf("v2.31")'),
    ("indexOf('2.30')", "indexOf('2.31')"),
    ('indexOf("2.30")', 'indexOf("2.31")'),
    ("appVersion === '2.30'", "appVersion === '2.31'"),
    ("appVersion:'2.30'", "appVersion:'2.31'"),
    ("'v2.30 • شبکه‌ای'", "'v2.31 • شبکه‌ای'"),
    ('APP_VERSION=\\"2.30\\"', 'APP_VERSION=\\"2.31\\"'),
    ('APP_VERSION="2.30"', 'APP_VERSION="2.31"'),
    ('footer shows v2.30', 'footer shows v2.31'),
    ('footer + sidebar show v2.30', 'footer + sidebar show v2.31'),
    ('built HTML shows v2.30', 'built HTML shows v2.31'),
    ('/api/health returns appVersion 2.30', '/api/health returns appVersion 2.31'),
    ('update banner stays off for appVersion 2.30', 'update banner stays off for appVersion 2.31'),
    ('login page footer shows v2.30', 'login page footer shows v2.31'),
    ('footer version v2.30', 'footer version v2.31'),
    ('side version is v2.30', 'side version is v2.31'),
    ('footer has new name + v2.30', 'footer has new name + v2.31'),
    ('side version v2.30', 'side version v2.31'),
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

# Review: every remaining 2.30 in the drivers must be a historical reference.
print('--- remaining 2.30 lines (must all be historical) ---')
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f, 1):
            if '2.30' in line:
                print('%s:%d: %s' % (path, i, line.rstrip()[:160]))
