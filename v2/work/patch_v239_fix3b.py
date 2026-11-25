#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.39 fix3b — تکمیل جاروی بامپ (fix3):
جاروی اول فقط فرم‌های نقل‌قولی دقیق ('v2.38' / '2.38') را گرفت و این‌ها جا ماندند:
  - built.indexOf('v2.38 • شبکه‌ای')  (فاصله بعد از 2.38، نه کوتیشن)
  - indexOf("APP_VERSION=\\"2.38\\"")  (بک‌اسلش-کوتیشن)
  - نام چک‌ها ('footer shows v2.38' و ...) — فقط نمایشی‌اند ولی fix8 هم آن‌ها را برد.
این پچ با regex روی driver/*.js می‌رود (نه work/*_test.go — آنجا فقط کامنت‌های تاریخی
مانده: portal_test.go:252 و کامنت‌های skin_v239_test.go):
  - v2\\.38(?![-\\d]) → v2.39  (مارکرهای تاریخی v2.38-... دست نمی‌خورند)
  - (?<![\\dv])2\\.38(?![\\d]) → 2.39  (فرم‌های بدون v)
Idempotent: اجرای دوم صفر تغییر می‌دهد. Fail-loud نیست — فقط گزارش می‌دهد.
"""
import re
import sys
from pathlib import Path

U = Path(__file__).resolve().parent  # work/
D = U.parent / 'driver'

PATS = [
    (re.compile(r'v2\.38(?![-\d])'), 'v2.39'),
    (re.compile(r'(?<![\dv])2\.38(?![\d])'), '2.39'),
]
total_lines = 0
total_files = 0
for p in sorted(D.glob('*.js')):
    if p.name == 'probe-v238-errs.js':
        continue
    t = p.read_text(encoding='utf-8')
    orig = t
    for rx, new in PATS:
        t = rx.sub(new, t)
    if t != orig:
        p.write_text(t, encoding='utf-8')
        n = sum(1 for a, b in zip(orig.splitlines(), t.splitlines()) if a != b)
        total_lines += n
        total_files += 1
        print(f'OK {p.name}: {n} line(s)')
print(f'fix3b done: {total_lines} line(s) in {total_files} file(s)')
