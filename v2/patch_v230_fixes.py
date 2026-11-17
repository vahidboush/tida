#!/usr/bin/env python3
# patch_v230_fixes.py — fixes found by the v230 battery round 2 (62/68):
#  F1 (V230-45, product bug): employmentTypes never reached the server —
#     the client diffs it via /api/records (V2_REC_COLLS) but the server
#     rejected it: "employmentTypes" was missing from recordCollections
#     (store.go), from applyRecordToState (records.go) and from the
#     persist/load maps (store.go stateRecordLists/setStateRecordLists);
#     the whole-state body in _saveOnce also lacked it. The gate then
#     fail-opened on the empty list (V230-45: موقت accepted, 200 not 403).
#  F2 (V230-105, product bug): the hash-first-login route lived only in the
#     v2BootGate wrapper around admin.unlock — the wrapper is installed
#     only when the gate runs while the store is online, so on a fresh
#     profile (or any programmatic init) unlock() was unwrapped and the
#     deep link never routed (probe-v230-suplog3: navlog empty, view
#     stayed home). Same lesson as the v2.28 session restore: unlock-time
#     work must live in unlock() itself. The navigation is moved into the
#     original admin.unlock; the wrapper's duplicate route() is harmless
#     (route() is idempotent).
# Anchor-based, idempotent, fail-loud.
import os
import sys

MARK = 'v2.30-FIX'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch(path, pairs):
    s = open(path, encoding='utf-8').read()
    for old, new, what in pairs:
        s = rep(s, old, new, what)
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    # --- F1: server-side registration of the employmentTypes collection ---
    patch('work/store.go', [
        ('''\t"departments",              /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */''',
         '''\t"departments",              /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */
\t"employmentTypes",          /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) */''',
         'F1-recordCollections'),
        ('''\t\t"departments": st.Departments,                              /*v2.20-DEPT */''',
         '''\t\t"departments": st.Departments,                              /*v2.20-DEPT */
\t\t"employmentTypes": st.EmploymentTypes,                        /*v2.30-EMPTYPE */''',
         'F1-stateRecordLists'),
        ('''\tst.Departments = lists["departments"]     /*v2.20-DEPT */''',
         '''\tst.Departments = lists["departments"]     /*v2.20-DEPT */
\tst.EmploymentTypes = lists["employmentTypes"] /*v2.30-EMPTYPE */''',
         'F1-setStateRecordLists'),
    ])
    patch('work/records.go', [
        ('''\tcase "departments": /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */
\t\ts.state.Departments = set("departments", s.state.Departments, rec.Data, rec.Deleted, rec.ID)''',
         '''\tcase "departments": /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */
\t\ts.state.Departments = set("departments", s.state.Departments, rec.Data, rec.Deleted, rec.ID)
\tcase "employmentTypes": /*v2.30-EMPTYPE: انواع استخدام — without this case /api/records silently dropped the whole collection (the record diff never landed; the delivery gate fail-opened on the empty list) */
\t\ts.state.EmploymentTypes = set("employmentTypes", s.state.EmploymentTypes, rec.Data, rec.Deleted, rec.ID)''',
         'F1-applyRecordToState'),
    ])
    # --- F1 (client): the whole-state fallback body must carry it too ---
    # --- F2: deep-link navigation inside the original admin.unlock ---
    patch('work/template-v2.html', [
        ('''projects, tasks, taskTemplates, departments } /*v2.3: Mizito; v2.4: task templates*/; /*UNIFIED-v1*/''',
         '''projects, tasks, taskTemplates, departments, employmentTypes } /*v2.3: Mizito; v2.4: task templates*/; /*UNIFIED-v1*/ /* v2.30-EMPTYPE: the whole-state fallback must carry the reference list too — without it a fresh server never learns the seed */''',
         'F1-wholeStateBody'),
        ('''    try { if (token) localStorage.setItem('kb-session-v1', JSON.stringify({ token: token, level: this.level, roleId: this.roleId, username: this.username, accountId: this.accountId, name: actorName, scopes: (this.scopes || []).slice(), ts: Date.now() })); } catch (e) {}
    if (!this._idleTimer) this._idleTimer = setInterval(() => {''',
         '''    try { if (token) localStorage.setItem('kb-session-v1', JSON.stringify({ token: token, level: this.level, roleId: this.roleId, username: this.username, accountId: this.accountId, name: actorName, scopes: (this.scopes || []).slice(), ts: Date.now() })); } catch (e) {}
    /* v2.30-SUPLOG (item 7, F2): a deep link (e.g. #supervisorLog) survives the login — route() re-runs with the real level. This MUST live in unlock() itself, not only in the v2BootGate wrapper: the wrapper is installed only when the gate runs while the store is online, so on a fresh profile (or any programmatic init) unlock() was unwrapped and the deep link never routed (probe-v230-suplog3: no route()/showView() call at all, view stayed home). Same lesson as the v2.28 session restore above. Without a hash, supervisors land on home as before; operators are navigated by the login dialog afterwards (mytasks). */
    try {
      const _h2 = (location.hash || '').replace(/^#/, '');
      if (_h2) route();
      else if (level === 'sup') showView('home');
    } catch (e) { try { showView('home'); } catch (e2) {} }
    if (!this._idleTimer) this._idleTimer = setInterval(() => {''',
         'F2-unlockDeepLink'),
    ])
    # --- F3 (V230-73): meta baseline must predate the snapshot establish ---
    patch('work/template-v2.html', [
        ('''  var diffSnap = null;
  if (!st._recSnapFull) {
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */''',
         '''  var diffSnap = null;
  if (!st._recSnapFull) {
    /* v2.30-LOGINBG (item 16, F3): capture the META baseline BEFORE establish refreshes it — establish() rewrites _recMeta from the CURRENT globals, so a meta-only change (e.g. stats.loginBg deleted by «بازگشت به پیش‌فرض») would compare equal and needWhole would stay false; the record diff then succeeds and the whole-state POST (the only carrier of stats) never runs, so the server keeps the stale value (V230-73: local null, server still had the image, no /api/state POST at all). The RECORD snapshot must still come from the fresh establish (v2.25-SNAP-EMPTY), only the meta baseline is pre-establish. */
    var _oldMeta = st._recMeta || {};
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */''',
         'F3-metaBaseline'),
        ('''    diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };''',
         '''    diffSnap = { snap: st._recSnap || {}, meta: _oldMeta, seen: st._recSnapSeen || {} }; /* v2.30-LOGINBG (F3): meta baseline is pre-establish — see above */''',
         'F3-diffSnapMeta'),
    ])
