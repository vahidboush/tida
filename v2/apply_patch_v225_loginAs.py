#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""apply_patch_v225_loginAs.py — fix loginAs in driver/check-v225.js.

V225-22/46 failed with 'nodlg': requireAdmin() is async (it awaits
admin.syncWithServer() while online before opening the dialog), so the
old loginAs filled #adminUser synchronously in the same tick — the dialog
never existed yet. Rewritten in the check-v224.js style: admin.lock()
first, requireAdmin with a label + callback + level, sleep 600ms so the
dialog opens, then fill the fields, click #adminOk, waitFor level +
callback-ran, retry once (with the client-lockout wait). Return shape
{ok, level, roleId, accountId, token} is unchanged for the callers
(V225-22, V225-46).

Idempotent (SKIP when the new text is present) and fail-loud.
Run from ~/workspace/kb-app/v2.
"""
import sys

F = 'driver/check-v225.js'

OLD = """// Login via the classic admin dialog (requireAdmin + #adminUser/#adminPw/#adminOk),
// then wait for admin.level. Returns {ok, level, roleId, token}.
async function loginAs(win, user, pw, level) {
  await ev(win, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  const r = await ev(win, `(function(){
    try { requireAdmin(); } catch (e) { return 'noadmin:' + e; }
    var u = document.getElementById('adminUser');
    if (!u) return 'nodlg';
    u.value = ${J(user)};
    document.getElementById('adminPw').value = ${J(pw)};
    document.getElementById('adminOk').click();
    return 'ok';
  })()`);
  if (r !== 'ok') return { ok: false, reason: r };
  await paceAuth(8);
  let st = { level: '', roleId: '' };
  const ok = await waitFor(async () => {
    st = await evj(win, `(function(){ return JSON.stringify({ level: admin.level, roleId: (admin.roleId || '') }); })()`);
    return st.level === level;
  }, 30000, 'loginAs ' + user);
  if (!ok) return { ok: false, reason: 'level-never-' + level, level: st.level };
  const tok = await ev(win, `(function(){ return admin.token || ''; })()`);
  return { ok: true, level: st.level, roleId: st.roleId, token: tok };
}"""

NEW = """// Login via the classic admin dialog (requireAdmin + #adminUser/#adminPw/#adminOk),
// then wait for admin.level. Returns {ok, level, roleId, accountId, token}.
// v2.25-LOGINAS: requireAdmin is async (it awaits admin.syncWithServer()
// while online before opening the dialog), so the dialog must be awaited
// with a sleep before the fields are filled — a synchronous #adminUser
// check right after requireAdmin() always reads 'nodlg' (V225-22/46).
// Same shape as check-v224.js loginAs, win-parameterised for two windows.
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}"""


def main():
    with open(F, encoding='utf-8') as f:
        t = f.read()
    if NEW in t:
        print('SKIP loginAs (already applied)')
        return
    if OLD not in t:
        print('FAIL loginAs: anchor not found')
        sys.exit(1)
    t = t.replace(OLD, NEW, 1)
    with open(F, 'w', encoding='utf-8') as f:
        f.write(t)
    print('OK   loginAs')


if __name__ == '__main__':
    main()
