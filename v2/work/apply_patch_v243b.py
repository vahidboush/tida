#!/usr/bin/env python3
"""v2.4.3b — follow-up patch for the v2.4.3 first-run regressions.

Root causes found by the 21:51 run (unified 4 fails + driver crash, v243 24/32):
  R1. unlockCache ran reloadLocal() FIRST, which re-read the big collections
      from LS — after the first flush removed their LS keys the loaders return
      seeds/[] — and v2ApplyIdbData() restored them only afterwards (async
      IDB read). The transient empty/seed window broke:
        U25  pilot beneficiary fill (memory-only boot migration) was lost;
        U32  post-delete guard saw no users and allowed the delete;
        U43  trash test found no U13 ticket (tickets were seeds) -> crash.
  R2. logLoginEvent() runs inside unlock(), BEFORE the cache key was derived
      (deriveAndSet ran after unlock in the submits). Its saveColl was dropped
      by the per-key guard (no key + existing envelope) and reloadLocal then
      clobbered the in-memory loginLog with the stale LS copy -> U7.
  R3. The login submit did the bulk re-encryption + IDB flush synchronously
      after unlock() (before runPending), so the pending action had not run
      when the drivers read the state (R0b/V6/U2/V243-6/22/23/24 ran:false)
      and the app sat in the transient reload state while the drivers kept
      interacting with it.
  R4. The admin blob was only re-saved by syncWithServer -> offline logins
      left it plaintext (V243-10/11/12).

Fixes:
  F1. unlockCache: v2ApplyIdbData() FIRST, then reloadLocal() (which now
      skips IDB-owned big collections), then re-run migrateSeedCustodians()
      (the pilot beneficiary fill is memory-only), renderAll, admin.saveLocal()
      (encrypt the admin blob synchronously), and the bulk re-persist + IDB
      flush move to a background setTimeout(0) — the login stays fast.
  F2. reloadLocal(): skip the 7 IDB-owned big collections when __v2IdbOn.
  F3. verifyPassword / verifyOperator derive the cache key on SUCCESS
      (before unlock), so the login-event write is encrypted; SSO derives
      before unlock too.
  F4. (drivers, separate edit) check-v243 loginAs waits for the pending
      action (ran), idbAudit reads IndexedDB directly, lsAudit polls for
      envelopes after login.

Anchor-based, idempotent, fail-loud. Run once from ~/workspace/kb-app/v2/work.
"""
import sys

T = 'template-v2.html'

REPLACEMENTS = [
    # ---- F1: unlockCache rework ----
    (T, """  async unlockCache() {
    this.reloadLocal();
    try { await v2ApplyIdbData(); } catch (e) {}
    try { renderAll(); } catch (e) {}
    try { store._persistLocal(); } catch (e) {}
    try { if (window.v2IdbFlush) await v2IdbFlush(); } catch (e) {}
  }""",
     """  async unlockCache() {
    /*CACHE-ENC-v2.4.3b: order matters. (1) IDB owns the big collections
      after the first flush, so restore them FIRST — while `users` is still
      populated — then reload the LS-owned collections. reloadLocal() skips
      the IDB-owned big ones, so the globals are never left as seeds/empty
      mid-login (that transient state broke U25/U32/U43 in the first
      v2.4.3 run: the beneficiary fill was lost and the post-delete guard
      saw no users). (2) Re-apply the boot migration to the real data: the
      pilot beneficiary fill is memory-only (migrateSeedCustodians saves
      only when new users are created), so a plain reload would lose it.
      (3) Save the admin blob NOW so it is an envelope right after login
      even offline (V243-10). (4) The bulk re-encryption + IDB flush move
      to the background — the login itself must stay fast; the cache was
      plaintext before the login anyway, and the steady state (checked by
      the driver poll) is fully encrypted. */
    try { await v2ApplyIdbData(); } catch (e) {}
    this.reloadLocal();
    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}
    try { renderAll(); } catch (e) {}
    try { admin.saveLocal(); } catch (e) {}
    try { setTimeout(function () { try { store._persistLocal(); } catch (e) {} try { if (window.v2IdbFlush) v2IdbFlush(); } catch (e) {} }, 0); } catch (e) {}
  }"""),
    # ---- F2a: reloadLocal — skip IDB-owned big collections (first block) ----
    (T, """  reloadLocal() {
    try { admin.loadLocal(); } catch (e) {}
    try { entries = store.loadEntries(); } catch (e) {}
    try { lessons = store.loadLessons(); } catch (e) {}
    try { deliveries = store.loadDeliveries(); } catch (e) {}
    try { users = store.loadUsers(); } catch (e) {}""",
     """  reloadLocal() {
    try { admin.loadLocal(); } catch (e) {}
    /*CACHE-ENC-v2.4.3b: when the IDB owns the big collections (after the
      first flush removed their LS keys), do NOT re-read them from LS —
      the loaders return seeds/[] for a missing key and the globals would
      sit empty until v2ApplyIdbData restores them. v2ApplyIdbData runs
      before this (see unlockCache). */
    var idbOwns = false;
    try { idbOwns = !!window.__v2IdbOn; } catch (e) { idbOwns = false; }
    if (!idbOwns) {
      try { entries = store.loadEntries(); } catch (e) {}
      try { lessons = store.loadLessons(); } catch (e) {}
      try { deliveries = store.loadDeliveries(); } catch (e) {}
      try { users = store.loadUsers(); } catch (e) {}
    }"""),
    # ---- F2b: reloadLocal — skip IDB-owned big collections (tickets/servers/netEquip) ----
    (T, """    try { tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket); } catch (e) {}
    try { servers = loadColl(KEY_SRVS, __SERVERS_DATA__).map(normalizeServer); } catch (e) {}
    try { netEquip = loadColl(KEY_NETEQ, __NETEQ_DATA__).map(normalizeNetEq); } catch (e) {}""",
     """    if (!idbOwns) {
      try { tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket); } catch (e) {}
      try { servers = loadColl(KEY_SRVS, __SERVERS_DATA__).map(normalizeServer); } catch (e) {}
      try { netEquip = loadColl(KEY_NETEQ, __NETEQ_DATA__).map(normalizeNetEq); } catch (e) {}
    }"""),
    # ---- F3a: verifyPassword — server-ok return: derive before unlock ----
    (T, """          return { ok: true, level: 'sup', token: d.token || null, hash: h };""",
     """          /*CACHE-ENC-v2.4.3b: derive the cache key BEFORE unlock() —
            the login event is logged inside unlock() and its write must be
            encrypted: a saveColl before the key exists is dropped by the
            per-key guard and reloadLocal then clobbers the log (U7). */
          await kbCache.deriveAndSet(pw);
          return { ok: true, level: 'sup', token: d.token || null, hash: h };"""),
    # ---- F3b: verifyPassword — 404 path ----
    (T, """          if (h === this.sup.hash) { this.syncWithServer(); return { ok: true, level: 'sup', token: null, hash: h }; }""",
     """          if (h === this.sup.hash) { this.syncWithServer(); await kbCache.deriveAndSet(pw); return { ok: true, level: 'sup', token: null, hash: h }; }"""),
    # ---- F3c: verifyPassword — local path ----
    (T, """    if (h === this.sup.hash) return { ok: true, level: 'sup', token: null, hash: h };""",
     """    if (h === this.sup.hash) { await kbCache.deriveAndSet(pw); return { ok: true, level: 'sup', token: null, hash: h }; }"""),
    # ---- F3d: verifyOperator — server-ok return ----
    (T, """          return { ok: true, name: d.name || entry.name, mustChange: !!d.mustChange, hash: h, token: d.token || null };""",
     """          /*CACHE-ENC-v2.4.3b: derive before unlock() (see verifyPassword). */
          await kbCache.deriveAndSet(pw);
          return { ok: true, name: d.name || entry.name, mustChange: !!d.mustChange, hash: h, token: d.token || null };"""),
    # ---- F3e: verifyOperator — local path ----
    (T, """    if (h === entry.hash) return { ok: true, name: entry.name, mustChange: !!entry.mustChange, hash: h };""",
     """    if (h === entry.hash) { await kbCache.deriveAndSet(pw); return { ok: true, name: entry.name, mustChange: !!entry.mustChange, hash: h }; }"""),
    # ---- F3f: SSO — derive before unlock ----
    (T, """      if (d.ok && d.token) {
        closeAdminDlg();
        admin.unlock('op', d.name || u, d.token);
        /*CACHE-ENC-v2.4.3: SSO has no local password — the cache key comes
          from the session token (the cache locks again after reload, when
          the token is gone, and re-syncs from the server on the next SSO). */
        await kbCache.deriveAndSet('sso:' + d.token);
        await kbCache.unlockCache();""",
     """      if (d.ok && d.token) {
        closeAdminDlg();
        /*CACHE-ENC-v2.4.3: SSO has no local password — the cache key comes
          from the session token (the cache locks again after reload, when
          the token is gone, and re-syncs from the server on the next SSO).
          CACHE-ENC-v2.4.3b: derive BEFORE unlock() — the login event is
          logged inside unlock() and its write must be encrypted (see U7). */
        await kbCache.deriveAndSet('sso:' + d.token);
        admin.unlock('op', d.name || u, d.token);
        await kbCache.unlockCache();"""),
]

failed = []
for fname, old, new in REPLACEMENTS:
    with open(fname, encoding='utf-8') as f:
        src = f.read()
    n = src.count(old)
    if n != 1:
        failed.append(f'{fname}: anchor found {n}x (expected 1x): {old[:70]!r}')
        continue
    with open(fname, 'w', encoding='utf-8') as f:
        f.write(src.replace(old, new))
    print(f'OK: {fname}: {old[:60]!r} (1x)')

if failed:
    print('FAILED:')
    for x in failed:
        print('  ' + x)
    sys.exit(1)
print('apply_patch_v243b.py: all replacements applied.')
