package main

// v2.57 tests: smtpPrefs (ایمیل سازمانی SMTP) + رمز فقط-سرور — مثل
// orgNamePrefs در v2.49: فقط-سرپرست روی نوشتن (supOnlyCollection):
//   - /api/records: راهبر ۴۰۳ می‌گیرد؛ سرپرست می‌نویسد و به‌روز می‌کند.
//   - whole-state POST: اکوی راهبر تنظیمات سرور را عوض نمی‌کند.
//   - رمز عبور: فقط با POST /api/admin/smtp/password روی سرور می‌نشیند
//     (فایل جدا smtp-secret.json) و در GET /api/state هرگز نمی‌آید؛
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

// نوشتن smtpPrefs از راه /api/records فقط سرپرست.
// Test: smtpPrefs is supervisor-only on the /api/records path.
func TestSmtpPrefsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	rec := map[string]any{"collection": "smtpPrefs", "id": "smtp",
		"data":        json.RawMessage(`{"id":"smtp","host":"mail.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":false}`),
		"baseVersion": 0}
	// راهبر نمی‌تواند بنویسد (supOnlyCollection).
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator smtpPrefs write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmtpPrefs) != 0 {
		t.Fatalf("operator write leaked: %d smtpPrefs", len(s.state.SmtpPrefs))
	}
	// سرپرست می‌نویسد: اعمال می‌شود.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor smtpPrefs write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmtpPrefs) != 1 {
		t.Fatalf("supervisor write lost: %d smtpPrefs", len(s.state.SmtpPrefs))
	}
	// به‌روزرسانی همان رکورد: پورت عوض می‌شود، رکورد تازه ساخته نمی‌شود.
	upd := map[string]any{"collection": "smtpPrefs", "id": "smtp",
		"data":        json.RawMessage(`{"id":"smtp","host":"mail.example.ir","port":465,"security":"tls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":true}`),
		"baseVersion": s.state.Version}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{upd}})
	if r.Code != 200 {
		t.Fatalf("supervisor smtpPrefs update: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmtpPrefs) != 1 {
		t.Fatalf("update duplicated record: %d smtpPrefs", len(s.state.SmtpPrefs))
	}
	var got struct {
		Port         int    `json:"port"`
		Security     string `json:"security"`
		ChannelEmail bool   `json:"channelEmail"`
	}
	if err := json.Unmarshal(s.state.SmtpPrefs[0], &got); err != nil || got.Port != 465 || got.Security != "tls" || !got.ChannelEmail {
		t.Fatalf("update not applied: %s (err %v)", string(s.state.SmtpPrefs[0]), err)
	}
	// رمز عبور هرگز در رکورد نیست.
	if strings.Contains(string(s.state.SmtpPrefs[0]), "password") || strings.Contains(string(s.state.SmtpPrefs[0]), "SecretPass") {
		t.Fatalf("password leaked into smtpPrefs record: %s", string(s.state.SmtpPrefs[0]))
	}
}

// whole-state POST با smtpPrefs: اکوی راهبر تنظیمات را عوض نمی‌کند.
// Test: smtpPrefs survives whole-state POST; operator echo is sanitized.
func TestSmtpPrefsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	seed := stateBody236(t, s, "test-sup-token")
	seed["smtpPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"smtp","host":"mail.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":false}`),
	}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed smtpPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SmtpPrefs) != 1 {
		t.Fatalf("seed lost: %d smtpPrefs", len(s.state.SmtpPrefs))
	}
	// اکوی راهبر با هاست دیگر: سرور برنده است، تنظیمات همان می‌ماند.
	echo := stateBody236(t, s, "test-op-token")
	echo["smtpPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"smtp","host":"evil.example.ir","port":25,"security":"none","username":"x","from":"x@y.z","channelEmail":true}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator smtpPrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	var got struct {
		Host string `json:"host"`
		Port int    `json:"port"`
	}
	if err := json.Unmarshal(s.state.SmtpPrefs[0], &got); err != nil || got.Host != "mail.example.ir" || got.Port != 587 {
		t.Fatalf("operator echo changed the SMTP settings: %s (err %v)", string(s.state.SmtpPrefs[0]), err)
	}
	// whole-state سرپرست با تنظیمات تازه: اعمال می‌شود.
	sup := stateBody236(t, s, "test-sup-token")
	sup["smtpPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"smtp","host":"mail2.example.ir","port":587,"security":"starttls","username":"tida@example.ir","from":"tida@example.ir","channelEmail":true}`),
	}
	r = postJSON(t, s, s.handleStatePost, sup)
	if r.Code != 200 {
		t.Fatalf("supervisor smtpPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if err := json.Unmarshal(s.state.SmtpPrefs[0], &got); err != nil || got.Host != "mail2.example.ir" {
		t.Fatalf("supervisor whole-state not applied: %s (err %v)", string(s.state.SmtpPrefs[0]), err)
	}
}

// رمز SMTP فقط سمت سرور می‌نشیند و در /api/state نمی‌آید؛ راهبر ۴۰۱
// می‌گیرد؛ ارسال آزمایشی به هاست گوش‌نکننده روشن ناموفق می‌شود.
// Test: SMTP password is server-side only and test-send fails gracefully.
func TestSmtpPasswordServerOnly(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	const pw = "SmtpSecretPass-257-ONLY-SERVER"
	// راهبر نمی‌تواند رمز بگذارد.
	r := postJSON(t, s, s.handleSmtpPassword, map[string]any{"token": "test-op-token", "password": pw})
	if r.Code != http.StatusUnauthorized {
		t.Fatalf("operator smtp password: want 401, got %d %s", r.Code, r.Body.String())
	}
	// سرپرست رمز می‌گذارد.
	r = postJSON(t, s, s.handleSmtpPassword, map[string]any{"token": "test-sup-token", "password": pw})
	if r.Code != 200 {
		t.Fatalf("supervisor smtp password: %d %s", r.Code, r.Body.String())
	}
	// وضعیت: رمز هست.
	req := httptest.NewRequest(http.MethodGet, "/?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleSmtpStatus(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"hasPassword":true`) {
		t.Fatalf("smtp status: want hasPassword true, got %d %s", rec.Code, rec.Body.String())
	}
	// رمز در GET /api/state نمی‌آید (نه در smtpPrefs، نه هیچ‌جا).
	req = httptest.NewRequest(http.MethodGet, "/?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec = httptest.NewRecorder()
	s.handleState(rec, req)
	if rec.Code != 200 {
		t.Fatalf("state GET: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), pw) {
		t.Fatalf("SMTP password leaked into /api/state")
	}
	// ارسال آزمایشی به هاست گوش‌نکننده: ناموفقِ روشن، بدون آویزان‌ماندن.
	start := time.Now()
	r = postJSON(t, s, s.handleSmtpTest, map[string]any{
		"token": "test-sup-token", "host": "127.0.0.1", "port": 1,
		"security": "none", "username": "", "from": "tida@example.ir",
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
