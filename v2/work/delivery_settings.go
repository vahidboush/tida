package main

import (
	"encoding/json"
	"net/http"
	"strings"
)

// deliverySettings are the supervisor-editable delivery warnings
// (v2.11, item 3). Stored in the meta table under "delivery_settings".
// A warning never blocks a save — the client asks the human to confirm
// or cancel. Only the beneficiary-required switch is a hard check.
type deliverySettings struct {
	AllowCorpCustodian          bool   `json:"allowCorpCustodian"`
	WarnOfficialBeneficiary     bool   `json:"warnOfficialBeneficiary"`
	BeneficiaryRequired         bool   `json:"beneficiaryRequired"`
	WarnRetiredCustodian        bool   `json:"warnRetiredCustodian"`
	WarnCorpCustodianText       string `json:"warnCorpCustodianText"`
	WarnOfficialBeneficiaryText string `json:"warnOfficialBeneficiaryText"`
	WarnRetiredCustodianText    string `json:"warnRetiredCustodianText"`
	WarnCorpAblagh              bool   `json:"warnCorpAblagh"`
	WarnCorpAblaghText          string `json:"warnCorpAblaghText"`
} /* v2.28-ABLGH-CORP-WARN: server side of the corporate-ابلاغ warning (was client-only: POST dropped the toggle, so OFF never stuck) */

func defaultDeliverySettings() deliverySettings {
	return deliverySettings{
		AllowCorpCustodian:          false,
		WarnOfficialBeneficiary:     true,
		BeneficiaryRequired:         false,
		WarnRetiredCustodian:        true,
		WarnCorpCustodianText:       "تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟",
		WarnOfficialBeneficiaryText: "این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟",
		WarnRetiredCustodianText:    "تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟",
		WarnCorpAblagh:              true,
		WarnCorpAblaghText:          "این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟",
	}
}

const deliverySettingsKey = "delivery_settings"

// loadDeliverySettings reads the delivery warnings from the meta table
// (no s.mu needed: single-row indexed SELECT; returns defaults when the
// DB is absent — unit tests that build a server without a store).
func (s *server) loadDeliverySettings() deliverySettings {
	cfg := defaultDeliverySettings()
	if s.db == nil {
		return cfg
	}
	var raw string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, deliverySettingsKey).Scan(&raw); err != nil {
		return cfg
	}
	var saved deliverySettings
	if err := json.Unmarshal([]byte(raw), &saved); err != nil {
		return cfg
	}
	/* v2.28-ABLGH-CORP-WARN: the new bool defaults true, but a pre-v2.28
	   saved row has no such key (unmarshals to false) — only override when
	   the key is actually present, so old installs keep the warning ON. */
	present := map[string]bool{}
	var rawMap map[string]json.RawMessage
	if json.Unmarshal([]byte(raw), &rawMap) == nil {
		for k := range rawMap {
			present[k] = true
		}
	}
	cfg.AllowCorpCustodian = saved.AllowCorpCustodian
	cfg.WarnOfficialBeneficiary = saved.WarnOfficialBeneficiary
	cfg.BeneficiaryRequired = saved.BeneficiaryRequired
	cfg.WarnRetiredCustodian = saved.WarnRetiredCustodian
	if present["warnCorpAblagh"] {
		cfg.WarnCorpAblagh = saved.WarnCorpAblagh
	}
	if strings.TrimSpace(saved.WarnCorpCustodianText) != "" {
		cfg.WarnCorpCustodianText = strings.TrimSpace(saved.WarnCorpCustodianText)
	}
	if strings.TrimSpace(saved.WarnOfficialBeneficiaryText) != "" {
		cfg.WarnOfficialBeneficiaryText = strings.TrimSpace(saved.WarnOfficialBeneficiaryText)
	}
	if strings.TrimSpace(saved.WarnRetiredCustodianText) != "" {
		cfg.WarnRetiredCustodianText = strings.TrimSpace(saved.WarnRetiredCustodianText)
	}
	if strings.TrimSpace(saved.WarnCorpAblaghText) != "" {
		cfg.WarnCorpAblaghText = strings.TrimSpace(saved.WarnCorpAblaghText)
	}
	return cfg
}

// saveDeliverySettings writes the delivery warnings into the meta table.
func (s *server) saveDeliverySettings(cfg deliverySettings) error {
	if s.db == nil {
		return nil
	}
	raw, _ := json.Marshal(cfg)
	_, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, deliverySettingsKey, string(raw))
	return err
}

// handleDeliverySettings serves GET (any authenticated session) and POST
// (supervisor only) for the delivery warnings.
func (s *server) handleDeliverySettings(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		tok := tokenFromRequest(r)
		if _, ok := s.aiCheckToken(tok, r); !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
			return
		}
		cfg := s.loadDeliverySettings()
		writeJSON(w, http.StatusOK, map[string]any{
			"allowCorpCustodian":          cfg.AllowCorpCustodian,
			"warnOfficialBeneficiary":     cfg.WarnOfficialBeneficiary,
			"beneficiaryRequired":         cfg.BeneficiaryRequired,
			"warnRetiredCustodian":        cfg.WarnRetiredCustodian,
			"warnCorpCustodianText":       cfg.WarnCorpCustodianText,
			"warnOfficialBeneficiaryText": cfg.WarnOfficialBeneficiaryText,
			"warnRetiredCustodianText":    cfg.WarnRetiredCustodianText,
			"warnCorpAblagh":              cfg.WarnCorpAblagh,
			"warnCorpAblaghText":          cfg.WarnCorpAblaghText,
		})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token                       string `json:"token"`
		AllowCorpCustodian          bool   `json:"allowCorpCustodian"`
		WarnOfficialBeneficiary     bool   `json:"warnOfficialBeneficiary"`
		BeneficiaryRequired         bool   `json:"beneficiaryRequired"`
		WarnRetiredCustodian        bool   `json:"warnRetiredCustodian"`
		WarnCorpCustodianText       string `json:"warnCorpCustodianText"`
		WarnOfficialBeneficiaryText string `json:"warnOfficialBeneficiaryText"`
		WarnRetiredCustodianText    string `json:"warnRetiredCustodianText"`
		WarnCorpAblagh              bool   `json:"warnCorpAblagh"`
		WarnCorpAblaghText          string `json:"warnCorpAblaghText"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	for _, txt := range []string{req.WarnCorpCustodianText, req.WarnOfficialBeneficiaryText, req.WarnRetiredCustodianText, req.WarnCorpAblaghText} {
		if len(txt) > 500 {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "warning text too long"})
			return
		}
	}
	cfg := deliverySettings{
		AllowCorpCustodian:          req.AllowCorpCustodian,
		WarnOfficialBeneficiary:     req.WarnOfficialBeneficiary,
		BeneficiaryRequired:         req.BeneficiaryRequired,
		WarnRetiredCustodian:        req.WarnRetiredCustodian,
		WarnCorpCustodianText:       strings.TrimSpace(req.WarnCorpCustodianText),
		WarnOfficialBeneficiaryText: strings.TrimSpace(req.WarnOfficialBeneficiaryText),
		WarnRetiredCustodianText:    strings.TrimSpace(req.WarnRetiredCustodianText),
		WarnCorpAblagh:              req.WarnCorpAblagh,
		WarnCorpAblaghText:          strings.TrimSpace(req.WarnCorpAblaghText),
	}
	def := defaultDeliverySettings()
	if cfg.WarnCorpCustodianText == "" {
		cfg.WarnCorpCustodianText = def.WarnCorpCustodianText
	}
	if cfg.WarnOfficialBeneficiaryText == "" {
		cfg.WarnOfficialBeneficiaryText = def.WarnOfficialBeneficiaryText
	}
	if cfg.WarnRetiredCustodianText == "" {
		cfg.WarnRetiredCustodianText = def.WarnRetiredCustodianText
	}
	if cfg.WarnCorpAblaghText == "" {
		cfg.WarnCorpAblaghText = def.WarnCorpAblaghText
	}
	if err := s.saveDeliverySettings(cfg); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
