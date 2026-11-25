package main

// v2.39 tests: skinPrefs (پوسته چیدمان هر کاربر) — مثل dashPrefs در v2.38:
// هیچ گیت مالکیتی ندارد (recordWriteAllowed برای کالکشن‌های فهرست‌نشده
// پیش‌فرض true برمی‌گرداند)؛ تست فقط round-trip و whole-state را می‌سنجد:
//   - /api/records: سرپرست رکورد خودش را می‌نویسد و به‌روز می‌کند.
//   - whole-state POST: رکوردها می‌نشینند و اکوی راهبر رکورد دیگری را
//     دست‌نخورده نگه می‌دارد (کلاس باگ v2.30-EMPTYPE / v2.38: رکوردی که
//     در هیچ‌یک از ۴ رجیستری سرور نیست، با ۲۰۰ بی‌صدا می‌افتد).

import (
	"encoding/json"
	"testing"
	"time"
)

// نوشتن skinPrefs از راه /api/records: سرپرست می‌نویسد و به‌روز می‌کند.
// Test: skinPrefs record round-trips through /api/records.
func TestSkinPrefsSupRecord(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	own := map[string]any{"collection": "skinPrefs", "id": "skinpref:supervisor",
		"data":        json.RawMessage(`{"id":"skinpref:supervisor","skin":"compact"}`),
		"baseVersion": 0}
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{own}})
	if r.Code != 200 {
		t.Fatalf("sup skinPrefs write: want 200, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SkinPrefs) != 1 {
		t.Fatalf("sup write lost: %d skinPrefs", len(s.state.SkinPrefs))
	}
	// به‌روزرسانی همان رکورد: پوسته عوض می‌شود، رکورد تازه ساخته نمی‌شود.
	// (سرور نسخه رکورد را نگه می‌دارد: baseVersion باید نسخه فعلی رکورد
	// باشد؛ baseVersion=0 یعنی «رکورد تازه که هنوز نیست» و روی رکورد
	// موجود به‌عنوان conflict رد می‌شود — records.go:779.)
	upd := map[string]any{"collection": "skinPrefs", "id": "skinpref:supervisor",
		"data":        json.RawMessage(`{"id":"skinpref:supervisor","skin":"tickets"}`),
		"baseVersion": s.state.Version}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{upd}})
	if r.Code != 200 {
		t.Fatalf("sup skinPrefs update: want 200, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SkinPrefs) != 1 {
		t.Fatalf("update duplicated record: %d skinPrefs", len(s.state.SkinPrefs))
	}
	var rec struct {
		ID   string `json:"id"`
		Skin string `json:"skin"`
	}
	if err := json.Unmarshal(s.state.SkinPrefs[0], &rec); err != nil || rec.Skin != "tickets" {
		t.Fatalf("update not applied: %s (err %v)", string(s.state.SkinPrefs[0]), err)
	}
}

// whole-state POST با skinPrefs: رکوردها می‌نشینند؛ اکوی راهبر رکورد دیگری را
// دست‌نخورده نگه می‌دارد.
// Test: skinPrefs survives whole-state POST and operator echo.
func TestSkinPrefsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	seed := stateBody236(t, s, "test-sup-token")
	seed["skinPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"skinpref:supervisor","skin":"compact"}`),
		json.RawMessage(`{"id":"skinpref:R-OP1","skin":"side"}`),
	}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed skinPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SkinPrefs) != 2 {
		t.Fatalf("seed lost: %d skinPrefs", len(s.state.SkinPrefs))
	}
	echo := stateBody236(t, s, "test-op-token")
	echo["skinPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"skinpref:supervisor","skin":"tickets"}`),
		json.RawMessage(`{"id":"skinpref:R-OP1","skin":"classic"}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator skinPrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	byID := map[string]string{}
	for _, raw := range s.state.SkinPrefs {
		var rec struct {
			ID   string `json:"id"`
			Skin string `json:"skin"`
		}
		if err := json.Unmarshal(raw, &rec); err == nil {
			byID[rec.ID] = rec.Skin
		}
	}
	// whole-state برای skinPrefs مثل dashPrefs گیت مالکیتی ندارد (رکوردها
	// همان‌طور که پست شده‌اند جایگزین می‌شوند؛ کلاینت فقط اکوی مرج‌شده
	// خودش را می‌فرستد) — پس هر دو مقدار پست‌شده باید بنشینند و هیچ‌کدام
	// بی‌صدا نیفتد.
	if byID["skinpref:R-OP1"] != "classic" {
		t.Fatalf("own skin not updated: %v", byID)
	}
	if byID["skinpref:supervisor"] != "tickets" {
		t.Fatalf("sup skin not applied from echo: %v", byID)
	}
}
