#!/usr/bin/env python3
# patch_v234_fix3.py — دور رفع باتری v2.34 (۳): تصحیح assert ‏V217-39.
# اشتباه fix1 بود، نه باگ محصول. fix1 فرض کرده بود تیکت درون‌حوزه‌ای که
# R-P22 می‌بیند بدون مسئول است؛ مدرک سید خلافش را می‌گوید:
# - T-P12: درخواست‌کننده U-P075 (کیان نجفی، واحد «بازرسی»)، مسئول R-P12.
# - R-P22 (نسرین هاشمی، role-net): اسکوپ‌ها ['بازرسی', 'فناوری اطلاعات و
#   ارتباطات', 'منطقه ۲'] — پس «بازرسی» در حوزه اوست و T-P12 زیر پایه
#   «حوزه» قانون تأییدشده کارشناس (حوزه + ارجاع‌شده) دیده می‌شود، با اینکه
#   مسئولش کارشناس دیگر (R-P12) است. قانون هیچ استثنای «مسئولِ دیگری»
#   ندارد. پس assert درست: دقیقاً ۱ تیکت، همان T-P12، و بدون‌مسئول ۰ تا.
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

n += rep('driver/check-v217.js',
"""  check('V217-39 R-P22 sees in-scope tickets under the v2.34 expert rule (1 unassigned in-scope; none assigned in the seed)', t39.n === 1 && t39.unassigned === 1, JSON.stringify(t39));""",
"""  check('V217-39 R-P22 sees in-scope ticket T-P12 under the v2.34 expert rule (requester U-P075 unit بازرسی in R-P22 scopes; assigned to R-P12, still visible under the scope leg)', t39.n === 1 && t39.unassigned === 0 && t39.ids.indexOf('T-P12') >= 0, JSON.stringify(t39));""")

print(f'patch_v234_fix3 done: {n} replacement(s)')
