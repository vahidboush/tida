#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix8.py — v2.38 version-assert sweep (battery full1 fallout).
full1 had 30+ FAIL lines, ALL one class (except U38): stale version
assertions in old drivers/Go tests expecting '2.37' while the app now
reports '2.38' (fix2's sweep missed them — they use indexOf('v2.37') /
checkAppVersion({appVersion:'2.37'}) patterns, not the plain values fix2
replaced). Plus U38: fix1 moved the 4 live cards from #liveBox to
#ticketStatsBox, so the unified check counted 0 cards in #liveBox.
- Driver assert lines: '2.37' -> '2.38' ONLY on lines matching an assert
  pattern (indexOf('v2.37'/'2.37') or checkAppVersion appVersion:'2.37');
  the check NAME on the same line is cleaned too ('v2.33'/'v2.36'/'2.34'
  -> 'v2.38'). Historical marker comments (v2.37-V228FIX, v2.37-NIDFIX,
  v2.37-ACCTOGGLE, ...) are NEVER touched — they carry no '2.37' assert
  pattern, and the per-file counts below would catch a stray hit.
- Go test webserver_v221_test.go:211-212: want 2.37 -> 2.38.
- U38 (check-unified.js): count the 4 cards in #ticketStatsBox (their
  home since the v2.38 dashboard split), keep the #liveBox presence check.
Idempotent: already-2.38 lines match nothing -> per-file count 0 -> SKIP
for that file. Fail-loud on count mismatch.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix8.py
"""
import pathlib
import re
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
DRV = V2 / 'driver'

# file -> expected number of assert lines to change
TARGETS = {
    'check-v25.js': 1, 'check-v26.js': 1, 'check-v27.js': 1,
    'check-v28.js': 1, 'check-v28-dbg.js': 1, 'check-v29.js': 1,
    'check-v210.js': 1, 'check-v211.js': 1, 'check-v212.js': 1,
    'check-v213.js': 1, 'check-v214.js': 1,
    'check-v216.js': 1, 'check-v217.js': 1, 'check-v218.js': 1,
    'check-v219.js': 1, 'check-v220.js': 1, 'check-v221.js': 2,
    'check-v222.js': 1, 'check-v223.js': 2, 'check-v224.js': 2,
    'check-v225.js': 1, 'check-v227.js': 1, 'check-v231.js': 1,
    'check-v232.js': 2, 'check-v233.js': 1,
    'visual-v25.js': 1, 'visual-v244.js': 2,
}
ASSERT_RE = re.compile(r"indexOf\('v?2\.37'\)|appVersion:'2\.37'")


def sweep(path, expect):
    lines = path.read_text(encoding='utf-8').split('\n')
    changed = 0
    for i, ln in enumerate(lines):
        if not ASSERT_RE.search(ln):
            continue
        new = ln.replace('2.37', '2.38')
        new = new.replace('v2.33', 'v2.38').replace('v2.36', 'v2.38').replace('2.34', '2.38')
        assert '2.37' not in new, 'leftover 2.37 in %s:%d' % (path.name, i + 1)
        lines[i] = new
        changed += 1
    if changed == 0:
        print('SKIP: %s (already 2.38)' % path.name)
        return 0
    assert changed == expect, '%s: changed %d lines, expected %d' % (path.name, changed, expect)
    path.write_text('\n'.join(lines), encoding='utf-8')
    print('OK: %s (%d assert lines -> 2.38)' % (path.name, changed))
    return changed


total = 0
for name, expect in TARGETS.items():
    total += sweep(DRV / name, expect)

# --- Go test: TestHealthAppVersion wants 2.37 ---
_g = V2 / 'work' / 'webserver_v221_test.go'
_gt = _g.read_text(encoding='utf-8')
if '"2.37"' in _gt:
    assert _gt.count('"2.37"') == 1, 'unexpected quoted 2.37 count in webserver_v221_test.go'
    assert 'want 2.37' in _gt
    _g.write_text(_gt.replace('"2.37"', '"2.38"').replace('want 2.37', 'want 2.38').replace('// v2.37: version bump', '// v2.38: version bump'), encoding='utf-8')
    print('OK: webserver_v221_test.go (TestHealthAppVersion -> 2.38)')
    total += 1
else:
    print('SKIP: webserver_v221_test.go (already 2.38)')

# --- U38: cards now live in #ticketStatsBox (v2.38 dashboard split) ---
_u = DRV / 'check-unified.js'
_ut = _u.read_text(encoding='utf-8')
_old = """  const live = await evj(`(function(){ const el = document.getElementById('liveBox'); return JSON.stringify({has: !!el && el.innerHTML.length > 100, cards: el ? el.querySelectorAll('.live-card').length : 0, text: el ? el.textContent.slice(0, 200) : ''}); })()`);"""
_new = """  /* v2.38-DASHWIDGETS: the 4 live cards moved from #liveBox to #ticketStatsBox when renderLiveBox was split into dashboard widgets — count them there, keep the #liveBox presence check. */
  const live = await evj(`(function(){ const el = document.getElementById('liveBox'); const ts = document.getElementById('ticketStatsBox'); return JSON.stringify({has: !!el && el.innerHTML.length > 100, cards: ts ? ts.querySelectorAll('.live-card').length : 0, text: el ? el.textContent.slice(0, 200) : ''}); })()`);"""
if _old in _ut:
    _u.write_text(_ut.replace(_old, _new, 1), encoding='utf-8')
    print('OK: check-unified.js (U38 cards -> #ticketStatsBox)')
    total += 1
elif 'ticketStatsBox' in _ut and 'U38 home shows' in _ut:
    print('SKIP: check-unified.js (U38 already fixed)')
else:
    raise SystemExit('FAIL: U38 anchor not found in check-unified.js')

print('patch_v238_fix8 OK (%d files/lines changed)' % total)
