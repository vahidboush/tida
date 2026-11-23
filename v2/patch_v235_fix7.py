#!/usr/bin/env python3
# patch_v235_fix7.py — باگ چیدمان ویرایشگر دسته (یافته پاس چشمی v2.35):
# سلکت مالک موضوع بدون قید پهنا بود و به‌اندازه بلندترین گزینه‌اش (راستِر
# ~۱۰۰ نفره + گروه‌ها + اداره‌ها) پهن می‌شد؛ اینپوت نام موضوع (flex:1)
# تا ۲۲ پیکسل له می‌شد و نام‌ها خوانا/قابل‌ویرایش نبودند (پروب:
# nameW=22 ،ownerW=494 ،rowW=576؛ مقدارها درست بودند: «اتوماسیون اداری» و...).
# رفع: نام flex:1 1 0 با min-width:0؛ مالک ثابت ۲۲۰ پیکسل. مارکر v2.35-CATEDIT.
# Idempotent مثل patch_v235_fix4.py. (ویرایشگر از v2.33 است ولی دسته‌های
# تازه v2.35 بی‌آن قابل‌خواندن/ویرایش نیستند — رفع باگ در همین نسخه.)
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
# template-v2.html:11367 — اینپوت نام موضوع: سهم واقعی از ردیف + له‌شدن آزاد.
n += rep('work/template-v2.html',
         '\'<input class="cat-topic-name" value="\' + esc(t.name || \'\') + \'" placeholder="نام موضوع" style="flex:1">\'',
         '\'<input class="cat-topic-name" value="\' + esc(t.name || \'\') + \'" placeholder="نام موضوع" style="flex:1 1 0;min-width:0">\'')
# template-v2.html:11368 — سلکت مالک: پهنا ثابت ۲۲۰ پیکسل.
n += rep('work/template-v2.html',
         '\'<select class="cat-topic-owner">\' + catOwnerOptionsHtml(t.ownerRule) + \'</select>\'',
         '\'<select class="cat-topic-owner" style="flex:0 0 220px;max-width:220px">\' + catOwnerOptionsHtml(t.ownerRule) + \'</select>\' /*v2.35-CATEDIT*/')

print(f'TOTAL fix7: {n} (marker v2.35-CATEDIT)')
