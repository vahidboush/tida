#!/usr/bin/env python3
"""Bump current-version asserts in driver/*.js from 2.26 to 2.27.
Only the patterns that assert the CURRENT displayed version are replaced;
historical markers (v2.26-DLG-WIDE, v2.26-ADMIN-ROW, v2.26-UNITS-ADD,
v2.26-SETTINGS-GRID, v2.26-KPI-CENTER, v2.26-TICKET-BOXES, v2.26-EMPTY-NOTE-*,
v2.26-NORED-SRV, v2.26-NORED-NET, file headers) are left untouched on purpose.
Usage: python3 bump_v227_drivers.py
"""
import glob
import re

PAIRS = [
    ("indexOf('v2.26')", "indexOf('v2.27')"),
    ('indexOf("v2.26")', 'indexOf("v2.27")'),
    ("indexOf('2.26')", "indexOf('2.27')"),
    ('indexOf("2.26")', 'indexOf("2.27")'),
    ("appVersion === '2.26'", "appVersion === '2.27'"),
    ("appVersion:'2.26'", "appVersion:'2.27'"),
    ("'v2.26 • شبکه‌ای'", "'v2.27 • شبکه‌ای'"),
    ('APP_VERSION=\\"2.26\\"', 'APP_VERSION=\\"2.27\\"'),
    ('APP_VERSION="2.26"', 'APP_VERSION="2.27"'),
    ('footer shows v2.26', 'footer shows v2.27'),
    ('footer + sidebar show v2.26', 'footer + sidebar show v2.27'),
    ('built HTML shows v2.26', 'built HTML shows v2.27'),
    ('/api/health returns appVersion 2.26', '/api/health returns appVersion 2.27'),
    ('update banner stays off for appVersion 2.26', 'update banner stays off for appVersion 2.27'),
    ('footer version v2.26', 'footer version v2.27'),
    ('side version is v2.26', 'side version is v2.27'),
    ('footer has new name + v2.26', 'footer has new name + v2.27'),
    ('side version v2.26', 'side version v2.27'),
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

# Review: every remaining 2.26 in the drivers must be a historical reference.
print('--- remaining 2.26 lines (must all be historical) ---')
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f, 1):
            if '2.26' in line:
                print('%s:%d: %s' % (path, i, line.rstrip()[:160]))
