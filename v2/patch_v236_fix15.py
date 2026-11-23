#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix15 — v2.36: فرود دیپ‌لینک ممنوعه روی نقشه (نه خانه کلاسیک).
v2.36-LANDINGFIX — ریشه V230-107 در full5:
  route() برای #supervisorLog + غیرسرپرست هاردکد showView('home') می‌داد،
  در حالی که قاعده TOPOHOME می‌گوید فرود پیش‌فرض نقش‌های مجاز «نقشه سامانه»
  است. نتیجه به نصب wrapper بوت‌گیت وابسته بود: با wrapper، showView('home')
  هش را پاک می‌کرد و wrapper بعدش topoHomeView() (نقشه) را می‌زد؛ بدون
  wrapper همان 'home' می‌ماند (full5: {"view":"home"}). با این اصلاح، خود
  route() مستقیم topoHomeView() را می‌زند و نتیجه قطعی است — با wrapper یا
  بدون آن. (V230-105 در full5 هم همین خانواده است: فرود بعد از ورود باید
  تک‌منبع و قطعی باشد؛ بازاجرای ایزوله v230 بعد از این پچ آن را تأیید می‌کند.)
فقط قالب؛ یک rep؛ idempotent.
"""
import io, sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

def rep(path, old, new, label):
    with io.open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t and old not in t:
        print('SKIP (already applied): ' + label); return 0
    if old not in t:
        print('FAIL (anchor not found): ' + label); sys.exit(1)
    if t.count(old) != 1:
        print('FAIL (anchor not unique x%d): %s' % (t.count(old), label)); sys.exit(1)
    t = t.replace(old, new)
    with io.open(path, 'w', encoding='utf-8') as f:
        f.write(t)
    print('OK: ' + label); return 1

n = 0
# 1) دیپ‌لینک ممنوعه → فرود پیش‌فرض سامانه (نقشه برای مجازها) نه خانه کلاسیک.
n += rep(TPL,
    "  else if (h === '#supervisorLog') { if (isSupervisor()) showView('supervisorLog'); else showView('home'); }",
    "  else if (h === '#supervisorLog') { if (isSupervisor()) showView('supervisorLog'); else showView(topoHomeView()); } /* v2.36-LANDINGFIX: دیپ‌لینک ممنوعه → فرود پیش‌فرض سامانه (نقشه)، نه خانه کلاسیک — وگرنه نتیجه به نصب wrapper بوت‌گیت وابسته بود (V230-107 در full5) */",
    'route #supervisorLog non-sup fallback -> topoHomeView()')
print('TOTAL OK: %d' % n)
