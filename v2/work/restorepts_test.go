package main

// Restore-points tests (v2.40-RESTOREPTS): create/list/preview/restore/
// pin/delete + cap + schedule, all through the real handlers.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// فراخوانی هندلر نقاط بازیابی در تست.
// Calls the restore-points handler in a test.
func rpCall(t *testing.T, s *server, method, path string, body any) (int, map[string]any) {
	t.Helper()
	var rdr *bytes.Reader
	if body == nil {
		rdr = bytes.NewReader(nil)
	} else {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	rec := httptest.NewRecorder()
	s.handleRestorePoints(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

// تست رفت‌وبرگشت نقطه بازیابی: meta + رکورد تنظیمات.
// Test: restore-point round-trip for a meta setting and a settings record.
func TestRestorePointsRoundTrip(t *testing.T) {
	s := newStoreServer(t)
	// A meta setting (retention) + a settings record, then a point.
	rec := adPost(t, s, s.handleRetention, map[string]any{
		"token": "test-sup-token", "archiveAfterDays": 181,
		"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": 6,
	})
	if rec.Code != 200 {
		t.Fatalf("retention set: %d %s", rec.Code, rec.Body.String())
	}
	s.state.Roles = []json.RawMessage{
		json.RawMessage(`{"id":"role-op","name":"راهبر","level":"op","caps":["tickets"]}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	code, out := rpCall(t, s, "POST", "/api/admin/restore-points", map[string]any{"token": "test-sup-token", "name": "p1"})
	if code != 201 {
		t.Fatalf("create: code=%d out=%v", code, out)
	}
	pt, _ := out["point"].(map[string]any)
	pid, _ := pt["id"].(string)
	if pid == "" {
		t.Fatalf("create: no id in %v", out)
	}
	// Change the setting + delete the role, then preview.
	rec = adPost(t, s, s.handleRetention, map[string]any{
		"token": "test-sup-token", "archiveAfterDays": 182,
		"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": 6,
	})
	if rec.Code != 200 {
		t.Fatalf("retention change: %d", rec.Code)
	}
	s.state.Roles = []json.RawMessage{}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	code, out = rpCall(t, s, "GET", "/api/admin/restore-points/"+pid+"/preview?token=test-sup-token", nil)
	if code != 200 {
		t.Fatalf("preview: code=%d out=%v", code, out)
	}
	pv, _ := out["preview"].(map[string]any)
	meta, _ := pv["meta"].(map[string]any)
	changed, _ := meta["changed"].([]any)
	found := false
	for _, k := range changed {
		if k == "retention.archiveAfterDays" {
			found = true
		}
	}
	if !found {
		t.Fatalf("preview: retention.archiveAfterDays not in changed: %v", meta)
	}
	records, _ := pv["records"].([]any)
	roleDiff := false
	for _, r := range records {
		if rm, _ := r.(map[string]any); rm["collection"] == "roles" && rm["added"] == float64(1) {
			roleDiff = true
		}
	}
	if !roleDiff {
		t.Fatalf("preview: roles +1 not in records diff: %v", records)
	}
	// Restore: retention back to 181, role back.
	code, out = rpCall(t, s, "POST", "/api/admin/restore-points/"+pid+"/restore", map[string]any{"token": "test-sup-token"})
	if code != 200 || out["ok"] != true {
		t.Fatalf("restore: code=%d out=%v", code, out)
	}
	rt := s.getRetention()
	if rt.ArchiveAfterDays != 181 {
		t.Fatalf("retention after restore: %d", rt.ArchiveAfterDays)
	}
	if len(s.state.Roles) != 1 {
		t.Fatalf("roles after restore: %d", len(s.state.Roles))
	}
	// Pin + delete + list.
	code, out = rpCall(t, s, "POST", "/api/admin/restore-points/"+pid+"/pin", map[string]any{"token": "test-sup-token", "pinned": true})
	if code != 200 || out["ok"] != true {
		t.Fatalf("pin: code=%d out=%v", code, out)
	}
	code, out = rpCall(t, s, "DELETE", "/api/admin/restore-points/"+pid, map[string]any{"token": "test-sup-token"})
	if code != 200 || out["ok"] != true {
		t.Fatalf("delete: code=%d out=%v", code, out)
	}
	code, out = rpCall(t, s, "GET", "/api/admin/restore-points?token=test-sup-token", nil)
	if code != 200 {
		t.Fatalf("list: code=%d", code)
	}
	if pts, _ := out["points"].([]any); len(pts) != 0 {
		t.Fatalf("list after delete: %d points", len(pts))
	}
	// A bad token is 401.
	code, _ = rpCall(t, s, "GET", "/api/admin/restore-points?token=bad", nil)
	if code != http.StatusUnauthorized {
		t.Fatalf("bad token: code=%d", code)
	}
}

// تست سقف ۳۰ نقطه + پین.
// Test: the 30-point cap keeps pinned points.
func TestRestorePointsCap(t *testing.T) {
	s := newStoreServer(t)
	s.mu.Lock()
	defer s.mu.Unlock()
	var pinnedID string
	for i := 0; i < 31; i++ {
		pt, err := s.createRestorePointLocked("", "", false)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			pinnedID = pt.ID
			if _, err := s.db.Exec(`UPDATE restore_points SET pinned=1 WHERE id=?`, pinnedID); err != nil {
				t.Fatal(err)
			}
		}
	}
	pts, err := s.listRestorePointsLocked()
	if err != nil {
		t.Fatal(err)
	}
	if len(pts) != 30 {
		t.Fatalf("cap: %d points (want 30)", len(pts))
	}
	kept := false
	for _, p := range pts {
		if p.ID == pinnedID {
			kept = true
		}
	}
	if !kept {
		t.Fatalf("cap: pinned point was deleted")
	}
}

// تست زمان‌بندی پیش‌فرض + ذخیره/خواندن.
// Test: default schedule + save/read + validation.
func TestRestoreSchedule(t *testing.T) {
	s := newStoreServer(t)
	st := s.getRestoreSchedule()
	if !st.Enabled || st.Hour != 2 || st.Freq != "daily" {
		t.Fatalf("default schedule: %+v", st)
	}
	code, out := rpCall(t, s, "POST", "/api/admin/restore-points/settings", map[string]any{
		"token": "test-sup-token", "enabled": false, "hour": 5, "freq": "weekly", "weekday": 0,
	})
	if code != 200 || out["ok"] != true {
		t.Fatalf("schedule save: code=%d out=%v", code, out)
	}
	st = s.getRestoreSchedule()
	if st.Enabled || st.Hour != 5 || st.Freq != "weekly" || st.Weekday != 0 {
		t.Fatalf("schedule after save: %+v", st)
	}
	code, _ = rpCall(t, s, "POST", "/api/admin/restore-points/settings", map[string]any{
		"token": "test-sup-token", "enabled": true, "hour": 25, "freq": "daily", "weekday": 6,
	})
	if code != http.StatusBadRequest {
		t.Fatalf("hour 25: code=%d (want 400)", code)
	}
	// The settings GET echoes the saved schedule.
	code, out = rpCall(t, s, "GET", "/api/admin/restore-points/settings?token=test-sup-token", nil)
	if code != 200 {
		t.Fatalf("schedule get: code=%d", code)
	}
	sch, _ := out["schedule"].(map[string]any)
	if sch["hour"] != float64(5) || sch["freq"] != "weekly" {
		t.Fatalf("schedule get: %v", sch)
	}
}

// تست: توکن معتبرِ غیرسرپرست روی نقاط بازیابی 403 و توکن نامعتبر 401 می‌گیرد.
// Test: a valid non-supervisor token gets 403 on restore points, an invalid token gets 401.
func TestRestorePointsNonSupForbidden(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op"}
	// توکن را از هدر می‌فرستیم نه از ?token= در URL (متن URL در ابزارها رداکت می‌شود).
	// Send the token via header, not a ?token= URL (URL text gets redacted by tooling).
	get := func(tok string) int {
		req := httptest.NewRequest(http.MethodGet, "/api/admin/restore-points", nil)
		req.Header.Set("X-KB-Token", tok)
		rec := httptest.NewRecorder()
		s.handleRestorePoints(rec, req)
		return rec.Code
	}
	if code := get("test-op-token"); code != 403 {
		t.Fatalf("op list: code=%d (want 403)", code)
	}
	code, _ := rpCall(t, s, "POST", "/api/admin/restore-points", map[string]any{"token": "test-op-token", "name": "x"})
	if code != 403 {
		t.Fatalf("op create: code=%d (want 403)", code)
	}
	if code := get("bad-token"); code != 401 {
		t.Fatalf("bad token: code=%d (want 401)", code)
	}
}
