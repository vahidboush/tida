#!/usr/bin/env python3
# patch_v230_selfsup_fix.py — follow-up to patch_v230_selfsup_client.py:
# v2PollSec / v2TicketDefaultPrio were declared as bare functions inside
# the first script block, which is an IIFE — so block 2 (renderConfigMgr,
# normalizeTicket) threw "v2PollSec is not defined". Attach them to window
# instead (bare calls resolve through the global object).
import sys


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


def patch(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            """function v2PollSec() {
  const v = +(stats && stats.pollSec);
  return (v >= 5 && v <= 120) ? Math.floor(v) : 5;
}
function v2TicketDefaultPrio() {
  const p = stats && stats.ticketDefaultPrio;
  return ['low', 'medium', 'high', 'urgent'].indexOf(p) >= 0 ? p : 'medium';
}""",
            """window.v2PollSec = function () {
  const v = +(stats && stats.pollSec);
  return (v >= 5 && v <= 120) ? Math.floor(v) : 5;
};
window.v2TicketDefaultPrio = function () {
  const p = stats && stats.ticketDefaultPrio;
  return ['low', 'medium', 'high', 'urgent'].indexOf(p) >= 0 ? p : 'medium';
}; /* v2.30-SELFSUP-FIX: the first script block is an IIFE — bare function
   declarations here are not global, so block 2 must reach them via window */""",
            'selfsup-window-helpers')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch('template-v2.html')
    print('patch_v230_selfsup_fix DONE')
