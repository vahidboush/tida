#!/usr/bin/env python3
"""fix_v225_dup.py — repair the double-application from apply_patch_v225.py run 2.

Root cause: rep()'s SKIP condition (`new in t and old not in t`) failed for
append-style reps where the new text CONTAINS the old anchor (e.g. the login
HTML block starts with `<body class="v2-locked">`). Run 2 re-applied 8-9 reps,
duplicating those blocks. This script removes the SECOND copy of each doubled
block (the copies are adjacent). Run once; it asserts the counts.
"""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
TPL = ROOT / 'work' / 'template-v2.html'
RUNV2 = ROOT / 'run-v2.sh'


def drop_second_copy(text, start_marker, end_marker, tag, keep_end=True):
    """Remove the text from the 2nd occurrence of start_marker up to the next
    occurrence of end_marker after it. keep_end=False also removes the end
    marker itself (when it belongs to the duplicated block, e.g. a CSS rule)."""
    i1 = text.find(start_marker)
    assert i1 >= 0, f'{tag}: start marker not found'
    i2 = text.find(start_marker, i1 + len(start_marker))
    if i2 < 0:
        print(f'CLEAN {tag}: no second copy')
        return text
    j = text.find(end_marker, i2)
    assert j >= 0, f'{tag}: end marker not found after second copy'
    if not keep_end:
        j += len(end_marker)
    print(f'REMOVE {tag}: chars {i2}..{j}')
    return text[:i2] + text[j:]


def collapse_doubled_lines(text, doubled, single, count, tag):
    n = text.count(doubled)
    if n == 0:
        print(f'CLEAN {tag}: no doubled block')
        return text, 0
    assert n == count, f'{tag}: expected {count} doubled blocks, found {n}'
    return text.replace(doubled, single), n


t = TPL.read_text(encoding='utf-8')

# 1. login CSS block (starts with its comment, ends before the next CSS rule).
t = drop_second_copy(t, '/* v2.25-LOGIN-PAGE (item 16): full-screen login page',
                     '@media (max-width:640px){.login-card{padding:16px}}\n', 'login CSS',
                     keep_end=False)

# 2. login HTML div (2nd copy runs up to <header class="main-header">).
t = drop_second_copy(t, '<div id="loginView" aria-label="ورود به سامانه">',
                     '<header class="main-header">', 'login HTML')

# 3. login JS block (2nd copy runs up to the boot-gate line).
t = drop_second_copy(t, '/* v2.25-LOGIN-PAGE (item 16): the login page logic.',
                     'window.v2BootGate = async function () {', 'login JS')

# 4. re-auth helper (2nd copy runs up to `const store = {`).
t = drop_second_copy(t, '/* v2.25-BUG8-REAUTH: transparent re-auth after a 401',
                     'const store = {', 'reauth helper')

# 5. settings-compact CSS (2nd copy runs up to the end of its hint rule).
t = drop_second_copy(t, '/* v2.25-SETTINGS-COMPACT (item 14)',
                     '#view-settings .admin-sec .hint, #view-settings .ss-sec .hint{margin:2px 0 6px}\n',
                     'settings compact', keep_end=False)

# 6. drawer-form CSS (2nd copy runs up to the end of its .srv-row rule).
t = drop_second_copy(t, '/* v2.25-FORM (item 19)',
                     '.srv-row input{flex:1;min-width:110px}\n', 'drawer form CSS',
                     keep_end=False)

# 7/8. unlock + lock re-auth clears (consecutive duplicate lines).
t, _ = collapse_doubled_lines(
    t,
    '    /* v2.25-BUG8-REAUTH: a manual login clears the re-auth cooldown. */\n    this._reauthNotBefore = 0; this._reauthPromise = null;\n    /* v2.25-BUG8-REAUTH: a manual login clears the re-auth cooldown. */\n    this._reauthNotBefore = 0; this._reauthPromise = null;',
    '    /* v2.25-BUG8-REAUTH: a manual login clears the re-auth cooldown. */\n    this._reauthNotBefore = 0; this._reauthPromise = null;',
    1, 'unlock clear')
t, _ = collapse_doubled_lines(
    t,
    '    this._reauthNotBefore = 0; this._reauthPromise = null; /* v2.25-BUG8-REAUTH */\n    this._reauthNotBefore = 0; this._reauthPromise = null; /* v2.25-BUG8-REAUTH */',
    '    this._reauthNotBefore = 0; this._reauthPromise = null; /* v2.25-BUG8-REAUTH */',
    1, 'lock clear')

TPL.write_text(t, encoding='utf-8')

# 9. run-v2.sh: the v225 driver line twice in a row.
r = RUNV2.read_text(encoding='utf-8')
v225 = '  TIMEOUT=1500 run_driver v225 check-v225.js "$DRIVER/profile-v225" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"\n'
if r.count(v225) == 2:
    RUNV2.write_text(r.replace(v225 + v225, v225, 1), encoding='utf-8')
    print('REMOVE run-v2.sh duplicate v225 line')
elif r.count(v225) == 1:
    print('CLEAN run-v2.sh: single v225 line')
else:
    raise AssertionError(f'run-v2.sh: expected 1-2 v225 lines, found {r.count(v225)}')

print('DUP-FIX DONE')
print('loginView count:', t.count('<div id="loginView"'))
print('LOGIN_BG_DATA count:', t.count('const LOGIN_BG_DATA'))
print('v2ReauthOnce def count:', t.count('window.v2ReauthOnce = async function'))
print('.mgr-row rule count:', t.count('.mgr-row{display:flex'))
print('drawer-form comment count:', t.count('/* v2.25-FORM (item 19)'))
print('v225 run_driver lines:', RUNV2.read_text(encoding='utf-8').count(v225))
