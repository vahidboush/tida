# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (role-based views): VIEW_ROLES matrix + central showView gate
+ level-based isSupervisor + sidebar filter. Run from ~/workspace/kb-app/v2/work.
Asserts counts; aborts on mismatch.
"""
PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:100]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# --- 1. VIEW_ROLES table + canView, right before showView ---
rep("function showView(v, pushHash) {",
    """/*VISUAL-FIX-v2.1: role-based views. Extracted from the existing gates (level op/sup + isSupervisor for trash/supervisorLog). The three op roles share identical caps in code, so the only role-specific rule is the user's explicit example: کارشناس نرم‌افزار (role-sw) does not see تجهیزات شبکه and کتاب راهبر. 'sup' (مدیر + سرپرست) sees everything. When logged out (level none) the login gate owns the screen, so canView allows and showView proceeds. */
const VIEW_ROLES = {
  trash: ['role-admin', 'role-sup'],
  supervisorLog: ['role-admin', 'role-sup'],
  netequip: ['role-admin', 'role-sup', 'role-op', 'role-net'],
  book: ['role-admin', 'role-sup', 'role-op', 'role-net']
};
function canView(v) {
  if (!v || admin.level === 'none') return true;
  if (admin.levelRank(admin.level) >= 2) return true;
  const allowed = VIEW_ROLES[v];
  if (!allowed) return true;
  return allowed.indexOf(admin.roleId || '') >= 0;
}
function showView(v, pushHash) {""", 1, 'VIEW_ROLES + canView')

# --- 2. central gate at the top of showView ---
rep("""function showView(v, pushHash) {
  view = v;""",
    """function showView(v, pushHash) {
  if (!canView(v)) { toast('این نقش به این بخش دسترسی ندارد.'); return; } /*VISUAL-FIX-v2.1: central role gate — every entry (menu, hash, dashboard cards, header search) passes through showView */
  view = v;""", 1, 'showView gate')

# --- 3. isSupervisor: name-based -> level-based (fixes مدیر excluded from trash/supervisorLog) ---
rep("function isSupervisor() { try { return getRole() === 'سرپرست'; } catch (e) { return false; } }",
    "function isSupervisor() { try { return admin.levelRank(admin.level) >= 2; } catch (e) { return false; } } /*VISUAL-FIX-v2.1: was name-based (getRole() === 'سرپرست'), which wrongly excluded مدیر (role-admin, level sup) from trash/supervisorLog */", 1, 'isSupervisor level-based')

# --- 4. sidebar filter: extend updateSupLogNav to all menu items + sections + settings button ---
rep("""function updateSupLogNav() {
  const li = document.getElementById('navSupLogLi');
  if (li) li.style.display = isSupervisor() ? '' : 'none';
  const tr = document.getElementById('navTrashLi');
  if (tr) tr.style.display = isSupervisor() ? '' : 'none';
  updateTrashBadge();
}""",
    """function updateSupLogNav() {
  /*VISUAL-FIX-v2.1: role-based sidebar — hide every menu item the current role may not open (VIEW_ROLES); hide a section header when all its items are hidden; the settings button is supervisor-only (its dialog is sup-gated on every save). */
  document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => {
    const li = b.closest('li');
    if (li) li.style.display = canView(b.dataset.view) ? '' : 'none';
  });
  const sb = document.getElementById('serverBtn');
  if (sb) sb.style.display = (admin.level !== 'none' && admin.levelRank(admin.level) < 2) ? 'none' : '';
  document.querySelectorAll('.sidebar-menu li.section').forEach(sec => {
    let el = sec.nextElementSibling, anyVisible = false;
    while (el && !el.classList.contains('section')) { if (el.style.display !== 'none') { anyVisible = true; break; } el = el.nextElementSibling; }
    sec.style.display = anyVisible ? '' : 'none';
  });
  updateTrashBadge();
}""", 1, 'updateSupLogNav sidebar filter')

# --- 5. menu click: drop the trash-only special case (central gate covers it) ---
rep("""  if (v === 'trash') { requireAdmin('سطل بازیافت', () => showView('trash'), 'sup'); return; } /*UNIFIED-v1: trash is supervisor-only */
""",
    "", 1, 'menu trash special-case removed')

# --- 6. 1s kick-out: generalize from supervisorLog-only to any disallowed current view ---
rep("setInterval(() => { updateSupLogNav(); if (view === 'supervisorLog' && !isSupervisor()) showView('home'); }, 1000);",
    "setInterval(() => { updateSupLogNav(); if (view && !canView(view)) showView(admin.levelRank(admin.level) >= 2 ? 'home' : 'mytasks'); }, 1000); /*VISUAL-FIX-v2.1: was supervisorLog-only kick-out; now any view the current role may not open bounces to the role landing */", 1, 'kick-out generalized')

open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK")
