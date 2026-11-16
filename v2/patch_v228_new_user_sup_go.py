# patch_v228_new_user_sup_go.py — v2.28-NEW-USER-SUP-ONLY (server side)
# Two enforcement points, mirroring the existing patterns:
#  - /api/records path: recordWriteAllowed refuses a NEW user record
#    from a non-supervisor (403 forbidden-record), edits stay allowed.
#  - whole-state POST: mergeStatePostForView drops user rows whose id
#    the server does not know (sanitize + audit, NOT refuse — the
#    first-boot seed echo must not break, v2.24-REFGATE lesson).
# Also updates the stale KEY-LOCK comment that said new users pass through.
P = 'work/roles.go'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:80]}'
    t = t.replace(old, new)
# R1: creation gate in recordWriteAllowed (users case).
rep("""	case "users":
		// SEC-AUDIT-C2: deleting a user record is supervisor-only.
		// Editing user fields stays allowed per the role matrix.
		if rec.Deleted {
			return false
		}
		return true""",
"""	case "users":
		// SEC-AUDIT-C2: deleting a user record is supervisor-only.
		// Editing user fields stays allowed per the role matrix.
		if rec.Deleted {
			return false
		}
		// v2.28-NEW-USER-SUP-ONLY: creating a user record is
		// supervisor-only — a non-supervisor may only edit a record
		// the server already has.
		if srv, _ := s.findRecordInState("users", rec.ID, idx); srv == nil {
			return false
		}
		return true""", 1, 'R1')
# R2: drop unknown-id users from a non-supervisor whole-state POST.
rep("""		req.BookOverrides = s.state.BookOverrides
		req.Users = mergeUsersKeepServer(s.state.Users, req.Users)
	}""",
"""		req.BookOverrides = s.state.BookOverrides
		req.Users = mergeUsersKeepServer(s.state.Users, req.Users)
		// v2.28-NEW-USER-SUP-ONLY: a non-supervisor whole-state POST
		// cannot smuggle a new user in either — rows whose id the
		// server does not know are dropped (edits to existing users
		// still apply). Sanitize, not refuse: the first-boot seed
		// echo must not break (see v2.24-REFGATE).
		knownUsers := map[string]bool{}
		for _, raw := range s.state.Users {
			knownUsers[recordIDOf(raw)] = true
		}
		keptUsers := make([]json.RawMessage, 0, len(req.Users))
		droppedNewUsers := 0
		for _, raw := range req.Users {
			if knownUsers[recordIDOf(raw)] {
				keptUsers = append(keptUsers, raw)
			} else {
				droppedNewUsers++
			}
		}
		req.Users = keptUsers
		if droppedNewUsers > 0 {
			actor := v.operatorName
			if actor == "" {
				actor = "system"
			}
			s.audit(actor, "user-create-blocked", "new user(s) dropped from a non-supervisor whole-state POST")
		}
	}""", 1, 'R2')
# R3: the KEY-LOCK comment said new users pass through — no longer true.
rep("""	// v2.17-KEY-LOCK: without the supervisor-granted key-edit permission,
	// an operator's whole-state POST cannot change key identity/ابلاغ
	// fields on existing users — the server copy wins for those fields
	// (same reinject pattern as national IDs). New users pass through:
	// creating a user is allowed; the lock is about changing existing ones.""",
"""	// v2.17-KEY-LOCK: without the supervisor-granted key-edit permission,
	// an operator's whole-state POST cannot change key identity/ابلاغ
	// fields on existing users — the server copy wins for those fields
	// (same reinject pattern as national IDs). v2.28-NEW-USER-SUP-ONLY:
	// new users no longer pass through — creating a user is
	// supervisor-only (dropped in the !v.full block above); the lock
	// is about changing existing ones.""", 1, 'R3')
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-NEW-USER-SUP-GO OK')
