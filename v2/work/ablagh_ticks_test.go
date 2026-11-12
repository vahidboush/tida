package main

// v2.7 round 2 tests: the two-tick access model (tick 1 = supervisor's
// request, tick 2 = expert's done-confirmation), cut with an optional
// note, and the ابلاغ history rows carrying kind 'ablagh' (separate from
// new-user registrations).

import (
	"encoding/json"
	"testing"
)

// شمارش نوع رویدادهای تاریخچه در تست تیک‌ها.
// Counts history event kinds in the ticks test.
func ablaghTicksHistoryKinds(t *testing.T, s *server) map[string]int {
	t.Helper()
	kinds := map[string]int{}
	for _, raw := range s.state.History {
		var h map[string]any
		if json.Unmarshal(raw, &h) != nil {
			continue
		}
		kinds[aiStr(h, "kind")]++
	}
	return kinds
}

// تست درخواست ابلاغ: تیک اول زده می‌شود.
// Test: an ablagh request marks the first tick.
func TestAblaghRequestMarksTickOne(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	u := ablaghTestUserMap(t, s, "U-1")
	acc := ablaghTestAccess(u, "a05")
	if acc == nil {
		t.Fatalf("a05 access row missing")
	}
	// Tick 1 is marked at creation; the access itself is NOT applied yet.
	if aiStr(acc, "reqAction") != "grant" {
		t.Errorf("a05 reqAction = %q, want grant", aiStr(acc, "reqAction"))
	}
	if aiStr(acc, "reqRef") != "90" || aiStr(acc, "reqDate") != "۱۴۰۵/۰۸/۱۷" {
		t.Errorf("a05 request stamp: ref=%q date=%q, want 90 / ۱۴۰۵/۰۸/۱۷", aiStr(acc, "reqRef"), aiStr(acc, "reqDate"))
	}
	if aiStr(acc, "reqTicketId") != tid {
		t.Errorf("a05 reqTicketId = %q, want %q", aiStr(acc, "reqTicketId"), tid)
	}
	if acc["confirmed"] != false {
		t.Errorf("a05 confirmed = %v, want false before the expert acts", acc["confirmed"])
	}
	if acc["checked"] != false {
		t.Errorf("a05 checked = %v, want false before confirm", acc["checked"])
	}
}

// تست تأیید ابلاغ: تیک دوم زده می‌شود.
// Test: confirming an ablagh sets the second tick.
func TestAblaghConfirmSetsTickTwo(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	rec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "در اتوماسیون فعال شد")
	if rec.Code != 200 {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	u := ablaghTestUserMap(t, s, "U-1")
	acc := ablaghTestAccess(u, "a05")
	if acc == nil {
		t.Fatalf("a05 access row missing")
	}
	// Both ticks stay visible after confirmation.
	if aiStr(acc, "reqAction") != "grant" {
		t.Errorf("a05 reqAction = %q, want grant (tick 1 stays)", aiStr(acc, "reqAction"))
	}
	if acc["confirmed"] != true {
		t.Errorf("a05 confirmed = %v, want true after confirm", acc["confirmed"])
	}
	if aiStr(acc, "confirmedBy") == "" {
		t.Errorf("a05 confirmedBy empty, want the acting expert's name")
	}
	if aiStr(acc, "confirmedAt") == "" {
		t.Errorf("a05 confirmedAt empty after confirm")
	}
	if acc["checked"] != true {
		t.Errorf("a05 checked = %v, want true after confirm", acc["checked"])
	}
}

// تست قطع دسترسی بدون توضیح (توضیح اختیاری است).
// Test: cutting access without a note (the note is optional).
func TestAblaghCutNoteOptional(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	// v2.7: the note is optional — cutting without one must still resolve
	// the ticket and uncheck the access (the ابلاغ box labels it
	// «توضیحات (اختیاری)», and its absence must never block the tick update).
	rec := ablaghTestAction(t, s, tid, "cut", "test-op-sw1", "")
	if rec.Code != 200 {
		t.Fatalf("cut without note: %d %s", rec.Code, rec.Body.String())
	}
	tm := ablaghTestTicket(t, s, tid)
	if aiStr(tm, "status") != "resolved" {
		t.Errorf("ticket status = %q, want resolved after cut", aiStr(tm, "status"))
	}
	u := ablaghTestUserMap(t, s, "U-1")
	acc := ablaghTestAccess(u, "a05")
	if acc["checked"] != false {
		t.Errorf("a05 checked = %v, want false after cut", acc["checked"])
	}
	if acc["confirmed"] != true {
		t.Errorf("a05 confirmed = %v, want true after cut (tick 2)", acc["confirmed"])
	}
	// A cut WITH a reason still stores the reason on the access row.
	// (An "update" ابلاغ sets the whole access set, so a04 stays ticked
	// here — otherwise a04 would come back as a second, revoke ticket.)
	rec2 := ablaghTestCreate(t, s, map[string]any{
		"number": "91", "date": "۱۴۰۵/۰۸/۱۸", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول اتوماسیون",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲",
		"action": "update", "accesses": []string{"a04", "a05"},
	})
	if rec2.Code != 200 {
		t.Fatalf("second create: %d %s", rec2.Code, rec2.Body.String())
	}
	d2 := ablaghTestDecode(t, rec2)
	tickets2, _ := d2["tickets"].([]any)
	if len(tickets2) != 1 {
		t.Fatalf("tickets = %d, want 1 (grant a05)", len(tickets2))
	}
	tid2, _ := tickets2[0].(map[string]any)
	rec3 := ablaghTestAction(t, s, aiStr(tid2, "id"), "cut", "test-op-sw1", "در سامانه انجام نشد — دسترسی رد شد")
	if rec3.Code != 200 {
		t.Fatalf("cut with note: %d %s", rec3.Code, rec3.Body.String())
	}
	u2 := ablaghTestUserMap(t, s, "U-1")
	acc2 := ablaghTestAccess(u2, "a05")
	if aiStr(acc2, "note") != "در سامانه انجام نشد — دسترسی رد شد" {
		t.Errorf("a05 note = %q, want the cut reason", aiStr(acc2, "note"))
	}
}

// تست جدا بودن نوع رویدادهای تاریخچه ابلاغ.
// Test: ablagh history event kinds stay separate.
func TestAblaghHistoryKindSeparate(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	// Move the person to another unit so the OU-change row is written.
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "91", "date": "۱۴۰۵/۰۸/۱۸", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول اتوماسیون",
		"unit": "منطقه ۱", "office": "ساختمان منطقه ۱",
		"action": "update", "accesses": []string{"a04", "a05"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 1 {
		t.Fatalf("tickets = %d, want 1", len(tickets))
	}
	tid := aiStr(tickets[0].(map[string]any), "id")
	kinds := ablaghTicksHistoryKinds(t, s)
	if kinds["ablagh"] < 2 {
		t.Errorf("history rows with kind ablagh = %d, want >= 2 (create + OU change)", kinds["ablagh"])
	}
	// Confirming adds the access-change row, also kind 'ablagh'.
	crec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "")
	if crec.Code != 200 {
		t.Fatalf("confirm: %d %s", crec.Code, crec.Body.String())
	}
	kinds = ablaghTicksHistoryKinds(t, s)
	if kinds["ablagh"] < 3 {
		t.Errorf("history rows with kind ablagh = %d, want >= 3 after confirm", kinds["ablagh"])
	}
	// No ابلاغ row may masquerade as a plain user edit.
	found := false
	for _, raw := range s.state.History {
		var h map[string]any
		if json.Unmarshal(raw, &h) != nil {
			continue
		}
		if aiStr(h, "kind") == "ablagh" && aiStr(h, "action") == "add" {
			found = true
		}
	}
	if !found {
		t.Errorf("no ابلاغ creation row (kind ablagh, action add) in history")
	}
}
