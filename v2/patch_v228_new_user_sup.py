# patch_v228_new_user_sup.py — v2.28-NEW-USER-SUP-ONLY (client side)
# «کاربر تازه» is supervisor-only: hide the button + the __new__ quick-add
# option for non-supervisors, and gate both open paths (defense in depth;
# the server-side gate is in patch_v228_new_user_sup_go.py).
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:80]}'
    t = t.replace(old, new)
# R1: refresh helper next to refreshAblaghAddBtn + refresh at unlock.
rep("function refreshAblaghAddBtn() { const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; } /* v2.19-ABLGH-GATE: «ابلاغ جدید» is visible to the supervisor or a granted operator — refreshed at unlock too, not only when the users view renders */",
    "function refreshAblaghAddBtn() { const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; } /* v2.19-ABLGH-GATE: «ابلاغ جدید» is visible to the supervisor or a granted operator — refreshed at unlock too, not only when the users view renders */\nfunction refreshUserAddBtn() { const _ub = document.getElementById('userAddBtn'); if (_ub) _ub.style.display = pencilIsSup() ? '' : 'none'; } /* v2.28-NEW-USER-SUP-ONLY: «کاربر تازه» is supervisor-only — hidden for operators, refreshed at unlock */", 1, 'R1a')
rep("    try { refreshAblaghAddBtn(); } catch (e) {} /* v2.19-ABLGH-GATE: the grant is known at unlock — show/hide «ابلاغ جدید» right away */",
    "    try { refreshAblaghAddBtn(); } catch (e) {} /* v2.19-ABLGH-GATE: the grant is known at unlock — show/hide «ابلاغ جدید» right away */\n    try { refreshUserAddBtn(); } catch (e) {} /* v2.28-NEW-USER-SUP-ONLY */", 1, 'R1b')
# R2: gate the users-view button binding.
rep("document.getElementById('userAddBtn').onclick = ev => { resetUserForm(); document.getElementById('userDrawerTitle').textContent = 'کاربر تازه'; openDrawer('userDrawer', ev.currentTarget); };",
    "document.getElementById('userAddBtn').onclick = ev => { if (!pencilIsSup()) { toast('ساخت کاربر تازه فقط با سرپرست است.'); return; } /* v2.28-NEW-USER-SUP-ONLY */ resetUserForm(); document.getElementById('userDrawerTitle').textContent = 'کاربر تازه'; openDrawer('userDrawer', ev.currentTarget); };", 1, 'R2')
# R3: the __new__ quick-add option only for supervisors.
rep("  if (opts.quickAdd) h += '<option value=\"__new__\">＋ کاربر تازه…</option>';",
    "  if (opts.quickAdd && pencilIsSup()) h += '<option value=\"__new__\">＋ کاربر تازه…</option>'; /* v2.28-NEW-USER-SUP-ONLY: the quick-add option is supervisor-only */", 1, 'R3')
# R4: gate openUserQuickAdd itself (bindUserSelectQuickAdd flows through here).
rep("function openUserQuickAdd(cb) {\n  userQuickAddCb = cb || null;",
    "function openUserQuickAdd(cb) {\n  if (!pencilIsSup()) { toast('ساخت کاربر تازه فقط با سرپرست است.'); return; } /* v2.28-NEW-USER-SUP-ONLY */\n  userQuickAddCb = cb || null;", 1, 'R4')
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-NEW-USER-SUP OK')
