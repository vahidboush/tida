package main

// v2.36-NIDWHOLE tests (V20): a whole-state POST must never blank a national
// ID — the re-injection runs for every view, including a supervisor's,
// because a supervisor client can carry ID-less rows after a guest /
// operator session in the same browser profile (_applyState replaces users
// wholesale from the role-filtered /api/state).

import (
	"encoding/json"
	"testing"
)

// تست: ذخیره کامل سرپرست با کد ملی خالی، کد ملی سرور را پاک نمی‌کند.
// Test: a supervisor whole-state POST with blank nationalIds keeps the server's.
func TestWholeStateNIDReinjectSup(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078","internalPhone":"2101"}`)}
	s.state.Deliveries = []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`)}
	// اکوی stripped: همان رکوردها با nationalId خالی (مثل کلاینت بعد از نشست مهمان).
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"","internalPhone":"2101"}`)},
		"deliveries": []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":""}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("sup whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	var u map[string]any
	if err := json.Unmarshal(s.state.Users[0], &u); err != nil {
		t.Fatalf("unmarshal user: %v", err)
	}
	if u["nationalId"] != "1389296078" {
		t.Fatalf("user nationalId blanked by sup whole-state POST: %v", u["nationalId"])
	}
	var d map[string]any
	if err := json.Unmarshal(s.state.Deliveries[0], &d); err != nil {
		t.Fatalf("unmarshal delivery: %v", err)
	}
	if d["nationalId"] != "1389296078" {
		t.Fatalf("delivery nationalId blanked by sup whole-state POST: %v", d["nationalId"])
	}
	// تغییر عمدیِ غیرخالی هنوز اعمال می‌شود.
	rec = postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": "test-sup-token",
		"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1111111111","internalPhone":"2101"}`)},
		"deliveries": []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("second sup whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(s.state.Users[0], &u); err != nil {
		t.Fatalf("unmarshal user: %v", err)
	}
	if u["nationalId"] != "1111111111" {
		t.Fatalf("deliberate nationalId change not applied: %v", u["nationalId"])
	}
	// تحویل تازه با nationalId خالی از روی custodian حل می‌شود.
	rec = postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": "test-sup-token",
		"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1111111111","internalPhone":"2101"}`)},
		"deliveries": []json.RawMessage{
			json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`),
			json.RawMessage(`{"id":"D-2","custodianId":"U-1","nationalId":""}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("third sup whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Deliveries) != 2 {
		t.Fatalf("new delivery lost: %d", len(s.state.Deliveries))
	}
	var d2 map[string]any
	for _, raw := range s.state.Deliveries {
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		if m["id"] == "D-2" {
			d2 = m
		}
	}
	if d2 == nil || d2["nationalId"] != "1111111111" {
		t.Fatalf("new delivery NID not resolved from custodian: %v", d2)
	}
}
