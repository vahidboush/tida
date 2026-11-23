# patch_v236_fix12.py — v2.36: ویرایش فرم کاربر نقش سازمانی را خالی می‌کرد.
#
# ریشه (ثابت‌شده با مدرک): سید کاربران post را به‌صورت نام ذخیره کرده
# («کارشناس»، «مدیر واحد»، ...) ولی فهرست نقش‌ها (POST_SEED) با id کلید
# می‌خورد ('post-1'...'post-8'). fillPostSelect فقط وقتی گزینه را انتخاب
# می‌کرد که p.id === current باشد؛ برای مقدار نامی هیچ گزینه‌ای انتخاب
# نمی‌شد و select روی اولین گزینه («— بدون نقش سازمانی —»، مقدار خالی)
# می‌افتاد. چک «نقش سازمانی اجباری» فقط برای کاربر تازه است، پس در ویرایش
# ذخیره با post خالی رد می‌شد و نقش پاک می‌شد. مدرک: در DB بخش v2،
# U-P046 بعد از MZ17 (ویرایش فرم برای نوشتن سمت سازمانی) post='' دارد
# در حالی که سید 'کارشناس' است؛ history هم می‌گوید «پست: کارشناس ← —».
# همه ۱۰۰ کاربر سید post نامی دارند، پس هر ویرایش فرمی همین را می‌خورد.
#
# رفع: الگوی v2.28-AD-LOOKUP (عین fillOuOfficeSelects) — مقدار فعلی که در
# فهرست نیست به‌عنوان گزینه اضافه نگه داشته می‌شود تا ویرایش آن را نبلعد.
# مقدار ذخیره‌شده عوض نمی‌شود (نام همان نام می‌ماند).
#
# Idempotent: اجرای دوم صفر OK می‌دهد.
import sys

PATH = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
MARKER = 'v2.36-POSTKEEP'

old = """function fillPostSelect(sel, current) {
  if (!sel) return;
  sel.innerHTML = '<option value="">— بدون نقش سازمانی —</option>' + posts.map(p => '<option value="' + esc(p.id) + '"' + (p.id === current ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
}"""
new = """function fillPostSelect(sel, current) {
  if (!sel) return;
  /* v2.36-POSTKEEP: مقدار فعلی که در فهرست نیست (مثلاً سید: post به‌صورت نام
     «کارشناس» ذخیره شده ولی فهرست با id مثل 'post-1' کلید می‌خورد) نگه داشته
     می‌شود، وگرنه هر ویرایش فرم کاربر نقش سازمانی‌اش را خالی می‌کرد
     (MZ17 در باتری v2: پست U-P046 از «کارشناس» به خالی رفت). الگو عین
     fillOuOfficeSelects (v2.28-AD-LOOKUP). */
  var extra = (current && !posts.some(function (p) { return p.id === current; })) ? '<option value="' + esc(current) + '" selected>' + esc(current) + ' (خارج از فهرست)</option>' : '';
  sel.innerHTML = '<option value="">— بدون نقش سازمانی —</option>' + posts.map(p => '<option value="' + esc(p.id) + '"' + (p.id === current ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + extra;
}"""

t = open(PATH, encoding='utf-8').read()
if new in t:
    print('SKIP (already applied): fillPostSelect POSTKEEP')
else:
    if old not in t:
        print('FAIL: anchor not found: fillPostSelect')
        sys.exit(1)
    t = t.replace(old, new, 1)
    open(PATH, 'w', encoding='utf-8').write(t)
    print('OK: fillPostSelect POSTKEEP')
print('patch_v236_fix12 done')
