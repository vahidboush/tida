#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.39 fix3 (v2.39-BUMP) — بامپ نسخه 2.38 ← 2.39:
قالب (APP_VERSION + side-ver + فوتر) + main.go + assertهای build_v2.py (ریشه — نه کپی
کهنه work/build_v2.py که assertش از v2.36 به‌روز نشده و مسیرش هم خراب است) + تست Go
+ جاروی assertهای درایورها (الگوی fix8 در v2.38).
Idempotent + fail-loud. جارو هر خط عوض‌شده را چاپ می‌کند تا بازبینی شود.
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent  # work/ — اسکریپت اینجا زندگی می‌کند
U = W.parent  # v2/ — ریشه پروژه

def rep(path, old, new, count, tag):
    t = Path(path).read_text(encoding='utf-8')
    if new in t:
        print(f'SKIP {tag}: already applied')
        return 0
    n = t.count(old)
    if n != count:
        print(f'FAIL {tag}: anchor count={n} want={count} in {path}')
        sys.exit(1)
    Path(path).write_text(t.replace(old, new, count), encoding='utf-8')
    print(f'OK {tag}')
    return 1

total = 0
# 1) قالب — APP_VERSION
total += rep(W / 'template-v2.html',
    "const APP_VERSION = '2.38'; /*v2.38*/",
    "const APP_VERSION = '2.39'; /*v2.39*/",
    1, 'template APP_VERSION 2.39')
# 2) قالب — side-ver (یک مورد 'v2.38 • شبکه‌ای') + فوتر ('v2.38 •' + آمار)
total += rep(W / 'template-v2.html',
    'v2.38 • شبکه‌ای',
    'v2.39 • شبکه‌ای',
    1, 'template side-ver 2.39')
total += rep(W / 'template-v2.html',
    'v2.38 • <span id="footStats">',
    'v2.39 • <span id="footStats">',
    1, 'template footer 2.39')
# 3) main.go — appVersion
total += rep(W / 'main.go',
    'const appVersion = "2.38" /*v2.38*/',
    'const appVersion = "2.39" /*v2.39*/',
    1, 'main.go appVersion 2.39')
# 4) build_v2.py ریشه — assertهای نسخه (نه work/build_v2.py کهنه)
total += rep(U / 'build_v2.py',
    "    assert 'v2.38 • شبکه‌ای' in tpl  # v2.38",
    "    assert 'v2.39 • شبکه‌ای' in tpl  # v2.39",
    1, 'build_v2.py side-ver assert 2.39')
total += rep(U / 'build_v2.py',
    '''    assert "const APP_VERSION = '2.38';" in tpl  # v2.38''',
    '''    assert "const APP_VERSION = '2.39';" in tpl  # v2.39''',
    1, 'build_v2.py APP_VERSION assert 2.39')
# 5) تست Go — health appVersion
total += rep(W / 'webserver_v221_test.go',
    '\tif got.AppVersion != "2.38" { // v2.38: version bump\n\t\tt.Fatalf("health appVersion: want 2.38, got %q", got.AppVersion)',
    '\tif got.AppVersion != "2.39" { // v2.39: version bump\n\t\tt.Fatalf("health appVersion: want 2.39, got %q", got.AppVersion)',
    1, 'webserver_v221_test.go health 2.39')

# 6) جاروی درایورها + تست‌های Go — فقط خط‌های assert نسخه؛ مارکرهای تاریخی
# (v2.38-...) و پروب کهنه probe-v238-errs.js دست نمی‌خورند.
PATTERNS = [
    ("'v2.38'", "'v2.39'"),
    ('"v2.38"', '"v2.39"'),
    ("'2.38'", "'2.39'"),
    ('"2.38"', '"2.39"'),
    ('appVersion 2.38', 'appVersion 2.39'),
]
changed = {}
for p in sorted((U / 'driver').glob('*.js')) + sorted(W.glob('*_test.go')):
    if p.name == 'probe-v238-errs.js':
        continue
    t = p.read_text(encoding='utf-8')
    orig = t
    for old, new in PATTERNS:
        t = t.replace(old, new)
    if t != orig:
        p.write_text(t, encoding='utf-8')
        # شمارش خط‌های عوض‌شده برای گزارش
        n = sum(1 for a, b in zip(orig.splitlines(), t.splitlines()) if a != b)
        changed[str(p.relative_to(U))] = n
        print(f'OK driver-sweep {p.relative_to(U)}: {n} line(s)')
print(f'fix3 done: {total} rep(s) + {sum(changed.values())} driver line(s) in {len(changed)} file(s)')
