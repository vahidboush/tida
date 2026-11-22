// routing_test.go — v2.33-ROUTE tests (pure state logic, no LDAP).
package main

import (
	"encoding/json"
	"testing"
	"time"
)

func routeTestServer(t *testing.T) *server {
	t.Helper()
	s := newTestServer()
	raw := func(v any) json.RawMessage {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	s.state.Roles = []json.RawMessage{
		raw(map[string]any{"id": "role-op", "name": "راهبر", "level": "op"}),
		raw(map[string]any{"id": "role-topic", "name": "مسئول موضوع", "level": "op"}),
		raw(map[string]any{"id": "role-net", "name": "کارشناس شبکه", "level": "op"}),
	}
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-1", Name: "رضا یکم", RoleID: "role-op", Scopes: []string{"منطقه ۲", "منطقه ۳"}},
		{ID: "R-2", Name: "سارا دوم", RoleID: "role-op", Scopes: []string{"منطقه ۲", "منطقه ۳"}},
		{ID: "R-3", Name: "اداری مرکز", RoleID: "role-topic"},
		{ID: "R-4", Name: "آموزش مرکز", RoleID: "role-topic"},
	}
	s.state.Users = []json.RawMessage{
		raw(map[string]any{"id": "U-1", "firstName": "رضا", "lastName": "یکم", "nationalId": "1111111111", "unit": "منطقه ۲", "status": "در حال کار"}),
		raw(map[string]any{"id": "U-2", "firstName": "سارا", "lastName": "دوم", "nationalId": "2222222222", "unit": "منطقه ۲", "status": "در حال کار"}),
		raw(map[string]any{"id": "U-9", "firstName": "حسین", "lastName": "همدانی", "nationalId": "9999999999", "unit": "منطقه ۳", "ou": "منطقه ۳", "status": "در حال کار"}),
		raw(map[string]any{"id": "U-8", "firstName": "شورا", "lastName": "نشین", "nationalId": "8888888888", "unit": "شورا", "ou": "شورا", "status": "در حال کار"}),
	}
	s.state.TicketCategories = []json.RawMessage{
		raw(map[string]any{"id": "tc-com", "name": "ارتباطات", "topics": []any{
			map[string]any{"id": "tc-com-3", "name": "کارت ساعت", "ownerRule": map[string]any{"kind": "person", "id": "R-3"}},
			map[string]any{"id": "tc-com-1", "name": "ایمیل سازمانی"},
		}}),
		raw(map[string]any{"id": "tc-edu", "name": "آموزش", "defaultAssigneeId": "R-4", "topics": []any{
			map[string]any{"id": "tc-edu-1", "name": "درخواست آموزش کار با سامانه"},
		}}),
		raw(map[string]any{"id": "tc-hw", "name": "سخت‌افزار", "topics": []any{
			map[string]any{"id": "tc-hw-1", "name": "کامپیوتر رومیزی"},
		}}),
	}
	s.state.TicketPools = []json.RawMessage{
		raw(map[string]any{"id": "pool-2", "name": "منطقه ۲", "memberIds": []string{"R-1", "R-2"}, "coverage": []string{"منطقه ۲", "منطقه ۳"}}),
	}
	s.state.RoutingRules = []json.RawMessage{
		raw(map[string]any{"id": "rr-1", "subjectKind": "server", "subjectId": "SRV-1", "destKind": "person", "destId": "R-1"}),
	}
	s.state.Absences = []json.RawMessage{}
	return s
}

// تست: مالک موضوع بر مکان تقدم دارد (کارت ساعت از منطقه ۳ → امور اداری).
// Test: topic owner beats location (timecard ticket from region 3 -> admin expert).
func TestRouteTopicOwnerBeatsLocation(t *testing.T) {
	s := routeTestServer(t)
	id, how, _ := s.routeTicketGo(map[string]any{"categoryId": "tc-com", "topicId": "tc-com-3", "requesterId": "U-9"}, true)
	if id != "R-3" {
		t.Fatalf("topic owner: got %q, want R-3 (how=%s)", id, how)
	}
}

// تست: چرخش گروه پوشش (R-1، R-2، R-1).
// Test: pool rotation cycles R-1, R-2, R-1.
func TestRoutePoolRotation(t *testing.T) {
	s := routeTestServer(t)
	tk := map[string]any{"categoryId": "tc-hw", "topicId": "tc-hw-1", "requesterId": "U-9"}
	want := []string{"R-1", "R-2", "R-1"}
	for i, w := range want {
		id, _, _ := s.routeTicketGo(tk, true)
		if id != w {
			t.Fatalf("rotation step %d: got %q, want %q", i, id, w)
		}
	}
}

// تست: پیش‌نمایش اشاره‌گر را جلو نمی‌برد.
// Test: preview does not advance the pointer.
func TestRoutePreviewNoAdvance(t *testing.T) {
	s := routeTestServer(t)
	tk := map[string]any{"categoryId": "tc-hw", "topicId": "tc-hw-1", "requesterId": "U-9"}
	a, _, _ := s.routeTicketGo(tk, false)
	b, _, _ := s.routeTicketGo(tk, false)
	if a != b {
		t.Fatalf("preview advanced the pointer: %q then %q", a, b)
	}
}

// تست: غیبت — غایب از چرخه حذف و جایگزین جایش می‌نشیند (بدون تکرار).
// Test: absence — the absent member leaves the cycle, the substitute takes the slot (no duplicates).
func TestRouteAbsenceSubstitute(t *testing.T) {
	s := routeTestServer(t)
	today := time.Now().Format("2006-01-02")
	b, _ := json.Marshal(map[string]any{"id": "ab-1", "personId": "R-1", "kind": "مرخصی", "from": today, "to": today, "substituteId": "R-2"})
	s.state.Absences = []json.RawMessage{b}
	tk := map[string]any{"categoryId": "tc-hw", "topicId": "tc-hw-1", "requesterId": "U-9"}
	for i := 0; i < 3; i++ {
		id, _, _ := s.routeTicketGo(tk, true)
		if id != "R-2" {
			t.Fatalf("absence step %d: got %q, want R-2 (substitute)", i, id)
		}
	}
}

// تست: بدون پوشش → صف سرپرست (خالی) — وقتی هیچ راهبر واجد شرایطی نیست.
// Test: no coverage -> supervisor queue (empty assignee) when no operator is eligible.
func TestRouteNoCoverageSupervisorQueue(t *testing.T) {
	s := routeTestServer(t)
	// فقط راهبرهای دارای پوشش منطقه ۲/۳ بمانند؛ برای «شورا» کسی واجد شرایط نیست.
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-1", Name: "رضا یکم", RoleID: "role-op", Scopes: []string{"منطقه ۲", "منطقه ۳"}},
		{ID: "R-2", Name: "سارا دوم", RoleID: "role-op", Scopes: []string{"منطقه ۲", "منطقه ۳"}},
	}
	tk := map[string]any{"categoryId": "tc-hw", "topicId": "tc-hw-1", "requesterId": "U-8"}
	id, how, _ := s.routeTicketGo(tk, true)
	if id != "" {
		t.Fatalf("no coverage: got assignee %q, want empty (how=%s)", id, how)
	}
}

// تست: مسئول پیش‌فرض دسته (آموزش → R-4) و قانون عمومی سرور.
// Test: category default assignee and the general server rule.
func TestRouteCategoryDefaultAndServerRule(t *testing.T) {
	s := routeTestServer(t)
	id, _, _ := s.routeTicketGo(map[string]any{"categoryId": "tc-edu", "topicId": "tc-edu-1", "requesterId": "U-9"}, true)
	if id != "R-4" {
		t.Fatalf("category default: got %q, want R-4", id)
	}
	id, _, _ = s.routeTicketGo(map[string]any{"categoryId": "tc-hw", "topicId": "tc-hw-1", "requesterId": "U-9", "serverId": "SRV-1"}, true)
	if id != "R-1" {
		t.Fatalf("server rule: got %q, want R-1", id)
	}
}
