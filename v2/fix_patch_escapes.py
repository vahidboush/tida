bs = chr(92)
p = 'apply_patch_v220.py'
t = open(p, encoding='utf-8').read()
n = t.count(bs + bs + '"')
t = t.replace(bs + bs + '"', '"')
open(p, 'w', encoding='utf-8').write(t)
print('replaced', n, 'double-backslash-quote sequences; remaining:', t.count(bs + bs + '"'))
