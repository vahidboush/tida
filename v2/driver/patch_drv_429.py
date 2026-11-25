#!/usr/bin/env python3
"""patch_drv_429.py — driver robustness vs the server's 60s fixed rate-limit
window (300/min general, 10/min auth; security.go allow() + main.go:543).

Evidence (23 Nov 2026): the v229/v228 cluster (64 AD drawer, 67b ablagh
sync, 70/74 logins) fails deterministically in the simple driver while the
instrumented probe passes 146/0 on the same build. The section fires
~2000 fetches in ~280s (~430/min) against a 300/min fixed window, so the
bucket IS exhausted for part of every minute (31 ratelimit.block rows in
the bad v229 run's audit; 54x429 in a probe run). The AD read that opens
the drawer 429s, and the driver's 3 retries (10s apart, ~30s span) all
fall inside the same 60s block. The lean 64b probe (no load) opens the
drawer in ~1s — the read itself is healthy.
Fix (driver only, no product change):
1. Check 64 retry (v228 + v229): after a failed drawer-open attempt, sleep
   65s before the next attempt, so the retry lands in a fresh rate-limit
   window (60s fixed + 5s margin). Only on failure; a first-try success
   costs nothing.
2. Check 67b sync waitFor: 25s (v229) / 40s (v228) -> 90s, so a
   429-blocked records pull has time to succeed after the block clears.
Idempotent: re-running reports SKIP. Fails loud on a missing/ambiguous anchor.
"""
import sys

def patch(path, reps):
    s = open(path, encoding='utf-8').read()
    for old, new, what in reps:
        n = s.count(old)
        if n == 0:
            print(f'SKIP {path} {what}: anchor not found (already applied?)')
            continue
        if n != 1:
            print(f'FATAL {path} {what}: anchor found {n}x (want 1)')
            sys.exit(1)
        s = s.replace(old, new)
        print(f'OK {path} {what}')
    open(path, 'w', encoding='utf-8').write(s)

# --- 64 retry: sleep 65s after a failed attempt (both drivers share the loop) ---
old_loop = """  let drawerOpen = { open: false, cur: '' };
  for (let _adTry = 0; _adTry < 3 && !drawerOpen.open; _adTry++) {
    await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
    await waitFor(async () => {
      const d = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
      return d.open === true;
    }, 10000, 'AD drawer opens (attempt ' + (_adTry + 1) + ')');
    drawerOpen = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '' }); })()`);
  }"""
new_loop = """  let drawerOpen = { open: false, cur: '' };
  for (let _adTry = 0; _adTry < 3 && !drawerOpen.open; _adTry++) {
    await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
    await waitFor(async () => {
      const d = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
      return d.open === true;
    }, 10000, 'AD drawer opens (attempt ' + (_adTry + 1) + ')');
    drawerOpen = await evj(`(function(){ var dr = document.getElementById('adUpdateDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '' }); })()`);
    /* v2.37-DRV429: if the read 429'd, the server's fixed 60s window blocks
       every retry inside it — the old back-to-back retries (10s apart) all
       failed. Sleep 65s after a failed attempt so the next one lands in a
       fresh window. Only on failure; a first-try success costs nothing. */
    if (!drawerOpen.open && _adTry < 2) { log('drawer still closed after attempt ' + (_adTry + 1) + '; waiting 65s for the rate-limit window to clear'); await sleep(65000); }
  }"""

patch('driver/check-v229.js', [(old_loop, new_loop, '64 retry 65s sleep')])
patch('driver/check-v228.js', [(old_loop, new_loop, '64 retry 65s sleep')])

# --- 67b sync waitFor: 25s (v229) / 40s (v228) -> 90s ---
patch('driver/check-v229.js', [
    ("  }, 25000, 'ablagh access ticket + notice synced to the client');",
     "  }, 90000, 'ablagh access ticket + notice synced to the client'); /* v2.37-DRV429: a 429-blocked records pull needs a full 60s window + a pull cycle to deliver the ticket */",
     '67b waitFor 25s -> 90s'),
])
patch('driver/check-v228.js', [
    ("  }, 40000, 'ablagh access ticket + notice synced to the client'); /* v2.37-V228FIX: 25s -> 40s (same reason) */",
     "  }, 90000, 'ablagh access ticket + notice synced to the client'); /* v2.37-DRV429: 40s -> 90s — a 429-blocked records pull needs a full 60s window + a pull cycle to deliver the ticket */",
     '67b waitFor 40s -> 90s'),
])
print('DONE patch_drv_429.py')
