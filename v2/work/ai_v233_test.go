package main

// v2.33 AI tests: ticket.create with topicId + server routing,
// ticket.routing_preview + ticket.draft_reply read tools, triage topic
// helpers, and the agentMode settings switch. No Ollama needed — the tools
// are exercised directly (aiValidateToolCall / aiExecRead / aiExecWrite).

import (
	"encoding/json"
	"strings"
	"testing"
)

// سید دسته با موضوع + گروه پوشش برای تست AI.
// Seeds a category with topics + a coverage pool for AI tests.
func aiV233SeedRouting(t *testing.T, s *server) {
	t.Helper()
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"tc-com","name":"ارتباطات","slaFirstH":4,"slaResolveH":24,"topics":[{"id":"tc-com-3","name":"کارت ساعت","ownerRule":{"kind":"person","id":"R-T1"}},{"id":"tc-com-1","name":"ایمیل سازمانی"}]}`),
		json.RawMessage(`{"id":"tc-edu","name":"آموزش","slaFirstH":8,"slaResolveH":72,"topics":[{"id":"tc-edu-1","name":"درخواست آموزش"}]}`),
	}
	s.state.TicketPools = []json.RawMessage{
		json.RawMessage(`{"id":"pool-r2","name":"منطقه ۲","memberIds":["R-T1","R-T2"],"coverage":["منطقه ۲"]}`),
	}
	s.state.RoutingRules = []json.RawMessage{
		json.RawMessage(`{"id":"RR-T1","subjectKind":"topic","subjectId":"tc-edu-1","destKind":"pool","destId":"pool-r2"}`),
	}
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-T1", Name: "علی رضایی", RoleID: "role-op"},
		{ID: "R-T2", Name: "سارا محمدی", RoleID: "role-op"},
	}
}

func TestAIV233RoutingPreview(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	aiV233SeedRouting(t, s)
	view := roleView{full: true}

	// Topic owner wins.
	res, err := s.aiExecRead(view, "ticket.routing_preview", map[string]any{"categoryId": "tc-com", "topicId": "tc-com-3"})
	if err != nil {
		t.Fatalf("routing_preview: %v", err)
	}
	if got := aiStr(res, "assigneeId"); got != "R-T1" {
		t.Errorf("assigneeId = %q, want R-T1", got)
	}
	if got := aiStr(res, "assigneeName"); got != "علی رضایی" {
		t.Errorf("assigneeName = %q, want علی رضایی", got)
	}
	if got := aiStr(res, "reason"); !strings.Contains(got, "مالک موضوع") {
		t.Errorf("reason = %q, want it to mention مالک موضوع", got)
	}
	// General rule wins when the topic has no owner.
	res, err = s.aiExecRead(view, "ticket.routing_preview", map[string]any{"categoryId": "tc-edu", "topicId": "tc-edu-1"})
	if err != nil {
		t.Fatalf("routing_preview rule: %v", err)
	}
	if got := aiStr(res, "assigneeId"); got != "R-T1" && got != "R-T2" {
		t.Errorf("rule assigneeId = %q, want a pool-r2 member", got)
	}
	if got := aiStr(res, "reason"); !strings.Contains(got, "قانون ارجاع") {
		t.Errorf("rule reason = %q, want قانون ارجاع", got)
	}
	// Unknown category / topic are rejected.
	if _, err := s.aiExecRead(view, "ticket.routing_preview", map[string]any{"categoryId": "tc-nope"}); err == nil {
		t.Errorf("bad categoryId accepted")
	}
	if _, err := s.aiExecRead(view, "ticket.routing_preview", map[string]any{"categoryId": "tc-com", "topicId": "tc-nope"}); err == nil {
		t.Errorf("bad topicId accepted")
	}
}

func TestAIV233DraftReply(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	view := roleView{full: true}

	res, err := s.aiExecRead(view, "ticket.draft_reply", map[string]any{"ticketRef": "T-1405-0001"})
	if err != nil {
		t.Fatalf("draft_reply: %v", err)
	}
	draft := aiStr(res, "draft")
	if !strings.Contains(draft, "T-1405-0001") || !strings.Contains(draft, "پرینتر طبقه دوم") {
		t.Errorf("draft = %q, want code + title", draft)
	}
	if got := aiStr(res, "ticketCode"); got != "T-1405-0001" {
		t.Errorf("ticketCode = %q", got)
	}
	short, err := s.aiExecRead(view, "ticket.draft_reply", map[string]any{"ticketRef": "T-1405-0001", "tone": "short"})
	if err != nil {
		t.Fatalf("draft_reply short: %v", err)
	}
	if strings.Contains(aiStr(short, "draft"), "\n") {
		t.Errorf("short draft has newlines: %q", aiStr(short, "draft"))
	}
	if _, err := s.aiExecRead(view, "ticket.draft_reply", map[string]any{"ticketRef": "T-404"}); err == nil {
		t.Errorf("unknown ticket accepted")
	}
}

func TestAIV233TicketCreateWithTopic(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	aiV233SeedRouting(t, s)
	view := roleView{full: true}

	// Unknown topic is rejected at validation.
	if _, err := s.aiValidateToolCall(view, "ticket.create", map[string]any{"title": "کارت ساعت خراب است", "categoryId": "tc-com", "topicId": "tc-nope"}); err == nil {
		t.Errorf("bad topicId accepted by validation")
	}
	// Valid topic: preview names the topic and the routed owner.
	prev, err := s.aiValidateToolCall(view, "ticket.create", map[string]any{"title": "کارت ساعت خراب است", "categoryId": "tc-com", "topicId": "tc-com-3"})
	if err != nil {
		t.Fatalf("validate: %v", err)
	}
	if !strings.Contains(prev, "کارت ساعت") || !strings.Contains(prev, "علی رضایی") {
		t.Errorf("preview = %q, want topic + owner", prev)
	}
	// Exec: the ticket carries topicId + the routed assignee + a routing log.
	s.mu.Lock()
	res, err := s.aiExecWrite(view, "sup", "ticket.create", map[string]any{"title": "کارت ساعت خراب است", "categoryId": "tc-com", "topicId": "tc-com-3", "priority": "high"})
	s.mu.Unlock()
	if err != nil {
		t.Fatalf("exec: %v", err)
	}
	if got := aiStr(res, "assigneeId"); got != "R-T1" {
		t.Errorf("exec assigneeId = %q, want R-T1", got)
	}
	if got := aiStr(res, "routeReason"); !strings.Contains(got, "مالک موضوع") {
		t.Errorf("routeReason = %q", got)
	}
	var created map[string]any
	found := false
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == aiStr(res, "ticketId") {
			created, found = m, true
		}
	}
	if !found {
		t.Fatalf("created ticket not in state")
	}
	if aiStr(created, "topicId") != "tc-com-3" {
		t.Errorf("topicId = %q", aiStr(created, "topicId"))
	}
	if log, ok := created["routingLog"].([]any); !ok || len(log) == 0 {
		t.Errorf("routingLog missing: %v", created["routingLog"])
	}
}

func TestAIV233TopicHelpers(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	aiV233SeedRouting(t, s)

	topics := s.aiCategoryTopics("tc-com")
	if len(topics) != 2 || topics[0].ID != "tc-com-3" || topics[0].Name != "کارت ساعت" {
		t.Errorf("aiCategoryTopics = %+v", topics)
	}
	if id, name := s.aiResolveTopic("tc-com", "کارت ساعت"); id != "tc-com-3" || name != "کارت ساعت" {
		t.Errorf("resolve by name = %q/%q", id, name)
	}
	if id, name := s.aiResolveTopic("tc-com", "tc-com-1"); id != "tc-com-1" || name != "ایمیل سازمانی" {
		t.Errorf("resolve by id = %q/%q", id, name)
	}
	if id, name := s.aiResolveTopic("tc-com", "چیزی نیست"); id != "" || name != "" {
		t.Errorf("resolve unknown = %q/%q", id, name)
	}
	list := s.aiTopicListLocked()
	if !strings.Contains(list, "ارتباطات: کارت ساعت") {
		t.Errorf("topic list = %q", list)
	}
}

func TestAIV233AgentModeSetting(t *testing.T) {
	s := newStoreServer(t)
	// Default off.
	rec := aiTestGet(t, s, s.handleAISettings, "/api/ai/settings?token=test-sup-token")
	var g1 struct {
		AgentMode bool `json:"agentMode"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &g1)
	if g1.AgentMode {
		t.Errorf("agentMode defaults on")
	}
	// Round-trip through POST.
	rec = postJSON(t, s, s.handleAISettings, map[string]any{
		"token": "test-sup-token", "enabled": false, "agentMode": true,
		"ollamaUrl": aiTestMockURL, "model": "qwen3.5:4b", "timeoutSec": 30,
		"embedModel": "bge-m3", "whisperCmd": "",
	})
	if rec.Code != 200 {
		t.Fatalf("save agentMode: %d %s", rec.Code, rec.Body.String())
	}
	rec = aiTestGet(t, s, s.handleAISettings, "/api/ai/settings?token=test-sup-token")
	var g2 struct {
		AgentMode bool `json:"agentMode"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &g2)
	if !g2.AgentMode {
		t.Errorf("agentMode did not persist: %+v", g2)
	}
}
