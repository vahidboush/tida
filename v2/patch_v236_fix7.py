#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix7 v2.36 — حذف برچسب متنی تکراری خط‌های هرس در نمای ذهن.
مشکل (پاس چشمی ۱۲:۲۴ EST): برچسب «کاندید هرس — بدون تیکت» روی وسط ~۲۰۰ خط
تکرار می‌شد و در نمای دور پایین بوم و در نمای نزدیک کل صفحه را با متن
درشت روی‌هم پوشانده بود — در حالی که برچسب‌های گره سالم بودند (overlap=0).
رفع: متن از روی خط برداشته می‌شود؛ خط نقطه‌چین خودش نشانه است (پنل
«نشانه‌ها را چطور بخوانیم؟» توضیحش می‌دهد) و جزئیات در تولتیپ خط می‌ماند.
Idempotent + fail-loud؛ مارکر v2.36-MINDZOOM (مکمل).
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

def rep(t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d' % t.count(old))
    return t.replace(old, new), True

t = open(TPL, encoding='utf-8').read()
n = 0
t, ok = rep(t,
  """    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoMindEdgePath(a, b, e.id) + '" stroke-width="' + w + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';
    if (prune) {
      const mx = (a.x + b.x + a.w) / 2, my = (a.y + b.y + a.h) / 2;
      h += '<text class="topo-edge-label" x="' + mx + '" y="' + (my - 4) + '" text-anchor="middle">کاندید هرس — بدون تیکت</text>';
    }""",
  """    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoMindEdgePath(a, b, e.id) + '" stroke-width="' + w + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight) + (prune ? ' — کاندید هرس (بدون تیکت)' : '')) + '</title></path>';""",
  'prune-label-to-tooltip')
n += ok
open(TPL, 'w', encoding='utf-8').write(t)
print('OK %d' % n)
