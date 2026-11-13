#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch the older drivers for v2.8 behaviour (battery v28 run failures).

Root causes (all diagnosed from the battery log + template, see §25):
  V3  (check-v2.js): tickets open in CHAT mode by default (v2.8) — the table
      and pager are never rendered, so pagination reads 0 rows and the
      pager-next click on a null element kills the driver (DRIVER-ERROR).
      Fix: switch to the table view first.
  v27-20/21/44a (check-v27.js): the timeline DRAWER (#personTimelineDrawer,
      #personTimelineTitle) was intentionally removed in v2.8 — the thread is
      inline (#ticketThreadWrap, #personTimelineHead) per the mockup.
      Fix: wait for the thread wrap; read the title from the head.
  V25-9 / visual-v25 / v26-8 / visual-v244 (version strings): drivers expect
      footer/side v2.6/v2.7; the app correctly shows v2.8. Fix the expectations.
  v26-7 (check-v26.js): menu label «اینونتری کلاینت‌ها» is now «موجودی سیستم‌ها»
      (v2.8 item 3). Fix the expectation.

NOT touched: the typeText "Invalid event object" crash (flaky Electron harness
flake — passed in v28f/v28g; re-run to confirm).

Every edit is anchor-based, idempotent and fail-loud.
"""
import sys

def patch(path, edits):
    src = open(path, encoding='utf-8').read()
    orig = src
    for label, old, new in edits:
        if new in src and old not in src:
            print(f'SKIP {path.split("/")[-1]} {label}: already applied')
            continue
        n = src.count(old)
        if n != 1:
            print(f'FAIL {path.split("/")[-1]} {label}: anchor occurs {n} times (want 1)')
            sys.exit(1)
        src = src.replace(old, new, 1)
        print(f'OK {path.split("/")[-1]} {label}')
    if src != orig:
        open(path, 'w', encoding='utf-8').write(src)

D = '/home/hatch/workspace/kb-app/v2/driver/'

# --- check-v2.js: V3 table mode first ---
patch(D + 'check-v2.js', [(
    'V3-table-mode',
    "  const pg = await evj(`(function(){\n    var rows = document.querySelectorAll('#ticketList tbody > tr').length;",
    "  // v2.8: tickets open in chat mode by default — switch to the table view first,\n"
    "  // or the table/pager are never rendered and pagination reads 0 rows.\n"
    "  await ev(`(function(){ var b=document.getElementById('ticketViewTableBtn'); if (b) b.click(); return 'ok'; })()`);\n"
    "  await sleep(500);\n"
    "  const pg = await evj(`(function(){\n    var rows = document.querySelectorAll('#ticketList tbody > tr').length;",
)])

# --- check-v27.js: timeline drawer -> inline thread ---
patch(D + 'check-v27.js', [
    ('v27-20-thread',
     "  const tlOpen = await waitFor(async () => {\n"
     "    const st = await evj(`(function(){ var d=document.getElementById('personTimelineDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open') }); })()`);\n"
     "    return st.open === true;\n"
     "  }, 15000, 'timeline drawer opens');\n"
     "  check('v27-20 timeline drawer opens on conversation click', tlOpen, 'see v27-console.log');",
     "  // v2.8: the timeline drawer is gone — the thread opens inline (mockup); wait for #ticketThreadWrap instead.\n"
     "  const tlOpen = await waitFor(async () => {\n"
     "    const st = await evj(`(function(){ var d=document.getElementById('ticketThreadWrap'); return JSON.stringify({ open: !!d && d.style.display !== 'none' }); })()`);\n"
     "    return st.open === true;\n"
     "  }, 15000, 'timeline thread opens');\n"
     "  check('v27-20 timeline thread opens on conversation click', tlOpen, 'see v27-console.log');"),
    ('v27-21-head',
     "return JSON.stringify({ title: (document.getElementById('personTimelineTitle') || { textContent: '' }).textContent.trim(),",
     "return JSON.stringify({ title: (document.getElementById('personTimelineHead') || { textContent: '' }).textContent.trim(),"),
    ('v27-44a-thread',
     "  const tlOpen2 = await waitFor(async () => {\n"
     "    const st = await evj(`(function(){ var d=document.getElementById('personTimelineDrawer'); return JSON.stringify({ open: !!d && d.classList.contains('open') }); })()`);\n"
     "    return st.open === true;\n"
     "  }, 15000, 'timeline drawer opens (2nd time)');",
     "  const tlOpen2 = await waitFor(async () => {\n"
     "    const st = await evj(`(function(){ var d=document.getElementById('ticketThreadWrap'); return JSON.stringify({ open: !!d && d.style.display !== 'none' }); })()`);\n"
     "    return st.open === true;\n"
     "  }, 15000, 'timeline thread opens (2nd time)');"),
])

# --- check-v25.js: V25-9 footer v2.6 -> v2.8 ---
patch(D + 'check-v25.js', [(
    'V25-9-footer',
    "check('V25-9 AI off: menu hidden, alerts box hidden, footer shows v2.6', offUI.menu === 'none' && offUI.alerts === 'none' && offUI.footer.indexOf('v2.6') >= 0, JSON.stringify(offUI));",
    "check('V25-9 AI off: menu hidden, alerts box hidden, footer shows v2.8', offUI.menu === 'none' && offUI.alerts === 'none' && offUI.footer.indexOf('v2.8') >= 0, JSON.stringify(offUI));",
)])

# --- visual-v25.js: side version v2.7 -> v2.8 ---
patch(D + 'visual-v25.js', [(
    'visual-v25-ver',
    "check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.7', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.7') >= 0, JSON.stringify(off));",
    "check('visual-v25: AI off — menu hidden, alerts hidden, side version v2.8', off.menu === 'none' && off.alerts === 'none' && off.ver.indexOf('v2.8') >= 0, JSON.stringify(off));",
)])

# --- check-v26.js: v26-7 menu name + v26-8 footer version ---
patch(D + 'check-v26.js', [
    ('v26-7-menu',
     "check('v26-7 menu «اینونتری کلاینت‌ها» + badge visible (1 pending)', menu.menu && menu.label.indexOf('اینونتری کلاینت‌ها') >= 0",
     "check('v26-7 menu «موجودی سیستم‌ها» + badge visible (1 pending)', menu.menu && menu.label.indexOf('موجودی سیستم‌ها') >= 0"),
    ('v26-8-footer',
     "check('v26-8 footer version v2.7', menu.ver.indexOf('v2.7') >= 0, menu.ver);",
     "check('v26-8 footer version v2.8', menu.ver.indexOf('v2.8') >= 0, menu.ver);"),
])

# --- visual-v244.js: side + footer v2.7 -> v2.8 ---
patch(D + 'visual-v244.js', [
    ('visual-v244-side',
     "check('visual-v244: side version is v2.7', hd.ver.indexOf('v2.7') >= 0, hd.ver);",
     "check('visual-v244: side version is v2.8', hd.ver.indexOf('v2.8') >= 0, hd.ver);"),
    ('visual-v244-foot',
     "check('visual-v244: footer has new name + v2.7', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.7') >= 0, hd.foot.slice(0, 120));",
     "check('visual-v244: footer has new name + v2.8', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.8') >= 0, hd.foot.slice(0, 120));"),
])

print('ALL DRIVER PATCHES DONE')
