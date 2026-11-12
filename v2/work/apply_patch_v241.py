#!/usr/bin/env python3
"""Patch v2.4.1 — renames + guest fixes. Anchor-based, idempotent, fail-loud.

Scope (only these three changes, per task):
  1) Official app name -> «سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای»
     (header/logo, <title>, footer, login dialog, print headers, book cover,
     portal title/subtitle). Org subtitle stays where it is.
     NOT changed: sidebar section label «پایگاه دانش» (knowledge-section
     grouping, not the app name), code comments, test-fixture names.
  2) Feature «میزیتو» -> «میزکار» in visible UI strings only.
     Code identifiers (view id `mizito`, element ids, comments) untouched.
     Guide: only in-app-view references change; references to the real
     external Mizito platform stay «میزیتو».
  3) Guest: hide «+ وظیفه تازه» button in guest view; exclude R-GUEST from
     the three manual ticket-assignee dropdowns (filter/form/detail).

Usage: python3 apply_patch_v241.py
Exits non-zero on any anchor mismatch. Re-running is safe (skips applied).
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'
GUIDE = U / 'mizito-guide' / 'guide-fa.html'

NEW_NAME = 'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای'
OLD_TITLE = 'پایگاه دانش راهبر سیستم سازمان فناوری اطلاعات و ارتباطات شهرداری اراک'

# (path, old, new, expected_count)
REPS = [
    # ---- 1) app name: template ----
    (WORK / 'template-v2.html',
     f'<title>{OLD_TITLE}</title>',
     f'<title>{NEW_NAME} — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</title>', 1),
    (WORK / 'template-v2.html',
     'پایگاه دانش راهبر سیستم <small>شهرداری اراک</small>',
     f'{NEW_NAME} <small>شهرداری اراک</small>', 1),
    (WORK / 'template-v2.html',
     '<div class="side-ver">v2.4 • شبکه‌ای</div>',
     '<div class="side-ver">v2.4.1 • شبکه‌ای</div>', 1),
    (WORK / 'template-v2.html',
     f'{OLD_TITLE} — v2.4 • ',
     f'{NEW_NAME} — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک — v2.4.1 • ', 1),
    (WORK / 'template-v2.html',
     "openLoginDialog('ورود به پایگاه دانش', null, 'op');",
     f"openLoginDialog('ورود به {NEW_NAME}', null, 'op');", 1),
    (WORK / 'template-v2.html',
     '<h2>گزارش یکپارچه — پایگاه دانش راهبر سیستم</h2>',
     f'<h2>گزارش یکپارچه — {NEW_NAME}</h2>', 1),
    (WORK / 'template-v2.html',
     '<div class="pcl-app">پایگاه دانش راهبر سیستم — شهرداری اراک</div>',
     f'<div class="pcl-app">{NEW_NAME} — شهرداری اراک</div>', 1),
    (WORK / 'template-v2.html',
     f'<div class="bc-title">{OLD_TITLE}</div>',
     f'<div class="bc-title">{NEW_NAME}</div>', 1),
    # ---- 2) Mizito -> Mizkar: visible strings, template ----
    (WORK / 'template-v2.html',
     '<span class="lbl">میزیتو</span>',
     '<span class="lbl">میزکار</span>', 1),
    (WORK / 'template-v2.html',
     '<h2>میزیتو</h2>',
     '<h2>میزکار</h2>', 1),
    (WORK / 'template-v2.html',
     'برد مدیریت پروژه و وظیفه — مثل میزیتو، ولی کاملاً داخل خود اپ؛',
     'برد مدیریت پروژه و وظیفه — میزکار شما، کاملاً داخل خود اپ؛', 1),
    (WORK / 'template-v2.html',
     "mizito: ['میزیتو', 'خانه / میزیتو'], /*v2.3: Mizito*/",
     "mizito: ['میزکار', 'خانه / میزکار'], /*v2.3: Mizito*/", 1),
    # ---- 3) guest: R-GUEST out of the three manual ticket-assignee dropdowns ----
    (WORK / 'template-v2.html',
     '\'<option value="">همه مسئول‌ها</option>\' + admin.roster.map(',
     '\'<option value="">همه مسئول‌ها</option>\' + admin.roster.filter(r => (r.roleId || \'\') !== \'role-guest\').map(', 1),
    (WORK / 'template-v2.html',
     '\'<option value="">— خودکار —</option>\' + admin.roster.map(',
     '\'<option value="">— خودکار —</option>\' + admin.roster.filter(r => (r.roleId || \'\') !== \'role-guest\').map(', 1),
    (WORK / 'template-v2.html',
     '<option value="">— بدون مسئول —</option>\' + admin.roster.map(',
     '<option value="">— بدون مسئول —</option>\' + admin.roster.filter(r => (r.roleId || \'\') !== \'role-guest\').map(', 1),
    # ---- 1) app name: v2-client.js (same login string as template) ----
    (WORK / 'v2-client.js',
     "openLoginDialog('ورود به پایگاه دانش', null, 'op');",
     f"openLoginDialog('ورود به {NEW_NAME}', null, 'op');", 1),
    # ---- 1) app name: portal ----
    (WORK / 'portal.html',
     '<title>پورتال تیکت کارمندان — پایگاه دانش راهبر سیستم</title>',
     f'<title>پورتال تیکت کارمندان — {NEW_NAME}</title>', 1),
    (WORK / 'portal.html',
     f'<p>پایگاه دانش راهبر سیستم — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</p>',
     f'<p>{NEW_NAME} — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</p>', 1),
    # ---- version assert in build script ----
    (U / 'build_v2.py',
     "assert 'v2.4 • شبکه‌ای' in tpl",
     "assert 'v2.4.1 • شبکه‌ای' in tpl", 1),
    # ---- guide: app name + in-app-view references only ----
    (GUIDE,
     '<title>راهنمای پایگاه دانش — بخش میزیتو و قابلیت‌های تازه (فاز ۱، v2.4)</title>',
     f'<title>راهنمای {NEW_NAME} — بخش میزکار و قابلیت‌های تازه (فاز ۱، v2.4.1)</title>', 1),
    (GUIDE,
     '<h1>راهنمای پایگاه دانش<br>بخش میزیتو و قابلیت‌های تازه</h1>',
     f'<h1>راهنمای {NEW_NAME}<br>بخش میزکار و قابلیت‌های تازه</h1>', 1),
    (GUIDE,
     '<div class="sub">فاز ۱ — نسخه v2.4<br>',
     '<div class="sub">فاز ۱ — نسخه v2.4.1<br>', 1),
    (GUIDE,
     '<tr><th>نسخه اپ</th><td>v2.4 (فاز ۱ انتقال قابلیت‌های میزیتو — تحویل ۱۱ نوامبر ۲۰۲۶)</td></tr>',
     '<tr><th>نسخه اپ</th><td>v2.4.1 (فاز ۱ انتقال قابلیت‌های میزیتو — تحویل ۱۱ نوامبر ۲۰۲۶؛ تغییر نام‌ها در v2.4.1)</td></tr>', 1),
    (GUIDE,
     'داخل خود اپ پایگاه دانش',
     'داخل خود اپ', 1),
    (GUIDE,
     'برد «میزیتو» که از نسخه v2.3 در اپ بود',
     'برد «میزکار» که از نسخه v2.3 در اپ بود', 1),
    (GUIDE, 'نمای «میزیتو»', 'نمای «میزکار»', 4),
    (GUIDE, 'نمای میزیتو', 'نمای میزکار', 3),
    (GUIDE, 'به میزیتو دسترسی دارند', 'به میزکار دسترسی دارند', 1),
    (GUIDE, 'بخش «میزیتو»', 'بخش «میزکار»', 1),
    (GUIDE, 'در منو فقط «میزیتو» را می‌بیند', 'در منو فقط «میزکار» را می‌بیند', 1),
]

# Insert-after (guest button hide, right after the project-add visibility line)
INSERT_ANCHOR = ("document.getElementById('mzProjectAddBtn').style.display = canCreateProject() ? '' : 'none';"
                 " /*v2.4: guest/sw cannot create projects */")
INSERT_LINE = ("document.getElementById('mzTaskAddBtn').style.display = (admin.roleId === 'role-guest') ? 'none' : '';"
               " /*v2.4.1: guest cannot create tasks — server rejects, hide the button */")


def main():
    failed = 0
    applied = 0
    skipped = 0
    for path, old, new, count in REPS:
        text = pathlib.Path(path).read_text(encoding='utf-8')
        n_old = text.count(old)
        n_new = text.count(new)
        if n_old == 0 and n_new >= 1:
            print(f'SKIP (already applied): {path.name}: {old[:50]!r}')
            skipped += 1
            continue
        if n_old != count:
            print(f'FAIL: {path.name}: anchor count {n_old} != {count}: {old[:70]!r}')
            failed += 1
            continue
        if n_new:
            print(f'WARN: {path.name}: new string already present {n_new}x (old still present too): {new[:50]!r}')
        pathlib.Path(path).write_text(text.replace(old, new), encoding='utf-8')
        print(f'OK: {path.name}: {old[:50]!r} -> {new[:50]!r}')
        applied += 1
    # insert-after
    p = WORK / 'template-v2.html'
    text = p.read_text(encoding='utf-8')
    if INSERT_LINE in text:
        print('SKIP (already applied): mzTaskAddBtn hide')
        skipped += 1
    elif text.count(INSERT_ANCHOR) != 1:
        print(f'FAIL: insert anchor count {text.count(INSERT_ANCHOR)} != 1')
        failed += 1
    else:
        p.write_text(text.replace(INSERT_ANCHOR, INSERT_ANCHOR + '\n  ' + INSERT_LINE), encoding='utf-8')
        print('OK: inserted mzTaskAddBtn guest hide after mzProjectAddBtn line')
        applied += 1
    print(f'applied={applied} skipped={skipped} failed={failed}')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
