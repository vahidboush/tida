#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix14 — v2.37-ABLGH-FLUSH (مرحله ۲): فلاش مستقیم رکورد کاربر پیش از POST ابلاغ.
علت ریشه‌ای (پروب driver/probe-v228-67b.js، ۲۳ نوامبر): فلاش fix13 با
v2RecordSave در ماشین سبک جواب داد (val:true در ۹۴ms، کاربر با id محلی روی
سرور نشست و تکراری ساخته نشد) ولی در ران کند v229 کاربر باز هم سروری ساخته
شد (U96cae206f1a7) — یعنی فلاش یا تایم‌اوت خورد (مهلت ۸ ثانیه زیر بار) یا
diff.needWhole بود و v2RecordSave بدون push برگشت (false). همان ران نشان داد
علت دومِ نبود اطلاع‌رسانی هم هست: وقتی یک راهبر هر دو واحد را پوشش می‌دهد
(دیتای پایلوت منحط — همه role-opها همه واحدها را می‌گیرند)، گارد samePerson
در ablagh.go:754 اطلاع‌رسانی را سرکوب می‌کند؛ فیکسچرهای 0000000001/2
(که راهبر منطقه ۱ و ۲ جدا هستند) باید روی سرور باشند — و wipe شدن‌شان با
push محلی بدون فیکسچر هم ممکن است (رفع درایوری: seed محلی فیکسچرها در چک ۵۶).
رفع: بعد از فلاش عمومی، رکورد کاربر (پیداشده با کد ملی در users) مستقیم با
یک POST /api/records (force:true, baseVersion:0 — همان الگوی خط ۳۴۶۰ قالب
برای حل تعارض) فرستاده شود؛ یک بار ری‌ترای. این مسیر به diff/establish/
needWhole وابسته نیست. هر دو فلاش best-effort و داخل try/catch‌اند.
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

rep(TPL,
    "  try { if (typeof v2RecordSave === 'function' && typeof store !== 'undefined' && store.mode === 'network' && store.online) await v2RecordSave.call(store); } catch (e) { /* flush must never block the ablagh */ }",
    "  try { if (typeof v2RecordSave === 'function' && typeof store !== 'undefined' && store.mode === 'network' && store.online) await v2RecordSave.call(store); } catch (e) { /* flush must never block the ablagh */ }\n  /* v2.37-ABLGH-FLUSH2: فلاش مستقیم رکورد کاربر — v2RecordSave زیر بار ممکن است تایم‌اوت بخورد یا با needWhole بدون push برگردد؛ این push تک‌رکوردی (force:true مثل حل تعارض) به diff وابسته نیست و با یک ری‌ترای، کاربر را حتماً پیش از POST ابلاغ روی سرور می‌نشاند. */\n  try { var _fu = (typeof users !== 'undefined') ? users.find(function (x) { return (x.nationalId || '') === nid; }) : null; if (_fu && typeof admin !== 'undefined' && admin.token) { var _fr = await aiFetchJSON('/api/records', { method: 'POST', body: JSON.stringify({ token: admin.token, force: true, records: [{ collection: 'users', id: _fu.id, data: _fu, baseVersion: 0 }] }) }, 10000); if (!_fr.ok) { await new Promise(function (res) { setTimeout(res, 500); }); await aiFetchJSON('/api/records', { method: 'POST', body: JSON.stringify({ token: admin.token, force: true, records: [{ collection: 'users', id: _fu.id, data: _fu, baseVersion: 0 }] }) }, 10000); } } } catch (e) { /* direct flush must never block the ablagh */ }",
    "ablagh-flush-direct")

print("fix14 done")
