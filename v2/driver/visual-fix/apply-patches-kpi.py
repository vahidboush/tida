# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (KPI dashboard): font + wrap fixes for live-cards.
Run from ~/workspace/kb-app/v2/work. Asserts occurrence counts; aborts on mismatch.
"""
PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:90]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# K1: live-card buttons never inherited the app font (Samim) — <button> uses the
# browser default font, so the big KPI numbers rendered in a different family
# than the rest of the UI. Every other button class already has font-family: inherit.
rep(".live-card { border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; background: var(--card); cursor: pointer; }",
    ".live-card { border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; background: var(--card); cursor: pointer; font-family: inherit; } /*VISUAL-FIX-v2.1: KPI numbers rendered in the browser default button font instead of Samim — .live-card was the only button class without font-family: inherit */", 1, 'K1 live-card font inherit')
# K2: KPI number must never break mid-token (e.g. «۸ / ۱۰», «۱۳۳ / ۳۰»).
rep(".live-card .lc-n { font-size: 26px; font-weight: 700; line-height: 1.1; }",
    ".live-card .lc-n { font-size: 26px; font-weight: 700; line-height: 1.1; white-space: nowrap; } /*VISUAL-FIX-v2.1: KPI value must not wrap mid-number */", 1, 'K2 lc-n nowrap')
# K3: open-tickets card — the breach note «(۱ نقض SLA)» wrapped inside the
# parenthesis («۱۵ (۱ نقض» / «(SLA»). Restructure to a fixed two-line layout:
# big number alone on line 1, breach note on its own sub-line (.lc-s, already
# styled red/bold but previously unused) on line 2, label on line 3.
rep("'<button class=\"live-card\" data-goto=\"tickets\"><div class=\"lc-n\">' + faNum(tOpen) + (tBreach ? ' <span class=\"bad\">(' + faNum(tBreach) + ' نقض SLA)</span>' : '') + '</div><div class=\"lc-l\">تیکت‌های باز</div></button>'",
    "'<button class=\"live-card\" data-goto=\"tickets\"><div class=\"lc-n\">' + faNum(tOpen) + '</div>' + (tBreach ? '<div class=\"lc-s\"><span class=\"bad\">' + faNum(tBreach) + ' نقض SLA</span></div>' : '') + '<div class=\"lc-l\">تیکت‌های باز</div></button>' /*VISUAL-FIX-v2.1: breach note was inside .lc-n and broke mid-parenthesis — now its own .lc-s line */", 1, 'K3 tickets card two-line')

open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK")
