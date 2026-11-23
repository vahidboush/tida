package main

// v2.9 tests: ablagh.create command flow (preview + confirm + engine),
// org.chart / org.coverage read tools, triage assigneeHint resolution
// to the covering راهبر, supervisor-only gate, Persian-digit dates.

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// سید v2.9: دو کاربر، چهار عضو roster (دو راهبر با پوشش، دو کارشناس
// با مسئولیت)، سه تیکت برای تریاژ.
// v2.9 seed: two users, four roster entries, three triage tickets.
func aiV29Seed(t *testing.T, s *server) {
	t.Helper()
	acc := func(checked ...string) []any {
		set := map[string]bool{}
		for _, k := range checked {
			set[k] = true
		}
		out := []any{}
		for _, c := range ablaghAccessCatalog {
			out = append(out, map[string]any{"key": c.Key, "title": "", "checked": set[c.Key], "note": ""})
		}
		return out
	}
	users := []any{
		map[string]any{"id": "U-1", "firstName": "حسین", "lastName": "همدانی", "nationalId": "1389296078",
			"unit": "منطقه ۱", "office": "ساختمان منطقه ۱", "post": "مدیر واحد", "accesses": acc("a01", "a03", "a04", "a10")},
		map[string]any{"id": "U-2", "firstName": "نسرین", "lastName": "هاشمی", "nationalId": "9118551095",
			"unit": "منطقه ۲", "office": "ساختمان منطقه ۲", "post": "کارشناس", "accesses": acc("a01", "a03")},
		map[string]any{"id": "U-3", "firstName": "رضا", "lastName": "همدانی", "nationalId": "1122334455",
			"unit": "منطقه ۲", "office": "ساختمان منطقه ۲", "post": "کارشناس", "accesses": acc("a01")},
	}
	raw := []json.RawMessage{}
	for _, u := range users {
		b, _ := json.Marshal(u)
		raw = append(raw, b)
	}
	s.state.Users = raw
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-T1", Name: "علی رضایی", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
		{ID: "R-T2", Name: "سارا محمدی", RoleID: "role-op", Scopes: []string{"منطقه ۲"}},
		{ID: "R-T3", Name: "نسرین هاشمی", RoleID: "role-net", Responsibilities: []string{"a08", "a09", "a10"}},
		{ID: "R-T4", Name: "عبدالله صادقی", RoleID: "role-sw", Responsibilities: []string{"a04", "a05"}},
	}
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"tc-hardware","name":"سخت افزار","slaFirstH":4,"slaResolveH":24}`), /*v2.35-GOTEST*/
		json.RawMessage(`{"id":"tc-software","name":"نرم افزار","slaFirstH":4,"slaResolveH":24}`),
		json.RawMessage(`{"id":"tc-network","name":"شبکه","slaFirstH":2,"slaResolveH":8}`),
	}
	mkTicket := func(id, code, title, desc, requester string) json.RawMessage {
		return json.RawMessage(`{"id":"` + id + `","code":"` + code + `","title":"` + title +
			`","desc":"` + desc + `","type":"incident","categoryId":"tc-hardware","priority":"medium","status":"new",` +
			`"requesterId":"` + requester + `","assigneeId":"","createdAt":"2026-11-12T06:00:00.000Z",` +
			`"updatedAt":"2026-11-12T06:00:00.000Z","messages":[],"history":[]}`)
	}
	s.state.Tickets = []json.RawMessage{
		mkTicket("T-9a", "T-1405-0009", "پرینتر طبقه دوم", "علی گفته پرینتر چاپ نمی‌کند", "U-1"),
		mkTicket("T-9b", "T-1405-0010", "پرینتر طبقه دوم", "سارا گفته پرینتر چاپ نمی‌کند", "U-1"),
		mkTicket("T-9c", "T-1405-0011", "پرینتر طبقه دوم", "علی گفته پرینتر چاپ نمی‌کند", "U-2"),
	}
}

// --- ablagh.create: preview + confirm + engine (mock Ollama) ---

func TestAIAblaghCommandFlow(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	aiTestEnable(t, s, "")
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-T1"}
	before := len(s.state.Tickets)

	// 1. Supervisor: ابلاغ command -> confirm payload, nothing executed yet.
	rec := postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token",
		"text": "ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات"})
	var conf struct {
		Kind      string `json:"kind"`
		Tool      string `json:"tool"`
		Preview   string `json:"preview"`
		ConfirmID string `json:"confirmId"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &conf)
	if rec.Code != 200 || conf.Kind != "confirm" || conf.Tool != "ablagh.create" || conf.ConfirmID == "" {
		t.Fatalf("ablagh command: %d %+v", rec.Code, conf)
	}
	for _, want := range []string{"حسین همدانی", "کارشناس فناوری اطلاعات", "منطقه ۱", "عبدالله صادقی", "علی رضایی"} {
		if !strings.Contains(conf.Preview, want) {
			t.Errorf("preview missing %q: %q", want, conf.Preview)
		}
	}
	if len(s.state.Tickets) != before {
		t.Fatalf("ticket created before confirm: %d tickets", len(s.state.Tickets))
	}
	// Wrong session cannot confirm it.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-op-token", "confirmId": conf.ConfirmID})
	if rec.Code != 403 {
		t.Errorf("confirm by other session: %d, want 403", rec.Code)
	}
	// Same session confirms -> one a05 ticket, person updated.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": conf.ConfirmID})
	if rec.Code != 200 {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	var done struct {
		Result struct {
			TicketCodes []string `json:"ticketCodes"`
			TicketIDs   []string `json:"ticketIds"`
			PersonID    string   `json:"personId"`
		} `json:"result"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &done)
	if len(done.Result.TicketCodes) != 1 || done.Result.PersonID != "U-1" {
		t.Fatalf("confirm result = %+v, want 1 ticket for U-1", done.Result)
	}
	if len(s.state.Tickets) != before+1 {
		t.Fatalf("tickets after confirm = %d, want %d", len(s.state.Tickets), before+1)
	}
	var nt map[string]any
	_ = json.Unmarshal(s.state.Tickets[0], &nt)
	if nt["accessKey"] != "a05" || nt["assigneeId"] != "R-T4" {
		t.Errorf("new ticket = accessKey %v assignee %v, want a05/R-T4", nt["accessKey"], nt["assigneeId"])
	}
	if cc, _ := nt["ccIds"].([]any); len(cc) != 1 || cc[0] != "R-T1" {
		t.Errorf("new ticket ccIds = %v, want [R-T1]", nt["ccIds"])
	}
	var u map[string]any
	_ = json.Unmarshal(s.state.Users[0], &u)
	if u["post"] != "کارشناس فناوری اطلاعات" || u["unit"] != "منطقه ۱" {
		t.Errorf("person after ablagh: post=%v unit=%v", u["post"], u["unit"])
	}
	if aiTestAuditCount(t, s, "ai.command.exec") != 1 {
		t.Errorf("ai.command.exec audit rows != 1")
	}
	// Confirm ids are single-use.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": conf.ConfirmID})
	if rec.Code != 400 {
		t.Errorf("re-confirm: %d, want 400", rec.Code)
	}

	// 2. Operator cannot file an ابلاغ at all (supervisor-only).
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-op-token",
		"text": "ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات"})
	if rec.Code != 400 {
		t.Errorf("operator ablagh command: %d, want 400", rec.Code)
	}

	// 3. Unknown person -> 400, nothing created.
	n := len(s.state.Tickets)
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token",
		"text": "ابلاغ آقای ناشناس به منطقه ۱ با نقش کارشناس فناوری اطلاعات"})
	if rec.Code != 400 {
		t.Errorf("unknown person command: %d, want 400", rec.Code)
	}
	if len(s.state.Tickets) != n {
		t.Errorf("tickets changed on unknown person: %d", len(s.state.Tickets))
	}

	// 4. Ambiguous last name ("همدانی" matches U-1 and U-3) -> 400.
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token",
		"text": "ابلاغ همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات"})
	if rec.Code != 400 {
		t.Errorf("ambiguous person command: %d, want 400", rec.Code)
	}
}

// --- org.chart / org.coverage (read tools, live data) ---

func TestAIOrgChartCoverage(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	aiTestEnable(t, s, "")

	rec := postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "چارت سازمان"})
	var chart struct {
		Kind   string `json:"kind"`
		Tool   string `json:"tool"`
		Result struct {
			Units []struct {
				Name  string `json:"name"`
				Count int    `json:"count"`
			} `json:"units"`
			Posts []struct {
				Name  string `json:"name"`
				Count int    `json:"count"`
			} `json:"posts"`
		} `json:"result"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &chart)
	if rec.Code != 200 || chart.Kind != "result" || chart.Tool != "org.chart" {
		t.Fatalf("org.chart command: %d %+v", rec.Code, chart)
	}
	found := map[string]int{}
	for _, u := range chart.Result.Units {
		found[u.Name] = u.Count
	}
	if found["منطقه ۱"] != 1 || found["منطقه ۲"] != 2 {
		t.Errorf("chart units = %v, want منطقه ۱:1 منطقه ۲:2", found)
	}

	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "پوشش منطقه ۱"})
	var cov struct {
		Kind   string `json:"kind"`
		Tool   string `json:"tool"`
		Result struct {
			Rahebaran []struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"rahebaran"`
			Experts []struct {
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"experts"`
		} `json:"result"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &cov)
	if rec.Code != 200 || cov.Kind != "result" || cov.Tool != "org.coverage" {
		t.Fatalf("org.coverage command: %d %+v", rec.Code, cov)
	}
	if len(cov.Result.Rahebaran) != 1 || cov.Result.Rahebaran[0].ID != "R-T1" {
		t.Errorf("coverage منطقه ۱ rahebaran = %+v, want [R-T1]", cov.Result.Rahebaran)
	}
	if len(cov.Result.Experts) != 2 {
		t.Errorf("coverage experts = %d, want 2", len(cov.Result.Experts))
	}

	// Direct: accessKey filter + no secrets leak.
	s.mu.RLock()
	res := s.aiOrgCoverage("", "a10")
	raw, _ := json.Marshal(res)
	s.mu.RUnlock()
	if strings.Contains(string(raw), "hash") || strings.Contains(string(raw), "salt") {
		t.Errorf("org.coverage leaks credentials")
	}
	experts, _ := res["experts"].([]map[string]any)
	if len(experts) != 1 {
		t.Errorf("org.coverage a10 experts = %d, want 1", len(experts))
	}
}

// --- triage: assigneeHint resolves to the covering راهبر ---

func TestAITriageAssigneeHint(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	aiTestEnable(t, s, "")

	triage := func(id string) (string, string) {
		t.Helper()
		rec := postJSON(t, s, s.handleAITriage, map[string]any{"token": "test-sup-token", "ticketId": id})
		if rec.Code != 200 {
			t.Fatalf("triage %s: %d %s", id, rec.Code, rec.Body.String())
		}
		var tr struct {
			AssigneeHint string `json:"assigneeHint"`
			AssigneeID   string `json:"assigneeId"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &tr)
		return tr.AssigneeHint, tr.AssigneeID
	}
	// Hint names the covering راهبر -> kept.
	if hint, id := triage("T-9a"); hint != "علی رضایی" || id != "R-T1" {
		t.Errorf("triage T-9a hint = %q/%q, want علی رضایی/R-T1", hint, id)
	}
	// Hint names a راهبر who does NOT cover the unit -> covering راهبر wins.
	if hint, id := triage("T-9b"); hint != "علی رضایی" || id != "R-T1" {
		t.Errorf("triage T-9b hint = %q/%q, want علی رضایی/R-T1 (fallback)", hint, id)
	}
	// Same hint, different unit (منطقه ۲) -> its own راهبر.
	if hint, id := triage("T-9c"); hint != "سارا محمدی" || id != "R-T2" {
		t.Errorf("triage T-9c hint = %q/%q, want سارا محمدی/R-T2", hint, id)
	}
}

// --- Persian digits + arg list helpers ---

func TestAIV29Helpers(t *testing.T) {
	if got := aiFaDigitsToEn("۱۴۰۵/۰۸/۲۱"); got != "1405/08/21" {
		t.Errorf("aiFaDigitsToEn = %q, want 1405/08/21", got)
	}
	if got := aiFaDigitsToEn("۹۰۰۱"); got != "9001" {
		t.Errorf("aiFaDigitsToEn = %q, want 9001", got)
	}
	list := aiArgStringList(map[string]any{"accesses": "a01,a03 a05،a10"}, "accesses")
	if len(list) != 4 || list[0] != "a01" || list[3] != "a10" {
		t.Errorf("aiArgStringList string = %v", list)
	}
	list = aiArgStringList(map[string]any{"accesses": []any{"a01", "a05"}}, "accesses")
	if len(list) != 2 || list[1] != "a05" {
		t.Errorf("aiArgStringList array = %v", list)
	}
}
