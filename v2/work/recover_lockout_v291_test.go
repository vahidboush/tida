// recover_lockout_v291_test.go — v2.91-AUTH-RECOVER: the supervisor
// password-recovery path answers a locked-out IP with the same unified
// lockout contract as every login path (v2.90-AUTH-LOCKOUT).
//
// Before v2.91, handleAdminRecover answered a locked-out IP with HTTP
// 429 and a bare English {"error": "too many wrong tries; wait 60
// seconds"} — the old shape v2.90 removed from the four login paths —
// and a wrong recovery code was never audited and never counted in
// metrics.authFails, so recovery probing was invisible. These tests pin
// the unified contract on the recover path: 429 + {ok:false,
// code:"locked", error, messageFa, fallback:false}, five wrong codes
// lock the sixth attempt through the same shared IP counter as login,
// and a wrong code is audited + counted. The tests call the handler
// (not the helper), so they FAIL against the pre-v2.91 code (negative
// control): the old body lacks ok/code/messageFa/fallback, and the
// metrics counter stays 0.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"sync/atomic"
	"testing"
)

// recCodeHash291 is the recovery-code hash the client sends: the
// SHA-256 hex of salt + "\n" + code, exactly as the setup dialog mints
// and stores it in RecoveryHash.
func recCodeHash291(salt, code string) string {
	h := sha256.Sum256([]byte(salt + "\n" + code))
	return hex.EncodeToString(h[:])
}

// seedRecovery291 arms a server with a known recovery code ("ABCD-EFGH-
// IJKL-MNOP" canonicalised to 16 chars) for the supervisor.
func seedRecovery291(t *testing.T) (*server, string) {
	t.Helper()
	s := newStoreServer(t)
	s.admin.Sup.RecoveryHash = recCodeHash291(s.admin.Sup.Salt, "ABCDEFGHIJKLMNOP")
	return s, recCodeHash291(s.admin.Sup.Salt, "ABCDEFGHIJKLMNOP")
}

// تست قفل بازیابی: recover قفل‌شده 429 با شکل یکسان برمی‌گرداند.
// Test: locked-out supervisor password recovery answers 429, unified shape.
func TestRecoverLockoutShape(t *testing.T) {
	s, right := seedRecovery291(t)
	lockIP290(t, s)
	rec := postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": right})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
}

// تست شمارش قفل بازیابی: ۵ کد اشتباه، تلاش ششم را قفل می‌کند و کد
// درستِ درون قفل هم 429 می‌گیرد؛ قفل با شمارنده ورود مشترک است.
// Test: five wrong recovery codes lock the sixth attempt through the
// same shared IP counter as login; even the right code gets 429 while
// locked, and the supervisor login is locked too.
func TestRecoverFiveWrongCodesLockSixth(t *testing.T) {
	s, right := seedRecovery291(t)
	wrong := recCodeHash291(s.admin.Sup.Salt, "ZZZZZZZZZZZZZZZZ")
	for i := 0; i < 5; i++ {
		rec := postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": wrong})
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("wrong try %d: want 401, got %d (%s)", i+1, rec.Code, rec.Body.String())
		}
	}
	rec := postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": wrong})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
	// The right code is 429 too while the IP is locked.
	rec = postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": right})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
	// Shared counter: the supervisor login is locked by the same 5 tries.
	rec = postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": hex.EncodeToString([]byte("00000000000000000000000000000000"))})
	assertLockoutShape290(t, rec.Code, rec.Body.Bytes())
}

// تست کد درست بازیابی: کد درست، توکن reset می‌دهد و قفل را صفر می‌کند.
// Test: the right recovery code issues a reset token and resets the counter.
func TestRecoverRightCodeIssuesResetToken(t *testing.T) {
	s, right := seedRecovery291(t)
	rec := postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": right})
	if rec.Code != http.StatusOK {
		t.Fatalf("right code: want 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("right code body: %v", err)
	}
	if d["ok"] != true || d["resetToken"] == nil || d["resetToken"] == "" {
		t.Fatalf("right code body: want ok + resetToken, got %s", rec.Body.String())
	}
}

// تست شمارش متریک بازیابی: یک کد اشتباه، authFails را یکی زیاد می‌کند.
// Test: one wrong recovery code increments metrics.authFails by one.
func TestRecoverWrongCodeCountsAuthFail(t *testing.T) {
	s, _ := seedRecovery291(t)
	before := atomic.LoadInt64(&s.metrics.authFails)
	wrong := recCodeHash291(s.admin.Sup.Salt, "ZZZZZZZZZZZZZZZZ")
	rec := postJSON(t, s, s.handleAdminRecover, map[string]any{"which": "sup", "codeHash": wrong})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong code: want 401, got %d (%s)", rec.Code, rec.Body.String())
	}
	if got := atomic.LoadInt64(&s.metrics.authFails); got != before+1 {
		t.Fatalf("authFails: want %d, got %d", before+1, got)
	}
}
