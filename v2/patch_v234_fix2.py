#!/usr/bin/env python3
# patch_v234_fix2.py — دور رفع باتری v2.34 (۲): کهنگی نسخه 2.33 در
# درایورهای قدیمی (نه باگ محصول). همه جایگذاری لنگرمحور + idempotent.
# ۱) V223-12: نسخه «همان» در checkAppVersion ‏2.33 → ‏2.34.
# ۲) V224-1: رشته APP_VERSION در built (مینیفای‌شده با \" اسکیپ‌شده —
#    جاروی بامپ الگوی بدون اسکیپ را گرفته بود و این را جا انداخته بود).
# ۳) V224-22: ریست بنر با 2.33 → ‏2.34.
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

n += rep('driver/check-v223.js',
"""  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'2.33'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);
  check('V223-12 update banner stays off for appVersion 2.33', bannerOff.on === false, JSON.stringify(bannerOff));""",
"""  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'2.34'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);
  check('V223-12 update banner stays off for appVersion 2.34', bannerOff.on === false, JSON.stringify(bannerOff));""")

n += rep('driver/check-v224.js',
"""  check('V224-1 built HTML shows v2.33', built.indexOf('v2.34 • شبکه‌ای') >= 0 && built.indexOf("APP_VERSION=\\"2.33\\"") >= 0);""",
"""  check('V224-1 built HTML shows v2.34', built.indexOf('v2.34 • شبکه‌ای') >= 0 && built.indexOf("APP_VERSION=\\"2.34\\"") >= 0);""")

n += rep('driver/check-v224.js',
"""  const banner = await evj(`(function(){ checkAppVersion({appVersion:'9.99'}); var b=document.getElementById('updateBanner'); var cs=b?getComputedStyle(b):null; var out={on: b ? b.classList.contains('on') : false, bg: cs ? cs.backgroundColor : ''}; checkAppVersion({appVersion:'2.33'}); return JSON.stringify(out); })()`);""",
"""  const banner = await evj(`(function(){ checkAppVersion({appVersion:'9.99'}); var b=document.getElementById('updateBanner'); var cs=b?getComputedStyle(b):null; var out={on: b ? b.classList.contains('on') : false, bg: cs ? cs.backgroundColor : ''}; checkAppVersion({appVersion:'2.34'}); return JSON.stringify(out); })()`);""")
n += rep('driver/check-v224.js',
"""  check('V224-22 update banner stays off for appVersion 2.33', bannerOff.on === false, JSON.stringify(bannerOff));""",
"""  check('V224-22 update banner stays off for appVersion 2.34', bannerOff.on === false, JSON.stringify(bannerOff));""")

print(f'TOTAL replacements: {n} (marker v2.34-FIX2)')
