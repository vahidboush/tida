#!/usr/bin/env python3
# patch_v235_fix3.py — موک Ollama را با ۹ دسته سامانه قدیمی (v2.35-CATS) هم‌خوان می‌کند.
# علت: ai.go پرامپت تریاژ را از دسته‌های زنده state می‌سازد و پاسخ مدل با نام/شناسه
# کهنه را «bad model reply» رد می‌کند (V25-18، V29-16/17، visual-v25) — موک باید
# نام‌های تازه (با فاصله، بدون نیم‌فاصله) و شناسه‌های تازه را برگرداند. لایه درست:
# موک زیرساخت تست است، نه محصول. Idempotent مثل patch_v235.py.
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
ZW = "\u200c"  # نیم‌فاصله — در رشته‌های کهنه موک هست

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {path}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:70]!r} -> ...')
    return 1

n = 0
M = 'work/mock_ollama.py'

# --- کامنت راهنمای جدول کلیدواژه ---
n += rep(M,
"# Triage keywords (title+desc): پرینتر/چاپ/پرینت -> سخت" + ZW + "افزار,\n"
"# شبکه/اینترنت/وای‌فای -> شبکه, نرم" + ZW + "افزار/سامانه/ویندوز/ورود -> نرم" + ZW + "افزار,\n"
"# دسترسی -> دسترسی, امنیت/هک -> امنیت, else سخت" + ZW + "افزار.",
"# Triage keywords (title+desc): پرینتر/چاپ/پرینت -> سخت افزار,\n"
"# شبکه/اینترنت/وای‌فای -> شبکه, نرم‌افزار/سامانه/ویندوز/ورود/امنیت -> نرم افزار,\n"
"# دسترسی -> سامان شهر, else سخت افزار. (v2.35-MOCK: نام‌ها عین سید v2.35)")

# --- جدول دسته‌ها: نام‌های تازه؛ دسترسی -> سامان شهر، امنیت -> نرم افزار ---
n += rep(M,
'    ("سخت' + ZW + 'افزار", ["پرینتر", "چاپ", "پرینت", "لپ' + ZW + 'تاپ", "مانیتور", "کیبورد", "موس"]),',
'    ("سخت افزار", ["پرینتر", "چاپ", "پرینت", "لپ‌تاپ", "مانیتور", "کیبورد", "موس"]),  # v2.35-MOCK')
n += rep(M,
'    ("نرم' + ZW + 'افزار", ["نرم' + ZW + 'افزار", "نرم افزار", "سامانه", "ویندوز", "ورود", "لاگین", "برنامه"]),',
'    ("نرم افزار", ["نرم‌افزار", "نرم افزار", "سامانه", "ویندوز", "ورود", "لاگین", "برنامه", "امنیت", "هک", "ویروس", "بدافزار"]),  # v2.35-MOCK: امنیت هم اینجا (آنتی ویروس زیر نرم افزار است)')
n += rep(M,
'    ("دسترسی", ["دسترسی", "یوزر", "رمز عبور"]),',
'    ("سامان شهر", ["دسترسی", "یوزر", "رمز عبور"]),  # v2.35-MOCK: حساب کاربری زیر سامان شهر است')
_p = ROOT / M
_t = _p.read_text(encoding='utf-8')
_old = '    ("امنیت", ["امنیت", "هک", "ویروس", "بدافزار"]),\n'
if _old not in _t:
    print('skip work/mock_ollama.py: امنیت row already gone')
else:
    _p.write_text(_t.replace(_old, '', 1), encoding='utf-8')
    print('OK work/mock_ollama.py: stale امنیت row removed (keywords now under نرم افزار)')
    n += 1

# --- مقدار پیش‌فرض ---
n += rep(M,
'    return "سخت' + ZW + 'افزار"',
'    return "سخت افزار"  # v2.35-MOCK')

# --- نگاشت ticket.create: شناسه‌های تازه ---
n += rep(M,
'        cat = {"سخت' + ZW + 'افزار": "tc-hw", "شبکه": "tc-net", "نرم' + ZW + 'افزار": "tc-sw",\n'
'               "دسترسی": "tc-acc", "امنیت": "tc-sec", "سامانه' + ZW + 'های شهرداری": "tc-sys"}[',
'        # v2.35-MOCK: شناسه‌های دسته با ۹ دسته سامانه قدیمی (v2.35-CATS).\n'
'        cat = {"سخت افزار": "tc-hardware", "شبکه": "tc-network", "نرم افزار": "tc-software",\n'
'               "سامان شهر": "tc-saman"}[')

print(f'TOTAL fix3: {n} (marker v2.35-MOCK)')
