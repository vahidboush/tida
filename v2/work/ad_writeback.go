// ad_writeback.go — v2.33-WRITEBACK: نوشتن ویرایش‌های مجاز سامانه به AD.
//
// وقتی قفل ایمنی AD خاموش است، هر ویرایش مجاز در سامانه (طبق تیک ویرایش
// فیلد adFieldPerms) روی فیلدهای نگاشت‌شده به AD می‌نشیند؛ قفل روشن یعنی
// صفر نوشتن. فقط ویژگی‌های AD در فهرست مجاز نوشته می‌شوند (نه DN، نه
// sAMAccountName، نه OU، نه مدیر/گروه، نه فیلدهای فقط‌نمایشی و نه
// فیلدهای فقط-سامانه مثل موبایل شخصی). هر نوشتن موفق، مهر زمانی‌اش را
// روی رکورد می‌زند تا سینک دوره‌ای تا ۲۴ ساعت آن فیلد را بازنویسی نکند
// (نوشتن دستی تازه‌تر بر سینک تقدم دارد).
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

// adWritebackAttrs ویژگی‌های AD قابل‌نوشتن از سامانه است (recordField -> AD attr).
// Writable AD attributes for write-back (record field -> AD attribute).
var adWritebackAttrs = map[string]string{
	"internalPhone":     "telephoneNumber",
	"email":             "mail",
	"mobile":            "mobile",
	"ipPhone":           "ipPhone",
	"employeeID":        "employeeID",
	"displayName":       "displayName",
	"description":       "description",
	"userPrincipalName": "userPrincipalName",
	"company":           "company",
	"division":          "division",
}

// adWritebackFieldDef تعریف کاتالوگ یک فیلد رکورد را برمی‌گرداند.
// Returns the catalogue definition for a record field, if any.
func adWritebackFieldDef(recordField string) (adSyncFieldDef, bool) {
	for _, d := range adSyncFieldCatalog {
		if d.RecordField == recordField {
			return d, true
		}
	}
	return adSyncFieldDef{}, false
}

// هندلر write-back: ویرایش‌های مجاز یک رکورد را به AD می‌نویسد.
// Handler: writes permitted record edits back to AD.
func (s *server) handleADWriteFields(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token      string            `json:"token"`
		NationalID string            `json:"nationalId"`
		Fields     map[string]string `json:"fields"`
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
	view := s.requestView(req.Token, s.clientIP(r))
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
	if strings.TrimSpace(req.NationalID) == "" || len(req.Fields) == 0 {
		writeAdminErr(w, http.StatusBadRequest, "nationalId and fields required")
		return
	}
	// رکورد پیوندخورده را پیدا کن (کد ملی یا adSam).
	s.mu.RLock()
	recIdx := -1
	var rec map[string]any
	var dn string
	for i, raw := range s.state.Users {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if m["nationalId"] == req.NationalID || m["adSam"] == req.NationalID {
			recIdx, rec = i, m
			dn, _ = m["adDn"].(string)
			break
		}
	}
	s.mu.RUnlock()
	if recIdx < 0 {
		// v2.33-WB-FALLBACK: کاربر فقط در AD هست و رکوردی در سامانه ندارد —
		// DN و مقدارهای فعلی را مستقیم از LDAP می‌گیریم تا write-back برای او هم کار کند.
		// AD-only user (no app record): resolve DN + current values from LDAP.
		lconn, lerr := s.adDialSecure(st)
		if lerr != nil {
			code, msg, hint := adErrorFa(lerr)
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
			return
		}
		u, lerr := adLookupUserBySAM(lconn, st.BaseDN, req.NationalID)
		lconn.Close()
		if lerr != nil {
			code, msg, hint := adErrorFa(lerr)
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
			return
		}
		if u == nil {
			writeAdminErr(w, http.StatusNotFound, "user not found")
			return
		}
		dn = u.DN
		rec = map[string]any{
			"mobile": u.Mobile, "ipPhone": u.IpPhone, "employeeID": u.EmployeeID,
			"displayName": u.DisplayName, "description": u.Description,
			"userPrincipalName": u.UPN, "manager": cnOfDN(u.Manager),
			"memberOf": strings.Join(u.MemberOf, "، "), "company": u.Company,
			"division": u.Division, "whenCreated": u.WhenCreated, "lastLogon": u.LastLogon,
			"internalPhone": u.Telephone, "email": u.Mail, "office": u.Office,
			"nationalId": req.NationalID, "adSam": u.SAM, "adDn": u.DN,
		}
	}
	if dn == "" {
		writeAdminErr(w, http.StatusBadRequest, "user is not linked to AD (no DN)")
		return
	}
	// فیلدهای مجاز را جدا کن (نگاشت + تیک ویرایش)؛ «تغییر نکرده» را با مقدار
	// فعلی LDAP می‌سنجیم، نه با رکورد سامانه.
	// v2.37-WB-LDAP-TRUTH (fix22): ذخیره رکورد و write-back دو POST هم‌زمان‌اند
	// — اگر ذخیره زودتر برسد، رکورد سرور از قبل مقدار تازه را دارد و چک قدیمی
	// روی رکورد، نوشتن در LDAP را با «unchanged» رد می‌کرد (فلیک V234-19 در
	// باتری full12: توست «AD: internalPhone:unchanged»، LDAP روی 2209 ماند).
	// مرجع درستِ «تغییر نکرده» فقط مقدار فعلی LDAP است.
	skipped := []string{}
	candidates := map[string]string{}
	for field := range req.Fields {
		def, ok := adWritebackFieldDef(field)
		if !ok || def.DisplayOnly {
			skipped = append(skipped, field+":not-mapped")
			continue
		}
		attr, ok := adWritebackAttrs[field]
		if !ok {
			skipped = append(skipped, field+":not-writable")
			continue
		}
		if !view.full && !view.adFieldPerms[field] {
			skipped = append(skipped, field+":perm-denied")
			continue
		}
		candidates[field] = attr
	}
	if len(candidates) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": []string{}, "skipped": skipped})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	// مقدارهای فعلی LDAP برای کاندیدها؛ اگر کاربر در LDAP پیدا نشد، همه
	// کاندیدها نوشته می‌شوند و خطا از Modify برمی‌گردد (رفتار قبلی).
	lookupSAM, _ := rec["adSam"].(string)
	if lookupSAM == "" {
		lookupSAM = req.NationalID
	}
	ldapCur := map[string]string{}
	if lu, lerr := adLookupUserBySAM(conn, st.BaseDN, lookupSAM); lerr == nil && lu != nil {
		ldapCur = map[string]string{
			"internalPhone": lu.Telephone, "email": lu.Mail, "mobile": lu.Mobile,
			"ipPhone": lu.IpPhone, "employeeID": lu.EmployeeID, "displayName": lu.DisplayName,
			"description": lu.Description, "userPrincipalName": lu.UPN,
			"company": lu.Company, "division": lu.Division,
		}
	}
	allowed := map[string]string{}
	for field, attr := range candidates {
		if cur, ok := ldapCur[field]; ok && cur == req.Fields[field] {
			skipped = append(skipped, field+":unchanged")
			continue
		}
		allowed[field] = attr
	}
	if len(allowed) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": []string{}, "skipped": skipped})
		return
	}
	if _, err := ldap.ParseDN(dn); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	changed := []string{}
	failed := []string{}
	now := time.Now().Format(time.RFC3339)
	for field, attr := range allowed {
		val := req.Fields[field]
		mr := ldap.NewModifyRequest(dn, nil)
		if strings.TrimSpace(val) == "" {
			mr.Delete(attr, nil)
		} else {
			mr.Replace(attr, []string{val})
		}
		if err := conn.Modify(mr); err != nil {
			failed = append(failed, field+":"+err.Error())
			continue
		}
		changed = append(changed, field)
	}
	if len(changed) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "changed": changed, "skipped": skipped, "failed": failed})
		return
	}
	// رکورد را به‌روز کن + مهر write-back برای تقدم بر سینک ۲۴ ساعته.
	// (کاربر فقط-AD رکوردی در سامانه ندارد — این بلوک رد می‌شود.)
	s.mu.Lock()
	if recIdx >= 0 {
		var rec2 map[string]any
		if err := json.Unmarshal(s.state.Users[recIdx], &rec2); err == nil {
			wb, _ := rec2["adWriteBackAt"].(map[string]any)
			if wb == nil {
				wb = map[string]any{}
			}
			for _, f := range changed {
				rec2[f] = req.Fields[f]
				wb[f] = now
			}
			rec2["adWriteBackAt"] = wb
			if nb, err := json.Marshal(rec2); err == nil {
				s.state.Users[recIdx] = nb
				s.state.Version++
				_ = s.persistStateLocked()
			}
		}
	}
	actor := view.operatorID
	if actor == "" {
		actor = "sup"
	}
	s.mu.Unlock()
	s.audit("system", "ad.writeback", fmt.Sprintf("user=%s fields=%s by=%s", req.NationalID, strings.Join(changed, ","), actor))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": changed, "skipped": skipped, "failed": failed})
}
