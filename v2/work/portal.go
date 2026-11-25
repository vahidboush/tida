package main

// Employee login helpers + desktop download link (v2.40-PORTALMERGE).
//
// The separate employee web portal (/portal + /api/portal/*) is gone: there
// is one login for everyone on the main page (port 3000). An AD user who
// is not on the operator roster but has a user record with the same
// national ID logs in as an employee (role-emp) — see the fallback in
// handleAdminVerifyAD (ops.go) and handleAdminVerifyNegotiateInner
// (kerberos.go). What stays here:
//   - portalUserByNationalID / portalDigits: the roster-independent
//     lookup the employee fallback uses (AD username IS the national ID).
//   - The desktop download link handlers (/api/desktop-link,
//     /download/desktop, /api/admin/desktop-link) — the desktop app
//     itself was removed in v2.32, but the link endpoint stays for the
//     supervisor-set URL (TestDesktopLinkDefault covers it).
// The portal_sessions table is untouched (removal is a later version).

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// فقط ارقام رشته را برمی‌گرداند.
// Returns only the digits of a string.
func portalDigits(s string) string {
	var b strings.Builder
	for _, c := range s {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	return b.String()
}

// portalUserByNationalID finds the user record whose nationalId matches the
// AD username (in this organisation the AD username IS the national ID).
// v2.38-PORTALAD: replaces portalUserByCredentials (nationalId+phone is gone).
func (s *server) portalUserByNationalID(nationalID string) (map[string]any, string) {
	nid := portalDigits(nationalID)
	if len(nid) != 10 {
		return nil, ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		if portalDigits(fmt.Sprint(u["nationalId"])) == nid {
			id, _ := u["id"].(string)
			return u, id
		}
	}
	return nil, ""
}

// مسیر فایل desktop.zip کنار سرور (یا خالی).
// Local desktop.zip path next to the server (or empty).
func (s *server) desktopLocalPath() string {
	p := filepath.Join(s.dir, "desktop.zip")
	if fi, err := os.Stat(p); err == nil && !fi.IsDir() && fi.Size() > 0 {
		return p
	}
	return ""
}

// لینک دانلود دسکتاپ که سرپرست تنظیم کرده (یا خالی).
// The desktop download URL set by the supervisor (or empty).
func (s *server) desktopLinkURL() string {
	if s.db != nil {
		var v string
		if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='desktopDownloadUrl'`).Scan(&v); err == nil && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	if b, err := os.ReadFile(filepath.Join(s.dir, "desktop-link.txt")); err == nil {
		return strings.TrimSpace(string(b))
	}
	return ""
}

// هندلر لینک دانلود دسکتاپ (عمومی).
// Handler: desktop download link (public).
func (s *server) handleDesktopLink(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	local := s.desktopLocalPath() != ""
	url := ""
	if !local {
		url = s.desktopLinkURL()
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "local": local, "url": url})
}

// هندلر دانلود desktop.zip (فایل محلی یا ریدایرکت).
// Handler: download desktop.zip (local file or redirect).
func (s *server) handleDesktopDownload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	if p := s.desktopLocalPath(); p != "" {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", `attachment; filename="KBHelpdesk-win32-x64.zip"`)
		http.ServeFile(w, r, p)
		return
	}
	if url := s.desktopLinkURL(); url != "" {
		http.Redirect(w, r, url, http.StatusFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>دانلود نسخه دسکتاپ</title><body style="font-family:tahoma,sans-serif;padding:40px"><h1>بسته دسکتاپ تنظیم نشده است</h1><p>سرپرست باید فایل desktop.zip را کنار kb-server.exe بگذارد یا لینک دانلود را در تنظیمات سرپرست ثبت کند.</p></body></html>`))
}

// هندلر تنظیم/خواندن لینک دانلود دسکتاپ (فقط سرپرست).
// Handler: set/read the desktop download link (supervisor only).
func (s *server) handleAdminDesktopLink(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.RLock()
		defer s.mu.RUnlock()
		if !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "url": s.desktopLinkURL(), "local": s.desktopLocalPath() != ""})
	case http.MethodPost:
		var req struct {
			Token string `json:"token"`
			URL   string `json:"url"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if !s.supTokenValid(req.Token, s.clientIP(r)) {
			writeAdminErr(w, http.StatusUnauthorized, "not authorized")
			return
		}
		url := strings.TrimSpace(req.URL)
		if url != "" && !strings.HasPrefix(url, "https://") && !strings.HasPrefix(url, "http://") {
			writeAdminErr(w, http.StatusBadRequest, "url must start with http:// or https://")
			return
		}
		if s.db != nil {
			_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES('desktopDownloadUrl',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, url)
		}
		s.audit("sup", "desktop-link.set", "url-set="+strconv.FormatBool(url != ""))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "url": url, "local": s.desktopLocalPath() != ""})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
	}
}
