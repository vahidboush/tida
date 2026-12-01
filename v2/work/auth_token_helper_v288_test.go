// auth_token_helper_v288_test.go — v2.88-AUTH-TOKEN-HELPER: one shared
// helper issues every session token.
//
// Before v2.88 each login path minted its token inline (newToken +
// adminTokens[...] with the same literal, copied seven times): local
// supervisor (verify), operator (verify-operator), operator password
// change (re-issue), AD (verify-ad, roster + employee) and Kerberos
// (verify-negotiate, roster + employee). Any future change to the
// claims or the expiry had to be repeated in all seven places — v2.87
// already proved the drift (SSO hardcoded 30 while local logins honoured
// the configured timeout). These tests pin the unified behaviour:
// issueSessionToken is the single issuance point, every path's token
// carries the same claims and the same expiry, and the reset token
// (Kind "reset") is untouched. The tests call the helper directly, so
// they do not compile against the pre-v2.88 code (negative control).
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"slices"
	"testing"
	"time"
)

// assertStoredToken288 checks the stored session token carries exactly
// the claims the helper was given, with expiry ~now+wantMin.
func assertStoredToken288(t *testing.T, s *server, tok, level, ip, roleID, operatorID string, serverScope []string, wantMin int) {
	t.Helper()
	s.mu.RLock()
	at, ok := s.adminTokens[tok]
	s.mu.RUnlock()
	if !ok {
		t.Fatalf("token %q not stored", tok)
	}
	if at.Kind != "session" || at.Level != level || at.IP != ip ||
		at.RoleID != roleID || at.OperatorID != operatorID || !slices.Equal(at.ServerScope, serverScope) {
		t.Fatalf("token claims: got %+v, want kind=session level=%s ip=%s role=%s operator=%s scope=%s",
			at, level, ip, roleID, operatorID, serverScope)
	}
	want := time.Now().Add(time.Duration(wantMin) * time.Minute)
	if at.Expires.Before(want.Add(-2*time.Minute)) || at.Expires.After(want.Add(2*time.Minute)) {
		t.Fatalf("token expiry: want ~now+%dmin, got %v", wantMin, at.Expires)
	}
}

// تست هلپر: هر سه شکل توکن همان claims و همان انقضا را می‌گیرند.
// Test: the helper issues identical claims/expiry for sup, roster-op
// and employee tokens; each call mints a distinct token.
func TestIssueSessionTokenClaims(t *testing.T) {
	s := newStoreServer(t)
	sup, err := s.issueSessionToken("sup", "127.0.0.1", "", "", nil)
	if err != nil {
		t.Fatalf("sup token: %v", err)
	}
	assertStoredToken288(t, s, sup, "sup", "127.0.0.1", "", "", nil, 30)
	op, err := s.issueSessionToken("op", "127.0.0.1", "role-op", "R-OP1", []string{"all"})
	if err != nil {
		t.Fatalf("op token: %v", err)
	}
	assertStoredToken288(t, s, op, "op", "127.0.0.1", "role-op", "R-OP1", []string{"all"}, 30)
	emp, err := s.issueSessionToken("op", "127.0.0.1", "role-emp", "U-1", nil)
	if err != nil {
		t.Fatalf("employee token: %v", err)
	}
	assertStoredToken288(t, s, emp, "op", "127.0.0.1", "role-emp", "U-1", nil, 30)
	if sup == op || sup == emp || op == emp {
		t.Fatalf("tokens must be distinct: %q %q %q", sup, op, emp)
	}
	if len(sup) != 32 || len(op) != 32 || len(emp) != 32 {
		t.Fatalf("tokens must be 32 hex chars: %q %q %q", sup, op, emp)
	}
}

// تست هلپر: مهلت پیکربندی‌شده (۱۲۰) روی توکن هلپر اعمال می‌شود.
// Test: the helper honours the configured session timeout.
func TestIssueSessionTokenHonorsConfiguredTimeout(t *testing.T) {
	s := newStoreServer(t)
	setSessionTimeout287(t, s, 120)
	tok, err := s.issueSessionToken("op", "127.0.0.1", "role-op", "R-OP1", []string{"all"})
	if err != nil {
		t.Fatalf("token: %v", err)
	}
	assertStoredToken288(t, s, tok, "op", "127.0.0.1", "role-op", "R-OP1", []string{"all"}, 120)
}

// تست سرتاسری: ورود سرپرست، اپراتور و کربرس (روستر + کارمند) همه از
// هلپر مشترک توکن می‌گیرند — همان claims، همان انقضا.
// Test: every login path issues through the shared helper.
func TestAllLoginPathsIssueThroughSharedHelper(t *testing.T) {
	s := newStoreServer(t)
	setSessionTimeout287(t, s, 120)

	// 1. Local supervisor login (verify).
	legacy := sha256.Sum256([]byte("00112233445566778899aabbccddeeff" + "\n" + "1234"))
	s.admin.Sup.Hash = hex.EncodeToString(legacy[:])
	s.admin.Sup.Salt = "00112233445566778899aabbccddeeff"
	rec := postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": hex.EncodeToString(legacy[:])})
	if rec.Code != 200 {
		t.Fatalf("sup verify: %d %s", rec.Code, rec.Body.String())
	}
	var supOut map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &supOut); err != nil {
		t.Fatalf("sup verify: bad json: %v", err)
	}
	supTok, _ := supOut["token"].(string)
	if supTok == "" {
		t.Fatalf("sup verify: no token in %v", supOut)
	}
	assertStoredToken288(t, s, supTok, "sup", "127.0.0.1", "", "", nil, 120)

	// 2. Operator login (verify-operator).
	s2 := seedRosterServerV243(t)
	setSessionTimeout287(t, s2, 120)
	hash := opClientHash243("aabbccddeeff00112233445566778899", "1234567890")
	code, out := callHandlerV243(t, s2.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"username":"vahid.boush","hash":"`+hash+`"}`)
	if code != http.StatusOK {
		t.Fatalf("operator verify: want 200, got %d (%v)", code, out)
	}
	opTok, _ := out["token"].(string)
	if opTok == "" {
		t.Fatalf("operator verify: no token in %v", out)
	}
	assertStoredToken288(t, s2, opTok, "op", "127.0.0.1", "role-op", "R-OP1", nil, 120)

	// 3. Kerberos roster path (verify-negotiate).
	s3 := newStoreServer(t)
	s3.admin.Roster = []adminRosterEntry{
		{ID: "op-krb", Name: "راهبر کربرس", Username: "2222222222", RoleID: "role-op"},
	}
	setSessionTimeout287(t, s3, 120)
	_, d := krbCall(t, s3, "2222222222", "KB.TEST")
	krbTok, _ := d["token"].(string)
	if krbTok == "" {
		t.Fatalf("kerberos verify: no token in %v", d)
	}
	assertStoredToken288(t, s3, krbTok, "op", "127.0.0.1", "role-op", "op-krb", nil, 120)

	// 4. Kerberos employee fallback (verify-negotiate, no roster entry).
	s4 := newStoreServer(t)
	s4.admin.Roster = []adminRosterEntry{}
	s4.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-KRB","firstName":"تستی","lastName":"کربرس","nationalId":"2222222222","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
	}
	setSessionTimeout287(t, s4, 120)
	_, d = krbCall(t, s4, "2222222222", "KB.TEST")
	empTok, _ := d["token"].(string)
	if empTok == "" || d["roleId"] != "role-emp" {
		t.Fatalf("kerberos employee: expected role-emp token, got %v", d)
	}
	assertStoredToken288(t, s4, empTok, "op", "127.0.0.1", "role-emp", "U-KRB", nil, 120)
}
