# -*- coding: utf-8 -*-
"""v2.36 fix2 — دو باگ واقعی از دور دوم تریاژ:
- F-A: topoOpenCard در انتها renderTopoSvg صدا می‌زد که چنین تابعی نیست
  (نام درست topoRenderSvg) — ReferenceError؛ کارت نمایش داده می‌شد ولی
  IIFE درایور V236-26 با ERR:Script می‌مرد (کارت unreg بعد از render).
- F-B: بلوک CSS پولیش fix1 سه بار تکرار شده بود (rep_span در fix1 لنگر
  شروع را وسط بلوک تازه می‌زد و هر اجرا سربرگ را دوباره درج می‌کرد) —
  دو کپی اضافه حذف می‌شوند؛ لنگر fix1 هم اصلاح شد تا دوباره تکثیر نشود.
اجرا:  python3 patch_v236_fix2.py
"""
import re
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(old, new, must=1):
    t = T.read_text(encoding='utf-8')
    if new in t:
        print('skip:', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL: anchor count %d != %d: %r' % (c, must, old[:90]))
    T.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK:', old[:60].replace('\n', ' '), '-> ...'); return 1


def main():
    n = 0
    # F-A: نام درست تابع رندر SVG در انتهای topoOpenCard.
    n += rep("  renderTopoSvg(topoGraph);\n}\nfunction topoLayoutGraphH()",
            "  topoRenderSvg(topoGraph);\n}\nfunction topoLayoutGraphH()")
    # F-B: سربرگ پولیش سه‌بار آمده — دو کپی اضافه را حذف کن.
    t = T.read_text(encoding='utf-8')
    unit_re = re.compile(r"(/\* v2\.36-TOPOMAP-POLISH:[^\n]*\n[^\n]*\n\.topo-wrap\{--tc-person[^\n]*\n\[data-theme=\"dark\"\] \.topo-wrap\{--tc-person[^\n]*\n)")
    m = unit_re.search(t)
    if not m:
        raise SystemExit('FAIL: polish header unit not found')
    unit = m.group(1)
    c = t.count(unit)
    print('polish header copies:', c)
    if c == 1:
        print('skip: polish header already single')
    else:
        if c != 3:
            raise SystemExit('FAIL: expected 3 or 1 copies, got %d' % c)
        T.write_text(t.replace(unit * 3, unit, 1), encoding='utf-8')
        print('OK: polish header deduped 3 -> 1')
        n += 1
    print('patch_v236_fix2: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
