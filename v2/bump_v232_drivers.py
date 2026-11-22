#!/usr/bin/env python3
"""Bump current-version asserts in driver/*.js from 2.31 to 2.32.
Only the patterns that assert the CURRENT displayed version are replaced;
historical markers (v2.31-* feature markers, V231- check names, file
headers, the v2.31 reference in check-v211.js) are left untouched on
purpose. Modeled on bump_v231_drivers.py.
Usage: python3 bump_v232_drivers.py
"""
import glob

PAIRS = [
    ("indexOf('v2.31')", "indexOf('v2.32')"),
    ('indexOf("v2.31")', 'indexOf("v2.32")'),
    ("indexOf('2.31')", "indexOf('2.32')"),
    ('indexOf("2.31")', 'indexOf("2.32")'),
    ("appVersion === '2.31'", "appVersion === '2.32'"),
    ("appVersion:'2.31'", "appVersion:'2.32'"),
    ("'v2.31 • شبکه‌ای'", "'v2.32 • شبکه‌ای'"),
    ('APP_VERSION=\\"2.31\\"', 'APP_VERSION=\\"2.32\\"'),
    ('APP_VERSION="2.31"', 'APP_VERSION="2.32"'),
    ('footer shows v2.31', 'footer shows v2.32'),
    ('footer + sidebar show v2.31', 'footer + sidebar show v2.32'),
    ('built HTML shows v2.31', 'built HTML shows v2.32'),
    ('/api/health returns appVersion 2.31', '/api/health returns appVersion 2.32'),
    ('update banner stays off for appVersion 2.31', 'update banner stays off for appVersion 2.32'),
    ('login page footer shows v2.31', 'login page footer shows v2.32'),
    ('footer version v2.31', 'footer version v2.32'),
    ('side version is v2.31', 'side version is v2.32'),
    ('footer has new name + v2.31', 'footer has new name + v2.32'),
    ('side version v2.31', 'side version v2.32'),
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

# Review: every remaining 2.31 in the drivers must be a historical reference.
print('--- remaining 2.31 lines (must all be historical) ---')
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f, 1):
            if '2.31' in line:
                print('%s:%d: %s' % (path, i, line.rstrip()[:160]))
