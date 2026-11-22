#!/usr/bin/env python3
# patch_v233_go.py — v2.33 Go: کالکشن‌های مسیریابی + فیلدهای تازه AD + دفترچه سمت سرور + write-back.
# مارکر: v2.33-GO. Idempotent: جایگذاری فقط وقتی متن قدیمی هست و متن تازه نیست؛ اجرای دوم صفر OK می‌دهد.
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
fails = []

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if old not in t:
        print(f'FAIL {path}: anchor not found: {old[:90]!r}')
        fails.append(path)
        return 0
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:60]!r}')
    return 1

def rep_all(path, old, new, expect):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied (all)')
        return 0
    n = t.count(old)
    if n != expect:
        print(f'FAIL {path}: anchor count {n} != {expect}: {old[:80]!r}')
        fails.append(path)
        return 0
    p.write_text(t.replace(old, new), encoding='utf-8')
    print(f'OK {path}: all {n}x {old[:60]!r}')
    return n

# ---------- 1) main.go: فیلدهای تازه در هر دو struct وضعیت ----------
rep_all('work/main.go',
    '\tTicketCategories []json.RawMessage `json:"ticketCategories"`',
    '\tTicketCategories []json.RawMessage `json:"ticketCategories"`\n'
    '\tTicketPools      []json.RawMessage `json:"ticketPools"`      /*v2.33-ROUTE: گروه‌های پوشش چرخشی تیکت*/\n'
    '\tRoutingRules     []json.RawMessage `json:"routingRules"`     /*v2.33-ROUTE: قوانین ارجاع عمومی موضوع → مقصد*/\n'
    '\tAbsences         []json.RawMessage `json:"absences"`         /*v2.33-ROUTE: غیبت + جایگزین*/',
    2)
# ---------- 1b) main.go: روت write-back ----------
rep('work/main.go',
    'mux.HandleFunc("/api/ad/user/update", s.withCORS(s.handleADUserUpdate))',
    'mux.HandleFunc("/api/ad/user/update", s.withCORS(s.handleADUserUpdate))\n'
    '\tmux.HandleFunc("/api/ad/user/write-fields", s.withCORS(s.handleADWriteFields)) /*v2.33-WRITEBACK: write-back دوطرفه AD*/')

# ---------- 2) store.go ----------
rep('work/store.go',
    '\t"employmentTypes",          /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) */',
    '\t"employmentTypes",          /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) */\n'
    '\t"ticketPools", "routingRules", "absences", /*v2.33-ROUTE */')
rep('work/store.go',
    '\t\t"employmentTypes": st.EmploymentTypes,                        /*v2.30-EMPTYPE */',
    '\t\t"employmentTypes": st.EmploymentTypes,                        /*v2.30-EMPTYPE */\n'
    '\t\t"ticketPools": st.TicketPools, "routingRules": st.RoutingRules, "absences": st.Absences, /*v2.33-ROUTE */')
rep('work/store.go',
    '\tst.EmploymentTypes = lists["employmentTypes"] /*v2.30-EMPTYPE */',
    '\tst.EmploymentTypes = lists["employmentTypes"] /*v2.30-EMPTYPE */\n'
    '\tst.TicketPools = lists["ticketPools"]\n'
    '\tst.RoutingRules = lists["routingRules"]\n'
    '\tst.Absences = lists["absences"]')

# ---------- 3) records.go: per-record ----------
rep('work/records.go',
    '\tcase "ticketCategories":\n\t\ts.state.TicketCategories = set("ticketCategories", s.state.TicketCategories, rec.Data, rec.Deleted, rec.ID)',
    '\tcase "ticketCategories":\n\t\ts.state.TicketCategories = set("ticketCategories", s.state.TicketCategories, rec.Data, rec.Deleted, rec.ID)\n'
    '\tcase "ticketPools":\n\t\ts.state.TicketPools = set("ticketPools", s.state.TicketPools, rec.Data, rec.Deleted, rec.ID)\n'
    '\tcase "routingRules":\n\t\ts.state.RoutingRules = set("routingRules", s.state.RoutingRules, rec.Data, rec.Deleted, rec.ID)\n'
    '\tcase "absences":\n\t\ts.state.Absences = set("absences", s.state.Absences, rec.Data, rec.Deleted, rec.ID)')

# ---------- 4) ad_sync.go: DisplayOnly + کاتالوگ تازه ----------
rep('work/ad_sync.go',
    '\tSyncNA      bool   `json:"syncNA"` // no sync tick at all (link keys)',
    '\tSyncNA      bool   `json:"syncNA"` // no sync tick at all (link keys)\n'
    '\tDisplayOnly bool   `json:"displayOnly"` // v2.33: فقط نمایشی — همیشه از AD خوانده می‌شود، تیک سینک ندارد و دستی ویرایش نمی‌شود')
rep('work/ad_sync.go',
    '\t{Key: "distinguishedName", ADAttr: "distinguishedName", RecordField: "adDn", Fa: "DN", ShowDefault: true, SyncDefault: false, ShowLocked: true, SyncNA: true},\n}',
    '\t{Key: "distinguishedName", ADAttr: "distinguishedName", RecordField: "adDn", Fa: "DN", ShowDefault: true, SyncDefault: false, ShowLocked: true, SyncNA: true},\n'
    '\t{Key: "mobile", ADAttr: "mobile", RecordField: "mobile", Fa: "موبایل سازمانی", ShowDefault: true, SyncDefault: true},\n'
    '\t{Key: "ipPhone", ADAttr: "ipPhone", RecordField: "ipPhone", Fa: "تلفن وویپ (IP)", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "employeeID", ADAttr: "employeeID", RecordField: "employeeID", Fa: "کد پرسنلی", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "displayName", ADAttr: "displayName", RecordField: "displayName", Fa: "نام نمایشی", ShowDefault: true, SyncDefault: false},\n'
    '\t{Key: "description", ADAttr: "description", RecordField: "description", Fa: "توضیحات", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "userPrincipalName", ADAttr: "userPrincipalName", RecordField: "userPrincipalName", Fa: "نام کاربری کامل", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "manager", ADAttr: "manager", RecordField: "manager", Fa: "مدیر مستقیم", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "memberOf", ADAttr: "memberOf", RecordField: "memberOf", Fa: "گروه‌های AD", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "company", ADAttr: "company", RecordField: "company", Fa: "شرکت/سازمان", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "division", ADAttr: "division", RecordField: "division", Fa: "بخش", ShowDefault: false, SyncDefault: false},\n'
    '\t{Key: "whenCreated", ADAttr: "whenCreated", RecordField: "adWhenCreated", Fa: "تاریخ ساخت حساب", ShowDefault: true, SyncDefault: false, SyncNA: true, DisplayOnly: true},\n'
    '\t{Key: "lastLogon", ADAttr: "lastLogon", RecordField: "adLastLogon", Fa: "آخرین ورود", ShowDefault: true, SyncDefault: false, SyncNA: true, DisplayOnly: true},\n}')
rep('work/ad_sync.go',
    '\tcase "mail":\n\t\treturn p.Mail\n\t}\n\treturn ""',
    '\tcase "mail":\n\t\treturn p.Mail\n'
    '\tcase "mobile":\n\t\treturn p.Mobile\n'
    '\tcase "ipPhone":\n\t\treturn p.IpPhone\n'
    '\tcase "employeeID":\n\t\treturn p.EmployeeID\n'
    '\tcase "displayName":\n\t\treturn p.DisplayName\n'
    '\tcase "description":\n\t\treturn p.Description\n'
    '\tcase "userPrincipalName":\n\t\treturn p.UPN\n'
    '\tcase "manager":\n\t\treturn cnOfDN(p.Manager)\n'
    '\tcase "memberOf":\n\t\treturn strings.Join(p.MemberOf, "، ")\n'
    '\tcase "company":\n\t\treturn p.Company\n'
    '\tcase "division":\n\t\treturn p.Division\n'
    '\tcase "whenCreated":\n\t\treturn p.WhenCreated\n'
    '\tcase "lastLogon":\n\t\treturn p.LastLogon\n'
    '\t}\n\treturn ""')
rep('work/ad_sync.go',
    '\t\tfor _, d := range adSyncFieldCatalog {\n\t\t\tif d.RecordField == "" || d.SyncNA {\n\t\t\t\tcontinue\n\t\t\t}\n\t\t\tif !st.FieldShow[d.Key] || !st.FieldSync[d.Key] {\n\t\t\t\tcontinue\n\t\t\t}',
    '\t\tfor _, d := range adSyncFieldCatalog {\n\t\t\tif d.RecordField == "" {\n\t\t\t\tcontinue\n\t\t\t}\n'
    '\t\t\tif d.DisplayOnly {\n'
    '\t\t\t\t// v2.33: فیلد فقط‌نمایشی همیشه از AD خوانده می‌شود (دستی ویرایش نمی‌شود، پس تعارضی نیست)؛ فقط تیک «باشد» لازم است.\n'
    '\t\t\t\tif !st.FieldShow[d.Key] {\n\t\t\t\t\tcontinue\n\t\t\t\t}\n'
    '\t\t\t} else {\n'
    '\t\t\t\tif d.SyncNA {\n\t\t\t\t\tcontinue\n\t\t\t\t}\n'
    '\t\t\t\tif !st.FieldShow[d.Key] || !st.FieldSync[d.Key] {\n\t\t\t\t\tcontinue\n\t\t\t\t}\n'
    '\t\t\t\t// v2.33-WRITEBACK: فیلدی که در ۲۴ ساعت اخیر دستی به AD نوشته شده، سینک بازنویسی نمی‌کند — نوشتن دستی تازه‌تر برنده است.\n'
    '\t\t\t\tif wb, ok := rec["adWriteBackAt"].(map[string]any); ok {\n'
    '\t\t\t\t\tif ts, _ := wb[d.RecordField].(string); ts != "" {\n'
    '\t\t\t\t\t\tif tt, err := time.Parse(time.RFC3339, ts); err == nil && time.Since(tt) < 24*time.Hour {\n\t\t\t\t\t\t\tcontinue\n\t\t\t\t\t\t}\n'
    '\t\t\t\t\t}\n'
    '\t\t\t\t}\n'
    '\t\t\t}')
rep('work/ad_sync.go',
    '\t{Key: "adSam", Fa: "نام کاربری AD"},\n}',
    '\t{Key: "adSam", Fa: "نام کاربری AD"},\n'
    '\t{Key: "mobile", Fa: "موبایل سازمانی"},\n'
    '\t{Key: "ipPhone", Fa: "تلفن وویپ"},\n'
    '\t{Key: "employeeID", Fa: "کد پرسنلی"},\n'
    '\t{Key: "displayName", Fa: "نام نمایشی"},\n'
    '\t{Key: "description", Fa: "توضیحات"},\n'
    '\t{Key: "userPrincipalName", Fa: "نام کاربری کامل"},\n'
    '\t{Key: "company", Fa: "شرکت/سازمان"},\n'
    '\t{Key: "division", Fa: "بخش"},\n}')

# ---------- 5) ad_mgmt.go: فیلدهای تازه در adBulkPerson + واکشی ----------
rep('work/ad_mgmt.go',
    '\tMail        string `json:"mail"` /*v2.32-ADSYNC: mail was fetched but dropped */',
    '\tMail        string `json:"mail"` /*v2.32-ADSYNC: mail was fetched but dropped */\n'
    '\tMobile      string   `json:"mobile"`       /*v2.33: موبایل سازمانی*/\n'
    '\tIpPhone     string   `json:"ipPhone"`      /*v2.33: تلفن وویپ*/\n'
    '\tEmployeeID  string   `json:"employeeID"`   /*v2.33: کد پرسنلی*/\n'
    '\tDescription string   `json:"description"`  /*v2.33: توضیحات*/\n'
    '\tUPN         string   `json:"userPrincipalName"` /*v2.33: نام کاربری کامل*/\n'
    '\tManager     string   `json:"manager"`      /*v2.33: DN مدیر مستقیم*/\n'
    '\tMemberOf    []string `json:"memberOf"`     /*v2.33: گروه‌های AD (چندمقداری)*/\n'
    '\tCompany     string   `json:"company"`      /*v2.33: شرکت/سازمان*/\n'
    '\tDivision    string   `json:"division"`     /*v2.33: بخش*/\n'
    '\tWhenCreated string   `json:"whenCreated"`  /*v2.33: تاریخ ساخت حساب*/\n'
    '\tLastLogon   string   `json:"lastLogon"`    /*v2.33: آخرین ورود (ترجیحاً lastLogonTimestamp)*/')
rep('work/ad_mgmt.go',
    'attrs := []string{"cn", "displayName", "givenName", "sn", "sAMAccountName", "uid", "department", "physicalDeliveryOfficeName", "telephoneNumber", "title", "mail", "distinguishedName", "userAccountControl", "lockoutTime"}',
    'attrs := []string{"cn", "displayName", "givenName", "sn", "sAMAccountName", "uid", "department", "physicalDeliveryOfficeName", "telephoneNumber", "title", "mail", "distinguishedName", "userAccountControl", "lockoutTime", "mobile", "ipPhone", "employeeID", "description", "userPrincipalName", "manager", "memberOf", "company", "division", "whenCreated", "lastLogonTimestamp", "lastLogon"} /*v2.33: فیلدهای تازه AD*/')
rep('work/ad_mgmt.go',
    '\t\t\tMail:       e.GetAttributeValue("mail"), /*v2.32-ADSYNC*/',
    '\t\t\tMail:       e.GetAttributeValue("mail"), /*v2.32-ADSYNC*/\n'
    '\t\t\tMobile:     e.GetAttributeValue("mobile"),\n'
    '\t\t\tIpPhone:    e.GetAttributeValue("ipPhone"),\n'
    '\t\t\tEmployeeID: e.GetAttributeValue("employeeID"),\n'
    '\t\t\tDescription: e.GetAttributeValue("description"),\n'
    '\t\t\tUPN:        e.GetAttributeValue("userPrincipalName"),\n'
    '\t\t\tManager:    e.GetAttributeValue("manager"),\n'
    '\t\t\tMemberOf:   e.GetAttributeValues("memberOf"),\n'
    '\t\t\tCompany:    e.GetAttributeValue("company"),\n'
    '\t\t\tDivision:   e.GetAttributeValue("division"),\n'
    '\t\t\tWhenCreated: adGeneralizedTimeToISO(e.GetAttributeValue("whenCreated")),\n'
    '\t\t\tLastLogon:   adLastLogonISO(e),')
rep('work/ad_mgmt.go',
    '\tMail        string `json:"mail"`\n\tOU          string `json:"ou"`',
    '\tMail        string `json:"mail"`\n'
    '\tMobile      string   `json:"mobile"`       /*v2.33*/\n'
    '\tIpPhone     string   `json:"ipPhone"`      /*v2.33*/\n'
    '\tEmployeeID  string   `json:"employeeID"`   /*v2.33*/\n'
    '\tDescription string   `json:"description"`  /*v2.33*/\n'
    '\tUPN         string   `json:"userPrincipalName"` /*v2.33*/\n'
    '\tManager     string   `json:"manager"`      /*v2.33*/\n'
    '\tMemberOf    []string `json:"memberOf"`     /*v2.33*/\n'
    '\tCompany     string   `json:"company"`      /*v2.33*/\n'
    '\tDivision    string   `json:"division"`     /*v2.33*/\n'
    '\tWhenCreated string   `json:"whenCreated"`  /*v2.33*/\n'
    '\tLastLogon   string   `json:"lastLogon"`    /*v2.33*/\n'
    '\tOU          string `json:"ou"`')
rep('work/ad_mgmt.go',
    '[]string{"cn", "displayName", "givenName", "sn", "department", "physicalDeliveryOfficeName", "telephoneNumber", "distinguishedName", "sAMAccountName", "mail"},',
    '[]string{"cn", "displayName", "givenName", "sn", "department", "physicalDeliveryOfficeName", "telephoneNumber", "distinguishedName", "sAMAccountName", "mail", "mobile", "ipPhone", "employeeID", "description", "userPrincipalName", "manager", "memberOf", "company", "division", "whenCreated", "lastLogonTimestamp", "lastLogon"}, /*v2.33: فیلدهای تازه AD*/')
rep('work/ad_mgmt.go',
    '\t\tMail:        e.GetAttributeValue("mail"),',
    '\t\tMail:        e.GetAttributeValue("mail"),\n'
    '\t\tMobile:      e.GetAttributeValue("mobile"),\n'
    '\t\tIpPhone:     e.GetAttributeValue("ipPhone"),\n'
    '\t\tEmployeeID:  e.GetAttributeValue("employeeID"),\n'
    '\t\tDescription: e.GetAttributeValue("description"),\n'
    '\t\tUPN:         e.GetAttributeValue("userPrincipalName"),\n'
    '\t\tManager:     e.GetAttributeValue("manager"),\n'
    '\t\tMemberOf:    e.GetAttributeValues("memberOf"),\n'
    '\t\tCompany:     e.GetAttributeValue("company"),\n'
    '\t\tDivision:    e.GetAttributeValue("division"),\n'
    '\t\tWhenCreated: adGeneralizedTimeToISO(e.GetAttributeValue("whenCreated")),\n'
    '\t\tLastLogon:   adLastLogonISO(e),')

# ---------- 6) records.go: دفترچه سمت سرور ----------
rep('work/records.go',
    'type directoryEntry struct {\n\tName          string `json:"name"`\n\tUnit          string `json:"unit"`\n\tInternalPhone string `json:"internalPhone"`',
    'type directoryEntry struct {\n\tName          string `json:"name"`\n\tUnit          string `json:"unit"`\n\tInternalPhone string `json:"internalPhone"`\n'
    '\tMobile        string `json:"mobile,omitempty"`         /*v2.33: موبایل سازمانی (عمومی)*/\n'
    '\tMobilePersonal string `json:"mobilePersonal,omitempty"` /*v2.33: موبایل شخصی (فقط با توکن)*/')
rep('work/records.go',
    '\tif r.Method != http.MethodGet {\n\t\thttp.Error(w, "method not allowed", http.StatusMethodNotAllowed)\n\t\treturn\n\t}\n\ts.mu.RLock()\n\tdefer s.mu.RUnlock()\n\t// Resolve post names for display.',
    '\tif r.Method != http.MethodGet {\n\t\thttp.Error(w, "method not allowed", http.StatusMethodNotAllowed)\n\t\treturn\n\t}\n'
    '\t// v2.33-DIRECTORY: جست‌وجوی سمت سرور (q) + توکن اختیاری برای موبایل شخصی.\n'
    '\tq := dirNormalizeQuery(r.URL.Query().Get("q"))\n'
    '\ttok := r.URL.Query().Get("token")\n'
    '\tif tok == "" {\n'
    '\t\tif ah := r.Header.Get("Authorization"); strings.HasPrefix(ah, "Bearer ") {\n'
    '\t\t\ttok = strings.TrimPrefix(ah, "Bearer ")\n'
    '\t\t}\n'
    '\t}\n'
    '\ts.mu.RLock()\n'
    '\tdefer s.mu.RUnlock()\n'
    '\tauthed := tok != "" && s.checkAllowed(tok, s.clientIP(r)) /* هر نشست معتبر: موبایل شخصی دیده می‌شود */\n'
    '\t// Resolve post names for display.')
rep('work/records.go',
    '\t\t\tInternalPhone string `json:"internalPhone"`\n\t\t\tOffice        string `json:"office"`',
    '\t\t\tInternalPhone string `json:"internalPhone"`\n'
    '\t\t\tMobile        string `json:"mobile"`         /*v2.33*/\n'
    '\t\t\tMobilePersonal string `json:"mobilePersonal"` /*v2.33: فقط-سامانه*/\n'
    '\t\t\tOffice        string `json:"office"`')
rep('work/records.go',
    '\t\tout = append(out, directoryEntry{\n\t\t\tName: name, Unit: u.Unit, InternalPhone: u.InternalPhone,\n\t\t\tOffice: u.Office, OrgTitle: u.OrgTitle, Post: post,\n\t\t})',
    '\t\tmp := ""\n\t\tif authed {\n\t\t\tmp = u.MobilePersonal\n\t\t}\n'
    '\t\tout = append(out, directoryEntry{\n\t\t\tName: name, Unit: u.Unit, InternalPhone: u.InternalPhone,\n\t\t\tMobile: u.Mobile, MobilePersonal: mp,\n\t\t\tOffice: u.Office, OrgTitle: u.OrgTitle, Post: post,\n\t\t})')
rep('work/records.go',
    '\tsort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })\n\tw.Header().Set("Content-Type", "application/json; charset=utf-8")\n\t_ = json.NewEncoder(w).Encode(map[string]any{\n\t\t"ok": true, "count": len(out), "generatedAt": time.Now().Format(time.RFC3339),\n\t\t"entries": out,\n\t})',
    '\t// v2.33-DIRECTORY: بدون q (یا کمتر از ۳ حرف) هیچ ردیفی برنمی‌گردد؛ جست‌وجو فقط روی نام/واحد/محل/سمت است — شماره‌ها قابل جست‌وجو نیستند (بدون جست‌وجوی معکوس).\n'
    '\ttruncated := false\n'
    '\tif len([]rune(q)) < 3 {\n'
    '\t\tout = []directoryEntry{}\n'
    '\t} else {\n'
    '\t\tfiltered := make([]directoryEntry, 0, len(out))\n'
    '\t\tfor _, e := range out {\n'
    '\t\t\thay := dirNormalizeQuery(e.Name + " " + e.Unit + " " + e.Office + " " + e.OrgTitle + " " + e.Post)\n'
    '\t\t\tif strings.Contains(hay, q) {\n'
    '\t\t\t\tfiltered = append(filtered, e)\n'
    '\t\t\t}\n'
    '\t\t}\n'
    '\t\t// مرتب‌سازی هوشمند: تطابق ابتدای نام اول، بعد بقیه (هر گروه الفبایی).\n'
    '\t\tsort.SliceStable(filtered, func(i, j int) bool {\n'
    '\t\t\tpi := strings.HasPrefix(dirNormalizeQuery(filtered[i].Name), q)\n'
    '\t\t\tpj := strings.HasPrefix(dirNormalizeQuery(filtered[j].Name), q)\n'
    '\t\t\tif pi != pj {\n'
    '\t\t\t\treturn pi\n'
    '\t\t\t}\n'
    '\t\t\treturn filtered[i].Name < filtered[j].Name\n'
    '\t\t})\n'
    '\t\tif len(filtered) > 50 {\n'
    '\t\t\tfiltered = filtered[:50]\n'
    '\t\t\ttruncated = true\n'
    '\t\t}\n'
    '\t\tout = filtered\n'
    '\t}\n'
    '\tw.Header().Set("Content-Type", "application/json; charset=utf-8")\n'
    '\t_ = json.NewEncoder(w).Encode(map[string]any{\n'
    '\t\t"ok": true, "count": len(out), "truncated": truncated, "minQuery": 3, "generatedAt": time.Now().Format(time.RFC3339),\n'
    '\t\t"entries": out,\n'
    '\t})')

# ---------- 7) records.go: هلپر نرمال‌سازی پرس‌وجوی دفترچه ----------
rep('work/records.go',
    '// هندلر دفترچه تلفن (فهرست پرسنل).\n// Handler: phone directory (personnel list).',
    '// dirNormalizeQuery نرمال‌سازی پرس‌وجوی دفترچه تلفن: ی/ک عربی → فارسی، نیم‌فاصله حذف، اعداد فارسی/عربی → لاتین، فاصله‌های اضافه جمع می‌شوند.\n'
    '// Directory query normalization: Arabic yeh/kaf -> Persian, ZWNJ dropped, Persian/Arabic digits -> Latin.\n'
    'func dirNormalizeQuery(s string) string {\n'
    '\tr := strings.NewReplacer("ي", "ی", "ك", "ک", "‌", "").Replace(s)\n'
    '\tvar b strings.Builder\n'
    '\tfor _, ch := range r {\n'
    '\t\tswitch {\n'
    '\t\tcase ch >= \'۰\' && ch <= \'۹\':\n'
    '\t\t\tb.WriteRune(\'0\' + (ch - \'۰\'))\n'
    '\t\tcase ch >= \'٠\' && ch <= \'٩\':\n'
    '\t\t\tb.WriteRune(\'0\' + (ch - \'٠\'))\n'
    '\t\tdefault:\n'
    '\t\t\tb.WriteRune(ch)\n'
    '\t\t}\n'
    '\t}\n'
    '\treturn strings.Join(strings.Fields(b.String()), " ")\n'
    '}\n\n'
    '// هندلر دفترچه تلفن (فهرست پرسنل).\n// Handler: phone directory (personnel list).')

if fails:
    print('FAILED:', fails)
    sys.exit(1)
print('patch_v233_go part1 OK (marker v2.33-GO)')
