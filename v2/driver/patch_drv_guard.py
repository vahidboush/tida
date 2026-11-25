#!/usr/bin/env python3
"""Null-guard per-type/per-item clicks after V228/V229-99b (driver-only fix).

Root cause (v229 clean run, 23 Nov 2026): when check 99 fails (the new type
was never created — itself a downstream symptom of the failed 74 sup
re-login, supOnly() false so the type dialog never opens), the cleanup code
does `document.querySelector('[data-ntedit="..."]').click()` on an element
that does not exist -> null.click() throws inside the page -> executeJavaScript
rejects -> run() dies -> checks 100-146 never run. The same pattern exists
in check-v228.js (and for [data-ntdel] / [data-diedit] buttons).

Fix: each such click first checks the element exists and returns 'no-el'
instead of throwing, so the downstream checks fail cleanly (rename/delete
never happened) and the section continues. No product code is touched.
Idempotent: re-running reports SKIP for every already-guarded line.
"""
import sys

JOBS = {
    'driver/check-v229.js': [
        ("await ev(`(function(){ document.querySelector('[data-ntedit=\"تست نوع تازه\"]').click(); return 'ok'; })()`);",
         "await ev(`(function(){ var b=document.querySelector('[data-ntedit=\"تست نوع تازه\"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD: type may not exist when 99 failed — never null.click() */"),
        ("await ev(`(function(){ document.querySelector('[data-ntdel=\"تست نوع بازنام\"]').click(); return 'ok'; })()`);",
         "await ev(`(function(){ var b=document.querySelector('[data-ntdel=\"تست نوع بازنام\"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD */"),
        ("document.querySelector('[data-ntdel=\"نوع بی‌استفاده\"]').click();",
         "var _db=document.querySelector('[data-ntdel=\"نوع بی‌استفاده\"]'); if(_db) _db.click(); /* v2.37-DRV-GUARD */"),
        ("await ev(`(function(){ document.querySelector('[data-diedit=\"دستگاه تست تازه\"]').click(); return 'ok'; })()`);",
         "await ev(`(function(){ var b=document.querySelector('[data-diedit=\"دستگاه تست تازه\"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD */"),
    ],
    'driver/check-v228.js': [
        ("await ev(`(function(){ document.querySelector('[data-ntedit=\"تست نوع تازه\"]').click(); return 'ok'; })()`);",
         "await ev(`(function(){ var b=document.querySelector('[data-ntedit=\"تست نوع تازه\"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD: type may not exist when 99 failed — never null.click() */"),
        ("await ev(`(function(){ document.querySelector('[data-ntdel=\"تست نوع بازنام\"]').click(); return 'ok'; })()`);",
         "await ev(`(function(){ var b=document.querySelector('[data-ntdel=\"تست نوع بازنام\"]'); if(!b) return 'no-el'; b.click(); return 'ok'; })()`); /* v2.37-DRV-GUARD */"),
        ("document.querySelector('[data-ntdel=\"نوع بی‌استفاده\"]').click();",
         "var _db=document.querySelector('[data-ntdel=\"نوع بی‌استفاده\"]'); if(_db) _db.click(); /* v2.37-DRV-GUARD */"),
    ],
}

for path, reps in JOBS.items():
    s = open(path, encoding='utf-8').read()
    for old, new in reps:
        n = s.count(old)
        if n == 0:
            if new.split('/*')[0].strip()[:60] in s or 'v2.37-DRV-GUARD' in s and old[:40] not in s:
                print(f'SKIP {path}: already guarded (or anchor gone): {old[:60]!r}')
                continue
            print(f'FATAL {path}: anchor not found: {old[:80]!r}')
            sys.exit(1)
        if n != 1:
            print(f'FATAL {path}: anchor found {n}x (want 1): {old[:80]!r}')
            sys.exit(1)
        s = s.replace(old, new)
        print(f'OK {path}: guarded {old[:60]!r}')
    open(path, 'w', encoding='utf-8').write(s)
print('DONE')
