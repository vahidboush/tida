#!/usr/bin/env python3
# apply_patch_v23_go.py — anchor-based Go patches for v2.3 (Mizito).
# Fail-loud: every anchor must match exactly once.
import pathlib, sys

WORK = pathlib.Path(__file__).parent

def rep(path, old, new, n=1):
    s = path.read_text(encoding='utf-8')
    c = s.count(old)
    assert c == n, f'{path.name}: anchor count {c} (want {n}): {old[:110]!r}'
    path.write_text(s.replace(old, new), encoding='utf-8')
    print(f'  ok [{path.name}]: {old[:70]!r}')

# ================= main.go =================
M = WORK / 'main.go'
rep(M,
    '\tTrash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/\n\tCleared          map[string]string `json:"cleared"`\n}',
    '\tTrash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/\n\tProjects         []json.RawMessage `json:"projects"`      /*v2.3: Mizito — projects*/\n\tTasks            []json.RawMessage `json:"tasks"`         /*v2.3: Mizito — tasks*/\n\tCleared          map[string]string `json:"cleared"`\n}')
rep(M,
    '\tTrash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/\n\tCleared          map[string]string `json:"cleared"`\n\tToken            string            `json:"token"`',
    '\tTrash            []json.RawMessage `json:"trash"`         /*UNIFIED-v1 item 12.1: recycle bin (30 days, supervisor restores)*/\n\tProjects         []json.RawMessage `json:"projects"`      /*v2.3: Mizito — projects*/\n\tTasks            []json.RawMessage `json:"tasks"`         /*v2.3: Mizito — tasks*/\n\tCleared          map[string]string `json:"cleared"`\n\tToken            string            `json:"token"`')
rep(M,
    '\tif st.Trash == nil { /*UNIFIED-v1 item 12.1*/\n\t\tst.Trash = []json.RawMessage{}\n\t}',
    '\tif st.Trash == nil { /*UNIFIED-v1 item 12.1*/\n\t\tst.Trash = []json.RawMessage{}\n\t}\n\tif st.Projects == nil { /*v2.3: Mizito*/\n\t\tst.Projects = []json.RawMessage{}\n\t}\n\tif st.Tasks == nil { /*v2.3: Mizito*/\n\t\tst.Tasks = []json.RawMessage{}\n\t}')
rep(M,
    '\treq.Trash = orEmpty(req.Trash) /*UNIFIED-v1 item 12.1*/',
    '\treq.Trash = orEmpty(req.Trash) /*UNIFIED-v1 item 12.1*/\n\treq.Projects = orEmpty(req.Projects) /*v2.3: Mizito*/\n\treq.Tasks = orEmpty(req.Tasks) /*v2.3: Mizito*/')
rep(M,
    '\ts.state.Trash = req.Trash /*UNIFIED-v1 item 12.1*/',
    '\ts.state.Trash = req.Trash /*UNIFIED-v1 item 12.1*/\n\ts.state.Projects = req.Projects /*v2.3: Mizito*/\n\ts.state.Tasks = req.Tasks /*v2.3: Mizito*/')

# ================= store.go =================
S = WORK / 'store.go'
rep(S,
    '"userStatuses", "cannedReplies", "loginLog", "accessReviews", "trash",',
    '"userStatuses", "cannedReplies", "loginLog", "accessReviews", "trash",\n\t"projects", "tasks", /*v2.3: Mizito*/')
rep(S,
    '"accessReviews": st.AccessReviews, "trash": st.Trash,',
    '"accessReviews": st.AccessReviews, "trash": st.Trash,\n\t\t"projects": st.Projects, "tasks": st.Tasks, /*v2.3: Mizito*/')
rep(S,
    '\tst.Trash = lists["trash"]',
    '\tst.Trash = lists["trash"]\n\tst.Projects = lists["projects"] /*v2.3: Mizito*/\n\tst.Tasks = lists["tasks"] /*v2.3: Mizito*/')

# ================= records.go =================
R = WORK / 'records.go'
rep(R,
    '\tcase "trash":\n\t\ts.state.Trash = set(s.state.Trash, rec.Data, rec.Deleted, rec.ID)',
    '\tcase "trash":\n\t\ts.state.Trash = set(s.state.Trash, rec.Data, rec.Deleted, rec.ID)\n\tcase "projects": /*v2.3: Mizito*/\n\t\ts.state.Projects = set(s.state.Projects, rec.Data, rec.Deleted, rec.ID)\n\tcase "tasks": /*v2.3: Mizito*/\n\t\ts.state.Tasks = set(s.state.Tasks, rec.Data, rec.Deleted, rec.ID)')
rep(R,
    '\tlists := stateRecordLists(&s.state)\n\tfor _, coll := range recordCollections {',
    '\tlists := stateRecordLists(&s.state)\n\t// v2.3 (Mizito): per-record project/task visibility needs the\n\t// cross-collection lists + the caller\'s user id (resolved by name).\n\tmz := mizitoCtx{projects: lists["projects"], tasks: lists["tasks"], userID: mizitoUserID(lists["users"], view.operatorName)}\n\tfor _, coll := range recordCollections {')
rep(R,
    '\t\t\tif !recordVisibleInView(coll, raw, view) {',
    '\t\t\tif !recordVisibleInView(coll, raw, view, mz) {')

print('go patch part 1 done')

# ================= roles.go =================
RO = WORK / 'roles.go'
rep(RO,
    '//\t(no RoleID — legacy entries): treated as role-op (the historical\n//\t                               operator behaviour).',
    '//\tMizito (v2.3): projects/tasks are filtered per record.\n//\t  sup: everything. role-op / role-net: a project is visible when\n//\t  its units intersect the caller\'s covered units (roster Scopes;\n//\t  empty scope = all units), or the caller is a member, or a task of\n//\t  that project is assigned to them; a task is visible when its\n//\t  project is visible or it is assigned to them. role-sw has no unit\n//\t  rule: only membership / own tasks. Projects name members by USER\n//\t  id and tasks name assignees by USER id; the caller\'s user id is\n//\t  resolved by name (roster name == user firstName+lastName — every\n//\t  pilot roster name exists as a user). Creating a project is\n//\t  role-op/role-net only (role-sw sees only projects it is a member\n//\t  of); deleting a project/task record is supervisor-only — the\n//\t  persistence principle: a mistaken record goes to the bin only via\n//\t  the supervisor, everything else takes a final (archived) status.\n//\t(no RoleID — legacy entries): treated as role-op (the historical\n//\t                               operator behaviour).')
rep(RO,
    '\t// Identity of the caller, from the session token ("" for sup and\n\t// for bootstrap callers without a token).\n\toperatorID  string\n\tserverScope []string\n}',
    '\t// Identity of the caller, from the session token ("" for sup and\n\t// for bootstrap callers without a token).\n\toperatorID  string\n\tserverScope []string\n\t// projectsScoped (role-op, role-net, role-sw): Mizito per-record\n\t// scoping is active. projectsByUnits (role-op, role-net): a project\n\t// is visible when its units intersect operatorScopes.\n\tprojectsScoped bool\n\tprojectsByUnits bool\n\t// operatorScopes: covered unit names from the caller\'s roster entry\n\t// (empty = all units). operatorName: the roster name, used to resolve\n\t// the caller\'s user record for Mizito membership/assignment.\n\toperatorScopes []string\n\toperatorName   string\n}')
rep(RO,
    '\treturn roleView{trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,\n\t\trestrictedSets: true, ticketsMineOnly: true, serversScoped: true}',
    '\treturn roleView{trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,\n\t\trestrictedSets: true, ticketsMineOnly: true, serversScoped: true, projectsScoped: true}')
rep(RO,
    '\treturn roleView{trash: false, history: false, netEquip: true, bookOverrides: true, nationalID: false}',
    '\treturn roleView{trash: false, history: false, netEquip: true, bookOverrides: true, nationalID: false, projectsScoped: true, projectsByUnits: true}')
rep(RO,
    '\t\t\tv := viewForRole(t.Level, t.RoleID)\n\t\t\tv.operatorID = t.OperatorID\n\t\t\tv.serverScope = t.ServerScope\n\t\t\treturn v',
    '\t\t\tv := viewForRole(t.Level, t.RoleID)\n\t\t\tv.operatorID = t.OperatorID\n\t\t\tv.serverScope = t.ServerScope\n\t\t\tfor _, e := range s.admin.Roster { /*v2.3: Mizito scopes + name*/\n\t\t\t\tif e.ID == t.OperatorID {\n\t\t\t\t\tv.operatorScopes = e.Scopes\n\t\t\t\t\tv.operatorName = e.Name\n\t\t\t\t\tbreak\n\t\t\t\t}\n\t\t\t}\n\t\t\treturn v')

# --- Mizito visibility helpers + new recordVisibleInView ---
rep(RO,
    '''// recordVisibleInView reports whether one live record of an allowed
// collection is inside the caller's per-record view.
func recordVisibleInView(coll string, raw json.RawMessage, v roleView) bool {
\tif v.full {
\t\treturn true
\t}
\tswitch coll {
\tcase "tickets":
\t\tif v.ticketsMineOnly {
\t\t\treturn recordAssigneeID(raw) == v.operatorID
\t\t}
\tcase "servers":
\t\tif v.serversScoped && len(v.serverScope) > 0 {
\t\t\treturn scopeContains(v.serverScope, recordIDOf(raw))
\t\t}
\t}
\treturn true
}''',
    '''// --- Mizito (v2.3): per-record project/task visibility ---

// mizitoCtx carries the cross-collection data Mizito visibility needs:
// the project/task lists and the caller's resolved user id.
type mizitoCtx struct {
\tprojects []json.RawMessage
\ttasks    []json.RawMessage
\tuserID   string
}

type mizitoProject struct {
\tID        string   `json:"id"`
\tUnits     []string `json:"units"`
\tMemberIDs []string `json:"memberIds"`
}

type mizitoTask struct {
\tID         string `json:"id"`
\tProjectID  string `json:"projectId"`
\tAssigneeID string `json:"assigneeId"`
}

func parseMizitoProject(raw json.RawMessage) mizitoProject {
\tvar p mizitoProject
\t_ = json.Unmarshal(raw, &p)
\treturn p
}

func parseMizitoTask(raw json.RawMessage) mizitoTask {
\tvar t mizitoTask
\t_ = json.Unmarshal(raw, &t)
\treturn t
}

// mizitoUserID resolves the caller's user id by name (roster name == user
// firstName+lastName). A caller with no matching user record matches no
// project/task by person — a safe default, never a disclosure.
func mizitoUserID(users []json.RawMessage, fullName string) string {
\tfullName = strings.TrimSpace(fullName)
\tif fullName == "" {
\t\treturn ""
\t}
\tfor _, raw := range users {
\t\tvar u struct {
\t\t\tID        string `json:"id"`
\t\t\tFirstName string `json:"firstName"`
\t\t\tLastName  string `json:"lastName"`
\t\t}
\t\tif json.Unmarshal(raw, &u) != nil {
\t\t\tcontinue
\t\t}
\t\tif strings.TrimSpace(u.FirstName+" "+u.LastName) == fullName {
\t\t\treturn u.ID
\t\t}
\t}
\treturn ""
}

func mizitoProjectVisible(p mizitoProject, tasks []json.RawMessage, v roleView, userID string) bool {
\tif v.full || !v.projectsScoped {
\t\treturn true
\t}
\tif userID != "" {
\t\tfor _, m := range p.MemberIDs {
\t\t\tif m == userID {
\t\t\t\treturn true
\t\t\t}
\t\t}
\t\tfor _, raw := range tasks {
\t\t\tt := parseMizitoTask(raw)
\t\t\tif t.ProjectID == p.ID && t.AssigneeID == userID {
\t\t\t\treturn true
\t\t\t}
\t\t}
\t}
\tif v.projectsByUnits {
\t\tif len(p.Units) == 0 || len(v.operatorScopes) == 0 {
\t\t\treturn true
\t\t}
\t\tfor _, u := range p.Units {
\t\t\tif scopeContains(v.operatorScopes, u) {
\t\t\t\treturn true
\t\t\t}
\t\t}
\t}
\treturn false
}

func mizitoVisibleProjectIDs(projects, tasks []json.RawMessage, v roleView, userID string) map[string]bool {
\tout := map[string]bool{}
\tfor _, raw := range projects {
\t\tp := parseMizitoProject(raw)
\t\tif mizitoProjectVisible(p, tasks, v, userID) {
\t\t\tout[p.ID] = true
\t\t}
\t}
\treturn out
}

func mizitoTaskVisible(t mizitoTask, projects, tasks []json.RawMessage, v roleView, userID string) bool {
\tif v.full || !v.projectsScoped {
\t\treturn true
\t}
\tif userID != "" && t.AssigneeID == userID {
\t\treturn true
\t}
\tfor _, raw := range projects {
\t\tp := parseMizitoProject(raw)
\t\tif p.ID == t.ProjectID {
\t\t\treturn mizitoProjectVisible(p, tasks, v, userID)
\t\t}
\t}
\treturn false
}

// recordVisibleInView reports whether one live record of an allowed
// collection is inside the caller's per-record view.
func recordVisibleInView(coll string, raw json.RawMessage, v roleView, mz mizitoCtx) bool {
\tif v.full {
\t\treturn true
\t}
\tswitch coll {
\tcase "tickets":
\t\tif v.ticketsMineOnly {
\t\t\treturn recordAssigneeID(raw) == v.operatorID
\t\t}
\tcase "servers":
\t\tif v.serversScoped && len(v.serverScope) > 0 {
\t\t\treturn scopeContains(v.serverScope, recordIDOf(raw))
\t\t}
\tcase "projects": /*v2.3: Mizito*/
\t\tif v.projectsScoped {
\t\t\treturn mizitoProjectVisible(parseMizitoProject(raw), mz.tasks, v, mz.userID)
\t\t}
\tcase "tasks": /*v2.3: Mizito*/
\t\tif v.projectsScoped {
\t\t\treturn mizitoTaskVisible(parseMizitoTask(raw), mz.projects, mz.tasks, v, mz.userID)
\t\t}
\t}
\treturn true
}''')

# --- recordWriteAllowed: projects/tasks ---
rep(RO,
    '''\t\treturn true // brand-new server id: creation is allowed
\t}
\treturn true
}''',
    '''\t\treturn true // brand-new server id: creation is allowed
\tcase "projects": /*v2.3: Mizito*/
\t\t// Deletes are supervisor-only (persistence principle).
\t\tif rec.Deleted {
\t\t\treturn false
\t\t}
\t\tif srv, _ := s.findRecordInState("projects", rec.ID); srv != nil {
\t\t\t// Editing an existing project requires it to be visible.
\t\t\treturn mizitoProjectVisible(parseMizitoProject(srv), s.state.Tasks, v, mizitoUserID(s.state.Users, v.operatorName))
\t\t}
\t\t// Creating a project: role-sw cannot (it only sees projects it
\t\t// is a member of); role-op/role-net can, like servers.
\t\treturn v.projectsByUnits
\tcase "tasks": /*v2.3: Mizito*/
\t\tif rec.Deleted {
\t\t\treturn false
\t\t}
\t\tuid := mizitoUserID(s.state.Users, v.operatorName)
\t\tif srv, _ := s.findRecordInState("tasks", rec.ID); srv != nil {
\t\t\t// Editing an existing task requires the server copy to be visible.
\t\t\tif !mizitoTaskVisible(parseMizitoTask(srv), s.state.Projects, s.state.Tasks, v, uid) {
\t\t\t\treturn false
\t\t\t}
\t\t}
\t\tif len(rec.Data) > 0 {
\t\t\t// The new copy must land in a visible project (or be assigned
\t\t\t// to the caller). An unknown project id is allowed for
\t\t\t// role-op/role-net (creation rationale, like servers) but not
\t\t\t// for role-sw, which has no unit rule to check it by.
\t\t\tnt := parseMizitoTask(rec.Data)
\t\t\tif nt.AssigneeID != "" && nt.AssigneeID == uid {
\t\t\t\treturn true
\t\t\t}
\t\t\tfor _, raw := range s.state.Projects {
\t\t\t\tif p := parseMizitoProject(raw); p.ID == nt.ProjectID {
\t\t\t\t\treturn mizitoProjectVisible(p, s.state.Tasks, v, uid)
\t\t\t\t}
\t\t\t}
\t\t\treturn v.projectsByUnits
\t\t}
\t\treturn true
\t}
\treturn true
}''')

# --- filterStateForView: projects/tasks ---
rep(RO,
    '''\tif v.serversScoped {
\t\tout.Servers = filterServersByScope(st.Servers, v.serverScope)
\t}''',
    '''\tif v.serversScoped {
\t\tout.Servers = filterServersByScope(st.Servers, v.serverScope)
\t}
\tif v.projectsScoped { /*v2.3: Mizito — per-record project/task visibility */
\t\tuid := mizitoUserID(st.Users, v.operatorName)
\t\tvis := mizitoVisibleProjectIDs(st.Projects, st.Tasks, v, uid)
\t\tkept := make([]json.RawMessage, 0, len(st.Projects))
\t\tfor _, raw := range st.Projects {
\t\t\tif vis[recordIDOf(raw)] {
\t\t\t\tkept = append(kept, raw)
\t\t\t}
\t\t}
\t\tout.Projects = kept
\t\tkeptT := make([]json.RawMessage, 0, len(st.Tasks))
\t\tfor _, raw := range st.Tasks {
\t\t\tt := parseMizitoTask(raw)
\t\t\tif (uid != "" && t.AssigneeID == uid) || vis[t.ProjectID] {
\t\t\t\tkeptT = append(keptT, raw)
\t\t\t}
\t\t}
\t\tout.Tasks = keptT
\t}''')

# --- mergeStatePostForView: projects/tasks + cleared markers ---
rep(RO,
    '''\tif v.serversScoped {
\t\treq.Servers = mergeServersForView(s.state.Servers, req.Servers, v)
\t}''',
    '''\tif v.serversScoped {
\t\treq.Servers = mergeServersForView(s.state.Servers, req.Servers, v)
\t}
\tif v.projectsScoped { /*v2.3: Mizito — merge per visibility, never drop */
\t\treq.Projects = mergeMizitoProjects(s.state.Projects, req.Projects, s.state.Tasks, req.Tasks, v, s.state.Users)
\t\treq.Tasks = mergeMizitoTasks(s.state.Tasks, req.Tasks, req.Projects, s.state.Projects, v, s.state.Users)
\t}''')
rep(RO,
    '''\t\tif v.restrictedSets {
\t\t\tdelete(req.Cleared, "deliveries")
\t\t\tdelete(req.Cleared, "posts")
\t\t\tdelete(req.Cleared, "loginLog")
\t\t\tdelete(req.Cleared, "accessReviews")
\t\t}
\t}
}''',
    '''\t\tif v.restrictedSets {
\t\t\tdelete(req.Cleared, "deliveries")
\t\t\tdelete(req.Cleared, "posts")
\t\t\tdelete(req.Cleared, "loginLog")
\t\t\tdelete(req.Cleared, "accessReviews")
\t\t}
\t\t// v2.3 (Mizito): a filtered client can never legitimately empty
\t\t// the project/task collections (their deletes are supervisor-only),
\t\t// so a cleared marker for them from a non-supervisor is dropped.
\t\tdelete(req.Cleared, "projects")
\t\tdelete(req.Cleared, "tasks")
\t}
}

// mergeMizitoProjects merges a filtered client's project list into the
// server's on whole-state POST. A client's row wins only when the project
// is visible to the caller (judged with the client's task list, so a task
// created in the same save counts); a contested id is server-wins. Unlike
// tickets, server rows are NEVER dropped by omission — a non-supervisor
// cannot delete a project, so a missing row is a stale client, not a delete.
func mergeMizitoProjects(serverRows, clientRows, serverTasks, clientTasks []json.RawMessage, v roleView, users []json.RawMessage) []json.RawMessage {
\tuid := mizitoUserID(users, v.operatorName)
\tserverByID := map[string]json.RawMessage{}
\tfor _, raw := range serverRows {
\t\tserverByID[recordIDOf(raw)] = raw
\t}
\tout := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
\treplaced := map[string]bool{}
\tfor _, raw := range clientRows {
\t\tp := parseMizitoProject(raw)
\t\tif !mizitoProjectVisible(p, clientTasks, v, uid) {
\t\t\tcontinue
\t\t}
\t\tif srv, ok := serverByID[p.ID]; ok && !mizitoProjectVisible(parseMizitoProject(srv), serverTasks, v, uid) {
\t\t\tcontinue // contested id: server wins
\t\t}
\t\tout = append(out, raw)
\t\treplaced[p.ID] = true
\t}
\tfor _, raw := range serverRows {
\t\tif !replaced[recordIDOf(raw)] {
\t\t\tout = append(out, raw)
\t\t}
\t}
\treturn out
}

// mergeMizitoTasks merges a filtered client's task list the same way.
// Visibility is judged against the merged project list (the project merge
// above runs first), so a task in a project created in the same save counts.
func mergeMizitoTasks(serverRows, clientRows, mergedProjects, serverProjects []json.RawMessage, v roleView, users []json.RawMessage) []json.RawMessage {
\tuid := mizitoUserID(users, v.operatorName)
\tvisProjects := mizitoVisibleProjectIDs(mergedProjects, clientRows, v, uid)
\tserverVisProjects := mizitoVisibleProjectIDs(serverProjects, serverRows, v, uid)
\tserverByID := map[string]json.RawMessage{}
\tfor _, raw := range serverRows {
\t\tserverByID[recordIDOf(raw)] = raw
\t}
\ttaskVisibleIn := func(t mizitoTask, vis map[string]bool) bool {
\t\treturn (uid != "" && t.AssigneeID == uid) || vis[t.ProjectID]
\t}
\tout := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
\treplaced := map[string]bool{}
\tfor _, raw := range clientRows {
\t\tt := parseMizitoTask(raw)
\t\tif !taskVisibleIn(t, visProjects) {
\t\t\tcontinue
\t\t}
\t\tif srv, ok := serverByID[t.ID]; ok && !taskVisibleIn(parseMizitoTask(srv), serverVisProjects) {
\t\t\tcontinue // contested id: server wins
\t\t}
\t\tout = append(out, raw)
\t\treplaced[t.ID] = true
\t}
\tfor _, raw := range serverRows {
\t\tif !replaced[recordIDOf(raw)] {
\t\t\tout = append(out, raw)
\t\t}
\t}
\treturn out
}''')

# ================= ops.go =================
OP = WORK / 'ops.go'
rep(OP,
    'func (s *server) handleSearch(w http.ResponseWriter, r *http.Request) {',
    '''// dbRecordList returns the live (non-deleted) records of one collection
// from the SQLite store (v2.3: Mizito search visibility).
func (s *server) dbRecordList(coll string) []json.RawMessage {
\tif s.db == nil || !validRecordCollection(coll) {
\t\treturn nil
\t}
\trows, err := s.db.Query(`SELECT data FROM records WHERE collection=? AND deleted=0`, coll)
\tif err != nil {
\t\treturn nil
\t}
\tdefer rows.Close()
\tout := []json.RawMessage{}
\tfor rows.Next() {
\t\tvar data string
\t\tif err := rows.Scan(&data); err != nil {
\t\t\tcontinue
\t\t}
\t\tout = append(out, json.RawMessage(data))
\t}
\treturn out
}

func (s *server) handleSearch(w http.ResponseWriter, r *http.Request) {''')
rep(OP,
    '\t\tcolls := []string{"users", "tickets", "deliveries", "servers", "netEquip", "entries"}',
    '\t\tcolls := []string{"users", "tickets", "deliveries", "servers", "netEquip", "entries", "projects", "tasks"} /*v2.3: Mizito*/')
rep(OP,
    '\t\tcolls = allowedColls\n\t\tfor _, coll := range colls {',
    '''\t\tcolls = allowedColls
\t\t// v2.3 (Mizito): project/task visibility is cross-collection, so
\t\t// the search loads those lists once when the view is scoped.
\t\tvar mz mizitoCtx
\t\tif !view.full {
\t\t\tmz = mizitoCtx{projects: s.dbRecordList("projects"), tasks: s.dbRecordList("tasks"), userID: mizitoUserID(s.dbRecordList("users"), view.operatorName)}
\t\t}
\t\tfor _, coll := range colls {''')
rep(OP,
    '\t\t\t\tif !recordVisibleInView(coll, json.RawMessage(data), view) {',
    '\t\t\t\tif !recordVisibleInView(coll, json.RawMessage(data), view, mz) {')
rep(OP,
    '''\t\t\t\tcase "netEquip":
\t\t\t\t\th.Title = strOf(m["name"])
\t\t\t\t\th.Sub = strOf(m["location"]) + " · " + strOf(m["serial"])''',
    '''\t\t\t\tcase "netEquip":
\t\t\t\t\th.Title = strOf(m["name"])
\t\t\t\t\th.Sub = strOf(m["location"]) + " · " + strOf(m["serial"])
\t\t\t\tcase "projects": /*v2.3: Mizito*/
\t\t\t\t\th.Title = strOf(m["name"])
\t\t\t\t\tif us, ok := m["units"].([]any); ok && len(us) > 0 {
\t\t\t\t\t\tparts := []string{}
\t\t\t\t\t\tfor _, u := range us {
\t\t\t\t\t\t\tparts = append(parts, strOf(u))
\t\t\t\t\t\t}
\t\t\t\t\t\th.Sub = strings.Join(parts, "، ")
\t\t\t\t\t} else {
\t\t\t\t\t\th.Sub = "همه واحدها"
\t\t\t\t\t}
\t\t\t\tcase "tasks": /*v2.3: Mizito*/
\t\t\t\t\th.Title = strOf(m["title"])
\t\t\t\t\th.Sub = "وظیفه • " + strOf(m["status"])''')

print('go patch part 2 done')
