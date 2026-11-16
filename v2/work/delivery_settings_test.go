package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// TestDeliverySettingsCorpAblagh (v2.28, visual-pass find): the corporate-ابلاغ
// warning was client-only — the server struct had no warnCorpAblagh fields,
// so POST dropped the toggle and GET never returned it: turning the warning
// OFF never stuck. The new fields must round-trip, and a pre-v2.28 saved row
// (no such keys) must still load with the warning ON (default true).
func TestDeliverySettingsCorpAblagh(t *testing.T) {
	s := newStoreServer(t)
	cfg := s.loadDeliverySettings()
	if !cfg.WarnCorpAblagh || cfg.WarnCorpAblaghText == "" {
		t.Fatalf("corp-ابلاغ warning must default ON with text: %+v", cfg)
	}
	// Supervisor turns it OFF with a custom text — must persist.
	rec := postJSON(t, s, s.handleDeliverySettings, map[string]any{
		"token": "test-sup-token", "warnCorpAblagh": false, "warnCorpAblaghText": "متن ابلاغ تستی",
		"warnCorpCustodianText": "متن شرکتی", "warnOfficialBeneficiaryText": "متن رسمی", "warnRetiredCustodianText": "متن بازنشسته",
	})
	if rec.Code != 200 {
		t.Fatalf("sup post: %d %s", rec.Code, rec.Body.String())
	}
	got := s.loadDeliverySettings()
	if got.WarnCorpAblagh || got.WarnCorpAblaghText != "متن ابلاغ تستی" {
		t.Fatalf("corp-ابلاغ OFF must stick: %+v", got)
	}
	// Pre-v2.28 saved row (no warnCorpAblagh keys): warning stays ON.
	s2 := newStoreServer(t)
	if _, err := s2.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?)`, deliverySettingsKey,
		`{"allowCorpCustodian":false,"warnOfficialBeneficiary":true,"beneficiaryRequired":false,"warnRetiredCustodian":true,"warnCorpCustodianText":"x","warnOfficialBeneficiaryText":"y","warnRetiredCustodianText":"z"}`); err != nil {
		t.Fatalf("seed old row: %v", err)
	}
	got2 := s2.loadDeliverySettings()
	if !got2.WarnCorpAblagh || got2.WarnCorpAblaghText == "" {
		t.Fatalf("old saved row must load with corp-ابلاغ ON: %+v", got2)
	}
}

// TestDeliverySettingsDefaultsAndRoundTrip (v2.11, item 3): defaults are
// the safe ones (warn on, corp custodian not allowed), a supervisor POST
// round-trips through the meta table, GET works for an operator, and an
// operator POST is refused.
func TestDeliverySettingsDefaultsAndRoundTrip(t *testing.T) {
	s := newStoreServer(t)
	cfg := s.loadDeliverySettings()
	if cfg.AllowCorpCustodian || !cfg.WarnOfficialBeneficiary || cfg.BeneficiaryRequired || !cfg.WarnRetiredCustodian {
		t.Fatalf("defaults wrong: %+v", cfg)
	}
	if cfg.WarnCorpCustodianText == "" || cfg.WarnOfficialBeneficiaryText == "" || cfg.WarnRetiredCustodianText == "" {
		t.Fatalf("default warning texts must be non-empty")
	}
	rec := postJSON(t, s, s.handleDeliverySettings, map[string]any{
		"token": "test-sup-token", "allowCorpCustodian": true, "warnOfficialBeneficiary": false,
		"beneficiaryRequired": true, "warnRetiredCustodian": false,
		"warnCorpCustodianText": "متن شرکتی", "warnOfficialBeneficiaryText": "متن رسمی", "warnRetiredCustodianText": "متن بازنشسته",
	})
	if rec.Code != 200 {
		t.Fatalf("sup post: %d %s", rec.Code, rec.Body.String())
	}
	got := s.loadDeliverySettings()
	if !got.AllowCorpCustodian || got.WarnOfficialBeneficiary || !got.BeneficiaryRequired || got.WarnRetiredCustodian {
		t.Fatalf("saved settings wrong: %+v", got)
	}
	if got.WarnCorpCustodianText != "متن شرکتی" || got.WarnOfficialBeneficiaryText != "متن رسمی" || got.WarnRetiredCustodianText != "متن بازنشسته" {
		t.Fatalf("saved texts wrong: %+v", got)
	}
	// Operator GET (read) works.
	s.adminTokens["test-op-1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
	req := httptest.NewRequest(http.MethodGet, "/api/delivery-settings?token="+strings.Join([]string{"test", "op-1"}, "-"), nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleDeliverySettings(w, req)
	if w.Code != 200 {
		t.Fatalf("op get: %d %s", w.Code, w.Body.String())
	}
	// Operator POST is refused.
	rec2 := postJSON(t, s, s.handleDeliverySettings, map[string]any{"token": "test-op-1", "allowCorpCustodian": false})
	if rec2.Code == 200 {
		t.Fatalf("op post must be refused, got 200")
	}
}
