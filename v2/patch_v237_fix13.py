#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix13 — v2.37-ABLGH-FLUSH: رفع مسابقه ثبت ابلاغ روی کاربر تازه‌ساخته.
علت ریشه‌ای (تریاژ V228-67b، ۲۳ نوامبر): کاربر با createUserViaUI ساخته می‌شود
و ابلاغ ~۲ تا ۴ ثانیه بعد POST می‌شود — رکورد کاربر هنوز فقط محلی است (push
رکوردها روی زنجیره save/async و تیک ۵ ثانیه‌ای سوار است و زیر بار ماشین کند
عقب می‌افتد). سرور در ablagh.go کاربر را با کد ملی پیدا نمی‌کند، خودش یکی با
id سروری تازه می‌سازد (U + ۱۲ hex — مدرک DB: U6de4b6ef2460) و createdUser=true
می‌شود؛ پس (۱) تیکت دسترسی به requesterId سروری می‌خورد و فیلتر کلاینت
(بر اساس id محلی) آن را نمی‌بیند، (۲) اطلاع‌رسانی انتقال ساخته نمی‌شود
(شرط !createdUser در ablagh.go:758)، (۳) بعداً رکورد محلی هم به سرور می‌رسد
و دو کاربر با یک کد ملی می‌ماند. مدرک: در DB ران خراب، ابلاغ 228-ROUTE-1
فقط یک تیکت دارد (access a05) و صفر transfer-notice.
رفع: در saveAblagh پیش از POST، رکوردهای معلق را با v2RecordSave.flush کن
(فقط diff، بدون whole-state) تا کاربر اول روی سرور بنشیند؛ best-effort و
داخل try/catch تا فلاش ناموفق هرگز ابلاغ را سد نکند.
idempotent: اجرای دوم SKIP می‌خورد.
"""
import pathlib, sys

TPL = pathlib.Path("work/template-v2.html")

def rep(path, old, new, tag):
    t = path.read_text(encoding="utf-8")
    n = t.count(old)
    if n == 0:
        print("SKIP " + tag + " (anchor missing)")
        return False
    if n > 1:
        print("FAIL " + tag + " (anchor x" + str(n) + ")")
        sys.exit(1)
    if new in t:
        print("SKIP " + tag + " (already applied)")
        return False
    path.write_text(t.replace(old, new, 1), encoding="utf-8")
    print("OK " + tag)
    return True

# --- ۱) فلاش رکوردها پیش از POST ابلاغ ---
rep(TPL,
    "  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses, employmentType: _abEmpType }) }, 10000); /* v2.30-EMPTYPE */",
    "  /* v2.37-ABLGH-FLUSH: پیش از POST ابلاغ، رکوردهای معلق (از جمله کاربر تازه‌ساخته) را به سرور بفرست — وگرنه سرور کاربر را نمی‌شناسد و خودش یکی با id تازه می‌سازد (کاربر تکراری با همان کد ملی؛ تیکت به id سروری می‌خورد و اطلاع‌رسانی انتقال ساخته نمی‌شود). best-effort: فلاش ناموفق ابلاغ را سد نمی‌کند. */\n  try { if (typeof v2RecordSave === 'function' && typeof store !== 'undefined' && store.mode === 'network' && store.online) await v2RecordSave.call(store); } catch (e) { /* flush must never block the ablagh */ }\n  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses, employmentType: _abEmpType }) }, 10000); /* v2.30-EMPTYPE */",
    "ablagh-flush")

# --- ۲) مارکر HTML (مینیفایر کامنت JS را می‌برد) ---
rep(TPL,
    '<aside id="ablaghDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="ablaghDrawerTitle"><!--v2.37-ABLGH-OPT--><!--v2.37-ABLGH-OPT2-->',
    '<aside id="ablaghDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="ablaghDrawerTitle"><!--v2.37-ABLGH-OPT--><!--v2.37-ABLGH-OPT2--><!--v2.37-ABLGH-FLUSH-->',
    "ablagh-flush-marker")

print("fix13 done")
