#!/usr/bin/env python3
"""v2.14 scope-picker patch — anchor-based, fail-loud, idempotent."""
import pathlib, sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
t = TPL.read_text(encoding='utf-8')
MARK = 'v2.14-SCOPE-PICKER'
if MARK in t:
    print('ALREADY PATCHED — marker present, nothing to do')
    sys.exit(0)

def rep(anchor, new, name):
    global t
    if anchor not in t:
        print('FAIL: anchor not found:', name)
        sys.exit(1)
    if t.count(anchor) != 1:
        print('FAIL: anchor not unique (%d):' % t.count(anchor), name)
        sys.exit(1)
    t = t.replace(anchor, new, 1)
    print('ok:', name)

# P1 — CSS after the dialog hint rule.
rep("dialog .hint { font-size: 15px; color: var(--muted); }",
"""dialog .hint { font-size: 15px; color: var(--muted); }
/* v2.14-SCOPE-PICKER: scope picker dialog (roster row -> separate window). */
#scopeDlg { width: min(680px, 96vw); }
.scope-summary { font-size: 14px; color: var(--muted); margin: 8px 0; }
.scope-groups { max-height: 52vh; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; }
.scope-group { margin: 6px 0 12px; }
.scope-group-head { display: flex; align-items: center; gap: 8px; font-weight: 700; margin-bottom: 4px; }
.scope-group-head .cnt { color: var(--muted); font-weight: 400; font-size: 13px; }
.scope-group-head .spacer { flex: 1; }
.scope-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 2px 12px; }
.scope-list label { display: flex; align-items: center; gap: 6px; font-size: 14px; margin: 2px 0; cursor: pointer; }
.scope-list input { width: auto; }
.scope-empty { color: var(--muted); font-size: 14px; padding: 12px 4px; }""",
    'P1 css')

# P2 — scope dialog element after #adminDlg.
rep("""  <div class="row dlg-foot" id="adminDlgFoot"></div>
</dialog>""",
"""  <div class="row dlg-foot" id="adminDlgFoot"></div>
</dialog>

<dialog id="scopeDlg">
  <h2 id="scopeDlgTitle">انتخاب محدوده</h2>
  <p class="hint" id="scopeDlgSub"></p>
  <input id="scopeDlgSearch" placeholder="جست‌وجوی واحد…" type="search" autocomplete="off">
  <p class="scope-summary" id="scopeDlgSummary"></p>
  <div class="scope-groups" id="scopeDlgGroups"></div>
  <div class="row dlg-foot">
    <button class="btn" id="scopeDlgSave" type="button">ذخیره</button>
    <button class="btn ghost" id="scopeDlgCancel" type="button">لغو</button>
  </div>
</dialog>""",
    'P2 dialog element')

# P3 — roster row: flat <details> -> summary + button + hidden checkboxes.
rep("""        <details class="meta"><summary>محدوده (واحدها)</summary>${allUnits().map(u => '<label><input type="checkbox" class="roster-scope" value="' + esc(u) + '"' + (((r.scopes || []).indexOf(u) >= 0) ? ' checked' : '') + '> ' + esc(u) + '</label>').join(' ')}</details>""",
"""        <div class="meta"><span class="scope-row-summary">${scopeSummaryText(r)}</span> <button class="btn ghost" data-scope-pick="${r.id}" type="button">انتخاب محدوده</button><span style="display:none">${allUnits().map(u => '<input type="checkbox" class="roster-scope" value="' + esc(u) + '"' + (((r.scopes || []).indexOf(u) >= 0) ? ' checked' : '') + '>').join('')}</span></div>""",
    'P3 row render')

# P4 — wire the button in refreshAdminSettingsV1.
rep("""    list.querySelectorAll('[data-roster-save]').forEach(b => b.onclick = () => saveRosterEntry(b.dataset.rosterSave));""",
"""    list.querySelectorAll('[data-roster-save]').forEach(b => b.onclick = () => saveRosterEntry(b.dataset.rosterSave));
    list.querySelectorAll('[data-scope-pick]').forEach(b => b.onclick = () => openScopePicker(b.dataset.scopePick)); /*v2.14-SCOPE-PICKER: open the separate scope window*/""",
    'P4 wiring')

# P5 — picker functions after saveRosterEntry.
rep("""  refreshAdminSettings(); /*v2.12-ROSTER-SYNC: re-render so the «فقط محلی» badge shows on this row right away instead of only after reopening settings*/
}""",
"""  refreshAdminSettings(); /*v2.12-ROSTER-SYNC: re-render so the «فقط محلی» badge shows on this row right away instead of only after reopening settings*/
}

/* ---- scope picker (v2.14-SCOPE-PICKER) ---- */
// Opens a separate window to pick an operator's covered units, grouped by
// region (the 7 dashboard regions) with live search. The picker only stages
// the choice in the row's hidden checkboxes; the row's «ذخیره» button still
// does the real save through saveRosterEntry, so the data flow is unchanged.
// The 7 regions are منطقه ۱..۶ + شهرداری مرکز; units with no region in the
// data model (no b field) land in «سایر واحدها».
const SCOPE_REGIONS = ['منطقه ۱', 'منطقه ۲', 'منطقه ۳', 'منطقه ۴', 'منطقه ۵', 'منطقه ۶', 'شهرداری مرکز'];
// منطقه‌ی واحد برای پنجره محدوده.
// Region of a unit for the scope picker.
function scopeRegionOf(unitName) { const r = regionOfUnit(unitName); return SCOPE_REGIONS.indexOf(r) >= 0 ? r : 'سایر واحدها'; }
// گروه‌های واحد بر اساس منطقه.
// Unit groups by region.
function scopeGroups() {
  const groups = SCOPE_REGIONS.concat(['سایر واحدها']).map(r => ({ region: r, units: [] }));
  units.forEach(u => { const g = groups.find(x => x.region === scopeRegionOf(u.n)); if (g) g.units.push({ n: u.n, g: u.g }); });
  return groups.filter(g => g.units.length);
}
// متن خلاصه محدوده ردیف راهبر.
// Summary text of an operator's scope.
function scopeSummaryText(r) {
  const n = (r.scopes || []).length;
  if (!n) return 'محدوده: همه واحدها';
  return 'محدوده: ' + faNum(n) + ' واحد انتخاب شده';
}
let scopePickState = null; /* { id, sel:Set } — staged choice, not saved yet */
function openScopePicker(id) {
  const entry = admin.roster.find(r => r.id === id);
  const row = document.querySelector('[data-roster-row="' + id + '"]');
  if (!entry || !row) return;
  const sel = new Set(Array.from(row.querySelectorAll('.roster-scope:checked')).map(c => c.value));
  scopePickState = { id, sel };
  document.getElementById('scopeDlgTitle').textContent = 'انتخاب محدوده «' + entry.name + '»';
  document.getElementById('scopeDlgSub').textContent = 'واحدهایی که این راهبر پوشش می‌دهد؛ خالی یعنی همه واحدها.';
  const q = document.getElementById('scopeDlgSearch');
  q.value = '';
  q.oninput = () => renderScopeGroups();
  document.getElementById('scopeDlgSave').onclick = () => closeScopePicker(true);
  document.getElementById('scopeDlgCancel').onclick = () => closeScopePicker(false);
  renderScopeGroups();
  const d = document.getElementById('scopeDlg');
  d.oncancel = () => { scopePickState = null; }; /* Esc closes without saving */
  if (!d.open) d.showModal();
  q.focus();
}
function renderScopeGroups() {
  const box = document.getElementById('scopeDlgGroups');
  if (!box || !scopePickState) return;
  const q = (document.getElementById('scopeDlgSearch').value || '').trim();
  const groups = scopeGroups().map(g => {
    const list = g.units.filter(u => !q || u.n.indexOf(q) >= 0 || g.region.indexOf(q) >= 0);
    return { region: g.region, units: list, total: g.units.length };
  }).filter(g => g.units.length);
  if (!groups.length) { box.innerHTML = '<p class="scope-empty">واحدی با این جست‌وجو پیدا نشد.</p>'; updateScopeCounts(); return; }
  box.innerHTML = groups.map(g => {
    const picked = g.units.filter(u => scopePickState.sel.has(u.n)).length;
    return '<div class="scope-group"><div class="scope-group-head"><span>' + esc(g.region) + '</span><span class="cnt" data-scope-cnt="' + esc(g.region) + '">' + faNum(picked) + ' از ' + faNum(g.total) + '</span><span class="spacer"></span><button class="btn ghost btn-sm" type="button" data-scope-all="' + esc(g.region) + '">انتخاب همه</button><button class="btn ghost btn-sm" type="button" data-scope-clear="' + esc(g.region) + '">پاک‌کردن</button></div><div class="scope-list">' +
      g.units.map(u => '<label><input type="checkbox" data-scope-unit="' + esc(u.n) + '"' + (scopePickState.sel.has(u.n) ? ' checked' : '') + '> ' + esc(u.n) + (g.region === 'سایر واحدها' ? ' <span class="meta">(' + esc(u.g) + ')</span>' : '') + '</label>').join('') + '</div></div>';
  }).join('');
  box.querySelectorAll('[data-scope-unit]').forEach(c => c.onchange = () => { if (c.checked) scopePickState.sel.add(c.dataset.scopeUnit); else scopePickState.sel.delete(c.dataset.scopeUnit); updateScopeCounts(); });
  box.querySelectorAll('[data-scope-all]').forEach(b => b.onclick = () => { const g = scopeGroups().find(x => x.region === b.dataset.scopeAll); if (!g) return; g.units.forEach(u => scopePickState.sel.add(u.n)); renderScopeGroups(); });
  box.querySelectorAll('[data-scope-clear]').forEach(b => b.onclick = () => { const g = scopeGroups().find(x => x.region === b.dataset.scopeClear); if (!g) return; g.units.forEach(u => scopePickState.sel.delete(u.n)); renderScopeGroups(); });
  updateScopeCounts();
}
function updateScopeCounts() {
  const sum = document.getElementById('scopeDlgSummary');
  if (sum && scopePickState) sum.textContent = faNum(scopePickState.sel.size) + ' از ' + faNum(allUnits().length) + ' واحد انتخاب شده' + (scopePickState.sel.size ? '' : ' (خالی = همه واحدها)');
  if (!scopePickState) return;
  document.querySelectorAll('#scopeDlgGroups [data-scope-cnt]').forEach(el => {
    const g = scopeGroups().find(x => x.region === el.dataset.scopeCnt);
    if (!g) return;
    const picked = g.units.filter(u => scopePickState.sel.has(u.n)).length;
    el.textContent = faNum(picked) + ' از ' + faNum(g.units.length);
  });
}
function closeScopePicker(save) {
  const d = document.getElementById('scopeDlg');
  if (save && scopePickState) {
    const row = document.querySelector('[data-roster-row="' + scopePickState.id + '"]');
    if (row) {
      row.querySelectorAll('.roster-scope').forEach(c => { c.checked = scopePickState.sel.has(c.value); });
      const sum = row.querySelector('.scope-row-summary');
      if (sum) sum.textContent = scopeSummaryText({ scopes: Array.from(scopePickState.sel) });
    }
  }
  scopePickState = null;
  if (d.open) d.close();
}""",
    'P5 picker functions')

TPL.write_text(t, encoding='utf-8')
print('PATCHED OK')
