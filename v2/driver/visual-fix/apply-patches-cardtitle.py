#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — cardTitle H3: the live-box head («نمای زنده یکپارچه»)
had no font-size rule, so it rendered at the UA default 17.55px while every
other section title (.box-title) is 15px. The H2 22px in home is NOT a bug:
it is the intentional .diag-cta CTA card title (different role from the 18px
page titles) — no patch for H2, documented in §13.
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
old = ".live-card { border: 1px solid var(--line);"
assert s.count(old) == 1, f'anchor count {s.count(old)}'
s = s.replace(old, ".live-head h3 { font-size: 15px; font-weight: bold; margin: 0; } /*VISUAL-FIX-v2.1: live-box head matches .box-title (was UA default 17.55px) */\n.live-card { font-family: inherit;")
open(P, 'w', encoding='utf-8').write(s)
print('OK — live-head h3 fixed to 15px')
