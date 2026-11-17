#!/usr/bin/env python3
# patch_v230_selfsup_go.py — supervisor self-sufficiency, server side:
# retention.backupIntervalH (default 6h, range 1-24) + the backup ticker
# re-reads it every cycle + /api/admin/server-config (sup-only) for the
# session timeout (meta server.sessionTimeoutMin, default 30 min, range
# 5-480) + the three token-issue sites use the configured timeout.
# Anchor-based, idempotent, fail-loud.
import sys

MARK = 'v2.30-SELFSUP-GO'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


SERVER_CONFIG = '''
// --- server config (v2.30-SELFSUP): session timeout, supervisor-configured ---
// The session timeout (minutes) lives in meta as server.sessionTimeoutMin
// (default adminSessionMin = 30, range 5-480). It applies to tokens
// issued after the change; live sessions keep their original expiry.

// getSessionTimeoutMin reads the configured session timeout (minutes).
func (s *server) getSessionTimeoutMin() int {
\tif s.db == nil {
\t\treturn adminSessionMin
\t}
\tvar v string
\tif err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, "server.sessionTimeoutMin").Scan(&v); err == nil {
\t\tif n, err := strconv.Atoi(v); err == nil && n >= 5 && n <= 480 {
\t\t\treturn n
\t\t}
\t}
\treturn adminSessionMin
}

// handleServerConfig reads/writes the server config (supervisor only).
func (s *server) handleServerConfig(w http.ResponseWriter, r *http.Request) {
\tswitch r.Method {
\tcase http.MethodGet:
\t\ts.mu.RLock()
\t\tdefer s.mu.RUnlock()
\t\tif !s.supTokenValid(tokenFromRequest(r), s.clientIP(r)) {
\t\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\t\treturn
\t\t}
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "sessionTimeoutMin": s.getSessionTimeoutMin()})
\tcase http.MethodPost:
\t\tvar req struct {
\t\t\tToken             string `json:"token"`
\t\t\tSessionTimeoutMin int    `json:"sessionTimeoutMin"`
\t\t}
\t\tif err := json.NewDecoder(r.Body).Decode(&req); err != nil {
\t\t\twriteAdminErr(w, http.StatusBadRequest, "bad json")
\t\t\treturn
\t\t}
\t\ts.mu.Lock()
\t\tdefer s.mu.Unlock()
\t\tif !s.supTokenValid(req.Token, s.clientIP(r)) {
\t\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\t\treturn
\t\t}
\t\tif req.SessionTimeoutMin < 5 || req.SessionTimeoutMin > 480 {
\t\t\twriteAdminErr(w, http.StatusBadRequest, "sessionTimeoutMin out of range (5-480)")
\t\t\treturn
\t\t}
\t\tif s.db != nil {
\t\t\t_, _ = s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, "server.sessionTimeoutMin", strconv.Itoa(req.SessionTimeoutMin))
\t\t}
\t\ts.audit("sup", "server-config.set", fmt.Sprintf("sessionTimeoutMin=%d", req.SessionTimeoutMin))
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": true})
\tdefault:
\t\thttp.Error(w, "method not allowed", http.StatusMethodNotAllowed)
\t}
}

'''

TESTS = '''
// TestRetentionBackupIntervalH (v2.30-SELFSUP): the retention round-trip
// carries backupIntervalH (default 6); out-of-range values are refused.
func TestRetentionBackupIntervalH(t *testing.T) {
\ts := newStoreServer(t)
\tif got := s.getRetention().BackupIntervalH; got != 6 {
\t\tt.Fatalf("default backupIntervalH: want 6, got %d", got)
\t}
\tgood := map[string]any{
\t\t"token": "test-sup-token", "archiveAfterDays": 180,
\t\t"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": 12,
\t}
\tif rec := postJSON(t, s, s.handleRetention, good); rec.Code != 200 {
\t\tt.Fatalf("retention POST with backupIntervalH=12: want 200, got %d %s", rec.Code, rec.Body.String())
\t}
\tif got := s.getRetention().BackupIntervalH; got != 12 {
\t\tt.Fatalf("backupIntervalH after POST: want 12, got %d", got)
\t}
\tfor _, bad := range []int{0, 25} {
\t\tb := map[string]any{
\t\t\t"token": "test-sup-token", "archiveAfterDays": 180,
\t\t\t"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": bad,
\t\t}
\t\tif rec := postJSON(t, s, s.handleRetention, b); rec.Code != http.StatusBadRequest {
\t\t\tt.Fatalf("retention POST backupIntervalH=%d: want 400, got %d %s", bad, rec.Code, rec.Body.String())
\t\t}
\t}
\tif got := s.getRetention().BackupIntervalH; got != 12 {
\t\tt.Fatalf("rejected POST must not change backupIntervalH: want 12, got %d", got)
\t}
}

// TestServerConfigSessionTimeout (v2.30-SELFSUP): GET defaults to 30,
// a sup POST sets it (5-480), out-of-range and non-sup are refused.
func TestServerConfigSessionTimeout(t *testing.T) {
\ts := newStoreServer(t)
\tif got := s.getSessionTimeoutMin(); got != 30 {
\t\tt.Fatalf("default sessionTimeoutMin: want 30, got %d", got)
\t}
\tget := func(tok string) *httptest.ResponseRecorder {
\t\treq := httptest.NewRequest(http.MethodGet, "/api/admin/server-config?token="+tok, nil)
\t\treq.RemoteAddr = "127.0.0.1:1234"
\t\trec := httptest.NewRecorder()
\t\ts.handleServerConfig(rec, req)
\t\treturn rec
\t}
\tif rec := get("test-sup-token"); rec.Code != 200 {
\t\tt.Fatalf("server-config GET sup: want 200, got %d %s", rec.Code, rec.Body.String())
\t} else {
\t\tvar d struct {
\t\t\tOK                bool `json:"ok"`
\t\t\tSessionTimeoutMin int  `json:"sessionTimeoutMin"`
\t\t}
\t\tif err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil || !d.OK || d.SessionTimeoutMin != 30 {
\t\t\tt.Fatalf("server-config GET body: want {ok sessionTimeoutMin 30}, got %s (err %v)", rec.Body.String(), err)
\t\t}
\t}
\tif rec := get(opRefToken(t, s)); rec.Code != http.StatusUnauthorized {
\t\tt.Fatalf("server-config GET op: want 401, got %d %s", rec.Code, rec.Body.String())
\t}
\tif rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": 120}); rec.Code != 200 {
\t\tt.Fatalf("server-config POST 120: want 200, got %d %s", rec.Code, rec.Body.String())
\t}
\tif got := s.getSessionTimeoutMin(); got != 120 {
\t\tt.Fatalf("sessionTimeoutMin after POST: want 120, got %d", got)
\t}
\tfor _, bad := range []int{4, 481} {
\t\tif rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": bad}); rec.Code != http.StatusBadRequest {
\t\t\tt.Fatalf("server-config POST %d: want 400, got %d %s", bad, rec.Code, rec.Body.String())
\t\t}
\t}
\tif rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": opRefToken(t, s), "sessionTimeoutMin": 60}); rec.Code != http.StatusUnauthorized {
\t\tt.Fatalf("server-config POST op: want 401, got %d %s", rec.Code, rec.Body.String())
\t}
\tif got := s.getSessionTimeoutMin(); got != 120 {
\t\tt.Fatalf("rejected POSTs must not change sessionTimeoutMin: want 120, got %d", got)
\t}
}
'''


def patch_ops(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            """type retentionSettings struct {
\tArchiveAfterDays    int `json:"archiveAfterDays"`
\tPurgeTrashAfterDays int `json:"purgeTrashAfterDays"`
\tBackupKeep          int `json:"backupKeep"`
}""",
            """type retentionSettings struct {
\tArchiveAfterDays    int `json:"archiveAfterDays"`
\tPurgeTrashAfterDays int `json:"purgeTrashAfterDays"`
\tBackupKeep          int `json:"backupKeep"`
\tBackupIntervalH     int `json:"backupIntervalH"` /* v2.30-SELFSUP: automatic backup every N hours */
}""",
            'selfsup-go-ret-struct')
    s = rep(s,
            """\treturn retentionSettings{ArchiveAfterDays: 180, PurgeTrashAfterDays: 30, BackupKeep: 30}""",
            """\treturn retentionSettings{ArchiveAfterDays: 180, PurgeTrashAfterDays: 30, BackupKeep: 30, BackupIntervalH: 6}""",
            'selfsup-go-ret-default')
    s = rep(s,
            """\tget("retention.archiveAfterDays", &rt.ArchiveAfterDays)
\tget("retention.purgeTrashAfterDays", &rt.PurgeTrashAfterDays)
\tget("retention.backupKeep", &rt.BackupKeep)""",
            """\tget("retention.archiveAfterDays", &rt.ArchiveAfterDays)
\tget("retention.purgeTrashAfterDays", &rt.PurgeTrashAfterDays)
\tget("retention.backupKeep", &rt.BackupKeep)
\tget("retention.backupIntervalH", &rt.BackupIntervalH)""",
            'selfsup-go-ret-get')
    s = rep(s,
            """\t\tvar req struct {
\t\t\tToken               string `json:"token"`
\t\t\tArchiveAfterDays    int    `json:"archiveAfterDays"`
\t\t\tPurgeTrashAfterDays int    `json:"purgeTrashAfterDays"`
\t\t\tBackupKeep          int    `json:"backupKeep"`
\t\t}""",
            """\t\tvar req struct {
\t\t\tToken               string `json:"token"`
\t\t\tArchiveAfterDays    int    `json:"archiveAfterDays"`
\t\t\tPurgeTrashAfterDays int    `json:"purgeTrashAfterDays"`
\t\t\tBackupKeep          int    `json:"backupKeep"`
\t\t\tBackupIntervalH     int    `json:"backupIntervalH"`
\t\t}""",
            'selfsup-go-ret-req')
    s = rep(s,
            """\t\tif req.ArchiveAfterDays < 0 || req.ArchiveAfterDays > 3650 || req.PurgeTrashAfterDays < 0 || req.PurgeTrashAfterDays > 3650 || req.BackupKeep < 1 || req.BackupKeep > 365 {""",
            """\t\tif req.ArchiveAfterDays < 0 || req.ArchiveAfterDays > 3650 || req.PurgeTrashAfterDays < 0 || req.PurgeTrashAfterDays > 3650 || req.BackupKeep < 1 || req.BackupKeep > 365 || req.BackupIntervalH < 1 || req.BackupIntervalH > 24 {""",
            'selfsup-go-ret-validate')
    s = rep(s,
            """\t\t\tset("retention.archiveAfterDays", req.ArchiveAfterDays)
\t\t\tset("retention.purgeTrashAfterDays", req.PurgeTrashAfterDays)
\t\t\tset("retention.backupKeep", req.BackupKeep)""",
            """\t\t\tset("retention.archiveAfterDays", req.ArchiveAfterDays)
\t\t\tset("retention.purgeTrashAfterDays", req.PurgeTrashAfterDays)
\t\t\tset("retention.backupKeep", req.BackupKeep)
\t\t\tset("retention.backupIntervalH", req.BackupIntervalH)""",
            'selfsup-go-ret-set')
    s = rep(s,
            """\t\ts.audit("sup", "retention.set", fmt.Sprintf("archive=%d purgeTrash=%d backupKeep=%d", req.ArchiveAfterDays, req.PurgeTrashAfterDays, req.BackupKeep))""",
            """\t\ts.audit("sup", "retention.set", fmt.Sprintf("archive=%d purgeTrash=%d backupKeep=%d backupIntervalH=%d", req.ArchiveAfterDays, req.PurgeTrashAfterDays, req.BackupKeep, req.BackupIntervalH))""",
            'selfsup-go-ret-audit')
    s = rep(s,
            """// retentionSweep archives old closed tickets and purges expired trash.""",
            SERVER_CONFIG + """// retentionSweep archives old closed tickets and purges expired trash.""",
            'selfsup-go-server-config')
    open(path, 'w', encoding='utf-8').write(s)


def patch_main(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s,
            """\t// Backups every 6 hours (v2: RPO <= 6h scheduled, ~0 with a manual
\t// backup) + retention sweep once a day.
\tgo func() {
\t\tt := time.NewTicker(6 * time.Hour)
\t\tdefer t.Stop()
\t\tfor range t.C {
\t\t\ts.mu.RLock()
\t\t\ts.backup()
\t\t\ts.mu.RUnlock()
\t\t}
\t}()""",
            """\t// Backups on the supervisor-configured interval (v2.30-SELFSUP:
\t// retention.backupIntervalH, default 6h — RPO <= interval scheduled,
\t// ~0 with a manual backup) + retention sweep once a day. The
\t// interval is re-read every cycle, so a new setting applies from
\t// the next backup.
\tgo func() {
\t\tfor {
\t\t\ttime.Sleep(time.Duration(s.getRetention().BackupIntervalH) * time.Hour)
\t\t\ts.mu.RLock()
\t\t\ts.backup()
\t\t\ts.mu.RUnlock()
\t\t}
\t}()""",
            'selfsup-go-backup-ticker')
    s = rep(s,
            """\tmux.HandleFunc("/api/admin/retention", s.withCORS(s.handleRetention))                   /*v2: retention policy*/""",
            """\tmux.HandleFunc("/api/admin/retention", s.withCORS(s.handleRetention))                   /*v2: retention policy*/
\tmux.HandleFunc("/api/admin/server-config", s.withCORS(s.handleServerConfig))           /*v2.30-SELFSUP: session timeout (sup-only)*/""",
            'selfsup-go-route')
    s = rep(s,
            """\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "sup", IP: ip}""",
            """\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "sup", IP: ip} /* v2.30-SELFSUP: configured session timeout */""",
            'selfsup-go-token-sup')
    s = rep(s,
            """\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: entry.RoleID, OperatorID: entry.ID, ServerScope: entry.ServerScope}""",
            """\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "op", IP: ip, RoleID: entry.RoleID, OperatorID: entry.ID, ServerScope: entry.ServerScope} /* v2.30-SELFSUP: configured session timeout */""",
            'selfsup-go-token-op')
    s = rep(s,
            """\t\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(adminSessionMin * time.Minute), Kind: "session", Level: "op", IP: s.clientIP(r), RoleID: entry.RoleID, OperatorID: entry.ID, ServerScope: entry.ServerScope}""",
            """\t\ts.adminTokens[tok] = adminToken{Expires: time.Now().Add(time.Duration(s.getSessionTimeoutMin()) * time.Minute), Kind: "session", Level: "op", IP: s.clientIP(r), RoleID: entry.RoleID, OperatorID: entry.ID, ServerScope: entry.ServerScope} /* v2.30-SELFSUP: configured session timeout */""",
            'selfsup-go-token-reissue')
    open(path, 'w', encoding='utf-8').write(s)


def patch_tests(path):
    s = open(path, encoding='utf-8').read()
    if 'TestRetentionBackupIntervalH' in s:
        print('SKIP selfsup-go-tests (already applied)')
        return
    s = s.rstrip('\n') + '\n' + TESTS
    print('OK selfsup-go-tests')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch_ops('ops.go')
    patch_main('main.go')
    patch_tests('v230_test.go')
    print(f'patch_v230_selfsup_go ({MARK}) DONE')
