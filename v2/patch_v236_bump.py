# -*- coding: utf-8 -*-
"""v2.36 — بامپ نسخه: APP_VERSION قالب + assertهای build_v2.py + تست Go +
بامپ assertهای نسخه جاری در درایورها (الگوی bump_v232_drivers.py).

قفل AD خودکار برمی‌گردد: adWritesLocked در ad.go وقتی SafetyLockVersion
(2.35) با appVersion تازه (2.36) فرق کند قفل را روشن می‌داند — کد تازه لازم نیست.
اجرا:  python3 patch_v236_bump.py
"""
import glob
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'
B = W / 'build_v2.py'
G = W / 'work' / 'webserver_v221_test.go'

def rep(path, old, new):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    if t.count(old) != 1:
        raise SystemExit('FAIL %s: anchor count %d != 1: %r' % (path.name, t.count(old), old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1

def main():
    n = 0
    n += rep(T, "const APP_VERSION = '2.35'; /*v2.35*/",
              "const APP_VERSION = '2.36'; /*v2.36*/")
    n += rep(T, '<div class="side-ver">v2.35 • شبکه‌ای</div>',
              '<div class="side-ver">v2.36 • شبکه‌ای</div>')
    n += rep(T, 'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک — v2.35 • <span id="footStats"></span>',
              'سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک — v2.36 • <span id="footStats"></span>')
    n += rep(B, "assert 'v2.35 • شبکه‌ای' in tpl  # v2.35",
              "assert 'v2.36 • شبکه‌ای' in tpl  # v2.36")
    n += rep(B, 'assert "const APP_VERSION = \'2.35\';" in tpl  # v2.35 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).',
              'assert "const APP_VERSION = \'2.36\';" in tpl  # v2.36 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).')
    n += rep(G, 'if got.AppVersion != "2.35" { // v2.35: version bump\n\t\tt.Fatalf("health appVersion: want 2.35, got %q", got.AppVersion)',
              'if got.AppVersion != "2.36" { // v2.36: version bump\n\t\tt.Fatalf("health appVersion: want 2.36, got %q", got.AppVersion)')
    # ---- درایورها: فقط الگوهایی که نسخه جاری را assert می‌کنند ----
    pairs = [
        ("indexOf('v2.35')", "indexOf('v2.36')"),
        ('indexOf("v2.35")', 'indexOf("v2.36")'),
        ("indexOf('2.35')", "indexOf('2.36')"),
        ('indexOf("2.35")', 'indexOf("2.36")'),
        ("appVersion === '2.35'", "appVersion === '2.36'"),
        ("appVersion:'2.35'", "appVersion:'2.36'"),
        ("'v2.35 • شبکه‌ای'", "'v2.36 • شبکه‌ای'"),
        ('APP_VERSION=\\"2.35\\"', 'APP_VERSION=\\"2.36\\"'),
        ('APP_VERSION="2.35"', 'APP_VERSION="2.36"'),
        ('footer shows v2.35', 'footer shows v2.36'),
        ('footer + sidebar show v2.35', 'footer + sidebar show v2.36'),
        ('built HTML shows v2.35', 'built HTML shows v2.36'),
        ('/api/health returns appVersion 2.35', '/api/health returns appVersion 2.36'),
        ('update banner stays off for appVersion 2.35', 'update banner stays off for appVersion 2.36'),
        ('login page footer shows v2.35', 'login page footer shows v2.36'),
        ('footer version v2.35', 'footer version v2.36'),
        ('side version is v2.35', 'side version is v2.36'),
        ('footer has new name + v2.35', 'footer has new name + v2.36'),
        ('side version v2.35', 'side version v2.36'),
    ]
    total = 0
    for path in sorted(glob.glob(str(W / 'driver' / '*.js'))):
        with open(path, encoding='utf-8') as f:
            text = f.read()
        c = 0
        for old, new in pairs:
            k = text.count(old)
            if k:
                text = text.replace(old, new)
                c += k
        if c:
            Path(path).write_text(text, encoding='utf-8')
            print('%-32s %d' % (Path(path).name, c))
            total += c
    print('driver total replaced:', total)
    print('--- remaining 2.35 lines (must all be historical) ---')
    for path in sorted(glob.glob(str(W / 'driver' / '*.js'))):
        with open(path, encoding='utf-8') as f:
            for i, line in enumerate(f, 1):
                if '2.35' in line:
                    print('%s:%d: %s' % (Path(path).name, i, line.rstrip()[:160]))
    print('patch_v236_bump: %d OK' % n)
    return 0

if __name__ == '__main__':
    sys.exit(main())
