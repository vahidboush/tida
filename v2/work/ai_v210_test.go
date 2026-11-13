package main

// v2.10 tests: RAG (book chunks, keyword fallback with dead Ollama,
// mock embeddings, ticket sources, /api/ai/index gate) + voice intake
// end-to-end (multipart -> mock whisper -> ablagh.create preview +
// confirm) + voice error paths. Mock Ollama runs on 11439 (TestMain
// in ai_test.go); mock whisper is work/mock_whisper.py (deterministic).

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// aiV210EnableWhisper enables AI with the mock Ollama and the given
// whisper command ("" = voice intake unconfigured).
func aiV210EnableWhisper(t *testing.T, s *server, whisperCmd string) {
	t.Helper()
	rec := postJSON(t, s, s.handleAISettings, map[string]any{
		"token": "test-sup-token", "enabled": true,
		"ollamaUrl": aiTestMockURL, "model": "qwen3.5:4b", "timeoutSec": 30,
		"embedModel": "bge-m3", "whisperCmd": whisperCmd,
	})
	if rec.Code != 200 {
		t.Fatalf("enable AI with whisper: %d %s", rec.Code, rec.Body.String())
	}
}

// aiV210PostVoice posts a multipart voice-intake request in a test.
func aiV210PostVoice(t *testing.T, s *server, token, filename string, content []byte) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("token", token)
	fw, err := mw.CreateFormFile("audio", filename)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write(content)
	_ = mw.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/ai/voice-intake", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAIVoiceIntake(rec, req)
	return rec
}

// --- RAG: embedded book chunks ---

func TestAIRAGBookChunks(t *testing.T) {
	chunks, hash, err := loadBookChunks()
	if err != nil {
		t.Fatalf("loadBookChunks: %v", err)
	}
	if len(chunks) < 50 {
		t.Fatalf("book chunks = %d, want >= 50", len(chunks))
	}
	if hash == "" {
		t.Fatalf("book chunks hash is empty")
	}
	hasWin, hasFace := false, false
	for _, c := range chunks {
		if c.ID == "" || c.Ref == "" || c.Text == "" {
			t.Fatalf("chunk with empty id/ref/text: %+v", c)
		}
		if strings.Contains(c.Text, "ویندوز") {
			hasWin = true
		}
		if strings.Contains(c.Text, "اثر انگشت") {
			hasFace = true
		}
	}
	if !hasWin {
		t.Errorf("no book chunk mentions ویندوز")
	}
	if !hasFace {
		t.Errorf("no book chunk mentions اثر انگشت")
	}
}

// --- RAG: keyword fallback when Ollama is unreachable ---

func TestAIRAGKeywordFallback(t *testing.T) {
	s := newStoreServer(t)
	cfg := aiSettings{Enabled: true, OllamaURL: "http://127.0.0.1:1",
		Model: "qwen3.5:4b", TimeoutSec: 30, EmbedModel: "bge-m3"}
	view := s.requestView("test-sup-token", "127.0.0.1")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	ctxText, sources := s.ragContext(ctx, cfg, view, "نصب ویندوز")
	if ctxText == "" || len(sources) == 0 {
		t.Fatalf("keyword fallback: empty context/sources for نصب ویندوز")
	}
	if !strings.Contains(ctxText, "ویندوز") {
		t.Errorf("fallback context lacks ویندوز: %q", ctxText[:200])
	}
	if !strings.Contains(ctxText, "زمینه بازیابی‌شده") {
		t.Errorf("fallback context lacks the RAG marker")
	}
	for _, src := range sources {
		if src["kind"] != "book" {
			t.Errorf("fallback source kind = %v, want book", src["kind"])
		}
	}
	// A query with no shared words retrieves nothing (no hallucinated context).
	ctxText2, sources2 := s.ragContext(ctx, cfg, view, "زرافه قطبی بنفش")
	if ctxText2 != "" || len(sources2) != 0 {
		t.Errorf("unrelated query retrieved %d sources, want 0", len(sources2))
	}
}

// --- RAG: command answer with sources (mock embeddings) ---

func TestAIRAGWithMock(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	aiTestEnable(t, s, "")
	rec := postJSON(t, s, s.handleAICommand, map[string]any{
		"token": "test-sup-token", "text": "نصب ویندوز چطور است؟"})
	var out struct {
		Kind    string `json:"kind"`
		Answer  string `json:"answer"`
		Sources []struct {
			Kind  string  `json:"kind"`
			Ref   string  `json:"ref"`
			Score float64 `json:"score"`
		} `json:"sources"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || out.Kind != "answer" {
		t.Fatalf("RAG command: %d %+v", rec.Code, out)
	}
	if len(out.Sources) == 0 {
		t.Fatalf("RAG command: no sources attached")
	}
	if out.Sources[0].Kind != "book" {
		t.Errorf("first source kind = %q, want book", out.Sources[0].Kind)
	}
}

// --- RAG: ticket sources ---

func TestAIRAGTicketSource(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	b, _ := json.Marshal(map[string]any{
		"id": "T-99", "code": "T-1405-0099", "title": "خرابی پریز برق اتاق ۳۰۷",
		"desc": "پریز برق اتاق ۳۰۷ جرقه می‌زند", "type": "incident",
		"categoryId": "tc-hw", "priority": "medium", "status": "new",
		"requesterId": "U-1", "assigneeId": "",
		"createdAt": "2026-11-12T06:00:00.000Z", "updatedAt": "2026-11-12T06:00:00.000Z",
		"messages": []any{}, "history": []any{},
	})
	s.state.Tickets = append(s.state.Tickets, b)
	cfg := s.loadAISettings()
	// Point at the mock Ollama (aiTestEnable would also work; load the
	// live cfg and override the URL so the test stays explicit).
	cfg.OllamaURL = aiTestMockURL
	cfg.Enabled = true
	view := s.requestView("test-sup-token", "127.0.0.1")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	_, sources := s.ragContext(ctx, cfg, view, "پریز برق اتاق ۳۰۷")
	found := false
	for _, src := range sources {
		if src["kind"] == "ticket" && src["ref"] == "T-1405-0099" {
			found = true
		}
	}
	if !found {
		t.Errorf("ticket source T-1405-0099 missing from %v", sources)
	}
}

// --- RAG: /api/ai/index (supervisor only, eager embed) ---

func TestAIRAGIndexEndpoint(t *testing.T) {
	s := newStoreServer(t)
	aiTestEnable(t, s, "")
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-T1"}
	rec := postJSON(t, s, s.handleAIRagIndex, map[string]any{"token": "test-op-token"})
	if rec.Code != 401 {
		t.Errorf("index by operator: %d, want 401", rec.Code)
	}
	rec = postJSON(t, s, s.handleAIRagIndex, map[string]any{"token": "test-sup-token"})
	var out struct {
		OK       bool   `json:"ok"`
		Chunks   int    `json:"chunks"`
		Embedded int    `json:"embedded"`
		Failed   int    `json:"failed"`
		Hash     string `json:"hash"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || !out.OK {
		t.Fatalf("index by supervisor: %d %s", rec.Code, rec.Body.String())
	}
	if out.Chunks < 50 || out.Embedded != out.Chunks || out.Failed != 0 || out.Hash == "" {
		t.Errorf("index result = %+v", out)
	}
}

// --- Voice: end-to-end (multipart -> mock whisper -> ablagh preview) ---

func TestAIVoiceIntake(t *testing.T) {
	s := newStoreServer(t)
	aiV29Seed(t, s)
	aiV210EnableWhisper(t, s, "python3 mock_whisper.py {file}")
	before := len(s.state.Tickets)
	rec := aiV210PostVoice(t, s, "test-sup-token", "test.webm", []byte("fake-webm-audio"))
	var out struct {
		Kind       string `json:"kind"`
		Tool       string `json:"tool"`
		Preview    string `json:"preview"`
		ConfirmID  string `json:"confirmId"`
		Transcript string `json:"transcript"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 {
		t.Fatalf("voice intake: %d %s", rec.Code, rec.Body.String())
	}
	if out.Transcript != "ابلاغ حسین همدانی به منطقه ۱ با نقش کارشناس فناوری اطلاعات" {
		t.Fatalf("transcript = %q", out.Transcript)
	}
	if out.Kind != "confirm" || out.Tool != "ablagh.create" || out.ConfirmID == "" {
		t.Fatalf("voice command = %+v, want confirm/ablagh.create", out)
	}
	if !strings.Contains(out.Preview, "حسین همدانی") {
		t.Errorf("preview lacks person: %q", out.Preview)
	}
	if len(s.state.Tickets) != before {
		t.Fatalf("ticket created before voice confirm: %d tickets", len(s.state.Tickets))
	}
	rec = postJSON(t, s, s.handleAICommandConfirm, map[string]any{"token": "test-sup-token", "confirmId": out.ConfirmID})
	if rec.Code != 200 {
		t.Fatalf("voice confirm: %d %s", rec.Code, rec.Body.String())
	}
	var done struct {
		Result struct {
			TicketCodes []string `json:"ticketCodes"`
		} `json:"result"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &done)
	if len(done.Result.TicketCodes) != 1 {
		t.Fatalf("voice confirm ticketCodes = %v, want 1", done.Result.TicketCodes)
	}
	if len(s.state.Tickets) != before+1 {
		t.Fatalf("tickets after voice confirm = %d, want %d", len(s.state.Tickets), before+1)
	}
}

// --- Voice: error paths ---

func TestAIVoiceIntakeErrors(t *testing.T) {
	// AI disabled -> 503.
	s := newStoreServer(t)
	rec := aiV210PostVoice(t, s, "test-sup-token", "test.webm", []byte("x"))
	if rec.Code != 503 {
		t.Errorf("voice with AI disabled: %d, want 503", rec.Code)
	}
	// Bad token -> 401.
	aiTestEnable(t, s, "")
	rec = aiV210PostVoice(t, s, "bad-token", "test.webm", []byte("x"))
	if rec.Code != 401 {
		t.Errorf("voice with bad token: %d, want 401", rec.Code)
	}
	// Bad extension -> 400.
	rec = aiV210PostVoice(t, s, "test-sup-token", "test.txt", []byte("x"))
	if rec.Code != 400 {
		t.Errorf("voice with .txt: %d, want 400", rec.Code)
	}
	// Whisper not configured -> 400.
	rec = aiV210PostVoice(t, s, "test-sup-token", "test.webm", []byte("x"))
	if rec.Code != 400 {
		t.Errorf("voice without whisperCmd: %d, want 400", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "whisper not configured") {
		t.Errorf("voice without whisperCmd body = %s", rec.Body.String())
	}
}
