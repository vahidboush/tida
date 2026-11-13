#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch work/template-v2.html — v28-8 dot (mockup parity gap, app fix).

Root cause (v28f: v28-8 dot:false on U-P001's row):
  renderTicketChat lit the unread dot only for status 'new'. But an ablagh
  ticket with an assignee is 'open', not 'new' — so a person with a PENDING
  ablagh item never got a dot. The user-approved mockup
  (staging/v27-chat-mockup.html) shows the dot on حسین's row precisely
  because he has a PENDING ablagh item («دسترسی اتوماسیون اداری — در انتظار
  تأیید»), while مریم — whose ticket is merely in progress («قطعی شبکه —
  در حال بررسی») — has NO dot. So the dot must also light for an unresolved
  ablagh ticket (awaiting the expert's confirm/cut), but NOT for a plain
  in-progress ticket.

Fix: dot = status 'new' OR (origin 'ablagh' AND status in new/open/pending).
Marker: /*v2.8-DOT*/. Anchor-based, idempotent, fail-loud.
"""
import sys

PATH = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
src = open(PATH, encoding='utf-8').read()

anchor = "    const hasNew = c.tickets.some(t => t.status === 'new');"
if 'v2.8-DOT' in src:
    print('SKIP: already applied (idempotent)')
    sys.exit(0)
n = src.count(anchor)
if n != 1:
    print(f'FAIL: anchor occurs {n} times (want 1)')
    sys.exit(1)

new = """    /*v2.8-DOT: dot = a fresh ticket OR an ablagh ticket still awaiting the expert's confirm/cut.
      نقطه = تیکت تازه یا تیکت ابلاغِ هنوز حل‌نشده (در انتظار تأیید کارشناس).
      The mockup (v27-chat-mockup.html, user-approved) shows the dot on حسین's row
      because he has a PENDING ablagh item — and a pending ablagh ticket is 'open'
      (assigned), not 'new', so the old 'new'-only rule never lit the dot for it.
      A plain in-progress ticket (mockup مریم: «قطعی شبکه — در حال بررسی») has no dot. */
    const hasNew = c.tickets.some(t => t.status === 'new' || (t.origin === 'ablagh' && ['new', 'open', 'pending'].indexOf(t.status) >= 0));"""
src = src.replace(anchor, new, 1)
open(PATH, 'w', encoding='utf-8').write(src)
print('OK: dot condition widened (v2.8-DOT)')
