package main

// Employee web portal (v2, web-first).
//
// Employees have no access to the operator app. They open http://SERVER:3000/portal
// in a browser, log in with their national ID + internal phone number (both
// already in the user record — no new credentials to distribute), submit a
// ticket, and see the status of their own tickets only.
//
// Security notes (SOC 2 / CC6.1, CC6.6):
//   - Login is rate-limited as an auth endpoint (10/min per IP, see withCORS).
//   - The portal token is a random 32-byte value, valid 8h, stored hashed?
//     No — stored in full in portal_sessions (server-side only, DB file 0600);
//     it is never logged and never leaves the server except to the browser
//     that just authenticated (sessionStorage, not localStorage).
//   - A portal token can ONLY read/create tickets of its own userId. The
//     server forces requesterId from the session; a forged requesterId in
//     the body is ignored. No national IDs, no other users' data, and no
//     admin/operator endpoints are reachable with a portal token.
//   - Failed logins are audited (actor "portal", no credential values).
//   - This is intentionally simple auth for a LAN-internal portal. If the
//     organisation later wants AD-backed employee login, the same session
//     mechanism can carry an LDAP-bind verification (see /api/admin/verify-ad).

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

//go:embed portal.html
var portalHTML []byte

const portalSessionHours = 8

// فقط ارقام یک رشته (برای کد ملی/تلفن).
// Digits only of a string (for national ID / phone).
func portalDigits(s string) string {
	var b strings.Builder
	for _, c := range s {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	return b.String()
}

// توکن تصادفی ۳۲ بایتی نشست پورتال.
// A random 32-byte portal session token.
func portalNewToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return ""
	}
	return hex.EncodeToString(b)
}

// portalUserByCredentials finds the user record whose nationalId AND
// internalPhone both match. Both fields are required so a bare national ID
// (printed on many internal forms) is not enough on its own.
func (s *server) portalUserByCredentials(nationalID, internalPhone string) (map[string]any, string) {
	nid := portalDigits(nationalID)
	phone := portalDigits(internalPhone)
	if len(nid) != 10 || phone == "" {
		return nil, ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		if portalDigits(fmt.Sprint(u["nationalId"])) == nid && portalDigits(fmt.Sprint(u["internalPhone"])) == phone {
			id, _ := u["id"].(string)
			return u, id
		}
	}
	return nil, ""
}

// کاربر نشست پورتال از هدر/کوئری (شناسه یا خالی).
// Portal session user from header/query (id or empty).
func (s *server) portalSessionUser(r *http.Request) (string, bool) {
	tok := r.Header.Get("X-Portal-Token")
	if tok == "" {
		tok = r.URL.Query().Get("token")
	}
	if tok == "" || s.db == nil {
		return "", false
	}
	var userID string
	var exp int64
	var sessIP string
	err := s.db.QueryRow(`SELECT user_id, expires_at, ip FROM portal_sessions WHERE token=?`, tok).Scan(&userID, &exp, &sessIP)
	if err != nil {
		return "", false
	}
	// SEC-AUDIT-M1: portal tokens are IP-bound like admin tokens.
	if sessIP != "" && sessIP != s.clientIP(r) {
		return "", false
	}
	if time.Now().Unix() > exp {
		_, _ = s.db.Exec(`DELETE FROM portal_sessions WHERE token=?`, tok)
		return "", false
	}
	return userID, true
}

// هندلر ورود پورتال (کد ملی + تلفن داخلی، قفل M6).
// Handler: portal login (national ID + internal phone, M6 lockout).
func (s *server) handlePortalLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	// STABILITY-v2.4.2 (M6): portal login lockout — mirrors the admin
	// lockout (5 failed attempts -> 60s lockout per IP).
	if s.portalFailCheck(s.clientIP(r)) {
		s.audit("portal", "portal.login.locked", "ip="+s.clientIP(r))
		writeJSON(w, http.StatusTooManyRequests, map[string]any{"ok": false, "error": "locked_out", "messageFa": "به‌دلیل چند بار تلاش ناموفق، ورود برای یک دقیقه قفل شد."})
		return
	}
	var body struct {
		NationalID    string `json:"nationalId"`
		InternalPhone string `json:"internalPhone"`
		Username      string `json:"username"` // accepted alias: network username
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
		return
	}
	s.mu.RLock()
	user, userID := s.portalUserByCredentials(body.NationalID, body.InternalPhone)
	// Network-username login: the username is the roster username or the
	// user's AD-style login name; still requires the internal phone as the
	// second factor. (Kept minimal: nationalId+phone is the primary path.)
	if user == nil && body.Username != "" && body.InternalPhone != "" {
		phone := portalDigits(body.InternalPhone)
		for _, raw := range s.state.Users {
			var u map[string]any
			if err := json.Unmarshal(raw, &u); err != nil {
				continue
			}
			if portalDigits(fmt.Sprint(u["internalPhone"])) == phone {
				if uname, _ := u["username"].(string); uname != "" && strings.EqualFold(uname, strings.TrimSpace(body.Username)) {
					user, userID = u, fmt.Sprint(u["id"])
					break
				}
			}
		}
	}
	s.mu.RUnlock()
	if user == nil {
		s.audit("portal", "portal.login.failed", "ip="+s.clientIP(r))
		s.portalFailNote(s.clientIP(r))
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "not_found", "messageFa": "کاربری با این کد ملی و تلفن داخلی پیدا نشد."})
		return
	}
	tok := portalNewToken()
	if tok == "" || s.db == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
		return
	}
	exp := time.Now().Add(portalSessionHours * time.Hour).Unix()
	if _, err := s.db.Exec(`INSERT INTO portal_sessions(token,user_id,expires_at,ip,created_at) VALUES(?,?,?,?,?)`,
		tok, userID, exp, s.clientIP(r), time.Now().Unix()); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
		return
	}
	name := strings.TrimSpace(fmt.Sprint(user["firstName"]) + " " + fmt.Sprint(user["lastName"]))
	cats := []map[string]any{}
	for _, raw := range s.state.TicketCategories {
		var c map[string]any
		if err := json.Unmarshal(raw, &c); err == nil {
			title, _ := c["title"].(string)
			if title == "" {
				title, _ = c["name"].(string)
			}
			cats = append(cats, map[string]any{"id": c["id"], "title": title})
		}
	}
	s.portalFailReset(s.clientIP(r))
	s.audit("portal:"+userID, "portal.login", "ip="+s.clientIP(r))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "token": tok, "userId": userID, "name": name, "categories": cats})
}

// STABILITY-v2.4.2 (M6): portal login lockout, mirroring the admin lockout
// (adminFailCheck/adminFailNote/adminFailReset in main.go). 5 failed
// attempts from one IP lock portal login for 60 seconds. The map is
// lazily initialised: test servers built without the constructor must
// not panic on the first failed login.
func (s *server) portalFailCheck(ip string) bool {
	f := s.portalFails[ip]
	if f.until.IsZero() {
		return false
	}
	if time.Now().Before(f.until) {
		return true
	}
	delete(s.portalFails, ip)
	return false
}

// ثبت تلاش ناموفق ورود پورتال (قفل بعد از ۵ خطا).
// Records a failed portal login (lockout after 5 failures).
func (s *server) portalFailNote(ip string) {
	if s.portalFails == nil {
		s.portalFails = map[string]adminFail{}
	}
	f := s.portalFails[ip]
	f.count++
	if f.count >= adminMaxFails {
		f.until = time.Now().Add(adminLockoutSecs * time.Second)
		f.count = 0
	}
	s.portalFails[ip] = f
}

// پاک‌کردن شمارنده خطای پورتال بعد از ورود موفق.
// Clears the portal failure counter after a successful login.
func (s *server) portalFailReset(ip string) {
	delete(s.portalFails, ip)
}

var portalTicketCodeRe = regexp.MustCompile(`^T-(\d{4})-(\d+)$`)

// کد تیکت بعدی پورتال (T-سال-شماره).
// Next portal ticket code (T-year-number).
func (s *server) portalNextTicketCode() string {
	year, max := "", 0
	for _, raw := range s.state.Tickets {
		var t map[string]any
		if err := json.Unmarshal(raw, &t); err != nil {
			continue
		}
		m := portalTicketCodeRe.FindStringSubmatch(fmt.Sprint(t["code"]))
		if m == nil {
			continue
		}
		if m[1] > year {
			year, max = m[1], 0
		}
		if m[1] == year {
			if n, _ := strconv.Atoi(m[2]); n > max {
				max = n
			}
		}
	}
	if year == "" {
		// No T-YYYY-NNNN code yet: Jalali year ≈ Gregorian year - 621.
		year = fmt.Sprint(time.Now().Year() - 621)
	}
	return fmt.Sprintf("T-%s-%04d", year, max+1)
}

// portalRoundRobin mirrors the operator app's ticketRRPick: op-level roster
// members, scoped to the requester's unit (empty scopes = generalist),
// skipping operators whose user record is not "در حال کار".
func (s *server) portalRoundRobin(unit string) string {
	roleLevel := map[string]string{}
	for _, raw := range s.state.Roles {
		var r map[string]any
		if err := json.Unmarshal(raw, &r); err == nil {
			roleLevel[fmt.Sprint(r["id"])] = fmt.Sprint(r["level"])
		}
	}
	userStatus := map[string]string{}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		name := strings.TrimSpace(fmt.Sprint(u["firstName"]) + " " + fmt.Sprint(u["lastName"]))
		userStatus[name] = fmt.Sprint(u["status"])
	}
	type eligEntry struct {
		id     string
		scopes []string
	}
	var elig []eligEntry
	for _, e := range s.admin.Roster {
		if roleLevel[e.RoleID] != "op" {
			continue
		}
		if e.RoleID == "role-guest" {
			continue // v2.4: guest never receives tickets (B7) — mirrors ticketRRPick
		}
		if st, ok := userStatus[e.Name]; ok && st != "" && st != "در حال کار" {
			continue
		}
		if len(e.Scopes) > 0 && unit != "" {
			found := false
			for _, sc := range e.Scopes {
				if sc == unit {
					found = true
				}
			}
			if !found {
				continue
			}
		}
		elig = append(elig, eligEntry{id: e.ID, scopes: e.Scopes})
	}
	if len(elig) == 0 {
		return ""
	}
	sort.Slice(elig, func(i, j int) bool { return elig[i].id < elig[j].id })
	// Round-robin pointer lives in stats.rrPointer[unit||"—"] (same as the app).
	var stats map[string]any
	_ = json.Unmarshal(s.state.Stats, &stats)
	if stats == nil {
		stats = map[string]any{}
	}
	rr, _ := stats["rrPointer"].(map[string]any)
	if rr == nil {
		rr = map[string]any{}
	}
	key := unit
	if key == "" {
		key = "—"
	}
	last, _ := rr[key].(string)
	idx := -1
	for i, e := range elig {
		if e.id == last {
			idx = i
		}
	}
	next := elig[(idx+1)%len(elig)]
	rr[key] = next.id
	stats["rrPointer"] = rr
	if b, err := json.Marshal(stats); err == nil {
		s.state.Stats = b
	}
	return next.id
}

// هندلر تیکت‌های پورتال (خواندن/ثبت کارمند).
// Handler: portal tickets (employee read/submit).
func (s *server) handlePortalTickets(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.portalSessionUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "unauthorized", "messageFa": "نشست پورتال معتبر نیست؛ دوباره وارد شوید."})
		return
	}
	switch r.Method {
	case http.MethodGet:
		s.mu.RLock()
		defer s.mu.RUnlock()
		out := []map[string]any{}
		for _, raw := range s.state.Tickets {
			var t map[string]any
			if err := json.Unmarshal(raw, &t); err != nil {
				continue
			}
			if fmt.Sprint(t["requesterId"]) != userID {
				continue
			}
			msgs := []any{}
			if m, _ := t["messages"].([]any); m != nil {
				for _, mm := range m {
					if mo, _ := mm.(map[string]any); mo != nil {
						msgs = append(msgs, map[string]any{"text": mo["text"], "ts": mo["ts"], "from": mo["from"]})
					}
				}
			}
			assignee := ""
			if a, _ := t["assigneeId"].(string); a != "" {
				for _, e := range s.admin.Roster {
					if e.ID == a {
						assignee = e.Name
					}
				}
			}
			out = append(out, map[string]any{
				"id": t["id"], "code": t["code"], "title": t["title"],
				"categoryId": t["categoryId"], "status": t["status"],
				"priority": t["priority"], "createdAt": t["createdAt"],
				"updatedAt": t["updatedAt"], "assigneeName": assignee,
				"messages": msgs,
			})
		}
		sort.Slice(out, func(i, j int) bool { return fmt.Sprint(out[i]["createdAt"]) > fmt.Sprint(out[j]["createdAt"]) })
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "tickets": out})
	case http.MethodPost:
		var body struct {
			Title       string `json:"title"`
			Description string `json:"description"`
			CategoryID  string `json:"categoryId"`
			RequesterID string `json:"requesterId"` // ignored: forced from the session
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
			return
		}
		title := strings.TrimSpace(body.Title)
		desc := strings.TrimSpace(body.Description)
		if title == "" || desc == "" || len(title) > 120 || len(desc) > 2000 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_input", "messageFa": "عنوان و شرح تیکت را کامل بنویسید."})
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		var requester map[string]any
		for _, raw := range s.state.Users {
			var u map[string]any
			if err := json.Unmarshal(raw, &u); err == nil && fmt.Sprint(u["id"]) == userID {
				requester = u
			}
		}
		if requester == nil {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "user_gone"})
			return
		}
		unit, _ := requester["unit"].(string)
		assigneeID := s.portalRoundRobin(unit)
		status := "new"
		if assigneeID != "" {
			status = "open"
		}
		now := time.Now().UnixMilli()
		ticket := map[string]any{
			"id": "T-P" + hex.EncodeToString(mustRand(4)), "code": s.portalNextTicketCode(),
			"title": title, "desc": desc, "type": "portal",
			"categoryId": body.CategoryID, "priority": "normal",
			"requesterId": userID, "assigneeId": assigneeID, "status": status,
			"createdAt": now, "updatedAt": now,
			"messages": []map[string]any{{"from": "requester", "text": desc, "ts": now}},
			"history": []map[string]any{{"ts": now, "action": "تیکت از پورتال کارمندان ثبت شد" + func() string {
				if assigneeID != "" {
					for _, e := range s.admin.Roster {
						if e.ID == assigneeID {
							return " • تخصیص چرخشی به «" + e.Name + "»"
						}
					}
				}
				return " • بدون مسئول"
			}(), "kind": "create"}},
		}
		raw, _ := json.Marshal(ticket)
		s.state.Tickets = append(s.state.Tickets, raw)
		s.state.Version++
		if err := s.persistStateLocked(); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
			return
		}
		s.audit("portal:"+userID, "portal.ticket.create", "code="+fmt.Sprint(ticket["code"]))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ticket": map[string]any{
			"id": ticket["id"], "code": ticket["code"], "title": title,
			"status": status, "createdAt": now, "assigneeId": assigneeID,
		}})
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
	}
}

// handlePortalTasks (v2.3: Mizito) — GET /api/portal/tasks: the employee's
// own assigned tasks, read-only. Project names are resolved server-side;
// no other user's tasks and no other project data are exposed.
func (s *server) handlePortalTasks(w http.ResponseWriter, r *http.Request) {
	userID, ok := s.portalSessionUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "unauthorized", "messageFa": "نشست پورتال معتبر نیست؛ دوباره وارد شوید."})
		return
	}
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	projName := map[string]string{}
	for _, raw := range s.state.Projects {
		var p map[string]any
		if err := json.Unmarshal(raw, &p); err == nil {
			projName[fmt.Sprint(p["id"])] = fmt.Sprint(p["name"])
		}
	}
	out := []map[string]any{}
	for _, raw := range s.state.Tasks {
		var t map[string]any
		if err := json.Unmarshal(raw, &t); err != nil {
			continue
		}
		if fmt.Sprint(t["assigneeId"]) != userID {
			continue
		}
		out = append(out, map[string]any{
			"id": t["id"], "code": t["code"], "title": t["title"],
			"projectId": t["projectId"], "projectName": projName[fmt.Sprint(t["projectId"])],
			"status": t["status"], "priority": t["priority"],
			"due": t["due"], "labels": t["labels"], "updatedAt": t["updatedAt"],
		})
	}
	sort.Slice(out, func(i, j int) bool { return fmt.Sprint(out[i]["updatedAt"]) > fmt.Sprint(out[j]["updatedAt"]) })
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "tasks": out})
}

// بایت‌های تصادفی (هرگز خطا نمی‌دهد).
// Random bytes (never fails).
func mustRand(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return b
}

// هندلر صفحه HTML پورتال کارمندها.
// Handler: the employee portal HTML page.
func (s *server) handlePortalPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(portalHTML)
}

// ---- desktop download (v2: the desktop package must be downloadable from the web) ----
//
// Resolution order for the "دانلود نسخه دسکتاپ" button (portal + web app):
//   1. desktop.zip next to the exe -> served locally at /download/desktop.
//   2. URL set by the supervisor (settings panel, /api/admin/desktop-link),
//      or desktop-link.txt next to the exe (one line) -> external link.
//   3. Nothing configured -> the button is hidden (GET /api/desktop-link
//      returns local:false, url:"").
// The default external link is the Drive link of the delivered v2 zip; the
// packager writes it into desktop-link.txt at packaging time.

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

// handlePortalPage serves the employee portal (embedded).
