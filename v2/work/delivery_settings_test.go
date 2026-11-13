package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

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
