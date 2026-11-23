# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (neteq + servers layout, §9/§10): compact tables + type cards.

- Network equipment (§9): a "type" card row above the list (همه + every
  NETEQ_TYPES entry with count>0, counted from scopedNetEq(); click toggles
  netEqTypeFilter and syncs #netEqTypeSel) and a compact table instead of
  the big .srv-card cards (نام، نوع، سریال، شماره اموال، محل، وضعیت +
  عملیات with the same data-neact buttons/handlers: مشاهده/ویرایش/اسقاط).
- Servers & systems (§10): the same pattern — kind cards (همه/سرور/سامانه,
  counted from scopedServers(); click toggles serverKindFilter and syncs
  #serverKindSel) and a compact table (نام، نوع، وضعیت via serverEffStatus،
  واحد، IP/محل + عملیات with the same data-sact buttons/handlers:
  مشاهده کارت/بررسی الان/ویرایش/خارج از سرویس).
- Untouched: summary KPIs (#netEqKpis / #serverKpis, still linkable),
  filter boxes, netEqListHtmlForUser (already a table), the persistence
  principle (server retire/restore, equipment scrap — no deletes), and
  the trash view's own .srv-card cards.
- Numbers shown with faNum(), display text with esc(); host/IP stays
  Latin (a technical address copied verbatim, as the old card did).

Usage (from anywhere):
  python3 apply-patches-neteq-servers.py [src] [dst]
Default src/dst: ~/workspace/kb-app/v2/work/template-v2.html (in place).
Asserts every anchor count; aborts without writing on any mismatch.
"""
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[2]  # ~/workspace/kb-app/v2
DEFAULT = BASE / 'work' / 'template-v2.html'
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
DST = Path(sys.argv[2]) if len(sys.argv) > 2 else SRC

t = open(SRC, encoding='utf-8').read()


def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:120]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")


# --- CSS: type/kind cards look + behave like the clickable summary KPIs ---
rep(""".kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */""",
    """.kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */
.kpi[data-ntype], .kpi[data-skind] { cursor: pointer; } /*VISUAL-FIX-v2.1: type/kind cards filter the list below them */
.kpi[data-ntype]:hover, .kpi[data-skind]:hover { border-color: var(--accent); }
.kpi[data-ntype].active, .kpi[data-skind].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }""",
    1, 'CSS type-card affordance')

# --- HTML (§9): type-cards box between the filter box and the list box ---
rep("""    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">تجهیزات شبکه</h3></div>""",
    """    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">نوع تجهیز</h3></div>
      <div class="box-body"><div class="kpi-row" id="netEqTypeCards"><p class="meta">در حال بارگذاری…</p></div></div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">تجهیزات شبکه</h3></div>""",
    1, 'HTML netEq type-cards box')

# --- HTML (§10): kind-cards box between the filter box and the list box ---
rep("""    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">سرورها و سامانه‌ها</h3></div>""",
    """    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">نوع سرور / سامانه</h3></div>
      <div class="box-body"><div class="kpi-row" id="serverKindCards"><p class="meta">در حال بارگذاری…</p></div></div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">سرورها و سامانه‌ها</h3></div>""",
    1, 'HTML server kind-cards box')

# --- JS (§9): render the type cards (after the KPI wiring, before the
# empty-list early return so the cards show even with zero matches) ---
rep("""  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const v = el.dataset.kpi.split(':')[1] || ''; netEqStatusFilter = (netEqStatusFilter === v) ? '' : v; const ss = document.getElementById('netEqStatusSel'); if (ss) ss.value = netEqStatusFilter; renderNetEquip(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */""",
    """  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const v = el.dataset.kpi.split(':')[1] || ''; netEqStatusFilter = (netEqStatusFilter === v) ? '' : v; const ss = document.getElementById('netEqStatusSel'); if (ss) ss.value = netEqStatusFilter; renderNetEquip(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */
  const tc = document.getElementById('netEqTypeCards'); /*VISUAL-FIX-v2.1: type cards (§9) — «همه» + each NETEQ_TYPES entry with count>0, counted from all scoped equipment; click toggles the type filter */
  if (tc) {
    const allEq = scopedNetEq();
    tc.innerHTML = '<div class="kpi' + (netEqTypeFilter === '' ? ' active' : '') + '" data-ntype="" title="نمایش همه نوع‌ها"><div class="k-n">' + faNum(allEq.length) + '</div><div class="k-l">همه</div></div>' +
      NETEQ_TYPES.map(tp => { const n = allEq.filter(e => e.type === tp).length; return n ? '<div class="kpi' + (netEqTypeFilter === tp ? ' active' : '') + '" data-ntype="' + esc(tp) + '" title="فقط ' + esc(tp) + 'ها"><div class="k-n">' + faNum(n) + '</div><div class="k-l">' + esc(tp) + '</div></div>' : ''; }).join('');
    tc.querySelectorAll('[data-ntype]').forEach(el => el.onclick = () => { const v = el.dataset.ntype || ''; netEqTypeFilter = (netEqTypeFilter === v) ? '' : v; const s = document.getElementById('netEqTypeSel'); if (s) s.value = netEqTypeFilter; renderNetEquip(); });
  }""",
    1, 'JS netEq type cards')

# --- JS (§9): compact table instead of the big .srv-card cards ---
rep("""  el.innerHTML = list.map(e => {
    const c = netEqCustodian(e);
    return '<div class="srv-card"><div class="srv-head"><div><b>' + esc(faNum(e.name)) + '</b> <span class="meta">(' + esc(e.type) + ')</span></div><span class="srv-badge ' + (e.status === 'active' ? 'up' : e.status === 'retired' ? 'down' : 'unknown') + '">' + NETEQ_STATUS_FA[e.status] + '</span></div>'
      + '<div class="meta">' + esc(faNum(e.location || '—')) + ' • ' + esc(e.unit || '—') + '</div>'
      + '<div class="meta">سریال: ' + esc(e.serial || '—') + ' • شماره اموال: ' + esc(faNum(e.assetNo || '—')) + '</div>'
      + '<div class="meta">تحویل‌گیرنده: ' + esc(c ? userFullName(c) : '—') + '</div>'
      + (e.note ? '<div class="meta">' + esc(e.note) + '</div>' : '')
      + '<div class="row" style="margin-top:6px"><button class="btn btn-sm" data-neact="detail" data-id="' + e.id + '">مشاهده</button><button class="btn ghost btn-sm" data-neact="edit" data-id="' + e.id + '">ویرایش</button><button class="btn danger btn-sm" data-neact="del" data-id="' + e.id + '">اسقاط</button></div></div>';
  }).join('');""",
    """  el.innerHTML = '<table class="snipe-mini"><thead><tr><th>نام</th><th>نوع</th><th>سریال</th><th>شماره اموال</th><th>محل</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>' + list.map(e => {
    return '<tr><td><b>' + esc(faNum(e.name)) + '</b></td><td>' + esc(e.type) + '</td><td>' + esc(e.serial || '—') + '</td><td>' + esc(faNum(e.assetNo || '—')) + '</td><td>' + esc(faNum(e.location || '—')) + '</td><td><span class="srv-badge ' + (e.status === 'active' ? 'up' : e.status === 'retired' ? 'down' : 'unknown') + '">' + NETEQ_STATUS_FA[e.status] + '</span></td><td style="white-space:nowrap"><button class="btn btn-sm" data-neact="detail" data-id="' + e.id + '">مشاهده</button> <button class="btn ghost btn-sm" data-neact="edit" data-id="' + e.id + '">ویرایش</button> <button class="btn danger btn-sm" data-neact="del" data-id="' + e.id + '">اسقاط</button></td></tr>';
  }).join('') + '</tbody></table>'; /*VISUAL-FIX-v2.1: compact table (§9) — same data-neact actions/handlers, ~15–20 rows fit one screen; custodian + note stay in the detail view */""",
    1, 'JS netEq compact table')

# --- JS (§10): render the kind cards (after the KPI wiring, before the
# empty-list early return) ---
rep("""  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const p = el.dataset.kpi.split(':'); if (p[0] === 'kind') { serverKindFilter = (serverKindFilter === p[1]) ? 'all' : p[1]; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; } else { serverStatusFilter = (serverStatusFilter === p[1]) ? '' : p[1]; const s = document.getElementById('serverStatusSel'); if (s) s.value = serverStatusFilter; } renderServerList(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */""",
    """  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const p = el.dataset.kpi.split(':'); if (p[0] === 'kind') { serverKindFilter = (serverKindFilter === p[1]) ? 'all' : p[1]; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; } else { serverStatusFilter = (serverStatusFilter === p[1]) ? '' : p[1]; const s = document.getElementById('serverStatusSel'); if (s) s.value = serverStatusFilter; } renderServerList(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */
  const kc = document.getElementById('serverKindCards'); /*VISUAL-FIX-v2.1: kind cards (§10) — «همه» + سرور + سامانه, counted from all scoped servers; click toggles the kind filter */
  if (kc) {
    const allSrv = scopedServers();
    kc.innerHTML = '<div class="kpi' + (serverKindFilter === 'all' ? ' active' : '') + '" data-skind="all" title="نمایش همه سرورها و سامانه‌ها"><div class="k-n">' + faNum(allSrv.length) + '</div><div class="k-l">همه</div></div>' +
      '<div class="kpi' + (serverKindFilter === 'server' ? ' active' : '') + '" data-skind="server" title="فقط سرورها"><div class="k-n">' + faNum(allSrv.filter(s => s.kind === 'server').length) + '</div><div class="k-l">سرور</div></div>' +
      '<div class="kpi' + (serverKindFilter === 'system' ? ' active' : '') + '" data-skind="system" title="فقط سامانه‌ها"><div class="k-n">' + faNum(allSrv.filter(s => s.kind === 'system').length) + '</div><div class="k-l">سامانه</div></div>';
    kc.querySelectorAll('[data-skind]').forEach(el => el.onclick = () => { const v = el.dataset.skind || 'all'; serverKindFilter = (serverKindFilter === v) ? 'all' : v; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; renderServerList(); });
  }""",
    1, 'JS server kind cards')

# --- JS (§10): compact table instead of the big .srv-card cards ---
rep("""  el.innerHTML = list.map(s => {
    const sysCount = scopedServers().filter(x => x.linkedServerId === s.id).length;
    const tCount = scopedTickets().filter(t => t.serverId === s.id && ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;
    return '<div class="srv-card"><div class="srv-head"><div><b>' + esc(s.name) + '</b> <span class="meta">(' + (s.kind === 'server' ? 'سرور' : 'سامانه') + ')</span></div><span class="srv-badge ' + serverEffStatus(s) + '">' + serverStatusFa(serverEffStatus(s)) + '</span></div>'
      + '<div class="meta">' + (s.host ? esc(s.host) + (s.port ? ':' + s.port : '') + ' • ' : '') + esc(s.unit || '—') + ' • ' + esc(faNum(s.location || '—')) + '</div>' /*VISUAL-FIX-v2.1: empty host + port rendered as a bare «:80» in the list (same flaw as P4 in the detail view) */
      + (s.address ? '<div class="meta">آدرس سامانه: ' + esc(s.address) + '</div>' : '')
      + '<div class="meta">' + (s.lastCheck ? 'آخرین بررسی: ' + esc(fmtJalaliDT(s.lastCheck)) + (s.latencyMs !== null && s.latencyMs !== undefined ? ' • ' + faNum(s.latencyMs) + ' م‌ث' : '') : 'هنوز بررسی نشده') + '</div>'
      + '<div class="meta">' + (s.kind === 'server' && sysCount ? faNum(sysCount) + ' سامانه روی این سرور • ' : '') + (tCount ? faNum(tCount) + ' تیکت باز • ' : '') + esc(s.ownerName || '') + '</div>'
      + '<div class="row" style="margin-top:6px"><button class="btn btn-sm" data-sact="detail" data-id="' + s.id + '">مشاهده کارت</button><button class="btn ghost btn-sm" data-sact="check" data-id="' + s.id + '">بررسی الان</button><button class="btn ghost btn-sm" data-sact="edit" data-id="' + s.id + '">ویرایش</button><button class="btn danger btn-sm" data-sact="retire" data-id="' + s.id + '">' + (s.retired ? 'بازگرداندن به سرویس' : 'خارج از سرویس') + '</button></div></div>';
  }).join('');""",
    """  el.innerHTML = '<table class="snipe-mini"><thead><tr><th>نام</th><th>نوع</th><th>وضعیت</th><th>واحد</th><th>IP / محل</th><th>عملیات</th></tr></thead><tbody>' + list.map(s => {
    const ip = s.host ? esc(s.host) + (s.port ? ':' + s.port : '') : '—';
    return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</td><td><span class="srv-badge ' + serverEffStatus(s) + '">' + serverStatusFa(serverEffStatus(s)) + '</span></td><td>' + esc(s.unit || '—') + '</td><td>' + ip + (s.location ? ' • ' + esc(faNum(s.location)) : '') + '</td><td style="white-space:nowrap"><button class="btn btn-sm" data-sact="detail" data-id="' + s.id + '">مشاهده کارت</button> <button class="btn ghost btn-sm" data-sact="check" data-id="' + s.id + '">بررسی الان</button> <button class="btn ghost btn-sm" data-sact="edit" data-id="' + s.id + '">ویرایش</button> <button class="btn danger btn-sm" data-sact="retire" data-id="' + s.id + '">' + (s.retired ? 'بازگرداندن به سرویس' : 'خارج از سرویس') + '</button></td></tr>';
  }).join('') + '</tbody></table>'; /*VISUAL-FIX-v2.1: compact table (§10) — same data-sact actions/handlers; last-check / linked-system / open-ticket counts stay in the detail card; host guarded so an empty host never renders a bare «:port» */""",
    1, 'JS server compact table')

DST.parent.mkdir(parents=True, exist_ok=True)
open(DST, 'w', encoding='utf-8').write(t)
print(f"WROTE {DST}")
