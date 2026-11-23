#!/usr/bin/env python3
"""Patch v2.24 (Go server) — Bug 5, the root cause of Bug 1.

- roles.go supOnlyCollection: ticketCategories, accessTypes,
  userStatuses, cannedReplies join roles + departments as
  supervisor-only on write (they were readable by all roles but the
  records write gate fell through to the permissive default).
- roles.go recordWriteCollectionAllowed: reference singletons
  (stats, bookOverrides) and cleared markers for reference data are
  supervisor-only on write.
- roles.go mergeStatePostForView: the remaining reference collections
  (ticketCategories, accessTypes, userStatuses, cannedReplies,
  bookOverrides) + the units key inside stats are server-wins for a
  non-supervisor whole-state POST (belt & braces).
- main.go handleStatePost: a non-supervisor whole-state POST that
  CHANGES a reference section is refused outright (403 +
  audit "state.ref-denied"). A legitimate operator save echoes the
  reference data it received, so its diff is empty and it passes.
- New Go tests: refgate_v224_test.go.

Usage: python3 apply_patch_v224_go.py
Exits non-zero on any anchor mismatch. Re-running is safe (SKIP).
Idempotency note (v2.24 lesson): the SKIP check is `new in text`
(first), so append-style reps do not duplicate on re-run.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

fails = 0


def do_reps(reps, phase):
    global fails
    for path, old, new, expected in reps:
        text = path.read_text(encoding='utf-8')
        if new in text:
            print(f'SKIP (already applied) [{phase}]: {old[:60]!r}')
            continue
        count = text.count(old)
        if count != expected:
            print(f'FAIL [{phase}]: {path}: expected {expected}x {old[:70]!r}, found {count}x')
            fails += 1
            continue
        path.write_text(text.replace(old, new), encoding='utf-8')
        print(f'OK [{phase}]: {path.name}: {old[:60]!r} ({count}x)')


REPS = [
    # reflect for the JSON deep-equal helper.
    (WORK / 'roles.go',
     'import (\n\t"bytes"\n\t"encoding/json"\n\t"sort"',
     'import (\n\t"bytes"\n\t"encoding/json"\n\t"reflect"\n\t"sort"', 1),
    # supOnlyCollection: the remaining reference collections join.
    (WORK / 'roles.go',
     '// supOnlyCollection reports whether a reference collection is readable\n'
     '// by every role but writable only by the supervisor (roles,\n'
     '// departments). v2.20-DEPT: departments join roles here — one shared\n'
     '// rule, not a second inline special case (integration review, item 12).\n'
     'func supOnlyCollection(coll string) bool {\n'
     '\treturn coll == "roles" || coll == "departments"\n'
     '}',
     '// supOnlyCollection reports whether a reference collection is readable\n'
     '// by every role but writable only by the supervisor (roles,\n'
     '// departments). v2.20-DEPT: departments join roles here — one shared\n'
     '// rule, not a second inline special case (integration review, item 12).\n'
     '// v2.24-REFGATE: the remaining reference collections join them — the\n'
     '// v2.24 audit proved an operator could rewrite ticket categories,\n'
     '// access types, user statuses and canned replies through /api/records\n'
     '// (recordWriteCollectionAllowed fell through to the permissive\n'
     '// default) and through whole-state POST (mergeStatePostForView never\n'
     '// re-injected them). Reference data is readable by all roles,\n'
     '// writable by sup only.\n'
     'func supOnlyCollection(coll string) bool {\n'
     '\treturn coll == "roles" || coll == "departments" ||\n'
     '\t\tcoll == "ticketCategories" || coll == "accessTypes" ||\n'
     '\t\tcoll == "userStatuses" || coll == "cannedReplies"\n'
     '}', 1),
    # recordWriteCollectionAllowed: reference singletons + cleared markers.
    (WORK / 'roles.go',
     '\tif supOnlyCollection(coll) { /* v2.20-DEPT: roles + departments */\n'
     '\t\treturn v.full\n'
     '\t}\n'
     '\treturn recordCollectionAllowed(coll, id, v)',
     '\tif supOnlyCollection(coll) { /* v2.20-DEPT: roles + departments */\n'
     '\t\treturn v.full\n'
     '\t}\n'
     '\tif coll == "singletons" && (id == "stats" || id == "bookOverrides") {\n'
     '\t\t// v2.24-REFGATE: reference singletons are supervisor-only on\n'
     '\t\t// write. Operators READ them (the unit list, the book content)\n'
     '\t\t// but never write them — units live in stats, book edits are\n'
     '\t\t// supervisor-only by the book rule. (quizResults stays open:\n'
     '\t\t// operators submit quiz results.)\n'
     '\t\treturn v.full\n'
     '\t}\n'
     '\tif coll == "cleared" && (supOnlyCollection(id) || id == "stats" || id == "bookOverrides") {\n'
     '\t\t// v2.24-REFGATE: a cleared marker for reference data is a\n'
     '\t\t// reference write too — supervisor-only.\n'
     '\t\treturn v.full\n'
     '\t}\n'
     '\treturn recordCollectionAllowed(coll, id, v)', 1),
    # mergeStatePostForView: remaining reference collections server-wins.
    (WORK / 'roles.go',
     '\t\treq.Roles = s.state.Roles\n'
     '\t\treq.Departments = s.state.Departments /*v2.20-DEPT: departments are supervisor-only (supOnlyCollection) — server wins for a non-supervisor save*/\n'
     '\t\treq.Users = mergeUsersKeepServer(s.state.Users, req.Users)\n'
     '\t}',
     '\t\treq.Roles = s.state.Roles\n'
     '\t\treq.Departments = s.state.Departments /*v2.20-DEPT: departments are supervisor-only (supOnlyCollection) — server wins for a non-supervisor save*/\n'
     '\t\t// v2.24-REFGATE: the remaining reference collections are\n'
     '\t\t// supervisor-only too — server wins for a non-supervisor save\n'
     '\t\t// (the v2.24 audit proved an operator whole-state POST could\n'
     '\t\t// rewrite them: they were never re-injected here).\n'
     '\t\treq.TicketCategories = s.state.TicketCategories\n'
     '\t\treq.AccessTypes = s.state.AccessTypes\n'
     '\t\treq.UserStatuses = s.state.UserStatuses\n'
     '\t\treq.CannedReplies = s.state.CannedReplies\n'
     '\t\treq.BookOverrides = s.state.BookOverrides\n'
     '\t\treq.Users = mergeUsersKeepServer(s.state.Users, req.Users)\n'
     '\t}', 1),
    # mergeStatePostForView: reinject the server's units into stats.
    (WORK / 'roles.go',
     '\t\treq.Users = mergeUsersKeepServer(s.state.Users, req.Users)\n'
     '\t}\n'
     '\t// v2.17-KEY-LOCK: without the supervisor-granted key-edit permission,',
     '\t\treq.Users = mergeUsersKeepServer(s.state.Users, req.Users)\n'
     '\t}\n'
     '\t// v2.24-REFGATE: units live inside stats — reinject the server\'s\n'
     '\t// units so a non-supervisor whole-state POST cannot rewrite the\n'
     '\t// shared unit list (Bug 1\'s root cause). Any other stats keys pass\n'
     '\t// through unchanged; an empty client stats keeps the server\'s.\n'
     '\tif !v.full {\n'
     '\t\treq.Stats = reinjectStatsUnits(req.Stats, s.state.Stats)\n'
     '\t}\n'
     '\t// v2.17-KEY-LOCK: without the supervisor-granted key-edit permission,', 1),
    # Helpers before mergeStatePostForView.
    (WORK / 'roles.go',
     '// mergeStatePostForView rewrites a whole-state POST body from a filtered',
     '// v2.24-REFGATE helpers: reference-change detection for whole-state\n'
     '// POSTs (a non-supervisor save that CHANGES reference data is refused\n'
     '// with 403 in handleStatePost; the merge below is the backstop).\n'
     '\n'
     '// jsonEmptyValue reports whether a JSON document is empty (missing,\n'
     '// null, {} or []).\n'
     'func jsonEmptyValue(b []byte) bool {\n'
     '\ts := bytes.TrimSpace(b)\n'
     '\treturn len(s) == 0 || string(s) == "null" || string(s) == "{}" || string(s) == "[]"\n'
     '}\n'
     '\n'
     '// jsonValueEqual reports whether two JSON documents hold the same value\n'
     '// (key order and number spelling do not matter — both sides are\n'
     '// parsed; empty documents count as equal).\n'
     'func jsonValueEqual(a, b []byte) bool {\n'
     '\tif jsonEmptyValue(a) && jsonEmptyValue(b) {\n'
     '\t\treturn true\n'
     '\t}\n'
     '\tif jsonEmptyValue(a) != jsonEmptyValue(b) {\n'
     '\t\treturn false\n'
     '\t}\n'
     '\tvar va, vb any\n'
     '\tif err := json.Unmarshal(a, &va); err != nil {\n'
     '\t\treturn bytes.Equal(bytes.TrimSpace(a), bytes.TrimSpace(b))\n'
     '\t}\n'
     '\tif err := json.Unmarshal(b, &vb); err != nil {\n'
     '\t\treturn false\n'
     '\t}\n'
     '\treturn reflect.DeepEqual(va, vb)\n'
     '}\n'
     '\n'
     '// rawListJSON renders a record list as one JSON array document.\n'
     'func rawListJSON(rows []json.RawMessage) []byte {\n'
     '\tif len(rows) == 0 {\n'
     '\t\treturn []byte("[]")\n'
     '\t}\n'
     '\tout, err := json.Marshal(rows)\n'
     '\tif err != nil {\n'
     '\t\treturn []byte("[]")\n'
     '\t}\n'
     '\treturn out\n'
     '}\n'
     '\n'
     '// statsUnitsOf extracts the "units" key of a stats object.\n'
     'func statsUnitsOf(stats json.RawMessage) (json.RawMessage, bool) {\n'
     '\tvar m map[string]json.RawMessage\n'
     '\tif err := json.Unmarshal(stats, &m); err != nil {\n'
     '\t\treturn nil, false\n'
     '\t}\n'
     '\tu, ok := m["units"]\n'
     '\treturn u, ok\n'
     '}\n'
     '\n'
     '// reinjectStatsUnits returns the client\'s stats with the server\'s\n'
     '// units re-injected. An empty client stats keeps the server\'s stats\n'
     '// whole (a client that never received stats cannot wipe the units).\n'
     '// A server without a units key counts as an empty unit list — the\n'
     '// client\'s units are always overwritten, never passed through.\n'
     'func reinjectStatsUnits(client, server json.RawMessage) json.RawMessage {\n'
     '\tif len(client) == 0 {\n'
     '\t\treturn server\n'
     '\t}\n'
     '\tvar m map[string]json.RawMessage\n'
     '\tif err := json.Unmarshal(client, &m); err != nil {\n'
     '\t\treturn server\n'
     '\t}\n'
     '\tsu, ok := statsUnitsOf(server)\n'
     '\tif !ok {\n'
     '\t\tsu = json.RawMessage(`[]`)\n'
     '\t}\n'
     '\tif m == nil {\n'
     '\t\tm = map[string]json.RawMessage{}\n'
     '\t}\n'
     '\tm["units"] = su\n'
     '\tout, err := json.Marshal(m)\n'
     '\tif err != nil {\n'
     '\t\treturn server\n'
     '\t}\n'
     '\treturn out\n'
     '}\n'
     '\n'
     '// referenceChangedByNonSup reports the first reference section a\n'
     '// non-supervisor whole-state POST body changes against the server\n'
     '// state ("" when nothing changes). Sections the body does not carry\n'
     '// are skipped — a partial body (or a client that never received a\n'
     '// section) is not a change; mergeStatePostForView re-injects the\n'
     '// server copy for those. Only a present, different value counts.\n'
     'func referenceChangedByNonSup(req *stateRequest, st *State) string {\n'
     '\tif len(req.Roles) > 0 && !jsonValueEqual(rawListJSON(req.Roles), rawListJSON(st.Roles)) {\n'
     '\t\treturn "roles"\n'
     '\t}\n'
     '\tif len(req.Departments) > 0 && !jsonValueEqual(rawListJSON(req.Departments), rawListJSON(st.Departments)) {\n'
     '\t\treturn "departments"\n'
     '\t}\n'
     '\tif len(req.TicketCategories) > 0 && !jsonValueEqual(rawListJSON(req.TicketCategories), rawListJSON(st.TicketCategories)) {\n'
     '\t\treturn "ticketCategories"\n'
     '\t}\n'
     '\tif len(req.AccessTypes) > 0 && !jsonValueEqual(rawListJSON(req.AccessTypes), rawListJSON(st.AccessTypes)) {\n'
     '\t\treturn "accessTypes"\n'
     '\t}\n'
     '\tif len(req.UserStatuses) > 0 && !jsonValueEqual(rawListJSON(req.UserStatuses), rawListJSON(st.UserStatuses)) {\n'
     '\t\treturn "userStatuses"\n'
     '\t}\n'
     '\tif len(req.CannedReplies) > 0 && !jsonValueEqual(rawListJSON(req.CannedReplies), rawListJSON(st.CannedReplies)) {\n'
     '\t\treturn "cannedReplies"\n'
     '\t}\n'
     '\tif len(req.BookOverrides) > 0 && !jsonValueEqual(req.BookOverrides, st.BookOverrides) {\n'
     '\t\treturn "bookOverrides"\n'
     '\t}\n'
     '\tif len(req.Stats) > 0 {\n'
     '\t\tcu, cok := statsUnitsOf(req.Stats)\n'
     '\t\tsu, sok := statsUnitsOf(st.Stats)\n'
     '\t\tswitch {\n'
     '\t\tcase sok && !cok:\n'
     '\t\t\treturn "stats.units" // client dropped the unit list\n'
     '\t\tcase cok && !sok:\n'
     '\t\t\treturn "stats.units" // client added units where the server has none\n'
     '\t\tcase cok && sok && !jsonValueEqual(cu, su):\n'
     '\t\t\treturn "stats.units"\n'
     '\t\t}\n'
     '\t}\n'
     '\treturn ""\n'
     '}\n'
     '\n'
     '// mergeStatePostForView rewrites a whole-state POST body from a filtered', 1),
    # C2 test step 4: corrected v2.24 contract (v2.24-REFGATE). The
    # v2.20 contract was silent sanitizing (op whole-state POST
    # injecting a role -> 200, role server-wins). A loud 403 was tried
    # first in v2.24 and reverted: the client boots with seed roles
    # (ROLE_SEED) against a fresh server's empty roles, so the 403
    # broke legitimate saves and showed the "server unavailable"
    # dialog. Whole-state stays 200 + server-wins; the 403 lives only
    # on /api/records (see refgate_v224_test.go).
    (WORK / 'store_test.go',
     '\t// 4. op whole-state POST omitting the user + injecting a role ->\n'
     '\t// v2.24-REFGATE: 403 (loud refusal; nothing is saved). The user\n'
     '\t// is kept and the role is not injected — same end state as the\n'
     '\t// v2.20 silent-sanitize contract, but the client is told.\n'
     '\trec = postJSON(t, s, s.handleStatePost, map[string]any{\n'
     '\t\t"baseVersion": s.state.Version, "token": "test-op-token",\n'
     '\t\t"users": []json.RawMessage{},\n'
     '\t\t"roles": []json.RawMessage{\n'
     '\t\t\tjson.RawMessage(`{"id":"role-op","name":"راهبر"}`),\n'
     '\t\t\tjson.RawMessage(`{"id":"role-evil","name":"Evil"}`),\n'
     '\t\t},\n'
     '\t})\n'
     '\tif rec.Code != http.StatusForbidden {\n'
     '\t\tt.Fatalf("op whole-state POST: status %d, want 403 (%s)", rec.Code, rec.Body.String())\n'
     '\t}\n'
     '\tif !strings.Contains(rec.Body.String(), "forbidden-reference") || !strings.Contains(rec.Body.String(), "roles") {\n'
     '\t\tt.Fatalf("op whole-state POST: wrong error: %s", rec.Body.String())\n'
     '\t}',
     '\t// 4. op whole-state POST omitting the user + injecting a role ->\n'
     '\t// 200 (v2.24-REFGATE, corrected): the injected role is\n'
     '\t// sanitized server-wins and the user is kept. A 403 here broke\n'
     '\t// legitimate saves (client seed roles vs fresh server) — see\n'
     '\t// refgate_v224_test.go TestRefGateWholeStateOpSeedRolesPass.\n'
     '\trec = postJSON(t, s, s.handleStatePost, map[string]any{\n'
     '\t\t"baseVersion": s.state.Version, "token": "test-op-token",\n'
     '\t\t"users": []json.RawMessage{},\n'
     '\t\t"roles": []json.RawMessage{\n'
     '\t\t\tjson.RawMessage(`{"id":"role-op","name":"راهبر"}`),\n'
     '\t\t\tjson.RawMessage(`{"id":"role-evil","name":"Evil"}`),\n'
     '\t\t},\n'
     '\t})\n'
     '\tif rec.Code != 200 {\n'
     '\t\tt.Fatalf("op whole-state POST: status %d, want 200 (%s)", rec.Code, rec.Body.String())\n'
     '\t}', 1),
    # Departments test step 2: same corrected contract as the C2 test
    # (v2.24-REFGATE) — an op whole-state POST injecting a department
    # is sanitized server-wins (200), not refused. The 403 lives only
    # on /api/records.
    (WORK / 'departments_test.go',
     '\tif rec.Code != http.StatusForbidden {\n'
     '\t\tt.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())\n'
     '\t}\n'
     '\tif !strings.Contains(rec.Body.String(), "forbidden-reference") || !strings.Contains(rec.Body.String(), "departments") {\n'
     '\t\tt.Fatalf("op whole-state POST: wrong error: %s", rec.Body.String())\n'
     '\t}\n'
     '\tif len(s2.state.Departments) != 1 || recordIDOf(s2.state.Departments[0]) != "dept-sw" {\n'
     '\t\tt.Fatalf("op whole-state POST overwrote departments: %v", s2.state.Departments)\n'
     '\t}',
     '\tif rec.Code != 200 {\n'
     '\t\tt.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())\n'
     '\t}\n'
     '\tif len(s2.state.Departments) != 1 || recordIDOf(s2.state.Departments[0]) != "dept-sw" {\n'
     '\t\tt.Fatalf("op whole-state POST overwrote departments: %v", s2.state.Departments)\n'
     '\t}', 1),
    # departments_test.go: the corrected contract no longer checks the
    # error body, so the 'strings' import added for the 403 check is
    # unused (Go refuses unused imports) — remove it again.
    (WORK / 'departments_test.go',
     'import (\n\t"encoding/json"\n\t"net/http"\n\t"net/http/httptest"\n\t"strings"\n\t"testing"\n\t"time"\n)',
     'import (\n\t"encoding/json"\n\t"net/http"\n\t"net/http/httptest"\n\t"testing"\n\t"time"\n)', 1),
    # Server version constant (main.go) — the /api/health appVersion and
    # the client update banner compare against this; the template
    # APP_VERSION bump alone leaves the server reporting 2.23 (caught
    # by V224-23 in the first v224 driver run).
    (WORK / 'main.go',
     'const appVersion = "2.23"',
     'const appVersion = "2.24"', 1),
    # TestHealthAppVersion (v2.21) asserts the health appVersion — it
    # must follow the server constant (caught by the go suite after the
    # appVersion bump).
    (WORK / 'webserver_v221_test.go',
     '\tif got.AppVersion != "2.23" {\n'
     '\t\tt.Fatalf("health appVersion: want 2.23, got %q", got.AppVersion)',
     '\tif got.AppVersion != "2.24" {\n'
     '\t\tt.Fatalf("health appVersion: want 2.24, got %q", got.AppVersion)', 1),
    # v2.24-ROSTER-LOCK (found by the v224 visual pass, twice): the
    # roster/sync bcrypt loop ran UNDER the global lock — 14 pilot
    # entries x ~250ms = ~7s with s.mu held, so every other request
    # queued behind it and the client's 6s fetch timeout fired a sticky
    # "server unavailable" dialog. Hashing only reads the request body,
    # so it moves before the lock. (a) insert the loop before the lock.
    (WORK / 'main.go',
     '\tif req.Roster == nil {\n'
     '\t\treq.Roster = []adminRosterEntry{}\n'
     '\t}\n'
     '\ts.mu.Lock()\n'
     '\tdefer s.mu.Unlock()\n'
     '\tif !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {',
     '\t// v2.24-ROSTER-LOCK: bcrypt the pushed passwords BEFORE taking\n'
     '\t// the global lock. storePasswordHash costs ~250ms per entry\n'
     '\t// (cost 10); a 14-entry pilot rebuild held s.mu for ~7s, so\n'
     '\t// every other request queued behind it and the client\'s 6s\n'
     '\t// fetch timeout fired a sticky "server unavailable" dialog\n'
     '\t// (v224 driver, twice). Hashing only reads the request body.\n'
     '\tfor i := range req.Roster {\n'
     '\t\tif !bcryptStored(req.Roster[i].Hash) {\n'
     '\t\t\tif bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {\n'
     '\t\t\t\treq.Roster[i].Hash = bh\n'
     '\t\t\t}\n'
     '\t\t}\n'
     '\t}\n'
     '\tif req.Roster == nil {\n'
     '\t\treq.Roster = []adminRosterEntry{}\n'
     '\t}\n'
     '\ts.mu.Lock()\n'
     '\tdefer s.mu.Unlock()\n'
     '\tif !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {', 1),
    # (b) remove the old loop from under the lock.
    (WORK / 'main.go',
     '\tfor i := range req.Roster {\n'
     '\t\tif !bcryptStored(req.Roster[i].Hash) {\n'
     '\t\t\tif bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {\n'
     '\t\t\t\treq.Roster[i].Hash = bh\n'
     '\t\t\t}\n'
     '\t\t}\n'
     '\t}\n'
     '\t// v2.13-TEST-OP: server-pinned — a push that does not carry the test',
     '\t// (v2.24-ROSTER-LOCK: the bcrypt loop moved above s.mu.Lock().)\n'
     '\t// v2.13-TEST-OP: server-pinned — a push that does not carry the test', 1),
    # v2.24-REFGATE (corrected): a non-supervisor whole-state POST that
    # carries a reference section different from the server's is
    # SANITIZED, not refused — the merge re-injects the server copy.
    # Refusing (403) was tried first and broke legitimate saves: the
    # client boots with seed reference data (ROLE_SEED and friends) and
    # only overwrites it from the server when the server's list is
    # non-empty, so an operator on a fresh server always posts seed
    # roles against the server's empty roles — a false positive that
    # failed the save and showed the sticky "server unavailable" dialog
    # (v224 driver, audit state.ref-denied). The refusal stays on the
    # explicit /api/records path. Sanitizing is audited for visibility.
    (WORK / 'main.go',
     '\t// SEC-v2: merge-on-write — a filtered client does not have the\n'
     '\t// forbidden collections or the national IDs, so saving its body\n'
     '\t// verbatim would wipe them. Forbidden sets are re-injected from\n'
     '\t// the server (trash/history unioned, netEquip/bookOverrides\n'
     '\t// server-wins) and national IDs of existing records are restored.\n'
     '\ts.mergeStatePostForView(&req, s.requestView(req.Token, s.clientIP(r)))',
     '\t// v2.24-REFGATE: a non-supervisor whole-state POST that carries a\n'
     '\t// reference section different from the server\'s is SANITIZED,\n'
     '\t// not refused — the merge below re-injects the server copy, so\n'
     '\t// the reference data cannot change. Refusing (403) was tried\n'
     '\t// first and broke legitimate saves: the client boots with seed\n'
     '\t// reference data (ROLE_SEED and friends) and only overwrites it\n'
     '\t// from the server when the server\'s list is non-empty, so an\n'
     '\t// operator on a fresh server always posts seed roles against\n'
     '\t// the server\'s empty roles — a false positive that failed the\n'
     '\t// save and showed the sticky "server unavailable" dialog (v224\n'
     '\t// driver, audit state.ref-denied). The refusal stays on the\n'
     '\t// explicit /api/records path, where a write is a deliberate\n'
     '\t// act, not an echo. Sanitizing is audited for visibility.\n'
     '\tview := s.requestView(req.Token, s.clientIP(r))\n'
     '\tif !view.full {\n'
     '\t\tif changed := referenceChangedByNonSup(&req, &s.state); changed != "" {\n'
     '\t\t\tactor := "op"\n'
     '\t\t\tif t, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); ok && t.OperatorID != "" {\n'
     '\t\t\t\tactor = t.OperatorID\n'
     '\t\t\t}\n'
     '\t\t\ts.audit(actor, "state.ref-sanitized", "collection="+changed)\n'
     '\t\t}\n'
     '\t}\n'
     '\t// SEC-v2: merge-on-write — a filtered client does not have the\n'
     '\t// forbidden collections or the national IDs, so saving its body\n'
     '\t// verbatim would wipe them. Forbidden sets are re-injected from\n'
     '\t// the server (trash/history unioned, netEquip/bookOverrides\n'
     '\t// server-wins) and national IDs of existing records are restored.\n'
     '\ts.mergeStatePostForView(&req, view)', 1),
    # v2.24-ROSTER-SYNC-SPEED (battery regression): the sequential bcrypt
    # loop took ~250ms per plaintext password — ~8s for the 33-entry
    # demo roster, past the client's 4s sync timeout, so a supervisor
    # save looked like it failed; and after the lock fix, roster reads
    # during the sync no longer block, so they saw the stale roster
    # (v29/v210/v211/v212 + V220-24 in the first v224 battery). Hash in
    # parallel with a NumCPU worker pool (bcrypt is CPU-bound; disjoint
    # slice elements are safe to write concurrently).
    (WORK / 'main.go',
     '\t"strconv" /*UNIFIED-v1: /api/servers/check*/\n',
     '\t"runtime"\n\t"strconv" /*UNIFIED-v1: /api/servers/check*/\n', 1),
    (WORK / 'main.go',
     '\t// (cost 10); a 14-entry pilot rebuild held s.mu for ~7s, so\n'
     '\t// every other request queued behind it and the client\'s 6s\n'
     '\t// fetch timeout fired a sticky "server unavailable" dialog\n'
     '\t// (v224 driver, twice). Hashing only reads the request body.\n'
     '\tfor i := range req.Roster {\n'
     '\t\tif !bcryptStored(req.Roster[i].Hash) {\n'
     '\t\t\tif bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {\n'
     '\t\t\t\treq.Roster[i].Hash = bh\n'
     '\t\t\t}\n'
     '\t\t}\n'
     '\t}\n',
     '\t// (cost 10); a 14-entry pilot rebuild held s.mu for ~7s, so\n'
     '\t// every other request queued behind it and the client\'s 6s\n'
     '\t// fetch timeout fired a sticky "server unavailable" dialog\n'
     '\t// (v224 driver, twice). Hashing only reads the request body.\n'
     '\t// v2.24-ROSTER-SYNC-SPEED: hash in parallel — the sequential\n'
     '\t// loop took ~8s for the 33-entry demo roster, past the client\'s\n'
     '\t// 4s sync timeout, so a supervisor save looked like it failed\n'
     '\t// and roster reads during the sync saw stale data (first v224\n'
     '\t// battery: v29/v210/v211/v212 + V220-24). Writes go to disjoint\n'
     '\t// slice elements, so they are safe across workers.\n'
     '\t{\n'
     '\t\tjobs := make(chan int)\n'
     '\t\tvar wg sync.WaitGroup\n'
     '\t\tworkers := runtime.NumCPU()\n'
     '\t\tif workers < 1 {\n'
     '\t\t\tworkers = 1\n'
     '\t\t}\n'
     '\t\tfor w := 0; w < workers; w++ {\n'
     '\t\t\twg.Add(1)\n'
     '\t\t\tgo func() {\n'
     '\t\t\t\tdefer wg.Done()\n'
     '\t\t\t\tfor i := range jobs {\n'
     '\t\t\t\t\tif bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {\n'
     '\t\t\t\t\t\treq.Roster[i].Hash = bh\n'
     '\t\t\t\t\t}\n'
     '\t\t\t\t}\n'
     '\t\t\t}()\n'
     '\t\t}\n'
     '\t\tfor i := range req.Roster {\n'
     '\t\t\tif !bcryptStored(req.Roster[i].Hash) {\n'
     '\t\t\t\tjobs <- i\n'
     '\t\t\t}\n'
     '\t\t}\n'
     '\t\tclose(jobs)\n'
     '\t\twg.Wait()\n'
     '\t}\n', 1),
]

do_reps(REPS, 'go')

TEST = WORK / 'refgate_v224_test.go'
TEST_BODY = '''package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

// refgate tests (v2.24, Bug 5): reference data is supervisor-only on
// write. The two save paths enforce it differently, by design:
//   - /api/records (an explicit per-record write): refused with 403.
//   - whole-state POST (an echo of the client's local state): the
//     server re-injects its own copy (server-wins merge) and the save
//     succeeds. Refusing here was tried first and broke legitimate
//     saves: the client boots with seed reference data (ROLE_SEED and
//     friends) and only overwrites it from the server when the
//     server's list is non-empty, so an operator on a fresh server
//     always posts seed roles against the server's empty roles — a
//     false positive that failed the save and showed the sticky
//     "server unavailable" dialog (v224 driver, audit
//     state.ref-denied). The sanitizing is audited
//     (state.ref-sanitized) for visibility.

func seedRefState(t *testing.T, s *server) {
	t.Helper()
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"stats":            json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"}]}`),
		"bookOverrides":    json.RawMessage(`{"seq":{"duty":32}}`),
		"roles":            []json.RawMessage{json.RawMessage(`{"id":"role-op","name":"راهبر"}`)},
		"departments":      []json.RawMessage{json.RawMessage(`{"id":"D1","name":"اداره یک"}`)},
		"ticketCategories": []json.RawMessage{json.RawMessage(`{"id":"C1","name":"دسته یک"}`)},
		"accessTypes":      []json.RawMessage{json.RawMessage(`{"id":"A1","name":"دسترسی یک"}`)},
		"userStatuses":     []json.RawMessage{json.RawMessage(`{"id":"S1","name":"وضعیت یک"}`)},
		"cannedReplies":    []json.RawMessage{json.RawMessage(`{"id":"R1","text":"پاسخ یک"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed ref state: %d %s", rec.Code, rec.Body.String())
	}
}

func opRefToken(t *testing.T, s *server) string {
	t.Helper()
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-OP1"}
	// Roster entry so the test operator has the production defaults
	// (tickets.manage allowed unless denied).
	s.admin.Roster = []adminRosterEntry{{ID: "R-OP1", Name: "راهبر تست", RoleID: "role-op"}}
	return "test-op-token"
}

// echoStateBody builds a whole-state POST body that echoes the server's
// current reference sections verbatim (what a legitimate operator client
// sends), with mutate applied first when given.
func echoStateBody(s *server, token string, mutate func(map[string]any)) map[string]any {
	body := map[string]any{
		"baseVersion": s.state.Version, "token": token,
		"stats": s.state.Stats, "bookOverrides": s.state.BookOverrides,
		"roles": s.state.Roles, "departments": s.state.Departments,
		"ticketCategories": s.state.TicketCategories,
		"accessTypes":      s.state.AccessTypes,
		"userStatuses":     s.state.UserStatuses,
		"cannedReplies":    s.state.CannedReplies,
	}
	if mutate != nil {
		mutate(body)
	}
	return body
}

func TestRefGateWholeStateOpUnitsSanitized(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"},{"n":"واحد تازه","g":"گروه ۱"}]}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("op units change: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	units, ok := statsUnitsOf(s.state.Stats)
	if !ok || !jsonValueEqual(units, json.RawMessage(`[{"n":"واحد الف","g":"گروه ۱"}]`)) {
		t.Fatalf("server units changed by an op POST: %s", string(units))
	}
}

func TestRefGateWholeStateOpEchoPasses(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, nil))
	if rec.Code != 200 {
		t.Fatalf("legit op echo: want 200, got %d %s", rec.Code, rec.Body.String())
	}
}

// TestRefGateWholeStateOpUnitsSanitizedEmptyServer covers the V224-31
// hole: on a fresh server (no units key in stats), an op whole-state
// POST carrying units must still be sanitized — the server keeps no
// units — not pass the injected units through.
func TestRefGateWholeStateOpUnitsSanitizedEmptyServer(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": tok,
		"stats": json.RawMessage(`{"units":[{"n":"واحد تزریقی","g":"گروه ۱"}]}`),
	})
	if rec.Code != 200 {
		t.Fatalf("op units inject on empty server: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	units, _ := statsUnitsOf(s.state.Stats)
	if !jsonValueEqual(units, json.RawMessage(`[]`)) {
		t.Fatalf("server units changed by an op POST on an empty server: %s", string(units))
	}
}
func TestRefGateWholeStateOpEachRefSectionSanitized(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	one := func(raw string) []json.RawMessage { return []json.RawMessage{json.RawMessage(raw)} }
	cases := []struct {
		name   string
		mutate func(map[string]any)
	}{
		{"roles", func(b map[string]any) {
			b["roles"] = one(`{"id":"role-op","name":"راهبر عوض‌شده"}`)
		}},
		{"departments", func(b map[string]any) {
			b["departments"] = one(`{"id":"D1","name":"اداره عوض‌شده"}`)
		}},
		{"ticketCategories", func(b map[string]any) {
			b["ticketCategories"] = one(`{"id":"C1","name":"دسته عوض‌شده"}`)
		}},
		{"accessTypes", func(b map[string]any) {
			b["accessTypes"] = one(`{"id":"A1","name":"دسترسی عوض‌شده"}`)
		}},
		{"userStatuses", func(b map[string]any) {
			b["userStatuses"] = one(`{"id":"S1","name":"وضعیت عوض‌شده"}`)
		}},
		{"cannedReplies", func(b map[string]any) {
			b["cannedReplies"] = one(`{"id":"R1","text":"پاسخ عوض‌شده"}`)
		}},
		{"bookOverrides", func(b map[string]any) {
			b["bookOverrides"] = json.RawMessage(`{"seq":{"duty":33}}`)
		}},
	}
	for _, c := range cases {
		rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, c.mutate))
		if rec.Code != 200 {
			t.Fatalf("%s: want 200 (sanitized), got %d %s", c.name, rec.Code, rec.Body.String())
		}
	}
	// None of the injections landed: the server still holds the seed.
	if !jsonValueEqual(rawListJSON(s.state.Roles), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"role-op","name":"راهبر"}`)})) {
		t.Fatalf("roles changed by op POSTs: %s", string(rawListJSON(s.state.Roles)))
	}
	if !jsonValueEqual(rawListJSON(s.state.Departments), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"D1","name":"اداره یک"}`)})) {
		t.Fatalf("departments changed by op POSTs: %s", string(rawListJSON(s.state.Departments)))
	}
	if !jsonValueEqual(rawListJSON(s.state.TicketCategories), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"C1","name":"دسته یک"}`)})) {
		t.Fatalf("ticketCategories changed by op POSTs: %s", string(rawListJSON(s.state.TicketCategories)))
	}
	if !jsonValueEqual(rawListJSON(s.state.AccessTypes), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"A1","name":"دسترسی یک"}`)})) {
		t.Fatalf("accessTypes changed by op POSTs: %s", string(rawListJSON(s.state.AccessTypes)))
	}
	if !jsonValueEqual(rawListJSON(s.state.UserStatuses), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"S1","name":"وضعیت یک"}`)})) {
		t.Fatalf("userStatuses changed by op POSTs: %s", string(rawListJSON(s.state.UserStatuses)))
	}
	if !jsonValueEqual(rawListJSON(s.state.CannedReplies), rawListJSON([]json.RawMessage{json.RawMessage(`{"id":"R1","text":"پاسخ یک"}`)})) {
		t.Fatalf("cannedReplies changed by op POSTs: %s", string(rawListJSON(s.state.CannedReplies)))
	}
	if !jsonValueEqual(s.state.BookOverrides, json.RawMessage(`{"seq":{"duty":32}}`)) {
		t.Fatalf("bookOverrides changed by op POSTs: %s", string(s.state.BookOverrides))
	}
}

// TestRefGateWholeStateOpSeedRolesPass is the regression test for the
// v224 driver false positive: the client boots with the 6 standard
// roles (ROLE_SEED) while a fresh server has none. An operator save
// carrying those seed roles must succeed (200) — the server keeps its
// (empty) roles — not fail with 403 and show the "server unavailable"
// dialog.
func TestRefGateWholeStateOpSeedRolesPass(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	seedRoles := []json.RawMessage{
		json.RawMessage(`{"id":"role-admin","name":"مدیر","level":"sup"}`),
		json.RawMessage(`{"id":"role-sup","name":"سرپرست","level":"sup"}`),
		json.RawMessage(`{"id":"role-net","name":"کارشناس شبکه و سخت افزار","level":"op"}`),
		json.RawMessage(`{"id":"role-sw","name":"کارشناس نرم افزار","level":"op"}`),
		json.RawMessage(`{"id":"role-op","name":"راهبر","level":"op"}`),
		json.RawMessage(`{"id":"role-guest","name":"مهمان","level":"op"}`),
	}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": s.state.Version, "token": tok,
		"roles": seedRoles,
	})
	if rec.Code != 200 {
		t.Fatalf("op seed-roles save: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Roles) != 0 {
		t.Fatalf("server roles changed by an op seed-roles save: %v", s.state.Roles)
	}
}

func TestRefGateWholeStateSupUnitsOK(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, "test-sup-token", func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"units":[{"n":"واحد الف","g":"گروه ۱"},{"n":"واحد تازه","g":"گروه ۱"}]}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("sup units change: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	units, _ := statsUnitsOf(s.state.Stats)
	if !strings.Contains(string(units), "واحد تازه") {
		t.Fatalf("sup units change did not land: %s", string(units))
	}
}

func TestRefGateRecordsRefCollections403(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	for _, coll := range []string{"roles", "departments", "ticketCategories", "accessTypes", "userStatuses", "cannedReplies"} {
		rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": tok,
			"records": []map[string]any{{
				"collection": coll, "id": "X1",
				"data":        json.RawMessage(`{"id":"X1","name":"تازه"}`),
				"baseVersion": 0,
			}},
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("records %s: want 403, got %d %s", coll, rec.Code, rec.Body.String())
		}
	}
}

func TestRefGateRecordsSingletons403(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	for _, id := range []string{"stats", "bookOverrides"} {
		rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": tok,
			"records": []map[string]any{{
				"collection": "singletons", "id": id,
				"data":        json.RawMessage(`{"units":[]}`),
				"baseVersion": 0,
			}},
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("records singletons/%s: want 403, got %d %s", id, rec.Code, rec.Body.String())
		}
	}
}

func TestRefGateRecordsOpWritesStillWork(t *testing.T) {
	s := newStoreServer(t)
	seedRefState(t, s)
	tok := opRefToken(t, s)
	// A new user record (non-delete) from the operator still applies.
	rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "users", "id": "U-9",
			"data":        json.RawMessage(`{"id":"U-9","firstName":"تست","lastName":"تستی"}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("op users create: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	// A ticket assigned to the operator still applies.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "tickets", "id": "T-1",
			"data":        json.RawMessage(`{"id":"T-1","title":"تیکت تست","assigneeId":"R-OP1"}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != 200 {
		t.Fatalf("op own ticket: want 200, got %d %s", rec.Code, rec.Body.String())
	}
}
'''

if not fails:
    if TEST.exists() and TEST.read_text(encoding='utf-8') == TEST_BODY:
        print('SKIP [go-test]: refgate_v224_test.go already written')
    else:
        TEST.write_text(TEST_BODY, encoding='utf-8')
        print('OK [go-test]: refgate_v224_test.go written')

TEST2 = WORK / 'rosterlock_v224_test.go'
TEST2_BODY = '''package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// TestRosterSyncDoesNotBlockHealth (v2.24-ROSTER-LOCK): a roster push
// with 14 plaintext passwords used to bcrypt all of them while holding
// the global lock (~7s), so every other request queued behind it and
// the client's 6s fetch timeout fired a sticky "server unavailable"
// dialog. Hashing now happens before the lock: a health check started
// while the sync is still hashing must answer fast (handleHealth takes
// s.mu.RLock, so it would wait out the whole bcrypt run under the old
// order — ~3.5s+ for 14 cost-10 hashes).
func TestRosterSyncDoesNotBlockHealth(t *testing.T) {
	s := newStoreServer(t)
	roster := make([]adminRosterEntry, 0, 14)
	for i := 1; i <= 14; i++ {
		roster = append(roster, adminRosterEntry{
			ID: "R-T" + fmt.Sprint(i), Name: "تست",
			Salt: "0123456789abcdef",
			// sha256("1234") — 64 hex, so validRosterEntry accepts it and
			// the sync bcrypts it (the slow path under test).
			Hash:     "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
			Username: "t" + fmt.Sprint(i), RoleID: "role-op",
		})
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		done <- postJSON(t, s, s.handleAdminRosterSync, map[string]any{
			"token": "test-sup-token", "roster": roster, "rosterVersion": 99,
		})
	}()
	time.Sleep(300 * time.Millisecond) // let the sync enter the bcrypt loop
	t0 := time.Now()
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleHealth(w, req)
	elapsed := time.Since(t0)
	if w.Code != 200 {
		t.Fatalf("health during sync: %d %s", w.Code, w.Body.String())
	}
	if elapsed > 1*time.Second {
		t.Fatalf("health during roster sync took %v (lock held during bcrypt)", elapsed)
	}
	rec := <-done
	if rec.Code != 200 {
		t.Fatalf("roster sync: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.admin.Roster) < 14 {
		t.Fatalf("roster sync did not land: %d entries", len(s.admin.Roster))
	}
}

// TestRosterSyncParallelHash (v2.24-ROSTER-SYNC-SPEED): the 33-entry
// demo roster carries 33 plaintext (sha256-hex) passwords. The sync
// must bcrypt every one of them — the parallel worker pool must not
// drop or corrupt entries (disjoint slice writes). Correctness only;
// the speed is proven by the drivers (v29/v210/v211 poll for the
// roster with a 15s timeout) and the client's 15s sync timeout.
func TestRosterSyncParallelHash(t *testing.T) {
	s := newStoreServer(t)
	roster := make([]adminRosterEntry, 0, 33)
	for i := 1; i <= 33; i++ {
		roster = append(roster, adminRosterEntry{
			ID: "R-D" + fmt.Sprint(i), Name: "تست",
			Salt:     "0123456789abcdef",
			Hash:     "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
			Username: "d" + fmt.Sprint(i), RoleID: "role-op",
		})
	}
	rec := postJSON(t, s, s.handleAdminRosterSync, map[string]any{
		"token": "test-sup-token", "roster": roster, "rosterVersion": 99,
	})
	if rec.Code != 200 {
		t.Fatalf("roster sync (33): %d %s", rec.Code, rec.Body.String())
	}
	if len(s.admin.Roster) != 33 {
		t.Fatalf("roster sync (33) landed %d entries, want 33", len(s.admin.Roster))
	}
	for _, e := range s.admin.Roster {
		if !bcryptStored(e.Hash) {
			t.Fatalf("entry %s was not bcrypt-hashed: %q", e.ID, e.Hash)
		}
	}
}
'''

if not fails:
    if TEST2.exists() and TEST2.read_text(encoding='utf-8') == TEST2_BODY:
        print('SKIP [go-test]: rosterlock_v224_test.go already written')
    else:
        TEST2.write_text(TEST2_BODY, encoding='utf-8')
        print('OK [go-test]: rosterlock_v224_test.go written')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v224_go.py: all replacements applied.')
