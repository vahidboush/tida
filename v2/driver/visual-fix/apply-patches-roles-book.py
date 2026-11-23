# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (roles + «قانون کتاب باشه» + role-based reporting).

Reads ~/workspace/kb-app/v2/work/template-v2.html, applies every patch below
in memory (each replacement asserts its exact occurrence count and aborts
on mismatch), then writes ONLY the scratch copy:
  ~/workspace/kb-app/v2/driver/visual-fix/scratch-roles/built-test.html
It NEVER writes the template or built-v2.html.

Phase 2 (test-only scaffolding, not part of the template patch): the scratch
copy gets the same pilot/reference data build_v2.py injects (placeholders
__KB_DATA__ etc. + USERS_BASE/sup/roster), so the file runs standalone in
Electron over file://. The real build still runs build_v2.py (parent owns it).
"""
import base64
import hashlib
import json
import pathlib
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = V2 / 'work' / 'template-v2.html'
OUT = V2 / 'driver' / 'visual-fix' / 'scratch-roles' / 'built-test.html'
SRC_DIR = pathlib.Path('/home/hatch/workspace/your_files/payegeh-danesh-app')
PILOT = V2 / 'pilot-data'

t = TPL.read_text(encoding='utf-8')
ORIG_LEN = len(t)


def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, '%s: expected %d, found %d: %r' % (tag, n, c, old[:120])
    t = t.replace(old, new)
    print('OK %s x%d' % (tag, n))


# =====================================================================
# 1. VIEW_ROLES — final matrix (10 Nov 2026, user-locked)
# =====================================================================
rep("""/*VISUAL-FIX-v2.1: role-based views. Extracted from the existing gates (level op/sup + isSupervisor for trash/supervisorLog). The three op roles share identical caps in code, so the only role-specific rule is the user's explicit example: کارشناس نرم‌افزار (role-sw) does not see تجهیزات شبکه and کتاب راهبر. 'sup' (مدیر + سرپرست) sees everything. When logged out (level none) the login gate owns the screen, so canView allows and showView proceeds. */
const VIEW_ROLES = {
  trash: ['role-admin', 'role-sup'],
  supervisorLog: ['role-admin', 'role-sup'],
  netequip: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  book: ['role-admin', 'role-sup', 'role-op', 'role-net']
};""",
    """/*VISUAL-FIX-v2.1: role-based views — FINAL matrix (10 Nov 2026, user-locked).
   sup (مدیر role-admin + سرپرست role-sup): everything.
   role-op (راهبر): everything except trash/supervisorLog; book/lessons view-only (see «قانون کتاب باشه» below).
   role-net (کارشناس شبکه/سخت‌افزار): same views as role-op; only tickets are limited (own referred tickets — inScopeTicket).
   role-sw (کارشناس نرم‌افزار): ONLY home, servers, tickets, mytasks. All other views are hidden and direct access is rejected by canView/showView.
   Views not listed here are open to every logged-in role. When logged out (level none) the login gate owns the screen, so canView allows and showView proceeds. */
const VIEW_ROLES = {
  trash: ['role-admin', 'role-sup'],
  supervisorLog: ['role-admin', 'role-sup'],
  delivery: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  users: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  delivdetail: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  userdetail: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  netequip: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  diag: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  faq: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  les: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  quiz: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  book: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  history: ['role-admin', 'role-sup', 'role-op', 'role-net']
};""", 1, 'VIEW_ROLES final matrix')

# =====================================================================
# 2. Ticket scope — role-net / role-sw see only tickets assigned to them
#    (the 'mine' queue predicate). Single funnel: every ticket list,
#    counter, KPI and search result goes through inScopeTicket.
# =====================================================================
rep("""function inScopeTicket(t) {
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;
}""",
    """function inScopeTicket(t) {
  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw') return t.assigneeId === (admin.accountId || ''); /*VISUAL-FIX-v2.1: role-net / role-sw see only tickets referred to them (assigneeId === own id — the 'mine' queue predicate), WITHOUT the requester's unit scope: a ticket referred to them is theirs even when its requester sits outside their units (e.g. T-1405-0012, requester in «بازرسی», is R-P12's). An unassigned ticket is never in scope, so the «بدون مسئول» counts become 0 by themselves. */
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;
}""", 1, 'inScopeTicket net/sw own-only')

# =====================================================================
# 3. Server scope — roster field serverScope (array of server ids).
#    Empty/missing = all servers (backwards compatible). Helpers mirror
#    scopeUnits(); scopedServers() is the funnel for list, KPIs, live box.
# =====================================================================
rep("function scopedServers() { return servers.filter(inScopeServer); }",
    """function serverScopeIds() { /*VISUAL-FIX-v2.1: per-expert server visibility — read from the signed-in roster record (admin.accountId). Empty/missing = all servers. */
  try {
    if (admin.roleId !== 'role-sw') return [];
    const rec = (admin.roster || []).find(r => r.id === admin.accountId);
    return (rec && Array.isArray(rec.serverScope)) ? rec.serverScope.filter(Boolean) : [];
  } catch (e) { return []; }
}
function inServerScope(s) { const ids = serverScopeIds(); if (!ids.length) return true; return ids.indexOf(s.id) >= 0; }
function scopedServers() { return servers.filter(s => inScopeServer(s) && inServerScope(s)); }""", 1, 'serverScopeIds + scopedServers')

rep("    if (!inScopeServer(s)) return false;",
    "    if (!inScopeServer(s) || !inServerScope(s)) return false; /*VISUAL-FIX-v2.1: serverScope */", 1, 'serverFilteredList serverScope')

# role-sw servers are governed by serverScope, NOT by the roster unit scopes:
# the pilot servers live in 4 units (فناوری اطلاعات ۱۴، مالی ۳، شهرسازی ۲،
# حراست ۱) and a software expert's unit scopes never overlap them, so
# inScopeServer alone would hide all 20 servers even with an empty
# serverScope (which the brief defines as "all servers"). Bypass the unit
# scope for role-sw only; every server path already funnels through
# inScopeServer (scopedServers / serverFilteredList / search / badges /
# report), so this single point fixes them all.
rep("function inScopeServer(s) { return inScopeVals([s.unit]); }",
    "function inScopeServer(s) { if (admin.roleId === 'role-sw') return true; /*VISUAL-FIX-v2.1: for role-sw the server domain is serverScope, not the roster unit scopes (empty serverScope = all servers) */ return inScopeVals([s.unit]); }", 1, 'inScopeServer sw bypass')

# =====================================================================
# 4. Global search — servers through scopedServers(); role-sw results are
#    servers + own tickets only (users/deliveries/neteq zeroed out).
# =====================================================================
rep("  servers.filter(s => inScopeServer(s)).forEach(s => {",
    "  scopedServers().forEach(s => {", 1, 'globalSearch servers via scopedServers')

rep("  Object.keys(out).forEach(k => out[k] = out[k].slice(0, 5));",
    """  Object.keys(out).forEach(k => out[k] = out[k].slice(0, 5));
  if (admin.roleId === 'role-sw') { out.users = []; out.deliveries = []; out.neteq = []; } /*VISUAL-FIX-v2.1: global search for role-sw returns only visible servers + own tickets */""", 1, 'globalSearch sw restriction')

# =====================================================================
# 5. Sidebar badges count the role-visible sets (were raw globals).
# =====================================================================
rep("    const open = tickets.filter(t => t.status === 'new' || t.status === 'open' || t.status === 'pending').length;",
    "    const open = scopedTickets().filter(t => t.status === 'new' || t.status === 'open' || t.status === 'pending').length; /*VISUAL-FIX-v2.1: badge counts the role-visible tickets */", 1, 'ticketBadge scoped')

rep("    const down = servers.filter(s => s.status === 'down').length;",
    "    const down = scopedServers().filter(s => s.status === 'down').length; /*VISUAL-FIX-v2.1: badge counts the role-visible servers */", 1, 'serverBadge scoped')

# =====================================================================
# 6. Sidebar — hide the search menu item for role-sw (his search is the
#    restricted header lookup; the sidebar item leads to all collections).
# =====================================================================
rep("""  const sb = document.getElementById('serverBtn');
  if (sb) sb.style.display = (admin.level !== 'none' && admin.levelRank(admin.level) < 2) ? 'none' : '';""",
    """  const sb = document.getElementById('serverBtn');
  if (sb) sb.style.display = (admin.level !== 'none' && admin.levelRank(admin.level) < 2) ? 'none' : '';
  const ns = document.getElementById('navSearch');
  if (ns) { const li = ns.closest('li'); if (li) li.style.display = admin.roleId === 'role-sw' ? 'none' : ''; ns.style.display = admin.roleId === 'role-sw' ? 'none' : ''; } /*VISUAL-FIX-v2.1: role-sw has no search view — header lookup stays, restricted to his servers + own tickets. Hide the wrapping <li> too, otherwise updateSupLogNav's section loop still counts it as visible and the orphan «مدیریت» header stays. */""", 1, 'navSearch hidden for sw')

# =====================================================================
# 7. Dashboard (home) — role-sw sees only the live box; asset, activity,
#    units, categories, quick-search and recent-delivery boxes point at
#    views he cannot open. Footer shows only his server/ticket counts.
# =====================================================================
rep("""function renderHome() {
  renderLiveBox(); /*UNIFIED-v1 (item 8): live unified dashboard */""",
    """function renderHome() {
  /*VISUAL-FIX-v2.1: role-sw dashboard — hide every box that points at a view he cannot open (assets, activity, units, categories, quick search, recent deliveries); the live box keeps his own cards. */
  ['statRow', 'activityBox', 'unitsMiniBox', 'catsMiniBox', 'recentDelivBox'].forEach(id => { const el = document.getElementById(id); const box = el ? el.closest('.box') : null; if (box) box.style.display = admin.roleId === 'role-sw' ? 'none' : ''; });
  const hq = document.getElementById('homeQ'); const hqBox = hq ? hq.closest('.box') : null; if (hqBox) hqBox.style.display = admin.roleId === 'role-sw' ? 'none' : '';
  renderLiveBox(); /*UNIFIED-v1 (item 8): live unified dashboard */""", 1, 'renderHome sw boxes')

rep("  document.getElementById('footStats').textContent = faNum(entries.length) + ' پرسش • ' + faNum(lessons.length) + ' آموزش • ' + faNum(scopedDeliveries().length) + ' تحویل • ' + faNum(scopedUsers().length) + ' کاربر'; /*USER-ACCESS-v1*/ /*VISUAL-FIX-v2.1: «من کجام» */",
    "  document.getElementById('footStats').textContent = admin.roleId === 'role-sw' ? (faNum(scopedServers().length) + ' سرور/سامانه • ' + faNum(scopedTickets().length) + ' تیکت') : (faNum(entries.length) + ' پرسش • ' + faNum(lessons.length) + ' آموزش • ' + faNum(scopedDeliveries().length) + ' تحویل • ' + faNum(scopedUsers().length) + ' کاربر'); /*USER-ACCESS-v1*/ /*VISUAL-FIX-v2.1: «من کجام» — role-sw footer shows only his own server/ticket counts */", 1, 'footStats sw')

# =====================================================================
# 8. «قانون کتاب باشه» — book add/edit is supervisor-only.
#    bookIsOperator() is THE render gate (12 call sites) and bookNeedOp()
#    is THE handler gate (13 call sites): flipping both predicates flips
#    every book button and every book dialog at once. Names are kept so no
#    call site needs an edit; the comments below say why.
# =====================================================================
rep("""   Roles: add/edit need the operator flag (kb-operator-v3; the supervisor flag
   implies operator, hierarchical). Delete needs the supervisor flag
   (kb-supervisor-v3). No password logic lives here — the auth patch owns the
   flags; this code only reads them. */""",
    """   Roles (VISUAL-FIX-v2.1 «قانون کتاب باشه», 10 Nov 2026): add/edit/delete
   ALL need the supervisor flag (kb-supervisor-v3) — book is view-only for
   operators (role-op / role-net / role-sw). The old operator-level edit
   (kb-operator-v3) is retired. No password logic lives here — the auth
   patch owns the flags; this code only reads them. */""", 1, 'book Roles comment')

rep("function bookIsOperator() { try { return sessionStorage.getItem('kb-operator-v3') === '1' || sessionStorage.getItem('kb-supervisor-v3') === '1'; } catch (e) { return false; } }",
    "function bookIsOperator() { try { return sessionStorage.getItem('kb-supervisor-v3') === '1'; } catch (e) { return false; } } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: book add/edit buttons render for supervisors only — the operator flag no longer grants book edit (name kept so the 12 render gates flip with this one change) */", 1, 'bookIsOperator sup-only')

rep("function bookNeedOp() { if (!bookIsOperator()) { toast('برای این کار، اول با رمز راهبر وارد شو.'); return false; } return true; }",
    "function bookNeedOp() { if (!bookIsSupervisor()) { toast('ویرایش کتاب فقط با رمز سرپرست انجام می‌شود.'); return false; } return true; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: all 13 book add/edit entry points (duty/cl/clitem/gloss/chapter/flow add+edit+revert) go through here — now supervisor-only (name kept so the call sites need no edit) */", 1, 'bookNeedOp sup-only')

rep("""function openBookDlg(title, hint, bodyHtml, onSave) {
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 */""",
    """function openBookDlg(title, hint, bodyHtml, onSave) {
  if (!bookIsSupervisor()) { toast('ویرایش کتاب فقط با رمز سرپرست انجام می‌شود.'); return; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: direct-call guard */
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 */""", 1, 'openBookDlg guard')

rep("document.getElementById('bookDlgSave').onclick = () => { if (isOpOnlySession() && !confirm(REF_WARN_SAVE)) return; /*UI-OVERHAUL-v1: warning 2 */ if (bookDlgCtx && bookDlgCtx.onSave) bookDlgCtx.onSave(); };",
    "document.getElementById('bookDlgSave').onclick = () => { if (!bookIsSupervisor()) { toast('ویرایش کتاب فقط با رمز سرپرست انجام می‌شود.'); return; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: direct-save guard */ if (isOpOnlySession() && !confirm(REF_WARN_SAVE)) return; /*UI-OVERHAUL-v1: warning 2 */ if (bookDlgCtx && bookDlgCtx.onSave) bookDlgCtx.onSave(); };", 1, 'bookDlgSave guard')

# =====================================================================
# 9. «قانون کتاب باشه» — FAQ entries + lessons: same rule.
#    (a) add/edit buttons: requireAdmin 'op' -> 'sup', and hidden for
#        non-supervisors in the renders; (b) the dialog openers
#        themselves refuse non-supervisors (direct-call guard); (c) the
#        shared save button refuses too. Delete was already 'sup'.
#    NOTE: the old UI-OVERHAUL-v1 two-warning rule («ویرایش محتوای مرجع
#    برای راهبر آزاد ولی با دو هشدار») covered reference LISTS in settings,
#    not book/lessons — it no longer applies here; the confirm() calls
#    below are now unreachable for operators (guard returns first) and
#    never fire for supervisors (isOpOnlySession is false for sup).
# =====================================================================
rep("document.getElementById('addBtn').onclick = () => requireAdmin('افزودن ورودی', () => openEntryDlg(null), 'op');",
    "document.getElementById('addBtn').onclick = () => requireAdmin('افزودن ورودی', () => openEntryDlg(null), 'sup'); /*VISUAL-FIX-v2.1 «قانون کتاب باشه» */", 1, 'addBtn sup')
rep("document.getElementById('addLesBtn').onclick = () => requireAdmin('افزودن آموزش', () => openLessonDlg(null), 'op');",
    "document.getElementById('addLesBtn').onclick = () => requireAdmin('افزودن آموزش', () => openLessonDlg(null), 'sup'); /*VISUAL-FIX-v2.1 «قانون کتاب باشه» */", 1, 'addLesBtn sup')
rep("  if (a === 'edit') requireAdmin('ویرایش ورودی', () => openEntryDlg(e), 'op');",
    "  if (a === 'edit') requireAdmin('ویرایش ورودی', () => openEntryDlg(e), 'sup'); /*VISUAL-FIX-v2.1 «قانون کتاب باشه» */", 1, 'actEntry edit sup')
rep("  if (a === 'edit') requireAdmin('ویرایش آموزش', () => openLessonDlg(l), 'op');",
    "  if (a === 'edit') requireAdmin('ویرایش آموزش', () => openLessonDlg(l), 'sup'); /*VISUAL-FIX-v2.1 «قانون کتاب باشه» */", 1, 'actLesson edit sup')

rep('        <button class="btn ghost" data-act="edit" data-code="${e.code}">ویرایش</button>\n        <button class="btn danger" data-act="del" data-code="${e.code}">حذف</button>',
    '        ${isSupervisor() ? \'<button class="btn ghost" data-act="edit" data-code="\' + e.code + \'">ویرایش</button>\' : \'\'}\n        ${isSupervisor() ? \'<button class="btn danger" data-act="del" data-code="\' + e.code + \'">حذف</button>\' : \'\'}',
    1, 'faqRow edit/del hidden for op')
rep('        <button class="btn ghost" data-act="edit" data-num="${l.num}">ویرایش</button>\n        <button class="btn danger" data-act="del" data-num="${l.num}">حذف</button>',
    '        ${isSupervisor() ? \'<button class="btn ghost" data-act="edit" data-num="\' + l.num + \'">ویرایش</button>\' : \'\'}\n        ${isSupervisor() ? \'<button class="btn danger" data-act="del" data-num="\' + l.num + \'">حذف</button>\' : \'\'}',
    1, 'lessonItem edit/del hidden for op')

rep("""function openEntryDlg(e) {
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 — before starting the change */""",
    """function openEntryDlg(e) {
  if (!isSupervisor()) { toast('ویرایش محتوای مرجع فقط با رمز سرپرست انجام می‌شود.'); return; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: direct-call guard */
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 — before starting the change */""", 1, 'openEntryDlg guard')
rep("""function openLessonDlg(l) {
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 */""",
    """function openLessonDlg(l) {
  if (!isSupervisor()) { toast('ویرایش محتوای مرجع فقط با رمز سرپرست انجام می‌شود.'); return; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: direct-call guard */
  if (isOpOnlySession() && !confirm(REF_WARN_OPEN)) return; /*UI-OVERHAUL-v1: warning 1 */""", 1, 'openLessonDlg guard')

rep("""function renderFaq() {
  renderCats();""",
    """function renderFaq() {
  const _ab = document.getElementById('addBtn'); if (_ab) _ab.style.display = isSupervisor() ? '' : 'none'; /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: add button is supervisor-only */
  renderCats();""", 1, 'renderFaq hides addBtn')
rep("""function renderLessons() {
  renderCats();""",
    """function renderLessons() {
  const _lb = document.getElementById('addLesBtn'); if (_lb) _lb.style.display = isSupervisor() ? '' : 'none'; /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: add button is supervisor-only */
  renderCats();""", 1, 'renderLessons hides addLesBtn')

rep("""document.getElementById('saveBtn').onclick = () => {
  if (editingLes !== null || document.getElementById('lessonFields').style.display !== 'none') {""",
    """document.getElementById('saveBtn').onclick = () => {
  if (!isSupervisor()) { toast('ویرایش محتوای مرجع فقط با رمز سرپرست انجام می‌شود.'); return; } /*VISUAL-FIX-v2.1 «قانون کتاب باشه»: direct-save guard */
  if (editingLes !== null || document.getElementById('lessonFields').style.display !== 'none') {""", 1, 'saveBtn guard')

# =====================================================================
# 10. Per-view exports — data source: the role-visible filtered list,
#     not the raw collection. (netEq already used netEqFilteredList —
#     that one was correct before this patch.)
# =====================================================================
rep("  const rows = ticketExportRows(tickets);",
    "  const rows = ticketExportRows(ticketFilteredList()); /*VISUAL-FIX-v2.1: export = the role-visible list (own tickets for net/sw, scoped for op) */", 1, 'exportTickets filtered')
rep("  const rows = serverExportRows(servers);",
    "  const rows = serverExportRows(serverFilteredList()); /*VISUAL-FIX-v2.1: export = the role-visible list (serverScope for sw, scoped for op) */", 1, 'exportServers filtered')
rep("  const rows = userExportRows(users, userStatusFilter || null);",
    "  const rows = userExportRows(userFilteredList(), userStatusFilter || null); /*VISUAL-FIX-v2.1: export = the scoped list, not the raw set */", 1, 'exportUsers filtered')
rep("  const rows = deliveryExportRows(deliveries, delivTypeFilter || null);",
    "  const rows = deliveryExportRows(delivTypeFilteredList(), delivTypeFilter || null); /*VISUAL-FIX-v2.1: export = the scoped list, not the raw set */", 1, 'exportDeliveries filtered')

# =====================================================================
# 11. Export/report button gates — 'sup' -> 'op' (the data itself is now
#     role-scoped, so the button is neither fully locked nor fully open).
#     Unchanged: netEq export (already 'op'), JSON export/import (live in
#     the supervisor-only settings dialog), print (prints the scoped body).
# =====================================================================
for _label, _old, _tag in [
    ("ticketXlsx", "requireAdmin('خروجی اکسل تیکت‌ها', () => exportTickets('xlsx'), 'sup')", 'ticketXlsx gate op'),
    ("ticketCsv", "requireAdmin('خروجی CSV تیکت‌ها', () => exportTickets('csv'), 'sup')", 'ticketCsv gate op'),
    ("serverXlsx", "requireAdmin('خروجی اکسل سرورها', () => exportServers('xlsx'), 'sup')", 'serverXlsx gate op'),
    ("serverCsv", "requireAdmin('خروجی CSV سرورها', () => exportServers('csv'), 'sup')", 'serverCsv gate op'),
    ("userXlsx", "requireAdmin('خروجی اکسل کاربران', () => exportUsers('xlsx'), 'sup')", 'userXlsx gate op'),
    ("userCsv", "requireAdmin('خروجی CSV کاربران', () => exportUsers('csv'), 'sup')", 'userCsv gate op'),
    ("delivXlsx", "requireAdmin('خروجی اکسل تحویل‌ها', () => exportDeliveries('xlsx'), 'sup')", 'delivXlsx gate op'),
    ("delivCsv", "requireAdmin('خروجی CSV تحویل‌ها', () => exportDeliveries('csv'), 'sup')", 'delivCsv gate op'),
    ("liveReport", "requireAdmin('گزارش یکپارچه', openUnifiedReport, 'sup')", 'liveReport gate op'),
    ("reportXlsx", "requireAdmin('گزارش یکپارچه اکسل', downloadUnifiedXlsx, 'sup')", 'reportXlsx gate op'),
    ("reportPdf", "requireAdmin('گزارش یکپارچه PDF', downloadUnifiedPdf, 'sup')", 'reportPdf gate op'),
]:
    rep(_old, _old[:-6] + "'op') /*VISUAL-FIX-v2.1: role-based reporting — data is role-scoped, button is not sup-locked */", 1, _tag)

# =====================================================================
# 12. Unified report data — every count/list from the role-scoped sets.
#     sw: users/deliveries/netEq are outside his domain (empty sets);
#     login log is own-entries-only for op/sw; recent changes are hidden
#     for sw (his history view is hidden too); access reviews are filtered
#     to scoped users for op; performance is own-row-only for op/sw.
# =====================================================================
rep("""function unifiedReportData() {
  const k = ticketKpis();
  const byUnit = {};
  users.forEach(u => { const key = u.unit || '—'; byUnit[key] = (byUnit[key] || 0) + 1; });
  const assetsByUnit = {};
  deliveries.forEach(d => { const key = d.unit || '—'; assetsByUnit[key] = (assetsByUnit[key] || 0) + (d.items || []).length; });
  return {
    generatedAt: new Date().toISOString(),
    generatedBy: getActor(),
    counts: { servers: servers.length, systems: servers.filter(s => s.kind === 'system').length, serversUp: servers.filter(s => !s.retired && s.status === 'up').length, serversDown: servers.filter(s => !s.retired && s.status === 'down').length, serversRetired: servers.filter(s => s.retired).length, netEquip: netEquip.length, users: users.length, tickets: tickets.length, ticketsOpen: tickets.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length, ticketsBreached: tickets.filter(t => ticketSlaState(t) === 'breached').length, deliveries: deliveries.length, items: deliveries.reduce((a, d) => a + (d.items || []).length, 0) },""",
    """function unifiedReportData() {
  const k = ticketKpis();
  const isSw = admin.roleId === 'role-sw'; /*VISUAL-FIX-v2.1: role-based reporting — sw sees only his servers + own tickets; op sees only his scoped places; sup/admin/net see everything (net tickets are still own-only via scopedTickets) */
  const sSrv = scopedServers(), sTkt = scopedTickets(), sUsr = isSw ? [] : scopedUsers(), sDel = isSw ? [] : scopedDeliveries(), sNeq = isSw ? [] : scopedNetEq();
  const me = getActor();
  const byUnit = {};
  sUsr.forEach(u => { const key = u.unit || '—'; byUnit[key] = (byUnit[key] || 0) + 1; });
  const assetsByUnit = {};
  sDel.forEach(d => { const key = d.unit || '—'; assetsByUnit[key] = (assetsByUnit[key] || 0) + (d.items || []).length; });
  return {
    generatedAt: new Date().toISOString(),
    generatedBy: getActor(),
    counts: { servers: sSrv.length, systems: sSrv.filter(s => s.kind === 'system').length, serversUp: sSrv.filter(s => !s.retired && s.status === 'up').length, serversDown: sSrv.filter(s => !s.retired && s.status === 'down').length, serversRetired: sSrv.filter(s => s.retired).length, netEquip: sNeq.length, users: sUsr.length, tickets: sTkt.length, ticketsOpen: sTkt.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length, ticketsBreached: sTkt.filter(t => ticketSlaState(t) === 'breached').length, deliveries: sDel.length, items: sDel.reduce((a, d) => a + (d.items || []).length, 0) },""", 1, 'unifiedReportData scoped sets')

rep("""    ticketKpis: k,
    usersByUnit: byUnit,
    assetsByUnit,
    loginLog: loginLog.slice(0, 10).map(l => ({ ts: l.ts, name: l.name || l.username, role: l.roleName, caps: l.caps, scopes: l.scopes, mode: l.mode })),
    recentChanges: changeLog.slice(0, 10).map(h => ({ ts: h.ts, actor: h.actor, role: h.role, action: h.action, kind: h.kind, target: h.target, summary: h.summary })),
    accessReviews: accessReviews.map(r => ({ user: r.userName, from: (r.oldPostName || r.oldUnit), to: (r.newPostName || r.newUnit), status: r.status, decidedBy: r.decidedBy, note: r.note })),
    servers: servers.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: serverEffStatus(s), lastCheck: s.lastCheck })),
    tickets: tickets.map(t => ({ code: t.code, title: t.title, status: t.status, priority: t.priority, requester: (ticketRequester(t) || {}).firstName ? userFullName(ticketRequester(t)) : '', assignee: ticketAssigneeName(t), sla: ticketSlaState(t) })),
    performance: operatorPerformance() /* item 13.3 */""",
    """    ticketKpis: k,
    usersByUnit: byUnit,
    assetsByUnit,
    loginLog: (admin.levelRank(admin.level) >= 2 || admin.roleId === 'role-net' ? loginLog : loginLog.filter(l => (l.name || l.username) === me)).slice(0, 10).map(l => ({ ts: l.ts, name: l.name || l.username, role: l.roleName, caps: l.caps, scopes: l.scopes, mode: l.mode })),
    recentChanges: isSw ? [] : changeLog.slice(0, 10).map(h => ({ ts: h.ts, actor: h.actor, role: h.role, action: h.action, kind: h.kind, target: h.target, summary: h.summary })),
    accessReviews: (isSw ? [] : accessReviews.filter(r => { if (admin.levelRank(admin.level) >= 2 || admin.roleId === 'role-net') return true; const u = users.find(x => userFullName(x) === r.userName); return u ? inScopeUser(u) : false; })).map(r => ({ user: r.userName, from: (r.oldPostName || r.oldUnit), to: (r.newPostName || r.newUnit), status: r.status, decidedBy: r.decidedBy, note: r.note })),
    servers: sSrv.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: serverEffStatus(s), lastCheck: s.lastCheck })),
    tickets: sTkt.map(t => ({ code: t.code, title: t.title, status: t.status, priority: t.priority, requester: (ticketRequester(t) || {}).firstName ? userFullName(ticketRequester(t)) : '', assignee: ticketAssigneeName(t), sla: ticketSlaState(t) })),
    users: sUsr.map(u => [u.firstName, u.lastName, u.nationalId || '', u.internalPhone || '', u.post || '', u.unit || '', u.ou || '', u.office || '', u.status, userCheckedCount(u)]),
    deliveries: sDel,
    performance: (admin.levelRank(admin.level) >= 2 || admin.roleId === 'role-net' ? operatorPerformance() : operatorPerformance().filter(p => p.name === me)) /* item 13.3 — VISUAL-FIX-v2.1: own row only for op/sw */""", 1, 'unifiedReportData scoped fields')

# --- dialog sections: sw sees only his server/ticket sections ---
rep("    + '<tr><td>کاربران</td><td>' + faNum(d.counts.users) + '</td></tr>'",
    "    + (admin.roleId === 'role-sw' ? '' : '<tr><td>کاربران</td><td>' + faNum(d.counts.users) + '</td></tr>')", 1, 'report summary users row sw')
rep("    + '<tr><td>تحویل‌ها / اقلام</td><td>' + faNum(d.counts.deliveries) + ' / ' + faNum(d.counts.items) + '</td></tr>'",
    "    + (admin.roleId === 'role-sw' ? '' : '<tr><td>تحویل‌ها / اقلام</td><td>' + faNum(d.counts.deliveries) + ' / ' + faNum(d.counts.items) + '</td></tr>')", 1, 'report summary deliv row sw')
rep("    + '<tr><td>تجهیزات شبکه</td><td>' + faNum(d.counts.netEquip) + '</td></tr>'",
    "    + (admin.roleId === 'role-sw' ? '' : '<tr><td>تجهیزات شبکه</td><td>' + faNum(d.counts.netEquip) + '</td></tr>')", 1, 'report summary neteq row sw')
rep("    + '<h4>کاربران بر اساس واحد</h4><table class=\"snipe-mini\"><tbody>' + rows(d.usersByUnit) + '</tbody></table>'",
    "    + (admin.roleId === 'role-sw' ? '' : '<h4>کاربران بر اساس واحد</h4><table class=\"snipe-mini\"><tbody>' + rows(d.usersByUnit) + '</tbody></table>')", 1, 'report usersByUnit sw')
rep("    + '<h4>اقلام بر اساس واحد</h4><table class=\"snipe-mini\"><tbody>' + rows(d.assetsByUnit) + '</tbody></table>'",
    "    + (admin.roleId === 'role-sw' ? '' : '<h4>اقلام بر اساس واحد</h4><table class=\"snipe-mini\"><tbody>' + rows(d.assetsByUnit) + '</tbody></table>')", 1, 'report assetsByUnit sw')
rep("    + '<h4>بررسی‌های جابه‌جایی</h4>' + (d.accessReviews.length ? '",
    "    + (admin.roleId === 'role-sw' ? '' : '<h4>بررسی‌های جابه‌جایی</h4>' + (d.accessReviews.length ? '", 1, 'report reviews head sw')
rep(" : '<p class=\"meta\">بررسی‌ای نیست.</p>')",
    " : '<p class=\"meta\">بررسی‌ای نیست.</p>'))", 1, 'report reviews close sw')
rep("    + '<h4>تغییرهای اخیر (۱۰ مورد آخر)</h4>' + (d.recentChanges.length ? '",
    "    + (admin.roleId === 'role-sw' ? '' : '<h4>تغییرهای اخیر (۱۰ مورد آخر)</h4>' + (d.recentChanges.length ? '", 1, 'report changes head sw')
rep(" : '<p class=\"meta\">تغییری نیست.</p>');",
    " : '<p class=\"meta\">تغییری نیست.</p>'));", 1, 'report changes close sw')

# --- Excel sheets: same scoping; sw gets summary + tickets + servers + own performance + own logins only ---
rep("""  sheets.push({ name: 'خلاصه', rows: [['بخش', 'تعداد'],
    ['سرورها', d.counts.servers], ['سامانه‌ها', d.counts.systems],
    ['سرور در دسترس', d.counts.serversUp], ['سرور قطع', d.counts.serversDown],
    ['تجهیزات شبکه', d.counts.netEquip], ['کاربران', d.counts.users],
    ['تیکت‌ها', d.counts.tickets], ['تیکت‌های باز', d.counts.ticketsOpen],
    ['تیکت نقض SLA', d.counts.ticketsBreached],
    ['تحویل‌ها', d.counts.deliveries], ['اقلام', d.counts.items]] });""",
    """  const _sumRows = [['بخش', 'تعداد'],
    ['سرورها', d.counts.servers], ['سامانه‌ها', d.counts.systems],
    ['سرور در دسترس', d.counts.serversUp], ['سرور قطع', d.counts.serversDown],
    ['تیکت‌ها', d.counts.tickets], ['تیکت‌های باز', d.counts.ticketsOpen],
    ['تیکت نقض SLA', d.counts.ticketsBreached]];
  if (admin.roleId !== 'role-sw') _sumRows.push(['تجهیزات شبکه', d.counts.netEquip], ['کاربران', d.counts.users], ['تحویل‌ها', d.counts.deliveries], ['اقلام', d.counts.items]);
  sheets.push({ name: 'خلاصه', rows: _sumRows });""", 1, 'xlsx summary sw')
rep("  sheets.push({ name: 'کاربران', rows: [['نام', 'نام خانوادگی', 'کد ملی', 'تلفن داخلی', 'پست', 'واحد', 'OU', 'دفتر', 'وضعیت', 'دسترسی‌های فعال']]",
    "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'کاربران', rows: [['نام', 'نام خانوادگی', 'کد ملی', 'تلفن داخلی', 'پست', 'واحد', 'OU', 'دفتر', 'وضعیت', 'دسترسی‌های فعال']]", 1, 'xlsx users sheet sw')
rep("    .concat(users.map(u => [u.firstName, u.lastName, u.nationalId || '', u.internalPhone || '', u.post || '', u.unit || '', u.ou || '', u.office || '', u.status, userCheckedCount(u)])) });",
    "    .concat(d.users) });", 1, 'xlsx users rows scoped')
rep("  sheets.push({ name: 'دارایی', rows: deliveryExportRows(deliveries) });",
    "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'دارایی', rows: deliveryExportRows(d.deliveries) });", 1, 'xlsx deliv sheet sw')
rep("    .concat(tickets.map(t => [t.code, t.title, TICKET_STATUS_FA[t.status], TICKET_PRIO_FA[t.priority], (ticketCatById(t.categoryId) || {}).name || '', (ticketRequester(t) || {}).firstName ? userFullName(ticketRequester(t)) : '', ticketAssigneeName(t), fmtJalali((t.createdAt || '').slice(0, 10)), fmtJalali((t.slaResolveDue || '').slice(0, 10)), ticketSlaState(t)])) });",
    "    .concat(scopedTickets().map(t => [t.code, t.title, TICKET_STATUS_FA[t.status], TICKET_PRIO_FA[t.priority], (ticketCatById(t.categoryId) || {}).name || '', (ticketRequester(t) || {}).firstName ? userFullName(ticketRequester(t)) : '', ticketAssigneeName(t), fmtJalali((t.createdAt || '').slice(0, 10)), fmtJalali((t.slaResolveDue || '').slice(0, 10)), ticketSlaState(t)])) });", 1, 'xlsx tickets rows scoped')
rep("    .concat(servers.map(s => [s.name, s.kind === 'server' ? 'سرور' : 'سامانه', s.host, s.port, s.address || '', s.unit || '', s.ownerName || '', serverStatusFa(s.status), s.lastCheck ? fmtJalaliDT(s.lastCheck) : ''])) });",
    "    .concat(scopedServers().map(s => [s.name, s.kind === 'server' ? 'سرور' : 'سامانه', s.host, s.port, s.address || '', s.unit || '', s.ownerName || '', serverStatusFa(s.status), s.lastCheck ? fmtJalaliDT(s.lastCheck) : ''])) });", 1, 'xlsx servers rows scoped')
rep("  sheets.push({ name: 'تجهیزات شبکه', rows: netEqExportRows() });",
    "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'تجهیزات شبکه', rows: netEqExportRows() });", 1, 'xlsx neteq sheet sw')
rep("  const perf = operatorPerformance();",
    "  const perf = d.performance; /*VISUAL-FIX-v2.1: role-restricted by unifiedReportData (own row for op/sw) */", 1, 'xlsx perf scoped')
rep("    .concat(loginLog.map(l => [fmtJalaliDT(l.ts), l.name || l.username, l.roleName, (l.caps || []).join('، '), (l.scopes || []).join('، '), l.mode])) });",
    "    .concat(d.loginLog.map(l => [fmtJalaliDT(l.ts), l.name || '', l.role || '', (l.caps || []).join('، '), (l.scopes || []).join('، '), l.mode])) });", 1, 'xlsx login rows scoped')
rep("  sheets.push({ name: 'تغییرات', rows: [['زمان', 'راهبر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']]",
    "  if (admin.roleId !== 'role-sw') sheets.push({ name: 'تغییرات', rows: [['زمان', 'راهبر', 'نقش', 'اقدام', 'نوع', 'هدف', 'خلاصه']]", 1, 'xlsx changes sheet sw')
rep("    .concat(changeLog.map(h => [fmtJalaliDT(h.ts), h.actor || '', h.role || '', HIST_ACTION_LABEL[h.action] || h.action, h.kind, h.target || '', h.summary || ''])) });",
    "    .concat(d.recentChanges.map(h => [fmtJalaliDT(h.ts), h.actor || '', h.role || '', HIST_ACTION_LABEL[h.action] || h.action, h.kind, h.target || '', h.summary || ''])) });", 1, 'xlsx changes rows scoped')

# =====================================================================
# 13. Roster record editor (settings -> list of operators) — serverScope.
#     A multi-select (details + checkboxes) shown only when the row's
#     role is role-sw; saved through the existing roster save path
#     (saveRosterEntry -> pushRoster -> server sync + local save).
#     NOTE (server side, NOT fixed here — Go files untouched): the Go
#     adminRosterEntry struct (work/main.go) has no serverScope field, so
#     Go drops it on decode; the client merge keeps the local value on
#     this machine, but a fresh client/profile starts with empty
#     serverScope (= all servers). The server needs the field added.
# =====================================================================
rep("""        <button class="btn ghost" data-roster-save="${r.id}" type="button">ذخیره</button>""",
    """        <details class="meta roster-server-scope-wrap" style="${(r.roleId || 'role-op') === 'role-sw' ? '' : 'display:none'}"><summary>سرورهای قابل‌مشاهده (فقط کارشناس نرم‌افزار — خالی = همه)</summary>${servers.map(s => '<label><input type="checkbox" class="roster-server-scope" value="' + esc(s.id) + '"' + (((r.serverScope || []).indexOf(s.id) >= 0) ? ' checked' : '') + '> ' + esc(s.name) + '</label>').join(' ')}</details>
        <button class="btn ghost" data-roster-save="${r.id}" type="button">ذخیره</button>""", 1, 'roster serverScope checkboxes')

rep("    list.querySelectorAll('[data-roster-save]').forEach(b => b.onclick = () => saveRosterEntry(b.dataset.rosterSave));",
    """    list.querySelectorAll('[data-roster-save]').forEach(b => b.onclick = () => saveRosterEntry(b.dataset.rosterSave));
    list.querySelectorAll('.roster-role').forEach(sel => sel.onchange = () => { const row = sel.closest('[data-roster-row]'); const wrap = row ? row.querySelector('.roster-server-scope-wrap') : null; if (wrap) wrap.style.display = sel.value === 'role-sw' ? '' : 'none'; }); /*VISUAL-FIX-v2.1: serverScope picker is only meaningful for role-sw */""", 1, 'roster role-change toggle')

rep("  const scopes = Array.from(row.querySelectorAll('.roster-scope:checked')).map(c => c.value);",
    """  const scopes = Array.from(row.querySelectorAll('.roster-scope:checked')).map(c => c.value);
  const serverScope = roleId === 'role-sw' ? Array.from(row.querySelectorAll('.roster-server-scope:checked')).map(c => c.value) : []; /*VISUAL-FIX-v2.1: empty = all servers */""", 1, 'saveRosterEntry reads serverScope')

rep("""  entry.username = username;
  entry.roleId = roleId || entry.roleId || 'role-op';
  entry.scopes = scopes;""",
    """  entry.username = username;
  entry.roleId = roleId || entry.roleId || 'role-op';
  entry.scopes = scopes;
  if (entry.roleId === 'role-sw') entry.serverScope = serverScope; else delete entry.serverScope; /*VISUAL-FIX-v2.1: serverScope lives on the roster record */""", 1, 'saveRosterEntry writes serverScope')

rep(" + ' • محدوده: ' + ((entry.scopes || []).length ? (entry.scopes || []).join('، ') : 'همه');",
    " + ' • محدوده: ' + ((entry.scopes || []).length ? (entry.scopes || []).join('، ') : 'همه') + ((entry.roleId === 'role-sw') ? ' • سرورها: ' + ((entry.serverScope || []).length ? (entry.serverScope || []).length + ' سرور انتخاب‌شده' : 'همه') : '');", 1, 'saveRosterEntry before-log serverScope')

rep(" + (scopes.length ? scopes.join('، ') : 'همه'), { recordId: entry.id });",
    " + (scopes.length ? scopes.join('، ') : 'همه') + (entry.roleId === 'role-sw' ? ' • سرورها: ' + (serverScope.length ? serverScope.length + ' سرور انتخاب‌شده' : 'همه') : ''), { recordId: entry.id });", 1, 'saveRosterEntry after-log serverScope')

# =====================================================================
# 10b. Defence in depth — users/deliveries/neteq exports have no domain
#     for role-sw at all (their views are hidden, so the buttons are
#     unreachable — but the functions stay callable). Refuse/empty them
#     at the function level so no call path can emit out-of-domain rows.
# =====================================================================
rep("""async function exportUsers(fmt) {
  const fname = fmt === 'xlsx' ? 'users.xlsx' : 'users.csv';""",
    """async function exportUsers(fmt) {
  if (admin.roleId === 'role-sw') { toast('خروجی کاربران برای کارشناس نرم‌افزار در دسترس نیست.'); return; } /*VISUAL-FIX-v2.1: no users domain for role-sw */
  const fname = fmt === 'xlsx' ? 'users.xlsx' : 'users.csv';""", 1, 'exportUsers sw refuse')
rep("""async function exportDeliveries(fmt) {
  const fname = fmt === 'xlsx' ? 'deliveries.xlsx' : 'deliveries.csv';""",
    """async function exportDeliveries(fmt) {
  if (admin.roleId === 'role-sw') { toast('خروجی تحویل‌ها برای کارشناس نرم‌افزار در دسترس نیست.'); return; } /*VISUAL-FIX-v2.1: no deliveries domain for role-sw */
  const fname = fmt === 'xlsx' ? 'deliveries.xlsx' : 'deliveries.csv';""", 1, 'exportDeliveries sw refuse')
rep("""function netEqExportRows() {
  const rows = [['نام تجهیز', 'نوع', 'سریال', 'شماره اموال', 'محل استقرار', 'واحد', 'تحویل‌گیرنده', 'وضعیت', 'یادداشت']];""",
    """function netEqExportRows() {
  const rows = [['نام تجهیز', 'نوع', 'سریال', 'شماره اموال', 'محل استقرار', 'واحد', 'تحویل‌گیرنده', 'وضعیت', 'یادداشت']];
  if (admin.roleId === 'role-sw') return rows; /*VISUAL-FIX-v2.1: no neteq domain for role-sw */""", 1, 'netEqExportRows sw empty')

# =====================================================================
# Phase 2 — TEST-ONLY data injection for the scratch copy (mirrors
# build_v2.py; not part of the template patch). The template alone has
# __*_DATA__ placeholders and cannot run; the scratch copy gets the same
# pilot/reference data the real build injects, so Electron can log in
# with the pilot accounts over file://.
# =====================================================================
def read_text(p):
    return pathlib.Path(p).read_text(encoding='utf-8')


def read_json_compact(p):
    return json.dumps(json.loads(read_text(p)), ensure_ascii=False, separators=(',', ':'))


repl = {
    '__KB_DATA__': read_text(SRC_DIR / 'kb-data.json'),
    '__LESSONS_DATA__': read_text(SRC_DIR / 'lessons-data.json'),
    '__BOOK_DATA__': read_text(SRC_DIR / 'book-data.json'),
    '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),
    '__DELIVERIES_DATA__': read_json_compact(PILOT / 'deliveries.json'),
    '__TICKETS_DATA__': read_json_compact(PILOT / 'tickets.json'),
    '__SERVERS_DATA__': read_json_compact(PILOT / 'servers.json'),
    '__NETEQ_DATA__': read_json_compact(PILOT / 'netequip.json'),
    '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf', 'rb').read()).decode(),
    '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf', 'rb').read()).decode(),
}
for ph, val in repl.items():
    assert t.count(ph) == 1, 'placeholder %s count %d' % (ph, t.count(ph))
    assert '</script>' not in val, '%s contains </script>' % ph
    t = t.replace(ph, val)
    print('OK inject %s' % ph)

users = read_json_compact(PILOT / 'users.json')
sup = read_json_compact(PILOT / 'sup.json')
roster = read_json_compact(PILOT / 'roster.json')
_a = "const USERS_BASE = []; /*USER-ACCESS-v1: users start empty; no seed. */"
assert t.count(_a) == 1, 'USERS_BASE anchor'
t = t.replace(_a, 'const USERS_BASE = ' + users + '; /*v2: pilot users (100, fake) */')
_b = "sup: { salt: null, hash: null, recoveryHash: null },"
assert t.count(_b) == 1, 'sup anchor'
t = t.replace(_b, 'sup: ' + sup + ', /*v2: pilot supervisor (password 1234) */')
_c = "roster: [], // [{id, name, salt, hash, mustChange}]"
assert t.count(_c) == 1, 'roster anchor'
t = t.replace(_c, 'roster: ' + roster + ', /*v2: pilot roster (31, passwords 1234) */')
_d = "rosterVersion: 0,"
assert t.count(_d) == 1, 'rosterVersion anchor'
t = t.replace(_d, 'rosterVersion: 1,')
for ph in repl:
    assert ph not in t, 'placeholder left: %s' % ph
assert len(t) > ORIG_LEN, 'patched output unexpectedly shorter than template'

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(t, encoding='utf-8')
print('WROTE %s bytes=%d md5=%s' % (OUT, len(t.encode('utf-8')), hashlib.md5(OUT.read_bytes()).hexdigest()))
print('PATCHED OK (template untouched)')
