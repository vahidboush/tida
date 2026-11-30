package main

// v2.73 tests: reject hash-only password submissions in
// checkNewPasswordLength (external-audit severe fix #2,
// v2.73-HASH-ONLY) — a request with an empty "password" and no "pwLen"
// cannot have its length verified, so it is rejected with a 400
// instead of being accepted. AD-linked roster entries are the one
// exception: their stored hash is a random unusable value (login via
// AD/SSO only), so handleAdminRosterAdd skips the check for them.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// تست: درخواست فقط-هش (بدون رمز و بدون pwLen) رد می‌شود.
// Test: a hash-only request (no password, no pwLen) is rejected.
func TestCheckNewPasswordLengthHashOnlyRejected(t *testing.T) {
	salt := "00112233445566778899aabbccddeeff"
	hash := sha256HexString(salt + "\n" + "somepassword")
	if _, msg := checkNewPasswordLength("", nil, salt, hash); msg == "" {
		t.Fatalf("hash-only: accepted, want rejection")
	} else if !strings.Contains(msg, "attestation") {
		t.Errorf("hash-only: error %q, want it to mention attestation", msg)
	}
}

// تست: رمز متنی کوتاه رد می‌شود.
// Test: a short plaintext password is rejected.
func TestCheckNewPasswordLengthShortPlaintextRejected(t *testing.T) {
	salt := "00112233445566778899aabbccddeeff"
	pw := "short"
	hash := sha256HexString(salt + "\n" + pw)
	if _, msg := checkNewPasswordLength(pw, nil, salt, hash); msg == "" {
		t.Fatalf("short plaintext: accepted, want rejection")
	} else if !strings.Contains(msg, "too short") {
		t.Errorf("short plaintext: error %q, want it to mention too short", msg)
	}
}

// تست: رمز متنی معتبر با هش سازگار پذیرفته می‌شود.
// Test: a valid plaintext password with a matching hash is accepted.
func TestCheckNewPasswordLengthValidPlaintextAccepted(t *testing.T) {
	salt := "00112233445566778899aabbccddeeff"
	pw := "ValidPass123"
	want := sha256HexString(salt + "\n" + pw)
	got, msg := checkNewPasswordLength(pw, nil, salt, want)
	if msg != "" {
		t.Fatalf("valid plaintext: rejected with %q", msg)
	}
	if got != want {
		t.Errorf("valid plaintext: returned hash %q, want %q", got, want)
	}
}

// تست: pwLen کوتاه رد می‌شود، pwLen کافی با هش پذیرفته می‌شود.
// Test: a short pwLen is rejected, a sufficient pwLen with a hash is accepted.
func TestCheckNewPasswordLengthPwLen(t *testing.T) {
	salt := "00112233445566778899aabbccddeeff"
	hash := sha256HexString(salt + "\n" + "somepassword12")
	short := 5
	if _, msg := checkNewPasswordLength("", &short, salt, hash); msg == "" {
		t.Fatalf("pwLen=5: accepted, want rejection")
	} else if !strings.Contains(msg, "too short") {
		t.Errorf("pwLen=5: error %q, want it to mention too short", msg)
	}
	ok := 12
	got, msg := checkNewPasswordLength("", &ok, salt, hash)
	if msg != "" {
		t.Fatalf("pwLen=12: rejected with %q", msg)
	}
	if got != hash {
		t.Errorf("pwLen=12: returned hash %q, want the client hash %q", got, hash)
	}
}

// تست: ست‌کردن سرپرست با درخواست فقط-هش 400 می‌دهد و چیزی ذخیره نمی‌شود.
// Test: admin setup with a hash-only request is 400 and stores nothing.
func TestHandleAdminSetupHashOnlyRejected(t *testing.T) {
	s := setupV272Server(t, "")
	salt := "00112233445566778899aabbccddeeff"
	body, _ := json.Marshal(map[string]any{
		"sup": map[string]any{
			"salt": salt,
			"hash": sha256HexString(salt + "\n" + "somepassword"),
		},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/admin/setup", bytes.NewReader(body))
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAdminSetup(rec, req)
	if rec.Code != 400 {
		t.Fatalf("hash-only setup: status %d, want 400 (%s)", rec.Code, rec.Body.String())
	}
	if s.admin.Sup.Hash != "" {
		t.Errorf("hash-only setup: supervisor hash was stored despite 400")
	}
}

// سرور تستی با توکن سرپرست برای تست‌های roster/add.
// Test server with a supervisor session token for roster/add tests.
func setupV273RosterServer(t *testing.T) *server {
	t.Helper()
	s := newTestServer()
	s.dir = t.TempDir()
	s.adminPath = s.dir + "/admin.json"
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	return s
}

// فراخوانی roster/add با ورودی داده‌شده و توکن سرپرست.
// Calls roster/add with the given entry and the supervisor token.
func rosterAddV273Call(t *testing.T, s *server, entry map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"token": "test-sup-token", "entry": entry})
	req := httptest.NewRequest(http.MethodPost, "/api/admin/roster/add", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleAdminRosterAdd(rec, req)
	return rec
}

// ورودی راهبر متصل به AD: هش تصادفی غیرقابل‌استفاده، بدون رمز.
// AD-linked operator entry: random unusable hash, no password.
func rosterAddV273ADEntry() map[string]any {
	return map[string]any{
		"id": "R-AD1", "name": "AD Operator", "username": "aduser1",
		"salt":   "00112233445566778899aabbccddeeff",
		"hash":   sha256HexString("random-unusable-ad-hash"),
		"roleId": "role-op", "adLinked": true,
	}
}

// تست: ورودی AD-linked با درخواست فقط-هش پذیرفته می‌شود (بدون رمز واقعی).
// Test: an AD-linked entry with a hash-only request is accepted (no real password).
func TestHandleAdminRosterAddADLinkedHashOnlyAccepted(t *testing.T) {
	s := setupV273RosterServer(t)
	rec := rosterAddV273Call(t, s, rosterAddV273ADEntry())
	if rec.Code != 200 {
		t.Fatalf("AD-linked hash-only add: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	found := false
	for _, e := range s.admin.Roster {
		if e.ID == "R-AD1" && e.AdLinked {
			found = true
		}
	}
	if !found {
		t.Errorf("AD-linked hash-only add: entry not stored in roster")
	}
}

// تست: ورودی غیر-AD با درخواست فقط-هش رد می‌شود.
// Test: a non-AD entry with a hash-only request is rejected.
func TestHandleAdminRosterAddHashOnlyRejected(t *testing.T) {
	s := setupV273RosterServer(t)
	entry := rosterAddV273ADEntry()
	entry["adLinked"] = false
	entry["id"] = "R-PLAIN1"
	rec := rosterAddV273Call(t, s, entry)
	if rec.Code != 400 {
		t.Fatalf("plain hash-only add: status %d, want 400 (%s)", rec.Code, rec.Body.String())
	}
	for _, e := range s.admin.Roster {
		if e.ID == "R-PLAIN1" {
			t.Errorf("plain hash-only add: entry was stored despite 400")
		}
	}
}
