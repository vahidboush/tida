package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// TestRosterSyncDoesNotBlockHealth (v2.24-ROSTER-LOCK): a roster push
// with 14 plaintext passwords used to bcrypt all of them while holding
// the global lock (~7s), so every other request queued behind it and
// the client's 6s fetch timeout fired a sticky "server unavailable"
// dialog. Hashing now happens before the lock: a health check started
// while the sync is still hashing must answer fast (handleHealth takes
// s.mu.RLock, so it would wait out the whole bcrypt run under the old
// order — ~3.5s+ for 14 cost-10 hashes).
func TestRosterSyncDoesNotBlockHealth(t *testing.T) {
	s := newStoreServer(t)
	roster := make([]adminRosterEntry, 0, 14)
	for i := 1; i <= 14; i++ {
		roster = append(roster, adminRosterEntry{
			ID: "R-T" + fmt.Sprint(i), Name: "تست",
			Salt: "0123456789abcdef",
			// sha256("1234") — 64 hex, so validRosterEntry accepts it and
			// the sync bcrypts it (the slow path under test).
			Hash:     "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
			Username: "t" + fmt.Sprint(i), RoleID: "role-op",
		})
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		done <- postJSON(t, s, s.handleAdminRosterSync, map[string]any{
			"token": "test-sup-token", "roster": roster, "rosterVersion": 99,
		})
	}()
	time.Sleep(300 * time.Millisecond) // let the sync enter the bcrypt loop
	t0 := time.Now()
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleHealth(w, req)
	elapsed := time.Since(t0)
	if w.Code != 200 {
		t.Fatalf("health during sync: %d %s", w.Code, w.Body.String())
	}
	if elapsed > 1*time.Second {
		t.Fatalf("health during roster sync took %v (lock held during bcrypt)", elapsed)
	}
	rec := <-done
	if rec.Code != 200 {
		t.Fatalf("roster sync: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.admin.Roster) < 14 {
		t.Fatalf("roster sync did not land: %d entries", len(s.admin.Roster))
	}
}

// TestRosterSyncParallelHash (v2.24-ROSTER-SYNC-SPEED): the 33-entry
// demo roster carries 33 plaintext (sha256-hex) passwords. The sync
// must bcrypt every one of them — the parallel worker pool must not
// drop or corrupt entries (disjoint slice writes). Correctness only;
// the speed is proven by the drivers (v29/v210/v211 poll for the
// roster with a 15s timeout) and the client's 15s sync timeout.
func TestRosterSyncParallelHash(t *testing.T) {
	s := newStoreServer(t)
	roster := make([]adminRosterEntry, 0, 33)
	for i := 1; i <= 33; i++ {
		roster = append(roster, adminRosterEntry{
			ID: "R-D" + fmt.Sprint(i), Name: "تست",
			Salt:     "0123456789abcdef",
			Hash:     "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
			Username: "d" + fmt.Sprint(i), RoleID: "role-op",
		})
	}
	rec := postJSON(t, s, s.handleAdminRosterSync, map[string]any{
		"token": "test-sup-token", "roster": roster, "rosterVersion": 99,
	})
	if rec.Code != 200 {
		t.Fatalf("roster sync (33): %d %s", rec.Code, rec.Body.String())
	}
	if len(s.admin.Roster) != 33 {
		t.Fatalf("roster sync (33) landed %d entries, want 33", len(s.admin.Roster))
	}
	for _, e := range s.admin.Roster {
		if !bcryptStored(e.Hash) {
			t.Fatalf("entry %s was not bcrypt-hashed: %q", e.ID, e.Hash)
		}
	}
}
