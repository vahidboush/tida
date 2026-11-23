#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v237_fix2.py — v2.37 آیتم ۲ (MENURESET): کلیک منو = شروع تازه نما.
لنگرمحور، idempotent، fail-loud. اجرا از ~/workspace/kb-app/v2:
  python3 patch_v237_fix2.py
"""
import sys

TPL = 'work/template-v2.html'
MARK = 'v2.37-MENURESET'


def rep(text, old, new, must=1):
    if new in text:
        print('SKIP (already applied): ' + old[:60])
        return text
    n = text.count(old)
    if n != must:
        print('FAIL: anchor found %d times (want %d): %r' % (n, must, old[:90]))
        sys.exit(1)
    return text.replace(old, new, 1)


def main():
    with open(TPL, encoding='utf-8') as f:
        t = f.read()

    # 1) تابع مرکزی ریست — درست پیش از showView.
    reset_fn = """// ریست شروع تازه نما با کلیک منو — فیلترها به پیش‌فرض، جست‌وجوها خالی، کشوها بسته، جزئیات و پیش‌نویس‌ها پاک؛ عیب‌یاب و دفترچه دست نمی‌خورند (استاندارد ناوبری v2.37). /*v2.37-MENURESET*/
function menuResetView() {
  ticketStatusFilter = ''; ticketPrioFilter = ''; ticketCatFilter = ''; ticketAssigneeFilter = ''; ticketRequesterFilter = ''; ticketDateFrom = ''; ticketDateTo = ''; ticketQueue = 'all';
  ticketUnitFilter = ''; ticketRegionFilter = ''; ticketRegionView = 'region';
  serverKindFilter = 'all'; serverUnitFilter = ''; serverStatusFilter = '';
  netEqTypeFilter = ''; netEqUnitFilter = ''; netEqStatusFilter = ''; netEqTagFilter = '';
  delivTypeFilters = []; delivGroupFilters = []; delivTagFilter = ''; delivStatusFilter = ''; delivHasItemsOnly = false; delivHasBeneficiaryOnly = false; delivPage = 1;
  userStatusFilter = '';
  histAction = 'all'; histKind = 'all';
  trashExpiringOnly = false;
  mzViewMode = 'board';
  currentTicketId = null;
  closeDrawers();
  resetTicketForm(); /* پاک‌کردن پیش‌نویس فرم ثبت تیکت */
  openCode = null; openLes = null; quiz = null; bookFullCh = null; msgCurrentSpaceId = '';
  aiLastTriage = null; aiLastDraft = ''; aiPanelTicketId = '';
  const _ar = document.getElementById('aiTicketResult'); if (_ar) _ar.innerHTML = '';
  const _ac = document.getElementById('aiCmdResult'); if (_ac) _ac.innerHTML = '';
  const _aci = document.getElementById('aiCmdInput'); if (_aci) _aci.value = '';
  ['userQ', 'serverQ', 'netEqQ', 'delivQ', 'mzQ', 'homeQ', 'ticketQ', 'ticketRequesterInput', 'ticketChatQ'].forEach(function (id) { const el = document.getElementById(id); if (el) el.value = ''; });
}
function showView(v, pushHash, fromMenu) {"""
    t = rep(t, 'function showView(v, pushHash) {', reset_fn)

    # 2) showView پارامتر سوم می‌گیرد و ریست را بعد از گیت نقش و set شدن view — و پیش از رندر — صدا می‌زند.
    t = rep(t,
            "  view = v;\n  updateSupLogNav();",
            "  view = v;\n  if (fromMenu) menuResetView(); /*v2.37-MENURESET: کلیک منو = شروع تازه نما — بعد از گیت نقش، پیش از رندر*/\n  updateSupLogNav();")

    # 3) کلیک منوی کناری = fromMenu.
    t = rep(t,
            "document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => b.onclick = () => {\n  const v = b.dataset.view;\n  if (v === 'diag') { diag = { path: null, node: null, stack: [], qIndex: 0, result: null }; }\n  showView(v);\n});",
            "document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => b.onclick = () => {\n  const v = b.dataset.view;\n  if (v === 'diag') { diag = { path: null, node: null, stack: [], qIndex: 0, result: null }; }\n  showView(v, undefined, true); /*v2.37-MENURESET: کلیک منو = شروع تازه نما*/\n});")

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('patch_v237_fix2 OK (%s)' % MARK)


if __name__ == '__main__':
    main()
