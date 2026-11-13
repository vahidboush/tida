// agents.go — v2.6: inventory-agent endpoint (POST /api/agents/inventory).
//
// The Windows inventory client (kb-agent-client v0.1.0, one exe + a daily
// Scheduled Task) POSTs a hardware snapshot for its PC. The server matches
// the report to an asset (a "کیس" item inside a delivery record):
//
//   - کام‌ نیم (pcNNNN) is the durable match key: unique, fixed from
//     purchase to scrapping, even across Windows reinstalls, Office
//     changes and relocations. It is read straight off the machine —
//     no config value to keep in sync.
//   - شماره اموال is the official second identifier, kept on the asset
//     record for manual matching and audit.
//   - سریال BIOS is only a motherboard attribute, NOT a match key: when
//     the serial on the same کام‌ نیم changes, the motherboard was
//     replaced and the event is recorded (serial history is kept).
//   - The logged-in Windows username IS the user's 10-digit national ID
//     (confirmed by the user, 12 Nov 2026). nationalId -> user record ->
//     current ابلاغ (Office/Unit) -> exact unit and location. The PC goes
//     into that person's assets; the internal parts travel with the PC.
//   - A NEW national ID never transfers ownership automatically: the
//     server raises a warning for the راهبر (temporary use or transfer?)
//     because a user/operator sometimes has to use someone else's PC
//     temporarily. The warning shows the person's full name + unit/place
//     resolved from the national ID — never just the bare number. If the
//     national ID is not in the user records, the warning says
//     «شخص پیدا نشد» and the راهبر links it manually.
//
// The warning lives on the کیس item itself (transferAlert) inside the
// deliveries collection, so it syncs to every client through the normal
// /api/records path — no parallel alert pipeline (the AI computed-alerts
// pipeline is rule-based and dismiss-only; it cannot carry actions).
// The inventory view («اینونتری کلاینت‌ها») renders from the same data.
//
// Auth: a shared agent Bearer token, stored in the meta table under
// agent_token, generated on first start. The supervisor views/copies and
// regenerates it from the settings card. The client only sends data and
// never receives commands.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const agentTokenKey = "agent_token"

// agentHostnameRe is the organisation's computer-name convention:
// pc + exactly four digits, unique from purchase to scrapping.
var agentHostnameRe = regexp.MustCompile(`^pc\d{4}$`)
var agentNationalIDRe = regexp.MustCompile(`^\d{10}$`)

// agentInventory is the client's POST body (v0.1.0). Hardware blocks are
// kept as raw JSON so the snapshot is stored verbatim; only the known
// keys are accepted (the struct is fixed — unknown fields are dropped).
type agentInventory struct {
	AgentVersion string          `json:"agent_version"`
	Hostname     string          `json:"hostname"`
	Serial       string          `json:"serial"`
	CollectedAt  string          `json:"collected_at"`
	OS           json.RawMessage `json:"os"`
	Computer     json.RawMessage `json:"computer"`
	CPUs         json.RawMessage `json:"cpus"`
	Memory       json.RawMessage `json:"memory"`
	Disks        json.RawMessage `json:"disks"`
	Baseboard    json.RawMessage `json:"baseboard"`
	BIOS         json.RawMessage `json:"bios"`
	GPUs         json.RawMessage `json:"gpus"`
	Network      json.RawMessage `json:"network"`
	LoggedUser   string          `json:"loggedInUser"`
	LoggedUserOK bool            `json:"loggedUserIsNationalId"`
	OU           string          `json:"ou"`
}

// agentPerson is a user record resolved by national ID.
type agentPerson struct {
	ID        string
	FirstName string
	LastName  string
	Unit      string
	Office    string
	Found     bool
}

// نام کامل شخص (نام + نام خانوادگی).
// Full name of a person (first + last name).
func (p agentPerson) fullName() string {
	return strings.TrimSpace(p.FirstName + " " + p.LastName)
}

// agentNormHostname lowercases and trims a computer name.
func agentNormHostname(h string) string {
	return strings.ToLower(strings.TrimSpace(h))
}

// agentNormNationalID normalizes a national ID the same way the client
// does (Persian/Arabic digits -> Latin) and trims it.
func agentNormNationalID(nid string) string {
	return normGo(nid)
}

// agentNewID returns a short unique id with the given prefix.
func agentNewID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + hex.EncodeToString(b[:])
}

// ensureAgentTokenLocked loads the shared agent token from the meta
// table, generating and storing one when missing. Caller holds s.mu.
func (s *server) ensureAgentTokenLocked() string {
	if s.db == nil {
		return ""
	}
	var tok string
	if err := s.db.QueryRow(`SELECT value FROM meta WHERE key=?`, agentTokenKey).Scan(&tok); err == nil && tok != "" {
		return tok
	}
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return ""
	}
	tok = hex.EncodeToString(b[:])
	if _, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, agentTokenKey, tok); err != nil {
		return ""
	}
	return tok
}

// ensureAgentToken is the locking wrapper (startup path).
func (s *server) ensureAgentToken() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.ensureAgentTokenLocked()
}

// agentTokenValid compares a presented Bearer token with the stored one
// in constant time. Caller holds s.mu.
func (s *server) agentTokenValid(tok string) bool {
	if tok == "" {
		return false
	}
	want := s.ensureAgentTokenLocked()
	if want == "" || len(tok) != len(want) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(tok), []byte(want)) == 1
}

// agentBearerToken reads "Bearer <token>" from the request.
func agentBearerToken(r *http.Request) string {
	h := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[len("Bearer "):])
	}
	return ""
}

// agentFindUserByNationalID resolves a national ID to a user record.
// Returns Found=false when the national ID is not in the records.
func (s *server) agentFindUserByNationalID(nid string) agentPerson {
	nid = agentNormNationalID(nid)
	if nid == "" {
		return agentPerson{}
	}
	for _, raw := range s.state.Users {
		var u struct {
			ID        string `json:"id"`
			FirstName string `json:"firstName"`
			LastName  string `json:"lastName"`
			Name      string `json:"name"`
			Unit      string `json:"unit"`
			Office    string `json:"office"`
		}
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		// The user record's nationalId field (main.go user struct).
		var full map[string]any
		_ = json.Unmarshal(raw, &full)
		if agentNormNationalID(aiStr(full, "nationalId")) != nid {
			continue
		}
		name := strings.TrimSpace(u.FirstName + " " + u.LastName)
		if name == "" {
			name = strings.TrimSpace(u.Name)
		}
		first, last := u.FirstName, u.LastName
		if first == "" && last == "" && name != "" {
			parts := strings.Fields(name)
			first = parts[0]
			if len(parts) > 1 {
				last = strings.Join(parts[1:], " ")
			}
		}
		return agentPerson{ID: u.ID, FirstName: first, LastName: last, Unit: u.Unit, Office: u.Office, Found: true}
	}
	return agentPerson{}
}

// agentFindDeliveryByNationalID finds a delivery record owned by the
// given national ID (normalised comparison).
func (s *server) agentFindDeliveryByNationalID(nid string) (int, map[string]any) {
	nid = agentNormNationalID(nid)
	if nid == "" {
		return -1, nil
	}
	for i, raw := range s.state.Deliveries {
		var d map[string]any
		if json.Unmarshal(raw, &d) != nil {
			continue
		}
		if agentNormNationalID(aiStr(d, "nationalId")) == nid {
			return i, d
		}
	}
	return -1, nil
}

// agentFindPC finds the delivery + کیس item for a computer name.
// Returns delivery index, item index, delivery map, item map (-1 when
// absent). Matching is case-insensitive on the normalised name.
func (s *server) agentFindPC(computerName string) (int, int, map[string]any, map[string]any) {
	computerName = agentNormHostname(computerName)
	if computerName == "" {
		return -1, -1, nil, nil
	}
	for i, raw := range s.state.Deliveries {
		var d map[string]any
		if json.Unmarshal(raw, &d) != nil {
			continue
		}
		items, _ := d["items"].([]any)
		for j, it := range items {
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			if aiStr(m, "item") != "کیس" {
				continue
			}
			if agentNormHostname(aiStr(m, "computerName")) == computerName {
				return i, j, d, m
			}
		}
	}
	return -1, -1, nil, nil
}

// agentFindPCBySerial is the fallback match: a report whose computer
// name does not conform (or was renamed against policy) still finds its
// asset by BIOS serial. The computer name is NOT silently renamed.
func (s *server) agentFindPCBySerial(serial string) (int, int, map[string]any, map[string]any) {
	serial = strings.TrimSpace(serial)
	if serial == "" {
		return -1, -1, nil, nil
	}
	for i, raw := range s.state.Deliveries {
		var d map[string]any
		if json.Unmarshal(raw, &d) != nil {
			continue
		}
		items, _ := d["items"].([]any)
		for j, it := range items {
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			if aiStr(m, "item") != "کیس" {
				continue
			}
			if aiStr(m, "serial") != "" && strings.TrimSpace(aiStr(m, "serial")) == serial {
				return i, j, d, m
			}
		}
	}
	return -1, -1, nil, nil
}

// agentNewDelivery builds a fresh delivery record with an unknown
// owner (all person fields empty, note explains the discovery).
func agentNewDelivery() map[string]any {
	d := map[string]any{
		"id":           agentNewID("D-AG-"),
		"nationalId":   "",
		"firstName":    "",
		"lastName":     "",
		"beneficiary":  "",
		"region":       "",
		"organization": "شهرداری اراک",
		"unit":         "",
		"location":     "",
		"date":         time.Now().Format("2006-01-02"),
		"note":         "کشف‌شده توسط ایجنت سیستم‌ها",
		"items":        []any{},
	}
	return d
}

// agentSetDeliveryPerson fills a delivery's owner fields from a person
// record (ابلاغ: unit from Unit, location from Office).
func agentSetDeliveryPerson(d map[string]any, person agentPerson, nid string) {
	d["nationalId"] = nid
	d["firstName"] = person.FirstName
	d["lastName"] = person.LastName
	d["beneficiary"] = person.fullName()
	d["unit"] = person.Unit
	d["location"] = person.Office
}

// agentNewCaseItem builds the کیس item for a newly discovered PC.
func agentNewCaseItem(p agentInventory, hostname string, now string) map[string]any {
	return map[string]any{
		"itemId":          agentNewID("IA-AG-"),
		"item":            "کیس",
		"checked":         false,
		"serial":          strings.TrimSpace(p.Serial),
		"asset":           "",
		"status":          "stock",
		"benFirst":        "",
		"benLast":         "",
		"benNid":          "",
		"computerName":    hostname,
		"agentStatus":     "discovered",
		"hwSnapshot":      agentSnapshot(p),
		"lastSeen":        now,
		"lastAgentReport": now,
		"lastLoggedUser":  agentNormNationalID(p.LoggedUser),
		"serialHistory":   []any{},
		"transferAlert":   nil,
		"history":         []any{},
	}
}

// agentSnapshot builds the hardware snapshot stored on the کیس item.
// Only the client's known keys are kept (fixed struct — anything else
// is dropped, never trusted blindly).
func agentSnapshot(p agentInventory) map[string]any {
	snap := map[string]any{"agentVersion": p.AgentVersion, "collectedAt": p.CollectedAt, "ou": p.OU}
	put := func(key string, raw json.RawMessage) {
		if len(raw) == 0 || string(raw) == "null" {
			return
		}
		var v any
		if json.Unmarshal(raw, &v) == nil {
			snap[key] = v
		}
	}
	put("os", p.OS)
	put("computer", p.Computer)
	put("cpus", p.CPUs)
	put("memory", p.Memory)
	put("disks", p.Disks)
	put("baseboard", p.Baseboard)
	put("bios", p.BIOS)
	put("gpus", p.GPUs)
	put("network", p.Network)
	return snap
}

// agentAppendItemHistory appends one entry to a کیس item's history
// (capped at 50, like the client's normalizeDelivItem).
func agentAppendItemHistory(item map[string]any, action, by, note string) {
	hist, _ := item["history"].([]any)
	hist = append(hist, map[string]any{"at": time.Now().Format(time.RFC3339), "action": action, "by": by, "note": note})
	if len(hist) > 50 {
		hist = hist[len(hist)-50:]
	}
	item["history"] = hist
}

// agentPersistDelivery writes one delivery record through the record-sync
// path (version bump + persist). Caller holds s.mu.
func (s *server) agentPersistDelivery(d map[string]any) error {
	id := aiStr(d, "id")
	if id == "" {
		return fmt.Errorf("delivery without id")
	}
	return s.aiApplyRecord(fullView(), "deliveries", id, d)
}

// agentApplyReport applies one inventory report. Caller holds s.mu.
// Returns the response payload for the client.
func (s *server) agentApplyReport(p agentInventory) map[string]any {
	now := time.Now().Format(time.RFC3339)
	hostname := agentNormHostname(p.Hostname)
	hostnameOK := agentHostnameRe.MatchString(hostname)
	serial := strings.TrimSpace(p.Serial)
	nid := agentNormNationalID(p.LoggedUser)
	nidOK := agentNationalIDRe.MatchString(nid)
	boardChanged := false
	warnings := []string{}
	if !hostnameOK {
		warnings = append(warnings, "hostname با قالب pcNNNN نمی‌خواند")
	}

	// 1) Match the asset: computer name first, BIOS serial as fallback.
	di, ii, d, item := s.agentFindPC(hostname)
	matched := "hostname"
	if di < 0 && serial != "" {
		di, ii, d, item = s.agentFindPCBySerial(serial)
		if di >= 0 {
			matched = "serial"
			if agentNormHostname(aiStr(item, "computerName")) != hostname {
				warnings = append(warnings, "کام‌ نیم گزارش با کام‌ نیم ثبت‌شده فرق می‌کند (تغییر نام؟) — تطابق با سریال انجام شد")
				s.audit("agent", "agents.rename-suspect", fmt.Sprintf("computerName %s reported as %s (serial %s)", aiStr(item, "computerName"), hostname, serial))
			}
		}
	}
	if di < 0 {
		// 2) Discovered PC: a fresh delivery + کیس item, owner unknown.
		matched = "created"
		d = agentNewDelivery()
		item = agentNewCaseItem(p, hostname, now)
		items, _ := d["items"].([]any)
		d["items"] = append(items, item)
		s.state.Deliveries = append(s.state.Deliveries, aiMapToRaw(d))
		di = len(s.state.Deliveries) - 1
		ii = 0
		// Re-read the stored copy so later mutations hit the same map.
		_ = json.Unmarshal(s.state.Deliveries[di], &d)
		items, _ = d["items"].([]any)
		item, _ = items[ii].(map[string]any)
		s.audit("agent", "agents.discovered", fmt.Sprintf("computerName %s serial %s", hostname, serial))
	} else {
		// 3) Update the snapshot + last-seen on the known asset.
		item["hwSnapshot"] = agentSnapshot(p)
		item["lastSeen"] = now
		item["lastAgentReport"] = now
		item["lastLoggedUser"] = nid
		// Motherboard replacement: serial changed on the same کام‌ نیم.
		if serial != "" && aiStr(item, "serial") != "" && aiStr(item, "serial") != serial {
			hist, _ := item["serialHistory"].([]any)
			hist = append(hist, aiStr(item, "serial"))
			item["serialHistory"] = hist
			agentAppendItemHistory(item, "board-change", "agent", "سریال BIOS عوض شد — مادربورد تعویض شده؟ سریال قبلی: "+aiStr(item, "serial"))
			s.audit("agent", "agents.board-change", fmt.Sprintf("computerName %s serial %s -> %s", aiStr(item, "computerName"), aiStr(item, "serial"), serial))
			item["serial"] = serial
			boardChanged = true
		} else if serial != "" {
			item["serial"] = serial
		}
	}

	// 4) Owner resolution from the logged-in national ID.
	person := agentPerson{}
	if nidOK {
		person = s.agentFindUserByNationalID(nid)
	}
	currentOwner := agentNormNationalID(aiStr(d, "nationalId"))
	if currentOwner == "" {
		currentOwner = agentNormNationalID(aiStr(item, "benNid"))
	}
	ownerOut := map[string]any{"found": false, "name": "", "unit": "", "office": ""}
	alertOut := map[string]any{"pending": false}
	if nidOK && currentOwner == "" {
		// First link: no owner yet — link directly, no warning.
		if person.Found {
			agentSetDeliveryPerson(d, person, nid)
			item["benFirst"] = person.FirstName
			item["benLast"] = person.LastName
			item["benNid"] = nid
			item["status"] = "delivered"
			item["checked"] = true
			item["agentStatus"] = "linked"
			d["note"] = ""
			ownerOut = map[string]any{"found": true, "name": person.fullName(), "unit": person.Unit, "office": person.Office}
			s.audit("agent", "agents.link", fmt.Sprintf("computerName %s -> %s (%s)", hostname, person.fullName(), nid))
		}
	} else if nidOK && currentOwner == nid {
		// Same owner: keep unit/location in sync with the ابلاغ.
		if person.Found {
			agentSetDeliveryPerson(d, person, nid)
			item["benFirst"] = person.FirstName
			item["benLast"] = person.LastName
			item["benNid"] = nid
			item["status"] = "delivered"
			item["checked"] = true
			item["agentStatus"] = "linked"
			ownerOut = map[string]any{"found": true, "name": person.fullName(), "unit": person.Unit, "office": person.Office}
		}
		// The previous owner is back: a pending warning resolves itself.
		if al, ok := item["transferAlert"].(map[string]any); ok && al != nil && aiStr(al, "status") == "pending" {
			al["status"] = "resolved"
			al["resolvedAt"] = now
			al["resolvedBy"] = "agent"
			al["resolveNote"] = "کاربر قبلی دوباره لاگین کرد"
			item["transferAlert"] = al
			agentAppendItemHistory(item, "alert-resolved", "agent", "کاربر قبلی دوباره لاگین کرد — هشدار انتقال خودبه‌خود حل شد")
			s.audit("agent", "agents.alert-resolved", fmt.Sprintf("computerName %s owner %s back", hostname, nid))
		}
	} else if nidOK && currentOwner != "" && currentOwner != nid {
		// A NEW national ID on this case: never transfer automatically.
		al, _ := item["transferAlert"].(map[string]any)
		alStatus := aiStr(al, "status")
		needNew := true
		if al != nil {
			if alStatus == "pending" && aiStr(al, "newNationalId") == nid {
				needNew = false // already warned for this person
			} else if alStatus == "temporary" && aiStr(al, "newNationalId") == nid {
				needNew = false // already decided: temporary use
			}
		}
		if needNew {
			newAlert := map[string]any{
				"newNationalId": nid,
				"newFirstName":  person.FirstName,
				"newLastName":   person.LastName,
				"newUnit":       person.Unit,
				"newOffice":     person.Office,
				"personFound":   person.Found,
				"createdAt":     now,
				"status":        "pending",
			}
			item["transferAlert"] = newAlert
			agentAppendItemHistory(item, "alert-created", "agent", "کد ملی تازه روی کیس لاگین شد — موقت است یا منتقل شود؟")
			s.audit("agent", "agents.alert-created", fmt.Sprintf("computerName %s new nationalId %s (owner %s)", hostname, nid, currentOwner))
			al = newAlert
		}
		if al != nil {
			alertOut = map[string]any{
				"pending":       aiStr(al, "status") == "pending",
				"newNationalId": aiStr(al, "newNationalId"),
				"newName":       strings.TrimSpace(aiStr(al, "newFirstName") + " " + aiStr(al, "newLastName")),
				"newUnit":       aiStr(al, "newUnit"),
				"newOffice":     aiStr(al, "newOffice"),
				"personFound":   al["personFound"],
			}
		}
	}
	if person.Found && ownerOut["found"] == false && currentOwner != "" && currentOwner != nid {
		// Owner stays the current one; report who the new user is.
		ownerOut = map[string]any{"found": true, "name": person.fullName(), "unit": person.Unit, "office": person.Office}
	}

	// 5) Persist the (possibly two) touched deliveries.
	if err := s.agentPersistDelivery(d); err != nil {
		s.audit("agent", "agents.persist-failed", fmt.Sprintf("computerName %s: %v", hostname, err))
		return map[string]any{"ok": false, "error": "persist failed"}
	}
	return map[string]any{
		"ok":           true,
		"computerName": hostname,
		"hostnameOk":   hostnameOK,
		"matched":      matched,
		"owner":        ownerOut,
		"alert":        alertOut,
		"boardChanged": boardChanged,
		"warnings":     warnings,
	}
}

// handleAgentsInventory is POST /api/agents/inventory — the agent's only
// endpoint. Bearer token auth; bad token -> 401, bad JSON -> 400.
func (s *server) handleAgentsInventory(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var p agentInventory
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&p); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if agentNormHostname(p.Hostname) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "hostname required"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.agentTokenValid(agentBearerToken(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	resp := s.agentApplyReport(p)
	if resp["ok"] == false {
		writeJSON(w, http.StatusInternalServerError, resp)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// handleAgentsToken is GET /api/agents/token — supervisor reads the
// shared agent token (to paste into agent-config.json on the PCs).
func (s *server) handleAgentsToken(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	tok := tokenFromRequest(r)
	if !s.supTokenValid(tok, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "token": s.ensureAgentTokenLocked()})
}

// handleAgentsTokenRegenerate is POST /api/agents/token/regenerate —
// supervisor rotates the shared agent token (old configs stop working;
// re-deploy agent-config.json). Audit-logged.
func (s *server) handleAgentsTokenRegenerate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "not authorized"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "random failed"})
		return
	}
	tok := hex.EncodeToString(b[:])
	if _, err := s.db.Exec(`INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, agentTokenKey, tok); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	s.audit("sup", "agents.token-regenerate", "shared agent token rotated")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "token": tok})
}

// agentDeliveryInScope mirrors the client's inScopeDeliv: a supervisor
// sees everything; an operator sees only deliveries whose unit/region/
// organisation is inside their coverage (empty scopes = all).
func agentDeliveryInScope(d map[string]any, v roleView) bool {
	if v.full {
		return true
	}
	if len(v.operatorScopes) == 0 {
		return true
	}
	for _, f := range []string{"unit", "region", "organization"} {
		val := aiStr(d, f)
		if val == "" {
			continue
		}
		for _, sc := range v.operatorScopes {
			if sc == val {
				return true
			}
		}
	}
	return false
}

// handleAgentsAlertResolve is POST /api/agents/alerts/resolve — the
// راهبر answers a pending transfer warning: "temporary" (the new user
// only borrows the PC; ownership stays) or "transfer" (the asset moves
// to the new person's delivery, owner + place from their ابلاغ).
func (s *server) handleAgentsAlertResolve(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var req struct {
		Token        string `json:"token"`
		DeliveryID   string `json:"deliveryId"`
		ComputerName string `json:"computerName"`
		Action       string `json:"action"` // "temporary" | "transfer"
		Reason       string `json:"reason"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if req.Action != "temporary" && req.Action != "transfer" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad action"})
		return
	}
	if !s.stateWriteAllowed(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	actor := s.tokenActor(req.Token, s.clientIP(r))
	view := s.requestView(req.Token, s.clientIP(r))
	now := time.Now().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()
	di, ii, d, item := s.agentFindPC(req.ComputerName)
	if di < 0 || aiStr(d, "id") != req.DeliveryID {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "pc not found"})
		return
	}
	if !agentDeliveryInScope(d, view) {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "outside coverage"})
		return
	}
	al, _ := item["transferAlert"].(map[string]any)
	if al == nil || aiStr(al, "status") != "pending" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "no pending alert"})
		return
	}
	newNid := agentNormNationalID(aiStr(al, "newNationalId"))
	reason := strings.TrimSpace(req.Reason)
	if len(reason) > 200 {
		reason = reason[:200]
	}

	if req.Action == "temporary" {
		al["status"] = "temporary"
		al["resolvedAt"] = now
		al["resolvedBy"] = actor
		al["resolveNote"] = reason
		item["transferAlert"] = al
		agentAppendItemHistory(item, "alert-temporary", actor, "استفاده موقت — مالک همان قبلی ماند"+func() string {
			if reason != "" {
				return ": " + reason
			}
			return ""
		}())
		if err := s.agentPersistDelivery(d); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "persist failed"})
			return
		}
		s.audit(actor, "agents.alert-temporary", fmt.Sprintf("computerName %s new nationalId %s marked temporary", aiStr(item, "computerName"), newNid))
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "action": "temporary"})
		return
	}

	// Transfer: the new person must exist in the user records (their
	// ابلاغ gives unit/place). Otherwise the راهبر links them manually
	// first — never guess an owner.
	person := s.agentFindUserByNationalID(newNid)
	if !person.Found {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "person not found"})
		return
	}
	// Target delivery: the new person's own record, or a fresh one.
	ti, target := s.agentFindDeliveryByNationalID(newNid)
	if ti < 0 {
		target = agentNewDelivery()
		agentSetDeliveryPerson(target, person, newNid)
		target["note"] = ""
		target["items"] = []any{}
		s.state.Deliveries = append(s.state.Deliveries, aiMapToRaw(target))
		_ = json.Unmarshal(s.state.Deliveries[len(s.state.Deliveries)-1], &target)
		ti = len(s.state.Deliveries) - 1
	}
	// Move the کیس item to the new person's delivery.
	items, _ := d["items"].([]any)
	items = append(items[:ii], items[ii+1:]...)
	d["items"] = items
	item["benFirst"] = person.FirstName
	item["benLast"] = person.LastName
	item["benNid"] = newNid
	item["status"] = "delivered"
	item["checked"] = true
	item["agentStatus"] = "linked"
	al["status"] = "transferred"
	al["resolvedAt"] = now
	al["resolvedBy"] = actor
	al["resolveNote"] = reason
	item["transferAlert"] = al
	agentAppendItemHistory(item, "transfer", actor, "دارایی به "+person.fullName()+" منتقل شد"+func() string {
		if reason != "" {
			return ": " + reason
		}
		return ""
	}())
	titems, _ := target["items"].([]any)
	target["items"] = append(titems, item)
	if err := s.agentPersistDelivery(d); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "persist failed"})
		return
	}
	if err := s.agentPersistDelivery(target); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "persist failed"})
		return
	}
	_ = ti
	s.audit(actor, "agents.transfer", fmt.Sprintf("computerName %s -> %s (%s)", aiStr(item, "computerName"), person.fullName(), newNid))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "action": "transfer"})
}
