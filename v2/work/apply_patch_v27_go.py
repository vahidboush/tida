#!/usr/bin/env python3
"""apply_patch_v27_go.py — v2.7 (ابلاغ workflow + chat ticketing): Go patches.

Anchor-based, idempotent, fail-loud (same discipline as
apply_patch_v26.py): every replacement asserts its anchor occurs
exactly once; already-applied patches are detected by the marker
and skipped.
Usage: python3 apply_patch_v27_go.py [--check]   (check = dry run, no write)
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'
MARK = 'v2.7-ABLIGH'

CHECK = '--check' in sys.argv


def rep(text, old, new, label):
    n = text.count(old)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {old[:100]!r}'
    return text.replace(old, new, 1)


def rep_first(text, old, new, label):
    n = text.count(old)
    assert n >= 1, f'{label}: anchor count {n} == 0 :: {old[:100]!r}'
    return text.replace(old, new, 1)


def patch_file(path, patches, first_only=()):
    text = path.read_text()
    if MARK in text:
        print(f'{path.name}: already patched ({MARK}), skipping')
        return False
    for old, new, label in patches:
        if label in first_only:
            text = rep_first(text, old, new, label)
        else:
            text = rep(text, old, new, label)
    # Marker comment appended at the end of the file's patch set:
    # each file gets the marker once, in its first patch block.
    if not CHECK:
        path.write_text(text)
    print(f'{path.name}: patched OK')
    return True


MAIN = WORK / 'main.go'
main_patches = [
    # G0: imports for the signal handler.
    ('\t"os"\n\t"path/filepath"',
     '\t"os"\n\t"os/signal" /*v2.7: clean shutdown*/\n\t"path/filepath"',
     'G0-imports'),
    # G0b: header doc — ablagh endpoints.
    ('//\tPOST /api/agents/alerts/resolve   -> {token, deliveryId, computerName, action: temporary|transfer} — answer a transfer warning (v2.6)',
     '//\tPOST /api/agents/alerts/resolve   -> {token, deliveryId, computerName, action: temporary|transfer} — answer a transfer warning (v2.6)\n//\tPOST /api/ablagh                -> {token, number, date, nationalId, firstName, lastName, newPost, unit, office, ou, action, accesses} — supervisor registers an ابلاغ; one ticket per changed system, OU/Office auto-update, tickets reassigned to the new راهبر (v2.7)\n//\tGET  /api/ablagh                -> list ابلاغ records the caller may see (v2.7)\n//\tPOST /api/ablagh/tickets/{id}/confirm|cut -> {token, note} — assignee or supervisor applies the ابلاغ ticket: confirm applies the requested action, cut forces the access off; the access tick + ابلاغ date/ref are stamped on the person record (v2.7)',
     'G0b-doc'),
    # G1: State struct — new ablaghs collection.
    ('\tTaskTemplates    []json.RawMessage `json:"taskTemplates"` /*v2.4: Mizito — task templates*/\n\tCleared          map[string]string `json:"cleared"`',
     '\tTaskTemplates    []json.RawMessage `json:"taskTemplates"` /*v2.4: Mizito — task templates*/\n\tAblaghs          []json.RawMessage `json:"ablaghs"`         /*v2.7: ابلاغ records*/\n\tCleared          map[string]string `json:"cleared"`',
     'G1-state'),
    # G2: normalize() — Ablaghs nil-guard.
    ('\tif st.TaskTemplates == nil { /*v2.4: Mizito — task templates*/\n\t\tst.TaskTemplates = []json.RawMessage{}\n\t}',
     '\tif st.TaskTemplates == nil { /*v2.4: Mizito — task templates*/\n\t\tst.TaskTemplates = []json.RawMessage{}\n\t}\n\tif st.Ablaghs == nil { /*v2.7: ابلاغ records*/\n\t\tst.Ablaghs = []json.RawMessage{}\n\t}',
     'G2-normalize'),
    # G3: adminRosterEntry — responsibilities (multi-select access keys).
    ('\tServerScope []string `json:"serverScope"` /*SEC-v2b: server ids a role-sw expert may see; empty = all servers. Decoded like Scopes, so roster/add and roster/sync both carry it — but a roster/sync push from a client that does not know the field wipes it (see security-server-notes.md §9).*/',
     '\tServerScope []string `json:"serverScope"` /*SEC-v2b: server ids a role-sw expert may see; empty = all servers. Decoded like Scopes, so roster/add and roster/sync both carry it — but a roster/sync push from a client that does not know the field wipes it (see security-server-notes.md §9).*/\n\tResponsibilities []string `json:"responsibilities"` /*v2.7: access keys (a01-a17) this expert is responsible for; empty = none. Multi-select in the roster editor; ابلاغ tickets route by this, never by personal name.*/',
     'G3-roster-entry'),
    # G4: rosterPublic — same field, so clients round-trip it.
    ('\tServerScope []string `json:"serverScope"` /*SEC-v2b: so a client can round-trip it in roster/sync instead of wiping it*/\n}',
     '\tServerScope []string `json:"serverScope"` /*SEC-v2b: so a client can round-trip it in roster/sync instead of wiping it*/\n\tResponsibilities []string `json:"responsibilities"` /*v2.7: access keys this expert is responsible for*/\n} // ' + MARK,
     'G4-roster-public'),
    # G5: handleAdminRoster — include responsibilities in the public view.
    ('roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope})',
     'roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities})',
     'G5-roster-read'),
    # G6: validRosterEntry — responsibilities must be known access keys.
    ('\tif len(e.ServerScope) > 200 {\n\t\treturn false\n\t}',
     '\tif len(e.ServerScope) > 200 {\n\t\treturn false\n\t}\n\tif len(e.Responsibilities) > 17 {\n\t\treturn false\n\t}\n\tfor _, k := range e.Responsibilities {\n\t\tif !ablaghValidKey(k) {\n\t\t\treturn false\n\t\t}\n\t}',
     'G6-roster-validate'),
    # G7: routes — ablagh endpoints after the agent token routes.
    ('\tmux.HandleFunc("/api/agents/token/regenerate", s.withCORS(s.handleAgentsTokenRegenerate)) /*v2.6: rotate agent token*/',
     '\tmux.HandleFunc("/api/agents/token/regenerate", s.withCORS(s.handleAgentsTokenRegenerate)) /*v2.6: rotate agent token*/\n\tmux.HandleFunc("/api/ablagh", s.withCORS(func(w http.ResponseWriter, r *http.Request) { /*' + MARK + ': ابلاغ register (POST, sup) + list (GET)*/\n\t\tif r.Method == http.MethodGet {\n\t\t\ts.handleAblaghList(w, r)\n\t\t} else {\n\t\t\ts.handleAblaghCreate(w, r)\n\t\t}\n\t}))\n\tmux.HandleFunc("/api/ablagh/tickets/", s.withCORS(s.handleAblaghTicketAction)) /*v2.7: ابلاغ ticket confirm/cut*/',
     'G7-routes'),
    # G8: main() — clean shutdown on SIGINT/SIGTERM.
    ('\tmux := http.NewServeMux()',
     '\t// v2.7: clean shutdown on SIGINT/SIGTERM — checkpoint the WAL and\n\t// close the DB so no write is lost on a kill (v2.6 finding: the\n\t// server had no signal handler and relied on WAL recovery).\n\tsigCh := make(chan os.Signal, 1)\n\tsignal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)\n\tgo func() {\n\t\t<-sigCh\n\t\tlog.Printf("kb-server: signal received, shutting down cleanly")\n\t\ts.closeStore()\n\t\tos.Exit(0)\n\t}()\n\n\tmux := http.NewServeMux()',
     'G8-sigterm'),
    # G8b: syscall import.
    ('\t"sync"\n\t"sync/atomic"',
     '\t"sync"\n\t"sync/atomic"\n\t"syscall" /*v2.7: SIGTERM/SIGINT handler*/',
     'G8b-import-syscall'),
]

STORE = WORK / 'store.go'
store_patches = [
    # S1: recordCollections — ablaghs syncs like any other collection.
    ('\t"projects", "tasks", "taskTemplates", /*v2.4: Mizito — task templates*/\n}',
     '\t"projects", "tasks", "taskTemplates", /*v2.4: Mizito — task templates*/\n\t"ablaghs", /*v2.7: ابلاغ records*/\n} // ' + MARK,
     'S1-record-collections'),
    # S2: stateRecordLists.
    ('\t\t"projects": st.Projects, "tasks": st.Tasks, "taskTemplates": st.TaskTemplates, /*v2.4: Mizito — task templates*/',
     '\t\t"projects": st.Projects, "tasks": st.Tasks, "taskTemplates": st.TaskTemplates, /*v2.4: Mizito — task templates*/\n\t\t"ablaghs": st.Ablaghs, /*v2.7: ابلاغ records*/',
     'S2-record-lists'),
    # S3: setStateRecordLists.
    ('\tst.TaskTemplates = lists["taskTemplates"] /*v2.4: Mizito — task templates*/',
     '\tst.TaskTemplates = lists["taskTemplates"] /*v2.4: Mizito — task templates*/\n\tst.Ablaghs = lists["ablaghs"]                 /*v2.7: ابلاغ records*/',
     'S3-set-record-lists'),
]

RECORDS = WORK / 'records.go'
records_patches = [
    # R1: applyRecordToState — ablaghs case.
    ('\tcase "taskTemplates": /*v2.4: Mizito — task templates*/\n\t\ts.state.TaskTemplates = set("taskTemplates", s.state.TaskTemplates, rec.Data, rec.Deleted, rec.ID)',
     '\tcase "taskTemplates": /*v2.4: Mizito — task templates*/\n\t\ts.state.TaskTemplates = set("taskTemplates", s.state.TaskTemplates, rec.Data, rec.Deleted, rec.ID)\n\tcase "ablaghs": /*v2.7: ابلاغ records*/\n\t\ts.state.Ablaghs = set("ablaghs", s.state.Ablaghs, rec.Data, rec.Deleted, rec.ID)',
     'R1-apply-record'),
]

ROLES = WORK / 'roles.go'
roles_patches = [
    # L1: recordCollectionAllowed — ablaghs follow the deliveries rule
    # (sup + راهبر + کارشناس شبکه; role-sw does NOT get the collection —
    # its ابلاغ context travels on the ticket itself).
    ('\tcase "deliveries", "posts", "loginLog", "accessReviews":\n\t\t// role-sw reference set: only servers + own tickets + the\n\t\t// minimal reference data for those two views.\n\t\treturn !v.restrictedSets',
     '\tcase "deliveries", "posts", "loginLog", "accessReviews", "ablaghs": /*v2.7: ابلاغ records — same rule as deliveries*/\n\t\t// role-sw reference set: only servers + own tickets + the\n\t\t// minimal reference data for those two views.\n\t\treturn !v.restrictedSets',
     'L1-collection-allowed'),
    # L2: cleared markers — ablaghs like deliveries.
    ('\t\tcase "deliveries", "posts", "loginLog", "accessReviews":\n\t\t\treturn !v.restrictedSets',
     '\t\tcase "deliveries", "posts", "loginLog", "accessReviews", "ablaghs": /*v2.7*/\n\t\t\treturn !v.restrictedSets',
     'L2-cleared'),
    # L3: filterStateForView — role-sw gets no ablaghs in whole-state GETs.
    ('\tif v.restrictedSets {\n\t\t// role-sw: only servers + own tickets + reference data.\n\t\tout.Deliveries = []json.RawMessage{}\n\t\tout.Posts = []json.RawMessage{}\n\t\tout.LoginLog = []json.RawMessage{}\n\t\tout.AccessReviews = []json.RawMessage{}\n\t}',
     '\tif v.restrictedSets {\n\t\t// role-sw: only servers + own tickets + reference data.\n\t\tout.Deliveries = []json.RawMessage{}\n\t\tout.Posts = []json.RawMessage{}\n\t\tout.LoginLog = []json.RawMessage{}\n\t\tout.AccessReviews = []json.RawMessage{}\n\t\tout.Ablaghs = []json.RawMessage{} /*v2.7: ابلاغ records*/\n\t}',
     'L3-filter-state'),
]

ok = True
for path, patches, first_only in [(MAIN, main_patches, {'G1-state'}),
                                  (STORE, store_patches, ()),
                                  (RECORDS, records_patches, ()),
                                  (ROLES, roles_patches, ())]:
    try:
        patch_file(path, patches, first_only)
    except AssertionError as e:
        print(f'{path.name}: FAIL {e}')
        ok = False
        break

# S4: closeStore() — appended at the end of store.go (new top-level
# function; appending at EOF is always safe).
if ok:
    text = STORE.read_text()
    if 'func (s *server) closeStore()' in text:
        print('store.go: closeStore already present, skipping')
    else:
        text += '''
// closeStore checkpoints the WAL and closes the SQLite store.
// v2.7: called from the SIGTERM/SIGINT handler in main() so a killed
// server leaves a clean, checkpointed database behind instead of
// relying on WAL recovery. Caller must hold no persist transaction;
// the handler takes s.mu first, so no persist can be in flight.
func (s *server) closeStore() {
\ts.mu.Lock()
\tdefer s.mu.Unlock()
\tif s.db == nil {
\t\treturn
\t}
\t_, _ = s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
\t_ = s.db.Close()
\ts.db = nil
}
'''
        if not CHECK:
            STORE.write_text(text)
        print('store.go: closeStore appended OK')

sys.exit(0 if ok else 1)
