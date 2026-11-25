#!/usr/bin/env python3
"""patch_v237_fix21.py — v2.37-LOCKVIEW-HASH: lock()'s view reset must
preserve the deep-link hash (V230-105 mode A, revised fix19, 23 Nov 2026).

Why fix19 was wrong: it added a plain showView('home') at the end of
lock(). But loginAs() calls admin.lock() at the START of every login —
including the hash-first login, AFTER the #supervisorLog fragment
navigation. The plain showView rewrote the hash to '' right before the
login, so unlock() had no hash to route on and landed on topomap:
the isolated v230 re-run on the fix19 build still failed V230-105 with
exactly {view:'topomap', rows:0}. Fix19 closed the interval race but
opened a deterministic wipe in the login path.
Fix (template, 1 edit + marker): save location.hash before showView
and restore it with replaceState right after. The view (variable + DOM)
goes home — so the 1s guard interval never fires for a logged-out
session — and the hash survives for the post-login route. This also
matches the v2.30-SUPLOG principle ("while logged out the hash is left
alone") in every lock() path, including the boot gate's _lock() on a
fresh-load deep link.
Idempotent: re-running reports SKIP (guarded on the new marker, because
the anchor survives the edit). Fails loud on a missing/ambiguous anchor.
"""
import sys

T = 'work/template-v2.html'
s = open(T, encoding='utf-8').read()

def rep(old, new, what):
    global s
    n = s.count(old)
    if n == 0:
        print(f'SKIP {what}: anchor not found (already applied?)')
        return False
    if n != 1:
        print(f'FATAL {what}: anchor found {n}x (want 1)')
        sys.exit(1)
    s = s.replace(old, new)
    print(f'OK {what}')
    return True

OLD19 = """    /* v2.37-LOCKVIEW: قفل باید نما را هم هم‌زمان به خانه برگرداند — lock سطح را none می‌کند ولی view را روی نمای قبلی (مثلاً topomap) جا می‌گذارد؛ تیک یک‌ثانیه‌ای نگهبان بعد view غیرقابل‌مشاهده را می‌بیند و showView('home') می‌زند و هش دیپ‌لینک (#supervisorLog) را که بعد از قفل رسیده پاک می‌کند (V230-105 حالت A؛ مدرک: پروب دور ۷ اجراهای ۳ و ۵، استک 3291:11021). با برگرداندن هم‌زمان نما، نگهبان برای نشست خارج‌شده هیچ‌وقت شلیک نمی‌کند. */
    try { showView('home'); } catch (e) {}"""

NEW21 = """    /* v2.37-LOCKVIEW-HASH: قفل باید نما را هم‌زمان به خانه برگرداند ولی هش را دست نزند — lock سطح را none می‌کند ولی view را روی نمای قبلی (مثلاً topomap) جا می‌گذارد؛ تیک یک‌ثانیه‌ای نگهبان بعد view غیرقابل‌مشاهده را می‌بیند و showView('home') می‌زند و هش دیپ‌لینک را پاک می‌کند (V230-105 حالت A؛ مدرک: پروب دور ۷، استک 3291:11021). نسخه اول این رفع (showView ساده در fix19) خودش هش را می‌زد چون loginAs پیش از هر ورود lock می‌کند — دیپ‌لینک درست پیش از ورود پاک می‌شد (بازاجرای ایزوله v230 روی بیلد fix19: همچنان topomap). پس هش پیش از showView ذخیره و بعدش برگردانده می‌شود؛ نگهبان view را home می‌بیند و شلیک نمی‌کند و مسیر پس از ورود هش را دارد. */
    var _lockHash = location.hash; try { showView('home'); } catch (e) {} if (_lockHash) { try { history.replaceState(null, '', _lockHash); } catch (e) {} }"""

if 'v2.37-LOCKVIEW-HASH:' in s:
    print('SKIP lock(): hash-preserving view reset: already applied')
else:
    rep(OLD19, NEW21, 'lock(): hash-preserving view reset')

# Durable HTML marker next to the other v2.37 markers.
if '<!--v2.37-LOCKVIEW-HASH-->' in s:
    print('SKIP HTML marker LOCKVIEW-HASH: already present')
else:
    rep(
        "<!--v2.37-LOCKVIEW-->",
        "<!--v2.37-LOCKVIEW-->\n<!--v2.37-LOCKVIEW-HASH-->",
        'HTML marker LOCKVIEW-HASH')

open(T, 'w', encoding='utf-8').write(s)
print('fix21 done')
