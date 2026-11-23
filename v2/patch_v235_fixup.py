#!/usr/bin/env python3
# patch_v235_fixup.py — دنباله patch_v235.py: چهار مرجع قدیمی جاافتاده در قالب
# (فیلتر تیکت میزیتو، دسته پیش‌فرض تیکت خودکار قطع سرور، دو تیکت انتقال AD)
# + هشت assert نسخه جاافتاده در درایورها (خط‌های بدون check( یا با کوتیشن
# escapeشده یا در فایل‌های visual-* که حلقه LITS نمی‌گرفت).
# Idempotent مثل patch_v235.py.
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

# --- قالب: فیلتر تیکت میزیتو ---
n += rep('work/template-v2.html',
"t.origin === 'setup' || t.categoryId === 'tc-sw'",
"t.origin === 'setup' || t.categoryId === 'tc-software' /*v2.35-CATS*/")
# --- قالب: دسته پیش‌فرض تیکت خودکار قطع سرور ---
n += rep('work/template-v2.html',
"const cat = ticketCats.find(c => c.id === 'tc-net') || ticketCats[0];",
"const cat = ticketCats.find(c => c.id === 'tc-network') || ticketCats[0]; /*v2.35-CATS*/")
# --- قالب: دو تیکت انتقال AD (tc-acc -> tc-network، طبق نگاشت مهاجرت) ---
_p = ROOT / 'work/template-v2.html'
_t = _p.read_text(encoding='utf-8')
_old = "categoryId: 'tc-acc'"
if "categoryId: 'tc-network' /*v2.35-CATS: tc-acc -> tc-network*/" in _t:
    print('skip work/template-v2.html: AD transfer tickets already v2.35')
elif _t.count(_old) != 2:
    print(f"FAIL work/template-v2.html: tc-acc anchor count={_t.count(_old)} (want 2)")
    sys.exit(1)
else:
    _p.write_text(_t.replace(_old, "categoryId: 'tc-network' /*v2.35-CATS: tc-acc -> tc-network*/"), encoding='utf-8')
    print('OK work/template-v2.html: AD transfer tickets tc-acc -> tc-network (2x)')
    n += 1

# --- درایورها: banner restore / V224-1 / V234-00 ---
n += rep('driver/check-v221.js',
"checkAppVersion({appVersion:'2.34'})",
"checkAppVersion({appVersion:'2.35'})")
n += rep('driver/check-v223.js',
"checkAppVersion({appVersion:'2.34'})",
"checkAppVersion({appVersion:'2.35'})")
n += rep('driver/check-v224.js',
'built.indexOf("APP_VERSION=\\"2.34\\"")',
'built.indexOf("APP_VERSION=\\"2.35\\"")')
n += rep('driver/check-v224.js',
"checkAppVersion({appVersion:'2.34'}); return JSON.stringify(out);",
"checkAppVersion({appVersion:'2.35'}); return JSON.stringify(out);")
n += rep('driver/check-v234.js',
"built.indexOf('APP_VERSION=\"2.34\"') >= 0 && built.indexOf('inScopeUser(ue)')",
"built.indexOf('APP_VERSION=\"2.35\"') >= 0 && built.indexOf('inScopeUser(ue)')")
n += rep('driver/check-v234.js',
"'APP_VERSION=' + (built.indexOf('APP_VERSION=\"2.34\"') >= 0)",
"'APP_VERSION=' + (built.indexOf('APP_VERSION=\"2.35\"') >= 0)")
n += rep('driver/visual-v244.js',
"check('visual-v244: side version is v2.34', hd.ver.indexOf('v2.34') >= 0, hd.ver);",
"check('visual-v244: side version is v2.35', hd.ver.indexOf('v2.35') >= 0, hd.ver);")
n += rep('driver/visual-v244.js',
"check('visual-v244: footer has new name + v2.34', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.34') >= 0, hd.foot.slice(0, 120));",
"check('visual-v244: footer has new name + v2.35', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.35') >= 0, hd.foot.slice(0, 120));")
n += rep('driver/visual-v25.js',
"check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.34', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.34') >= 0, JSON.stringify(off));",
"check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.35', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.35') >= 0, JSON.stringify(off));")

print(f'TOTAL fixups: {n} (marker v2.35)')
