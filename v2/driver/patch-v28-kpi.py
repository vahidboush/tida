#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch work/template-v2.html — A1: KPIs/region/summary never render in chat mode.

Root cause (battery: V1 fail + user-visible bug):
  renderTicketList() returned early in chat mode (renderTicketChat(); return;)
  BEFORE renderTicketKpis()/renderTicketRegionBox()/renderTicketStatusSummary().
  With the v2.8 chat-first default (ticketViewMode='chat', line 5233), opening
  the tickets page left the three sibling boxes (شاخص‌های تیکت، منطقه/سازمان،
  خلاصه وضعیت — always visible beside the list) stuck on «در حال بارگذاری…»,
  and the V1 check read an empty #ticketKpis. In v2.7 the default was table
  mode, so the boxes rendered on open.

Fix: render the three boxes BEFORE the chat branch (they guard with
if (!el) return; and read from `tickets` directly, so they are safe in both
modes); drop the now-duplicate calls from the table branch.
Marker: /*v2.8-KPI*/. Anchor-based, idempotent, fail-loud.
"""
import sys

PATH = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
src = open(PATH, encoding='utf-8').read()

if 'v2.8-KPI' in src:
    print('SKIP: already applied (idempotent)')
    sys.exit(0)

anchor = """function renderTicketList() {
  if (ticketViewMode === 'chat') { renderTicketChat(); return; } /*v2.7*/
  syncTicketViewMode();
  const _v2all = ticketFilteredList();
  const list = v2Paginate('tickets', _v2all);
  const el = document.getElementById('ticketList');
  if (!el) return;
  renderTicketKpis();
  renderTicketRegionBox(); /*VISUAL-FIX-v2.1: keep the region/org counts in sync */
  renderTicketStatusSummary(); /*VISUAL-FIX-v2.1: keep the status summary in sync */"""
n = src.count(anchor)
if n != 1:
    print(f'FAIL: anchor occurs {n} times (want 1)')
    sys.exit(1)

new = """function renderTicketList() {
  /*v2.8-KPI: KPIs/region/summary render in BOTH modes — the three boxes sit
    beside the list (always visible), but they were only filled in the table
    branch; with the chat-first default (v2.8) they stayed on «در حال بارگذاری…»
    and the V1 check read an empty #ticketKpis. */
  renderTicketKpis();
  renderTicketRegionBox(); /*VISUAL-FIX-v2.1: keep the region/org counts in sync */
  renderTicketStatusSummary(); /*VISUAL-FIX-v2.1: keep the status summary in sync */
  if (ticketViewMode === 'chat') { renderTicketChat(); return; } /*v2.7*/
  syncTicketViewMode();
  const _v2all = ticketFilteredList();
  const list = v2Paginate('tickets', _v2all);
  const el = document.getElementById('ticketList');
  if (!el) return;"""
src = src.replace(anchor, new, 1)
open(PATH, 'w', encoding='utf-8').write(src)
print('OK: KPI/region/summary render in both modes (v2.8-KPI)')
