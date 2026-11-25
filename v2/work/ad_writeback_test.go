// ad_writeback_test.go — v2.33-WRITEBACK tests.
package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	ldap "github.com/go-ldap/ldap/v3"
)

// تست: کاتالوگ AD حالا ۲۳ فیلد دارد؛ فیلدهای فقط‌نمایشی تیک سینک ندارند.
// Test: the AD catalogue has 23 fields; display-only fields have no sync tick.
func TestWritebackCatalog(t *testing.T) {
	if len(adSyncFieldCatalog) != 23 {
		t.Fatalf("catalog fields = %d, want 23", len(adSyncFieldCatalog))
	}
	for _, key := range []string{"whenCreated", "lastLogon"} {
		found := false
		for _, d := range adSyncFieldCatalog {
			if d.Key == key {
				found = true
				if !d.DisplayOnly || !d.SyncNA {
					t.Fatalf("%s: DisplayOnly=%v SyncNA=%v, want both true", key, d.DisplayOnly, d.SyncNA)
				}
			}
		}
		if !found {
			t.Fatalf("catalog missing %s", key)
		}
	}
	if len(adWritebackAttrs) != 10 {
		t.Fatalf("writable attrs = %d, want 10", len(adWritebackAttrs))
	}
	if _, ok := adWritebackAttrs["mobilePersonal"]; ok {
		t.Fatalf("mobilePersonal must never be written back to AD")
	}
}

// تست: قفل روشن = ۴۰۳؛ بدون تیک ویرایش = رد شدن فیلد.
// Test: locked -> 403; without the edit tick -> field skipped.
func TestWritebackLockedAndPerm(t *testing.T) {
	s := adTestServer(t)
	// پیکربندی AD از مسیر واقعی تنظیمات (رمز رمزنگاری می‌شود).
	rec0 := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec0.Code != 200 {
		t.Fatalf("settings: %d %s", rec0.Code, rec0.Body.String())
	}
	adSeedUser(t, s, map[string]any{"id": "U-1", "firstName": "تست", "lastName": "کاربر", "nationalId": "0099887766", "adSam": "0099887766", "adDn": "cn=تست کاربر,ou=People,dc=shahrdari,dc=local", "mobile": "09120000000"})
	body := map[string]any{"token": "test-sup-token", "nationalId": "0099887766", "fields": map[string]string{"mobile": "09120000009"}}
	// قفل روشن (پیش‌فرض): ۴۰۳.
	rec := adPost(t, s, s.handleADWriteFields, body)
	if rec.Code != 403 {
		t.Fatalf("locked write-back: status %d, want 403: %s", rec.Code, rec.Body.String())
	}
	// باز کردن قفل + توکن op بدون تیک mobile → رد شدن با perm-denied.
	adUnlockForTest(t, s)
	rec2 := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-op-token", "nationalId": "0099887766", "fields": map[string]string{"mobile": "09120000009"}})
	var d map[string]any
	_ = json.Unmarshal(rec2.Body.Bytes(), &d)
	if rec2.Code != 200 || d["ok"] != true {
		t.Fatalf("op write-back: status %d body %s", rec2.Code, rec2.Body.String())
	}
	sk, _ := d["skipped"].([]any)
	if len(sk) == 0 || !strings.Contains(sk[0].(string), "perm-denied") {
		t.Fatalf("op without tick: skipped=%v, want perm-denied", sk)
	}
}

// تست سیمی write-back با slapd محلی (نیازمند AD_TEST_LDAP=1).
// Wire test: write mobile to AD and read it back, then restore.
func TestWritebackWire(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	s := adTestServer(t)
	// اتصال AD تستی (مثل TestADWire / TestADSyncCycle).
	adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	adUnlockForTest(t, s)
	// کاربر تستی AD با sAMAccountName واقعی (تست ای‌دی — SAM همان کد ملی است).
	sam := "0099887721"
	adSeedUser(t, s, map[string]any{"id": "U-WB", "firstName": "تست", "lastName": "ای‌دی", "nationalId": sam, "adSam": sam, "adDn": "CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local", "mobile": ""})
	conn, err := s.adDialSecure(s.admin.AD)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	orig := ""
	// نکته: در LDAP تستی sAMAccountName کد ملی ۱۰ رقمی است (0099887721)، نه uid.
	if u, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam); err == nil && u != nil {
		orig = u.Mobile
	}
	rec := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-sup-token", "nationalId": sam, "fields": map[string]string{"mobile": "09120000999"}})
	var d map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &d)
	if rec.Code != 200 || d["ok"] != true {
		t.Fatalf("write-back: status %d body %s", rec.Code, rec.Body.String())
	}
	ch, _ := d["changed"].([]any)
	if len(ch) != 1 || ch[0].(string) != "mobile" {
		t.Fatalf("changed=%v, want [mobile]", ch)
	}
	u2, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
	if err != nil || u2 == nil || u2.Mobile != "09120000999" {
		t.Fatalf("AD mobile after write-back: %+v err=%v", u2, err)
	}
	// بازگردانی: مقدار قبلی را برگردان.
	mr := ldap.NewModifyRequest(u2.DN, nil)
	if orig == "" {
		mr.Delete("mobile", nil)
	} else {
		mr.Replace("mobile", []string{orig})
	}
	if err := conn.Modify(mr); err != nil {
		t.Fatalf("restore mobile: %v", err)
	}
	// مهر write-back روی رکورد خورده است.
	got := adReadUserRecord(t, s, "U-WB")
	wb, _ := got["adWriteBackAt"].(map[string]any)
	if wb == nil || wb["mobile"] == nil {
		t.Fatalf("adWriteBackAt missing on record: %v", got["adWriteBackAt"])
	}
}

// تست: کاربر فقط-AD (بدون رکورد در سامانه) هم write-back می‌شود — DN و مقدار
// فعلی از LDAP گرفته می‌شود (v2.33-WB-FALLBACK). رکوردی ساخته نمی‌شود.
// Test: an AD-only user (no app record) can be written back — DN + current
// values resolve from LDAP; no app record is created.
func TestWritebackADOnlyUser(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	s := adTestServer(t)
	adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	adUnlockForTest(t, s)
	// یکی از کاربران bulk در slapd (بدون رکورد در سامانه).
	sam := "0099888001"
	conn, err := s.adDialSecure(s.admin.AD)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	u0, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
	if err != nil || u0 == nil {
		t.Skipf("bulk AD user %s not present in test LDAP", sam)
	}
	orig := u0.Mobile
	rec := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-sup-token", "nationalId": sam, "fields": map[string]string{"mobile": "09120000888"}})
	var d map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &d)
	if rec.Code != 200 || d["ok"] != true {
		t.Fatalf("write-back AD-only: status %d body %s", rec.Code, rec.Body.String())
	}
	ch, _ := d["changed"].([]any)
	if len(ch) != 1 || ch[0].(string) != "mobile" {
		t.Fatalf("changed=%v, want [mobile]", ch)
	}
	u2, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
	if err != nil || u2 == nil || u2.Mobile != "09120000888" {
		t.Fatalf("AD mobile after write-back: %+v err=%v", u2, err)
	}
	// بازگردانی: مقدار قبلی را برگردان.
	mr := ldap.NewModifyRequest(u2.DN, nil)
	if orig == "" {
		mr.Delete("mobile", nil)
	} else {
		mr.Replace("mobile", []string{orig})
	}
	if err := conn.Modify(mr); err != nil {
		t.Fatalf("restore mobile: %v", err)
	}
	// رکوردی در سامانه ساخته نشده است.
	for _, raw := range s.state.Users {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err == nil && m["nationalId"] == sam {
			t.Fatalf("AD-only write-back must not create an app record for %s", sam)
		}
	}
	// همان مقدار دوباره = unchanged (نه خطا).
	rec2 := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-sup-token", "nationalId": sam, "fields": map[string]string{"mobile": orig}})
	var d2 map[string]any
	_ = json.Unmarshal(rec2.Body.Bytes(), &d2)
	if rec2.Code != 200 || d2["ok"] != true {
		t.Fatalf("unchanged write-back: status %d body %s", rec2.Code, rec2.Body.String())
	}
	sk, _ := d2["skipped"].([]any)
	if len(sk) != 1 || !strings.Contains(sk[0].(string), "unchanged") {
		t.Fatalf("skipped=%v, want [mobile:unchanged]", sk)
	}
}

// تست: رکورد سامانه جلوتر از LDAP است (ذخیره رکورد زودتر از write-back رسید —
// مسابقه V234-19 در باتری full12): مقدار تازه باید باز هم در LDAP نوشته شود،
// نه اینکه با «unchanged» رد شود. مرجع «تغییر نکرده» مقدار فعلی LDAP است.
// Test: the app record is ahead of LDAP (the record save landed before the
// write-back — the V234-19 race in battery full12): the new value must still
// be written to LDAP, not skipped as "unchanged". The unchanged reference is
// the current LDAP value.
func TestWritebackRaceRecordAhead(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	s := adTestServer(t)
	adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	adUnlockForTest(t, s)
	sam := "0099887721"
	conn, err := s.adDialSecure(s.admin.AD)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	u0, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
	if err != nil || u0 == nil {
		t.Fatalf("lookup: %v %+v", err, u0)
	}
	orig := u0.Mobile
	newVal := "09120000999"
	if orig == newVal {
		newVal = "09120000888"
	}
	// رکورد سامانه مقدار تازه را دارد؛ LDAP هنوز مقدار قدیمی را دارد.
	adSeedUser(t, s, map[string]any{"id": "U-WB-RACE", "firstName": "تست", "lastName": "ای‌دی", "nationalId": sam, "adSam": sam, "adDn": "CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local", "mobile": newVal})
	rec := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-sup-token", "nationalId": sam, "fields": map[string]string{"mobile": newVal}})
	var d map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &d)
	if rec.Code != 200 || d["ok"] != true {
		t.Fatalf("write-back: status %d body %s", rec.Code, rec.Body.String())
	}
	ch, _ := d["changed"].([]any)
	if len(ch) != 1 || ch[0].(string) != "mobile" {
		t.Fatalf("changed=%v skipped=%v, want changed=[mobile]", ch, d["skipped"])
	}
	u2, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
	if err != nil || u2 == nil || u2.Mobile != newVal {
		t.Fatalf("AD mobile after write-back: %+v err=%v", u2, err)
	}
	// بازگردانی LDAP به مقدار قبلی.
	mr := ldap.NewModifyRequest(u2.DN, nil)
	if orig == "" {
		mr.Delete("mobile", nil)
	} else {
		mr.Replace("mobile", []string{orig})
	}
	if err := conn.Modify(mr); err != nil {
		t.Fatalf("restore mobile: %v", err)
	}
}
