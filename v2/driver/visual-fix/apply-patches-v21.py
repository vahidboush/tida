# -*- coding: utf-8 -*-
"""Apply VISUAL-FIX-v2.1 digits + fonts patches to template-v2.html.
Each replacement asserts its expected occurrence count; aborts on mismatch.
Run: python3 apply-patches-v21.py  (from ~/workspace/kb-app/v2/work)
"""
import sys

PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()
orig = t

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n} occurrences, found {c}: {old[:90]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# ---------------- DIGITS (faNum on display) ----------------
rep("+ '<dt>دارایی</dt><dd>' + esc(ticketAssetLabel(t)) + '</dd>'",
    "+ '<dt>دارایی</dt><dd>' + esc(faNum(ticketAssetLabel(t))) + '</dd>'", 1, 'D1 ticket-asset-label')
rep("esc(s.host || '') + (s.port ? ':' + faNum(s.port) : '') + ' • ' + esc(s.unit || '—') + ' • ' + esc(s.location || '—')",
    "esc(s.host || '') + (s.port ? ':' + s.port : '') + ' • ' + esc(s.unit || '—') + ' • ' + esc(faNum(s.location || '—'))", 1, 'D2 server-list host:port latin + location fa')
rep("(s.host ? esc(s.host) + (s.port ? ':' + faNum(s.port) : '') : '—')",
    "(s.host ? esc(s.host) + (s.port ? ':' + s.port : '') : '—')", 1, 'D3 server-detail host:port latin')
rep("+ '<dt>واحد / محل</dt><dd>' + esc(s.unit || '—') + ' • ' + esc(s.location || '—') + '</dd>'",
    "+ '<dt>واحد / محل</dt><dd>' + esc(s.unit || '—') + ' • ' + esc(faNum(s.location || '—')) + '</dd>'", 1, 'D4 server-detail location')
rep("return '<div class=\"srv-card\"><div class=\"srv-head\"><div><b>' + esc(e.name) + '</b>",
    "return '<div class=\"srv-card\"><div class=\"srv-head\"><div><b>' + esc(faNum(e.name)) + '</b>", 1, 'D5 neteq-card name')
rep("+ '<div class=\"meta\">' + esc(e.location || '—') + ' • ' + esc(e.unit || '—') + '</div>'",
    "+ '<div class=\"meta\">' + esc(faNum(e.location || '—')) + ' • ' + esc(e.unit || '—') + '</div>'", 1, 'D6 neteq-card location')
rep("+ '<div class=\"meta\">سریال: ' + esc(e.serial || '—') + ' • شماره اموال: ' + esc(e.assetNo || '—') + '</div>'",
    "+ '<div class=\"meta\">سریال: ' + esc(e.serial || '—') + ' • شماره اموال: ' + esc(faNum(e.assetNo || '—')) + '</div>'", 1, 'D7 neteq-card assetNo')
rep("+ list.map(e => '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.serial || '—') + '</td><td>' + esc(e.assetNo || '—') + '</td><td>' + esc(e.location || '—') + '</td>",
    "+ list.map(e => '<tr><td>' + esc(faNum(e.name)) + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.serial || '—') + '</td><td>' + esc(faNum(e.assetNo || '—')) + '</td><td>' + esc(faNum(e.location || '—')) + '</td>", 1, 'D8 user-neteq-table')
rep("(u.internalPhone ? ' • داخلی ' + esc(u.internalPhone) : '')",
    "(u.internalPhone ? ' • داخلی ' + esc(faNum(u.internalPhone)) : '')", 1, 'D9 globalsearch internalPhone')
rep("esc(e.name) + '</b> <span class=\"meta\">' + esc(e.serial || e.assetNo || '') + '</span></button>'",
    "esc(faNum(e.name)) + '</b> <span class=\"meta\">' + (e.serial ? esc(e.serial) : esc(faNum(e.assetNo || ''))) + '</span></button>'", 1, 'D10 globalsearch neteq')
rep("<b>کد ملی:</b> ${esc(r.nationalId || '—')}",
    "<b>کد ملی:</b> ${esc(faNum(r.nationalId || '—'))}", 1, 'D11 print nationalId')
rep("<p><b>محل استقرار:</b> ${esc(r.location)}</p>",
    "<p><b>محل استقرار:</b> ${esc(faNum(r.location))}</p>", 1, 'D12 print location')
rep("+ '<dt>کد ملی</dt><dd>' + esc(r.nationalId || '—') + '</dd>'",
    "+ '<dt>کد ملی</dt><dd>' + esc(faNum(r.nationalId || '—')) + '</dd>'", 1, 'D13 deliv-detail nationalId')
rep("+ '<dt>منطقه</dt><dd>' + esc(r.region || '—') + '</dd>'",
    "+ '<dt>منطقه</dt><dd>' + esc(faNum(r.region || '—')) + '</dd>'", 1, 'D14 deliv-detail region')
rep("+ '<dt>محل استقرار</dt><dd>' + esc(r.location || '—') + '</dd>'",
    "+ '<dt>محل استقرار</dt><dd>' + esc(faNum(r.location || '—')) + '</dd>'", 2, 'D15/16 deliv-detail locations x2')
rep("+ '<dt>کد ملی</dt><dd>' + esc(u.nationalId || '—') + '</dd>'",
    "+ '<dt>کد ملی</dt><dd>' + esc(faNum(u.nationalId || '—')) + '</dd>'", 1, 'D17 user-detail nationalId')
rep("+ '<dt>تلفن داخلی</dt><dd>' + esc(u.internalPhone || '—') + '</dd>'",
    "+ '<dt>تلفن داخلی</dt><dd>' + esc(faNum(u.internalPhone || '—')) + '</dd>'", 1, 'D18 user-detail internalPhone')
rep("<td>${esc(r.nationalId)}</td>",
    "<td>${esc(faNum(r.nationalId))}</td>", 2, 'D19/23 recentDelivBox + deliv-table nationalId x2')
rep("if (b) return b + (it.benNid ? ' (' + esc(it.benNid) + ')' : '');",
    "if (b) return b + (it.benNid ? ' (' + esc(faNum(it.benNid)) + ')' : '');", 1, 'D20 itemBenDisplay benNid')
rep("<td>${esc(it.serial || '—')}</td><td>${esc(it.asset || '—')}</td>",
    "<td>${esc(it.serial || '—')}</td><td>${esc(faNum(it.asset || '—'))}</td>", 1, 'D21 delivTableHtml asset')
rep("esc(delivFullName(t)) + ' — ' + esc(t.nationalId || '') + ' ('",
    "esc(delivFullName(t)) + ' — ' + esc(faNum(t.nationalId || '')) + ' ('", 1, 'D22 transfer-select nationalId')
rep("<b>منطقه:</b> ${esc(r.region || '—')} &nbsp; <b>سازمان:</b> ${esc(r.organization || '—')} &nbsp; <b>واحد:</b> ${esc(r.unit || '—')}${r.location ? ' &nbsp; <b>محل استقرار:</b> ' + esc(r.location) : ''}",
    "<b>منطقه:</b> ${esc(faNum(r.region || '—'))} &nbsp; <b>سازمان:</b> ${esc(r.organization || '—')} &nbsp; <b>واحد:</b> ${esc(r.unit || '—')}${r.location ? ' &nbsp; <b>محل استقرار:</b> ' + esc(faNum(r.location)) : ''}", 2, 'D24/27 expanded+print2 region/location x2')
rep("<td>${esc(u.nationalId)}</td>",
    "<td>${esc(faNum(u.nationalId))}</td>", 1, 'D25 users-table nationalId')
rep("<td>${esc(u.internalPhone || '—')}</td>",
    "<td>${esc(faNum(u.internalPhone || '—'))}</td>", 1, 'D26 users-table internalPhone')
rep("<b>تلفن داخلی:</b> ${esc(u.internalPhone || '—')}</p>",
    "<b>تلفن داخلی:</b> ${esc(faNum(u.internalPhone || '—'))}</p>", 1, 'D28 expanded-user-row internalPhone')
rep("<b>کد ملی:</b> ${esc(r.nationalId)}",
    "<b>کد ملی:</b> ${esc(faNum(r.nationalId))}", 1, 'D29 print2 nationalId')
rep("(it.asset ? ' — اموال ' + it.asset : '')",
    "(it.asset ? ' — اموال ' + faNum(it.asset) : '')", 1, 'D30 manager-review label asset')

# ---------------- FONTS ----------------
rep(".content-header h1 { font-size: clamp(17px, 2.6vh, 19px); margin: 0; line-height: 1.3; } /*UI-OVERHAUL-v1 */",
    ".content-header h1 { font-size: 19px; margin: 0; line-height: 1.3; } /*UI-OVERHAUL-v1 */ /*VISUAL-FIX-v2.1: fixed 19px — clamp(17px,2.6vh,19px) made the page title 18px on 1366x768 and 19px elsewhere */", 1, 'F1 page-title fixed 19px')
rep("  .content-header h1 { font-size: 18px; }",
    "  .content-header h1 { font-size: 19px; } /*VISUAL-FIX-v2.1: same as base — was 18px under max-height:820px/720px */", 2, 'F2 page-title overrides x2')
rep(".acc-head .q { flex: 1; font-size: clamp(15px, 2.2vh, 17px); text-wrap: balance; } /*UI-OVERHAUL-v1 */",
    ".acc-head .q { flex: 1; font-size: 16px; text-wrap: balance; } /*UI-OVERHAUL-v1 */ /*VISUAL-FIX-v2.1: fixed 16px — clamp made FAQ/lesson titles 15-17px by viewport height */", 1, 'F3 acc-head q fixed 16px')
rep("  .acc-head .q { font-size: 15px; }",
    "  .acc-head .q { font-size: 16px; } /*VISUAL-FIX-v2.1: same as base */", 2, 'F4 acc-head q overrides x2')
rep(".snipe-mini { width: 100%; border-collapse: collapse; font-size: 13px; }",
    ".snipe-mini { width: 100%; border-collapse: collapse; font-size: 14px; } /*VISUAL-FIX-v2.1: mini-table cells were 13px vs .table 14px */", 1, 'F5 snipe-mini 14px')
rep(".snipe-mini th { color: var(--muted); font-weight: normal; font-size: 12px; }",
    ".snipe-mini th { color: var(--muted); font-weight: bold; font-size: 13px; } /*VISUAL-FIX-v2.1: mini-table headers were 12px normal vs .table th 13px bold */", 1, 'F6 snipe-mini th')
rep(".acc-body table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 14px; }",
    ".acc-body table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 14px; }\n.acc-body th { font-size: 13px; } /*VISUAL-FIX-v2.1: lesson/book table headers inherited 14px vs .table th 13px */", 1, 'F7 acc-body th')
rep(".book-view-toggle .chip { font-size: 14px; padding: 5px 12px; }",
    ".book-view-toggle .chip { padding: 5px 12px; } /*VISUAL-FIX-v2.1: was 14px vs standard .chip 13px */", 1, 'F8 book chip')
rep(".snipe-pager { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 2px; font-size: 13px; color: var(--muted); }",
    ".snipe-pager { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 2px; font-size: 14px; color: var(--muted); } /*VISUAL-FIX-v2.1: pager text was 13px vs the 14px label standard */\n.snipe-pager select { font-size: 14px; } /*VISUAL-FIX-v2.1: the per-page select inside the pager */", 1, 'F9 snipe-pager')
rep(".scope-box label { display: block; font-size: 13px; padding: 2px 0; }",
    ".scope-box label { display: block; font-size: 14px; padding: 2px 0; } /*VISUAL-FIX-v2.1: was 13px vs the 14px label standard */", 1, 'F10 scope-box label')
rep(".form-grid label { display: block; font-size: 14px; margin: 8px 0 3px; }",
    ".form-grid label { display: block; font-size: 14px; margin: 8px 0 3px; }\nlabel { font-size: 14px; } /*VISUAL-FIX-v2.1: base label size — .toolbar/.steps labels inherited 15px from body */\ntextarea { font-family: inherit; font-size: 14px; line-height: 1.55; } /*VISUAL-FIX-v2.1: drawer textareas rendered monospace 13.33px (browser default); dialog/card textareas already had this rule */", 1, 'F11 base label + textarea')
rep(".table td.code { font-weight: bold; color: var(--blue); white-space: nowrap; }",
    ".table td.code { color: var(--blue); white-space: nowrap; } /*VISUAL-FIX-v2.1: code weight unified to 400 — FAQ codes were bold while ticket codes were plain; blue color stays as the identifier marker */", 1, 'F12 table td.code weight')
rep(".mini .code { font-weight: bold; color: var(--blue); }",
    ".mini .code { color: var(--blue); } /*VISUAL-FIX-v2.1: code weight unified to 400 */", 1, 'F13 mini code weight')
rep(".acc-head .code { font-weight: bold; color: var(--blue); font-size: 14px; white-space: nowrap; }",
    ".acc-head .code { color: var(--blue); font-size: 14px; white-space: nowrap; } /*VISUAL-FIX-v2.1: code weight unified to 400 */", 1, 'F14 acc-head code weight')

assert t != orig
open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK, new size:", len(t))
