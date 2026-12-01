// kerberos.go — v2.15: Windows auto-login (real SSO with Kerberos/SPNEGO).
//
// ورود خودکار ویندوزی (SSO واقعی با Kerberos/SPNEGO).
// The browser (on a domain-joined Windows PC) answers the server's
// `401 WWW-Authenticate: Negotiate` with the Windows session ticket; the
// server validates the SPNEGO AP-REQ against its keytab (no KDC contact)
// and maps the Kerberos principal (username = SAM = national ID, like the
// manual AD SSO) to a roster entry, then issues the same op session token
// `verify-ad` issues. The supervisor never logs in this way (the
// supervisor account is separate — the root of trust, see §30).
//
// Deployment prerequisites (network admin's job — see §32): an AD service
// account + SPN (e.g. HTTP/<hostname>) + the SPN's keytab on the server
// (`-kerberos-keytab`) + the browser trusting the server address (Windows
// Intranet zone or Chrome/Edge AuthServerAllowlist policy). Without a
// keytab the endpoint answers `kerberos_not_configured` and the client
// falls back to the manual login box — never a dead end.
//
// Library: github.com/jcmturner/gokrb5/v8 (pure Go, no CGO). Its spnego
// middleware (`spnego.SPNEGOKRB5Authenticate`) takes a v8 keytab/service;
// the identity reaches the inner handler through
// `goidentity.FromHTTPRequestContext` (github.com/jcmturner/goidentity/v6).
// (Trap: the module cache also contains a v7 line — the v8 public API uses
// v8 types; the v7 imports inside the library are its own internals.)
package main

import (
	"log"
	"net/http"
	"strings"
	"time"

	goidentity "github.com/jcmturner/goidentity/v6"
	"github.com/jcmturner/gokrb5/v8/keytab"
	"github.com/jcmturner/gokrb5/v8/service"

	"github.com/jcmturner/gokrb5/v8/spnego"
)

// loadKerberosKeytab loads the service keytab for SPNEGO validation.
// A missing/unreadable keytab only disables auto-login (with a log line) —
// it never stops the server from starting or breaks the manual logins.
func (s *server) loadKerberosKeytab(path string) {
	if strings.TrimSpace(path) == "" {
		return
	}
	kt, err := keytab.Load(path)
	if err != nil {
		log.Printf("WARNING: Kerberos keytab %q could not be loaded (%v) — Windows auto-login disabled", path, err)
		return
	}
	s.krbKeytab = kt
	log.Printf("Kerberos auto-login enabled: keytab %q (%d entries), expected realm %q", path, len(kt.Entries), s.krbRealm)
}

// kerberosNegotiateHandler is the /api/admin/verify-negotiate endpoint.
// With no keytab it answers kerberos_not_configured (200, like
// ad_not_configured) so the client skips auto-login quietly. With a
// keytab the SPNEGO middleware does the 401 Negotiate dance first and
// only a validated ticket reaches the inner handler.
func (s *server) kerberosNegotiateHandler() http.HandlerFunc {
	if s.krbKeytab == nil {
		return func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "kerberos_not_configured", "messageFa": "ورود خودکار ویندوزی (Kerberos) پیکربندی نشده است."})
		}
	}
	// DecodePAC(false): the ticket's PAC is never used here (the roster is
	// authoritative for roles) and a MIT KDC ticket's PAC lacks the
	// KerbValidationInfo buffer gokrb5's PAC decoder requires — with PAC
	// decoding on, a perfectly valid MIT ticket fails validation. AD
	// tickets decode fine either way; off is correct for both.
	negotiate := spnego.SPNEGOKRB5Authenticate(http.HandlerFunc(s.handleAdminVerifyNegotiateInner), s.krbKeytab, service.Logger(log.Default()), service.DecodePAC(false))
	return func(w http.ResponseWriter, r *http.Request) {
		negotiate.ServeHTTP(w, r)
	}
}

// handleAdminVerifyNegotiateInner runs only after the SPNEGO middleware
// validated the ticket; the Kerberos identity is in the request context.
// It mirrors handleAdminVerifyAD's roster mapping and token issuance, so a
// Kerberos login is exactly as powerful as a manual AD SSO login — no more.
func (s *server) handleAdminVerifyNegotiateInner(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	fail := func() {
		// One generic code for every failure — distinct codes would let an
		// attacker enumerate roster membership (cf. SEC-AUDIT-M2).
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "kerberos_failed", "messageFa": "ورود خودکار ویندوزی ناموفق بود.", "fallback": true})
	}
	id := goidentity.FromHTTPRequestContext(r)
	if id == nil {
		s.audit("system", "auth.kerberos-fail", "ip="+ip+" reason=no-identity")
		fail()
		return
	}
	sam := strings.TrimSpace(id.UserName())
	realm := strings.TrimSpace(id.Domain())
	if sam == "" {
		s.audit("system", "auth.kerberos-fail", "ip="+ip+" reason=empty-principal")
		fail()
		return
	}
	if s.krbRealm != "" && !strings.EqualFold(realm, s.krbRealm) {
		s.audit("system", "auth.kerberos-fail", "ip="+ip+" user="+sam+" reason=realm-mismatch")
		fail()
		return
	}
	// SEC-AUDIT-C4: Kerberos logins share the 5-wrong-tries lockout with the
	// local and manual-AD logins.
	s.mu.Lock()
	locked := s.adminFailCheck(ip)
	s.mu.Unlock()
	if locked {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_locked", "messageFa": "تلاش‌های ناموفق زیاد است؛ ۶۰ ثانیه صبر کنید."})
		return
	}
	// Map to a roster entry (role/scopes) when the username matches. A
	// disabled entry must not log in this way either (cf. v2.13-TEST-OP).
	// AD-linked entries are fine here — their identity IS their AD identity.
	s.mu.Lock()
	roleID, entryID, entryName := "", "", ""
	for _, en := range s.admin.Roster {
		if en.Disabled {
			continue
		}
		if en.Username != "" && (strings.EqualFold(en.Username, sam) || strings.EqualFold(en.Name, sam)) {
			roleID, entryID, entryName = en.RoleID, en.ID, en.Name
			break
		}
	}
	if entryID == "" {
		s.audit("system", "auth.kerberos-fail", "ip="+ip+" user="+sam+" reason=not-in-roster")
		// v2.40-PORTALMERGE: کارمند — مثل verify-ad: اگر در roster نبود،
		// رکورد کاربر با همین کد ملی را بگیر و توکن کارمند صادر کن.
		if user, userID := s.portalUserByNationalID(sam); user != nil && userID != "" {
			empName := ""
			if fn, _ := user["firstName"].(string); fn != "" {
				empName = fn
			}
			if ln, _ := user["lastName"].(string); ln != "" {
				empName = strings.TrimSpace(empName + " " + ln)
			}
			if empName == "" {
				empName = sam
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
			s.audit("kerberos:"+sam, "auth.kerberos-ok", "ip="+ip+" role=role-emp entry="+userID)
			resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": empName, "username": sam, "roleId": "role-emp", "accountId": userID, "employee": true, "fromAD": true, "via": "kerberos"}
			if !s.tlsEnabled {
				resp["insecureTransport"] = true
				log.Printf("WARNING: Kerberos SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}
		s.adminFailNote(ip)
		s.mu.Unlock()
		fail()
		return
	}
	tok, err := newToken()
	if err != nil {
		s.mu.Unlock()
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: roleID, OperatorID: entryID} /*v2.87-AUTH-SESSION: SSO tokens honour the configured session timeout, like local logins*/
	s.mu.Unlock()
	s.adminFailReset(ip)
	s.audit("kerberos:"+sam, "auth.kerberos-ok", "ip="+ip+" role="+roleID+" entry="+entryID)
	name := entryName
	if name == "" {
		name = sam
	}
	resp := map[string]any{"ok": true, "token": tok, "level": "op", "name": name, "username": sam, "roleId": roleID, "fromAD": true, "via": "kerberos"}
	if !s.tlsEnabled {
		resp["insecureTransport"] = true
		log.Printf("WARNING: Kerberos SSO login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
	}
	writeJSON(w, http.StatusOK, resp)
}
