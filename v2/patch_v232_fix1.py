#!/usr/bin/env python3
"""v2.32 fix patch (driver-found, run 2): two template bugs in the AD
group-access feature (§2(د)).

FIX1 — showSettingsSection('ad') never re-rendered the AD box: the section
only toggles the .on class, so a non-sup user opening the AD card saw the
PREVIOUS session's rendered HTML (supervisor-only access tables + enabled
controls). The v2.27-SETTINGS-RENDER comment in showSettingsSection says
sections render their controls there — 'ad' was missing from that list.
FIX2 — adStatusCache never refreshes at login: adRefreshStatus runs once
at boot (tokenless) and on incidental renders, so after a user switch the
cache still holds the previous session's (or no) perms — the nav filter,
the field locks and adCan() all read stale data. unlock() is the common
funnel for every login path (the v2.28 comment in unlock() itself says
unlock-time work must live in unlock()); refresh the cache there.

Markers: v2.32-ADACCESS-FIX. Idempotent (skip when the new text is
already present); fail-loud on a missing anchor. After applying, rebuild
with python3 build_v2.py [--clean] and re-run the battery.
Usage: python3 patch_v232_fix1.py
"""
import sys

TEMPLATE = 'work/template-v2.html'


def rep(text, old, new, skip=None):
    if skip is not None and skip in text:
        print('SKIP (already applied): %s' % skip[:60])
        return text, 0
    if new in text:
        print('SKIP (new already present): %s' % new[:60])
        return text, 0
    if old not in text:
        print('FAIL anchor not found: %s' % old[:90])
        sys.exit(1)
    return text.replace(old, new, 1), 1


def main():
    with open(TEMPLATE, encoding='utf-8') as f:
        text = f.read()
    n = 0
    # FIX1: re-render the AD box when the section opens.
    text, c = rep(text,
        "  else if (key === 'debug') renderDebugSection();",
        "  else if (key === 'debug') renderDebugSection();\n  else if (key === 'ad') renderAdSettings(); /* v2.32-ADACCESS-FIX: re-render the AD box on open — otherwise a non-sup user sees the previous session's rendered HTML (access tables + enabled controls) */",
        skip="else if (key === 'ad') renderAdSettings();")
    n += c
    # FIX2: refresh the AD status cache at unlock (new session => new perms).
    text, c = rep(text,
        "    try { refreshAdBulkBtn(); } catch (e) {} /* v2.28-AD-BULK-IMPORT */",
        "    try { refreshAdBulkBtn(); } catch (e) {} /* v2.28-AD-BULK-IMPORT */\n    try { if (typeof adRefreshStatus === 'function') adRefreshStatus(); } catch (e) {} /* v2.32-ADACCESS-FIX: the AD perms/nav/field-locks follow the CURRENT session — refresh the cache at unlock, or a fresh login keeps the previous session's (or no) perms until something happens to re-render */",
        skip="v2.32-ADACCESS-FIX: the AD perms/nav/field-locks follow the CURRENT session")
    n += c
    with open(TEMPLATE, 'w', encoding='utf-8') as f:
        f.write(text)
    print('applied: %d' % n)


if __name__ == '__main__':
    main()
