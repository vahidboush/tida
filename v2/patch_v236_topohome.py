# -*- coding: utf-8 -*-
"""v2.36 TOPOHOME — نقشه خانه اصلی سامانه است (دستور کاربر ۲۲ نوامبر ۱۱:۲۸ EST).

بعد از ورود، نمای پیش‌فرض برای همه نقش‌های مجاز «نقشه سامانه» (topomap) است؛
نماهای سنتی حذف نمی‌شوند و با یک کلیک در منو در دسترس‌اند — فقط مسیر پیش‌فرض
و خانه اصلی، نقشه است. مهمان مثل قبل روی میزکار/وظایف خودش (mizito) فرود
می‌آید؛ نقشه را نمی‌بیند و رفتارش عوض نمی‌شود.

نقاط فرود (هر سه یکی می‌شوند — هلپر topoHomeView):
- admin.unlock(): بدون هش، سرپرست روی home می‌نشست و راهبر روی همان نمای
  پیش‌فرض markup می‌ماند؛ حالا همه نقش‌های مجاز روی نقشه می‌نشینند.
- v2BootGate wrapper (unlock پیچیده‌شده): همان خط برای sup.
- دیالوگ ورود (دو جا: مسیر عادی + تغییر اجباری رمز): راهبر روی mytasks
  می‌نشست؛ حالا روی نقشه (مهمان همان mizito می‌ماند).
- route(): هش خالی یعنی home؛ حالا یعنی نمای خانه (نقشه برای مجازها).
  منوی «داشبورد» مستقیم showView('home') را صدا می‌زند (replaceState بدون
  hashchange) پس دست‌نخورده می‌ماند — داشبورد همیشه یک کلیک فاصله است.

اجرا:  python3 patch_v236_topohome.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(path, old, new, must=1):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL %s: anchor count %d != %d: %r' % (path.name, c, must, old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1


n = 0

# ۱) هلپر نمای خانه — پیش از route().
# The system's home view: the map for every role that may see it.
n += rep(T, "function route() {", """// نمای خانه سامانه: نقشه برای هر نقشی که آن را می‌بیند، وگرنه نمای پیش‌فرض قبلی. /*v2.36-TOPOHOME*/
// The system's home view: the map for every role that may see it, else the previous default.
function topoHomeView(fallback) {
  if (admin.roleId === 'role-guest') return 'mizito';
  if (canView('topomap')) return 'topomap';
  return fallback || 'home';
}
function route() {""")

# ۲) admin.unlock(): فرود بعد از ورود.
n += rep(T,
  "      else if (level === 'sup') showView('home');",
  "      else showView(topoHomeView());")
n += rep(T,
  "Without a hash, supervisors land on home as before; operators are navigated by the login dialog afterwards (mytasks).",
  "Without a hash, everyone who may see the map lands on it (v2.36-TOPOHOME — the map is home now); guests keep their Mizito landing.")

# ۳) v2BootGate wrapper: همان خط برای sup.
n += rep(T,
  "          else if (admin.level === 'sup') showView('home');",
  "          else showView(topoHomeView());")

# ۴) دیالوگ ورود (مسیر عادی + تغییر اجباری رمز): راهبر از mytasks به نقشه.
n += rep(T,
  "showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks');",
  "showView(admin.roleId === 'role-guest' ? 'mizito' : topoHomeView('mytasks'));", must=2)

# ۵) route(): هش خالی یعنی نمای خانه.
n += rep(T,
  "  else if (h === '#mytasks') showView('mytasks');\n  else showView('home');",
  "  else if (h === '#mytasks') showView('mytasks');\n  else showView(topoHomeView());")

print('topohome: %d OK' % n)
