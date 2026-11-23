// store_test.go — v2 tests: SQLite store, record sync, migration,
// encrypted backup, retention sweep, schema migration, server search.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"
)

// ساخت سرور تستی با فروشگاه SQLite.
// Builds a test server with a SQLite store.
func newStoreServer(t *testing.T) *server {
	t.Helper()
	dir := t.TempDir()
	s := &server{
		state:       emptyState(),
		dir:         dir,
		dataPath:    filepath.Join(dir, "kb-data.json"),
		dbPath:      filepath.Join(dir, "kb-data.db"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
		portalFails: map[string]adminFail{},
		limiter:     newRateLimiter(),
		metrics:     &serverMetrics{startedAt: time.Now()},
	}
	s.admin.Sup = adminPwCreds{Salt: "00112233445566778899aabbccddeeff", Hash: testSupHash}
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	if err := s.openStore(); err != nil {
		t.Fatalf("openStore: %v", err)
	}
	s.state.normalize()
	return s
}

// فراخوانی POST با بدنه JSON در تست.
// Calls POST with a JSON body in a test.
func postJSON(t *testing.T, s *server, h http.HandlerFunc, body any) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

// تست مهاجرت فروشگاه از kb-data.json نسخه ۱.
// Test: store migration from a v1 kb-data.json.
func TestStoreMigrationFromJSON(t *testing.T) {
	dir := t.TempDir()
	// A v1-style kb-data.json with one user + one ticket.
	st := emptyState()
	st.Version = 7
	st.Users = []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی"}`)}
	st.Tickets = []json.RawMessage{json.RawMessage(`{"id":"T-1","code":"T-1","title":"تست"}`)}
	b, _ := json.Marshal(st)
	if err := os.WriteFile(filepath.Join(dir, "kb-data.json"), b, 0644); err != nil {
		t.Fatal(err)
	}
	s := &server{
		state: emptyState(), dir: dir,
		dataPath:    filepath.Join(dir, "kb-data.json"),
		dbPath:      filepath.Join(dir, "kb-data.db"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{}, adminFails: map[string]adminFail{},
	}
	s.load()
	if len(s.state.Users) != 1 || len(s.state.Tickets) != 1 {
		t.Fatalf("migrated state: users=%d tickets=%d", len(s.state.Users), len(s.state.Tickets))
	}
	if _, err := os.Stat(filepath.Join(dir, "kb-data.json.migrated-v2")); err != nil {
		t.Fatalf("original JSON was not renamed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "kb-data.json")); !os.IsNotExist(err) {
		t.Fatalf("kb-data.json still present after migration")
	}
	// DB file must be 0600.
	fi, err := os.Stat(filepath.Join(dir, "kb-data.db"))
	if err != nil {
		t.Fatal(err)
	}
	if fi.Mode().Perm() != 0600 {
		t.Fatalf("db perms = %o, want 0600", fi.Mode().Perm())
	}
	// Reboot from the DB alone: same data, same version.
	s2 := &server{
		state: emptyState(), dir: dir,
		dataPath:    filepath.Join(dir, "kb-data.json"),
		dbPath:      filepath.Join(dir, "kb-data.db"),
		backupDir:   filepath.Join(dir, "backups"),
		adminPath:   filepath.Join(dir, "admin.json"),
		adminTokens: map[string]adminToken{}, adminFails: map[string]adminFail{},
	}
	s2.load()
	if len(s2.state.Users) != 1 || s2.state.Version != 7 {
		t.Fatalf("reload from SQLite: users=%d version=%d", len(s2.state.Users), s2.state.Version)
	}
}

// تست رفت‌وبرگشت همگام‌سازی رکوردی و تعارض.
// Test: record sync round-trip and conflict.
func TestRecordSyncRoundTripAndConflict(t *testing.T) {
	s := newStoreServer(t)
	// Seed one user via whole-state POST (bootstrap path with sup token).
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// Pull records since 0: the user must appear with a version.
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleRecordsGet(w, req)
	if w.Code != 200 {
		t.Fatalf("records GET: %d %s", w.Code, w.Body.String())
	}
	var got struct {
		Version int              `json:"version"`
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	var userRec *recordSyncItem
	for i := range got.Records {
		if got.Records[i].Collection == "users" && got.Records[i].ID == "U-1" {
			userRec = &got.Records[i]
		}
	}
	if userRec == nil {
		t.Fatalf("user record missing from pull: %+v", got.Records)
	}
	// Update the user with the right baseVersion: applies.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"کریمی"}`),
			"baseVersion": userRec.Version}},
	})
	if rec.Code != 200 {
		t.Fatalf("record update: %d %s", rec.Code, rec.Body.String())
	}
	var upd struct {
		Applied   []string         `json:"applied"`
		Conflicts []recordConflict `json:"conflicts"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &upd)
	if len(upd.Applied) != 1 || len(upd.Conflicts) != 0 {
		t.Fatalf("update result: %+v", upd)
	}
	// Stale baseVersion on the same record: per-record 409, and the
	// server copy comes back in the conflict.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"X","lastName":"Y"}`),
			"baseVersion": userRec.Version}},
	})
	var upd2 struct {
		Applied   []string         `json:"applied"`
		Conflicts []recordConflict `json:"conflicts"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &upd2)
	if len(upd2.Conflicts) != 1 || len(upd2.Applied) != 0 {
		t.Fatalf("stale update: applied=%v conflicts=%v", upd2.Applied, upd2.Conflicts)
	}
	if !strings.Contains(string(upd2.Conflicts[0].ServerData), "کریمی") {
		t.Fatalf("conflict must carry the server copy, got %s", upd2.Conflicts[0].ServerData)
	}
	// The stale write did NOT change the stored user.
	if !strings.Contains(string(s.state.Users[0]), "کریمی") {
		t.Fatalf("stale write overwrote the record: %s", s.state.Users[0])
	}
	// Force (supervisor) overwrites even a stale record.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token", "force": true,
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"X","lastName":"Y"}`),
			"baseVersion": userRec.Version}},
	})
	_ = json.Unmarshal(rec.Body.Bytes(), &upd)
	if len(upd.Applied) != 1 {
		t.Fatalf("force update: %d %s", rec.Code, rec.Body.String())
	}
	// Delete via tombstone, then pull: the deletion arrives.
	var cur struct {
		Version int              `json:"version"`
		Records []recordSyncItem `json:"records"`
	}
	req2 := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req2.RemoteAddr = "127.0.0.1:1234"
	w2 := httptest.NewRecorder()
	s.handleRecordsGet(w2, req2)
	_ = json.Unmarshal(w2.Body.Bytes(), &cur)
	ver := 0
	for _, r := range cur.Records {
		if r.Collection == "users" && r.ID == "U-1" {
			ver = r.Version
		}
	}
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token":   "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1", "deleted": true, "baseVersion": ver}},
	})
	if rec.Code != 200 {
		t.Fatalf("record delete: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Users) != 0 {
		t.Fatalf("user not deleted: %d left", len(s.state.Users))
	}
}

// تست رفت‌وبرگشت بکاپ رمزشده.
// Test: encrypted backup round-trip.
func TestEncryptedBackupRoundTrip(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-9","firstName":"تست"}`)}
	s.state.Version = 3
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	s.backup()
	ents, err := os.ReadDir(s.backupDir)
	if err != nil || len(ents) != 1 {
		t.Fatalf("backups: %v %v", ents, err)
	}
	if !strings.HasSuffix(ents[0].Name(), ".db.enc") {
		t.Fatalf("backup must be encrypted (.db.enc), got %s", ents[0].Name())
	}
	if fi, _ := ents[0].Info(); fi.Mode().Perm() != 0600 {
		t.Fatalf("backup perms = %o, want 0600", fi.Mode().Perm())
	}
	// Simulate total loss of the live DB, then restore from the backup.
	if err := os.Remove(s.dbPath); err != nil {
		t.Fatal(err)
	}
	s.db.Close()
	s.db = nil
	if !s.restoreLatestBackupLocked() {
		t.Fatalf("restore from encrypted backup failed")
	}
	if err := s.openStore(); err != nil {
		t.Fatal(err)
	}
	any, err := s.loadFromStore()
	if err != nil || !any {
		t.Fatalf("load after restore: any=%v err=%v", any, err)
	}
	if len(s.state.Users) != 1 {
		t.Fatalf("restored users = %d, want 1", len(s.state.Users))
	}
	// SEC-AUDIT-H4: changing the supervisor password must NOT orphan old
	// backups — the backup key is independent of the supervisor hash.
	s.admin.Sup.Hash = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
	if err := os.Remove(s.dbPath); err != nil {
		t.Fatal(err)
	}
	s.db.Close()
	s.db = nil
	if !s.restoreLatestBackupLocked() {
		t.Fatalf("restore after supervisor password change failed (backups must survive a password change)")
	}
	if err := s.openStore(); err != nil {
		t.Fatal(err)
	}
	any, err = s.loadFromStore()
	if err != nil || !any || len(s.state.Users) != 1 {
		t.Fatalf("load after restore with new sup hash: any=%v users=%d err=%v", any, len(s.state.Users), err)
	}
	// A corrupted backup must not restore.
	s.db.Close()
	s.db = nil
	ents, err = os.ReadDir(s.backupDir)
	if err != nil || len(ents) != 1 {
		t.Fatalf("backups: %v %v", ents, err)
	}
	bad, err := os.ReadFile(filepath.Join(s.backupDir, ents[0].Name()))
	if err != nil {
		t.Fatal(err)
	}
	bad[len(bad)-1] ^= 0xff
	if err := os.WriteFile(filepath.Join(s.backupDir, ents[0].Name()), bad, 0600); err != nil {
		t.Fatal(err)
	}
	if s.restoreLatestBackupLocked() {
		t.Fatalf("restore succeeded with a corrupted backup")
	}
}

// TestAuditChainDeletion (SEC-AUDIT-M3): deleting the oldest rows or the
// newest rows must be caught by the tail/head anchors — the 500-row
// window alone could not see either.
func TestAuditChainDeletion(t *testing.T) {
	s := newStoreServer(t)
	for i := 0; i < 5; i++ {
		s.audit("sup", "test.row", "row")
	}
	check := func(want bool, what string) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/admin/audit?token=test-sup-token", nil)
		req.RemoteAddr = "127.0.0.1:1234"
		w := httptest.NewRecorder()
		s.handleAdminAudit(w, req)
		var res struct {
			ChainOk bool `json:"chainOk"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		if res.ChainOk != want {
			t.Fatalf("chainOk=%v after %s (want %v)", res.ChainOk, what, want)
		}
	}
	check(true, "clean chain")
	if _, err := s.db.Exec(`DELETE FROM server_audit WHERE id IN (SELECT id FROM server_audit ORDER BY id ASC LIMIT 2)`); err != nil {
		t.Fatal(err)
	}
	check(false, "deleting the 2 oldest rows")
	// Restore the chain, then delete the newest rows instead.
	if _, err := s.db.Exec(`DELETE FROM server_audit`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`DELETE FROM meta WHERE key='audit_head'`); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		s.audit("sup", "test.row", "row")
	}
	check(true, "rebuilt clean chain")
	if _, err := s.db.Exec(`DELETE FROM server_audit WHERE id IN (SELECT id FROM server_audit ORDER BY id DESC LIMIT 2)`); err != nil {
		t.Fatal(err)
	}
	check(false, "deleting the 2 newest rows")
}

// تست جاروی نگهداری (آرشیو/حذف قدیمی‌ها).
// Test: retention sweep (archive/purge old items).
func TestRetentionSweep(t *testing.T) {
	s := newStoreServer(t)
	old := time.Now().Add(-200 * 24 * time.Hour).Format(time.RFC3339)
	s.state.Tickets = []json.RawMessage{
		json.RawMessage(`{"id":"T-old","code":"T-1","title":"قدیمی","status":"closed","resolvedAt":"` + old + `"}`),
		json.RawMessage(`{"id":"T-new","code":"T-2","title":"تازه","status":"closed","resolvedAt":"` + time.Now().Format(time.RFC3339) + `"}`),
		json.RawMessage(`{"id":"T-open","code":"T-3","title":"باز","status":"open","createdAt":"` + old + `"}`),
	}
	s.state.Trash = []json.RawMessage{
		json.RawMessage(`{"id":"X-old","deletedAt":"` + old + `"}`),
		json.RawMessage(`{"id":"X-new","deletedAt":"` + time.Now().Format(time.RFC3339) + `"}`),
	}
	s.retentionSweep()
	if len(s.state.Tickets) != 3 {
		t.Fatalf("tickets after sweep: %d", len(s.state.Tickets))
	}
	var archived int
	for _, raw := range s.state.Tickets {
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		if m["archived"] == true {
			archived++
			if m["id"] != "T-old" {
				t.Fatalf("wrong ticket archived: %v", m["id"])
			}
		}
	}
	if archived != 1 {
		t.Fatalf("archived = %d, want 1", archived)
	}
	if len(s.state.Trash) != 1 {
		t.Fatalf("trash after sweep: %d, want 1", len(s.state.Trash))
	}
}

// تست مهاجرت اسکیما از v1 به v2.
// Test: schema migration from v1 to v2.
func TestSchemaMigrationV1ToV2(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "kb-data.db")
	s := &server{dir: dir, dbPath: dbPath, adminTokens: map[string]adminToken{}, adminFails: map[string]adminFail{}}
	// Build a schema-v1 database by hand: records + meta only.
	if err := s.openStore(); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`DROP TABLE IF EXISTS server_audit`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`UPDATE meta SET value='1' WHERE key='schema'`); err != nil {
		t.Fatal(err)
	}
	s.db.Close()
	s.db = nil
	// Reopen: migration must recreate the audit table and bump the version.
	if err := s.openStore(); err != nil {
		t.Fatal(err)
	}
	var v string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key='schema'`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	if v != "3" {
		t.Fatalf("schema version after migration = %s, want 3", v)
	}
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='server_audit'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("server_audit table missing after migration")
	}
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='portal_sessions'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("portal_sessions table missing after migration")
	}
}

// تست جست‌وجوی سرور و دفترچه تلفن.
// Test: server search and phone directory.
func TestServerSearchAndDirectory(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
		json.RawMessage(`{"id":"U-2","firstName":"سارا","lastName":"کریمی","nationalId":"0023456789","unit":"مالی","internalPhone":"2102"}`),
	}
	s.state.Version = 1
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/search?q="+urlQueryEscape("رضایی")+"&token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleSearch(w, req)
	if w.Code != 200 {
		t.Fatalf("search: %d %s", w.Code, w.Body.String())
	}
	var res struct {
		Count int `json:"count"`
		Hits  []struct {
			Title string `json:"title"`
		} `json:"hits"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res.Count != 1 {
		t.Fatalf("search hits = %d, want 1: %s", res.Count, w.Body.String())
	}
	// Directory: no national IDs, ever; v2.33-DIRECTORY: without q it is empty.
	req2 := httptest.NewRequest(http.MethodGet, "/api/directory", nil)
	w2 := httptest.NewRecorder()
	s.handleDirectory(w2, req2)
	if strings.Contains(w2.Body.String(), "0012345678") || strings.Contains(w2.Body.String(), "nationalId") {
		t.Fatalf("directory leaks national IDs: %s", w2.Body.String())
	}
	if strings.Contains(w2.Body.String(), "2101") {
		t.Fatalf("directory without q must be empty: %s", w2.Body.String())
	}
	req3 := httptest.NewRequest(http.MethodGet, "/api/directory?q="+urlQueryEscape("رضایی"), nil)
	w3 := httptest.NewRecorder()
	s.handleDirectory(w3, req3)
	if strings.Contains(w3.Body.String(), "0012345678") || strings.Contains(w3.Body.String(), "nationalId") {
		t.Fatalf("directory search leaks national IDs: %s", w3.Body.String())
	}
	if !strings.Contains(w3.Body.String(), "2101") {
		t.Fatalf("directory missing internal phone: %s", w3.Body.String())
	}
}

// اسکیپ مقدار برای کوئری URL در تست.
// Escapes a value for a URL query in a test.
func urlQueryEscape(s string) string {
	// Minimal escaping for the test (Persian text needs no escaping in a
	// query value except spaces, which we do not use here).
	return strings.ReplaceAll(s, " ", "%20")
}

// تست ارتقای هش قدیمی به bcrypt هنگام ورود.
// Test: legacy hash upgrades to bcrypt on verify.
func TestBcryptUpgradeOnVerify(t *testing.T) {
	s := newStoreServer(t)
	// Legacy SHA-256 row (as v1 stored it).
	legacy := sha256.Sum256([]byte("00112233445566778899aabbccddeeff" + "\n" + "1234"))
	s.admin.Sup.Hash = hex.EncodeToString(legacy[:])
	s.admin.Sup.Salt = "00112233445566778899aabbccddeeff"
	// The client sends SHA-256(salt + "\n" + password).
	clientHex := hex.EncodeToString(legacy[:])
	rec := postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": clientHex})
	if rec.Code != 200 {
		t.Fatalf("legacy verify: %d %s", rec.Code, rec.Body.String())
	}
	if !bcryptStored(s.admin.Sup.Hash) {
		t.Fatalf("stored hash was not upgraded to bcrypt: %q", s.admin.Sup.Hash)
	}
	// And the bcrypt row still verifies.
	rec = postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": clientHex})
	if rec.Code != 200 {
		t.Fatalf("bcrypt verify: %d %s", rec.Code, rec.Body.String())
	}
	// Wrong password still fails.
	rec = postJSON(t, s, s.handleAdminVerify, map[string]any{"which": "sup", "hash": "0000000000000000000000000000000000000000000000000000000000000000"})
	if rec.Code != 401 {
		t.Fatalf("wrong password: %d (want 401)", rec.Code)
	}
}

// تست زنجیره هش ممیزی.
// Test: audit hash chain.
func TestAuditHashChain(t *testing.T) {
	s := newStoreServer(t)
	s.audit("sup", "test.one", "first")
	s.audit("sup", "test.two", "second")
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM server_audit`).Scan(&n); err != nil || n != 2 {
		t.Fatalf("audit rows = %d, want 2", n)
	}
	// Tamper with the first row: the chain verification must catch it.
	if _, err := s.db.Exec(`UPDATE server_audit SET detail='forged' WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/admin/audit?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleAdminAudit(w, req)
	var res struct {
		ChainOk bool `json:"chainOk"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &res)
	if res.ChainOk {
		t.Fatalf("audit chain verified as OK after tampering")
	}
}

// تست محدودکننده نرخ.
// Test: rate limiter.
func TestRateLimiter(t *testing.T) {
	rl := newRateLimiter()
	for i := 0; i < 10; i++ {
		if !rl.allow("1.2.3.4:auth", 10, time.Minute) {
			t.Fatalf("request %d unexpectedly limited", i)
		}
	}
	if rl.allow("1.2.3.4:auth", 10, time.Minute) {
		t.Fatalf("11th auth request was not limited")
	}
	if !rl.allow("5.6.7.8:auth", 10, time.Minute) {
		t.Fatalf("a different IP was limited too")
	}
}

// تست خواندن‌ها وقتی رمز هست: توکن لازم است.
// Test: reads require a token when a password is set.
func TestAuthRequiredReads(t *testing.T) {
	s := newStoreServer(t) // sup hash is set -> reads require a token
	req := httptest.NewRequest(http.MethodGet, "/api/state", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleState(w, req)
	if w.Code != 401 {
		t.Fatalf("unauthenticated state read: %d (want 401)", w.Code)
	}
	req2 := httptest.NewRequest(http.MethodGet, "/api/state?token=test-sup-token", nil)
	req2.RemoteAddr = "127.0.0.1:1234"
	w2 := httptest.NewRecorder()
	s.handleState(w2, req2)
	if w2.Code != 200 {
		t.Fatalf("authenticated state read: %d (want 200)", w2.Code)
	}
	// A token bound to another IP is refused.
	s.adminTokens["bound-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup", IP: "10.0.0.9"}
	req3 := httptest.NewRequest(http.MethodGet, "/api/state?token=bound-token", nil)
	req3.RemoteAddr = "127.0.0.1:1234"
	w3 := httptest.NewRecorder()
	s.handleState(w3, req3)
	if w3.Code != 401 {
		t.Fatalf("IP-bound token from another IP: %d (want 401)", w3.Code)
	}
}

// TestC2RolesWriteAndUserDeleteBlockedForOp (SEC-AUDIT-C2): the audit's
// C2 proof was an op token injecting a roles record and deleting a user.
// Both are now refused (403), while a legitimate user edit by the same
// op token still applies, and a whole-state POST from the op cannot
// smuggle either change through (roles server-wins, the deleted user
// is kept). The supervisor can still do both (no regression).
func TestC2RolesWriteAndUserDeleteBlockedForOp(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "op-1"}
	// Seed one user + one role via sup.
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی"}`)},
		"roles": []json.RawMessage{json.RawMessage(`{"id":"role-op","name":"راهبر"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// 1. op injects a roles record -> 403 forbidden-collection.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-token",
		"records": []map[string]any{{"collection": "roles", "id": "role-evil",
			"data": json.RawMessage(`{"id":"role-evil","name":"Evil","level":"sup"}`), "baseVersion": 0}},
	})
	if rec.Code != 403 {
		t.Fatalf("op roles inject: status %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "forbidden-collection") {
		t.Fatalf("op roles inject: wrong error: %s", rec.Body.String())
	}
	// 2. op deletes the user -> 403 forbidden-record.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token":   "test-op-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1", "deleted": true, "baseVersion": 0}},
	})
	if rec.Code != 403 {
		t.Fatalf("op user delete: status %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "forbidden-record") {
		t.Fatalf("op user delete: wrong error: %s", rec.Body.String())
	}
	// 3. op edits the user (matrix-allowed) -> 200. v2.17-KEY-LOCK:
	// lastName is a key field, so the ungranted op's name change is
	// restored server-side; a non-key edit in the same record applies.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data": json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"کریمی","internalPhone":"09120000000"}`), "baseVersion": 1}},
	})
	if rec.Code != 200 {
		t.Fatalf("op user edit: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(string(s.state.Users[0]), "رضایی") || !strings.Contains(string(s.state.Users[0]), "09120000000") {
		t.Fatalf("op user edit: key-lock must restore lastName رضایی and keep the non-key edit: %s", string(s.state.Users[0]))
	}
	// 4. op whole-state POST omitting the user + injecting a role ->
	// 200 (v2.24-REFGATE, corrected): the injected role is
	// sanitized server-wins and the user is kept. A 403 here broke
	// legitimate saves (client seed roles vs fresh server) — see
	// refgate_v224_test.go TestRefGateWholeStateOpSeedRolesPass.
	rec = postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": "test-op-token",
		"users": []json.RawMessage{},
		"roles": []json.RawMessage{
			json.RawMessage(`{"id":"role-op","name":"راهبر"}`),
			json.RawMessage(`{"id":"role-evil","name":"Evil"}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("op whole-state POST: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if len(s.state.Users) != 1 || !strings.Contains(string(s.state.Users[0]), "رضایی") {
		t.Fatalf("op whole-state POST deleted the user: %v", s.state.Users)
	}
	if len(s.state.Roles) != 1 || strings.Contains(string(s.state.Roles[0]), "role-evil") {
		t.Fatalf("op whole-state POST injected a role: %v", s.state.Roles)
	}
	// 5. sup can still delete the user (no regression).
	// NOTE (v2.36-NIDWHOLE): the delete carries the RECORD's version, not
	// the state version — a whole-state POST leaves recVer untouched for
	// byte-identical rows (persistStateLocked bumps it only when the bytes
	// change), so the state version and the record version diverge after
	// step 4. The old unconditional reinjectNationalIDs re-marshal used to
	// bump recVer as a side effect; the byte-preserving IfBlank
	// replacement does not (v2.9 rule).
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token":   "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1", "deleted": true, "baseVersion": s.recVer["users\x00U-1"]}},
	})
	if rec.Code != 200 {
		t.Fatalf("sup user delete: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if len(s.state.Users) != 0 {
		t.Fatalf("sup user delete did not apply: %d left", len(s.state.Users))
	}
}

// TestM4FreshBootstrapNonLoopbackRefused (SEC-AUDIT-M4): on a fresh
// server (no supervisor password yet) the bootstrap opening applies
// only to loopback callers. A non-loopback IP gets 401 even with no
// token. (The LAN path cannot be exercised over live HTTP from inside
// this sandbox — the VM's own LAN IP routes to the gateway — so the
// handler is probed directly with a non-loopback RemoteAddr.)
func TestM4FreshBootstrapNonLoopbackRefused(t *testing.T) {
	s := newTestServer() // no sup hash: fresh server
	req := httptest.NewRequest(http.MethodGet, "/api/state", nil)
	req.RemoteAddr = "198.19.0.2:1234"
	w := httptest.NewRecorder()
	s.handleState(w, req)
	if w.Code != 401 {
		t.Fatalf("fresh state from non-loopback IP: %d (want 401)", w.Code)
	}
	req2 := httptest.NewRequest(http.MethodGet, "/api/state", nil)
	req2.RemoteAddr = "127.0.0.1:1234"
	w2 := httptest.NewRecorder()
	s.handleState(w2, req2)
	if w2.Code != 200 {
		t.Fatalf("fresh state from loopback: %d (want 200, bootstrap)", w2.Code)
	}
}

// TestMizitoRoleScoping (v2.3): per-record project/task visibility per role,
// write gates (403), whole-state merge, record-sync filtering and search.
func TestMizitoRoleScoping(t *testing.T) {
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-P02", Name: "وحید اصفهانی", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
		{ID: "R-P22", Name: "نسرین هاشمی", RoleID: "role-net", Scopes: []string{"بازرسی", "فناوری اطلاعات و ارتباطات", "منطقه ۲"}},
		{ID: "R-P12", Name: "عبدالله صادقی", RoleID: "role-sw", Scopes: []string{"مالی و اقتصادی"}},
	}
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-P02"}
	s.adminTokens["test-net-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-net", OperatorID: "R-P22"}
	s.adminTokens["test-sw-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-sw", OperatorID: "R-P12"}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{
			json.RawMessage(`{"id":"U-P002","firstName":"وحید","lastName":"اصفهانی"}`),
			json.RawMessage(`{"id":"U-P022","firstName":"نسرین","lastName":"هاشمی"}`),
			json.RawMessage(`{"id":"U-P012","firstName":"عبدالله","lastName":"صادقی"}`),
			json.RawMessage(`{"id":"U-P014","firstName":"سمیرا","lastName":"سلطانی"}`),
			json.RawMessage(`{"id":"U-P024","firstName":"سهراب","lastName":"هاشمی"}`),
		},
		"projects": []json.RawMessage{
			json.RawMessage(`{"id":"P1","name":"اتاق سرور","units":["فناوری اطلاعات و ارتباطات"],"memberIds":["U-P002"]}`),
			json.RawMessage(`{"id":"P2","name":"سامانه مالی","units":["مالی و اقتصادی"],"memberIds":["U-P012"]}`),
			json.RawMessage(`{"id":"P3","name":"شبکه منطقه ۲","units":["منطقه ۲"],"memberIds":["U-P024"]}`),
			json.RawMessage(`{"id":"P4","name":"شبکه منطقه ۵","units":["منطقه ۵"],"memberIds":["U-P024"]}`),
		},
		"tasks": []json.RawMessage{
			json.RawMessage(`{"id":"T1","title":"نصب رک","projectId":"P1","assigneeId":"U-P002","status":"todo"}`),
			json.RawMessage(`{"id":"T2","title":"بررسی UPS","projectId":"P1","assigneeId":"U-P012","status":"todo"}`),
			json.RawMessage(`{"id":"T3","title":"مهاجرت سامانه مالی","projectId":"P2","assigneeId":"U-P012","status":"todo"}`),
			json.RawMessage(`{"id":"T4","title":"تست فیبر","projectId":"P3","assigneeId":"U-P014","status":"todo"}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	getState := func(tok string) map[string]json.RawMessage {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/state?token="+tok, nil)
		req.RemoteAddr = "127.0.0.1:1234"
		r := httptest.NewRecorder()
		s.handleState(r, req)
		if r.Code != 200 {
			t.Fatalf("state get (%s): %d %s", tok, r.Code, r.Body.String())
		}
		var st map[string]json.RawMessage
		if err := json.Unmarshal(r.Body.Bytes(), &st); err != nil {
			t.Fatalf("state get (%s): bad json: %v", tok, err)
		}
		return st
	}
	idsOfList := func(arr []json.RawMessage) []string {
		out := []string{}
		for _, m := range arr {
			out = append(out, recordIDOf(m))
		}
		// Record edits append the record at the end of the list, so
		// order is not stable across writes — compare sorted.
		sort.Strings(out)
		return out
	}
	ids := func(raw json.RawMessage) []string {
		var arr []json.RawMessage
		_ = json.Unmarshal(raw, &arr)
		return idsOfList(arr)
	}
	// 1. op (وحید، منطقه ۱): P1 via membership; tasks T1 (own) + T2 (P1 visible).
	st := getState("test-op-token")
	if got := fmt.Sprint(ids(st["projects"])); got != "[P1]" {
		t.Fatalf("op projects: %s, want [P1]", got)
	}
	if got := fmt.Sprint(ids(st["tasks"])); got != "[T1 T2]" {
		t.Fatalf("op tasks: %s, want [T1 T2]", got)
	}
	// 2. net (نسرین): P1 + P3 by units; T1, T2, T4.
	st = getState("test-net-token")
	if got := fmt.Sprint(ids(st["projects"])); got != "[P1 P3]" {
		t.Fatalf("net projects: %s, want [P1 P3]", got)
	}
	if got := fmt.Sprint(ids(st["tasks"])); got != "[T1 T2 T4]" {
		t.Fatalf("net tasks: %s, want [T1 T2 T4]", got)
	}
	// 3. sw (عبدالله): P2 via membership + P1 via own task T2; T1 (P1 visible), T2, T3.
	st = getState("test-sw-token")
	if got := fmt.Sprint(ids(st["projects"])); got != "[P1 P2]" {
		t.Fatalf("sw projects: %s, want [P1 P2]", got)
	}
	if got := fmt.Sprint(ids(st["tasks"])); got != "[T1 T2 T3]" {
		t.Fatalf("sw tasks: %s, want [T1 T2 T3]", got)
	}
	// 4. search: op finds nothing for the hidden P2 task; sup finds it.
	search := func(tok, q string) int {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/search?q="+q+"&token="+tok, nil)
		req.RemoteAddr = "127.0.0.1:1234"
		r := httptest.NewRecorder()
		s.handleSearch(r, req)
		if r.Code != 200 {
			t.Fatalf("search (%s): %d %s", tok, r.Code, r.Body.String())
		}
		var d struct {
			Count int `json:"count"`
		}
		if err := json.Unmarshal(r.Body.Bytes(), &d); err != nil {
			t.Fatalf("search (%s): bad json: %v", tok, err)
		}
		return d.Count
	}
	if n := search("test-op-token", "مهاجرت"); n != 0 {
		t.Fatalf("op search مهاجرت: %d hits, want 0", n)
	}
	if n := search("test-sup-token", "مهاجرت"); n != 1 {
		t.Fatalf("sup search مهاجرت: %d hits, want 1", n)
	}
	// 5. record writes.
	postRecords := func(tok string, items []map[string]any) *httptest.ResponseRecorder {
		t.Helper()
		return postJSON(t, s, s.handleRecordsPost, map[string]any{"token": tok, "records": items})
	}
	// 5a. op edits out-of-scope P2 -> 403 forbidden-record.
	r := postRecords("test-op-token", []map[string]any{{"collection": "projects", "id": "P2",
		"data": json.RawMessage(`{"id":"P2","name":"هک‌شده","units":["مالی و اقتصادی"],"memberIds":["U-P012"]}`), "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("op edit P2: status %d, want 403 forbidden-record (%s)", r.Code, r.Body.String())
	}
	// 5b. op edits visible P1 -> 200.
	r = postRecords("test-op-token", []map[string]any{{"collection": "projects", "id": "P1",
		"data": json.RawMessage(`{"id":"P1","name":"اتاق سرور (به‌روز)","units":["فناوری اطلاعات و ارتباطات"],"memberIds":["U-P002"]}`), "baseVersion": s.state.Version}})
	if r.Code != 200 {
		t.Fatalf("op edit P1: status %d, want 200 (%s)", r.Code, r.Body.String())
	}
	// 5c. op creates a task in invisible P2 for someone else -> 403.
	r = postRecords("test-op-token", []map[string]any{{"collection": "tasks", "id": "T5",
		"data": json.RawMessage(`{"id":"T5","title":"کار پنهان","projectId":"P2","assigneeId":"U-P012","status":"todo"}`), "baseVersion": 0}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("op task in P2 for other: status %d, want 403 (%s)", r.Code, r.Body.String())
	}
	// 5d. op deletes T1 -> 403 (supervisor-only).
	r = postRecords("test-op-token", []map[string]any{{"collection": "tasks", "id": "T1", "deleted": true, "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("op delete T1: status %d, want 403 (%s)", r.Code, r.Body.String())
	}
	// 5e. sw creates a project -> 403 (sw sees only projects it is a member of).
	r = postRecords("test-sw-token", []map[string]any{{"collection": "projects", "id": "P9",
		"data": json.RawMessage(`{"id":"P9","name":"پروژه نرم‌افزاری","units":[],"memberIds":["U-P012"]}`), "baseVersion": 0}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("sw create project: status %d, want 403 (%s)", r.Code, r.Body.String())
	}
	// 5f. sw creates a task in P3 assigned to himself -> 200 (assignee rule:
	// the task is visible to him, and P3 becomes visible via that task).
	r = postRecords("test-sw-token", []map[string]any{{"collection": "tasks", "id": "T5",
		"data": json.RawMessage(`{"id":"T5","title":"بررسی لاگ سوییچ","projectId":"P3","assigneeId":"U-P012","status":"todo"}`), "baseVersion": 0}})
	if r.Code != 200 {
		t.Fatalf("sw own task in P3: status %d, want 200 (%s)", r.Code, r.Body.String())
	}
	st = getState("test-sw-token")
	if got := fmt.Sprint(ids(st["projects"])); got != "[P1 P2 P3]" {
		t.Fatalf("sw projects after own task in P3: %s, want [P1 P2 P3]", got)
	}
	// 5g. sw creates a task in P4 (still invisible to him — P3 became
	// visible via his own T5) for someone else -> 403.
	r = postRecords("test-sw-token", []map[string]any{{"collection": "tasks", "id": "T6",
		"data": json.RawMessage(`{"id":"T6","title":"کار دیگری","projectId":"P4","assigneeId":"U-P014","status":"todo"}`), "baseVersion": 0}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("sw task in P4 for other: status %d, want 403 (%s)", r.Code, r.Body.String())
	}
	// 6. whole-state POST from op: renames visible P1, omits invisible P2/P3
	// and T3/T4 -> 200, P1 renamed, invisible rows kept by the merge.
	opSt := getState("test-op-token")
	var opBody map[string]any
	b, _ := json.Marshal(opSt)
	_ = json.Unmarshal(b, &opBody)
	opBody["baseVersion"] = s.state.Version
	opBody["token"] = "test-op-token"
	projs := opBody["projects"].([]any)
	projs[0].(map[string]any)["name"] = "اتاق سرور (ادغام)"
	opBody["projects"] = projs
	r = postJSON(t, s, s.handleStatePost, opBody)
	if r.Code != 200 {
		t.Fatalf("op whole-state POST: %d %s", r.Code, r.Body.String())
	}
	if got := fmt.Sprint(idsOfList(s.state.Projects)); got != "[P1 P2 P3 P4]" {
		t.Fatalf("projects after op merge: %s, want [P1 P2 P3 P4]", got)
	}
	p1name := ""
	for _, raw := range s.state.Projects {
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		if m["id"] == "P1" {
			p1name, _ = m["name"].(string)
		}
	}
	if p1name != "اتاق سرور (ادغام)" {
		t.Fatalf("P1 name after op merge: %q, want renamed", p1name)
	}
	if got := fmt.Sprint(idsOfList(s.state.Tasks)); got != "[T1 T2 T3 T4 T5]" {
		t.Fatalf("tasks after op merge: %s, want [T1 T2 T3 T4 T5]", got)
	}
	// 7. record-sync GET as op: P1 live, P2 only as tombstone, T3 never live.
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-op-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rr := httptest.NewRecorder()
	s.handleRecordsGet(rr, req)
	if rr.Code != 200 {
		t.Fatalf("records get (op): %d %s", rr.Code, rr.Body.String())
	}
	var rg struct {
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &rg); err != nil {
		t.Fatalf("records get (op): bad json: %v", err)
	}
	seen := map[string]bool{}
	for _, it := range rg.Records {
		if !it.Deleted {
			seen[it.Collection+":"+it.ID] = true
		}
		if it.Collection == "projects" && it.ID == "P2" && !it.Deleted {
			t.Fatalf("records get (op): P2 delivered live")
		}
	}
	if !seen["projects:P1"] || !seen["tasks:T1"] || !seen["tasks:T2"] {
		t.Fatalf("records get (op): missing live P1/T1/T2: %v", seen)
	}
	if seen["tasks:T3"] || seen["tasks:T4"] {
		t.Fatalf("records get (op): hidden task delivered live: %v", seen)
	}
}
