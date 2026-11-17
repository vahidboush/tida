#!/usr/bin/env python3
# patch_v230_go.py — v2.30 server (Go) changes: employment-type reference
# collection + role/book seeds (items 10/11), delivery custodian gate,
# ablagh employment type, removal of the v2.28 corp-ablagh warning and
# the corp-custodian allow switch.
# Anchor-based, idempotent, fail-loud. Run twice; the second run must
# print SKIP for every rep. Writes only at the end (after all reps pass).
import sys

MARK = 'v2.30-GO'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def rep_force(s, old, new, what):
    # Like rep(), but for replacements whose `new` text is also a
    # substring of the OLD block (so the "new in s" shortcut would
    # wrongly SKIP before the old block is gone). Done = old absent.
    if old not in s:
        print(f'SKIP {what} (already applied)')
        return s
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def rep_in(s, old, new, what, before=None, after=None):
    """Replace `old` exactly once inside the slice of s delimited by
    `before` (a marker that must precede the slice) / `after`."""
    lo, hi = 0, len(s)
    if before is not None:
        i = s.find(before)
        if i < 0:
            print(f'FAIL {what}: before-marker not found')
            sys.exit(1)
        lo = i
    if after is not None:
        j = s.find(after, lo)
        if j < 0:
            print(f'FAIL {what}: after-marker not found')
            sys.exit(1)
        hi = j
    seg = s[lo:hi]
    seg2 = rep(seg, old, new, what)
    return s[:lo] + seg2 + s[hi:]


def patch_main(path):
    s = open(path, encoding='utf-8').read()
    dept_line = '\tDepartments      []json.RawMessage `json:"departments"` /*v2.20-DEPT: اداره‌های زیرمجموعه سازمان فناوری اطلاعات (reference data, sup-only write)*/'
    # -- State struct (before 'type stateRequest struct') --
    s = rep_in(s, dept_line,
               dept_line + '\n\tEmploymentTypes  []json.RawMessage `json:"employmentTypes"` /*v2.30-EMPTYPE: انواع استخدام (مرجع، فقط-سرپرست) — هر نوع دو تیک دارد: دریافت ابلاغ + تحویل دارایی */',
               'go-state-field', after='type stateRequest struct')
    # -- stateRequest (after 'type stateRequest struct') --
    s = rep_in(s, dept_line,
               dept_line + '\n\tEmploymentTypes  []json.RawMessage `json:"employmentTypes"`',
               'go-req-field', before='type stateRequest struct')
    # -- seed helpers + emptyState roles/types --
    s = rep(s,
            '// وضعیت خالی تازه (همه کالکشن‌ها خالی، نسخه ۰).\n// A fresh empty state (all collections empty, version 0).\nfunc emptyState() State {',
            '''// seedRoles returns the six standard login roles — the same list the
// client boots with (ROLE_SEED) — so a fresh server and a fresh client
// agree and an operator whole-state POST no longer echoes seed roles
// against the server's empty list (the v2.24 sanitize false positive).
// v2.30-ROLESEED (item 11).
func seedRoles() []json.RawMessage {
	capsAll := []string{"addEdit", "delete", "manageRoster", "manageSettings", "manageServer", "export", "tickets", "servers", "reports"}
	capsOp := []string{"addEdit", "tickets", "servers"}
	mk := func(id, name, level string, caps []string) json.RawMessage {
		raw, _ := json.Marshal(map[string]any{"id": id, "name": name, "level": level, "caps": caps})
		return raw
	}
	return []json.RawMessage{
		mk("role-admin", "مدیر", "sup", capsAll),
		mk("role-sup", "سرپرست", "sup", capsAll),
		mk("role-net", "کارشناس شبکه و سخت افزار", "op", capsOp),
		mk("role-sw", "کارشناس نرم افزار", "op", capsOp),
		mk("role-op", "راهبر", "op", capsOp),
		mk("role-guest", "مهمان", "op", []string{}),
	}
}

// seedEmploymentTypes returns the eleven employment types — the same
// list the client boots with (EMPLOYMENT_TYPES_SEED). Each type carries
// two ticks: canAblagh (receives ابلاغ) and canDeliver (may receive
// assets). v2.30-EMPTYPE.
func seedEmploymentTypes() []json.RawMessage {
	mk := func(id, name string, canAblagh, canDeliver bool) json.RawMessage {
		raw, _ := json.Marshal(map[string]any{"id": id, "name": name, "canAblagh": canAblagh, "canDeliver": canDeliver})
		return raw
	}
	return []json.RawMessage{
		mk("et-rasmi", "رسمی (آزمایشی/قطعی)", true, true),
		mk("et-peymani", "پیمانی", true, true),
		mk("et-moayyan", "قرارداد کار معین", true, true),
		mk("et-mostaghim", "قرارداد مستقیم", true, true),
		mk("et-movaqqat", "قرارداد موقت", true, false),
		mk("et-sherkati", "شرکتی", false, false),
		mk("et-roozmozd", "روزمزد/ساعتی", true, false),
		mk("et-kharid", "خرید خدمت", true, false),
		mk("et-projehei", "پروژه‌ای", true, false),
		mk("et-mamoor", "مأمور", true, false),
		mk("et-karvarz", "کارورز/کارآموز", true, false),
	}
}

// وضعیت خالی تازه (همه کالکشن‌ها خالی، نسخه ۰).
// A fresh empty state (all collections empty, version 0).
func emptyState() State {''',
            'go-seed-helpers')
    s = rep(s, '\t\tRoles:            []json.RawMessage{},',
            '\t\tRoles:            seedRoles(), /* v2.30-ROLESEED (item 11) */\n\t\tEmploymentTypes:  seedEmploymentTypes(), /* v2.30-EMPTYPE */',
            'go-empty-roles')
    # -- normalize nil-guard --
    s = rep(s, '\tif st.Roles == nil {\n\t\tst.Roles = []json.RawMessage{}\n\t}',
            '\tif st.Roles == nil {\n\t\tst.Roles = []json.RawMessage{}\n\t}\n\tif st.EmploymentTypes == nil { /* v2.30-EMPTYPE */\n\t\tst.EmploymentTypes = []json.RawMessage{}\n\t}',
            'go-normalize-emptype')
    # -- handleStatePost: orEmpty + assign --
    s = rep(s, '\treq.Roles = orEmpty(req.Roles)',
            '\treq.Roles = orEmpty(req.Roles)\n\treq.EmploymentTypes = orEmpty(req.EmploymentTypes) /* v2.30-EMPTYPE */',
            'go-post-orempty')
    s = rep(s, '\ts.state.Roles = req.Roles',
            '\ts.state.Roles = req.Roles\n\ts.state.EmploymentTypes = req.EmploymentTypes /* v2.30-EMPTYPE */',
            'go-post-assign')
    open(path, 'w', encoding='utf-8').write(s)


def patch_roles(path):
    s = open(path, encoding='utf-8').read()
    # -- roleView.book field (item 10) --
    s = rep(s, '\tbookOverrides bool',
            '\tbookOverrides bool\n\tbook          bool // v2.30-BOOK (item 10): may read the book (lessons) — technical roles + sup/admin only',
            'go-view-book-field')
    s = rep(s, 'return roleView{full: true, trash: true, history: true, netEquip: true, bookOverrides: true, nationalID: true, permServersManage: true, permTicketsManage: true, permProjectsCreate: true} /* v2.20-DEPT-PERMS */',
            'return roleView{full: true, book: true, trash: true, history: true, netEquip: true, bookOverrides: true, nationalID: true, permServersManage: true, permTicketsManage: true, permProjectsCreate: true} /* v2.20-DEPT-PERMS */',
            'go-view-full-book')
    s = rep(s, 'return roleView{trash: false, history: false, netEquip: true, bookOverrides: true, nationalID: false, projectsScoped: true, projectsByUnits: true}',
            'return roleView{trash: false, history: false, netEquip: true, bookOverrides: true, book: true, nationalID: false, projectsScoped: true, projectsByUnits: true} /* v2.30-BOOK (item 10) */',
            'go-view-op-book')
    # -- recordCollectionAllowed: lessons gated on v.book --
    s = rep(s, '\tcase "netEquip":\n\t\treturn v.netEquip',
            '\tcase "netEquip":\n\t\treturn v.netEquip\n\tcase "lessons": /* v2.30-BOOK (item 10): the book is visible only to technical roles (op/net) and sup/admin */\n\t\treturn v.book',
            'go-coll-lessons')
    # -- filterStateForView: strip lessons for !book --
    s = rep(s, '\tif !v.bookOverrides {\n\t\tout.BookOverrides = json.RawMessage("{}")\n\t}',
            '\tif !v.bookOverrides {\n\t\tout.BookOverrides = json.RawMessage("{}")\n\t}\n\tif !v.book { /* v2.30-BOOK (item 10) */\n\t\tout.Lessons = []json.RawMessage{}\n\t}',
            'go-filter-lessons')
    # -- supOnlyCollection += employmentTypes --
    s = rep(s, '\treturn coll == "roles" || coll == "departments" ||\n\t\tcoll == "ticketCategories" || coll == "accessTypes" ||\n\t\tcoll == "userStatuses" || coll == "cannedReplies"',
            '\treturn coll == "roles" || coll == "departments" ||\n\t\tcoll == "ticketCategories" || coll == "accessTypes" ||\n\t\tcoll == "userStatuses" || coll == "cannedReplies" ||\n\t\tcoll == "employmentTypes" /* v2.30-EMPTYPE */',
            'go-suponly-emptype')
    # -- referenceChangedByNonSup += employmentTypes --
    s = rep(s, '\tif len(req.Roles) > 0 && !jsonValueEqual(rawListJSON(req.Roles), rawListJSON(st.Roles)) {\n\t\treturn "roles"\n\t}',
            '\tif len(req.Roles) > 0 && !jsonValueEqual(rawListJSON(req.Roles), rawListJSON(st.Roles)) {\n\t\treturn "roles"\n\t}\n\tif len(req.EmploymentTypes) > 0 && !jsonValueEqual(rawListJSON(req.EmploymentTypes), rawListJSON(st.EmploymentTypes)) { /* v2.30-EMPTYPE */\n\t\treturn "employmentTypes"\n\t}',
            'go-refchanged-emptype')
    # -- mergeStatePostForView: server-wins for employmentTypes --
    s = rep(s, '\t\treq.CannedReplies = s.state.CannedReplies\n\t\treq.BookOverrides = s.state.BookOverrides',
            '\t\treq.CannedReplies = s.state.CannedReplies\n\t\treq.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */\n\t\treq.BookOverrides = s.state.BookOverrides',
            'go-merge-emptype')
    open(path, 'w', encoding='utf-8').write(s)


def patch_records(path):
    s = open(path, encoding='utf-8').read()
    helpers = '''// employmentTypeCanDeliver reports whether the user with this id may
// receive assets, from the server's Users + EmploymentTypes. A missing
// user, a missing/empty type, an empty reference list, or an unknown
// type id fails OPEN (legacy records predate the tick; the client-side
// picker + hard gate are the primary enforcement for new saves).
// v2.30-EMPTYPE.
func (s *server) employmentTypeCanDeliver(userID string) bool {
	var userEmp string
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		if aiStr(m, "id") == userID {
			userEmp = aiStr(m, "employmentType")
			break
		}
	}
	if userEmp == "" {
		return true
	}
	// Legacy names predate the id model.
	if userEmp == "رسمی" {
		userEmp = "et-rasmi"
	} else if userEmp == "شرکتی" {
		userEmp = "et-sherkati"
	}
	if len(s.state.EmploymentTypes) == 0 {
		return true
	}
	for _, raw := range s.state.EmploymentTypes {
		var t struct {
			ID         string `json:"id"`
			CanDeliver bool   `json:"canDeliver"`
		}
		if json.Unmarshal(raw, &t) != nil {
			continue
		}
		if t.ID == userEmp {
			return t.CanDeliver
		}
	}
	return true
}

// employmentTypeName resolves an employment-type id to its display name
// (falls back to the id itself for legacy/unknown values). v2.30-EMPTYPE.
func (s *server) employmentTypeName(id string) string {
	for _, raw := range s.state.EmploymentTypes {
		var t struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if json.Unmarshal(raw, &t) == nil && t.ID == id {
			return t.Name
		}
	}
	if id == "رسمی" || id == "et-rasmi" {
		return "رسمی"
	}
	if id == "شرکتی" || id == "et-sherkati" {
		return "شرکتی"
	}
	return id
}

func (s *server) handleRecordsPost(w http.ResponseWriter, r *http.Request) {'''
    s = rep(s, 'func (s *server) handleRecordsPost(w http.ResponseWriter, r *http.Request) {',
            helpers, 'go-emptype-helpers')
    gate = '''	// v2.30-EMPTYPE: delivery custodian gate — the custodian's
	// employment type must carry the delivery tick. Only a new delivery
	// or a changed custodian is judged (existing deliveries are
	// grandfathered); an unknown/empty type fails OPEN (see
	// employmentTypeCanDeliver). The client picker + hard gate are the
	// primary enforcement; this is the server-side backstop.
	for _, rec := range req.Records {
		if strings.TrimSpace(rec.Collection) != "deliveries" || rec.Deleted {
			continue
		}
		var d struct {
			CustodianID string `json:"custodianId"`
		}
		if json.Unmarshal(rec.Data, &d) != nil || d.CustodianID == "" {
			continue
		}
		if srv, _ := s.findRecordInState(rec.Collection, rec.ID, idx); len(srv) > 0 {
			var old struct {
				CustodianID string `json:"custodianId"`
			}
			if json.Unmarshal(srv, &old) == nil && old.CustodianID == d.CustodianID {
				continue // unchanged custodian — grandfathered
			}
		}
		if !s.employmentTypeCanDeliver(d.CustodianID) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "delivery-custodian-ineligible", "collection": "deliveries", "id": rec.ID})
			return
		}
	}
	applied := []string{}'''
    s = rep(s, '\tapplied := []string{}', gate, 'go-deliv-gate')
    open(path, 'w', encoding='utf-8').write(s)


def patch_ablagh(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s, '\tNewPostName string   `json:"newPostName"` // display name of the new post (for ticket text); the record stores the post id',
            '\tNewPostName string   `json:"newPostName"` // display name of the new post (for ticket text); the record stores the post id\n\tEmploymentType string `json:"employmentType"` /* v2.30-EMPTYPE: the type this ابلاغ sets on the person record */',
            'go-ablagh-req-field')
    # Created user: default type et-rasmi (unset) when the caller sends none.
    s = rep(s, '\t\tuserID = agentNewID("U")',
            '\t\tuserID = agentNewID("U")\n\t\t// v2.30-EMPTYPE: the ابلاغ carries the person\'s type; an old\n\t\t// caller sends none — default to et-rasmi, explicitly unset.\n\t\tempType := req.EmploymentType\n\t\tempSet := true\n\t\tif empType == "" {\n\t\t\tempType = "et-rasmi"\n\t\t\tempSet = false\n\t\t}',
            'go-ablagh-create-default')
    s = rep(s, '\t\t\t"note": "از ابلاغ " + req.Number + " ساخته شد",',
            '\t\t\t"note": "از ابلاغ " + req.Number + " ساخته شد",\n\t\t\t"employmentType": empType, "employmentTypeSet": empSet, /* v2.30-EMPTYPE */',
            'go-ablagh-create-map')
    # Auto-update: track the previous type + change flag.
    s = rep(s, '\t// --- auto-update OU/Office/unit/post on the person record. ---\n\touChanged := false\n\tif !createdUser {',
            '\t// --- auto-update OU/Office/unit/post on the person record. ---\n\touChanged := false\n\tprevEmp := ""\n\tempChanged := false\n\tif !createdUser {',
            'go-ablagh-auto-vars')
    s = rep(s, '\t\tif req.NewPost != "" {\n\t\t\tuser["post"] = req.NewPost\n\t\t}',
            '\t\tif req.NewPost != "" {\n\t\t\tuser["post"] = req.NewPost\n\t\t}\n\t\t// v2.30-EMPTYPE: the ابلاغ may also change the employment\n\t\t// type — the client warns the supervisor with the previous type.\n\t\tif req.EmploymentType != "" && aiStr(user, "employmentType") != req.EmploymentType {\n\t\t\tprevEmp = aiStr(user, "employmentType")\n\t\t\tuser["employmentType"] = req.EmploymentType\n\t\t\tuser["employmentTypeSet"] = true\n\t\t\tempChanged = true\n\t\t}',
            'go-ablagh-auto-type')
    # Ablagh record: keep the type change.
    s = rep(s, '\t\t"prevPost": prevPost, "newPost": req.NewPost, "newPostName": req.NewPostName,',
            '\t\t"prevPost": prevPost, "newPost": req.NewPost, "newPostName": req.NewPostName,\n\t\t"prevEmploymentType": prevEmp, "employmentType": req.EmploymentType, /* v2.30-EMPTYPE */',
            'go-ablagh-record-type')
    # History row for the type change.
    s = rep(s, '\tif ouChanged {\n\t\ts.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,\n\t\t\t"واحد/محل با ابلاغ "+req.Number+" عوض شد: "+req.Unit+" / "+req.Office, userID)\n\t}',
            '\tif ouChanged {\n\t\ts.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,\n\t\t\t"واحد/محل با ابلاغ "+req.Number+" عوض شد: "+req.Unit+" / "+req.Office, userID)\n\t}\n\tif empChanged { /* v2.30-EMPTYPE */\n\t\ts.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,\n\t\t\t"نوع استخدام با ابلاغ "+req.Number+" عوض شد: "+s.employmentTypeName(prevEmp)+" ← "+s.employmentTypeName(req.EmploymentType), userID)\n\t}',
            'go-ablagh-history-type')
    open(path, 'w', encoding='utf-8').write(s)


def patch_delivery_settings(path):
    s = open(path, encoding='utf-8').read()
    s = rep(s, '''type deliverySettings struct {
	AllowCorpCustodian          bool   `json:"allowCorpCustodian"`
	WarnOfficialBeneficiary     bool   `json:"warnOfficialBeneficiary"`
	BeneficiaryRequired         bool   `json:"beneficiaryRequired"`
	WarnRetiredCustodian        bool   `json:"warnRetiredCustodian"`
	WarnCorpCustodianText       string `json:"warnCorpCustodianText"`
	WarnOfficialBeneficiaryText string `json:"warnOfficialBeneficiaryText"`
	WarnRetiredCustodianText    string `json:"warnRetiredCustodianText"`
	WarnCorpAblagh              bool   `json:"warnCorpAblagh"`
	WarnCorpAblaghText          string `json:"warnCorpAblaghText"`
} /* v2.28-ABLGH-CORP-WARN: server side of the corporate-ابلاغ warning (was client-only: POST dropped the toggle, so OFF never stuck) */''',
            '''type deliverySettings struct {
	WarnOfficialBeneficiary     bool   `json:"warnOfficialBeneficiary"`
	BeneficiaryRequired         bool   `json:"beneficiaryRequired"`
	WarnRetiredCustodian        bool   `json:"warnRetiredCustodian"`
	WarnOfficialBeneficiaryText string `json:"warnOfficialBeneficiaryText"`
	WarnRetiredCustodianText    string `json:"warnRetiredCustodianText"`
} /* v2.30-EMPTYPE: allowCorpCustodian/warnCorpCustodianText +
   warnCorpAblagh/warnCorpAblaghText removed — the per-type ticks
   (employmentTypes.canAblagh/canDeliver) are the policy now; the
   v2.28 corporate-ابلاغ warning is deleted with its setting. */''',
            'go-ds-struct')
    s = rep(s, '''	return deliverySettings{
		AllowCorpCustodian:          false,
		WarnOfficialBeneficiary:     true,
		BeneficiaryRequired:         false,
		WarnRetiredCustodian:        true,
		WarnCorpCustodianText:       "تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟",
		WarnOfficialBeneficiaryText: "این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟",
		WarnRetiredCustodianText:    "تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟",
		WarnCorpAblagh:              true,
		WarnCorpAblaghText:          "این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟",
	}''',
            '''	return deliverySettings{
		WarnOfficialBeneficiary:     true,
		BeneficiaryRequired:         false,
		WarnRetiredCustodian:        true,
		WarnOfficialBeneficiaryText: "این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟",
		WarnRetiredCustodianText:    "تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟",
	}''',
            'go-ds-defaults')
    s = rep(s, '''	/* v2.28-ABLGH-CORP-WARN: the new bool defaults true, but a pre-v2.28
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
	return cfg''',
            '''	cfg.WarnOfficialBeneficiary = saved.WarnOfficialBeneficiary
	cfg.BeneficiaryRequired = saved.BeneficiaryRequired
	cfg.WarnRetiredCustodian = saved.WarnRetiredCustodian
	if strings.TrimSpace(saved.WarnOfficialBeneficiaryText) != "" {
		cfg.WarnOfficialBeneficiaryText = strings.TrimSpace(saved.WarnOfficialBeneficiaryText)
	}
	if strings.TrimSpace(saved.WarnRetiredCustodianText) != "" {
		cfg.WarnRetiredCustodianText = strings.TrimSpace(saved.WarnRetiredCustodianText)
	}
	return cfg''',
            'go-ds-load')
    s = rep(s, '''		writeJSON(w, http.StatusOK, map[string]any{
			"allowCorpCustodian":          cfg.AllowCorpCustodian,
			"warnOfficialBeneficiary":     cfg.WarnOfficialBeneficiary,
			"beneficiaryRequired":         cfg.BeneficiaryRequired,
			"warnRetiredCustodian":        cfg.WarnRetiredCustodian,
			"warnCorpCustodianText":       cfg.WarnCorpCustodianText,
			"warnOfficialBeneficiaryText": cfg.WarnOfficialBeneficiaryText,
			"warnRetiredCustodianText":    cfg.WarnRetiredCustodianText,
			"warnCorpAblagh":              cfg.WarnCorpAblagh,
			"warnCorpAblaghText":          cfg.WarnCorpAblaghText,
		})''',
            '''		writeJSON(w, http.StatusOK, map[string]any{
			"warnOfficialBeneficiary":     cfg.WarnOfficialBeneficiary,
			"beneficiaryRequired":         cfg.BeneficiaryRequired,
			"warnRetiredCustodian":        cfg.WarnRetiredCustodian,
			"warnOfficialBeneficiaryText": cfg.WarnOfficialBeneficiaryText,
			"warnRetiredCustodianText":    cfg.WarnRetiredCustodianText,
		})''',
            'go-ds-get')
    s = rep(s, '''	var req struct {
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
	}''',
            '''	var req struct {
		Token                       string `json:"token"`
		WarnOfficialBeneficiary     bool   `json:"warnOfficialBeneficiary"`
		BeneficiaryRequired         bool   `json:"beneficiaryRequired"`
		WarnRetiredCustodian        bool   `json:"warnRetiredCustodian"`
		WarnOfficialBeneficiaryText string `json:"warnOfficialBeneficiaryText"`
		WarnRetiredCustodianText    string `json:"warnRetiredCustodianText"`
	}''',
            'go-ds-post-req')
    s = rep(s, '\tfor _, txt := range []string{req.WarnCorpCustodianText, req.WarnOfficialBeneficiaryText, req.WarnRetiredCustodianText, req.WarnCorpAblaghText} {',
            '\tfor _, txt := range []string{req.WarnOfficialBeneficiaryText, req.WarnRetiredCustodianText} {',
            'go-ds-validate')
    s = rep(s, '''	cfg := deliverySettings{
		AllowCorpCustodian:          req.AllowCorpCustodian,
		WarnOfficialBeneficiary:     req.WarnOfficialBeneficiary,
		BeneficiaryRequired:         req.BeneficiaryRequired,
		WarnRetiredCustodian:        req.WarnRetiredCustodian,
		WarnCorpCustodianText:       strings.TrimSpace(req.WarnCorpCustodianText),
		WarnOfficialBeneficiaryText: strings.TrimSpace(req.WarnOfficialBeneficiaryText),
		WarnRetiredCustodianText:    strings.TrimSpace(req.WarnRetiredCustodianText),
		WarnCorpAblagh:              req.WarnCorpAblagh,
		WarnCorpAblaghText:          strings.TrimSpace(req.WarnCorpAblaghText),
	}''',
            '''	cfg := deliverySettings{
		WarnOfficialBeneficiary:     req.WarnOfficialBeneficiary,
		BeneficiaryRequired:         req.BeneficiaryRequired,
		WarnRetiredCustodian:        req.WarnRetiredCustodian,
		WarnOfficialBeneficiaryText: strings.TrimSpace(req.WarnOfficialBeneficiaryText),
		WarnRetiredCustodianText:    strings.TrimSpace(req.WarnRetiredCustodianText),
	}''',
            'go-ds-cfg')
    s = rep_force(s, '''	if cfg.WarnCorpCustodianText == "" {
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
	}''',
            '''	if cfg.WarnOfficialBeneficiaryText == "" {
		cfg.WarnOfficialBeneficiaryText = def.WarnOfficialBeneficiaryText
	}
	if cfg.WarnRetiredCustodianText == "" {
		cfg.WarnRetiredCustodianText = def.WarnRetiredCustodianText
	}''',
            'go-ds-fallback')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch_main('main.go')
    patch_roles('roles.go')
    patch_records('records.go')
    patch_ablagh('ablagh.go')
    patch_delivery_settings('delivery_settings.go')
    print(f'patch_v230_go ({MARK}) DONE')
