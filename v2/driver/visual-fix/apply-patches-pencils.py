#!/usr/bin/env python3
"""PENCILS-v1 (§5) — supervisor in-place edit pencils + self-sufficiency.

Applies to ~/workspace/kb-app/v2/work/template-v2.html (or the path given
as argv[1], e.g. a scratch copy). Reads the file, checks EVERY anchor with
an exact-occurrence assert, and only writes at the very end. If any anchor
misses, it aborts WITHOUT writing.

What it adds (all supervisor-only, gate: admin.levelRank >= 2):
 1. Row pencils:
    - tickets: the v2.1 row edit button (data-tact="edit") already exists;
      this patch only HIDES it for non-supervisors (the eye icon still
      opens the detail for operators). There is still NO full ticket edit
      in the app — the drawer only changes status / assignee / solution.
    - FAQ: pencil in the problem cell of each row -> openEntryDlg (existing).
    - lessons: pencil in the accordion head -> openLessonDlg (existing).
    - servers / netEquip / deliveries / users already had row edit buttons.
 2. Filter pencils (supervisor-only, same editor as Settings, add-new):
    - #userStatusSel -> openUserStatusEditor(null)
    - #ticketCatSel  -> openCatEditor(null)
    - #serverUnitSel / #netEqUnitSel -> units dialog (openUnitsDlgPencil)
    After the editor dialog closes, the filter of the open view is
    rebuilt (one-shot 'close' listener), otherwise the pencil is useless.
 3. Unit editor (renderUnitsList edit mode): a connections block —
    users of the unit (editUser links), covering operators (checkboxes
    inverted over admin.roster[].scopes, saved via pushRoster),
    servers of the unit (openServerForm links), delivery / netEquip
    counts, ticket round-robin peek + reset, AD mapping display-only.
    The building field (b) is NOT rebuilt here — it already exists
    (§11/§12 ticket patch). The "post access template of this unit"
    is NOT built — posts have no unit field in the data model
    ({id, name, accessKeys}, access catalog is global); the block says
    so in one muted line.
 4. Open decision (NOT changed): #serverUnitSel / #netEqUnitSel build
    their options from the units of existing server/equipment records,
    not from allUnits() — a newly added unit only shows in the filter
    once a record with it exists. Proposed: switch source to allUnits().

Usage:
  python3 apply-patches-pencils.py [path-to-template.html]
"""
import sys

P = sys.argv[1] if len(sys.argv) > 1 else '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()

EDIT_SVG = ('<svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
            '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>')


def rep(old, new, label):
    n = s.count(old)
    assert n == 1, f'{label}: anchor count {n} (expected 1)'
    return s.replace(old, new)


# ---------------------------------------------------------------- CSS
old = ".unit-row .u-edit-building { flex: 1; } /*VISUAL-FIX-v2.1: building input in the unit edit row */"
new = old + """
.unit-links { margin: 2px 0 8px; padding: 8px 10px; border: 1px dashed var(--line); border-radius: 6px; background: var(--chip); font-size: 14px; } /*PENCILS-v1: unit connections in the unit editor */
.unit-links .u-links-title { font-weight: bold; margin-bottom: 4px; }
.unit-links .u-links-row { margin: 3px 0; }
.unit-links .u-scope-lab { display: inline-block; margin: 1px 8px 1px 0; white-space: nowrap; }"""
s = rep(old, new, 'css unit-links')

# ------------------------------------------------------- filter pencils (HTML)
old = '      <select id="userStatusSel" title="فیلتر بر اساس وضعیت"></select>'
new = old + ' <button type="button" class="icon-btn" id="userStatusPencil" style="display:none" title="ویرایش فهرست وضعیت‌های کاربر">' + EDIT_SVG + '</button>'
s = rep(old, new, 'html userStatusPencil')

old = '          <select id="ticketCatSel"></select>'
new = old + ' <button type="button" class="icon-btn" id="ticketCatPencil" style="display:none" title="ویرایش دسته‌های تیکت">' + EDIT_SVG + '</button>'
s = rep(old, new, 'html ticketCatPencil')

old = '          <select id="serverUnitSel"><option value="">همه واحدها</option></select>'
new = old + ' <button type="button" class="icon-btn" id="serverUnitPencil" style="display:none" title="مدیریت واحدها">' + EDIT_SVG + '</button>'
s = rep(old, new, 'html serverUnitPencil')

old = '          <select id="netEqUnitSel"><option value="">همه واحدها</option></select>'
new = old + ' <button type="button" class="icon-btn" id="netEqUnitPencil" style="display:none" title="مدیریت واحدها">' + EDIT_SVG + '</button>'
s = rep(old, new, 'html netEqUnitPencil')

# ------------------------------------------------------- 1) ticket row pencil: sup-only
old = "  v2RenderPager(el, 'tickets', _v2all.length);"
new = old + "\n  if (admin.levelRank(admin.level) < 2) el.querySelectorAll('[data-tact=\"edit\"]').forEach(b => b.remove()); /*PENCILS-v1: row edit pencil is supervisor-only — the eye icon still opens the detail for operators; there is no full ticket edit, the drawer only changes status / assignee / solution */"
s = rep(old, new, 'ticket row pencil gate')

# ------------------------------------------------------- 1) FAQ row pencil (sup-only)
old = '    <td>${esc(e.problem)}</td>'
new = '    <td>${esc(e.problem)}${pencilIsSup() ? ` <button type="button" class="icon-btn" data-act="edit" data-code="${e.code}" title="ویرایش">${IC.edit}</button>` : \'\'}</td>'
s = rep(old, new, 'faq row pencil')

# ------------------------------------------------------- 1) lesson accordion pencil (sup-only)
old = '    <button class="acc-head"><span class="code">درس ${faNum(l.num)}</span><span class="q">${esc(l.title)}</span><span class="cat">${esc(l.cat)}</span><span class="arrow">▼</span></button>'
new = '    <button class="acc-head"><span class="code">درس ${faNum(l.num)}</span><span class="q">${esc(l.title)}</span>${pencilIsSup() ? `<span class="icon-btn" data-act="edit" data-num="${l.num}" title="ویرایش">${IC.edit}</span>` : \'\' }<span class="cat">${esc(l.cat)}</span><span class="arrow">▼</span></button>'
s = rep(old, new, 'lesson head pencil')

# ------------------------------------------------------- 2) pencil gates in render fns
old = """  sel.innerHTML = '<option value="">همه وضعیت‌ها</option>' + USER_STATUSES.map(s => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');"""
new = old + "\n  const _up = document.getElementById('userStatusPencil'); if (_up) _up.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */"
s = rep(old, new, 'userStatusPencil gate')

old = """  if (cs) cs.innerHTML = '<option value="">همه دسته‌ها</option>' + ticketCats.map(c => '<option value="' + esc(c.id) + '"' + (ticketCatFilter === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');"""
new = old + "\n  const _cp = document.getElementById('ticketCatPencil'); if (_cp) _cp.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */"
s = rep(old, new, 'ticketCatPencil gate')

old = """    us.innerHTML = '<option value="">همه واحدها</option>' + units.map(u => '<option value="' + esc(u) + '"' + (serverUnitFilter === u ? ' selected' : '') + '>' + esc(u) + '</option>').join('');"""
new = old + "\n  const _sup1 = document.getElementById('serverUnitPencil'); if (_sup1) _sup1.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */"
s = rep(old, new, 'serverUnitPencil gate')

old = """    us.innerHTML = '<option value="">همه واحدها</option>' + units.map(u => '<option value="' + esc(u) + '"' + (netEqUnitFilter === u ? ' selected' : '') + '>' + esc(u) + '</option>').join('');"""
new = old + "\n  const _sup2 = document.getElementById('netEqUnitPencil'); if (_sup2) _sup2.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */"
s = rep(old, new, 'netEqUnitPencil gate')

# ------------------------------------------------------- 2) pencil click bindings
old = "document.getElementById('userStatusSel').addEventListener('change', ev => setUserStatusFilter(ev.target.value));"
new = old + "\ndocument.getElementById('userStatusPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => { buildUserStatusSelect(); renderUserList(); }); openUserStatusEditor(null); }; /*PENCILS-v1: filter pencil opens the same status editor as Settings (add-new); the filter is rebuilt when the dialog closes */"
s = rep(old, new, 'userStatusPencil onclick')

old = "document.getElementById('ticketCatSel').addEventListener('change', ev => { ticketCatFilter = ev.target.value; renderTicketList(); });"
new = old + "\ndocument.getElementById('ticketCatPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => renderTickets()); openCatEditor(null); }; /*PENCILS-v1: filter pencil opens the same category editor as Settings (add-new); renderTickets rebuilds the filter when the dialog closes */"
s = rep(old, new, 'ticketCatPencil onclick')

old = "document.getElementById('serverUnitSel').addEventListener('change', ev => { serverUnitFilter = ev.target.value; renderServerList(); });"
new = old + "\ndocument.getElementById('serverUnitPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('unitsDlg', () => renderServers()); openUnitsDlgPencil(); }; /*PENCILS-v1: unit filter pencil opens the units dialog; renderServers rebuilds the filter when it closes */"
s = rep(old, new, 'serverUnitPencil onclick')

old = "  const ss = document.getElementById('netEqStatusSel');"
new = "  const _nup = document.getElementById('netEqUnitPencil'); if (_nup) _nup.onclick = () => { if (!supOnly()) return; pencilAfterDlg('unitsDlg', () => renderNetEquip()); openUnitsDlgPencil(); }; /*PENCILS-v1: unit filter pencil opens the units dialog */\n" + old
s = rep(old, new, 'netEqUnitPencil onclick')

# ------------------------------------------------------- 3) helpers + unitLinksHtml
old = """function fillUnitGroupSelect() {
  document.getElementById('newUnitGroup').innerHTML = UNIT_GROUPS.map(g => '<option>' + esc(g) + '</option>').join('');
}"""
new = old + """
/* ---- PENCILS-v1 (§5): supervisor in-place edit pencils ---- */
function pencilIsSup() { try { return admin.levelRank(admin.level) >= 2; } catch (e) { return false; } }
function pencilAfterDlg(dlgId, fn) { const d = document.getElementById(dlgId); if (!d || !d.addEventListener) { fn(); return; } const h = () => { d.removeEventListener('close', h); fn(); }; d.addEventListener('close', h); }
function openUnitsDlgPencil() { if (!supOnly()) return; editingUnitIdx = -1; renderUnitsList(); fillUnitGroupSelect(); document.getElementById('unitsDlg').showModal(); }
function unitLinksHtml(u, idx) {
  const name = u.n;
  const us = users.filter(x => x.unit === name);
  const svs = servers.filter(x => x.unit === name);
  const nd = deliveries.filter(x => x.unit === name).length;
  const ne = netEquip.filter(x => x.unit === name).length;
  const nxtId = ticketRRPeek(name);
  const nxt = nxtId ? (admin.roster.find(r => r.id === nxtId) || {}) : null;
  const ou = ((adStatusCache || {}).ouMap || {})[name] || '';
  let h = '<div class="unit-links">';
  h += '<div class="u-links-title">اتصال‌های واحد «' + esc(name) + '»</div>';
  h += '<div class="u-links-row"><b>کاربران (' + faNum(us.length) + '):</b> ' + (us.length ? us.slice(0, 5).map(x => '<button type="button" class="btn ghost btn-sm" data-uact="openuser" data-id="' + esc(x.id) + '">' + esc(userFullName(x)) + '</button>').join(' ') + (us.length > 5 ? ' <span class="meta">و ' + faNum(us.length - 5) + ' نفر دیگر</span>' : '') : '<span class="meta">—</span>') + '</div>';
  h += '<div class="u-links-row"><b>راهبرهای پوشش‌دهنده:</b> ' + admin.roster.map(r => { const sc = r.scopes || []; const pub = !sc.length; const covers = pub || sc.indexOf(name) >= 0; return '<label class="u-scope-lab"><input type="checkbox" class="u-scope" data-rid="' + esc(r.id) + '"' + (covers ? ' checked' : '') + (pub ? ' disabled' : '') + '> ' + esc(r.name) + (pub ? ' (عمومی)' : '') + '</label>'; }).join(' ') + '</div>';
  h += '<div class="u-links-row"><b>سرورها/سامانه‌ها (' + faNum(svs.length) + '):</b> ' + (svs.length ? svs.slice(0, 5).map(x => '<button type="button" class="btn ghost btn-sm" data-uact="openserver" data-id="' + esc(x.id) + '">' + esc(x.name) + '</button>').join(' ') + (svs.length > 5 ? ' <span class="meta">و ' + faNum(svs.length - 5) + ' مورد دیگر</span>' : '') : '<span class="meta">—</span>') + '</div>';
  h += '<div class="u-links-row"><b>تحویل‌ها:</b> ' + faNum(nd) + ' رکورد &nbsp; <b>تجهیزات شبکه:</b> ' + faNum(ne) + ' قلم</div>';
  h += '<div class="u-links-row"><b>نوبت چرخشی تیکت:</b> نفر بعدی: ' + esc(nxt ? (nxt.name || nxtId) : '—') + ' <button type="button" class="btn ghost btn-sm" data-uact="rrreset" data-idx="' + idx + '">بازنشانی نوبت</button></div>';
  h += '<div class="u-links-row"><b>نگاشت AD:</b> ' + (ou ? '<span dir="ltr">' + esc(ou) + '</span>' : '<span class="meta">تعریف نشده — در تنظیمات ← یکپارچه‌سازی AD</span>') + '</div>';
  h += '<div class="u-links-row meta">قالب دسترسی پست‌های این واحد در مدل داده نیست (پست سراسری است و فیلد واحد ندارد) — اینجا ساخته نشد.</div>';
  h += '</div>';
  return h;
}"""
s = rep(old, new, 'pencil helpers + unitLinksHtml')

# ------------------------------------------------------- 3) show links block in edit mode
old = ">${IC.x}</button></div>`; /*VISUAL-FIX-v2.1: edit the building too */"
new = ">${IC.x}</button></div>` + unitLinksHtml(u, i); /*PENCILS-v1: connections of this unit, shown in edit mode (building is already the input above) */"
s = rep(old, new, 'unitLinksHtml call in edit row')

# ------------------------------------------------------- 3) openuser / openserver / rrreset actions
old = "      const row = b.closest('.unit-row');"
new = """    if (act === 'openuser') { document.getElementById('unitsDlg').close(); editUser(b.dataset.id); }
    if (act === 'openserver') { document.getElementById('unitsDlg').close(); openServerForm(b.dataset.id); }
    if (act === 'rrreset') { const u = units[idx]; if (u) { if (stats.rrPointer) delete stats.rrPointer[u.n]; store.save(); renderUnitsList(); toast('نوبت چرخشی «' + u.n + '» بازنشانی شد.'); } }
""" + old
s = rep(old, new, 'unit link actions')

# ------------------------------------------------------- 3) scope checkbox binding
old = """  });
}
function fillUnitGroupSelect() {"""
new = """  });
  box.querySelectorAll('.u-scope').forEach(cb => cb.onchange = () => {
    const entry = admin.roster.find(r => r.id === cb.dataset.rid);
    if (!entry) return;
    const nm = units[editingUnitIdx] ? units[editingUnitIdx].n : '';
    if (!nm) return;
    const sc = (entry.scopes || []).slice();
    const i = sc.indexOf(nm);
    if (cb.checked && i < 0) sc.push(nm);
    if (!cb.checked && i >= 0) sc.splice(i, 1);
    const before = (entry.scopes || []).length ? (entry.scopes || []).join('، ') : 'همه';
    entry.scopes = sc;
    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'محدوده از ویرایشگر واحد: قبل: ' + before + ' ← بعد: ' + (sc.length ? sc.join('، ') : 'همه'), { recordId: entry.id });
    pushRoster();
    toast('محدوده «' + entry.name + '» به‌روز شد.');
  }); /*PENCILS-v1: coverage checkboxes are the inverse view of roster scopes for this unit */
}
function fillUnitGroupSelect() {"""
s = rep(old, new, 'unit scope checkbox binding')

open(P, 'w', encoding='utf-8').write(s)
print('OK — PENCILS-v1 applied to ' + P)
