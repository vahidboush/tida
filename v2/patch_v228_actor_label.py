#!/usr/bin/env python3
# PATCH-V228-ACTOR-LABEL: ستون بازیگر جدول‌های تاریخچه «راهبر» -> «کاربر»
# (دستور کاربر ۱۶ نوامبر ۲۰۲۶؛ فقط هدر/لیبل؛ مقدار سلول و نام نقش role-op دست نمی‌خورد)
import sys
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
orig = t
# (old, new, expected_count)
REPS = [
  # R1 mini table زمان/راهبر/رویداد (line ~8346)
  ('<th>زمان</th><th>راهبر</th><th>رویداد</th>',
   '<th>زمان</th><th>کاربر</th><th>رویداد</th>', 1),
  # R2 report export sheet «تغییرات» (line ~9814)
  ("['زمان', 'راهبر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']",
   "['زمان', 'کاربر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']", 1),
  # R3 unified report «تغییرهای اخیر» (line ~9990)
  ('<th>زمان</th><th>راهبر</th><th>عمل</th><th>هدف</th><th>خلاصه</th>',
   '<th>زمان</th><th>کاربر</th><th>عمل</th><th>هدف</th><th>خلاصه</th>', 1),
  # R4 user-details history x2 (lines ~12043, ~12158)
  ('<th>زمان</th><th>راهبر</th><th>اقدام</th><th>خلاصه</th>',
   '<th>زمان</th><th>کاربر</th><th>اقدام</th><th>خلاصه</th>', 2),
  # R5 activity panel (line ~12215)
  ('<th>زمان</th><th>راهبر</th><th>اقدام</th><th>هدف</th>',
   '<th>زمان</th><th>کاربر</th><th>اقدام</th><th>هدف</th>', 1),
  # R6 history view + supervisor log x2 (lines ~17731, ~17804)
  ('<th>زمان</th><th>راهبر</th><th>اقدام</th><th>نوع</th><th>هدف</th><th>خلاصه</th>',
   '<th>زمان</th><th>کاربر</th><th>اقدام</th><th>نوع</th><th>هدف</th><th>خلاصه</th>', 2),
  # R7 settings card subtitle (line ~1790)
  ('آدرس سرور شبکه و نام راهبر', 'آدرس سرور شبکه و نام کاربر', 1),
  # R8 server-settings field label (line ~1941)
  ('<label>نام راهبر (در تاریخچه تغییرات نمایش داده می‌شود)</label>',
   '<label>نام کاربر (در تاریخچه تغییرات نمایش داده می‌شود)</label>', 1),
  # R9 history search placeholder (line ~1956)
  ('placeholder="جست‌وجو در تاریخچه: نام راهبر، هدف، خلاصه…"',
   'placeholder="جست‌وجو در تاریخچه: نام کاربر، هدف، خلاصه…"', 1),
  # R10 log search placeholder (line ~1970)
  ('placeholder="جست‌وجو در لاگ: نام راهبر، هدف، خلاصه…"',
   'placeholder="جست‌وجو در لاگ: نام کاربر، هدف، خلاصه…"', 1),
]
for i, (old, new, n) in enumerate(REPS, 1):
    c = t.count(old)
    assert c == n, f'R{i}: expected {n} occurrences, found {c}: {old[:60]}'
    t = t.replace(old, new)
# marker comment before the renamed label (R8)
anchor = '  <label>نام کاربر (در تاریخچه تغییرات نمایش داده می‌شود)</label>'
assert t.count(anchor) == 1, 'marker anchor not unique'
t = t.replace(anchor, '<!--v2.28-ACTOR-USER-LABEL: ستون بازیگر جدول‌های تاریخچه «راهبر» ← «کاربر»؛ مقدار سلول و نام نقش role-op دست نخورده-->\n' + anchor)
assert t != orig
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-ACTOR-LABEL OK (10 reps + marker)')
