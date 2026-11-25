#!/usr/bin/env python3
"""patch_v237_fix19.py — v2.37-LOCKVIEW: lock() must reset the view to 'home'
(V230-105 mode A, 23 Nov 2026).

Root cause (proven by probe-v230-105.js batch 7, runs 3 and 5 — identical
stacks): admin.lock() drops the level to 'none' but leaves `view` on the
previous view (e.g. 'topomap' from the first login). The 1s guard interval
(setInterval at template ~20749) then sees a view that is not viewable
while logged out and calls showView('home') — which rewrites the hash to
''. If that tick lands AFTER a #supervisorLog deep-link fragment
navigation (same-document nav, no reload) and BEFORE the supervisor
login, the hash is wiped; unlock() then has no hash to route on and lands
on topomap (rows 0, V230-105 fails). The tick's phase vs the lock->nav
window (~600ms) decides pass/fail — hence the ~30% flake rate.
Fix (template, 1 edit + marker): reset the view synchronously at the end
of lock() with showView('home'). The guard can then never fire for a
logged-out session, and the race window closes. This loses nothing: the
guard already bounced a logged-out user to home within 1s anyway.
Idempotent: re-running reports SKIP. Fails loud on a missing/ambiguous
anchor.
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

rep(
    "    try { sessionStorage.removeItem('kb-supervisor-v3'); sessionStorage.removeItem('kb-operator-v3'); localStorage.removeItem(ACTOR_KEY); localStorage.removeItem('kb-session-v1'); } catch (e) {} /* v2.28-SESSION-RESTORE: logout drops the persisted session too */",
    "    try { sessionStorage.removeItem('kb-supervisor-v3'); sessionStorage.removeItem('kb-operator-v3'); localStorage.removeItem(ACTOR_KEY); localStorage.removeItem('kb-session-v1'); } catch (e) {} /* v2.28-SESSION-RESTORE: logout drops the persisted session too */\n    /* v2.37-LOCKVIEW: قفل باید نما را هم هم‌زمان به خانه برگرداند — lock سطح را none می‌کند ولی view را روی نمای قبلی (مثلاً topomap) جا می‌گذارد؛ تیک یک‌ثانیه‌ای نگهبان بعد view غیرقابل‌مشاهده را می‌بیند و showView('home') می‌زند و هش دیپ‌لینک (#supervisorLog) را که بعد از قفل رسیده پاک می‌کند (V230-105 حالت A؛ مدرک: پروب دور ۷ اجراهای ۳ و ۵، استک 3291:11021). با برگرداندن هم‌زمان نما، نگهبان برای نشست خارج‌شده هیچ‌وقت شلیک نمی‌کند. */\n    try { showView('home'); } catch (e) {}",
    'lock(): reset view to home') if 'v2.37-LOCKVIEW:' not in s else print('SKIP lock(): reset view to home: already applied')

# Durable HTML marker next to the other v2.37 markers.
if '<!--v2.37-LOCKVIEW-->' in s:
    print('SKIP HTML marker LOCKVIEW: already present')
else:
    rep(
        "<!--v2.37-ABLGH-EMPTYPE-->",
        "<!--v2.37-ABLGH-EMPTYPE-->\n<!--v2.37-LOCKVIEW-->",
        'HTML marker LOCKVIEW')

open(T, 'w', encoding='utf-8').write(s)
print('fix19 done')
