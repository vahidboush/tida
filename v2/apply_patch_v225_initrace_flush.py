#!/usr/bin/env python3
"""apply_patch_v225_initrace_flush.py — v2.25-INIT-RACE-FLUSH product fix.

Root cause (proven — standalone v225 re-run: 47/1, only V225-26):
  1. The sw session (winA) stashed a 409: the pending-409 key
     'kb-pending-409-v3' is present in the sw partition's Local Storage
     leveldb after the run (profile-v225/Partitions/v225-sw/...).
  2. Only two code sites stash a 409: init()'s SEED branch (line 4313,
     requires version 0 + an empty server — the server was at v8, not
     empty, so excluded) and _saveOnce()'s whole-state POST branch
     (line 4371). The stash therefore came from a whole-state POST 409
     in winA. The driver makes NO edit on winA before V225-26 (only
     reads + an 8s sleep; the 5s pull is read-only), so the only save
     that could 409 is the login-time init flush (v2.25-INIT-RACE).
  3. The flush's chain: a local mutation during init's GET trips the
     fingerprint guard -> _applyState is skipped and store.version is
     restored to the stale _verBefore (0 on a fresh partition; the
     server was at 8) so the 5s pull re-fetches the skipped records.
     The flush save then runs v2RecordSave (per-record, version-safe)
     which returns false here — the only local diff is the login-log
     entry, which role-sw may not write (v2RecWritable) — and falls
     back to a whole-state POST gated on the STALE baseVersion.
     baseVersion 0 vs server 8 -> 409 -> _stashPending409() ->
     the conflict bar shows on a session whose user made no
     conflicting edit at all. V225-25 still passes (the version
     advances via the pull), so only the bar check fails.
     Batteries 5/6 passed V225-26 with the same code because the
     guard tripping is timing-dependent (a mutation landing inside
     the GET window); the standalone run is faster, so it tripped.
  4. This is a PRODUCT bug and a regression from v2.25-INIT-RACE
     (the flush is new in v2.25): the init flush must never whole-state
     POST with a version the guard deliberately held stale. The
     record path is version-safe (per-record baseVersions from a
     fresh establish) and carries every real edit; the whole-state
     fallback in a flush can only 409 spuriously (or, if it
     succeeded, silently revert another user's change — BUG8-M1).

Fix (template-v2.html only):
  - init()'s flush sets _flushRecordsOnly and goes through save().
  - _saveOnce() consumes the flag on entry; when the flag is set and
    v2RecordSave returns false, the whole-state POST is skipped:
    persist locally, clear _savePending, return. The pending change
    stays local and reaches the server on the next (correct-version)
    save via the record path; a no-op flush can never 409 again.

Anchor-based, idempotent (SKIP when the new text is already present),
fail-loud (non-zero exit when an anchor is missing or ambiguous).
Usage: python3 apply_patch_v225_initrace_flush.py
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = U / 'work' / 'template-v2.html'

MARK = 'v2.25-INIT-RACE-FLUSH'


def rep(path, old, new, name):
    text = path.read_text()
    if new in text:
        print(f'SKIP {name}: already applied')
        return
    n = text.count(old)
    if n != 1:
        print(f'FAIL {name}: anchor found {n} times (expected 1)')
        sys.exit(1)
    path.write_text(text.replace(old, new))
    print(f'OK {name}')


# 1. init()'s flush: record-path only.
rep(TPL,
    """      /* v2.25-INIT-RACE: a save requested while init was in flight
         (mode was 'offline') only persisted locally — flush it now
         that we are back online. _saveOnce clears _savePending on
         success; if this flush fails the flag stays set. */
      if (this._savePending) this.save();""",
    """      /* v2.25-INIT-RACE: a save requested while init was in flight
         (mode was 'offline') only persisted locally — flush it now
         that we are back online. _saveOnce clears _savePending on
         success. v2.25-INIT-RACE-FLUSH: the flush is record-path
         only — the fingerprint guard may have restored a stale
         version for the pull, and a whole-state POST gated on it
         spuriously 409s (V225-26) or reverts others' changes. */
      if (this._savePending) { this._flushRecordsOnly = true; this.save(); }""",
    'init-flush-records-only')

# 2. _saveOnce(): consume the flag on entry; skip the whole-state
#    fallback while it is set.
rep(TPL,
    """  async _saveOnce() {
    if (this.mode === 'network' && this.online) {""",
    """  async _saveOnce() {
    /* v2.25-INIT-RACE-FLUSH: consumed by the first _saveOnce after the
       init flush sets it (the save chain serializes, so that is the
       flush itself); a later user save is unaffected. */
    const _flushRecordsOnly = !!this._flushRecordsOnly; this._flushRecordsOnly = false;
    if (this.mode === 'network' && this.online) {""",
    'saveonce-consume-flag')

rep(TPL,
    """        if (await v2RecordSave.call(this)) { this._savePending = false; this._postHistory(); return; }
        const r = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify(body) }, 8000);""",
    """        if (await v2RecordSave.call(this)) { this._savePending = false; this._postHistory(); return; }
        if (_flushRecordsOnly) { /* v2.25-INIT-RACE-FLUSH: the record path could not express this flush (no writable diff / meta change / establish failed) — never whole-state POST it with the guard-held stale version (spurious 409, V225-26). The change is already persisted locally and reaches the server on the next correct-version save. */
          this._savePending = false; this._persistLocal(); return; }
        const r = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify(body) }, 8000);""",
    'saveonce-skip-whole-on-flush')

print('done.')
