package main

// v2.57-SMTP: ایمیل سازمانی (SMTP) برای اعلان‌ها — رمز عبور فقط سمت سرور
// نگه داشته می‌شود (فایل جدا smtp-secret.json با 0600 در دایرکتوری داده
// سرور؛ هرگز در /api/state و همگام‌سازی نمی‌آید) و ارسال آزمایشی هم سمت
// سرور انجام می‌شود، چون مرورگر نمی‌تواند SMTP حرف بزند. همه‌ سه
// هندلر فقط سرپرست‌اند (supTokenValid) و ارسال آزمایشی با مهلت کوتاه
// (دایل ۴ ثانیه + مهلت کلی ۵ ثانیه) هرگز آویزان نمی‌ماند.

import (
	"crypto/tls"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/smtp"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// smtpSecretPath: مسیر فایل جدا رمز SMTP (فقط سرور).
func (s *server) smtpSecretPath() string {
	return filepath.Join(s.dir, "smtp-secret.json")
}

// smtpPasswordRead: خواندن رمز ذخیره‌شده (خالی یعنی ذخیره نشده است).
func (s *server) smtpPasswordRead() string {
	b, err := os.ReadFile(s.smtpSecretPath())
	if err != nil {
		return ""
	}
	var v struct {
		Password string `json:"password"`
	}
	if json.Unmarshal(b, &v) != nil {
		return ""
	}
	return v.Password
}

// smtpPasswordWrite: ذخیره رمز (خالی یعنی پاک‌کردن فایل).
func (s *server) smtpPasswordWrite(pw string) error {
	if pw == "" {
		_ = os.Remove(s.smtpSecretPath())
		return nil
	}
	b, _ := json.Marshal(map[string]string{"password": pw})
	return os.WriteFile(s.smtpSecretPath(), b, 0600)
}

// handleSmtpStatus is GET /api/admin/smtp/status?token= — supervisor:
// is an SMTP password stored? (Only that — never the password itself.)
func (s *server) handleSmtpStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.supTokenValid(r.URL.Query().Get("token"), s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hasPassword": s.smtpPasswordRead() != ""})
}

// handleSmtpPassword is POST /api/admin/smtp/password {token, password} —
// supervisor stores the SMTP password server-side only.
func (s *server) handleSmtpPassword(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	if err := s.smtpPasswordWrite(req.Password); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "cannot store password"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hasPassword": req.Password != ""})
}

// smtpTestFail: نتیجه ناموفق ارسال آزمایشی — همیشه HTTP 200، چون خود
// تست است که ناموفق بوده، نه درخواست.
func smtpTestFail(w http.ResponseWriter, msg string) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": false, "message": msg})
}

// handleSmtpTest is POST /api/admin/smtp/test — supervisor sends a test
// email through the configured SMTP server (settings in the body, the
// password from the server-side secret file). Short timeouts throughout.
func (s *server) handleSmtpTest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token    string `json:"token"`
		Host     string `json:"host"`
		Port     int    `json:"port"`
		Security string `json:"security"`
		Username string `json:"username"`
		From     string `json:"from"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	host := strings.TrimSpace(req.Host)
	if host == "" {
		smtpTestFail(w, "سرور SMTP وارد نشده است.")
		return
	}
	sec := req.Security
	if sec != "none" && sec != "tls" {
		sec = "starttls"
	}
	port := req.Port
	if port <= 0 || port > 65535 {
		switch sec {
		case "tls":
			port = 465
		case "none":
			port = 25
		default:
			port = 587
		}
	}
	from := strings.TrimSpace(req.From)
	if from == "" {
		from = strings.TrimSpace(req.Username)
	}
	if from == "" {
		smtpTestFail(w, "آدرس فرستنده وارد نشده است.")
		return
	}
	addr := net.JoinHostPort(host, fmt.Sprint(port))
	var conn net.Conn
	var err error
	if sec == "tls" {
		d := &net.Dialer{Timeout: 4 * time.Second}
		conn, err = tls.DialWithDialer(d, "tcp", addr, &tls.Config{ServerName: host})
	} else {
		conn, err = net.DialTimeout("tcp", addr, 4*time.Second)
	}
	if err != nil {
		smtpTestFail(w, "اتصال به سرور SMTP برقرار نشد ("+host+":"+fmt.Sprint(port)+"). آدرس و پورت را بررسی کنید.")
		return
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		smtpTestFail(w, "سرور SMTP پاسخ نداد.")
		return
	}
	defer c.Close()
	if err := c.Hello("tida"); err != nil {
		smtpTestFail(w, "سرور SMTP به سلام پاسخ نداد.")
		return
	}
	if sec == "starttls" {
		if ok, _ := c.Extension("STARTTLS"); !ok {
			smtpTestFail(w, "سرور STARTTLS را پشتیبانی نمی‌کند؛ امنیت را عوض کنید.")
			return
		}
		if err := c.StartTLS(&tls.Config{ServerName: host}); err != nil {
			smtpTestFail(w, "شروع STARTTLS ناموفق بود: "+err.Error())
			return
		}
	}
	username := strings.TrimSpace(req.Username)
	if username != "" {
		pw := s.smtpPasswordRead()
		if pw == "" {
			smtpTestFail(w, "رمز عبور ذخیره نشده است — نخست رمز را وارد و ذخیره کنید.")
			return
		}
		if err := c.Auth(smtp.PlainAuth("", username, pw, host)); err != nil {
			smtpTestFail(w, "ورود به سرور SMTP ناموفق بود: نام کاربری یا رمز را بررسی کنید.")
			return
		}
	}
	if err := c.Mail(from); err != nil {
		smtpTestFail(w, "سرور فرستنده را نپذیرفت: "+err.Error())
		return
	}
	if err := c.Rcpt(from); err != nil {
		smtpTestFail(w, "سرور گیرنده را نپذیرفت: "+err.Error())
		return
	}
	wc, err := c.Data()
	if err != nil {
		smtpTestFail(w, "سرور آماده دریافت ایمیل نشد.")
		return
	}
	msg := "From: " + from + "\r\nTo: " + from + "\r\nSubject: =?UTF-8?B?2KrbjNiv2Kcg4oCUINin24zZhduM2YQg2KLYstmF2KfbjNi024w=?=\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" +
		"این یک ایمیل آزمایشی از سامانه تیدا است.\r\n"
	if _, err := fmt.Fprint(wc, msg); err != nil {
		_ = wc.Close()
		smtpTestFail(w, "نوشتن ایمیل آزمایشی ناموفق بود.")
		return
	}
	if err := wc.Close(); err != nil {
		smtpTestFail(w, "ارسال ایمیل آزمایشی ناموفق بود.")
		return
	}
	if err := c.Quit(); err != nil {
		smtpTestFail(w, "ارسال ایمیل آزمایشی ناموفق بود.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "message": "ایمیل آزمایشی فرستاده شد."})
}
