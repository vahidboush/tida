#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — header fit at zoom: at 1366x768 zoom 1.5 the effective
CSS width is ~911px, just above the header's 900px breakpoint, so the search
box + «ثبت تازه» stayed visible and the user box (logout) was clipped off
the left edge. Raise the breakpoint to 1100px (same as the dashboard grid)
and shrink the logo/myUnit at that width.
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

rep("@media (max-width: 900px) { .head-lookup, .head-create { display: none; } }",
    "@media (max-width: 1100px) { .head-lookup, .head-create { display: none; } } /*VISUAL-FIX-v2.1: at 1366 zoom 1.5 the header is ~911px wide — hiding search/create keeps the user box (logout) visible */\n@media (max-width: 1100px) { .main-header .logo small { display: none; } .myunit select { max-width: 160px; } }",
    label='header breakpoint')
open(P, 'w', encoding='utf-8').write(s)
print('OK — header breakpoint 900 -> 1100px')
