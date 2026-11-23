# -*- coding: utf-8 -*-
"""Debug: count the D10 anchor from apply-patches-v21.py inside template-v2.html."""
import re
patch = open('../driver/visual-fix/apply-patches-v21.py', encoding='utf-8').read()
# extract the first argument of the rep() call tagged D10
m = re.search(r"rep\((\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')\s*,\s*(?:\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')\s*,\s*1,\s*'D10", patch)
print("found D10 rep call:", bool(m))
old = eval(m.group(1))
print("anchor repr:", repr(old))
t = open('template-v2.html', encoding='utf-8').read()
print("count in template:", t.count(old))
# also test the pieces
for piece in ["'<b>' + esc(e.name)", "esc(e.serial || e.assetNo || '')", '<span class="meta">']:
    print(repr(piece), "->", t.count(piece))
line = [l for l in t.split('\n') if 'neteq' in l and 'grp(' in l and 'e.serial' in l][0]
print("line contains anchor:", old in line)
# find first mismatch between line segment and anchor
i = line.find("esc(e.name)")
print("context around esc(e.name):", repr(line[i-30:i+120]))
