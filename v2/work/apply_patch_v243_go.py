#!/usr/bin/env python3
"""Patch v2.4.3 (Go) — L1: roster no longer leaks from the public status endpoint.

Scope (only these, per task — no other behavior change):
  1) /api/admin/status returns {hasSup, hasRecovery, rosterVersion} only —
     the roster (operator names) is gone from the unauthenticated response.
  2) New GET /api/admin/roster — session token required (any sup/op token);
     returns {roster:[rosterPublic], rosterVersion}.
  3) /api/admin/salt accepts {username} as well as {adminId} (fresh-machine
     login by username needs the salt without knowing the roster id).
  4) /api/admin/verify-operator accepts {username} as well as {adminId} and
     returns the session identity (roleId, scopes, serverScope, accountId)
     so a fresh client can unlock without a local roster entry.

Usage: python3 apply_patch_v243_go.py
Exits non-zero on any anchor mismatch. Re-running is safe (skips applied).
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

# (path, old, new, expected_count)
REPS = [
    # ---- 0) endpoint list in the header comment ----
    (WORK / 'main.go',
     "//\tGET  /api/admin/status          -> {hasSup, hasRecovery, roster:[{id,name,mustChange}], rosterVersion}",
     "//\tGET  /api/admin/status          -> {hasSup, hasRecovery, rosterVersion} (L1-v2.4.3: no roster — unauthenticated callers must not enumerate operators)", 1),
    (WORK / 'main.go',
     "//\tPOST /api/admin/salt            -> {which:'sup'} or {adminId} -> {salt} (salt is public, no auth)",
     "//\tPOST /api/admin/salt            -> {which:'sup'} or {adminId|username} -> {salt} (salt is public, no auth)", 1),
    (WORK / 'main.go',
     "//\tPOST /api/admin/verify-operator -> {adminId, hash} -> {ok, level:'op', name, mustChange, token}",
     "//\tPOST /api/admin/verify-operator -> {adminId|username, hash} -> {ok, level:'op', name, mustChange, token, roleId, scopes, serverScope, accountId}\n//\tGET  /api/admin/roster           -> {roster:[{id,name,mustChange}], rosterVersion} (L1-v2.4.3: session token required)", 1),
    # ---- 1) handleAdminStatus: drop the roster from the response ----
    (WORK / 'main.go',
     """	s.mu.RLock()
	defer s.mu.RUnlock()
	roster := make([]rosterPublic, 0, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope}) /*UNIFIED-v1*/
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"hasSup":        s.admin.Sup.Hash != "",
		"hasRecovery":   s.admin.Sup.RecoveryHash != "",
		"roster":        roster,
		"rosterVersion": s.admin.RosterVersion,
	})
}""",
     """	// L1-v2.4.3: the roster (operator names) is NOT returned here anymore.
	// Unauthenticated callers only learn whether a supervisor password and a
	// recovery code exist, plus the roster version (a bare number). The
	// roster itself moved to GET /api/admin/roster (session token required).
	s.mu.RLock()
	defer s.mu.RUnlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"hasSup":        s.admin.Sup.Hash != "",
		"hasRecovery":   s.admin.Sup.RecoveryHash != "",
		"rosterVersion": s.admin.RosterVersion,
	})
}

// L1-v2.4.3: authenticated roster read. Any sup/op session token works —
// every operator needs the roster for assignee lists and scope checks.
// Without a token (or with an expired/foreign one) the names stay hidden.
func (s *server) handleAdminRoster(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	tok := tokenFromRequest(r)
	if _, ok := s.adminTokenValid(tok, "session", s.clientIP(r)); !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	roster := make([]rosterPublic, 0, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"roster":        roster,
		"rosterVersion": s.admin.RosterVersion,
	})
}""", 1),
    # ---- 2) route registration ----
    (WORK / 'main.go',
     '\tmux.HandleFunc("/api/admin/status", s.withCORS(s.handleAdminStatus))',
     '\tmux.HandleFunc("/api/admin/status", s.withCORS(s.handleAdminStatus))\n\tmux.HandleFunc("/api/admin/roster", s.withCORS(s.handleAdminRoster)) /*L1-v2.4.3: authenticated roster read*/', 1),
    # ---- 3) handleAdminSalt: username lookup ----
    (WORK / 'main.go',
     """	var req struct {
		Which   string `json:"which"`
		AdminID string `json:"adminId"`
	}""",
     """	var req struct {
		Which    string `json:"which"`
		AdminID  string `json:"adminId"`
		Username string `json:"username"` /*L1-v2.4.3: fresh-machine login by username*/
	}""", 1),
    (WORK / 'main.go',
     """	if req.AdminID != "" {
		for _, e := range s.admin.Roster {
			if e.ID == req.AdminID {
				writeJSON(w, http.StatusOK, map[string]any{"salt": e.Salt})
				return
			}
		}
	}""",
     """	if req.AdminID != "" || req.Username != "" {
		for _, e := range s.admin.Roster {
			// Same match as the client's login dialog: username, or the
			// display name when the entry has no username yet.
			if (req.AdminID != "" && e.ID == req.AdminID) || (req.Username != "" && (e.Username == req.Username || (e.Username == "" && e.Name == req.Username))) {
				writeJSON(w, http.StatusOK, map[string]any{"salt": e.Salt})
				return
			}
		}
	}""", 1),
    # ---- 4) handleAdminVerifyOperator: username + identity in response ----
    (WORK / 'main.go',
     """	var req struct {
		AdminID string `json:"adminId"`
		Hash    string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == req.AdminID {
			entry = &s.admin.Roster[i]
			break
		}
	}""",
     """	var req struct {
		AdminID  string `json:"adminId"`
		Username string `json:"username"` /*L1-v2.4.3: fresh-machine login by username*/
		Hash     string `json:"hash"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	var entry *adminRosterEntry
	for i := range s.admin.Roster {
		// Same match as the client's login dialog: id, else username,
		// else the display name when the entry has no username yet.
		if (req.AdminID != "" && s.admin.Roster[i].ID == req.AdminID) || (req.AdminID == "" && req.Username != "" && (s.admin.Roster[i].Username == req.Username || (s.admin.Roster[i].Username == "" && s.admin.Roster[i].Name == req.Username))) {
			entry = &s.admin.Roster[i]
			break
		}
	}""", 1),
    (WORK / 'main.go',
     """	s.audit("system", "auth.fail", "ip="+ip+" kind=op admin="+req.AdminID)""",
     """	s.audit("system", "auth.fail", "ip="+ip+" kind=op admin="+req.AdminID+req.Username)""", 1),
    (WORK / 'main.go',
     """	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok})
}""",
     """	w.Header().Set("Content-Type", "application/json")
	// L1-v2.4.3: the session identity rides along so a fresh client can
	// unlock (role/scopes/serverScope) without a local roster entry.
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok, "roleId": entry.RoleID, "scopes": entry.Scopes, "serverScope": entry.ServerScope, "accountId": entry.ID})
}""", 1),
]

fails = 0
for path, old, new, expected in REPS:
    text = path.read_text(encoding='utf-8')
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {old[:60]!r}')
        continue
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {old[:70]!r}, found {count}x')
        fails += 1
        continue
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {old[:60]!r} ({count}x)')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v243_go.py: all replacements applied.')
