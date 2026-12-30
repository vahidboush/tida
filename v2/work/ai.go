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
// v2.9 — ابزار ابلاغ + چارت/پوشش سازمان + رفع شکاف تریاژ (§۲۲):
//   - ابزار نوشتنی «ablagh.create»: جمله زبان طبیعی ابلاغ را می‌گیرد
//     (نام کامل شخص، شماره و تاریخ ابلاغ، نقش تازه، واحد) و با همان
//     الگوی نوشتنی‌ها (پیش‌نمایش + confirmId) موتور ابلاغ v2.7 را
//     صدا می‌زند؛ کد ملی هرگز به مدل نمی‌رسد — سرور شخص را از روی
//     نام پیدا می‌کند. فقط سرپرست (view.full).
//   - دو ابزار خواندنی «org.chart» و «org.coverage» از دیتابیس زنده.
//   - تریاژ: assigneeHint به راهبر همان محل حل می‌شود (پوشش roster)،
//     اسنپ‌شات فشرده زنده در پرامپت می‌آید و توضیح دسته‌ها در
//     ticket.create از aiCategoryNames() زنده ساخته می‌شود.
//   - انسان در حلقه می‌ماند: شروع و پایان هر گردش‌کار با انسان —
//     پیش‌نمایش و تأیید/رد + توضیحات؛ هیچ اجرای خودکار بدون تأیید.
//
// v2.10 — فاز ۲ ورودی صوتی + فاز ۳ RAG (مورد ۴ هوشمندسازی، §۲۷):
//   - ورودی صوتی: POST /api/ai/voice-intake (multipart audio) -> رونویسی
//     با faster-whisper از راه دستور قابل‌تنظیم (ai_settings.whisperCmd،
//     پیش‌فرض خالی = پیکربندی‌نشده) -> همان مسیر دستیار فرمان با
//     پیش‌نمایش و تأیید؛ هیچ اجرای خودکار بدون تأیید. اسکریپت واقعی
//     whisper_transcribe.py (کنار سرور در زیپ تحویلی) و موک قطعی
//     work/mock_whisper.py (فقط تست).
//   - RAG: تکه‌های کتاب (work/book-chunks.json — ساخته build_v2.py از
//     book-data.json، embed در باینری) + تیکت‌های زنده؛ embedding با
//     مدل bge-m3 از راه /api/embeddings؛ اگر Ollama در دسترس نباشد،
//     بازیابی قطعی کلیدواژه‌ای جایگزین می‌شود (بدون خطا). دستیار
//     فرمان پیش از هر فراخوانی چت، top-k را به پرامپت اضافه می‌کند و
//     منابع (فصل/چک‌لیست/شماره تیکت) را در جواب برمی‌گرداند؛ ابزارها
//     بدون تغییر می‌مانند. اندپوینت POST /api/ai/index ایندکس را
//     از نو می‌سازد (فقط سرپرست).
//   - پذیرش با مدل واقعی (تریاژ ≥۸۰٪ روی ۲۰ تیکت قدیمی، پیش‌نویس
//     ≥۸۰٪) به بعد از رسیدن لپ‌تاپ (اولاما + مدل واقعی) موکول شد؛
//     ساخت و تست این نسخه فقط با موک انجام شده است.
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
	AgentMode  bool   `json:"agentMode"`
	OllamaURL  string `json:"ollamaUrl"`
	Model      string `json:"model"`
	TimeoutSec int    `json:"timeoutSec"`
	EmbedModel string `json:"embedModel"`
	WhisperCmd string `json:"whisperCmd"`
}

// تنظیمات پیش‌فرض AI: خاموش، localhost:11434، مدل qwen3.5:4b، تایم‌اوت ۱۲۰ ثانیه.
// Default AI settings: off, localhost:11434, model qwen3.5:4b, 120s timeout.
func aiDefaultSettings() aiSettings {
	return aiSettings{Enabled: false, AgentMode: false, OllamaURL: "http://localhost:11434", Model: "qwen3.5:4b", TimeoutSec: 120, EmbedModel: "bge-m3", WhisperCmd: ""}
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
	if strings.TrimSpace(saved.EmbedModel) != "" {
		cfg.EmbedModel = strings.TrimSpace(saved.EmbedModel)
	}
	if saved.WhisperCmd != "" {
		cfg.WhisperCmd = strings.TrimSpace(saved.WhisperCmd)
	}
	cfg.Enabled = saved.Enabled
	cfg.AgentMode = saved.AgentMode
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
	Role      string           `json:"role"`
	Content   string           `json:"content"`
	ToolCalls []ollamaToolCall `json:"tool_calls,omitempty"`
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
func strProp(desc string) map[string]any {
	return map[string]any{"type": "string", "description": desc}
}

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

// aiOllamaEmbed calls POST {url}/api/embeddings for one text and returns
// the vector. The model is cfg.EmbedModel (default bge-m3). Any error
// (unreachable, bad status, bad body) is returned so the caller can fall
// back to deterministic keyword retrieval.
// SEAM-AUTO (rag-embed): embeddings come from Ollama /api/embeddings — a
// future local vector store or a different embedding service replaces this
// function; callers keep the keyword-overlap fallback when no vector exists.
// درز خودکارسازی (امبدینگ RAG): وکتورها از Ollama می‌آیند — جایگزین آینده یک
// وکتوراستور داخلی یا سرویس امبدینگ دیگر است؛ fallback کلیدواژه‌ای می‌ماند.
func aiOllamaEmbed(ctx context.Context, cfg aiSettings, text string) ([]float64, error) {
	model := strings.TrimSpace(cfg.EmbedModel)
	if model == "" {
		model = "bge-m3"
	}
	raw, err := json.Marshal(map[string]any{"model": model, "prompt": text})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.OllamaURL, "/")+"/api/embeddings", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("ollama unreachable: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ollama status %d", resp.StatusCode)
	}
	var out struct {
		Embedding []float64 `json:"embedding"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, fmt.Errorf("ollama bad response: %w", err)
	}
	if len(out.Embedding) == 0 {
		return nil, fmt.Errorf("ollama empty embedding")
	}
	return out.Embedding, nil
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
		// v2.35-CATS: fallback تریاژ با ۹ دسته سامانه قدیمی (فقط وقتی state هیچ دسته‌ای ندارد).
		for id, name := range map[string]string{
			"tc-internet": "اینترنت", "tc-saman": "سامان شهر", "tc-hardware": "سخت افزار",
			"tc-network": "شبکه", "tc-software": "نرم افزار", "tc-timecard": "کارت ساعت",
			"tc-training": "آموزش", "tc-suggest": "نظام پیشنهادات", "tc-sibna": "سیبنا",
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
	if !s.applyRecordToState(rec, idx) {
		return fmt.Errorf("duplicate-national-id")
	}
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
		writeJSON(w, http.StatusOK, map[string]any{"enabled": cfg.Enabled, "agentMode": cfg.AgentMode, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec, "embedModel": cfg.EmbedModel, "whisperCmd": cfg.WhisperCmd})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token      string `json:"token"`
		Enabled    bool   `json:"enabled"`
		AgentMode  bool   `json:"agentMode"`
		OllamaURL  string `json:"ollamaUrl"`
		Model      string `json:"model"`
		TimeoutSec int    `json:"timeoutSec"`
		EmbedModel string `json:"embedModel"`
		WhisperCmd string `json:"whisperCmd"`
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
	embedModel := strings.TrimSpace(req.EmbedModel)
	if embedModel == "" {
		embedModel = "bge-m3"
	}
	if len(embedModel) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad embedModel"})
		return
	}
	whisperCmd := strings.TrimSpace(req.WhisperCmd)
	if len(whisperCmd) > 500 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad whisperCmd"})
		return
	}
	cfg := aiSettings{Enabled: req.Enabled, AgentMode: req.AgentMode, OllamaURL: strings.TrimSpace(req.OllamaURL), Model: model, TimeoutSec: timeout, EmbedModel: embedModel, WhisperCmd: whisperCmd}
	if err := s.saveAISettings(cfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	s.audit("sup", "ai.settings", fmt.Sprintf("enabled=%v agent=%v model=%s url=%s embed=%s whisper=%v", cfg.Enabled, cfg.AgentMode, cfg.Model, cfg.OllamaURL, cfg.EmbedModel, cfg.WhisperCmd != ""))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "enabled": cfg.Enabled, "agentMode": cfg.AgentMode, "ollamaUrl": cfg.OllamaURL, "model": cfg.Model, "timeoutSec": cfg.TimeoutSec, "embedModel": cfg.EmbedModel, "whisperCmd": cfg.WhisperCmd})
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
	triageUnit := s.aiTriageUnit(aiStr(t, "requesterId"))
	triageUnits := s.aiOrgUnitsLocked()
	triageAssets := len(s.state.Deliveries) + len(s.state.NetEquip)
	triageTopics := s.aiTopicListLocked()
	s.mu.RUnlock()

	names := make([]string, 0, len(catNames))
	for _, n := range catNames {
		names = append(names, n)
	}
	sort.Strings(names)
	sys := "تو دستیار پشتیبانی شهرداری اراک هستی. تیکت را دسته‌بندی و تریاژ کن و فقط یک شی JSON بده."
	user := "عنوان: " + aiSanitizeText(title) + "\nشرح: " + aiSanitizeText(desc) +
		"\nدسته‌های موجود: " + strings.Join(names, "، ") +
		"\nموضوع‌های هر دسته: " + firstNonEmpty(triageTopics, "—") +
		"\nواحد گزارش‌دهنده: " + firstNonEmpty(triageUnit, "—") +
		"\nواحدها: " + strings.Join(triageUnits, "، ") +
		"\nتجهیزات ثبت‌شده: " + strconv.Itoa(triageAssets) + " رکورد" +
		"\nاولویت‌ها: low, medium, high, urgent" +
		"\nخروجی JSON: {\"category\": \"نام دسته\", \"topic\": \"نام موضوع (از فهرست بالا؛ اگر هیچ‌کدام نمی‌خورد خالی)\", \"priority\": \"...\", \"assigneeHint\": \"نام راهبر واحد گزارش‌دهنده یا خالی\", \"summary\": \"خلاصه یک‌خطی\", \"confidence\": 0.0 تا 1.0}"
	ctx, cancel := context.WithTimeout(r.Context(), time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	resp, err := aiOllamaChat(ctx, cfg, []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: user}}, nil, true)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "ollama unreachable"})
		return
	}
	var sug struct {
		Category     string  `json:"category"`
		Topic        string  `json:"topic"`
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
	// v2.9 (§۲۲الف): assigneeHint را به راهبر همان محل حل می‌کنیم
	// (پوشش roster)؛ اگر راهبر پیشنهادی مدل آن واحد را پوشش ندهد،
	// راهبر همان واحد جایگزین می‌شود. سرور تصمیم نهایی را می‌گیرد، نه مدل.
	assigneeName, assigneeID := s.aiResolveTriageAssignee(sug.AssigneeHint, triageUnit)
	sug.AssigneeHint = assigneeName
	catID := ""
	for id, n := range catNames {
		if n == sug.Category {
			catID = id
			break
		}
	}
	// v2.33-AI: موضوع پیشنهادی — فقط اگر در همان دسته باشد (نام یا شناسه).
	// Suggested topic — only if it belongs to the chosen category.
	topicID, topicName := "", ""
	if catID != "" && strings.TrimSpace(sug.Topic) != "" {
		s.mu.RLock()
		topicID, topicName = s.aiResolveTopic(catID, strings.TrimSpace(sug.Topic))
		s.mu.RUnlock()
	}
	s.audit(actor, "ai.triage", fmt.Sprintf("ticket %s -> %s/%s/%s conf %.2f", code, sug.Category, topicName, sug.Priority, sug.Confidence))
	writeJSON(w, http.StatusOK, map[string]any{
		"ticketId": req.TicketID, "category": sug.Category, "categoryId": catID,
		"topic": topicName, "topicId": topicID,
		"priority": sug.Priority, "assigneeHint": sug.AssigneeHint, "assigneeId": assigneeID,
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
// ۱۳ ابزار مجاز (allow-list سختگیرانه). خواندنی‌ها مستقیم اجرا می‌شوند؛
// نوشتنی‌ها فقط پیش‌نمایش + confirmId می‌گیرند و در
// POST /api/ai/command/confirm بعد از تأیید صریح کاربر اجرا می‌شوند.

var aiReadTools = map[string]bool{
	"ticket.search": true, "asset.search": true,
	"ticket.weekly_report": true, "server.status": true,
	"org.chart": true, "org.coverage": true, /*v2.9-AI-ABLIGH*/
	"ticket.routing_preview": true, "ticket.draft_reply": true, /*v2.33-AI*/
}

var aiWriteTools = map[string]bool{
	"ticket.create": true, "ticket.assign": true, "ticket.set_status": true,
	"task.create": true, "ticket.add_note": true, "ticket.resolve": true,
	"ablagh.create": true, /*v2.9-AI-ABLIGH*/
}

// فهرست ۱۳ ابزار فرمان دستیار (ticket.create و...).
// The 13 command-assistant tools (ticket.create, ...).
// v2.9: متد است تا توضیح دسته‌ها را زنده بسازد (نه هاردکد، §۲۲ج).
func (s *server) aiCommandTools() []ollamaToolDef {
	s.mu.RLock()
	defer s.mu.RUnlock()
	catDesc := "شناسه دسته: " + s.aiCategoryDesc()
	return []ollamaToolDef{
		aiToolDef("ticket.create", "ثبت تیکت تازه", map[string]any{
			"title":      strProp("عنوان تیکت (الزامی)"),
			"desc":       strProp("شرح مشکل"),
			"categoryId": strProp(catDesc),
			"topicId":    strProp("شناسه موضوع (اختیاری؛ از فهرست موضوع‌های دسته)"),
			"priority":   strProp("اولویت: low, medium, high, urgent"),
		}, []string{"title"}),
		aiToolDef("ticket.routing_preview", "پیش‌نمایش مسیریابی تیکت: با دسته و موضوع، تیکت به چه کسی می‌رسد و چرا (خواندنی)", map[string]any{
			"categoryId":  strProp(catDesc),
			"topicId":     strProp("شناسه موضوع (اختیاری)"),
			"requesterId": strProp("شناسه درخواست‌کننده (اختیاری؛ خالی = بدون واحد گزارش‌دهنده)"),
		}, []string{"categoryId"}),
		aiToolDef("ticket.draft_reply", "پیش‌نویس پاسخ تیکت از روی داده‌های آن (خواندنی؛ چیزی ثبت نمی‌کند)", map[string]any{
			"ticketRef": strProp("کد تیکت (مثل T-1405-0001) یا شناسه آن (الزامی)"),
			"tone":      strProp("لحن: رسمی (پیش‌فرض)، دوستانه، کوتاه"),
		}, []string{"ticketRef"}),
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
		aiToolDef("org.chart", "چارت سازمان: واحدها، محل‌ها و نقش‌های سازمانی با تعداد نفرات (خواندنی)", map[string]any{
			"query": strProp("عبارت فیلتر روی نام واحد/محل/نقش یا نام شخص (اختیاری؛ خالی = همه)"),
		}, []string{}),
		aiToolDef("org.coverage", "پوشش راهبر و کارشناس: راهبر هر واحد و کارشناس مسئول هر سامانه (خواندنی)", map[string]any{
			"unit":      strProp("نام واحد/محل (اختیاری؛ خالی = همه واحدها)"),
			"accessKey": strProp("کلید دسترسی مثل a05 یا a10 (اختیاری؛ خالی = همه سامانه‌ها)"),
		}, []string{}),
		aiToolDef("ablagh.create", "ثبت ابلاغ تازه و ساخت تیکت‌های خودکار برای کارشناس‌های مسئول (فقط سرپرست؛ نوشتنی — پیش‌نمایش و تأیید لازم است)", map[string]any{
			"person":   strProp("نام کامل شخص (نام + نام خانوادگی، الزامی) — کد ملی را نده؛ سرور از روی نام پیدا می‌کند"),
			"number":   strProp("شماره ابلاغ (الزامی)"),
			"date":     strProp("تاریخ ابلاغ به جلالی YYYY/MM/DD (الزامی)"),
			"newPost":  strProp("نقش سازمانی تازه — نام یا شناسه نقش (الزامی)"),
			"unit":     strProp("واحد/محل تازه (الزامی)"),
			"office":   strProp("محل/ساختمان تازه (اختیاری)"),
			"ou":       strProp("OU تازه (اختیاری)"),
			"action":   strProp("اقدام: update (به‌روزرسانی دسترسی‌ها) یا block (مسدود کردن همه دسترسی‌ها)؛ پیش‌فرض update"),
			"accesses": strProp("کلیدهای دسترسی a01 تا a17 با کاما جدا (اختیاری؛ خالی = بدون تغییر دسترسی)"),
		}, []string{"person", "number", "date", "newPost", "unit"}),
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
// هندلر فرمان با زبان طبیعی (دستیار فرمان).
// Handler: natural-language command (command assistant).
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
	view := s.requestView(req.Token, s.clientIP(r))
	body, status := s.aiCommandExecute(r.Context(), cfg, view, actor, req.Token, text)
	writeJSON(w, status, body)
}

// aiCommandExecute runs one command-assistant turn: RAG retrieval first
// (book + visible tickets as context, with sources), then one Ollama chat
// call with the 13 tools. Read tools execute at once; write tools return
// a preview + one-shot confirmId; plain text becomes an answer (with the
// RAG sources attached). Shared by /api/ai/command (typed text) and
// /api/ai/voice-intake (transcribed speech) — one path, one behaviour.
// v2.10.
func (s *server) aiCommandExecute(ctx context.Context, cfg aiSettings, view roleView, actor, token, text string) (map[string]any, int) {
	ragCtx, sources := s.ragContext(ctx, cfg, view, text)
	sys := "تو دستیار فرمان فارسی سامانه پشتیبانی شهرداری اراک هستی. کاربر یک جمله فارسی می‌گوید؛ اگر یک اقدام مشخص است، دقیقاً یک ابزار را صدا بزن. اگر جمله مبهم است، ابزار صدا نزن و یک سؤال کوتاه بپرس. شناسه یا کد تیکت را حدس نزن؛ اگر کد را نمی‌دانی، بپرس. فقط ابزارهای داده‌شده مجازند." + s.aiCommandLiveHints() + ragCtx
	if cfg.AgentMode {
		sys += " حالت ایجنت روشن است: می‌توانی چند ابزار خواندنی را پشت سر هم صدا بزنی تا جواب کامل شود؛ ابزار نوشتنی فقط در پایان و با تأیید کاربر اجرا می‌شود."
	}
	cctx, cancel := context.WithTimeout(ctx, time.Duration(cfg.TimeoutSec)*time.Second)
	defer cancel()
	withSources := func(out map[string]any) map[string]any {
		if len(sources) > 0 {
			out["sources"] = sources
		}
		return out
	}
	msgs := []ollamaMsg{{Role: "system", Content: sys}, {Role: "user", Content: aiSanitizeText(text)}}
	maxSteps := 1
	if cfg.AgentMode {
		maxSteps = 5
	}
	for step := 0; step < maxSteps; step++ {
		resp, err := aiOllamaChat(cctx, cfg, msgs, s.aiCommandTools(), false)
		if err != nil {
			return map[string]any{"error": "ollama unreachable"}, http.StatusServiceUnavailable
		}
		if len(resp.Message.ToolCalls) > 0 {
			call := resp.Message.ToolCalls[0]
			name := call.Function.Name
			args, err := aiToolArgs(call.Function.Arguments)
			if err != nil || (!aiReadTools[name] && !aiWriteTools[name]) {
				return map[string]any{"error": "bad tool call"}, http.StatusBadGateway
			}
			s.mu.RLock()
			preview, verr := s.aiValidateToolCall(view, name, args)
			storeArgs := args
			if verr == nil && name == "ablagh.create" {
				if ra, _, rerr := s.aiResolveAblaghArgs(view, args); rerr == nil {
					storeArgs = ra
				} else {
					verr = rerr
				}
			}
			s.mu.RUnlock()
			if verr != nil {
				return map[string]any{"error": verr.Error()}, http.StatusBadRequest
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
					return map[string]any{"error": rerr.Error()}, http.StatusBadRequest
				}
				if !cfg.AgentMode {
					return withSources(map[string]any{"kind": "result", "tool": name, "result": result}), http.StatusOK
				}
				// حالت ایجنت: نتیجه ابزار خواندنی را به مدل برگردان و ادامه بده.
				// Agent mode: feed the read-tool result back and continue.
				rb, _ := json.Marshal(result)
				msgs = append(msgs, resp.Message, ollamaMsg{Role: "tool", Content: string(rb)})
				continue
			}
			id := aiPendingStore(aiPendingCmd{Tool: name, Args: storeArgs, Token: token, Actor: actor, Preview: preview})
			return withSources(map[string]any{"kind": "confirm", "tool": name, "preview": preview, "confirmId": id}), http.StatusOK
		}
		content := strings.TrimSpace(resp.Message.Content)
		sanitizedQ := aiSanitizeText(text)
		if len(sanitizedQ) > 120 {
			sanitizedQ = sanitizedQ[:120]
		}
		s.audit(actor, "ai.command", fmt.Sprintf("q: %s -> text reply", sanitizedQ))
		if content == "" {
			return map[string]any{"error": "bad model reply"}, http.StatusBadGateway
		}
		if strings.HasSuffix(content, "؟") || strings.HasSuffix(content, "?") || strings.Contains(content, "کدام") {
			return withSources(map[string]any{"kind": "question", "question": aiSanitizeText(content)}), http.StatusOK
		}
		return withSources(map[string]any{"kind": "answer", "answer": aiSanitizeText(content)}), http.StatusOK
	}
	return map[string]any{"error": "agent steps exceeded"}, http.StatusBadGateway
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
	// v2.9: اگر بین پیش‌نمایش و تأیید چیزی عوض شده باشد (دسترسی‌ها،
	// کارشناس مسئول)، پیش‌نمایش تازه با پیش‌نمایش تأییدشده فرق می‌کند
	// و تأیید رد می‌شود — کاربر باید فرمان را دوباره بگوید.
	if cmd.Tool == "ablagh.create" {
		if _, np, nerr := s.aiResolveAblaghArgs(view, cmd.Args); nerr != nil || np != cmd.Preview {
			s.mu.Unlock()
			writeJSON(w, http.StatusConflict, map[string]any{"error": "preview changed — please re-run the command"})
			return
		}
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
		topicID := aiArgStr(args, "topicId")
		topicName := ""
		if topicID != "" {
			if catID == "" {
				return "", fmt.Errorf("bad topicId")
			}
			nm, ok := s.aiTopicName(catID, topicID)
			if !ok {
				return "", fmt.Errorf("bad topicId")
			}
			topicName = nm
		}
		routeNote := ""
		if catID != "" {
			t := map[string]any{"categoryId": catID, "topicId": topicID, "requesterId": ""}
			aid, how, what := s.routeTicketGo(t, false)
			if aid != "" {
				_, aname, _ := s.aiResolveAssignee(aid)
				routeNote = " — مسیریابی: " + firstNonEmpty(aname, aid) + " (" + how + " — " + what + ")"
			} else {
				routeNote = " — مسیریابی: صف سرپرست (" + how + ")"
			}
		}
		if topicName != "" {
			return fmt.Sprintf("تیکت تازه «%s» — دسته %s، موضوع %s، اولویت %s%s", title, firstNonEmpty(catName, "—"), topicName, aiPrioFA[prio], routeNote), nil
		}
		return fmt.Sprintf("تیکت تازه «%s» — دسته %s، اولویت %s%s", title, firstNonEmpty(catName, "—"), aiPrioFA[prio], routeNote), nil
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
	case "ticket.routing_preview":
		catID := aiArgStr(args, "categoryId")
		if catID == "" {
			return "", fmt.Errorf("bad categoryId")
		}
		names := s.aiCategoryNames()
		if _, ok := names[catID]; !ok {
			found := false
			for id, nm := range names {
				if nm == catID {
					catID, found = id, true
					break
				}
			}
			if !found {
				return "", fmt.Errorf("bad categoryId")
			}
		}
		if topicID := aiArgStr(args, "topicId"); topicID != "" {
			if _, ok := s.aiTopicName(catID, topicID); !ok {
				return "", fmt.Errorf("bad topicId")
			}
		}
		return "پیش‌نمایش مسیریابی برای دسته «" + names[catID] + "»", nil
	case "ticket.draft_reply":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return "", fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return "", fmt.Errorf("forbidden")
		}
		return fmt.Sprintf("پیش‌نویس پاسخ برای تیکت %s", aiStr(t, "code")), nil
	case "org.chart":
		if len(aiArgStr(args, "query")) > 200 {
			return "", fmt.Errorf("bad query")
		}
		return "", nil
	case "org.coverage":
		if len(aiArgStr(args, "unit")) > 200 {
			return "", fmt.Errorf("bad unit")
		}
		if k := aiArgStr(args, "accessKey"); k != "" && !ablaghValidKey(k) {
			return "", fmt.Errorf("bad accessKey")
		}
		return "", nil
	case "ablagh.create":
		// فقط سرپرست (یا کسی که مجوز «ثبت ابلاغ» گرفته) ابلاغ ثبت می‌کند
		// (فرم دستی هم همین‌طور است). — v2.19-ABLGH-GATE
		// Only the supervisor (or a granted operator) files an ابلاغ
		// (same as the manual form).
		if !view.full && !view.allowAblagh {
			return "", fmt.Errorf("forbidden")
		}
		_, preview, err := s.aiResolveAblaghArgs(view, args)
		if err != nil {
			return "", err
		}
		return preview, nil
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
		topicID := aiArgStr(args, "topicId")
		if topicID != "" {
			if catID == "" {
				return nil, fmt.Errorf("bad topicId")
			}
			if _, ok := s.aiTopicName(catID, topicID); !ok {
				return nil, fmt.Errorf("bad topicId")
			}
		}
		id := aiNewID("T-AI-")
		t := map[string]any{
			"id": id, "code": s.aiNextTicketCode(), "title": title,
			"desc": aiArgStr(args, "desc"), "type": "incident",
			"categoryId": catID, "topicId": topicID, "priority": prio, "status": "new",
			"requesterId": "", "assetRef": nil, "accessKey": "", "serverId": "",
			"assigneeId": "", "createdAt": aiNowISO(), "updatedAt": aiNowISO(),
			"firstResponseAt": "", "resolvedAt": "", "closedAt": "", "solution": "",
			"slaFirstDue": "", "slaResolveDue": "", "slaPausedMs": float64(0),
			"pendingSince": "", "kbIds": []any{}, "messages": []any{}, "history": []any{},
			"followUpOf": "", "routingLog": []any{},
		}
		aiHist(t, "هوش مصنوعی", "تیکت با دستیار فرمان ثبت شد")
		// v2.33-AI: مسیریابی سمت سرور (موضوع → قانون → گروه چرخشی → صف سرپرست).
		// Server-side routing (topic -> rule -> coverage pool -> supervisor queue).
		routeHow, routeWhat := "", ""
		if aid, how, what := s.routeTicketGo(t, true); aid != "" {
			t["assigneeId"] = aid
			routeHow, routeWhat = how, what
			// v6.40-AI-CREATE-ROUTING-LOG: the routed AI-created
			// ticket seeded routingLog in the legacy shape
			// {at, by, reason, assigneeId} while every sister
			// creation path (manual, resreq v6.34, setup v6.32,
			// follow-up v6.31, auto-ticket v6.29, AD transfer
			// v6.35, ablagh-create v6.37) and AI assign (v6.38)
			// record {ts, actor, how, assigneeId}, and the detail
			// drawer's ticketRoutingLogHtml reads e.ts/e.how; so
			// the routing log showed an empty date and empty
			// reason with only the assignee arrow. Now the seed
			// uses the same shape (how: ثبت با دستیار فرمان —
			// <route how> — <route what>); unrouted creates keep
			// the empty log (driver v640: pre-fix how/actor/ts
			// empty and detail routing log blank).
			t["routingLog"] = []any{map[string]any{"ts": aiNowISO(), "actor": "هوش مصنوعی", "how": "ثبت با دستیار فرمان — " + how + " — " + what, "assigneeId": aid}}
		} else {
			routeHow, routeWhat = how, what
		}
		if err := s.aiApplyRecord(view, "tickets", id, t); err != nil {
			return nil, err
		}
		return map[string]any{"ticketId": id, "code": t["code"], "title": title, "assigneeId": aiStr(t, "assigneeId"), "routeReason": routeHow, "routeSubject": routeWhat}, nil
	case "ablagh.create":
		// موتور ابلاغ v2.7 را صدا می‌زند (همان workflow فرم دستی)؛
		// کد ملی و مشخصات شخص از رکورد سرور می‌آیند، نه از مدل.
		// v2.19-ABLGH-GATE: re-check here too — the confirm step runs
		// after the preview, and a grant revoked in between must not
		// let the exec through.
		if !view.full && !view.allowAblagh {
			return nil, fmt.Errorf("forbidden")
		}
		ra, _, err := s.aiResolveAblaghArgs(view, args)
		if err != nil {
			return nil, err
		}
		req := ablaghCreateRequest{
			Number: aiArgStr(ra, "number"), Date: aiArgStr(ra, "date"),
			NationalID: aiArgStr(ra, "nationalId"),
			FirstName:  aiArgStr(ra, "firstName"), LastName: aiArgStr(ra, "lastName"),
			NewPost: aiArgStr(ra, "newPost"), NewPostName: aiArgStr(ra, "newPostName"),
			Unit: aiArgStr(ra, "unit"), Office: aiArgStr(ra, "office"), OU: aiArgStr(ra, "ou"),
			Action: aiArgStr(ra, "action"),
		}
		if acc, ok := ra["accesses"]; ok {
			if list, ok := acc.([]string); ok {
				req.Accesses = list
			}
		}
		res, err := s.ablaghCreateLocked(req, true)
		if err != nil {
			return nil, err
		}
		ids := []string{}
		codes := []string{}
		for _, tk := range res.Tickets {
			ids = append(ids, aiStr(tk, "id"))
			codes = append(codes, aiStr(tk, "code"))
		}
		return map[string]any{"ablaghId": aiStr(res.Ablagh, "id"), "number": aiStr(res.Ablagh, "number"),
			"ticketIds": ids, "ticketCodes": codes, "personId": res.PersonID,
			"createdUser": res.CreatedUser, "reassigned": res.Reassigned}, nil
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
		// v6.38-AI-ASSIGN-ROUTING-LOG: the AI command ticket.assign
		// changed assigneeId + history but appended no routingLog
		// entry — unlike its sisters take, bulkApply reassignment
		// (v6.22), refer (v6.23), unit-change (v6.25), AI triage
		// (v6.26), ablagh (v6.28), auto-ticket (v6.29), follow-up
		// (v6.31), setup (v6.32), resreq (v6.34), AD-transfer
		// (v6.35) and ablagh-create (v6.37), which all record
		// {ts, actor, how, assigneeId}; so the detail drawer's
		// routing log silently missed every AI-command assignment;
		// now only an actual change appends the same entry (how:
		// ارجاع با دستیار فرمان — تخصیص به «name») — same-assignee
		// and unknown-assignee paths get none (driver v638:
		// pre-fix routingLen 0 and detail routing log empty).
		if aid != prev {
			// v6.52-AI-ASSIGN-PREV-ASSIGNEE: the routingLog how
			// (v6.38) named only the new assignee, never who held
			// the ticket before — unlike escalate (v6.41),
			// bulkApply (v6.43), detail-save (v6.44), unit-change
			// (v6.46), AI triage (v6.47), take (v6.49) and refer
			// (v6.50); now how appends the previous assignee
			// keeping the old text as prefix (بدون مسئول when
			// unassigned, — when the previous id is not in the
			// roster) — same-assignee and unknown-assignee paths
			// untouched (driver v652: pre-fix both AI assigns how
			// named nobody before).
			prevName := "بدون مسئول"
			if prev != "" {
				prevName = "—"
				for _, e := range s.admin.Roster {
					if e.ID == prev {
						prevName = e.Name
						break
					}
				}
			}
			routing, _ := t["routingLog"].([]any)
			t["routingLog"] = append(routing, map[string]any{"ts": aiNowISO(), "actor": "هوش مصنوعی",
				"how": "ارجاع با دستیار فرمان — تخصیص به «" + aname + "» — قبلاً: «" + prevName + "»", "assigneeId": aid})
		}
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
	case "ticket.routing_preview":
		catID := aiArgStr(args, "categoryId")
		topicID := aiArgStr(args, "topicId")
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
			if _, ok := names[catID]; !ok {
				return nil, fmt.Errorf("bad categoryId")
			}
		}
		if topicID != "" {
			if _, ok := s.aiTopicName(catID, topicID); !ok {
				return nil, fmt.Errorf("bad topicId")
			}
		}
		t := map[string]any{"categoryId": catID, "topicId": topicID, "requesterId": aiArgStr(args, "requesterId")}
		aid, how, what := s.routeTicketGo(t, false)
		aname := ""
		if aid != "" {
			_, aname, _ = s.aiResolveAssignee(aid)
		}
		return map[string]any{"assigneeId": aid, "assigneeName": aname, "reason": how, "subject": what}, nil
	case "ticket.draft_reply":
		t := s.aiTicketByRef(aiArgStr(args, "ticketRef"))
		if t == nil {
			return nil, fmt.Errorf("ticket not found")
		}
		if !s.aiTicketVisible(view, t) {
			return nil, fmt.Errorf("forbidden")
		}
		tone := aiArgStr(args, "tone")
		code := aiStr(t, "code")
		title := aiStr(t, "title")
		status := aiStatusFA[aiStr(t, "status")]
		if status == "" {
			status = aiStr(t, "status")
		}
		var draft string
		switch tone {
		case "short", "کوتاه":
			draft = "تیکت " + code + " («" + title + "») در وضعیت «" + status + "» است؛ به‌زودی بررسی و نتیجه اعلام می‌شود."
		case "friendly", "دوستانه":
			draft = "سلام و وقت بخیر،\nتیکت شما با کد " + code + " («" + title + "») هم‌اکنون در وضعیت «" + status + "» است. همکاران ما در حال بررسی آن هستند و به‌محض آماده‌شدن نتیجه، شما را مطلع می‌کنیم.\nبا سپاس"
		default:
			draft = "با سلام و احترام،\nپیرو تیکت ثبت‌شده با کد " + code + " با موضوع «" + title + "»، به استحضار می‌رسد تیکت در وضعیت «" + status + "» قرار دارد و پس از بررسی، نتیجه از همین مسیر اعلام خواهد شد.\nبا تشکر"
		}
		return map[string]any{"draft": draft, "ticketCode": code, "ticketId": aiStr(t, "id")}, nil
	case "org.chart":
		return s.aiOrgChart(aiArgStr(args, "query")), nil
	case "org.coverage":
		return s.aiOrgCoverage(aiArgStr(args, "unit"), aiArgStr(args, "accessKey")), nil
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

// ---------------------------------------------------------------- v2.9: ابلاغ با زبان طبیعی + چارت/پوشش سازمان
// v2.9: natural-language ابلاغ + org chart/coverage (all live, no hardcode).
// Callers hold s.mu unless noted.

var aiRoleFA = map[string]string{
	"role-op": "راهبر", "role-net": "کارشناس شبکه و سخت‌افزار",
	"role-sw": "کارشناس نرم‌افزار", "role-guest": "مهمان",
	"role-sup": "سرپرست", "role-admin": "مدیر",
}

// aiRoleName turns a roster role id into its Persian display name.
func aiRoleName(id string) string {
	if n, ok := aiRoleFA[id]; ok {
		return n
	}
	return id
}

// aiFaDigitsToEn converts Persian/Arabic-Indic digits to ASCII digits.
// ارقام فارسی/عربی را به انگلیسی برمی‌گرداند (برای تاریخ ابلاغ).
func aiFaDigitsToEn(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + (r - '۰'))
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + (r - '٠'))
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// aiAccessTitle resolves an access key to its live title (state
// AccessTypes first, engine catalog fallback — titles come from the
// live catalog, so the v2.8 a10 rename is picked up automatically).
func (s *server) aiAccessTitle(key string) string {
	for _, raw := range s.state.AccessTypes {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		k := aiStr(m, "key")
		if k == "" {
			k = aiStr(m, "id")
		}
		if k == key {
			if t := aiStr(m, "title"); t != "" {
				return t
			}
			if n := aiStr(m, "name"); n != "" {
				return n
			}
		}
	}
	return ablaghAccessTitle(key)
}

// aiCategoryDesc builds the live "id=name" list for the ticket.create
// tool description (v2.9 §22c — no hardcoded category ids).
func (s *server) aiCategoryDesc() string {
	names := s.aiCategoryNames()
	ids := make([]string, 0, len(names))
	for id := range names {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	parts := make([]string, 0, len(ids))
	for _, id := range ids {
		parts = append(parts, id+"="+names[id])
	}
	return strings.Join(parts, "، ")
}

// aiTopicRef is one topic of a ticket category (live, from state).
// یک موضوع از دسته تیکت.
type aiTopicRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// aiCategoryTopics returns the live topics of a category (caller holds s.mu).
// موضوع‌های زنده یک دسته (قفل از پیش گرفته شده).
func (s *server) aiCategoryTopics(catID string) []aiTopicRef {
	for _, raw := range s.state.TicketCategories {
		var c struct {
			ID     string       `json:"id"`
			Topics []aiTopicRef `json:"topics"`
		}
		if err := json.Unmarshal(raw, &c); err == nil && c.ID == catID {
			return c.Topics
		}
	}
	return nil
}

// aiTopicName resolves a topic id (or name) inside a category (caller holds s.mu).
// نام موضوع را از روی شناسه یا نامش در دسته پیدا می‌کند.
func (s *server) aiTopicName(catID, topicID string) (string, bool) {
	for _, tp := range s.aiCategoryTopics(catID) {
		if tp.ID == topicID || tp.Name == topicID {
			return tp.Name, true
		}
	}
	return "", false
}

// aiResolveTopic resolves a topic name/id to (id, name); empty input -> ("","").
// شناسه و نام موضوع را حل می‌کند؛ ورودی خالی یعنی بدون موضوع.
func (s *server) aiResolveTopic(catID, ref string) (string, string) {
	if ref == "" || catID == "" {
		return "", ""
	}
	for _, tp := range s.aiCategoryTopics(catID) {
		if tp.ID == ref || tp.Name == ref {
			return tp.ID, tp.Name
		}
	}
	return "", ""
}

// aiTopicListLocked builds the triage-prompt topic line (caller holds s.mu).
// فهرست «دسته: موضوع‌ها» برای پرامپت تریاژ.
func (s *server) aiTopicListLocked() string {
	names := s.aiCategoryNames()
	ids := make([]string, 0, len(names))
	for id := range names {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	parts := []string{}
	for _, id := range ids {
		tps := s.aiCategoryTopics(id)
		if len(tps) == 0 {
			continue
		}
		tn := make([]string, 0, len(tps))
		for _, tp := range tps {
			tn = append(tn, tp.Name)
		}
		parts = append(parts, names[id]+": "+strings.Join(tn, "، "))
	}
	return strings.Join(parts, "؛ ")
}

// aiCommandLiveHints builds the live suffix of the command system prompt:
// category names, access keys+titles, and the ابلاغ/org usage rules.
// Takes RLock itself (called without a lock from handleAICommand).
func (s *server) aiCommandLiveHints() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var b strings.Builder
	b.WriteString("\nدسته‌های تیکت: " + s.aiCategoryDesc() + ".")
	b.WriteString("\nدسترسی‌ها (کلید=عنوان): ")
	keys := make([]string, 0, len(ablaghAccessCatalog))
	for _, c := range ablaghAccessCatalog {
		keys = append(keys, c.Key+"="+s.aiAccessTitle(c.Key))
	}
	b.WriteString(strings.Join(keys, "، ") + ".")
	b.WriteString("\nابلاغ: برای «ابلاغ فلان شخص به فلان واحد/نقش» ابزار ablagh.create را با نام کامل شخص، شماره و تاریخ ابلاغ، نقش سازمانی تازه و واحد صدا بزن؛ کد ملی را حدس نزن و نپرس — سرور شخص را از روی نام پیدا می‌کند؛ اگر نام شخص مبهم بود یا پیدا نشد، ابزار صدا نزن و بپرس؛ اگر دسترسی‌ها گفته نشد، accesses را خالی بگذار (بدون تغییر دسترسی). برای دانستن چارت سازمان org.chart و برای راهبر/کارشناس مسئول org.coverage را صدا بزن.")
	return b.String()
}

// aiOrgUnitsLocked returns distinct user units, most people first (cap 12).
// Units come from live user records, never a hardcoded list.
func (s *server) aiOrgUnitsLocked() []string {
	counts := map[string]int{}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil {
			if n := strings.TrimSpace(aiStr(u, "unit")); n != "" {
				counts[n]++
			}
		}
	}
	names := make([]string, 0, len(counts))
	for n := range counts {
		names = append(names, n)
	}
	sort.Slice(names, func(i, j int) bool {
		if counts[names[i]] != counts[names[j]] {
			return counts[names[i]] > counts[names[j]]
		}
		return names[i] < names[j]
	})
	if len(names) > 12 {
		names = names[:12]
	}
	return names
}

// aiTriageUnit returns the reporting user's unit for a ticket.
func (s *server) aiTriageUnit(requesterID string) string {
	if requesterID == "" {
		return ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil && aiStr(u, "id") == requesterID {
			return strings.TrimSpace(aiStr(u, "unit"))
		}
	}
	return ""
}

// aiRosterName resolves a roster id to a display name ("" when unknown).
func (s *server) aiRosterName(id string) string {
	for _, e := range s.admin.Roster {
		if e.ID == id {
			return e.Name
		}
	}
	return ""
}

// aiResolveTriageAssignee resolves the model's assigneeHint to the راهبر
// of the ticket's unit (v2.9 §22a). Takes RLock itself.
func (s *server) aiResolveTriageAssignee(hint, unit string) (string, string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	hint = strings.TrimSpace(hint)
	if hint != "" {
		for _, e := range s.admin.Roster {
			if e.RoleID == "role-op" && e.Name == hint {
				if len(e.Scopes) == 0 || unit == "" || scopeContains(e.Scopes, unit) {
					return e.Name, e.ID
				}
				break
			}
		}
	}
	if rr := s.ablaghRRPick(unit); rr != nil {
		return rr.Name, rr.ID
	}
	return hint, ""
}

// aiOrgChart builds the live org chart: units, offices and posts with
// headcounts, plus people matching the query (names only — never
// national IDs or phones, which must not reach the model).
func (s *server) aiOrgChart(query string) map[string]any {
	q := strings.TrimSpace(query)
	unitC, offC, postC := map[string]int{}, map[string]int{}, map[string]int{}
	people := []map[string]any{}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) != nil {
			continue
		}
		if n := strings.TrimSpace(aiStr(u, "unit")); n != "" {
			unitC[n]++
		}
		if n := strings.TrimSpace(aiStr(u, "office")); n != "" {
			offC[n]++
		}
		if n := strings.TrimSpace(aiStr(u, "post")); n != "" {
			postC[n]++
		}
		if q != "" && len(people) < 10 {
			full := strings.Join(strings.Fields(strings.TrimSpace(aiStr(u, "firstName")+" "+aiStr(u, "lastName"))), " ")
			if full == "" {
				full = strings.TrimSpace(aiStr(u, "name"))
			}
			if strings.Contains(full, q) || strings.Contains(aiStr(u, "unit"), q) || strings.Contains(aiStr(u, "post"), q) {
				people = append(people, map[string]any{"name": full, "unit": aiStr(u, "unit"), "office": aiStr(u, "office"), "post": aiStr(u, "post")})
			}
		}
	}
	// Posts defined in the posts collection (no users yet) count as 0.
	for _, raw := range s.state.Posts {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			if n := strings.TrimSpace(aiStr(m, "name")); n != "" {
				if _, ok := postC[n]; !ok {
					postC[n] = 0
				}
			}
		}
	}
	mk := func(c map[string]int, capN int) []map[string]any {
		names := make([]string, 0, len(c))
		for n := range c {
			names = append(names, n)
		}
		sort.Slice(names, func(i, j int) bool {
			if c[names[i]] != c[names[j]] {
				return c[names[i]] > c[names[j]]
			}
			return names[i] < names[j]
		})
		if len(names) > capN {
			names = names[:capN]
		}
		out := []map[string]any{}
		for _, n := range names {
			out = append(out, map[string]any{"name": n, "count": c[n]})
		}
		return out
	}
	return map[string]any{"units": mk(unitC, 50), "offices": mk(offC, 50), "posts": mk(postC, 50), "people": people}
}

// aiOrgCoverage answers who covers a unit and who owns each system
// (v2.9): راهبران with their scopes, experts with their live
// responsibilities. Never returns hashes, salts or tokens.
func (s *server) aiOrgCoverage(unit, accessKey string) map[string]any {
	unit = strings.TrimSpace(unit)
	accessKey = strings.TrimSpace(accessKey)
	rahebaran := []map[string]any{}
	experts := []map[string]any{}
	for _, e := range s.admin.Roster {
		switch e.RoleID {
		case "role-op":
			if unit != "" && len(e.Scopes) > 0 && !scopeContains(e.Scopes, unit) {
				continue
			}
			scopes := e.Scopes
			if scopes == nil {
				scopes = []string{}
			}
			rahebaran = append(rahebaran, map[string]any{"id": e.ID, "name": e.Name, "role": aiRoleName(e.RoleID), "scopes": scopes})
		case "role-sw", "role-net":
			if accessKey != "" {
				found := false
				for _, k := range e.Responsibilities {
					if k == accessKey {
						found = true
						break
					}
				}
				if !found {
					continue
				}
			}
			resp := []map[string]any{}
			for _, k := range e.Responsibilities {
				resp = append(resp, map[string]any{"key": k, "title": s.aiAccessTitle(k)})
			}
			experts = append(experts, map[string]any{"id": e.ID, "name": e.Name, "role": aiRoleName(e.RoleID), "responsibilities": resp})
		}
	}
	return map[string]any{"unit": unit, "accessKey": accessKey, "rahebaran": rahebaran, "experts": experts}
}

// aiFindPersonByName resolves a full name to a user record (exact
// full-name match first, then a unique last-name match). National IDs
// never leave the server: the model only ever sends names.
func (s *server) aiFindPersonByName(name string) (map[string]any, error) {
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return nil, fmt.Errorf("person required")
	}
	var lastMatches []map[string]any
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) != nil {
			continue
		}
		full := strings.Join(strings.Fields(strings.TrimSpace(aiStr(u, "firstName")+" "+aiStr(u, "lastName"))), " ")
		if full == "" {
			full = strings.Join(strings.Fields(aiStr(u, "name")), " ")
		}
		if full == name {
			return u, nil
		}
		if aiStr(u, "lastName") != "" && aiStr(u, "lastName") == name {
			lastMatches = append(lastMatches, u)
		}
	}
	if len(lastMatches) == 1 {
		return lastMatches[0], nil
	}
	if len(lastMatches) > 1 {
		return nil, fmt.Errorf("ambiguous person")
	}
	return nil, fmt.Errorf("person not found")
}

// aiResolvePost resolves a post name or id to (id, display name) from
// the live posts collection, falling back to user records.
func (s *server) aiResolvePost(nameOrID string) (string, string) {
	nameOrID = strings.TrimSpace(nameOrID)
	for _, raw := range s.state.Posts {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			if aiStr(m, "id") == nameOrID {
				return aiStr(m, "id"), firstNonEmpty(aiStr(m, "name"), nameOrID)
			}
			if aiStr(m, "name") == nameOrID {
				return aiStr(m, "id"), aiStr(m, "name")
			}
		}
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if json.Unmarshal(raw, &u) == nil && aiStr(u, "post") == nameOrID {
			return nameOrID, nameOrID
		}
	}
	return nameOrID, nameOrID
}

// aiArgStringList reads a string-list argument (comma/space-separated
// string or JSON array) as a []string.
func aiArgStringList(args map[string]any, key string) []string {
	switch v := args[key].(type) {
	case string:
		parts := strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == '،' || r == ' ' })
		out := []string{}
		for _, p := range parts {
			if p = strings.TrimSpace(p); p != "" {
				out = append(out, p)
			}
		}
		return out
	case []any:
		out := []string{}
		for _, it := range v {
			if s, ok := it.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	case []string:
		// v2.9: normalized ablagh args carry accesses as []string — the
		// resolver must be idempotent on its own output (else confirm
		// re-resolves to curChecked and the preview guard 409s).
		out := make([]string, 0, len(v))
		for _, s := range v {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}

// aiResolveAblaghArgs validates an ablagh.create call against live state
// and returns the normalized args (person resolved server-side, defaults
// filled) plus the Persian preview the user confirms. It writes nothing.
// The resolver is idempotent: normalized args resolve to themselves.
func (s *server) aiResolveAblaghArgs(view roleView, args map[string]any) (map[string]any, string, error) {
	if !view.full && !view.allowAblagh { /* v2.19-ABLGH-GATE: a granted operator resolves ablagh args too */
		return nil, "", fmt.Errorf("forbidden")
	}
	person, err := s.aiFindPersonByName(aiArgStr(args, "person"))
	if err != nil {
		return nil, "", err
	}
	number := strings.TrimSpace(aiArgStr(args, "number"))
	if number == "" || len(number) > 100 {
		return nil, "", fmt.Errorf("bad number")
	}
	dateRaw := strings.TrimSpace(aiArgStr(args, "date"))
	if !aiJalaliDateRe.MatchString(aiFaDigitsToEn(dateRaw)) {
		return nil, "", fmt.Errorf("bad date (YYYY/MM/DD)")
	}
	postID, postName := s.aiResolvePost(aiArgStr(args, "newPost"))
	if postID == "" {
		return nil, "", fmt.Errorf("bad newPost")
	}
	unit := strings.TrimSpace(aiArgStr(args, "unit"))
	if unit == "" {
		unit = strings.TrimSpace(aiStr(person, "unit"))
	}
	if unit == "" {
		return nil, "", fmt.Errorf("bad unit")
	}
	office := strings.TrimSpace(aiArgStr(args, "office"))
	if office == "" {
		office = strings.TrimSpace(aiStr(person, "office"))
	}
	ou := strings.TrimSpace(aiArgStr(args, "ou"))
	if ou == "" {
		// v2.28-ROUTING-GOVERN: when the ablagh moves the person to a
		// new unit and no OU is given, the OU follows the new unit.
		// Falling back to the person's OLD ou left unit and ou
		// disagreeing (unit=منطقه ۱, ou=مالی و اقتصادی after an AI
		// transfer) so later tickets routed to the OLD operator —
		// against the governing rule that routing follows the latest
		// Office/OU. A non-transfer keeps the existing OU.
		if unit != strings.TrimSpace(aiStr(person, "unit")) {
			ou = unit
		} else {
			ou = strings.TrimSpace(aiStr(person, "ou"))
		}
	}
	action := strings.TrimSpace(aiArgStr(args, "action"))
	if action == "" {
		action = "update"
	}
	if action != "update" && action != "block" {
		return nil, "", fmt.Errorf("bad action")
	}
	// Current accesses of the person (checked keys).
	current := ablaghUserAccesses(person)
	curChecked := []string{}
	for _, c := range ablaghAccessCatalog {
		if m, ok := current[c.Key]; ok {
			if b, ok := m["checked"].(bool); ok && b {
				curChecked = append(curChecked, c.Key)
			}
		}
	}
	accesses := aiArgStringList(args, "accesses")
	if len(accesses) == 0 {
		accesses = curChecked
	}
	desired := map[string]bool{}
	for _, k := range accesses {
		if !ablaghValidKey(k) {
			return nil, "", fmt.Errorf("unknown access key: %s", k)
		}
		desired[k] = true
	}
	// Changed keys, mirroring the v2.7 engine (block => all checked).
	changed := []string{}
	if action == "block" {
		changed = curChecked
	} else {
		for _, c := range ablaghAccessCatalog {
			cur := false
			if m, ok := current[c.Key]; ok {
				if b, ok := m["checked"].(bool); ok {
					cur = b
				}
			}
			if desired[c.Key] != cur {
				changed = append(changed, c.Key)
			}
		}
	}
	fullName := strings.Join(strings.Fields(strings.TrimSpace(aiStr(person, "firstName")+" "+aiStr(person, "lastName"))), " ")
	if fullName == "" {
		fullName = strings.TrimSpace(aiStr(person, "name"))
	}
	lines := []string{fmt.Sprintf("ابلاغ %s (%s) — %s → نقش «%s» در «%s»", number, dateRaw, fullName, postName, unit)}
	if len(changed) == 0 {
		lines = append(lines, "دسترسی‌ها: بدون تغییر (تیکتی ساخته نمی‌شود).")
	} else {
		lines = append(lines, fmt.Sprintf("دسترسی‌ها: %s تیکت ساخته می‌شود:", fmt.Sprint(len(changed))))
		for _, key := range changed {
			verb := "اضافه شود"
			if action == "block" {
				verb = "مسدود شود"
			} else if !desired[key] {
				verb = "کم شود"
			}
			assigneeID, ccIDs := s.ablaghRoute(key, unit)
			assignee := s.aiRosterName(assigneeID)
			if assignee == "" {
				assignee = "مسئول مشخص نشده — صف سرپرست"
			}
			cc := ""
			if len(ccIDs) > 0 {
				// v2.28-AD-UPDATE-TICKET: the destination راهبر is CC'd
				// (the source راهبر gets a single departure-notice
				// ticket instead).
				names := []string{}
				for _, id := range ccIDs {
					if n := s.aiRosterName(id); n != "" {
						names = append(names, n)
					}
				}
				if len(names) > 0 {
					cc = " (کپی: " + strings.Join(names, "، ") + ")"
				}
			}
			lines = append(lines, fmt.Sprintf("• %s %s — %s → %s%s", key, s.aiAccessTitle(key), verb, assignee, cc))
		}
	}
	lines = append(lines, "با تأیید، واحد/نقش شخص به‌روز و تیکت‌ها ساخته می‌شوند؛ تیک دسترسی فقط با تأیید کارشناس در تیکت عوض می‌شود.")
	// Normalized args: everything explicit, so confirm executes exactly
	// what was previewed. The national ID comes from the server record.
	ra := map[string]any{
		"person": fullName, "number": number, "date": dateRaw,
		"nationalId": aiStr(person, "nationalId"),
		"firstName":  aiStr(person, "firstName"), "lastName": aiStr(person, "lastName"),
		"newPost": postID, "newPostName": postName,
		"unit": unit, "office": office, "ou": ou, "action": action,
		"accesses": accesses,
	}
	return ra, strings.Join(lines, "\n"), nil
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
					ID:     aiAlertID("unanswered", aiStr(t, "id")),
					Kind:   "unanswered",
					Title:  fmt.Sprintf("تیکت %s بیش از ۲۴ ساعت بی‌پاسخ مانده", aiStr(t, "code")),
					Detail: aiStr(t, "title"),
					RefID:  aiStr(t, "id"), RefURL: "#tickets",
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
				ID:     aiAlertID("duplicate", aiStr(t, "id")),
				Kind:   "duplicate",
				Title:  fmt.Sprintf("تیکت %s شبیه تیکت حل‌شده %s است", aiStr(t, "code"), aiStr(prev, "code")),
				Detail: "راه‌حل قبلی: " + sol,
				RefID:  aiStr(t, "id"), RefURL: "#tickets",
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
			ID:     aiAlertID("overdue-task", aiStr(task, "id")),
			Kind:   "overdue-task",
			Title:  fmt.Sprintf("وظیفه «%s» از مهلت گذشت", aiStr(task, "title")),
			Detail: "مهلت: " + due,
			RefID:  aiStr(task, "id"), RefURL: "#mizito",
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
				ID:     aiAlertID("warranty", aiStr(m, "serial")+aiStr(d, "id")),
				Kind:   "warranty",
				Title:  fmt.Sprintf("گارانتی «%s» تا ۳۰ روز دیگر تمام می‌شود", aiStr(m, "item")),
				Detail: "سریال: " + aiStr(m, "serial"),
				RefID:  aiStr(d, "id"), RefURL: "#delivery",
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
