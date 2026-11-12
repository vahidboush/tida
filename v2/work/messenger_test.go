package main

// v2.7-MSG tests: پیام‌رسان — group/channel messenger.
// v2.7-MSG tests: group + channel messenger.
// Covers: supervisor-only creation, 3-space cap, membership-gated
// list/detail, group vs channel write rules, read/unread, admin
// management (transfer, member/writer edits, close), auth, and
// persistence of spaces/messages through the SQLite store.
// (Persian: ساخت فقط سرپرست، سقف ۳ فضا، دیده‌شدن فقط برای اعضا،
// قانون نوشتن گروه در برابر کانال، خوانده‌شدن/خوانده‌نشده، مدیریت
// فضا، احراز هویت، و ماندگاری در SQLite.)

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// msgTestServer builds a test server on a given dir (mirrors
// newStoreServer but keeps the dir, so a second server can reload the
// same SQLite file and prove persistence).
// (Persian: سرور تستی روی یک پوشه مشخص — تا سرور دوم همان فایل SQLite
// را دوباره بخواند و ماندگاری ثابت شود.)
func msgTestServer(t *testing.T, dir string) *server {
	t.Helper()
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

// سید فضاها و کاربران برای تست پیام‌رسان.
// Seeds spaces and users for messenger tests.
func msgTestSeed(t *testing.T, s *server) {
	t.Helper()
	ablaghTestRoster(s)
	// A guest roster entry: guests must never join a space.
	s.admin.Roster = append(s.admin.Roster, adminRosterEntry{ID: "R-GUEST", Name: "مهمان", RoleID: "role-guest"})
	s.adminTokens["test-op-op2"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP2", RoleID: "role-op"}
}

// فراخوانی هندلر پیام‌رسان در تست.
// Calls a messenger handler in a test.
func msgTestCall(t *testing.T, s *server, h http.HandlerFunc, method, path, token string, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	var b []byte
	if body != nil {
		b, _ = json.Marshal(body)
	}
	req := httptest.NewRequest(method, path, bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	if token != "" {
		req.Header.Set("X-KB-Token", token)
	}
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

// دیکد پاسخ JSON هندلر پیام‌رسان در تست.
// Decodes a messenger handler JSON response in a test.
func msgTestDecode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("decode response: %v (%s)", err, rec.Body.String())
	}
	return d
}

// ساخت فضای پیام‌رسان در تست.
// Creates a messenger space in a test.
func msgTestCreateSpace(t *testing.T, s *server, name, kind string, members, writers []string, adminID string) string {
	t.Helper()
	body := map[string]any{"name": name, "kind": kind, "memberIds": members}
	if writers != nil {
		body["writerIds"] = writers
	}
	if adminID != "" {
		body["adminId"] = adminID
	}
	rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", body)
	if rec.Code != http.StatusOK {
		t.Fatalf("create space %q: status %d (%s)", name, rec.Code, rec.Body.String())
	}
	d := msgTestDecode(t, rec)
	space, _ := d["space"].(map[string]any)
	id, _ := space["id"].(string)
	if id == "" {
		t.Fatalf("create space %q: no id in response (%s)", name, rec.Body.String())
	}
	return id
}

// تست ساخت فضا: فقط سرپرست.
// Test: creating a space requires supervisor.
func TestMsgCreateRequiresSup(t *testing.T) {
	s := newStoreServer(t)
	msgTestSeed(t, s)
	// No token → 401.
	rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "", map[string]any{"name": "X", "kind": "group", "memberIds": []string{"R-OP1"}})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("no token: got %d, want 401", rec.Code)
	}
	// Operator → 403.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-op-op1", map[string]any{"name": "X", "kind": "group", "memberIds": []string{"R-OP1"}})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("operator create: got %d, want 403", rec.Code)
	}
	// Bad kind → 400.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "X", "kind": "dm", "memberIds": []string{"R-OP1"}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad kind: got %d, want 400", rec.Code)
	}
	// Unknown member → 400.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "X", "kind": "group", "memberIds": []string{"R-NOPE"}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("unknown member: got %d, want 400", rec.Code)
	}
	// Guest member → 400.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "X", "kind": "group", "memberIds": []string{"R-GUEST"}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("guest member: got %d, want 400", rec.Code)
	}
	// Channel without writers → 400.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "X", "kind": "channel", "memberIds": []string{"R-OP1", "R-SW1"}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("channel without writers: got %d, want 400", rec.Code)
	}
	// Admin not a member → 400.
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "X", "kind": "group", "memberIds": []string{"R-OP1"}, "adminId": "R-SW1"})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("admin not member: got %d, want 400", rec.Code)
	}
	// Three spaces OK, the fourth → 400 (cap).
	msgTestCreateSpace(t, s, "فضا ۱", "group", []string{"R-OP1", "R-SW1"}, nil, "")
	msgTestCreateSpace(t, s, "فضا ۲", "group", []string{"R-OP1", "R-NET1"}, nil, "")
	msgTestCreateSpace(t, s, "فضا ۳", "channel", []string{"R-OP1", "R-SW1"}, []string{"R-SW1"}, "")
	rec = msgTestCall(t, s, s.handleMessengerSpaces, http.MethodPost, "/api/messenger/spaces", "test-sup-token", map[string]any{"name": "فضا ۴", "kind": "group", "memberIds": []string{"R-OP1"}})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("4th space: got %d, want 400", rec.Code)
	}
}

// تست دیده‌شدن فضاها (فقط اعضا).
// Test: space list visibility (members only).
func TestMsgListVisibility(t *testing.T) {
	s := newStoreServer(t)
	msgTestSeed(t, s)
	g := msgTestCreateSpace(t, s, "گروه عمومی", "group", []string{"R-OP1", "R-SW1"}, nil, "R-OP1")
	c := msgTestCreateSpace(t, s, "کانال اطلاع‌رسانی", "channel", []string{"R-SW1", "R-NET1"}, []string{"R-SW1"}, "R-SW1")
	list := func(tok string) []any {
		rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodGet, "/api/messenger/spaces", tok, nil)
		if rec.Code != http.StatusOK {
			t.Fatalf("list as %q: status %d (%s)", tok, rec.Code, rec.Body.String())
		}
		d := msgTestDecode(t, rec)
		arr, _ := d["spaces"].([]any)
		return arr
	}
	// R-OP1: only the group.
	got := list("test-op-op1")
	if len(got) != 1 || aiStr(got[0].(map[string]any), "id") != g {
		t.Fatalf("R-OP1 sees %d spaces, want 1 (the group)", len(got))
	}
	// R-NET1: only the channel.
	got = list("test-op-net1")
	if len(got) != 1 || aiStr(got[0].(map[string]any), "id") != c {
		t.Fatalf("R-NET1 sees %d spaces, want 1 (the channel)", len(got))
	}
	// R-OP2: member of nothing → none.
	if got := list("test-op-op2"); len(got) != 0 {
		t.Fatalf("R-OP2 sees %d spaces, want 0", len(got))
	}
	// Supervisor: both.
	if got := list("test-sup-token"); len(got) != 2 {
		t.Fatalf("sup sees %d spaces, want 2", len(got))
	}
	// No token → 401.
	rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodGet, "/api/messenger/spaces", "", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("list without token: got %d, want 401", rec.Code)
	}
}

// تست قوانین نوشتن (گروه: همه، کانال: فقط نویسنده‌ها).
// Test: write rules (group: everyone, channel: writers only).
func TestMsgWriteRules(t *testing.T) {
	s := newStoreServer(t)
	msgTestSeed(t, s)
	g := msgTestCreateSpace(t, s, "گروه", "group", []string{"R-OP1", "R-SW1"}, nil, "R-OP1")
	c := msgTestCreateSpace(t, s, "کانال", "channel", []string{"R-SW1", "R-NET1"}, []string{"R-SW1"}, "R-SW1")
	post := func(spaceID, tok, text string) *httptest.ResponseRecorder {
		return msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+spaceID+"/messages", tok, map[string]any{"text": text})
	}
	// Group member writes → 200.
	if rec := post(g, "test-op-sw1", "سلام گروه"); rec.Code != http.StatusOK {
		t.Fatalf("group member post: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	// Non-member posts to the group → 404 (the space does not exist for them).
	if rec := post(g, "test-op-net1", "سلام"); rec.Code != http.StatusNotFound {
		t.Fatalf("non-member post: got %d, want 404", rec.Code)
	}
	// Channel: non-writer member → 403.
	if rec := post(c, "test-op-net1", "سلام"); rec.Code != http.StatusForbidden {
		t.Fatalf("channel non-writer post: got %d, want 403", rec.Code)
	}
	// Channel: writer → 200; supervisor → 200.
	if rec := post(c, "test-op-sw1", "اطلاعیه"); rec.Code != http.StatusOK {
		t.Fatalf("channel writer post: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if rec := post(c, "test-sup-token", "از طرف سرپرست"); rec.Code != http.StatusOK {
		t.Fatalf("sup post: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	// Empty text → 400; too long → 400.
	if rec := post(g, "test-op-op1", "   "); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty post: got %d, want 400", rec.Code)
	}
	if rec := post(g, "test-op-op1", strings.Repeat("x", 2001)); rec.Code != http.StatusBadRequest {
		t.Fatalf("long post: got %d, want 400", rec.Code)
	}
	// Unauthenticated → 401.
	if rec := post(g, "", "سلام"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("anon post: got %d, want 401", rec.Code)
	}
}

// تست خواندن پیام و شمارش خوانده‌نشده.
// Test: reading messages and unread counts.
func TestMsgReadAndUnread(t *testing.T) {
	s := newStoreServer(t)
	msgTestSeed(t, s)
	g := msgTestCreateSpace(t, s, "گروه", "group", []string{"R-OP1", "R-SW1"}, nil, "R-OP1")
	// R-SW1 posts; R-OP1 has 1 unread, R-SW1 has 0 (own message).
	rec := msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+g+"/messages", "test-op-sw1", map[string]any{"text": "خبر تازه"})
	if rec.Code != http.StatusOK {
		t.Fatalf("post: %d (%s)", rec.Code, rec.Body.String())
	}
	unreadOf := func(tok string) int {
		rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodGet, "/api/messenger/spaces", tok, nil)
		d := msgTestDecode(t, rec)
		arr, _ := d["spaces"].([]any)
		if len(arr) != 1 {
			t.Fatalf("list: %d spaces", len(arr))
		}
		n, _ := arr[0].(map[string]any)["unread"].(float64)
		return int(n)
	}
	if n := unreadOf("test-op-op1"); n != 1 {
		t.Fatalf("R-OP1 unread = %d, want 1", n)
	}
	if n := unreadOf("test-op-sw1"); n != 0 {
		t.Fatalf("R-SW1 unread = %d, want 0", n)
	}
	// Mark read → 0.
	rec = msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+g+"/read", "test-op-op1", map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("read: %d (%s)", rec.Code, rec.Body.String())
	}
	if n := unreadOf("test-op-op1"); n != 0 {
		t.Fatalf("after read, R-OP1 unread = %d, want 0", n)
	}
}

// تست مدیریت فضا (تغییر اعضا/نویسنده‌ها).
// Test: space management (changing members/writers).
func TestMsgManage(t *testing.T) {
	s := newStoreServer(t)
	msgTestSeed(t, s)
	c := msgTestCreateSpace(t, s, "کانال", "channel", []string{"R-SW1", "R-NET1"}, []string{"R-SW1"}, "R-SW1")
	manage := func(tok string, body map[string]any) *httptest.ResponseRecorder {
		return msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+c+"/manage", tok, body)
	}
	// Non-admin member (R-NET1) cannot manage → 403.
	if rec := manage("test-op-net1", map[string]any{"name": "تازه"}); rec.Code != http.StatusForbidden {
		t.Fatalf("non-admin manage: got %d, want 403", rec.Code)
	}
	// Admin adds R-NET1 as a writer → 200; then R-NET1 can write.
	if rec := manage("test-op-sw1", map[string]any{"writerIds": []string{"R-SW1", "R-NET1"}}); rec.Code != http.StatusOK {
		t.Fatalf("admin add writer: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if rec := msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+c+"/messages", "test-op-net1", map[string]any{"text": "حالا می‌نویسم"}); rec.Code != http.StatusOK {
		t.Fatalf("new writer post: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	// Removing the admin from members without a new admin → 400.
	if rec := manage("test-sup-token", map[string]any{"memberIds": []string{"R-NET1"}}); rec.Code != http.StatusBadRequest {
		t.Fatalf("remove admin from members: got %d, want 400", rec.Code)
	}
	// Supervisor transfers admin to R-NET1 (and keeps them a member) → 200.
	if rec := manage("test-sup-token", map[string]any{"adminId": "R-NET1"}); rec.Code != http.StatusOK {
		t.Fatalf("transfer admin: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	// Old admin can no longer manage → 403; new admin can.
	if rec := manage("test-op-sw1", map[string]any{"name": "X"}); rec.Code != http.StatusForbidden {
		t.Fatalf("old admin manage: got %d, want 403", rec.Code)
	}
	if rec := manage("test-op-net1", map[string]any{"name": "کانال تازه"}); rec.Code != http.StatusOK {
		t.Fatalf("new admin manage: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	// Channel with zero writers → 400.
	if rec := manage("test-sup-token", map[string]any{"writerIds": []string{}}); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty writers: got %d, want 400", rec.Code)
	}
	// Close the space → posts fail, list hides it.
	if rec := manage("test-sup-token", map[string]any{"closed": true}); rec.Code != http.StatusOK {
		t.Fatalf("close: got %d (%s), want 200", rec.Code, rec.Body.String())
	}
	if rec := msgTestCall(t, s, s.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+c+"/messages", "test-op-net1", map[string]any{"text": "بعد از بستن"}); rec.Code != http.StatusBadRequest {
		t.Fatalf("post to closed: got %d, want 400", rec.Code)
	}
	rec := msgTestCall(t, s, s.handleMessengerSpaces, http.MethodGet, "/api/messenger/spaces", "test-sup-token", nil)
	d := msgTestDecode(t, rec)
	if arr, _ := d["spaces"].([]any); len(arr) != 0 {
		t.Fatalf("closed space still listed (%d)", len(arr))
	}
}

// تست ماندگاری پیام‌رسان بعد از ری‌استارت سرور.
// Test: messenger persistence across server restarts.
func TestMsgPersistence(t *testing.T) {
	dir := t.TempDir()
	s1 := msgTestServer(t, dir)
	msgTestSeed(t, s1)
	g := msgTestCreateSpace(t, s1, "گروه ماندگار", "group", []string{"R-OP1", "R-SW1"}, nil, "R-OP1")
	rec := msgTestCall(t, s1, s1.handleMessengerSpace, http.MethodPost, "/api/messenger/spaces/"+g+"/messages", "test-op-op1", map[string]any{"text": "پیام ماندگار"})
	if rec.Code != http.StatusOK {
		t.Fatalf("post: %d (%s)", rec.Code, rec.Body.String())
	}
	// A fresh server on the same dir reloads the same SQLite file.
	s2 := msgTestServer(t, dir)
	msgTestSeed(t, s2) // roster + operator tokens are in-memory (admin.json), not in state
	if ok, err := s2.loadFromStore(); err != nil || !ok {
		t.Fatalf("reload: ok=%v err=%v", ok, err)
	}
	s2.state.normalize()
	if len(s2.state.MsgSpaces) != 1 || aiStr(mustMsgMap(t, s2.state.MsgSpaces[0]), "name") != "گروه ماندگار" {
		t.Fatalf("reloaded spaces = %d, want 1 named «گروه ماندگار»", len(s2.state.MsgSpaces))
	}
	if len(s2.state.MsgMessages) != 1 {
		t.Fatalf("reloaded messages = %d, want 1", len(s2.state.MsgMessages))
	}
	// And the reloaded server still enforces membership (non-member → 404).
	rec = msgTestCall(t, s2, s2.handleMessengerSpace, http.MethodGet, "/api/messenger/spaces/"+g+"/messages", "test-op-net1", nil)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("reloaded non-member list: got %d, want 404", rec.Code)
	}
}

// تبدیل JSON خام به مپ در تست (خطا یعنی فیل).
// Converts raw JSON to a map in a test (error means fail).
func mustMsgMap(t *testing.T, raw json.RawMessage) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	return m
}
