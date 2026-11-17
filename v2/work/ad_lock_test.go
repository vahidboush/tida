// ad_lock_test.go — v2.28-AD-SAFETY-LOCK: the one-way AD safety lock.
// No LDAP needed: the lock gate fires before any LDAP call.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func adLockStatus(t *testing.T, s *server) map[string]any {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/ad/status", nil)
	rec := httptest.NewRecorder()
	s.handleADStatus(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status: %d %s", rec.Code, rec.Body.String())
	}
	var j map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &j); err != nil {
		t.Fatalf("status json: %v", err)
	}
	return j
}

func TestADSafetyLock(t *testing.T) {
	// Unit rule first: the effective lock is SafetyLock OR version mismatch.
	if !adWritesLocked(adSettings{}) {
		t.Fatal("zero settings must be locked (fresh install defaults ON)")
	}
	if !adWritesLocked(adSettings{SafetyLock: false, SafetyLockVersion: "2.27"}) {
		t.Fatal("an unlock from an older version must re-lock")
	}
	if adWritesLocked(adSettings{SafetyLock: false, SafetyLockVersion: appVersion}) {
		t.Fatal("an unlock for the current version must be open")
	}
	if !adWritesLocked(adSettings{SafetyLock: true, SafetyLockVersion: appVersion}) {
		t.Fatal("an explicit lock must stay locked even for the current version")
	}

	s := adTestServer(t)
	// Save AD settings (LDAPS, password) — the lock stays ON: a fresh
	// settings save has never been unlocked for this version.
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
		"ouMap":    map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local"},
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	if got := adLockStatus(t, s)["safetyLock"]; got != true {
		t.Fatalf("status safetyLock after fresh settings: %v (want true)", got)
	}
	// A write attempt while locked gets 403, before any LDAP call.
	createBody := map[string]any{
		"token": "test-sup-token", "cn": "تست قفل", "givenName": "تست", "sn": "قفل",
		"samAccountName": "0099887700", "ou": "OU=People,DC=shahrdari,DC=local",
		"office": "منطقه ۱", "mail": "", "ablaghRef": "228-LOCK-1",
	}
	rec = adPost(t, s, s.handleADUserCreate, createBody)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("create while locked: %d (want 403) %s", rec.Code, rec.Body.String())
	}
	var ej map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &ej)
	if ej["error"] != "AD در حالت فقط‌خواندنی است" {
		t.Fatalf("create while locked error: %v (want the read-only message)", ej["error"])
	}
	// A non-supervisor cannot unlock.
	rec = adPost(t, s, s.handleADSafetyLock, map[string]any{"token": "test-op-token", "locked": false})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unlock with op token: %d (want 401)", rec.Code)
	}
	// Unlock (supervisor) -> writes pass the gate (they then fail at the
	// LDAP dial, which is not 403 — the gate is open).
	rec = adPost(t, s, s.handleADSafetyLock, map[string]any{"token": "test-sup-token", "locked": false})
	if rec.Code != 200 {
		t.Fatalf("unlock: %d %s", rec.Code, rec.Body.String())
	}
	if got := adLockStatus(t, s)["safetyLock"]; got != false {
		t.Fatalf("status safetyLock after unlock: %v (want false)", got)
	}
	rec = adPost(t, s, s.handleADUserCreate, createBody)
	if rec.Code == http.StatusForbidden {
		t.Fatalf("create after unlock: still 403 %s", rec.Body.String())
	}
	// Changing any connection setting re-locks automatically.
	rec = adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.2", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": "",
		"ouMap":    map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local"},
	})
	if rec.Code != 200 {
		t.Fatalf("settings change: %d %s", rec.Code, rec.Body.String())
	}
	if got := adLockStatus(t, s)["safetyLock"]; got != true {
		t.Fatalf("status safetyLock after connection change: %v (want true)", got)
	}
	rec = adPost(t, s, s.handleADUserCreate, createBody)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("create after connection change: %d (want 403)", rec.Code)
	}
	// Re-locking is one click and always works.
	rec = adPost(t, s, s.handleADSafetyLock, map[string]any{"token": "test-sup-token", "locked": true})
	if rec.Code != 200 {
		t.Fatalf("re-lock: %d %s", rec.Code, rec.Body.String())
	}
	if got := adLockStatus(t, s)["safetyLock"]; got != true {
		t.Fatalf("status safetyLock after re-lock: %v (want true)", got)
	}
}
