#!/usr/bin/env python3
# patch_v234_fix4.py — دور رفع باتری v2.34 (۴): اسکرین‌شات هشدار قفل AD.
# درایور v234 اعلان فرم (V234-15) و هشدار ذخیره (V234-16) را assert می‌کند
# ولی هیچ شاتی از آن نمی‌گرفت؛ این پچ فقط یک خط shot بعد از V234-15
# اضافه می‌کند (تغییر رفتار/چک نیست).
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {path}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:70]!r} -> ...')
    return 1

n = 0

n += rep('driver/check-v234.js',
"""  check('V234-15 form notice shows while the AD lock is ON', noteVis.shown === true && noteVis.text.indexOf('قفل ایمنی AD روشن است') >= 0, JSON.stringify(noteVis));""",
"""  check('V234-15 form notice shows while the AD lock is ON', noteVis.shown === true && noteVis.text.indexOf('قفل ایمنی AD روشن است') >= 0, JSON.stringify(noteVis));
  await shot('v234-adlock.png'); /* v2.34-FIX4: screenshot of the AD-lock form notice */""")

print(f'patch_v234_fix4 done: {n} replacement(s)')
