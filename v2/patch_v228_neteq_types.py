#!/usr/bin/env python3
# PATCH-V228-NETEQ-TYPES: supervisor-editable network-equipment TYPE list.
# Mirrors the USER_STATUSES reference-manager pattern exactly (seed + let +
# KEY_* local cache + whole-state sync + settings manager with rename-follows-
# records and in-use delete refusal). Consumers (type cards, form select,
# filter) already read NETEQ_TYPES, so they follow the managed list as-is.
import sys
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
REPS = [
 # R1 const -> seed + let (line ~9172)
 ("const NETEQ_TYPES = ['سوییچ', 'رادیو', 'رک', 'سرور', 'هاب', 'روتر', 'مودم', 'اکسس‌پوینت', 'فایروال', 'یو‌پی‌اس', 'سایر تجهیزات شبکه'];",
  "const NETEQ_TYPE_SEED = ['سوییچ', 'رادیو', 'رک', 'سرور', 'هاب', 'روتر', 'مودم', 'اکسس‌پوینت', 'فایروال', 'یو‌پی‌اس', 'سایر تجهیزات شبکه']; /*v2.28-NETEQ-TYPES-MGR: the type list is supervisor-editable synced data now, not a hardcoded const */\nlet NETEQ_TYPES = NETEQ_TYPE_SEED.slice();", 1),
 # R2 KEY + loader after loadUserStatuses
 ("  USER_STATUS_WITH_RETURN = r.length ? r : USER_STATUS_RETURN_SEED.slice();\n}",
  "  USER_STATUS_WITH_RETURN = r.length ? r : USER_STATUS_RETURN_SEED.slice();\n}\nconst KEY_NET = 'kb-neteq-types-v1'; /*v2.28-NETEQ-TYPES-MGR*/\nfunction loadNetEqTypes() {\n  const a = loadColl(KEY_NET, NETEQ_TYPE_SEED).filter(x => typeof x === 'string' && x);\n  NETEQ_TYPES = a.length ? a : NETEQ_TYPE_SEED.slice();\n}", 1),
 # R3 local fingerprint hash
 ("changeLog, ACCESS_CATALOG, USER_STATUSES]));",
  "changeLog, ACCESS_CATALOG, USER_STATUSES, NETEQ_TYPES]));", 1),
 # R4 state fingerprint
 ("    us: v2Hash(JSON.stringify(typeof USER_STATUSES !== 'undefined' ? USER_STATUSES : [])),",
  "    us: v2Hash(JSON.stringify(typeof USER_STATUSES !== 'undefined' ? USER_STATUSES : [])),\n    net: v2Hash(JSON.stringify(typeof NETEQ_TYPES !== 'undefined' ? NETEQ_TYPES : [])),", 1),
 # R5 local cache persist
 ("      await kbCachePutAsync(KEY_UST, JSON.stringify(USER_STATUSES));",
  "      await kbCachePutAsync(KEY_UST, JSON.stringify(USER_STATUSES));\n      await kbCachePutAsync(KEY_NET, JSON.stringify(NETEQ_TYPES));", 1),
 # R6 _applyState
 ("    if (Array.isArray(st.userStatuses)) {\n      if (st.userStatuses.length) USER_STATUSES = st.userStatuses;\n      else if (st.cleared && st.cleared.userStatuses && (!_seenClr.userStatuses || st.cleared.userStatuses > _seenClr.userStatuses)) USER_STATUSES = [];\n    }",
  "    if (Array.isArray(st.userStatuses)) {\n      if (st.userStatuses.length) USER_STATUSES = st.userStatuses;\n      else if (st.cleared && st.cleared.userStatuses && (!_seenClr.userStatuses || st.cleared.userStatuses > _seenClr.userStatuses)) USER_STATUSES = [];\n    }\n    if (Array.isArray(st.netEqTypes)) {\n      if (st.netEqTypes.length) NETEQ_TYPES = st.netEqTypes;\n      else if (st.cleared && st.cleared.netEqTypes && (!_seenClr.netEqTypes || st.cleared.netEqTypes > _seenClr.netEqTypes)) NETEQ_TYPES = [];\n    }", 1),
 # R7 boot state apply
 ("  if (Array.isArray(st.userStatuses)) USER_STATUSES = st.userStatuses;",
  "  if (Array.isArray(st.userStatuses)) USER_STATUSES = st.userStatuses;\n  if (Array.isArray(st.netEqTypes)) NETEQ_TYPES = st.netEqTypes;", 1),
 # R8 whole-state POST bodies (4x)
 ("userStatuses: USER_STATUSES, cannedReplies",
  "userStatuses: USER_STATUSES, netEqTypes: NETEQ_TYPES, cannedReplies", 4),
 # R9 settings card after the config card
 ("همه تنظیمات مرجع در یک جا</span></span></button>",
  "همه تنظیمات مرجع در یک جا</span></span></button>\n  <button type=\"button\" class=\"set-card\" data-setsec=\"neteq\" onclick=\"showSettingsSection('neteq')\"><svg class=\"icn\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"2\" y=\"2\" width=\"20\" height=\"8\" rx=\"2\"/><rect x=\"2\" y=\"14\" width=\"20\" height=\"8\" rx=\"2\"/><line x1=\"6\" y1=\"6\" x2=\"6.01\" y2=\"6\"/><line x1=\"6\" y1=\"18\" x2=\"6.01\" y2=\"18\"/></svg><span class=\"set-tx\"><b>تجهیزات شبکه</b><span class=\"set-d\">نوع‌های تجهیزات شبکه (سوییچ، روتر و…)</span></span></button> <!--v2.28-NETEQ-TYPES-MGR-->", 1),
 # R10 settings section before the ai section (config section ends just above it)
 ("  </div>\n  <div class=\"set-sec admin-sec\" data-setsec=\"ai\">",
  "  </div>\n  <div class=\"set-sec admin-sec\" data-setsec=\"neteq\">\n    <button class=\"btn ghost btn-sm set-back\" type=\"button\" onclick=\"showSettingsSection('')\">← بازگشت به کارت‌ها</button>\n    <h4 style=\"margin:12px 0 2px\">تجهیزات شبکه <button class=\"btn ghost btn-sm\" id=\"netEqTypeAddBtn\" type=\"button\">＋ نوع تازه</button></h4>\n    <p class=\"hint\">نوع تازه اضافه کن یا نام نوع را عوض کن؛ تغییر نام روی همه تجهیزهایی که آن نوع را دارند اعمال می‌شود. حذف نوعی که تجهیز دارد، رد می‌شود.</p>\n    <div id=\"netEqTypesMgr\"></div>\n  </div>\n  <div class=\"set-sec admin-sec\" data-setsec=\"ai\">", 1),
 # R11 render in renderSettingsManagers
 ("  renderUserStatusesMgr();",
  "  renderUserStatusesMgr();\n  renderNetEqTypesMgr();", 1),
 # R12 render on section open
 ("  else if (key === 'delivery') renderDeliverySettings();",
  "  else if (key === 'delivery') renderDeliverySettings();\n  else if (key === 'neteq') renderNetEqTypesMgr();", 1),
 # R13 add-button wiring
 ("  add('userStatusAddBtn', () => openUserStatusEditor(null));",
  "  add('userStatusAddBtn', () => openUserStatusEditor(null));\n  add('netEqTypeAddBtn', () => openNetEqTypeEditor(null));", 1),
]
for i, (old, new, n) in enumerate(REPS, 1):
    c = t.count(old)
    assert c == n, f'R{i}: expected {n}, found {c}: {old[:70]}'
    t = t.replace(old, new)
# R14 manager functions before the canned-messages manager
anchor = "// رندر بخش مدیریت پیام‌های آماده."
assert t.count(anchor) == 1, 'R14 anchor not unique'
mgr = """// رندر مدیر نوع‌های تجهیزات شبکه. /*v2.28-NETEQ-TYPES-MGR*/
function renderNetEqTypesMgr() {
  const el = document.getElementById('netEqTypesMgr');
  if (!el) return;
  el.innerHTML = NETEQ_TYPES.map(tp => {
    const inUse = netEquip.filter(e => e.type === tp);
    return '<div class="mgr-row"><div class="mgr-main"><b>' + esc(tp) + '</b>' + (inUse.length ? ' <span class="meta">• ' + faNum(inUse.length) + ' تجهیز</span>' : '') + '</div>'
      + '<div class="mgr-act"><button class="btn ghost btn-sm" data-ntedit="' + esc(tp) + '">ویرایش</button>'
      + '<button class="btn danger btn-sm" data-ntdel="' + esc(tp) + '">حذف</button></div></div>';
  }).join('');
  el.querySelectorAll('[data-ntedit]').forEach(b => b.onclick = () => openNetEqTypeEditor(b.dataset.ntedit));
  el.querySelectorAll('[data-ntdel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const name = b.dataset.ntdel;
    const inUse = netEquip.filter(e => e.type === name);
    if (inUse.length) { mgrRefuse('نوع «' + name + '» را نمی‌شود حذف کرد؛ ' + faNum(inUse.length) + ' تجهیز دارند: ' + inUse.map(e => e.name || e.id).join('، ')); return; }
    if (!confirm('نوع «' + name + '» حذف شود؟')) return;
    NETEQ_TYPES = NETEQ_TYPES.filter(x => x !== name);
    saveColl(KEY_NET, NETEQ_TYPES);
    store.save(); renderNetEqTypesMgr(); if (typeof renderNetEquip === 'function') renderNetEquip(); toast('حذف شد.');
  });
}
// بازکردن ویرایشگر نوع تجهیز شبکه.
// Opens the network-equipment type editor.
function openNetEqTypeEditor(name) {
  if (!supOnly()) return;
  const s = name || '';
  openAdminDlg(name ? 'ویرایش نوع تجهیز شبکه' : 'نوع تجهیز تازه',
    '<label>نام نوع</label><input id="ntName" value="' + esc(s) + '">',
    '<button class="btn" id="ntSave">ذخیره</button><button class="btn ghost" id="ntCancel">انصراف</button>');
  document.getElementById('ntCancel').onclick = closeAdminDlg;
  document.getElementById('ntSave').onclick = () => {
    const n = document.getElementById('ntName').value.trim();
    if (!n) { toast('نام نوع را بنویس.'); return; }
    if (s) {
      if (n !== s && NETEQ_TYPES.indexOf(n) >= 0) { toast('این نوع تکراری است.'); return; }
      const i = NETEQ_TYPES.indexOf(s);
      if (i >= 0) NETEQ_TYPES[i] = n;
      const affected = netEquip.filter(e => e.type === s).length;
      netEquip.forEach(e => { if (e.type === s) e.type = n; });
      logRefChange('نوع تجهیز شبکه «' + n + '»', s + (affected ? ' • ' + affected + ' تجهیز' : ''), n + (affected ? ' • ' + affected + ' تجهیز' : ''));
    } else {
      if (NETEQ_TYPES.indexOf(n) >= 0) { toast('این نوع تکراری است.'); return; }
      NETEQ_TYPES.push(n);
      logRefChange('نوع تجهیز شبکه «' + n + '»', null, n);
    }
    saveColl(KEY_NET, NETEQ_TYPES);
    store.save(); closeAdminDlg(); renderNetEqTypesMgr(); if (typeof renderNetEquip === 'function') renderNetEquip(); toast('ذخیره شد.');
  };
}
"""
t = t.replace(anchor, mgr + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-NETEQ-TYPES OK (13 reps + manager)')


# --- v2.28-NETEQ-TYPES-MGR-FIX (follow-up, 16 Nov 2026) ---
# renderNetEquip() rebuilds #netEqUnitSel and #netEqTagSel on every render
# but #netEqTypeSel was built only once in initNetEquip() — a type added in
# settings never appeared in the filter until a full reload (V228-99).
# Fix applied directly to work/template-v2.html: rebuild #netEqTypeSel in
# renderNetEquip() (same pattern as the tag select, preserving the current
# filter via ' selected'). No separate patch script run; this note is the
# record.
