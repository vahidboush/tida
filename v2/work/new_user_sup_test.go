// new_user_sup_test.go — v2.28-NEW-USER-SUP-ONLY: creating a user record
// is supervisor-only; editing an existing record stays allowed.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestNewUserSupOnly(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-op-1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
	// Seed one user as supervisor.
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// 1. /api/records: an operator may NOT create a new user — the
	// whole batch is refused with 403 forbidden-record (the same
	// pattern as a guest creating a task).
	rec2 := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-1",
		"records": []map[string]any{{"collection": "users", "id": "U-NEW",
			"data":        json.RawMessage(`{"id":"U-NEW","firstName":"تازه","lastName":"وارد","nationalId":"0099887701"}`),
			"baseVersion": 0}},
	})
	if rec2.Code != 403 || !strings.Contains(rec2.Body.String(), "forbidden-record") {
		t.Fatalf("op records post (create): %d %s, want 403 forbidden-record", rec2.Code, rec2.Body.String())
	}
	// 2. /api/records: the same operator MAY edit the existing user.
	// (baseVersion: the seeded record's version — read it back first.)
	get := func() int {
		req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-op-1", nil)
		req.RemoteAddr = "127.0.0.1:1234"
		w := httptest.NewRecorder()
		s.handleRecordsGet(w, req)
		if w.Code != 200 {
			t.Fatalf("records get: %d", w.Code)
		}
		var g struct {
			Records []struct {
				Collection string `json:"collection"`
				ID         string `json:"id"`
				Version    int    `json:"version"`
			} `json:"records"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &g); err != nil {
			t.Fatalf("records get decode: %v", err)
		}
		for _, r := range g.Records {
			if r.Collection == "users" && r.ID == "U-1" {
				return r.Version
			}
		}
		t.Fatal("U-1 missing from records get")
		return -1
	}
	rec3 := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-1",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","internalPhone":"09120000000"}`),
			"baseVersion": get()}},
	})
	if rec3.Code != 200 {
		t.Fatalf("op records post (edit): %d %s", rec3.Code, rec3.Body.String())
	}
	var post3 struct {
		Applied []string `json:"applied"`
	}
	_ = json.Unmarshal(rec3.Body.Bytes(), &post3)
	found := false
	for _, a := range post3.Applied {
		if a == "users:U-1" {
			found = true
		}
	}
	if !found {
		t.Fatalf("operator edit of an existing user must apply: %v body %s", post3.Applied, rec3.Body.String())
	}
	// 3. Whole-state POST: a new user smuggled in is dropped, the edit applies.
	v := s.requestView("test-op-1", "127.0.0.1")
	if v.full {
		t.Fatal("op view must not be full")
	}
	req := &stateRequest{
		Users: []json.RawMessage{
			json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","internalPhone":"09120000001"}`),
			json.RawMessage(`{"id":"U-NEW2","firstName":"قاچاق","lastName":"شده","nationalId":"0099887702"}`),
		},
	}
	s.mergeStatePostForView(req, v)
	ids := []string{}
	for _, raw := range req.Users {
		ids = append(ids, recordIDOf(raw))
	}
	if len(ids) != 1 || ids[0] != "U-1" {
		t.Fatalf("whole-state sanitize kept %v, want only [U-1]", ids)
	}
	// 4. Control: the supervisor CAN create via /api/records.
	rec4 := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-NEW3",
			"data":        json.RawMessage(`{"id":"U-NEW3","firstName":"سرپرست","lastName":"ساخته","nationalId":"0099887703"}`),
			"baseVersion": 0}},
	})
	if rec4.Code != 200 {
		t.Fatalf("sup records post (create): %d %s", rec4.Code, rec4.Body.String())
	}
	var post4 struct {
		Applied []string `json:"applied"`
	}
	_ = json.Unmarshal(rec4.Body.Bytes(), &post4)
	if len(post4.Applied) != 1 || !strings.Contains(post4.Applied[0], "U-NEW3") {
		t.Fatalf("supervisor create must apply: %v body %s", post4.Applied, rec4.Body.String())
	}
}
