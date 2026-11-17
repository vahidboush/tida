#!/usr/bin/env python3
# patch_v230_item22.py — item 22: multi-select delivery filter (chips +
# group cards toggle, the select adds, the table shows the union).
# Anchor-based, idempotent, fail-loud. Writes only at the end.
import sys

MARK = 'v2.30-DELIV-MULTI'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch(path):
    s = open(path, encoding='utf-8').read()
    # -- 1. State: sets + match helpers --
    s = rep(s,
            """/*DELIV-TYPE-FILTER-v1*/
let delivTypeFilter = '';
let delivTagFilter = ''; /*v2.28-ASSET-TAGS*/""",
            """/*DELIV-TYPE-FILTER-v1*/
/* v2.30-DELIV-MULTI (item 22): the item-type and group filters are
   multi-select sets now — chips and group cards toggle, the select adds,
   the table shows the UNION of the selections. */
let delivTypeFilters = [];
let delivGroupFilters = [];
let delivTagFilter = ''; /*v2.28-ASSET-TAGS*/
// The union filter is active when either set is non-empty.
function delivItemFilterActive() { return delivTypeFilters.length > 0 || delivGroupFilters.length > 0; }
// One item matches a {types, groups} filter object.
function delivItemMatchesFilterObj(it, f) {
  const t = delivItemType(it.item);
  if (f.types.indexOf(t) >= 0) return true;
  return f.groups.indexOf(delivGroupOf(t)) >= 0;
}
// One item matches the current filter sets.
function delivItemMatchesFilter(it) { return delivItemMatchesFilterObj(it, { types: delivTypeFilters, groups: delivGroupFilters }); }
// The active filter for the detail table / export (null = no filter).
function delivActiveFilter() { return delivItemFilterActive() ? { types: delivTypeFilters.slice(), groups: delivGroupFilters.slice() } : null; }""",
            'deliv22-state')
    # -- 2. Drop the old single group-filter declaration --
    s = rep(s,
            "let delivGroupFilter = ''; /*VISUAL-FIX-v2.1: group-card filter — one of the 7 DELIVERY_GROUPS; cleared when an item-type filter is chosen */",
            "",
            'deliv22-group-decl')
    # -- 3. Group setter becomes a toggle --
    s = rep(s,
            """function setDelivGroupFilter(g) { /*VISUAL-FIX-v2.1: group card sets the group filter and clears the item-type filter */
  delivGroupFilter = g || '';
  delivTypeFilter = '';
  delivPage = 1; 
  const sel = document.getElementById('delivTypeSel'); if (sel) sel.value = '';
  renderDelivList();
}""",
            """function setDelivGroupFilter(g) { /* v2.30-DELIV-MULTI (item 22): group cards toggle — the group set and the type set coexist; the table shows their union */
  if (!g) return;
  const i = delivGroupFilters.indexOf(g);
  if (i >= 0) delivGroupFilters.splice(i, 1); else delivGroupFilters.push(g);
  delivPage = 1;
  renderDelivList();
}""",
            'deliv22-set-group')
    # -- 4. Group cards: active state + click --
    s = rep(s,
            """    '<div class="kpi' + (delivGroupFilter === g.group ? ' active' : '') + '" data-kpi="dgroup:' + esc(g.group) + '" title="فقط تحویل‌های دارای قلم ' + esc(g.group) + '"><div class="k-n">' + faNum(counts[g.group] || 0) + '</div><div class="k-l">' + esc(g.group) + '</div></div>').join('');
  box.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const g = el.dataset.kpi.split(':')[1]; setDelivGroupFilter(delivGroupFilter === g ? '' : g); });""",
            """    '<div class="kpi' + (delivGroupFilters.indexOf(g.group) >= 0 ? ' active' : '') + '" data-kpi="dgroup:' + esc(g.group) + '" title="فقط تحویل‌های دارای قلم ' + esc(g.group) + '"><div class="k-n">' + faNum(counts[g.group] || 0) + '</div><div class="k-l">' + esc(g.group) + '</div></div>').join('');
  box.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const g = el.dataset.kpi.split(':')[1]; setDelivGroupFilter(g); });""",
            'deliv22-group-cards')
    # -- 5. Clear-all filters --
    s = rep(s,
            "  delivTypeFilter = ''; delivGroupFilter = ''; delivStatusFilter = '';",
            "  delivTypeFilters = []; delivGroupFilters = []; delivStatusFilter = ''; /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-clear')
    # -- 6. List filter: union --
    s = rep(s,
            """    if (delivTypeFilter && !delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)) return false;
    if (delivStatusFilter && delivStatusOf(r) !== delivStatusFilter) return false;
    if (delivGroupFilter && !delivCheckedItems(r).some(it => delivGroupOf(delivItemType(it.item)) === delivGroupFilter)) return false; /*VISUAL-FIX-v2.1 */""",
            """    if (delivItemFilterActive() && !delivCheckedItems(r).some(it => delivItemMatchesFilter(it))) return false; /* v2.30-DELIV-MULTI (item 22): union of the selected types + groups */
    if (delivStatusFilter && delivStatusOf(r) !== delivStatusFilter) return false;""",
            'deliv22-list-filter')
    # -- 7. Select becomes an adder --
    s = rep(s,
            """  sel.innerHTML = '<option value="">همه تجهیزات</option>' + DELIVERY_GROUPS.map(g => '<optgroup label="' + esc(g.group) + '">' + g.items.map(it => '<option value="' + esc(it) + '">' + esc(it) + '</option>').join('') + '</optgroup>').join('');""",
            """  sel.innerHTML = '<option value="">＋ افزودن نوع…</option>' + DELIVERY_GROUPS.map(g => '<optgroup label="' + esc(g.group) + '">' + g.items.map(it => '<option value="' + esc(it) + '">' + esc(it) + '</option>').join('') + '</optgroup>').join(''); /* v2.30-DELIV-MULTI (item 22): the select ADDS a type to the set */""",
            'deliv22-select-build')
    # -- 8. Type setter (replace) + toggle + add + clear --
    s = rep(s,
            """function setDelivTypeFilter(t) {
  delivTypeFilter = t || '';
  delivGroupFilter = ''; /*VISUAL-FIX-v2.1: choosing an item type clears the group filter */
  delivPage = 1; /*SNIPE-REDESIGN-v1*/
  const sel = document.getElementById('delivTypeSel');
  if (sel) sel.value = delivTypeFilter;
  renderDelivList();
}""",
            """// Sets the item-type filter to exactly one type (or clears it) — the
// dashboard cards use this (replace, not toggle). v2.30-DELIV-MULTI (item 22).
function setDelivTypeFilter(t) {
  delivTypeFilters = t ? [t] : [];
  delivGroupFilters = [];
  delivPage = 1; /*SNIPE-REDESIGN-v1*/
  const sel = document.getElementById('delivTypeSel');
  if (sel) sel.value = '';
  renderDelivList();
}
// Toggles one type in the multi-select set (the chips). v2.30-DELIV-MULTI (item 22).
function toggleDelivTypeFilter(t) {
  if (!t) return;
  const i = delivTypeFilters.indexOf(t);
  if (i >= 0) delivTypeFilters.splice(i, 1); else delivTypeFilters.push(t);
  delivPage = 1;
  renderDelivList();
}
// Adds one type to the set (the select). v2.30-DELIV-MULTI (item 22).
function addDelivTypeFilter(t) {
  if (!t) return;
  if (delivTypeFilters.indexOf(t) < 0) delivTypeFilters.push(t);
  delivPage = 1;
  const sel = document.getElementById('delivTypeSel');
  if (sel) sel.value = '';
  renderDelivList();
}
// Clears the type + group sets (the «پاک‌کردن فیلتر» button). v2.30-DELIV-MULTI (item 22).
function clearDelivItemFilters() {
  delivTypeFilters = []; delivGroupFilters = [];
  delivPage = 1;
  const sel = document.getElementById('delivTypeSel');
  if (sel) sel.value = '';
  renderDelivList();
}""",
            'deliv22-set-type')
    # -- 9a. Chips: active state --
    s = rep(s,
            """    '<button class="chip' + (delivTypeFilter === it ? ' on' : '') + '" data-type="' + esc(it) + '">' + esc(it) + ' • ' + faNum(counts[it]) + '</button>').join('')).join('');""",
            """    '<button class="chip' + (delivTypeFilters.indexOf(it) >= 0 ? ' on' : '') + '" data-type="' + esc(it) + '">' + esc(it) + ' • ' + faNum(counts[it]) + '</button>').join('')).join('');""",
            'deliv22-chips-on')
    # -- 9b. Chips: click toggles --
    s = rep(s,
            "  box.querySelectorAll('.chip').forEach(b => b.onclick = () => setDelivTypeFilter(delivTypeFilter === b.dataset.type ? '' : b.dataset.type));",
            "  box.querySelectorAll('.chip').forEach(b => b.onclick = () => toggleDelivTypeFilter(b.dataset.type)); /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-chips-click')
    # -- 9c. Chips: one info line for the union --
    s = rep(s,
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
            """  if (delivItemFilterActive()) { /* v2.30-DELIV-MULTI (item 22): one info line for the union of the selected types + groups */
    const nDeliv = deliveries.filter(r => delivCheckedItems(r).some(it => delivItemMatchesFilter(it))).length;
    const nItems = deliveries.reduce((a, r) => a + delivCheckedItems(r).filter(it => delivItemMatchesFilter(it)).length, 0);
    const names = delivTypeFilters.concat(delivGroupFilters.map(g => 'گروه ' + g)).join('، ');
    info.innerHTML = '<b>' + faNum(nDeliv) + ' تحویل • ' + faNum(nItems) + ' قلم — ' + esc(names) + '</b> — خروجی اکسل/CSV فقط همین قلم‌ها را شامل می‌شود.';
    info.style.display = '';
    clearBtn.style.display = '';
  } else {""",
            'deliv22-chips-info')
    # -- 10. Category chip respects the union filter --
    s = rep(s,
            "  if (delivTypeFilter) types = types.filter(t => t === delivTypeFilter); /*UI-OVERHAUL-v1: with a type filter, only the filtered type shows */",
            "  if (delivItemFilterActive()) types = types.filter(t => delivTypeFilters.indexOf(t) >= 0 || delivGroupFilters.indexOf(delivGroupOf(t)) >= 0); /* v2.30-DELIV-MULTI (item 22): with a filter, only matching types show */",
            'deliv22-catchip')
    # -- 11. Detail table: pass the active filter object --
    s = rep(s,
            "        ${delivTableHtml(r, delivTypeFilter, { actions: true })} /*UI-OVERHAUL-v1: item-level filter; STAGE2-P1: per-item actions */",
            "        ${delivTableHtml(r, delivActiveFilter(), { actions: true })} /* v2.30-DELIV-MULTI (item 22): item-level filter (multi-select union); STAGE2-P1: per-item actions */",
            'deliv22-detail-table')
    # -- 12a. delivTableHtml: filter by the object --
    s = rep(s,
            "  const items = (r.items || []).filter(it => !itemFilter || delivItemType(it.item) === itemFilter);",
            "  const items = (r.items || []).filter(it => !itemFilter || delivItemMatchesFilterObj(it, itemFilter)); /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-table-filter')
    # -- 12b. delivTableHtml: note text --
    s = rep(s,
            """  const note = itemFilter ? `<p class="meta" style="margin:0 0 6px">فقط اقلام «${esc(itemFilter)}» نشان داده شده‌اند — ${faNum(items.length)} قلم از ${faNum((r.items || []).length)}.</p>` : '';""",
            """  const note = itemFilter ? `<p class="meta" style="margin:0 0 6px">فقط اقلام انتخاب‌شده نشان داده شده‌اند — ${faNum(items.length)} قلم از ${faNum((r.items || []).length)}.</p>` : ''; /* v2.30-DELIV-MULTI (item 22) */""",
            'deliv22-table-note')
    # -- 13a. Export rows: filter by the object --
    s = rep(s,
            "      if (itemFilter && delivItemType(it.item) !== itemFilter) return; /*DELIV-FILTER-v2*/",
            "      if (itemFilter && !delivItemMatchesFilterObj(it, itemFilter)) return; /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-export-filter')
    # -- 13b. Export caller --
    s = rep(s,
            "  const rows = deliveryExportRows(delivTypeFilteredList(), delivTypeFilter || null); /*VISUAL-FIX-v2.1: export = the scoped list, not the raw set */",
            "  const rows = deliveryExportRows(delivTypeFilteredList(), delivActiveFilter()); /* v2.30-DELIV-MULTI (item 22): export = the scoped list, only the selected types/groups */",
            'deliv22-export-call')
    # -- 14. Select wiring: add --
    s = rep(s,
            "document.getElementById('delivTypeSel').addEventListener('change', ev => setDelivTypeFilter(ev.target.value));",
            "document.getElementById('delivTypeSel').addEventListener('change', ev => addDelivTypeFilter(ev.target.value)); /* v2.30-DELIV-MULTI (item 22): the select ADDS to the set */",
            'deliv22-select-wire')
    # -- 15. Clear button wiring --
    s = rep(s,
            "document.getElementById('delivTypeClearBtn').addEventListener('click', () => setDelivTypeFilter(''));",
            "document.getElementById('delivTypeClearBtn').addEventListener('click', () => clearDelivItemFilters()); /* v2.30-DELIV-MULTI (item 22): clears the type + group sets */",
            'deliv22-clear-wire')
    # -- 16. Group delete drops it from the set --
    s = rep(s,
            "    if (delivGroupFilter === name) delivGroupFilter = '';",
            "    delivGroupFilters = delivGroupFilters.filter(g => g !== name); /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-group-delete')
    # -- 17. Group rename follows the set --
    s = rep(s,
            "      if (delivGroupFilter === s) delivGroupFilter = n;",
            "      delivGroupFilters = delivGroupFilters.map(g => g === s ? n : g); /* v2.30-DELIV-MULTI (item 22) */",
            'deliv22-group-rename')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch('template-v2.html')
    print(f'patch_v230_item22 ({MARK}) DONE')
