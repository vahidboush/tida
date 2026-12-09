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
//	GET  /api/admin/status          -> {hasSup, hasRecovery, rosterVersion} (L1-v2.4.3: no roster — unauthenticated callers must not enumerate operators)
//	POST /api/admin/salt            -> {which:'sup'} or {adminId|username} -> {salt} (salt is public, no auth)
//	POST /api/admin/setup           -> register the supervisor password (only when unset)
//	POST /api/admin/verify          -> {which:'sup', hash} -> {ok, token, level}
//	POST /api/admin/verify-operator -> {adminId|username, hash} -> {ok, level:'op', name, mustChange, token, roleId, scopes, serverScope, accountId}
//	GET  /api/admin/roster           -> {roster:[{id,name,mustChange}], rosterVersion} (L1-v2.4.3: session token required)
//	POST /api/admin/change          -> change the supervisor password / re-issue its recovery code
//	POST /api/admin/change-operator -> {adminId, currentHash, salt, hash} (forced / own change)
//	POST /api/admin/recover         -> {which:'sup', codeHash} -> reset token (10 min, one use)
//	POST /api/admin/roster/add      -> supervisor: add an admin (entry with hashed password)
//	POST /api/admin/roster/remove   -> supervisor: remove an admin
//	POST /api/admin/roster/reset    -> supervisor: reset an admin's password to the default (hashed by the client)
//	POST /api/admin/roster/sync     -> supervisor: push a newer local roster (offline changes)
//
//	GET  /api/health  -> {"ok":true,"version":N}
//	GET  /api/state   -> full state {version, entries, lessons, deliveries, users, tickets, servers, netEquip, posts, roles, ticketCategories, accessTypes, userStatuses, cannedReplies, trash, stats, history, quizResults, bookOverrides}
//	POST /api/state   -> body {baseVersion, token, entries, lessons, deliveries, stats, history, quizResults, bookOverrides, cleared}
//	                     requires a valid sup/op session token (401 otherwise),
//	                     except the first-run bootstrap (empty server, no supervisor yet);
//	                     409 + current state when baseVersion is stale,
//	                     otherwise saves atomically and bumps the version.
//	POST /api/history -> {token, history:[...]} merges change-log rows by id
//	                     (union, newest-first, max 300); any valid sup/op
//	                     session token; does NOT bump the state version.
//	GET  /            -> serves index.html from the exe folder (if present).
//	GET  /api/export/deliveries.xlsx -> Excel list of delivered items (supervisor token via ?token= or X-KB-Token).
//	POST /api/servers/check         -> {host, port, token} -> {ok, ms}: TCP availability probe (UNIFIED-v1 live monitoring).
//	POST /api/agents/inventory    -> inventory report {agent_version, hostname, serial, ..., loggedInUser} + Bearer agent token -> match by computer name, owner from national ID + ابلاغ, transfer warning on a new national ID (v2.6)
//	GET  /api/agents/token        -> supervisor: read the shared agent token (v2.6)
//	POST /api/agents/token/regenerate -> supervisor: rotate the agent token (v2.6)
//	POST /api/agents/alerts/resolve   -> {token, deliveryId, computerName, action: temporary|transfer} — answer a transfer warning (v2.6)
//	POST /api/ablagh                -> {token, number, date, nationalId, firstName, lastName, newPost, unit, office, ou, action, accesses} — supervisor registers an ابلاغ; one ticket per changed system, OU/Office auto-update, tickets reassigned to the new راهبر (v2.7)
//	GET  /api/ablagh                -> list ابلاغ records the caller may see (v2.7)
//	POST /api/ablagh/tickets/{id}/confirm|cut -> {token, note} — assignee or supervisor applies the ابلاغ ticket: confirm applies the requested action, cut forces the access off; the access tick + ابلاغ date/ref are stamped on the person record (v2.7)
//	POST /api/tickets/{id}/refer -> {token, toId, note} — assignee or supervisor refers an open ticket to another راهبر/کارشناس; assignee changes, the referral is written to ticket history + change log (v2.7)
//	GET  /api/export/deliveries.csv  -> CSV list of delivered items (supervisor token via ?token= or X-KB-Token).
package main

import (
	"archive/zip"
	"bytes"
	"compress/gzip" /*v2.4.4: response compression */
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal" /*v2.7: clean shutdown*/
	"path/filepath"
	"runtime"
	"strconv" /*UNIFIED-v1: /api/servers/check*/
	"strings"
	"sync"
	"sync/atomic"
	"syscall" /*v2.7: SIGTERM/SIGINT handler*/
	"time"

	"github.com/jcmturner/gokrb5/v8/keytab" /*v2.15: Kerberos keytab type (SPNEGO validation) */
)

// State is the whole shared dataset. Entries/lessons/deliveries are kept as
// raw JSON so the server never rewrites client data.
type State struct {
	Version          int               `json:"version"`
	Entries          []json.RawMessage `json:"entries"`
	Lessons          []json.RawMessage `json:"lessons"`
	Deliveries       []json.RawMessage `json:"deliveries"`
	Users            []json.RawMessage `json:"users"` /*USER-ACCESS-v1*/
	Stats            json.RawMessage   `json:"stats"`
	History          []json.RawMessage `json:"history"`
	QuizResults      json.RawMessage   `json:"quizResults"`
	BookOverrides    json.RawMessage   `json:"bookOverrides"`
	Tickets          []json.RawMessage `json:"tickets"`
	Servers          []json.RawMessage `json:"servers"`
	NetEquip         []json.RawMessage `json:"netEquip"` /*UNIFIED-v1 item 11: network equipment*/
	Posts            []json.RawMessage `json:"posts"`
	Roles            []json.RawMessage `json:"roles"`
	Departments      []json.RawMessage `json:"departments"`     /*v2.20-DEPT: اداره‌های زیرمجموعه سازمان فناوری اطلاعات (reference data, sup-only write)*/
	EmploymentTypes  []json.RawMessage `json:"employmentTypes"` /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) — هر نوع دو تیک دارد: دریافت ابلاغ + تحویل دارایی */
	TicketCategories []json.RawMessage `json:"ticketCategories"`
	TicketPools      []json.RawMessage `json:"ticketPools"`  /*v2.33-ROUTE: گروه‌های پوشش چرخشی تیکت*/
	RoutingRules     []json.RawMessage `json:"routingRules"` /*v2.33-ROUTE: قوانین ارجاع عمومی موضوع → مقصد*/
	Absences         []json.RawMessage `json:"absences"`     /*v2.33-ROUTE: غیبت + جایگزین*/
	MapPositions     []json.RawMessage `json:"mapPositions"` /*v2.36-TOPOMAP: جای گره‌های نقشه سامانه روی سرور (فقط-سرپرست نوشتن)*/
	SysRefLists      []json.RawMessage `json:"sysRefLists"`  /*v2.36-SYSID: فهرست‌های مرجع شناسنامه سامانه (فقط-سرپرست نوشتن)*/
	TopoPrefs        []json.RawMessage `json:"topoPrefs"`    /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر جدا (رکورد topoview:<accountId>)*/
	DashPrefs        []json.RawMessage `json:"dashPrefs"`    /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر جدا (رکورد dashpref:<accountId>)*/
	SkinPrefs        []json.RawMessage `json:"skinPrefs"`    /*v2.39-SKINS: پوسته چیدمان هر کاربر جدا (رکورد skinpref:<accountId>)*/
	OrgNamePrefs     []json.RawMessage `json:"orgNamePrefs"` /*v2.49-ORGNAME: نام سازمان (رکورد سراسری orgname)*/
	OrgLogoPrefs     []json.RawMessage `json:"orgLogoPrefs"` /*v2.50-ORGLOGO: لوگوی سازمان (رکورد سراسری orglogo)*/
	SmtpPrefs        []json.RawMessage `json:"smtpPrefs"`    /*v2.57-SMTP: ایمیل سازمانی (رکورد سراسری smtp، بدون رمز عبور)*/
	SmsPrefs         []json.RawMessage `json:"smsPrefs"`     /*v2.59-SMS: پیامک سازمانی (رکورد سراسری sms، بدون کلید API)*/
	AccessTypes      []json.RawMessage `json:"accessTypes"`
	UserStatuses     []json.RawMessage `json:"userStatuses"`
	NetEqTypes       []json.RawMessage `json:"netEqTypes"`
	DeliveryGroups   []json.RawMessage `json:"deliveryGroups"`
	AssetTags        []json.RawMessage `json:"assetTags"`
	CannedReplies    []json.RawMessage `json:"cannedReplies"`
	LoginLog         []json.RawMessage `json:"loginLog"`      /*UNIFIED-v1: login history with role access snapshot*/
	AccessReviews    []json.RawMessage `json:"accessReviews"` /*UNIFIED-v1: manager review of access+asset decisions after a user post/unit change*/
	Trash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/
	Projects         []json.RawMessage `json:"projects"`      /*v2.3: Mizito — projects*/
	Tasks            []json.RawMessage `json:"tasks"`         /*v2.3: Mizito — tasks*/
	TaskTemplates    []json.RawMessage `json:"taskTemplates"` /*v2.4: Mizito — task templates*/
	Ablaghs          []json.RawMessage `json:"ablaghs"`       /*v2.7: ابلاغ records*/
	MsgSpaces        []json.RawMessage `json:"msgSpaces"`     /*v2.7-MSG: پیام‌رسان — فضاها (گروه/کانال). Messenger spaces. Never served via /api/state or /api/records. */
	MsgMessages      []json.RawMessage `json:"msgMessages"`   /*v2.7-MSG: پیام‌رسان — پیام‌های متنی. Messenger messages. Server-only access via /api/messenger/*. */
	Cleared          map[string]string `json:"cleared"`
}

// stateRequest is the body a client posts to /api/state.
type stateRequest struct {
	BaseVersion      int               `json:"baseVersion"`
	Entries          []json.RawMessage `json:"entries"`
	Lessons          []json.RawMessage `json:"lessons"`
	Deliveries       []json.RawMessage `json:"deliveries"`
	Users            []json.RawMessage `json:"users"` /*USER-ACCESS-v1*/
	Stats            json.RawMessage   `json:"stats"`
	History          []json.RawMessage `json:"history"`
	QuizResults      json.RawMessage   `json:"quizResults"`
	BookOverrides    json.RawMessage   `json:"bookOverrides"`
	Tickets          []json.RawMessage `json:"tickets"`
	Servers          []json.RawMessage `json:"servers"`
	NetEquip         []json.RawMessage `json:"netEquip"` /*UNIFIED-v1 item 11: network equipment*/
	Posts            []json.RawMessage `json:"posts"`
	Roles            []json.RawMessage `json:"roles"`
	Departments      []json.RawMessage `json:"departments"` /*v2.20-DEPT: اداره‌های زیرمجموعه سازمان فناوری اطلاعات (reference data, sup-only write)*/
	EmploymentTypes  []json.RawMessage `json:"employmentTypes"`
	TicketCategories []json.RawMessage `json:"ticketCategories"`
	TicketPools      []json.RawMessage `json:"ticketPools"`  /*v2.33-ROUTE: گروه‌های پوشش چرخشی تیکت*/
	RoutingRules     []json.RawMessage `json:"routingRules"` /*v2.33-ROUTE: قوانین ارجاع عمومی موضوع → مقصد*/
	Absences         []json.RawMessage `json:"absences"`     /*v2.33-ROUTE: غیبت + جایگزین*/
	MapPositions     []json.RawMessage `json:"mapPositions"` /*v2.36-TOPOMAP: جای گره‌های نقشه سامانه روی سرور (فقط-سرپرست نوشتن)*/
	SysRefLists      []json.RawMessage `json:"sysRefLists"`  /*v2.36-SYSID: فهرست‌های مرجع شناسنامه سامانه (فقط-سرپرست نوشتن)*/
	TopoPrefs        []json.RawMessage `json:"topoPrefs"`    /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر جدا (رکورد topoview:<accountId>)*/
	DashPrefs        []json.RawMessage `json:"dashPrefs"`    /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر جدا (رکورد dashpref:<accountId>)*/
	SkinPrefs        []json.RawMessage `json:"skinPrefs"`    /*v2.39-SKINS: پوسته چیدمان هر کاربر جدا (رکورد skinpref:<accountId>)*/
	OrgNamePrefs     []json.RawMessage `json:"orgNamePrefs"` /*v2.49-ORGNAME: نام سازمان (رکورد سراسری orgname)*/
	OrgLogoPrefs     []json.RawMessage `json:"orgLogoPrefs"` /*v2.50-ORGLOGO: لوگوی سازمان (رکورد سراسری orglogo)*/
	SmtpPrefs        []json.RawMessage `json:"smtpPrefs"`    /*v2.57-SMTP: ایمیل سازمانی (رکورد سراسری smtp، بدون رمز عبور)*/
	SmsPrefs         []json.RawMessage `json:"smsPrefs"`     /*v2.59-SMS: پیامک سازمانی (رکورد سراسری sms، بدون کلید API)*/
	AccessTypes      []json.RawMessage `json:"accessTypes"`
	UserStatuses     []json.RawMessage `json:"userStatuses"`
	NetEqTypes       []json.RawMessage `json:"netEqTypes"`
	DeliveryGroups   []json.RawMessage `json:"deliveryGroups"`
	AssetTags        []json.RawMessage `json:"assetTags"`
	CannedReplies    []json.RawMessage `json:"cannedReplies"`
	LoginLog         []json.RawMessage `json:"loginLog"`      /*UNIFIED-v1: login history with role access snapshot*/
	AccessReviews    []json.RawMessage `json:"accessReviews"` /*UNIFIED-v1: manager review of access+asset decisions after a user post/unit change*/
	Trash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/
	Projects         []json.RawMessage `json:"projects"`      /*v2.3: Mizito — projects*/
	Tasks            []json.RawMessage `json:"tasks"`         /*v2.3: Mizito — tasks*/
	TaskTemplates    []json.RawMessage `json:"taskTemplates"` /*v2.4: Mizito — task templates*/
	Cleared          map[string]string `json:"cleared"`
	Token            string            `json:"token"`
}

type server struct {
	mu              sync.RWMutex
	state           State
	dir             string
	dataPath        string
	backupDir       string
	admin           adminCreds
	adminPath       string
	adminTokens     map[string]adminToken
	adminFails      map[string]adminFail
	setupToken      string            /*v2.72-SETUP-LOOPBACK: one-time remote setup token (-setup-token flag; "" = loopback only)*/
	db              *sql.DB           /*v2: SQLite store (kb-data.db) */
	dbPath          string            /*v2*/
	recVer          map[string]int    /*v2: per-record versions, key collection+"\x00"+id */
	recDel          map[string]bool   /*v2: tombstones */
	storedCache     map[string]string /*v2.4.4: last-persisted record data (key collection+"\x00"+id) — persist diffs against memory instead of a full SELECT per write */
	storedDelCache  map[string]bool   /*v2.4.4: tombstone flags for the stored cache */
	storedCacheOK   bool              /*v2.4.4: stored cache populated (by loadFromStore, or lazily on first persist) */
	lastHistoryJSON string            /*v2.4.4: history blob as last persisted — skip the meta write when unchanged */
	auditMu         sync.Mutex        /*v2: guards server_audit hash chain */
	syncMu          sync.Mutex        /*v2.32-ADSYNC: guards syncRunning */
	syncRunning     bool              /*v2.32-ADSYNC: an AD sync cycle is in flight */
	limiter         *rateLimiter      /*v2: per-IP rate limiting (CC6.8) */
	metrics         *serverMetrics    /*v2: monitoring (A1.2) */
	tlsEnabled      bool              /*v2: served over TLS */
	krbKeytab       *keytab.Keytab    /*v2.15: Kerberos keytab for Windows auto-login (nil = disabled) */
	krbRealm        string            /*v2.15: expected Kerberos realm ("" = any realm accepted) */
	ragIdx          *ragIndex         /*v2.10: RAG index (book + tickets), lazy */
	mapHealth       *mapHealth        /*v2.40-MAPHEALTH: periodic liveness probing for the system map */
}

// seedRoles returns the six standard login roles — the same list the
// client boots with (ROLE_SEED) — so a fresh server and a fresh client
// agree and an operator whole-state POST no longer echoes seed roles
// against the server's empty list (the v2.24 sanitize false positive).
// v2.30-ROLESEED (item 11).
func seedRoles() []json.RawMessage {
	capsAll := []string{"addEdit", "delete", "manageRoster", "manageSettings", "manageServer", "export", "tickets", "servers", "reports"}
	capsOp := []string{"addEdit", "tickets", "servers"}
	mk := func(id, name, level string, caps []string) json.RawMessage {
		raw, _ := json.Marshal(map[string]any{"id": id, "name": name, "level": level, "caps": caps})
		return raw
	}
	return []json.RawMessage{
		mk("role-admin", "مدیر", "sup", capsAll),
		mk("role-sup", "سرپرست", "sup", capsAll),
		mk("role-net", "کارشناس شبکه و سخت افزار", "op", capsOp),
		mk("role-sw", "کارشناس نرم افزار", "op", capsOp),
		mk("role-op", "راهبر", "op", capsOp),
		mk("role-guest", "مهمان", "op", []string{}),
	}
}

// seedEmploymentTypes returns the eleven employment types — the same
// list the client boots with (EMPLOYMENT_TYPES_SEED). Each type carries
// two ticks: canAblagh (receives ابلاغ) and canDeliver (may receive
// assets). v2.30-EMPTYPE.
func seedEmploymentTypes() []json.RawMessage {
	mk := func(id, name string, canAblagh, canDeliver bool) json.RawMessage {
		raw, _ := json.Marshal(map[string]any{"id": id, "name": name, "canAblagh": canAblagh, "canDeliver": canDeliver})
		return raw
	}
	return []json.RawMessage{
		mk("et-rasmi", "رسمی (آزمایشی/قطعی)", true, true),
		mk("et-peymani", "پیمانی", true, true),
		mk("et-moayyan", "قرارداد کار معین", true, true),
		mk("et-mostaghim", "قرارداد مستقیم", true, true),
		mk("et-movaqqat", "قرارداد موقت", true, false),
		mk("et-sherkati", "شرکتی", false, false),
		mk("et-roozmozd", "روزمزد/ساعتی", true, false),
		mk("et-kharid", "خرید خدمت", true, false),
		mk("et-projehei", "پروژه‌ای", true, false),
		mk("et-mamoor", "مأمور", true, false),
		mk("et-karvarz", "کارورز/کارآموز", true, false),
	}
}

// وضعیت خالی تازه (همه کالکشن‌ها خالی، نسخه ۰).
// A fresh empty state (all collections empty, version 0).
func emptyState() State {
	return State{
		Version:          0,
		Entries:          []json.RawMessage{},
		Lessons:          []json.RawMessage{},
		Deliveries:       []json.RawMessage{},
		Users:            []json.RawMessage{}, /*USER-ACCESS-v1*/
		Stats:            json.RawMessage("{}"),
		History:          []json.RawMessage{},
		QuizResults:      json.RawMessage("{}"),
		BookOverrides:    json.RawMessage("{}"),
		Tickets:          []json.RawMessage{},
		Servers:          []json.RawMessage{},
		NetEquip:         []json.RawMessage{},
		Posts:            []json.RawMessage{},
		Roles:            seedRoles(),           /* v2.30-ROLESEED (item 11) */
		EmploymentTypes:  seedEmploymentTypes(), /* v2.30-EMPTYPE */
		TicketCategories: []json.RawMessage{},
		AccessTypes:      []json.RawMessage{},
		UserStatuses:     []json.RawMessage{},
		NetEqTypes:       []json.RawMessage{},
		DeliveryGroups:   []json.RawMessage{},
		AssetTags:        []json.RawMessage{},
		CannedReplies:    []json.RawMessage{},
		LoginLog:         []json.RawMessage{},
		AccessReviews:    []json.RawMessage{},
		Trash:            []json.RawMessage{},
		Cleared:          map[string]string{},
	}
}

// بارگذاری وضعیت از SQLite (با مهاجرت v1 و بازیابی از بکاپ در صورت نیاز).
// Loads state from SQLite (with v1 migration and backup restore when needed).
func (s *server) load() {
	// v2: SQLite (kb-data.db) is the durable store. A v1 kb-data.json is
	// imported once and renamed (never deleted); an encrypted backup is
	// restored when no live database exists. loadAdmin() must run first
	// (main does that) so the supervisor hash is known for backup restore.
	s.recVer = map[string]int{}
	s.recDel = map[string]bool{}
	if s.dbPath == "" {
		s.dbPath = filepath.Join(s.dir, "kb-data.db")
	}
	if _, err := os.Stat(s.dbPath); os.IsNotExist(err) {
		s.restoreLatestBackupLocked()
	}
	if err := s.openStore(); err != nil {
		log.Printf("warning: cannot open SQLite store %s: %v (starting empty, in-memory only)", s.dbPath, err)
		s.state = emptyState()
		return
	}
	any, err := s.loadFromStore()
	if err != nil {
		log.Printf("warning: cannot load SQLite store: %v (starting empty)", err)
		s.state = emptyState()
		return
	}
	if any {
		log.Printf("loaded SQLite %s (version %d, %d entries, %d lessons, %d deliveries, %d history)",
			s.dbPath, s.state.Version, len(s.state.Entries), len(s.state.Lessons), len(s.state.Deliveries), len(s.state.History))
		return
	}
	if _, err := os.Stat(s.dataPath); err == nil {
		if err := s.migrateJSONLocked(); err != nil {
			log.Printf("warning: migration from %s failed: %v (starting empty)", s.dataPath, err)
			s.state = emptyState()
		}
		return
	}
	// The store has no records, but loadFromStore may still have
	// restored a history blob from the meta table — keep it.
	hist := s.state.History
	s.state = emptyState()
	s.state.History = hist
}

// نرمال‌سازی وضعیت: کالکشن‌های nil را به لیست خالی تبدیل می‌کند.
// Normalizes state: turns nil collections into empty lists.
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
	if st.Tickets == nil { /*UNIFIED-v1*/
		st.Tickets = []json.RawMessage{}
	}
	if st.Servers == nil {
		st.Servers = []json.RawMessage{}
	}
	if st.NetEquip == nil { /*UNIFIED-v1 item 11*/
		st.NetEquip = []json.RawMessage{}
	}
	if st.Posts == nil {
		st.Posts = []json.RawMessage{}
	}
	if st.Roles == nil {
		st.Roles = []json.RawMessage{}
	}
	if st.EmploymentTypes == nil { /* v2.30-EMPTYPE */
		st.EmploymentTypes = []json.RawMessage{}
	}
	if st.TicketCategories == nil {
		st.TicketCategories = []json.RawMessage{}
	}
	if st.AccessTypes == nil {
		st.AccessTypes = []json.RawMessage{}
	}
	if st.UserStatuses == nil {
		st.UserStatuses = []json.RawMessage{}
	}
	if st.NetEqTypes == nil {
		st.NetEqTypes = []json.RawMessage{}
	}
	if st.DeliveryGroups == nil {
		st.DeliveryGroups = []json.RawMessage{}
	}
	if st.AssetTags == nil {
		st.AssetTags = []json.RawMessage{}
	}
	if st.CannedReplies == nil {
		st.CannedReplies = []json.RawMessage{}
	}
	if st.LoginLog == nil {
		st.LoginLog = []json.RawMessage{}
	}
	if st.AccessReviews == nil {
		st.AccessReviews = []json.RawMessage{}
	}
	if st.Trash == nil { /*UNIFIED-v1 item 12.1*/
		st.Trash = []json.RawMessage{}
	}
	if st.Projects == nil { /*v2.3: Mizito*/
		st.Projects = []json.RawMessage{}
	}
	if st.Tasks == nil { /*v2.3: Mizito*/
		st.Tasks = []json.RawMessage{}
	}
	if st.TaskTemplates == nil { /*v2.4: Mizito — task templates*/
		st.TaskTemplates = []json.RawMessage{}
	}
	if st.Ablaghs == nil { /*v2.7: ابلاغ records*/
		st.Ablaghs = []json.RawMessage{}
	}
	if st.MsgSpaces == nil { /*v2.7-MSG: پیام‌رسان — فضاها*/
		st.MsgSpaces = []json.RawMessage{}
	}
	if st.MsgMessages == nil { /*v2.7-MSG: پیام‌رسان — پیام‌ها*/
		st.MsgMessages = []json.RawMessage{}
	}
	if st.Cleared == nil {
		st.Cleared = map[string]string{}
	}
}

// saveLocked persists the state into SQLite (diffed per record, so
// per-record versions only move for changed records). Caller holds the
// lock. No-op when no store is open (unit tests).
func (s *server) saveLocked() error {
	return s.persistStateLocked()
}

// backup writes an encrypted backup of the SQLite database (see
// store.go backupEncryptedLocked). The v1 plaintext kb-data.json copy is
// gone: the live store is kb-data.db (0600) and backups are AES-256-GCM
// encrypted whenever a supervisor password exists.
func (s *server) backup() {
	s.backupEncryptedLocked()
}

// نوشتن پاسخ JSON با کد وضعیت.
// Writes a JSON response with a status code.
func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// ---- gzip (v2.4.4) ----
//
// withGzip compresses HTML / JSON / text responses when the client sends
// Accept-Encoding: gzip. The 4.1MB app HTML gzips to ~1.7MB and the state
// JSON shrinks by a similar ratio; on the office LAN the win is the first
// load on slow Wi-Fi (the Android app) and every /api/state pull.
// Skipped for: no gzip in Accept-Encoding, HEAD, Range requests (a partial
// response must not be re-encoded), non-200, already-encoded, and
// non-compressible types (xlsx / zip / octet-stream).
func (s *server) withGzip(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead || r.Header.Get("Range") != "" ||
			!strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		gw := &gzipWriter{ResponseWriter: w}
		next.ServeHTTP(gw, r)
		_ = gw.Close()
	})
}

// v2.78-HTTP-HARDENING: security headers on every response (wrapped around
// the whole mux at server start, so no route can forget them).
//   - X-Content-Type-Options: nosniff — no MIME sniffing.
//   - X-Frame-Options: SAMEORIGIN — no clickjacking from another site.
//   - Referrer-Policy: same-origin — the LAN server address never leaks.
//   - Content-Security-Policy — the app is a single self-contained file:
//     no external scripts/styles/fonts are loaded (fonts are base64 data:
//     URLs, the org logo is a data: URL, map export uses blob: URLs), so
//     script/style stay 'self' + 'unsafe-inline' (the template has inline
//     script/style by design). connect-src stays open (http:/https:) on
//     purpose: the client may fetch a second kb-server on the LAN from a
//     saved address (v2.13-SERVER-FIRST candidates), which is cross-origin.
//     No HSTS: the server still runs plain HTTP on the LAN (see the CC6.6
//     note at ListenAndServe); HSTS on HTTP would be ignored anyway.
func (s *server) withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "SAMEORIGIN")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http: https:; media-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
		next.ServeHTTP(w, r)
	})
}

// آیا نوع محتوا قابل فشرده‌سازی gzip است.
// Whether a content type is gzip-compressible.
func gzipCompressible(ct string) bool {
	ct = strings.ToLower(strings.TrimSpace(ct))
	for _, p := range []string{"text/", "application/json", "application/javascript", "application/xml", "image/svg+xml"} {
		if strings.HasPrefix(ct, p) {
			return true
		}
	}
	return false
}

type gzipWriter struct {
	http.ResponseWriter
	gz          *gzip.Writer
	wroteHeader bool
}

// سرآیند را می‌نویسد و در صورت امکان gzip را فعال می‌کند.
// Writes headers and enables gzip when possible.
func (w *gzipWriter) WriteHeader(code int) {
	if w.wroteHeader {
		return
	}
	w.wroteHeader = true
	if code == http.StatusOK && w.Header().Get("Content-Encoding") == "" &&
		gzipCompressible(w.Header().Get("Content-Type")) {
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Add("Vary", "Accept-Encoding")
		w.Header().Del("Content-Length")
		w.gz = gzip.NewWriter(w.ResponseWriter)
	}
	w.ResponseWriter.WriteHeader(code)
}

// نوشتن بدنه (فشرده اگر gzip فعال باشد).
// Writes the body (compressed when gzip is on).
func (w *gzipWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if w.gz != nil {
		return w.gz.Write(b)
	}
	return w.ResponseWriter.Write(b)
}

// بستن نویسنده gzip.
// Closes the gzip writer.
func (w *gzipWriter) Close() error {
	if w.gz != nil {
		return w.gz.Close()
	}
	return nil
}

// withCORS echoes an allowlisted Origin and answers preflight OPTIONS
// requests. Allowed: empty Origin (non-browser / same-origin call),
// "null" (file://), http://localhost:* and http://127.0.0.1:*.
// Any other Origin gets no Access-Control-Allow-Origin header.
// v2: also applies per-IP rate limiting (CC6.8) and request metrics.
func (s *server) withCORS(next http.HandlerFunc) http.HandlerFunc {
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
		/* v2.37-SYNC-429: liveness probe — /api/health must never 429, or the
		   health check itself flips the client offline (the v229 64/67b/70
		   cluster: a 429'd save latched offline with no auto-recovery). */
		if s.limiter != nil && strings.HasPrefix(r.URL.Path, "/api/") && r.URL.Path != "/api/health" {
			authKind := strings.HasPrefix(r.URL.Path, "/api/admin/verify") ||
				strings.HasPrefix(r.URL.Path, "/api/admin/recover") ||
				strings.HasPrefix(r.URL.Path, "/api/portal/login") ||
				strings.HasPrefix(r.URL.Path, "/api/portal/negotiate") ||
				strings.HasPrefix(r.URL.Path, "/api/admin/setup")
			limit, window := 300, time.Minute
			kind := "api"
			if authKind {
				limit, window = 10, time.Minute
				kind = "auth"
			}
			if !s.limiter.allow(s.clientIP(r)+":"+kind, limit, window) {
				s.audit("system", "ratelimit.block", "ip="+s.clientIP(r)+" kind="+kind+" path="+r.URL.Path)
				w.Header().Set("Retry-After", "60")
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusTooManyRequests)
				_, _ = w.Write([]byte(`{"error":"too many requests"}`))
				return
			}
		}
		if s.metrics != nil {
			s.metrics.counted(next)(w, r)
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

// هندلر سلامت سرور (نسخه وضعیت).
// Handler: server health (state version).
// handleLoginBg serves GET /api/login-bg (public — the login page is
// public): the supervisor-chosen login background (stats.loginBg), or
// "" for the built-in tile placeholder. v2.30-LOGINBG (item 16).
func (s *server) handleLoginBg(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.mu.RLock()
	bg := ""
	if len(s.state.Stats) > 0 {
		var m map[string]any
		if json.Unmarshal(s.state.Stats, &m) == nil {
			bg, _ = m["loginBg"].(string)
		}
	}
	s.mu.RUnlock()
	writeJSON(w, http.StatusOK, map[string]any{"loginBg": bg})
}

func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	s.mu.RLock()
	v := s.state.Version
	records := len(s.recVer)
	adDomain := s.admin.AD.effectiveDomain() /* v2.30-AD-DOMAIN (item 16): the login page shows it */
	s.mu.RUnlock()
	uptime := 0
	if s.metrics != nil {
		uptime = int(time.Since(s.metrics.startedAt).Seconds())
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v, "appVersion": appVersion, "db": "sqlite", "records": records, "uptimeSec": uptime, "topoMapEnabled": s.getTopoMapEnabled(), "tls": s.tlsEnabled, "adDomain": adDomain}) /* v2.21-LIVE: appVersion for the client update banner */ /*v2.36-TOPOTOGGLE: topoMapEnabled for all clients*/
}

// هندلر خواندن وضعیت کامل (GET /api/state؛ با توکن وقتی رمز سرپرست هست).
// Handler: read the full state (GET /api/state, token-gated once a supervisor password exists).
func (s *server) handleState(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		// v2 (CC6.1): reading the full state requires a session token
		// once a supervisor password exists. Fresh servers (no sup yet)
		// stay open so a first-run client can seed them.
		if !s.readAllowed(tokenFromRequest(r), s.clientIP(r)) {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		s.mu.RLock()
		st := s.state
		s.mu.RUnlock()
		// SEC-v2: role-filtered view — forbidden collections are emptied
		// and national IDs are stripped for non-supervisor roles.
		writeJSON(w, http.StatusOK, filterStateForView(st, s.requestView(tokenFromRequest(r), s.clientIP(r))))
	case http.MethodPost:
		s.handleStatePost(w, r)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// هندلر ذخیره وضعیت کامل (POST /api/state).
// Handler: save the full state (POST /api/state).
func (s *server) handleStatePost(w http.ResponseWriter, r *http.Request) {
	var req stateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.stateWriteAllowed(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	if req.BaseVersion != s.state.Version {
		// Stale writer: refuse, hand back the current state so the client
		// can merge/retry. Nothing is saved. SEC-v2: the returned state
		// is role-filtered like a GET.
		s.audit("system", "state.conflict", "baseVersion="+itoa(req.BaseVersion)+" serverVersion="+itoa(s.state.Version))
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":   "conflict",
			"version": s.state.Version,
			"state":   filterStateForView(s.state, s.requestView(req.Token, s.clientIP(r))),
		})
		return
	}
	// v2.24-REFGATE: a non-supervisor whole-state POST that carries a
	// reference section different from the server's is SANITIZED,
	// not refused — the merge below re-injects the server copy, so
	// the reference data cannot change. Refusing (403) was tried
	// first and broke legitimate saves: the client boots with seed
	// reference data (ROLE_SEED and friends) and only overwrites it
	// from the server when the server's list is non-empty, so an
	// operator on a fresh server always posts seed roles against
	// the server's empty roles — a false positive that failed the
	// save and showed the sticky "server unavailable" dialog (v224
	// driver, audit state.ref-denied). The refusal stays on the
	// explicit /api/records path, where a write is a deliberate
	// act, not an echo. Sanitizing is audited for visibility.
	view := s.requestView(req.Token, s.clientIP(r))
	if view.employee {
		// کارمند (v2.40-PORTALMERGE): whole-state POST هیچ‌چیز را عوض
		// نمی‌کند — تیکت‌های خودش فقط از راه /api/records می‌آیند.
		actor := "emp"
		if t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.OperatorID != "" {
			actor = t.OperatorID
		}
		s.audit(actor, "state.emp-neutralized", "whole-state POST ignored for employee")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version})
		return
	}
	if !view.full {
		if changed := referenceChangedByNonSup(&req, &s.state); changed != "" {
			actor := "op"
			if t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.OperatorID != "" {
				actor = t.OperatorID
			}
			s.audit(actor, "state.ref-sanitized", "collection="+changed)
		}
	}
	// SEC-v2: merge-on-write — a filtered client does not have the
	// forbidden collections or the national IDs, so saving its body
	// verbatim would wipe them. Forbidden sets are re-injected from
	// the server (trash/history unioned, netEquip/bookOverrides
	// server-wins) and national IDs of existing records are restored.
	s.mergeStatePostForView(&req, view)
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
	req.Tickets = orEmpty(req.Tickets) /*UNIFIED-v1*/
	req.Servers = orEmpty(req.Servers)
	req.NetEquip = orEmpty(req.NetEquip) /*UNIFIED-v1 item 11*/
	req.Posts = orEmpty(req.Posts)
	req.Roles = orEmpty(req.Roles)
	req.EmploymentTypes = orEmpty(req.EmploymentTypes) /* v2.30-EMPTYPE */
	req.TicketCategories = orEmpty(req.TicketCategories)
	req.TicketPools = orEmpty(req.TicketPools) /* v2.34-REFGATE2: whole-state تا اینجا این سه را کلاً نمی‌نوشت — سیم‌کشی می‌شود تا whole-state سرپرست هم کار کند (و re-inject راهبر معنا داشته باشد) */
	req.RoutingRules = orEmpty(req.RoutingRules)
	req.Absences = orEmpty(req.Absences)
	req.MapPositions = orEmpty(req.MapPositions) /* v2.36-TOPOMAP */
	req.SysRefLists = orEmpty(req.SysRefLists)   /* v2.36-SYSID */
	req.TopoPrefs = orEmpty(req.TopoPrefs)       /* v2.36-TOPOVIEW */
	req.DashPrefs = orEmpty(req.DashPrefs)       /* v2.38-DASHWIDGETS */
	req.SkinPrefs = orEmpty(req.SkinPrefs)       /* v2.39-SKINS */
	req.OrgNamePrefs = orEmpty(req.OrgNamePrefs) /* v2.49-ORGNAME */
	req.OrgLogoPrefs = orEmpty(req.OrgLogoPrefs) /* v2.50-ORGLOGO */
	req.SmtpPrefs = orEmpty(req.SmtpPrefs)       /* v2.57-SMTP */
	req.SmsPrefs = orEmpty(req.SmsPrefs)         /* v2.59-SMS */
	req.AccessTypes = orEmpty(req.AccessTypes)
	req.UserStatuses = orEmpty(req.UserStatuses)
	req.NetEqTypes = orEmpty(req.NetEqTypes)
	req.DeliveryGroups = orEmpty(req.DeliveryGroups)
	req.AssetTags = orEmpty(req.AssetTags)
	req.CannedReplies = orEmpty(req.CannedReplies)
	req.LoginLog = orEmpty(req.LoginLog)
	req.AccessReviews = orEmpty(req.AccessReviews)
	req.Trash = orEmpty(req.Trash)                 /*UNIFIED-v1 item 12.1*/
	req.Projects = orEmpty(req.Projects)           /*v2.3: Mizito*/
	req.Tasks = orEmpty(req.Tasks)                 /*v2.3: Mizito*/
	req.TaskTemplates = orEmpty(req.TaskTemplates) /*v2.4: Mizito — task templates*/
	req.Departments = orEmpty(req.Departments)     /*v2.20-DEPT*/
	s.state.Entries = req.Entries
	s.state.Lessons = req.Lessons
	s.state.Deliveries = req.Deliveries
	s.state.Users = req.Users /*USER-ACCESS-v1*/
	s.state.Stats = req.Stats
	s.state.History = req.History
	s.state.QuizResults = req.QuizResults
	s.state.BookOverrides = req.BookOverrides
	s.state.Tickets = req.Tickets /*UNIFIED-v1*/
	s.state.Servers = req.Servers
	s.state.NetEquip = req.NetEquip /*UNIFIED-v1 item 11*/
	s.state.Posts = req.Posts
	s.state.Roles = req.Roles
	s.state.EmploymentTypes = req.EmploymentTypes /* v2.30-EMPTYPE */
	s.state.TicketCategories = req.TicketCategories
	s.state.TicketPools = req.TicketPools
	s.state.RoutingRules = req.RoutingRules
	s.state.Absences = req.Absences
	s.state.MapPositions = req.MapPositions /* v2.36-TOPOMAP */
	s.state.SysRefLists = req.SysRefLists   /* v2.36-SYSID */
	s.state.TopoPrefs = req.TopoPrefs       /* v2.36-TOPOVIEW */
	s.state.DashPrefs = req.DashPrefs       /* v2.38-DASHWIDGETS */
	s.state.SkinPrefs = req.SkinPrefs       /* v2.39-SKINS */
	s.state.OrgNamePrefs = req.OrgNamePrefs /* v2.49-ORGNAME */
	s.state.OrgLogoPrefs = req.OrgLogoPrefs /* v2.50-ORGLOGO */
	s.state.SmtpPrefs = req.SmtpPrefs       /* v2.57-SMTP */
	s.state.SmsPrefs = req.SmsPrefs         /* v2.59-SMS */
	s.state.AccessTypes = req.AccessTypes
	s.state.UserStatuses = req.UserStatuses
	s.state.NetEqTypes = req.NetEqTypes
	s.state.DeliveryGroups = req.DeliveryGroups
	s.state.AssetTags = req.AssetTags
	s.state.CannedReplies = req.CannedReplies
	s.state.LoginLog = req.LoginLog
	s.state.AccessReviews = req.AccessReviews
	s.state.Trash = req.Trash                 /*UNIFIED-v1 item 12.1*/
	s.state.Projects = req.Projects           /*v2.3: Mizito*/
	s.state.Tasks = req.Tasks                 /*v2.3: Mizito*/
	s.state.TaskTemplates = req.TaskTemplates /*v2.4: Mizito — task templates*/
	s.state.Departments = req.Departments     /*v2.20-DEPT*/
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
	// SEC-AUDIT-M5: a successful whole-state save is logged with the
	// real actor (was "system" for every writer).
	s.audit(s.tokenActor(req.Token, s.clientIP(r)), "state.save", "version="+itoa(s.state.Version))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version})
}

// عدد به رشته (میانبر strconv.Itoa).
// Int to string (strconv.Itoa shortcut).
func itoa(n int) string { return strconv.Itoa(n) }

// handleHistory — POST /api/history {token, history:[...]}.
//
// The change log (history) is NOT a record collection: the client only
// syncs it through whole-state posts, and record sync never carries it,
// so in network mode a successful record save meant the history never
// reached the server and the dashboard showed "no activity yet" after
// every reload. This endpoint closes that gap: the client sends its
// history rows best-effort after a successful record save, and the
// server merges them by row id into state.History (the same list GET
// /api/state returns).
//
//   - Auth: any valid sup/op session token (operators log their own
//     actions too — the supervisor log is fed from here). First-run
//     bootstrap stays open, like the state writes.
//   - Merge: union by row id (stored rows win on duplicates), invalid
//     rows (missing id/ts/action/kind, or an unparseable ts) are
//     dropped, rows are kept newest-first by ts, capped at 300
//     (HISTORY_MAX on the client).
//   - The global state version is NOT bumped: history is append-only
//     metadata, and bumping would 409 whole-state posts that were
//     based on the pre-merge version. Record versions are untouched
//     too (history is not a record collection). Durability comes from
//     the meta-table blob (see persistHistoryLocked in store.go), so
//     merged rows survive a server restart.
//   - Safe to call from an old client that never calls it, and safe to
//     call twice with the same rows (id dedup).
func (s *server) handleHistory(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token   string            `json:"token"`
		History []json.RawMessage `json:"history"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if len(req.History) > 500 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "too many history rows (max 500)"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.stateWriteAllowed(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	merged, added := mergeHistoryRows(s.state.History, req.History)
	s.state.History = merged
	if err := s.persistHistoryLocked(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	if added > 0 {
		s.audit("system", "history.merge", "added="+itoa(added)+" total="+itoa(len(merged)))
	}
	// NOTE: version is intentionally unchanged — see the comment above.
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "added": added, "total": len(merged), "version": s.state.Version})
}

// اگر لیست nil است لیست خالی برمی‌گرداند.
// Returns an empty list when the input is nil.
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

// تقسیم صحیح جلالی (کمکی تقویم).
// Jalali calendar integer division helper.
func jalDiv(a, b int) int { return a / b }

// باقی‌مانده جلالی (کمکی تقویم).
// Jalali calendar modulo helper.
func jalMod(a, b int) int { return a - (a/b)*b }

type jalCalRes struct{ leap, gy, march int }

// محاسبه کبیسه و آغاز سال جلالی (الگوریتم بیرجندی).
// Jalali leap-year and year-start calculation (Birashk algorithm).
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

// تبدیل تاریخ میلادی به شماره روز ژولینی.
// Converts a Gregorian date to a Julian day number.
func jalG2d(gy, gm, gd int) int {
	d := jalDiv((gy+jalDiv(gm-8, 6)+100100)*1461, 4) +
		jalDiv(153*jalMod(gm+9, 12)+2, 5) + gd - 34840408
	d = d - jalDiv(jalDiv(gy+100100+jalDiv(gm-8, 6), 100)*3, 4) + 752
	return d
}

// تبدیل شماره روز ژولینی به تاریخ میلادی.
// Converts a Julian day number to a Gregorian date.
func jalD2g(jdn int) (gy, gm, gd int) {
	j := 4*jdn + 139361631
	j = j + jalDiv(jalDiv(4*jdn+183187720, 146097)*3, 4)*4 - 3908
	i := jalDiv(jalMod(j, 1461), 4)*5 + 308
	gd = jalDiv(jalMod(i, 153), 5) + 1
	gm = jalMod(jalDiv(i, 153), 12) + 1
	gy = jalDiv(j, 1461) - 100100 + jalDiv(8-gm, 6)
	return gy, gm, gd
}

// تبدیل تاریخ جلالی به شماره روز ژولینی.
// Converts a Jalali date to a Julian day number.
func jalJ2d(jy, jm, jd int) int {
	r := jalCal(jy)
	return jalG2d(r.gy, 3, r.march) + (jm-1)*31 - jalDiv(jm, 7)*(jm-7) + jd - 1
}

// تبدیل شماره روز ژولینی به تاریخ جلالی.
// Converts a Julian day number to a Jalali date.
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

// تبدیل میلادی به جلالی.
// Converts Gregorian to Jalali.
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

// اسکیپ سلول CSV (نقل‌قول و کاما).
// Escapes one CSV cell (quotes and commas).
func csvCell(v string) string {
	if strings.ContainsAny(v, ",\"\r\n") {
		return "\"" + strings.ReplaceAll(v, "\"", "\"\"") + "\""
	}
	return v
}

// ساخت CSV با BOM تا اکسل فارسی را درست نشان دهد.
// Builds a CSV with a BOM so Excel shows Persian correctly.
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

// اسکیپ XML (برای XLSX).
// Escapes XML (for XLSX).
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

// شماره ستون به حرف اکسل (۰→A).
// Column index to Excel letter (0->A).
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

// هندلر خروجی CSV/XLSX (فقط سرپرست).
// Handler: CSV/XLSX export (supervisor only).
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
	if t, ok := s.adminTokenValid(tok, "session", s.clientIP(r)); !ok || t.Level != "sup" {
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

// هندلر ریشه: سرو فایل HTML اصلی، بقیه مسیرها 404.
// Handler: root - serves the main HTML, other paths 404.
func (s *server) handleRoot(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	p := ""
	var data []byte
	for _, name := range []string{"index.html", "app.html", "built-v2.html"} {
		if b, err := os.ReadFile(filepath.Join(s.dir, name)); err == nil && len(b) > 0 {
			p = name
			data = b
			break
		}
	}
	if p == "" {
		http.Error(w, "app html not found next to kb-server.exe — put app.html (a copy of built-v2.html) here", http.StatusNotFound)
		return
	}
	_ = p
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	/* v2.21-LIVE (item 16): the app page is always fresh — never cache it,
	   so no one ever needs to clear the browser cache after an update. */
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")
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
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Salt             string   `json:"salt"`
	Hash             string   `json:"hash"`
	MustChange       bool     `json:"mustChange"`
	Username         string   `json:"username"`         /*UNIFIED-v1: login username (defaults to Name)*/
	RoleID           string   `json:"roleId"`           /*UNIFIED-v1: role id from the roles list*/
	Scopes           []string `json:"scopes"`           /*UNIFIED-v1: unit names this admin may see; empty = all*/
	ServerScope      []string `json:"serverScope"`      /*SEC-v2b: server ids a role-sw expert may see; empty = all servers. Decoded like Scopes, so roster/add and roster/sync both carry it — but a roster/sync push from a client that does not know the field wipes it (see security-server-notes.md §9).*/
	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys (a01-a17) this expert is responsible for; empty = none. Multi-select in the roster editor; ابلاغ tickets route by this, never by personal name.*/
	AdLinked         bool     `json:"adLinked"`         /*v2.13-AD-ROSTER: login via AD/SSO only; the stored hash is a random unusable value, never a password.*/
	Disabled         bool     `json:"disabled"`         /*v2.13-TEST-OP: the supervisor can deactivate an operator without deleting it; verify refuses disabled accounts.*/
	Test             bool     `json:"test"`             /*v2.13-TEST-OP: seeded test operator; server-pinned (roster/sync cannot wipe it).*/
	AllowKeyEdit     bool     `json:"allowKeyEdit"`     /*v2.17-KEY-LOCK: supervisor-granted permission to change key identity/ابلاغ fields (nationalId, firstName, lastName, post, unit, ou, office) on existing user records; default false. Only the supervisor sets it (roster/sync is sup-only).*/
	AllowAblagh      bool     `json:"allowAblagh"`      /*v2.19-ABLGH-GATE: supervisor-granted permission to register an ابلاغ (manual form + POST /api/ablagh + AI ablagh.create); default false. Only the supervisor sets it (roster/sync is sup-only).*/
	DepartmentID     string   `json:"departmentId"`     /*v2.20-DEPT: اداره زیرمجموعه سازمان فناوری اطلاعات که این راهبر/کارشناس در آن کار می‌کند؛ خالی = بدون اداره. Only the supervisor sets it (roster/sync is sup-only).*/
	PermGrant        []string `json:"permGrant"`        /*v2.20-DEPT-PERMS: fine-grained permissions granted to this operator beyond the role default (e.g. projects.create for a role-sw); empty = none. Only the supervisor sets it.*/
	PermDeny         []string `json:"permDeny"`         /*v2.20-DEPT-PERMS: fine-grained permissions denied for this operator despite the role default (e.g. servers.manage); deny wins. Only the supervisor sets it.*/
}

type adminCreds struct {
	Sup           adminPwCreds       `json:"sup"`
	ADKeySeed     string             `json:"adKeySeed"` /*v2: stable hex seed for the AD service-password key (decoupled from the supervisor hash, so the bcrypt migration cannot orphan AD credentials)*/
	BackupKey     string             `json:"backupKey"` /*SEC-AUDIT-H4: stable random hex key for backup encryption (decoupled from the supervisor hash, so changing the supervisor password cannot orphan old backups)*/
	AuditKey      string             `json:"auditKey"`  /*SEC-AUDIT-M3: stable random hex key for the HMAC of the audit-log hash chain*/
	AD            adSettings         `json:"ad"`        /*UNIFIED-v1 item 9: AD/LDAP settings (service password AES-GCM encrypted)*/
	Roster        []adminRosterEntry `json:"roster"`
	RosterVersion int                `json:"rosterVersion"`
	CreatedAt     string             `json:"createdAt"`
}

type adminToken struct {
	Expires time.Time
	Kind    string // "session" | "reset"
	Level   string // "sup" (session tokens)
	Which   string // "sup" (reset tokens)
	IP      string // v2: IP the token was issued to ("" = unbound, pre-v2/test tokens)
	RoleID  string // SEC-v2: roster RoleID of an operator token ("role-op"/"role-sw"/"role-net"/"role-admin"); "" for sup tokens and legacy entries
	// SEC-v2b: identity/scope of an operator token, for per-record
	// filtering (tickets by assignee, servers by scope).
	OperatorID  string
	ServerScope []string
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

// v2.21-LIVE: نسخه اپ که سرور سرو می‌کند — در پاسخ /api/health برمی‌گردد تا
// کلاینت بفهمد نسخه تازه‌ای روی سرور آماده است (آیتم ۱۶). با هر بامپ نسخه
// این ثابت هم با رشته‌های نسخه در قالب بالا می‌رود.
const appVersion = "3.90" /*v2.40*/

// آیا رشته hex معتبر با طول زوج است.
// Whether a string is valid even-length hex.
func isHex(s string) bool {
	if len(s) == 0 || len(s)%2 != 0 {
		return false
	}
	_, err := hex.DecodeString(s)
	return err == nil
}

// اعتبارسنجی اعتبار رمز (هش ۶۴ نویسه‌ای + نمک hex).
// Validates password credentials (64-char hash + hex salt).
func validPwCreds(c adminPwCreds) bool {
	// SHA-256 hex is 64 chars; salt is hex from the client (16 bytes = 32 chars).
	return isHex(c.Salt) && len(c.Salt) >= 16 && len(c.Hash) == 64 && isHex(c.Hash) &&
		(c.RecoveryHash == "" || (len(c.RecoveryHash) == 64 && isHex(c.RecoveryHash)))
}

// اعتبارسنجی ورودی roster اپراتورها.
// Validates a roster entry for operators.
func validRosterEntry(e adminRosterEntry) bool {
	if !(strings.TrimSpace(e.ID) != "" && len(e.ID) <= 64 && strings.TrimSpace(e.Name) != "" && len(e.Name) <= 100 &&
		// (G11): the hash may be a bcrypt-stored server credential —
		// handleAdminRosterSync fills empty pushed hashes from its own
		// stored entry, and the stored form is bcrypt (see storePasswordHash),
		// not 64-hex. Rejecting it made every roster push that carried a
		// server-stored entry fail with 400, so renames and removals never
		// reached the server (v212 driver V212-18/21).
		isHex(e.Salt) && len(e.Salt) >= 16 && ((len(e.Hash) == 64 && isHex(e.Hash)) || bcryptStored(e.Hash))) {
		return false
	}
	if len(e.Username) > 100 || len(e.RoleID) > 64 {
		return false
	}
	for _, sc := range e.Scopes {
		if len(sc) > 100 {
			return false
		}
	}
	if len(e.ServerScope) > 200 {
		return false
	}
	if len(e.Responsibilities) > 17 {
		return false
	}
	for _, k := range e.Responsibilities {
		if !ablaghValidKey(k) {
			return false
		}
	}
	for _, sv := range e.ServerScope {
		if len(sv) > 100 {
			return false
		}
	}
	if len(e.DepartmentID) > 64 { /*v2.20-DEPT*/
		return false
	}
	if len(e.PermGrant) > 8 || len(e.PermDeny) > 8 { /*v2.20-DEPT-PERMS*/
		return false
	}
	for _, k := range e.PermGrant {
		if !validPermKey(k) {
			return false
		}
	}
	for _, k := range e.PermDeny {
		if !validPermKey(k) {
			return false
		}
	}
	return true
} /*UNIFIED-v1: username/role/scopes validated (username may be empty on old entries; the client migrates it). ID is an opaque key, not hex-only. Salt/hash stay strict.*/

// خواندن admin.json (رمزهای سرپرست/اپراتورها).
// Loads admin.json (supervisor/operator passwords).
func (s *server) loadAdmin() {
	data, err := os.ReadFile(s.adminPath)
	var a adminCreds
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("warning: cannot read %s: %v (no admin passwords)", s.adminPath, err)
			return
		}
		// v2.13-TEST-OP: a fresh server has no admin.json yet — fall through
		// with an empty adminCreds so the keys and the seeded test operator
		// are created and persisted on first boot. The old early return here
		// made the seed one restart late (the file was only created by the
		// supervisor setup, after the seed had already been skipped).
	} else if err := json.Unmarshal(data, &a); err != nil {
		log.Printf("warning: %s is corrupt (%v); admin passwords ignored", s.adminPath, err)
		return
	}
	if a.Roster == nil {
		a.Roster = []adminRosterEntry{}
	}
	// v2 migration: pre-v2 AD ciphertexts were keyed by the supervisor
	// hash. Preserve that key material as the stable seed so existing AD
	// credentials keep decrypting after the bcrypt migration.
	if a.ADKeySeed == "" && a.AD.EncPassword != "" && a.Sup.Hash != "" && a.Sup.Salt != "" {
		if key, err := adKey(a.Sup.Hash, a.Sup.Salt); err == nil {
			a.ADKeySeed = hex.EncodeToString(key)
		}
	}
	// SEC-AUDIT-H4/M3: stable random keys for backup encryption and the
	// audit-log HMAC. Generated once on first load and persisted, so they
	// survive restarts and supervisor-password changes.
	keysNew := false
	if a.BackupKey == "" {
		if k, err := newHexKey(); err == nil {
			a.BackupKey = k
			keysNew = true
		}
	}
	if a.AuditKey == "" {
		if k, err := newHexKey(); err == nil {
			a.AuditKey = k
			keysNew = true
		}
	}
	// v2.25-REALISTIC-ROSTER (item 21): no test operator is seeded
	// anymore — the roster comes from the realistic seed (national-ID
	// usernames) pushed by the client on first sync.
	s.admin = a
	if (a.ADKeySeed != "" && a.AD.EncPassword != "") || keysNew {
		// Persist the derived seed so later boots do not depend on the
		// (possibly bcrypt-migrated) supervisor hash.
		_ = s.saveAdminLocked()
	}
	log.Printf("admin passwords loaded (supervisor: %v, roster: %d admins)", a.Sup.Hash != "", len(a.Roster))
}

// ذخیره admin.json با دسترسی 0600 (فراخواننده قفل را دارد).
// Saves admin.json with 0600 perms (caller holds the lock).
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

// توکن تصادفی ۱۶ بایتی (hex).
// A random 16-byte token (hex).
func newToken() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// issueSessionToken mints a random session token and stores it with the
// configured session timeout. Every login path issues through this helper
// — local supervisor (verify), operator (verify-operator), AD (verify-ad)
// and Kerberos (verify-negotiate), roster path and employee fallback
// alike — so the claims (Kind/Level/RoleID/OperatorID/ServerScope/IP)
// and the expiry (now + getSessionTimeoutMin(), default 30 min) of
// session tokens stay identical everywhere. The reset token
// (Kind "reset", adminResetMin) is NOT a session token and keeps its own
// issuance. /*v2.88-AUTH-TOKEN-HELPER*/
func (s *server) issueSessionToken(level, ip, roleID, operatorID string, serverScope []string) (string, error) {
	tok, err := newToken()
	if err != nil {
		return "", err
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: level, IP: ip, RoleID: roleID, OperatorID: operatorID, ServerScope: serverScope}
	return tok, nil
}

// آی‌پی کلاینت از RemoteAddr.
// Client IP from RemoteAddr.
func (s *server) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// newHexKey returns 32 random bytes as hex (SEC-AUDIT-H4/M3: stable
// server keys for backup encryption and the audit-log HMAC).
func newHexKey() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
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

// ثبت تلاش ناموفق ورود از یک IP (قفل بعد از ۵ خطا).
// Records a failed login from an IP (lockout after 5 failures).
func (s *server) adminFailNote(ip string) {
	f := s.adminFails[ip]
	f.count++
	if f.count >= adminMaxFails {
		f.until = time.Now().Add(adminLockoutSecs * time.Second)
		f.count = 0
	}
	s.adminFails[ip] = f
}

// پاک‌کردن شمارنده خطای یک IP بعد از ورود موفق.
// Clears an IP's failure counter after a successful login.
func (s *server) adminFailReset(ip string) {
	delete(s.adminFails, ip)
}

// اعتبارسنجی توکن نشست (نوع، انقضا، IP).
// Validates a session token (kind, expiry, IP).
func (s *server) adminTokenValid(tok, kind, ip string) (adminToken, bool) {
	t, ok := s.adminTokens[tok]
	if !ok || t.Kind != kind || time.Now().After(t.Expires) {
		return adminToken{}, false
	}
	// v2 (CC6.6): a token bound to an IP only works from that IP.
	// Tokens without an IP (pre-v2, tests) stay unbound.
	if t.IP != "" && ip != "" && t.IP != ip {
		return adminToken{}, false
	}
	return t, true
}

// stateWriteAllowed: a valid sup/op session token, or the first-run
// bootstrap (empty server, no supervisor password yet).
func (s *server) stateWriteAllowed(tok, ip string) bool {
	if tok != "" {
		if t, ok := s.adminTokenValid(tok, "session", ip); ok && (t.Level == "sup" || t.Level == "op") {
			return true
		}
	}
	return s.state.Version == 0 && s.admin.Sup.Hash == "" && isLoopbackIP(ip)
}

// supervisorAuthed: a supervisor session token or the current supervisor
// password hash. Used by every roster-management endpoint and by the
// supervisor password change.
func (s *server) supervisorAuthed(token, currentHash, ip string) bool {
	if token != "" {
		if t, ok := s.adminTokenValid(token, "session", ip); ok && t.Level == "sup" {
			return true
		}
	}
	// v2: bcrypt-aware compare (stored hash may be bcrypt now).
	if currentHash != "" && s.admin.Sup.Hash != "" && hashMatch(s.admin.Sup.Hash, currentHash) {
		return true
	}
	return false
}

// نوشتن خطای JSON برای اندپوینت‌های مدیریتی.
// Writes a JSON error for admin endpoints.
func writeAdminErr(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

// v2.90-AUTH-LOCKOUT: one lockout contract for every login path — HTTP
// 429 + {ok:false, code:"locked", error, messageFa, fallback:false}.
// Before v2.90 the local logins (verify / verify-operator) answered 429
// with a bare English {"error":...} while AD/Kerberos answered 200 with
// {ok:false, code:"ad_locked", messageFa} — the client had no single
// shape to recognise. The Persian message is what the login dialog
// shows; fallback:false means "do not fall back to the local password"
// (a locked-out IP is locked out on every path). The 5-failures /
// 60-seconds rule, the local break-glass login and recover/setup keep
// their own behaviour (recover/setup is piece C, next cycle).
func writeLockoutErr(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusTooManyRequests)
	json.NewEncoder(w).Encode(map[string]any{
		"ok": false, "code": "locked",
		"error":     "too many wrong tries; wait 60 seconds",
		"messageFa": "تلاش‌های ناموفق زیاد است؛ ۶۰ ثانیه صبر کنید.",
		"fallback":  false,
	})
}

// rosterPublic is the safe, public view of a roster entry: no salt/hash.
type rosterPublic struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	MustChange       bool     `json:"mustChange"`
	Username         string   `json:"username"` /*UNIFIED-v1*/
	RoleID           string   `json:"roleId"`
	Scopes           []string `json:"scopes"`
	ServerScope      []string `json:"serverScope"`      /*SEC-v2b: so a client can round-trip it in roster/sync instead of wiping it*/
	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys this expert is responsible for*/
	AdLinked         bool     `json:"adLinked"`
	Disabled         bool     `json:"disabled"`
	Test             bool     `json:"test"`
	AllowKeyEdit     bool     `json:"allowKeyEdit"` /*v2.17-KEY-LOCK: round-trips in roster/sync like ServerScope*/
	AllowAblagh      bool     `json:"allowAblagh"`  /*v2.19-ABLGH-GATE: round-trips in roster/sync like AllowKeyEdit*/
	DepartmentID     string   `json:"departmentId"` /*v2.20-DEPT: round-trips in roster/sync like ServerScope*/
	PermGrant        []string `json:"permGrant"`    /*v2.20-DEPT-PERMS: round-trips in roster/sync like AllowKeyEdit*/
	PermDeny         []string `json:"permDeny"`     /*v2.20-DEPT-PERMS: round-trips in roster/sync like AllowKeyEdit*/
} // v2.7-ABLIGH

// هندلر وضعیت مدیریت (بدون افشای roster — L1).
// Handler: admin status (never leaks the roster - L1).
func (s *server) handleAdminStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// L1-v2.4.3: the roster (operator names) is NOT returned here anymore.
	// Unauthenticated callers only learn whether a supervisor password and a
	// recovery code exist, plus the roster version (a bare number). The
	// roster itself moved to GET /api/admin/roster (session token required).
	s.mu.RLock()
	defer s.mu.RUnlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"hasSup":        s.admin.Sup.Hash != "",
		"hasRecovery":   s.admin.Sup.RecoveryHash != "",
		"rosterVersion": s.admin.RosterVersion,
	})
}

// L1-v2.4.3: authenticated roster read. Any sup/op session token works —
// every operator needs the roster for assignee lists and scope checks.
// Without a token (or with an expired/foreign one) the names stay hidden.
func (s *server) handleAdminRoster(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	tok := tokenFromRequest(r)
	if _, ok := s.adminTokenValid(tok, "session", s.clientIP(r)); !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	roster := make([]rosterPublic, 0, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities, AdLinked: e.AdLinked, Disabled: e.Disabled, Test: e.Test, AllowKeyEdit: e.AllowKeyEdit, AllowAblagh: e.AllowAblagh, DepartmentID: e.DepartmentID, PermGrant: e.PermGrant, PermDeny: e.PermDeny}) /* v2.17-KEY-LOCK: the public roster must carry the grant or a fresh client loses it on sync — v2.19-ABLGH-GATE: same for allowAblagh — v2.20-DEPT: same for departmentId/permGrant/permDeny */
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"roster":        roster,
		"rosterVersion": s.admin.RosterVersion,
	})
}

// هندلر گرفتن نمک رمز (برای ورود).
// Handler: fetch a password salt (for login).
func (s *server) handleAdminSalt(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Which    string `json:"which"`
		AdminID  string `json:"adminId"`
		Username string `json:"username"` /*L1-v2.4.3: fresh-machine login by username*/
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
	if req.AdminID != "" || req.Username != "" {
		for _, e := range s.admin.Roster {
			// Same match as the client's login dialog: username, or the
			// display name when the entry has no username yet.
			if (req.AdminID != "" && e.ID == req.AdminID) || (req.Username != "" && (e.Username == req.Username || (e.Username == "" && e.Name == req.Username))) {
				writeJSON(w, http.StatusOK, map[string]any{"salt": e.Salt})
				return
			}
		}
	}
	writeAdminErr(w, http.StatusNotFound, "no such admin")
}

// v2.72-SETUP-LOOPBACK (external-audit severe fix #1): /api/admin/setup
// used to accept the supervisor password from any network client, so
// anyone who could reach the server before first setup owned it.
// Now only a loopback client may set it — the normal first-setup flow
// runs in the browser on the server machine itself. For a remote first
// setup, start the server once with -setup-token <token> and send the
// same token in the X-Setup-Token header; the token is never stored or
// logged, and the server should be restarted without the flag right
// after. A remote request without a valid token is rejected before any
// credential check, so it leaks nothing about the setup state.
func (s *server) setupAllowed(r *http.Request) bool {
	if ip := net.ParseIP(s.clientIP(r)); ip != nil && ip.IsLoopback() {
		return true
	}
	return s.setupToken != "" && r.Header.Get("X-Setup-Token") == s.setupToken
}

// هندلر ست‌کردن رمز سرپرست در راه‌اندازی اول.
// Handler: set the supervisor password on first setup.
func (s *server) handleAdminSetup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	if !s.setupAllowed(r) {
		s.audit("system", "admin.setup.denied", "ip="+s.clientIP(r))
		writeAdminErr(w, http.StatusForbidden, "admin setup is only allowed from this machine")
		return
	}
	var req struct {
		Sup *adminPwCreds `json:"sup"`
		// SEC-v2: length attestation for the new password (see
		// checkNewPasswordLength in security.go). Hash-only requests
		// are rejected (v2.73-HASH-ONLY); the client sends pwLen.
		Password string `json:"password"`
		PwLen    *int   `json:"pwLen"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if req.Sup == nil || !validPwCreds(*req.Sup) {
		writeAdminErr(w, http.StatusBadRequest, "invalid supervisor credentials")
		return
	}
	// SEC-v2: server-side minimum password length (10 characters).
	if h, msg := checkNewPasswordLength(req.Password, req.PwLen, req.Sup.Salt, req.Sup.Hash); msg != "" {
		writeAdminErr(w, http.StatusBadRequest, msg)
		return
	} else {
		req.Sup.Hash = h
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.admin.Sup.Hash != "" {
		writeAdminErr(w, http.StatusForbidden, "supervisor password already set")
		return
	}
	// v2 (CC6.4): bcrypt the client hash before storing it.
	bh, err := storePasswordHash(req.Sup.Hash)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot store password")
		return
	}
	req.Sup.Hash = bh
	s.admin.Sup = *req.Sup
	if s.admin.CreatedAt == "" {
		s.admin.CreatedAt = time.Now().Format(time.RFC3339)
	}
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	s.audit("system", "admin.setup", "supervisor password set")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}

// هندلر ورود سرپرست.
// Handler: supervisor login.
func (s *server) handleAdminVerify(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeLockoutErr(w) /* v2.90-AUTH-LOCKOUT */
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
		if s.metrics != nil {
			atomic.AddInt64(&s.metrics.authFails, 1)
		}
		s.audit("system", "auth.fail", "ip="+ip+" kind=sup")
		writeAdminErr(w, http.StatusUnauthorized, "wrong password")
		return
	}
	// v2 (CC6.4): transparent bcrypt upgrade of a legacy SHA-256 row.
	if _, needsUpgrade := verifyStoredPassword(s.admin.Sup.Hash, req.Hash); needsUpgrade {
		if bh, err := storePasswordHash(req.Hash); err == nil {
			s.admin.Sup.Hash = bh
			_ = s.saveAdminLocked()
		}
	}
	s.adminFailReset(ip)
	s.audit("sup", "auth.ok", "ip="+ip)
	tok, err := s.issueSessionToken("sup", ip, "", "", nil)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "token": tok, "level": "sup"})
}

// هندلر ورود اپراتور.
// Handler: operator login.
func (s *server) handleAdminVerifyOperator(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeLockoutErr(w) /* v2.90-AUTH-LOCKOUT */
		return
	}
	var req struct {
		AdminID  string `json:"adminId"`
		Username string `json:"username"` /*L1-v2.4.3: fresh-machine login by username*/
		Hash     string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		// Same match as the client's login dialog: id, else username,
		// else the display name when the entry has no username yet.
		if (req.AdminID != "" && s.admin.Roster[i].ID == req.AdminID) || (req.AdminID == "" && req.Username != "" && (s.admin.Roster[i].Username == req.Username || (s.admin.Roster[i].Username == "" && s.admin.Roster[i].Name == req.Username))) {
			entry = &s.admin.Roster[i]
			break
		}
	}
	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	// v2.13-AD-ROSTER / v2.13-TEST-OP: a disabled account never verifies, and
	// an AD-linked account never verifies with a stored password — it must
	// come through SSO (verify-ad). Checked before the hash, so no password
	// can open either kind of account.
	if entry.Disabled {
		writeAdminErr(w, http.StatusForbidden, "account disabled")
		return
	}
	if entry.AdLinked {
		writeAdminErr(w, http.StatusForbidden, "ad-only")
		return
	}
	if !hashMatch(entry.Hash, req.Hash) {
		s.adminFailNote(ip)
		if s.metrics != nil {
			atomic.AddInt64(&s.metrics.authFails, 1)
		}
		s.audit("system", "auth.fail", "ip="+ip+" kind=op admin="+req.AdminID+req.Username)
		writeAdminErr(w, http.StatusUnauthorized, "wrong password")
		return
	}
	if _, needsUpgrade := verifyStoredPassword(entry.Hash, req.Hash); needsUpgrade {
		if bh, err := storePasswordHash(req.Hash); err == nil {
			entry.Hash = bh
			_ = s.saveAdminLocked()
		}
	}
	s.adminFailReset(ip)
	s.audit("op:"+entry.Name, "auth.ok", "ip="+ip)
	// SEC-v2: the session token carries the roster RoleID so reads and
	// writes can be filtered by role server-side (see roles.go).
	// SEC-v2b: it also carries the roster id and serverScope, for
	// per-record filtering (tickets by assignee, servers by scope).
	tok, err := s.issueSessionToken("op", ip, entry.RoleID, entry.ID, entry.ServerScope)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	// L1-v2.4.3: the session identity rides along so a fresh client can
	// unlock (role/scopes/serverScope) without a local roster entry.
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok, "roleId": entry.RoleID, "scopes": entry.Scopes, "serverScope": entry.ServerScope, "accountId": entry.ID, "allowKeyEdit": entry.AllowKeyEdit, "allowAblagh": entry.AllowAblagh, "departmentId": entry.DepartmentID, "permGrant": entry.PermGrant, "permDeny": entry.PermDeny}) /* v2.19-ABLGH-GATE: fresh clients learn the grant at login, like allowKeyEdit — v2.20-DEPT: same for departmentId/permGrant/permDeny */
}

// هندلر تغییر رمز سرپرست.
// Handler: change the supervisor password.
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
		// SEC-v2: length attestation for the new password (see
		// checkNewPasswordLength in security.go).
		Password string `json:"password"`
		PwLen    *int   `json:"pwLen"`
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
	if s.supervisorAuthed(req.Token, req.CurrentHash, s.clientIP(r)) {
		authorized = true
	}
	if !authorized && req.ResetToken != "" {
		if t, ok := s.adminTokenValid(req.ResetToken, "reset", ""); ok && t.Which == "sup" {
			authorized = true
			resetUsed = true
		}
	}
	if !authorized {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	if req.Hash != "" {
		// SEC-v2: server-side minimum password length (10 characters).
		// Runs before the hash is validated/stored; a plaintext
		// "password" is verified against the hash when both are sent.
		if h, msg := checkNewPasswordLength(req.Password, req.PwLen, req.Salt, req.Hash); msg != "" {
			writeAdminErr(w, http.StatusBadRequest, msg)
			return
		} else {
			req.Hash = h
		}
		if req.Salt == "" || !validPwCreds(adminPwCreds{Salt: req.Salt, Hash: req.Hash, RecoveryHash: req.RecoveryHash}) {
			writeAdminErr(w, http.StatusBadRequest, "invalid credentials")
			return
		}
		oldSupHash := s.admin.Sup.Hash /*UNIFIED-v1 item 9: AD service password re-encrypt */
		bh, err := storePasswordHash(req.Hash)
		if err != nil {
			writeAdminErr(w, http.StatusInternalServerError, "cannot store password")
			return
		}
		s.admin.Sup.Salt = req.Salt
		s.admin.Sup.Hash = bh
		s.adReencryptForNewSupHash(oldSupHash, req.Hash)
		s.audit("sup", "admin.change-password", "supervisor password changed")
		// SEC-AUDIT-H5: a stolen session token must not survive a password
		// change — revoke every session token now.
		for tok := range s.adminTokens {
			delete(s.adminTokens, tok)
		}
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

// هندلر تغییر رمز اپراتور.
// Handler: change an operator password.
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
		// SEC-v2: length attestation for the new password (see
		// checkNewPasswordLength in security.go).
		Password string `json:"password"`
		PwLen    *int   `json:"pwLen"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// SEC-v2: server-side minimum password length (10 characters).
	if h, msg := checkNewPasswordLength(req.Password, req.PwLen, req.Salt, req.Hash); msg != "" {
		writeAdminErr(w, http.StatusBadRequest, msg)
		return
	} else {
		req.Hash = h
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
	bh, err := storePasswordHash(req.Hash)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot store password")
		return
	}
	entry.Salt = req.Salt
	entry.Hash = bh
	entry.MustChange = false
	s.admin.RosterVersion++
	s.audit("op:"+entry.Name, "admin.change-operator-password", "operator changed own password")
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	resp := map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion}
	// SEC-v2: the re-issued session token carries the RoleID.
	// SEC-v2b: and the roster id + serverScope (see roles.go).
	if tok, err := s.issueSessionToken("op", s.clientIP(r), entry.RoleID, entry.ID, entry.ServerScope); err == nil {
		resp["token"] = tok
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

// هندلر بازیابی رمز با کد بازیابی.
// Handler: recover a password with the recovery code.
func (s *server) handleAdminRecover(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.adminFailCheck(ip) {
		writeLockoutErr(w) /* v2.91-AUTH-RECOVER: recover shares the unified lockout contract (v2.90) — same 429 JSON shape as every login path */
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
		if s.metrics != nil {
			atomic.AddInt64(&s.metrics.authFails, 1)
		}
		s.audit("system", "auth.fail", "ip="+ip+" kind=recover")
		writeAdminErr(w, http.StatusUnauthorized, "wrong recovery code")
		return
	}
	s.adminFailReset(ip)
	s.audit("sup", "auth.recover", "ip="+ip)
	tok, err := newToken()
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot issue token")
		return
	}
	s.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminResetMin * time.Minute), Kind: "reset", Which: "sup"}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "resetToken": tok})
}

// هندلر افزودن اپراتور به roster.
// Handler: add an operator to the roster.
func (s *server) handleAdminRosterAdd(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string           `json:"token"`
		Entry adminRosterEntry `json:"entry"`
		// SEC-v2: length attestation for the new admin's password.
		Password string `json:"password"`
		PwLen    *int   `json:"pwLen"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// SEC-v2: server-side minimum password length (10 characters).
	// v2.73-HASH-ONLY: hash-only requests are rejected — except an
	// AD-linked entry, whose stored hash is a random unusable value
	// (login via AD/SSO only, never a password), so there is no
	// password length to attest.
	if !req.Entry.AdLinked {
		if h, msg := checkNewPasswordLength(req.Password, req.PwLen, req.Entry.Salt, req.Entry.Hash); msg != "" {
			writeAdminErr(w, http.StatusBadRequest, msg)
			return
		} else {
			req.Entry.Hash = h
		}
	}
	if !validRosterEntry(req.Entry) {
		writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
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
		if req.Entry.Username != "" && e.Username == req.Entry.Username {
			writeAdminErr(w, http.StatusConflict, "username already exists") /*UNIFIED-v1*/
			return
		}
	}
	bh, err := storePasswordHash(req.Entry.Hash)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot store password")
		return
	}
	req.Entry.Hash = bh
	s.admin.Roster = append(s.admin.Roster, req.Entry)
	s.admin.RosterVersion++
	s.audit("sup", "roster.add", "admin="+req.Entry.Name+" id="+req.Entry.ID)
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

// هندلر حذف اپراتور از roster.
// Handler: remove an operator from the roster.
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
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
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
	s.audit("sup", "roster.remove", "admin="+req.AdminID)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

// هندلر بازنشانی رمز اپراتور.
// Handler: reset an operator password.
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
		// SEC-v2: length attestation for the reset password.
		Password string `json:"password"`
		PwLen    *int   `json:"pwLen"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// SEC-v2: server-side minimum password length (10 characters).
	if h, msg := checkNewPasswordLength(req.Password, req.PwLen, req.Salt, req.Hash); msg != "" {
		writeAdminErr(w, http.StatusBadRequest, msg)
		return
	} else {
		req.Hash = h
	}
	if req.Salt == "" || req.Hash == "" || !validPwCreds(adminPwCreds{Salt: req.Salt, Hash: req.Hash}) {
		writeAdminErr(w, http.StatusBadRequest, "invalid credentials")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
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
	bh, err := storePasswordHash(req.Hash)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot store password")
		return
	}
	entry.Salt = req.Salt
	entry.Hash = bh
	entry.MustChange = true
	s.admin.RosterVersion++
	s.audit("sup", "roster.reset", "admin="+entry.Name+" id="+entry.ID+" (temporary password, must change)")
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

// هندلر همگام‌سازی roster (از کلاینت).
// Handler: sync the roster (from the client).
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
	// v2.24-ROSTER-LOCK: bcrypt the pushed passwords BEFORE taking
	// the global lock. storePasswordHash costs ~250ms per entry
	// (cost 10); a 14-entry pilot rebuild held s.mu for ~7s, so
	// every other request queued behind it and the client's 6s
	// fetch timeout fired a sticky "server unavailable" dialog
	// (v224 driver, twice). Hashing only reads the request body.
	// v2.24-ROSTER-SYNC-SPEED: hash in parallel — the sequential
	// loop took ~8s for the 33-entry demo roster, past the client's
	// 4s sync timeout, so a supervisor save looked like it failed
	// and roster reads during the sync saw stale data (first v224
	// battery: v29/v210/v211/v212 + V220-24). Writes go to disjoint
	// slice elements, so they are safe across workers.
	{
		jobs := make(chan int)
		var wg sync.WaitGroup
		workers := runtime.NumCPU()
		if workers < 1 {
			workers = 1
		}
		for w := 0; w < workers; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for i := range jobs {
					if bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {
						req.Roster[i].Hash = bh
					}
				}
			}()
		}
		for i := range req.Roster {
			if !bcryptStored(req.Roster[i].Hash) {
				jobs <- i
			}
		}
		close(jobs)
		wg.Wait()
	}
	// v2.24-ROSTER-LOCK: bcrypt the pushed passwords BEFORE taking
	// the global lock. storePasswordHash costs ~250ms per entry
	// (cost 10); a 14-entry pilot rebuild held s.mu for ~7s, so
	// every other request queued behind it and the client's 6s
	// fetch timeout fired a sticky "server unavailable" dialog
	// (v224 driver, twice). Hashing only reads the request body.
	for i := range req.Roster {
		if !bcryptStored(req.Roster[i].Hash) {
			if bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {
				req.Roster[i].Hash = bh
			}
		}
	}
	if req.Roster == nil {
		req.Roster = []adminRosterEntry{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	// v2.13-TEST-OP: entries the server already has keep their stored
	// salt/hash — the client never sees hashes (rosterPublic omits them), so
	// a server-seeded entry (test operator) would otherwise fail validation
	// with empty credentials and break the whole sync. Validation moved
	// inside the lock (after auth) for the same reason; unauthenticated
	// callers no longer learn whether an entry is invalid.
	byID := make(map[string]adminRosterEntry, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		byID[e.ID] = e
	}
	for i := range req.Roster {
		if srv, ok := byID[req.Roster[i].ID]; ok {
			if req.Roster[i].Salt == "" {
				req.Roster[i].Salt = srv.Salt
			}
			if req.Roster[i].Hash == "" {
				req.Roster[i].Hash = srv.Hash
			}
		}
	}
	for _, e := range req.Roster {
		if !validRosterEntry(e) {
			writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
			return
		}
	}
	if req.RosterVersion <= s.admin.RosterVersion {
		// Stale push: keep the server roster.
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion, "stale": true})
		return
	}
	// (v2.24-ROSTER-LOCK: the bcrypt loop moved above s.mu.Lock().)
	// v2.25-REALISTIC-ROSTER: no server pin anymore — a push fully replaces
	// the server roster (the seeded test operator is gone).
	s.admin.Roster = req.Roster
	s.admin.RosterVersion = req.RosterVersion
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	s.audit("sup", "roster.sync", "roster pushed from client")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion})
}

/*
UNIFIED-v1: live server monitoring — TCP availability probe.

	The client polls this for each registered server (host:port) and stores
	the result on the server record. LAN-trusted like /api/state: when a
	supervisor password exists, a valid sup/op session token is required;
	on a fresh server without any supervisor, the probe is open (same rule
	as the first-run state bootstrap). No agent on the target machine.
*/
// هندلر بررسی سرور/سامانه (ping/HTTP).
// Handler: check a server/system (ping/HTTP).
func (s *server) handleServerCheck(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Host  string `json:"host"`
		Port  int    `json:"port"`
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	host := strings.TrimSpace(req.Host)
	host = strings.TrimPrefix(host, "http://")
	host = strings.TrimPrefix(host, "https://")
	if i := strings.Index(host, "/"); i >= 0 {
		host = host[:i]
	}
	if i := strings.LastIndex(host, ":"); i >= 0 {
		// A port embedded in the host wins over the separate field.
		if p, err := strconv.Atoi(host[i+1:]); err == nil && p >= 1 && p <= 65535 {
			req.Port = p
		}
		host = host[:i]
	}
	if host == "" || len(host) > 253 {
		writeAdminErr(w, http.StatusBadRequest, "bad host")
		return
	}
	for _, c := range host {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == '_') {
			writeAdminErr(w, http.StatusBadRequest, "bad host")
			return
		}
	}
	port := req.Port
	if port == 0 {
		port = 80
	}
	if port < 1 || port > 65535 {
		writeAdminErr(w, http.StatusBadRequest, "bad port")
		return
	}
	if !s.checkAllowed(req.Token, s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	// SEC-AUDIT-H3: the TCP probe is a port-scan/SSRF oracle. A supervisor
	// may probe any host; an operator may only probe hosts that are
	// registered in the state (servers / network equipment).
	if t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.Level != "sup" {
		if !s.registeredHost(host) {
			writeAdminErr(w, http.StatusForbidden, "host is not a registered server")
			return
		}
	}
	start := time.Now()
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), 3*time.Second)
	ms := time.Since(start).Milliseconds()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "ms": ms, "host": host, "port": port})
		return
	}
	conn.Close()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ms": ms, "host": host, "port": port})
}

// registeredHost reports whether host appears as a "host"/"ip" field of a
// registered server or network-equipment record (SEC-AUDIT-H3).
func (s *server) registeredHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" {
		return false
	}
	for _, list := range [][]json.RawMessage{s.state.Servers, s.state.NetEquip} {
		for _, raw := range list {
			var m map[string]any
			if json.Unmarshal(raw, &m) != nil {
				continue
			}
			for _, k := range []string{"host", "ip", "hostname", "address"} {
				if v, _ := m[k].(string); strings.ToLower(strings.TrimSpace(v)) == h {
					return true
				}
			}
		}
	}
	return false
}

// آیا توکن برای خواندن مجاز است (یا سرور تازه بدون رمز).
// Whether a token is allowed to read (or the server is fresh without a password).
func (s *server) checkAllowed(tok, ip string) bool {
	if tok != "" {
		if t, ok := s.adminTokenValid(tok, "session", ip); ok && (t.Level == "sup" || t.Level == "op") {
			return true
		}
	}
	return s.admin.Sup.Hash == ""
}

// حذف توکن‌های منقضی‌شده نشست.
// Sweeps expired session tokens.
func (s *server) sweepAdminTokens() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for tok, t := range s.adminTokens {
		if time.Now().After(t.Expires) {
			delete(s.adminTokens, tok)
		}
	}
}

// نقطه ورود: فلگ‌ها، بارگذاری وضعیت، ثبت روت‌ها، گوش‌دادن روی پورت 3000.
// Entry point: flags, state load, route registration, listen on port 3000.
func main() {
	port := flag.Int("port", 3000, "port to listen on")
	tlsCert := flag.String("tls-cert", "", "TLS certificate file (enables HTTPS)")
	tlsKey := flag.String("tls-key", "", "TLS key file (enables HTTPS)")
	krbKeytabPath := flag.String("kerberos-keytab", "", "Kerberos keytab file for Windows auto-login (SPNEGO); empty = auto-login disabled")        /*v2.15*/
	krbRealm := flag.String("kerberos-realm", "", "expected Kerberos realm for Windows auto-login (empty = any realm)")                             /*v2.15*/
	setupToken := flag.String("setup-token", "", "one-time token allowing a remote /api/admin/setup (X-Setup-Token header); empty = loopback only") /*v2.72-SETUP-LOOPBACK*/
	flag.Parse()
	if flag.NArg() > 0 && (flag.Arg(0) == "-h" || flag.Arg(0) == "--help" || flag.Arg(0) == "help") {
		fmt.Println("kb-server: shared-data server for the help-desk knowledge-base app")
		fmt.Println("usage: kb-server [-port 3000]")
		fmt.Println("serves index.html + JSON API on 0.0.0.0:<port>; data in kb-data.db (SQLite, 0600) next to the exe")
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
		dbPath:      filepath.Join(dir, "kb-data.db"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
		limiter:     newRateLimiter(),
		metrics:     &serverMetrics{startedAt: time.Now()},
		mapHealth:   newMapHealth(*port), /*v2.40-MAPHEALTH*/
	}
	s.loadAdmin()              // v2: before load() — the supervisor hash unlocks encrypted backup restore
	s.setupToken = *setupToken /*v2.72-SETUP-LOOPBACK*/
	s.krbRealm = *krbRealm
	s.loadKerberosKeytab(*krbKeytabPath) // v2.15: Windows auto-login (SPNEGO); a bad keytab only disables it
	s.load()
	s.ensureAgentToken() // v2.6: shared inventory-agent token, generated on first start
	s.backup()           // backup on startup (encrypted, see store.go)
	s.retentionSweep()   // v2: archive old tickets, purge expired trash

	// Backups on the supervisor-configured interval (v2.30-SELFSUP:
	// retention.backupIntervalH, default 6h — RPO <= interval scheduled,
	// ~0 with a manual backup) + retention sweep once a day. The
	// interval is re-read every cycle, so a new setting applies from
	// the next backup.
	go func() {
		for {
			time.Sleep(time.Duration(s.getRetention().BackupIntervalH) * time.Hour)
			s.mu.RLock()
			s.backup()
			s.mu.RUnlock()
		}
	}()
	// v2.32-ADSYNC: automatic AD -> system sync on the supervisor-
	// configured interval (default 6h, 1-24h). The interval is re-read
	// every cycle; while the sync is disabled the ticker re-checks
	// hourly so enabling takes effect without a restart.
	go func() {
		for {
			interval := s.adSyncIntervalH()
			if !s.adSyncEnabled() {
				interval = 1
			}
			time.Sleep(time.Duration(interval) * time.Hour)
			if s.adSyncEnabled() {
				s.runADSyncCycle()
			}
		}
	}()
	// v2.40-RESTOREPTS: automatic restore point on the supervisor-configured
	// schedule (default daily 02:00) — see runRestoreScheduler in restorepts.go.
	go runRestoreScheduler(s)
	// v2.40-MAPHEALTH: probe registered servers + the localhost control
	// every 5 min (first cycle a few seconds after boot, once the listener
	// is up); GET /api/map-health serves it.
	s.mapHealth.start(s.mapHealthTargets)
	go func() {
		t := time.NewTicker(24 * time.Hour)
		defer t.Stop()
		for range t.C {
			s.mu.Lock()
			s.retentionSweep()
			s.mu.Unlock()
			s.limiter.sweep()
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

	// v2.7: clean shutdown on SIGINT/SIGTERM — checkpoint the WAL and
	// close the DB so no write is lost on a kill (v2.6 finding: the
	// server had no signal handler and relied on WAL recovery).
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sigCh
		log.Printf("kb-server: signal received, shutting down cleanly")
		s.closeStore()
		os.Exit(0)
	}()

	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", s.withCORS(s.handleHealth))
	mux.HandleFunc("/api/login-bg", s.withCORS(s.handleLoginBg)) /* v2.30-LOGINBG (item 16): public — the login page decoration */
	mux.HandleFunc("/api/state", s.withCORS(s.handleState))
	mux.HandleFunc("/api/history", s.withCORS(s.handleHistory))                              /*SEC-v2: history merge (append-only, no version bump)*/
	mux.HandleFunc("/api/records", s.withCORS(func(w http.ResponseWriter, r *http.Request) { /*v2: record-level sync*/
		if r.Method == http.MethodGet {
			s.handleRecordsGet(w, r)
		} else {
			s.handleRecordsPost(w, r)
		}
	}))
	mux.HandleFunc("/api/directory", s.withCORS(s.handleDirectory)) /*v2: read-only directory for the phonebook mini-app*/
	mux.HandleFunc("/api/admin/status", s.withCORS(s.handleAdminStatus))
	mux.HandleFunc("/api/admin/roster", s.withCORS(s.handleAdminRoster)) /*L1-v2.4.3: authenticated roster read*/
	mux.HandleFunc("/api/admin/salt", s.withCORS(s.handleAdminSalt))
	mux.HandleFunc("/api/admin/setup", s.withCORS(s.handleAdminSetup))
	mux.HandleFunc("/api/admin/verify", s.withCORS(s.handleAdminVerify))
	mux.HandleFunc("/api/admin/verify-operator", s.withCORS(s.handleAdminVerifyOperator))
	mux.HandleFunc("/api/admin/change", s.withCORS(s.handleAdminChange))
	mux.HandleFunc("/api/admin/change-operator", s.withCORS(s.handleAdminChangeOperator))
	mux.HandleFunc("/api/admin/recover", s.withCORS(s.handleAdminRecover))
	mux.HandleFunc("/api/admin/roster/add", s.withCORS(s.handleAdminRosterAdd))
	mux.HandleFunc("/api/admin/roster/remove", s.withCORS(s.handleAdminRosterRemove))
	mux.HandleFunc("/api/admin/roster/reset", s.withCORS(s.handleAdminRosterReset))
	mux.HandleFunc("/api/admin/roster/sync", s.withCORS(s.handleAdminRosterSync))
	mux.HandleFunc("/api/servers/check", s.withCORS(s.handleServerCheck)) /*UNIFIED-v1*/
	mux.HandleFunc("/api/map-health", s.withCORS(s.handleMapHealth))      /*v2.40-MAPHEALTH: live liveness for the system map */
	mux.HandleFunc("/api/ad/status", s.withCORS(s.handleADStatus))        /*UNIFIED-v1 item 9*/
	mux.HandleFunc("/api/ad/test", s.withCORS(s.handleADTest))
	mux.HandleFunc("/api/ad/settings", s.withCORS(s.handleADSettings))
	mux.HandleFunc("/api/ad/safety-lock", s.withCORS(s.handleADSafetyLock)) /*v2.28-AD-SAFETY-LOCK*/
	mux.HandleFunc("/api/ad/user/read", s.withCORS(s.handleADUserRead))
	mux.HandleFunc("/api/ad/user/update", s.withCORS(s.handleADUserUpdate))
	mux.HandleFunc("/api/ad/user/write-fields", s.withCORS(s.handleADWriteFields)) /*v2.33-WRITEBACK: write-back دوطرفه AD*/
	mux.HandleFunc("/api/ad/user/reset-password", s.withCORS(s.handleADUserResetPassword))
	mux.HandleFunc("/api/ad/users/search", s.withCORS(s.handleADUsersSearch)) /*v2: ADManager Plus replacement*/
	mux.HandleFunc("/api/ad/user/create", s.withCORS(s.handleADUserCreate))
	mux.HandleFunc("/api/ad/user/lookup", s.withCORS(s.handleADUserLookup))
	mux.HandleFunc("/api/ad/users/import-list", s.withCORS(s.handleADUsersImportList))                                                           /*v2.28-AD-BULK-IMPORT*/
	mux.HandleFunc("/api/ad/sync-now", s.withCORS(s.handleADSyncNow))                                                                            /*v2.32-ADSYNC: manual sync trigger (perm-gated) */
	mux.HandleFunc("/api/ad/user/set-enabled", s.withCORS(s.handleADUserSetEnabled))                                                             /*v2*/
	mux.HandleFunc("/api/ad/user/unlock", s.withCORS(s.handleADUserUnlock))                                                                      /*v2*/
	mux.HandleFunc("/api/ad/user/groups", s.withCORS(s.handleADUserGroups))                                                                      /*v2*/
	mux.HandleFunc("/api/ad/user/group-add", s.withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleADGroupChange(w, r, true) }))     /*v2*/
	mux.HandleFunc("/api/ad/user/group-remove", s.withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleADGroupChange(w, r, false) })) /*v2*/
	mux.HandleFunc("/api/ad/users/batch", s.withCORS(s.handleADUsersBatch))                                                                      /*v2*/
	mux.HandleFunc("/api/ad/audit", s.withCORS(s.handleADAudit))                                                                                 /*v2: AD audit trail*/
	mux.HandleFunc("/api/ad/access-review", s.withCORS(s.handleADAccessReview))                                                                  /*v2: roster vs AD status (CC6.2)*/
	mux.HandleFunc("/api/admin/verify-ad", s.withCORS(s.handleAdminVerifyAD))
	mux.HandleFunc("/api/admin/verify-negotiate", s.withCORS(s.kerberosNegotiateHandler())) /*v2.15: Windows auto-login (Kerberos/SPNEGO) */ /*v2: SSO via AD (LDAP bind)*/
	mux.HandleFunc("/api/admin/audit", s.withCORS(s.handleAdminAudit))                      /*v2: server audit log (CC7.2)*/
	mux.HandleFunc("/api/admin/metrics", s.withCORS(s.handleAdminMetrics))                  /*v2: monitoring*/
	mux.HandleFunc("/api/admin/retention", s.withCORS(s.handleRetention))                   /*v2: retention policy*/
	mux.HandleFunc("/api/admin/restore-points", s.withCORS(s.handleRestorePoints))          /*v2.40-RESTOREPTS: settings restore points*/
	mux.HandleFunc("/api/admin/restore-points/", s.withCORS(s.handleRestorePoints))         /*v2.40-RESTOREPTS: .../{id}/preview|restore|pin + settings*/
	mux.HandleFunc("/api/admin/server-config", s.withCORS(s.handleServerConfig))            /*v2.30-SELFSUP: session timeout (sup-only)*/
	mux.HandleFunc("/api/admin/backup", s.withCORS(s.handleAdminBackupNow))                 /*v2: manual encrypted backup*/
	mux.HandleFunc("/api/search", s.withCORS(s.handleSearch))                               /*v2: server-side search*/
	/* v2.5: AI (optional, unified) — switch in settings (default off);
	   when off or Ollama-down, all but settings/health answer 503 and the
	   app behaves exactly like classic (v2.4.4). Model is configurable in
	   settings (default qwen3:8b); health reports the active model. */
	mux.HandleFunc("/api/ai/settings", s.withCORS(s.handleAISettings))
	mux.HandleFunc("/api/delivery-settings", s.withCORS(s.handleDeliverySettings)) /*v2.11-DELIVERY: supervisor-editable delivery warnings*/
	mux.HandleFunc("/api/ai/health", s.withCORS(s.handleAIHealth))
	mux.HandleFunc("/api/ai/triage", s.withCORS(s.handleAITriage))
	mux.HandleFunc("/api/ai/draft-reply", s.withCORS(s.handleAIDraft))
	mux.HandleFunc("/api/ai/command", s.withCORS(s.handleAICommand))
	mux.HandleFunc("/api/ai/command/confirm", s.withCORS(s.handleAICommandConfirm))
	mux.HandleFunc("/api/ai/alerts", s.withCORS(s.handleAIAlerts))
	mux.HandleFunc("/api/ai/alerts/dismiss", s.withCORS(s.handleAIAlertsDismiss))
	mux.HandleFunc("/api/ai/voice-intake", s.withCORS(s.handleAIVoiceIntake))
	mux.HandleFunc("/api/ai/index", s.withCORS(s.handleAIRagIndex))
	mux.HandleFunc("/api/agents/inventory", s.withCORS(s.handleAgentsInventory))              /*v2.6: inventory agent report*/
	mux.HandleFunc("/api/agents/token", s.withCORS(s.handleAgentsToken))                      /*v2.6: agent token (supervisor)*/
	mux.HandleFunc("/api/agents/token/regenerate", s.withCORS(s.handleAgentsTokenRegenerate)) /*v2.6: rotate agent token*/
	mux.HandleFunc("/api/admin/smtp/status", s.withCORS(s.handleSmtpStatus))                  /*v2.57-SMTP: وضعیت رمز ایمیل (سرپرست)*/
	mux.HandleFunc("/api/admin/smtp/password", s.withCORS(s.handleSmtpPassword))              /*v2.57-SMTP: ذخیره رمز ایمیل سمت سرور (سرپرست)*/
	mux.HandleFunc("/api/admin/smtp/test", s.withCORS(s.handleSmtpTest))                      /*v2.57-SMTP: ارسال آزمایشی (سرپرست)*/
	mux.HandleFunc("/api/admin/sms/status", s.withCORS(s.handleSmsStatus))                    /*v2.59-SMS: وضعیت کلید پیامک (سرپرست)*/
	mux.HandleFunc("/api/admin/sms/apikey", s.withCORS(s.handleSmsApiKey))                    /*v2.59-SMS: ذخیره کلید پیامک سمت سرور (سرپرست)*/
	mux.HandleFunc("/api/admin/sms/test", s.withCORS(s.handleSmsTest))                        /*v2.59-SMS: بررسی آزمایشی درگاه (سرپرست؛ هیچ پیامک واقعی نمی‌فرستد)*/
	mux.HandleFunc("/api/ablagh", s.withCORS(func(w http.ResponseWriter, r *http.Request) {   /*v2.7-ABLIGH: ابلاغ register (POST, sup) + list (GET)*/
		if r.Method == http.MethodGet {
			s.handleAblaghList(w, r)
		} else {
			s.handleAblaghCreate(w, r)
		}
	}))
	mux.HandleFunc("/api/ablagh/tickets/", s.withCORS(s.handleAblaghTicketAction))       /*v2.7: ابلاغ ticket confirm/cut*/
	mux.HandleFunc("/api/tickets/", s.withCORS(s.handleTicketRefer))                     /*v2.7: ticket referral between راهبر/کارشناس*/
	mux.HandleFunc("/api/messenger/spaces", s.withCORS(s.handleMessengerSpaces))         /*v2.7-MSG: پیام‌رسان — list/create spaces*/
	mux.HandleFunc("/api/messenger/spaces/", s.withCORS(s.handleMessengerSpace))         /*v2.7-MSG: پیام‌رسان — one space: detail/messages/read/manage*/
	mux.HandleFunc("/api/agents/alerts/resolve", s.withCORS(s.handleAgentsAlertResolve)) /*v2.6: answer a transfer warning*/
	mux.HandleFunc("/portal", s.withCORS(func(w http.ResponseWriter, r *http.Request) {  /*v2.40-PORTALMERGE: the separate employee portal is gone — one login for everyone on the main page*/
		http.Redirect(w, r, "/", http.StatusFound)
	}))
	mux.HandleFunc("/api/export/deliveries.xlsx", s.withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleExport(w, r, true) }))
	mux.HandleFunc("/api/export/deliveries.csv", s.withCORS(func(w http.ResponseWriter, r *http.Request) { s.handleExport(w, r, false) }))
	mux.HandleFunc("/", s.withCORS(s.handleRoot))

	addr := fmt.Sprintf("0.0.0.0:%d", *port)
	log.Printf("kb-server listening on %s (data: %s)", addr, s.dbPath)
	if *tlsCert != "" && *tlsKey != "" {
		s.tlsEnabled = true
		log.Printf("TLS enabled (https://<this-PC-LAN-IP>:%d/)", *port)
		log.Printf("operators open https://<this-PC-LAN-IP>:%d/ in a browser", *port)
		if err := http.ListenAndServeTLS(addr, *tlsCert, *tlsKey, s.withSecurityHeaders(s.withGzip(mux))); err != nil {
			log.Fatalf("server failed: %v", err)
		}
		return
	}
	// v2 (CC6.6): plain HTTP on the LAN is a known, documented gap —
	// run with -tls-cert/-tls-key (organisation certificate) in production.
	log.Printf("WARNING: plain HTTP (no TLS) — pass -tls-cert/-tls-key for HTTPS in production")
	log.Printf("operators open http://<this-PC-LAN-IP>:%d/ in a browser", *port)
	if err := http.ListenAndServe(addr, s.withSecurityHeaders(s.withGzip(mux))); err != nil {
		log.Fatalf("server failed: %v", err)
	}
}
