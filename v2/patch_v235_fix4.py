#!/usr/bin/env python3
# patch_v235_fix4.py — assert کهنه visual-v25: نتیجه تریاژ حالا نام تازه دسته
# («سخت افزار» با فاصله) را نشان می‌دهد، نه املای قدیمی با نیم‌فاصله؛ خود محصول
# درست است (V25-18 با همان املا سبز است). Idempotent مثل patch_v235.py.
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
ZW = "\u200c"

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
# visual-v25:132 — املای نیم‌فاصله -> فاصله (عین سید v2.35 و V25-18).
n += rep('driver/visual-v25.js',
         "return r.hasApply && r.txt.indexOf('سخت" + ZW + "افزار') >= 0;",
         "return r.hasApply && r.txt.indexOf('سخت افزار') >= 0; /*v2.35-MOCK: نام تازه دسته*/")

print(f'TOTAL fix4: {n} (marker v2.35)')
