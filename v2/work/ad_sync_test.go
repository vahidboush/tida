// v2.32-ADSYNC + v2.32-ADACCESS tests.
//
// TestADSyncCycle needs the local slapd (AD_TEST_LDAP=1, like
// TestADWire); the access tests below it run anywhere. The sync test
// changes the test user's telephoneNumber + mail in LDAP and restores
// them, so the shared test directory stays clean for the other tests
// and the Electron drivers.
package main

import (
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

// adRoleToken mints a session token for a role (sup/op + a RoleID), like
// the two tokens adTestServer creates, but with a role attached so the
// v2.32 per-role AD tables can be exercised.
func adRoleToken(t *testing.T, s *server, name, level, roleID string) string {
	t.Helper()
	s.adminTokens[name] = adminToken{
		Expires: time.Now().Add(2 * time.Hour), Kind: "session",
		Level: level, RoleID: roleID,
	}
	return name
}

// adSetRolePerms sets one role's action ticks directly on the stored AD
// settings (the supervisor would do this through the settings form).
func adSetRolePerms(t *testing.T, s *server, roleID string, ticks map[string]bool) {
	t.Helper()
	if s.admin.AD.ADRolePerms == nil {
		s.admin.AD.ADRolePerms = map[string]map[string]bool{}
	}
	s.admin.AD.ADRolePerms[roleID] = ticks
}

// adReadUser returns one user record from the server state as a map.
func adReadUserRecord(t *testing.T, s *server, id string) map[string]any {
	t.Helper()
	for _, raw := range s.state.Users {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			t.Fatalf("user row decode: %v", err)
		}
		if m["id"] == id {
			return m
		}
	}
	t.Fatalf("user %s not found in server state", id)
	return nil
}

func adSeedUser(t *testing.T, s *server, rec map[string]any) {
	t.Helper()
	raw, err := json.Marshal(rec)
	if err != nil {
		t.Fatalf("seed user marshal: %v", err)
	}
	s.state.Users = append(s.state.Users, json.RawMessage(raw))
}

// adPostJSON posts an arbitrary JSON body to a handler (adPost only
// takes a map; the state POST needs nested arrays).
func adPostJSON(t *testing.T, s *server, h func(http.ResponseWriter, *http.Request), body any) *httptest.ResponseRecorder {
	t.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("body marshal: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(string(b)))
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

// ---- sync-now gate (v2.32-ADACCESS) ----

func TestADAccessSyncNow(t *testing.T) {
	s := adTestServer(t)
	adSetRolePerms(t, s, "role-op", map[string]bool{"syncNow": true})
	opNoPerm := adRoleToken(t, s, "test-op-sw-token", "op", "role-sw")
	opWithPerm := adRoleToken(t, s, "test-op-op-token", "op", "role-op")

	// Bogus token -> 401.
	rec := adPost(t, s, s.handleADSyncNow, map[string]any{"token": "nope"})
	if rec.Code != 401 {
		t.Fatalf("sync-now bogus token: %d (want 401)", rec.Code)
	}
	// Role without the tick -> 403 ad-perm-denied.
	rec = adPost(t, s, s.handleADSyncNow, map[string]any{"token": opNoPerm})
	if rec.Code != 403 || !strings.Contains(rec.Body.String(), "ad-perm-denied") {
		t.Fatalf("sync-now op without tick: %d %s (want 403 ad-perm-denied)", rec.Code, rec.Body.String())
	}
	// Role with the tick -> 200 started (AD is unconfigured here, so the
	// background cycle exits at once with "AD not configured").
	rec = adPost(t, s, s.handleADSyncNow, map[string]any{"token": opWithPerm})
	if rec.Code != 200 {
		t.Fatalf("sync-now op with tick: %d %s (want 200)", rec.Code, rec.Body.String())
	}
	var res map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil || res["started"] != true {
		t.Fatalf("sync-now op with tick: bad body %s", rec.Body.String())
	}
	// Supervisor always may.
	rec = adPost(t, s, s.handleADSyncNow, map[string]any{"token": "test-sup-token"})
	if rec.Code != 200 {
		t.Fatalf("sync-now sup: %d %s (want 200)", rec.Code, rec.Body.String())
	}
}

// ---- settings, per part (v2.32-ADACCESS) ----

func TestADAccessSettingsParts(t *testing.T) {
	s := adTestServer(t)
	opSw := adRoleToken(t, s, "test-op-sw-token", "op", "role-sw")

	// Supervisor saves a full LDAPS connection + sync ON, interval 6.
	conn := map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW, "syncEnabled": true, "syncIntervalHours": 6,
	}
	rec := adPost(t, s, s.handleADSettings, conn)
	if rec.Code != 200 {
		t.Fatalf("sup settings save: %d %s", rec.Code, rec.Body.String())
	}
	if s.admin.AD.SyncIntervalHours != 6 || !s.admin.AD.SyncEnabled {
		t.Fatalf("sup settings not stored: %+v", s.admin.AD)
	}

	// Same connection values, only the interval changes -> 403 without
	// the changeInterval tick.
	part := map[string]any{
		"token": opSw, "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"syncIntervalHours": 5,
	}
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 403 || !strings.Contains(rec.Body.String(), "ad-perm-denied") {
		t.Fatalf("op interval without tick: %d %s (want 403)", rec.Code, rec.Body.String())
	}
	// Grant the tick -> the same save now succeeds and stores 5.
	adSetRolePerms(t, s, "role-sw", map[string]bool{"changeInterval": true})
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 200 {
		t.Fatalf("op interval with tick: %d %s (want 200)", rec.Code, rec.Body.String())
	}
	if s.admin.AD.SyncIntervalHours != 5 {
		t.Fatalf("interval not stored: %d (want 5)", s.admin.AD.SyncIntervalHours)
	}

	// Switching the sync off stays supervisor-only (no tick exists).
	part["syncEnabled"] = false
	delete(part, "syncIntervalHours")
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 403 {
		t.Fatalf("op syncEnabled off: %d (want 403)", rec.Code)
	}
	delete(part, "syncEnabled")

	// Changing the connection (host) stays supervisor-only.
	part["host"] = "10.0.0.9"
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 403 {
		t.Fatalf("op host change: %d (want 403)", rec.Code)
	}
	part["host"] = "127.0.0.1"

	// Changing the field ticks needs the changeFields tick.
	show := map[string]bool{}
	syncM := map[string]bool{}
	for _, d := range adSyncFieldCatalog {
		show[d.Key] = s.admin.AD.FieldShow[d.Key]
		syncM[d.Key] = s.admin.AD.FieldSync[d.Key]
	}
	show["mail"] = true
	part["fieldShow"] = show
	part["fieldSync"] = syncM
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 403 {
		t.Fatalf("op field ticks without tick: %d (want 403)", rec.Code)
	}
	adSetRolePerms(t, s, "role-sw", map[string]bool{"changeInterval": true, "changeFields": true})
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 200 {
		t.Fatalf("op field ticks with tick: %d %s (want 200)", rec.Code, rec.Body.String())
	}
	if !s.admin.AD.FieldShow["mail"] {
		t.Fatalf("mail show tick not stored")
	}
	delete(part, "fieldShow")
	delete(part, "fieldSync")

	// Changing the access tables stays supervisor-only.
	part["adRolePerms"] = map[string]map[string]bool{"role-op": {"syncNow": true}}
	rec = adPost(t, s, s.handleADSettings, part)
	if rec.Code != 403 {
		t.Fatalf("op access tables: %d (want 403)", rec.Code)
	}
}

// ---- single-fetch / bulk-import / create gates (v2.32-ADACCESS) ----

func TestADAccessLookupImportCreate(t *testing.T) {
	s := adTestServer(t)
	opSw := adRoleToken(t, s, "test-op-sw-token", "op", "role-sw")

	// No ticks -> all three refuse with 403.
	rec := adPost(t, s, s.handleADUserLookup, map[string]any{"token": opSw, "nationalId": "1111111111"})
	if rec.Code != 403 {
		t.Fatalf("lookup without tick: %d (want 403)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUsersImportList, map[string]any{"token": opSw})
	if rec.Code != 403 {
		t.Fatalf("import-list without tick: %d (want 403)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUserCreate, map[string]any{"token": opSw, "cn": "تست تست", "sn": "تست", "samAccountName": "t.test"})
	if rec.Code != 403 {
		t.Fatalf("create without tick: %d (want 403)", rec.Code)
	}

	// Grant all three ticks: the permission gates pass and the calls
	// reach the (unconfigured) AD layer — lookup/import answer
	// ok:false, create answers 400 "AD not configured".
	adSetRolePerms(t, s, "role-sw", map[string]bool{"fetchSingle": true, "bulkImport": true, "createUser": true})
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": opSw, "nationalId": "1111111111"})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ok":false`) {
		t.Fatalf("lookup with tick: %d %s (want 200 ok:false)", rec.Code, rec.Body.String())
	}
	rec = adPost(t, s, s.handleADUsersImportList, map[string]any{"token": opSw})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ok":false`) {
		t.Fatalf("import-list with tick: %d %s (want 200 ok:false)", rec.Code, rec.Body.String())
	}
	rec = adPost(t, s, s.handleADUserCreate, map[string]any{"token": opSw, "cn": "تست تست", "sn": "تست", "samAccountName": "t.test"})
	if rec.Code != 400 {
		t.Fatalf("create with tick: %d %s (want 400 AD not configured)", rec.Code, rec.Body.String())
	}
}

// ---- /api/ad/status exposes perms only to a valid token, settings only
// to a role that may view them (v2.32-ADACCESS) ----

func TestADAccessStatusPerms(t *testing.T) {
	s := adTestServer(t)
	opSw := adRoleToken(t, s, "test-op-sw-token", "op", "role-sw")
	opOp := adRoleToken(t, s, "test-op-op-token", "op", "role-op")

	// No token: no perms, no settings.
	req := httptest.NewRequest(http.MethodGet, "/api/ad/status", nil)
	rec := httptest.NewRecorder()
	s.handleADStatus(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status anonymous: %d", rec.Code)
	}
	var anon map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &anon)
	if _, ok := anon["perms"]; ok {
		t.Fatalf("status anonymous leaks perms: %v", anon)
	}
	if _, ok := anon["settings"]; ok {
		t.Fatalf("status anonymous leaks settings")
	}

	// Operator without viewSettings: perms + fieldPerms, no settings.
	req = httptest.NewRequest(http.MethodGet, "/api/ad/status?token="+opSw, nil)
	rec = httptest.NewRecorder()
	s.handleADStatus(rec, req)
	var sw map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &sw)
	if _, ok := sw["perms"]; !ok {
		t.Fatalf("status op: no perms")
	}
	if _, ok := sw["settings"]; ok {
		t.Fatalf("status op without viewSettings leaks settings")
	}
	if fp, ok := sw["fieldPerms"].(map[string]any); !ok || fp["internalPhone"] != true || fp["status"] == true {
		t.Fatalf("status op fieldPerms wrong (want the 3-field default): %v", sw["fieldPerms"])
	}
	// fieldShow/fieldSync ride in the status for every valid role
	// (v2.32-ADFIELDS): the user form needs them to show/hide fields
	// and the AD-sync hint, even without the viewSettings tick.
	if fs, ok := sw["fieldShow"].(map[string]any); !ok || fs["telephoneNumber"] != true || fs["mail"] != false {
		t.Fatalf("status op fieldShow wrong: %v", sw["fieldShow"])
	}
	if fs, ok := sw["fieldSync"].(map[string]any); !ok || fs["telephoneNumber"] != true || fs["mail"] != false {
		t.Fatalf("status op fieldSync wrong: %v", sw["fieldSync"])
	}

	// Grant viewSettings to role-op: settings appear.
	adSetRolePerms(t, s, "role-op", map[string]bool{"viewSettings": true})
	req = httptest.NewRequest(http.MethodGet, "/api/ad/status?token="+opOp, nil)
	rec = httptest.NewRecorder()
	s.handleADStatus(rec, req)
	var op map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &op)
	if _, ok := op["settings"]; !ok {
		t.Fatalf("status op with viewSettings: no settings")
	}
	if st, ok := op["settings"].(map[string]any); !ok || st["syncIntervalHours"] != float64(6) {
		t.Fatalf("status settings wrong: %v", op["settings"])
	}

	// Supervisor: full perms + settings.
	req = httptest.NewRequest(http.MethodGet, "/api/ad/status?token=test-sup-token", nil)
	rec = httptest.NewRecorder()
	s.handleADStatus(rec, req)
	var sup map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &sup)
	if p, ok := sup["perms"].(map[string]any); !ok || p["syncNow"] != true || p["createUser"] != true {
		t.Fatalf("status sup perms wrong: %v", sup["perms"])
	}
	if _, ok := sup["settings"]; !ok {
		t.Fatalf("status sup: no settings")
	}
}

// ---- field-permission reinject, pure (v2.32-ADACCESS) ----

func TestADFieldReinject(t *testing.T) {
	server := map[string]any{
		"id": "U-1", "internalPhone": "2100", "status": "active",
		"email": "old@x.y", "orgTitle": "کارشناس", "post": "post-1",
		"accesses": []any{"a01", "a04"},
	}
	incoming := map[string]any{
		"id": "U-1", "internalPhone": "9999", "status": "inactive",
		"email": "new@x.y", "orgTitle": "مدیر", "post": "post-9",
		"accesses": []any{"a01"},
	}
	srvRaw, _ := json.Marshal(server)
	incRaw, _ := json.Marshal(incoming)
	// role-op defaults: only internalPhone, post, orgTitle editable.
	allowed := adDefaultFieldPerms()
	outRaw := reinjectUserFieldsOne(incRaw, srvRaw, allowed)
	var out map[string]any
	if err := json.Unmarshal(outRaw, &out); err != nil {
		t.Fatalf("reinject decode: %v", err)
	}
	if out["internalPhone"] != "9999" || out["post"] != "post-9" || out["orgTitle"] != "مدیر" {
		t.Fatalf("allowed edits lost: %v", out)
	}
	if out["status"] != "active" || out["email"] != "old@x.y" {
		t.Fatalf("disallowed edits not restored: %v", out)
	}
	if acc, ok := out["accesses"].([]any); !ok || len(acc) != 2 || acc[0] != "a01" || acc[1] != "a04" {
		t.Fatalf("accesses not restored: %v", out["accesses"])
	}

	// A field the server has never seen is dropped when not allowed.
	inc2 := map[string]any{"id": "U-1", "email": "ghost@x.y"}
	srv2 := map[string]any{"id": "U-1"}
	inc2Raw, _ := json.Marshal(inc2)
	srv2Raw, _ := json.Marshal(srv2)
	out2Raw := reinjectUserFieldsOne(inc2Raw, srv2Raw, allowed)
	var out2 map[string]any
	_ = json.Unmarshal(out2Raw, &out2)
	if _, ok := out2["email"]; ok {
		t.Fatalf("unknown-server email not dropped: %v", out2)
	}

	// The batch form: a new row (different id) passes through, an
	// existing row is reinjected.
	incNew := map[string]any{"id": "U-2", "email": "ghost@x.y"}
	incNewRaw, _ := json.Marshal(incNew)
	rows := reinjectUserFieldsForView(
		[]json.RawMessage{incRaw, incNewRaw},
		[]json.RawMessage{srvRaw},
		allowed,
	)
	if len(rows) != 2 {
		t.Fatalf("batch rows: %d (want 2)", len(rows))
	}
	var first map[string]any
	_ = json.Unmarshal(rows[0], &first)
	if first["status"] != "active" || first["internalPhone"] != "9999" {
		t.Fatalf("batch reinject wrong: %v", first)
	}
	var second map[string]any
	_ = json.Unmarshal(rows[1], &second)
	if second["email"] != "ghost@x.y" {
		t.Fatalf("batch new row changed: %v", second)
	}
}

// ---- records path: an operator save keeps its allowed edits and gets
// the disallowed ones re-injected from the server (v2.32-ADACCESS) ----

func adTestUserRecord() map[string]any {
	return map[string]any{
		"id": "U-TEST", "nationalId": "1234567890",
		"firstName": "تست", "lastName": "کاربر",
		"unit": "منطقه ۱", "ou": "OU=People,DC=shahrdari,DC=local",
		"office":        "برنامه‌ریزی و توسعه سرمایه انسانی",
		"internalPhone": "2100", "status": "active", "email": "old@x.y",
		"orgTitle": "کارشناس", "post": "post-1",
		"accesses": []any{"a01", "a04"},
	}
}

func TestADAccessRecordsPath(t *testing.T) {
	s := adTestServer(t)
	opOp := adRoleToken(t, s, "test-op-op-token", "op", "role-op")
	adSeedUser(t, s, adTestUserRecord())

	inc := adTestUserRecord()
	inc["internalPhone"] = "9999"  // allowed (default)
	inc["orgTitle"] = "مدیر"       // allowed (default)
	inc["post"] = "post-9"         // allowed (default)
	inc["status"] = "inactive"     // NOT allowed -> server wins
	inc["email"] = "new@x.y"       // NOT allowed -> server wins
	inc["accesses"] = []any{"a01"} // NOT allowed -> server wins
	rec := adPostJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": opOp,
		"records": []any{map[string]any{
			"collection": "users", "id": "U-TEST", "data": inc,
			"baseVersion": 0, "version": 1,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("records save: %d %s", rec.Code, rec.Body.String())
	}
	got := adReadUserRecord(t, s, "U-TEST")
	if got["internalPhone"] != "9999" || got["orgTitle"] != "مدیر" || got["post"] != "post-9" {
		t.Fatalf("allowed edits lost: %v", got)
	}
	if got["status"] != "active" || got["email"] != "old@x.y" {
		t.Fatalf("disallowed edits not re-injected: %v", got)
	}
	if acc, ok := got["accesses"].([]any); !ok || len(acc) != 2 {
		t.Fatalf("accesses not re-injected: %v", got["accesses"])
	}
}

// ---- whole-state path: same reinject through /api/state (v2.32-ADACCESS) ----

func TestADAccessWholeStateMerge(t *testing.T) {
	s := adTestServer(t)
	opOp := adRoleToken(t, s, "test-op-op-token", "op", "role-op")
	adSeedUser(t, s, adTestUserRecord())

	inc := adTestUserRecord()
	inc["internalPhone"] = "9999"
	inc["status"] = "inactive" // NOT allowed -> server wins
	inc["email"] = "new@x.y"   // NOT allowed -> server wins
	rec := adPostJSON(t, s, s.handleStatePost, map[string]any{
		"token": opOp, "baseVersion": 0,
		"users": []any{inc},
	})
	if rec.Code != 200 {
		t.Fatalf("state save: %d %s", rec.Code, rec.Body.String())
	}
	got := adReadUserRecord(t, s, "U-TEST")
	if got["internalPhone"] != "9999" {
		t.Fatalf("allowed edit lost: %v", got)
	}
	if got["status"] != "active" || got["email"] != "old@x.y" {
		t.Fatalf("disallowed edits not re-injected: %v", got)
	}
}

// adFindPersonDN returns the DN of one person by SAM (direct LDAP list).
func adFindPersonDN(t *testing.T, ldapsURL, sam string) string {
	t.Helper()
	conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec // test server only
	if err != nil {
		t.Fatalf("dial ldaps: %v", err)
	}
	defer conn.Close()
	conn.SetTimeout(5 * time.Second)
	if err := conn.Bind(adTestBindDN, adTestBindPW); err != nil {
		t.Fatalf("svc bind: %v", err)
	}
	persons, err := adListAllPersons(conn, adTestBaseDN)
	if err != nil {
		t.Fatalf("list persons: %v", err)
	}
	for _, p := range persons {
		if p.SAM == sam {
			return p.DN
		}
	}
	t.Fatalf("test user %s not found in LDAP (%d persons)", sam, len(persons))
	return ""
}

// ---- the sync cycle against the test LDAP (v2.32-ADSYNC) ----

// adModifyLDAP sets/replaces attributes on one DN (svc bind, LDAPS).
func adModifyLDAP(t *testing.T, ldapsURL, dn string, replace map[string][]string, deleteAttrs []string) {
	t.Helper()
	conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec // test server only
	if err != nil {
		t.Fatalf("dial ldaps: %v", err)
	}
	defer conn.Close()
	conn.SetTimeout(5 * time.Second)
	if err := conn.Bind(adTestBindDN, adTestBindPW); err != nil {
		t.Fatalf("svc bind: %v", err)
	}
	req := ldap.NewModifyRequest(dn, nil)
	for attr, vals := range replace {
		req.Replace(attr, vals)
	}
	for _, attr := range deleteAttrs {
		req.Delete(attr, nil)
	}
	if err := conn.Modify(req); err != nil {
		t.Fatalf("ldap modify %s: %v", dn, err)
	}
}

func TestADSyncCycle(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	ldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
	if ldapsURL == "" {
		t.Skip("AD_TEST_LDAPS_URL not set")
	}
	s := adTestServer(t)

	// 1. Save the AD connection + sync ON, interval 6h, phone+mail sync.
	show := map[string]bool{}
	syncM := map[string]bool{}
	for _, d := range adSyncFieldCatalog {
		show[d.Key] = d.ShowDefault
		syncM[d.Key] = d.SyncDefault
	}
	show["mail"] = true
	syncM["mail"] = true
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW, "syncEnabled": true, "syncIntervalHours": 6,
		"fieldShow": show, "fieldSync": syncM,
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}

	// 2. Seed one linked record (stale phone, no email) and one
	// unlinked record. The linked one matches the test user by SAM.
	adSeedUser(t, s, map[string]any{
		"id": "U-SYNC-1", "nationalId": "1111111111",
		"firstName": "مسعود", "lastName": "محمدیان",
		"adSam": "m.mhmdian", "internalPhone": "1111", "email": "",
		"unit": "برنامه‌ریزی و توسعه سرمایه انسانی",
	})
	adSeedUser(t, s, map[string]any{
		"id": "U-SYNC-2", "nationalId": "2222222222",
		"firstName": "بی‌پیوند", "lastName": "تست",
		"internalPhone": "2222",
	})

	// 3. Find the test user's DN in LDAP, then set a new phone + mail.
	dn := adFindPersonDN(t, ldapsURL, "m.mhmdian")
	const seedMail = "m.mhmdian@shahrdari.local"
	adModifyLDAP(t, ldapsURL, dn,
		map[string][]string{"telephoneNumber": {"9011"}, "mail": {"sync.test@shahrdari.local"}}, nil)
	defer adModifyLDAP(t, ldapsURL, dn,
		map[string][]string{"mail": {seedMail}}, []string{"telephoneNumber"})

	// 4. Cycle 1: the linked record takes the LDAP phone + mail; the
	// unlinked record is untouched.
	res, ok := s.runADSyncCycle()
	if !ok {
		t.Fatalf("cycle 1 did not run: %+v", res)
	}
	if res.Err != "" {
		t.Fatalf("cycle 1 error: %s", res.Err)
	}
	got := adReadUserRecord(t, s, "U-SYNC-1")
	if got["internalPhone"] != "9011" {
		t.Fatalf("cycle 1 phone: %v (want 9011)", got["internalPhone"])
	}
	if got["email"] != "sync.test@shahrdari.local" {
		t.Fatalf("cycle 1 email: %v (want sync.test@shahrdari.local)", got["email"])
	}
	got2 := adReadUserRecord(t, s, "U-SYNC-2")
	if got2["internalPhone"] != "2222" {
		t.Fatalf("unlinked record changed: %v", got2["internalPhone"])
	}
	if s.admin.AD.LastSyncAt == "" || s.admin.AD.LastSyncChanged < 1 {
		t.Fatalf("last sync not recorded: %+v", s.admin.AD)
	}

	// 5. Cycle 2 with the phone tick OFF: a new LDAP phone must NOT
	// overwrite the record.
	adModifyLDAP(t, ldapsURL, dn, map[string][]string{"telephoneNumber": {"9022"}}, nil)
	s.admin.AD.FieldSync["telephoneNumber"] = false
	res, ok = s.runADSyncCycle()
	if !ok {
		t.Fatalf("cycle 2 did not run: %+v", res)
	}
	got = adReadUserRecord(t, s, "U-SYNC-1")
	if got["internalPhone"] != "9011" {
		t.Fatalf("cycle 2 phone with tick off: %v (want 9011)", got["internalPhone"])
	}
}
