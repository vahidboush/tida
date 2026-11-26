package main

// Employee login helpers (v2.40-PORTALMERGE).
//
// The separate employee web portal (/portal + /api/portal/*) is gone: there
// is one login for everyone on the main page (port 3000). An AD user who
// is not on the operator roster but has a user record with the same
// national ID logs in as an employee (role-emp) — see the fallback in
// handleAdminVerifyAD (ops.go) and handleAdminVerifyNegotiateInner
// (kerberos.go). What stays here:
//   - portalUserByNationalID / portalDigits: the roster-independent
//     lookup the employee fallback uses (AD username IS the national ID).
// The portal_sessions table is untouched (removal is a later version).

import (
	"encoding/json"
	"fmt"
	"strings"
)

// فقط ارقام رشته را برمی‌گرداند.
// Returns only the digits of a string.
func portalDigits(s string) string {
	var b strings.Builder
	for _, c := range s {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	return b.String()
}

// portalUserByNationalID finds the user record whose nationalId matches the
// AD username (in this organisation the AD username IS the national ID).
// v2.38-PORTALAD: replaces portalUserByCredentials (nationalId+phone is gone).
func (s *server) portalUserByNationalID(nationalID string) (map[string]any, string) {
	nid := portalDigits(nationalID)
	if len(nid) != 10 {
		return nil, ""
	}
	for _, raw := range s.state.Users {
		var u map[string]any
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		if portalDigits(fmt.Sprint(u["nationalId"])) == nid {
			id, _ := u["id"].(string)
			return u, id
		}
	}
	return nil, ""
}
