# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (§11 ticket layout + §12 central municipality).

Ticket region/org cards + status summary + unit column + SLA timer +
row edit button, and the building field (b) for units.

- شهرداری مرکز is a BUILDING, not a unit: it is never added as a unit.
  Instead every unit gets a building field `b` (محل استقرار/ساختمان);
  the 5 معاونت‌ها + حراست seed with b='شهرداری مرکز' and
  regionOfUnit() maps a unit to its building (regions map to themselves).
- There is NO full ticket edit in the app: the row edit button opens the
  same detail drawer (status / assignee / solution only).

Usage: python3 apply-patches-tickets.py [template] [output]
  default in : ~/workspace/kb-app/v2/work/template-v2.html
  default out: same file (in place). Pass an explicit output to patch a copy.
Asserts every anchor count; aborts (no write) on mismatch.
"""
import sys

IN = sys.argv[1] if len(sys.argv) > 1 else '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
OUT = sys.argv[2] if len(sys.argv) > 2 else IN

t = open(IN, encoding='utf-8').read()


def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:100]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")


# ============ 1) building field (b) on units ============
# 1a. seed: the 5 معاونت‌ها + حراست are located in شهرداری مرکز
for name in ['مالی و اقتصادی', 'خدمات شهری', 'امور زیربنایی و حمل‌ونقل شهری',
             'برنامه‌ریزی و توسعه سرمایه انسانی', 'شهرسازی و معماری']:
    rep("{ g: 'معاونت‌ها', n: '" + name + "' }",
        "{ g: 'معاونت‌ها', n: '" + name + "', b: 'شهرداری مرکز' } /*VISUAL-FIX-v2.1: located in شهرداری مرکز */",
        1, 'seed b: ' + name)
rep("{ g: 'اداره‌ها', n: 'حراست' }",
    "{ g: 'اداره‌ها', n: 'حراست', b: 'شهرداری مرکز' } /*VISUAL-FIX-v2.1: located in شهرداری مرکز */",
    1, 'seed b: حراست')

# 1b. cleanUnits keeps b (otherwise stats/localStorage round-trips drop it)
rep("""    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push({ g, n });""",
    """    if (!n || seen.has(n)) continue;
    seen.add(n);
    const b = String(u.b || '').trim(); /*VISUAL-FIX-v2.1: keep the building (محل استقرار) */
    out.push({ g, n, b });""",
    1, 'cleanUnits keeps b')

# 1c. units dialog: building input on add
rep('    <select id="newUnitGroup"></select>',
    '    <select id="newUnitGroup"></select>\n    <input id="newUnitBuilding" placeholder="محل استقرار / ساختمان (اختیاری)"> <!--VISUAL-FIX-v2.1: building of the new unit -->',
    1, 'unitsDlg add building input')

# 1d. units list: edit row gets a building input; view row shows the building
rep("""        html += `<div class="unit-row"><input class="u-edit-name" value="${esc(u.n)}"><select class="u-edit-group">${UNIT_GROUPS.map(gg => `<option${gg === u.g ? ' selected' : ''}>${esc(gg)}</option>`).join('')}</select><button class="btn accent btn-sm" data-uact="save" data-idx="${i}">✓ ذخیره</button><button class="btn ghost btn-sm" data-uact="cancel">${IC.x}</button></div>`;""",
    """        html += `<div class="unit-row"><input class="u-edit-name" value="${esc(u.n)}"><select class="u-edit-group">${UNIT_GROUPS.map(gg => `<option${gg === u.g ? ' selected' : ''}>${esc(gg)}</option>`).join('')}</select><input class="u-edit-building" value="${esc(u.b || '')}" placeholder="محل استقرار / ساختمان"><button class="btn accent btn-sm" data-uact="save" data-idx="${i}">✓ ذخیره</button><button class="btn ghost btn-sm" data-uact="cancel">${IC.x}</button></div>`; /*VISUAL-FIX-v2.1: edit the building too */""",
    1, 'unitsList edit building input')
rep("""        html += `<div class="unit-row"><span class="u-name">${esc(u.n)}</span><span class="u-grp">${esc(u.g)}</span><button class="btn ghost btn-sm" data-uact="rename" data-idx="${i}">${IC.edit} ویرایش</button><button class="btn ghost btn-sm" data-uact="del" data-idx="${i}">${IC.trash} حذف</button></div>`;""",
    """        html += `<div class="unit-row"><span class="u-name">${esc(u.n)}</span><span class="u-grp">${esc(u.g)}</span>${u.b ? '<span class="u-grp">' + esc(u.b) + '</span>' : ''}<button class="btn ghost btn-sm" data-uact="rename" data-idx="${i}">${IC.edit} ویرایش</button><button class="btn ghost btn-sm" data-uact="del" data-idx="${i}">${IC.trash} حذف</button></div>`; /*VISUAL-FIX-v2.1: show the building */""",
    1, 'unitsList view building')

# 1e. units save keeps b
rep("""      const nn = row.querySelector('.u-edit-name').value.trim();
      const ng = row.querySelector('.u-edit-group').value;""",
    """      const nn = row.querySelector('.u-edit-name').value.trim();
      const ng = row.querySelector('.u-edit-group').value;
      const nb = ((row.querySelector('.u-edit-building') || {}).value || '').trim(); /*VISUAL-FIX-v2.1: keep the building on save */""",
    1, 'unitsList save reads b')
rep("      units[idx] = { g: ng, n: nn };",
    "      units[idx] = { g: ng, n: nn, b: nb }; /*VISUAL-FIX-v2.1: keep the building on save */",
    1, 'unitsList save keeps b')

# 1f. units add keeps b
rep("""    units.push({ g: ng, n: nn });
    saveUnits(); renderUnitsList();
    nameEl.value = '';""",
    """    units.push({ g: ng, n: nn, b: document.getElementById('newUnitBuilding').value.trim() }); /*VISUAL-FIX-v2.1: keep the building on add */
    saveUnits(); renderUnitsList();
    nameEl.value = '';
    document.getElementById('newUnitBuilding').value = '';""",
    1, 'unitsList add keeps b')

# ============ 2) CSS: clickable region/status cards + top row + edit input ============
rep(".kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */",
    """.kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */
.ticket-top-row { display: flex; gap: 12px; flex-wrap: wrap; } /*VISUAL-FIX-v2.1: region/org box next to the status summary */
.ticket-top-row > .box { flex: 1 1 420px; }
#ticketRegionCards .kpi, #ticketStatusSummary .kpi { cursor: pointer; } /*VISUAL-FIX-v2.1: region/status cards are filters */
#ticketRegionCards .kpi:hover, #ticketStatusSummary .kpi:hover { border-color: var(--accent); }
#ticketRegionCards .kpi.active, #ticketStatusSummary .kpi.active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.unit-row .u-edit-building { flex: 1; } /*VISUAL-FIX-v2.1: building input in the unit edit row */""",
    1, 'CSS region/status cards')

# ============ 3) tickets view HTML: region/org + status boxes, unit select ============
rep('<select id="ticketAssigneeSel"></select>',
    '<select id="ticketAssigneeSel"></select>\n          <select id="ticketUnitSel"></select> <!--VISUAL-FIX-v2.1: unit filter -->',
    1, 'toolbar ticketUnitSel')
rep('    <div class="box box-primary">\n      <div class="box-header"><h3 class="box-title">شاخص\u200cهای تیکت</h3>',
    """    <div class="ticket-top-row"> <!--VISUAL-FIX-v2.1: region/org cards + status summary, before the KPI box -->
      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title">منطقه / سازمان</h3><span><button class="chip on" id="ticketRegionViewRegion" type="button">منطقه</button> <button class="chip" id="ticketRegionViewOrg" type="button">سازمان</button></span></div>
        <div class="box-body"><div class="kpi-row" id="ticketRegionCards"><p class="meta">در حال بارگذاری…</p></div><p class="hint">کلیک روی کارت، تیکت‌ها را به همان منطقه/سازمان فیلتر می‌کند؛ کلیک دوباره پاک می‌کند. «شهرداری مرکز» ساختمان است، نه واحد — تیکت‌های همه واحدهای مستقر در آن را می‌شمارد.</p></div>
      </div>
      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title">خلاصه وضعیت</h3></div>
        <div class="box-body"><div class="kpi-row" id="ticketStatusSummary"><p class="meta">در حال بارگذاری…</p></div></div>
      </div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">شاخص\u200cهای تیکت</h3>""",
    1, 'tickets top row HTML')

# ============ 4) ticket state: unit/region filters + regionOfUnit ============
rep("let ticketStatusFilter = '', ticketPrioFilter = '', ticketCatFilter = '', ticketAssigneeFilter = '', ticketQueue = 'all';",
    """let ticketStatusFilter = '', ticketPrioFilter = '', ticketCatFilter = '', ticketAssigneeFilter = '', ticketQueue = 'all';
let ticketUnitFilter = '', ticketRegionFilter = '', ticketRegionView = 'region'; /*VISUAL-FIX-v2.1: unit/region filter + region/org view (default: region) */
function ticketRequesterUnit(t) { const rq = ticketRequester(t); return rq ? (rq.unit || '') : ''; } /*VISUAL-FIX-v2.1: the ticket's unit comes from its requester */
function regionOfUnit(unitName) { const u = units.find(x => x.n === unitName); return (u && u.b) ? u.b : unitName; } /*VISUAL-FIX-v2.1: شهرداری مرکز is a building (b), not a unit — its units map to it; regions (no b) map to themselves */
function ticketRegion(t) { return regionOfUnit(ticketRequesterUnit(t)); } /*VISUAL-FIX-v2.1: the ticket's region, derived from its requester's unit */""",
    1, 'ticket unit/region state + regionOfUnit')

# ============ 5) ticketFilteredList: apply unit + region filters ============
rep("""    return true;
  }).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));""",
    """    if (ticketUnitFilter && ticketRequesterUnit(t) !== ticketUnitFilter) return false; /*VISUAL-FIX-v2.1: unit filter */
    if (ticketRegionFilter && ticketRegion(t) !== ticketRegionFilter) return false; /*VISUAL-FIX-v2.1: region filter (شهرداری مرکز = all units located there) */
    return true;
  }).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));""",
    1, 'ticketFilteredList unit/region')

# ============ 6) region/status renderers (before renderTicketKpis) ============
rep("function renderTicketKpis() {",
    """function ticketOpenList() { return scopedTickets().filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0); } /*VISUAL-FIX-v2.1: «باز» = new/open/pending, same as the backlog KPI */
function renderTicketRegionBox() {
  const el = document.getElementById('ticketRegionCards');
  if (!el) return;
  const vr = document.getElementById('ticketRegionViewRegion');
  const vo = document.getElementById('ticketRegionViewOrg');
  if (vr) vr.classList.toggle('on', ticketRegionView === 'region');
  if (vo) vo.classList.toggle('on', ticketRegionView === 'org');
  const open = ticketOpenList();
  let cards;
  if (ticketRegionView === 'org') {
    cards = units.filter(u => ['معاونت‌ها', 'سازمان‌ها', 'اداره‌ها', 'حوزه شهردار'].indexOf(u.g) >= 0).map(u => ({ key: u.n, label: u.n, n: open.filter(t => ticketRequesterUnit(t) === u.n).length, multi: false }));
  } else {
    cards = ['منطقه ۱', 'منطقه ۲', 'منطقه ۳', 'منطقه ۴', 'منطقه ۵', 'منطقه ۶', 'شهرداری مرکز'].map(r => ({ key: r, label: r, n: open.filter(t => ticketRegion(t) === r).length, multi: r === 'شهرداری مرکز' }));
  }
  el.innerHTML = cards.map(c => {
    const active = c.multi ? ticketRegionFilter === c.key : ticketUnitFilter === c.key;
    return '<div class="kpi' + (active ? ' active' : '') + '" data-region-card="' + esc(c.key) + '" title="فیلتر تیکت‌ها: ' + esc(c.label) + '"><div class="k-n">' + faNum(c.n) + '</div><div class="k-l">' + esc(c.label) + '</div></div>';
  }).join('') || '<p class="meta">موردی نیست.</p>';
  el.querySelectorAll('[data-region-card]').forEach(b => b.onclick = () => {
    const key = b.dataset.regionCard;
    const multi = ticketRegionView === 'region' && key === 'شهرداری مرکز';
    if (multi) {
      if (ticketRegionFilter === key) { ticketRegionFilter = ''; } else { ticketRegionFilter = key; ticketUnitFilter = ''; }
    } else {
      if (ticketUnitFilter === key) { ticketUnitFilter = ''; } else { ticketUnitFilter = key; ticketRegionFilter = ''; }
    }
    const us = document.getElementById('ticketUnitSel');
    if (us) us.value = ticketUnitFilter;
    renderTicketList();
  }); /*VISUAL-FIX-v2.1: region/org cards filter the ticket list; click again clears */
}
function renderTicketStatusSummary() {
  const el = document.getElementById('ticketStatusSummary');
  if (!el) return;
  const ts = scopedTickets();
  const items = [
    { key: 'openQ', label: 'باز', n: ts.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length, active: ticketQueue === 'open' },
    { key: 'doing', label: 'در حال انجام', n: ts.filter(t => t.status === 'open').length, active: ticketQueue === 'all' && ticketStatusFilter === 'open' },
    { key: 'resolved', label: 'حل‌شده', n: ts.filter(t => t.status === 'resolved').length, active: ticketQueue === 'all' && ticketStatusFilter === 'resolved' },
    { key: 'closed', label: 'بسته', n: ts.filter(t => t.status === 'closed').length, active: ticketQueue === 'all' && ticketStatusFilter === 'closed' },
    { key: 'breached', label: 'نقض SLA', n: ts.filter(t => ticketSlaState(t) === 'breached').length, active: ticketQueue === 'breached' }
  ];
  el.innerHTML = items.map(s => '<div class="kpi' + (s.active ? ' active' : '') + '" data-sstat="' + s.key + '" title="فیلتر تیکت‌ها: ' + esc(s.label) + '"><div class="k-n">' + faNum(s.n) + '</div><div class="k-l">' + esc(s.label) + '</div></div>').join('');
  el.querySelectorAll('[data-sstat]').forEach(b => b.onclick = () => {
    const k = b.dataset.sstat;
    if (k === 'openQ') { ticketQueue = (ticketQueue === 'open') ? 'all' : 'open'; ticketStatusFilter = ''; }
    else if (k === 'breached') { ticketQueue = (ticketQueue === 'breached') ? 'all' : 'breached'; ticketStatusFilter = ''; }
    else { const st = k === 'doing' ? 'open' : k; if (ticketQueue === 'all' && ticketStatusFilter === st) { ticketStatusFilter = ''; } else { ticketQueue = 'all'; ticketStatusFilter = st; } }
    renderTicketList(); renderTicketQueues();
  }); /*VISUAL-FIX-v2.1: status summary filters the list; the other filter dimension is cleared so the combination can never come out empty; click again clears */
}
function renderTicketKpis() {""",
    1, 'renderTicketRegionBox + renderTicketStatusSummary')

# ============ 7) renderTicketList: refresh region/status boxes + unit/SLA columns ============
rep("""  renderTicketKpis();
  if (!list.length) { el.innerHTML = '<div class="empty"><span class="e-t">تیکتی نیست.</span><span class="e-s">' + (tickets.length ? 'فیلتر را عوض کن.' : 'اولین تیکت را ثبت کن.') + '</span></div>'; return; }""",
    """  renderTicketKpis();
  renderTicketRegionBox(); /*VISUAL-FIX-v2.1: keep the region/org counts in sync */
  renderTicketStatusSummary(); /*VISUAL-FIX-v2.1: keep the status summary in sync */
  if (!list.length) { el.innerHTML = '<div class="empty"><span class="e-t">تیکتی نیست.</span><span class="e-s">' + (tickets.length ? 'فیلتر را عوض کن.' : 'اولین تیکت را ثبت کن.') + '</span></div>'; return; }""",
    1, 'renderTicketList refreshes region/status')
rep("el.innerHTML = '<table class=\"table table-hover table-striped\"><thead><tr><th>کد</th><th>عنوان</th><th>درخواست‌کننده</th><th>دسته</th>",
    "el.innerHTML = '<table class=\"table table-hover table-striped\"><thead><tr><th>کد</th><th>عنوان</th><th>درخواست‌کننده</th><th>واحد / منطقه</th><th>دسته</th>",  # noqa
    1, 'table header unit/region column')
rep("""    const rq = ticketRequester(t);
    const sla = ticketSlaState(t);""",
    """    const rq = ticketRequester(t);
    const sla = ticketSlaState(t);
    const tun = ticketRequesterUnit(t);
    const treg = ticketRegion(t);
    let slaTimer = '—'; /*VISUAL-FIX-v2.1: SLA countdown — resolved/closed show —, breached shows the badge */
    if (sla !== 'breached' && t.status !== 'resolved' && t.status !== 'closed') {
      const remMs = ticketDue(t, 'resolve') - Date.now();
      slaTimer = remMs >= 3600000 ? faNum(Math.floor(remMs / 3600000)) + ' ساعت مانده' : faNum(Math.max(1, Math.ceil(remMs / 60000))) + ' دقیقه مانده';
    }""",
    1, 'row vars unit/region/slaTimer')
rep("'</td><td>' + esc((ticketCatById(t.categoryId) || {}).name || '—')",
    "'</td><td>' + esc(tun || '—') + ((treg && treg !== tun) ? '<br><span class=\"meta\">' + esc(treg) + '</span>' : '') + '</td><td>' + esc((ticketCatById(t.categoryId) || {}).name || '—')",  # noqa
    1, 'row unit/region cell')
rep("<td>' + (sla === 'breached' ? '<span class=\"tkt-prio urgent\">نقض\u200cشده</span>' : '<span class=\"meta\">در SLA</span>') + '</td>",
    "<td>' + (sla === 'breached' ? '<span class=\"tkt-prio urgent\">نقض\u200cشده</span>' : '<span class=\"meta\">' + slaTimer + '</span>') + '</td>",  # noqa
    1, 'row SLA timer cell')
rep("title=\"جزئیات\">' + IC.eye + '</button>",
    "title=\"جزئیات\">' + IC.eye + '</button><button type=\"button\" class=\"icon-btn\" data-tact=\"edit\" data-id=\"' + t.id + '\" title=\"ویرایش (وضعیت، مسئول، راه‌حل)\">' + IC.edit + '</button>",  # noqa
    1, 'row edit button')
rep("    if (b.dataset.tact === 'detail') openTicketDetail(t.id);",
    "    if (b.dataset.tact === 'detail') openTicketDetail(t.id);\n    if (b.dataset.tact === 'edit') openTicketDetail(t.id); /*VISUAL-FIX-v2.1: row edit opens the same detail drawer — there is no full ticket edit in the app; the drawer only changes status, assignee and solution */",
    1, 'row edit handler')

# ============ 8) renderTickets: populate the unit select ============
rep("""  const as = document.getElementById('ticketAssigneeSel');
  if (as) as.innerHTML = '<option value="">همه مسئول‌ها</option>' + admin.roster.map(r => '<option value="' + esc(r.id) + '"' + (ticketAssigneeFilter === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('');""",
    """  const as = document.getElementById('ticketAssigneeSel');
  if (as) as.innerHTML = '<option value="">همه مسئول‌ها</option>' + admin.roster.map(r => '<option value="' + esc(r.id) + '"' + (ticketAssigneeFilter === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('');
  const us = document.getElementById('ticketUnitSel');
  if (us) us.innerHTML = unitOptionsHtml(ticketUnitFilter).replace('<option value="">— انتخاب واحد —</option>', '<option value="">همه واحدها</option>'); /*VISUAL-FIX-v2.1: unit filter select */""",
    1, 'renderTickets unit select options')

# ============ 9) initTickets: unit select + view switch bindings ============
rep("  document.getElementById('ticketAssigneeSel').addEventListener('change', ev => { ticketAssigneeFilter = ev.target.value; renderTicketList(); });",
    """  document.getElementById('ticketAssigneeSel').addEventListener('change', ev => { ticketAssigneeFilter = ev.target.value; renderTicketList(); });
  document.getElementById('ticketUnitSel').addEventListener('change', ev => { ticketUnitFilter = ev.target.value; if (ticketUnitFilter) ticketRegionFilter = ''; renderTicketList(); }); /*VISUAL-FIX-v2.1: unit select clears the region filter so the combination can never be empty */
  document.getElementById('ticketRegionViewRegion').onclick = () => { ticketRegionView = 'region'; renderTicketRegionBox(); }; /*VISUAL-FIX-v2.1: region/org view switch */
  document.getElementById('ticketRegionViewOrg').onclick = () => { ticketRegionView = 'org'; renderTicketRegionBox(); }; /*VISUAL-FIX-v2.1: region/org view switch */""",
    1, 'initTickets unit select + view switch')

open(OUT, 'w', encoding='utf-8').write(t)
print(f"WROTE {OUT} ({len(t)} chars)")
