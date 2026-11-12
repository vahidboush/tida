package main

// v2.7 tests: ticket referral between راهبر/کارشناس — assignee change,
// history + change-log entries, role/coverage gates.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// فراخوانی هندلر ارجاع تیکت در تست.
// Calls the ticket-refer handler in a test.
func referTestCall(t *testing.T, s *server, ticketID, token, toID, note string) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(map[string]any{"token": token, "toId": toID, "note": note})
	req := httptest.NewRequest(http.MethodPost, "/api/tickets/"+ticketID+"/refer", bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleTicketRefer(rec, req)
	return rec
}

// خواندن تاریخچه تیکت در تست ارجاع.
// Reads a ticket's history in the refer test.
func referTestHistory(t *testing.T, s *server, ticketID string) []any {
	t.Helper()
	m := ablaghTestTicket(t, s, ticketID)
	h, _ := m["history"].([]any)
	return h
}

// تست ارجاع موفق تیکت.
// Test: successful ticket refer.
func TestTicketReferHappy(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s) // assigned to R-SW1 (a05)
	rec := referTestCall(t, s, tid, "test-op-sw1", "R-NET1", "به کارشناس شبکه ارجاع شد")
	if rec.Code != 200 {
		t.Fatalf("refer: %d %s", rec.Code, rec.Body.String())
	}
	m := ablaghTestTicket(t, s, tid)
	if aiStr(m, "assigneeId") != "R-NET1" {
		t.Errorf("assigneeId = %q, want R-NET1", aiStr(m, "assigneeId"))
	}
	hist := referTestHistory(t, s, tid)
	if len(hist) == 0 {
		t.Fatalf("ticket history empty after refer")
	}
	first, _ := hist[0].(map[string]any)
	if !strings.Contains(aiStr(first, "text"), "ارجاع شد") || !strings.Contains(aiStr(first, "text"), "نسرین هاشمی") {
		t.Errorf("history[0] = %q, want a referral entry naming the destination", aiStr(first, "text"))
	}
	// Change-log row: kind 'ticket', recordId = the ticket id.
	found := false
	for _, raw := range s.state.History {
		var h map[string]any
		if json.Unmarshal(raw, &h) != nil {
			continue
		}
		if aiStr(h, "kind") != "ticket" {
			continue
		}
		meta, _ := h["meta"].(map[string]any)
		if aiStr(meta, "recordId") == tid && strings.Contains(aiStr(h, "summary"), "ارجاع به") {
			found = true
		}
	}
	if !found {
		t.Errorf("no change-log row (kind ticket, recordId %s) for the referral", tid)
	}
}

// تست ارجاع تیکت توسط دیگری ممنوع است.
// Test: referring a ticket by someone else is forbidden.
func TestTicketReferForbiddenForOthers(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s) // assigned to R-SW1
	// Another expert (not the assignee) may not refer.
	rec := referTestCall(t, s, tid, "test-op-sw2", "R-NET1", "")
	if rec.Code != 403 {
		t.Errorf("refer by non-assignee: status %d, want 403", rec.Code)
	}
	// No token at all.
	rec2 := referTestCall(t, s, tid, "", "R-NET1", "")
	if rec2.Code != 401 {
		t.Errorf("refer without token: status %d, want 401", rec2.Code)
	}
	// A supervisor may refer any ticket.
	rec3 := referTestCall(t, s, tid, "test-sup-token", "R-NET1", "ارجاع توسط سرپرست")
	if rec3.Code != 200 {
		t.Errorf("refer by supervisor: status %d, want 200 (%s)", rec3.Code, rec3.Body.String())
	}
}

// تست ارجاع به مقصد نامعتبر.
// Test: refer to an invalid destination.
func TestTicketReferBadDestination(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	// Unknown roster id.
	if rec := referTestCall(t, s, tid, "test-op-sw1", "R-NOPE", ""); rec.Code != 400 {
		t.Errorf("refer to unknown id: status %d, want 400", rec.Code)
	}
	// Empty destination.
	if rec := referTestCall(t, s, tid, "test-op-sw1", "", ""); rec.Code != 400 {
		t.Errorf("refer to nobody: status %d, want 400", rec.Code)
	}
	// The current assignee (referring to oneself).
	if rec := referTestCall(t, s, tid, "test-op-sw1", "R-SW1", ""); rec.Code != 400 {
		t.Errorf("refer to self: status %d, want 400", rec.Code)
	}
	// A guest is not a referral destination.
	s.admin.Roster = append(s.admin.Roster, adminRosterEntry{ID: "R-GUEST1", Name: "مهمان", RoleID: "role-guest"})
	if rec := referTestCall(t, s, tid, "test-op-sw1", "R-GUEST1", ""); rec.Code != 400 {
		t.Errorf("refer to guest: status %d, want 400", rec.Code)
	}
}

// تست ارجاع: تیکت به راهبر تحت پوشش مقصد می‌رود.
// Test: refer - the ticket goes to the covering rahbar of the destination.
func TestTicketReferCoverage(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s) // requester unit: مالی و اقتصادی
	// R-OP2 covers only منطقه ۱ — referral must be refused.
	if rec := referTestCall(t, s, tid, "test-op-sw1", "R-OP2", ""); rec.Code != 400 {
		t.Errorf("refer to راهبر outside coverage: status %d, want 400", rec.Code)
	}
	// R-OP1 has empty scopes (everywhere) — allowed.
	if rec := referTestCall(t, s, tid, "test-op-sw1", "R-OP1", ""); rec.Code != 200 {
		t.Errorf("refer to راهبر with full coverage: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
}

// تست ارجاع تیکت حل‌شده.
// Test: referring a resolved ticket.
func TestTicketReferResolved(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	rec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "")
	if rec.Code != 200 {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	if rec := referTestCall(t, s, tid, "test-sup-token", "R-NET1", ""); rec.Code != 400 {
		t.Errorf("refer resolved ticket: status %d, want 400", rec.Code)
	}
}

// تست ارجاع تیکت ناشناخته: 404.
// Test: referring an unknown ticket: 404.
func TestTicketReferUnknownTicket(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	if rec := referTestCall(t, s, "T-NOPE", "test-sup-token", "R-NET1", ""); rec.Code != 404 {
		t.Errorf("refer unknown ticket: status %d, want 404", rec.Code)
	}
}
