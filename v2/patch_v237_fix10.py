#!/usr/bin/env python3
# patch_v237_fix10.py — v2.37-SYNC-TIMEOUTS (product): raise the short timeouts on
# the session/sync/login read path from 2.5s/4s to 10s.
# Root cause (proved 23 Nov 2026): syncWithServer() starts with serverStatus()
# (2.5s) and fetchRoster() (4s); the op login needs fetchSalt() + verify-operator
# (4s each); session restore + v2ReauthOnce use the same 4s reads. Every one of
# them fails SILENTLY (null/false) on timeout, and the failure cascades: no
# roster merge -> op logins fail (V228-70..75) -> routing fixtures never land
# (V228-56) -> drawer/ablagh syncs starve. On a tired machine (or a slow LAN)
# a healthy server can legitimately take >4s to answer while the request
# queue is busy. A truly down server still fails fast (connection refused,
# not timeout). 10s matches the ابلاغ POST timeout already in the codebase.
# Only the session/sync/login READS change; one-shot user actions
# (setup/change/recover/AD status) keep their 4s timeouts.
# Idempotent: marker present -> SKIP. Fail-loud: any anchor missing/count != 1.
import pathlib, sys

P = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
text = P.read_text(encoding='utf-8')
MARK = 'v2.37-SYNC-TIMEOUTS'
if MARK in text:
    print('SKIP: ' + MARK + ' already present')
    sys.exit(0)

pairs = [
    # serverStatus() — gates all of syncWithServer()
    ("const r = await store._fetch('/api/admin/status', {}, 2500);",
     "const r = await store._fetch('/api/admin/status', {}, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # fetchRoster() — the roster pull
    ("const r = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': this.token } }, 4000);",
     "const r = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': this.token } }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # fetchSalt() — op login salt
    ("const r = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify(body) }, 4000);",
     "const r = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify(body) }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # postVerifySup() — supervisor login verify
    ("return await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash }) }, 4000);",
     "return await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash }) }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # postVerifyOp() — operator login verify
    ("return await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId, hash }) }, 4000);",
     "return await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId, hash }) }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # session restore — roster validation of a stored session
    ("var _rsR = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': _rsSess.token } }, 4000);",
     "var _rsR = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': _rsSess.token } }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # v2ReauthOnce — supervisor re-auth
    ("r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: admin.sup.hash }) }, 4000);",
     "r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: admin.sup.hash }) }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
    # v2ReauthOnce — operator re-auth
    ("r = await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId: admin.accountId, hash: entry.hash }) }, 4000);",
     "r = await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId: admin.accountId, hash: entry.hash }) }, 10000); /* v2.37-SYNC-TIMEOUTS */"),
]
for old, new in pairs:
    assert text.count(old) == 1, 'anchor count=%d for %r' % (text.count(old), old[:70])
    text = text.replace(old, new, 1)
P.write_text(text, encoding='utf-8')
print('OK: ' + MARK + ' applied (%d timeouts raised)' % len(pairs))
