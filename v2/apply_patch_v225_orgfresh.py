#!/usr/bin/env python3
"""v2.25-ORG-FRESH — fresh test server before the org driver (test script only).

Root cause (proven from the drivers, battery 4): the v225 driver changes
the supervisor password server-side 1234 -> NewSupPass123 (item-18 REAUTH,
check-v225.js:332, V225-44/45/46) on the shared test server, and the org
driver logs in with the pilot password 1234 (check-org.js:108) against the
SAME server — run-v2.sh never called setup_server before org, so every org
scenario aborted with 'supervisor login failed' (battery 1 and battery 4;
the v2.25-ORG-LOGIN driver tweak could not fix it — the password itself
had changed). Fix: kill_server + setup_server before org, the same
SERVER-FIRST pattern every ui driver already uses. No product change.

Fail-loud: the anchor must match exactly once. Idempotent: the
v2.25-ORG-FRESH marker must not already be present.
"""
import sys

P = '/home/hatch/workspace/kb-app/v2/run-v2.sh'
s = open(P, encoding='utf-8').read()
assert 'v2.25-ORG-FRESH' not in s, 'marker already present — patch already applied?'

old = """if [ "$WHAT" = all ] || [ "$WHAT" = org ]; then
  # S1 creates uid=new.employee in the test slapd; a previous run leaves it"""
new = """if [ "$WHAT" = all ] || [ "$WHAT" = org ]; then
  # v2.25-ORG-FRESH: org needs a pristine server — the v225 driver changes
  # the supervisor password on the shared server (1234 -> NewSupPass123,
  # item-18 REAUTH test) and org logs in with the pilot password 1234, so
  # without a fresh server every org scenario aborts with 'supervisor login
  # failed' (battery 1 + battery 4). Same SERVER-FIRST pattern as the ui
  # drivers above. (No product change — test script only.)
  kill_server
  setup_server
  # S1 creates uid=new.employee in the test slapd; a previous run leaves it"""
assert s.count(old) == 1, 'org-block anchor count != 1: %d' % s.count(old)
s = s.replace(old, new)
open(P, 'w', encoding='utf-8').write(s)
print('v2.25-ORG-FRESH applied OK')
