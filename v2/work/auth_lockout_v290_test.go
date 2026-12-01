// auth_lockout_v290_test.go — v2.90-AUTH-LOCKOUT: one lockout contract
// for every login path.
//
// Before v2.90 the local logins (verify / verify-operator) answered a
// locked-out IP with HTTP 429 and a bare English {"error": "too many
// wrong tries; wait 60 seconds"}, while AD (verify-ad) and Kerberos
// (verify-negotiate) answered HTTP 200 with {ok:false,
// code:"ad_locked", messageFa} — two shapes, two codes, and the client
// had no single lockout shape to recognise (no 429 handling on the SSO
// dialog at all). These tests pin the unified contract: every one of the
// four login paths answers a locked-out IP with HTTP 429 and the same
// JSON body {ok:false, code:"locked", error, messageFa, fallback:false},
// so the login dialog can show the Persian message on every path.
// The tests call the handlers (not the helper), so they FAIL against
// the pre-v2.90 code (negative control): local paths lack ok/code/
// messageFa/fallback, SSO paths answer 200 with code ad_locked.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"testing"
)

// lockIP290 seeds a 5-failure lockout for 127.0.0.1 through the real
// counting mechanism (5 x adminFailNote), exactly as five wrong
// passwords would.
func lockIP290(t *testing.T, s *server) {
	t.Helper()
	for i := 0; i < 5; i++ {
		s.adminFailNote("127.0.0.1")
	}
	if !s.adminFailCheck("127.0.0.1") {
		t.Fatal("lockout not armed after 5 adminFailNote calls")
	}
}

// assertLockoutShape290 pins the unified lockout response: HTTP 429
// with the same JSON body on every login path.
func assertLockoutShape290(t *testing.T, code int, body []byte) {
	t.Helper()
	if code != http.StatusTooManyRequests {
		t.Fatalf("lockout status: want 429, got %d (%s)", code, string(body))
	}
	var d map[string]any
	if err := json.Unmarshal(body, &d); err != nil {
		t.Fatalf("lockout body is not JSON: %v (%s)", err, string(body))
	}
	if d["ok"] != false {
		t.Fatalf("lockout body ok: want false, got %v (%s)", d["ok"], string(body))
	}
	if d["code"] != "locked" {
		t.Fatalf("lockout body code: want \"locked\", got %v (%s)", d["code"], string(body))
	}
	if d["messageFa"] != "تلاش‌های ناموفق زیاد است؛ ۶۰ ثانیه صبر کنید." {
		t.Fatalf("lockout body messageFa: got %v (%s)", d["messageFa"], string(body))
	}
	if d["error"] != "too many wrong tries; wait 60 seconds" {
		t.Fatalf("lockout body error: got %v (%s)", d["error"], string(body))
	}
	if d["fallback"] != false {
		t.Fatalf("lockout body fallback: want false, got %v (%s)", d["fallback"], string(body))
	}
}

// تست قفل سرپرست: verify قفل‌شده 429 با شکل یکسان برمی‌گرداند.
// Test: locked-out supervisor login (verify) answers 429, unified shape.
func TestLockoutSupervisorVerify(t *testing.T) {
	s := newStoreServer(t)
	lockIP290(t, s)
	rec := postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": hex.EncodeToString([]byte("00000000000000000000000000000000"))})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
}

// تست قفل اپراتور: verify-operator قفل‌شده 429 با شکل یکسان برمی‌گرداند.
// Test: locked-out operator login (verify-operator) answers 429, unified shape.
func TestLockoutOperatorVerify(t *testing.T) {
	s := seedRosterServerV243(t)
	lockIP290(t, s)
	code, out := callHandlerV243(t, s.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"username":"vahid.boush","hash":"0000000000000000000000000000000000000000000000000000000000000000"}`)
	b, _ := json.Marshal(out)
	assertLockoutShape290(t, code, b)
}

// تست قفل AD: verify-ad قفل‌شده 429 با شکل یکسان برمی‌گرداند — بدون
// تماس LDAP (بررسی قفل پیش از شماره‌گیری AD است).
// Test: locked-out AD login (verify-ad) answers 429, unified shape —
// no LDAP dial (the lockout check runs before any dial).
func TestLockoutADVerify(t *testing.T) {
	s := newStoreServer(t)
	lockIP290(t, s)
	code, out := callHandlerV243(t, s.handleAdminVerifyAD, http.MethodPost, "/api/admin/verify-ad", "", `{"username":"m.mhmdian","password":"wrong"}`)
	b, _ := json.Marshal(out)
	assertLockoutShape290(t, code, b)
}

// تست قفل کربرس: verify-negotiate قفل‌شده 429 با شکل یکسان برمی‌گرداند.
// Test: locked-out Kerberos login (verify-negotiate) answers 429, unified shape.
func TestLockoutKerberosVerify(t *testing.T) {
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "op-krb", Name: "راهبر کربرس", Username: "2222222222", RoleID: "role-op"},
	}
	lockIP290(t, s)
	code, d := krbCall(t, s, "2222222222", "KB.TEST")
	b, _ := json.Marshal(d)
	assertLockoutShape290(t, code, b)
}

// تست شمارش قفل: ۵ رمز اشتباه سرپرست، تلاش ششم را قفل می‌کند (۵/۶۰
// دست‌نخورده) و رمز درستِ درون قفل هم 429 می‌گیرد.
// Test: five wrong supervisor passwords lock the sixth attempt (the
// 5-failures/60-seconds rule is unchanged); even the right password
// gets 429 while locked.
func TestLockoutAfterFiveWrongSupTries(t *testing.T) {
	s := newStoreServer(t)
	supSalt := "00112233445566778899aabbccddeeff"
	// Pin the real supervisor password ("1234") first, so the final
	// attempt below is genuinely the right password.
	right := sha256.Sum256([]byte(supSalt + "\n" + "1234"))
	s.admin.Sup.Hash = hex.EncodeToString(right[:])
	s.admin.Sup.Salt = supSalt
	wrong := sha256.Sum256([]byte(supSalt + "\n" + "wrong-password"))
	wrongHex := hex.EncodeToString(wrong[:])
	for i := 0; i < 5; i++ {
		rec := postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": wrongHex})
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("wrong try %d: want 401, got %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	rec := postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": wrongHex})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
	// The correct password is 429 too while the IP is locked.
	rec = postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": hex.EncodeToString(right[:])})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
}
