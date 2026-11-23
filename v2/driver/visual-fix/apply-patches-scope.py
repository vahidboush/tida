#!/usr/bin/env python3
"""VISUAL-FIX-v2.1 — «من کجام» scope filter + scoped counters + labels + loading placeholders.
Patches template-v2.html only. Every replacement asserts its occurrence count
before anything is written (script writes only at the end).
Run: python3 apply-patches-scope.py
"""
import re, sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s

def rep(old, new, n=1, label=''):
    global s
    c = s.count(old)
    assert c == n, f'{label}: expected {n}, found {c}: {old[:90]!r}'
    s = s.replace(old, new)

def rep_fn(fname, old, new, n=1, label=''):
    """Replace inside one function body only (bounded by 'function fname' .. next '\n}\n')."""
    global s
    m = re.search(r'function ' + re.escape(fname) + r'\b.*?\n\}\n', s, re.S)
    assert m, f'{label}: function {fname} not found'
    body = m.group(0)
    c = body.count(old)
    assert c == n, f'{label}: in {fname} expected {n}, found {c}: {old[:90]!r}'
    s = s[:m.start()] + body.replace(old, new) + s[m.end():]

# --- S1: inScopeVals — the selected «من کجام» place narrows every view ---
rep("""function inScopeVals(vals) {
  if (!scopeActive()) return true;
  const v = (vals || []).filter(Boolean);
  if (!v.length) return true; /* unattributed records stay visible */
  return v.some(x => scopeUnits().indexOf(x) >= 0);
}""",
"""function inScopeVals(vals) {
  const v = (vals || []).filter(Boolean);
  if (!v.length) return true; /* unattributed records stay visible */
  if (myUnit) return v.indexOf(myUnit) >= 0; /*VISUAL-FIX-v2.1: «من کجام» narrows every view to the chosen place — lists, counters and search all go through inScope* */
  if (!scopeActive()) return true;
  return v.some(x => scopeUnits().indexOf(x) >= 0);
}""", label='S1 inScopeVals')

# --- S2: scoped collection helpers (after inScopeTicket) ---
rep("""function inScopeTicket(t) {
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;
}""",
"""function inScopeTicket(t) {
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;
}
function scopedUsers() { return users.filter(inScopeUser); } /*VISUAL-FIX-v2.1: «من کجام» — counters use the same scope as the lists */
function scopedDeliveries() { return deliveries.filter(inScopeDeliv); }
function scopedTickets() { return tickets.filter(inScopeTicket); }
function scopedServers() { return servers.filter(inScopeServer); }
function scopedNetEq() { return netEquip.filter(inScopeNetEq); }""", label='S2 scoped helpers')

# --- S3: pending access reviews narrow to the chosen place ---
rep("""    if (!scopeActive()) return true;
    return scopeUnits().indexOf(r.oldUnit) >= 0 || scopeUnits().indexOf(r.newUnit) >= 0;""",
"""    if (!scopeActive()) return true;
    if (myUnit) return r.oldUnit === myUnit || r.newUnit === myUnit; /*VISUAL-FIX-v2.1: «من کجام» narrows reviews to the chosen place */
    return scopeUnits().indexOf(r.oldUnit) >= 0 || scopeUnits().indexOf(r.newUnit) >= 0;""", label='S3 myPendingReviews')

# --- S4: my open tickets follow «من کجام» ---
rep("""  return tickets.filter(t => t.assigneeId === me && ['new', 'open', 'pending'].indexOf(t.status) >= 0)""",
"""  return tickets.filter(t => t.assigneeId === me && ['new', 'open', 'pending'].indexOf(t.status) >= 0 && inScopeTicket(t)) /*VISUAL-FIX-v2.1: my tasks follow «من کجام» */""", label='S4 myOpenTickets')

# --- S5: scope note names the chosen place ---
rep("""function scopeFilterNote() {
  if (!scopeActive()) return '';
  return 'نمایش محدود به واحدهای شما: ' + scopeUnits().join('، ');
}""",
"""function scopeFilterNote() {
  if (myUnit) return 'نمایش محدود به محل شما: ' + myUnit; /*VISUAL-FIX-v2.1: «من کجام» */
  if (!scopeActive()) return '';
  return 'نمایش محدود به واحدهای شما: ' + scopeUnits().join('، ');
}""", label='S5 scopeFilterNote')

# --- S6: dashboard live box — scoped counters + note shows for myUnit too ---
rep_fn('renderLiveBox', "const srvDown = servers.filter(s => !s.retired && s.status === 'down').length;",
       "const srvDown = scopedServers().filter(s => !s.retired && s.status === 'down').length;", label='S6a srvDown')
rep_fn('renderLiveBox', "const sysProb = servers.filter(s => s.kind === 'system' && !s.retired && s.status !== 'up').length;",
       "const sysProb = scopedServers().filter(s => s.kind === 'system' && !s.retired && s.status !== 'up').length;", label='S6b sysProb')
rep_fn('renderLiveBox', "const tOpen = tickets.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;",
       "const tOpen = scopedTickets().filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;", label='S6c tOpen')
rep_fn('renderLiveBox', "const tBreach = tickets.filter(t => ticketSlaState(t) === 'breached').length;",
       "const tBreach = scopedTickets().filter(t => ticketSlaState(t) === 'breached').length;", label='S6d tBreach')
rep_fn('renderLiveBox', "const unassigned = tickets.filter(t => t.status === 'new' && !t.assigneeId).length;",
       "const unassigned = scopedTickets().filter(t => t.status === 'new' && !t.assigneeId).length;", label='S6e unassigned')
rep_fn('renderLiveBox', "(scopeActive() ? '<p class=\"meta\">' + esc(scopeFilterNote()) + '</p>' : '')",
       "(scopeActive() || myUnit ? '<p class=\"meta\">' + esc(scopeFilterNote()) + '</p>' : '')", label='S6f note condition')

# --- S7: ticket KPIs use the scoped set ---
rep_fn('ticketKpis', "function ticketKpis() {\n  const now = Date.now();",
       "function ticketKpis() {\n  const now = Date.now();\n  const ts = scopedTickets(); /*VISUAL-FIX-v2.1: «من کجام» — KPIs count the scoped set, like the list */", label='S7a ts')
rep_fn('ticketKpis', "tickets.filter", "ts.filter", n=6, label='S7b 6x tickets.filter')

# --- S8: status / type counters use the scoped set ---
rep("  users.forEach(u => { counts[u.status] = (counts[u.status] || 0) + 1; });",
    "  scopedUsers().forEach(u => { counts[u.status] = (counts[u.status] || 0) + 1; }); /*VISUAL-FIX-v2.1: «من کجام» */", label='S8a userStatusCounts')
rep("  deliveries.forEach(r => delivCheckedItems(r).forEach(it => { const t = delivItemType(it.item); counts[t] = (counts[t] || 0) + 1; })); /*DELIV-FILTER-v2*/",
    "  scopedDeliveries().forEach(r => delivCheckedItems(r).forEach(it => { const t = delivItemType(it.item); counts[t] = (counts[t] || 0) + 1; })); /*DELIV-FILTER-v2*/ /*VISUAL-FIX-v2.1: «من کجام» */", label='S8b delivTypeCounts')

# --- S9: dashboard home — scoped asset stats + clear «تجهیزات تحویل‌شده» label ---
rep("  const itemsN = deliveries.reduce((a, d) => a + (d.items || []).filter(i => i.checked).length, 0);",
    "  const itemsN = scopedDeliveries().reduce((a, d) => a + (d.items || []).filter(i => i.checked).length, 0); /*VISUAL-FIX-v2.1: «من کجام» */", label='S9a itemsN')
rep("    { n: itemsN, l: 'تجهیزات', bg: 'bg-cyan', go: 'delivery', filter: '' },",
    "    { n: itemsN, l: 'تجهیزات تحویل‌شده', bg: 'bg-cyan', go: 'delivery', filter: '' }, /*VISUAL-FIX-v2.1: ۱۲۴ = اقلام تحویل‌شده (checked)، نه کل اقلام (۱۳۳) */", label='S9b label')
rep("    { n: deliveries.length, l: 'تحویل‌ها', bg: 'bg-pink', go: 'delivery', filter: '' },",
    "    { n: scopedDeliveries().length, l: 'تحویل‌ها', bg: 'bg-pink', go: 'delivery', filter: '' },", label='S9c deliveries.length')
rep("""  deliveries.forEach(d => {
    const u = d.unit || '—';""",
"""  scopedDeliveries().forEach(d => {
    const u = d.unit || '—';""", label='S9d byUnit')
rep("  const recent = deliveries.slice(0, 5);",
    "  const recent = scopedDeliveries().slice(0, 5); /*VISUAL-FIX-v2.1: «من کجام» */", label='S9e recent')
rep("  document.getElementById('footStats').textContent = faNum(entries.length) + ' پرسش • ' + faNum(lessons.length) + ' آموزش • ' + faNum(deliveries.length) + ' تحویل • ' + faNum(users.length) + ' کاربر'; /*USER-ACCESS-v1*/",
    "  document.getElementById('footStats').textContent = faNum(entries.length) + ' پرسش • ' + faNum(lessons.length) + ' آموزش • ' + faNum(scopedDeliveries().length) + ' تحویل • ' + faNum(scopedUsers().length) + ' کاربر'; /*USER-ACCESS-v1*/ /*VISUAL-FIX-v2.1: «من کجام» */", label='S9f footStats')

# --- S10: server list KPIs + per-card counts use the scoped set ---
rep_fn('renderServerList', "servers.filter", "scopedServers().filter", n=6, label='S10a 6x servers.filter (up/down/retired/kinds/linked)')
rep_fn('renderServerList', "tickets.filter(t => t.serverId === s.id", "scopedTickets().filter(t => t.serverId === s.id", label='S10b tCount')

# --- S11: netEq KPIs use the scoped set ---
rep_fn('renderNetEquip', "faNum(netEquip.length)", "faNum(scopedNetEq().length)", label='S11a total')
rep_fn('renderNetEquip', "netEquip.filter(e =>", "scopedNetEq().filter(e =>", n=4, label='S11b 4x status counts')

# --- S12: «من کجام» select — clear default label + re-render on change ---
rep("""  if (scopeActive()) {
    sel.innerHTML = '<option value="">— من کجام؟ —</option>' + scopeUnits().map(u => '<option value="' + esc(u) + '"' + (u === myUnit ? ' selected' : '') + '>' + esc(u) + '</option>').join('');
  } else {
    sel.innerHTML = '<option value="">— من کجام؟ —</option>' + unitOptionsHtml(myUnit).replace('<option value="">— انتخاب واحد —</option>', '');
  }""",
"""  if (scopeActive()) {
    sel.innerHTML = '<option value="">همه تحت پوشش</option>' + scopeUnits().map(u => '<option value="' + esc(u) + '"' + (u === myUnit ? ' selected' : '') + '>' + esc(u) + '</option>').join(''); /*VISUAL-FIX-v2.1: default is explicit — all covered places, not an ambiguous placeholder */
  } else {
    sel.innerHTML = '<option value="">همه واحدها</option>' + unitOptionsHtml(myUnit).replace('<option value="">— انتخاب واحد —</option>', '');
  }""", label='S12a default label')
rep("""    toast(myUnit ? 'محل تو: ' + myUnit : 'محل انتخاب نشد.');""",
"""    toast(myUnit ? 'محل تو: ' + myUnit + ' — همه نماها به این محل فیلتر شد.' : (scopeActive() ? 'همه محل‌های تحت پوشش نشان داده می‌شوند.' : 'همه واحدها نشان داده می‌شوند.')); /*VISUAL-FIX-v2.1: «من کجام» filters every view */
    renderAll();""", label='S12b change handler')

# --- S13: loading placeholders in static HTML (mid-load must not read as "empty") ---
rep('<div class="kpi-row" id="serverKpis"></div>',
    '<div class="kpi-row" id="serverKpis"><p class="meta">در حال بارگذاری…</p></div>', label='S13a serverKpis')
rep('<div id="serverList"></div>',
    '<div id="serverList"><p class="meta">در حال بارگذاری…</p></div>', label='S13b serverList')
rep('<div class="kpi-row" id="netEqKpis"></div>',
    '<div class="kpi-row" id="netEqKpis"><p class="meta">در حال بارگذاری…</p></div>', label='S13c netEqKpis')
rep('<div id="netEqList"></div>',
    '<div id="netEqList"><p class="meta">در حال بارگذاری…</p></div>', label='S13d netEqList')
rep('<div class="kpi-row" id="ticketKpis"></div>',
    '<div class="kpi-row" id="ticketKpis"><p class="meta">در حال بارگذاری…</p></div>', label='S13e ticketKpis')
rep('<div id="ticketList"></div>',
    '<div id="ticketList"><p class="meta">در حال بارگذاری…</p></div>', label='S13f ticketList')

open(P, 'w', encoding='utf-8').write(s)
print('OK — all scope patches applied,', len(s) - len(orig), 'chars net')
