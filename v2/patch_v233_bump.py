#!/usr/bin/env python3
# patch_v233_bump.py — v2.33: version bump 2.32 -> 2.33 (template + Go + build asserts + driver version asserts).
# مارکر: v2.33-BUMP. Idempotent: هر جایگذاری فقط وقتی انجام می‌شود که متن قدیمی هنوز هست؛ اجرای دوم صفر OK می‌دهد.
import re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
def rep(path, old, new, must=True):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if old not in t:
        if new in t:
            print(f'skip {path}: already applied: {old[:60]!r}')
            return 0
        if must:
            print(f'FAIL {path}: anchor not found: {old[:80]!r}')
            sys.exit(1)
        print(f'skip {path}: already bumped: {old[:60]!r}')
        return 0
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:60]!r} -> {new[:60]!r}')
    return 1

n = 0
# --- قالب: فقط سه نقطه زنده؛ کامنت‌های تاریخی /*v2.32*/ می‌مانند ---
n += rep('work/template-v2.html', '<div class="side-ver">v2.32 • شبکه‌ای</div>', '<div class="side-ver">v2.33 • شبکه‌ای</div>')
n += rep('work/template-v2.html', 'شهرداری اراک — v2.32 • <span id="footStats">', 'شهرداری اراک — v2.33 • <span id="footStats">')
n += rep('work/template-v2.html', "const APP_VERSION = '2.32'; /*v2.32*/", "const APP_VERSION = '2.33'; /*v2.33*/")
# --- سرور Go ---
n += rep('work/main.go', 'const appVersion = "2.32" /*v2.32*/', 'const appVersion = "2.33" /*v2.33*/')
n += rep('work/webserver_v221_test.go', 'if got.AppVersion != "2.32" { // v2.32: version bump', 'if got.AppVersion != "2.33" { // v2.33: version bump')
n += rep('work/webserver_v221_test.go', 't.Fatalf("health appVersion: want 2.32, got %q", got.AppVersion)', 't.Fatalf("health appVersion: want 2.33, got %q", got.AppVersion)')
# --- assertهای build_v2.py ---
n += rep('build_v2.py', "assert 'v2.32 • شبکه‌ای' in tpl  # v2.32", "assert 'v2.33 • شبکه‌ای' in tpl  # v2.33")
n += rep('build_v2.py', '''assert "const APP_VERSION = '2.32';" in tpl  # v2.32''', '''assert "const APP_VERSION = '2.33';" in tpl  # v2.33''')

# --- درایورها: فقط مقدارهای نسخه در خط‌های check( ---
# جایگذاری‌های لفظی به‌ترتیب (طولانی‌تر اول)؛ توضیح‌های تاریخی مثل
# «(v2.32 §2(د)» کوتیشن بسته بعد از 2.32 ندارند و دست نمی‌خورند.
LITS = [
    ("'v2.32 • شبکه‌ای'", "'v2.33 • شبکه‌ای'"),
    ('"v2.32 • شبکه‌ای"', '"v2.33 • شبکه‌ای"'),
    ('APP_VERSION="2.32"', 'APP_VERSION="2.33"'),
    ("APP_VERSION='2.32'", "APP_VERSION='2.33'"),
    ("'v2.32'", "'v2.33'"),
    ('"v2.32"', '"v2.33"'),
    ("'2.32'", "'2.33'"),
    ('"2.32"', '"2.33"'),
]
changed = 0
for f in sorted((ROOT / 'driver').glob('check-v*.js')):
    lines = f.read_text(encoding='utf-8').splitlines(keepends=True)
    out = []
    for ln in lines:
        if 'check(' in ln and '2.32' in ln:
            new = ln
            for a, b in LITS:
                new = new.replace(a, b)
            if new != ln:
                changed += 1
            out.append(new)
        else:
            out.append(ln)
    f.write_text(''.join(out), encoding='utf-8')
print(f'driver assert lines changed: {changed}')
print(f'TOTAL replacements: {n} + drivers {changed} (marker v2.33-BUMP)')
