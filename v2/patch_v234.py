#!/usr/bin/env python3
# patch_v234.py — v2.34: شش آیتم تأییدشده کاربر (۲۲ نوامبر ۲۰۲۶).
# ۱) رفع حفره RD-OP-07b: handleADUserUpdate فقط-سرپرست (هم‌الگوی ریست رمز).
# ۲) قانون تیکت کارشناس (RD-NET-02): حوزه خودش + ارجاع‌شده به خودش.
# ۳) هشدار قفل AD سرِ ذخیره: اعلان بالای فرم + هشدار موقع ذخیره (write-back بی‌صدا نباشد).
# ۴) شکاف سروری REFGATE2: ticketPools/routingRules/absences (+deliveryGroups/netEqTypes/assetTags) فقط-سرپرست + re-inject — انجام شد.
# ۵) تقویم شمسی سفارشی جای ورودی بومی تاریخ (۸ ورودی) — انجام شد.
# ۶) دفترچه تلفن در منوی کناری (کنار «لیست پرسنل») — همان showPhonebook()؛ منطق موبایل شخصی دست نمی‌خورد.
# + بامپ نسخه 2.33 -> 2.34 (قالب + Go + assertهای build + درایورها + ثبت بخش v234 در باتری).
# مارکر: v2.34. Idempotent: هر جایگذاری فقط وقتی انجام می‌شود که متن قدیمی هنوز هست
# و دقیقاً یک بار آمده باشد؛ اجرای دوم صفر OK می‌دهد. fail-loud: لنگر گم‌شده یا
# تکراری = خروج ۱.
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {path}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:70]!r} -> ...')
    return 1

n = 0

# ============ ۱) Go: handleADUserUpdate فقط-سرپرست (RD-OP-07b) ============
n += rep('work/ad.go',
'''		OU        string `json:"ou"` // full parent DN to move to; empty = keep
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	if !s.checkAllowed(req.Token, s.clientIP(r)) {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()''',
'''		OU        string `json:"ou"` // full parent DN to move to; empty = keep
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// v2.34-AD-UPDATE-SUP: تغییر Office/OU در AD فقط سرپرست است (RD-OP-07b) — راهبر از راه API هم نمی‌تواند عوض کند؛ هم‌الگوی ریست رمز.
	if _, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true); !ok {
		return
	}
	s.mu.RLock()
	st := s.admin.AD
	s.mu.RUnlock()''')

# TestADWire encodes the old (vulnerable) behavior — the update calls used
# an op token. v2.34 makes the update supervisor-only (same pattern as the
# password reset in step 5): op gets 403 first, sup does the move.
n += rep('work/ad_ldap_test.go',
'''	// 4. Office + OU change with an ابلاغ reference (the move under test).
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": adTestUserDN,
		"office": "منطقه ۱", "ou": "OU=Region1,DC=shahrdari,DC=local", "ablaghRef": "ابلاغ ۱۴۰۵/۱۲۳",
	})''',
'''	// 4. Office + OU change with an ابلاغ reference (the move under test).
	// v2.34-AD-UPDATE-SUP (RD-OP-07b): the update is supervisor-only now,
	// like the password reset — an op token is refused (403) first.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": adTestUserDN,
		"office": "منطقه ۱", "ou": "OU=Region1,DC=shahrdari,DC=local", "ablaghRef": "ابلاغ ۱۴۰۵/۱۲۳",
	})
	if rec.Code != 403 {
		t.Fatalf("op update: %d (want 403, supervisor only)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-sup-token", "dn": adTestUserDN,
		"office": "منطقه ۱", "ou": "OU=Region1,DC=shahrdari,DC=local", "ablaghRef": "ابلاغ ۱۴۰۵/۱۲۳",
	})''')
n += rep('work/ad_ldap_test.go',
'''	// Update without an ابلاغ reference must be refused.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": movedDN, "office": "منطقه ۲", "ou": "OU=Region2,DC=shahrdari,DC=local", "ablaghRef": "",
	})''',
'''	// Update without an ابلاغ reference must be refused.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-sup-token", "dn": movedDN, "office": "منطقه ۲", "ou": "OU=Region2,DC=shahrdari,DC=local", "ablaghRef": "",
	})''')
n += rep('work/ad_ldap_test.go',
'''	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": movedDN,
		"office": "برنامه‌ریزی و توسعه سرمایه انسانی", "ou": "OU=People,DC=shahrdari,DC=local", "ablaghRef": "بازگشت تست",
	})''',
'''	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-sup-token", "dn": movedDN,
		"office": "برنامه‌ریزی و توسعه سرمایه انسانی", "ou": "OU=People,DC=shahrdari,DC=local", "ablaghRef": "بازگشت تست",
	})''')

# ============ ۲) قالب: قانون تیکت کارشناس (RD-NET-02) ============
n += rep('work/template-v2.html',
'''  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw' || admin.roleId === 'role-topic') return t.assigneeId === (admin.accountId || ''); /*v2.33-ROUTE: مسئول موضوع فقط تیکت‌های خودش*/ /*VISUAL-FIX-v2.1: role-net / role-sw see only tickets referred to them (assigneeId === own id — the 'mine' queue predicate), WITHOUT the requester's unit scope: a ticket referred to them is theirs even when its requester sits outside their units (e.g. T-1405-0012, requester in «بازرسی», is R-P12's). An unassigned ticket is never in scope, so the «بدون مسئول» counts become 0 by themselves. */
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;''',
'''  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw') {
    /* v2.34-EXPERT-SCOPE: کارشناس فقط تیکت‌های حوزه خودش + ارجاع‌شده به خودش را می‌بیند؛ تیکت بدون مسئولِ درون‌حوزه هم دیده می‌شود (قانون کاربر ۲۲ نوامبر ۲۰۲۶). */
    const ue = users.find(x => x.id === t.requesterId);
    return ue ? inScopeUser(ue) : false; /* تیکت بدون درخواست‌کننده واحدی ندارد پس در حوزه کارشناس نیست */
  }
  if (admin.roleId === 'role-topic') return t.assigneeId === (admin.accountId || ''); /*v2.33-ROUTE: مسئول موضوع فقط تیکت‌های خودش*/
  const u = users.find(x => x.id === t.requesterId);
  return u ? inScopeUser(u) : true;''')

# ============ ۳) قالب: هشدار قفل AD سرِ ذخیره ============
# ۳-الف) تلفن داخلی هم در write-back برمی‌گردد (در v2.33 از فهرست جا مانده بود؛
# سرور آن را می‌پذیرد و LDAP نشان می‌دهد — بدون این دو خط، ویرایش تلفن داخلی
# حتی با قفل خاموش هم هرگز به AD نمی‌رسید).
n += rep('work/template-v2.html',
'''  [['mobile', 'mobile'], ['ipPhone', 'ipPhone'], ['employeeID', 'employeeID'], ['displayName', 'displayName'], ['description', 'description']].forEach(function (kv) {''',
'''  [['mobile', 'mobile'], ['ipPhone', 'ipPhone'], ['employeeID', 'employeeID'], ['displayName', 'displayName'], ['description', 'description'], ['internalPhone', 'internalPhone']].forEach(function (kv) { /*v2.34-AD-LOCK-WARN: تلفن داخلی (telephoneNumber) هم برمی‌گردد — در v2.33 جا مانده بود*/''')
n += rep('work/template-v2.html',
'''    const _wbOld = { mobile: u.mobile || '', ipPhone: u.ipPhone || '', employeeID: u.employeeID || '', displayName: u.displayName || '', description: u.description || '' }; /*v2.33-WRITEBACK: مقدارهای قبلی برای diff*/''',
'''    const _wbOld = { mobile: u.mobile || '', ipPhone: u.ipPhone || '', employeeID: u.employeeID || '', displayName: u.displayName || '', description: u.description || '', internalPhone: u.internalPhone || '' }; /*v2.33-WRITEBACK: مقدارهای قبلی برای diff*/ /*v2.34-AD-LOCK-WARN: تلفن داخلی هم در diff است*/''')
# ۳-ب) اعلان بالای فرم کاربر.
n += rep('work/template-v2.html',
'''      <div id="userErr" class="err"></div>
      <p class="meta" id="userKeyLockNote" style="display:none">''',
'''      <div id="userErr" class="err"></div>
      <p class="meta" id="adLockFormNote" style="display:none">قفل ایمنی AD روشن است — تغییر در سامانه ذخیره می‌شود ولی به AD نمی‌رود.</p> <!--v2.34-AD-LOCK-WARN-->
      <p class="meta" id="userKeyLockNote" style="display:none">''')
# ۳-ج) تازه‌کردن اعلان با هر باز شدن فرم (applyAdFieldVisibility روی هر باز شدن فرم و هر رفرش وضعیت می‌دود).
n += rep('work/template-v2.html',
'''      hint.style.display = '';
    } else if (hint) hint.style.display = 'none';
  });
}''',
'''      hint.style.display = '';
    } else if (hint) hint.style.display = 'none';
  });
  /* v2.34-AD-LOCK-WARN: اعلان قفل AD بالای فرم کاربر — با هر باز شدن فرم و هر رفرش وضعیت، دنبال وضعیت قفل می‌رود. */
  var _adLockNote = document.getElementById('adLockFormNote'); if (_adLockNote) _adLockNote.style.display = adWritesLocked() ? '' : 'none';
}''')
# ۳-د) هشدار موقع ذخیره (شاخه ویرایش saveUser): فقط وقتی قفل روشن است و فیلد AD عوض شده.
n += rep('work/template-v2.html',
'''    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');
    adWriteBackUser(u, _wbOld); /*v2.33-WRITEBACK: fire-and-forget — فیلدهای عوض‌شده به AD می‌روند*/''',
'''    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');
    adWriteBackUser(u, _wbOld); /*v2.33-WRITEBACK: fire-and-forget — فیلدهای عوض‌شده به AD می‌روند*/
    /* v2.34-AD-LOCK-WARN: قفل روشن + فیلد AD عوض شده = هشدار واضح (توست + پیام ماندگار) که تغییر به AD نرفت؛ فیلد فقط-سامانه هشدار نمی‌خواهد. */
    if (adWritesLocked() && ['mobile', 'ipPhone', 'employeeID', 'displayName', 'description', 'internalPhone'].some(function (k) { return (u[k] || '') !== (_wbOld[k] || ''); })) { toast('ذخیره شد، ولی به AD نرفت — قفل ایمنی AD روشن است؛ فقط سرپرست می‌تواند باز کند.'); showUserMsg('کاربر به‌روز شد — ولی به AD نرفت (قفل ایمنی AD روشن است؛ فقط سرپرست می‌تواند باز کند).'); }''')

# ============ ۶) قالب: دفترچه تلفن در منوی کناری ============
# کنار «لیست پرسنل»؛ همان showPhonebook() (اوورلی تمام‌صفحه؛ بستنش به نمای
# قبلی برمی‌گردد چون فقط مخفی می‌شود). بدون data-view است تا هندلر
# showView منو آن را نگیرد و کلاس on هم نگیرد (دفترچه نما نیست).
# آیکون تلفن هم‌خانواده بقیه (feather، stroke currentColor).
n += rep('work/template-v2.html',
'''    <li><button data-view="users"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span><span class="lbl">لیست پرسنل</span></button></li>''',
'''    <li><button data-view="users"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span><span class="lbl">لیست پرسنل</span></button></li>
    <li><button id="navPhonebookBtn"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.82 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.82.7A2 2 0 0 1 22 16.92z"/></svg></span><span class="lbl">دفترچه تلفن</span></button></li> <!--v2.34-PHONEBOOK-MENU-->''')

# ============ ۴) Go: شکاف سروری REFGATE2 ============
# یافته حین رفع: whole-state این سه مجموعه را اصلاً نمی‌نوشت (در
# handleStatePost نه orEmpty هست نه انتساب — فقط در struct و /api/records
# سیم‌کشی شده بودند)؛ پس «سوراخ whole-state» در عمل فقط /api/records بود،
# ولی whole-state سرپرست هم نمی‌توانست بنویسدشان. رفع کامل = هر سه مسیر:
# (الف) supOnlyCollection، (ب) re-inject در merge، (ج) سیم‌کشی whole-state
# (orEmpty + انتساب، کنار ticketCategories — الگوی v2.24)، (د) audit.
n += rep('work/roles.go',
'''func supOnlyCollection(coll string) bool {
	return coll == "roles" || coll == "departments" ||
		coll == "ticketCategories" || coll == "accessTypes" ||
		coll == "userStatuses" || coll == "cannedReplies" ||
		coll == "employmentTypes" /* v2.30-EMPTYPE */
}''',
'''func supOnlyCollection(coll string) bool {
	return coll == "roles" || coll == "departments" ||
		coll == "ticketCategories" || coll == "accessTypes" ||
		coll == "userStatuses" || coll == "cannedReplies" ||
		coll == "employmentTypes" /* v2.30-EMPTYPE */ ||
		// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت + گروه‌های تحویل/انواع تجهیز/تگ‌ها هم فقط-سرپرست‌اند (ممیزی دست سرپرست، شکاف ۱) — ویرایشگرهای supOnly در UI فقط پنهان می‌کردند و /api/records برای اپراتور باز بود.
		coll == "ticketPools" || coll == "routingRules" || coll == "absences" ||
		coll == "deliveryGroups" || coll == "netEqTypes" || coll == "assetTags"
}''')
n += rep('work/roles.go',
'''		// v2.24-REFGATE: the remaining reference collections are
		// supervisor-only too — server wins for a non-supervisor save
		// (the v2.24 audit proved an operator whole-state POST could
		// rewrite them: they were never re-injected here).
		req.TicketCategories = s.state.TicketCategories
		req.AccessTypes = s.state.AccessTypes
		req.UserStatuses = s.state.UserStatuses
		req.NetEqTypes = s.state.NetEqTypes
		req.DeliveryGroups = s.state.DeliveryGroups
		req.AssetTags = s.state.AssetTags
		req.CannedReplies = s.state.CannedReplies
		req.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */''',
'''		// v2.24-REFGATE: the remaining reference collections are
		// supervisor-only too — server wins for a non-supervisor save
		// (the v2.24 audit proved an operator whole-state POST could
		// rewrite them: they were never re-injected here).
		req.TicketCategories = s.state.TicketCategories
		req.AccessTypes = s.state.AccessTypes
		req.UserStatuses = s.state.UserStatuses
		req.NetEqTypes = s.state.NetEqTypes
		req.DeliveryGroups = s.state.DeliveryGroups
		req.AssetTags = s.state.AssetTags
		req.CannedReplies = s.state.CannedReplies
		// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت هم فقط-سرپرست‌اند — whole-state راهبر نمی‌تواند عوضشان کند (server-wins).
		req.TicketPools = s.state.TicketPools
		req.RoutingRules = s.state.RoutingRules
		req.Absences = s.state.Absences
		req.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */''')
n += rep('work/roles.go',
'''	if len(req.CannedReplies) > 0 && !jsonValueEqual(rawListJSON(req.CannedReplies), rawListJSON(st.CannedReplies)) {
		return "cannedReplies"
	}''',
'''	if len(req.CannedReplies) > 0 && !jsonValueEqual(rawListJSON(req.CannedReplies), rawListJSON(st.CannedReplies)) {
		return "cannedReplies"
	}
	// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت هم مرجع‌اند — تغییرشان از راه whole-state راهبر در audit دیده شود.
	if len(req.TicketPools) > 0 && !jsonValueEqual(rawListJSON(req.TicketPools), rawListJSON(st.TicketPools)) {
		return "ticketPools"
	}
	if len(req.RoutingRules) > 0 && !jsonValueEqual(rawListJSON(req.RoutingRules), rawListJSON(st.RoutingRules)) {
		return "routingRules"
	}
	if len(req.Absences) > 0 && !jsonValueEqual(rawListJSON(req.Absences), rawListJSON(st.Absences)) {
		return "absences"
	}''')
n += rep('work/main.go',
'''	req.TicketCategories = orEmpty(req.TicketCategories)
	req.AccessTypes = orEmpty(req.AccessTypes)''',
'''	req.TicketCategories = orEmpty(req.TicketCategories)
	req.TicketPools = orEmpty(req.TicketPools) /* v2.34-REFGATE2: whole-state تا اینجا این سه را کلاً نمی‌نوشت — سیم‌کشی می‌شود تا whole-state سرپرست هم کار کند (و re-inject راهبر معنا داشته باشد) */
	req.RoutingRules = orEmpty(req.RoutingRules)
	req.Absences = orEmpty(req.Absences)
	req.AccessTypes = orEmpty(req.AccessTypes)''')
n += rep('work/main.go',
'''	s.state.TicketCategories = req.TicketCategories
	s.state.AccessTypes = req.AccessTypes''',
'''	s.state.TicketCategories = req.TicketCategories
	s.state.TicketPools = req.TicketPools
	s.state.RoutingRules = req.RoutingRules
	s.state.Absences = req.Absences
	s.state.AccessTypes = req.AccessTypes''')

# ============ ۶-تکمیل) دفترچه تلفن: اتصال دکمه منو در JS (نه onclick درون‌خطی) ============
# درس دور قرمز ۳: showPhonebook سراسری نیست (مینیفایر آن را در اسکوپ نگه
# می‌دارد — دیاگ درایور: typeof showPhonebook === 'undefined' و فراخوان
# مستقیم «not defined»)؛ پس onclick درون‌خطی هرگز نمی‌رسید. دکمه بدون
# onclick می‌ماند و در همان IIFE که دکمه صفحه ورود را وصل می‌کند (هم‌اسکوپ
# showPhonebook) وصل می‌شود.
n += rep('work/template-v2.html',
'''    <li><button id="navPhonebookBtn" onclick="showPhonebook()"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.82 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.82.7A2 2 0 0 1 22 16.92z"/></svg></span><span class="lbl">دفترچه تلفن</span></button></li> <!--v2.34-PHONEBOOK-MENU-->''',
'''    <li><button id="navPhonebookBtn"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.82 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.82.7A2 2 0 0 1 22 16.92z"/></svg></span><span class="lbl">دفترچه تلفن</span></button></li> <!--v2.34-PHONEBOOK-MENU-->''')
n += rep('work/template-v2.html',
'''  const pb = document.getElementById('loginPhonebookBtn');
  if (pb) pb.onclick = () => showPhonebook();''',
'''  const pb = document.getElementById('loginPhonebookBtn');
  if (pb) pb.onclick = () => showPhonebook();
  /* v2.34-PHONEBOOK-MENU: دکمه منوی کناری هم همان دفترچه را باز می‌کند — showPhonebook سراسری نیست، پس اینجا (هم‌اسکوپ) وصل می‌شود نه با onclick درون‌خطی. */
  const npb = document.getElementById('navPhonebookBtn');
  if (npb) npb.onclick = () => showPhonebook();''')

# ============ ۵) قالب: تقویم شمسی سفارشی جای ورودی بومی تاریخ ============
# ۸ ورودی (نه ۷ — شمارش اولیه یکی کم بود): فیلتر تیکت از/تا، انقضای SSL +
# شروع/اتمام قرارداد، مهلت تیکت (datetime-local)، غیبت از/تا.
# تبدیل‌کننده‌ها از قبل هستند (gregorianToJalali/jalaliToGregorian/...
# در بلوک PURE4)؛ فقط ماه‌های فارسی + پیکر اضافه می‌شود. مقدار داخلی ISO
# می‌ماند؛ تبدیل فقط در لایه نمایش/انتخاب است. قرارداد نام‌ها با درایور:
# پاپ‌آپ #jalaliPop (.jal-pop)، عنوان .jal-title، سرستون .jal-wd (اول شنبه)،
# روز .jal-day با data-jd/data-iso، ناوبری .jal-prev/.jal-next (ماه) و
# .jal-prevy/.jal-nexty (سال)، فوتر .jal-today/.jal-clear، ساعت
# .jal-hour/.jal-min (فقط data-with-time)؛ هلپرها jalaliInputISO /
# setJalaliInput / openJalaliPop / JALALI_MONTHS_FA؛ اتصال با delegation
# (بدون re-bind بعد از رندرهای داینامیک)؛ z-index پاپ‌آپ ۱۰۰۰۰.
# نکته position: پاپ‌آپ absolute است نه fixed — چون درایور بازبودن را با
# offsetParent !== null می‌سنجد و برای fixed همیشه null است.
n += rep('work/template-v2.html',
'''.myunit .person-picker-input::placeholder { color: rgba(255,255,255,.7); }

</style>''',
'''.myunit .person-picker-input::placeholder { color: rgba(255,255,255,.7); }
/* v2.34-JALALI: تقویم شمسی سفارشی — هماهنگ با هر دو تم (var(--*))، ماه‌های فارسی، هفته از شنبه، ارقام فارسی. */
#jalaliPop{position:absolute;z-index:10000;width:304px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-lg);padding:10px 12px;text-align:right;direction:rtl}
#jalaliPop .jal-head{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:8px}
#jalaliPop .jal-title{font-weight:700;font-size:15px;flex:1;text-align:center}
#jalaliPop .jal-head button,#jalaliPop .jal-foot button{background:var(--input);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);padding:2px 8px;cursor:pointer;font-family:inherit;font-size:14px}
#jalaliPop .jal-head button:hover,#jalaliPop .jal-foot button:hover{border-color:var(--accent)}
#jalaliPop .jal-week,#jalaliPop .jal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}
#jalaliPop .jal-wd{font-size:12px;color:var(--muted);padding:4px 0}
#jalaliPop .jal-day{background:var(--input);color:var(--ink);border:1px solid transparent;border-radius:var(--radius);padding:6px 0;cursor:pointer;font-family:inherit;font-size:14px}
#jalaliPop .jal-day:hover{border-color:var(--accent)}
#jalaliPop .jal-today-cell{border-color:var(--accent2)}
#jalaliPop .jal-sel{background:var(--accent);color:#fff}
#jalaliPop .jal-empty{visibility:hidden}
#jalaliPop .jal-time{margin-top:10px;font-size:14px}
#jalaliPop .jal-time input{width:52px;text-align:center;background:var(--input);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);padding:4px 6px;font-family:inherit;font-size:14px}
#jalaliPop .jal-foot{display:flex;justify-content:space-between;margin-top:10px}
input[data-jalali]{cursor:pointer}

</style>''')
n += rep('work/template-v2.html',
'''function fmtJalali(iso) {
  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  const j = gregorianToJalali(+m[1], +m[2], +m[3]);
  return fmtJalaliParts(j.jy, j.jm, j.jd);
}''',
'''function fmtJalali(iso) {
  const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  const j = gregorianToJalali(+m[1], +m[2], +m[3]);
  return fmtJalaliParts(j.jy, j.jm, j.jd);
}
// v2.34-JALALI: تقویم شمسی سفارشی — جای ورودی بومی تاریخ (میلادی/انگلیسی) در همه فرم‌ها؛ مقدار داخلی ISO می‌ماند و فقط نمایش/انتخاب شمسی است.
// Custom Jalali calendar: replaces the native (Gregorian/English) date inputs in every form; the internal ISO value stays, only display/picking is Jalali.
const JALALI_MONTHS_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
// مقدار ISO ورودی جلالی (خالی = '')؛ برای مهلت، 'YYYY-MM-DDTHH:mm'.
// Returns the ISO value of a Jalali input ('' when empty).
function jalaliInputISO(el) {
  if (!el) return '';
  if (el.dataset && el.dataset.iso !== undefined) return el.dataset.iso || '';
  return el.value || '';
}
// نمایش ورودی جلالی را از روی ISO می‌نویسد؛ silent=true رویداد change را نمی‌فرستد (برای prefill).
// Writes a Jalali input's display from its ISO value.
function setJalaliInput(el, iso, silent) {
  if (!el) return;
  iso = iso || '';
  el.dataset.iso = iso;
  if (!iso) { el.value = ''; }
  else if (el.dataset.withTime !== undefined && iso.length > 10) { el.value = fmtJalali(iso.slice(0, 10)) + ' ' + faNum(iso.slice(11)); }
  else { el.value = fmtJalali(iso.slice(0, 10)); }
  if (!silent) el.dispatchEvent(new Event('change', { bubbles: true }));
}
let _jalTarget = null, _jalY = 0, _jalM = 0;
// عنصر پاپ‌آپ را می‌سازد (یک‌بار).
// Builds the popup element (once).
function _jalPopEl() {
  let p = document.getElementById('jalaliPop');
  if (p) return p;
  p = document.createElement('div');
  p.id = 'jalaliPop';
  p.className = 'jal-pop';
  p.style.display = 'none';
  p.innerHTML = '<div class="jal-head"><button type="button" class="jal-prevy" title="سال قبل">«</button><button type="button" class="jal-prev" title="ماه قبل">‹</button><span class="jal-title"></span><button type="button" class="jal-next" title="ماه بعد">›</button><button type="button" class="jal-nexty" title="سال بعد">»</button></div>'
    + '<div class="jal-week"></div><div class="jal-grid"></div>'
    + '<div class="jal-time" style="display:none"><label>ساعت <input type="text" inputmode="numeric" class="jal-hour" maxlength="2"> : <input type="text" inputmode="numeric" class="jal-min" maxlength="2"></label></div>'
    + '<div class="jal-foot"><button type="button" class="jal-today">امروز</button><button type="button" class="jal-clear">پاک کردن</button></div>';
  document.body.appendChild(p);
  return p;
}
// ماهِ در حال نمایش را رندر می‌کند (عنوان، سرستون هفته از شنبه، روزها).
// Renders the month in view (title, week header from Saturday, days).
function _jalRender() {
  const p = _jalPopEl();
  p.querySelector('.jal-title').textContent = JALALI_MONTHS_FA[_jalM - 1] + ' ' + faNum(_jalY);
  p.querySelector('.jal-week').innerHTML = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].map(function (d) { return '<span class="jal-wd">' + d + '</span>'; }).join('');
  const g1 = jalaliToGregorian(_jalY, _jalM, 1);
  const firstDow = new Date(g1.gy, g1.gm - 1, g1.gd).getDay();
  const offset = (firstDow + 1) % 7;
  const days = jalaliMonthDays(_jalY, _jalM);
  const n = new Date();
  const today = gregorianToJalali(n.getFullYear(), n.getMonth() + 1, n.getDate());
  const cur = _jalTarget ? jalaliInputISO(_jalTarget) : '';
  let html = '';
  for (let i = 0; i < offset; i++) html += '<span class="jal-empty"></span>';
  for (let d = 1; d <= days; d++) {
    const iso = jalaliToISO(_jalY, _jalM, d);
    let cls = 'jal-day';
    if (today.jy === _jalY && today.jm === _jalM && today.jd === d) cls += ' jal-today-cell';
    if (cur && cur.slice(0, 10) === iso) cls += ' jal-sel';
    html += '<button type="button" class="' + cls + '" data-jd="' + d + '" data-iso="' + iso + '">' + faNum(d) + '</button>';
  }
  p.querySelector('.jal-grid').innerHTML = html;
  const withTime = !!(_jalTarget && _jalTarget.dataset.withTime !== undefined);
  p.querySelector('.jal-time').style.display = withTime ? '' : 'none';
}
// ساعت/دقیقه پاپ‌آپ را از مقدار فعلی ورودی می‌خواند (یا ۱۲:۰۰).
// Reads the popup time from the input's current value (or 12:00).
function _jalTimeFromTarget() {
  const cur = _jalTarget ? jalaliInputISO(_jalTarget) : '';
  const t = (cur && cur.length > 10) ? cur.slice(11) : '12:00';
  const parts = t.split(':');
  return { h: parts[0] || '12', m: parts[1] || '00' };
}
// پاپ‌آپ را برای ورودی داده‌شده باز می‌کند (روی ماهِ مقدار فعلی، یا ماه جاری).
// Opens the popup for the given input (on its current value's month, or this month).
function openJalaliPop(el) {
  if (!el) return;
  _jalTarget = el;
  let j = null;
  const iso = jalaliInputISO(el);
  if (iso) {
    const m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(iso);
    if (m) j = gregorianToJalali(+m[1], +m[2], +m[3]);
  }
  if (!j) { const n = new Date(); j = gregorianToJalali(n.getFullYear(), n.getMonth() + 1, n.getDate()); }
  _jalY = j.jy; _jalM = j.jm;
  _jalRender();
  const p = _jalPopEl();
  const t = _jalTimeFromTarget();
  const hEl = p.querySelector('.jal-hour'); if (hEl) hEl.value = t.h;
  const mEl = p.querySelector('.jal-min'); if (mEl) mEl.value = t.m;
  const r = el.getBoundingClientRect();
  p.style.display = 'block';
  const w = 304, h = 380;
  let left = Math.min(Math.max(8, r.left + window.scrollX), Math.max(8, window.innerWidth + window.scrollX - w - 8));
  let top = r.bottom + window.scrollY + 6;
  if (top + h > window.innerHeight + window.scrollY - 8) top = Math.max(8, r.top + window.scrollY - h - 6);
  p.style.left = left + 'px'; p.style.top = top + 'px';
}
// پاپ‌آپ را می‌بندد.
// Closes the popup.
function _jalClose() {
  const p = document.getElementById('jalaliPop');
  if (p) p.style.display = 'none';
  _jalTarget = null;
}
// ساعت/دقیقه انتخاب‌شده در پاپ‌آپ (دو رقم).
// The time picked in the popup (two digits).
function _jalPickedTime() {
  const p = document.getElementById('jalaliPop');
  const h = (p && p.querySelector('.jal-hour') ? p.querySelector('.jal-hour').value : '') || '12';
  const m = (p && p.querySelector('.jal-min') ? p.querySelector('.jal-min').value : '') || '00';
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}
// یک کلیک برای همه: بازکردن روی ورودی جلالی، دکمه‌های پاپ‌آپ، بستن با کلیک بیرون.
// One delegated click: open on a Jalali input, popup buttons, close on outside click.
document.addEventListener('click', function (ev) {
  const p = document.getElementById('jalaliPop');
  const t = ev.target;
  const insidePop = !!(p && t && t.closest && t.closest('#jalaliPop'));
  if (insidePop) {
    const day = t.closest('.jal-day');
    if (day && day.dataset.iso) {
      let iso = day.dataset.iso;
      if (_jalTarget && _jalTarget.dataset.withTime !== undefined) iso = iso + 'T' + _jalPickedTime();
      setJalaliInput(_jalTarget, iso);
      _jalClose();
      return;
    }
    if (t.closest('.jal-prev')) { _jalM--; if (_jalM < 1) { _jalM = 12; _jalY--; } _jalRender(); return; }
    if (t.closest('.jal-next')) { _jalM++; if (_jalM > 12) { _jalM = 1; _jalY++; } _jalRender(); return; }
    if (t.closest('.jal-prevy')) { _jalY--; _jalRender(); return; }
    if (t.closest('.jal-nexty')) { _jalY++; _jalRender(); return; }
    if (t.closest('.jal-today')) {
      const n = new Date(); const j = gregorianToJalali(n.getFullYear(), n.getMonth() + 1, n.getDate());
      let iso = jalaliToISO(j.jy, j.jm, j.jd);
      if (_jalTarget && _jalTarget.dataset.withTime !== undefined) iso = iso + 'T' + _jalPickedTime();
      setJalaliInput(_jalTarget, iso);
      _jalClose();
      return;
    }
    if (t.closest('.jal-clear')) { setJalaliInput(_jalTarget, ''); _jalClose(); return; }
    return;
  }
  const inp = (t && t.closest) ? t.closest('[data-jalali]') : null;
  if (inp) { openJalaliPop(inp); return; }
  if (p && p.style.display !== 'none') _jalClose();
});
document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') _jalClose(); });''')
# ۵-ج) هر ۸ ورودی تاریخ → text + data-jalali + readonly.
n += rep('work/template-v2.html',
'''          <input type="date" id="ticketDateFrom" title="از تاریخ">
          <input type="date" id="ticketDateTo" title="تا تاریخ">''',
'''          <input type="text" id="ticketDateFrom" title="از تاریخ" data-jalali readonly>
          <input type="text" id="ticketDateTo" title="تا تاریخ" data-jalali readonly>''')
n += rep('work/template-v2.html',
'''        <label class="ssl-contract-field" style="display:none">انقضای گواهی SSL<input type="date" id="sSslExpiry"></label>
        <label class="ssl-contract-field" style="display:none">شروع قرارداد<input type="date" id="sContractStart"></label>
        <label class="ssl-contract-field" style="display:none">اتمام قرارداد<input type="date" id="sContractEnd"></label> <!-- v2.21-SSL -->''',
'''        <label class="ssl-contract-field" style="display:none">انقضای گواهی SSL<input type="text" id="sSslExpiry" data-jalali readonly></label>
        <label class="ssl-contract-field" style="display:none">شروع قرارداد<input type="text" id="sContractStart" data-jalali readonly></label>
        <label class="ssl-contract-field" style="display:none">اتمام قرارداد<input type="text" id="sContractEnd" data-jalali readonly></label> <!-- v2.21-SSL -->''')
n += rep('work/template-v2.html',
'''    + '<label>مهلت حل <input type="datetime-local" id="tDetailDue" value="' + toLocalInput(t.slaResolveDue || '') + '" title="خالی = مهلت دسته"></label>''',
'''    + '<label>مهلت حل <input type="text" id="tDetailDue" data-jalali data-with-time readonly data-iso="' + toLocalInput(t.slaResolveDue || '') + '" value="' + (t.slaResolveDue ? (fmtJalali((t.slaResolveDue || '').slice(0, 10)) + ' ' + faNum((toLocalInput(t.slaResolveDue || '') || '').slice(11))) : '') + '" title="خالی = مهلت دسته"></label>''')
n += rep('work/template-v2.html',
'''    + '<label>از تاریخ</label><input type="date" id="absFrom" value="' + todayISO() + '">''',
'''    + '<label>از تاریخ</label><input type="text" id="absFrom" data-jalali readonly data-iso="' + todayISO() + '" value="' + fmtJalali(todayISO()) + '">''')
n += rep('work/template-v2.html',
'''    + '<label>تا تاریخ</label><input type="date" id="absTo" value="' + todayISO() + '">''',
'''    + '<label>تا تاریخ</label><input type="text" id="absTo" data-jalali readonly data-iso="' + todayISO() + '" value="' + fmtJalali(todayISO()) + '">''')
# ۵-د) محل‌های خواندن/نوشتن: prefill و listener فیلتر، ریست/prefill/ذخیره سرور، خواندن مهلت، ذخیره غیبت.
n += rep('work/template-v2.html',
'''  const df = document.getElementById('ticketDateFrom'); if (df) df.value = ticketDateFrom; /*v2.33-MGMT*/''',
'''  const df = document.getElementById('ticketDateFrom'); if (df) setJalaliInput(df, ticketDateFrom, true); /*v2.33-MGMT*/''')
n += rep('work/template-v2.html',
'''  const dt = document.getElementById('ticketDateTo'); if (dt) dt.value = ticketDateTo; /*v2.33-MGMT*/''',
'''  const dt = document.getElementById('ticketDateTo'); if (dt) setJalaliInput(dt, ticketDateTo, true); /*v2.33-MGMT*/''')
n += rep('work/template-v2.html',
'''  document.getElementById('ticketDateFrom').addEventListener('change', ev => { ticketDateFrom = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/''',
'''  document.getElementById('ticketDateFrom').addEventListener('change', ev => { ticketDateFrom = jalaliInputISO(ev.target); renderTicketList(); }); /*v2.33-MGMT*/''')
n += rep('work/template-v2.html',
'''  document.getElementById('ticketDateTo').addEventListener('change', ev => { ticketDateTo = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/''',
'''  document.getElementById('ticketDateTo').addEventListener('change', ev => { ticketDateTo = jalaliInputISO(ev.target); renderTicketList(); }); /*v2.33-MGMT*/''')
n += rep('work/template-v2.html',
'''  document.getElementById('sSslExpiry').value = ''; document.getElementById('sContractStart').value = ''; document.getElementById('sContractEnd').value = ''; /* v2.21-SSL */''',
'''  setJalaliInput(document.getElementById('sSslExpiry'), '', true); setJalaliInput(document.getElementById('sContractStart'), '', true); setJalaliInput(document.getElementById('sContractEnd'), '', true); /* v2.21-SSL */''')
n += rep('work/template-v2.html',
'''    document.getElementById('sSslExpiry').value = s.sslExpiry || ''; document.getElementById('sContractStart').value = s.contractStart || ''; document.getElementById('sContractEnd').value = s.contractEnd || '';''',
'''    setJalaliInput(document.getElementById('sSslExpiry'), s.sslExpiry || '', true); setJalaliInput(document.getElementById('sContractStart'), s.contractStart || '', true); setJalaliInput(document.getElementById('sContractEnd'), s.contractEnd || '', true);''')
n += rep('work/template-v2.html',
'''  rec.sslExpiry = document.getElementById('sSslExpiry').value || ''; rec.contractStart = document.getElementById('sContractStart').value || ''; rec.contractEnd = document.getElementById('sContractEnd').value || ''; /* v2.21-SSL */''',
'''  rec.sslExpiry = jalaliInputISO(document.getElementById('sSslExpiry')); rec.contractStart = jalaliInputISO(document.getElementById('sContractStart')); rec.contractEnd = jalaliInputISO(document.getElementById('sContractEnd')); /* v2.21-SSL */''')
n += rep('work/template-v2.html',
'''    const ndue = (document.getElementById('tDetailDue') || {}).value || '';''',
'''    const ndue = jalaliInputISO(document.getElementById('tDetailDue'));''')
n += rep('work/template-v2.html',
'''    const from = document.getElementById('absFrom').value;
    const to = document.getElementById('absTo').value;''',
'''    const from = jalaliInputISO(document.getElementById('absFrom'));
    const to = jalaliInputISO(document.getElementById('absTo'));''')

# ============ بامپ نسخه 2.33 -> 2.34 (مدل patch_v233_bump.py) ============
n += rep('work/template-v2.html', '<div class="side-ver">v2.33 • شبکه‌ای</div>', '<div class="side-ver">v2.34 • شبکه‌ای</div>')
n += rep('work/template-v2.html', 'شهرداری اراک — v2.33 • <span id="footStats">', 'شهرداری اراک — v2.34 • <span id="footStats">')
n += rep('work/template-v2.html', "const APP_VERSION = '2.33'; /*v2.33*/", "const APP_VERSION = '2.34'; /*v2.34*/")
n += rep('work/main.go', 'const appVersion = "2.33" /*v2.33*/', 'const appVersion = "2.34" /*v2.34*/')
n += rep('work/webserver_v221_test.go', 'if got.AppVersion != "2.33" { // v2.33: version bump', 'if got.AppVersion != "2.34" { // v2.34: version bump')
n += rep('work/webserver_v221_test.go', 't.Fatalf("health appVersion: want 2.33, got %q", got.AppVersion)', 't.Fatalf("health appVersion: want 2.34, got %q", got.AppVersion)')
n += rep('build_v2.py', "assert 'v2.33 • شبکه‌ای' in tpl  # v2.33", "assert 'v2.34 • شبکه‌ای' in tpl  # v2.34")
n += rep('build_v2.py', '''assert "const APP_VERSION = '2.33';" in tpl  # v2.33''', '''assert "const APP_VERSION = '2.34';" in tpl  # v2.34''')

# --- درایورها: فقط مقدارهای نسخه در خط‌های check( (مدل v2.33) ---
LITS = [
    ("'v2.33 • شبکه‌ای'", "'v2.34 • شبکه‌ای'"),
    ('"v2.33 • شبکه‌ای"', '"v2.34 • شبکه‌ای"'),
    ('APP_VERSION="2.33"', 'APP_VERSION="2.34"'),
    ("APP_VERSION='2.33'", "APP_VERSION='2.34'"),
    ("'v2.33'", "'v2.34'"),
    ('"v2.33"', '"v2.34"'),
    ("'2.33'", "'2.34'"),
    ('"2.33"', '"2.34"'),
]
changed = 0
for f in sorted((ROOT / 'driver').glob('check-v*.js')):
    lines = f.read_text(encoding='utf-8').splitlines(keepends=True)
    out = []
    for ln in lines:
        if 'check(' in ln and '2.33' in ln:
            new = ln
            for a, b in LITS:
                new = new.replace(a, b)
            if new != ln:
                changed += 1
            out.append(new)
        else:
            out.append(ln)
    f.write_text(''.join(out), encoding='utf-8')
print(f'driver assert lines changed: {changed}')

# --- ثبت بخش v234 در باتری ---
n += rep('run-v2.sh',
'''  TIMEOUT=1500 run_driver v233 check-v233.js "$DRIVER/profile-v233" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''',
'''  TIMEOUT=1500 run_driver v233 check-v233.js "$DRIVER/profile-v233" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.34: RD-OP-07b fix (sup-only AD Office/OU update), expert ticket
  # scope (own scope + assigned), AD-lock warning at user-form save.
  # Fresh server; the driver mutates the AD test user and creates one
  # app fixture user, so it must NOT share v233's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v234 check-v234.js "$DRIVER/profile-v234" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''')
n += rep('driver/run-section.sh',
'''    v232)       echo "check-v232.js profile-v232 1500 0" ;;''',
'''    v232)       echo "check-v232.js profile-v232 1500 0" ;;
    v234)       echo "check-v234.js profile-v234 1500 0" ;;''')

print(f'TOTAL replacements: {n} + drivers {changed} (marker v2.34)')
