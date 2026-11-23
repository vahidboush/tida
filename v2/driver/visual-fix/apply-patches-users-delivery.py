# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 — users/delivery layout card (approved by user).

Users (#users):
  1. Status cards box above the list: all 5 statuses even at 0, plus the
     "inactive users still holding an active access" audit card (9 in pilot).
     Clicking a status card toggles setUserStatusFilter (and syncs
     #userStatusSel, which setUserStatusFilter already does); clicking the
     audit card toggles the new userInactiveWithAccessOnly flag, filtered
     in userFilteredList (status in retired/suspended/long-leave AND
     userCheckedCount > 0).
  2. NO "incomplete access" card — explicitly ordered NOT to build it
     (nobody holds all 17 accesses; access follows the post's needs).
  4. Progress bar in the access-count cell (.acc-bar / .acc-fill).
  5. The 17-access checklist in the detail view (userAccessTableHtml,
     used by both the expandable row and the #udPane-access tab) is now
     grouped under 4 group headers. The edit form (userAccessRowsHtml)
     stays FLAT — the order only mentioned the detail view.

Delivery (#delivery):
  6. Group cards box above the list: 7 groups with checked-item counts
     (delivCheckedItems); click sets the new delivGroupFilter and clears
     delivTypeFilter; clicking a type chip clears delivGroupFilter. Both
     apply in delivTypeFilteredList via the new delivGroupOf(itemType)
     helper; group info shows in #delivTypeInfo like the type info.
  7. Linked summary-KPI box: deliveries (clears ALL filters), items
     (deliveries with >= 1 checked item), people with equipment
     (deliveries with a named beneficiary). Pilot note: beneficiary is
     empty in all 30 pilot deliveries, so that KPI reads 0 and its filter
     yields an empty list; every pilot delivery has >= 1 checked item,
     so the items filter matches all 30.
  8. Table: name cell is now the explicit custodian (delivFullName),
     plus a beneficiary column (r.beneficiary || '—') and a location
     column (r.location || '—'); detail-row colspan 11 -> 13.

Usage:
  python3 apply-patches-users-delivery.py [input.html] [output.html]
  No args = in-place patch of ~/workspace/kb-app/v2/work/template-v2.html.
  Asserts every anchor count; aborts without writing on any mismatch.
  DO NOT run the v2 build from here; verify on a scratch copy instead.
"""
import sys

DEFAULT = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
SRC = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
DST = sys.argv[2] if len(sys.argv) > 2 else SRC

t = open(SRC, encoding='utf-8').read()
assert 'VISUAL-FIX-v2.1: status-card filter' not in t, 'already applied to this file'


def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, '%s: expected %d, found %d: %r' % (tag, n, c, old[:100])
    t = t.replace(old, new)
    print('OK %s x%d' % (tag, n))


# --- CSS: access progress bar + grouped-access header rows ---
rep(""".kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */""",
    """.kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */
.acc-bar { height: 6px; background: var(--line); border-radius: 3px; margin-top: 4px; overflow: hidden; } /*VISUAL-FIX-v2.1: access-count progress bar in the users list */
.acc-fill { height: 100%; background: var(--accent); border-radius: 3px; } /*VISUAL-FIX-v2.1 */
.deliv-table tr.acc-group td { background: var(--chip); font-weight: 700; } /*VISUAL-FIX-v2.1: group header rows in the grouped access table */""",
    1, 'CSS acc-bar + acc-group')

# --- USERS HTML: status-cards box above the search box ---
rep("""      <button class="btn accent" id="userAddBtn">＋ کاربر تازه</button>
    </div>""",
    """      <button class="btn accent" id="userAddBtn">＋ کاربر تازه</button>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">وضعیت کاربران</h3></div>
      <div class="box-body"><div class="kpi-row" id="userStatusCards"></div></div>
    </div>""",
    1, 'USERS HTML status-cards box')

# --- DELIVERY HTML: summary-KPI box + group-cards box above the search box ---
rep("""      <button class="btn accent" id="delivAddBtn">＋ ثبت تحویل تازه</button>
    </div>""",
    """      <button class="btn accent" id="delivAddBtn">＋ ثبت تحویل تازه</button>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">خلاصه دارایی</h3></div>
      <div class="box-body"><div class="kpi-row" id="delivKpis"></div></div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">گروه‌های قلم</h3></div>
      <div class="box-body"><div class="kpi-row" id="delivGroupCards"></div></div>
    </div>""",
    1, 'DELIVERY HTML kpi + group-cards boxes')

# --- USERS JS: inactive-with-access flag + helpers (before userFilteredList) ---
rep("""function userFilteredList() {""",
    """let userInactiveWithAccessOnly = false; /*VISUAL-FIX-v2.1: status-card filter — inactive users who still hold an active access */
const USER_INACTIVE_STATUSES = ['بازنشسته', 'تعلیق از خدمت', 'مرخصی بلندمدت']; /*VISUAL-FIX-v2.1: statuses counted as inactive for the access-audit card */
function userInactiveWithAccess(u) { return USER_INACTIVE_STATUSES.indexOf(u.status) >= 0 && userCheckedCount(u) > 0; } /*VISUAL-FIX-v2.1 */
function setUserInactiveWithAccessOnly(on) { /*VISUAL-FIX-v2.1: the «دسترسی فعال افراد غیرفعال» card toggles this filter; turning it on clears the status filter */
  userInactiveWithAccessOnly = !!on;
  userPage = 1;
  if (on) { userStatusFilter = ''; const sel = document.getElementById('userStatusSel'); if (sel) sel.value = ''; }
  renderUserList();
}
function userFilteredList() {""",
    1, 'USERS flag + helpers')

# --- USERS JS: apply the flag in userFilteredList ---
rep("""    if (userStatusFilter && u.status !== userStatusFilter) return false;""",
    """    if (userStatusFilter && u.status !== userStatusFilter) return false;
    if (userInactiveWithAccessOnly && !userInactiveWithAccess(u)) return false; /*VISUAL-FIX-v2.1 */""",
    1, 'USERS filter applies inactive flag')

# --- USERS JS: choosing a status clears the inactive flag ---
rep("""function setUserStatusFilter(s) {
  userStatusFilter = s || '';""",
    """function setUserStatusFilter(s) {
  userStatusFilter = s || '';
  userInactiveWithAccessOnly = false; /*VISUAL-FIX-v2.1: choosing a status clears the inactive-with-access filter */""",
    1, 'USERS setUserStatusFilter clears inactive flag')

# --- USERS JS: status-cards renderer (before renderUserStatusStats; chips stay as-is) ---
rep("""function renderUserStatusStats() {""",
    """function renderUserStatusCards() { /*VISUAL-FIX-v2.1: status cards above the users list — all 5 statuses even at 0, plus the inactive-with-access audit card */
  const box = document.getElementById('userStatusCards');
  if (!box) return;
  const counts = userStatusCounts();
  const inactiveN = scopedUsers().filter(userInactiveWithAccess).length;
  box.innerHTML = USER_STATUSES.map(s =>
    '<div class="kpi' + (userStatusFilter === s && !userInactiveWithAccessOnly ? ' active' : '') + '" data-kpi="ustatus:' + esc(s) + '" title="فقط کاربران با وضعیت ' + esc(s) + '"><div class="k-n">' + faNum(counts[s] || 0) + '</div><div class="k-l">' + esc(s) + '</div></div>').join('')
    + '<div class="kpi' + (userInactiveWithAccessOnly ? ' active' : '') + '" data-kpi="ustatus:__inactive_access__" title="افراد غیرفعال که هنوز دسترسی فعال دارند"><div class="k-n">' + faNum(inactiveN) + '</div><div class="k-l">دسترسی فعال افراد غیرفعال</div></div>';
  box.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => {
    const v = el.dataset.kpi.split(':')[1];
    if (v === '__inactive_access__') setUserInactiveWithAccessOnly(!userInactiveWithAccessOnly);
    else setUserStatusFilter(userStatusFilter === v ? '' : v);
  });
}
function renderUserStatusStats() {""",
    1, 'USERS renderUserStatusCards')

# --- USERS JS: render the cards with the list ---
rep("""  renderUserStatusStats();""",
    """  renderUserStatusStats(); renderUserStatusCards(); /*VISUAL-FIX-v2.1: status cards render with the list */""",
    1, 'USERS renderUserList calls cards')

# --- USERS JS: grouped 17-access table for the detail view (edit form stays flat) ---
rep("""function userAccessTableHtml(u) {
  const rows = (u.accesses || []).map((a, i) =>
    `<tr><td>${faNum(i + 1)}</td><td>${esc(a.title || accessTitle(a.key))}</td><td>${a.checked ? '✓ دارد' : '— ندارد'}</td><td>${esc(a.note || '—')}</td></tr>`).join('');
  return `<table class="deliv-table"><tr><th>ردیف</th><th>دسترسی</th><th>وضعیت</th><th>توضیحات</th></tr>${rows}</table>`;
}""",
    """const USER_ACCESS_GROUPS = [ /*VISUAL-FIX-v2.1: detail view groups the 17 accesses (4 + 7 + 3 + 3); the edit form (userAccessRowsHtml) stays flat */
  ['شبکه و دسترسی پایه', ['a01', 'a02', 'a08', 'a09']],
  ['سامانه‌های سازمانی', ['a04', 'a05', 'a12', 'a13', 'a14', 'a17', 'a16']],
  ['ایمیل، چاپ و فایل', ['a03', 'a06', 'a07']],
  ['امنیت و واحد', ['a10', 'a11', 'a15']]
];
function userAccessTableHtml(u) {
  const byKey = {};
  (u.accesses || []).forEach(a => { if (a && a.key) byKey[a.key] = a; });
  let n = 0;
  const row = a => { n++; return `<tr><td>${faNum(n)}</td><td>${esc(a.title || accessTitle(a.key))}</td><td>${a.checked ? '✓ دارد' : '— ندارد'}</td><td>${esc(a.note || '—')}</td></tr>`; };
  const seen = {};
  let html = '<table class="deliv-table"><tr><th>ردیف</th><th>دسترسی</th><th>وضعیت</th><th>توضیحات</th></tr>';
  USER_ACCESS_GROUPS.forEach(g => {
    const items = g[1].map(k => byKey[k]).filter(Boolean);
    if (!items.length) return;
    html += `<tr class="acc-group"><td colspan="4">${esc(g[0])}</td></tr>`;
    items.forEach(a => { seen[a.key] = true; html += row(a); });
  });
  const rest = (u.accesses || []).filter(a => a && a.key && !seen[a.key]);
  if (rest.length) { html += '<tr class="acc-group"><td colspan="4">سایر</td></tr>'; rest.forEach(a => { html += row(a); }); }
  return html + '</table>';
}""",
    1, 'USERS grouped userAccessTableHtml')

# --- USERS JS: progress bar in the access-count cell ---
rep("""      <td>${faNum(n)} از ${faNum(ACCESS_CATALOG.length)}</td>""",
    """      <td>${faNum(n)} از ${faNum(ACCESS_CATALOG.length)}<div class="acc-bar"><div class="acc-fill" style="width:${ACCESS_CATALOG.length ? Math.round(n / ACCESS_CATALOG.length * 100) : 0}%"></div></div></td>""",
    1, 'USERS access progress bar')

# --- DELIVERY JS: group/KPI flags + helpers (before delivTypeFilteredList) ---
rep("""function delivTypeFilteredList() {""",
    """let delivGroupFilter = ''; /*VISUAL-FIX-v2.1: group-card filter — one of the 7 DELIVERY_GROUPS; cleared when an item-type filter is chosen */
let delivHasItemsOnly = false; /*VISUAL-FIX-v2.1: summary-KPI filter — only deliveries with at least one checked item */
let delivHasBeneficiaryOnly = false; /*VISUAL-FIX-v2.1: summary-KPI filter — only deliveries with a named beneficiary */
function delivGroupOf(t) { for (const g of DELIVERY_GROUPS) if (g.items.indexOf(t) >= 0) return g.group; return delivItemGroup(t) || ''; } /*VISUAL-FIX-v2.1: canonical item type -> its group */
function delivGroupCounts() { /*VISUAL-FIX-v2.1: checked items per group, scoped like delivTypeCounts */
  const counts = {};
  scopedDeliveries().forEach(r => delivCheckedItems(r).forEach(it => { const g = delivGroupOf(delivItemType(it.item)); if (g) counts[g] = (counts[g] || 0) + 1; }));
  return counts;
}
function setDelivGroupFilter(g) { /*VISUAL-FIX-v2.1: group card sets the group filter and clears the item-type filter */
  delivGroupFilter = g || '';
  delivTypeFilter = '';
  delivPage = 1; delivSelected.clear();
  const sel = document.getElementById('delivTypeSel'); if (sel) sel.value = '';
  renderDelivList();
}
function renderDelivGroupCards() { /*VISUAL-FIX-v2.1: group cards above the delivery list — checked-item count per group; click filters, click again clears */
  const box = document.getElementById('delivGroupCards');
  if (!box) return;
  const counts = delivGroupCounts();
  box.innerHTML = DELIVERY_GROUPS.map(g =>
    '<div class="kpi' + (delivGroupFilter === g.group ? ' active' : '') + '" data-kpi="dgroup:' + esc(g.group) + '" title="فقط تحویل‌های دارای قلم ' + esc(g.group) + '"><div class="k-n">' + faNum(counts[g.group] || 0) + '</div><div class="k-l">' + esc(g.group) + '</div></div>').join('');
  box.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const g = el.dataset.kpi.split(':')[1]; setDelivGroupFilter(delivGroupFilter === g ? '' : g); });
}
function renderDelivKpis() { /*VISUAL-FIX-v2.1: linked summary KPIs — deliveries clears every filter; items = deliveries with >= 1 checked item; people = deliveries with a named beneficiary */
  const k = document.getElementById('delivKpis');
  if (!k) return;
  const list = scopedDeliveries();
  const nDeliv = list.length;
  const nItems = list.reduce((a, r) => a + delivCheckedItems(r).length, 0);
  const nBen = list.filter(r => (r.beneficiary || '').trim()).length;
  const allOff = !delivHasItemsOnly && !delivHasBeneficiaryOnly;
  k.innerHTML =
    '<div class="kpi' + (allOff ? ' active' : '') + '" data-kpi="deliv:all" title="پاک‌کردن همه فیلترها"><div class="k-n">' + faNum(nDeliv) + '</div><div class="k-l">تحویل‌ها</div></div>' +
    '<div class="kpi' + (delivHasItemsOnly ? ' active' : '') + '" data-kpi="deliv:items" title="فقط تحویل‌های با حداقل یک قلم تحویل‌شده"><div class="k-n">' + faNum(nItems) + '</div><div class="k-l">اقلام تحویل‌شده</div></div>' +
    '<div class="kpi' + (delivHasBeneficiaryOnly ? ' active' : '') + '" data-kpi="deliv:beneficiary" title="فقط تحویل‌های با بهره‌بردار مشخص"><div class="k-n">' + faNum(nBen) + '</div><div class="k-l">افراد دارای تجهیز</div></div>';
  k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => {
    const v = el.dataset.kpi.split(':')[1];
    if (v === 'all') { clearDelivFilters(); return; }
    if (v === 'items') { delivHasItemsOnly = !delivHasItemsOnly; delivHasBeneficiaryOnly = false; }
    else { delivHasBeneficiaryOnly = !delivHasBeneficiaryOnly; delivHasItemsOnly = false; }
    renderDelivList();
  });
}
function clearDelivFilters() { /*VISUAL-FIX-v2.1: the «تحویل‌ها» summary KPI clears every delivery filter (type, group, status, KPI flags, search) */
  delivTypeFilter = ''; delivGroupFilter = ''; delivStatusFilter = '';
  delivHasItemsOnly = false; delivHasBeneficiaryOnly = false;
  delivPage = 1; delivSelected.clear();
  const ts = document.getElementById('delivTypeSel'); if (ts) ts.value = '';
  const ss = document.getElementById('delivStatusSel'); if (ss) ss.value = '';
  const q = document.getElementById('delivQ'); if (q) q.value = '';
  renderDelivList();
}
function delivTypeFilteredList() {""",
    1, 'DELIVERY group/KPI flags + helpers')

# --- DELIVERY JS: apply group + KPI filters in delivTypeFilteredList ---
rep("""    if (delivStatusFilter && delivStatusOf(r) !== delivStatusFilter) return false;""",
    """    if (delivStatusFilter && delivStatusOf(r) !== delivStatusFilter) return false;
    if (delivGroupFilter && !delivCheckedItems(r).some(it => delivGroupOf(delivItemType(it.item)) === delivGroupFilter)) return false; /*VISUAL-FIX-v2.1 */
    if (delivHasItemsOnly && !delivCheckedItems(r).length) return false; /*VISUAL-FIX-v2.1 */
    if (delivHasBeneficiaryOnly && !(r.beneficiary || '').trim()) return false; /*VISUAL-FIX-v2.1 */""",
    1, 'DELIVERY filters apply group + KPI flags')

# --- DELIVERY JS: choosing an item type clears the group filter ---
rep("""function setDelivTypeFilter(t) {
  delivTypeFilter = t || '';""",
    """function setDelivTypeFilter(t) {
  delivTypeFilter = t || '';
  delivGroupFilter = ''; /*VISUAL-FIX-v2.1: choosing an item type clears the group filter */""",
    1, 'DELIVERY setDelivTypeFilter clears group filter')

# --- DELIVERY JS: group info in #delivTypeInfo (no export-scope claim: export only honours the type filter) ---
rep("""  if (delivTypeFilter) {
    const nDeliv = deliveries.filter(r => delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)).length; /*DELIV-FILTER-v2*/
    const nItems = counts[delivTypeFilter] || 0;
    info.innerHTML = '<b>' + faNum(nDeliv) + ' تحویل • ' + faNum(nItems) + ' قلم ' + esc(delivTypeFilter) + '</b> — خروجی اکسل/CSV فقط همین قلم‌ها را شامل می‌شود.';
    info.style.display = '';
    clearBtn.style.display = '';
  } else {""",
    """  if (delivTypeFilter) {
    const nDeliv = deliveries.filter(r => delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)).length; /*DELIV-FILTER-v2*/
    const nItems = counts[delivTypeFilter] || 0;
    info.innerHTML = '<b>' + faNum(nDeliv) + ' تحویل • ' + faNum(nItems) + ' قلم ' + esc(delivTypeFilter) + '</b> — خروجی اکسل/CSV فقط همین قلم‌ها را شامل می‌شود.';
    info.style.display = '';
    clearBtn.style.display = '';
  } else if (delivGroupFilter) { /*VISUAL-FIX-v2.1: group info, same spot as the type info */
    const nDeliv = deliveries.filter(r => delivCheckedItems(r).some(it => delivGroupOf(delivItemType(it.item)) === delivGroupFilter)).length;
    const nItems = delivGroupCounts()[delivGroupFilter] || 0;
    info.innerHTML = '<b>' + faNum(nDeliv) + ' تحویل • ' + faNum(nItems) + ' قلم گروه ' + esc(delivGroupFilter) + '</b> — فقط تحویل‌های دارای قلم این گروه نشان داده می‌شوند.';
    info.style.display = '';
    clearBtn.style.display = '';
  } else {""",
    1, 'DELIVERY group info in delivTypeInfo')

# --- DELIVERY JS: render KPIs + group cards with the list ---
rep("""  renderDelivTypeStats();""",
    """  renderDelivTypeStats(); renderDelivKpis(); renderDelivGroupCards(); /*VISUAL-FIX-v2.1: summary KPIs + group cards render with the list */""",
    1, 'DELIVERY renderDelivList calls KPIs + group cards')

# --- DELIVERY table: beneficiary header after name, location header after unit ---
# (line-scoped edit of the delivSelAll header line: the sortInd() args in that
# line contain backslash-escaped quotes, so plain anchors are fragile here)
_lines = t.split('\n')
_idx = [i for i, ln in enumerate(_lines) if 'id="delivSelAll"' in ln]
assert len(_idx) == 1, 'delivSelAll line: expected 1, found %d' % len(_idx)
_head = _lines[_idx[0]]
assert _head.count('<th data-sort="nid">') == 1 and _head.count('<th data-sort="items">') == 1, 'deliv thead anchors missing'
_head = _head.replace('<th data-sort="nid">', '<th>\u0628\u0647\u0631\u0647\u200c\u0628\u0631\u062f\u0627\u0631</th><th data-sort="nid">', 1)
_head = _head.replace('<th data-sort="items">', '<th>\u0645\u062d\u0644 \u0627\u0633\u062a\u0642\u0631\u0627\u0631</th><th data-sort="items">', 1)
_lines[_idx[0]] = _head
t = '\n'.join(_lines)
print('OK DELIVERY thead beneficiary + location columns x1')

# --- DELIVERY table: explicit custodian name + beneficiary + location cells ---
rep("""      <td><a href="javascript:void(0)" class="deliv-link" data-id="${r.id}">${esc(r.beneficiary || delivFullName(r))}</a></td><td>${esc(faNum(r.nationalId))}</td><td>${esc(fmtJalali(r.date))}</td><td>${esc(r.unit || '—')}</td>""",
    """      <td><a href="javascript:void(0)" class="deliv-link" data-id="${r.id}">${esc(delivFullName(r))}</a></td><td>${esc(r.beneficiary || '—')}</td><td>${esc(faNum(r.nationalId))}</td><td>${esc(fmtJalali(r.date))}</td><td>${esc(r.unit || '—')}</td><td>${esc(r.location || '—')}</td>""",
    1, 'DELIVERY row custodian + beneficiary + location cells')

# --- DELIVERY table: detail-row colspan 11 -> 13 ---
rep("""<td colspan="11">""",
    """<td colspan="13">""",
    1, 'DELIVERY detail colspan 11->13')

open(DST, 'w', encoding='utf-8').write(t)
print('PATCHED OK -> %s' % DST)
