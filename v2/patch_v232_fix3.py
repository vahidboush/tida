#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v232_fix3.py — v2.32 battery-full fixes (product bugs found by the
full battery run, 21 Nov 2026). Marker: v2.32-ADACCESS-FIX.
Idempotent (skip on the marker fragment inside each replacement) and
fail-loud (a missing anchor aborts with a non-zero exit).

FIXES:
  FIX-A (V224-2): the BRAND CSS used literal px radii (14px login chip,
    6px header icon) — the v224 radius-system check requires var(--radius).
  FIX-B (v27-46a/b/c): applyAdFieldVisibility forced the accesses wrap open
    (display='') whenever the field is shown, un-collapsing the v2.7 toggle
    in the new-user form. Now it only hides the block when the field is
    hidden, and never touches the wrap's collapsed state.
  FIX-C (v27-47d + V224-29): the serverBtn handler guarded
    refreshAdminSettings()+renderSettingsManagers() behind pencilIsSup(),
    so for a non-supervisor the dev-tag row was never hidden and the
    units button stayed visible. Both calls are role-aware internally
    (v2.31 behaviour) — restore the unconditional call; the AD-only card
    filter in updateSupLogNav still hides the other cards for
    viewSettings roles.
"""
import sys

TPL = 'work/template-v2.html'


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
    with open(TPL, encoding='utf-8') as f:
        text = f.read()
    applied = 0

    # FIX-A (V224-2) — login chip radius.
    text, n = rep(
        text,
        ".login-logo{max-width:320px;margin:0 auto 8px;background:#fff;border-radius:14px;padding:10px 14px} /* v2.32-BRAND (item 16): white chip for the org logo (the JPEG has a white background) */",
        ".login-logo{max-width:320px;margin:0 auto 8px;background:#fff;border-radius:var(--radius);padding:10px 14px} /* v2.32-BRAND (item 16): white chip for the org logo (the JPEG has a white background) — v2.32-ADACCESS-FIX: login-logo var(--radius) (V224-2) */",
        ".login-logo{max-width:320px;margin:0 auto 8px;background:#fff;border-radius:var(--radius);padding:10px 14px}",
        'FIX-A login-logo radius')
    applied += n

    # FIX-A (V224-2) — header icon radius.
    text, n = rep(
        text,
        ".head-logo-img{width:26px;height:26px;vertical-align:-6px;border-radius:6px} /* v2.32-BRAND: header icon */",
        ".head-logo-img{width:26px;height:26px;vertical-align:-6px;border-radius:var(--radius)} /* v2.32-BRAND: header icon — v2.32-ADACCESS-FIX: head-logo var(--radius) (V224-2) */",
        ".head-logo-img{width:26px;height:26px;vertical-align:-6px;border-radius:var(--radius)}",
        'FIX-A head-logo radius')
    applied += n

    # FIX-B (v27-46a/b/c) — accesses wrap collapse.
    text, n = rep(
        text,
        """    if (key === 'accesses') {
      const h = el.previousElementSibling;
      if (h && h.tagName === 'H3') h.style.display = show ? '' : 'none';
      el.style.display = show ? '' : 'none';
    } else {""",
        """    if (key === 'accesses') {
      const h = el.previousElementSibling;
      if (h && h.tagName === 'H3') h.style.display = show ? '' : 'none';
      /* v2.32-ADACCESS-FIX: never force the wrap open — its collapsed state belongs to the v2.7 toggle; forcing display='' un-collapsed the accesses in the new-user form (v27-46a/b/c). Only hide the whole block when the field itself is hidden. */
      if (!show) el.style.display = 'none';
    } else {""",
        "v2.32-ADACCESS-FIX: never force the wrap open",
        'FIX-B accesses wrap')
    applied += n

    # FIX-C (v27-47d + V224-29) — serverBtn handler: unconditional refresh.
    text, n = rep(
        text,
        "  if (pencilIsSup()) { refreshAdminSettings(); renderSettingsManagers(); } /* v2.32-ADACCESS: the roster/panels render only for the supervisor */",
        "  refreshAdminSettings(); renderSettingsManagers(); /* v2.32-ADACCESS-FIX: always (v2.31 behaviour) — refreshDevTagSwitch and the units-button gate inside are role-aware; skipping them for non-sup left the dev-tag row and the units button visible (v27-47d, V224-29). The AD-only card filter in updateSupLogNav still hides the other cards for viewSettings roles. */",
        "v2.32-ADACCESS-FIX: always (v2.31 behaviour)",
        'FIX-C serverBtn refresh')
    applied += n

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(text)
    print('done: applied=%d' % applied)


if __name__ == '__main__':
    main()
