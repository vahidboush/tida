# patch_v236_fix14.py — سخت‌کردن چک V230-107 در برابر فلیک زمان‌بندی.
#
# در باتری full3 چک با view:"home" خورد ولی بازاجرای ایزوله v230 سبز شد
# (۷۰/۰) — یعنی فرود TOPOHOME روی نقشه گاهی دیرتر از خواندن فوری view بعد
# از loginAs می‌رسد (ریدایرکت بعد از fetch سلامت/تاگل انجام می‌شود و زیر بار
# باتری کامل دیر می‌رسد). چک حالا تا ۱۵ ثانیه برای 'topomap' صبر می‌کند
# (الگوی waitFor همان فایل، چک V230-105). رفتار محصول عوض نشده؛ فقط خواندن
# چک قطعی شد. Idempotent: اجرای دوم صفر OK.
import sys

PATH = '/home/hatch/workspace/kb-app/v2/driver/check-v230.js'

old = """  const opView = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
  /* v2.36-TOPOHOME: فرود پیش‌فرض بعد از ورود برای نقش‌های مجاز نقشه است، نه خانه — غیرسرپرست فقط نباید به لاگ سرپرست برسد */
  check('V230-107 non-supervisor with #supervisorLog lands on the map (TOPOHOME default)', opView.view === 'topomap', JSON.stringify(opView));"""
new = """  /* v2.36-V230FIX: wait for the TOPOHOME landing — the redirect to the map
     happens after the health/toggle fetch, so an immediate read can still
     see 'home' under full-battery load (full3 flaked exactly this way;
     the isolated v230 re-run was green 70/0). */
  const opLanded = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
    return st.view === 'topomap';
  }, 15000, 'operator lands on the map after #supervisorLog login');
  const opView = await evj(`(function(){ return JSON.stringify({ view: view }); })()`);
  /* v2.36-TOPOHOME: فرود پیش‌فرض بعد از ورود برای نقش‌های مجاز نقشه است، نه خانه — غیرسرپرست فقط نباید به لاگ سرپرست برسد */
  check('V230-107 non-supervisor with #supervisorLog lands on the map (TOPOHOME default)', opLanded === true && opView.view === 'topomap', JSON.stringify(opView));"""

t = open(PATH, encoding='utf-8').read()
if new in t:
    print('SKIP (already applied): V230-107 waitFor')
else:
    if old not in t:
        print('FAIL: anchor not found: V230-107')
        sys.exit(1)
    t = t.replace(old, new, 1)
    open(PATH, 'w', encoding='utf-8').write(t)
    print('OK: V230-107 waitFor')
print('patch_v236_fix14 done')
