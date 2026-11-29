// directory_test.go — v2.33-DIRECTORY tests: server-side phonebook search.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func dirTestServer(t *testing.T) *server {
	t.Helper()
	s := adTestServer(t)
	raw := func(v any) json.RawMessage {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	s.state.Users = []json.RawMessage{
		raw(map[string]any{"id": "U-1", "firstName": "حسین", "lastName": "همدانی", "nationalId": "1111111111", "unit": "مالی و اقتصادی", "internalPhone": "2101", "mobile": "09120000001", "mobilePersonal": "09190000001", "office": "ساختمان منطقه ۲", "orgTitle": "کارشناس", "post": "post-1"}),
		raw(map[string]any{"id": "U-2", "firstName": "مسعود", "lastName": "محمدیان", "nationalId": "2222222222", "unit": "برنامه‌ریزی", "internalPhone": "2132", "mobile": "09120000002", "mobilePersonal": "09190000002", "office": "ساختمان منطقه ۱", "orgTitle": "کارشناس", "post": "post-1"}),
		raw(map[string]any{"id": "U-3", "firstName": "حسین", "lastName": "گنجی", "nationalId": "3333333333", "unit": "مالی و اقتصادی", "internalPhone": "2103", "office": "ساختمان منطقه ۱", "orgTitle": "راهبر", "post": "post-2"}),
		raw(map[string]any{"id": "U-4", "firstName": "علی", "lastName": "مسعودی", "nationalId": "4444444444", "unit": "عمران", "internalPhone": "2104", "office": "ساختمان منطقه ۱", "orgTitle": "کارشناس", "post": "post-1"}),
	}
	return s
}

func dirCall(t *testing.T, s *server, url string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, url, nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleDirectory(w, req)
	var d map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil {
		t.Fatalf("directory bad json: %v (%s)", err, w.Body.String())
	}
	return w.Code, d
}

func dirEntries(d map[string]any) []any {
	e, _ := d["entries"].([]any)
	return e
}

// تست: بدون q هیچ ردیفی برنمی‌گردد (پیش‌فرض خالی).
// Test: no q -> zero rows (empty default).
func TestDirectoryNoQueryEmpty(t *testing.T) {
	s := dirTestServer(t)
	code, d := dirCall(t, s, "/api/directory")
	if code != 200 || len(dirEntries(d)) != 0 {
		t.Fatalf("no q: code=%d entries=%v", code, d["entries"])
	}
}

// تست: کمتر از ۳ حرف هیچ نتیجه‌ای نمی‌دهد.
// Test: under 3 chars -> zero rows.
func TestDirectoryMinThreeChars(t *testing.T) {
	s := dirTestServer(t)
	_, d := dirCall(t, s, "/api/directory?q=%D8%AD%D8%B3")
	if len(dirEntries(d)) != 0 {
		t.Fatalf("2-char q: got %d entries, want 0", len(dirEntries(d)))
	}
}

// تست: جست‌وجوی نام + بدون جست‌وجوی معکوس روی شماره.
// Test: name search works; phone numbers are NOT searchable (no reverse lookup).
func TestDirectoryNameSearchNoReverse(t *testing.T) {
	s := dirTestServer(t)
	_, d := dirCall(t, s, "/api/directory?q="+urlQueryEscape("حسین"))
	if len(dirEntries(d)) != 2 {
		t.Fatalf("name search: got %d entries, want 2: %v", len(dirEntries(d)), d["entries"])
	}
	_, d2 := dirCall(t, s, "/api/directory?q=2101")
	if len(dirEntries(d2)) != 0 {
		t.Fatalf("reverse search by internal phone: got %d entries, want 0", len(dirEntries(d2)))
	}
	_, d3 := dirCall(t, s, "/api/directory?q=09120000001")
	if len(dirEntries(d3)) != 0 {
		t.Fatalf("reverse search by mobile: got %d entries, want 0", len(dirEntries(d3)))
	}
	// شماره‌ها فقط در نتایج نمایش داده می‌شوند.
	body, _ := json.Marshal(d)
	if !strings.Contains(string(body), "2101") {
		t.Fatalf("phone must still SHOW in results: %s", string(body))
	}
}

// تست: نرمال‌سازی (ی عربی + اعداد فارسی در پرس‌وجو) و مرتب‌سازی هوشمند.
// Test: normalization (Arabic yeh) and smart sort (name-prefix first).
func TestDirectoryNormalizationAndSort(t *testing.T) {
	s := dirTestServer(t)
	_, d := dirCall(t, s, "/api/directory?q="+urlQueryEscape("حسين"))
	if len(dirEntries(d)) != 2 {
		t.Fatalf("arabic yeh: got %d entries, want 2", len(dirEntries(d)))
	}
	first := dirEntries(d)[0].(map[string]any)["name"].(string)
	if first != "حسین همدانی" {
		t.Fatalf("smart sort: first=%q, want حسین همدانی (prefix match first)", first)
	}
	// تطابق ابتدای نام جلوتر از تطابق وسط نام است.
	_, d2 := dirCall(t, s, "/api/directory?q="+urlQueryEscape("مسع"))
	ents := dirEntries(d2)
	if len(ents) != 2 {
		t.Fatalf("prefix test: got %d entries, want 2", len(ents))
	}
	if ents[0].(map[string]any)["name"].(string) != "مسعود محمدیان" || ents[1].(map[string]any)["name"].(string) != "علی مسعودی" {
		t.Fatalf("prefix first: got %v", ents)
	}
}

// تست: سقف ۵۰ نتیجه.
// Test: 50-result cap.
func TestDirectoryCap50(t *testing.T) {
	s := dirTestServer(t)
	// ۶۰ رکورد با نام یکسان «تست تستی» اضافه کن.
	for i := 0; i < 60; i++ {
		b, _ := json.Marshal(map[string]any{"id": "UX", "firstName": "تست", "lastName": "تستی", "nationalId": "9", "unit": "واحد تست", "internalPhone": "2"})
		s.state.Users = append(s.state.Users, b)
		_ = i
	}
	_, d := dirCall(t, s, "/api/directory?q="+urlQueryEscape("تست"))
	if len(dirEntries(d)) != 50 {
		t.Fatalf("cap: got %d entries, want 50", len(dirEntries(d)))
	}
	if d["truncated"] != true {
		t.Fatalf("truncated flag: %v, want true", d["truncated"])
	}
}

// تست: موبایل شخصی فقط با توکن معتبر برمی‌گردد؛ موبایل سازمانی همیشه.
// Test: personal mobile only with a valid token; org mobile always.
func TestDirectoryMobilePersonalNeedsToken(t *testing.T) {
	s := dirTestServer(t)
	_, d := dirCall(t, s, "/api/directory?q="+urlQueryEscape("همدانی"))
	body, _ := json.Marshal(d)
	if !strings.Contains(string(body), "09120000001") {
		t.Fatalf("org mobile must show without token: %s", string(body))
	}
	if strings.Contains(string(body), "09190000001") {
		t.Fatalf("personal mobile leaked without token: %s", string(body))
	}
	_, d2 := dirCall(t, s, "/api/directory?q="+urlQueryEscape("همدانی")+"&token=test-sup-token")
	body2, _ := json.Marshal(d2)
	if !strings.Contains(string(body2), "09190000001") {
		t.Fatalf("personal mobile must show with token: %s", string(body2))
	}
}

// تست: list=1 بدون q لیست پیش‌فرض می‌دهد — همه مخاطب‌ها، الفبایی، بدون برش.
// Test: list=1 with no q returns the default list — all contacts, alphabetical, untruncated.
func TestDirectoryListDefault(t *testing.T) {
	s := dirTestServer(t)
	_, d := dirCall(t, s, "/api/directory?list=1")
	ents := dirEntries(d)
	if len(ents) != 4 {
		t.Fatalf("list=1: got %d entries, want 4", len(ents))
	}
	if ents[0].(map[string]any)["name"].(string) != "حسین همدانی" {
		t.Fatalf("list=1 first: %q, want حسین همدانی", ents[0].(map[string]any)["name"])
	}
	if ents[3].(map[string]any)["name"].(string) != "مسعود محمدیان" {
		t.Fatalf("list=1 last: %q, want مسعود محمدیان", ents[3].(map[string]any)["name"])
	}
	if d["truncated"] != false {
		t.Fatalf("list=1 truncated: %v, want false", d["truncated"])
	}
	// بدون list هنوز خالی است (رگرسیون v2.33).
	_, d2 := dirCall(t, s, "/api/directory")
	if len(dirEntries(d2)) != 0 {
		t.Fatalf("no q, no list: got %d entries, want 0", len(dirEntries(d2)))
	}
}
