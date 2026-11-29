package main

// v2.59-SMS: پیامک سازمانی (SMS) برای اعلان‌ها — کلید API فقط سمت سرور
// نگه داشته می‌شود (فایل جدا sms-secret.json با 0600 در دایرکتوری داده
// سرور؛ هرگز در /api/state و همگام‌سازی نمی‌آید) و ارسال آزمایشی هم سمت
// سرور انجام می‌شود، چون مرورگر نمی‌تواند به درگاه پیامک برسد. همه‌ سه
// هندلر فقط سرپرست‌اند (supTokenValid) و بررسی آزمایشی با مهلت کوتاه
// (دایل ۴ ثانیه + مهلت کلی ۵ ثانیه) هرگز آویزان نمی‌ماند.
//
// ایمنی: بررسی آزمایشی هرگز پیامک واقعی نمی‌فرستد — فقط اتصال TCP به
// درگاه و یک GET به آدرس آن را می‌آزماید؛ پاسخی از درگاه یعنی «در دسترس
// است»، وگرنه پیام فارسی روشنِ ناموفق برمی‌گردد.

import (
	"crypto/tls"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// smsSecretPath: مسیر فایل جدا کلید API پیامک (فقط سرور).
func (s *server) smsSecretPath() string {
	return filepath.Join(s.dir, "sms-secret.json")
}

// smsApiKeyRead: خواندن کلید ذخیره‌شده (خالی یعنی ذخیره نشده است).
func (s *server) smsApiKeyRead() string {
	b, err := os.ReadFile(s.smsSecretPath())
	if err != nil {
		return ""
	}
	var v struct {
		ApiKey string `json:"apikey"`
	}
	if json.Unmarshal(b, &v) != nil {
		return ""
	}
	return v.ApiKey
}

// smsApiKeyWrite: ذخیره کلید (خالی یعنی پاک‌کردن فایل).
func (s *server) smsApiKeyWrite(key string) error {
	if key == "" {
		_ = os.Remove(s.smsSecretPath())
		return nil
	}
	b, _ := json.Marshal(map[string]string{"apikey": key})
	return os.WriteFile(s.smsSecretPath(), b, 0600)
}

// handleSmsStatus is GET /api/admin/sms/status?token= — supervisor:
// is an SMS API key stored? (Only that — never the key itself.)
func (s *server) handleSmsStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.supTokenValid(r.URL.Query().Get("token"), s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hasApiKey": s.smsApiKeyRead() != ""})
}

// handleSmsApiKey is POST /api/admin/sms/apikey {token, apikey} —
// supervisor stores the SMS API key server-side only.
func (s *server) handleSmsApiKey(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token  string `json:"token"`
		ApiKey string `json:"apikey"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	if err := s.smsApiKeyWrite(req.ApiKey); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "cannot store apikey"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hasApiKey": req.ApiKey != ""})
}

// smsTestFail: نتیجه ناموفق بررسی آزمایشی — همیشه HTTP 200، چون خود
// تست است که ناموفق بوده، نه درخواست.
func smsTestFail(w http.ResponseWriter, msg string) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": false, "message": msg})
}

// handleSmsTest is POST /api/admin/sms/test — supervisor checks the SMS
// gateway is reachable (settings in the body, the API key from the
// server-side secret file). Connectivity only: it never sends a real SMS.
// Short timeouts throughout.
func (s *server) handleSmsTest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token    string `json:"token"`
		Provider string `json:"provider"`
		Endpoint string `json:"endpoint"`
		Sender   string `json:"sender"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	provider := strings.TrimSpace(req.Provider)
	if provider == "" {
		smsTestFail(w, "ارائه‌دهنده پیامک وارد نشده است.")
		return
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if endpoint == "" {
		smsTestFail(w, "آدرس درگاه پیامک وارد نشده است.")
		return
	}
	if !strings.Contains(endpoint, "://") {
		endpoint = "http://" + endpoint
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Host == "" {
		smsTestFail(w, "آدرس درگاه پیامک درست نیست.")
		return
	}
	host := u.Hostname()
	port := u.Port()
	if port == "" {
		if u.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	addr := net.JoinHostPort(host, port)
	d := &net.Dialer{Timeout: 4 * time.Second}
	var conn net.Conn
	if u.Scheme == "https" {
		conn, err = tls.DialWithDialer(d, "tcp", addr, &tls.Config{ServerName: host})
	} else {
		conn, err = net.DialTimeout("tcp", addr, 4*time.Second)
	}
	if err != nil {
		smsTestFail(w, "اتصال به درگاه پیامک برقرار نشد ("+host+":"+port+"). آدرس درگاه را بررسی کنید.")
		return
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	// یک GET ساده به آدرس درگاه: هر پاسخی یعنی درگاه در دسترس است؛
	// این درخواست پیامکی نمی‌فرستد.
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Get(endpoint)
	if err != nil {
		smsTestFail(w, "درگاه پیامک پاسخ نداد ("+host+":"+port+").")
		return
	}
	_ = resp.Body.Close()
	if s.smsApiKeyRead() == "" {
		smsTestFail(w, "کلید API ذخیره نشده است — نخست کلید را وارد و ذخیره کنید.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "message": "اتصال به درگاه پیامک برقرار شد."})
}
