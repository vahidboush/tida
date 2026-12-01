// ops.go — v2 operations: AD SSO login, access review, retention policy,
// manual backup, server-side search.
//
// SSO (CC6.2): POST /api/admin/verify-ad {username, password} binds to AD
// as the user (LDAP bind). The AD password travels in the request body,
// so SSO over plain HTTP logs a server warning and the response carries
// insecureTransport:true — in production run the server with
// -tls-cert/-tls-key. When AD is unreachable the client falls back to the
// local password (verify-operator); the server never silently downgrades:
// it returns code ad_unavailable and the client decides.
// A disabled AD account (userAccountControl bit 2) cannot log in, and a
// roster entry whose AD account is disabled/not-found shows up in the
// access review (POST /api/ad/access-review, sup only) — the joiner/
// mover/leaver hook SOC 2 asks for (CC6.2/CC6.3).
//
// Retention (P4.2/C1.2): GET/POST /api/admin/retention (sup) stores
// archiveAfterDays (default 180), purgeTrashAfterDays (default 30) and
// backupKeep (default 30) in the meta table. retentionSweep (startup +
// daily) archives closed tickets older than the threshold and hard-purges
// trash older than its threshold; the sweep goes through the same
// persist path as every other write, so record versions move and other
// clients learn about it on their next pull.
//
// Server-side search (scale): GET /api/search?q=&type=&limit= runs a
// LIKE query against the SQLite records table — the client no longer
// downloads the whole state to search it. Requires a session token
// (same rule as reads) once a supervisor exists.
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

// --- SSO: verify against AD with an LDAP bind as the user ---

func (s *server) handleAdminVerifyAD(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	// SEC-AUDIT-C4: SSO logins share the 5-wrong-tries lockout with the
	// local logins (previously only the 10/min rate limit applied).
	s.mu.Lock()
	locked := s.adminFailCheck(ip)
	s.mu.Unlock()
	if locked {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_locked", "messageFa": "تلاش‌های ناموفق زیاد است؛ ۶۰ ثانیه صبر کنید.", "fallback": false})
		return
	}
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if req.Username == "" || req.Password == "" || len(req.Username) > 100 || len(req.Password) > 256 {
		writeAdminErr(w, http.StatusBadRequest, "username and password required")
		return
	}
	s.mu.RLock()
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_not_configured", "messageFa": "ورود سازمانی (AD) پیکربندی نشده است.", "fallback": true})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		s.audit("system", "auth.ad-unavailable", "ip="+ip+" user="+req.Username+" code="+code)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint, "fallback": true})
		return
	}
	defer conn.Close()
	esc := ldap.EscapeFilter(req.Username)
	filter := "(|(sAMAccountName=" + esc + ")(uid=" + esc + ")(cn=" + esc + "))"
	sr, err := conn.Search(ldap.NewSearchRequest(st.BaseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 1, 0, false,
		filter, []string{"cn", "sAMAccountName", "uid", "displayName", "userAccountControl"}, nil))
	if err != nil || len(sr.Entries) == 0 {
		s.audit("system", "auth.ad-fail", "ip="+ip+" user="+req.Username+" reason=no-such-user")
		atomicAddAuthFail(s)
		s.mu.Lock()
		s.adminFailNote(ip)
		s.mu.Unlock()
		// SEC-AUDIT-M2: one generic code for both cases — distinct codes
		// let an attacker enumerate AD usernames.
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_auth_failed", "messageFa": "نام کاربری یا رمز AD اشتباه است.", "fallback": false})
		return
	}
	e := sr.Entries[0]
	dn := e.DN
	// Disabled account: refuse before even trying the password.
	if uac := e.GetAttributeValue("userAccountControl"); uac != "" {
		var v int
		if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
			s.audit("system", "auth.ad-fail", "ip="+ip+" user="+req.Username+" reason=account-disabled")
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_account_disabled", "messageFa": "حساب AD این کاربر غیرفعال است.", "fallback": false})
			return
		}
	}
	// Bind as the user on a fresh secure connection.
	userConn, err := s.adDialUserConn(st, dn, req.Password)
	if err != nil {
		s.audit("system", "auth.ad-fail", "ip="+ip+" user="+req.Username+" reason=bad-password")
		atomicAddAuthFail(s)
		s.mu.Lock()
		s.adminFailNote(ip)
		s.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_auth_failed", "messageFa": "نام کاربری یا رمز AD اشتباه است.", "fallback": false})
		return
	}
	userConn.Close()
	sam := e.GetAttributeValue("sAMAccountName")
	if sam == "" {
		sam = e.GetAttributeValue("uid")
	}
	name := e.GetAttributeValue("displayName")
	if name == "" {
		name = e.GetAttributeValue("cn")
	}
	// Map to a roster entry (role/scopes) when the username matches.
	s.mu.Lock()
	roleID := ""
	var entryID string
	var entryScope []string
	for _, en := range s.admin.Roster {
		// v2.13-TEST-OP: a disabled roster entry must not log in via SSO either.
		if en.Disabled {
			continue
		}
		if en.Username != "" && (strings.EqualFold(en.Username, sam) || strings.EqualFold(en.Username, req.Username) || strings.EqualFold(en.Name, name)) {
			roleID, entryID, entryScope = en.RoleID, en.ID, en.ServerScope
			break
		}
	}
	// SEC-AUDIT-C4: SSO issues a token only for roster members. Any
	// other valid domain user is rejected with the generic code, so the
	// response does not reveal roster membership (cf. M2).
	if entryID == "" {
		// v2.40-PORTALMERGE: کارمند — اگر کاربر در roster نبود، دنبال
		// رکورد کاربر با همین کد ملی بگرد (نام کاربری AD همان کد ملی است)؛
		// اگر پیدا شد، توکن کارمند (role-emp) صادر می‌شود.
		if user, userID := s.portalUserByNationalID(sam); user != nil && userID != "" {
			empName := ""
			if fn, _ := user["firstName"].(string); fn != "" {
				empName = fn
			}
			if ln, _ := user["lastName"].(string); ln != "" {
				empName = strings.TrimSpace(empName + " " + ln)
			}
			if empName == "" {
				empName = name
			}
			tok, err := newToken()
			if err != nil {
				s.mu.Unlock()
				writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
				return
			}
			s.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: "role-emp", OperatorID: userID} /*v2.87-AUTH-SESSION: SSO tokens honour the configured session timeout, like local logins*/
			s.mu.Unlock()
			s.adminFailReset(ip)
			s.audit("ad:"+sam, "auth.ad-ok", "ip="+ip+" role=role-emp entry="+userID)
			resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": empName, "username": sam, "roleId": "role-emp", "accountId": userID, "employee": true, "fromAD": true}
			if !s.tlsEnabled {
				resp["insecureTransport"] = true
				log.Printf("WARNING: AD SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}
		s.audit("system", "auth.ad-fail", "ip="+ip+" user="+req.Username+" reason=not-in-roster")
		s.adminFailNote(ip)
		s.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_auth_failed", "messageFa": "نام کاربری یا رمز AD اشتباه است.", "fallback": false})
		return
	}
	tok, err := newToken()
	if err != nil {
		s.mu.Unlock()
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: roleID, OperatorID: entryID, ServerScope: entryScope} /*SEC-v2: token carries the roster RoleID for role filtering; SEC-v2b: + roster id and serverScope*/ /*v2.87-AUTH-SESSION: SSO tokens honour the configured session timeout, like local logins*/
	s.mu.Unlock()
	s.adminFailReset(ip)
	s.audit("ad:"+sam, "auth.ad-ok", "ip="+ip+" role="+roleID+" entry="+entryID)
	resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": name, "username": sam, "roleId": roleID, "fromAD": true}
	if !s.tlsEnabled {
		resp["insecureTransport"] = true
		log.Printf("WARNING: AD SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
	}
	writeJSON(w, http.StatusOK, resp)
}

// شمارنده خطاهای احراز هویت (متریک).
// Counts an auth failure (metric).
func atomicAddAuthFail(s *server) {
	if s.metrics != nil {
		atomic.AddInt64(&s.metrics.authFails, 1)
	}
}

// adDialUserConn opens a secure connection and binds as the given user.
func (s *server) adDialUserConn(st adSettings, userDN, password string) (*ldap.Conn, error) {
	host := strings.TrimSpace(st.Host)
	port := st.effectivePort()
	var conn *ldap.Conn
	var err error
	if st.UseTLS {
		conn, err = ldap.DialURL(fmt.Sprintf("ldaps://%s:%d", host, port), ldap.DialWithTLSConfig(s.adTLSConfig(st)))
	} else if st.StartTLS {
		conn, err = ldap.DialURL(fmt.Sprintf("ldap://%s:%d", host, port))
		if err == nil {
			if err = conn.StartTLS(s.adTLSConfig(st)); err != nil {
				conn.Close()
				return nil, err
			}
		}
	} else {
		return nil, fmt.Errorf("secure channel required: AD works only over LDAPS or StartTLS (insecure channel refused)")
	}
	if err != nil {
		return nil, err
	}
	conn.SetTimeout(5 * time.Second)
	if err := conn.Bind(userDN, password); err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}

// --- access review: roster vs AD (CC6.2/CC6.3) ---

func (s *server) handleADAccessReview(w http.ResponseWriter, r *http.Request) {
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
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	st := s.admin.AD
	roster := append([]adminRosterEntry{}, s.admin.Roster...)
	s.mu.RUnlock()
	if !st.configured() {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_not_configured", "messageFa": "AD پیکربندی نشده است."})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	type row struct {
		Name     string `json:"name"`
		Username string `json:"username"`
		Status   string `json:"status"` // ok | disabled | not-found | no-username
		DN       string `json:"dn"`
	}
	rows := []row{}
	for _, en := range roster {
		if strings.TrimSpace(en.Username) == "" {
			rows = append(rows, row{Name: en.Name, Status: "no-username"})
			continue
		}
		esc := ldap.EscapeFilter(en.Username)
		sr, err := conn.Search(ldap.NewSearchRequest(st.BaseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 1, 0, false,
			"(|(sAMAccountName="+esc+")(uid="+esc+"))", []string{"userAccountControl"}, nil))
		if err != nil {
			rows = append(rows, row{Name: en.Name, Username: en.Username, Status: "error"})
			continue
		}
		if len(sr.Entries) == 0 {
			rows = append(rows, row{Name: en.Name, Username: en.Username, Status: "not-found"})
			continue
		}
		status := "ok"
		if uac := sr.Entries[0].GetAttributeValue("userAccountControl"); uac != "" {
			var v int
			if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
				status = "disabled"
			}
		}
		rows = append(rows, row{Name: en.Name, Username: en.Username, Status: status, DN: sr.Entries[0].DN})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "rows": rows})
}

// --- retention policy + sweep (P4.2/C1.2) ---

type retentionSettings struct {
	ArchiveAfterDays    int `json:"archiveAfterDays"`
	PurgeTrashAfterDays int `json:"purgeTrashAfterDays"`
	BackupKeep          int `json:"backupKeep"`
	BackupIntervalH     int `json:"backupIntervalH"` /* v2.30-SELFSUP: automatic backup every N hours */
}

// نگهداری پیش‌فرض: آرشیو بعد از ۱۸۰ روز، سطل ۳۰ روز، نگه‌داشتن ۳۰ بکاپ.
// Default retention: archive after 180 days, trash 30 days, keep 30 backups.
func defaultRetention() retentionSettings {
	return retentionSettings{ArchiveAfterDays: 180, PurgeTrashAfterDays: 30, BackupKeep: 30, BackupIntervalH: 6}
}

// خواندن تنظیمات نگهداری از meta (یا پیش‌فرض).
// Reads retention settings from meta (or defaults).
func (s *server) getRetention() retentionSettings {
	rt := defaultRetention()
	if s.db == nil {
		return rt
	}
	get := func(key string, dst *int) {
		var v string
		if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, key).Scan(&v); err == nil {
			if n, err := strconv.Atoi(v); err == nil && n > 0 {
				*dst = n
			}
		}
	}
	get("retention.archiveAfterDays", &rt.ArchiveAfterDays)
	get("retention.purgeTrashAfterDays", &rt.PurgeTrashAfterDays)
	get("retention.backupKeep", &rt.BackupKeep)
	get("retention.backupIntervalH", &rt.BackupIntervalH)
	return rt
}

// هندلر خواندن/نوشتن تنظیمات نگهداری (فقط سرپرست).
// Handler: read/write retention settings (supervisor only).
func (s *server) handleRetention(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.RLock()
		defer s.mu.RUnlock()
		if !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		rt := s.getRetention()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "retention": rt})
	case http.MethodPost:
		var req struct {
			Token               string `json:"token"`
			ArchiveAfterDays    int    `json:"archiveAfterDays"`
			PurgeTrashAfterDays int    `json:"purgeTrashAfterDays"`
			BackupKeep          int    `json:"backupKeep"`
			BackupIntervalH     int    `json:"backupIntervalH"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.supTokenValid(req.Token, s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		if req.ArchiveAfterDays < 0 || req.ArchiveAfterDays > 3650 || req.PurgeTrashAfterDays < 0 || req.PurgeTrashAfterDays > 3650 || req.BackupKeep < 1 || req.BackupKeep > 365 || req.BackupIntervalH < 1 || req.BackupIntervalH > 24 {
			writeAdminErr(w, http.StatusBadRequest, "retention values out of range")
			return
		}
		if s.db != nil {
			set := func(k string, v int) {
				_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, k, strconv.Itoa(v))
			}
			set("retention.archiveAfterDays", req.ArchiveAfterDays)
			set("retention.purgeTrashAfterDays", req.PurgeTrashAfterDays)
			set("retention.backupKeep", req.BackupKeep)
			set("retention.backupIntervalH", req.BackupIntervalH)
		}
		s.audit("sup", "retention.set", fmt.Sprintf("archive=%d purgeTrash=%d backupKeep=%d backupIntervalH=%d", req.ArchiveAfterDays, req.PurgeTrashAfterDays, req.BackupKeep, req.BackupIntervalH))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// --- server config (v2.30-SELFSUP): session timeout, supervisor-configured ---
// The session timeout (minutes) lives in meta as server.sessionTimeoutMin
// (default adminSessionMin = 30, range 5-480). It applies to tokens
// issued after the change by EVERY login path — local supervisor/operator
// (verify, verify-operator) and SSO (verify-ad, verify-negotiate);
// live sessions keep their original expiry. /*v2.87-AUTH-SESSION*/

// getSessionTimeoutMin reads the configured session timeout (minutes).
func (s *server) getSessionTimeoutMin() int {
	if s.db == nil {
		return adminSessionMin
	}
	var v string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, "server.sessionTimeoutMin").Scan(&v); err == nil {
		if n, err := strconv.Atoi(v); err == nil && n >= 5 && n <= 480 {
			return n
		}
	}
	return adminSessionMin
}

// getTopoMapEnabled reads the server-side system-map toggle (meta key
// server.topoMapEnabled); default true — the map shows unless a supervisor turns it off. /*v2.36-TOPOTOGGLE*/
func (s *server) getTopoMapEnabled() bool {
	if s.db == nil {
		return true
	}
	var v string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, "server.topoMapEnabled").Scan(&v); err == nil {
		return v != "0"
	}
	return true
}

// handleServerConfig reads/writes the server config (supervisor only).
func (s *server) handleServerConfig(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.RLock()
		defer s.mu.RUnlock()
		if !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sessionTimeoutMin": s.getSessionTimeoutMin(), "topoMapEnabled": s.getTopoMapEnabled()}) /*v2.36-TOPOTOGGLE*/
	case http.MethodPost:
		var req struct {
			Token             string `json:"token"`
			SessionTimeoutMin *int   `json:"sessionTimeoutMin"`
			TopoMapEnabled    *bool  `json:"topoMapEnabled"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.supTokenValid(req.Token, s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		if req.SessionTimeoutMin != nil && (*req.SessionTimeoutMin < 5 || *req.SessionTimeoutMin > 480) {
			writeAdminErr(w, http.StatusBadRequest, "sessionTimeoutMin out of range (5-480)")
			return
		}
		if s.db != nil {
			if req.SessionTimeoutMin != nil {
				_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.sessionTimeoutMin", strconv.Itoa(*req.SessionTimeoutMin))
			}
			if req.TopoMapEnabled != nil { /*v2.36-TOPOTOGGLE*/
				v := "0"
				if *req.TopoMapEnabled {
					v = "1"
				}
				_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.topoMapEnabled", v)
			}
		}
		s.audit("sup", "server-config.set", fmt.Sprintf("sessionTimeoutMin=%v topoMapEnabled=%v", req.SessionTimeoutMin, req.TopoMapEnabled))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// retentionSweep archives old closed tickets and purges expired trash.
// Caller holds s.mu (startup / daily ticker).
func (s *server) retentionSweep() {
	if s.db == nil {
		return
	}
	rt := s.getRetention()
	now := time.Now()
	changed := false
	archived := 0
	if rt.ArchiveAfterDays > 0 {
		cutoff := now.Add(-time.Duration(rt.ArchiveAfterDays) * 24 * time.Hour)
		for i, raw := range s.state.Tickets {
			var t struct {
				Status     string `json:"status"`
				ResolvedAt string `json:"resolvedAt"`
				CreatedAt  string `json:"createdAt"`
				Archived   bool   `json:"archived"`
			}
			if err := json.Unmarshal(raw, &t); err != nil || t.Archived {
				continue
			}
			if t.Status != "closed" {
				continue
			}
			ts := t.ResolvedAt
			if ts == "" {
				ts = t.CreatedAt
			}
			when, err := time.Parse(time.RFC3339, ts)
			if err != nil || !when.Before(cutoff) {
				continue
			}
			var m map[string]any
			if err := json.Unmarshal(raw, &m); err != nil {
				continue
			}
			m["archived"] = true
			m["archivedAt"] = now.Format(time.RFC3339)
			b, _ := json.Marshal(m)
			s.state.Tickets[i] = b
			archived++
			changed = true
		}
	}
	purged := 0
	if rt.PurgeTrashAfterDays > 0 {
		cutoff := now.Add(-time.Duration(rt.PurgeTrashAfterDays) * 24 * time.Hour)
		kept := make([]json.RawMessage, 0, len(s.state.Trash))
		for _, raw := range s.state.Trash {
			var tr struct {
				DeletedAt string `json:"deletedAt"`
				TS        string `json:"ts"`
			}
			_ = json.Unmarshal(raw, &tr)
			ts := tr.DeletedAt
			if ts == "" {
				ts = tr.TS
			}
			when, err := time.Parse(time.RFC3339, ts)
			if err == nil && when.Before(cutoff) {
				purged++
				changed = true
				continue
			}
			kept = append(kept, raw)
		}
		s.state.Trash = kept
	}
	if changed {
		s.state.Version++
		if err := s.persistStateLocked(); err != nil {
			log.Printf("warning: retention sweep persist failed: %v", err)
			return
		}
		log.Printf("retention sweep: archived %d tickets, purged %d trash items", archived, purged)
		s.audit("system", "retention.sweep", fmt.Sprintf("archived=%d purgedTrash=%d", archived, purged))
	}
}

// --- manual encrypted backup ---

func (s *server) handleAdminBackupNow(w http.ResponseWriter, r *http.Request) {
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
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	s.mu.RUnlock()
	s.mu.Lock()
	s.backup()
	s.mu.Unlock()
	s.audit("sup", "backup.now", "manual encrypted backup")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- server-side search (scale) ---

// dbRecordList returns the live (non-deleted) records of one collection
// from the SQLite store (v2.3: Mizito search visibility).
func (s *server) dbRecordList(coll string) []json.RawMessage {
	if s.db == nil || !validRecordCollection(coll) {
		return nil
	}
	rows, err := s.db.Query(`SELECT data FROM records WHERE collection=? AND deleted=0`, coll)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var data string
		if err := rows.Scan(&data); err != nil {
			continue
		}
		out = append(out, json.RawMessage(data))
	}
	return out
}

// هندلر جست‌وجوی سراسری در رکوردها.
// Handler: global search across records.
func (s *server) handleSearch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if !s.readAllowed(tokenFromRequest(r), s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	typ := r.URL.Query().Get("type")
	limit := 20
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= 50 {
			limit = n
		}
	}
	if len(q) < 2 || len(q) > 200 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "q must be 2-200 chars"})
		return
	}
	// SEC-v2: server-side search follows the same role view as reads.
	// A forbidden collection is never searched; asking for one by
	// type returns no hits instead of an error so the client UI keeps
	// working. For non-supervisor roles, a hit is only returned when
	// the query also matches the record with its national-ID fields
	// removed — otherwise searching for a national-ID number would
	// reveal whose it is.
	view := s.requestView(tokenFromRequest(r), s.clientIP(r))
	type hit struct {
		Collection string `json:"collection"`
		ID         string `json:"id"`
		Title      string `json:"title"`
		Sub        string `json:"sub"`
	}
	hits := []hit{}
	if s.db != nil {
		// LIKE on the stored JSON text: Persian has no case, and the
		// pattern is bound (no string building from user input).
		like := "%" + strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(q, `\`, `\\`), "%", `\%`), "_", `\_`) + "%"
		colls := []string{"users", "tickets", "deliveries", "servers", "netEquip", "entries", "projects", "tasks", "taskTemplates"} /*v2.3: Mizito — v2.4: +taskTemplates*/
		if typ != "" && typ != "all" {
			colls = []string{typ}
		}
		allowedColls := []string{}
		for _, c := range colls {
			if recordCollectionAllowed(c, "", view) {
				allowedColls = append(allowedColls, c)
			}
		}
		colls = allowedColls
		// v2.3 (Mizito): project/task visibility is cross-collection, so
		// the search loads those lists once when the view is scoped.
		var mz mizitoCtx
		if !view.full {
			mz = mizitoCtx{projects: s.dbRecordList("projects"), tasks: s.dbRecordList("tasks"), userID: mizitoUserID(s.dbRecordList("users"), view.operatorName)}
		}
		for _, coll := range colls {
			if !validRecordCollection(coll) {
				continue
			}
			rows, err := s.db.Query(`SELECT id, data FROM records WHERE collection=? AND deleted=0 AND data LIKE ? ESCAPE '\' LIMIT ?`, coll, like, limit)
			if err != nil {
				continue
			}
			for rows.Next() {
				var id, data string
				if err := rows.Scan(&id, &data); err != nil {
					continue
				}
				// SEC-v2: national-ID oracle guard for non-supervisors.
				if !view.nationalID && (coll == "users" || coll == "deliveries") {
					stripped := string(stripNationalIDs(json.RawMessage(data)))
					if !strings.Contains(strings.ToLower(stripped), strings.ToLower(q)) {
						continue
					}
				}
				var m map[string]any
				if err := json.Unmarshal([]byte(data), &m); err != nil {
					continue
				}
				// SEC-v2b: per-record visibility — a ticket assigned to
				// someone else, or a server outside the caller's scope,
				// never surfaces in search, even when the query text
				// matches it.
				if !recordVisibleInView(coll, json.RawMessage(data), view, mz) {
					continue
				}
				h := hit{Collection: coll, ID: id}
				switch coll {
				case "users":
					h.Title = strings.TrimSpace(strOf(m["firstName"]) + " " + strOf(m["lastName"]))
					if h.Title == "" {
						h.Title = strOf(m["name"])
					}
					h.Sub = strOf(m["unit"]) + " · " + strOf(m["internalPhone"])
				case "tickets":
					h.Title = strOf(m["code"]) + " — " + strOf(m["title"])
					h.Sub = strOf(m["status"])
				case "deliveries":
					h.Title = strings.TrimSpace(strOf(m["firstName"]) + " " + strOf(m["lastName"]))
					h.Sub = strOf(m["unit"]) + " · " + strOf(m["date"])
				case "servers":
					h.Title = strOf(m["name"])
					h.Sub = strOf(m["host"]) + " · " + strOf(m["kind"])
				case "netEquip":
					h.Title = strOf(m["name"])
					h.Sub = strOf(m["location"]) + " · " + strOf(m["serial"])
				case "projects": /*v2.3: Mizito*/
					h.Title = strOf(m["name"])
					if us, ok := m["units"].([]any); ok && len(us) > 0 {
						parts := []string{}
						for _, u := range us {
							parts = append(parts, strOf(u))
						}
						h.Sub = strings.Join(parts, "، ")
					} else {
						h.Sub = "همه واحدها"
					}
				case "tasks": /*v2.3: Mizito*/
					h.Title = strOf(m["title"])
					h.Sub = "وظیفه • " + strOf(m["status"])
				case "taskTemplates": /*v2.4: Mizito — task templates*/
					h.Title = strOf(m["name"])
					if h.Title == "" {
						h.Title = strOf(m["title"])
					}
					h.Sub = "الگوی وظیفه"
				case "entries":
					h.Title = strOf(m["problem"])
					h.Sub = strOf(m["category"])
				}
				hits = append(hits, h)
				if len(hits) >= limit {
					break
				}
			}
			rows.Close()
			if len(hits) >= limit {
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "q": q, "count": len(hits), "hits": hits})
}

// مقدار any را به رشته تبدیل می‌کند (خالی اگر رشته نبود).
// Converts an any value to string (empty if not a string).
func strOf(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}
