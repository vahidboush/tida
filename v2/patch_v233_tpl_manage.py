#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 template patch — part 3a: ticket management (detail edit, reassign
reason, close/reopen reason, escalation, merge, routing log, bulk actions,
advanced filters, SLA deadline override).
Idempotent, anchor-based, fail-loud. Marker: v2.33-TPL-MGMT.
Run: python3 patch_v233_tpl_manage.py  (from ~/workspace/kb-app/v2)
"""
import sys

P = 'work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s
FAILED = []


def rep(anchor, new, must=True, count=1):
    global s
    if new and new in s:
        print('SKIP (already applied): ' + anchor[:60].replace('\n', ' '))
        return
    if not new and anchor not in s:
        print('SKIP (already removed): ' + anchor[:60].replace('\n', ' '))
        return
    if s.count(anchor) != count:
        FAILED.append('anchor not found x%d: %r' % (count, anchor[:80]))
        return
    s = s.replace(anchor, new, count)
    print('OK: ' + anchor[:60].replace('\n', ' '))


# ---- 1) Filter globals: requester + date range. ----
rep(
    "let ticketStatusFilter = '', ticketPrioFilter = '', ticketCatFilter = '', ticketAssigneeFilter = '', ticketQueue = 'all';",
    "let ticketStatusFilter = '', ticketPrioFilter = '', ticketCatFilter = '', ticketAssigneeFilter = '', ticketRequesterFilter = '', ticketDateFrom = '', ticketDateTo = '', ticketQueue = 'all';\nlet ticketBulkSel = new Set(); /*v2.33-MGMT: انتخاب دسته‌جمعی تیکت‌ها*/",
)

# ---- 2) ticketDue: explicit SLA resolve deadline wins over the category SLA. ----
rep(
    """function ticketDue(t, kind) {
  const c = ticketCatById(t.categoryId);
  const h = kind === 'first' ? (c ? c.slaFirstH : 4) : (c ? c.slaResolveH : 24);""",
    """function ticketDue(t, kind) {
  if (kind === 'resolve' && t.slaResolveDue) return new Date(t.slaResolveDue).getTime(); /*v2.33-MGMT: مهلت دستی حل بر مهلت دسته تقدم دارد*/
  const c = ticketCatById(t.categoryId);
  const h = kind === 'first' ? (c ? c.slaFirstH : 4) : (c ? c.slaResolveH : 24);""",
)

# ---- 3) ticketFilteredList: requester + date range. ----
rep(
    "    if (ticketAssigneeFilter && t.assigneeId !== ticketAssigneeFilter) return false;\n",
    "    if (ticketAssigneeFilter && t.assigneeId !== ticketAssigneeFilter) return false;\n"
    "    if (ticketRequesterFilter && t.requesterId !== ticketRequesterFilter) return false; /*v2.33-MGMT*/\n"
    "    if (ticketDateFrom && (t.createdAt || '').slice(0, 10) < ticketDateFrom) return false; /*v2.33-MGMT*/\n"
    "    if (ticketDateTo && (t.createdAt || '').slice(0, 10) > ticketDateTo) return false; /*v2.33-MGMT*/\n",
)

# ---- 4) Filter HTML: requester select + date range. ----
rep(
    "          <select id=\"ticketUnitSel\"></select> <!--VISUAL-FIX-v2.1: unit filter -->\n",
    "          <select id=\"ticketUnitSel\"></select> <!--VISUAL-FIX-v2.1: unit filter -->\n"
    "          <select id=\"ticketRequesterSel\"></select>\n"
    "          <input type=\"date\" id=\"ticketDateFrom\" title=\"از تاریخ\">\n"
    "          <input type=\"date\" id=\"ticketDateTo\" title=\"تا تاریخ\">\n",
)

# ---- 5) renderTickets: fill the new filters. ----
rep(
    "  const us = document.getElementById('ticketUnitSel');\n"
    "  if (us) us.innerHTML = unitOptionsHtml(ticketUnitFilter).replace('<option value=\"\">— انتخاب واحد —</option>', '<option value=\"\">همه واحدها</option>'); /*VISUAL-FIX-v2.1: unit filter select */\n",
    "  const rqF = document.getElementById('ticketRequesterSel');\n"
    "  if (rqF) rqF.innerHTML = '<option value=\"\">همه درخواست‌کننده‌ها</option>' + users.map(u => '<option value=\"' + esc(u.id) + '\"' + (ticketRequesterFilter === u.id ? ' selected' : '') + '>' + esc(userFullName(u)) + '</option>').join(''); /*v2.33-MGMT*/\n"
    "  const df = document.getElementById('ticketDateFrom'); if (df) df.value = ticketDateFrom; /*v2.33-MGMT*/\n"
    "  const dt = document.getElementById('ticketDateTo'); if (dt) dt.value = ticketDateTo; /*v2.33-MGMT*/\n"
    "  const us = document.getElementById('ticketUnitSel');\n"
    "  if (us) us.innerHTML = unitOptionsHtml(ticketUnitFilter).replace('<option value=\"\">— انتخاب واحد —</option>', '<option value=\"\">همه واحدها</option>'); /*VISUAL-FIX-v2.1: unit filter select */\n",
)

# ---- 6) Filter wiring. ----
rep(
    "  document.getElementById('ticketUnitSel').addEventListener('change', ev => { ticketUnitFilter = ev.target.value; if (ticketUnitFilter) ticketRegionFilter = ''; renderTicketList(); }); /*VISUAL-FIX-v2.1: unit select clears the region filter so the combination can never be empty */\n",
    "  document.getElementById('ticketUnitSel').addEventListener('change', ev => { ticketUnitFilter = ev.target.value; if (ticketUnitFilter) ticketRegionFilter = ''; renderTicketList(); }); /*VISUAL-FIX-v2.1: unit select clears the region filter so the combination can never be empty */\n"
    "  document.getElementById('ticketRequesterSel').addEventListener('change', ev => { ticketRequesterFilter = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/\n"
    "  document.getElementById('ticketDateFrom').addEventListener('change', ev => { ticketDateFrom = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/\n"
    "  document.getElementById('ticketDateTo').addEventListener('change', ev => { ticketDateTo = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/\n",
)

# ---- 7) Bulk bar + checkbox column (table mode). ----
rep(
    "  el.innerHTML = '<table class=\"table table-hover table-striped\"><thead><tr><th>کد</th><th>عنوان</th>",
    "  el.innerHTML = ticketBulkBarHtml() + '<table class=\"table table-hover table-striped\"><thead><tr><th></th><th>کد</th><th>عنوان</th>",
)
rep(
    "    return '<tr data-ticket=\"' + t.id + '\"><td>' + esc(t.code || '') + '</td>",
    "    return '<tr data-ticket=\"' + t.id + '\"><td><input type=\"checkbox\" class=\"tkt-bulk\" data-id=\"' + t.id + '\"' + (ticketBulkSel.has(t.id) ? ' checked' : '') + '></td><td>' + esc(t.code || '') + '</td>",
)
rep(
    "  v2RenderPager(el, 'tickets', _v2all.length);\n",
    "  v2RenderPager(el, 'tickets', _v2all.length);\n"
    "  bindTicketBulkBar(el); /*v2.33-MGMT*/\n",
)

# ---- 8) Bulk helpers + close/merge helpers (before renderTicketDetail). ----
rep(
    """function renderTicketDetail() {""",
    """// HTML نوار اقدام دسته‌جمعی تیکت‌ها.
// Bulk-action bar html for tickets.
function ticketBulkBarHtml() {
  if (!ticketBulkSel.size) return '';
  return '<div class="box" id="ticketBulkBar" style="margin-bottom:8px"><div class="box-body"><b>' + faNum(ticketBulkSel.size) + ' تیکت انتخاب شد</b> '
    + '<label>وضعیت <select id="bulkStatus"><option value="">— بدون تغییر —</option>' + TICKET_STATUS.map(s => '<option value="' + s + '">' + TICKET_STATUS_FA[s] + '</option>').join('') + '</select></label> '
    + '<label>اولویت <select id="bulkPrio"><option value="">— بدون تغییر —</option>' + Object.keys(TICKET_PRIO_FA).map(p => '<option value="' + p + '">' + TICKET_PRIO_FA[p] + '</option>').join('') + '</select></label> '
    + '<label>مسئول <select id="bulkAssignee"><option value="">— بدون تغییر —</option>' + admin.roster.filter(r => (r.roleId || '') !== 'role-guest').map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>').join('') + '</select></label> '
    + '<button class="btn btn-sm" id="bulkApplyBtn" type="button">اعمال روی انتخاب‌شده‌ها</button> '
    + '<button class="btn ghost btn-sm" id="bulkClearBtn" type="button">لغو انتخاب</button></div></div>';
}
// اتصال نوار اقدام دسته‌جمعی + چک‌باکس‌های جدول.
// Binds the bulk bar and the table checkboxes.
function bindTicketBulkBar(el) {
  if (!el) return;
  el.querySelectorAll('.tkt-bulk').forEach(function (cb) {
    cb.onchange = function () {
      if (cb.checked) ticketBulkSel.add(cb.dataset.id); else ticketBulkSel.delete(cb.dataset.id);
      renderTicketList();
    };
  });
  const ap = document.getElementById('bulkApplyBtn');
  if (ap) ap.onclick = () => requireAdmin('اقدام دسته‌جمعی', () => {
    const ns = document.getElementById('bulkStatus').value;
    const np = document.getElementById('bulkPrio').value;
    const na = document.getElementById('bulkAssignee').value;
    if (!ns && !np && !na) { toast('چیزی برای اعمال انتخاب نشده است.'); return; }
    let n = 0;
    ticketBulkSel.forEach(function (id) {
      const t = tickets.find(function (x) { return x.id === id; });
      if (!t) return;
      if (ns) setTicketStatus(t, ns);
      if (np && np !== t.priority) { ticketHist(t, 'اولویت از «' + TICKET_PRIO_FA[t.priority] + '» به «' + TICKET_PRIO_FA[np] + '» تغییر کرد (دسته‌جمعی)'); t.priority = np; }
      if (na && na !== t.assigneeId) { ticketHist(t, 'مسئول به «' + ((admin.roster.find(function (r) { return r.id === na; }) || {}).name || '') + '» تغییر کرد (دسته‌جمعی)'); t.assigneeId = na; }
      t.updatedAt = new Date().toISOString();
      logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'اقدام دسته‌جمعی');
      n++;
    });
    ticketBulkSel.clear();
    store.save(); renderTicketList(); toast(faNum(n) + ' تیکت به‌روز شد.');
  }, 'op');
  const cl = document.getElementById('bulkClearBtn');
  if (cl) cl.onclick = function () { ticketBulkSel.clear(); renderTicketList(); };
}
// بستن تیکت با دلیل (به‌جای حذف — اصل ماندگاری).
// Closes a ticket with a reason (never deletes).
function ticketCloseWithReason(t) {
  if (!t || t.status === 'closed') { toast('این تیکت از قبل بسته است.'); return; }
  const reason = prompt('دلیل بستن تیکت ' + (t.code || '') + ' را بنویس:');
  if (reason === null) return;
  if (!reason.trim()) { toast('دلیل بستن را بنویس.'); return; }
  setTicketStatus(t, 'closed');
  ticketHist(t, 'بسته شد — دلیل: ' + reason.trim());
  logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'بسته شد — دلیل: ' + reason.trim());
  store.save(); renderTicketList(); updateNotifBadges(); toast('تیکت بسته شد.');
}
// ادغام تیکت تکراری در تیکت باقی‌مانده (تاریخچه هر دو می‌ماند).
// Merges a duplicate ticket into the surviving one (both histories kept).
function mergeTickets(keep, other) {
  keep.messages = (keep.messages || []).concat((other.messages || []).map(function (m) { return Object.assign({}, m, { text: '[از ' + (other.code || '') + '] ' + (m.text || '') }); }));
  keep.history = (keep.history || []).concat((other.history || []).map(function (h) { return Object.assign({}, h, { text: '[از ' + (other.code || '') + '] ' + (h.text || '') }); })).slice(0, 100);
  keep.routingLog = (keep.routingLog || []).concat(other.routingLog || []);
  ticketHist(keep, 'تیکت ' + (other.code || '') + ' («' + other.title + '») در این تیکت ادغام شد');
  other.mergedInto = keep.id;
  setTicketStatus(other, 'closed');
  ticketHist(other, 'ادغام شد در تیکت ' + (keep.code || '') + ' — تاریخچه‌اش آنجا مانده است');
  logChange('edit', 'ticket', 'تیکت ' + (other.code || '') + ' «' + other.title + '»', 'ادغام شد در ' + (keep.code || ''));
}
// تبدیل ISO به مقدار datetime-local.
// Converts an ISO date to a datetime-local input value.
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
// HTML لاگ مسیریابی تیکت.
// Renders a ticket's routing log.
function ticketRoutingLogHtml(t) {
  const log = (t.routingLog || []).slice(-3).reverse();
  if (!log.length) return '';
  return '<dt>مسیریابی</dt><dd>' + log.map(function (e) { return esc(fmtJalaliDT(e.ts)) + ' — ' + esc(e.how || '') + (e.assigneeId ? ' → «' + esc(ticketAssigneeName({ assigneeId: e.assigneeId })) + '»' : ''); }).join('<br>') + '</dd>';
}
// پر کردن موضوع‌های دسته در جزئیات تیکت.
// Fills the detail drawer's topic select for a category.
function fillDetailTopics(catId, topicId) {
  const sel = document.getElementById('tDetailTopic');
  if (!sel) return;
  const cat = ticketCatById(catId);
  const topics = (cat && cat.topics) || [];
  sel.innerHTML = '<option value="">— بدون موضوع خاص —</option>' + topics.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === topicId ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');
}
function renderTicketDetail() {""",
)

# ---- 9) Detail kv: topic + routing log. ----
rep(
    "    + '<dt>نوع / دسته / اولویت</dt><dd>' + TICKET_TYPE_FA[t.type] + ' • ' + esc(cat ? cat.name : '—') + ' • ' + TICKET_PRIO_FA[t.priority] + '</dd>'\n",
    "    + '<dt>نوع / دسته / موضوع / اولویت</dt><dd>' + TICKET_TYPE_FA[t.type] + ' • ' + esc(cat ? cat.name : '—') + (t.topicId ? ' • ' + esc((ticketTopicById(t.categoryId, t.topicId) || {}).name || '') : '') + ' • ' + TICKET_PRIO_FA[t.priority] + '</dd>'\n",
)
rep(
    "    + (t.solution ? '<dt>راه‌حل</dt><dd>' + esc(t.solution) + '</dd>' : '')\n",
    "    + (t.solution ? '<dt>راه‌حل</dt><dd>' + esc(t.solution) + '</dd>' : '')\n"
    "    + ticketRoutingLogHtml(t) /*v2.33-ROUTE: لاگ مسیریابی*/\n",
)

# ---- 10) Edit row: reassign reason + SLA deadline inputs. ----
rep(
    "    + (Array.isArray(t.ccIds) && t.ccIds.length ? '<div class=\"hint\" style=\"margin:2px 0 6px\">کپی: ' + t.ccIds.map(function (id) { var r = (admin.roster || []).find(function (x) { return x.id === id; }); return esc(r ? r.name : id); }).join('، ') + '</div>' : '') /*v2.7: «کپی: راهبر» — CC recipients see the ticket too */\n"
    "    + '</div>'\n",
    "    + (Array.isArray(t.ccIds) && t.ccIds.length ? '<div class=\"hint\" style=\"margin:2px 0 6px\">کپی: ' + t.ccIds.map(function (id) { var r = (admin.roster || []).find(function (x) { return x.id === id; }); return esc(r ? r.name : id); }).join('، ') + '</div>' : '') /*v2.7: «کپی: راهبر» — CC recipients see the ticket too */\n"
    "    + '<label>دلیل جابه‌جایی <input id=\"tDetailReassignReason\" placeholder=\"وقتی مسئول عوض می‌شود، دلیل را بنویس\"></label>'\n"
    "    + '<label>مهلت حل <input type=\"datetime-local\" id=\"tDetailDue\" value=\"' + toLocalInput(t.slaResolveDue || '') + '\" title=\"خالی = مهلت دسته\"></label>'\n"
    "    + '</div>'\n"
    "    + '<div class=\"row\" style=\"margin-top:8px;flex-wrap:wrap\">' /*v2.33-MGMT: ویرایش کامل بعد از ثبت*/\n"
    "    + '<label>عنوان <input id=\"tDetailTitle\" value=\"' + esc(t.title) + '\" style=\"min-width:220px\"></label>'\n"
    "    + '<label>دسته <select id=\"tDetailCat\">' + ticketCats.map(function (c) { return '<option value=\"' + esc(c.id) + '\"' + (t.categoryId === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label>'\n"
    "    + '<label>موضوع <select id=\"tDetailTopic\"></select></label>'\n"
    "    + '<label>اولویت <select id=\"tDetailPrio\">' + Object.keys(TICKET_PRIO_FA).map(function (p) { return '<option value=\"' + p + '\"' + (t.priority === p ? ' selected' : '') + '>' + TICKET_PRIO_FA[p] + '</option>'; }).join('') + '</select></label>'\n"
    "    + '<label>درخواست‌کننده <select id=\"tDetailRequester\">' + users.map(function (u) { return '<option value=\"' + esc(u.id) + '\"' + (t.requesterId === u.id ? ' selected' : '') + '>' + esc(userFullName(u)) + '</option>'; }).join('') + '</select></label>'\n"
    "    + '</div>'\n",
)

# ---- 11) Buttons row: escalate + merge. ----
rep(
    "    + (t.status !== 'resolved' && t.status !== 'closed' ? '<button class=\"btn btn-sm\" id=\"tDetailResolve\">حل‌شده (با راه‌حل)</button>' : '')\n",
    "    + (t.status !== 'resolved' && t.status !== 'closed' ? '<button class=\"btn btn-sm\" id=\"tDetailResolve\">حل‌شده (با راه‌حل)</button>' : '')\n"
    "    + (t.status !== 'resolved' && t.status !== 'closed' && t.assigneeId ? '<button class=\"btn btn-sm\" id=\"tDetailEscalate\">ارجاع به سرپرست</button>' : '') /*v2.33-MGMT: اسکالیشن*/\n"
    "    + (t.status !== 'closed' ? '<button class=\"btn btn-sm\" id=\"tDetailMerge\">ادغام با تیکت دیگر</button>' : '') /*v2.33-MGMT: ادغام تکراری*/\n",
)

# ---- 12) tDetailSave: full edit + reassign reason + routing log. ----
rep(
    """  document.getElementById('tDetailSave').onclick = () => requireAdmin('ویرایش تیکت', () => {
    const ns = document.getElementById('tDetailStatus').value;
    const na = document.getElementById('tDetailAssignee').value;
    const prevStatus = t.status, prevAssignee = t.assigneeId;
    setTicketStatus(t, ns);
    if (na !== t.assigneeId) { ticketHist(t, 'مسئول از «' + ticketAssigneeName({ assigneeId: prevAssignee }) + '» به «' + (admin.roster.find(r => r.id === na) || {}).name + '» تغییر کرد'); t.assigneeId = na; }
    t.solution = document.getElementById('tDetailSolution').value.trim();
    t.updatedAt = new Date().toISOString();
    logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'ویرایش شد • وضعیت: ' + TICKET_STATUS_FA[t.status]);
    store.save(); renderTicketDetail(); renderTicketList(); toast('ذخیره شد.');
  }, 'op');""",
    """  document.getElementById('tDetailSave').onclick = () => requireAdmin('ویرایش تیکت', () => {
    const ns = document.getElementById('tDetailStatus').value;
    const na = document.getElementById('tDetailAssignee').value;
    const reason = (document.getElementById('tDetailReassignReason') || {}).value || '';
    const prevAssignee = t.assigneeId;
    const nt = document.getElementById('tDetailTitle').value.trim();
    const ncat = document.getElementById('tDetailCat').value;
    const ntopic = (document.getElementById('tDetailTopic') || {}).value || '';
    const nprio = document.getElementById('tDetailPrio').value;
    const nrq = document.getElementById('tDetailRequester').value;
    const ndue = (document.getElementById('tDetailDue') || {}).value || '';
    if (na !== t.assigneeId && !reason.trim()) { toast('دلیل جابه‌جایی مسئول را بنویس.'); return; }
    if (!nt) { toast('عنوان تیکت را بنویس.'); return; }
    setTicketStatus(t, ns);
    if (na !== t.assigneeId) {
      ticketHist(t, 'مسئول از «' + ticketAssigneeName({ assigneeId: prevAssignee }) + '» به «' + (admin.roster.find(r => r.id === na) || {}).name + '» تغییر کرد — دلیل: ' + reason.trim());
      t.routingLog = (t.routingLog || []).concat([{ ts: new Date().toISOString(), actor: historyActor(), how: 'جابه‌جایی دستی — دلیل: ' + reason.trim(), assigneeId: na }]);
      t.assigneeId = na;
    }
    if (nt !== t.title) { ticketHist(t, 'عنوان از «' + t.title + '» به «' + nt + '» تغییر کرد'); t.title = nt; }
    if (ncat !== t.categoryId) { ticketHist(t, 'دسته از «' + ((ticketCatById(t.categoryId) || {}).name || '—') + '» به «' + ((ticketCatById(ncat) || {}).name || '—') + '» تغییر کرد'); t.categoryId = ncat; }
    if (ntopic !== (t.topicId || '')) { ticketHist(t, 'موضوع به «' + ((ticketTopicById(ncat, ntopic) || {}).name || 'بدون موضوع') + '» تغییر کرد'); t.topicId = ntopic; }
    if (nprio !== t.priority) { ticketHist(t, 'اولویت از «' + TICKET_PRIO_FA[t.priority] + '» به «' + TICKET_PRIO_FA[nprio] + '» تغییر کرد'); t.priority = nprio; }
    if (nrq !== t.requesterId) { const _oldRq = ticketRequester(t); ticketHist(t, 'درخواست‌کننده از «' + (_oldRq ? userFullName(_oldRq) : '—') + '» به «' + ((users.find(function (x) { return x.id === nrq; }) || {}).firstName ? userFullName(users.find(function (x) { return x.id === nrq; })) : '—') + '» تغییر کرد'); t.requesterId = nrq; }
    t.slaResolveDue = ndue ? new Date(ndue).toISOString() : '';
    t.solution = document.getElementById('tDetailSolution').value.trim();
    t.updatedAt = new Date().toISOString();
    logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'ویرایش شد • وضعیت: ' + TICKET_STATUS_FA[t.status]);
    store.save(); renderTicketDetail(); renderTicketList(); toast('ذخیره شد.');
  }, 'op');
  document.getElementById('tDetailCat').onchange = function () { fillDetailTopics(this.value, ''); }; /*v2.33-MGMT*/
  fillDetailTopics(t.categoryId, t.topicId); /*v2.33-MGMT*/""",
)

# ---- 13) Close with reason (detail + row). ----
rep(
    """  const closeBtn = document.getElementById('tDetailClose');
  if (closeBtn) closeBtn.onclick = () => requireAdmin('بستن تیکت', () => {
    setTicketStatus(t, 'closed');
    ticketHist(t, 'بسته شد');
    store.save(); renderTicketDetail(); renderTicketList(); updateNotifBadges(); toast('تیکت بسته شد.');
  }, 'sup');""",
    """  const closeBtn = document.getElementById('tDetailClose');
  if (closeBtn) closeBtn.onclick = () => requireAdmin('بستن تیکت', () => { ticketCloseWithReason(t); renderTicketDetail(); }, 'sup'); /*v2.33-MGMT: بستن با دلیل*/""",
)
rep(
    """    if (b.dataset.tact === 'close') requireAdmin('بستن تیکت', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action closes the ticket — it stays in the data */
      if (t.status === 'closed') { toast('این تیکت از قبل بسته است.'); return; }
      if (!confirm('تیکت ' + (t.code || t.title) + ' بسته شود؟ تیکت در دیتا می‌ماند و حذف نمی‌شود.')) return;
      t.status = 'closed';
      ticketHist(t, 'بسته شد (به‌جای حذف — اصل ماندگاری)');
      logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'بسته شد — در دیتا می‌ماند');
      store.save(); renderTicketList(); updateNotifBadges(); toast('تیکت بسته شد.');
    }, 'op');""",
    """    if (b.dataset.tact === 'close') requireAdmin('بستن تیکت', () => ticketCloseWithReason(t), 'op'); /*v2.33-MGMT: بستن با دلیل — در دیتا می‌ماند*/""",
)

# ---- 14) Reopen with reason. ----
rep(
    """  const reopenBtn = document.getElementById('tDetailReopen');
  if (reopenBtn) reopenBtn.onclick = () => requireAdmin('بازگشایی تیکت', () => {
    setTicketStatus(t, 'open');
    t.resolvedAt = '';
    ticketHist(t, 'بازگشایی شد');
    store.save(); renderTicketDetail(); renderTicketList(); toast('تیکت بازگشایی شد.');
  }, 'op');""",
    """  const reopenBtn = document.getElementById('tDetailReopen');
  if (reopenBtn) reopenBtn.onclick = () => requireAdmin('بازگشایی تیکت', () => {
    const reason = prompt('دلیل بازگشایی تیکت ' + (t.code || '') + ' را بنویس:');
    if (reason === null) return;
    if (!reason.trim()) { toast('دلیل بازگشایی را بنویس.'); return; }
    setTicketStatus(t, 'open');
    t.resolvedAt = '';
    ticketHist(t, 'بازگشایی شد — دلیل: ' + reason.trim());
    store.save(); renderTicketDetail(); renderTicketList(); toast('تیکت بازگشایی شد.');
  }, 'op'); /*v2.33-MGMT: بازگشایی با دلیل*/""",
)

# ---- 15) Escalate + merge bindings (after the resolve binding). ----
rep(
    """  const resBtn = document.getElementById('tDetailResolve');""",
    """  const escBtn = document.getElementById('tDetailEscalate');
  if (escBtn) escBtn.onclick = () => requireAdmin('ارجاع به سرپرست', () => {
    const reason = prompt('دلیل ارجاع تیکت ' + (t.code || '') + ' به سرپرست:');
    if (reason === null) return;
    if (!reason.trim()) { toast('دلیل ارجاع را بنویس.'); return; }
    const prev = ticketAssigneeName(t);
    t.assigneeId = '';
    ticketHist(t, 'به سرپرست ارجاع شد (اسکالیشن) — قبلاً: «' + prev + '» — دلیل: ' + reason.trim());
    t.routingLog = (t.routingLog || []).concat([{ ts: new Date().toISOString(), actor: historyActor(), how: 'اسکالیشن به سرپرست', assigneeId: '' }]);
    logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'اسکالیشن به سرپرست — دلیل: ' + reason.trim());
    store.save(); renderTicketDetail(); renderTicketList(); pushNotif('ticket', 'تیکت ' + (t.code || '') + ' به سرپرست ارجاع شد', t.id); toast('به سرپرست ارجاع شد.');
  }, 'op'); /*v2.33-MGMT: اسکالیشن*/
  const mrgBtn = document.getElementById('tDetailMerge');
  if (mrgBtn) mrgBtn.onclick = () => requireAdmin('ادغام تیکت', () => {
    const code = prompt('کد تیکت تکراری که باید در این تیکت ادغام شود (مثل T-1405-0003):');
    if (!code) return;
    const other = tickets.find(function (x) { return (x.code || '') === code.trim(); });
    if (!other) { toast('تیکتی با این کد پیدا نشد.'); return; }
    if (other.id === t.id) { toast('همان تیکت است.'); return; }
    if (other.mergedInto) { toast('این تیکت قبلاً ادغام شده است.'); return; }
    mergeTickets(t, other);
    store.save(); renderTicketDetail(); renderTicketList(); toast('تیکت ' + other.code + ' در ' + t.code + ' ادغام شد.');
  }, 'op'); /*v2.33-MGMT: ادغام تکراری*/
  const resBtn = document.getElementById('tDetailResolve');""",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
print('patch_v233_tpl_manage OK (marker v2.33-TPL-MGMT)')
