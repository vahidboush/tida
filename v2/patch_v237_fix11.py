#!/usr/bin/env python3
# patch_v237_fix11.py — v2.37-ACCTOGGLE (product): fix the dead «نمایش دسترسی‌ها»
# toggle in the edit-user form.
# Root cause (proved from code, work/template-v2.html): the accesses section
# starts collapsed (#userAccessesWrap display:none, line 2550) and only opens
# via #uAccessToggle — but the button's onclick was wired ONLY inside
# resetUserForm() (lines 17515-17520), i.e. only on the «کاربر تازه» / save /
# cancel path. editUser() (line 17822) never wired it, so in a fresh session
# where the user goes straight to «ویرایش کاربر», the button has no handler
# and the 17 rows rendered by userAccessRowsHtml stay hidden behind
# display:none. The v2.32 permission layer (applyFieldPermsToUserForm disables
# the button when the current role lacks the `accesses` edit tick) is a
# separate layer and is NOT touched.
# Fix: (1) move the wiring into a new function bindUserAccessToggle(), called
# once from initUserForm() at boot; (2) resetUserForm() now only resets the
# label + collapsed state, no re-wiring; (3) editUser() opens the accesses
# section so the 17 rows are visible right away. The «کاربر تازه» behaviour
# (starts collapsed) is unchanged.
# Idempotent: marker present -> SKIP. Fail-loud: any anchor missing/count != 1.
import pathlib, sys

P = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
text = P.read_text(encoding='utf-8')
MARK = 'v2.37-ACCTOGGLE'
if MARK in text:
    print('SKIP: ' + MARK + ' already present')
    sys.exit(0)

def rep(old, new, label):
    global text
    assert text.count(old) == 1, 'anchor count=%d for %s: %r' % (text.count(old), label, old[:70])
    text = text.replace(old, new, 1)
    print('OK: ' + label)

# 1) New one-time wiring function, right before initUserForm().
rep("""// راه‌اندازی فرم کاربر.
// Initializes the user form.
function initUserForm() {""",
"""// سیم‌کشی دکمه نمایش/پنهان دسترسی‌ها در فرم کاربر (یک بار در بوت وصل می‌شود).
// Wires the accesses show/hide toggle in the user form (bound once at boot).
function bindUserAccessToggle() {
  const _uat = document.getElementById('uAccessToggle');
  if (!_uat) return;
  _uat.onclick = () => { const w = document.getElementById('userAccessesWrap'); if (!w) return; const open = w.style.display === 'none'; w.style.display = open ? '' : 'none'; _uat.textContent = open ? '▾ پنهان‌کردن دسترسی‌ها' : '▸ نمایش دسترسی‌ها'; }; /* v2.37-ACCTOGGLE */
}
// راه‌اندازی فرم کاربر.
// Initializes the user form.
function initUserForm() {""",
    'bindUserAccessToggle function')

# 2) Call it once from initUserForm() (unique anchor: the accesses change listener).
rep("""  document.getElementById('userAccesses').addEventListener('change', updateUserAccessCount);""",
"""  document.getElementById('userAccesses').addEventListener('change', updateUserAccessCount);
  bindUserAccessToggle(); /* v2.37-ACCTOGGLE: یک بار در بوت وصل می‌شود، نه فقط در مسیر «کاربر تازه» */""",
    'initUserForm calls bindUserAccessToggle')

# 3) resetUserForm(): drop the re-wiring, keep label + collapsed reset.
rep("""  const _uat = document.getElementById('uAccessToggle');
  if (_uat) {
    _uat.textContent = '▸ نمایش دسترسی‌ها';
    _uat.onclick = () => { const w = document.getElementById('userAccessesWrap'); if (!w) return; const open = w.style.display === 'none'; w.style.display = open ? '' : 'none'; _uat.textContent = open ? '▾ پنهان‌کردن دسترسی‌ها' : '▸ نمایش دسترسی‌ها'; };
  }""",
"""  const _uat = document.getElementById('uAccessToggle');
  if (_uat) _uat.textContent = '▸ نمایش دسترسی‌ها'; /* v2.37-ACCTOGGLE: سیم‌کشی دکمه حالا در initUserForm است؛ اینجا فقط برچسب و حالت جمع ریست می‌شود */""",
    'resetUserForm no longer re-wires the toggle')

# 4) editUser(): open the accesses section so the 17 rows are visible at once.
rep("""  document.getElementById('userCancelBtn').innerHTML = IC.x + ' انصراف از ویرایش';
  toggleUserReturnWrap();
  updateUserAccessCount();""",
"""  document.getElementById('userCancelBtn').innerHTML = IC.x + ' انصراف از ویرایش';
  toggleUserReturnWrap();
  updateUserAccessCount();
  /* v2.37-ACCTOGGLE: در ویرایش، دسترسی‌ها مستقیم باز می‌شوند تا ۱۷ ردیف دیده شود. */
  const _uawE = document.getElementById('userAccessesWrap'); if (_uawE) _uawE.style.display = '';
  const _uatE = document.getElementById('uAccessToggle'); if (_uatE) _uatE.textContent = '▾ پنهان‌کردن دسترسی‌ها';""",
    'editUser opens the accesses section')

# 5) HTML marker next to the wrap (survives the build minifier).
rep("""<div id="userAccessesWrap" style="display:none"><div id="userAccesses"></div></div>""",
"""<div id="userAccessesWrap" style="display:none"><div id="userAccesses"></div></div><!--v2.37-ACCTOGGLE-->""",
    'HTML marker')

P.write_text(text, encoding='utf-8')
print('OK: ' + MARK + ' applied')
