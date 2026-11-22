#!/usr/bin/env python3
# patch_v234_fix1.py — دور رفع باتری v2.34 (۱): به‌روزرسانی درایورهای قدیمی
# برای رفتار تازه v2.34 (نه باگ محصول). همه جایگذاری لنگرمحور + idempotent.
# ۱) visual-v25 / visual-v244: انتظار نسخه سایدبار/فوتر v2.33 → v2.34
#    (جاروی بامپ فقط driver/check-v*.js را گرفته بود، نه visual-*.js).
# ۲) V221-42: نسخه «همان» در checkAppVersion ‏2.33 → ‏2.34.
# ۳) V221-8/9: ورودی‌های تاریخ حالا جلالی‌اند — ست‌کردن مستقیم .value
#    دیگر dataset.iso را نمی‌نویسد و ذخیره خالی می‌ماند؛ setJalaliInput.
# ۴) V217-39: قانون تازه کارشناس (v2.34: حوزه + ارجاع‌شده) — راهبر کارشناس
#    حالا تیکت بدون مسئولِ درون‌حوزه را می‌بیند (قبلاً ۰، حالا ۱ و بدون مسئول).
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

# ۱) visual drivers: side/footer version.
n += rep('driver/visual-v25.js',
"""  check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.33', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.33') >= 0, JSON.stringify(off));""",
"""  check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.34', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.34') >= 0, JSON.stringify(off));""")
n += rep('driver/visual-v244.js',
"""  check('visual-v244: side version is v2.33', hd.ver.indexOf('v2.33') >= 0, hd.ver);
  check('visual-v244: footer has new name + v2.33', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.33') >= 0, hd.foot.slice(0, 120));""",
"""  check('visual-v244: side version is v2.34', hd.ver.indexOf('v2.34') >= 0, hd.ver);
  check('visual-v244: footer has new name + v2.34', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.34') >= 0, hd.foot.slice(0, 120));""")

# ۲) V221-42: same version is 2.34 now.
n += rep('driver/check-v221.js',
"""  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'2.33'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);""",
"""  const bannerOff = await evj(`(function(){ checkAppVersion({appVersion:'2.34'}); var b = document.getElementById('updateBanner'); return JSON.stringify({ on: b ? b.classList.contains('on') : false }); })()`);""")

# ۳) V221-8/9: Jalali inputs — set via setJalaliInput, read via jalaliInputISO.
n += rep('driver/check-v221.js',
"""    var ssl = document.getElementById('sSslExpiry'), cs = document.getElementById('sContractStart'), ce = document.getElementById('sContractEnd');
    ssl.value = '2026-12-20'; cs.value = '2026-11-01'; ce.value = '2027-11-01';""",
"""    var ssl = document.getElementById('sSslExpiry'), cs = document.getElementById('sContractStart'), ce = document.getElementById('sContractEnd');
    setJalaliInput(ssl, '2026-12-20'); setJalaliInput(cs, '2026-11-01'); setJalaliInput(ce, '2027-11-01');""")
n += rep('driver/check-v221.js',
"""    return JSON.stringify({ sslRow: rowVis, sslVal: ssl.value, ceVal: ce.value });""",
"""    return JSON.stringify({ sslRow: rowVis, sslVal: jalaliInputISO(ssl), ceVal: jalaliInputISO(ce), sslDisp: ssl.value, ceDisp: ce.value });""")

# ۴) V217-39: the v2.34 expert rule shows the one unassigned in-scope ticket.
n += rep('driver/check-v217.js',
"""  check('V217-39 R-P22 sees no tickets (none assigned to net in the seed)', dNet.tickScoped === 0, 'tickScoped=' + dNet.tickScoped);""",
"""  const t39 = await evj(`(function(){ var sc = scopedTickets(); return JSON.stringify({ n: sc.length, unassigned: sc.filter(function(t){ return !t.assigneeId; }).length, ids: sc.map(function(t){ return t.id; }) }); })()`);
  check('V217-39 R-P22 sees in-scope tickets under the v2.34 expert rule (1 unassigned in-scope; none assigned in the seed)', t39.n === 1 && t39.unassigned === 1, JSON.stringify(t39));""")

print(f'TOTAL replacements: {n} (marker v2.34-FIX1)')
