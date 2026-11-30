// security.go — v2: SOC 2 gap closures (see soc2-readiness-fa.md §7).
//
//  1. CC6.1/CC6.6 — reads require a session token once a supervisor
//     password exists (GET /api/state, /api/records, /api/search). The
//     first-run bootstrap (no supervisor yet) stays open so a fresh
//     server can be seeded. /api/directory stays open by design: it
//     exposes only name/unit/internal phone/office/post (the printed
//     internal phone directory), never national IDs — documented in
//     REPORT-fa.md. Session tokens are bound to the IP that logged in.
//  2. CC6.4 — stored password hashes migrate from single-round SHA-256
//     to bcrypt (cost 10). The client still sends the SHA-256 hex it
//     always sent; the server bcrypts that value before storing it, and
//     transparently upgrades legacy hashes on the next successful login.
//     Nothing about the client protocol changes and no plaintext
//     password ever crosses the wire for local logins.
//  3. CC7.2/CC1.5 — server-side append-only audit log (server_audit)
//     with an HMAC-SHA-256 hash chain keyed by a stable server key in
//     admin.json (SEC-AUDIT-M3; pre-v2.2 plain-SHA-256 rows still verify),
//     plus head/tail anchors in the meta table so deleting the newest or
//     oldest rows is detected. The client-side history log stays as a
//     convenience view; the server log is the authoritative one.
//     GET /api/admin/audit (sup) verifies the chain.
//  4. CC6.8 — per-IP rate limiting: auth endpoints 10/min, general API
//     300/min, 429 + Retry-After. Failed logins are audit-logged.
//  5. CC7.5/A1.2 — metrics endpoint for the monitoring panel:
//     GET /api/admin/metrics (sup): uptime, request/error counts,
//     slow requests, DB size, record count, last backup.
//
// The AD service-password key is decoupled from the supervisor hash in
// ad.go (stable ADKeySeed in admin.json) so the bcrypt migration cannot
// orphan the stored AD credentials.
package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const bcryptCost = 10

// --- server-side minimum password length (SEC-v2) ---
//
// The server only ever sees a SHA-256 hex of a password, never the
// password itself, so it cannot measure the plaintext length from the
// hash. A password-setting caller must therefore attest the length in
// one of two ways:
//   - "password": the plaintext itself. The server counts runes
//     (characters, not bytes — a Persian password counts by character),
//     rejects it below the minimum, and verifies it matches the "hash"
//     the client sent (SHA-256(salt + "\n" + password)). When "hash" is
//     absent the server computes it, so a caller may send only password.
//   - "pwLen": the rune count, attested by the caller.
//
// A hash-only request (password empty, pwLen absent) cannot be verified
// and is rejected (v2.73-HASH-ONLY, external-audit severe fix #2): the
// server cannot tell a 4-character password from a 40-character one
// behind a hash, so accepting it would void the minimum-length rule.
// All interactive client flows already send pwLen (or the plaintext
// password); the one hash-only caller left is the AD-linked roster add,
// whose stored hash is a random unusable value (login via AD/SSO only)
// — handleAdminRosterAdd skips the check for adLinked entries instead.
// Login/verify paths are NEVER length-checked: pilot passwords are 4
// characters and must keep working.
const minPasswordRunes = 10

// هش SHA-256 به hex.
// SHA-256 hash as hex.
func sha256HexString(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// checkNewPasswordLength enforces the minimum length for a password
// being set. It returns the hash to store (the client's hash, or the
// hash computed from "password" when that was supplied) and "" on
// success, or ("", reason) for a 400 response. A hash-only request (no
// password, no pwLen) is rejected: its length cannot be verified.
func checkNewPasswordLength(password string, pwLen *int, salt, hash string) (string, string) {
	if password != "" {
		if utf8.RuneCountInString(password) < minPasswordRunes {
			return "", "password too short (minimum 10 characters)"
		}
		if salt == "" {
			return "", "salt required with password"
		}
		want := sha256HexString(salt + "\n" + password)
		if hash != "" && !subtleCompare(want, hash) {
			return "", "password does not match hash"
		}
		return want, ""
	}
	if pwLen != nil && *pwLen < minPasswordRunes {
		return "", "password too short (minimum 10 characters)"
	}
	// v2.73-HASH-ONLY: no password and no attested length — the length
	// cannot be verified, so the request is rejected, not accepted.
	if password == "" && pwLen == nil {
		return "", "password length attestation required (send password or pwLen)"
	}
	return hash, ""
}

// --- password hashing (CC6.4) ---

// bcryptStored reports whether a stored hash is already bcrypt.
func bcryptStored(h string) bool {
	return strings.HasPrefix(h, "$2a$") || strings.HasPrefix(h, "$2b$") || strings.HasPrefix(h, "$2y$")
}

// storePasswordHash bcrypts the client-supplied SHA-256 hex before it is
// persisted. The input is already a hash, never a plaintext password.
func storePasswordHash(clientHex string) (string, error) {
	if !isHex(clientHex) || len(clientHex) != 64 {
		return "", fmt.Errorf("bad password hash")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(clientHex), bcryptCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// verifyStoredPassword checks a client-supplied SHA-256 hex against the
// stored hash. Returns (ok, needsUpgrade): legacy SHA-256 rows verify
// with constant-time compare and are flagged for transparent upgrade.
func verifyStoredPassword(stored, clientHex string) (bool, bool) {
	if bcryptStored(stored) {
		err := bcrypt.CompareHashAndPassword([]byte(stored), []byte(clientHex))
		return err == nil, false
	}
	if len(stored) != len(clientHex) || stored == "" || clientHex == "" {
		return false, false
	}
	return subtleCompare(stored, clientHex), true
}

// مقایسه ثابت‌زمان دو رشته (ضد timing attack).
// Constant-time string comparison (timing-attack resistant).
func subtleCompare(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	var diff byte
	for i := 0; i < len(a); i++ {
		diff |= a[i] ^ b[i]
	}
	return diff == 0
}

// hashMatch now delegates to the bcrypt-aware verifier; kept name for the
// existing call sites. NOTE: legacy callers that only need a boolean
// keep working; upgrade is handled by the verify handlers.
func hashMatch(stored, given string) bool {
	ok, _ := verifyStoredPassword(stored, given)
	return ok
}

// --- token IP binding (CC6.6) ---

// --- authenticated reads (CC6.1) ---

// readAllowed mirrors stateWriteAllowed for GETs: open only on a fresh
// server with no supervisor password yet; otherwise a valid session token.
// SEC-AUDIT-M4: the first-run open window is localhost-only — anyone on
// the LAN must not be able to read the seed or claim the supervisor.
func isLoopbackIP(ip string) bool {
	parsed := net.ParseIP(strings.TrimSpace(ip))
	return parsed != nil && parsed.IsLoopback()
}

// آیا خواندن وضعیت مجاز است (توکن، یا سرور تازه از لوپ‌بک).
// Whether reading state is allowed (token, or a fresh server from loopback).
func (s *server) readAllowed(tok, ip string) bool {
	if tok != "" {
		if _, ok := s.adminTokenValid(tok, "session", ip); ok {
			return true
		}
	}
	return s.admin.Sup.Hash == "" && isLoopbackIP(ip)
}

// توکن از کوئری یا هدر X-KB-Token.
// Token from query or the X-KB-Token header.
func tokenFromRequest(r *http.Request) string {
	if t := r.URL.Query().Get("token"); t != "" {
		return t
	}
	return r.Header.Get("X-KB-Token")
}

// --- server-side audit log, hash-chained (CC7.2) ---

func (s *server) audit(actor, action, detail string) {
	if s.db == nil {
		return
	}
	if len(detail) > 2000 {
		detail = detail[:2000]
	}
	ts := time.Now().Format(time.RFC3339Nano)
	s.auditMu.Lock()
	defer s.auditMu.Unlock()
	var prev string
	_ = s.db.QueryRow(`SELECT hash FROM server_audit ORDER BY id DESC LIMIT 1`).Scan(&prev)
	h := s.auditRowHash(prev, ts, actor, action, detail)
	// v2.4.4: the row insert + the head-anchor upsert are one transaction
	// now (one fsync instead of two autocommit writes per audited call —
	// every POST /api/records audits, so this was two fsyncs per save).
	// audit() is never called while another tx is open (callers audit
	// after their persist returns), so Begin() cannot deadlock.
	tx, err := s.db.Begin()
	if err != nil {
		log.Printf("warning: audit begin failed: %v", err)
		return
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`INSERT INTO server_audit(ts, actor, action, detail, prev_hash, hash) VALUES(?,?,?,?,?,?)`,
		ts, actor, action, detail, prev, h); err != nil {
		log.Printf("warning: audit insert failed: %v", err)
		return
	}
	// SEC-AUDIT-M3: head anchor — the newest row's hash is pinned in the
	// meta table so deleting the newest rows is detectable at verify time.
	if _, err := tx.Exec(`INSERT INTO meta(key,value) VALUES('audit_head',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, h); err != nil {
		log.Printf("warning: audit head update failed: %v", err)
		return
	}
	if err := tx.Commit(); err != nil {
		log.Printf("warning: audit commit failed: %v", err)
		return
	}
}

// auditRowHash computes a row's chain hash: HMAC-SHA-256 with the stable
// server audit key (SEC-AUDIT-M3). Without a key yet (hand-built test
// servers, pre-v2.2 admin.json) it falls back to the legacy plain
// SHA-256, which the verifier still accepts for old rows.
func (s *server) auditRowHash(prev, ts, actor, action, detail string) string {
	msg := prev + "|" + ts + "|" + actor + "|" + action + "|" + detail
	if key, err := hex.DecodeString(s.admin.AuditKey); err == nil && len(key) == 32 {
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte(msg))
		return hex.EncodeToString(mac.Sum(nil))
	}
	sum := sha256.Sum256([]byte(msg))
	return hex.EncodeToString(sum[:])
}

// auditRowHashOK accepts a row hash computed either way (HMAC for new
// rows, legacy plain SHA-256 for pre-v2.2 rows).
func (s *server) auditRowHashOK(prev, ts, actor, action, detail, want string) bool {
	if s.auditRowHash(prev, ts, actor, action, detail) == want {
		return true
	}
	sum := sha256.Sum256([]byte(prev + "|" + ts + "|" + actor + "|" + action + "|" + detail))
	return hex.EncodeToString(sum[:]) == want
}

// tokenActor returns a short audit-log actor label for a session token.
// Callers hold s.mu (state/records handlers), so the roster read is safe.
func (s *server) tokenActor(tok, ip string) string {
	if tok == "" {
		return "system" // first-run bootstrap: no session yet
	}
	t, ok := s.adminTokenValid(tok, "session", ip)
	if !ok {
		return "unknown"
	}
	if t.Level == "sup" {
		return "sup"
	}
	if t.OperatorID != "" {
		for _, e := range s.admin.Roster {
			if e.ID == t.OperatorID {
				return "op:" + e.Name
			}
		}
	}
	if t.RoleID != "" {
		return "op:" + t.RoleID
	}
	return "op"
}

// هندلر خواندن لاگ ممیزی (فقط سرپرست).
// Handler: read the audit log (supervisor only).
func (s *server) handleAdminAudit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	rows := []map[string]any{}
	chainOK := true
	if s.db != nil {
		rs, err := s.db.Query(`SELECT id, ts, actor, action, detail, prev_hash, hash FROM server_audit ORDER BY id DESC LIMIT 500`)
		if err == nil {
			var nextHash string // hash of the row newer than the current one
			var newestHash, oldestPrevHash string
			var minID int64 = -1
			first := true
			for rs.Next() {
				var id int64
				var ts, actor, action, detail, prevHash, hash string
				if err := rs.Scan(&id, &ts, &actor, &action, &detail, &prevHash, &hash); err != nil {
					continue
				}
				// Recompute the row hash from its content (HMAC; legacy
				// plain SHA-256 rows still verify): any edit to
				// ts/actor/action/detail breaks it. Then check the link:
				// this row's hash must equal the newer row's prev_hash.
				if !s.auditRowHashOK(prevHash, ts, actor, action, detail, hash) {
					chainOK = false
				}
				if !first && nextHash != hash {
					chainOK = false
				}
				if first {
					newestHash = hash
				}
				oldestPrevHash = prevHash
				minID = id
				nextHash = prevHash
				first = false
				rows = append(rows, map[string]any{"ts": ts, "actor": actor, "action": action, "detail": detail})
			}
			rs.Close()
			// SEC-AUDIT-M3: anchors. The tail anchor catches deletion of
			// the oldest rows (the 500-row window alone cannot see them):
			// the oldest row in the window must link to the row just
			// older than the window, or be the genesis row (prev "").
			// The head anchor catches deletion of the newest rows: the
			// newest row's hash must match the pinned head in meta.
			if len(rows) > 0 && minID >= 0 {
				var olderHash string
				err := s.db.QueryRow(`SELECT hash FROM server_audit WHERE id < ? ORDER BY id DESC LIMIT 1`, minID).Scan(&olderHash)
				if err == sql.ErrNoRows {
					if oldestPrevHash != "" {
						chainOK = false
					}
				} else if err == nil && olderHash != oldestPrevHash {
					chainOK = false
				}
				var head string
				if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='audit_head'`).Scan(&head); err == nil && head != "" && head != newestHash {
					chainOK = false
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "chainOk": chainOK, "rows": rows})
}

// --- rate limiting (CC6.8) ---

type rateBucket struct {
	windowStart time.Time
	count       int
}

type rateLimiter struct {
	mu      sync.Mutex
	buckets map[string]*rateBucket
}

// محدودکننده نرخ تازه.
// A fresh rate limiter.
func newRateLimiter() *rateLimiter { return &rateLimiter{buckets: map[string]*rateBucket{}} }

// allow returns true when the key may proceed (limit per window).
func (rl *rateLimiter) allow(key string, limit int, window time.Duration) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	b, ok := rl.buckets[key]
	if !ok || now.Sub(b.windowStart) >= window {
		rl.buckets[key] = &rateBucket{windowStart: now, count: 1}
		return true
	}
	if b.count >= limit {
		return false
	}
	b.count++
	return true
}

// پاک‌کردن سطل‌های قدیمی محدودکننده نرخ.
// Sweeps stale rate-limiter buckets.
func (rl *rateLimiter) sweep() {
	rl.mu.Lock()
	defer rl.mu.Unlock()
	now := time.Now()
	for k, b := range rl.buckets {
		if now.Sub(b.windowStart) > time.Hour {
			delete(rl.buckets, k)
		}
	}
}

// --- metrics (A1.2 / monitoring) ---

type serverMetrics struct {
	startedAt    time.Time
	requests     int64
	authFails    int64
	conflicts409 int64
	slowReqs     int64
	lastBackup   time.Time
	lastBackupMu sync.Mutex
}

// ثبت زمان آخرین بکاپ (متریک).
// Records the last backup time (metric).
func (m *serverMetrics) noteBackup() {
	m.lastBackupMu.Lock()
	m.lastBackup = time.Now()
	m.lastBackupMu.Unlock()
}

// میان‌افزار شمارش درخواست و ثبت درخواست‌های کند (بیش از ۵۰۰ms).
// Middleware counting requests and logging slow ones (>500ms).
func (m *serverMetrics) counted(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		atomic.AddInt64(&m.requests, 1)
		rw := &statusRecorder{ResponseWriter: w, status: 200}
		next(rw, r)
		if d := time.Since(start); d > 500*time.Millisecond {
			atomic.AddInt64(&m.slowReqs, 1)
			log.Printf("slow request: %s %s %d %v", r.Method, r.URL.Path, rw.status, d)
		}
		if rw.status == http.StatusConflict {
			atomic.AddInt64(&m.conflicts409, 1)
		}
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

// ثبت کد وضعیت پاسخ.
// Records the response status code.
func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// هندلر متریک‌های سرور (فقط سرپرست).
// Handler: server metrics (supervisor only).
func (s *server) handleAdminMetrics(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	var dbBytes int64
	if fi, err := os.Stat(s.dbPath); err == nil {
		dbBytes = fi.Size()
	}
	records := 0
	if s.db != nil {
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&records)
	}
	lastBackup := ""
	s.metrics.lastBackupMu.Lock()
	if !s.metrics.lastBackup.IsZero() {
		lastBackup = s.metrics.lastBackup.Format(time.RFC3339)
	}
	s.metrics.lastBackupMu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":           true,
		"uptimeSec":    int(time.Since(s.metrics.startedAt).Seconds()),
		"version":      s.state.Version,
		"requests":     atomic.LoadInt64(&s.metrics.requests),
		"authFails":    atomic.LoadInt64(&s.metrics.authFails),
		"conflicts409": atomic.LoadInt64(&s.metrics.conflicts409),
		"slowRequests": atomic.LoadInt64(&s.metrics.slowReqs),
		"dbBytes":      dbBytes,
		"records":      records,
		"lastBackup":   lastBackup,
		"tls":          s.tlsEnabled,
	})
}
