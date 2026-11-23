#!/usr/bin/env python3
"""v2.4.3b — check-v2.js loginAs waits for the login to COMPLETE.

  The old loginAs slept a fixed 800ms and read the level. In v2.4.3 the
  submit does real work after unlock() (decrypt ~500ms + init + renderAll),
  so the state read at +800ms raced the submit: MZ11b read the seed tasks
  (found:false) and MZ12 then crashed on t.id of the not-found task
  (DRIVER-ERROR, driver stopped at 29/66). Same root cause as R0b/V6/U2
  before. Now loginAs polls (up to 20s) for level AND the pending action
  (__loginRan), like check-v243.js.
"""
import sys

def patch(fname, old, new):
    with open(fname, encoding='utf-8') as f:
        src = f.read()
    n = src.count(old)
    if n != 1:
        print(f'FAIL {fname}: anchor {n}x: {old[:70]!r}')
        return False
    with open(fname, 'w', encoding='utf-8') as f:
        f.write(src.replace(old, new))
    print(f'OK: {fname}: {old[:60]!r} (1x)')
    return True

ok = True
ok &= patch('check-v2.js',
"""async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  const dlg = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
}""",
"""// v2.4.3b: poll helper (was missing in this driver).
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  const dlg = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  // v2.4.3b: wait for the PENDING ACTION too, not just the level — the
  // level flips at unlock(), but the submit (unlockCache + init) still runs
  // after it; reading state before runPending gives stale/seed data
  // (MZ11b race + MZ12 crash on the not-found task).
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({dlg: '${dlg}', level: admin.level, roleId: admin.roleId||'', username: admin.username||'', err: (document.getElementById('adminErr')||{}).textContent||'', ran: !!window.__loginRan}); })()`);
}""")

if not ok:
    print('patch_v2_login_v243b.py: FAILED')
    sys.exit(1)
print('patch_v2_login_v243b.py: all replacements applied.')
