#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v233_fix2.py — v2.33 battery fix round 2: v229 U-checks (22 Nov 2026).
Marker: v2.33-FIX2. Idempotent (skip on the marker fragment inside each
replacement) and fail-loud (a missing anchor aborts with a non-zero exit).

CONTEXT (from the fix1 section run, driver/battery-v233-fix1-sections.log):
  unified 65/0 and v228 135/0 went green after fix1, but v229 finished
  140/5 — the crash is gone (the driver ran to its RESULT line), yet the
  five v2.29 clean-audit geometry checks failed:
    V229-133 U-1 KPI stacks centred, V229-134/135 U-2 footer pinned,
    V229-139/140 U-4 (?) off the card edge.
  These five PASSED in v2.32 (v229 145/0 in battery-v232-full.log).

ROOT CAUSE (proven, not guessed):
  The U-section supervisor login (line 1766) failed all 3 attempts —
  run-v229.log lines 151-153: "TIMEOUT waiting for loginAs supervisor
  (attempt 1/2/3)" — and the screenshots (v229-u1-dashboard.png,
  v229-u2-quiz.png, identical sha256) show the LOGIN DIALOG still open
  with «سرور در دسترس نیست؛ بدون سرور ورود ممکن نیست.» — i.e. the app
  was LOGGED OUT during the whole U-section. Geometry checks measure a
  hidden app (rects 0 / children height 0 / elements missing), while
  computed-style checks (131/132/136/137/138) still pass — exactly the
  observed split. The dialog error comes from verifyPassword() returning
  reason 'serverdown' (template lines 5735/5767/21351); the test server
  was alive the whole time (server.log: state saves until 01:44:11,
  clean shutdown 01:46:29). NOT the rate limiter: a 429 maps to
  'lockout' in verifyPassword, and the log has no lockout line.
  Whether the transient 'serverdown' (slow verify under load / a
  store.init() window with online=false) reproduces is decided by the
  isolation re-run below — this patch only makes it fail LOUD.

FIX-C (harness, fail-loud per the 21 Nov FAIL-LOG rule):
  Assert the U-section login result with its underlying cause attached
  (admin.level, store.online, store.serverUrl, the dialog error text).
  A silent login failure must never again poison five downstream
  checks without its own id in the log.
"""
import sys


def rep(text, old, new, skip, label):
    if skip in text:
        print('SKIP  %s (already applied)' % label)
        return text, 0
    if old not in text:
        print('FAIL  %s: anchor not found' % label)
        sys.exit(1)
    if text.count(old) != 1:
        print('FAIL  %s: anchor not unique (%d)' % (label, text.count(old)))
        sys.exit(1)
    print('APPLY %s' % label)
    return text.replace(old, new), 1


def main():
    with open('driver/check-v229.js', encoding='utf-8') as f:
        text = f.read()
    applied = 0

    # FIX-C — U-section login must succeed; record the cause if it does not.
    text, n = rep(
        text,
        """  // ---- v2.29 audit fixes U-1..U-4 (clean-build audit of v2.28) ----
  await loginAs('supervisor', '1234', 'sup');""",
        """  // ---- v2.29 audit fixes U-1..U-4 (clean-build audit of v2.28) ----
  // v2.33-FIX2: the U-login must succeed — a silent failure here leaves the
  // app logged out and poisons every geometry check below (U-133/134/135/
  // 139/140 measure a hidden app) while style-only checks still pass.
  const uLogin = await loginAs('supervisor', '1234', 'sup');
  const uLoginDiag = await evj(`(function(){ var e = document.getElementById('adminErr'); return JSON.stringify({ level: admin.level, online: store.online, serverUrl: store.serverUrl || '', err: e ? e.textContent : '' }); })()`);
  check('V229-130b U-section supervisor login succeeds', uLogin.ok === true, JSON.stringify({ login: uLogin, diag: uLoginDiag }));""",
        "v2.33-FIX2: the U-login must succeed",
        'FIX-C v229 U-login assertion')
    applied += n

    with open('driver/check-v229.js', 'w', encoding='utf-8') as f:
        f.write(text)
    print('done: applied=%d' % applied)


if __name__ == '__main__':
    main()
