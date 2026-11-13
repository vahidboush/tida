#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch driver/check-v28.js — fix the 5 v28e fails (all one root cause).

Root cause (diagnosed from the v28e DB + logs, see §25):
  v28-7 assumed ablagh 9003 would mint an a10 ticket, but ablagh tickets are
  created ONLY for systems CHANGED vs the person's current accesses
  (ablagh.go). The fresh seed already holds a10, so 9003 minted only the a05
  revoke ticket. v28d passed by accident: its server had lost the user record,
  so the ablagh created a fresh all-unchecked user and minted 4 grant tickets.
  v28-8 additionally filtered status==='new', but ablagh tickets with an
  assignee are 'open' — so it picked a seed ticket (U-P046) with no chat row.

Fix (check-only; the app behaved correctly — no app change):
  A. v28-6b precondition: revoke a10 from U-P001 via the edit form before 9003,
     verified server-side. Then 9003 grants a10 -> ticket to R-P22.
  B. v28-8: pick the newest ablagh-origin ticket (new/open/pending), not the
     newest 'new' ticket overall.
  C. Update the stale v28-12 comment (duplicate-person workaround no longer applies).

Anchor-based, idempotent, fail-loud: each anchor must occur exactly once.
"""
import sys

PATH = '/home/hatch/workspace/kb-app/v2/driver/check-v28.js'
src = open(PATH, encoding='utf-8').read()
orig = src

def once(anchor, label):
    n = src.count(anchor)
    if n != 1:
        print(f'FAIL {label}: anchor occurs {n} times (want 1)')
        sys.exit(1)

# --- Edit A: insert the v28-6b precondition before the 9003 srvCall ---
anchor_a = "  const ab3 = await srvCall('/api/ablagh', { number: '۹۰۰۳'"
once(anchor_a, 'A')
block_a = """  // v2.8-PRE9003: ablagh mints a ticket only for a CHANGED system (ablagh.go:
  // diff vs the person's current accesses). The seed already holds a10, so
  // 9003 can only grant a10 (-> R-P22) if a10 is revoked first. Revoke it via
  // the edit form and verify server-side before submitting 9003. (v28d passed
  // by accident: its server had lost the user record, so the ablagh created a
  // fresh all-unchecked user; a fresh seed never does that - see §25.)
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var w=document.getElementById('userAccessesWrap'); if (w && w.style.display==='none') document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ var c=document.querySelector('#userAccesses .arow[data-key="a10"] .acheck'); if (c) { c.checked=false; c.dispatchEvent(new Event('change', { bubbles: true })); } return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await pullNow();
  const pre9003 = await srvCall('/api/state', null, tok3);
  const uPre = ((pre9003.body || {}).users || []).find(function(x){ return x.nationalId === '1389296078'; });
  const a10Pre = uPre ? (uPre.accesses || []).find(function(x){ return x.key === 'a10'; }) : null;
  check('v28-6b precondition: a10 revoked from حسین before ابلاغ ۹۰۰۳', !!a10Pre && a10Pre.checked === false, JSON.stringify(a10Pre));
"""
if 'v28-6b precondition' in src:
    print('SKIP A: already applied (idempotent)')
else:
    src = src.replace(anchor_a, block_a + anchor_a, 1)
    print('OK A: precondition inserted')

# --- Edit B: v28-8 filter — ablagh origin, not status 'new' ---
anchor_b = "    var nt = (tickets || []).filter(function(t){ return t.status === 'new'; }).sort(function(a, b){ return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); })[0];"
once(anchor_b, 'B')
new_b = """    // ablagh tickets with an assignee are 'open', not 'new' (see v28-11) - filter by origin, not by 'new'.
    var nt = (tickets || []).filter(function(t){ return t.origin === 'ablagh' && (t.status === 'new' || t.status === 'open' || t.status === 'pending'); }).sort(function(a, b){ return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); })[0];"""
src = src.replace(anchor_b, new_b, 1)
print('OK B: v28-8 filter fixed')

# --- Edit C: stale duplicate-person comment on v28-12 ---
anchor_c = """  // Open the thread of the a10 ticket's actual requester (the 9003 tickets went
  // to a duplicate person record — see §25 — so U-P001's thread may not hold it)."""
once(anchor_c, 'C')
new_c = """  // Open the thread of the a10 ticket's actual requester (after the v28-6b
  // precondition the 9003 tickets belong to U-P001, so this is U-P001's thread)."""
src = src.replace(anchor_c, new_c, 1)
print('OK C: v28-12 comment updated')

if src == orig:
    print('NO CHANGE (all already applied)')
else:
    open(PATH, 'w', encoding='utf-8').write(src)
    print('WROTE', PATH)
