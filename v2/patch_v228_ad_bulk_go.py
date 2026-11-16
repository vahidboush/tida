# patch_v228_ad_bulk_go.py — v2.28-AD-BULK-IMPORT (server side)
# New sup-only endpoint POST /api/ad/users/import-list: enumerates EVERY
# person object under BaseDN with LDAP paging (page size 500, no cap —
# verified at 5000, unbounded by design). Read-only from AD, so the
# safety lock does NOT gate it (AD -> app direction stays open).
P = 'work/ad_mgmt.go'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:80]}'
    t = t.replace(old, new)
rep("""// --- create user ---""",
"""// --- bulk import list (v2.28-AD-BULK-IMPORT) ---

// adBulkPerson is one row of the bulk-import list.
type adBulkPerson struct {
	SAM         string `json:"sam"`
	DisplayName string `json:"displayName"`
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	Department  string `json:"department"`
	Office      string `json:"office"`
	Phone       string `json:"phone"`
	Title       string `json:"title"`
	DN          string `json:"dn"`
	OU          string `json:"ou"`
	Disabled    bool   `json:"disabled"`
	Locked      bool   `json:"locked"`
}

// adListAllPersons enumerates every person object under baseDN with LDAP
// paging (page size 500) — no fixed cap, so it keeps working past 5000
// (AD MaxPageSize is 1000 per page; the paging control walks all pages).
// ou is the OU *name* from the DN (firstOUOfDN), matching the lookup
// endpoint — the full DN is in the dn field.
func adListAllPersons(conn *ldap.Conn, baseDN string) ([]adBulkPerson, error) {
	attrs := []string{"cn", "displayName", "givenName", "sn", "sAMAccountName", "uid", "department", "physicalDeliveryOfficeName", "telephoneNumber", "title", "mail", "distinguishedName", "userAccountControl", "lockoutTime"}
	req := ldap.NewSearchRequest(baseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 0, 0, false, "(objectClass=person)", attrs, nil)
	res, err := conn.SearchWithPaging(req, 500)
	if err != nil {
		return nil, err
	}
	out := []adBulkPerson{}
	for _, e := range res.Entries {
		sam := e.GetAttributeValue("sAMAccountName")
		if sam == "" {
			sam = e.GetAttributeValue("uid")
		}
		first := e.GetAttributeValue("givenName")
		last := e.GetAttributeValue("sn")
		if first == "" || last == "" {
			disp := e.GetAttributeValue("displayName")
			if disp == "" {
				disp = e.GetAttributeValue("cn")
			}
			parts := strings.Fields(disp)
			if first == "" && len(parts) > 0 {
				first = parts[0]
			}
			if last == "" && len(parts) > 1 {
				last = strings.Join(parts[1:], " ")
			}
		}
		dn := e.GetAttributeValue("distinguishedName")
		if dn == "" {
			dn = e.DN
		}
		disabled := false
		if uac := e.GetAttributeValue("userAccountControl"); uac != "" {
			var v int
			if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
				disabled = true
			}
		}
		locked := false
		if lt := e.GetAttributeValue("lockoutTime"); lt != "" && lt != "0" {
			locked = true
		}
		out = append(out, adBulkPerson{
			SAM: sam, DisplayName: e.GetAttributeValue("displayName"),
			FirstName: first, LastName: last,
			Department: e.GetAttributeValue("department"),
			Office:     e.GetAttributeValue("physicalDeliveryOfficeName"),
			Phone:      e.GetAttributeValue("telephoneNumber"),
			Title:      e.GetAttributeValue("title"),
			DN: dn, OU: firstOUOfDN(dn),
			Disabled: disabled, Locked: locked,
		})
	}
	return out, nil
}

// handleADUsersImportList — POST /api/ad/users/import-list (sup-only).
// Returns every person under BaseDN for the bulk-import dialog.
// Read-only from AD: the safety lock does NOT gate it.
func (s *server) handleADUsersImportList(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true) // sup-only
	if !ok {
		s.mu.RUnlock()
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	persons, err := adListAllPersons(conn, st.BaseDN)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "messageFa": msg, "hintFa": hint})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "total": len(persons), "users": persons})
}

// --- create user ---""", 1, 'R1')
open(P, 'w', encoding='utf-8').write(t)
# Route in main.go, right after the lookup route.
P2 = 'work/main.go'
t2 = open(P2, encoding='utf-8').read()
old = '\tmux.HandleFunc("/api/ad/user/lookup", s.withCORS(s.handleADUserLookup))'
assert t2.count(old) == 1, f'route anchor count {t2.count(old)}'
t2 = t2.replace(old, old + '\n\tmux.HandleFunc("/api/ad/users/import-list", s.withCORS(s.handleADUsersImportList)) /*v2.28-AD-BULK-IMPORT*/')
open(P2, 'w', encoding='utf-8').write(t2)
print('PATCH-V228-AD-BULK-GO OK')
