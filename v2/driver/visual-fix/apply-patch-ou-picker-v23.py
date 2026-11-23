#!/usr/bin/env python3
"""Fix (v2.3): user-drawer OU/Office/Unit picker lists look empty.

Root cause (reproduced in Electron, driver/repro-ou-picker.js, before the fix):
the searchable picker (attachSearchPicker) treats its input as a SEARCH QUERY,
but syncFromSelect() pre-fills the input with the selected option's TEXT on
focus. For the user drawer the selection is the placeholder ("— انتخاب —" /
"— انتخاب واحد —"), so the query matches nothing except the placeholder
itself: the visible list showed exactly 1 row while the underlying select
held all 28 units. Same in the edit drawer (OU already set): the list showed
only that one unit. Supervisor AND operator alike — not a role filter.

Fix (two parts, both in attachSearchPicker):
 1. syncFromSelect(): a placeholder option (empty value) is not a value —
    the input stays empty instead of showing "— انتخاب —".
 2. render(showAll): focus/click open the FULL list (first 8 + "more");
    only typing filters. The input text is the DISPLAY of the current
    selection, not a query.
Anchors are unique; the script asserts counts before writing.
"""
P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s

a1 = """  function syncFromSelect() {
    var o = null;
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].selected) { o = sel.options[i]; break; }
    inp.value = o ? (o.text || '') : '';
  }"""
assert s.count(a1) == 1, 'a1 count=%d' % s.count(a1)
s = s.replace(a1, """  function syncFromSelect() {
    var o = null;
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].selected) { o = sel.options[i]; break; }
    /* OU-PICKER-v2.3 (root cause, part 1): a placeholder option (empty value)
       is not a value — stuffing its text ("— انتخاب —") into the search input
       made the input a query matching nothing except the placeholder itself,
       so the visible list showed 1 row while the select held all 28 units. */
    inp.value = (o && o.value !== '') ? (o.text || '') : '';
  }""")

a2 = """  function render() {
    var q = norm(inp.value || '');"""
assert s.count(a2) == 1, 'a2 count=%d' % s.count(a2)
s = s.replace(a2, """  function render(showAll) {
    /* OU-PICKER-v2.3 (root cause, part 2): the input text is the DISPLAY of
       the current selection, not a search query. Filtering by it on focus
       showed only the already-selected row (one unit when editing a user).
       Focus/click always open the full list (first 8 + "more"); only typing
       filters. */
    var q = showAll ? '' : norm(inp.value || '');""")

a3 = """  inp.addEventListener('focus', function () { syncFromSelect(); render(); });
  inp.addEventListener('click', function () { render(); });"""
assert s.count(a3) == 1, 'a3 count=%d' % s.count(a3)
s = s.replace(a3, """  inp.addEventListener('focus', function () { syncFromSelect(); render(true); });
  inp.addEventListener('click', function () { if (!list.classList.contains('open')) render(true); });""")

assert s != orig
open(P, 'w', encoding='utf-8').write(s)
print('OK — OU-PICKER-v2.3 applied (3 replacements)')
