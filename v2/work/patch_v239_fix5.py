#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.39 fix5 (v2.39-SKINS) — رفع باگ واقعی ماندگاری پوسته (V239-8b):
علت: skinPrefs از راه مرج whole-state (_applyState) به متغیر کلاینت می‌رسید، ولی
هیچ‌چیز بعد از مرج applySkin() را صدا نمی‌زد — applySkin فقط از applyAppearance
(بوت + تغییر ظاهر) می‌آمد که پیش از ورود/رسیدن وضعیت اجرا می‌شود. داشبورد همین
مشکل را ندارد چون applyDashLayout موقع رندر خانه صدا می‌شود (خط ۱۴۸۱۷).
رفع: انتهای _applyState بعد از هر بار اعمال وضعیت، applySkin() را صدا می‌کند
(ورود دوباره، پول دوره‌ای، اکوی whole-state) — setAttribute تکراری بی‌اثر است و
جمع‌شدن خلاصه‌ها فقط بار اولِ ورود به پوسته تیکت‌ها رخ می‌دهد (پرچم __v2SkinSummaryInit).
Idempotent + fail-loud.
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent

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
total += rep(W / 'template-v2.html',
    "    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}\n    _applyClearedToLens();",
    "    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}\n    _applyClearedToLens();\n    try { if (typeof applySkin === 'function') applySkin(); } catch (e) {} /*v2.39-SKINS: پوسته ذخیره‌شده روی سرور بعد از هر بار رسیدن وضعیت اعمال شود (ورود دوباره/پول)*/",
    1, 'template applySkin at end of _applyState')
print(f'fix5 done: {total} rep(s) applied')
