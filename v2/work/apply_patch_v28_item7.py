#!/usr/bin/env python3
"""v2.8 patch — item 7: a10 now covers «کارت ساعت» too.
Title becomes «چهره، اثر انگشت و کارت ساعت» (key a10, 17 accesses unchanged).
Book content untouched. Anchor-based, idempotent, fail-loud.
Run from ~/workspace/kb-app/v2/work.
"""
import pathlib

U = pathlib.Path(__file__).resolve().parent
T = U / 'template-v2.html'
s = T.read_text(encoding='utf-8')
OLD = 'چهره و اثر انگشت'
NEW = 'چهره، اثر انگشت و کارت ساعت'


def rep(old, new, n=1, where='template'):
    global s
    c = s.count(old)
    if c == 0 and s.count(new) == n:
        return  # already applied
    assert c == n, f'[{where}] expected {n} x {old[:80]!r}, found {c}'
    s = s.replace(old, new)


def rep_file(path, old, new, n=1):
    txt = path.read_text(encoding='utf-8')
    c = txt.count(old)
    if c == 0 and txt.count(new) == n:
        return
    assert c == n, f'[{path.name}] expected {n} x {old[:80]!r}, found {c}'
    path.write_text(txt.replace(old, new), encoding='utf-8')


# template: both catalog copies (ACCESS_SEED + ACCESS_CATALOG)
rep("{ key: 'a10', title: '" + OLD + "' },",
    "{ key: 'a10', title: '" + NEW + "' },", n=2)
# template: the two 17-access lists (users hint + accessCatalog help)
rep('تلفن داخلی، ' + OLD + '، سامانه‌های تخصصی',
    'تلفن داخلی، ' + NEW + '، سامانه‌های تخصصی', n=2)
# template: the «three common accesses» hint
rep('سه دسترسی همگانی (یوزر شبکه، اتوماسیون اداری، ' + OLD + ') در همه نقش‌های سازمانی هست.',
    'سه دسترسی همگانی (یوزر شبکه، اتوماسیون اداری، ' + NEW + ') در همه نقش‌های سازمانی هست.')
# server: ablaghAccessCatalog title
rep_file(U / 'ablagh.go', '{"a10", "' + OLD + '"}', '{"a10", "' + NEW + '"}')
# server: routing comments mention the time card too
rep_file(U / 'ablagh.go',
         '//   - a10 ' + OLD + ' -> کارشناس سخت‌افزار مسئول همین کار',
         '//   - a10 ' + NEW + ' -> کارشناس سخت‌افزار مسئول همین کار')
rep_file(U / 'ablagh.go',
         'case "a09", "a10": // تلفن داخلی / ' + OLD + ' -> کارشناس سخت‌افزار',
         'case "a09", "a10": // تلفن داخلی / ' + NEW + ' -> کارشناس سخت‌افزار')
# tests: comments mention the title
rep_file(U / 'ablagh_test.go',
         '// non-software routing (VPN / تلفن داخلی / ' + OLD + '),',
         '// non-software routing (VPN / تلفن داخلی / ' + NEW + '),')
rep_file(U / 'ablagh_test.go',
         '// a10 ' + OLD + ' -> net expert, no cc.',
         '// a10 ' + NEW + ' -> net expert, no cc.')

T.write_text(s, encoding='utf-8')
print('v28 item7 patch ok')
