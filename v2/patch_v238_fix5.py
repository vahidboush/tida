#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix5.py — v2.38 drivers.
- check-v2.js V20: ورود پورتال حالا AD است — بدنه قدیمی nationalId+phone رد
  می‌شود (400 legacy_auth_removed)؛ کاربر تستی AD (0099887721) با رکورد
  Users از راه /api/records ساخته و با username+password وارد می‌شود؛ V22
  requester را با همان کاربر تازه چک می‌کند. (probe-v20-nid.js پروب خراش
  است و باتری اجراش نمی‌کند — دست نمی‌خورد.)
- run-v2.sh: بلوک v238 (سرور تازه) بعد از v237.
Idempotent: marker present -> SKIP. Fail-loud.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix5.py
"""
import pathlib
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
MARK = 'v2.38-PORTALAD'


def rep_file(path, old, new, label):
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    assert n == 1, 'anchor count=%d for %s in %s: %r' % (n, label, path.name, old[:70])
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK: %s (%s)' % (label, path.name))


_c2 = V2 / 'driver' / 'check-v2.js'
if MARK in _c2.read_text(encoding='utf-8'):
    print('SKIP: ' + MARK + ' already present in check-v2.js')
    sys.exit(0)

rep_file(_c2, '''    // V20: portal login — wrong phone rejected, right credentials give a token
    const badLogin = await srvCall('/api/portal/login', { nationalId: pu.nationalId, internalPhone: '9999' });
    const goodLogin = await srvCall('/api/portal/login', { nationalId: pu.nationalId, internalPhone: pu.internalPhone });
    const pTok = goodLogin.body.token || '';
    check('V20 portal login: wrong phone 401, right credentials return a token + name', badLogin.status === 401 && goodLogin.body.ok === true && pTok.length >= 32 && goodLogin.body.name, JSON.stringify({ bad: badLogin.status, ok: goodLogin.body.ok, name: goodLogin.body.name, cats: (goodLogin.body.categories || []).length }));''',
'''    // V20 (v2.38-PORTALAD): portal login is AD-backed — the old
    // nationalId+internalPhone body is rejected (400 legacy_auth_removed);
    // the AD test user (LDAP-seeded, record created below) logs in with
    // username+password and gets a token + name.
    const legacyLogin = await srvCall('/api/portal/login', { nationalId: pu.nationalId, internalPhone: pu.internalPhone });
    await loginAs('supervisor', '1234', 'sup');
    const adRec = await evj(`(async function(){ try { const r = await store._fetch('/api/records', { method:'POST', body: JSON.stringify({ token: admin.token, records: [{ collection:'users', id:'U-AD238', data: { id:'U-AD238', firstName:'تستی', lastName:'ای‌دی', nationalId:'0099887721', unit:'فناوری اطلاعات', internalPhone:'2101' }, baseVersion: 0 }] }) }, 8000); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ ok: r.ok, status: r.status, j: j }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
    const goodLogin = await srvCall('/api/portal/login', { username: '0099887721', password: 'UserPass123!' });
    const pTok = goodLogin.body.token || '';
    check('V20 portal login: legacy nationalId+phone body 400, AD username+password returns a token + name', legacyLogin.status === 400 && legacyLogin.body.error === 'legacy_auth_removed' && adRec.ok === true && goodLogin.body.ok === true && pTok.length >= 32 && goodLogin.body.name, JSON.stringify({ legacy: legacyLogin.status, rec: adRec, ok: goodLogin.body.ok, name: goodLogin.body.name, cats: (goodLogin.body.categories || []).length }));''',
    'check-v2 V20 AD login')

rep_file(_c2, 'stAfter.requester === pu.id', "stAfter.requester === 'U-AD238'", 'check-v2 V22 requester')

_rv = V2 / 'run-v2.sh'
rep_file(_rv, '''if [ "$WHAT" = all ] || [ "$WHAT" = v237 ]; then
  # v2.37-NAV: fresh server — the v237 driver moves a roster scope (org drag)
  # and restores it, so it must NOT share v236's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v237 check-v237.js "$DRIVER/profile-v237" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''',
'''if [ "$WHAT" = all ] || [ "$WHAT" = v237 ]; then
  # v2.37-NAV: fresh server — the v237 driver moves a roster scope (org drag)
  # and restores it, so it must NOT share v236's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v237 check-v237.js "$DRIVER/profile-v237" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v238 ]; then
  # v2.38-DASHWIDGETS/PORTALAD: fresh server — the v238 driver edits the
  # supervisor dashboard layout and creates portal test users, so it must
  # NOT share v237's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v238 check-v238.js "$DRIVER/profile-v238" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''',
    'run-v2.sh v238 block')

# مارکر انتهای check-v2.js (برای idempotency).
_t = _c2.read_text(encoding='utf-8')
_c2.write_text(_t + '\n// v2.38-PORTALAD\n', encoding='utf-8')
print('patch_v238_fix5 OK')
