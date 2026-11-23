# -*- coding: utf-8 -*-
"""بازیابی اضطراری v2.36 — ۲۲ نوامبر ۲۰۲۶.

علت: rep_span بخش ۴ در patch_v236_visual.py لنگر پایانش
('  topoBindSvg();\n}') را با t.find روی کل فایل پیدا کرد؛ اولین رخداد آن
رشته ته تابع topoInit بود (نه ته topoRenderSvg کهنه) — پس span از ابتدای
topoRenderSvg تا ته topoInit جایگزین شد و این توابع حذف شدند:
topoBindSvg, topoConnect, topoOpenCard, topoCloseCard, topoLayoutGraphH,
topoInit, topoSavePos, topoReplayToday, topoNodeTickets, topoCardTicketsHtml.
(topوRenderSvg کهنه عمداً جایگزین شد؛ topoTrim هم عمداً حذف شد — رندرهای
تازه دیگر برش JS نمی‌کنند.)

بازیابی: متن اصلی توابع از روی فایل‌های پچ (patch_v236_tpl_map.py و
patch_v236_toposcope.py — رشته‌های بزرگ JS داخل آن‌ها) با AST استخراج
می‌شود و پیش از `function updateTopoViewToggle() {` درج می‌شود.
بعد از این اسکریپت، به ترتیب اجرا شوند تا اصلاح‌های بعدی روی توابع
بازیابی‌شده بنشینند: patch_v236_visual.py (بخش ۵ تا ۹) → patch_v236_fix1.py
→ patch_v236_fix2.py → patch_v236_toposcope.py (بخش‌هایی که روی توابع
بازیابی‌شده‌اند اعمال می‌شوند؛ بقیه skip می‌خورند).

اجرا:  python3 patch_v236_restore.py
"""
import ast
import re
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def big_strings(path):
    """همه رشته‌های بزرگ یک فایل پچ (به ترتیب سورس)."""
    tree = ast.parse(Path(path).read_text(encoding='utf-8'))
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and len(node.value) > 500:
            found.append((node.lineno, node.value))
    found.sort(key=lambda x: x[0])
    return [v for _, v in found]


def extract_fn(src, name):
    """تعریف تابع سطح بالا از `function NAME(` تا تابع سطح بالای بعدی."""
    m = re.search(r'^(?:async )?function ' + re.escape(name) + r'\(', src, re.M)
    if not m:
        raise SystemExit('FAIL: function %s not found in patch source' % name)
    rest = src[m.start():]
    m2 = re.search(r'^(?:async )?function [A-Za-z_]+\(', rest[10:], re.M)
    end = m2.start() + 10 if m2 else len(rest)
    return rest[:end].rstrip() + '\n'


def main():
    map_src = ''.join(big_strings(W / 'patch_v236_tpl_map.py'))
    scope_src = ''.join(big_strings(W / 'patch_v236_toposcope.py'))
    fns = []
    for name in ['topoBindSvg', 'topoConnect', 'topoOpenCard', 'topoCloseCard',
                 'topoLayoutGraphH', 'topoInit', 'topoSavePos', 'topoReplayToday']:
        fns.append(extract_fn(map_src, name))
    for name in ['topoNodeTickets', 'topoCardTicketsHtml']:
        fns.append(extract_fn(scope_src, name))
    block = '\n'.join(fns)
    t = T.read_text(encoding='utf-8')
    anchor = 'function updateTopoViewToggle() {'
    if t.count(anchor) != 1:
        raise SystemExit('FAIL: updateTopoViewToggle anchor count %d' % t.count(anchor))
    for name in ['topoBindSvg', 'topoConnect', 'topoOpenCard', 'topoCloseCard',
                 'topoLayoutGraphH', 'topoInit', 'topoSavePos', 'topoReplayToday',
                 'topoNodeTickets', 'topoCardTicketsHtml']:
        if ('function %s(' % name) in t:
            raise SystemExit('FAIL: function %s already present — restore not needed' % name)
    T.write_text(t.replace(anchor, block + '\n' + anchor, 1), encoding='utf-8')
    print('RESTORED 10 functions before updateTopoViewToggle')
    for name in ['topoBindSvg', 'topoConnect', 'topoOpenCard', 'topoCloseCard',
                 'topoLayoutGraphH', 'topoInit', 'topoSavePos', 'topoReplayToday',
                 'topoNodeTickets', 'topoCardTicketsHtml']:
        print('  -', name)


if __name__ == '__main__':
    main()
