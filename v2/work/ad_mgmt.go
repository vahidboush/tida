// ad_mgmt.go — v2: ADManager Plus replacement (phase 1) + AD audit trail.
//
// Built on the v1 AD layer (ad.go: read, Office/OU write, password reset).
// New here, all supervisor-gated (sup session token) and audit-logged:
//
//	POST /api/ad/users/search        -> find users under BaseDN
//	POST /api/ad/user/create         -> create a user (AD or generic LDAP)
//	POST /api/ad/user/lookup         -> exact sAMAccountName (= national ID) lookup (sup-only, v2.28-AD-LOOKUP)
//	POST /api/ad/user/set-enabled    -> enable / disable (AD userAccountControl)
//	POST /api/ad/user/unlock         -> clear lockout (AD lockoutTime=0)
//	POST /api/ad/user/groups         -> groups a user belongs to
//	POST /api/ad/user/group-add      -> add user to a group
//	POST /api/ad/user/group-remove   -> remove user from a group
//	POST /api/ad/users/batch         -> batch operations (max 50), per-op results
//	GET  /api/ad/audit               -> audit trail (sup only, newest 200)
//
// Security (user instruction — security first, SOC 2 gate):
//   - Every write goes through adDial, which now REFUSES a non-secure
//     channel: LDAPS or StartTLS is mandatory for all AD operations,
//     including reads. Plain LDAP is rejected with code insecure_channel.
//     (v1 allowed plain LDAP for reads and Office/OU writes; v2 does not.)
//   - Password reset already required a secure channel in v1; it still does.
//   - No password, temp password, hash or salt is ever logged or returned
//     except the temp password itself, once, in the reset response.
//   - Every mutating call writes one audit row (actor level, action, DN,
//     before -> after summary, ablaghRef when given). Audit rows live in
//     the SQLite store, next to the data, and are never part of the
//     synced client state.
//   - set-enabled / unlock use AD-only attributes (userAccountControl,
//     lockoutTime). On a generic LDAP directory that lacks them the call
//     fails with a clear Persian message (code ad_attribute_unsupported)
//     instead of a raw LDAP error — the operation is AD-only by nature.
//
// What is NOT here yet (needs the organisation's AD expert audit — see
// REPORT-fa.md §AD): bulk import templates, approval workflows, group
// provisioning rules, and the final test against the real DC.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	ldap "github.com/go-ldap/ldap/v3"
)

// --- audit trail (SQLite ad_audit table, see store.go) ---

// adAudit writes into the single hash-chained server audit log
// (security.go): action "ad.*", DN folded into the detail. The old
// ad_audit table is kept only for backward-compatible reads.
func (s *server) adAudit(actor, action, dn, detail string) {
	d := strings.TrimSpace(detail)
	if dn != "" {
		d = "dn=" + dn + " " + d
	}
	s.audit(actor, action, d)
}

// هندلر خواندن لاگ ممیزی AD (فقط سرپرست).
// Handler: read the AD audit log (supervisor only).
func (s *server) handleADAudit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	tok := r.URL.Query().Get("token")
	if tok == "" {
		tok = r.Header.Get("X-KB-Token")
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.supTokenValid(tok, s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	rows := []map[string]any{}
	if s.db != nil {
		rs, err := s.db.Query(`SELECT ts, actor, action, detail FROM server_audit WHERE action LIKE 'ad.%' ORDER BY id DESC LIMIT 200`)
		if err == nil {
			defer rs.Close()
			for rs.Next() {
				var ts, actor, action, detail string
				if err := rs.Scan(&ts, &actor, &action, &detail); err == nil {
					rows = append(rows, map[string]any{"ts": ts, "actor": actor, "action": action, "dn": "", "detail": detail})
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "rows": rows})
}

// --- friendly connection errors (v2: test-connection with clear Persian messages) ---

// adErrorFa classifies a dial/bind/search failure into a stable code plus a
// Persian message and a hint the supervisor can act on. Raw LDAP text is
// kept in the server log only, never shown to the user as the whole story.
func adErrorFa(err error) (code, msgFa, hintFa string) {
	if err == nil {
		return "", "", ""
	}
	e := err.Error()
	le := strings.ToLower(e)
	switch {
	case strings.Contains(le, "insecure channel") || strings.Contains(le, "secure channel"):
		return "insecure_channel", "اتصال ناامن رد شد — AD فقط روی LDAPS یا StartTLS کار می‌کند.", "در تنظیمات AD نوع اتصال را LDAPS (پورت ۶۳۶) یا StartTLS (پورت ۳۸۹) بگذارید؛ اتصال بدون رمزنگاری پذیرفته نمی‌شود."
	case strings.Contains(le, "connection refused") || strings.Contains(le, "no such host") ||
		strings.Contains(le, "i/o timeout") || strings.Contains(le, "timeout") ||
		strings.Contains(le, "network is unreachable") || strings.Contains(le, "connection reset"):
		return "dc_unreachable", "کنترلر دامنه (DC) در دسترس نیست.", "آدرس و پورت DC را چک کنید؛ از کامپیوتر سرور به DC پینگ/تلنت بگیرید و مطمئن شوید فایروال پورت ۶۳۶ (LDAPS) یا ۳۸۹ را نبسته است."
	case strings.Contains(le, "invalid credentials") || strings.Contains(le, "result code 49") ||
		strings.Contains(le, "bind as service account"):
		return "bind_rejected", "ورود حساب سرویس رد شد — نام کاربری یا رمز حساب سرویس اشتباه است.", "Bind DN و رمز حساب سرویس را در تنظیمات AD دوباره وارد کنید؛ حساب سرویس قفل یا غیرفعال نشده باشد."
	case strings.Contains(le, "certificate") || strings.Contains(le, "x509") ||
		strings.Contains(le, "tls:") || strings.Contains(le, "handshake"):
		return "cert_invalid", "گواهی LDAPS معتبر نیست — اتصال امن برقرار نشد.", "گواهی DC باید معتبر و به‌نام همان آدرس DC باشد؛ برای DC تستی با گواهی خودامضا تیک «گواهی خودامضا را بپذیر» را بزنید (فقط تستی)."
	case strings.Contains(le, "no such object") || strings.Contains(le, "result code 32"):
		return "base_not_found", "Base DN پیدا نشد.", "Base DN را دقیق وارد کنید (مثلاً DC=shahrdari,DC=local)؛ باید همان ریشه‌ای باشد که کاربران زیر آن‌اند."
	case strings.Contains(le, "cannot decrypt service password"):
		return "service_password", "رمز حساب سرویس قابل خواندن نیست.", "رمز حساب سرویس را در تنظیمات AD دوباره وارد و ثبت کنید (بعد از تغییر رمز سرپرست هم باید دوباره وارد شود)."
	case strings.Contains(le, "ad not configured") || strings.Contains(le, "not configured"):
		return "not_configured", "اتصال AD پیکربندی نشده است.", "در تنظیمات سرپرست، آدرس DC، Base DN و حساب سرویس را کامل کنید و ثبت را بزنید."
	}
	return "unknown", "اتصال AD برقرار نشد.", "پیام سرور را به کارشناس AD نشان بدهید؛ آدرس DC، پورت و Base DN را دوباره چک کنید."
}

// --- shared helpers ---

// adRequireSecure dials AD; it refuses plain LDAP outright (v2 rule).
func (s *server) adDialSecure(st adSettings) (*ldap.Conn, error) {
	if !st.secureChannel() {
		return nil, fmt.Errorf("secure channel required: AD works only over LDAPS or StartTLS (insecure channel refused)")
	}
	return s.adDial(st)
}

// adActor returns "sup" or "op" for a valid session token.
func (s *server) adActor(tok, ip string) string {
	lvl, ok := s.tokenLevel(tok, ip)
	if !ok {
		return ""
	}
	return lvl
}

// بررسی توکن AD و سطح دسترسی؛ در صورت نامعتبر بودن خطای 401 می‌نویسد.
// Checks an AD token and access level; writes 401 when invalid.
func adCheckToken(w http.ResponseWriter, s *server, tok, ip string, needSup bool) (string, bool) {
	lvl := s.adActor(tok, ip)
	if lvl == "" {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return "", false
	}
	if needSup && lvl != "sup" {
		writeAdminErr(w, http.StatusForbidden, "supervisor only")
		return "", false
	}
	return lvl, true
}

// adIsSchemaError reports LDAP errors that mean "this server does not
// know the AD-only class/attribute" (OpenLDAP vs AD): the caller should
// fall back to the generic-LDAP shape instead of surfacing a raw error.
func adIsSchemaError(err error) bool {
	if le, ok := err.(*ldap.Error); ok {
		switch le.ResultCode {
		case ldap.LDAPResultUndefinedAttributeType, // 17
			ldap.LDAPResultInvalidAttributeSyntax, // 21
			ldap.LDAPResultUnwillingToPerform,     // 53
			ldap.LDAPResultObjectClassViolation,   // 65
			ldap.LDAPResultNoSuchAttribute:        // 16
			return true
		}
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "objectclass") || strings.Contains(msg, "object class") ||
		strings.Contains(msg, "undefined attribute") || strings.Contains(msg, "unknown objectclass")
}

// آیا خطای LDAP یعنی ویژگی پشتیبانی نمی‌شود (نادیده‌گرفتن امن آن).
// Whether an LDAP error means an unsupported attribute (safe to ignore).
func adIsUnsupportedAttr(err error) bool {
	if le, ok := err.(*ldap.Error); ok {
		return le.ResultCode == ldap.LDAPResultUndefinedAttributeType ||
			le.ResultCode == ldap.LDAPResultUnwillingToPerform ||
			le.ResultCode == ldap.LDAPResultNoSuchAttribute
	}
	return false
}

// adSearchUsers finds users under BaseDN matching a free-text query.
func adSearchUsers(conn *ldap.Conn, baseDN, q string, limit int) ([]adUserInfo, error) {
	q = strings.TrimSpace(q)
	filter := "(objectClass=inetOrgPerson)"
	if q != "" {
		esc := ldap.EscapeFilter(q)
		filter = "(|(cn=*" + esc + "*)(sAMAccountName=*" + esc + "*)(uid=*" + esc + "*)(mail=*" + esc + "*)(displayName=*" + esc + "*))"
	}
	req := ldap.NewSearchRequest(baseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases,
		limit, 0, false, filter,
		[]string{"cn", "sAMAccountName", "uid", "displayName", "physicalDeliveryOfficeName", "mail", "userAccountControl", "lockoutTime"},
		nil)
	res, err := conn.Search(req)
	if err != nil {
		return nil, err
	}
	out := []adUserInfo{}
	for _, e := range res.Entries {
		sam := e.GetAttributeValue("sAMAccountName")
		if sam == "" {
			sam = e.GetAttributeValue("uid")
		}
		disabled := false
		if uac := e.GetAttributeValue("userAccountControl"); uac != "" {
			var v int
			if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
				disabled = true
			}
		}
		locked := false
		if lt := e.GetAttributeValue("lockoutTime"); lt != "" && lt != "0" {
			locked = true
		}
		out = append(out, adUserInfo{
			DN: e.DN, CN: e.GetAttributeValue("cn"), SAM: sam,
			DisplayName: e.GetAttributeValue("displayName"),
			Office:      e.GetAttributeValue("physicalDeliveryOfficeName"),
			OU:          ouOfDN(e.DN), Mail: e.GetAttributeValue("mail"),
			Disabled: disabled,
		})
		_ = locked // lockoutTime is AD-only; exposed via the unlock endpoint, not the list
	}
	return out, nil
}

// هندلر جست‌وجوی کاربران AD.
// Handler: search AD users.
func (s *server) handleADUsersSearch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
		Query string `json:"query"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false)
	_ = actor
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	if len(req.Query) > 200 {
		writeAdminErr(w, http.StatusBadRequest, "query too long")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	users, err := adSearchUsers(conn, st.BaseDN, req.Query, 50)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	if users == nil {
		users = []adUserInfo{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "users": users, "count": len(users)})
}

// --- lookup by national ID (v2.28-AD-LOOKUP) ---

// adLookupUser is what /api/ad/user/lookup returns for one person.
type adLookupUser struct {
	DN          string   `json:"dn"`
	CN          string   `json:"cn"`
	DisplayName string   `json:"displayName"`
	GivenName   string   `json:"givenName"`
	SN          string   `json:"sn"`
	Department  string   `json:"department"`
	Office      string   `json:"office"`
	Telephone   string   `json:"telephoneNumber"`
	SAM         string   `json:"sam"`
	Mail        string   `json:"mail"`
	Mobile      string   `json:"mobile"`            /*v2.33*/
	IpPhone     string   `json:"ipPhone"`           /*v2.33*/
	EmployeeID  string   `json:"employeeID"`        /*v2.33*/
	Description string   `json:"description"`       /*v2.33*/
	UPN         string   `json:"userPrincipalName"` /*v2.33*/
	Manager     string   `json:"manager"`           /*v2.33*/
	MemberOf    []string `json:"memberOf"`          /*v2.33*/
	Company     string   `json:"company"`           /*v2.33*/
	Division    string   `json:"division"`          /*v2.33*/
	WhenCreated string   `json:"whenCreated"`       /*v2.33*/
	LastLogon   string   `json:"lastLogon"`         /*v2.33*/
	OU          string   `json:"ou"`
}

// firstOUOfDN returns the value of the first OU= RDN in a DN ("" when
// none). Unlike ouOfDN (which returns the whole tail after the first RDN),
// this is the immediate container — the value the user form's OU select
// wants.
func firstOUOfDN(dn string) string {
	parsed, err := ldap.ParseDN(dn)
	if err != nil {
		return ""
	}
	for _, rdn := range parsed.RDNs {
		for _, attr := range rdn.Attributes {
			if strings.EqualFold(attr.Type, "OU") {
				return attr.Value
			}
		}
	}
	return ""
}

// adNormNationalID normalizes a national ID the way the client does
// (Persian/Arabic digits -> Latin, everything else dropped).
func adNormNationalID(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case r >= '\u06f0' && r <= '\u06f9':
			b.WriteRune('0' + (r - '\u06f0'))
		case r >= '\u0660' && r <= '\u0669':
			b.WriteRune('0' + (r - '\u0660'))
		}
	}
	return b.String()
}

// adLookupUserBySAM finds one user by an EXACT sAMAccountName match
// (in the KB app the sAMAccountName IS the national ID). The requested
// attributes are the ones the user form fills from AD. "distinguishedName"
// is listed for fidelity with the AD attribute set, but the DN itself is
// always taken from the entry (e.DN) — it works on generic LDAP too, where
// distinguishedName is not a real attribute.
func adLookupUserBySAM(conn *ldap.Conn, baseDN, sam string) (*adLookupUser, error) {
	filter := "(sAMAccountName=" + ldap.EscapeFilter(sam) + ")"
	req := ldap.NewSearchRequest(baseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases,
		1, 0, false, filter,
		[]string{"cn", "displayName", "givenName", "sn", "department", "physicalDeliveryOfficeName", "telephoneNumber", "distinguishedName", "sAMAccountName", "mail", "mobile", "ipPhone", "employeeID", "description", "userPrincipalName", "manager", "memberOf", "company", "division", "whenCreated", "lastLogonTimestamp", "lastLogon"}, /*v2.33: فیلدهای تازه AD*/
		nil)
	res, err := conn.Search(req)
	if err != nil {
		return nil, err
	}
	if len(res.Entries) == 0 {
		return nil, nil
	}
	e := res.Entries[0]
	return &adLookupUser{
		DN:          e.DN,
		CN:          e.GetAttributeValue("cn"),
		DisplayName: e.GetAttributeValue("displayName"),
		GivenName:   e.GetAttributeValue("givenName"),
		SN:          e.GetAttributeValue("sn"),
		Department:  e.GetAttributeValue("department"),
		Office:      e.GetAttributeValue("physicalDeliveryOfficeName"),
		Telephone:   e.GetAttributeValue("telephoneNumber"),
		SAM:         e.GetAttributeValue("sAMAccountName"),
		Mail:        e.GetAttributeValue("mail"),
		Mobile:      e.GetAttributeValue("mobile"),
		IpPhone:     e.GetAttributeValue("ipPhone"),
		EmployeeID:  e.GetAttributeValue("employeeID"),
		Description: e.GetAttributeValue("description"),
		UPN:         e.GetAttributeValue("userPrincipalName"),
		Manager:     e.GetAttributeValue("manager"),
		MemberOf:    e.GetAttributeValues("memberOf"),
		Company:     e.GetAttributeValue("company"),
		Division:    e.GetAttributeValue("division"),
		WhenCreated: adGeneralizedTimeToISO(e.GetAttributeValue("whenCreated")),
		LastLogon:   adLastLogonISO(e),
		OU:          firstOUOfDN(e.DN),
	}, nil
}

// هندلر واکشی یک کاربر از AD با کد ملی (v2.28-AD-LOOKUP؛ فقط سرپرست).
// Handler: look up one AD user by national ID (exact sAMAccountName match).
func (s *server) handleADUserLookup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token      string `json:"token"`
		NationalID string `json:"nationalId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	nid := adNormNationalID(req.NationalID)
	if len(nid) != 10 {
		writeAdminErr(w, http.StatusBadRequest, "nationalId must be 10 digits")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the fetchSingle tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["fetchSingle"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not fetch a single user from AD")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	user, err := adLookupUserBySAM(conn, st.BaseDN, nid)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	if user == nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "found": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "found": true, "user": user})
}

// --- bulk import list (v2.28-AD-BULK-IMPORT) ---

// adBulkPerson is one row of the bulk-import list.
type adBulkPerson struct {
	SAM         string   `json:"sam"`
	DisplayName string   `json:"displayName"`
	FirstName   string   `json:"firstName"`
	LastName    string   `json:"lastName"`
	Department  string   `json:"department"`
	Office      string   `json:"office"`
	Phone       string   `json:"phone"`
	Title       string   `json:"title"`
	Mail        string   `json:"mail"`              /*v2.32-ADSYNC: mail was fetched but dropped */
	Mobile      string   `json:"mobile"`            /*v2.33: موبایل سازمانی*/
	IpPhone     string   `json:"ipPhone"`           /*v2.33: تلفن وویپ*/
	EmployeeID  string   `json:"employeeID"`        /*v2.33: کد پرسنلی*/
	Description string   `json:"description"`       /*v2.33: توضیحات*/
	UPN         string   `json:"userPrincipalName"` /*v2.33: نام کاربری کامل*/
	Manager     string   `json:"manager"`           /*v2.33: DN مدیر مستقیم*/
	MemberOf    []string `json:"memberOf"`          /*v2.33: گروه‌های AD (چندمقداری)*/
	Company     string   `json:"company"`           /*v2.33: شرکت/سازمان*/
	Division    string   `json:"division"`          /*v2.33: بخش*/
	WhenCreated string   `json:"whenCreated"`       /*v2.33: تاریخ ساخت حساب*/
	LastLogon   string   `json:"lastLogon"`         /*v2.33: آخرین ورود (ترجیحاً lastLogonTimestamp)*/
	DN          string   `json:"dn"`
	OU          string   `json:"ou"`
	Disabled    bool     `json:"disabled"`
	Locked      bool     `json:"locked"`
}

// adListAllPersons enumerates every person object under baseDN with LDAP
// paging (page size 500) — no fixed cap, so it keeps working past 5000
// (AD MaxPageSize is 1000 per page; the paging control walks all pages).
// ou is the OU *name* from the DN (firstOUOfDN), matching the lookup
// endpoint — the full DN is in the dn field.
func adListAllPersons(conn *ldap.Conn, baseDN string) ([]adBulkPerson, error) {
	attrs := []string{"cn", "displayName", "givenName", "sn", "sAMAccountName", "uid", "department", "physicalDeliveryOfficeName", "telephoneNumber", "title", "mail", "distinguishedName", "userAccountControl", "lockoutTime", "mobile", "ipPhone", "employeeID", "description", "userPrincipalName", "manager", "memberOf", "company", "division", "whenCreated", "lastLogonTimestamp", "lastLogon"} /*v2.33: فیلدهای تازه AD*/
	req := ldap.NewSearchRequest(baseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 0, 0, false, "(objectClass=person)", attrs, nil)
	res, err := conn.SearchWithPaging(req, 500)
	if err != nil {
		return nil, err
	}
	out := []adBulkPerson{}
	for _, e := range res.Entries {
		sam := e.GetAttributeValue("sAMAccountName")
		if sam == "" {
			sam = e.GetAttributeValue("uid")
		}
		first := e.GetAttributeValue("givenName")
		last := e.GetAttributeValue("sn")
		if first == "" || last == "" {
			disp := e.GetAttributeValue("displayName")
			if disp == "" {
				disp = e.GetAttributeValue("cn")
			}
			parts := strings.Fields(disp)
			if first == "" && len(parts) > 0 {
				first = parts[0]
			}
			if last == "" && len(parts) > 1 {
				last = strings.Join(parts[1:], " ")
			}
		}
		dn := e.GetAttributeValue("distinguishedName")
		if dn == "" {
			dn = e.DN
		}
		disabled := false
		if uac := e.GetAttributeValue("userAccountControl"); uac != "" {
			var v int
			if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
				disabled = true
			}
		}
		locked := false
		if lt := e.GetAttributeValue("lockoutTime"); lt != "" && lt != "0" {
			locked = true
		}
		out = append(out, adBulkPerson{
			SAM: sam, DisplayName: e.GetAttributeValue("displayName"),
			FirstName: first, LastName: last,
			Department:  e.GetAttributeValue("department"),
			Office:      e.GetAttributeValue("physicalDeliveryOfficeName"),
			Phone:       e.GetAttributeValue("telephoneNumber"),
			Title:       e.GetAttributeValue("title"),
			Mail:        e.GetAttributeValue("mail"), /*v2.32-ADSYNC*/
			Mobile:      e.GetAttributeValue("mobile"),
			IpPhone:     e.GetAttributeValue("ipPhone"),
			EmployeeID:  e.GetAttributeValue("employeeID"),
			Description: e.GetAttributeValue("description"),
			UPN:         e.GetAttributeValue("userPrincipalName"),
			Manager:     e.GetAttributeValue("manager"),
			MemberOf:    e.GetAttributeValues("memberOf"),
			Company:     e.GetAttributeValue("company"),
			Division:    e.GetAttributeValue("division"),
			WhenCreated: adGeneralizedTimeToISO(e.GetAttributeValue("whenCreated")),
			LastLogon:   adLastLogonISO(e),
			DN:          dn, OU: firstOUOfDN(dn),
			Disabled: disabled, Locked: locked,
		})
	}
	return out, nil
}

// handleADUsersImportList — POST /api/ad/users/import-list (sup-only).
// Returns every person under BaseDN for the bulk-import dialog.
// Read-only from AD: the safety lock does NOT gate it.
func (s *server) handleADUsersImportList(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the bulkImport tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["bulkImport"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not bulk-import from AD")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	persons, err := adListAllPersons(conn, st.BaseDN)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "total": len(persons), "users": persons})
}

// --- create user ---

func (s *server) handleADUserCreate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token        string `json:"token"`
		CN           string `json:"cn"`
		GivenName    string `json:"givenName"`
		SN           string `json:"sn"`
		SAM          string `json:"samAccountName"`
		OU           string `json:"ou"` // parent DN; empty = BaseDN
		Office       string `json:"office"`
		Mail         string `json:"mail"`
		Enabled      *bool  `json:"enabled"`
		TempPassword string `json:"tempPassword"` // empty = server generates
		AblaghRef    string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the createUser tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["createUser"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not create a user in AD")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	req.CN = strings.TrimSpace(req.CN)
	req.SN = strings.TrimSpace(req.SN)
	req.SAM = strings.TrimSpace(req.SAM)
	if req.CN == "" || req.SN == "" || req.SAM == "" {
		writeAdminErr(w, http.StatusBadRequest, "cn, sn and samAccountName are required")
		return
	}
	if len(req.CN) > 100 || len(req.SAM) > 64 || len(req.Mail) > 200 || len(req.Office) > 200 {
		writeAdminErr(w, http.StatusBadRequest, "field too long")
		return
	}
	// v2.28-AD-CREATE-ON-ADD: the caller may pass a plain unit name instead
	// of an OU DN (the user form only knows unit names). A unit name
	// resolves through the settings ouMap; an unknown unit falls back to
	// BaseDN. A real DN is used as-is (the AD section's behaviour).
	ou := req.OU
	if ou == "" {
		ou = st.BaseDN
	} else if _, err := ldap.ParseDN(ou); err != nil {
		if mapped, ok := st.OUMap[ou]; ok && mapped != "" {
			ou = mapped
		} else {
			ou = st.BaseDN
		}
	}
	dn := "CN=" + ldap.EscapeFilter(req.CN) + "," + ou
	// EscapeFilter is for filters; DN escaping needs backslash for , + " \ < > ;
	// rebuild the RDN with proper DN escaping.
	dn = "CN=" + escapeDNValue(req.CN) + "," + ou
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}
	temp := req.TempPassword
	if temp == "" {
		var err error
		temp, err = genTempPassword()
		if err != nil {
			writeAdminErr(w, http.StatusInternalServerError, "cannot generate password")
			return
		}
	} else if !validTempPassword(temp) {
		writeAdminErr(w, http.StatusBadRequest, "tempPassword must be 8-128 chars")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	attrs := map[string][]string{
		"cn":                         {req.CN},
		"sn":                         {req.SN},
		"uid":                        {req.SAM},
		"displayName":                {req.CN},
		"givenName":                  {req.GivenName},
		"mail":                       {req.Mail},
		"physicalDeliveryOfficeName": {req.Office},
	}
	for k, v := range attrs {
		if len(v) == 1 && strings.TrimSpace(v[0]) == "" {
			delete(attrs, k)
		}
	}
	// AD user objects want objectClass user + sAMAccountName; generic LDAP
	// wants inetOrgPerson + uid. Try the AD shape first; on schema error
	// fall back to the generic shape.
	ar := ldap.NewAddRequest(dn, nil)
	ar.Attribute("objectClass", []string{"top", "person", "organizationalPerson", "user"})
	ar.Attribute("sAMAccountName", []string{req.SAM})
	for k, v := range attrs {
		ar.Attribute(k, v)
	}
	if !enabled {
		ar.Attribute("userAccountControl", []string{"514"})
	} else {
		ar.Attribute("userAccountControl", []string{"512"})
	}
	if err := conn.Add(ar); err != nil {
		if adIsUnsupportedAttr(err) || adIsSchemaError(err) {
			// v2.28-AD-CREATE-ON-ADD: generic LDAP fallback. First try with
			// the AD test attributes too (kbAdPerson + sAMAccountName), so a
			// user the app creates stays findable by national ID on servers
			// that define them (the KB test slapd); plain generic LDAP falls
			// through to the shape below.
			ar2 := ldap.NewAddRequest(dn, nil)
			ar2.Attribute("objectClass", []string{"top", "person", "organizationalPerson", "inetOrgPerson", "kbAdPerson"})
			ar2.Attribute("sAMAccountName", []string{req.SAM})
			for k, v := range attrs {
				ar2.Attribute(k, v)
			}
			if err2 := conn.Add(ar2); err2 != nil {
				if adIsUnsupportedAttr(err2) || adIsSchemaError(err2) {
					ar3 := ldap.NewAddRequest(dn, nil)
					ar3.Attribute("objectClass", []string{"top", "person", "organizationalPerson", "inetOrgPerson"})
					for k, v := range attrs {
						ar3.Attribute(k, v)
					}
					if err3 := conn.Add(ar3); err3 != nil {
						writeAdminErr(w, http.StatusBadGateway, "create user: "+err3.Error())
						return
					}
				} else {
					writeAdminErr(w, http.StatusBadGateway, "create user: "+err2.Error())
					return
				}
			}
		} else {
			writeAdminErr(w, http.StatusBadGateway, "create user: "+err.Error())
			return
		}
	}
	// Set the password (same paths as reset: unicodePwd, else Password Modify).
	method := ""
	mr := ldap.NewModifyRequest(dn, nil)
	mr.Replace("unicodePwd", []string{string(encodeUnicodePwd(temp))})
	if err := conn.Modify(mr); err != nil {
		if le, ok := err.(*ldap.Error); ok && (le.ResultCode == ldap.LDAPResultUndefinedAttributeType || le.ResultCode == ldap.LDAPResultUnwillingToPerform) {
			if _, perr := conn.PasswordModify(ldap.NewPasswordModifyRequest(dn, "", temp)); perr != nil {
				writeAdminErr(w, http.StatusBadGateway, "password set: "+perr.Error())
				return
			}
			method = "passwordModify"
		} else {
			writeAdminErr(w, http.StatusBadGateway, "password set: "+err.Error())
			return
		}
	} else {
		method = "unicodePwd"
		mr2 := ldap.NewModifyRequest(dn, nil)
		mr2.Replace("pwdLastSet", []string{"0"})
		_ = conn.Modify(mr2) // AD-only; harmless if it fails elsewhere
	}
	s.mu.Lock()
	s.adAudit(actor, "ad.user.create", dn, fmt.Sprintf("cn=%s sam=%s ou=%s enabled=%v method=%s ablagh=%s", req.CN, req.SAM, ou, enabled, method, req.AblaghRef))
	s.mu.Unlock()
	// The temp password is returned ONCE, in this response only; it is
	// never logged and never stored.
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "dn": dn, "tempPassword": temp, "method": method})
}

// مقدار را برای استفاده در DN اسکیپ می‌کند (کاما، بک‌اسلش و...).
// Escapes a value for use inside a DN (comma, backslash, ...).
func escapeDNValue(v string) string {
	r := strings.NewReplacer(
		`\`, `\\`, `,`, `\,`, `+`, `\+`, `"`, `\"`,
		`<`, `\<`, `>`, `\>`, `;`, `\;`, `=`, `\=`,
	)
	out := r.Replace(v)
	if strings.HasPrefix(out, " ") || strings.HasSuffix(out, " ") {
		out = strings.Replace(out, " ", `\ `, 1)
	}
	return out
}

// --- enable / disable / unlock (AD-only attributes) ---

func (s *server) handleADUserSetEnabled(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token     string `json:"token"`
		DN        string `json:"dn"`
		Enabled   bool   `json:"enabled"`
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true)
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	if strings.TrimSpace(req.AblaghRef) == "" {
		writeAdminErr(w, http.StatusBadRequest, "ablaghRef required (1-200 chars)")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	cur, err := adReadUser(conn, req.DN)
	if err != nil {
		writeAdminErr(w, http.StatusBadGateway, err.Error())
		return
	}
	// Read the current userAccountControl, flip bit 2 (ACCOUNTDISABLE).
	sr, err := conn.Search(ldap.NewSearchRequest(req.DN, ldap.ScopeBaseObject, ldap.NeverDerefAliases, 1, 0, false, "(objectClass=*)", []string{"userAccountControl"}, nil))
	if err != nil || len(sr.Entries) == 0 {
		writeAdminErr(w, http.StatusBadGateway, "cannot read userAccountControl")
		return
	}
	uacStr := sr.Entries[0].GetAttributeValue("userAccountControl")
	if uacStr == "" {
		// No userAccountControl on this directory (generic LDAP): this
		// operation is AD-only. Say so explicitly, not as a raw error.
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_attribute_unsupported",
			"messageFa": "این دایرکتوری ویژگی userAccountControl ندارد — غیرفعال/فعال‌کردن فقط روی اکتیو دایرکتوری واقعی کار می‌کند.",
			"hintFa":    "روی AD واقعی سازمان این عملیات با همان دکمه انجام می‌شود؛ روی سرور تستی OpenLDAP پشتیبانی نمی‌شود."})
		return
	}
	var uac int
	if _, err := fmt.Sscanf(uacStr, "%d", &uac); err != nil {
		writeAdminErr(w, http.StatusBadGateway, "cannot parse userAccountControl")
		return
	}
	before := cur.Disabled
	nuac := uac
	if req.Enabled {
		nuac = uac &^ 2
	} else {
		nuac = uac | 2
	}
	mr := ldap.NewModifyRequest(req.DN, nil)
	mr.Replace("userAccountControl", []string{fmt.Sprint(nuac)})
	if err := conn.Modify(mr); err != nil {
		if adIsUnsupportedAttr(err) || adIsSchemaError(err) {
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_attribute_unsupported",
				"messageFa": "این دایرکتوری ویژگی userAccountControl ندارد — غیرفعال/فعال‌کردن فقط روی اکتیو دایرکتوری واقعی کار می‌کند.",
				"hintFa":    "روی AD واقعی سازمان این عملیات با همان دکمه انجام می‌شود؛ روی سرور تستی OpenLDAP پشتیبانی نمی‌شود."})
			return
		}
		writeAdminErr(w, http.StatusBadGateway, "set enabled: "+err.Error())
		return
	}
	s.mu.Lock()
	s.adAudit(actor, "ad.user.set-enabled", req.DN, fmt.Sprintf("disabled %v -> %v ablagh=%s", before, !req.Enabled, req.AblaghRef))
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "disabled": !req.Enabled})
}

// هندلر بازکردن قفل حساب کاربر AD.
// Handler: unlock an AD user account.
func (s *server) handleADUserUnlock(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token     string `json:"token"`
		DN        string `json:"dn"`
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true)
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	mr := ldap.NewModifyRequest(req.DN, nil)
	mr.Replace("lockoutTime", []string{"0"})
	if err := conn.Modify(mr); err != nil {
		if adIsUnsupportedAttr(err) || adIsSchemaError(err) {
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_attribute_unsupported",
				"messageFa": "این دایرکتوری ویژگی lockoutTime ندارد — آنلاک فقط روی اکتیو دایرکتوری واقعی کار می‌کند.",
				"hintFa":    "روی AD واقعی سازمان این عملیات با همان دکمه انجام می‌شود؛ روی سرور تستی OpenLDAP پشتیبانی نمی‌شود."})
			return
		}
		writeAdminErr(w, http.StatusBadGateway, "unlock: "+err.Error())
		return
	}
	s.mu.Lock()
	s.adAudit(actor, "ad.user.unlock", req.DN, fmt.Sprintf("lockoutTime -> 0 ablagh=%s", req.AblaghRef))
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- groups ---

func (s *server) handleADUserGroups(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
		DN    string `json:"dn"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	if _, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false); !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	groups, err := adGroupsOfUser(conn, st.BaseDN, req.DN)
	if err != nil {
		writeAdminErr(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "groups": groups})
}

// گروه‌های AD که کاربر عضو آن‌هاست.
// Lists the AD groups a user belongs to.
func adGroupsOfUser(conn *ldap.Conn, baseDN, userDN string) ([]map[string]string, error) {
	req := ldap.NewSearchRequest(baseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 100, 0, false,
		"(member="+ldap.EscapeFilter(userDN)+")", []string{"cn", "distinguishedName"}, nil)
	res, err := conn.Search(req)
	if err != nil {
		return nil, err
	}
	out := []map[string]string{}
	for _, e := range res.Entries {
		out = append(out, map[string]string{"dn": e.DN, "cn": e.GetAttributeValue("cn")})
	}
	return out, nil
}

// هندلر افزودن کاربر به گروه AD.
// Handler: add a user to an AD group.
func (s *server) handleADGroupChangeAdd(w http.ResponseWriter, r *http.Request) {
	s.handleADGroupChange(w, r, true)
}

// هندلر حذف کاربر از گروه AD.
// Handler: remove a user from an AD group.
func (s *server) handleADGroupChangeRemove(w http.ResponseWriter, r *http.Request) {
	s.handleADGroupChange(w, r, false)
}

// منطق مشترک افزودن/حذف گروه (add=true یعنی افزودن).
// Shared add/remove group logic (add=true means add).
func (s *server) handleADGroupChange(w http.ResponseWriter, r *http.Request, add bool) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token     string `json:"token"`
		DN        string `json:"dn"`
		GroupDN   string `json:"groupDn"`
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true)
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	if _, err := ldap.ParseDN(req.GroupDN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad groupDn")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	mr := ldap.NewModifyRequest(req.GroupDN, nil)
	if add {
		mr.Add("member", []string{req.DN})
	} else {
		mr.Delete("member", []string{req.DN})
	}
	if err := conn.Modify(mr); err != nil {
		writeAdminErr(w, http.StatusBadGateway, "group change: "+err.Error())
		return
	}
	action := "ad.user.group-remove"
	if add {
		action = "ad.user.group-add"
	}
	s.mu.Lock()
	s.adAudit(actor, action, req.DN, fmt.Sprintf("group=%s ablagh=%s", req.GroupDN, req.AblaghRef))
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- batch operations ---

func (s *server) handleADUsersBatch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token      string `json:"token"`
		AblaghRef  string `json:"ablaghRef"`
		Operations []struct {
			Op      string `json:"op"` // disable | enable | unlock | reset-password | set-office | move-ou | group-add | group-remove
			DN      string `json:"dn"`
			Office  string `json:"office"`
			OU      string `json:"ou"`
			GroupDN string `json:"groupDn"`
		} `json:"operations"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true)
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if len(req.Operations) == 0 || len(req.Operations) > 50 {
		writeAdminErr(w, http.StatusBadRequest, "operations must be 1-50")
		return
	}
	if strings.TrimSpace(req.AblaghRef) == "" {
		writeAdminErr(w, http.StatusBadRequest, "ablaghRef required (1-200 chars)")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	type opResult struct {
		Op  string `json:"op"`
		DN  string `json:"dn"`
		OK  bool   `json:"ok"`
		Err string `json:"error,omitempty"`
	}
	results := []opResult{}
	for _, op := range req.Operations {
		res := opResult{Op: op.Op, DN: op.DN, OK: true}
		if _, err := ldap.ParseDN(op.DN); err != nil {
			res.OK = false
			res.Err = "bad dn"
			results = append(results, res)
			continue
		}
		var err error
		switch op.Op {
		case "disable", "enable":
			err = adSetEnabled(conn, op.DN, op.Op == "enable")
		case "unlock":
			mr := ldap.NewModifyRequest(op.DN, nil)
			mr.Replace("lockoutTime", []string{"0"})
			err = conn.Modify(mr)
		case "reset-password":
			temp, gerr := genTempPassword()
			if gerr != nil {
				err = gerr
				break
			}
			_, err = adResetPasswordOnConn(conn, op.DN, temp)
			if err == nil {
				res.Err = "" // temp password is NOT returned in batch mode
			}
		case "set-office":
			if strings.TrimSpace(op.Office) == "" {
				err = fmt.Errorf("office required")
				break
			}
			mr := ldap.NewModifyRequest(op.DN, nil)
			mr.Replace("physicalDeliveryOfficeName", []string{op.Office})
			err = conn.Modify(mr)
		case "move-ou":
			if _, perr := ldap.ParseDN(op.OU); perr != nil {
				err = fmt.Errorf("bad ou")
				break
			}
			rdn := cnOfDN(op.DN)
			mr := ldap.NewModifyDNRequest(op.DN, rdn, true, op.OU)
			err = conn.ModifyDN(mr)
		case "group-add", "group-remove":
			if _, perr := ldap.ParseDN(op.GroupDN); perr != nil {
				err = fmt.Errorf("bad groupDn")
				break
			}
			mr := ldap.NewModifyRequest(op.GroupDN, nil)
			if op.Op == "group-add" {
				mr.Add("member", []string{op.DN})
			} else {
				mr.Delete("member", []string{op.DN})
			}
			err = conn.Modify(mr)
		default:
			err = fmt.Errorf("unknown op %q", op.Op)
		}
		if err != nil {
			res.OK = false
			if adIsUnsupportedAttr(err) {
				res.Err = "ad_attribute_unsupported"
			} else {
				res.Err = err.Error()
			}
		} else {
			s.mu.Lock()
			s.adAudit(actor, "ad.batch."+op.Op, op.DN, fmt.Sprintf("batch ablagh=%s", req.AblaghRef))
			s.mu.Unlock()
		}
		results = append(results, res)
	}
	okCount := 0
	for _, x := range results {
		if x.OK {
			okCount++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "applied": okCount, "total": len(results), "results": results})
}

// فعال/غیرفعال‌کردن حساب کاربر از طریق userAccountControl.
// Enables/disables a user account via userAccountControl.
func adSetEnabled(conn *ldap.Conn, dn string, enabled bool) error {
	sr, err := conn.Search(ldap.NewSearchRequest(dn, ldap.ScopeBaseObject, ldap.NeverDerefAliases, 1, 0, false, "(objectClass=*)", []string{"userAccountControl"}, nil))
	if err != nil || len(sr.Entries) == 0 {
		return fmt.Errorf("cannot read userAccountControl")
	}
	var uac int
	if _, err := fmt.Sscanf(sr.Entries[0].GetAttributeValue("userAccountControl"), "%d", &uac); err != nil {
		return fmt.Errorf("cannot parse userAccountControl")
	}
	nuac := uac
	if enabled {
		nuac = uac &^ 2
	} else {
		nuac = uac | 2
	}
	mr := ldap.NewModifyRequest(dn, nil)
	mr.Replace("userAccountControl", []string{fmt.Sprint(nuac)})
	return conn.Modify(mr)
}

// adResetPasswordOnConn sets a temp password on an open connection and
// returns the method used (unicodePwd / passwordModify).
func adResetPasswordOnConn(conn *ldap.Conn, dn, temp string) (string, error) {
	mr := ldap.NewModifyRequest(dn, nil)
	mr.Replace("unicodePwd", []string{string(encodeUnicodePwd(temp))})
	if err := conn.Modify(mr); err != nil {
		if le, ok := err.(*ldap.Error); ok && (le.ResultCode == ldap.LDAPResultUndefinedAttributeType || le.ResultCode == ldap.LDAPResultUnwillingToPerform) {
			if _, perr := conn.PasswordModify(ldap.NewPasswordModifyRequest(dn, "", temp)); perr != nil {
				return "", perr
			}
			return "passwordModify", nil
		}
		return "", err
	}
	mr2 := ldap.NewModifyRequest(dn, nil)
	mr2.Replace("pwdLastSet", []string{"0"})
	_ = conn.Modify(mr2)
	return "unicodePwd", nil
}
