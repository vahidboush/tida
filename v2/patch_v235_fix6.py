#!/usr/bin/env python3
# patch_v235_fix6.py — تصحیح fix5: کامنت /*v2.35-GOTEST*/ در دو سید تیکت داخل
# رشته JSON افتاده بود (JSON کامنت نمی‌پذیرد)؛ تیکت T-9a با 404 «ticket not
# found» می‌خورد. مارکر فقط در کد Go (بیرون رشته) می‌ماند — روی خط دسته‌ها
# و خط assert که از قبل هست. Idempotent مثل patch_v235_fix4.py.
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
# ai_test.go:76 — کامنت از داخل JSON تیکت T-1 بیرون کشیده شود.
n += rep('work/ai_test.go',
         '"categoryId":"tc-hardware" /*v2.35-GOTEST*/,"priority"',
         '"categoryId":"tc-hardware","priority"')
# ai_v29_test.go:57 — همان، داخل mkTicket.
n += rep('work/ai_v29_test.go',
         '"categoryId":"tc-hardware" /*v2.35-GOTEST*/,"priority"',
         '"categoryId":"tc-hardware","priority"')

print(f'TOTAL fix6: {n} (marker v2.35-GOTEST)')
