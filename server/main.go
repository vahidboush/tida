// kb-server: tiny LAN server for the Persian help-desk knowledge-base app.
//
// One shared dataset (kb-data.json) for ~10 operators on the same office LAN.
// Standard library only. Two roles (ADMIN-LOCK-v1): the supervisor password
// for sensitive actions and roster management, and one password per admin
// (راهبر) for add/edit, with a forced change on first use. Passwords are
// stored only as salted SHA-256 hashes in admin.json next to the state —
// never in the synced state and never logged. Trusted LAN only, do NOT
// expose this to the internet.
//
//	GET  /api/admin/status          -> {hasSup, hasRecovery, roster:[{id,name,mustChange}], rosterVersion}
//	POST /api/admin/salt            -> {which:'sup'} or {adminId} -> {salt} (salt is public, no auth)
//	POST /api/admin/setup           -> register the supervisor password (only when unset)
//	POST /api/admin/verify          -> {which:'sup', hash} -> {ok, token, level}
//	POST /api/admin/verify-operator -> {adminId, hash} -> {ok, level:'op', name, mustChange, token}
//	POST /api/admin/change          -> change the supervisor password / re-issue its recovery code
//	POST /api/admin/change-operator -> {adminId, currentHash, salt, hash} (forced / own change)
//	POST /api/admin/recover         -> {which:'sup', codeHash} -> reset token (10 min, one use)
//	POST /api/admin/roster/add      -> supervisor: add an admin (entry with hashed password)
//	POST /api/admin/roster/remove   -> supervisor: remove an admin
//	POST /api/admin/roster/reset    -> supervisor: reset an admin's password to the default (hashed by the client)
//	POST /api/admin/roster/sync     -> supervisor: push a newer local roster (offline changes)
//
//	GET  /api/health  -> {"ok":true,"version":N}
//	GET  /api/state   -> full state {version, entries, lessons, deliveries, stats, history, quizResults, bookOverrides}
//	POST /api/state   -> body {baseVersion, token, entries, lessons, deliveries, stats, history, quizResults, bookOverrides, cleared}
//	                     requires a valid sup/op session token (401 otherwise),
//	                     except the first-run bootstrap (empty server, no supervisor yet);
//	                     409 + current state when baseVersion is stale,
//	                     otherwise saves atomically and bumps the version.
//	GET  /            -> serves index.html from the exe folder (if present).
//	GET  /api/export/deliveries.xlsx -> Excel list of delivered items (supervisor token via ?token= or X-KB-Token).
//	GET  /api/export/deliveries.csv  -> CSV list of delivered items (supervisor token via ?token= or X-KB-Token).
package main

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// State is the whole shared dataset. Entries/lessons/deliveries are kept as
// raw JSON so the server never rewrites client data.
type State struct {
	Version       int               `json:"version"`
	Entries       []json.RawMessage `json:"entries"`
	Lessons       []json.RawMessage `json:"lessons"`
	Deliveries    []json.RawMessage `json:"deliveries"`
	Users         []json.RawMessage `json:"users"` /*USER-ACCESS-v1*/
	Stats         json.RawMessage   `json:"stats"`
	History       []json.RawMessage `json:"history"`
	QuizResults   json.RawMessage   `json:"quizResults"`
	BookOverrides json.RawMessage   `json:"bookOverrides"`
	Cleared       map[string]string `json:"cleared"`
}

// stateRequest is the body a client posts to /api/state.
type stateRequest struct {
	BaseVersion   int               `json:"baseVersion"`
	Entries       []json.RawMessage `json:"entries"`
	Lessons       []json.RawMessage `json:"lessons"`
	Deliveries    []json.RawMessage `json:"deliveries"`
	Users         []json.RawMessage `json:"users"` /*USER-ACCESS-v1*/
	Stats         json.RawMessage   `json:"stats"`
	History       []json.RawMessage `json:"history"`
	QuizResults   json.RawMessage   `json:"quizResults"`
	BookOverrides json.RawMessage   `json:"bookOverrides"`
	Cleared       map[string]string `json:"cleared"`
	Token         string            `json:"token"`
}

type server struct {
	mu          sync.RWMutex
	state       State
	dir         string
	dataPath    string
	backupDir   string
	admin       adminCreds
	adminPath   string
	adminTokens map[string]adminToken
	adminFails  map[string]adminFail
}

func emptyState() State {
	return State{
		Version:       0,
		Entries:       []json.RawMessage{},
		Lessons:       []json.RawMessage{},
		Deliveries:    []json.RawMessage{},
		Users:         []json.RawMessage{}, /*USER-ACCESS-v1*/
		Stats:         json.RawMessage("{}"),
		History:       []json.RawMessage{},
		QuizResults:   json.RawMessage("{}"),
		BookOverrides: json.RawMessage("{}"),
		Cleared:       map[string]string{},
	}
}

func (s *server) load() {
	data, err := os.ReadFile(s.dataPath)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("warning: cannot read %s: %v (starting empty)", s.dataPath, err)
		}
		s.state = emptyState()
		return
	}
	var st State
	if err := json.Unmarshal(data, &st); err != nil {
		log.Printf("warning: %s is corrupt (%v); starting empty, old file kept as-is", s.dataPath, err)
		s.state = emptyState()
		return
	}
	s.state = st
	s.state.normalize()
	log.Printf("loaded %s (version %d, %d entries, %d lessons, %d deliveries, %d history)",
		s.dataPath, s.state.Version, len(s.state.Entries), len(s.state.Lessons), len(s.state.Deliveries), len(s.state.History))
}

func (st *State) normalize() {
	if st.Entries == nil {
		st.Entries = []json.RawMessage{}
	}
	if st.Lessons == nil {
		st.Lessons = []json.RawMessage{}
	}
	if st.Deliveries == nil {
		st.Deliveries = []json.RawMessage{}
	}
	if st.Users == nil { /*USER-ACCESS-v1*/
		st.Users = []json.RawMessage{}
	}
	if len(st.Stats) == 0 {
		st.Stats = json.RawMessage("{}")
	}
	if st.History == nil {
		st.History = []json.RawMessage{}
	}
	if len(st.QuizResults) == 0 {
		st.QuizResults = json.RawMessage("{}")
	}
	if len(st.BookOverrides) == 0 {
		st.BookOverrides = json.RawMessage("{}")
	}
	if st.Cleared == nil {
		st.Cleared = map[string]string{}
	}
}

// saveLocked writes the state atomically (temp file + rename). Caller holds the lock.
func (s *server) saveLocked() error {
	data, err := json.MarshalIndent(s.state, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.dataPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0644); err != nil {
		return err
	}
	return os.Rename(tmp, s.dataPath)
}

// backup copies the data file into backups/ with a timestamped name.
func (s *server) backup() {
	if _, err := os.Stat(s.dataPath); err != nil {
		return // nothing to back up yet
	}
	if err := os.MkdirAll(s.backupDir, 0755); err != nil {
		log.Printf("warning: cannot create backup dir: %v", err)
		return
	}
	dst := filepath.Join(s.backupDir, "kb-data-"+time.Now().Format("2006-01-02-1504")+".json")
	src, err := os.Open(s.dataPath)
	if err != nil {
		log.Printf("warning: backup open failed: %v", err)
		return
	}
	defer src.Close()
	out, err := os.Create(dst)
	if err != nil {
		log.Printf("warning: backup create failed: %v", err)
		return
	}
	defer out.Close()
	if _, err := io.Copy(out, src); err != nil {
		log.Printf("warning: backup copy failed: %v", err)
		return
	}
	log.Printf("backup written: %s", dst)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// withCORS echoes an allowlisted Origin and answers preflight OPTIONS
// requests. Allowed: empty Origin (non-browser / same-origin call),
// "null" (Electron file://), http://localhost:* and http://127.0.0.1:*.
// Any other Origin gets no Access-Control-Allow-Origin header.
func withCORS(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if corsAllowedOrigin(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-KB-Token")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next(w, r)
	}
}

// corsAllowedOrigin reports whether an Origin may be echoed back.
// Empty origin returns false here: a non-browser call needs no ACAO.
func corsAllowedOrigin(origin string) bool {
	if origin == "" {
		return false
	}
	if origin == "null" {
		return true
	}
	if strings.HasPrefix(origin, "http://localhost:") || strings.HasPrefix(origin, "http://127.0.0.1:") {
		return true
	}
	return false
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.mu.RLock()
	v := s.state.Version
	s.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v})
}

func (s *server) handleState(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.RLock()
		st := s.state
		s.mu.RUnlock()
		writeJSON(w, http.StatusOK, st)
	case http.MethodPost:
		s.handleStatePost(w, r)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func (s *server) handleStatePost(w http.ResponseWriter, r *http.Request) {
	var req stateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.stateWriteAllowed(req.Token) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	if req.BaseVersion != s.state.Version {
		// Stale writer: refuse, hand back the current state so the client
		// can merge/retry. Nothing is saved.
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":   "conflict",
			"version": s.state.Version,
			"state":   s.state,
		})
		return
	}
	req.Entries = orEmpty(req.Entries)
	req.Lessons = orEmpty(req.Lessons)
	req.Deliveries = orEmpty(req.Deliveries)
	req.Users = orEmpty(req.Users) /*USER-ACCESS-v1*/
	if len(req.Stats) == 0 {
		req.Stats = json.RawMessage("{}")
	}
	req.History = orEmpty(req.History)
	if len(req.QuizResults) == 0 {
		req.QuizResults = json.RawMessage("{}")
	}
	if len(req.BookOverrides) == 0 {
		req.BookOverrides = json.RawMessage("{}")
	}
	s.state.Entries = req.Entries
	s.state.Lessons = req.Lessons
	s.state.Deliveries = req.Deliveries
	s.state.Users = req.Users /*USER-ACCESS-v1*/
	s.state.Stats = req.Stats
	s.state.History = req.History
	s.state.QuizResults = req.QuizResults
	s.state.BookOverrides = req.BookOverrides
	cleared := map[string]string{}
	for k, v := range req.Cleared {
		cleared[k] = v
	}
	s.state.Cleared = cleared
	s.state.Version++
	if err := s.saveLocked(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	log.Printf("state saved, version %d", s.state.Version)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version})
}

func orEmpty(in []json.RawMessage) []json.RawMessage {
	if in == nil {
		return []json.RawMessage{}
	}
	return in
}

/* ---- delivery export (Excel + CSV) ---- */

// delivery is one handover record. assetNo is accepted as an alias of asset.
type delivery struct {
	ID           string `json:"id"`
	NationalID   string `json:"nationalId"`
	Name         string `json:"name"` // legacy single field; fallback for old records
	FirstName    string `json:"firstName"`
	LastName     string `json:"lastName"`
	Beneficiary  string `json:"beneficiary"`
	Region       string `json:"region"`
	Organization string `json:"organization"`
	Unit         string `json:"unit"`
	Location     string `json:"location"` /*STAGE2-P1 (P1-8)*/
	Date         string `json:"date"`
	Note         string `json:"note"`
	Items        []struct {
		Item       string            `json:"item"`
		Checked    bool              `json:"checked"`
		Serial     string            `json:"serial"`
		Asset      string            `json:"asset"`
		AssetNo    string            `json:"assetNo"`
		BenFirst   string            `json:"benFirst"`
		BenLast    string            `json:"benLast"`
		BenNid     string            `json:"benNid"`
		ItemID     string            `json:"itemId"`     /*STAGE2-P1 (P1-4)*/
		Status     string            `json:"status"`     /*STAGE2-P1 (P1-1)*/
		StatusDate string            `json:"statusDate"` /*STAGE2-P1 (P1-1)*/
		History    []json.RawMessage `json:"history"`    /*STAGE2-P1 (P1-7)*/
	} `json:"items"`
}

// delivItemGroup maps each of the 21 fixed items to its group.
var delivItemGroup = map[string]string{
	"کیس": "سیستم و متعلقات", "مانیتور": "سیستم و متعلقات", "موس": "سیستم و متعلقات", "کیبورد": "سیستم و متعلقات", "وبکم": "سیستم و متعلقات", "اسپیکر": "سیستم و متعلقات",
	"لپ‌تاپ و شارژر": "همراه", "تبلت": "همراه", "گوشی": "همراه", "سیم‌کارت": "همراه", "پاوربانک": "همراه",
	"تلفن تحت شبکه": "تلفن و صدا", "هدست": "تلفن و صدا",
	"پرینتر": "چاپ و اسکن", "اسکنر": "چاپ و اسکن",
	"مودم اینترنت": "شبکه", "روتر/سوئیچ": "شبکه", "رادیو وایرلس": "شبکه",
	"هارد اکسترنال": "ذخیره‌سازی", "فلش": "ذخیره‌سازی",
	"توکن سامانه مزایدات": "دسترسی",
}

var delivExportHeaders = []string{"ردیف", "نام", "نام خانوادگی", "بهره‌بردار", "کد ملی", "منطقه", "سازمان", "واحد", "محل استقرار", "تاریخ تحویل", "گروه", "قلم", "نام بهره‌بردار قلم", "نام خانوادگی بهره‌بردار قلم", "کد ملی بهره‌بردار قلم", "شماره سریال", "شماره اموال", "توضیحات"} /*STAGE2-P1: 17 -> 18 columns (P1-8, P1-9) */

// ---- STAGE2-P1 (P1-9): client-parity helpers for the delivery export ----

// normGo mirrors the client's norm(): Arabic Yeh/Kaf -> Persian, Persian and
// Arabic digits -> Latin, ZWNJ/ZWJ removed, lowercased, spaces collapsed.
func normGo(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == 'ي':
			b.WriteRune('ی')
		case r == 'ك':
			b.WriteRune('ک')
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + r - '۰')
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + r - '٠')
		case r == '\u200c' || r == '\u200d':
		default:
			b.WriteRune(r)
		}
	}
	return strings.Join(strings.Fields(strings.ToLower(b.String())), " ")
}

var delivItems21 = []string{"کیس", "مانیتور", "موس", "کیبورد", "وبکم", "اسپیکر",
	"لپ‌تاپ و شارژر", "تبلت", "گوشی", "سیم‌کارت", "پاوربانک", "تلفن تحت شبکه",
	"هدست", "پرینتر", "اسکنر", "مودم اینترنت", "روتر/سوئیچ", "رادیو وایرلس",
	"هارد اکسترنال", "فلش", "توکن سامانه مزایدات"}

// delivItemType is a line-for-line port of the client's delivItemType
// (DELIV-FILTER-v2): free-text titles map to one of the 21 fixed items;
// unmatched titles fall back to the raw title. The check order matters.
func delivItemType(raw string) string {
	t := normGo(raw)
	if t == "" {
		return raw
	}
	for _, it := range delivItems21 {
		if normGo(it) == t {
			return it
		}
	}
	has := func(subs ...string) bool {
		for _, s := range subs {
			if strings.Contains(t, s) {
				return true
			}
		}
		return false
	}
	switch {
	case strings.Contains(t, "تبلت"):
		return "تبلت"
	case has("لپ", "laptop", "notebook", "نوت بوک", "نوتبوک"):
		return "لپ‌تاپ و شارژر"
	case has("مانیتور", "monitor"):
		return "مانیتور"
	case has("موس", "ماوس", "mouse"):
		return "موس"
	case has("کیبورد", "keyboard", "صفحه کلید"):
		return "کیبورد"
	case strings.Contains(t, "کیس"):
		return "کیس"
	case has("وبکم", "webcam"):
		return "وبکم"
	case has("اسپیکر", "بلندگو", "speaker"):
		return "اسپیکر"
	case has("گوشی", "موبایل", "phone"):
		return "گوشی"
	case has("سیمکارت", "سیم کارت", "sim"):
		return "سیم‌کارت"
	case has("پاوربانک", "پاور بانک", "powerbank", "power bank"):
		return "پاوربانک"
	case strings.Contains(t, "تلفن"):
		return "تلفن تحت شبکه"
	case has("هدست", "headset", "هدفون"):
		return "هدست"
	case has("پرینتر", "چاپگر", "printer"):
		return "پرینتر"
	case has("اسکنر", "scanner"):
		return "اسکنر"
	case has("مودم", "modem"):
		return "مودم اینترنت"
	case has("روتر", "سوئیچ", "سوییچ", "router", "switch"):
		return "روتر/سوئیچ"
	case has("رادیو", "وایرلس", "آنتن"):
		return "رادیو وایرلس"
	case has("هارد", "hard"):
		return "هارد اکسترنال"
	case has("فلش", "flash"):
		return "فلش"
	case has("توکن", "token"):
		return "توکن سامانه مزایدات"
	}
	return raw
}

// delivItemGroupGo mirrors the client's delivItemGroup(): exact match in the
// 21 items, else the 'همراه' fallback for tablet/laptop-like titles, else ”.
func delivItemGroupGo(item string) string {
	if g, ok := delivItemGroup[item]; ok {
		return g
	}
	t := normGo(item)
	if strings.Contains(t, "تبلت") || strings.Contains(t, "لپ") ||
		strings.Contains(t, "لب") || strings.Contains(t, "laptop") ||
		strings.Contains(t, "notebook") {
		return "همراه"
	}
	return ""
}

// faNumGo mirrors the client's faNum(): Latin digits -> Persian digits.
func faNumGo(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune('۰' + r - '0')
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// --- Jalali conversion, ported from the client's jalaali-js code
// (_jalCal/_jalG2d/_jalD2g/_jalJ2d/_jalD2j). Go integer division truncates
// toward zero, matching JS Math.trunc used by _jalDiv/_jalMod.
var jalBreaks = []int{-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
	1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178}

func jalDiv(a, b int) int { return a / b }
func jalMod(a, b int) int { return a - (a/b)*b }

type jalCalRes struct{ leap, gy, march int }

func jalCal(jy int) jalCalRes {
	bl := len(jalBreaks)
	gy := jy + 621
	leapJ := -14
	jp := jalBreaks[0]
	jm, jump, leap, leapG, march, n := 0, 0, 0, 0, 0, 0
	if jy < jp || jy >= jalBreaks[bl-1] {
		return jalCalRes{}
	}
	for i := 1; i < bl; i++ {
		jm = jalBreaks[i]
		jump = jm - jp
		if jy < jm {
			break
		}
		leapJ += jalDiv(jump, 33)*8 + jalDiv(jalMod(jump, 33), 4)
		jp = jm
	}
	n = jy - jp
	leapJ += jalDiv(n, 33)*8 + jalDiv(jalMod(n, 33)+3, 4)
	if jalMod(jump, 33) == 4 && jump-n == 4 {
		leapJ++
	}
	leapG = jalDiv(gy, 4) - jalDiv((jalDiv(gy, 100)+1)*3, 4) - 150
	march = 20 + leapJ - leapG
	if jump-n < 6 {
		n = n - jump + jalDiv(jump+4, 33)*33
	}
	leap = jalMod(jalMod(n+1, 33)-1, 4)
	if leap == -1 {
		leap = 4
	}
	return jalCalRes{leap, gy, march}
}

func jalG2d(gy, gm, gd int) int {
	d := jalDiv((gy+jalDiv(gm-8, 6)+100100)*1461, 4) +
		jalDiv(153*jalMod(gm+9, 12)+2, 5) + gd - 34840408
	d = d - jalDiv(jalDiv(gy+100100+jalDiv(gm-8, 6), 100)*3, 4) + 752
	return d
}

func jalD2g(jdn int) (gy, gm, gd int) {
	j := 4*jdn + 139361631
	j = j + jalDiv(jalDiv(4*jdn+183187720, 146097)*3, 4)*4 - 3908
	i := jalDiv(jalMod(j, 1461), 4)*5 + 308
	gd = jalDiv(jalMod(i, 153), 5) + 1
	gm = jalMod(jalDiv(i, 153), 12) + 1
	gy = jalDiv(j, 1461) - 100100 + jalDiv(8-gm, 6)
	return gy, gm, gd
}

func jalJ2d(jy, jm, jd int) int {
	r := jalCal(jy)
	return jalG2d(r.gy, 3, r.march) + (jm-1)*31 - jalDiv(jm, 7)*(jm-7) + jd - 1
}

func jalD2j(jdn int) (jy, jm, jd int) {
	gy, _, _ := jalD2g(jdn)
	jy = gy - 621
	r := jalCal(jy)
	jdn1f := jalG2d(gy, 3, r.march)
	k := jdn - jdn1f
	if k >= 0 {
		if k <= 185 {
			jm = 1 + jalDiv(k, 31)
			jd = jalMod(k, 31) + 1
			return jy, jm, jd
		}
		k -= 186
	} else {
		jy--
		k += 179
		if r.leap == 1 {
			k++
		}
	}
	jm = 7 + jalDiv(k, 30)
	jd = jalMod(k, 30) + 1
	return jy, jm, jd
}

func gregorianToJalali(gy, gm, gd int) (int, int, int) {
	return jalD2j(jalG2d(gy, gm, gd))
}

// fmtJalaliGo mirrors the client's fmtJalali(): ISO date -> "۱۴۰۵/۰۸/۱۸".
// Unparseable input is returned unchanged, like the client.
func fmtJalaliGo(iso string) string {
	var gy, gm, gd int
	if _, err := fmt.Sscanf(iso, "%d-%d-%d", &gy, &gm, &gd); err != nil {
		return iso
	}
	jy, jm, jd := gregorianToJalali(gy, gm, gd)
	return faNumGo(fmt.Sprintf("%d/%02d/%02d", jy, jm, jd))
}

// deliveryExportRows flattens deliveries into one row per CHECKED item.
// STAGE2-P1 (P1-9): same 18 columns in the same order as the client export,
// Jalali dates like the client, and the same type filter (?type= / itemFilter).
func deliveryExportRows(raw []json.RawMessage, itemFilter string) [][]string {
	rows := [][]string{delivExportHeaders}
	n := 0
	for _, m := range raw {
		var d delivery
		if err := json.Unmarshal(m, &d); err != nil {
			continue
		}
		for _, it := range d.Items {
			if !it.Checked {
				continue
			}
			if itemFilter != "" && delivItemType(it.Item) != itemFilter {
				continue
			}
			asset := it.Asset
			if asset == "" {
				asset = it.AssetNo
			}
			firstName := d.FirstName
			if firstName == "" {
				firstName = d.Name // legacy record: full name goes in «نام»
			}
			n++
			rows = append(rows, []string{
				fmt.Sprint(n), firstName, d.LastName, d.Beneficiary, d.NationalID,
				d.Region, d.Organization, d.Unit, d.Location, fmtJalaliGo(d.Date),
				delivItemGroupGo(it.Item), it.Item, it.BenFirst, it.BenLast, it.BenNid, it.Serial, asset, d.Note,
			})
		}
	}
	return rows
}

func csvCell(v string) string {
	if strings.ContainsAny(v, ",\"\r\n") {
		return "\"" + strings.ReplaceAll(v, "\"", "\"\"") + "\""
	}
	return v
}

func buildCSV(rows [][]string) []byte {
	var b bytes.Buffer
	b.WriteString("\xEF\xBB\xBF") // UTF-8 BOM so Excel shows Persian correctly
	for _, r := range rows {
		cells := make([]string, len(r))
		for i, c := range r {
			cells[i] = csvCell(c)
		}
		b.WriteString(strings.Join(cells, ","))
		b.WriteString("\r\n")
	}
	return b.Bytes()
}

func xmlEsc(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch r {
		case '&':
			b.WriteString("&amp;")
		case '<':
			b.WriteString("&lt;")
		case '>':
			b.WriteString("&gt;")
		case '"':
			b.WriteString("&quot;")
		case '\'':
			b.WriteString("&apos;")
		default:
			// Strip control chars that are illegal in XML.
			if r < 0x20 && r != '\t' && r != '\n' && r != '\r' {
				continue
			}
			b.WriteRune(r)
		}
	}
	return b.String()
}

func colLetter(i int) string {
	// 0 -> A, 25 -> Z, 26 -> AA (we only have 9 columns, so single letters suffice).
	return string(rune('A' + i))
}

// buildXLSX writes a minimal but real .xlsx (OOXML) with inline strings.
func buildXLSX(rows [][]string) ([]byte, error) {
	const sheetName = "تحویل‌ها"
	widths := []int{6, 16, 18, 14, 14, 16, 12, 12, 14, 16, 20, 16, 14, 16, 14, 16, 14, 30} /*STAGE2-P1: 18 columns, same as the client export */

	var sheet bytes.Buffer
	sheet.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`)
	sheet.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`)
	fmt.Fprintf(&sheet, `<dimension ref="A1:%s%d"/>`, colLetter(len(delivExportHeaders)-1), len(rows))
	sheet.WriteString(`<sheetViews><sheetView workbookViewId="0"/></sheetViews><cols>`)
	for i, w := range widths {
		fmt.Fprintf(&sheet, `<col min="%d" max="%d" width="%d"/>`, i+1, i+1, w)
	}
	sheet.WriteString(`</cols><sheetData>`)
	for ri, row := range rows {
		fmt.Fprintf(&sheet, `<row r="%d">`, ri+1)
		for ci, cell := range row {
			style := ""
			if ri == 0 {
				style = ` s="1"`
			}
			fmt.Fprintf(&sheet, `<c r="%s%d" t="inlineStr"%s><is><t>%s</t></is></c>`,
				colLetter(ci), ri+1, style, xmlEsc(cell))
		}
		sheet.WriteString(`</row>`)
	}
	sheet.WriteString(`</sheetData></worksheet>`)

	parts := map[string]string{
		"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
			`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
			`<Default Extension="xml" ContentType="application/xml"/>` +
			`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
			`<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
			`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
			`</Types>`,
		"_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
			`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
			`</Relationships>`,
		"xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
			`<sheets><sheet name="` + xmlEsc(sheetName) + `" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
			`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
			`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
			`</Relationships>`,
		"xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
			`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
			`<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
			`<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor rgb="FFD9D9D9"/></patternFill></fill></fills>` +
			`<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
			`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
			`<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>` +
			`<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
			`</styleSheet>`,
		"xl/worksheets/sheet1.xml": sheet.String(),
	}
	order := []string{"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, name := range order {
		hdr := &zip.FileHeader{Name: name, Method: zip.Deflate}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(parts[name])); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (s *server) handleExport(w http.ResponseWriter, r *http.Request, xlsx bool) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.mu.RLock()
	tok := r.URL.Query().Get("token")
	if tok == "" {
		tok = r.Header.Get("X-KB-Token")
	}
	if t, ok := s.adminTokenValid(tok, "session"); !ok || t.Level != "sup" {
		s.mu.RUnlock()
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	rows := deliveryExportRows(s.state.Deliveries, r.URL.Query().Get("type")) /*STAGE2-P1 (P1-9): same type filter as the client export */
	s.mu.RUnlock()
	if xlsx {
		data, err := buildXLSX(rows)
		if err != nil {
			http.Error(w, "xlsx build failed", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.Header().Set("Content-Disposition", `attachment; filename="deliveries.xlsx"`)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="deliveries.csv"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buildCSV(rows))
}

func (s *server) handleRoot(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	p := filepath.Join(s.dir, "index.html")
	data, err := os.ReadFile(p)
	if err != nil {
		http.Error(w, "index.html not found next to kb-server.exe — put the app file here", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(data)
}

// ---- supervisor password + admin roster (ADMIN-LOCK-v1) ----
//
// Two roles:
//   - supervisor (سرپرست): delete, reports, settings, import/export, and
//     managing the admin roster. Unlocks everything, including add/edit.
//   - admin (راهبر): add and edit entries, lessons, deliveries. Every admin
//     has their OWN password (own random salt, SHA-256). A newly added
//     admin's password is the default, hashed by the CLIENT the moment the
//     admin is created — the server never sees the literal default.
//     On first use the admin MUST change it (mustChange flag).
// Passwords are stored ONLY as salted SHA-256 hashes (SHA-256(salt + "\n"
// + password)) in admin.json, a separate file next to the state — never
// inside the synced state and never logged. The supervisor recovery code
// is also stored only as a hash. The server is the single source of truth
// in network mode; offline clients use their last synced hashes. The
// roster is versioned (rosterVersion, last-writer-wins) so offline roster
// changes can be pushed back on reconnect. Deleting/renaming admin.json
// (physical access to the server computer) resets the supervisor password
// and the roster and forces a new first-run setup.

type adminPwCreds struct {
	Salt         string `json:"salt"`
	Hash         string `json:"hash"`
	RecoveryHash string `json:"recoveryHash"`
}

type adminRosterEntry struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Salt       string `json:"salt"`
	Hash       string `json:"hash"`
	MustChange bool   `json:"mustChange"`
}

type adminCreds struct {
	Sup           adminPwCreds       `json:"sup"`
	Roster        []adminRosterEntry `json:"roster"`
	RosterVersion int                `json:"rosterVersion"`
	CreatedAt     string             `json:"createdAt"`
}

type adminToken struct {
	Expires time.Time
	Kind    string // "session" | "reset"
	Level   string // "sup" (session tokens)
	Which   string // "sup" (reset tokens)
}

type adminFail struct {
	count int
	until time.Time
}

const (
	adminSessionMin  = 30
	adminResetMin    = 10
	adminMaxFails    = 5
	adminLockoutSecs = 60
)

func isHex(s string) bool {
	if len(s) == 0 || len(s)%2 != 0 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

func validPwCreds(c adminPwCreds) bool {
	// SHA-256 hex is 64 chars; salt is hex from the client (16 bytes = 32 chars).
	return isHex(c.Salt) && len(c.Salt) >= 16 && len(c.Hash) == 64 && isHex(c.Hash) &&
		(c.RecoveryHash == "" || (len(c.RecoveryHash) == 64 && isHex(c.RecoveryHash)))
}

func validRosterEntry(e adminRosterEntry) bool {
	return isHex(e.ID) && len(e.ID) >= 8 && strings.TrimSpace(e.Name) != "" && len(e.Name) <= 100 &&
		isHex(e.Salt) && len(e.Salt) >= 16 && len(e.Hash) == 64 && isHex(e.Hash)
}

func (s *server) loadAdmin() {
	data, err := os.ReadFile(s.adminPath)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("warning: cannot read %s: %v (no admin passwords)", s.adminPath, err)
		}
		return
	}
	var a adminCreds
	if err := json.Unmarshal(data, &a); err != nil {
		log.Printf("warning: %s is corrupt (%v); admin passwords ignored", s.adminPath, err)
		return
	}
	if a.Roster == nil {
		a.Roster = []adminRosterEntry{}
	}
	s.admin = a
	log.Printf("admin passwords loaded (supervisor: %v, roster: %d admins)", a.Sup.Hash != "", len(a.Roster))
}

func (s *server) saveAdminLocked() error {
	data, err := json.MarshalIndent(s.admin, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.adminPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, s.adminPath)
}

func newToken() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func (s *server) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// adminFailCheck returns true when the IP is currently locked out.
func (s *server) adminFailCheck(ip string) bool {
	f := s.adminFails[ip]
	if f.until.IsZero() {
		return false
	}
	if time.Now().Before(f.until) {
		return true
	}
	delete(s.adminFails, ip)
	return false
}

func (s *server) adminFailNote(ip string) {
	f := s.adminFails[ip]
	f.count++
	if f.count >= adminMaxFails {
		f.until = time.Now().Add(adminLockoutSecs * time.Second)
		f.count = 0
	}
	s.adminFails[ip] = f
}

func (s *server) adminFailReset(ip string) {
	delete(s.adminFails, ip)
}

func (s *server) adminTokenValid(tok, kind string) (adminToken, bool) {
	t, ok := s.adminTokens[tok]
	if !ok || t.Kind != kind || time.Now().After(t.Expires) {
		return adminToken{}, false
	}
	return t, true
}

// stateWriteAllowed: a valid sup/op session token, or the first-run
// bootstrap (empty server, no supervisor password yet).
func (s *server) stateWriteAllowed(tok string) bool {
	if tok != "" {
		if t, ok := s.adminTokenValid(tok, "session"); ok && (t.Level == "sup" || t.Level == "op") {
			return true
		}
	}
	return s.state.Version == 0 && s.admin.Sup.Hash == ""
}

// supervisorAuthed: a supervisor session token or the current supervisor
// password hash. Used by every roster-management endpoint and by the
// supervisor password change.
func (s *server) supervisorAuthed(token, currentHash string) bool {
	if token != "" {
		if t, ok := s.adminTokenValid(token, "session"); ok && t.Level == "sup" {
			return true
		}
	}
	if currentHash != "" && s.admin.Sup.Hash != "" && len(currentHash) == len(s.admin.Sup.Hash) &&
		subtle.ConstantTimeCompare([]byte(currentHash), []byte(s.admin.Sup.Hash)) == 1 {
		return true
	}
	return false
}

func hashMatch(stored, given string) bool {
	if stored == "" || given == "" || len(stored) != len(given) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(stored), []byte(given)) == 1
}

func writeAdminErr(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

// rosterPublic is the safe, public view of a roster entry: no salt/hash.
type rosterPublic struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	MustChange bool   `json:"mustChange"`
}

func (s *server) handleAdminStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	roster := make([]rosterPublic, 0, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"hasSup":        s.admin.Sup.Hash != "",
		"hasRecovery":   s.admin.Sup.RecoveryHash != "",
		"roster":        roster,
		"rosterVersion": s.admin.RosterVersion,
	})
}

func (s *server) handleAdminSalt(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Which   string `json:"which"`
		AdminID string `json:"adminId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if req.Which == "sup" {
		if s.admin.Sup.Hash == "" {
			writeAdminErr(w, http.StatusNotFound, "no supervisor password set")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"salt": s.admin.Sup.Salt})
		return
	}
	if req.AdminID != "" {
		for _, e := range s.admin.Roster {
			if e.ID == req.AdminID {
				writeJSON(w, http.StatusOK, map[string]any{"salt": e.Salt})
				return
			}
		}
	}
	writeAdminErr(w, http.StatusNotFound, "no such admin")
}

func (s *server) handleAdminSetup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Sup *adminPwCreds `json:"sup"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Sup == nil || !validPwCreds(*req.Sup) {
		writeAdminErr(w, http.StatusBadRequest, "invalid supervisor credentials")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.admin.Sup.Hash != "" {
		writeAdminErr(w, http.StatusForbidden, "supervisor password already set")
		return
	}
	s.admin.Sup = *req.Sup
	if s.admin.CreatedAt == "" {
		s.admin.CreatedAt = time.Now().Format(time.RFC3339)
	}
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func (s *server) handleAdminVerify(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeAdminErr(w, http.StatusTooManyRequests, "too many wrong tries; wait 60 seconds")
		return
	}
	var req struct {
		Which string `json:"which"`
		Hash  string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Which != "" && req.Which != "sup" {
		writeAdminErr(w, http.StatusBadRequest, "which must be sup")
		return
	}
	if s.admin.Sup.Hash == "" {
		writeAdminErr(w, http.StatusNotFound, "no supervisor password set")
		return
	}
	if !hashMatch(s.admin.Sup.Hash, req.Hash) {
		s.adminFailNote(ip)
		writeAdminErr(w, http.StatusUnauthorized, "wrong password")
		return
	}
	s.adminFailReset(ip)
	tok, err := newToken()
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "sup"}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "token": tok, "level": "sup"})
}

func (s *server) handleAdminVerifyOperator(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeAdminErr(w, http.StatusTooManyRequests, "too many wrong tries; wait 60 seconds")
		return
	}
	var req struct {
		AdminID string `json:"adminId"`
		Hash    string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == req.AdminID {
			entry = &s.admin.Roster[i]
			break
		}
	}
	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	if !hashMatch(entry.Hash, req.Hash) {
		s.adminFailNote(ip)
		writeAdminErr(w, http.StatusUnauthorized, "wrong password")
		return
	}
	s.adminFailReset(ip)
	tok, err := newToken()
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op"}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok})
}

func (s *server) handleAdminChange(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Which        string `json:"which"`
		Token        string `json:"token"`
		CurrentHash  string `json:"currentHash"`
		ResetToken   string `json:"resetToken"`
		Salt         string `json:"salt"`
		Hash         string `json:"hash"`
		RecoveryHash string `json:"recoveryHash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Which != "sup" {
		writeAdminErr(w, http.StatusBadRequest, "which must be sup")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Authorisation: a supervisor session token, the current supervisor
	// password hash, or a reset token issued for the supervisor password.
	authorized := false
	resetUsed := false
	if s.supervisorAuthed(req.Token, req.CurrentHash) {
		authorized = true
	}
	if !authorized && req.ResetToken != "" {
		if t, ok := s.adminTokenValid(req.ResetToken, "reset"); ok && t.Which == "sup" {
			authorized = true
			resetUsed = true
		}
	}
	if !authorized {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	if req.Hash != "" {
		if req.Salt == "" || !validPwCreds(adminPwCreds{Salt: req.Salt, Hash: req.Hash, RecoveryHash: req.RecoveryHash}) {
			writeAdminErr(w, http.StatusBadRequest, "invalid credentials")
			return
		}
		s.admin.Sup.Salt = req.Salt
		s.admin.Sup.Hash = req.Hash
	}
	if req.RecoveryHash != "" {
		if len(req.RecoveryHash) != 64 || !isHex(req.RecoveryHash) {
			writeAdminErr(w, http.StatusBadRequest, "invalid recovery hash")
			return
		}
		s.admin.Sup.RecoveryHash = req.RecoveryHash
	}
	if resetUsed {
		delete(s.adminTokens, req.ResetToken)
	}
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	log.Printf("supervisor password changed")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

func (s *server) handleAdminChangeOperator(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		AdminID     string `json:"adminId"`
		CurrentHash string `json:"currentHash"`
		Salt        string `json:"salt"`
		Hash        string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Salt == "" || req.Hash == "" || !validPwCreds(adminPwCreds{Salt: req.Salt, Hash: req.Hash}) {
		writeAdminErr(w, http.StatusBadRequest, "invalid credentials")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == req.AdminID {
			entry = &s.admin.Roster[i]
			break
		}
	}
	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	if !hashMatch(entry.Hash, req.CurrentHash) {
		writeAdminErr(w, http.StatusUnauthorized, "wrong current password")
		return
	}
	entry.Salt = req.Salt
	entry.Hash = req.Hash
	entry.MustChange = false
	s.admin.RosterVersion++
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	resp := map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion}
	if tok, err := newToken(); err == nil {
		s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op"}
		resp["token"] = tok
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func (s *server) handleAdminRecover(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeAdminErr(w, http.StatusTooManyRequests, "too many wrong tries; wait 60 seconds")
		return
	}
	var req struct {
		Which    string `json:"which"`
		CodeHash string `json:"codeHash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Which != "sup" {
		writeAdminErr(w, http.StatusBadRequest, "which must be sup")
		return
	}
	if s.admin.Sup.RecoveryHash == "" {
		writeAdminErr(w, http.StatusNotFound, "no recovery code set")
		return
	}
	if !hashMatch(s.admin.Sup.RecoveryHash, req.CodeHash) {
		s.adminFailNote(ip)
		writeAdminErr(w, http.StatusUnauthorized, "wrong recovery code")
		return
	}
	s.adminFailReset(ip)
	tok, err := newToken()
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminResetMin * time.Minute), Kind: "reset", Which: "sup"}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "resetToken": tok})
}

func (s *server) handleAdminRosterAdd(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string           `json:"token"`
		Entry adminRosterEntry `json:"entry"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if !validRosterEntry(req.Entry) {
		writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "") {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	for _, e := range s.admin.Roster {
		if e.ID == req.Entry.ID {
			writeAdminErr(w, http.StatusConflict, "admin already exists")
			return
		}
		if e.Name == req.Entry.Name {
			writeAdminErr(w, http.StatusConflict, "name already exists")
			return
		}
	}
	s.admin.Roster = append(s.admin.Roster, req.Entry)
	s.admin.RosterVersion++
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

func (s *server) handleAdminRosterRemove(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token   string `json:"token"`
		AdminID string `json:"adminId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "") {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	found := false
	kept := s.admin.Roster[:0]
	for _, e := range s.admin.Roster {
		if e.ID == req.AdminID {
			found = true
			continue
		}
		kept = append(kept, e)
	}
	if !found {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	s.admin.Roster = kept
	s.admin.RosterVersion++
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

func (s *server) handleAdminRosterReset(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token   string `json:"token"`
		AdminID string `json:"adminId"`
		Salt    string `json:"salt"`
		Hash    string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Salt == "" || req.Hash == "" || !validPwCreds(adminPwCreds{Salt: req.Salt, Hash: req.Hash}) {
		writeAdminErr(w, http.StatusBadRequest, "invalid credentials")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "") {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == req.AdminID {
			entry = &s.admin.Roster[i]
			break
		}
	}
	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	entry.Salt = req.Salt
	entry.Hash = req.Hash
	entry.MustChange = true
	s.admin.RosterVersion++
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

func (s *server) handleAdminRosterSync(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token         string             `json:"token"`
		Roster        []adminRosterEntry `json:"roster"`
		RosterVersion int                `json:"rosterVersion"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Roster == nil {
		req.Roster = []adminRosterEntry{}
	}
	for _, e := range req.Roster {
		if !validRosterEntry(e) {
			writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
			return
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "") {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	if req.RosterVersion <= s.admin.RosterVersion {
		// Stale push: keep the server roster.
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion, "stale": true})
		return
	}
	s.admin.Roster = req.Roster
	s.admin.RosterVersion = req.RosterVersion
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

func (s *server) sweepAdminTokens() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for tok, t := range s.adminTokens {
		if time.Now().After(t.Expires) {
			delete(s.adminTokens, tok)
		}
	}
}

func main() {
	port := flag.Int("port", 3000, "port to listen on")
	flag.Parse()
	if flag.NArg() > 0 && (flag.Arg(0) == "-h" || flag.Arg(0) == "--help" || flag.Arg(0) == "help") {
		fmt.Println("kb-server: shared-data server for the help-desk knowledge-base app")
		fmt.Println("usage: kb-server [-port 3000]")
		fmt.Println("serves index.html + JSON API on 0.0.0.0:<port>; data in kb-data.json next to the exe")
		return
	}

	exe, err := os.Executable()
	if err != nil {
		log.Fatalf("cannot find exe path: %v", err)
	}
	dir := filepath.Dir(exe)
	s := &server{
		dir:         dir,
		dataPath:    filepath.Join(dir, "kb-data.json"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
	}
	s.load()
	s.loadAdmin()
	s.backup() // backup on startup

	// Daily backup.
	go func() {
		t := time.NewTicker(24 * time.Hour)
		defer t.Stop()
		for range t.C {
			s.mu.RLock()
			s.backup()
			s.mu.RUnlock()
		}
	}()

	// Expire admin session/reset tokens.
	go func() {
		t := time.NewTicker(10 * time.Minute)
		defer t.Stop()
		for range t.C {
			s.sweepAdminTokens()
		}
	}()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", withCORS(s.handleHealth))
	mux.HandleFunc("/api/state", withCORS(s.handleState))
	mux.HandleFunc("/api/admin/status", withCORS(s.handleAdminStatus))
	mux.HandleFunc("/api/admin/salt", withCORS(s.handleAdminSalt))
	mux.HandleFunc("/api/admin/setup", withCORS(s.handleAdminSetup))
	mux.HandleFunc("/api/admin/verify", withCORS(s.handleAdminVerify))
	mux.HandleFunc("/api/admin/verify-operator", withCORS(s.handleAdminVerifyOperator))
	mux.HandleFunc("/api/admin/change", withCORS(s.handleAdminChange))
	mux.HandleFunc("/api/admin/change-operator", withCORS(s.handleAdminChangeOperator))
	mux.HandleFunc("/api/admin/recover", withCORS(s.handleAdminRecover))
	mux.HandleFunc("/api/admin/roster/add", withCORS(s.handleAdminRosterAdd))
	mux.HandleFunc("/api/admin/roster/remove", withCORS(s.handleAdminRosterRemove))
	mux.HandleFunc("/api/admin/roster/reset", withCORS(s.handleAdminRosterReset))
	mux.HandleFunc("/api/admin/roster/sync", withCORS(s.handleAdminRosterSync))
	mux.HandleFunc("/api/export/deliveries.xlsx", withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleExport(w, r, true) }))
	mux.HandleFunc("/api/export/deliveries.csv", withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleExport(w, r, false) }))
	mux.HandleFunc("/", withCORS(s.handleRoot))

	addr := fmt.Sprintf("0.0.0.0:%d", *port)
	log.Printf("kb-server listening on %s (data: %s)", addr, s.dataPath)
	log.Printf("operators open http://<this-PC-LAN-IP>:%d/ in a browser", *port)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("server failed: %v", err)
	}
}
