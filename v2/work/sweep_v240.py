#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sweep v2.40 — version bump across drivers + template + server + build.

Mirrors patch_v239_fix3b.py (same two regexes, same idempotence):
  - v2\\.39(?![-\\d]) -> v2.40  (historical v2.39-... markers untouched)
  - (?<![\\dv])2\\.39(?![\\d]) -> 2.40  (bare forms: APP_VERSION, appVersion,
    health asserts, built-HTML checks; vendor floats are safe — the 2 in
    162.396... is preceded by a digit)
Scope: driver/*.js (except probe-v238-errs.js) + the version constants in
work/template-v2.html, work/main.go, work/webserver_v221_test.go, build_v2.py.
NOT swept: historical patch scripts (patch_v239*.py), vendor/, built files,
dist/, *.md (REPORT §56 is the v2.39 record), run-v2.sh (only a v2.39- marker).
The AD safety lock re-engages on its own: adWritesLocked() is true while
SafetyLockVersion != appVersion (ad.go:98), so the bump to 2.40 re-locks AD
until a supervisor unlocks it for 2.40.
Idempotent: a second run changes zero lines.
"""
import re
import sys
from pathlib import Path

U = Path(__file__).resolve().parent  # work/
V2 = U.parent
D = V2 / 'driver'

PATS = [
    (re.compile(r'v2\.39(?![-\d])'), 'v2.40'),
    (re.compile(r'(?<![\dv])2\.39(?![\d])'), '2.40'),
]

FILES = [U / 'template-v2.html', U / 'main.go', U / 'webserver_v221_test.go',
         V2 / 'build_v2.py']
for p in sorted(D.glob('*.js')):
    if p.name == 'probe-v238-errs.js':
        continue
    FILES.append(p)

total_lines = 0
total_files = 0
for p in FILES:
    t = p.read_text(encoding='utf-8')
    orig = t
    for rx, new in PATS:
        t = rx.sub(new, t)
    if t != orig:
        p.write_text(t, encoding='utf-8')
        n = sum(1 for a, b in zip(orig.splitlines(), t.splitlines()) if a != b)
        total_lines += n
        total_files += 1
        print(f'OK {p.relative_to(V2)}: {n} line(s)')
print(f'sweep done: {total_lines} line(s) in {total_files} file(s)')
