#!/usr/bin/env python3
"""v2.30-EMPTYPE: employment types — final two-tick model (template side).

Flat reference list, two ticks per type: canAblagh (receives ابلاغ) +
canDeliver (may receive assets). Seed: ابلاغ for all except شرکتی;
delivery only for the first four (رسمی، پیمانی، قرارداد کار معین،
قرارداد مستقیم). Replaces the v2.28 corporate-ابلاغ setting (toggle +
text) and the corporate-custodian warning — the per-type ticks are the
policy now. Anchor-based, idempotent, fail-loud.
Run: python3 patch_v230_emptype.py (re-runs are no-ops)
"""
import sys
from pathlib import Path

TPL = Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
MARK = 'v2.30-EMPTYPE'


def rep(s, old, new, what):
    # Idempotent: the full replacement already present means "done".
    # (Checked FIRST: some replacements contain their own anchor as a
    # prefix, so counting the anchor alone would re-apply them.
    # For deletions new == '': done means the anchor is gone.)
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


SEED = """/* v2.30-EMPTYPE: employment types — flat reference list, two ticks per type:
   canAblagh (receives ابلاغ) and canDeliver (may receive assets).
   Seed: every type gets ابلاغ except شرکتی; only the first four get delivery.
   «شرکتی» means the employer is a contractor company; the rest are direct. */
const EMPLOYMENT_TYPES_SEED = [
  { id: 'et-rasmi', name: 'رسمی (آزمایشی/قطعی)', canAblagh: true, canDeliver: true },
  { id: 'et-peymani', name: 'پیمانی', canAblagh: true, canDeliver: true },
  { id: 'et-moayyan', name: 'قرارداد کار معین', canAblagh: true, canDeliver: true },
  { id: 'et-mostaghim', name: 'قرارداد مستقیم', canAblagh: true, canDeliver: true },
  { id: 'et-movaqqat', name: 'قرارداد موقت', canAblagh: true, canDeliver: false },
  { id: 'et-sherkati', name: 'شرکتی', canAblagh: false, canDeliver: false },
  { id: 'et-roozmozd', name: 'روزمزد/ساعتی', canAblagh: true, canDeliver: false },
  { id: 'et-kharid', name: 'خرید خدمت', canAblagh: true, canDeliver: false },
  { id: 'et-projehei', name: 'پروژه‌ای', canAblagh: true, canDeliver: false },
  { id: 'et-mamoor', name: 'مأمور', canAblagh: true, canDeliver: false },
  { id: 'et-karvarz', name: 'کارورز/کارآموز', canAblagh: true, canDeliver: false }
];
const KEY_EMT = 'kb-employment-types-v3'; /* v2.30-EMPTYPE */"""

HELPERS = """/* v2.30-EMPTYPE: employment-type helpers. Records store the type ID
   (et-rasmi …); legacy names ('رسمی'/'شرکتی') migrate to ids. */
function normalizeEmploymentType(t) {
  t = t || {};
  const id = String(t.id || '').trim();
  const seed = EMPLOYMENT_TYPES_SEED.find(x => x.id === id);
  if (seed) return { id: seed.id, name: (String(t.name || '').trim() || seed.name), canAblagh: (t.canAblagh === undefined ? seed.canAblagh : !!t.canAblagh), canDeliver: (t.canDeliver === undefined ? seed.canDeliver : !!t.canDeliver) };
  return { id: id || ('et-' + Date.now().toString(36)), name: (String(t.name || '').trim() || id || 'نامشخص'), canAblagh: (t.canAblagh === undefined ? true : !!t.canAblagh), canDeliver: !!t.canDeliver };
}
function empTypeById(id) { return (typeof employmentTypes !== 'undefined' ? employmentTypes : []).find(t => t.id === id) || EMPLOYMENT_TYPES_SEED.find(t => t.id === id) || null; }
function employmentTypeByName(name) { const n = String(name || '').trim(); if (!n) return null; return (typeof employmentTypes !== 'undefined' ? employmentTypes : []).find(t => t.name === n) || (n === 'شرکتی' ? empTypeById('et-sherkati') : n === 'رسمی' ? empTypeById('et-rasmi') : null); }
function empTypeIdOf(u) { const v = (u && u.employmentType) || ''; if (!v) return 'et-rasmi'; if (v === 'رسمی') return 'et-rasmi'; if (v === 'شرکتی') return 'et-sherkati'; return empTypeById(v) ? v : 'et-rasmi'; }
function employmentTypeEffective(u) { return empTypeIdOf(u); } /* v2.30-EMPTYPE: now returns the type ID, not the name */
function empTypeCanAblagh(u) { const t = empTypeById(empTypeIdOf(u)); return t ? !!t.canAblagh : true; }
function empTypeCanDeliver(u) { const t = empTypeById(empTypeIdOf(u)); return t ? !!t.canDeliver : false; }
function empTypeName(id) { const t = empTypeById(id); return t ? t.name : (id || '—'); }
function empLabel(u) { const id = empTypeIdOf(u); return empTypeName(id) + ((u && u.employmentTypeSet) ? '' : ' (پیش‌فرض)'); }
function fillEmpTypeSelect(sel, val) { if (!sel) return; const cur = val || 'et-rasmi'; sel.innerHTML = (typeof employmentTypes !== 'undefined' ? employmentTypes : EMPLOYMENT_TYPES_SEED).map(t => '<option value="' + esc(t.id) + '"' + (t.id === cur ? ' selected' : '') + '>' + esc(t.name) + '</option>').join(''); }
function empTypeHintHtml(id) { const t = empTypeById(id); if (!t) return ''; return 'این نوع استخدام: ' + (t.canAblagh ? 'ابلاغ دریافت می‌کند' : 'ابلاغ دریافت نمی‌کند') + ' • ' + (t.canDeliver ? 'تحویل دارایی دارد' : 'تحویل دارایی ندارد — فقط بهره‌بردار می‌شود'); }
function updateEmpTypeHint() { const h = document.getElementById('uEmpHint'); const s = document.getElementById('uEmploymentType'); if (h && s) h.textContent = empTypeHintHtml(s.value); }"""

MGR = """// رندر مدیر انواع استخدام. /* v2.30-EMPTYPE */
function renderEmploymentTypesMgr() {
  const el = document.getElementById('employmentTypesMgr');
  if (!el) return;
  el.innerHTML = employmentTypes.map(t => {
    const inUse = users.filter(u => empTypeIdOf(u) === t.id);
    return '<div class="mgr-row"><div class="mgr-main"><b>' + esc(t.name) + '</b> <span class="meta">• ابلاغ: ' + (t.canAblagh ? 'دارد' : 'ندارد') + ' • تحویل: ' + (t.canDeliver ? 'دارد' : 'ندارد') + '</span>' + (inUse.length ? ' <span class="meta">• ' + faNum(inUse.length) + ' کاربر</span>' : '') + '</div>'
      + '<div class="mgr-act"><button class="btn ghost btn-sm" data-etedit="' + esc(t.id) + '">ویرایش</button>'
      + '<button class="btn danger btn-sm" data-etdel="' + esc(t.id) + '">حذف</button></div></div>';
  }).join('');
  el.querySelectorAll('[data-etedit]').forEach(b => b.onclick = () => openEmploymentTypeEditor(b.dataset.etedit));
  el.querySelectorAll('[data-etdel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const t = empTypeById(b.dataset.etdel);
    if (!t) return;
    const inUse = users.filter(u => empTypeIdOf(u) === t.id);
    if (inUse.length) { mgrRefuse('نوع استخدام «' + t.name + '» را نمی‌شود حذف کرد؛ ' + faNum(inUse.length) + ' کاربر دارند: ' + inUse.map(u => userFullName(u)).join('، ')); return; }
    if (t.id === 'et-sherkati') { if (!confirm('نوع «شرکتی» حذف شود؟ هشدار ابلاغ برای نیروهای شرکتی از این به بعد بی‌اثر می‌شود.')) return; }
    else if (!confirm('نوع استخدام «' + t.name + '» حذف شود؟')) return;
    employmentTypes = employmentTypes.filter(x => x.id !== t.id);
    saveColl(KEY_EMT, employmentTypes);
    store.save(); renderEmploymentTypesMgr(); toast('حذف شد.');
  });
}
// بازکردن ویرایشگر نوع استخدام. /* v2.30-EMPTYPE */
function openEmploymentTypeEditor(id) {
  if (!supOnly()) return;
  const t = id ? empTypeById(id) : { id: 'et-' + Date.now().toString(36), name: '', canAblagh: true, canDeliver: false };
  openAdminDlg(id ? 'ویرایش نوع استخدام' : 'نوع استخدام تازه',
    '<label>نام نوع استخدام</label><input id="etName" value="' + esc(t.name || '') + '">'
    + '<label class="arow"><input type="checkbox" id="etAblagh"' + (t.canAblagh ? ' checked' : '') + '><span>دریافت ابلاغ</span></label>'
    + '<label class="arow"><input type="checkbox" id="etDeliver"' + (t.canDeliver ? ' checked' : '') + '><span>تحویل دارایی</span></label>',
    '<button class="btn" id="etSave">ذخیره</button><button class="btn ghost" id="etCancel">انصراف</button>');
  document.getElementById('etCancel').onclick = closeAdminDlg;
  document.getElementById('etSave').onclick = () => {
    const n = document.getElementById('etName').value.trim();
    if (!n) { toast('نام نوع استخدام را بنویس.'); return; }
    const ca = document.getElementById('etAblagh').checked;
    const cd = document.getElementById('etDeliver').checked;
    const existing = empTypeById(t.id);
    if (existing) { existing.name = n; existing.canAblagh = ca; existing.canDeliver = cd; }
    else {
      if (employmentTypes.some(x => x.name === n)) { toast('این نام تکراری است.'); return; }
      employmentTypes.push({ id: t.id, name: n, canAblagh: ca, canDeliver: cd });
    }
    saveColl(KEY_EMT, employmentTypes);
    store.save(); closeAdminDlg(); renderEmploymentTypesMgr(); toast('ذخیره شد.');
  };
}"""

WARNFN = """/* v2.30-EMPTYPE: warn when the ابلاغ changes the employment type vs the
   type already stored for this national id, or when the chosen type does
   not receive ابلاغ at all (canAblagh tick). Warning, not a block. */
function ablaghEmpWarnCheck() {
  const warn = document.getElementById('ablaghEmpWarn');
  if (!warn) return;
  ablaghEmpWarnShown = false;
  ablaghEmpWarnMsg = '';
  const nid = normNationalId(document.getElementById('abNid').value);
  const sel = document.getElementById('abEmploymentType');
  const newId = sel ? sel.value : '';
  const u = nid ? users.find(x => x.nationalId && normNationalId(x.nationalId) === nid) : null;
  const oldId = u ? empTypeIdOf(u) : '';
  if (u && oldId && newId && oldId !== newId) ablaghEmpWarnMsg = 'نوع استخدام قبلی ثبت‌شده برای این کد ملی: «' + empTypeName(oldId) + '» — در این ابلاغ به «' + empTypeName(newId) + '» تغییر می‌کند.';
  else if (newId && !empTypeCanAblagh({ employmentType: newId })) ablaghEmpWarnMsg = 'این نوع استخدام («' + empTypeName(newId) + '») ابلاغ دریافت نمی‌کند؛ ادامه بدهی؟';
  if (!ablaghEmpWarnMsg) { warn.style.display = 'none'; warn.textContent = ''; return; }
  ablaghEmpWarnShown = true;
  warn.style.display = '';
  warn.textContent = ablaghEmpWarnMsg;
}"""


def main():
    s = TPL.read_text(encoding='utf-8')

    # 1. Seed + key, after ROLE_SEED.
    s = rep(s,
            "  { id: 'role-guest', name: 'مهمان', level: 'op', caps: [] } /*v2.4: B7 — فقط مشاهده + گزارش وظیفه خودش */\n];",
            "  { id: 'role-guest', name: 'مهمان', level: 'op', caps: [] } /*v2.4: B7 — فقط مشاهده + گزارش وظیفه خودش */\n];\n" + SEED,
            'emptype-seed')

    # 2. Global list, after roles.
    s = rep(s,
            "let roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); /* V8-v2.4.4: boot roles */",
            "let roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); /* V8-v2.4.4: boot roles */\nlet employmentTypes = loadColl(KEY_EMT, EMPLOYMENT_TYPES_SEED).map(normalizeEmploymentType); /* v2.30-EMPTYPE: normalizeEmploymentType is a hoisted function declaration */",
            'emptype-global')

    # 3. V2_COLLS entry (record sync, v2.20 pattern).
    s = rep(s,
            "  departments:    { get: function () { return departments; },    set: function (v) { departments = (v || []).map(normalizeDepartment); } },",
            "  departments:    { get: function () { return departments; },    set: function (v) { departments = (v || []).map(normalizeDepartment); } },\n  employmentTypes:{ get: function () { return employmentTypes; }, set: function (v) { employmentTypes = (v || []).map(normalizeEmploymentType); } }, /* v2.30-EMPTYPE */",
            'emptype-v2colls')

    # 4. V2_REC_COLLS.
    s = rep(s,
            "'posts','roles','departments','ticketCategories'",
            "'posts','roles','departments','employmentTypes','ticketCategories' /* v2.30-EMPTYPE */",
            'emptype-v2reccolls')

    # 5. V2_SUP_ONLY_COLLS (client mirror of the server write gate).
    s = rep(s,
            "var V2_SUP_ONLY_COLLS = ['roles', 'departments', 'ticketCategories', 'accessTypes', 'userStatuses', 'cannedReplies'];",
            "var V2_SUP_ONLY_COLLS = ['roles', 'departments', 'employmentTypes', 'ticketCategories', 'accessTypes', 'userStatuses', 'cannedReplies']; /* v2.30-EMPTYPE */",
            'emptype-suponly')

    # 6. Whole-state apply (same SYNC-FIX-v1 rule as departments).
    s = rep(s,
            """    if (Array.isArray(st.departments)) {
      if (st.departments.length) departments = st.departments.map(normalizeDepartment); /* v2.20-DEPT */
      else if (st.cleared && st.cleared.departments && (!_seenClr.departments || st.cleared.departments > _seenClr.departments)) departments = [];
    }""",
            """    if (Array.isArray(st.departments)) {
      if (st.departments.length) departments = st.departments.map(normalizeDepartment); /* v2.20-DEPT */
      else if (st.cleared && st.cleared.departments && (!_seenClr.departments || st.cleared.departments > _seenClr.departments)) departments = [];
    }
    if (Array.isArray(st.employmentTypes)) { /* v2.30-EMPTYPE */
      if (st.employmentTypes.length) employmentTypes = st.employmentTypes.map(normalizeEmploymentType);
      else if (st.cleared && st.cleared.employmentTypes && (!_seenClr.employmentTypes || st.cleared.employmentTypes > _seenClr.employmentTypes)) employmentTypes = [];
    }""",
            'emptype-apply')

    # 7. normalizeUser migration + helpers (replaces the old name-based code).
    s = rep(s,
            "  u.employmentType = (u.employmentType === 'شرکتی' ? 'شرکتی' : 'رسمی');",
            "  u.employmentType = empTypeIdOf(u); /* v2.30-EMPTYPE: legacy names migrate to ids ('رسمی'→et-rasmi, 'شرکتی'→et-sherkati); unknown → et-rasmi */",
            'emptype-normalize')
    s = rep(s,
            """function employmentTypeEffective(u) { return (u && u.employmentType) || 'رسمی'; }
function empLabel(u) { const t = employmentTypeEffective(u); return t === 'شرکتی' ? 'شرکتی' : (u && u.employmentTypeSet ? 'رسمی' : 'رسمی (پیش‌فرض)'); }""",
            HELPERS,
            'emptype-helpers')

    # 8. User form: dynamic select + live hint.
    s = rep(s,
            """<select id="uEmploymentType"><option value="رسمی">رسمی</option><option value="شرکتی">شرکتی</option></select> <span class="meta" id="uEmpDefaultBadge" style="display:none">پیش‌فرض</span><span class="hint" id="uEmpDefaultNote" style="display:none">نوع استخدام به‌صورت پیش‌فرض رسمی ثبت شده؛ اطلاعات دقیق را ثبت کنید.</span>""",
            """<select id="uEmploymentType"></select> <span class="meta" id="uEmpDefaultBadge" style="display:none">پیش‌فرض</span><span class="hint" id="uEmpDefaultNote" style="display:none">نوع استخدام به‌صورت پیش‌فرض رسمی ثبت شده؛ اطلاعات دقیق را ثبت کنید.</span><span class="hint" id="uEmpHint"></span> <!-- v2.30-EMPTYPE: live hint — ابلاغ / تحویل for the chosen type -->""",
            'emptype-form-html')
    s = rep(s,
            "  const _uemp0 = document.getElementById('uEmploymentType'); if (_uemp0) { _uemp0.value = 'رسمی'; delete _uemp0.dataset.explicit; }",
            "  const _uemp0 = document.getElementById('uEmploymentType'); if (_uemp0) { fillEmpTypeSelect(_uemp0, 'et-rasmi'); delete _uemp0.dataset.explicit; } /* v2.30-EMPTYPE */",
            'emptype-reset-form')
    s = rep(s,
            "  const _uemn0 = document.getElementById('uEmpDefaultNote'); if (_uemn0) _uemn0.style.display = 'none';",
            "  const _uemn0 = document.getElementById('uEmpDefaultNote'); if (_uemn0) _uemn0.style.display = 'none';\n  updateEmpTypeHint(); /* v2.30-EMPTYPE */",
            'emptype-reset-hint')
    s = rep(s,
            "  if (_uemp) { _uemp.value = u.employmentType || 'رسمی'; if (u.employmentTypeSet) _uemp.dataset.explicit = '1'; else delete _uemp.dataset.explicit; }",
            "  if (_uemp) { fillEmpTypeSelect(_uemp, empTypeIdOf(u)); if (u.employmentTypeSet) _uemp.dataset.explicit = '1'; else delete _uemp.dataset.explicit; } /* v2.30-EMPTYPE */",
            'emptype-edit-form')
    s = rep(s,
            "  const _uemn = document.getElementById('uEmpDefaultNote'); if (_uemn) _uemn.style.display = (!u.employmentTypeSet) ? '' : 'none';",
            "  const _uemn = document.getElementById('uEmpDefaultNote'); if (_uemn) _uemn.style.display = (!u.employmentTypeSet) ? '' : 'none';\n  updateEmpTypeHint(); /* v2.30-EMPTYPE */",
            'emptype-edit-hint')
    s = rep(s,
            "  const empType = (document.getElementById('uEmploymentType') ? document.getElementById('uEmploymentType').value : 'رسمی');",
            "  const empType = (document.getElementById('uEmploymentType') ? document.getElementById('uEmploymentType').value : 'et-rasmi'); /* v2.30-EMPTYPE */",
            'emptype-save-default')
    s = rep(s,
            "document.getElementById('uEmploymentType').addEventListener('change', () => { const s = document.getElementById('uEmploymentType'); s.dataset.explicit = '1'; const b = document.getElementById('uEmpDefaultBadge'); if (b) b.style.display = 'none'; const n = document.getElementById('uEmpDefaultNote'); if (n) n.style.display = 'none'; });",
            "document.getElementById('uEmploymentType').addEventListener('change', () => { const s = document.getElementById('uEmploymentType'); s.dataset.explicit = '1'; const b = document.getElementById('uEmpDefaultBadge'); if (b) b.style.display = 'none'; const n = document.getElementById('uEmpDefaultNote'); if (n) n.style.display = 'none'; updateEmpTypeHint(); }); /* v2.30-EMPTYPE */",
            'emptype-change-hint')

    # 9. Import: match the type NAME to the reference list; hint text.
    s = rep(s,
            "ستون اختیاری «نوع استخدام» (رسمی/شرکتی) اگر نباشد رسمی در نظر گرفته می‌شود.",
            "ستون اختیاری «نوع استخدام» (نام نوع از فهرست تنظیمات؛ اگر نباشد رسمی در نظر گرفته می‌شود).",
            'emptype-import-hint')
    s = rep(s,
            "      if (hasEmp && g.empType) { ex.employmentType = g.empType === 'شرکتی' ? 'شرکتی' : 'رسمی'; ex.employmentTypeSet = true; }",
            "      if (hasEmp && g.empType) { const _et = employmentTypeByName(g.empType); ex.employmentType = _et ? _et.id : 'et-rasmi'; ex.employmentTypeSet = true; } /* v2.30-EMPTYPE: import matches the type NAME to the reference list */",
            'emptype-import-update')
    s = rep(s,
            "        employmentType: (hasEmp && g.empType === 'شرکتی') ? 'شرکتی' : 'رسمی',",
            "        employmentType: (hasEmp && g.empType) ? ((employmentTypeByName(g.empType) || {}).id || 'et-rasmi') : 'et-rasmi', /* v2.30-EMPTYPE */",
            'emptype-import-create')
    s = rep(s,
            "note: '', employmentType: 'رسمی', employmentTypeSet: false",
            "note: '', employmentType: 'et-rasmi', employmentTypeSet: false /* v2.30-EMPTYPE */",
            'emptype-roster-default')
    s = rep(s,
            "  return { id: 'U-AD-' + sam, nationalId: sam, firstName: p.firstName || '', lastName: p.lastName || '', unit: p.department || '', post: '', ou: p.ou || '', office: p.office || '', internalPhone: p.phone || '', orgTitle: p.title || '', status: 'در حال کار', employmentType: 'رسمی', employmentTypeSet: false, note: 'واردشده از AD', adDn: p.dn || '', adSam: sam, accesses: [] };",
            "  return { id: 'U-AD-' + sam, nationalId: sam, firstName: p.firstName || '', lastName: p.lastName || '', unit: p.department || '', post: '', ou: p.ou || '', office: p.office || '', internalPhone: p.phone || '', orgTitle: p.title || '', status: 'در حال کار', employmentType: 'et-rasmi', employmentTypeSet: false, note: 'واردشده از AD', adDn: p.dn || '', adSam: sam, accesses: [] }; /* v2.30-EMPTYPE */",
            'emptype-ad-default')

    # 10. Custodian picker: only types with the delivery tick (+grandfather).
    s = rep(s,
            """  const list = scopedUsers().slice().sort((a, b) => userFullName(a).localeCompare(userFullName(b), 'fa'));""",
            """  let list = scopedUsers().slice().sort((a, b) => userFullName(a).localeCompare(userFullName(b), 'fa'));
  if (opts.onlyDeliverers) { const _sel = selectedId ? list.find(u => u.id === selectedId) : null; list = list.filter(u => empTypeCanDeliver(u)); if (_sel && list.indexOf(_sel) < 0) list = [_sel].concat(list); } /* v2.30-EMPTYPE: custodian picker shows only types with the delivery tick; the current custodian always stays (grandfather) */""",
            'emptype-useroptions')
    s = rep(s,
            "    _dc.innerHTML = userOptionsHtml('', { quickAdd: true });",
            "    _dc.innerHTML = userOptionsHtml('', { quickAdd: true, onlyDeliverers: true }); /* v2.30-EMPTYPE */",
            'emptype-cust-init')
    s = rep(s,
            "  if (_dc0) { _dc0.innerHTML = userOptionsHtml('', { quickAdd: true }); _dc0.value = ''; attachPersonPicker(_dc0); /*VISUAL-FIX-v2.1*/ }",
            "  if (_dc0) { _dc0.innerHTML = userOptionsHtml('', { quickAdd: true, onlyDeliverers: true }); _dc0.value = ''; attachPersonPicker(_dc0); /*VISUAL-FIX-v2.1*/ } /* v2.30-EMPTYPE */",
            'emptype-cust-reset')
    s = rep(s,
            "  if (_dcE) { const _cid = r.custodianId || (users.find(x => norm(userFullName(x)) === norm(delivFullName(r)) && normNationalId(x.nationalId) === normNationalId(r.nationalId)) || {}).id || ''; _dcE.innerHTML = userOptionsHtml(_cid, { quickAdd: true }); _dcE.value = _cid; attachPersonPicker(_dcE); /*VISUAL-FIX-v2.1*/ }",
            "  if (_dcE) { const _cid = r.custodianId || (users.find(x => norm(userFullName(x)) === norm(delivFullName(r)) && normNationalId(x.nationalId) === normNationalId(r.nationalId)) || {}).id || ''; _dcE.innerHTML = userOptionsHtml(_cid, { quickAdd: true, onlyDeliverers: true }); _dcE.value = _cid; attachPersonPicker(_dcE); /*VISUAL-FIX-v2.1*/ } /* v2.30-EMPTYPE */",
            'emptype-cust-edit')

    # 11. Delivery save: hard gate by tick; beneficiary warning by tick.
    s = rep(s,
            """  if (employmentTypeEffective(custodian) === 'شرکتی' && !ds.allowCorpCustodian) { if (!confirm(ds.warnCorpCustodianText || 'تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟')) return; }
  if (benUser && employmentTypeEffective(benUser) === 'رسمی' && ds.warnOfficialBeneficiary) { if (!confirm(ds.warnOfficialBeneficiaryText || 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟')) return; }""",
            """  /* v2.30-EMPTYPE: hard gate — the custodian must have the delivery tick.
     Only for a new delivery or a changed custodian; existing deliveries
     are grandfathered. The corporate-custodian warning is gone: the
     per-type tick is the policy now. */
  const _oldCust = editingDelivId ? ((deliveries.find(x => x.id === editingDelivId) || {}).custodianId || '') : '';
  if ((!editingDelivId || _oldCust !== custodian.id) && !empTypeCanDeliver(custodian)) { err.textContent = '«' + userFullName(custodian) + '» با نوع استخدام «' + empTypeName(empTypeIdOf(custodian)) + '» امکان تحویل دارایی ندارد؛ فقط می‌تواند بهره‌بردار باشد.'; return; }
  if (benUser && empTypeCanDeliver(benUser) && ds.warnOfficialBeneficiary) { if (!confirm(ds.warnOfficialBeneficiaryText || 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟')) return; }""",
            'emptype-deliv-gate')
    s = rep(s,
            "// SEAM-AUTO-DELIVERY-POLICY: هشدارهای تحویل (شرکتی/بهره‌بردار رسمی/بازنشسته)",
            "// SEAM-AUTO-DELIVERY-POLICY: هشدارهای تحویل (بهره‌بردار دارای امکان تحویل/بازنشسته) + گیت سخت تیک تحویل (v2.30-EMPTYPE)",
            'emptype-seam-comment')

    # 12. Delivery settings: drop the superseded keys + UI rows.
    s = rep(s,
            "const DELIVERY_SETTINGS_DEFAULTS = { allowCorpCustodian: false, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnCorpCustodianText: 'تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟', warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟', warnCorpAblagh: true, warnCorpAblaghText: 'این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟' }; /* v2.28-ABLGH-CORP-WARN: corporate staff have no ابلاغ — warn, do not block */",
            "const DELIVERY_SETTINGS_DEFAULTS = { warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' }; /* v2.30-EMPTYPE: allowCorpCustodian/warnCorpCustodianText + warnCorpAblagh/warnCorpAblaghText removed — the per-type ticks are the policy now */",
            'emptype-ds-defaults')
    s = rep(s,
            """  box.innerHTML = '<label><input type="checkbox" id="dsAllowCorp"' + (s.allowCorpCustodian ? ' checked' : '') + '> نیروی شرکتی می‌تواند تحویل‌گیرنده باشد؟ (اگر «بله» شود، هشدار شرکتی نمی‌آید)</label>'
    + '<label>متن هشدار تحویل‌گیرنده شرکتی</label><input id="dsWarnCorp" value="' + esc(s.warnCorpCustodianText) + '">'
    + '<label><input type="checkbox" id="dsWarnOff"' + (s.warnOfficialBeneficiary ? ' checked' : '') + '> هشدار بهره‌بردار رسمی</label>'""",
            """  box.innerHTML = '<label><input type="checkbox" id="dsWarnOff"' + (s.warnOfficialBeneficiary ? ' checked' : '') + '> هشدار بهره‌بردار دارای امکان تحویل</label>' /* v2.30-EMPTYPE */""",
            'emptype-ds-ui-corp')
    s = rep(s,
            """    + '<label><input type="checkbox" id="dsWarnCorpAblagh"' + (s.warnCorpAblagh ? ' checked' : '') + '> هشدار ابلاغ برای نیروهای شرکتی</label>' /* v2.28-ABLGH-CORP-WARN */
    + '<label>متن هشدار ابلاغ شرکتی</label><input id="dsWarnCorpAblaghText" value="' + esc(s.warnCorpAblaghText) + '">'
""",
            "",
            'emptype-ds-ui-ablagh')
    s = rep(s,
            "    const body = { token: admin.token, allowCorpCustodian: document.getElementById('dsAllowCorp').checked, warnOfficialBeneficiary: document.getElementById('dsWarnOff').checked, beneficiaryRequired: document.getElementById('dsBenReq').checked, warnRetiredCustodian: document.getElementById('dsWarnRet').checked, warnCorpCustodianText: document.getElementById('dsWarnCorp').value.trim(), warnOfficialBeneficiaryText: document.getElementById('dsWarnOffText').value.trim(), warnRetiredCustodianText: document.getElementById('dsWarnRetText').value.trim(), warnCorpAblagh: document.getElementById('dsWarnCorpAblagh').checked, warnCorpAblaghText: document.getElementById('dsWarnCorpAblaghText').value.trim() };",
            "    const body = { token: admin.token, warnOfficialBeneficiary: document.getElementById('dsWarnOff').checked, beneficiaryRequired: document.getElementById('dsBenReq').checked, warnRetiredCustodian: document.getElementById('dsWarnRet').checked, warnOfficialBeneficiaryText: document.getElementById('dsWarnOffText').value.trim(), warnRetiredCustodianText: document.getElementById('dsWarnRetText').value.trim() }; /* v2.30-EMPTYPE */",
            'emptype-ds-body')

    # 13. Ablagh form: employment-type select + warning box.
    s = rep(s,
            """        <label>نقش سازمانی جدید <span class="req">*</span><select id="abPost"></select></label>""",
            """        <label>نقش سازمانی جدید <span class="req">*</span><select id="abPost"></select></label>
        <label>نوع استخدام <select id="abEmploymentType"></select></label> <!-- v2.30-EMPTYPE: the ابلاغ can change the employment type; the previous-type warning fires on save -->""",
            'emptype-ablagh-html')
    s = rep(s,
            """      <div id="ablaghNameWarn" class="warn-box" style="display:none"></div>""",
            """      <div id="ablaghNameWarn" class="warn-box" style="display:none"></div>
      <div id="ablaghEmpWarn" class="warn-box" style="display:none"></div> <!-- v2.30-EMPTYPE -->""",
            'emptype-ablagh-warnbox')
    s = rep(s,
            "let ablaghNameWarnShown = false, ablaghNameWarnConfirmed = false;",
            "let ablaghNameWarnShown = false, ablaghNameWarnConfirmed = false;\nlet ablaghEmpWarnShown = false, ablaghEmpWarnConfirmed = false, ablaghEmpWarnMsg = ''; /* v2.30-EMPTYPE */",
            'emptype-ablagh-flags')
    s = rep(s,
            """    document.getElementById('abOffice').value = u.office || '';
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml(u.accesses || []);""",
            """    document.getElementById('abOffice').value = u.office || '';
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml(u.accesses || []);
    fillEmpTypeSelect(document.getElementById('abEmploymentType'), empTypeIdOf(u));
    ablaghEmpWarnCheck(); /* v2.30-EMPTYPE */""",
            'emptype-ablagh-lookup')
    s = rep(s,
            """  } else {
    ablaghCurrentAccesses = {};
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }""",
            """  } else {
    ablaghCurrentAccesses = {};
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
    fillEmpTypeSelect(document.getElementById('abEmploymentType'), 'et-rasmi');
    ablaghEmpWarnCheck(); /* v2.30-EMPTYPE */
  }""",
            'emptype-ablagh-lookup-new')
    s = rep(s,
            """  ablaghNameWarnShown = true;
  warn.style.display = '';
  warn.textContent = 'کد ملی تازه است ولی نام «' + userFullName(same) + '» با کارمند موجود (واحد ' + (same.unit || '—') + ') می‌خواند؛ اگر شخص تازه‌ای است ادامه بده، وگرنه کد ملی را بررسی کن.';
}""",
            """  ablaghNameWarnShown = true;
  warn.style.display = '';
  warn.textContent = 'کد ملی تازه است ولی نام «' + userFullName(same) + '» با کارمند موجود (واحد ' + (same.unit || '—') + ') می‌خواند؛ اگر شخص تازه‌ای است ادامه بده، وگرنه کد ملی را بررسی کن.';
}
""" + WARNFN,
            'emptype-ablagh-warnfn')
    s = rep(s,
            "  fillPostSelect(document.getElementById('abPost'), '');",
            "  fillPostSelect(document.getElementById('abPost'), '');\n  fillEmpTypeSelect(document.getElementById('abEmploymentType'), 'et-rasmi'); /* v2.30-EMPTYPE */",
            'emptype-ablagh-reset-fill')
    s = rep(s,
            "  const _abw = document.getElementById('ablaghNameWarn'); if (_abw) { _abw.style.display = 'none'; _abw.textContent = ''; }",
            """  const _abw = document.getElementById('ablaghNameWarn'); if (_abw) { _abw.style.display = 'none'; _abw.textContent = ''; }
  const _abe = document.getElementById('ablaghEmpWarn'); if (_abe) { _abe.style.display = 'none'; _abe.textContent = ''; }
  ablaghEmpWarnShown = false; ablaghEmpWarnConfirmed = false;
  const _abet = document.getElementById('abEmploymentType'); if (_abet) _abet.onchange = ablaghEmpWarnCheck; /* v2.30-EMPTYPE */""",
            'emptype-ablagh-reset-warn')
    s = rep(s,
            """  /* v2.28-ABLGH-CORP-WARN: corporate staff have no ابلاغ — warn (confirm), do not block. Only when the person is known and شرکتی; a brand-new national ID has no employment type yet, so no warning. Mirrors the corporate-delivery warning exactly. */
  const _uAbl = users.find(x => normNationalId(x.nationalId) === nid);
  const _dsAbl = deliverySettings();
  if (_dsAbl.warnCorpAblagh && _uAbl && employmentTypeEffective(_uAbl) === 'شرکتی' && !confirm(_dsAbl.warnCorpAblaghText || 'این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟')) return;""",
            """  /* v2.30-EMPTYPE: employment-type warnings (warn, not block) — the type
     change vs the stored type, or a type whose canAblagh tick is off.
     The v2.28 corporate-ابلاغ setting is gone; the per-type tick is the policy. */
  const _abEmpType = (document.getElementById('abEmploymentType') || {}).value || 'et-rasmi';
  ablaghEmpWarnCheck();
  if (ablaghEmpWarnShown && !ablaghEmpWarnConfirmed) {
    if (!confirm(ablaghEmpWarnMsg || 'نوع استخدام تغییر می‌کند؛ ادامه بدهی؟')) return;
    ablaghEmpWarnConfirmed = true;
  }""",
            'emptype-ablagh-save-warn')
    s = rep(s,
            "  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses }) }, 10000);",
            "  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses, employmentType: _abEmpType }) }, 10000); /* v2.30-EMPTYPE */",
            'emptype-ablagh-save-post')

    # 14. Manager: container + functions + wiring.
    s = rep(s,
            """    <div id="userStatusesMgr"></div>
    <h4 style="margin:12px 0 2px">بررسی جابه‌جایی کاربر (پست / واحد)</h4>""",
            """    <div id="userStatusesMgr"></div>
    <h4 style="margin:12px 0 2px">انواع استخدام <button class="btn ghost btn-sm" id="empTypeAddBtn" type="button">＋ نوع تازه</button></h4>
    <p class="hint">هر نوع استخدام دو تیک دارد: «دریافت ابلاغ» و «تحویل دارایی». حذف نوعی که کاربری دارد، با نام آن کاربرها رد می‌شود.</p>
    <div id="employmentTypesMgr"></div> <!-- v2.30-EMPTYPE -->
    <h4 style="margin:12px 0 2px">بررسی جابه‌جایی کاربر (پست / واحد)</h4>""",
            'emptype-mgr-html')
    s = rep(s,
            """    saveColl(KEY_UST, USER_STATUSES);
    saveColl(KEY_USR2, USER_STATUS_WITH_RETURN);
    store.save(); closeAdminDlg(); renderUserStatusesMgr(); toast('ذخیره شد.');
  };
}
// رندر مدیر نوع‌های تجهیزات شبکه. /*v2.28-NETEQ-TYPES-MGR*/""",
            """    saveColl(KEY_UST, USER_STATUSES);
    saveColl(KEY_USR2, USER_STATUS_WITH_RETURN);
    store.save(); closeAdminDlg(); renderUserStatusesMgr(); toast('ذخیره شد.');
  };
}
""" + MGR + """
// رندر مدیر نوع‌های تجهیزات شبکه. /*v2.28-NETEQ-TYPES-MGR*/""",
            'emptype-mgr-fns')
    s = rep(s,
            "  renderUserStatusesMgr();",
            "  renderUserStatusesMgr();\n  renderEmploymentTypesMgr(); /* v2.30-EMPTYPE */",
            'emptype-mgr-render')
    s = rep(s,
            "  add('userStatusAddBtn', () => openUserStatusEditor(null));",
            "  add('userStatusAddBtn', () => openUserStatusEditor(null));\n  add('empTypeAddBtn', () => openEmploymentTypeEditor(null)); /* v2.30-EMPTYPE */",
            'emptype-mgr-wire')

    TPL.write_text(s, encoding='utf-8')
    print('patch_v230_emptype DONE')


if __name__ == '__main__':
    main()
