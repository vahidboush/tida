package main

// v2.74 tests: roster/sync audit decision (full audit v2.74,
// v2.74-AUDIT-ROSTER-SYNC).
//
// Question from v2.73: should /api/admin/roster/sync also reject
// hash-only passwords? Answer: NO — and this test pins why:
//   - roster/sync is supervisor-token-authenticated (unlike the
//     pre-auth setup endpoints the v2.73 fix covers), so only a caller
//     who already holds the supervisor token can push;
//   - every password entering the roster is already length-attested
//     at roster/add and roster/reset time (checkNewPasswordLength);
//     a sync push only re-sends those already-validated credentials
//     (the bulk push carries no pwLen field at all);
//   - rejecting hash-only here would break every bulk roster push
//     (renames, removals, offline edits) with no security gain.
// The bulk push of an unchanged, already-validated roster must keep
// succeeding with 200.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// تست: پوش عمده روسترِ ازپیش‌اعتبارسنجی‌شده همچنان پذیرفته می‌شود.
// Test: a bulk push of an already-validated roster is still accepted.
func TestHandleAdminRosterSyncUnchangedRosterAccepted(t *testing.T) {
	s := setupV273RosterServer(t)
	salt := "00112233445566778899aabbccddeeff"
	hash := sha256HexString(salt + "\n" + "FixtureOp1234")
	entry := adminRosterEntry{
		ID: "R-SYNC1", Name: "Sync Operator", Username: "syncop1",
		Salt: salt, Hash: hash, RoleID: "role-op",
	}
	// As if the entry was validated at roster/add time (pwLen attested).
	s.admin.Roster = []adminRosterEntry{entry}
	s.admin.RosterVersion = 1

	body, _ := json.Marshal(map[string]any{
		"token":         "test-sup-token",
		"roster":        []adminRosterEntry{entry},
		"rosterVersion": 2,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/admin/roster/sync", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleAdminRosterSync(rec, req)
	if rec.Code != 200 {
		t.Fatalf("unchanged roster sync: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	var resp map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil || resp["ok"] != true {
		t.Fatalf("unchanged roster sync: bad body %s", rec.Body.String())
	}
	if s.admin.RosterVersion != 2 {
		t.Errorf("unchanged roster sync: rosterVersion %d, want 2", s.admin.RosterVersion)
	}
	found := false
	for _, e := range s.admin.Roster {
		if e.ID == "R-SYNC1" {
			found = true
		}
	}
	if !found {
		t.Errorf("unchanged roster sync: entry R-SYNC1 lost from roster")
	}
}

// تست: پوش روستر بدون توکن معتبر سرپرست همچنان رد می‌شود.
// Test: a roster push without a valid supervisor token is rejected.
func TestHandleAdminRosterSyncRequiresSupervisorToken(t *testing.T) {
	s := setupV273RosterServer(t)
	body, _ := json.Marshal(map[string]any{
		"token":         "wrong-token",
		"roster":        []adminRosterEntry{},
		"rosterVersion": 1,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/admin/roster/sync", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleAdminRosterSync(rec, req)
	if rec.Code != 401 {
		t.Fatalf("unauthenticated roster sync: status %d, want 401 (%s)", rec.Code, rec.Body.String())
	}
}
