package main

// AI tests (v2.5): sanitizer, settings switch + model change, gates,
// triage/draft against the mock Ollama, command confirm flow, alerts.
// The mock Ollama (work/mock_ollama.py, deterministic) is started once by
// TestMain on 127.0.0.1:11439; if it cannot start, the mock-dependent
// tests fail loudly (never silently skipped).

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

const aiTestMockPort = 11439
const aiTestMockURL = "http://127.0.0.1:11439"

var aiTestMockCmd *exec.Cmd

// نقطه ورود سوئیت تست AI: موک قطعی Ollama را برای همه تست‌ها بالا می‌آورد.
// AI suite entry point: starts the deterministic mock Ollama for all tests.
func TestMain(m *testing.M) {
	// Start the deterministic mock Ollama for the whole AI suite.
	cmd := exec.Command("python3", "mock_ollama.py", "--port", fmt.Sprint(aiTestMockPort))
	cmd.Dir = "."
	cmd.Stdout = os.Stderr
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		fmt.Fprintf(os.Stderr, "mock ollama start failed: %v\n", err)
		os.Exit(2)
	}
	aiTestMockCmd = cmd
	// Wait for the mock to answer /api/tags.
	deadline := time.Now().Add(10 * time.Second)
	ready := false
	for time.Now().Before(deadline) {
		resp, err := http.Get(aiTestMockURL + "/api/tags")
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == 200 {
				ready = true
				break
			}
		}
		time.Sleep(200 * time.Millisecond)
	}
	if !ready {
		// Fail loudly: a stale mock holding the port (or a bind
		// failure) must never turn into confusing 503s in the tests.
		fmt.Fprintf(os.Stderr, "mock ollama did not answer %s in 10s (stale mock on port %d? pkill -f mock_ollama.py)\n", aiTestMockURL, aiTestMockPort)
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		os.Exit(2)
	}
	// NB: os.Exit bypasses defers, so kill the mock explicitly.
	code := m.Run()
	_ = cmd.Process.Kill()
	_ = cmd.Wait()
	os.Exit(code)
}

// سید تیکت برای تست AI.
// Seeds a ticket for AI tests.
func aiTestSeedTicket(t *testing.T, s *server) {
	t.Helper()
	s.state.Tickets = []json.RawMessage{json.RawMessage(`{
		"id":"T-1","code":"T-1405-0001","title":"پرینتر طبقه دوم چاپ نمی‌کند",
		"desc":"پرینتر اتاق ۲۰۱ از صبح چاپ نمی‌کند؛ فوری نیاز است؛ کد ملی 1234567890 و موبایل 09123456789 را هم دارم",
		"type":"incident","categoryId":"tc-hardware","priority":"medium","status":"new",
		"requesterId":"U-1","assigneeId":"","createdAt":"2026-11-12T06:00:00.000Z",
		"updatedAt":"2026-11-12T06:00:00.000Z","messages":[],"history":[]}`)}
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"tc-hardware","name":"سخت افزار","slaFirstH":4,"slaResolveH":24}`), /*v2.35-GOTEST*/
		json.RawMessage(`{"id":"tc-software","name":"نرم افزار","slaFirstH":4,"slaResolveH":24}`),
		json.RawMessage(`{"id":"tc-network","name":"شبکه","slaFirstH":2,"slaResolveH":8}`),
	}
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-T1", Name: "علی رضایی", RoleID: "role-op"},
		{ID: "R-T2", Name: "سارا محمدی", RoleID: "role-op"},
	}
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","unit":"منطقه ۱"}`)}
}

// فعال‌کردن AI با مدل داده‌شده در تست.
// Enables AI with the given model in a test.
func aiTestEnable(t *testing.T, s *server, model string) {
	t.Helper()
	if model == "" {
		model = "qwen3.5:4b"
	}
	rec := postJSON(t, s, s.handleAISettings, map[string]any{
		"token": "test-sup-token", "enabled": true,
		"ollamaUrl": aiTestMockURL, "model": model, "timeoutSec": 30,
	})
	if rec.Code != 200 {
		t.Fatalf("enable AI: %d %s", rec.Code, rec.Body.String())
	}
}

// فراخوانی GET هندلر AI در تست.
// Calls an AI handler with GET in a test.
func aiTestGet(t *testing.T, s *server, h http.HandlerFunc, path string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

// شمارش رویدادهای ممیزی یک اقدام در تست.
// Counts audit events of an action in a test.
func aiTestAuditCount(t *testing.T, s *server, action string) int {
	t.Helper()
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM server_audit WHERE action=?`, action).Scan(&n)
	if err != nil {
		t.Fatalf("audit count: %v", err)
	}
	return n
}

// --- sanitizer ---

func TestAISanitize(t *testing.T) {
	if got := aiSanitizeText("کد ملی 1234567890"); strings.Contains(got, "1234567890") {
		t.Errorf("national id not redacted: %q", got)
	}
	if got := aiSanitizeText("تماس 09123456789"); strings.Contains(got, "09123456789") {
		t.Errorf("mobile not redacted: %q", got)
	}
	if got := aiSanitizeText("تماس +989123456789"); strings.Contains(got, "989123456789") {
		t.Errorf("+98 number not redacted: %q", got)
	}
	if got := aiSanitizeText("password: hunter2"); strings.Contains(got, "hunter2") {
		t.Errorf("credential not redacted: %q", got)
	}
	if got := aiSanitizeText("پرینتر چاپ نمی‌کند"); got != "پرینتر چاپ نمی‌کند" {
		t.Errorf("clean text changed: %q", got)
	}
	v := aiSanitizeValue(map[string]any{
		"title": "پرینتر", "nationalId": "1234567890",
		"phone": "09123456789", "password": "x", "nested": map[string]any{"token": "abc", "ok": 1},
	})
	m, _ := v.(map[string]any)
	if _, ok := m["nationalId"]; ok {
		t.Errorf("nationalId key not dropped")
	}
	if _, ok := m["phone"]; ok {
		t.Errorf("phone key not dropped")
	}
	if _, ok := m["password"]; ok {
		t.Errorf("password key not dropped")
	}
	if m["title"] != "پرینتر" {
		t.Errorf("title lost: %v", m)
	}
	nested, _ := m["nested"].(map[string]any)
	if _, ok := nested["token"]; ok {
		t.Errorf("nested token not dropped")
	}
	if nested["ok"] != 1 {
		t.Errorf("nested ok lost: %v", nested)
	}
}

// --- settings: default, validation, model change, health reports model ---

func TestAISettingsDefaultChangeAndHealth(t *testing.T) {
	s := newStoreServer(t)
	rec := aiTestGet(t, s, s.handleAISettings, "/api/ai/settings?token=test-sup-token")
	if rec.Code != 200 {
		t.Fatalf("settings get: %d %s", rec.Code, rec.Body.String())
	}
	var d struct {
		Enabled    bool   `json:"enabled"`
		OllamaURL  string `json:"ollamaUrl"`
		Model      string `json:"model"`
		TimeoutSec int    `json:"timeoutSec"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("settings decode: %v", err)
	}
	if d.Enabled {
		t.Errorf("default enabled = true, want false (AI is opt-in)")
	}
	if d.Model != "qwen3.5:4b" {
		t.Errorf("default model = %q, want qwen3.5:4b", d.Model)
	}
	if d.OllamaURL != "http://localhost:11434" {
		t.Errorf("default ollamaUrl = %q", d.OllamaURL)
	}
	// Bad inputs are refused.
	for _, bad := range []map[string]any{
		{"token": "test-sup-token", "enabled": true, "ollamaUrl": "http://localhost:11439", "model": "", "timeoutSec": 30},
		{"token": "test-sup-token", "enabled": true, "ollamaUrl": "ftp://x", "model": "qwen3:8b", "timeoutSec": 30},
		{"token": "test-sup-token", "enabled": true, "ollamaUrl": "http://user:pass@localhost:11439", "model": "qwen3:8b", "timeoutSec": 30},
		{"token": "test-sup-token", "enabled": true, "ollamaUrl": "http://localhost:11439", "model": "qwen3:8b", "timeoutSec": 1},
	} {
		r := postJSON(t, s, s.handleAISettings, bad)
		if r.Code != 400 {
			t.Errorf("bad settings accepted: %d %s", r.Code, r.Body.String())
		}
	}
	// Non-supervisor cannot change settings.
	r := postJSON(t, s, s.handleAISettings, map[string]any{"token": "nope", "enabled": true, "ollamaUrl": aiTestMockURL, "model": "qwen3:8b", "timeoutSec": 30})
	if r.Code != 401 {
		t.Errorf("non-sup settings write: %d, want 401", r.Code)
	}
	// Change the model: the setting sticks and health reports it.
	aiTestEnable(t, s, "llama3.2:3b")
	rec = aiTestGet(t, s, s.handleAISettings, "/api/ai/settings?token=test-sup-token")
	_ = json.Unmarshal(rec.Body.Bytes(), &d)
	if d.Model != "llama3.2:3b" || !d.Enabled {
		t.Errorf("settings after change: %+v", d)
	}
	rec = aiTestGet(t, s, s.handleAIHealth, "/api/ai/health?token=test-sup-token")
	var h struct {
		Enabled   bool   `json:"enabled"`
		Reachable bool   `json:"reachable"`
		Model     string `json:"model"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &h); err != nil {
		t.Fatalf("health decode: %v", err)
	}
	if !h.Enabled || !h.Reachable || h.Model != "llama3.2:3b" {
		t.Errorf("health = %+v, want enabled+reachable with model llama3.2:3b", h)
	}
}

// --- gates: disabled -> 503, Ollama down -> health false + triage 503 ---

func TestAIGateDisabled(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	for _, tc := range []struct {
		name string
		h    http.HandlerFunc
		body map[string]any
	}{
		{"triage", s.handleAITriage, map[string]any{"token": "test-sup-token", "ticketId": "T-1"}},
		{"draft", s.handleAIDraft, map[string]any{"token": "test-sup-token", "ticketId": "T-1"}},
		{"command", s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "ثبت تیکت تست"}},
		{"alerts-dismiss", s.handleAIAlertsDismiss, map[string]any{"token": "test-sup-token", "alertId": "x", "reason": "r"}},
	} {
		rec := postJSON(t, s, tc.h, tc.body)
		if rec.Code != 503 {
			t.Errorf("%s when disabled: %d, want 503", tc.name, rec.Code)
		}
	}
	rec := aiTestGet(t, s, s.handleAIAlerts, "/api/ai/alerts?token=test-sup-token")
	if rec.Code != 503 {
		t.Errorf("alerts when disabled: %d, want 503", rec.Code)
	}
	rec = aiTestGet(t, s, s.handleAIHealth, "/api/ai/health?token=test-sup-token")
	var h struct {
		Enabled   bool `json:"enabled"`
		Reachable bool `json:"reachable"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &h)
	if h.Enabled || h.Reachable {
		t.Errorf("health when disabled: %+v", h)
	}
}

// تست Ollama پایین: AI خاموش می‌شود و خطا می‌دهد.
// Test: Ollama down - AI switches off and errors.
func TestAIOllamaDown(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	rec := postJSON(t, s, s.handleAISettings, map[string]any{
		"token": "test-sup-token", "enabled": true,
		"ollamaUrl": "http://127.0.0.1:11999", "model": "qwen3:8b", "timeoutSec": 30,
	})
	if rec.Code != 200 {
		t.Fatalf("enable with dead ollama: %d", rec.Code)
	}
	rec = aiTestGet(t, s, s.handleAIHealth, "/api/ai/health?token=test-sup-token")
	var h struct {
		Reachable bool `json:"reachable"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &h)
	if h.Reachable {
		t.Errorf("health reachable with dead ollama")
	}
	rec = postJSON(t, s, s.handleAITriage, map[string]any{"token": "test-sup-token", "ticketId": "T-1"})
	if rec.Code != 503 {
		t.Errorf("triage with dead ollama: %d, want 503", rec.Code)
	}
}

// --- triage + draft against the mock; model actually sent is asserted ---

func TestAITriageAndDraft(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	aiTestEnable(t, s, "llama3.2:3b")

	rec := postJSON(t, s, s.handleAITriage, map[string]any{"token": "test-sup-token", "ticketId": "T-1"})
	if rec.Code != 200 {
		t.Fatalf("triage: %d %s", rec.Code, rec.Body.String())
	}
	var tr struct {
		Category   string  `json:"category"`
		CategoryID string  `json:"categoryId"`
		Priority   string  `json:"priority"`
		Confidence float64 `json:"confidence"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &tr); err != nil {
		t.Fatalf("triage decode: %v", err)
	}
	if tr.Category != "سخت افزار" || tr.CategoryID != "tc-hardware" || tr.Priority != "urgent" { /*v2.35-GOTEST*/
		t.Errorf("triage = %+v, want سخت افزار/tc-hardware/urgent", tr)
	}
	if tr.Confidence < 0 || tr.Confidence > 1 {
		t.Errorf("confidence out of range: %v", tr.Confidence)
	}
	if aiTestAuditCount(t, s, "ai.triage") != 1 {
		t.Errorf("ai.triage audit rows != 1")
	}
	// The server must send the CONFIGURED model to Ollama, not a hardcoded one.
	resp, err := http.Get(aiTestMockURL + "/__mock/last")
	if err != nil {
		t.Fatalf("mock last: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	var last struct {
		Model string `json:"model"`
	}
	_ = json.Unmarshal(body, &last)
	if last.Model != "llama3.2:3b" {
		t.Errorf("model sent to ollama = %q, want llama3.2:3b", last.Model)
	}

	rec = postJSON(t, s, s.handleAIDraft, map[string]any{"token": "test-sup-token", "ticketId": "T-1"})
	if rec.Code != 200 {
		t.Fatalf("draft: %d %s", rec.Code, rec.Body.String())
	}
	var dr struct {
		Draft string `json:"draft"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &dr); err != nil {
		t.Fatalf("draft decode: %v", err)
	}
	if dr.Draft == "" {
		t.Errorf("empty draft")
	}
	// PII from the ticket must never come back in a model reply.
	if strings.Contains(dr.Draft, "1234567890") || strings.Contains(dr.Draft, "09123456789") {
		t.Errorf("PII leaked into draft: %q", dr.Draft)
	}
	if aiTestAuditCount(t, s, "ai.draft") != 1 {
		t.Errorf("ai.draft audit rows != 1")
	}
	// Unknown ticket -> 404.
	rec = postJSON(t, s, s.handleAITriage, map[string]any{"token": "test-sup-token", "ticketId": "T-404"})
	if rec.Code != 404 {
		t.Errorf("triage unknown ticket: %d, want 404", rec.Code)
	}
}

// --- command: read executes, write needs confirm, confirm executes ---

func TestAICommandFlow(t *testing.T) {
	s := newStoreServer(t)
	aiTestSeedTicket(t, s)
	aiTestEnable(t, s, "")
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-T1"}

	// 1. Vague sentence -> a question, no action.
	rec := postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "سلام چطوری؟"})
	if rec.Code != 200 {
		t.Fatalf("vague command: %d %s", rec.Code, rec.Body.String())
	}
	var vague struct {
		Kind     string `json:"kind"`
		Question string `json:"question"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &vague)
	if vague.Kind != "question" || vague.Question == "" {
		t.Errorf("vague command = %+v, want kind=question", vague)
	}

	// 2. Read tool executes immediately.
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "جست‌وجوی تیکت پرینتر"})
	var res struct {
		Kind   string `json:"kind"`
		Tool   string `json:"tool"`
		Result struct {
			Count   int `json:"count"`
			Tickets []struct {
				Code string `json:"code"`
			} `json:"tickets"`
		} `json:"result"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &res)
	if rec.Code != 200 || res.Kind != "result" || res.Tool != "ticket.search" || res.Result.Count != 1 || res.Result.Tickets[0].Code != "T-1405-0001" {
		t.Errorf("search command: %d %+v", rec.Code, res)
	}

	// 3. Write tool -> confirm payload, nothing executed yet.
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "ثبت تیکت: پرینتر طبقه دوم چاپ نمی‌کند"})
	var conf struct {
		Kind      string `json:"kind"`
		Tool      string `json:"tool"`
		Preview   string `json:"preview"`
		ConfirmID string `json:"confirmId"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &conf)
	if rec.Code != 200 || conf.Kind != "confirm" || conf.Tool != "ticket.create" || conf.ConfirmID == "" || !strings.Contains(conf.Preview, "پرینتر طبقه دوم") {
		t.Fatalf("create command: %d %+v", rec.Code, conf)
	}
	if len(s.state.Tickets) != 1 {
		t.Fatalf("ticket created before confirm: %d tickets", len(s.state.Tickets))
	}
	// Wrong session cannot confirm it.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-op-token", "confirmId": conf.ConfirmID})
	if rec.Code != 403 {
		t.Errorf("confirm by other session: %d, want 403", rec.Code)
	}
	// Same session confirms -> ticket exists.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": conf.ConfirmID})
	if rec.Code != 200 {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Tickets) != 2 {
		t.Fatalf("tickets after confirm = %d, want 2", len(s.state.Tickets))
	}
	var created map[string]any
	_ = json.Unmarshal(s.state.Tickets[1], &created)
	if created["code"] != "T-1405-0002" {
		t.Errorf("created code = %v, want T-1405-0002 (sequence continues)", created["code"])
	}
	if created["status"] != "new" || created["priority"] != "medium" {
		t.Errorf("created ticket = %v", created)
	}
	if aiTestAuditCount(t, s, "ai.command.exec") != 1 {
		t.Errorf("ai.command.exec audit rows != 1")
	}
	// Confirm ids are single-use.
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": conf.ConfirmID})
	if rec.Code != 400 {
		t.Errorf("re-confirm: %d, want 400", rec.Code)
	}

	// 4. Assign via command + confirm (assignee by NAME).
	rec = postJSON(t, s, s.handleAICommand, map[string]any{"token": "test-sup-token", "text": "تیکت T-1405-0001 را به علی رضایی ارجاع بده"})
	var conf2 struct {
		Kind      string `json:"kind"`
		Preview   string `json:"preview"`
		ConfirmID string `json:"confirmId"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &conf2)
	if conf2.Kind != "confirm" || !strings.Contains(conf2.Preview, "علی رضایی") {
		t.Fatalf("assign command: %d %+v", rec.Code, conf2)
	}
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": conf2.ConfirmID})
	if rec.Code != 200 {
		t.Fatalf("assign confirm: %d %s", rec.Code, rec.Body.String())
	}
	var t1 map[string]any
	_ = json.Unmarshal(s.state.Tickets[0], &t1)
	if t1["assigneeId"] != "R-T1" {
		t.Errorf("assigneeId = %v, want R-T1", t1["assigneeId"])
	}
}

// --- validation unit checks (no Ollama needed) ---

func TestAIValidateToolCall(t *testing.T) {
	s := newTestServer()
	aiTestSeedTicket(t, s)
	view := fullView()
	if _, err := s.aiValidateToolCall(view, "ticket.fly", map[string]any{}); err == nil {
		t.Errorf("unknown tool accepted")
	}
	if _, err := s.aiValidateToolCall(view, "ticket.create", map[string]any{"title": "ab"}); err == nil {
		t.Errorf("short title accepted")
	}
	if _, err := s.aiValidateToolCall(view, "ticket.assign", map[string]any{"ticketRef": "T-1405-0001", "assignee": "کسی نیست"}); err == nil {
		t.Errorf("unknown assignee accepted")
	}
	if _, err := s.aiValidateToolCall(view, "ticket.set_status", map[string]any{"ticketRef": "T-1405-0001", "status": "flying"}); err == nil {
		t.Errorf("bad status accepted")
	}
	if _, err := s.aiValidateToolCall(view, "task.create", map[string]any{"title": "کاری", "due": "1405/13/99"}); err == nil {
		t.Errorf("bad due accepted")
	}
	if _, err := s.aiValidateToolCall(view, "ticket.assign", map[string]any{"ticketRef": "T-404", "assignee": "علی رضایی"}); err == nil {
		t.Errorf("unknown ticket accepted")
	}
	if p, err := s.aiValidateToolCall(view, "ticket.assign", map[string]any{"ticketRef": "T-1405-0001", "assignee": "علی رضایی"}); err != nil || !strings.Contains(p, "علی رضایی") {
		t.Errorf("valid assign rejected: %v %q", err, p)
	}
}

// v2.19-ABLGH-GATE: the AI ablagh.create tool needs the supervisor, or an
// operator with the supervisor-granted allowAblagh — same permission as
// the manual form and POST /api/ablagh.
func TestAIAblaghCreateGate(t *testing.T) {
	s := newTestServer()
	op := opView() // ungranted operator view
	if _, err := s.aiValidateToolCall(op, "ablagh.create", map[string]any{}); err == nil || err.Error() != "forbidden" {
		t.Errorf("ungranted operator validate: err = %v, want forbidden", err)
	}
	if _, err := s.aiExecWrite(op, "op", "ablagh.create", map[string]any{}); err == nil || err.Error() != "forbidden" {
		t.Errorf("ungranted operator exec: err = %v, want forbidden", err)
	}
	granted := opView()
	granted.allowAblagh = true
	if _, err := s.aiValidateToolCall(granted, "ablagh.create", map[string]any{}); err != nil && err.Error() == "forbidden" {
		t.Errorf("granted operator validate: forbidden, want a resolve error (or nil)")
	}
	if _, err := s.aiExecWrite(granted, "op", "ablagh.create", map[string]any{}); err != nil && err.Error() == "forbidden" {
		t.Errorf("granted operator exec: forbidden, want a resolve error (or nil)")
	}
}

// --- alerts: unanswered, overdue task, duplicate; dismiss works ---

func TestAIAlerts(t *testing.T) {
	s := newStoreServer(t)
	old := time.Now().Add(-25 * time.Hour).UTC().Format(time.RFC3339Nano)
	s.state.Tickets = []json.RawMessage{
		json.RawMessage(fmt.Sprintf(`{"id":"T-old","code":"T-1405-0001","title":"شبکه قطع شده","status":"new","requesterId":"","assigneeId":"","createdAt":%q,"messages":[],"history":[]}`, old)),
		json.RawMessage(fmt.Sprintf(`{"id":"T-open","code":"T-1405-0002","title":"پرینتر خراب است","status":"open","requesterId":"","assigneeId":"","createdAt":%q,"messages":[],"history":[]}`, time.Now().UTC().Format(time.RFC3339Nano))),
		json.RawMessage(fmt.Sprintf(`{"id":"T-done","code":"T-1405-0003","title":"پرینتر خراب است","status":"resolved","requesterId":"","assigneeId":"","createdAt":%q,"solution":"کابل برق عوض شد","messages":[],"history":[]}`, old)),
	}
	s.state.Tasks = []json.RawMessage{
		json.RawMessage(`{"id":"TSK-1","code":"TSK-1405-001","title":"نصب رک","status":"todo","assigneeId":"","due":"1405/01/01","projectId":"P-1"}`),
		json.RawMessage(`{"id":"TSK-2","code":"TSK-1405-002","title":"انجام‌شده","status":"done","assigneeId":"","due":"1405/01/01","projectId":"P-1"}`),
	}
	aiTestEnable(t, s, "")
	rec := aiTestGet(t, s, s.handleAIAlerts, "/api/ai/alerts?token=test-sup-token")
	if rec.Code != 200 {
		t.Fatalf("alerts: %d %s", rec.Code, rec.Body.String())
	}
	var out struct {
		Alerts []aiAlert `json:"alerts"`
		Count  int       `json:"count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	kinds := map[string]bool{}
	for _, a := range out.Alerts {
		kinds[a.Kind] = true
	}
	if out.Count != 3 || !kinds["unanswered"] || !kinds["overdue-task"] || !kinds["duplicate"] {
		t.Errorf("alerts = %+v, want unanswered+overdue-task+duplicate (3)", out)
	}
	// Dismiss the unanswered one with a reason.
	var unID string
	for _, a := range out.Alerts {
		if a.Kind == "unanswered" {
			unID = a.ID
		}
	}
	rec = postJSON(t, s, s.handleAIAlertsDismiss, map[string]any{"token": "test-sup-token", "alertId": unID, "reason": "در دست بررسی"})
	if rec.Code != 200 {
		t.Fatalf("dismiss: %d %s", rec.Code, rec.Body.String())
	}
	rec = aiTestGet(t, s, s.handleAIAlerts, "/api/ai/alerts?token=test-sup-token")
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if out.Count != 2 {
		t.Errorf("alerts after dismiss = %d, want 2", out.Count)
	}
	if aiTestAuditCount(t, s, "ai.alert.dismiss") != 1 {
		t.Errorf("ai.alert.dismiss audit rows != 1")
	}
	// Dismiss without a reason is refused.
	rec = postJSON(t, s, s.handleAIAlertsDismiss, map[string]any{"token": "test-sup-token", "alertId": "abc", "reason": ""})
	if rec.Code != 400 {
		t.Errorf("dismiss without reason: %d, want 400", rec.Code)
	}
}

// تست افزودن روز به تاریخ جلالی.
// Test: adding days to a Jalali date.
func TestAIAddJalaliDays(t *testing.T) {
	if got := aiAddJalaliDays("1405/08/21", 30); got != "1405/09/21" {
		t.Errorf("1405/08/21 + 30d = %q, want 1405/09/21", got)
	}
	if got := aiAddJalaliDays("1405/12/29", 1); got != "1406/01/01" {
		t.Errorf("1405/12/29 + 1d = %q, want 1406/01/01", got)
	}
}

// v2.28-ROUTING-GOVERN: an AI ablagh that moves a person to a new unit
// without an explicit OU must carry the OU along with the unit —
// otherwise unit and ou disagree and later tickets route to the OLD
// operator (V29-20). A non-transfer keeps the existing OU.
func TestAIResolveAblaghArgsOUFollowsUnit(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-T1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078","unit":"مالی و اقتصادی","ou":"مالی و اقتصادی","office":"ساختمان منطقه ۲","post":"مدیر واحد"}`)}
	view := roleView{full: true}
	base := map[string]any{"person": "حسین همدانی", "number": "۹۰۰۱", "date": "۱۴۰۵/۰۸/۱۷", "newPost": "کارشناس فناوری اطلاعات"}

	// Transfer without ou: ou must follow the new unit.
	args := map[string]any{"unit": "منطقه ۱"}
	for k, v := range base {
		args[k] = v
	}
	norm, _, err := s.aiResolveAblaghArgs(view, args)
	if err != nil {
		t.Fatalf("transfer resolve: %v", err)
	}
	if got := aiStr(norm, "ou"); got != "منطقه ۱" {
		t.Errorf("transfer ou = %q, want منطقه ۱", got)
	}

	// Non-transfer without ou: ou stays as it was.
	args2 := map[string]any{"unit": "مالی و اقتصادی"}
	for k, v := range base {
		args2[k] = v
	}
	norm2, _, err := s.aiResolveAblaghArgs(view, args2)
	if err != nil {
		t.Fatalf("non-transfer resolve: %v", err)
	}
	if got := aiStr(norm2, "ou"); got != "مالی و اقتصادی" {
		t.Errorf("non-transfer ou = %q, want مالی و اقتصادی", got)
	}

	// An explicit ou always wins.
	args3 := map[string]any{"unit": "منطقه ۱", "ou": "منطقه ۲"}
	for k, v := range base {
		args3[k] = v
	}
	norm3, _, err := s.aiResolveAblaghArgs(view, args3)
	if err != nil {
		t.Fatalf("explicit-ou resolve: %v", err)
	}
	if got := aiStr(norm3, "ou"); got != "منطقه ۲" {
		t.Errorf("explicit ou = %q, want منطقه ۲", got)
	}
}
