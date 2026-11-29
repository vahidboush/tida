package main

// v2.59 tests: smsPrefs (پیامک سازمانی SMS) + کلید API فقط-سرور — مثل
// orgNamePrefs در v2.49: فقط-سرپرست روی نوشتن (supOnlyCollection):
//   - /api/records: راهبر ۴۰۳ می‌گیرد؛ سرپرست می‌نویسد و به‌روز می‌کند.
//   - whole-state POST: اکوی راهبر تنظیمات سرور را عوض نمی‌کند.
//   - کلید API: فقط با POST /api/admin/sms/apikey روی سرور می‌نشیند
//     (فایل جدا sms-secret.json) و در GET /api/state هرگز نمی‌آید؛
//     ارسال آزمایشی به هاستِ گوش‌نکننده با پیام فارسی روشن ناموفق
//     می‌شود و آویزان نمی‌ماند.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// نوشتن smsPrefs از راه /api/records فقط سرپرست.
// Test: smsPrefs is supervisor-only on the /api/records path.
func TestSmsPrefsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	rec := map[string]any{"collection": "smsPrefs", "id": "sms",
		"data":        json.RawMessage(`{"id":"sms","host":"mail.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":false}`),
		"baseVersion": 0}
	// راهبر نمی‌تواند بنویسد (supOnlyCollection).
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator smsPrefs write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmsPrefs) != 0 {
		t.Fatalf("operator write leaked: %d smsPrefs", len(s.state.SmsPrefs))
	}
	// سرپرست می‌نویسد: اعمال می‌شود.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor smsPrefs write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmsPrefs) != 1 {
		t.Fatalf("supervisor write lost: %d smsPrefs", len(s.state.SmsPrefs))
	}
	// به‌روزرسانی همان رکورد: پورت عوض می‌شود، رکورد تازه ساخته نمی‌شود.
	upd := map[string]any{"collection": "smsPrefs", "id": "sms",
		"data":        json.RawMessage(`{"id":"sms","host":"mail.example.ir","port":465,"security":"tls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":true}`),
		"baseVersion": s.state.Version}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{upd}})
	if r.Code != 200 {
		t.Fatalf("supervisor smsPrefs update: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmsPrefs) != 1 {
		t.Fatalf("update duplicated record: %d smsPrefs", len(s.state.SmsPrefs))
	}
	var got struct {
		Port         int    `json:"port"`
		Security     string `json:"security"`
		ChannelEmail bool   `json:"channelEmail"`
	}
	if err := json.Unmarshal(s.state.SmsPrefs[0], &got); err != nil || got.Port != 465 || got.Security != "tls" || !got.ChannelEmail {
		t.Fatalf("update not applied: %s (err %v)", string(s.state.SmsPrefs[0]), err)
	}
	// رمز عبور هرگز در رکورد نیست.
	if strings.Contains(string(s.state.SmsPrefs[0]), "apikey") || strings.Contains(string(s.state.SmsPrefs[0]), "SecretPass") {
		t.Fatalf("password leaked into smsPrefs record: %s", string(s.state.SmsPrefs[0]))
	}
}

// whole-state POST با smsPrefs: اکوی راهبر تنظیمات را عوض نمی‌کند.
// Test: smsPrefs survives whole-state POST; operator echo is sanitized.
func TestSmsPrefsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	seed := stateBody236(t, s, "test-sup-token")
	seed["smsPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"sms","host":"mail.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":false}`),
	}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed smsPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmsPrefs) != 1 {
		t.Fatalf("seed lost: %d smsPrefs", len(s.state.SmsPrefs))
	}
	// اکوی راهبر با هاست دیگر: سرور برنده است، تنظیمات همان می‌ماند.
	echo := stateBody236(t, s, "test-op-token")
	echo["smsPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"sms","host":"evil.example.ir","port":25,"security":"none","username":"x","from":"x@y.z","channelEmail":true}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator smsPrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	var got struct {
		Host string `json:"host"`
		Port int    `json:"port"`
	}
	if err := json.Unmarshal(s.state.SmsPrefs[0], &got); err != nil || got.Host != "mail.example.ir" || got.Port != 587 {
		t.Fatalf("operator echo changed the SMS settings: %s (err %v)", string(s.state.SmsPrefs[0]), err)
	}
	// whole-state سرپرست با تنظیمات تازه: اعمال می‌شود.
	sup := stateBody236(t, s, "test-sup-token")
	sup["smsPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"sms","host":"mail2.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":true}`),
	}
	r = postJSON(t, s, s.handleStatePost, sup)
	if r.Code != 200 {
		t.Fatalf("supervisor smsPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if err := json.Unmarshal(s.state.SmsPrefs[0], &got); err != nil || got.Host != "mail2.example.ir" {
		t.Fatalf("supervisor whole-state not applied: %s (err %v)", string(s.state.SmsPrefs[0]), err)
	}
}

// کلید API پیامک فقط سمت سرور می‌نشیند و در /api/state نمی‌آید؛ راهبر ۴۰۱
// می‌گیرد؛ بررسی آزمایشی به درگاه گوش‌نکننده روشن ناموفق می‌شود.
// Test: SMS API key is server-side only and test-send fails gracefully.
func TestSmsApiKeyServerOnly(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	const pw = "SmsApiKey-259-ONLY-SERVER"
	// راهبر نمی‌تواند رمز بگذارد.
	r := postJSON(t, s, s.handleSmsApiKey, map[string]any{"token": "test-op-token", "apikey": pw})
	if r.Code != http.StatusUnauthorized {
		t.Fatalf("operator sms apikey: want 401, got %d %s", r.Code, r.Body.String())
	}
	// سرپرست رمز می‌گذارد.
	r = postJSON(t, s, s.handleSmsApiKey, map[string]any{"token": "test-sup-token", "apikey": pw})
	if r.Code != 200 {
		t.Fatalf("supervisor sms apikey: %d %s", r.Code, r.Body.String())
	}
	// وضعیت: رمز هست.
	req := httptest.NewRequest(http.MethodGet, "/?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleSmsStatus(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"hasApiKey":true`) {
		t.Fatalf("sms status: want hasApiKey true, got %d %s", rec.Code, rec.Body.String())
	}
	// رمز در GET /api/state نمی‌آید (نه در smsPrefs، نه هیچ‌جا).
	req = httptest.NewRequest(http.MethodGet, "/?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec = httptest.NewRecorder()
	s.handleState(rec, req)
	if rec.Code != 200 {
		t.Fatalf("state GET: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), pw) {
		t.Fatalf("SMS API key leaked into /api/state")
	}
	// بررسی آزمایشی به درگاه گوش‌نکننده: ناموفقِ روشن، بدون آویزان‌ماندن.
	start := time.Now()
	r = postJSON(t, s, s.handleSmsTest, map[string]any{
		"token": "test-sup-token", "provider": "kavenegar",
		"endpoint": "http://127.0.0.1:1", "sender": "300012345678",
	})
	if took := time.Since(start); took > 15*time.Second {
		t.Fatalf("test-send hung: took %v", took)
	}
	if r.Code != 200 {
		t.Fatalf("test-send to closed port: want 200 with ok:false, got %d %s", r.Code, r.Body.String())
	}
	var res struct {
		OK      bool   `json:"ok"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &res); err != nil || res.OK || res.Message == "" {
		t.Fatalf("test-send to closed port: want ok:false + Persian message, got %s (err %v)", r.Body.String(), err)
	}
}
