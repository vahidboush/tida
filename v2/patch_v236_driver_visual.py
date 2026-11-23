# -*- coding: utf-8 -*-
"""پچ درایور پولیش دیداری v2.36 (۲۲ نوامبر ۲۰۲۶).

بعد از بازنویسی رندر نقشه (patch_v236_visual.py) سه چک درایور باید به‌روز شوند:
- V236-21: گره‌های بوم حالا کارت HTML در #topoNodes‌اند، نه <g> در SVG —
  شمارش از کل document.
- V236-27: نام اعضا حالا در #topoNodes است، نه innerHTML ‏#topoSvg.
- V236-30: نوار سلامت حالا ۴ چیپ دارد (شمار گره/خط به stat-mini رفت) —
  بج‌ها هنوز ۴ عددند.
- V236-45 (تازه، استاتیک): بیلد باید رندر جدا ذهن + کارت HTML + جهان
  مقیاس‌پذیر + پنل کناری را داشته باشد.

اجرا:  python3 patch_v236_driver_visual.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
D = W / 'driver' / 'check-v236.js'


def rep(old, new, must=1):
    t = D.read_text(encoding='utf-8')
    if new in t:
        print('skip:', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL: anchor count %d != %d: %r' % (c, must, old[:90]))
    D.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK:', old[:60].replace('\n', ' '), '-> ...'); return 1


n = 0
n += rep(
    "  const darkOk = await evj(`(function(){ var svg = document.getElementById('topoSvg'); return JSON.stringify({nodes: svg ? svg.querySelectorAll('.topo-node').length : 0}); })()`);",
    "  const darkOk = await evj(`(function(){ return JSON.stringify({nodes: document.querySelectorAll('.topo-node').length}); })()`);")
n += rep(
    "    var svg = document.getElementById('topoSvg').innerHTML;",
    "    var svg = document.getElementById('topoNodes').innerHTML;")
n += rep(
    "  check('V236-30 health chips carry count badges (4 badges on 5 chips)', badges.n === 4 && badges.chips === 5, JSON.stringify(badges));",
    "  check('V236-30 health chips carry count badges (4 badges on 4 chips)', badges.n === 4 && badges.chips === 4, JSON.stringify(badges));")
n += rep(
    "  check('V236-0b clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));",
    "  check('V236-0b clean build has no pilot names and no phonebook data', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('__PHONEBOOK_DATA__') < 0, 'mhd=' + builtClean.indexOf('محمدیان'));\n"
    "  check('V236-45 visual pass: separate mind renderer + HTML node cards + scaled world + side panel', built.indexOf('topoLayoutMind') >= 0 && built.indexOf('topoRenderMind') >= 0 && built.indexOf('topoNodeCardHtml') >= 0 && built.indexOf('topoWorld') >= 0 && built.indexOf('topoSideLegend') >= 0, 'mind=' + built.indexOf('topoRenderMind'));")
print('driver_visual: %d OK' % n)
