# -*- coding: utf-8 -*-
"""v2.28 AD lookup + required fields (core) + create-in-AD-on-add.
Anchor-based, idempotent, fail-loud. Run once from ~/workspace/kb-app/v2:
  python3 patch_v228_adlookup.py
Covers (per the 16 Nov user decisions):
  - v2.28-AD-LOOKUP: «واکشی از AD» button next to کد ملی (new + edit),
    POST /api/ad/user/lookup with an exact sAMAccountName match; fills what
    AD returns, fields stay editable; miss -> toast + full manual entry.
  - v2.28-REQUIRED-FIELDS: CORE-required for NEW users only — نام، نام
    خانوادگی، کد ملی، واحد، وضعیت، نوع استخدام، نقش سازمانی. Edits keep
    the old behaviour. (Final decision per the user's «نظر تو بهتر بود».)
  - v2.28-AD-CREATE-ON-ADD: sup-only «در AD هم بساز» checkbox on the
    new-user form, default OFF; after a successful personnel save it asks
    for the ablagh number, looks AD up first (already there -> «در AD از
    قبل هست»), then calls POST /api/ad/user/create. The personnel record
    is never rolled back; every outcome is reported.
  - fillOuOfficeSelects keeps a current value that is not in the units
    list (AD OU / imported unit) instead of silently dropping it to empty
    on the next edit — same pattern as unitOptionsHtml.
"""
import re
import sys

TPL = 'work/template-v2.html'

src = open(TPL, encoding='utf-8').read()
orig = src
n = [0]


def rep(old, new, name):
    global src
    c = src.count(old)
    if c == 0:
        print('FAIL: anchor not found: %s' % name)
        sys.exit(1)
    if c > 1:
        print('FAIL: anchor not unique (%d): %s' % (c, name))
        sys.exit(1)
    src = src.replace(old, new, 1)
    n[0] += 1
    print('OK %s' % name)


# ---- 1. HTML: «واکشی از AD» button next to کد ملی (inside the label,
# below the 100%-wide input; the 3-col form-grid is not disturbed). ----
rep(
    '<label>کد ملی (۱۰ رقم) <span class="req">*</span><input id="uNid" required dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۰۰۱۲۳۴۵۶۷۸"></label> <!--PATCH2-REQUIRED-v1-->',
    '<label>کد ملی (۱۰ رقم) <span class="req">*</span><input id="uNid" required dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۰۰۱۲۳۴۵۶۷۸"> <button class="btn ghost btn-sm" id="uAdLookupBtn" type="button" disabled style="margin-top:4px" title="واکشی اطلاعات از AD با کد ملی">واکشی از AD</button></label> <!--PATCH2-REQUIRED-v1--><!--v2.28-AD-LOOKUP: fetch AD data by national ID-->',
    'lookup-button')

# ---- 2. HTML: asterisks on the core-required selects. ----
rep(
    '<label>واحد<select id="uUnit"></select></label>',
    '<label>واحد <span class="req">*</span><select id="uUnit"></select></label><!--v2.28-REQUIRED-FIELDS-->',
    'asterisk-unit')
rep(
    '<label>وضعیت<select id="uStatus"></select></label>',
    '<label>وضعیت <span class="req">*</span><select id="uStatus"></select></label><!--v2.28-REQUIRED-FIELDS-->',
    'asterisk-status')
rep(
    '<label>نوع استخدام<select id="uEmploymentType"><option value="رسمی">رسمی</option><option value="شرکتی">شرکتی</option></select> <span class="meta" id="uEmpDefaultBadge" style="display:none">پیش‌فرض</span><span class="hint" id="uEmpDefaultNote" style="display:none">نوع استخدام به‌صورت پیش‌فرض رسمی ثبت شده؛ اطلاعات دقیق را ثبت کنید.</span></label>',
    '<label>نوع استخدام <span class="req">*</span><select id="uEmploymentType"><option value="رسمی">رسمی</option><option value="شرکتی">شرکتی</option></select> <span class="meta" id="uEmpDefaultBadge" style="display:none">پیش‌فرض</span><span class="hint" id="uEmpDefaultNote" style="display:none">نوع استخدام به‌صورت پیش‌فرض رسمی ثبت شده؛ اطلاعات دقیق را ثبت کنید.</span></label><!--v2.28-REQUIRED-FIELDS-->',
    'asterisk-emptype')
rep(
    '<label>نقش سازمانی<select id="uPost"></select></label>',
    '<label>نقش سازمانی <span class="req">*</span><select id="uPost"></select></label><!--v2.28-REQUIRED-FIELDS-->',
    'asterisk-post')

# ---- 3. HTML: «در AD هم بساز» checkbox (new-user form only). ----
rep(
    '''      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="uNote" rows="4" placeholder="توضیح اضافه (اختیاری)"></textarea> <!--STAGE2-P1: rows 2 -> 4--></label>''',
    '''      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="uNote" rows="4" placeholder="توضیح اضافه (اختیاری)"></textarea> <!--STAGE2-P1: rows 2 -> 4--></label>
      <label id="uAdCreateWrap" style="display:none;font-size:14px;margin:10px 0 3px"><input type="checkbox" id="uAdCreateChk"> در AD هم بساز <span class="meta">— فقط سرپرست؛ بعد از ثبت، شماره ابلاغ پرسیده می‌شود</span></label><!--v2.28-AD-CREATE-ON-ADD: opt-in AD creation on new-user save-->''',
    'ad-create-checkbox')

# ---- 4. JS: fillOuOfficeSelects keeps out-of-list current values. ----
rep(
    '''function fillOuOfficeSelects(ou, office) {
  const units = allUnits();
  const ouSel = document.getElementById('uOu');
  const offSel = document.getElementById('uOffice');
  if (ouSel) ouSel.innerHTML = '<option value="">— انتخاب —</option>' + units.map(u => '<option value="' + esc(u) + '"' + (u === ou ? ' selected' : '') + '>' + esc(u) + '</option>').join('');
  if (offSel) offSel.innerHTML = '<option value="">— انتخاب —</option>' + units.map(u => '<option value="' + esc(u) + '"' + (u === office ? ' selected' : '') + '>' + esc(u) + '</option>').join('');
}''',
    '''function fillOuOfficeSelects(ou, office) {
  const units = allUnits();
  const ouSel = document.getElementById('uOu');
  const offSel = document.getElementById('uOffice');
  /* v2.28-AD-LOOKUP: keep a current value that is not in the units list
     (e.g. an OU from AD or an imported unit) instead of silently dropping
     it to empty on the next edit — same pattern as unitOptionsHtml. */
  const extra = v => (v && units.indexOf(v) < 0) ? '<option value="' + esc(v) + '" selected>' + esc(v) + ' (خارج از فهرست)</option>' : '';
  if (ouSel) ouSel.innerHTML = '<option value="">— انتخاب —</option>' + units.map(u => '<option value="' + esc(u) + '"' + (u === ou ? ' selected' : '') + '>' + esc(u) + '</option>').join('') + extra(ou);
  if (offSel) offSel.innerHTML = '<option value="">— انتخاب —</option>' + units.map(u => '<option value="' + esc(u) + '"' + (u === office ? ' selected' : '') + '>' + esc(u) + '</option>').join('') + extra(office);
}''',
    'fillOuOfficeSelects-missing-value')

# ---- 5. JS: AD lookup + AD create-on-add functions (before saveUser). ----
rep(
    '''// ذخیره‌ی کاربر.
// Saves the user.''',
    '''// ---- v2.28-AD-LOOKUP: fetch a person from AD by national ID ----
function updateAdLookupBtn() {
  const btn = document.getElementById('uAdLookupBtn');
  if (!btn) return;
  const nid = (document.getElementById('uNid') || { value: '' }).value.trim();
  btn.disabled = !(pencilIsSup() && isValidNationalId(nid));
}
function setSelectValueOrAdd(sel, value) {
  if (!sel || !value) return;
  const exists = Array.prototype.some.call(sel.options, o => o.value === value);
  if (!exists) { const opt = document.createElement('option'); opt.value = value; opt.textContent = value + ' (خارج از فهرست)'; sel.appendChild(opt); }
  sel.value = value;
}
function fillUserFromAD(u) {
  if (!u) return;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
  const first = (u.givenName || '').trim();
  const last = (u.sn || '').trim();
  if (first) setVal('uFirstName', first);
  if (last) setVal('uLastName', last);
  if (!first || !last) {
    const disp = (u.displayName || u.cn || '').trim();
    if (disp) { const parts = disp.split(/\\s+/); if (!first && parts.length) setVal('uFirstName', parts[0]); if (!last && parts.length > 1) setVal('uLastName', parts.slice(1).join(' ')); }
  }
  if (u.department) setSelectValueOrAdd(document.getElementById('uUnit'), u.department);
  setSelectValueOrAdd(document.getElementById('uOu'), u.ou);
  setSelectValueOrAdd(document.getElementById('uOffice'), u.office);
  setVal('uInternalPhone', u.telephoneNumber);
  setVal('uAdDn', u.dn);
  setVal('uAdSam', u.sam);
  updateAdLookupBtn();
}
async function fetchUserFromAD() {
  const nidEl = document.getElementById('uNid');
  const nid = (nidEl ? nidEl.value : '').trim();
  if (!isValidNationalId(nid)) { toast('کد ملی باید ۱۰ رقم باشد.'); return; }
  const btn = document.getElementById('uAdLookupBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'در حال واکشی…'; }
  try {
    const res = await store._fetch('/api/ad/user/lookup', { method: 'POST', body: JSON.stringify({ token: admin.token, nationalId: nid }) }, 15000);
    const d = await res.json().catch(() => ({}));
    if (d && d.error) { toast('واکشی از AD ناموفق بود: ' + d.error); return; }
    if (!d || d.ok === false) { toast('واکشی از AD ناموفق بود: ' + ((d && (d.messageFa || d.error)) || 'خطای نامشخص')); return; }
    if (!d.found) { toast('در AD پیدا نشد — دستی وارد کن'); return; }
    fillUserFromAD(d.user || {});
    toast('اطلاعات از AD پر شد.');
  } catch (e) {
    toast('واکشی از AD ناموفق بود: سرور در دسترس نیست.');
  } finally {
    if (btn) { btn.textContent = 'واکشی از AD'; updateAdLookupBtn(); }
  }
}
// ---- v2.28-AD-CREATE-ON-ADD: create in AD too (supervisor opt-in) ----
// Runs after a successful personnel save. The personnel record is NEVER
// rolled back by this step; every outcome is reported with a clear message.
async function createADForNewUser(rec) {
  const ablagh = window.prompt('شماره ابلاغ برای این عملیات (الزامی)', '');
  if (!ablagh || !String(ablagh).trim()) {
    toast('رکورد در سامانه ساخته شد؛ ساخت در AD انجام نشد چون شماره ابلاغ داده نشد');
    return;
  }
  const nid = (rec.nationalId || '').trim();
  const cn = ((rec.firstName || '') + ' ' + (rec.lastName || '')).trim();
  try {
    const lkRes = await store._fetch('/api/ad/user/lookup', { method: 'POST', body: JSON.stringify({ token: admin.token, nationalId: nid }) }, 15000);
    const lk = await lkRes.json().catch(() => ({}));
    if (lk && lk.found) {
      toast('در AD از قبل هست — کاربر «' + userFullName(rec) + '» با همین کد ملی در AD موجود است؛ رکورد سامانه ساخته شد.');
      return;
    }
    if (lk && (lk.ok === false || lk.error)) {
      toast('ساخت در AD ناموفق بود: ' + ((lk.messageFa || lk.error) || 'خطای نامشخص'));
      return;
    }
  } catch (e) {
    toast('ساخت در AD ناموفق بود: سرور در دسترس نیست.');
    return;
  }
  try {
    const res = await store._fetch('/api/ad/user/create', { method: 'POST', body: JSON.stringify({ token: admin.token, cn: cn, givenName: rec.firstName || '', sn: rec.lastName || '', samAccountName: nid, ou: rec.ou || '', office: rec.office || '', mail: '', ablaghRef: String(ablagh).trim() }) }, 15000);
    const d = await res.json().catch(() => ({}));
    if (d && d.ok) {
      toast('در AD هم ساخته شد: ' + (d.dn || ''));
      if (d.tempPassword) window.v2ShowTempOnce('رمز موقت کاربر تازه «' + cn + '»', d.tempPassword);
      return;
    }
    toast('ساخت در AD ناموفق بود: ' + ((d && (d.messageFa || d.error)) || 'خطای نامشخص'));
  } catch (e) {
    toast('ساخت در AD ناموفق بود: سرور در دسترس نیست.');
  }
}
window.__adUserForm = { fetchUserFromAD, fillUserFromAD, updateAdLookupBtn, createADForNewUser };
// ذخیره‌ی کاربر.
// Saves the user.''',
    'ad-lookup-functions')

# ---- 6. JS: capture the checkbox state at the top of saveUser. ----
rep(
    """  const adDn = (document.getElementById('uAdDn') ? document.getElementById('uAdDn').value.trim() : '');""",
    """  const adDn = (document.getElementById('uAdDn') ? document.getElementById('uAdDn').value.trim() : '');
  const adCreateChecked = !!((document.getElementById('uAdCreateChk') || {}).checked); /*v2.28-AD-CREATE-ON-ADD: read before resetUserForm clears the form*/""",
    'capture-ad-create-checkbox')

# ---- 7. JS: core-required check for NEW users only. ----
rep(
    """  if (!lastName) { err.textContent = 'نام خانوادگی را وارد کنید.'; return; }
  let returnDate = '';""",
    """  if (!lastName) { err.textContent = 'نام خانوادگی را وارد کنید.'; return; }
  /* v2.28-REQUIRED-FIELDS: core fields are required for NEW users only;
     edits keep the old behaviour so legacy records missing a field stay
     editable. (Final decision: core-required, per the user's «نظر تو بهتر بود».) */
  if (!editingUserId) {
    if (!unit) { err.textContent = 'واحد را انتخاب کنید.'; document.getElementById('uUnit').classList.add('invalid'); document.getElementById('uUnit').focus(); return; }
    if (!status) { err.textContent = 'وضعیت را انتخاب کنید.'; document.getElementById('uStatus').classList.add('invalid'); document.getElementById('uStatus').focus(); return; }
    if (!empType) { err.textContent = 'نوع استخدام را انتخاب کنید.'; document.getElementById('uEmploymentType').classList.add('invalid'); document.getElementById('uEmploymentType').focus(); return; }
    if (!post) { err.textContent = 'نقش سازمانی را انتخاب کنید.'; document.getElementById('uPost').classList.add('invalid'); document.getElementById('uPost').focus(); return; }
  }
  let returnDate = '';""",
    'required-fields-check')

# ---- 8. JS: call the AD step after a successful new-user save. ----
rep(
    """    users.unshift(rec);
    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');""",
    """    users.unshift(rec);
    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');
    if (adCreateChecked && pencilIsSup()) createADForNewUser(rec); /*v2.28-AD-CREATE-ON-ADD: fire-and-forget; the personnel record is already saved*/""",
    'ad-create-call')

# ---- 9. JS: resetUserForm — checkbox (sup-only, OFF) + lookup button. ----
rep(
    """  const _uab = document.getElementById('userAblaghBtn'); if (_uab) _uab.style.display = 'none'; /*v2.8: دکمه ابلاغ فقط در ویرایش کارمند */""",
    """  const _uab = document.getElementById('userAblaghBtn'); if (_uab) _uab.style.display = 'none'; /*v2.8: دکمه ابلاغ فقط در ویرایش کارمند */
  const _uacw = document.getElementById('uAdCreateWrap'); if (_uacw) _uacw.style.display = pencilIsSup() ? '' : 'none'; const _uacc = document.getElementById('uAdCreateChk'); if (_uacc) _uacc.checked = false; /*v2.28-AD-CREATE-ON-ADD: new-user form only, sup-only, default OFF*/
  updateAdLookupBtn(); /*v2.28-AD-LOOKUP*/""",
    'reset-form-ad-controls')

# ---- 10. JS: editUser — never show the AD-create checkbox. ----
rep(
    """  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: key fields are read-only without the grant */""",
    """  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: key fields are read-only without the grant */
  const _uacw2 = document.getElementById('uAdCreateWrap'); if (_uacw2) _uacw2.style.display = 'none'; /*v2.28-AD-CREATE-ON-ADD: edits never create in AD*/
  updateAdLookupBtn(); /*v2.28-AD-LOOKUP*/""",
    'edit-form-ad-controls')

# ---- 11. JS: wire the lookup button + NID input listener. ----
rep(
    """document.getElementById('userCancelBtn').onclick = () => { resetUserForm(); closeDrawers(); };""",
    """document.getElementById('userCancelBtn').onclick = () => { resetUserForm(); closeDrawers(); };
document.getElementById('uAdLookupBtn').onclick = fetchUserFromAD; /*v2.28-AD-LOOKUP*/
document.getElementById('uNid').addEventListener('input', updateAdLookupBtn); /*v2.28-AD-LOOKUP*/""",
    'wire-lookup-button')

if src == orig:
    print('FAIL: no changes')
    sys.exit(1)
open(TPL, 'w', encoding='utf-8').write(src)
print('PATCH-V228-ADLOOKUP OK (%d reps)' % n[0])
