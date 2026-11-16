#!/usr/bin/env python3
"""Bump current-version asserts in driver/*.js from 2.28 to 2.29.
Only the patterns that assert the CURRENT displayed version are replaced;
historical markers (v2.27-TICKET-CHAT-FILTER, v2.27-SEARCH-V2GO,
v2.27-SEARCH-ENTER-HIDE, v2.27-USER-TAB-LABEL, v2.27-SETTINGS-RENDER,
v2.27-INFRA-24, v2.28-* markers, file headers, qa-* audit comments) are left untouched on purpose.
Usage: python3 bump_v229_drivers.py
"""
import glob

PAIRS = [
    ("indexOf('v2.28')", "indexOf('v2.29')"),
    ('indexOf("v2.28")', 'indexOf("v2.29")'),
    ("indexOf('2.28')", "indexOf('2.29')"),
    ('indexOf("2.28")', 'indexOf("2.29")'),
    ("appVersion === '2.28'", "appVersion === '2.29'"),
    ("appVersion:'2.28'", "appVersion:'2.29'"),
    ("'v2.28 • شبکه‌ای'", "'v2.29 • شبکه‌ای'"),
    ('APP_VERSION=\\"2.28\\"', 'APP_VERSION=\\"2.29\\"'),
    ('APP_VERSION="2.28"', 'APP_VERSION="2.29"'),
    ('footer shows v2.28', 'footer shows v2.29'),
    ('footer + sidebar show v2.28', 'footer + sidebar show v2.29'),
    ('built HTML shows v2.28', 'built HTML shows v2.29'),
    ('/api/health returns appVersion 2.28', '/api/health returns appVersion 2.29'),
    ('update banner stays off for appVersion 2.28', 'update banner stays off for appVersion 2.29'),
    ('footer version v2.28', 'footer version v2.29'),
    ('side version is v2.28', 'side version is v2.29'),
    ('footer has new name + v2.28', 'footer has new name + v2.29'),
    ('side version v2.28', 'side version v2.29'),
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

# Review: every remaining 2.28 in the drivers must be a historical reference.
print('--- remaining 2.28 lines (must all be historical) ---')
for path in sorted(glob.glob('driver/*.js')):
    with open(path, encoding='utf-8') as f:
        for i, line in enumerate(f, 1):
            if '2.28' in line:
                print('%s:%d: %s' % (path, i, line.rstrip()[:160]))
