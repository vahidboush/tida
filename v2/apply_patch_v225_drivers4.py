#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.25 drivers patch 4 — v29: narrow the realistic seed operators' scopes.

Root cause A (battery 2, V29-9/12/15/16/17/20/21): the realistic seed
operators cover ALL 28 units and their numeric national-ID ids sort before
the R-Pxx fixtures, so ablaghRRPick (first role-op covering the unit, by ID
order — work/ablagh.go:162) always picks a seed operator (1149495006, نیما
عسگری) instead of the fixture the checks expect (R-P02/R-P09/R-P03).
Fix is driver-only (no product change — changing the routing rule to
"most specific match" is a product behaviour change without the user's
explicit approval): after seed-push + fixtures, narrow the 8 seed
operators to the single unit 'حراست' (a real unit in DEFAULT_UNITS that no
v29 check uses — 0 collisions in check-v29.js), so the fixtures win the
routing for every unit the checks use. Node-side roster/sync round-trip:
the server keeps stored salt/hash for entries it already has (main.go
roster/sync merge), so the hash-less public GET can be posted back;
rosterVersion must exceed the server's current version. The client then
re-learns the narrowed scopes via admin.syncWithServer (merge by id,
carries sr.scopes down).

Anchor: the V29-3 check. Idempotent, fail-loud.
"""
import sys

PATH = "driver/check-v29.js"
MARKER = "v2.25-ROUTE-A"

OLD = """  check('V29-3 roster synced (19 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 19 && !!r02 && (r02.scopes || []).indexOf('منطقه ۱') >= 0, 'status=' + roster.status + ' n=' + (roster.body.roster || []).length);
"""

NEW = """  check('V29-3 roster synced (19 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 19 && !!r02 && (r02.scopes || []).indexOf('منطقه ۱') >= 0, 'status=' + roster.status + ' n=' + (roster.body.roster || []).length);

  // v2.25-ROUTE-A (V29-9/12/15/16/17/20/21): the realistic seed operators
  // cover ALL 28 units and their numeric national-ID ids sort before the
  // R-Pxx fixtures, so ablaghRRPick (first role-op covering the unit, by ID
  // order) always picks a seed operator (1149495006) instead of the fixture
  // the checks expect (R-P02/R-P09/R-P03). Narrow the 8 seed operators to
  // the single unit 'حراست' (a real unit no v29 check uses), so the fixtures
  // win the routing for every unit the checks use. Node-side roster/sync
  // round-trip: the server keeps stored salt/hash for entries it already has,
  // so the hash-less public GET can be posted back; rosterVersion must exceed
  // the server's. The client then re-learns the narrowed scopes via
  // admin.syncWithServer (merge by id, carries sr.scopes down).
  const FIXTURE_OPS = ['R-P02', 'R-P03', 'R-P09'];
  const narrowOk = await (async () => {
    const cur = await srvCall('/api/admin/roster', null, tok);
    if (!(cur.status === 200 && Array.isArray(cur.body.roster))) return false;
    const narrowed = cur.body.roster.map(e => {
      if (e.roleId === 'role-op' && FIXTURE_OPS.indexOf(e.id) < 0) return Object.assign({}, e, { scopes: ['حراست'] });
      return e;
    });
    const ver = (cur.body.rosterVersion || 0) + 1;
    const r = await srvCall('/api/admin/roster/sync', { token: tok, roster: narrowed, rosterVersion: ver }, tok);
    return r.status === 200 && r.body && r.body.ok === true && !r.body.stale;
  })();
  check('V29-3b seed operators narrowed to حراست (routing root cause A)', narrowOk);
  const narrowedLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ bad: (admin.roster || []).filter(function(r){ return r.roleId === 'role-op' && ['R-P02','R-P03','R-P09'].indexOf(r.id) < 0 && (r.scopes || []).some(function(s){ return s !== 'حراست'; }); }).length }); })()`);
    return n.bad === 0;
  }, 30000, 'narrowed scopes synced to client');
  check('V29-3c narrowed scopes synced to the client roster', narrowedLearned);
"""

def main():
    with open(PATH, encoding="utf-8") as f:
        text = f.read()
    if MARKER in text:
        print("SKIP: marker already present (idempotent re-run)")
        return 0
    n = text.count(OLD)
    if n != 1:
        print(f"FAIL: anchor found {n} times (expected 1)")
        return 1
    text = text.replace(OLD, NEW)
    with open(PATH, "w", encoding="utf-8") as f:
        f.write(text)
    print("OK: v2.25-ROUTE-A applied to check-v29.js (1 rep)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
