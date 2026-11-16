#!/usr/bin/env python3
"""v2.25-ROSTER-SALT: stale-salt lockout after a roster rebuild / password change.

Root cause (found by probe-v225-bug8 on the v2.25 build, 15 Nov 2026):
rebuildPilotRoster() generates FRESH random salts per entry and pushes them
to the server, so the server's salts change. Any OTHER machine still holds
the old (seed) salt in its local roster; verifyOperator() computed the hash
with the stale local salt, the server answered 401, and the login failed
with "wrong password" forever — the local salt is never refetched once it
exists (syncWithServer deliberately preserves locally known salts/hashes).
The v2.24 battery never caught it because every post-rebuild operator
login happened in the SAME window that ran the rebuild (which holds the
fresh salts in memory). The same flaw exists in verifyPassword() for the
supervisor: a password change on machine A locks the supervisor out on
machine B. Both are fixed here with the same pattern.

Fix: on a 401, refetch the salt from the server (fetchSalt is public by
design — salts are useless without the hash) and retry ONCE with the fresh
salt, but only when the fresh salt actually differs. A genuinely wrong
password still fails (the retry uses the same typed password), and a
matching salt is never retried. The retry updates the local salt so the
next login works first try.

Idempotent: re-running prints SKIP and changes nothing.
Fail-loud: any anchor missing or ambiguous exits non-zero.
"""
import pathlib
import sys

T = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
MARK = 'v2.25-ROSTER-SALT'

SUP_OLD = """    const h = await sha256Hex(this.sup.salt + '\\n' + pw);
    if (store.online && store.serverUrl) {
      try {
        const r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: h }) }, 4000);
        if (r.status === 429) return { ok: false, reason: 'lockout' };
"""

SUP_NEW = """    let h = await sha256Hex(this.sup.salt + '\\n' + pw);
    const postVerifySup = async (hash) => {
      try {
        return await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash }) }, 4000);
      } catch (e) { return null; }
    };
    /* v2.25-ROSTER-SALT (sup): the local salt can go stale — a password
       change on another machine re-randomizes the server salt, so this
       machine's hash never matches again. The server is authoritative for
       salts (fetchSalt is public by design); on a 401, refetch and retry
       ONCE with the fresh salt. A genuinely wrong password still fails,
       and a matching salt is never retried. */
    let r = await postVerifySup(h);
    if (r === null) return { ok: false, reason: 'serverdown' };
    if (!r.ok && r.status === 401) {
      const fresh = await this.fetchSalt('sup');
      if (fresh && fresh !== this.sup.salt) {
        this.sup.salt = fresh; this.saveLocal();
        h = await sha256Hex(fresh + '\\n' + pw);
        const r2 = await postVerifySup(h);
        if (r2 === null) return { ok: false, reason: 'serverdown' };
        r = r2;
      }
    }
    if (store.online && store.serverUrl) {
      try {
        if (r.status === 429) return { ok: false, reason: 'lockout' };
"""

OP_OLD = """    const h = await sha256Hex(entry.salt + '\\n' + pw);
    if (store.online && store.serverUrl) {
      try {
        const r = await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId, hash: h }) }, 4000);
        if (r.status === 429) return { ok: false, reason: 'lockout' };
"""

OP_NEW = """    let h = await sha256Hex(entry.salt + '\\n' + pw);
    const postVerifyOp = async (hash) => {
      try {
        return await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId, hash }) }, 4000);
      } catch (e) { return null; }
    };
    /* v2.25-ROSTER-SALT (operator): the local salt can go stale — a
       supervisor roster rebuild re-randomizes every salt, so a machine
       other than the rebuilding one still holds the seed salt and its
       hash never matches again (probe-v225-bug8: sw login failed with
       "wrong password" on a fresh window after the rebuild, while the
       raw API verify with the server salt succeeded). The server is
       authoritative for salts (fetchSalt is public by design); on a 401,
       refetch and retry ONCE with the fresh salt. A genuinely wrong
       password still fails, and a matching salt is never retried. */
    let r = await postVerifyOp(h);
    if (r === null) return { ok: false, reason: 'serverdown' };
    if (!r.ok && r.status === 401) {
      const fresh = await this.fetchSalt(null, adminId);
      if (fresh && fresh !== entry.salt) {
        entry.salt = fresh; this.saveLocal();
        h = await sha256Hex(fresh + '\\n' + pw);
        const r2 = await postVerifyOp(h);
        if (r2 === null) return { ok: false, reason: 'serverdown' };
        r = r2;
      }
    }
    if (store.online && store.serverUrl) {
      try {
        if (r.status === 429) return { ok: false, reason: 'lockout' };
"""


def rep(text, old, new, name):
    n = text.count(old)
    if n == 0:
        print(f'FAIL {name}: anchor not found')
        sys.exit(1)
    if n != 1:
        print(f'FAIL {name}: anchor found {n} times (want 1)')
        sys.exit(1)
    return text.replace(old, new)


def main():
    text = T.read_text()
    if MARK in text:
        print('SKIP: v2.25-ROSTER-SALT already applied')
        return 0
    text = rep(text, SUP_OLD, SUP_NEW, 'verifyPassword')
    text = rep(text, OP_OLD, OP_NEW, 'verifyOperator')
    T.write_text(text)
    print('OK: v2.25-ROSTER-SALT applied (verifyPassword + verifyOperator)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
