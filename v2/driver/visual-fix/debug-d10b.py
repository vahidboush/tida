# -*- coding: utf-8 -*-
"""Char-level diff between the D10 anchor and the matching template line."""
import re
patch = open('../driver/visual-fix/apply-patches-v21.py', encoding='utf-8').read()
m = re.search(r"rep\((\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')\s*,\s*(?:\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')\s*,\s*1,\s*'D10", patch)
old = eval(m.group(1))
t = open('template-v2.html', encoding='utf-8').read()
lines = t.split('\n')
line = [l for l in lines if 'neteq' in l and 'grp(' in l and 'e.serial' in l][0]
i = line.find('esc(e.name)')
seg = line[i:i + len(old) + 10]
print('anchor len', len(old), 'seg len', len(seg))
print('anchor codes:', [hex(ord(c)) for c in old[:40]])
print('seg    codes:', [hex(ord(c)) for c in seg[:40]])
for k in range(min(len(old), len(seg))):
    if old[k] != seg[k]:
        print('FIRST DIFF at', k, 'anchor', repr(old[k]), hex(ord(old[k])), 'seg', repr(seg[k]), hex(ord(seg[k])))
        print('anchor ctx:', repr(old[max(0, k-20):k+20]))
        print('seg ctx   :', repr(seg[max(0, k-20):k+20]))
        break
else:
    print('no diff in first', min(len(old), len(seg)), 'chars; prefix equal:', seg[:len(old)] == old)
    print('seg tail:', repr(seg[len(old):len(old)+10]))
    print('anchor tail:', repr(old[-20:]))
