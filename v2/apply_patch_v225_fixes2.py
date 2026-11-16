#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""apply_patch_v225_fixes2.py — second-wave v2.25 product fixes (battery-1 triage).

Four fixes, all in work/template-v2.html (no Go change):
  F1 v2.25-BUG8-FETCHROSTER — doReq (added by the v2.25 re-auth body-token
     fix) deleted the caller's X-KB-Token header whenever the URL had no
     ?token=, so fetchRoster() — the only header-token caller — always
     sent no token, got 401 and returned null. The client roster then never
     merged server-side additions (V217-4c fixtures, V215-17/19 roster
     disable, V212-11/12 offline-operator sync). Fix: preserve a caller
     header token; also treat a header token as an effective token for the
     401 re-auth/retry branch.
  F2 v2.25-BUG8-BV0-WRITE — the plain BV0 skip broke v220: the supervisor's
     seed departments (client-seeded, server lacks them) were skipped and
     never uploaded. The skip now applies only when the collection is NOT
     writable for this client (client-side mirror of roles.go
     recordWriteCollectionAllowed). Sup: never skip. Guest: only tasks.
     op/net: everything except the sup-only sets and singletons
     stats/bookOverrides. sw (and unknown roles, most restrictive):
     also no netEquip and no restricted sets
     (deliveries/posts/loginLog/accessReviews/ablaghs).
  F3 v2.25-LOGIN-VER — #loginVer is set from APP_VERSION, which lives in
     script block 3 while v2ShowLoginPage() runs in block 2 (V225-12:
     footer read "نسخه "). Set it again right after the APP_VERSION
     declaration so the footer is correct from the moment the scripts load.
  F4 v2.25-GUEST-SCOPE — scopeActive() exempted role-guest, so a guest kept
     the full seed view (V217-28/29/30: 100 users / 30 deliveries / 15
     tickets). Guests are coverage-restricted like every operator; empty
     scopes mean nothing visible. inScopeVals keeps unattributed records
     visible FIRST (the v2.24 order) so the guest's own Mizito task
     (no unit) still shows (MZ16 in check-v2.js).

Idempotent (SKIP when the marker/new text is already present) and
fail-loud (exit 1 on a missing anchor). Run from ~/workspace/kb-app/v2.
"""
import sys

TPL = 'work/template-v2.html'


def rep(text, old, new, name):
    if new in text:
        print('SKIP %s (already applied)' % name)
        return text, False
    if old not in text:
        print('FAIL %s: anchor not found' % name)
        sys.exit(1)
    print('OK   %s' % name)
    return text.replace(old, new, 1), True


def main():
    with open(TPL, encoding='utf-8') as f:
        t = f.read()
    n = 0

    # --- F1a: doReq must not strip a caller-supplied header token. ---
    t, c = rep(t, """      const doReq = (token, bodyOverride) => {
        const h = Object.assign({}, headers);
        if (token) h['X-KB-Token'] = token; else delete h['X-KB-Token'];""",
"""      /* v2.25-BUG8-FETCHROSTER: doReq must not strip a token the caller
         passed in opts.headers — fetchRoster() is the only header-token
         caller and the old `else delete` sent it with no token at all
         (401 -> null -> the client roster never merged server additions).
         A body retry (fresh token travels in the JSON body) still drops
         any header token, so a stale header can never shadow it. */
      const doReq = (token, bodyOverride) => {
        const h = Object.assign({}, headers);
        if (typeof bodyOverride !== 'undefined') delete h['X-KB-Token'];
        else if (token) h['X-KB-Token'] = token;
        else if (!headers['X-KB-Token']) delete h['X-KB-Token'];""",
        'F1a-fetchroster-doReq')
    n += c

    # --- F1b: a header token is an effective token for 401 healing. ---
    t, c = rep(t, """      const effTok = tok || bodyTok;""",
"""      /* v2.25-BUG8-FETCHROSTER: a header token (fetchRoster) is an
         effective token too — a 401 on it must heal and retry like a
         URL/body token, not silently return 401 to the caller. */
      const headerTok = (!tok && headers['X-KB-Token']) || null;
      const effTok = tok || bodyTok || headerTok;""",
        'F1b-fetchroster-effTok')
    n += c

    # --- F1c: retry a header-token 401 with the fresh token. ---
    t, c = rep(t, """            if (tok) r = await doReq(admin.token);
            else if (bodyObj) { bodyObj.token = admin.token; r = await doReq(null, JSON.stringify(bodyObj)); }""",
"""            if (tok || headerTok) r = await doReq(admin.token);
            else if (bodyObj) { bodyObj.token = admin.token; r = await doReq(null, JSON.stringify(bodyObj)); }""",
        'F1c-fetchroster-retry')
    n += c

    # --- F2a: v2RecWritable helper (client mirror of roles.go write gate). ---
    t, c = rep(t, """function v2RecDiff(store, snapOverride) {""",
"""/* v2.25-BUG8-BV0-WRITE: client-side mirror of the server write gate
   (work/roles.go recordWriteCollectionAllowed -> recordCollectionAllowed).
   A record in globals but absent from the snapshot is either (a) a
   server-filtered reference record this client may not write — skip it,
   or (b) a client-seeded record the server simply does not have yet —
   upload it with baseVersion 0 (the supervisor's seed departments are
   the case that proved the plain skip wrong: v220 V220-16/39/42 — the
   seed departments never reached the server and a fresh load lost them).
   Derived from admin.level / admin.roleId only (the server view is
   viewForRole(level, roleId)); unknown roles take the most restrictive
   view, like the server. */
var V2_SUP_ONLY_COLLS = ['roles', 'departments', 'ticketCategories', 'accessTypes', 'userStatuses', 'cannedReplies'];
function v2RecWritable(coll, id) {
  if (admin.level === 'sup' || admin.roleId === 'role-admin' || admin.roleId === 'role-sup') return true;
  if (admin.roleId === 'role-guest') return coll === 'tasks';
  if (V2_SUP_ONLY_COLLS.indexOf(coll) >= 0) return false;
  if (coll === 'singletons' && (id === 'stats' || id === 'bookOverrides')) return false;
  if (coll === 'cleared' && (V2_SUP_ONLY_COLLS.indexOf(id) >= 0 || id === 'stats' || id === 'bookOverrides')) return false;
  if (coll === 'msgSpaces' || coll === 'msgMessages') return false;
  if (coll === 'trash' || coll === 'history') return false;
  var rid = admin.roleId || '';
  var sw = rid === 'role-sw' || (rid !== '' && rid !== 'role-op' && rid !== 'role-net');
  if (sw) {
    if (coll === 'netEquip') return false;
    if (coll === 'deliveries' || coll === 'posts' || coll === 'loginLog' || coll === 'accessReviews' || coll === 'ablaghs') return false;
    if (coll === 'cleared' && (id === 'netEquip' || id === 'deliveries' || id === 'posts' || id === 'loginLog' || id === 'accessReviews' || id === 'ablaghs')) return false;
  }
  return true;
}
function v2RecDiff(store, snapOverride) {""",
        'F2a-recWritable-helper')
    n += c

    # --- F2b: gate the BV0 skip on writability. ---
    t, c = rep(t, """      if (snapSeen[key]) return; /* v2.25-BUG8-BV0: loaded but never in the snapshot — not new, never re-send with baseVersion 0. */""",
"""      /* v2.25-BUG8-BV0-WRITE: loaded but never in the snapshot — skip
         ONLY when this client may not write the collection (a filtered
         reference record); a writable record the server lacks is a
         client-seeded record and must still be uploaded with bv=0. */
      if (snapSeen[key] && !v2RecWritable(coll, id)) return;""",
        'F2b-recDiff-writability-gate')
    n += c

    # --- F2c: correct the (now wrong) safety claim in the BV0 comment. ---
    t, c = rep(t, """     Sending it as new with baseVersion 0 (the old behaviour) made a
     filtered client's first record save a ~250-record batch the server
     refuses wholesale with 403 (SEC-v2: one unwritable collection, e.g.
     roles/departments, rejects the batch); the save then fell back to
     whole-state and 409'd on any concurrent version bump, losing the
     edit (probe-v225-bug8b V-A/V-C: an operator's retire vanished with
     a conflict bar). Only a record the client did NOT have when the
     snapshot was taken is genuinely new. This is safe: the server's
     write gate falls back to its read gate (roles.go
     recordWriteCollectionAllowed -> recordCollectionAllowed), so a
     record the snapshot withholds is unwritable for this client anyway
     — skipping it can never lose a legitimate edit. */""",
"""     Sending it as new with baseVersion 0 (the old behaviour) made a
     filtered client's first record save a ~250-record batch the server
     refuses wholesale with 403 (SEC-v2: one unwritable collection, e.g.
     roles/departments, rejects the batch); the save then fell back to
     whole-state and 409'd on any concurrent version bump, losing the
     edit (probe-v225-bug8b V-A/V-C: an operator's retire vanished with
     a conflict bar). Only a record the client did NOT have when the
     snapshot was taken is genuinely new. A record the client DID have
     but the snapshot withholds is skipped ONLY when it is unwritable
     for this client (v2RecWritable — the client mirror of the server
     write gate); a writable one is a client-seeded record the server
     lacks and is still uploaded with baseVersion 0 (v220: the
     supervisor's seed departments). */""",
        'F2c-BV0-comment-correction')
    n += c

    # --- F3: set #loginVer right after APP_VERSION is declared. ---
    t, c = rep(t, """const APP_VERSION = '2.25';
const VIEW_TITLES = {""",
"""const APP_VERSION = '2.25';
/* v2.25-LOGIN-VER: v2ShowLoginPage() (script block 2) reads APP_VERSION,
   which lives here in block 3 — it ran before this line existed, so the
   login footer read "نسخه " (V225-12). Set the footer again now, so it
   is correct from the moment the scripts load, whatever the boot timing. */
try { var _lv = document.getElementById('loginVer'); if (_lv) _lv.textContent = 'نسخه ' + APP_VERSION; } catch (e) {}
const VIEW_TITLES = {""",
        'F3-loginVer-after-APP_VERSION')
    n += c

    # --- F4a: scopeActive() must restrict guests too. ---
    t, c = rep(t, """function scopeActive() { return admin.level !== 'none' && admin.levelRank(admin.level) < 2 && admin.roleId !== 'role-guest'; } /* v2.17-COVERAGE-SCOPE: every operator (op/net/sw) is coverage-restricted now — empty scopes no longer mean "all units"; guests keep their own view logic */""",
"""function scopeActive() { return admin.level !== 'none' && admin.levelRank(admin.level) < 2; } /* v2.25-GUEST-SCOPE: every operator INCLUDING guests is coverage-restricted — empty scopes mean nothing visible (the guest exemption kept the full seed view: 100 users / 30 deliveries / 15 tickets, V217-28/29/30). Guests keep only their own view logic where the code says so explicitly. */""",
        'F4a-scopeActive-guest')
    n += c

    # --- F4b: unattributed-first order in inScopeVals (v2.24 order). ---
    t, c = rep(t, """  if (!scopeActive()) return true; /* supervisor/manager/guest: unrestricted */
  const cov = coverageUnits();
  if (!cov || !cov.length) return false; /* v2.17-COVERAGE-SCOPE: no coverage = nothing visible (an operator with no scopes used to see everything) */
  if (!v.length) return true; /* unattributed records stay visible */""",
"""  if (!scopeActive()) return true; /* supervisor/manager: unrestricted */
  const cov = coverageUnits();
  /* v2.25-GUEST-SCOPE: unattributed records stay visible FIRST (the
     v2.24 order) — the guest's own Mizito task has no unit and hiding it
     broke the guest view (MZ16). Attributed records with no coverage
     still return false below. */
  if (!v.length) return true; /* unattributed records stay visible */
  if (!cov || !cov.length) return false; /* v2.17-COVERAGE-SCOPE: no coverage = nothing visible (an operator with no scopes used to see everything) */""",
        'F4b-inScopeVals-order')
    n += c

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('applied %d rep(s)' % n)


if __name__ == '__main__':
    main()
