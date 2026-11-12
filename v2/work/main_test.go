package main

import (
	"encoding/json"
	"strings"
	"testing"
)

// تست تبدیل تاریخ به جلالی در Go (برابری با کلاینت).
// Test: Jalali date formatting in Go (parity with the client).
func TestFmtJalaliGo(t *testing.T) {
	// Reference pairs from the client's own comment in template-v3.html.
	cases := map[string]string{
		"2025-03-20": "۱۴۰۳/۱۲/۳۰",
		"2025-03-21": "۱۴۰۴/۰۱/۰۱",
		"2026-11-08": "۱۴۰۵/۰۸/۱۷",
		"2026-11-09": "۱۴۰۵/۰۸/۱۸",
		"2030-03-20": "۱۴۰۸/۱۲/۳۰",
		"2026-01-01": "۱۴۰۴/۱۰/۱۱",
	}
	for iso, want := range cases {
		if got := fmtJalaliGo(iso); got != want {
			t.Errorf("fmtJalaliGo(%s) = %q, want %q", iso, got, want)
		}
	}
	if got := fmtJalaliGo("not-a-date"); got != "not-a-date" {
		t.Errorf("fmtJalaliGo(unparseable) = %q, want input unchanged", got)
	}
}

// تست تشخیص نوع قلم تحویل از نام (برابری با کلاینت).
// Test: delivery item type from name (parity with the client).
func TestDelivItemTypeGo(t *testing.T) {
	cases := map[string]string{
		"تبلت سامسونگ":        "تبلت",
		"تبلت سامسونگ 8 اینچ": "تبلت",
		"لپ تاپ ASUS":         "لپ‌تاپ و شارژر",
		"لپ‌تاپ و شارژر":      "لپ‌تاپ و شارژر",
		"پرینتر HP":           "پرینتر",
		"کیس":                 "کیس",
		"موس بی‌سیم":          "موس",
		"چیز ناشناخته":        "چیز ناشناخته",
		"":                    "",
	}
	for in, want := range cases {
		if got := delivItemType(in); got != want {
			t.Errorf("delivItemType(%q) = %q, want %q", in, got, want)
		}
	}
}

// تست گروه قلم تحویل (برابری با کلاینت).
// Test: delivery item group (parity with the client).
func TestDelivItemGroupGo(t *testing.T) {
	// Must match the CLIENT's delivItemGroup exactly (parity, P1-9).
	cases := map[string]string{
		"تبلت":         "همراه",
		"تبلت سامسونگ": "همراه",
		"لپ تاپ ASUS":  "همراه",
		"پرینتر":       "چاپ و اسکن",
		"پرینتر HP":    "", // client returns '' for free-text non-tablet titles
		"کیس":          "سیستم و متعلقات",
		"چیز ناشناخته": "",
	}
	for in, want := range cases {
		if got := delivItemGroupGo(in); got != want {
			t.Errorf("delivItemGroupGo(%q) = %q, want %q", in, got, want)
		}
	}
}

// تست برابری ردیف‌های خروجی تحویل با کلاینت.
// Test: delivery export rows parity with the client.
func TestDeliveryExportRowsParity(t *testing.T) {
	raw := []json.RawMessage{json.RawMessage(`{
		"id": "D1", "nationalId": "0012345678", "firstName": "علی", "lastName": "رضایی",
		"beneficiary": "سارا", "region": "اراک", "organization": "شهرداری",
		"unit": "فناوری اطلاعات و ارتباطات", "location": "اتاق ۱۷",
		"date": "2026-11-09", "note": "یادداشت",
		"items": [
			{"item": "تبلت سامسونگ", "checked": true, "serial": "", "asset": "260310001", "benFirst": "مریم", "benLast": "کریمی", "benNid": "0023456789"},
			{"item": "لپ تاپ ASUS", "checked": true, "serial": "SN-1", "asset": "260310002"},
			{"item": "کیس", "checked": false, "serial": "", "asset": "260310003"}
		]}`)}
	rows := deliveryExportRows(raw, "")
	if len(rows) != 3 { // header + 2 checked items
		t.Fatalf("rows = %d, want 3", len(rows))
	}
	if len(rows[0]) != 18 {
		t.Fatalf("header cols = %d, want 18: %v", len(rows[0]), rows[0])
	}
	wantHeader := []string{"ردیف", "نام", "نام خانوادگی", "بهره‌بردار", "کد ملی", "منطقه", "سازمان", "واحد", "محل استقرار", "تاریخ تحویل", "گروه", "قلم", "نام بهره‌بردار قلم", "نام خانوادگی بهره‌بردار قلم", "کد ملی بهره‌بردار قلم", "شماره سریال", "شماره اموال", "توضیحات"}
	for i, h := range wantHeader {
		if rows[0][i] != h {
			t.Errorf("header[%d] = %q, want %q", i, rows[0][i], h)
		}
	}
	r1 := rows[1]
	if r1[8] != "اتاق ۱۷" {
		t.Errorf("location col = %q, want اتاق ۱۷", r1[8])
	}
	if r1[9] != "۱۴۰۵/۰۸/۱۸" {
		t.Errorf("date col = %q, want ۱۴۰۵/۰۸/۱۸", r1[9])
	}
	if r1[10] != "همراه" {
		t.Errorf("group col = %q, want همراه", r1[10])
	}
	if r1[11] != "تبلت سامسونگ" {
		t.Errorf("item col = %q, want raw title", r1[11])
	}
	// type filter: only tablets
	rowsF := deliveryExportRows(raw, "تبلت")
	if len(rowsF) != 2 {
		t.Fatalf("filtered rows = %d, want 2 (header + 1 tablet)", len(rowsF))
	}
	if !strings.Contains(rowsF[1][11], "تبلت") {
		t.Errorf("filtered row item = %q, want a tablet", rowsF[1][11])
	}
	// type filter: laptops
	rowsL := deliveryExportRows(raw, "لپ‌تاپ و شارژر")
	if len(rowsL) != 2 || rowsL[1][11] != "لپ تاپ ASUS" {
		t.Errorf("laptop filter rows = %v", rowsL)
	}
}
