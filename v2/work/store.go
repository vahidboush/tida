// store.go — v2: SQLite-backed durable store (modernc.org/sqlite, pure Go).
//
// v1 kept the whole shared dataset in one kb-data.json file and synced the
// whole state on every save. v2 keeps the same in-memory State (all existing
// handlers keep working on it) but persists it in an embedded SQLite
// database (kb-data.db, one file next to the exe, mode 0600) with one row
// per record:
//
//	records(collection, id, data, version, deleted, updated_at)
//	meta(key, value)          — global version, schema version
//	ad_audit(...)             — AD audit trail (see ad_mgmt.go)
//
// The per-record version is what makes record-level sync possible: a client
// only sends the records it changed, and a conflict is per-record (409 on
// that record only) instead of whole-state.
//
// Migration: on first boot with the new server, an existing kb-data.json is
// imported record-by-record and then renamed to kb-data.json.migrated-v2
// (kept, never deleted). If kb-data.db is missing but an encrypted backup
// exists and the supervisor password is known, the newest backup is
// restored. If neither exists, the server starts empty.
//
// Security (per the explicit user instruction — security first):
//   - kb-data.db is created with mode 0600 and re-chmodded on every open.
//   - Backups are always AES-256-GCM encrypted with the stable random
//     backup key in admin.json (SEC-AUDIT-H4) — never plaintext, even on
//     a first-run server, and a supervisor-password change no longer
//     orphans old backups (legacy hash-derived backups still restore).
//   - No password, hash, salt or temp password is ever written to this
//     database or to any log line (AD audit rows carry actor/action/DN
//     only — see ad_mgmt.go).
package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// recordCollections are the list-valued parts of State, stored one row per
// record. Singletons (stats/quizResults/bookOverrides) live in the
// "singletons" collection with id = field name; cleared markers live in
// "cleared" with id = collection key and data = JSON string of the marker.
var recordCollections = []string{
	"entries", "lessons", "deliveries", "users", "tickets", "servers",
	"netEquip", "posts", "roles", "ticketCategories", "accessTypes",
	"userStatuses", "cannedReplies", "loginLog", "accessReviews", "trash",
	"projects", "tasks", "taskTemplates", /*v2.4: Mizito — task templates*/
	"ablaghs",                                 /*v2.7: ابلاغ records*/
	"departments",                             /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */
	"employmentTypes",                         /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) */
	"ticketPools", "routingRules", "absences", /*v2.33-ROUTE */
	"mapPositions", "sysRefLists", /*v2.36-TOPOMAP/SYSID */
	"topoPrefs",                /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر */
	"dashPrefs",                /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر */
	"skinPrefs",                /*v2.39-SKINS: پوسته چیدمان هر کاربر */
	"orgNamePrefs",             /*v2.49-ORGNAME: نام سازمان */
	"orgLogoPrefs",             /*v2.50-ORGLOGO: لوگوی سازمان */
	"smtpPrefs",                /*v2.57-SMTP: ایمیل سازمانی */
	"smsPrefs",                 /*v2.59-SMS: پیامک سازمانی */
	"msgSpaces", "msgMessages", /*v2.7-MSG: پیام‌رسان — persisted here, but never synced via /api/records (see recordCollectionAllowed) */
} // v2.7-ABLIGH + v2.7-MSG

const storeSchemaVersion = 3

// بازکردن SQLite (ساخت فایل با 0600 اگر نبود).
// Opens SQLite (creates the file with 0600 if missing).
func (s *server) openStore() error {
	if s.dbPath == "" {
		s.dbPath = filepath.Join(s.dir, "kb-data.db")
	}
	// Create the file first with restrictive permissions so the SQLite
	// driver never creates it world-readable.
	if _, err := os.Stat(s.dbPath); os.IsNotExist(err) {
		f, err := os.OpenFile(s.dbPath, os.O_CREATE|os.O_WRONLY, 0600)
		if err != nil {
			return fmt.Errorf("create db file: %v", err)
		}
		f.Close()
	}
	if err := os.Chmod(s.dbPath, 0600); err != nil {
		log.Printf("warning: cannot chmod %s: %v", s.dbPath, err)
	}
	db, err := sql.Open("sqlite", s.dbPath+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)")
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	s.db = db
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS records(
		collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
		version INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
		updated_at INTEGER NOT NULL, PRIMARY KEY(collection, id))`); err != nil {
		return err
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)`); err != nil {
		return err
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS server_audit(
		id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
		actor TEXT NOT NULL, action TEXT NOT NULL,
		detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)`); err != nil {
		return err
	}
	// v2: AD audit rows live in server_audit with action "ad.*".
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS ad_audit(
		id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
		actor TEXT NOT NULL, action TEXT NOT NULL, dn TEXT NOT NULL,
		detail TEXT NOT NULL)`); err != nil {
		return err
	}
	// v2 web: employee-portal sessions (token -> user, 8h expiry).
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS portal_sessions(
		token TEXT PRIMARY KEY, user_id TEXT NOT NULL,
		expires_at INTEGER NOT NULL, ip TEXT NOT NULL,
		created_at INTEGER NOT NULL)`); err != nil {
		return err
	}
	// v2.40-RESTOREPTS: settings restore points (snapshot JSON blob).
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS restore_points(
		id TEXT PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
		auto INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL, data TEXT NOT NULL)`); err != nil {
		return err
	}
	var v string
	err = db.QueryRow(`SELECT value FROM meta WHERE key='schema'`).Scan(&v)
	if err == sql.ErrNoRows {
		if _, err := db.Exec(`INSERT INTO meta(key,value) VALUES('schema',?)`, fmt.Sprint(storeSchemaVersion)); err != nil {
			return err
		}
		if _, err := db.Exec(`INSERT OR IGNORE INTO meta(key,value) VALUES('version','0')`); err != nil {
			return err
		}
		return nil
	} else if err != nil {
		return err
	}
	cur, _ := strconv.Atoi(v)
	if cur < storeSchemaVersion {
		if err := migrateSchema(db, cur); err != nil {
			return err
		}
	}
	return nil
}

// migrateSchema upgrades a database created by an older server version,
// step by step, without losing data (v2 requirement: versioned DB
// migration for updates). Each step is idempotent.
func migrateSchema(db *sql.DB, from int) error {
	log.Printf("migrating database schema v%d -> v%d", from, storeSchemaVersion)
	if from < 2 {
		// v2: server-side audit log (hash-chained) + AD audit table.
		if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS server_audit(
			id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
			actor TEXT NOT NULL, action TEXT NOT NULL,
			detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL)`); err != nil {
			return err
		}
		if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS ad_audit(
			id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
			actor TEXT NOT NULL, action TEXT NOT NULL, dn TEXT NOT NULL,
			detail TEXT NOT NULL)`); err != nil {
			return err
		}
	}
	if from < 3 {
		// v2 web: employee-portal sessions.
		if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS portal_sessions(
			token TEXT PRIMARY KEY, user_id TEXT NOT NULL,
			expires_at INTEGER NOT NULL, ip TEXT NOT NULL,
			created_at INTEGER NOT NULL)`); err != nil {
			return err
		}
	}
	if _, err := db.Exec(`INSERT INTO meta(key,value) VALUES('schema',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, fmt.Sprint(storeSchemaVersion)); err != nil {
		return err
	}
	log.Printf("database schema now v%d", storeSchemaVersion)
	return nil
}

// recordIDOf extracts the stable identity of one record, mirroring the
// client-side recordID(): explicit id, then code (KB entries), then
// ts|username (login log), else a content hash (stable for that content).
// recordIDFast extracts a top-level "id" (or "code") string value from a
// JSON object with a pure byte scan — no unmarshal, no allocation. It
// returns ("", false) for every other shape (no top-level id/code string,
// non-object, malformed, trailing garbage), so the caller falls back to
// the exact old code: the fast path can never change a result. It scans
// the WHOLE object and rejects trailing garbage, so even corrupt input
// behaves exactly as before. Duplicate keys keep the LAST value, like
// json.Unmarshal into a map. (v2.4.4: recordIDOf was ~30ms of a 35ms
// persist on a 10k-user state — a full unmarshal per record per write.)
func recordIDFast(raw json.RawMessage) (string, bool) {
	i := 0
	jsonSkipWS(raw, &i)
	if i >= len(raw) || raw[i] != '{' {
		return "", false
	}
	i++
	var idVal, codeVal string
	var haveID, haveCode bool
	for {
		jsonSkipWS(raw, &i)
		if i >= len(raw) {
			return "", false
		}
		if raw[i] == '}' {
			i++
			break
		}
		if raw[i] == ',' {
			i++
			continue
		}
		isID, isCode, ok := scanJSONKey(raw, &i)
		if !ok {
			return "", false
		}
		jsonSkipWS(raw, &i)
		if i >= len(raw) || raw[i] != ':' {
			return "", false
		}
		i++
		jsonSkipWS(raw, &i)
		if i >= len(raw) {
			return "", false
		}
		if isID || isCode {
			if raw[i] == '"' {
				v, ok := scanJSONString(raw, &i)
				if !ok {
					return "", false
				}
				if isID {
					idVal, haveID = v, true
				} else {
					codeVal, haveCode = v, true
				}
			} else if !skipJSONValue(raw, &i) {
				return "", false
			}
			continue
		}
		if !skipJSONValue(raw, &i) {
			return "", false
		}
	}
	jsonSkipWS(raw, &i)
	if i != len(raw) {
		return "", false // trailing garbage: let the full path decide
	}
	if haveID && strings.TrimSpace(idVal) != "" {
		return strings.TrimSpace(idVal), true
	}
	if haveCode && strings.TrimSpace(codeVal) != "" {
		return strings.TrimSpace(codeVal), true
	}
	return "", false
}

// ردکردن فاصله سفید JSON (کمکی پارس سریع).
// Skips JSON whitespace (fast-parse helper).
func jsonSkipWS(b []byte, i *int) {
	for *i < len(b) && (b[*i] == ' ' || b[*i] == '\t' || b[*i] == '\n' || b[*i] == '\r') {
		*i++
	}
}

// scanJSONString parses the JSON string at *i (b[*i] must be '"') and
// returns the decoded value. Handles all escapes incl. \uXXXX (with
// surrogate pairs); any malformed input returns false. The common
// no-escape case returns the raw substring with a single allocation
// (the result string); escaped strings go through the decoding path.
func scanJSONString(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	start := *i + 1
	j := start
	for j < len(b) {
		c := b[j]
		if c == '"' {
			*i = j + 1
			return string(b[start:j]), true
		}
		if c == '\\' {
			return scanJSONStringEscaped(b, i)
		}
		if c < 0x20 {
			return "", false
		}
		j++
	}
	return "", false
}

// scanJSONStringEscaped decodes a JSON string that contains at least one
// escape (the caller already saw a backslash). *i points at the opening
// quote.
func scanJSONStringEscaped(b []byte, i *int) (string, bool) {
	if *i >= len(b) || b[*i] != '"' {
		return "", false
	}
	*i++
	var sb strings.Builder
	for *i < len(b) {
		c := b[*i]
		if c == '"' {
			*i++
			return sb.String(), true
		}
		if c == '\\' {
			*i++
			if *i >= len(b) {
				return "", false
			}
			e := b[*i]
			*i++
			switch e {
			case '"', '\\', '/':
				sb.WriteByte(e)
			case 'b':
				sb.WriteByte('\b')
			case 'f':
				sb.WriteByte('\f')
			case 'n':
				sb.WriteByte('\n')
			case 'r':
				sb.WriteByte('\r')
			case 't':
				sb.WriteByte('\t')
			case 'u':
				r, ok := scanUnicodeEscape(b, i)
				if !ok {
					return "", false
				}
				sb.WriteRune(r)
			default:
				return "", false
			}
			continue
		}
		if c < 0x20 {
			return "", false
		}
		sb.WriteByte(c)
		*i++
	}
	return "", false
}

// scanUnicodeEscape decodes one \uXXXX at *i (past the 'u'), including a
// \uXXXX surrogate pair, and advances *i past it.
func scanUnicodeEscape(b []byte, i *int) (rune, bool) {
	if *i+4 > len(b) {
		return 0, false
	}
	hi, ok := hex4(b[*i : *i+4])
	if !ok {
		return 0, false
	}
	*i += 4
	if hi >= 0xD800 && hi <= 0xDBFF {
		// High surrogate: expect a low surrogate right after.
		if *i+6 <= len(b) && b[*i] == '\\' && b[*i+1] == 'u' {
			lo, ok := hex4(b[*i+2 : *i+6])
			if ok && lo >= 0xDC00 && lo <= 0xDFFF {
				*i += 6
				return 0x10000 + rune(hi-0xD800)<<10 + rune(lo-0xDC00), true
			}
		}
		return 0xFFFD, true
	}
	if hi >= 0xDC00 && hi <= 0xDFFF {
		return 0xFFFD, true
	}
	return rune(hi), true
}

// تبدیل ۴ رقم hex به uint16 (برای ‎\u در JSON).
// Converts 4 hex digits to uint16 (for JSON \u escapes).
func hex4(b []byte) (uint16, bool) {
	var v uint16
	for _, c := range b {
		v <<= 4
		switch {
		case c >= '0' && c <= '9':
			v |= uint16(c - '0')
		case c >= 'a' && c <= 'f':
			v |= uint16(c-'a') + 10
		case c >= 'A' && c <= 'F':
			v |= uint16(c-'A') + 10
		default:
			return 0, false
		}
	}
	return v, true
}

// scanJSONKey parses the JSON string at *i and reports whether it is
// the key "id" or "code" — without allocating. A key with escapes is
// decoded (rare) so "\u0069d" still matches "id".
func scanJSONKey(b []byte, i *int) (isID, isCode, ok bool) {
	if *i >= len(b) || b[*i] != '"' {
		return false, false, false
	}
	start := *i + 1
	j := start
	for j < len(b) {
		c := b[j]
		if c == '"' {
			key := b[start:j]
			*i = j + 1
			if len(key) == 2 && key[0] == 'i' && key[1] == 'd' {
				return true, false, true
			}
			if len(key) == 4 && key[0] == 'c' && key[1] == 'o' && key[2] == 'd' && key[3] == 'e' {
				return false, true, true
			}
			return false, false, true
		}
		if c == '\\' {
			s, ok2 := scanJSONString(b, i)
			if !ok2 {
				return false, false, false
			}
			return s == "id", s == "code", true
		}
		if c < 0x20 {
			return false, false, false
		}
		j++
	}
	return false, false, false
}

// skipJSONString advances *i past a JSON string (b[*i] must be '"')
// without allocating. Escapes are validated (a malformed escape fails
// the scan, so the full recordIDOf path decides) — a bare backslash
// skip would be enough to find the closing quote, but it would accept
// input the real parser rejects.
func skipJSONString(b []byte, i *int) bool {
	if *i >= len(b) || b[*i] != '"' {
		return false
	}
	*i++
	for *i < len(b) {
		c := b[*i]
		if c == '"' {
			*i++
			return true
		}
		if c == '\\' {
			*i++
			if *i >= len(b) {
				return false
			}
			switch b[*i] {
			case '"', '\\', '/', 'b', 'f', 'n', 'r', 't':
				*i++
			case 'u':
				if *i+5 > len(b) {
					return false
				}
				if _, ok := hex4(b[*i+1 : *i+5]); !ok {
					return false
				}
				*i += 5
			default:
				return false
			}
			continue
		}
		if c < 0x20 {
			return false
		}
		*i++
	}
	return false
}

// skipJSONValue advances *i past one JSON value (object, array, string,
// number, true/false/null). Returns false on malformed input.
func skipJSONValue(b []byte, i *int) bool {
	jsonSkipWS(b, i)
	if *i >= len(b) {
		return false
	}
	switch b[*i] {
	case '"':
		return skipJSONString(b, i)
	case '{':
		*i++
		for {
			jsonSkipWS(b, i)
			if *i >= len(b) {
				return false
			}
			if b[*i] == '}' {
				*i++
				return true
			}
			if b[*i] == ',' {
				*i++
				continue
			}
			if _, _, ok := scanJSONKey(b, i); !ok {
				return false
			}
			jsonSkipWS(b, i)
			if *i >= len(b) || b[*i] != ':' {
				return false
			}
			*i++
			if !skipJSONValue(b, i) {
				return false
			}
		}
	case '[':
		*i++
		for {
			jsonSkipWS(b, i)
			if *i >= len(b) {
				return false
			}
			if b[*i] == ']' {
				*i++
				return true
			}
			if b[*i] == ',' {
				*i++
				continue
			}
			if !skipJSONValue(b, i) {
				return false
			}
		}
	default:
		// number / true / false / null: consume until a delimiter.
		for *i < len(b) {
			c := b[*i]
			if c == ',' || c == '}' || c == ']' || c == ' ' || c == '\t' || c == '\n' || c == '\r' {
				break
			}
			*i++
		}
		return true
	}
}

// شناسه رکورد از JSON خام (مسیر سریع، وگرنه Unmarshal).
// Record ID from raw JSON (fast path, else Unmarshal).
func recordIDOf(raw json.RawMessage) string {
	if id, ok := recordIDFast(raw); ok {
		return id
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		sum := sha256.Sum256(raw)
		return "hash:" + hex.EncodeToString(sum[:8])
	}
	for _, k := range []string{"id", "code"} {
		if v, ok := m[k]; ok {
			var s string
			if err := json.Unmarshal(v, &s); err == nil && strings.TrimSpace(s) != "" {
				return strings.TrimSpace(s)
			}
		}
	}
	// Stable ids for collections without id/code — MUST match v2RecIdOf in
	// v2-client.js exactly, or the client diff never matches the server and
	// every save falls back to whole-state (or 409s).
	if v, ok := m["key"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err == nil && strings.TrimSpace(s) != "" {
			return "key:" + strings.TrimSpace(s)
		}
	}
	if v, ok := m["num"]; ok {
		var n float64
		if err := json.Unmarshal(v, &n); err == nil {
			return "num:" + strings.TrimSpace(fmt.Sprintf("%v", n))
		}
	}
	// Plain-string records (userStatuses entries are bare strings).
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		return "str:" + str
	}
	var ts, un string
	if v, ok := m["ts"]; ok {
		_ = json.Unmarshal(v, &ts)
	}
	if v, ok := m["username"]; ok {
		_ = json.Unmarshal(v, &un)
	}
	if ts != "" && un != "" {
		return "log:" + ts + "|" + un
	}
	sum := sha256.Sum256(raw)
	return "hash:" + hex.EncodeToString(sum[:8])
}

// stateRecordLists returns the list-valued collections of a state as a map.
func stateRecordLists(st *State) map[string][]json.RawMessage {
	return map[string][]json.RawMessage{
		"entries": st.Entries, "lessons": st.Lessons, "deliveries": st.Deliveries,
		"users": st.Users, "tickets": st.Tickets, "servers": st.Servers,
		"netEquip": st.NetEquip, "posts": st.Posts, "roles": st.Roles,
		"ticketCategories": st.TicketCategories, "accessTypes": st.AccessTypes,
		"userStatuses": st.UserStatuses, "netEqTypes": st.NetEqTypes, "deliveryGroups": st.DeliveryGroups, "assetTags": st.AssetTags, "cannedReplies": st.CannedReplies,
		"loginLog": st.LoginLog, "accessReviews": st.AccessReviews, "trash": st.Trash,
		"projects": st.Projects, "tasks": st.Tasks, "taskTemplates": st.TaskTemplates, /*v2.4: Mizito — task templates*/
		"ablaghs":         st.Ablaghs,                                                               /*v2.7: ابلاغ records*/
		"departments":     st.Departments,                                                           /*v2.20-DEPT */
		"employmentTypes": st.EmploymentTypes,                                                       /*v2.30-EMPTYPE */
		"ticketPools":     st.TicketPools, "routingRules": st.RoutingRules, "absences": st.Absences, /*v2.33-ROUTE */
		"mapPositions": st.MapPositions, "sysRefLists": st.SysRefLists, /*v2.36-TOPOMAP/SYSID */
		"topoPrefs":    st.TopoPrefs,                                /*v2.36-TOPOVIEW */
		"dashPrefs":    st.DashPrefs,                                /*v2.38-DASHWIDGETS */
		"skinPrefs":    st.SkinPrefs,                                /*v2.39-SKINS */
		"orgNamePrefs": st.OrgNamePrefs,                             /*v2.49-ORGNAME */
		"orgLogoPrefs": st.OrgLogoPrefs,                             /*v2.50-ORGLOGO */
		"smtpPrefs":    st.SmtpPrefs,                                /*v2.57-SMTP */
		"smsPrefs":     st.SmsPrefs,                                 /*v2.59-SMS */
		"msgSpaces":    st.MsgSpaces, "msgMessages": st.MsgMessages, /*v2.7-MSG: پیام‌رسان */
	}
}

// نشاندن همه کالکشن‌ها روی وضعیت.
// Sets all record lists on the state.
func setStateRecordLists(st *State, lists map[string][]json.RawMessage) {
	st.Entries = lists["entries"]
	st.Lessons = lists["lessons"]
	st.Deliveries = lists["deliveries"]
	st.Users = lists["users"]
	st.Tickets = lists["tickets"]
	st.Servers = lists["servers"]
	st.NetEquip = lists["netEquip"]
	st.Posts = lists["posts"]
	st.Roles = lists["roles"]
	st.TicketCategories = lists["ticketCategories"]
	st.AccessTypes = lists["accessTypes"]
	st.UserStatuses = lists["userStatuses"]
	st.NetEqTypes = lists["netEqTypes"]
	st.DeliveryGroups = lists["deliveryGroups"]
	st.AssetTags = lists["assetTags"]
	st.CannedReplies = lists["cannedReplies"]
	st.LoginLog = lists["loginLog"]
	st.AccessReviews = lists["accessReviews"]
	st.Trash = lists["trash"]
	st.Projects = lists["projects"]               /*v2.3: Mizito*/
	st.Tasks = lists["tasks"]                     /*v2.3: Mizito*/
	st.TaskTemplates = lists["taskTemplates"]     /*v2.4: Mizito — task templates*/
	st.Ablaghs = lists["ablaghs"]                 /*v2.7: ابلاغ records*/
	st.Departments = lists["departments"]         /*v2.20-DEPT */
	st.EmploymentTypes = lists["employmentTypes"] /*v2.30-EMPTYPE */
	st.TicketPools = lists["ticketPools"]
	st.RoutingRules = lists["routingRules"]
	st.Absences = lists["absences"]
	st.MapPositions = lists["mapPositions"] /*v2.36-TOPOMAP*/
	st.SysRefLists = lists["sysRefLists"]   /*v2.36-SYSID*/
	st.TopoPrefs = lists["topoPrefs"]       /*v2.36-TOPOVIEW*/
	st.DashPrefs = lists["dashPrefs"]       /*v2.38-DASHWIDGETS*/
	st.SkinPrefs = lists["skinPrefs"]       /*v2.39-SKINS */
	st.OrgNamePrefs = lists["orgNamePrefs"] /*v2.49-ORGNAME */
	st.OrgLogoPrefs = lists["orgLogoPrefs"] /*v2.50-ORGLOGO */
	st.SmtpPrefs = lists["smtpPrefs"]       /*v2.57-SMTP */
	st.SmsPrefs = lists["smsPrefs"]         /*v2.59-SMS */
	st.MsgSpaces = lists["msgSpaces"]       /*v2.7-MSG: پیام‌رسان — فضاها*/
	st.MsgMessages = lists["msgMessages"]   /*v2.7-MSG: پیام‌رسان — پیام‌ها*/
}

// loadFromStore rebuilds the in-memory state + per-record versions from
// SQLite. Returns false when the store is empty (nothing stored yet).
func (s *server) loadFromStore() (bool, error) {
	if s.db == nil {
		return false, nil
	}
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&n); err != nil {
		return false, err
	}
	var ver int
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='version'`).Scan(&ver); err != nil && err != sql.ErrNoRows {
		return false, err
	}
	s.state.Version = ver
	lists := map[string][]json.RawMessage{}
	for _, c := range recordCollections {
		lists[c] = []json.RawMessage{}
	}
	s.recVer = map[string]int{}
	s.recDel = map[string]bool{}
	// v2.4.4: the stored snapshot cache is built here — as an empty map,
	// not nil, when the table is empty (persistStateLocked assigns into
	// it, and a nil map would panic on the JSON-migration path).
	s.storedCache = map[string]string{}
	s.storedDelCache = map[string]bool{}
	rows, err := s.db.Query(`SELECT collection, id, data, version, deleted FROM records ORDER BY collection, rowid`)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	any := false
	for rows.Next() {
		var coll, id, data string
		var version int
		var deleted int
		if err := rows.Scan(&coll, &id, &data, &version, &deleted); err != nil {
			return false, err
		}
		any = true
		key := coll + "\x00" + id
		s.recVer[key] = version
		// v2.4.4: build the stored snapshot cache from the same rows —
		// persistStateLocked diffs against this instead of re-reading
		// the whole records table on every write.
		s.storedCache[key] = data
		if deleted != 0 {
			s.recDel[key] = true
			s.storedDelCache[key] = true
			continue
		}
		if coll == "singletons" {
			switch id {
			case "stats":
				s.state.Stats = json.RawMessage(data)
			case "quizResults":
				s.state.QuizResults = json.RawMessage(data)
			case "bookOverrides":
				s.state.BookOverrides = json.RawMessage(data)
			}
			continue
		}
		if coll == "cleared" {
			if s.state.Cleared == nil {
				s.state.Cleared = map[string]string{}
			}
			var ts string
			if err := json.Unmarshal([]byte(data), &ts); err == nil {
				s.state.Cleared[id] = ts
			}
			continue
		}
		if _, ok := lists[coll]; ok {
			lists[coll] = append(lists[coll], json.RawMessage(data))
		}
	}
	if err := rows.Err(); err != nil {
		return false, err
	}
	setStateRecordLists(&s.state, lists)
	s.state.normalize()
	s.storedCacheOK = true
	// History lives in the meta table (see persistHistoryLocked): it is
	// not a record collection and not a singleton, so the rows loop
	// above never sees it. A corrupt blob is ignored (empty history).
	var histJSON string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='history'`).Scan(&histJSON); err == nil && histJSON != "" {
		// v2.4.4: remember the blob as stored so persist can skip the
		// meta write when the history has not changed.
		s.lastHistoryJSON = histJSON
		var h []json.RawMessage
		if err := json.Unmarshal([]byte(histJSON), &h); err == nil {
			s.state.History = h
		} else {
			log.Printf("warning: stored history blob is corrupt, starting with empty history")
		}
	}
	_ = n
	return any, nil
}

// persistHistoryLocked writes state.History to the meta table so merged
// history rows survive a server restart. History is neither a record
// collection nor a singleton, so persistStateLocked would never see it:
// the /api/history handler calls this directly, and persistStateLocked
// also writes the blob on every state save (so whole-state posts that
// carry history stay durable too). Caller holds s.mu. No-op when no DB
// is open (unit tests that never opened a store).
func (s *server) persistHistoryLocked() error {
	if s.db == nil {
		return nil
	}
	b, err := json.Marshal(s.state.History)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b))
	if err == nil {
		// v2.4.4: keep the persist cache in sync so the next
		// persistStateLocked does not rewrite the same blob.
		s.lastHistoryJSON = string(b)
	}
	return err
}

// persistStateLocked writes the current in-memory state into SQLite,
// diffing against stored rows so per-record versions only move for records
// whose content actually changed. Caller holds s.mu. No-op when no DB
// (unit tests that never opened a store).
func (s *server) persistStateLocked() error {
	if s.db == nil {
		return nil
	}
	now := time.Now().UnixMilli()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if s.recVer == nil {
		s.recVer = map[string]int{}
	}
	if s.recDel == nil {
		s.recDel = map[string]bool{}
	}
	// v2.4.4: diff against the in-memory stored snapshot (built by
	// loadFromStore, maintained by every persist below) instead of
	// re-reading the whole records table on every write — persist was
	// O(state) per write (59ms for ONE changed record on a 10k-user
	// state in BenchmarkPersist_10kUsers_1Change). The server is the
	// only writer of its own DB file, and the only path that replaces
	// the file (backup restore) runs before load. Servers built without
	// load() (unit tests) seed the cache with one SELECT here.
	if !s.storedCacheOK || s.storedCache == nil || s.storedDelCache == nil {
		s.storedCache = map[string]string{}
		s.storedDelCache = map[string]bool{}
		rows, err := tx.Query(`SELECT collection, id, data, deleted FROM records`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var coll, id, data string
			var deleted int
			if err := rows.Scan(&coll, &id, &data, &deleted); err != nil {
				rows.Close()
				return err
			}
			s.storedCache[coll+"\x00"+id] = data
			if deleted != 0 {
				s.storedDelCache[coll+"\x00"+id] = true
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		s.storedCacheOK = true
	}
	stored := s.storedCache
	storedDel := s.storedDelCache
	// v2.4.4: upsert takes the raw record; the unchanged comparison
	// `old == string(raw)` is compiled by Go to a direct byte comparison
	// (no allocation), and the string copy happens only for records that
	// actually changed — the old call sites copied every record's JSON
	// (2MB of allocs per persist on a 10k-user state).
	upsert := func(key, coll, id string, raw json.RawMessage) error {
		if old, ok := stored[key]; ok && old == string(raw) && !storedDel[key] {
			return nil // unchanged: keep its version
		}
		ver := s.state.Version
		if v, ok := s.recVer[key]; ok && v > ver {
			ver = v
		}
		if _, err := tx.Exec(`INSERT INTO records(collection,id,data,version,deleted,updated_at)
			VALUES(?,?,?,?,0,?) ON CONFLICT(collection,id) DO UPDATE SET data=excluded.data, version=excluded.version, deleted=0, updated_at=excluded.updated_at`,
			coll, id, string(raw), ver, now); err != nil {
			return err
		}
		s.recVer[key] = ver
		delete(s.recDel, key)
		// v2.4.4: the stored cache is the same map — keep it in sync so
		// the next persist does not re-write this row.
		stored[key] = string(raw)
		delete(storedDel, key)
		return nil
	}
	lists := stateRecordLists(&s.state)
	seen := map[string]bool{}
	for _, coll := range recordCollections {
		for _, raw := range lists[coll] {
			id := recordIDOf(raw)
			key := coll + "\x00" + id
			seen[key] = true
			if err := upsert(key, coll, id, raw); err != nil {
				return err
			}
		}
	}
	// Singletons.
	for id, raw := range map[string]json.RawMessage{"stats": s.state.Stats, "quizResults": s.state.QuizResults, "bookOverrides": s.state.BookOverrides} {
		if len(raw) == 0 {
			continue
		}
		key := "singletons\x00" + id
		seen[key] = true
		if err := upsert(key, "singletons", id, raw); err != nil {
			return err
		}
	}
	for k, v := range s.state.Cleared {
		key := "cleared\x00" + k
		seen[key] = true
		b, _ := json.Marshal(v)
		if err := upsert(key, "cleared", k, b); err != nil {
			return err
		}
	}
	// Records stored but no longer in state become tombstones (deleted=1),
	// so other clients learn the deletion on their next pull.
	for key := range stored {
		if seen[key] || storedDel[key] {
			continue
		}
		parts := strings.SplitN(key, "\x00", 2)
		if len(parts) != 2 {
			continue
		}
		if _, err := tx.Exec(`UPDATE records SET deleted=1, version=?, updated_at=? WHERE collection=? AND id=?`,
			s.state.Version, now, parts[0], parts[1]); err != nil {
			return err
		}
		s.recVer[key] = s.state.Version
		s.recDel[key] = true
		storedDel[key] = true /*v2.4.4: cache stays in sync (data stays: the row still exists, deleted=1) */
	}
	if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('version',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, fmt.Sprint(s.state.Version)); err != nil {
		return err
	}
	// History is not a record collection: persist it as a meta blob so
	// whole-state posts carrying history stay durable across restarts
	// (see persistHistoryLocked). v2.4.4: skip the write when the blob
	// has not changed since the last persist.
	if b, err := json.Marshal(s.state.History); err == nil {
		if string(b) != s.lastHistoryJSON {
			if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('history',?)
				ON CONFLICT(key) DO UPDATE SET value=excluded.value`, string(b)); err != nil {
				return err
			}
			s.lastHistoryJSON = string(b)
		}
	}
	return tx.Commit()
}

// migrateJSONLocked imports a v1 kb-data.json into the store (first boot
// with the new server). The JSON file is renamed, never deleted.
func (s *server) migrateJSONLocked() error {
	data, err := os.ReadFile(s.dataPath)
	if err != nil {
		return err // no JSON to migrate
	}
	var st State
	if err := json.Unmarshal(data, &st); err != nil {
		return fmt.Errorf("migrate: corrupt %s: %v", s.dataPath, err)
	}
	st.normalize()
	if st.Version == 0 {
		st.Version = 1
	}
	s.state = st
	if err := s.persistStateLocked(); err != nil {
		return err
	}
	dst := s.dataPath + ".migrated-v2"
	if err := os.Rename(s.dataPath, dst); err != nil {
		log.Printf("warning: could not rename migrated %s: %v", s.dataPath, err)
	} else {
		log.Printf("migrated %s to SQLite (%d records), original kept as %s", s.dataPath, countStateRecords(&st), dst)
	}
	return nil
}

// تعداد کل رکوردهای وضعیت.
// Total record count of the state.
func countStateRecords(st *State) int {
	n := 0
	for _, l := range stateRecordLists(st) {
		n += len(l)
	}
	return n
}

// --- encrypted backup ---

func backupKey(supHash string) []byte {
	sum := sha256.Sum256([]byte(supHash + ":kb-backup-v2"))
	return sum[:]
}

// backupKeyBytes returns the key for backup encryption/decryption: the
// stable random key stored in admin.json (SEC-AUDIT-H4). A server
// without one yet (pre-v2.2 admin.json) falls back to the legacy
// supervisor-hash-derived key so old backups still restore.
func (s *server) backupKeyBytes() ([]byte, error) {
	if s.admin.BackupKey != "" {
		if k, err := hex.DecodeString(s.admin.BackupKey); err == nil && len(k) == 32 {
			return k, nil
		}
		log.Printf("warning: stored backup key is malformed; using legacy key")
	}
	// No stored key yet (pre-v2.2 admin.json, or a hand-built server):
	// generate a fresh random key and persist it — new backups must
	// never fall back to the supervisor hash (that is the H4 hole). The
	// legacy hash-derived key is only tried when DECRYPTING old backups
	// (see decryptBackupFile).
	if k, err := newHexKey(); err == nil {
		s.admin.BackupKey = k
		if s.adminPath != "" {
			_ = s.saveAdminLocked()
		}
		if kb, err := hex.DecodeString(k); err == nil {
			return kb, nil
		}
	}
	if s.admin.Sup.Hash != "" {
		return backupKey(s.admin.Sup.Hash), nil
	}
	return nil, fmt.Errorf("no backup key available (no stored key and no supervisor password)")
}

// decryptBackupFile tries the stored backup key first, then the legacy
// supervisor-hash-derived key (SEC-AUDIT-H4 compat with pre-v2.2 backups).
func (s *server) decryptBackupFile(sealed []byte) ([]byte, error) {
	if key, err := s.backupKeyBytes(); err == nil {
		if plain, err := decryptBackup(sealed, key); err == nil {
			return plain, nil
		}
	}
	if s.admin.Sup.Hash != "" {
		return decryptBackup(sealed, backupKey(s.admin.Sup.Hash))
	}
	return nil, fmt.Errorf("no usable backup key")
}

// رمزنگاری بکاپ با AES-256-GCM.
// Encrypts a backup with AES-256-GCM.
func encryptBackup(plain, key []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, plain, nil), nil
}

// رمزگشایی بکاپ.
// Decrypts a backup.
func decryptBackup(sealed, key []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(sealed) < gcm.NonceSize() {
		return nil, fmt.Errorf("backup too short")
	}
	return gcm.Open(nil, sealed[:gcm.NonceSize()], sealed[gcm.NonceSize():], nil)
}

// backupEncryptedLocked writes a timestamped backup of kb-data.db into
// backups/. Always encrypted (AES-256-GCM) with the stable backup key
// (SEC-AUDIT-H4) — never plaintext, even before a supervisor password
// exists. Keeps the newest 30 backups. Caller holds at least a read lock;
// the file itself is copied, never the live WAL.
func (s *server) backupEncryptedLocked() {
	if s.db == nil {
		return
	}
	if err := os.MkdirAll(s.backupDir, 0755); err != nil {
		log.Printf("warning: cannot create backup dir: %v", err)
		return
	}
	// Checkpoint the WAL so the copied file is self-contained.
	if _, err := s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`); err != nil {
		log.Printf("warning: wal checkpoint: %v", err)
	}
	plain, err := os.ReadFile(s.dbPath)
	if err != nil {
		log.Printf("warning: backup read failed: %v", err)
		return
	}
	stamp := time.Now().Format("2006-01-02-1504")
	// SEC-AUDIT-H4: always encrypted with the stable backup key — a
	// supervisor-password change no longer orphans backups, and a
	// first-run server no longer writes a plaintext backup (M4 hole).
	key, kerr := s.backupKeyBytes()
	if kerr != nil {
		log.Printf("warning: backup skipped (no backup key): %v", kerr)
		return
	}
	out, err := encryptBackup(plain, key)
	if err != nil {
		log.Printf("warning: backup encrypt failed: %v", err)
		return
	}
	dst := filepath.Join(s.backupDir, "kb-data-"+stamp+".db.enc")
	if err := os.WriteFile(dst, out, 0600); err != nil {
		log.Printf("warning: backup write failed: %v", err)
		return
	}
	log.Printf("backup written: %s (%d bytes)", dst, len(out))
	if s.metrics != nil {
		s.metrics.noteBackup()
	}
	// Prune to the newest N, where N is the supervisor-configured keep
	// count (retention.backupKeep, default 30) — v2.84-BACKUP-KEEP: this
	// was a hardcoded 30, so the "نگه‌داشتن پشتیبان‌ها" setting in the
	// retention policy never took effect.
	keep := s.getRetention().BackupKeep
	if keep < 1 {
		keep = 30
	}
	ents, err := os.ReadDir(s.backupDir)
	if err != nil {
		return
	}
	var names []string
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "kb-data-") && (strings.HasSuffix(e.Name(), ".db.enc") || strings.HasSuffix(e.Name(), ".db")) {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, n := range names[:max(0, len(names)-keep)] {
		_ = os.Remove(filepath.Join(s.backupDir, n))
	}
}

// restoreLatestBackupLocked decrypts the newest encrypted backup into
// kb-data.db when no live database exists. Returns true on success.
func (s *server) restoreLatestBackupLocked() bool {
	// SEC-AUDIT-H4: restore works with the stored backup key even before
	// a supervisor password exists; legacy (pre-v2.2) backups keyed by
	// the supervisor hash are still tried as a fallback.
	ents, err := os.ReadDir(s.backupDir)
	if err != nil {
		return false
	}
	var names []string
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "kb-data-") && strings.HasSuffix(e.Name(), ".db.enc") {
			names = append(names, e.Name())
		}
	}
	if len(names) == 0 {
		return false
	}
	sort.Strings(names)
	latest := names[len(names)-1]
	sealed, err := os.ReadFile(filepath.Join(s.backupDir, latest))
	if err != nil {
		return false
	}
	plain, err := s.decryptBackupFile(sealed)
	if err != nil {
		log.Printf("warning: cannot decrypt backup %s: %v", latest, err)
		return false
	}
	if err := os.WriteFile(s.dbPath, plain, 0600); err != nil {
		log.Printf("warning: backup restore write failed: %v", err)
		return false
	}
	log.Printf("restored database from encrypted backup %s", latest)
	return true
}

// closeStore checkpoints the WAL and closes the SQLite store.
// v2.7: called from the SIGTERM/SIGINT handler in main() so a killed
// server leaves a clean, checkpointed database behind instead of
// relying on WAL recovery. Caller must hold no persist transaction;
// the handler takes s.mu first, so no persist can be in flight.
func (s *server) closeStore() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db == nil {
		return
	}
	_, _ = s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
	_ = s.db.Close()
	s.db = nil
}
