#!/usr/bin/env python3
"""v2.4.3d — normalizeTicket: coerce numeric (epoch-millis) ticket dates.

Root cause (found 12 Nov 2026, full-suite org run):
  The employee portal (server portal.go:414) stores ticket dates as epoch
  millis NUMBERS (createdAt/updatedAt/message ts/history ts), while the
  main app uses ISO strings — and the ticket list renders
  `t.createdAt.slice(0, 10)`. A portal ticket therefore crashed the ticket
  list render with `TypeError: t.createdAt.slice is not a function`.
  In the full suite the org driver runs against the SHARED test server,
  which already holds the portal ticket created by the v2 driver's Part B
  ('تست پورتال', createdAt 1794439529389) — so org S2/S3 failed with a
  renderer exception. Standalone org runs (fresh server) never saw it.
  The server's numeric format is its own API contract (portal_test.go
  encodes numeric createdAt), so the fix is client-side tolerance here —
  normalizeTicket is the single choke point for every ticket load
  (boot, reloadLocal, _applyState). fmtJalaliDT already accepts numbers
  (new Date(ts)), so message/history ts need no coercion.

Anchored, idempotent, fail-loud. Run once; re-running is a no-op.
"""
import io, sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

OLD = """  t.createdAt = t.createdAt || new Date().toISOString();
  t.updatedAt = t.updatedAt || t.createdAt;
  t.firstResponseAt = t.firstResponseAt || '';"""

NEW = """  t.createdAt = t.createdAt || new Date().toISOString();
  t.updatedAt = t.updatedAt || t.createdAt;
  /*PORTAL-DATE-v2.4.3d: the employee portal stores ticket dates as epoch
    millis (numbers) while the main app uses ISO strings — and the ticket
    list calls createdAt.slice(0, 10). Coerce numeric dates to ISO here;
    normalizeTicket is the single choke point for every ticket load. */
  ['createdAt', 'updatedAt', 'firstResponseAt', 'resolvedAt', 'closedAt', 'slaFirstDue', 'slaResolveDue'].forEach(function (k) { if (typeof t[k] === 'number') t[k] = new Date(t[k]).toISOString(); });
  t.firstResponseAt = t.firstResponseAt || '';"""

MARKER = 'PORTAL-DATE-v2.4.3d'

def main():
    s = io.open(P, encoding='utf-8').read()
    if MARKER in s:
        print('v243d: already applied (marker present) — no-op')
        return 0
    n = s.count(OLD)
    if n != 1:
        print(f'v243d: FAIL — anchor found {n} times (expected 1)')
        return 1
    s = s.replace(OLD, NEW, 1)
    io.open(P, 'w', encoding='utf-8').write(s)
    print('v243d: applied (numeric ticket dates coerced in normalizeTicket)')
    return 0

if __name__ == '__main__':
    sys.exit(main())
