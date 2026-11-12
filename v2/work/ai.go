package main

// --- AI (v2.5) — هوش مصنوعی آفلاین، اپشنال، یکپارچه ---
//
// یک نسخه واحد (v2.5) و یک کدبیس واحد: AI پشت یک سوییچ در تنظیمات است
// (پیش‌فرض: خاموش) و پشت health check. وقتی سوییچ خاموش است یا Ollama
// در دسترس نیست، همه اندپوینت‌های AI (به‌جز settings/health) ‏503
// می‌دهند و فرانت‌اند پنل AI، جعبه فرمان و هشدارهای AI را پنهان می‌کند —
// اپ دقیقاً مثل کلاسیک (v2.4.4) رفتار می‌کند. هیچ فورک موازی نیست.
//
// دامنه این نسخه — فقط فاز ۱ + دستیار فرمان (طرح AI-LAPTOP-PLAN-fa.md):
// تریاژ تیکت، پیش‌نویس جواب، هشدار داخل اپ، health check، دستیار فرمان.
// فاز ۲ (صوت) و فاز ۳ (RAG) ساخته نشده‌اند؛ نقطه اتصال آن‌ها:
//   - صوت: یک هندلر تازه POST /api/ai/voice که فایل صوتی را به
//     Ollama (مدل whisper) می‌فرستد و متن را به /api/ai/command می‌دهد —
//     بدون تغییر در مسیر فرمان.
//   - RAG: یک مجموعه تازه در State (kbChunks) + اندپوینت
//     POST /api/ai/index که متن کتاب/آموزش‌ها را تکه‌تکه و به
//     /api/embeddings می‌فرستد؛ تریاژ/پیش‌نویس بعداً تکه‌های مرتبط را
//     به پرامپت اضافه می‌کنند (همان aiSanitizeText روی تکه‌ها).
// سرور Go مستقیم به Ollama روی localhost:11434 وصل می‌شود (بدون Bridge).
// مدل پیش‌فرض qwen3.5:4b؛ آدرس و مدل در تنظیمات قابل‌تغییرند.
//
// اصول ثابت (نقض‌ناپذیر):
//   - انسان در حلقه: هیچ تغییری بدون تأیید صریح اجرا نمی‌شود. ابزارهای
//     خواندنی مستقیم اجرا می‌شوند؛ ابزارهای نوشتنی اول پیش‌نمایش
//     می‌گیرند (confirmId یک‌بارمصرف، ۱۰ دقیقه) و فقط بعد از تأیید
//     صریح کاربر در /api/ai/command/confirm اجرا می‌شوند.
//   - هرگز رمز عبور، کلید API، توکن، گواهی، کلید امضای اندروید یا جدول
//     احراز هویت به مدل نمی‌رسد. کد ملی/تلفن به‌طور پیش‌فرض از
//     پرامپت‌ها حذف می‌شود (aiSanitizeText / aiSanitizeValue).
//   - هر فراخوانی AI در لاگ ممیزی ثبت می‌شود (ai.triage، ai.draft،
//     ai.command، ai.command.exec، ai.alert.dismiss).
//   - خرابی ملایم: Ollama پایین باشد -> 503 «ollama unreachable» و
//     بقیه اپ عادی کار می‌کند.

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------------------------------------------------------------- settings

type aiSettings struct {
	Enabled    bool   `json:"enabled"`
	OllamaURL  string `json:"ollamaUrl"`
	Model      string `json:"model"`
	TimeoutSec int    `json:"timeoutSec"`
}

// تنظیمات پیش‌فرض AI: خاموش، localhost:11434، مدل qwen3.5:4b، تایم‌اوت ۱۲۰ ثانیه.
// Default AI settings: off, localhost:11434, model qwen3.5:4b, 120s timeout.
func aiDefaultSettings() aiSettings {
	return aiSettings{Enabled: false, OllamaURL: "http://localhost:11434", Model: "qwen3.5:4b", TimeoutSec: 120}
}

const aiSettingsKey = "ai_settings"

// loadAISettings reads the AI switch from the meta table (no s.mu needed:
// single-row indexed SELECT; returns defaults when the DB is absent —
// unit tests that build a server without a store).
func (s *server) loadAISettings() aiSettings {
	cfg := aiDefaultSettings()
	if s.db == nil {
		return cfg
	}
	var raw string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, aiSettingsKey).Scan(&raw); err != nil {
		return cfg
	}
	var saved aiSettings
	if err := json.Unmarshal([]byte(raw), &saved); err != nil {
		return cfg
	}
	if strings.TrimSpace(saved.OllamaURL) != "" {
		cfg.OllamaURL = strings.TrimSpace(saved.OllamaURL)
	}
	if strings.TrimSpace(saved.Model) != "" {
		cfg.Model = strings.TrimSpace(saved.Model)
	}
	if saved.TimeoutSec >= 5 && saved.TimeoutSec <= 300 {
		cfg.TimeoutSec = saved.TimeoutSec
	}
	cfg.Enabled = saved.Enabled
	return cfg
}

// ذخیره تنظیمات AI در جدول meta.
// Saves AI settings into the meta table.
func (s *server) saveAISettings(cfg aiSettings) error {
	if s.db == nil {
		return nil
	}
	raw, _ := json.Marshal(cfg)
	_, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, aiSettingsKey, string(raw))
	return err
}

// ---------------------------------------------------------------- sanitizer
//
// aiSanitizeText removes PII/secrets from any free text before it goes to
// the model (or into an audit detail): national IDs (bare 10 digits),
// Iranian mobiles (09…), +98 numbers, and credential-looking fragments.
// aiSanitizeValue does the same recursively for structured data, and drops
// whole fields whose key looks like a secret/identifier.

var (
	aiCredRe     = regexp.MustCompile(`(?i)(password|passwd|token|api[_-]?key|secret)\s*[:=]\s*\S+`)
	aiMobileRe   = regexp.MustCompile(`09\d{9}`)
	aiIntlRe     = regexp.MustCompile(`\+98\d{10}`)
	aiNationalRe = regexp.MustCompile(`\b\d{10}\b`)
	aiBlockedKey = regexp.MustCompile(`(?i)(national.?id|کد.?ملی|phone|tel|mobile|موبایل|تلفن|password|passwd|رمز|hash|salt|token|secret|کلید|api.?key|recovery|بازیابی|signature|امضا|keystore|گواهی|certificate)`)
)

const aiRedacted = "[حذف شد]"

// پاک‌سازی متن از داده حساس (رمز، موبایل، کد ملی) پیش از فرستادن به مدل.
// Strips sensitive data (passwords, mobiles, national IDs) from text before sending it to the model.
func aiSanitizeText(s string) string {
	s = aiCredRe.ReplaceAllString(s, aiRedacted)
	s = aiMobileRe.ReplaceAllString(s, aiRedacted)
	s = aiIntlRe.ReplaceAllString(s, aiRedacted)
	s = aiNationalRe.ReplaceAllString(s, aiRedacted)
	return s
}

// پاک‌سازی بازگشتی مقدار (مپ/لیست) از کلیدهای ممنوع و داده حساس.
// Recursively sanitizes a value (map/list) from blocked keys and sensitive data.
func aiSanitizeValue(v any) any {
	switch t := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, val := range t {
			if aiBlockedKey.MatchString(k) {
				continue
			}
			out[k] = aiSanitizeValue(val)
		}
		return out
	case []any:
		out := make([]any, 0, len(t))
		for _, e := range t {
			out = append(out, aiSanitizeValue(e))
		}
		return out
	case string:
		return aiSanitizeText(t)
	default:
		return v
	}
}

// aiSanitizeJSON sanitizes a raw record (ticket/task/...) before any of it
// is shown to the model.
func aiSanitizeJSON(raw json.RawMessage) json.RawMessage {
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return json.RawMessage(`{}`)
	}
	out, _ := json.Marshal(aiSanitizeValue(v))
	return out
}

// ---------------------------------------------------------------- Ollama client

type ollamaMsg struct {
	Role      string             `json:"role"`
	Content   string             `json:"content"`
	ToolCalls []ollamaToolCall   `json:"tool_calls,omitempty"`
}

type ollamaToolCall struct {
	Function ollamaToolCallFn `json:"function"`
}

type ollamaToolCallFn struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
}

type ollamaToolDef struct {
	Type     string `json:"type"`
	Function struct {
		Name        string         `json:"name"`
		Description string         `json:"description"`
		Parameters  map[string]any `json:"parameters"`
	} `json:"function"`
}

type ollamaChatResp struct {
	Message ollamaMsg `json:"message"`
	Done    bool      `json:"done"`
}

// ساخت تعریف ابزار Ollama (function) برای tool calling.
// Builds an Ollama tool definition (function) for tool calling.
func aiToolDef(name, desc string, props map[string]any, required []string) ollamaToolDef {
	var d ollamaToolDef
	d.Type = "function"
	d.Function.Name = name
	d.Function.Description = desc
	d.Function.Parameters = map[string]any{"type": "object", "properties": props, "required": required}
	return d
}

// ویژگی رشته‌ای برای اسکیمای ابزار.
// A string property for a tool schema.
func strProp(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }

// aiOllamaChat calls POST {url}/api/chat with stream:false. tools may be
// nil; formatJSON requests a JSON object reply. The caller sets the
// timeout via ctx (health: 5s, chat: cfg.TimeoutSec).
func aiOllamaChat(ctx context.Context, cfg aiSettings, messages []ollamaMsg, tools []ollamaToolDef, formatJSON bool) (ollamaChatResp, error) {
	var out ollamaChatResp
	body := map[string]any{
		"model":    cfg.Model,
		"messages": messages,
		"stream":   false,
	}
	if len(tools) > 0 {
		body["tools"] = tools
	}
	if formatJSON {
		body["format"] = "json"
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return out, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.OllamaURL, "/")+"/api/chat", bytes.NewReader(raw))
	if err != nil {
		return out, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return out, fmt.Errorf("ollama unreachable: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return out, fmt.Errorf("ollama status %d", resp.StatusCode)
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return out, fmt.Errorf("ollama bad response: %w", err)
	}
	return out, nil
}

// aiOllamaTags is the health probe: GET {url}/api/tags with a 5s timeout.
func aiOllamaTags(ctx context.Context, cfg aiSettings) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(cfg.OllamaURL, "/")+"/api/tags", nil)
	if err != nil {
		return 0, err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	return resp.StatusCode, nil
}

// aiToolArgs decodes tool arguments, accepting both an object and a
// JSON-encoded string (some models return arguments as a string).
func aiToolArgs(raw json.RawMessage) (map[string]any, error) {
	if len(raw) == 0 {
		return map[string]any{}, nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err == nil {
		return m, nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, fmt.Errorf("arguments are not an object")
	}
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		return nil, fmt.Errorf("arguments are not an object")
	}
	return m, nil
}

// خواندن آرگومان رشته‌ای از آرگومان‌های ابزار (خالی اگر نبود).
// Reads a string argument from tool args (empty if missing).
func aiArgStr(args map[string]any, key string) string {
	v, ok := args[key]
	if !ok {
		return ""
	}
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

// ---------------------------------------------------------------- gates

// aiGateEnabled returns the settings, or writes 503 and returns false when
// the AI switch is off. Every AI endpoint except settings/health calls it.
func (s *server) aiGateEnabled(w http.ResponseWriter) (aiSettings, bool) {
	cfg := s.loadAISettings()
	if !cfg.Enabled {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "ai disabled"})
		return cfg, false
	}
	return cfg, true
}

// aiCheckToken validates a session token taken from a decoded POST body
// (or a query/header) and returns the actor label.
func (s *server) aiCheckToken(tok string, r *http.Request) (string, bool) {
	if tok == "" {
		return "", false
	}
	if _, ok := s.adminTokenValid(tok, "session", s.clientIP(r)); !ok {
		return "", false
	}
	return s.tokenActor(tok, s.clientIP(r)), true
}

// ---------------------------------------------------------------- state helpers
// (callers hold s.mu — RLock for reads, Lock for writes)

// aiTicketByID returns a ticket record as a mutable map, or nil.
func (s *server) aiTicketByID(id string) map[string]any {
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if m["id"] == id {
			return m
		}
	}
	return nil
}

// aiTicketByRef finds a ticket by id or code.
func (s *server) aiTicketByRef(ref string) map[string]any {
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if m["id"] == ref || m["code"] == ref {
			return m
		}
	}
	return nil
}

// خواندن رشته از مپ (خالی اگر نبود یا رشته نبود).
// Reads a string from a map (empty if missing or not a string).
func aiStr(m map[string]any, k string) string {
	s, _ := m[k].(string)
	return s
}

// aiCategoryNames returns id->name for ticket categories (state first,
// seed fallback when the state has none — a fresh server).
func (s *server) aiCategoryNames() map[string]string {
	out := map[string]string{}
	for _, raw := range s.state.TicketCategories {
		var c struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if err := json.Unmarshal(raw, &c); err == nil && c.ID != "" && c.Name != "" {
			out[c.ID] = c.Name
		}
	}
	if len(out) == 0 {
		for id, name := range map[string]string{
			"tc-hw": "سخت‌افزار", "tc-sw": "نرم‌افزار", "tc-net": "شبکه",
			"tc-sys": "سامانه‌های شهرداری", "tc-acc": "دسترسی", "tc-sec": "امنیت",
		} {
			out[id] = name
		}
	}
	return out
}

// aiTicketVisible mirrors the client's inScopeTicket(): ticketsMineOnly
// roles (net/sw) see only tickets assigned to them; everyone else sees a
// ticket when its requester's unit is in their scopes (empty scopes = all;
// unknown requester = visible, as in the client).
func (s *server) aiTicketVisible(v roleView, t map[string]any) bool {
	if v.full {
		return true
	}
	if v.ticketsMineOnly {
		return aiStr(t, "assigneeId") == v.operatorID && v.operatorID != ""
	}
	reqID := aiStr(t, "requesterId")
	if reqID == "" {
		return true
	}
	for _, raw := range s.state.Users {
		var u struct {
			ID   string `json:"id"`
			Unit string `json:"unit"`
		}
		if err := json.Unmarshal(raw, &u); err != nil || u.ID != reqID {
			continue
		}
		if len(v.operatorScopes) == 0 {
			return true
		}
		for _, sc := range v.operatorScopes {
			if sc == u.Unit {
				return true
			}
		}
		return false
	}
	return true
}

// مپ را به JSON خام تبدیل می‌کند.
// Marshals a map to raw JSON.
func aiMapToRaw(m map[string]any) json.RawMessage {
	raw, _ := json.Marshal(m)
	return raw
}

// aiApplyRecord writes one record through the record-sync path
// (applyRecordToState + version bump + persist). Caller holds s.mu.
func (s *server) aiApplyRecord(view roleView, coll, id string, m map[string]any) error {
	rec := recordSyncItem{
		Collection:  coll,
		ID:          id,
		Data:        aiMapToRaw(m),
		BaseVersion: s.recVer[coll+"\x00"+id],
	}
	if !recordWriteCollectionAllowed(coll, id, view) {
		return fmt.Errorf("forbidden-collection")
	}
	idx := newRecordPosIndex()
	if !s.recordWriteAllowed(rec, view, idx) {
		return fmt.Errorf("forbidden")
	}
	s.applyRecordToState(rec, idx)
	s.state.Version++
	if s.recVer == nil {
		s.recVer = map[string]int{}
	}
	s.recVer[coll+"\x00"+id] = s.state.Version
	delete(s.recDel, coll+"\x00"+id)
	return s.persistStateLocked()
}

// aiNextCode returns the next T-YYYY-NNNN / TSK-YYYY-NNN code for the
// current Jalali year, continuing the existing sequence (never restarts).
func (s *server) aiNextCode(prefix string, pad int, codes []string) string {
	now := time.Now()
	jy, _, _ := gregorianToJalali(now.Year(), int(now.Month()), now.Day())
	pref := prefix + strconv.Itoa(jy) + "-"
	max := 0
	for _, c := range codes {
		if !strings.HasPrefix(c, pref) {
			continue
		}
		if n, err := strconv.Atoi(strings.TrimPrefix(c, pref)); err == nil && n > max {
			max = n
		}
	}
	return pref + fmt.Sprintf("%0*d", pad, max+1)
}

// کد تیکت بعدی (بزرگ‌ترین کد موجود + ۱).
// Next ticket code (largest existing code + 1).
func (s *server) aiNextTicketCode() string {
	codes := make([]string, 0, len(s.state.Tickets))
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			codes = append(codes, aiStr(m, "code"))
		}
	}
	return s.aiNextCode("T-", 4, codes)
}

// کد وظیفه بعدی.
// Next task code.
func (s *server) aiNextTaskCode() string {
	codes := make([]string, 0, len(s.state.Tasks))
	for _, raw := range s.state.Tasks {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			codes = append(codes, aiStr(m, "code"))
		}
	}
	return s.aiNextCode("TSK-", 3, codes)
}

// شناسه تصادفی تازه با پیشوند داده‌شده.
// A fresh random ID with the given prefix.
func aiNewID(prefix string) string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return prefix + hex.EncodeToString(b[:])
}

// زمان اکنون به ISO (UTC).
// Current time as ISO (UTC).
func aiNowISO() string { return time.Now().UTC().Format(time.RFC3339Nano) }

// aiHist appends a history entry to a ticket/task record map.
func aiHist(m map[string]any, actor, text string) {
	h, _ := m["history"].([]any)
	h = append(h, map[string]any{"ts": aiNowISO(), "actor": actor, "text": text})
	m["history"] = h
	m["updatedAt"] = aiNowISO()
}

// ---------------------------------------------------------------- handlers: settings + health

func (s *server) handleAISettings(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		tok := tokenFromRequest(r)
		if _, ok := s.aiCheckToken(tok, r); !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		cfg := s.loadAISettings()
		writeJSON(w, http.StatusOK, map[string]any{"enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token      string `json:"token"`
		Enabled    bool   `json:"enabled"`
		OllamaURL  string `json:"ollamaUrl"`
		Model      string `json:"model"`
		TimeoutSec int    `json:"timeoutSec"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	u, err := url.Parse(strings.TrimSpace(req.OllamaURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad ollamaUrl"})
		return
	}
	model := strings.TrimSpace(req.Model)
	if model == "" || len(model) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad model"})
		return
	}
	timeout := req.TimeoutSec
	if timeout == 0 {
		timeout = 120
	}
	if timeout < 5 || timeout > 300 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad timeoutSec"})
		return
	}
	cfg := aiSettings{Enabled: req.Enabled, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout}
	if err := s.saveAISettings(cfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	s.audit("sup", "ai.settings", fmt.Sprintf("enabled=%v model=%s url=%s", cfg.Enabled, cfg.Model, cfg.OllamaURL))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "enabled": cfg.Enabled, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec})
}

// هندلر سلامت AI (آیا Ollama در دسترس است).
// Handler: AI health (whether Ollama is reachable).
func (s *server) handleAIHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	tok := tokenFromRequest(r)
	if _, ok := s.aiCheckToken(tok, r); !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	cfg := s.loadAISettings()
	if !cfg.Enabled {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "reachable": false, "model": cfg.Model, "error": "ai disabled"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	t0 := time.Now()
	code, err := aiOllamaTags(ctx, cfg)
	lat := time.Since(t0).Milliseconds()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "reachable": false, "model": cfg.Model, "latencyMs": lat, "error": "ollama unreachable"})
		return
	}
	if code != http.StatusOK {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "reachable": false, "model": cfg.Model, "latencyMs": lat, "error": fmt.Sprintf("ollama status %d", code)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "reachable": true, "model": cfg.Model, "latencyMs": lat})
}

// ---------------------------------------------------------------- handlers: triage + draft

var aiValidPriorities = map[string]bool{"low": true, "medium": true, "high": true, "urgent": true}

// هندلر تریاژ تیکت با مدل (دسته و اولویت پیشنهاد می‌دهد).
// Handler: ticket triage with the model (suggests category and priority).
func (s *server) handleAITriage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token    string `json:"token"`
		TicketID string `json:"ticketId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	// Snapshot under RLock; the Ollama call runs without any lock.
	s.mu.RLock()
	t := s.aiTicketByID(req.TicketID)
	if t == nil {
		t = s.aiTicketByRef(req.TicketID)
	}
	if t == nil {
		s.mu.RUnlock()
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "ticket not found"})
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	if !s.aiTicketVisible(view, t) {
		s.mu.RUnlock()
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "forbidden"})
		return
	}
	title, desc := aiStr(t, "title"), aiStr(t, "desc")
	code := aiStr(t, "code")
	catNames := s.aiCategoryNames()
	s.mu.RUnlock()

	names := make([]string, 0, len(catNames))
	for _, n := range catNames {
		names = append(names, n)
	}
	sort.Strings(names)
	sys := "تو دستیار پشتیبانی شهرداری اراک هستی. تیکت را دسته‌بندی و تریاژ کن و فقط یک شی JSON بده."
	user := "عنوان: " + aiSanitizeText(title) + "\nشرح: " + aiSanitizeText(desc) +
		"\nدسته‌های موجود: " + strings.Join(names, "، ") +
		"\nاولویت‌ها: low, medium, high, urgent" +
		"\nخروجی JSON: {\"category\": \"نام دسته\", \"priority\": \"...\", \"assigneeHint\": \"نام راهبر پیشنهادی یا خالی\", \"summary\": \"خلاصه یک‌خطی\", \"confidence\": 0.0 تا 1.0}"
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	resp, err := aiOllamaChat(ctx, cfg, []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: user}}, nil, true)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "ollama unreachable"})
		return
	}
	var sug struct {
		Category     string  `json:"category"`
		Priority     string  `json:"priority"`
		AssigneeHint string  `json:"assigneeHint"`
		Summary      string  `json:"summary"`
		Confidence   float64 `json:"confidence"`
	}
	if err := json.Unmarshal([]byte(resp.Message.Content), &sug); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "bad model reply"})
		return
	}
	sug.Category = strings.TrimSpace(sug.Category)
	sug.Priority = strings.TrimSpace(sug.Priority)
	// Accept a category id as well as a name.
	if name, isID := catNames[sug.Category]; isID {
		sug.Category = name
	}
	validCat := false
	for _, n := range names {
		if n == sug.Category {
			validCat = true
			break
		}
	}
	if !validCat || !aiValidPriorities[sug.Priority] {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "bad model reply"})
		return
	}
	if sug.Confidence < 0 || sug.Confidence > 1 {
		sug.Confidence = 0.5
	}
	sug.Summary = aiSanitizeText(strings.TrimSpace(sug.Summary))
	sug.AssigneeHint = aiSanitizeText(strings.TrimSpace(sug.AssigneeHint))
	if len(sug.Summary) > 300 {
		sug.Summary = sug.Summary[:300]
	}
	catID := ""
	for id, n := range catNames {
		if n == sug.Category {
			catID = id
			break
		}
	}
	s.audit(actor, "ai.triage", fmt.Sprintf("ticket %s -> %s/%s conf %.2f", code, sug.Category, sug.Priority, sug.Confidence))
	writeJSON(w, http.StatusOK, map[string]any{
		"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
		"priority": sug.Priority, "assigneeHint": sug.AssigneeHint,
		"summary": sug.Summary, "confidence": sug.Confidence,
	})
}

// هندلر پیش‌نویس پاسخ تیکت با مدل.
// Handler: draft a ticket reply with the model.
func (s *server) handleAIDraft(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token    string `json:"token"`
		TicketID string `json:"ticketId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	s.mu.RLock()
	t := s.aiTicketByID(req.TicketID)
	if t == nil {
		t = s.aiTicketByRef(req.TicketID)
	}
	if t == nil {
		s.mu.RUnlock()
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "ticket not found"})
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	if !s.aiTicketVisible(view, t) {
		s.mu.RUnlock()
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "forbidden"})
		return
	}
	title, desc := aiStr(t, "title"), aiStr(t, "desc")
	code := aiStr(t, "code")
	var lastMsgs []string
	if msgs, ok := t["messages"].([]any); ok {
		start := 0
		if len(msgs) > 3 {
			start = len(msgs) - 3
		}
		for _, mm := range msgs[start:] {
			if m, ok := mm.(map[string]any); ok {
				lastMsgs = append(lastMsgs, aiStr(m, "author")+": "+aiStr(m, "text"))
			}
		}
	}
	s.mu.RUnlock()

	sys := "تو دستیار پشتیبانی شهرداری اراک هستی. برای تیکت زیر یک پیش‌نویس جواب فارسی، مودب و کوتاه بنویس و فقط یک شی JSON بده: {\"draft\": \"...\"}. وعده زمان قطعی نده؛ اگر اطلاعات کم است، یک سؤال کوتاه بپرس."
	user := "عنوان: " + aiSanitizeText(title) + "\nشرح: " + aiSanitizeText(desc)
	if len(lastMsgs) > 0 {
		user += "\nپیام‌های اخیر:\n" + aiSanitizeText(strings.Join(lastMsgs, "\n"))
	}
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	resp, err := aiOllamaChat(ctx, cfg, []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: user}}, nil, true)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "ollama unreachable"})
		return
	}
	var out struct {
		Draft string `json:"draft"`
	}
	if err := json.Unmarshal([]byte(resp.Message.Content), &out); err != nil || strings.TrimSpace(out.Draft) == "" {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "bad model reply"})
		return
	}
	draft := aiSanitizeText(strings.TrimSpace(out.Draft))
	if len(draft) > 2000 {
		draft = draft[:2000]
	}
	s.audit(actor, "ai.draft", fmt.Sprintf("ticket %s draft %d chars", code, len(draft)))
	writeJSON(w, http.StatusOK, map[string]any{"ticketId": req.TicketID, "draft": draft})
}

// ---------------------------------------------------------------- command: tool calling
//
// ۱۰ ابزار مجاز (allow-list سختگیرانه). خواندنی‌ها مستقیم اجرا می‌شوند؛
// نوشتنی‌ها فقط پیش‌نمایش + confirmId می‌گیرند و در
// POST /api/ai/command/confirm بعد از تأیید صریح کاربر اجرا می‌شوند.

var aiReadTools = map[string]bool{
	"ticket.search": true, "asset.search": true,
	"ticket.weekly_report": true, "server.status": true,
}

var aiWriteTools = map[string]bool{
	"ticket.create": true, "ticket.assign": true, "ticket.set_status": true,
	"task.create": true, "ticket.add_note": true, "ticket.resolve": true,
}

// فهرست ۱۰ ابزار فرمان دستیار (ticket.create و...).
// The 10 command-assistant tools (ticket.create, ...).
func aiCommandTools() []ollamaToolDef {
	return []ollamaToolDef{
		aiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
			"title":      strProp("عنوان تیکت (الزامی)"),
			"desc":       strProp("شرح مشکل"),
			"categoryId": strProp("شناسه دسته: tc-hw سخت‌افزار، tc-sw نرم‌افزار، tc-net شبکه، tc-sys سامانه‌های شهرداری، tc-acc دسترسی، tc-sec امنیت"),
			"priority":   strProp("اولویت: low, medium, high, urgent"),
		}, []string{"title"}),
		aiToolDef("ticket.assign", "ارجاع تیکت به یک راهبر", map[string]any{
			"ticketRef": strProp("کد تیکت (مثل T-1405-0001) یا شناسه آن (الزامی)"),
			"assignee":  strProp("شناسه یا نام دقیق راهبر (الزامی)"),
		}, []string{"ticketRef", "assignee"}),
		aiToolDef("ticket.set_status", "تغییر وضعیت تیکت", map[string]any{
			"ticketRef": strProp("کد تیکت یا شناسه آن (الزامی)"),
			"status":    strProp("وضعیت تازه: new, open, pending, resolved, closed (الزامی)"),
		}, []string{"ticketRef", "status"}),
		aiToolDef("ticket.search", "جست‌وجوی تیکت‌ها", map[string]any{
			"query": strProp("عبارت جست‌وجو (الزامی)"),
		}, []string{"query"}),
		aiToolDef("asset.search", "جست‌وجوی دارایی/تجهیز بر اساس نام یا سریال", map[string]any{
			"query": strProp("نام قلم یا شماره سریال (الزامی)"),
		}, []string{"query"}),
		aiToolDef("ticket.weekly_report", "گزارش هفتگی تیکت‌ها: تعداد بر اساس وضعیت، تازه‌ها و حل‌شده‌های هفته", map[string]any{}, []string{}),
		aiToolDef("task.create", "ثبت وظیفه تازه در میزکار", map[string]any{
			"title":      strProp("عنوان وظیفه (الزامی)"),
			"projectId":  strProp("شناسه پروژه (اختیاری؛ خالی = نخستین پروژه)"),
			"assigneeId": strProp("شناسه یا نام مسئول (اختیاری)"),
			"due":        strProp("مهلت به تاریخ جلالی YYYY/MM/DD (اختیاری)"),
			"priority":   strProp("اولویت: low, medium, high, urgent"),
		}, []string{"title"}),
		aiToolDef("server.status", "وضعیت سرورها/سامانه‌ها", map[string]any{
			"serverId": strProp("شناسه سرور (اختیاری؛ خالی = همه سرورها)"),
		}, []string{}),
		aiToolDef("ticket.add_note", "افزودن یادداشت داخلی به تیکت", map[string]any{
			"ticketRef": strProp("کد تیکت یا شناسه آن (الزامی)"),
			"text":      strProp("متن یادداشت (الزامی)"),
		}, []string{"ticketRef", "text"}),
		aiToolDef("ticket.resolve", "حل تیکت با نوشتن راه‌حل", map[string]any{
			"ticketRef": strProp("کد تیکت یا شناسه آن (الزامی)"),
			"solution":  strProp("راه‌حل نهایی (الزامی)"),
		}, []string{"ticketRef", "solution"}),
	}
}

// aiPendingCmd is a write action waiting for the user's explicit confirm.
type aiPendingCmd struct {
	Tool      string
	Args      map[string]any
	Token     string // the session that must confirm it
	Actor     string
	CreatedAt time.Time
	Preview   string
}

var (
	aiPendingMu sync.Mutex
	aiPending   = map[string]aiPendingCmd{}
)

// ذخیره فرمان نوشتنی در انتظار تأیید و برگرداندن confirmId.
// Stores a pending write command and returns its confirmId.
func aiPendingStore(cmd aiPendingCmd) string {
	aiPendingMu.Lock()
	defer aiPendingMu.Unlock()
	if len(aiPending) >= 100 {
		// Evict the oldest pending command.
		oldest, oldestAt := "", time.Now()
		for id, c := range aiPending {
			if c.CreatedAt.Before(oldestAt) {
				oldest, oldestAt = id, c.CreatedAt
			}
		}
		if oldest != "" {
			delete(aiPending, oldest)
		}
	}
	id := aiNewID("AIC-")
	cmd.CreatedAt = time.Now()
	aiPending[id] = cmd
	return id
}

// aiPendingTakeFor consumes a pending command only when the same session
// confirms it before expiry. A wrong-session attempt (403) does NOT
// destroy the pending command; an expired one is removed.
func aiPendingTakeFor(id, token string) (aiPendingCmd, string) {
	aiPendingMu.Lock()
	defer aiPendingMu.Unlock()
	cmd, ok := aiPending[id]
	if !ok {
		return cmd, "bad or expired confirmId"
	}
	if time.Since(cmd.CreatedAt) > 10*time.Minute {
		delete(aiPending, id)
		return cmd, "bad or expired confirmId"
	}
	if cmd.Token != token {
		return cmd, "confirm requires the same session"
	}
	delete(aiPending, id)
	return cmd, ""
}

// هندلر اجرای فرمان زبان طبیعی (خواندنی مستقیم، نوشتنی با پیش‌نمایش + تأیید).
// Handler: run a natural-language command (reads run directly, writes need preview + confirm).
func (s *server) handleAICommand(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token string `json:"token"`
		Text  string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	text := strings.TrimSpace(req.Text)
	if len(text) < 3 || len(text) > 1000 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad text"})
		return
	}
	sys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند."
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	resp, err := aiOllamaChat(ctx, cfg, []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: aiSanitizeText(text)}}, aiCommandTools(), false)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "ollama unreachable"})
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	if len(resp.Message.ToolCalls) > 0 {
		call := resp.Message.ToolCalls[0]
		name := call.Function.Name
		args, err := aiToolArgs(call.Function.Arguments)
		if err != nil || (!aiReadTools[name] && !aiWriteTools[name]) {
			writeJSON(w, http.StatusBadGateway, map[string]any{"error": "bad tool call"})
			return
		}
		s.mu.RLock()
		preview, verr := s.aiValidateToolCall(view, name, args)
		s.mu.RUnlock()
		if verr != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": verr.Error()})
			return
		}
		sanitizedQ := aiSanitizeText(text)
		if len(sanitizedQ) > 120 {
			sanitizedQ = sanitizedQ[:120]
		}
		s.audit(actor, "ai.command", fmt.Sprintf("q: %s -> tool %s", sanitizedQ, name))
		if aiReadTools[name] {
			s.mu.RLock()
			result, rerr := s.aiExecRead(view, name, args)
			s.mu.RUnlock()
			if rerr != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{"error": rerr.Error()})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"kind": "result", "tool": name, "result": result})
			return
		}
		id := aiPendingStore(aiPendingCmd{Tool: name, Args: args, Token: req.Token, Actor: actor, Preview: preview})
		writeJSON(w, http.StatusOK, map[string]any{"kind": "confirm", "tool": name, "preview": preview, "confirmId": id})
		return
	}
	content := strings.TrimSpace(resp.Message.Content)
	sanitizedQ := aiSanitizeText(text)
	if len(sanitizedQ) > 120 {
		sanitizedQ = sanitizedQ[:120]
	}
	s.audit(actor, "ai.command", fmt.Sprintf("q: %s -> text reply", sanitizedQ))
	if content == "" {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "bad model reply"})
		return
	}
	if strings.HasSuffix(content, "؟") || strings.HasSuffix(content, "?") || strings.Contains(content, "کدام") {
		writeJSON(w, http.StatusOK, map[string]any{"kind": "question", "question": aiSanitizeText(content)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"kind": "answer", "answer": aiSanitizeText(content)})
}

// هندلر تأیید فرمان در انتظار (یک‌بارمصرف، ۱۰ دقیقه).
// Handler: confirm a pending command (one-shot, 10 minutes).
func (s *server) handleAICommandConfirm(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token     string `json:"token"`
		ConfirmID string `json:"confirmId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	cfg, ok := s.aiGateEnabled(w)
	if !ok {
		return
	}
	_ = cfg
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	cmd, perr := aiPendingTakeFor(req.ConfirmID, req.Token)
	if perr != "" {
		if perr == "confirm requires the same session" {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": perr})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": perr})
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	s.mu.Lock()
	if _, verr := s.aiValidateToolCall(view, cmd.Tool, cmd.Args); verr != nil {
		s.mu.Unlock()
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": verr.Error()})
		return
	}
	result, err := s.aiExecWrite(view, actor, cmd.Tool, cmd.Args)
	s.mu.Unlock()
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	s.audit(actor, "ai.command.exec", fmt.Sprintf("tool %s: %s", cmd.Tool, aiSanitizeText(cmd.Preview)))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "tool": cmd.Tool, "result": result})
}

// ---------------------------------------------------------------- tool validation + execution
// (callers hold s.mu — RLock for validation/reads, Lock for writes)

var aiTicketStatuses = map[string]bool{"new": true, "open": true, "pending": true, "resolved": true, "closed": true}

var aiStatusFA = map[string]string{"new": "جدید", "open": "باز", "pending": "در انتظار کاربر", "resolved": "حل‌شده", "closed": "بسته"}
var aiPrioFA = map[string]string{"low": "کم", "medium": "معمولی", "high": "زیاد", "urgent": "فوری"}

// aiResolveAssignee finds a roster entry by id or exact name. Guests
// (role-guest) never receive tickets (B7).
func (s *server) aiResolveAssignee(ref string) (id, name string, err error) {
	for _, e := range s.admin.Roster {
		if e.ID == ref {
			if e.RoleID == "role-guest" {
				return "", "", fmt.Errorf("guest never receives tickets")
			}
			return e.ID, e.Name, nil
		}
	}
	for _, e := range s.admin.Roster {
		if e.Name == ref {
			if e.RoleID == "role-guest" {
				return "", "", fmt.Errorf("guest never receives tickets")
			}
			return e.ID, e.Name, nil
		}
	}
	return "", "", fmt.Errorf("assignee not found")
}

// aiValidateToolCall checks a tool call against the allow-list, argument
// shapes and live state, and returns the Persian preview the user confirms.
// It writes nothing.
func (s *server) aiValidateToolCall(view roleView, name string, args map[string]any) (string, error) {
	switch name {
	case "ticket.create":
		title := aiArgStr(args, "title")
		if len(title) < 3 || len(title) > 200 {
			return "", fmt.Errorf("bad title")
		}
		if d := aiArgStr(args, "desc"); len(d) > 2000 {
			return "", fmt.Errorf("bad desc")
		}
		prio := aiArgStr(args, "priority")
		if prio == "" {
			prio = "medium"
		}
		if !aiValidPriorities[prio] {
			return "", fmt.Errorf("bad priority")
		}
		catID := aiArgStr(args, "categoryId")
		catName := ""
		if catID != "" {
			names := s.aiCategoryNames()
			n, ok := names[catID]
			if !ok {
				// Accept a category NAME as well.
				found := false
				for id, nm := range names {
					if nm == catID {
						catID, catName, found = id, nm, true
						break
					}
				}
				if !found {
					return "", fmt.Errorf("bad categoryId")
				}
			} else {
				catName = n
			}
		}
		return fmt.Sprintf("تیکت تازه «%s» — دسته %s، اولویت %s", title, firstNonEmpty(catName, "—"), aiPrioFA[prio]), nil
	case "ticket.assign":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return "", fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return "", fmt.Errorf("forbidden")
		}
		_, aname, err := s.aiResolveAssignee(aiArgStr(args, "assignee"))
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("ارجاع تیکت %s به %s", aiStr(t, "code"), aname), nil
	case "ticket.set_status":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return "", fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return "", fmt.Errorf("forbidden")
		}
		st := aiArgStr(args, "status")
		if !aiTicketStatuses[st] {
			return "", fmt.Errorf("bad status")
		}
		return fmt.Sprintf("تغییر وضعیت تیکت %s به «%s»", aiStr(t, "code"), aiStatusFA[st]), nil
	case "ticket.search":
		if len(aiArgStr(args, "query")) < 1 || len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil
	case "asset.search":
		if len(aiArgStr(args, "query")) < 1 || len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil
	case "ticket.weekly_report":
		return "", nil
	case "task.create":
		title := aiArgStr(args, "title")
		if len(title) < 3 || len(title) > 200 {
			return "", fmt.Errorf("bad title")
		}
		if due := aiArgStr(args, "due"); due != "" && !aiJalaliDateRe.MatchString(due) {
			return "", fmt.Errorf("bad due (YYYY/MM/DD)")
		}
		if prio := aiArgStr(args, "priority"); prio != "" && !aiValidPriorities[prio] {
			return "", fmt.Errorf("bad priority")
		}
		projID := aiArgStr(args, "projectId")
		projName := ""
		if projID != "" {
			found := false
			for _, raw := range s.state.Projects {
				var p map[string]any
				if json.Unmarshal(raw, &p) == nil && aiStr(p, "id") == projID {
					projName, found = aiStr(p, "name"), true
					break
				}
			}
			if !found {
				return "", fmt.Errorf("project not found")
			}
		} else if len(s.state.Projects) > 0 {
			var p map[string]any
			if json.Unmarshal(s.state.Projects[0], &p) == nil {
				projName = aiStr(p, "name")
			}
		}
		if a := aiArgStr(args, "assigneeId"); a != "" {
			if _, _, err := s.aiResolveAssignee(a); err != nil {
				return "", err
			}
		}
		return fmt.Sprintf("وظیفه تازه «%s» در پروژه %s", title, firstNonEmpty(projName, "—")), nil
	case "server.status":
		if id := aiArgStr(args, "serverId"); id != "" {
			found := false
			for _, raw := range s.state.Servers {
				var sv map[string]any
				if json.Unmarshal(raw, &sv) == nil && aiStr(sv, "id") == id {
					found = true
					break
				}
			}
			if !found {
				return "", fmt.Errorf("server not found")
			}
		}
		return "", nil
	case "ticket.add_note":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return "", fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return "", fmt.Errorf("forbidden")
		}
		text := aiArgStr(args, "text")
		if len(text) < 1 || len(text) > 2000 {
			return "", fmt.Errorf("bad text")
		}
		ex := text
		if len(ex) > 60 {
			ex = ex[:60] + "…"
		}
		return fmt.Sprintf("افزودن یادداشت داخلی به تیکت %s: %s", aiStr(t, "code"), ex), nil
	case "ticket.resolve":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return "", fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return "", fmt.Errorf("forbidden")
		}
		sol := aiArgStr(args, "solution")
		if len(sol) < 3 || len(sol) > 2000 {
			return "", fmt.Errorf("bad solution")
		}
		ex := sol
		if len(ex) > 80 {
			ex = ex[:80] + "…"
		}
		return fmt.Sprintf("حل تیکت %s — راه‌حل: %s", aiStr(t, "code"), ex), nil
	}
	return "", fmt.Errorf("unknown tool")
}

var aiJalaliDateRe = regexp.MustCompile(`^\d{4}/(0[1-9]|1[0-2])/(0[1-9]|[12]\d|3[01])$`)

// اولین رشته غیرخالی از دو رشته.
// First non-empty of two strings.
func firstNonEmpty(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// aiSetTicketStatus mirrors the client's setTicketStatus() timestamps.
func aiSetTicketStatus(t map[string]any, ns string) {
	prev := aiStr(t, "status")
	now := aiNowISO()
	if ns == "pending" {
		t["pendingSince"] = now
	}
	if prev == "pending" {
		if ps := aiStr(t, "pendingSince"); ps != "" {
			if pt, err := time.Parse(time.RFC3339Nano, ps); err == nil {
				paused, _ := t["slaPausedMs"].(float64)
				t["slaPausedMs"] = paused + float64(time.Since(pt).Milliseconds())
			}
			t["pendingSince"] = ""
		}
	}
	if ns == "resolved" {
		t["resolvedAt"] = now
	}
	if ns == "closed" {
		t["closedAt"] = now
	}
	if ns == "open" && prev == "resolved" {
		t["resolvedAt"] = ""
	}
	t["status"] = ns
}

// aiActorDisplay turns a tokenActor label ("sup", "op:Name") into the
// display name used in ticket history entries.
func aiActorDisplay(actor string) string {
	if actor == "sup" {
		return "سرپرست"
	}
	if strings.HasPrefix(actor, "op:") {
		return strings.TrimPrefix(actor, "op:")
	}
	return actor
}

// aiExecWrite executes a validated WRITE tool. Caller holds s.mu (Lock).
func (s *server) aiExecWrite(view roleView, actor, name string, args map[string]any) (map[string]any, error) {
	by := aiActorDisplay(actor)
	switch name {
	case "ticket.create":
		title := aiArgStr(args, "title")
		prio := aiArgStr(args, "priority")
		if prio == "" {
			prio = "medium"
		}
		catID := aiArgStr(args, "categoryId")
		if catID != "" {
			names := s.aiCategoryNames()
			if _, ok := names[catID]; !ok {
				for id, nm := range names {
					if nm == catID {
						catID = id
						break
					}
				}
			}
		}
		id := aiNewID("T-AI-")
		t := map[string]any{
			"id": id, "code": s.aiNextTicketCode(), "title": title,
			"desc": aiArgStr(args, "desc"), "type": "incident",
			"categoryId": catID, "priority": prio, "status": "new",
			"requesterId": "", "assetRef": nil, "accessKey": "", "serverId": "",
			"assigneeId": "", "createdAt": aiNowISO(), "updatedAt": aiNowISO(),
			"firstResponseAt": "", "resolvedAt": "", "closedAt": "", "solution": "",
			"slaFirstDue": "", "slaResolveDue": "", "slaPausedMs": float64(0),
			"pendingSince": "", "kbIds": []any{}, "messages": []any{}, "history": []any{},
			"followUpOf": "",
		}
		aiHist(t, "هوش مصنوعی", "تیکت با دستیار فرمان ثبت شد")
		if err := s.aiApplyRecord(view, "tickets", id, t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": id, "code": t["code"], "title": title}, nil
	case "ticket.assign":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		aid, aname, err := s.aiResolveAssignee(aiArgStr(args, "assignee"))
		if err != nil {
			return nil, err
		}
		prev := aiStr(t, "assigneeId")
		t["assigneeId"] = aid
		aiHist(t, "هوش مصنوعی", fmt.Sprintf("مسئول از «%s» به «%s» تغییر کرد", prev, aname))
		if err := s.aiApplyRecord(view, "tickets", aiStr(t, "id"), t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": aiStr(t, "id"), "code": aiStr(t, "code"), "assigneeId": aid, "assigneeName": aname}, nil
	case "ticket.set_status":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		ns := aiArgStr(args, "status")
		prev := aiStr(t, "status")
		aiSetTicketStatus(t, ns)
		aiHist(t, "هوش مصنوعی", fmt.Sprintf("وضعیت از «%s» به «%s» تغییر کرد", aiStatusFA[prev], aiStatusFA[ns]))
		if err := s.aiApplyRecord(view, "tickets", aiStr(t, "id"), t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": aiStr(t, "id"), "code": aiStr(t, "code"), "status": ns}, nil
	case "task.create":
		projID := aiArgStr(args, "projectId")
		projName := ""
		if projID == "" && len(s.state.Projects) > 0 {
			var p map[string]any
			if json.Unmarshal(s.state.Projects[0], &p) == nil {
				projID, projName = aiStr(p, "id"), aiStr(p, "name")
			}
		} else if projID != "" {
			for _, raw := range s.state.Projects {
				var p map[string]any
				if json.Unmarshal(raw, &p) == nil && aiStr(p, "id") == projID {
					projName = aiStr(p, "name")
					break
				}
			}
		}
		assignee := aiArgStr(args, "assigneeId")
		if assignee != "" {
			aid, _, err := s.aiResolveAssignee(assignee)
			if err != nil {
				return nil, err
			}
			assignee = aid
		} else {
			assignee = view.operatorID
		}
		prio := aiArgStr(args, "priority")
		if prio == "" {
			prio = "medium"
		}
		id := aiNewID("TSK-AI-")
		task := map[string]any{
			"id": id, "code": s.aiNextTaskCode(), "projectId": projID,
			"title": aiArgStr(args, "title"), "desc": "", "assigneeId": assignee,
			"due": aiArgStr(args, "due"), "startDate": "", "dependsOn": []any{},
			"phase": "", "approverId": "", "reports": []any{}, "priority": prio,
			"labels": []any{}, "checklist": []any{}, "status": "todo",
			"createdBy": by, "createdAt": aiNowISO(), "updatedAt": aiNowISO(),
			"history": []any{},
		}
		aiHist(task, "هوش مصنوعی", "وظیفه با دستیار فرمان ثبت شد")
		if err := s.aiApplyRecord(view, "tasks", id, task); err != nil {
			return nil, err
		}
		return map[string]any{"taskId": id, "code": task["code"], "title": task["title"], "projectId": projID, "projectName": projName}, nil
	case "ticket.add_note":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		msgs, _ := t["messages"].([]any)
		msgs = append(msgs, map[string]any{"author": by, "ts": aiNowISO(), "kind": "internal", "text": aiArgStr(args, "text")})
		t["messages"] = msgs
		aiHist(t, "هوش مصنوعی", "یادداشت داخلی افزوده شد")
		if err := s.aiApplyRecord(view, "tickets", aiStr(t, "id"), t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": aiStr(t, "id"), "code": aiStr(t, "code")}, nil
	case "ticket.resolve":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		sol := aiArgStr(args, "solution")
		t["solution"] = sol
		aiSetTicketStatus(t, "resolved")
		aiHist(t, "هوش مصنوعی", "حل شد • راه‌حل: "+sol)
		if err := s.aiApplyRecord(view, "tickets", aiStr(t, "id"), t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": aiStr(t, "id"), "code": aiStr(t, "code"), "status": "resolved"}, nil
	}
	return nil, fmt.Errorf("unknown tool")
}

// aiExecRead executes a validated READ tool. Caller holds s.mu (RLock).
func (s *server) aiExecRead(view roleView, name string, args map[string]any) (map[string]any, error) {
	switch name {
	case "ticket.search":
		q := strings.ToLower(aiArgStr(args, "query"))
		out := []map[string]any{}
		for _, raw := range s.state.Tickets {
			var t map[string]any
			if json.Unmarshal(raw, &t) != nil {
				continue
			}
			if !s.aiTicketVisible(view, t) {
				continue
			}
			hay := strings.ToLower(aiStr(t, "title") + " " + aiStr(t, "desc") + " " + aiStr(t, "code"))
			if !strings.Contains(hay, q) {
				continue
			}
			out = append(out, map[string]any{"id": aiStr(t, "id"), "code": aiStr(t, "code"), "title": aiStr(t, "title"), "status": aiStr(t, "status"), "priority": aiStr(t, "priority")})
			if len(out) >= 10 {
				break
			}
		}
		return map[string]any{"tickets": out, "count": len(out)}, nil
	case "asset.search":
		q := strings.ToLower(aiArgStr(args, "query"))
		out := []map[string]any{}
		for _, raw := range s.state.Deliveries {
			var d map[string]any
			if json.Unmarshal(raw, &d) != nil {
				continue
			}
			items, _ := d["items"].([]any)
			for _, it := range items {
				m, ok := it.(map[string]any)
				if !ok {
					continue
				}
				hay := strings.ToLower(aiStr(m, "item") + " " + aiStr(m, "serial") + " " + aiStr(m, "asset"))
				if !strings.Contains(hay, q) {
					continue
				}
				// PII-free: never return beneficiary names / national IDs.
				out = append(out, map[string]any{"kind": "delivery", "item": aiStr(m, "item"), "serial": aiStr(m, "serial"), "asset": aiStr(m, "asset"), "status": aiStr(m, "status"), "deliveryId": aiStr(d, "id")})
				if len(out) >= 10 {
					return map[string]any{"assets": out, "count": len(out)}, nil
				}
			}
		}
		for _, raw := range s.state.NetEquip {
			var e map[string]any
			if json.Unmarshal(raw, &e) != nil {
				continue
			}
			hay := strings.ToLower(aiStr(e, "name") + " " + aiStr(e, "serial"))
			if !strings.Contains(hay, q) {
				continue
			}
			out = append(out, map[string]any{"kind": "netequip", "item": aiStr(e, "name"), "serial": aiStr(e, "serial"), "status": aiStr(e, "status"), "deliveryId": aiStr(e, "id")})
			if len(out) >= 10 {
				break
			}
		}
		return map[string]any{"assets": out, "count": len(out)}, nil
	case "ticket.weekly_report":
		now := time.Now()
		weekAgo := now.Add(-7 * 24 * time.Hour)
		byStatus := map[string]int{}
		newWeek, resolvedWeek, breached := 0, 0, 0
		for _, raw := range s.state.Tickets {
			var t map[string]any
			if json.Unmarshal(raw, &t) != nil {
				continue
			}
			if !s.aiTicketVisible(view, t) {
				continue
			}
			st := aiStr(t, "status")
			byStatus[st]++
			if c, err := time.Parse(time.RFC3339Nano, aiStr(t, "createdAt")); err == nil && c.After(weekAgo) {
				newWeek++
			}
			if r, err := time.Parse(time.RFC3339Nano, aiStr(t, "resolvedAt")); err == nil && r.After(weekAgo) {
				resolvedWeek++
			}
			if due := aiStr(t, "slaResolveDue"); due != "" {
				if d, err := time.Parse(time.RFC3339Nano, due); err == nil && d.Before(now) && (st == "new" || st == "open" || st == "pending") {
					breached++
				}
			}
		}
		return map[string]any{"byStatus": byStatus, "newThisWeek": newWeek, "resolvedThisWeek": resolvedWeek, "breachedSla": breached}, nil
	case "server.status":
		id := aiArgStr(args, "serverId")
		out := []map[string]any{}
		for _, raw := range s.state.Servers {
			var sv map[string]any
			if json.Unmarshal(raw, &sv) != nil {
				continue
			}
			if id != "" && aiStr(sv, "id") != id {
				continue
			}
			out = append(out, map[string]any{"id": aiStr(sv, "id"), "name": aiStr(sv, "name"), "status": firstNonEmpty(aiStr(sv, "status"), "—")})
			if len(out) >= 20 {
				break
			}
		}
		return map[string]any{"servers": out, "count": len(out)}, nil
	}
	return nil, fmt.Errorf("unknown tool")
}

// ---------------------------------------------------------------- alerts (§3.2)
//
// Four rules, computed server-side from state on every GET:
//   unanswered — open ticket with no reply for 24h
//   overdue-task — task past its Jalali due date, not done
//   warranty — delivery item whose warranty ends within 30 days
//     (pilot data has no warranty field, so this rule returns nothing
//     until the field exists — see REPORT §22)
//   duplicate — open ticket whose title matches a resolved ticket that
//     already has a solution (the previous solution is suggested)
// Every alert has a stable id (sha1 of kind+ref) and can be dismissed
// with a reason (stored in meta ai_dismissed, audit-logged).

type aiAlert struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	RefID  string `json:"refId"`
	RefURL string `json:"refUrl"`
}

// شناسه پایدار هشدار از نوع + مرجع (۱۲ نویسه hex).
// Stable alert ID from kind + reference (12 hex chars).
func aiAlertID(kind, ref string) string {
	h := sha1.Sum([]byte(kind + "|" + ref))
	return hex.EncodeToString(h[:])[:12]
}

// تاریخ امروز به جلالی (YYYY/MM/DD).
// Today's date in Jalali (YYYY/MM/DD).
func aiTodayJalali() string {
	now := time.Now()
	jy, jm, jd := gregorianToJalali(now.Year(), int(now.Month()), now.Day())
	return fmt.Sprintf("%04d/%02d/%02d", jy, jm, jd)
}

// نرمال‌سازی عنوان برای تشخیص تیکت تکراری.
// Normalizes a title for duplicate-ticket detection.
func aiNormTitle(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}

// محاسبه هشدارهای AI (۴ قانون) برای نمای نقش جاری.
// Computes AI alerts (4 rules) for the current role view.
func (s *server) aiComputeAlerts(view roleView) []aiAlert {
	now := time.Now()
	today := aiTodayJalali()
	out := []aiAlert{}
	// Resolved tickets by normalized title (for the duplicate rule).
	resolvedByTitle := map[string]map[string]any{}
	for _, raw := range s.state.Tickets {
		var t map[string]any
		if json.Unmarshal(raw, &t) != nil {
			continue
		}
		if (aiStr(t, "status") == "resolved" || aiStr(t, "status") == "closed") && aiStr(t, "solution") != "" {
			resolvedByTitle[aiNormTitle(aiStr(t, "title"))] = t
		}
	}
	for _, raw := range s.state.Tickets {
		var t map[string]any
		if json.Unmarshal(raw, &t) != nil {
			continue
		}
		if !s.aiTicketVisible(view, t) {
			continue
		}
		st := aiStr(t, "status")
		if st != "new" && st != "open" && st != "pending" {
			continue
		}
		// Unanswered 24h: no first response and no messages at all.
		answered := aiStr(t, "firstResponseAt") != ""
		if msgs, ok := t["messages"].([]any); ok && len(msgs) > 0 {
			answered = true
		}
		if !answered {
			if c, err := time.Parse(time.RFC3339Nano, aiStr(t, "createdAt")); err == nil && now.Sub(c) > 24*time.Hour {
				out = append(out, aiAlert{
					ID: aiAlertID("unanswered", aiStr(t, "id")),
					Kind: "unanswered",
					Title: fmt.Sprintf("تیکت %s بیش از ۲۴ ساعت بی‌پاسخ مانده", aiStr(t, "code")),
					Detail: aiStr(t, "title"),
					RefID: aiStr(t, "id"), RefURL: "#tickets",
				})
			}
		}
		// Duplicate: same title as a resolved ticket with a solution.
		if prev, ok := resolvedByTitle[aiNormTitle(aiStr(t, "title"))]; ok && aiStr(prev, "id") != aiStr(t, "id") {
			sol := aiStr(prev, "solution")
			if len(sol) > 120 {
				sol = sol[:120] + "…"
			}
			out = append(out, aiAlert{
				ID: aiAlertID("duplicate", aiStr(t, "id")),
				Kind: "duplicate",
				Title: fmt.Sprintf("تیکت %s شبیه تیکت حل‌شده %s است", aiStr(t, "code"), aiStr(prev, "code")),
				Detail: "راه‌حل قبلی: " + sol,
				RefID: aiStr(t, "id"), RefURL: "#tickets",
			})
		}
	}
	// Overdue tasks.
	for _, raw := range s.state.Tasks {
		var task map[string]any
		if json.Unmarshal(raw, &task) != nil {
			continue
		}
		if aiStr(task, "status") == "done" {
			continue
		}
		due := aiStr(task, "due")
		if due == "" || due >= today {
			continue
		}
		if !view.full && aiStr(task, "assigneeId") != view.operatorID {
			continue
		}
		out = append(out, aiAlert{
			ID: aiAlertID("overdue-task", aiStr(task, "id")),
			Kind: "overdue-task",
			Title: fmt.Sprintf("وظیفه «%s» از مهلت گذشت", aiStr(task, "title")),
			Detail: "مهلت: " + due,
			RefID: aiStr(task, "id"), RefURL: "#mizito",
		})
	}
	// Warranty expiring within 30 days (field warrantyUntil / warranty).
	for _, raw := range s.state.Deliveries {
		var d map[string]any
		if json.Unmarshal(raw, &d) != nil {
			continue
		}
		items, _ := d["items"].([]any)
		for _, it := range items {
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			w := firstNonEmpty(aiStr(m, "warrantyUntil"), aiStr(m, "warranty"))
			if w == "" {
				continue
			}
			days := -1
			if aiJalaliDateRe.MatchString(w) {
				// Jalali YYYY/MM/DD: lexicographic compare works.
				if w >= today && w <= aiAddJalaliDays(today, 30) {
					days = 0
				}
			} else if t, err := time.Parse("2006-01-02", w); err == nil {
				if dd := int(time.Until(t).Hours() / 24); dd >= 0 && dd <= 30 {
					days = dd
				}
			}
			if days < 0 {
				continue
			}
			out = append(out, aiAlert{
				ID: aiAlertID("warranty", aiStr(m, "serial")+aiStr(d, "id")),
				Kind: "warranty",
				Title: fmt.Sprintf("گارانتی «%s» تا ۳۰ روز دیگر تمام می‌شود", aiStr(m, "item")),
				Detail: "سریال: " + aiStr(m, "serial"),
				RefID: aiStr(d, "id"), RefURL: "#delivery",
			})
		}
	}
	return out
}

// aiAddJalaliDays adds n days to a Jalali YYYY/MM/DD date by converting
// through Gregorian (the server already has gregorianToJalali; the reverse
// uses the same day-count epoch as main.go's Jalali code).
func aiAddJalaliDays(jalali string, n int) string {
	var jy, jm, jd int
	if _, err := fmt.Sscanf(jalali, "%d/%d/%d", &jy, &jm, &jd); err != nil {
		return jalali
	}
	gy, gm, gd := jalD2g(jalJ2d(jy, jm, jd))
	t := time.Date(gy, time.Month(gm), gd, 0, 0, 0, 0, time.UTC).AddDate(0, 0, n)
	ny, nm, nd := gregorianToJalali(t.Year(), int(t.Month()), t.Day())
	return fmt.Sprintf("%04d/%02d/%02d", ny, nm, nd)
}

type aiDismissal struct {
	Reason string `json:"reason"`
	By     string `json:"by"`
	At     string `json:"at"`
}

const aiDismissedKey = "ai_dismissed"

// خواندن هشدارهای ردشده از meta.
// Loads dismissed alerts from meta.
func (s *server) aiLoadDismissed() map[string]aiDismissal {
	out := map[string]aiDismissal{}
	if s.db == nil {
		return out
	}
	var raw string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, aiDismissedKey).Scan(&raw); err != nil {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// ذخیره هشدارهای ردشده در meta.
// Saves dismissed alerts into meta.
func (s *server) aiSaveDismissed(m map[string]aiDismissal) error {
	if s.db == nil {
		return nil
	}
	raw, _ := json.Marshal(m)
	_, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, aiDismissedKey, string(raw))
	return err
}

// هندلر فهرست هشدارهای AI.
// Handler: list AI alerts.
func (s *server) handleAIAlerts(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	tok := tokenFromRequest(r)
	if _, ok := s.aiCheckToken(tok, r); !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	if _, ok := s.aiGateEnabled(w); !ok {
		return
	}
	view := s.requestView(tok, s.clientIP(r))
	s.mu.RLock()
	alerts := s.aiComputeAlerts(view)
	s.mu.RUnlock()
	dismissed := s.aiLoadDismissed()
	kept := []aiAlert{}
	for _, a := range alerts {
		if _, gone := dismissed[a.ID]; !gone {
			kept = append(kept, a)
		}
	}
	if kept == nil {
		kept = []aiAlert{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"alerts": kept, "count": len(kept)})
}

// هندلر ردکردن هشدار (دلیل الزامی است).
// Handler: dismiss an alert (a reason is required).
func (s *server) handleAIAlertsDismiss(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token   string `json:"token"`
		AlertID string `json:"alertId"`
		Reason  string `json:"reason"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if _, ok := s.aiGateEnabled(w); !ok {
		return
	}
	actor, ok := s.aiCheckToken(req.Token, r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	if strings.TrimSpace(req.AlertID) == "" || len(req.Reason) < 1 || len(req.Reason) > 200 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad alertId or reason"})
		return
	}
	s.mu.Lock()
	dismissed := s.aiLoadDismissed()
	dismissed[strings.TrimSpace(req.AlertID)] = aiDismissal{Reason: aiSanitizeText(req.Reason), By: actor, At: aiNowISO()}
	err := s.aiSaveDismissed(dismissed)
	s.mu.Unlock()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	s.audit(actor, "ai.alert.dismiss", fmt.Sprintf("alert %s dismissed: %s", aiSanitizeText(req.AlertID), aiSanitizeText(req.Reason)))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
