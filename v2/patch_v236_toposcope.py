# -*- coding: utf-8 -*-
"""v2.36 TOPOSCOPE — برابری اقدام‌ها روی نقشه (دستور کاربر ۲۲ نوامبر ۱۱:۲۵ EST).

روی نقشه زنده، هر نقش دقیقاً همان کارهایی را می‌تواند انجام دهد که همین حالا
در نماهای سنتی می‌تواند انجام دهد — نه بیشتر، نه مثل سرپرست:
- بخش «تیکت‌های باز» روی کارت شناور هر گره: فقط تیکت‌های باز (new/open/pending)
  که از inScopeTicket می‌گذرند (همان دید نمای تیکت)؛ حداکثر ۵ ردیف + شمار کل +
  دکمه «مشاهده همه» که همان فیلتر متناظر فهرست تیکت را ست می‌کند و به نمای
  تیکت می‌رود. حالت خالی: خط muted.
- کلیک روی ردیف تیکت → بستن کارت + openTicketDetail(id): همان کشوی تیکت با
  همان گیت‌ها (mayAct = مسئول تیکت یا سرپرست؛ بقیه فقط‌خواندنی با پیام
  «در انتظار اقدام»). برابری از راه ساختار، نه منطق تازه.
- دکمه‌های ویرایش کارت بدون تغییر می‌مانند (از قبل sup-gated اند)؛ ویرایش
  پوشش/اسکوپ و دسترسی‌ها همچنان فقط سرپرست — درگ گره و اتصال با کشیدن خط هم
  از قبل فقط سرپرست‌اند.

اجرا:  python3 patch_v236_toposcope.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(path, old, new, must=1):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL %s: anchor count %d != %d: %r' % (path.name, c, must, old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1


n = 0

# ۱) هلپرهای بخش تیکت کارت — پیش از topoOpenCard.
# Ticket-section helpers for a map node's floating card.
n += rep(T, "function topoOpenCard(id) {", """// تیکت‌های باز مرتبط با یک گره نقشه، فقط در محدوده نقش فعلی. /*v2.36-TOPOSCOPE*/
// Open tickets related to one map node, only within the current role's scope.
function topoNodeTickets(n) {
  const open = ['new', 'open', 'pending'];
  const rel = function (t) {
    if (!t || open.indexOf(t.status) < 0) return false;
    if (n.kind === 'person') return t.assigneeId === n.dataId || t.requesterId === n.dataId;
    if (n.kind === 'category') return t.categoryId === n.dataId;
    if (n.kind === 'server') return t.serverId === n.dataId;
    if (n.kind === 'access') return t.accessKey === n.dataId;
    if (n.kind === 'group') return poolEffectiveMembers(n.data || {}).indexOf(t.assigneeId) >= 0;
    if (n.kind === 'role') return (admin.roster || []).some(function (r) { return r.roleId === n.dataId && r.id === t.assigneeId; });
    if (n.kind === 'unit' || n.kind === 'building' || n.kind === 'unreg') return scopeCoversUnit([n.dataId], ticketRequesterUnit(t));
    return false;
  };
  return (tickets || []).filter(function (t) { return rel(t) && inScopeTicket(t); })
    .sort(function (a, b) { return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1; });
}
// HTML بخش «تیکت‌های باز» روی کارت شناور گره. /*v2.36-TOPOSCOPE*/
// HTML of the "open tickets" section on a node's floating card.
function topoCardTicketsHtml(n) {
  const list = topoNodeTickets(n);
  const rows = list.slice(0, 5).map(function (t) {
    return '<button class="topo-ticket-row" data-card-act="ticket" data-ticket="' + esc(t.id) + '"><span class="topo-ticket-code">' + esc(t.code || '') + '</span><span class="topo-ticket-title">' + esc(t.title || '') + '</span><span class="topo-ticket-status">' + esc((TICKET_STATUS_FA[t.status] || t.status || '')) + '</span></button>';
  }).join('');
  const more = list.length > 5 ? '<p class="meta">و ' + faNum(list.length - 5) + ' تیکت دیگر</p>' : '';
  const empty = list.length ? '' : '<p class="meta">تیکت بازی در محدوده شما برای این مورد نیست.</p>';
  return '<div class="topo-card-tickets"><h5>تیکت‌های باز (' + faNum(list.length) + ')</h5>' + rows + more + empty
    + '<button class="btn ghost btn-sm" data-card-act="tickets">مشاهده همه</button></div>';
}
function topoOpenCard(id) {""")

# ۲) درج بخش تیکت در کارت — بعد از ردیف دکمه‌ها، پیش از دکمه بستن.
n += rep(T,
  "    + (btns.length ? '<div class=\"row\">' + btns.join('') + '</div>' : '')\n    + '<div class=\"row\"><button class=\"btn ghost btn-sm\" data-card-act=\"close\">بستن</button></div>';",
  "    + (btns.length ? '<div class=\"row\">' + btns.join('') + '</div>' : '')\n    + topoCardTicketsHtml(n)\n    + '<div class=\"row\"><button class=\"btn ghost btn-sm\" data-card-act=\"close\">بستن</button></div>';")

# ۳) شاخه‌های «ticket» و «tickets» در بایند دکمه‌های کارت.
n += rep(T,
  "      else if (act === 'access') { showView('settings'); showSettingsSection('users'); }",
  """      else if (act === 'access') { showView('settings'); showSettingsSection('users'); }
      else if (act === 'ticket') { openTicketDetail(b.dataset.ticket); }
      else if (act === 'tickets') {
        ticketCatFilter = ''; ticketAssigneeFilter = ''; ticketUnitFilter = ''; ticketRegionFilter = '';
        if (n.kind === 'person') ticketAssigneeFilter = n.dataId;
        else if (n.kind === 'category') ticketCatFilter = n.dataId;
        else if (n.kind === 'unit' || n.kind === 'unreg') ticketUnitFilter = n.dataId;
        else if (n.kind === 'building') ticketRegionFilter = n.dataId;
        showView('tickets');
      }""")

# ۴) CSS کمینه بخش تیکت کارت — بعد از .topo-card .row.
n += rep(T,
  ".topo-card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}",
  """.topo-card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.topo-card-tickets{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}
.topo-card-tickets h5{margin:0 0 6px;font-size:13px;font-weight:800}
.topo-ticket-row{display:flex;gap:6px;align-items:center;width:100%;text-align:right;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:5px 8px;margin-bottom:5px;cursor:pointer;font-size:12px;color:var(--ink)}
.topo-ticket-row:hover{border-color:var(--accent)}
.topo-ticket-code{font-size:11px;color:var(--muted);white-space:nowrap}
.topo-ticket-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.topo-ticket-status{font-size:11px;color:var(--muted);white-space:nowrap}""")

print('toposcope: %d OK' % n)
