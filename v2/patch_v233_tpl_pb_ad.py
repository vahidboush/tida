#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 template patch — part 4: server-side phonebook + AD fields in the
user form + write-back client call.
Idempotent, anchor-based, fail-loud. Marker: v2.33-TPL-PBAD.
Run: python3 patch_v233_tpl_pb_ad.py  (from ~/workspace/kb-app/v2)
"""
import sys

P = 'work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s
FAILED = []


def rep(anchor, new, must=True, count=1):
    global s
    if new and new in s:
        print('SKIP (already applied): ' + anchor[:60].replace('\n', ' '))
        return
    if not new and anchor not in s:
        print('SKIP (already removed): ' + anchor[:60].replace('\n', ' '))
        return
    if s.count(anchor) != count:
        FAILED.append('anchor not found x%d: %r' % (count, anchor[:80]))
        return
    s = s.replace(anchor, new, count)
    print('OK: ' + anchor[:60].replace('\n', ' '))


# ============ A) Phonebook ============
rep(
    '    <p class="pb-sub">شهرداری اراک — جست‌وجو بر اساس نام، واحد، محل کار، سمت یا شماره داخلی</p>\n',
    '    <p class="pb-sub">شهرداری اراک — جست‌وجو بر اساس نام، واحد، محل کار یا سمت</p>\n',
)
rep(
    '    <input type="search" id="pbSearch" placeholder="جست‌وجو: نام، واحد، شماره داخلی…" aria-label="جست‌وجو در دفترچه تلفن">\n',
    '    <input type="search" id="pbSearch" placeholder="جست‌وجو: نام، واحد یا سمت… (دست‌کم ۳ حرف)" aria-label="جست‌وجو در دفترچه تلفن">\n',
)
rep(
    """/* v2.32-PHONEBOOK (item 43): the directory is LIVE — no static data in
   either build. showPhonebook fetches GET /api/directory fresh from the
   server on every open (no cache, per the approved plan); search filters
   the fetched rows in memory. Offline (or no server) the list stays empty
   with a "connect to the server" message. Search is live over
   name/unit/office/post/internalPhone; Persian digits in the query are
   normalized to Latin so «۲۱۰۱» finds «2101». */
function pbNormDigits(s) { return String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
let pbRows = null; /* rows from the last live fetch, or null before the first fetch */
let pbOffline = false;
function pbRenderRows(q) {
  const list = document.getElementById('pbList'); if (!list) return;
  const query = pbNormDigits((q || '').trim());
  const rows = (pbRows || []).filter(e => {
    if (!query) return true;
    const hay = pbNormDigits([e.name, e.unit, e.office, e.post, e.internalPhone].join(' '));
    return hay.indexOf(query) >= 0;
  });
  const c = document.getElementById('pbCount');
  if (c) c.textContent = pbOffline ? '' : faNum(rows.length) + ' نفر';
  list.innerHTML = pbOffline
    ? '<p class="pb-empty">برای دیدن دفترچه به سرور وصل شوید.</p>'
    : (rows.length ? rows.map(e =>
      '<div class="pb-row"><div><div class="pb-name">' + esc(e.name) + '</div><div class="pb-meta">' + esc(e.post || '') + ' • ' + esc(e.unit || '') + (e.office ? ' • ' + esc(e.office) : '') + '</div></div><span class="pb-tel">' + esc(e.internalPhone || '') + '</span></div>'
    ).join('') : '<p class="pb-empty">موردی با این جست‌وجو پیدا نشد.</p>');
}
function renderPhonebook(q) { pbRenderRows(q); }
async function showPhonebook() {
  const v = document.getElementById('phonebookView'); if (!v) return;
  const bg = document.getElementById('loginBg'); const pbg = document.getElementById('pbBg');
  if (bg && pbg && bg.style.backgroundImage) pbg.style.backgroundImage = bg.style.backgroundImage;
  v.style.display = 'flex';
  const s = document.getElementById('pbSearch'); if (s) { s.value = ''; }
  pbRows = []; pbOffline = false; pbRenderRows('');
  if (s) s.focus();
  if (!store.online || !store.serverUrl) { pbOffline = true; pbRenderRows(''); return; }
  try {
    const r = await store._fetch('/api/directory', {}, 8000);
    const j = await r.json().catch(() => ({}));
    pbRows = Array.isArray(j.entries) ? j.entries : (Array.isArray(j) ? j : []);
    pbOffline = false;
  } catch (e) { pbRows = []; pbOffline = true; }
  pbRenderRows(s ? s.value : '');
}""",
    """/* v2.33-PHONEBOOK: استانداردهای دفترچه — پیش‌فرض خالی، حداقل ۳ حرف،
   جست‌وجوی سمت سرور (GET /api/directory?q=… با سقف ۵۰)، هایلایت تطابق،
   بدون جست‌وجوی معکوس (شماره‌ها قابل جستجو نیستند، فقط در نتایج دیده
   می‌شوند). موبایل سازمانی عمومی است؛ موبایل شخصی فقط با توکن ورود. */
function pbNormDigits(s) { return String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
function pbNorm(s) { return pbNormDigits(String(s || '')).replace(/ي/g, 'ی').replace(/ك/g, 'ک'); }
let pbRows = null; /* rows from the last server search */
let pbOffline = false;
let pbTruncated = false;
let pbTimer = null;
let pbSeq = 0;
// هایلایت تطابق در متن.
// Highlights the match in text.
function pbHi(text, q) {
  const t = pbNorm(text);
  if (!q) return esc(t);
  const nq = pbNorm(q.trim());
  const i = t.indexOf(nq);
  if (i < 0) return esc(t);
  return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + nq.length)) + '</mark>' + esc(t.slice(i + nq.length));
}
function pbRenderRows(q) {
  const list = document.getElementById('pbList'); if (!list) return;
  const query = (q || '').trim();
  const c = document.getElementById('pbCount');
  if (pbOffline) {
    if (c) c.textContent = '';
    list.innerHTML = '<p class="pb-empty">برای دیدن دفترچه به سرور وصل شوید.</p>';
    return;
  }
  if (query.length < 3) {
    if (c) c.textContent = '';
    list.innerHTML = '<p class="pb-empty">نام، واحد یا سمت را بنویسید — دست‌کم ۳ حرف.</p>';
    return;
  }
  const rows = pbRows || [];
  if (c) c.textContent = faNum(rows.length) + ' نفر' + (pbTruncated ? ' — نتیجه‌ها زیاد است؛ دقیق‌تر جستجو کنید' : '');
  list.innerHTML = rows.length ? rows.map(function (e) {
    const telParts = [];
    if (e.internalPhone) telParts.push(esc(e.internalPhone));
    if (e.mobile) telParts.push(esc(e.mobile));
    if (e.mobilePersonal) telParts.push('<span class="meta">شخصی: ' + esc(e.mobilePersonal) + '</span>');
    return '<div class="pb-row"><div><div class="pb-name">' + pbHi(e.name, query) + '</div><div class="pb-meta">' + pbHi(e.post || '', query) + ' • ' + pbHi(e.unit || '', query) + (e.office ? ' • ' + pbHi(e.office, query) : '') + '</div></div><span class="pb-tel">' + telParts.join(' • ') + '</span></div>';
  }).join('') : '<p class="pb-empty">موردی با این جست‌وجو پیدا نشد.</p>';
}
// جست‌وجوی سمت سرور با debounce.
// Server-side search with debounce.
async function pbSearchServer(query) {
  const my = ++pbSeq;
  if (!store.online || !store.serverUrl) { pbOffline = true; pbRenderRows(query); return; }
  try {
    const tok = (typeof admin !== 'undefined' && admin.token) ? ('&token=' + encodeURIComponent(admin.token)) : '';
    const r = await store._fetch('/api/directory?q=' + encodeURIComponent(query) + tok, {}, 8000);
    const j = await r.json().catch(() => ({}));
    if (my !== pbSeq) return;
    pbRows = Array.isArray(j.entries) ? j.entries : [];
    pbTruncated = !!j.truncated;
    pbOffline = false;
  } catch (e) { pbRows = []; pbOffline = true; }
  pbRenderRows(query);
}
function renderPhonebook(q) {
  const query = (q || '').trim();
  if (query.length < 3) { pbRows = []; pbTruncated = false; pbRenderRows(query); return; }
  clearTimeout(pbTimer);
  pbTimer = setTimeout(function () { pbSearchServer(query); }, 250);
}
async function showPhonebook() {
  const v = document.getElementById('phonebookView'); if (!v) return;
  const bg = document.getElementById('loginBg'); const pbg = document.getElementById('pbBg');
  if (bg && pbg && bg.style.backgroundImage) pbg.style.backgroundImage = bg.style.backgroundImage;
  v.style.display = 'flex';
  const s = document.getElementById('pbSearch'); if (s) { s.value = ''; }
  pbRows = []; pbOffline = false; pbTruncated = false; pbRenderRows('');
  if (s) s.focus();
  if (!store.online || !store.serverUrl) { pbOffline = true; pbRenderRows(''); return; }
}""",
)

# ============ B) User form: new AD fields ============
rep(
    """        <label>نام کاربری AD (sAMAccountName)<input id="uAdSam" dir="ltr" style="text-align:left" placeholder="مثلاً m.mohammadian"></label>
""",
    """        <label>نام کاربری AD (sAMAccountName)<input id="uAdSam" dir="ltr" style="text-align:left" placeholder="مثلاً m.mohammadian"></label>
        <label>موبایل سازمانی<input id="uMobile" dir="ltr" style="text-align:left" inputmode="tel" placeholder="مثلاً ۰۹۱۲..."></label> <!--v2.33-ADFIELDS: موبایل سازمانی (AD mobile) — در دفترچه عمومی دیده می‌شود-->
        <label>موبایل شخصی (فقط سامانه)<input id="uMobilePersonal" dir="ltr" style="text-align:left" inputmode="tel" placeholder="فقط سرپرست — در AD نمی‌رود"></label> <!--v2.33-ADFIELDS: موبایل شخصی — فقط-سامانه، فقط بعد از ورود-->
        <label>تلفن وویپ (ipPhone)<input id="uIpPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۴۱۰۱"></label> <!--v2.33-ADFIELDS-->
        <label>کد پرسنلی (employeeID)<input id="uEmployeeID" dir="ltr" style="text-align:left" placeholder="مثلاً ۱۲۳۴۵"></label> <!--v2.33-ADFIELDS-->
        <label>نام نمایشی (displayName)<input id="uDisplayName" placeholder="نام نمایشی در AD"></label> <!--v2.33-ADFIELDS-->
        <label>توضیحات (description)<input id="uDescription" placeholder="توضیحات AD"></label> <!--v2.33-ADFIELDS-->
        <label>نام کاربری کامل (UPN)<input id="uUserPrincipalName" dir="ltr" style="text-align:left" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>مدیر مستقیم<input id="uManager" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>گروه‌های AD (memberOf)<input id="uMemberOf" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>شرکت / سازمان<input id="uCompany" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>بخش (division)<input id="uDivision" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>تاریخ ساخت در AD<input id="uWhenCreated" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
        <label>آخرین ورود به AD<input id="uLastLogon" disabled placeholder="فقط نمایشی — از AD می‌آید"></label> <!--v2.33-ADFIELDS: فقط نمایشی-->
""",
)

# ============ C) AD form field maps ============
rep(
    "const AD_FORM_FIELD_IDS = { internalPhone: 'uInternalPhone', post: 'uPost', orgTitle: 'uOrgTitle', status: 'uStatus', employmentType: 'uEmploymentType', returnDate: 'uReturnDate', note: 'uNote', email: 'uEmail', accesses: 'userAccessesWrap', adDn: 'uAdDn', adSam: 'uAdSam' };",
    "const AD_FORM_FIELD_IDS = { internalPhone: 'uInternalPhone', post: 'uPost', orgTitle: 'uOrgTitle', status: 'uStatus', employmentType: 'uEmploymentType', returnDate: 'uReturnDate', note: 'uNote', email: 'uEmail', accesses: 'userAccessesWrap', adDn: 'uAdDn', adSam: 'uAdSam', mobile: 'uMobile', mobilePersonal: 'uMobilePersonal', ipPhone: 'uIpPhone', employeeID: 'uEmployeeID', displayName: 'uDisplayName', description: 'uDescription' }; /*v2.33-ADFIELDS*/",
)
rep(
    "const AD_FORM_TO_AD_KEY = { internalPhone: 'telephoneNumber', post: 'title', email: 'mail', adDn: 'distinguishedName', adSam: 'sAMAccountName' };",
    "const AD_FORM_TO_AD_KEY = { internalPhone: 'telephoneNumber', post: 'title', email: 'mail', adDn: 'distinguishedName', adSam: 'sAMAccountName', mobile: 'mobile', ipPhone: 'ipPhone', employeeID: 'employeeID', displayName: 'displayName', description: 'description' }; /*v2.33-ADFIELDS: mobilePersonal فقط-سامانه است و کلید AD ندارد*/",
)

# ============ D) adWriteBackUser helper (after adCall) ============
rep(
    """/* v2.32-ADACCESS (plan §2(د)): per-role AD permissions from /api/ad/status.""",
    """// نوشتن فیلدهای عوض‌شده رکورد در AD (وقتی قفل خاموش است؛ fire-and-forget).
// Writes the record's changed AD-mapped fields to AD (lock off; fire-and-forget).
async function adWriteBackUser(u, oldVals) {
  if (!u || !u.adDn) return;
  if (adWritesLocked()) return; /* قفل روشن = صفر نوشتن، بی‌صدا */
  const fields = {};
  [['mobile', 'mobile'], ['ipPhone', 'ipPhone'], ['employeeID', 'employeeID'], ['displayName', 'displayName'], ['description', 'description']].forEach(function (kv) {
    const nv = (u[kv[0]] || '');
    if (nv !== (oldVals[kv[0]] || '')) fields[kv[1]] = nv;
  });
  if (!Object.keys(fields).length) return;
  try {
    const j = await adCall('/api/ad/user/write-fields', { nationalId: u.nationalId || '', fields: fields });
    if (j && j.ok) {
      const now = new Date().toISOString();
      u.adWriteBackAt = u.adWriteBackAt || {};
      Object.keys(fields).forEach(function (k) { u.adWriteBackAt[k] = now; });
      store.save();
      if (j.skipped && j.skipped.length) toast('AD: ' + j.skipped.join('، '));
      else toast('تغییرها در AD هم نوشته شد.');
    }
  } catch (e) { if (String((e && e.message) || '').indexOf('فقط‌خواندنی') < 0) toast('نوشتن در AD نشد: ' + (e.message || e)); }
}
/* v2.32-ADACCESS (plan §2(د)): per-role AD permissions from /api/ad/status.""",
)

# ============ E) saveUser: read + revert + assign + write-back ============
rep(
    "  let email = (document.getElementById('uEmail') ? document.getElementById('uEmail').value.trim() : ''); /* v2.32-ADFIELDS */\n",
    "  let email = (document.getElementById('uEmail') ? document.getElementById('uEmail').value.trim() : ''); /* v2.32-ADFIELDS */\n"
    "  let mobile = (document.getElementById('uMobile') ? document.getElementById('uMobile').value.trim() : ''); /*v2.33-ADFIELDS*/\n"
    "  let mobilePersonal = (document.getElementById('uMobilePersonal') ? document.getElementById('uMobilePersonal').value.trim() : ''); /*v2.33-ADFIELDS*/\n"
    "  let ipPhone = (document.getElementById('uIpPhone') ? document.getElementById('uIpPhone').value.trim() : ''); /*v2.33-ADFIELDS*/\n"
    "  let employeeID = (document.getElementById('uEmployeeID') ? document.getElementById('uEmployeeID').value.trim() : ''); /*v2.33-ADFIELDS*/\n"
    "  let displayName = (document.getElementById('uDisplayName') ? document.getElementById('uDisplayName').value.trim() : ''); /*v2.33-ADFIELDS*/\n"
    "  let description = (document.getElementById('uDescription') ? document.getElementById('uDescription').value.trim() : ''); /*v2.33-ADFIELDS*/\n",
)
rep(
    "      if (!adCanEditField('email')) email = u.email || '';\n",
    "      if (!adCanEditField('email')) email = u.email || '';\n"
    "      if (!adCanEditField('mobile')) mobile = u.mobile || ''; /*v2.33-ADFIELDS*/\n"
    "      if (!adCanEditField('mobilePersonal')) mobilePersonal = u.mobilePersonal || ''; /*v2.33-ADFIELDS*/\n"
    "      if (!adCanEditField('ipPhone')) ipPhone = u.ipPhone || ''; /*v2.33-ADFIELDS*/\n"
    "      if (!adCanEditField('employeeID')) employeeID = u.employeeID || ''; /*v2.33-ADFIELDS*/\n"
    "      if (!adCanEditField('displayName')) displayName = u.displayName || ''; /*v2.33-ADFIELDS*/\n"
    "      if (!adCanEditField('description')) description = u.description || ''; /*v2.33-ADFIELDS*/\n",
)
rep(
    "    u.firstName = firstName; u.lastName = lastName; u.nationalId = nid; u.unit = unit;\n",
    "    const _wbOld = { mobile: u.mobile || '', ipPhone: u.ipPhone || '', employeeID: u.employeeID || '', displayName: u.displayName || '', description: u.description || '' }; /*v2.33-WRITEBACK: مقدارهای قبلی برای diff*/\n"
    "    u.firstName = firstName; u.lastName = lastName; u.nationalId = nid; u.unit = unit;\n",
)
rep(
    "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone; u.adDn = adDn; u.adSam = adSam; u.orgTitle = orgTitle; u.email = email; /*UNIFIED-v1 item 9; v2.4: B8; v2.32-ADFIELDS */\n",
    "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone; u.adDn = adDn; u.adSam = adSam; u.orgTitle = orgTitle; u.email = email; u.mobile = mobile; u.mobilePersonal = mobilePersonal; u.ipPhone = ipPhone; u.employeeID = employeeID; u.displayName = displayName; u.description = description; /*UNIFIED-v1 item 9; v2.4: B8; v2.32-ADFIELDS; v2.33-ADFIELDS */\n",
)
rep(
    "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');\n",
    "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');\n"
    "    adWriteBackUser(u, _wbOld); /*v2.33-WRITEBACK: fire-and-forget — فیلدهای عوض‌شده به AD می‌روند*/\n",
)
rep(
    "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone, orgTitle, adDn, adSam, email, /*v2.4: B8; v2.32-ADFIELDS */\n",
    "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone, orgTitle, adDn, adSam, email, mobile, mobilePersonal, ipPhone, employeeID, displayName, description, /*v2.4: B8; v2.32-ADFIELDS; v2.33-ADFIELDS */\n",
)

# ============ F) resetUserForm: clear the new inputs ============
rep(
    "  const _uadSam = document.getElementById('uAdSam'); if (_uadSam) _uadSam.value = '';\n",
    "  const _uadSam = document.getElementById('uAdSam'); if (_uadSam) _uadSam.value = '';\n"
    "  ['uMobile', 'uMobilePersonal', 'uIpPhone', 'uEmployeeID', 'uDisplayName', 'uDescription', 'uUserPrincipalName', 'uManager', 'uMemberOf', 'uCompany', 'uDivision', 'uWhenCreated', 'uLastLogon'].forEach(function (id) { const e = document.getElementById(id); if (e) e.value = ''; }); /*v2.33-ADFIELDS*/\n",
)

# ============ G) editUser: fill the new inputs ============
rep(
    "  const _adSam = document.getElementById('uAdSam'); if (_adSam) _adSam.value = u.adSam || '';\n",
    "  const _adSam = document.getElementById('uAdSam'); if (_adSam) _adSam.value = u.adSam || '';\n"
    "  const _umob = document.getElementById('uMobile'); if (_umob) _umob.value = u.mobile || ''; /*v2.33-ADFIELDS*/\n"
    "  const _umobp = document.getElementById('uMobilePersonal'); if (_umobp) _umobp.value = u.mobilePersonal || ''; /*v2.33-ADFIELDS*/\n"
    "  const _uipp = document.getElementById('uIpPhone'); if (_uipp) _uipp.value = u.ipPhone || ''; /*v2.33-ADFIELDS*/\n"
    "  const _ueid = document.getElementById('uEmployeeID'); if (_ueid) _ueid.value = u.employeeID || ''; /*v2.33-ADFIELDS*/\n"
    "  const _udn = document.getElementById('uDisplayName'); if (_udn) _udn.value = u.displayName || ''; /*v2.33-ADFIELDS*/\n"
    "  const _udes = document.getElementById('uDescription'); if (_udes) _udes.value = u.description || ''; /*v2.33-ADFIELDS*/\n"
    "  const _uupn = document.getElementById('uUserPrincipalName'); if (_uupn) _uupn.value = u.userPrincipalName || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _umgr = document.getElementById('uManager'); if (_umgr) _umgr.value = u.manager || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _umo = document.getElementById('uMemberOf'); if (_umo) _umo.value = (u.memberOf || []).join('، '); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _ucom = document.getElementById('uCompany'); if (_ucom) _ucom.value = u.company || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _udiv = document.getElementById('uDivision'); if (_udiv) _udiv.value = u.division || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _uwc = document.getElementById('uWhenCreated'); if (_uwc) _uwc.value = u.whenCreated || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  const _ull = document.getElementById('uLastLogon'); if (_ull) _ull.value = u.lastLogon || ''; /*v2.33-ADFIELDS: فقط نمایشی*/\n",
)

# ============ H) fillUserFromAD: fill the new fields from the lookup ============
rep(
    "  if (adCanEditField('email')) setVal('uEmail', u.mail); /* v2.32-ADFIELDS */\n",
    "  if (adCanEditField('email')) setVal('uEmail', u.mail); /* v2.32-ADFIELDS */\n"
    "  if (adCanEditField('mobile')) setVal('uMobile', u.mobile); /*v2.33-ADFIELDS*/\n"
    "  if (adCanEditField('ipPhone')) setVal('uIpPhone', u.ipPhone); /*v2.33-ADFIELDS*/\n"
    "  if (adCanEditField('employeeID')) setVal('uEmployeeID', u.employeeID); /*v2.33-ADFIELDS*/\n"
    "  if (adCanEditField('displayName')) setVal('uDisplayName', u.displayName); /*v2.33-ADFIELDS*/\n"
    "  if (adCanEditField('description')) setVal('uDescription', u.description); /*v2.33-ADFIELDS*/\n"
    "  setVal('uUserPrincipalName', u.userPrincipalName); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uManager', u.manager); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uMemberOf', (u.memberOf || []).join('، ')); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uCompany', u.company); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uDivision', u.division); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uWhenCreated', u.whenCreated); /*v2.33-ADFIELDS: فقط نمایشی*/\n"
    "  setVal('uLastLogon', u.lastLogon); /*v2.33-ADFIELDS: فقط نمایشی*/\n",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
print('patch_v233_tpl_pb_ad OK (marker v2.33-TPL-PBAD)')
