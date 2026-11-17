package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

// refgate tests (v2.24, Bug 5): reference data is supervisor-only on
// write. The two save paths enforce it differently, by design:
//   - /api/records (an explicit per-record write): refused with 403.
//   - whole-state POST (an echo of the client's local state): the
//     server re-injects its own copy (server-wins merge) and the save
//     succeeds. Refusing here was tried first and broke legitimate
//     saves: the client boots with seed reference data (ROLE_SEED and
//     friends) and only overwrites it from the server when the
//     server's list is non-empty, so an operator on a fresh server
//     always posts seed roles against the server's empty roles — a
//     false positive that failed the save and showed the sticky
//     "server unavailable" dialog (v224 driver, audit
//     state.ref-denied). The sanitizing is audited
//     (state.ref-sanitized) for visibility.

func seedRefState(t *testing.T, s *server) {
	t.Helper()
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"stats":            json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"}]}`),
		"bookOverrides":    json.RawMessage(`{"seq":{"duty":32}}`),
		"roles":            []json.RawMessage{json.RawMessage(`{"id":"role-op","name":"راهبر"}`)},
		"departments":      []json.RawMessage{json.RawMessage(`{"id":"D1","name":"اداره یک"}`)},
		"ticketCategories": []json.RawMessage{json.RawMessage(`{"id":"C1","name":"دسته یک"}`)},
		"accessTypes":      []json.RawMessage{json.RawMessage(`{"id":"A1","name":"دسترسی یک"}`)},
		"userStatuses":     []json.RawMessage{json.RawMessage(`{"id":"S1","name":"وضعیت یک"}`)},
		"cannedReplies":    []json.RawMessage{json.RawMessage(`{"id":"R1","text":"پاسخ یک"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed ref state: %d %s", rec.Code, rec.Body.String())
	}
}

func opRefToken(t *testing.T, s *server) string {
	t.Helper()
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-OP1"}
	// Roster entry so the test operator has the production defaults
	// (tickets.manage allowed unless denied).
	s.admin.Roster = []adminRosterEntry{{ID: "R-OP1", Name: "راهبر تست", RoleID: "role-op"}}
	return "test-op-token"
}

// echoStateBody builds a whole-state POST body that echoes the server's
// current reference sections verbatim (what a legitimate operator client
// sends), with mutate applied first when given.
func echoStateBody(s *server, token string, mutate func(map[string]any)) map[string]any {
	body := map[string]any{
		"baseVersion": s.state.Version, "token": token,
		"stats": s.state.Stats, "bookOverrides": s.state.BookOverrides,
		"roles": s.state.Roles, "departments": s.state.Departments,
		"ticketCategories": s.state.TicketCategories,
		"accessTypes":      s.state.AccessTypes,
		"userStatuses":     s.state.UserStatuses,
		"cannedReplies":    s.state.CannedReplies,
	}
	if mutate != nil {
		mutate(body)
	}
	return body
}

func TestRefGateWholeStateOpUnitsSanitized(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"},{"n":"واحد تازه","g":"گروه ۱"}]}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("op units change: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	units, ok := statsUnitsOf(s.state.Stats)
	if !ok || !jsonValueEqual(units, json.RawMessage(`[{"n":"واحد الف","g":"گروه ۱"}]`)) {
		t.Fatalf("server units changed by an op POST: %s", string(units))
	}
}

func TestRefGateWholeStateOpEchoPasses(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, nil))
	if rec.Code != 200 {
		t.Fatalf("legit op echo: want 200, got %d %s", rec.Code, rec.Body.String())
	}
}

// TestRefGateWholeStateOpUnitsSanitizedEmptyServer covers the V224-31
// hole: on a fresh server (no units key in stats), an op whole-state
// POST carrying units must still be sanitized — the server keeps no
// units — not pass the injected units through.
func TestRefGateWholeStateOpUnitsSanitizedEmptyServer(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": tok,
		"stats": json.RawMessage(`{"units":[{"n":"واحد تزریقی","g":"گروه ۱"}]}`),
	})
	if rec.Code != 200 {
		t.Fatalf("op units inject on empty server: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	units, _ := statsUnitsOf(s.state.Stats)
	if !jsonValueEqual(units, json.RawMessage(`[]`)) {
		t.Fatalf("server units changed by an op POST on an empty server: %s", string(units))
	}
}
func TestRefGateWholeStateOpEachRefSectionSanitized(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	one := func(raw string) []json.RawMessage { return []json.RawMessage{json.RawMessage(raw)} }
	cases := []struct {
		name   string
		mutate func(map[string]any)
	}{
		{"roles", func(b map[string]any) {
			b["roles"] = one(`{"id":"role-op","name":"راهبر عوض‌شده"}`)
		}},
		{"departments", func(b map[string]any) {
			b["departments"] = one(`{"id":"D1","name":"اداره عوض‌شده"}`)
		}},
		{"ticketCategories", func(b map[string]any) {
			b["ticketCategories"] = one(`{"id":"C1","name":"دسته عوض‌شده"}`)
		}},
		{"accessTypes", func(b map[string]any) {
			b["accessTypes"] = one(`{"id":"A1","name":"دسترسی عوض‌شده"}`)
		}},
		{"userStatuses", func(b map[string]any) {
			b["userStatuses"] = one(`{"id":"S1","name":"وضعیت عوض‌شده"}`)
		}},
		{"cannedReplies", func(b map[string]any) {
			b["cannedReplies"] = one(`{"id":"R1","text":"پاسخ عوض‌شده"}`)
		}},
		{"bookOverrides", func(b map[string]any) {
			b["bookOverrides"] = json.RawMessage(`{"seq":{"duty":33}}`)
		}},
	}
	for _, c := range cases {
		rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, c.mutate))
		if rec.Code != 200 {
			t.Fatalf("%s: want 200 (sanitized), got %d %s", c.name, rec.Code, rec.Body.String())
		}
	}
	// None of the injections landed: the server still holds the seed.
	if !jsonValueEqual(rawListJSON(s.state.Roles), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"role-op","name":"راهبر"}`)})) {
		t.Fatalf("roles changed by op POSTs: %s", string(rawListJSON(s.state.Roles)))
	}
	if !jsonValueEqual(rawListJSON(s.state.Departments), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"D1","name":"اداره یک"}`)})) {
		t.Fatalf("departments changed by op POSTs: %s", string(rawListJSON(s.state.Departments)))
	}
	if !jsonValueEqual(rawListJSON(s.state.TicketCategories), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"C1","name":"دسته یک"}`)})) {
		t.Fatalf("ticketCategories changed by op POSTs: %s", string(rawListJSON(s.state.TicketCategories)))
	}
	if !jsonValueEqual(rawListJSON(s.state.AccessTypes), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"A1","name":"دسترسی یک"}`)})) {
		t.Fatalf("accessTypes changed by op POSTs: %s", string(rawListJSON(s.state.AccessTypes)))
	}
	if !jsonValueEqual(rawListJSON(s.state.UserStatuses), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"S1","name":"وضعیت یک"}`)})) {
		t.Fatalf("userStatuses changed by op POSTs: %s", string(rawListJSON(s.state.UserStatuses)))
	}
	if !jsonValueEqual(rawListJSON(s.state.CannedReplies), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"R1","text":"پاسخ یک"}`)})) {
		t.Fatalf("cannedReplies changed by op POSTs: %s", string(rawListJSON(s.state.CannedReplies)))
	}
	if !jsonValueEqual(s.state.BookOverrides, json.RawMessage(`{"seq":{"duty":32}}`)) {
		t.Fatalf("bookOverrides changed by op POSTs: %s", string(s.state.BookOverrides))
	}
}

// TestRefGateWholeStateOpSeedRolesPass is the regression test for the
// v224 driver false positive: the client boots with the 6 standard
// roles (ROLE_SEED). Since v2.30 (item 11) a fresh server seeds the
// same 6 roles, so an operator save carrying the cap-less seed roles
// must succeed (200) and the server must keep its own seeded roles
// (with caps) — not fail with 403 and show the "server unavailable"
// dialog.
func TestRefGateWholeStateOpSeedRolesPass(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	seedRoles := []json.RawMessage{
		json.RawMessage(`{"id":"role-admin","name":"مدیر","level":"sup"}`),
		json.RawMessage(`{"id":"role-sup","name":"سرپرست","level":"sup"}`),
		json.RawMessage(`{"id":"role-net","name":"کارشناس شبکه و سخت افزار","level":"op"}`),
		json.RawMessage(`{"id":"role-sw","name":"کارشناس نرم افزار","level":"op"}`),
		json.RawMessage(`{"id":"role-op","name":"راهبر","level":"op"}`),
		json.RawMessage(`{"id":"role-guest","name":"مهمان","level":"op"}`),
	}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": tok,
		"roles": seedRoles,
	})
	if rec.Code != 200 {
		t.Fatalf("op seed-roles save: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Roles) != 6 {
		t.Fatalf("server roles changed by an op seed-roles save: %v", s.state.Roles)
	}
	if !strings.Contains(string(s.state.Roles[0]), `"caps"`) {
		t.Fatalf("server seeded roles lost their caps: %s", string(s.state.Roles[0]))
	}
}

func TestRefGateWholeStateSupUnitsOK(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, "test-sup-token", func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"},{"n":"واحد تازه","g":"گروه ۱"}]}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("sup units change: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	units, _ := statsUnitsOf(s.state.Stats)
	if !strings.Contains(string(units), "واحد تازه") {
		t.Fatalf("sup units change did not land: %s", string(units))
	}
}

func TestRefGateRecordsRefCollections403(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	for _, coll := range []string{"roles", "departments", "ticketCategories", "accessTypes", "userStatuses", "cannedReplies"} {
		rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": tok,
			"records": []map[string]any{{
				"collection": coll, "id": "X1",
				"data":        json.RawMessage(`{"id":"X1","name":"تازه"}`),
				"baseVersion": 0,
			}},
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("records %s: want 403, got %d %s", coll, rec.Code, rec.Body.String())
		}
	}
}

func TestRefGateRecordsSingletons403(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	for _, id := range []string{"stats", "bookOverrides"} {
		rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": tok,
			"records": []map[string]any{{
				"collection": "singletons", "id": id,
				"data":        json.RawMessage(`{"units":[]}`),
				"baseVersion": 0,
			}},
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("records singletons/%s: want 403, got %d %s", id, rec.Code, rec.Body.String())
		}
	}
}

func TestRefGateRecordsOpWritesStillWork(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	// v2.28-NEW-USER-SUP-ONLY: creating a user record is supervisor-only
	// now — an operator create is refused (403). Editing an existing user
	// still applies (the role matrix is unchanged for edits).
	rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "users", "id": "U-9",
			"data":        json.RawMessage(`{"id":"U-9","firstName":"تست","lastName":"تستی"}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("op users create: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	// The supervisor creates the user; the operator's edit of it applies.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{
			"collection": "users", "id": "U-9",
			"data":        json.RawMessage(`{"id":"U-9","firstName":"تست","lastName":"تستی"}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("sup users create: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "users", "id": "U-9",
			"data":        json.RawMessage(`{"id":"U-9","firstName":"تست","lastName":"تستی","internalPhone":"1234"}`),
			"baseVersion": 1,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("op users edit: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	// A ticket assigned to the operator still applies.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "tickets", "id": "T-1",
			"data":        json.RawMessage(`{"id":"T-1","title":"تیکت تست","assigneeId":"R-OP1"}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("op own ticket: want 200, got %d %s", rec.Code, rec.Body.String())
	}
}
