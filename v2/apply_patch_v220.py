#!/usr/bin/env python3
"""v2.20 patch — departments + fine-grained per-person permissions (v2.20-DEPT / v2.20-DEPT-PERMS),
roster card rename (v2.20-ROSTER), server/system coordination row (v2.20-ROLES),
integration review (item 12).
FA+EN comments; anchor-based, fail-loud, idempotent (skips already-applied).
Applies to work/template-v2.html, work/main.go, work/store.go, work/records.go,
work/roles.go, build_v2.py, run-v2.sh, driver/*.js (version asserts only).
Run from ~/workspace/kb-app/v2.
"""
import pathlib
import sys

def _norm_ws(s):
    # gofmt realigns Go literals after the first run, so exact-match
    # idempotency breaks on re-run; collapse runs of spaces/tabs (newlines
    # kept) for the already-applied check only.
    import re
    return re.sub(r'[ \t]+', ' ', s)

def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t or _norm_ws(new) in _norm_ws(t):
        print(f'SKIP (already applied): {path}: {old[:60]!r}')
        return
    n = t.count(old)
    assert n == count, f'{path}: anchor found {n}x, want {count}: {old[:100]!r}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t.replace(old, new, count))
    print(f'OK: {path}: {old[:60]!r}')

T = 'work/template-v2.html'
G = 'work/main.go'
S = 'work/store.go'
RC = 'work/records.go'
R = 'work/roles.go'
B = 'build_v2.py'
RUN = 'run-v2.sh'

# ---- 1. version bump (sidebar + footer + build assert) ----
rep(T, '<div class="side-ver">v2.19 • شبکه‌ای</div> <!--v2.19-->',
       '<div class="side-ver">v2.20 • شبکه‌ای</div> <!--v2.20-->')
rep(T, 'شهرداری اراک — v2.19 • <span id="footStats"></span>',
       'شهرداری اراک — v2.20 • <span id="footStats"></span>')
rep(B, "    assert 'v2.19 • شبکه‌ای' in tpl  # v2.19",
       "    assert 'v2.20 • شبکه‌ای' in tpl  # v2.20")

# ================= Go: main.go =================
# ---- 2. adminRosterEntry: department + fine-grained perms ----
rep(G, '\tAllowAblagh      bool     `json:"allowAblagh"`      /*v2.19-ABLGH-GATE: supervisor-granted permission to register an ابلاغ (manual form + POST /api/ablagh + AI ablagh.create); default false. Only the supervisor sets it (roster/sync is sup-only).*/',
       '\tAllowAblagh      bool     `json:"allowAblagh"`      /*v2.19-ABLGH-GATE: supervisor-granted permission to register an ابلاغ (manual form + POST /api/ablagh + AI ablagh.create); default false. Only the supervisor sets it (roster/sync is sup-only).*/\n'
       '\tDepartmentID     string   `json:"departmentId"`     /*v2.20-DEPT: اداره زیرمجموعه سازمان فناوری اطلاعات که این راهبر/کارشناس در آن کار می‌کند؛ خالی = بدون اداره. Only the supervisor sets it (roster/sync is sup-only).*/\n'
       '\tPermGrant        []string `json:"permGrant"`        /*v2.20-DEPT-PERMS: fine-grained permissions granted to this operator beyond the role default (e.g. projects.create for a role-sw); empty = none. Only the supervisor sets it.*/\n'
       '\tPermDeny         []string `json:"permDeny"`         /*v2.20-DEPT-PERMS: fine-grained permissions denied for this operator despite the role default (e.g. servers.manage); deny wins. Only the supervisor sets it.*/')
# ---- 3. rosterPublic: same three fields round-trip ----
rep(G, '\tAllowAblagh      bool     `json:"allowAblagh"`  /*v2.19-ABLGH-GATE: round-trips in roster/sync like AllowKeyEdit*/',
       '\tAllowAblagh      bool     `json:"allowAblagh"`  /*v2.19-ABLGH-GATE: round-trips in roster/sync like AllowKeyEdit*/\n'
       '\tDepartmentID     string   `json:"departmentId"` /*v2.20-DEPT: round-trips in roster/sync like ServerScope*/\n'
       '\tPermGrant        []string `json:"permGrant"`    /*v2.20-DEPT-PERMS: round-trips in roster/sync like AllowKeyEdit*/\n'
       '\tPermDeny         []string `json:"permDeny"`     /*v2.20-DEPT-PERMS: round-trips in roster/sync like AllowKeyEdit*/')
# ---- 4. handleAdminRoster literal ----
rep(G, 'AllowAblagh: e.AllowAblagh}) /* v2.17-KEY-LOCK: the public roster must carry the grant or a fresh client loses it on sync — v2.19-ABLGH-GATE: same for allowAblagh */',
       'AllowAblagh: e.AllowAblagh, DepartmentID: e.DepartmentID, PermGrant: e.PermGrant, PermDeny: e.PermDeny}) /* v2.17-KEY-LOCK: the public roster must carry the grant or a fresh client loses it on sync — v2.19-ABLGH-GATE: same for allowAblagh — v2.20-DEPT: same for departmentId/permGrant/permDeny */')
# ---- 5. validRosterEntry: validate the new fields ----
rep(G, '\tfor _, sv := range e.ServerScope {\n\t\tif len(sv) > 100 {\n\t\t\treturn false\n\t\t}\n\t}\n\treturn true\n} /*UNIFIED-v1: username/role/scopes validated (username may be empty on old entries; the client migrates it). ID is an opaque key, not hex-only: pilot/legacy ids like R-P02 must sync. Salt/hash stay strict.*/',
       '\tfor _, sv := range e.ServerScope {\n\t\tif len(sv) > 100 {\n\t\t\treturn false\n\t\t}\n\t}\n'
       '\tif len(e.DepartmentID) > 64 { /*v2.20-DEPT*/\n\t\treturn false\n\t}\n'
       '\tif len(e.PermGrant) > 8 || len(e.PermDeny) > 8 { /*v2.20-DEPT-PERMS*/\n\t\treturn false\n\t}\n'
       '\tfor _, k := range e.PermGrant {\n\t\tif !validPermKey(k) {\n\t\t\treturn false\n\t\t}\n\t}\n'
       '\tfor _, k := range e.PermDeny {\n\t\tif !validPermKey(k) {\n\t\t\treturn false\n\t\t}\n\t}\n'
       '\treturn true\n} /*UNIFIED-v1: username/role/scopes validated (username may be empty on old entries; the client migrates it). ID is an opaque key, not hex-only: pilot/legacy ids like R-P02 must sync. Salt/hash stay strict.*/')
# ---- 6. State + stateRequest: departments collection (both structs) ----
rep(G, '\tRoles            []json.RawMessage `json:"roles"`',
       '\tRoles            []json.RawMessage `json:"roles"`\n\tDepartments      []json.RawMessage `json:"departments"` /*v2.20-DEPT: اداره‌های زیرمجموعه سازمان فناوری اطلاعات (reference data, sup-only write)*/', count=2)

# ================= Go: store.go =================
# ---- 7. recordCollections: departments is a stored list collection ----
rep(S, '\t"ablaghs",                  /*v2.7: ابلاغ records*/',
       '\t"ablaghs",                  /*v2.7: ابلاغ records*/\n\t"departments",              /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */')
# ---- 8. stateRecordLists ----
rep(S, '\t\t"ablaghs":   st.Ablaghs,                                  /*v2.7: ابلاغ records*/',
       '\t\t"ablaghs":   st.Ablaghs,                                  /*v2.7: ابلاغ records*/\n\t\t"departments": st.Departments, /*v2.20-DEPT */')
# ---- 9. setStateRecordLists ----
rep(S, '\tst.Ablaghs = lists["ablaghs"]             /*v2.7: ابلاغ records*/',
       '\tst.Ablaghs = lists["ablaghs"]             /*v2.7: ابلاغ records*/\n\tst.Departments = lists["departments"] /*v2.20-DEPT */')

# ================= Go: records.go =================
# ---- 10. apply switch: departments record ----
rep(RC, '\tcase "ablaghs": /*v2.7: ابلاغ records*/\n\t\ts.state.Ablaghs = set("ablaghs", s.state.Ablaghs, rec.Data, rec.Deleted, rec.ID)',
       '\tcase "ablaghs": /*v2.7: ابلاغ records*/\n\t\ts.state.Ablaghs = set("ablaghs", s.state.Ablaghs, rec.Data, rec.Deleted, rec.ID)\n\tcase "departments": /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */\n\t\ts.state.Departments = set("departments", s.state.Departments, rec.Data, rec.Deleted, rec.ID)')

print('--- part 1 done (version + Go structs/collections) ---')

# ================= Go: roles.go =================
# ---- 11. roleView: per-person permission fields ----
rep(R, '\tallowAblagh bool',
       '\tallowAblagh bool\n'
       '\t// permServersManage / permTicketsManage / permProjectsCreate\n'
       '\t// (v2.20-DEPT-PERMS): fine-grained per-person permissions from the\n'
       '\t// roster entry (PermGrant/PermDeny). servers/tickets manage default\n'
       '\t// to true for operator roles (a deny removes them); projects.create\n'
       '\t// defaults to the role rule (op/net yes, sw no) and a grant adds it.\n'
       '\tpermServersManage  bool\n'
       '\tpermTicketsManage  bool\n'
       '\tpermProjectsCreate bool')
# ---- 12. fullView: the supervisor has every permission ----
rep(R, 'return roleView{full: true, trash: true, history: true, netEquip: true, bookOverrides: true, nationalID: true}',
       'return roleView{full: true, trash: true, history: true, netEquip: true, bookOverrides: true, nationalID: true, permServersManage: true, permTicketsManage: true, permProjectsCreate: true} /* v2.20-DEPT-PERMS */')
# ---- 13. perm catalog + helpers (before recordWriteCollectionAllowed) ----
rep(R, '// recordWriteCollectionAllowed reports whether a caller may WRITE',
       '// v2.20-DEPT-PERMS: the fine-grained per-person permission catalog.\n'
       '// servers.manage / tickets.manage default to allowed for operator roles\n'
       '// (a deny removes them); projects.create defaults to the role rule\n'
       '// (op/net yes, sw no) and a grant adds it. ablagh.create / key.edit\n'
       '// stay separate booleans (allowAblagh / allowKeyEdit) and are NOT in\n'
       '// this list — one source of truth per capability.\n'
       'const (\n'
       '\tpermServersManage  = "servers.manage"\n'
       '\tpermTicketsManage  = "tickets.manage"\n'
       '\tpermProjectsCreate = "projects.create"\n'
       ')\n'
       '\n'
       'func validPermKey(k string) bool {\n'
       '\treturn k == permServersManage || k == permTicketsManage || k == permProjectsCreate\n'
       '}\n'
       '\n'
       'func hasPermKey(list []string, key string) bool {\n'
       '\tfor _, k := range list {\n'
       '\t\tif k == key {\n'
       '\t\t\treturn true\n'
       '\t\t}\n'
       '\t}\n'
       '\treturn false\n'
       '}\n'
       '\n'
       '// supOnlyCollection reports whether a reference collection is readable\n'
       '// by every role but writable only by the supervisor (roles,\n'
       '// departments). v2.20-DEPT: departments join roles here — one shared\n'
       '// rule, not a second inline special case (integration review, item 12).\n'
       'func supOnlyCollection(coll string) bool {\n'
       '\treturn coll == "roles" || coll == "departments"\n'
       '}\n'
       '\n'
       '// recordWriteCollectionAllowed reports whether a caller may WRITE')
# ---- 14. recordWriteCollectionAllowed: use the shared helper ----
rep(R, '\tif coll == "roles" {\n\t\treturn v.full\n\t}',
       '\tif supOnlyCollection(coll) { /* v2.20-DEPT: roles + departments */\n\t\treturn v.full\n\t}')
# ---- 15. requestView: resolve the per-person permissions from the roster ----
rep(R, '\t\t\t\t\tv.allowKeyEdit = e.AllowKeyEdit\n\t\t\t\t\tv.allowAblagh = e.AllowAblagh /* v2.19-ABLGH-GATE */',
       '\t\t\t\t\tv.allowKeyEdit = e.AllowKeyEdit\n'
       '\t\t\t\t\tv.allowAblagh = e.AllowAblagh /* v2.19-ABLGH-GATE */\n'
       '\t\t\t\t\tv.permServersManage = !hasPermKey(e.PermDeny, permServersManage) /* v2.20-DEPT-PERMS */\n'
       '\t\t\t\t\tv.permTicketsManage = !hasPermKey(e.PermDeny, permTicketsManage)\n'
       '\t\t\t\t\tv.permProjectsCreate = (v.projectsByUnits && !hasPermKey(e.PermDeny, permProjectsCreate)) || hasPermKey(e.PermGrant, permProjectsCreate)')
# ---- 16. recordWriteAllowed: tickets gate ----
rep(R, '\tcase "tickets":\n\t\tif !v.ticketsMineOnly {\n\t\t\treturn true\n\t\t}',
       '\tcase "tickets":\n\t\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */\n\t\t\treturn false\n\t\t}\n\t\tif !v.ticketsMineOnly {\n\t\t\treturn true\n\t\t}')
# ---- 17. recordWriteAllowed: servers gate ----
rep(R, '\tcase "servers":\n\t\tif !v.serversScoped || len(v.serverScope) == 0 {\n\t\t\treturn true\n\t\t}',
       '\tcase "servers":\n\t\tif !v.permServersManage { /* v2.20-DEPT-PERMS: supervisor-denied server/system management */\n\t\t\treturn false\n\t\t}\n\t\tif !v.serversScoped || len(v.serverScope) == 0 {\n\t\t\treturn true\n\t\t}')
# ---- 18. recordWriteAllowed: project creation needs the permission ----
rep(R, '\t\t// Creating a project: role-sw cannot (it only sees projects it\n\t\t// is a member of); role-op/role-net can, like servers.\n\t\treturn v.projectsByUnits',
       '\t\t// Creating a project: role-sw cannot by default (it only sees\n\t\t// projects it is a member of); role-op/role-net can, like servers.\n\t\t// v2.20-DEPT-PERMS: the permission is grantable per person, so a\n\t\t// role-sw with a projects.create grant may create one, and a denied\n\t\t// role-op/role-net may not.\n\t\treturn v.permProjectsCreate')
# ---- 19. mergeStatePostForView: denied writes are server-wins (after the scope merges) ----
rep(R, '\tif v.ticketsMineOnly {\n\t\treq.Tickets = mergeTicketsForView(s.state.Tickets, req.Tickets, v)\n\t}\n\tif v.serversScoped {\n\t\treq.Servers = mergeServersForView(s.state.Servers, req.Servers, v)\n\t}',
       '\tif v.ticketsMineOnly {\n\t\treq.Tickets = mergeTicketsForView(s.state.Tickets, req.Tickets, v)\n\t}\n\tif v.serversScoped {\n\t\treq.Servers = mergeServersForView(s.state.Servers, req.Servers, v)\n\t}\n'
       '\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: denied ticket management — server wins (after the scope merge, so the merge cannot re-apply the client rows) */\n\t\treq.Tickets = s.state.Tickets\n\t}\n'
       '\tif !v.permServersManage { /* v2.20-DEPT-PERMS: denied server/system management — server wins */\n\t\treq.Servers = s.state.Servers\n\t}')
# ---- 20. mergeStatePostForView: no new project through a whole-state POST ----
rep(R, '\tif v.guest { /*v2.4: مهمان — در ذخیره کامل فقط وظیفه‌های خودش ادغام می‌شوند؛ بقیه سرور برنده است */',
       '\tif !v.permProjectsCreate { /* v2.20-DEPT-PERMS: a caller without the create permission cannot smuggle a new project through a whole-state POST either (the /api/records gate alone would leave this hole) */\n'
       '\t\tknown := map[string]bool{}\n'
       '\t\tfor _, raw := range s.state.Projects {\n'
       '\t\t\tknown[recordIDOf(raw)] = true\n'
       '\t\t}\n'
       '\t\tkept := make([]json.RawMessage, 0, len(req.Projects))\n'
       '\t\tfor _, raw := range req.Projects {\n'
       '\t\t\tif known[recordIDOf(raw)] {\n'
       '\t\t\t\tkept = append(kept, raw)\n'
       '\t\t\t}\n'
       '\t\t}\n'
       '\t\treq.Projects = kept\n'
       '\t}\n'
       '\tif v.guest { /*v2.4: مهمان — در ذخیره کامل فقط وظیفه‌های خودش ادغام می‌شوند؛ بقیه سرور برنده است */')
# ---- 21. mergeStatePostForView: departments are server-wins for non-supervisors ----
rep(R, "\t\treq.Roles = s.state.Roles",
       "\t\treq.Roles = s.state.Roles\n\t\treq.Departments = s.state.Departments /*v2.20-DEPT: departments are supervisor-only (supOnlyCollection) — server wins for a non-supervisor save*/") # folded into F2c (part 6): the part-1 line was a duplicate assignment; one line only, or re-runs break (the F2c line sits between Roles and Users).
# ---- 22. mergeStatePostForView: drop a departments cleared marker from non-supervisors ----
rep(R, '\t\tdelete(req.Cleared, "projects")\n\t\tdelete(req.Cleared, "tasks")\n\t\tdelete(req.Cleared, "taskTemplates") /*v2.4: like projects/tasks */',
       '\t\tdelete(req.Cleared, "projects")\n\t\tdelete(req.Cleared, "tasks")\n\t\tdelete(req.Cleared, "taskTemplates") /*v2.4: like projects/tasks */\n\t\tdelete(req.Cleared, "departments") /*v2.20-DEPT: sup-only reference data */')

print('--- part 2 done (roles.go) ---')

# ================= Template: items 7+8 (roster card rename) =================
# NOTE: the login error 'چنین نام کاربری‌ای در لیست راهبرها نیست' (line ~4630)
# is deliberately NOT renamed — driver check-v212.js:179 pins that exact
# string (V212-9). It is not inside the roster card.
rep(T, '<b>راهبرها و نقش‌ها</b><span class="set-d">لیست راهبرها و نقش‌های سازمانی</span>',
       '<b>کارشناسان، راهبرها و نقش‌ها</b><span class="set-d">لیست کارشناسان و راهبرها و نقش‌های سازمانی</span>')
rep(T, '</svg> لیست راهبرها</h4>',
       '</svg> کارشناسان و راهبرها</h4>')
rep(T, 'سرپرست راهبرها را اضافه و حذف می‌کند. رمز موقت هر راهبر تازه تصادفی است و فقط یک بار به سرپرست نشان داده می‌شود؛ راهبر موقع اولین ورود باید عوضش کند. اگر راهبری رمزش را فراموش کند، سرپرست از همین‌جا برایش رمز موقت تازه می‌سازد.',
       'سرپرست کارشناس‌ها و راهبرها را اضافه و حذف می‌کند. رمز موقت هر کارشناس یا راهبر تازه تصادفی است و فقط یک بار به سرپرست نشان داده می‌شود؛ کارشناس یا راهبر موقع اولین ورود باید عوضش کند. اگر کارشناس یا راهبری رمزش را فراموش کند، سرپرست از همین‌جا برایش رمز موقت تازه می‌سازد.')
rep(T, 'placeholder="نام راهبر تازه"',
       'placeholder="نام کارشناس یا راهبر تازه"')
rep(T, '<button class="btn" id="adminAddBtn" type="button">افزودن راهبر</button>',
       '<button class="btn" id="adminAddBtn" type="button">افزودن کارشناس و راهبر</button>')
rep(T, "requireAdmin('افزودن راهبر', async () => {",
       "requireAdmin('افزودن کارشناس و راهبر', async () => {")
rep(T, "list.innerHTML = '<p class=\"meta\">هنوز راهبری ثبت نشده است.</p>';",
       "list.innerHTML = '<p class=\"meta\">هنوز کارشناس یا راهبری ثبت نشده است.</p>';")
rep(T, 'نقش در حال استفاده (در لیست راهبرها) حذف نمی‌شود.',
       'نقش در حال استفاده (در لیست کارشناسان و راهبرها) حذف نمی‌شود.')
rep(T, 'قبلاً در لیست راهبرها است.',
       'قبلاً در لیست کارشناسان و راهبرها است.')

# ================= Template: departments — core data plumbing =================
# ---- 23. KEY_DEPT ----
rep(T, "const KEY_ROL = 'kb-roles-v3';",
       "const KEY_ROL = 'kb-roles-v3';\nconst KEY_DEPT = 'kb-departments-v3'; /* v2.20-DEPT */")
# ---- 24. DEPARTMENT_SEED (next to the other seeds) ----
rep(T, 'const POST_SEED = [',
       'const DEPARTMENT_SEED = [\n'
       "  { id: 'dept-hw-net', name: 'اداره سخت‌افزار و شبکه', parentId: '' },\n"
       "  { id: 'dept-sw', name: 'اداره نرم‌افزار', parentId: '' },\n"
       ']; /* v2.20-DEPT: اداره‌های زیرمجموعه سازمان فناوری اطلاعات — دو پیش‌فرض؛ سرپرست از تنظیمات اداره/واحد/زیرمجموعه تازه می‌سازد */\n'
       'const POST_SEED = [')
# ---- 25. boot: departments like roles ----
rep(T, 'let roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); /* V8-v2.4.4: boot roles */',
       'let roles = loadColl(KEY_ROL, ROLE_SEED).map(normalizeRole); /* V8-v2.4.4: boot roles */\nlet departments = loadColl(KEY_DEPT, DEPARTMENT_SEED).map(normalizeDepartment); /* v2.20-DEPT */')
# ---- 26. department + perm helpers (before normalizeRole) ----
rep(T, 'function normalizeRole(r) {',
       '/* ---- v2.20-DEPT: اداره‌ها ---- */\n'
       '// اداره‌های زیرمجموعه سازمان فناوری اطلاعات (آیتم ۹): مجموعه مرجع در\n'
       '// state (مثل roles)؛ دو پیش‌فرض + افزودن/ویرایش/حذف از تنظیمات توسط\n'
       '// سرپرست. Departments (item 9): a reference collection in state (like\n'
       '// roles); two defaults + supervisor adds/edits/removes from settings.\n'
       'function normalizeDepartment(d) {\n'
       "  if (!d || typeof d !== 'object') return d;\n"
       "  d.id = d.id || ('D' + Date.now().toString(36));\n"
       "  d.name = d.name || '';\n"
       "  d.parentId = d.parentId || '';\n"
       '  return d;\n'
       '}\n'
       'function departmentById(id) { return departments.find(x => x.id === id) || null; }\n'
       'function departmentName(id) { const d = id ? departmentById(id) : null; return d ? d.name : \'\'; }\n'
       'function departmentLabel(d) { if (!d) return \'\'; const p = d.parentId ? departmentById(d.parentId) : null; return d.name + (p ? \' ← \' + p.name : \'\'); }\n'
       '\n'
       '/* ---- v2.20-DEPT-PERMS: دسترسی‌های ریز هر نفر ---- */\n'
       '// Fine-grained per-person permissions (item 9): the catalog is the three\n'
       '// capabilities a supervisor may allow or deny per person. servers.manage\n'
       '// and tickets.manage default to allowed for operator roles (unchecked =\n'
       '// deny); projects.create defaults to the role rule (op/net yes, sw no)\n'
       '// and a tick for role-sw is a grant. ablagh.create / key.edit stay the\n'
       '// two separate grant checkboxes (allowAblagh / allowKeyEdit).\n'
       'const PERM_CATALOG = [\n'
       "  { key: 'servers.manage', title: 'مدیریت سرورها و سامانه‌ها' },\n"
       "  { key: 'tickets.manage', title: 'مدیریت تیکت‌ها' },\n"
       "  { key: 'projects.create', title: 'ساخت پروژه تازه' },\n"
       '];\n'
       'function permDenied(entry, key) { return ((entry && entry.permDeny) || []).indexOf(key) >= 0; }\n'
       'function permGranted(entry, key) { return ((entry && entry.permGrant) || []).indexOf(key) >= 0; }\n'
       'function permEffective(entry, key) {\n'
       "  if (key === 'projects.create') return ((entry.roleId === 'role-op' || entry.roleId === 'role-net') && !permDenied(entry, key)) || permGranted(entry, key);\n"
       '  return !permDenied(entry, key);\n'
       '}\n'
       'function permText(entry) {\n'
       '  const denied = PERM_CATALOG.filter(p => !permEffective(entry, p.key)).map(p => p.title);\n'
       "  const granted = (entry.roleId === 'role-sw' || entry.roleId === 'role-guest') && permGranted(entry, 'projects.create') ? ['ساخت پروژه تازه (اعطا شده)'] : [];\n"
       "  if (!denied.length && !granted.length) return 'همه مجاز';\n"
       "  return (denied.length ? 'غیرمجاز: ' + denied.join('، ') : '') + (granted.length ? (denied.length ? ' • ' : '') + granted.join('، ') : '');\n"
       '}\n'
       '\n'
       'function normalizeRole(r) {')
# ---- 27. _applyState: departments from the server (like roles) ----
rep(T, "    if (Array.isArray(st.roles)) {\n      if (st.roles.length) roles = st.roles.map(normalizeRole); /* V8-v2.4.4: normalize roles from server */\n      else if (st.cleared && st.cleared.roles && (!_seenClr.roles || st.cleared.roles > _seenClr.roles)) roles = [];\n    }",
       "    if (Array.isArray(st.roles)) {\n      if (st.roles.length) roles = st.roles.map(normalizeRole); /* V8-v2.4.4: normalize roles from server */\n      else if (st.cleared && st.cleared.roles && (!_seenClr.roles || st.cleared.roles > _seenClr.roles)) roles = [];\n    }\n"
       "    if (Array.isArray(st.departments)) {\n      if (st.departments.length) departments = st.departments.map(normalizeDepartment); /* v2.20-DEPT */\n      else if (st.cleared && st.cleared.departments && (!_seenClr.departments || st.cleared.departments > _seenClr.departments)) departments = [];\n    }")
# ---- 28. restorePending409: departments from a stashed state ----
rep(T, "  roles = (st.roles || []).map(normalizeRole); /* V8-v2.4.4: state-load roles */",
       "  roles = (st.roles || []).map(normalizeRole); /* V8-v2.4.4: state-load roles */\n  departments = (st.departments || []).map(normalizeDepartment); /* v2.20-DEPT */")
# ---- 29. save bodies (seed POST + _saveOnce): departments travel with the state ----
rep(T, ', trash, projects, tasks, taskTemplates }',
       ', trash, projects, tasks, taskTemplates, departments }', count=3)  # seed POST + _saveOnce + _pending409State
# ---- 30. serverEmpty check + fresh-server seed condition ----
rep(T, "|| ((st.taskTemplates || []).length)); /*UNIFIED-v1*/",
       "|| ((st.taskTemplates || []).length) || ((st.departments || []).length)); /*UNIFIED-v1*/")
rep(T, "|| accessReviews.length || trash.length)) { /*UNIFIED-v1*/",
       "|| accessReviews.length || trash.length || departments.length)) { /*UNIFIED-v1*/")

print('--- part 3 done (renames + departments core) ---')

# ================= Template: departments — settings UI =================
# ---- 31. departments block in the admins section (after posts) ----
rep(T, '    <div id="postsMgr"></div>\n  </div>\n  <div class="set-sec admin-sec" data-setsec="backup">',
       '    <div id="postsMgr"></div>\n'
       '    <h4 style="margin:12px 0 2px">اداره‌های سازمان فناوری اطلاعات <button class="btn ghost btn-sm" id="deptAddBtn" type="button">＋ اداره تازه</button></h4> <!-- v2.20-DEPT -->\n'
       '    <p class="hint">اداره‌های زیرمجموعه سازمان فناوری اطلاعات؛ سرپرست اداره، واحد یا زیرمجموعه تازه تعریف می‌کند. حذف اداره‌ای که کارشناس یا راهبری دارد، رد می‌شود.</p>\n'
       '    <div id="departmentsMgr"></div>\n'
       '  </div>\n'
       '  <div class="set-sec admin-sec" data-setsec="backup">')
# ---- 32. render in renderSettingsManagers ----
rep(T, '  renderPostsMgr();\n  renderRolesMgr();',
       '  renderPostsMgr();\n  renderRolesMgr();\n  renderDepartmentsMgr(); /* v2.20-DEPT */')
# ---- 33. wire the add button (next to the other add buttons) ----
rep(T, "  add('roleAddBtn', () => openRoleEditor(null));",
       "  add('roleAddBtn', () => openRoleEditor(null));\n  add('deptAddBtn', () => openDepartmentEditor(null)); /* v2.20-DEPT */")
# ---- 34. departments manager + editor (before the cats manager) ----
rep(T, '// رندر مدیر دسته‌ها.\n// Renders the cats mgr.\nfunction renderCatsMgr() {',
       '// رندر مدیر اداره‌ها.\n'
       '// Renders the departments mgr (v2.20-DEPT): same shape as the other\n'
       '// reference-list managers — rows + edit dialog + delete refused when\n'
       '// in use (a roster member, or a sub-department) + supOnly gate.\n'
       'function renderDepartmentsMgr() {\n'
       "  const el = document.getElementById('departmentsMgr');\n"
       '  if (!el) return;\n'
       '  el.innerHTML = departments.map(d => {\n'
       "    const members = admin.roster.filter(x => (x.departmentId || '') === d.id);\n"
       '    const parent = d.parentId ? departmentById(d.parentId) : null;\n'
       "    const children = departments.filter(x => x.parentId === d.id);\n"
       "    return '<div class=\"mgr-row\"><div class=\"mgr-main\"><b>' + esc(d.name) + '</b>' + (parent ? ' <span class=\"meta\">(زیرمجموعه ' + esc(parent.name) + ')</span>' : ' <span class=\"meta\">(اداره اصلی)</span>') + '<br>'\n"
       "      + '<span class=\"meta\">' + faNum(members.length) + ' نفر' + (children.length ? ' • ' + faNum(children.length) + ' زیرمجموعه' : '') + '</span></div>'\n"
       "      + '<div class=\"mgr-act\"><button class=\"btn ghost btn-sm\" data-dedit=\"' + d.id + '\">ویرایش</button>'\n"
       "      + '<button class=\"btn danger btn-sm\" data-ddel=\"' + d.id + '\"' + ((members.length || children.length) ? ' title=\"در حال استفاده\" ' : '') + '>حذف</button></div></div>';\n"
       "  }).join('') + '<p class=\"meta\">حذف اداره‌ای که کارشناس یا راهبری دارد، رد می‌شود.</p>';\n"
       "  el.querySelectorAll('[data-dedit]').forEach(b => b.onclick = () => openDepartmentEditor(b.dataset.dedit));\n"
       "  el.querySelectorAll('[data-ddel]').forEach(b => b.onclick = () => {\n"
       '    if (!supOnly()) return;\n'
       '    const d = departmentById(b.dataset.ddel);\n'
       '    if (!d) return;\n'
       "    const members = admin.roster.filter(x => (x.departmentId || '') === d.id);\n"
       '    const children = departments.filter(x => x.parentId === d.id);\n'
       "    if (members.length || children.length) { mgrRefuse('اداره «' + d.name + '» را نمی‌شود حذف کرد؛ ' + (members.length ? faNum(members.length) + ' نفر: ' + members.map(x => x.name).join('، ') : '') + (children.length ? (members.length ? ' • ' : '') + faNum(children.length) + ' زیرمجموعه' : '')); return; }\n"
       "    if (!confirm('اداره «' + d.name + '» حذف شود؟')) return;\n"
       '    departments = departments.filter(x => x.id !== d.id);\n'
       '    store.save(); renderDepartmentsMgr(); refreshAdminSettings(); toast(\'حذف شد.\');\n'
       '  });\n'
       '}\n'
       '// بازکردن ویرایشگر اداره.\n'
       '// Opens the department editor.\n'
       'function openDepartmentEditor(id) {\n'
       '  if (!supOnly()) return;\n'
       "  const d = id ? departmentById(id) : { id: 'D' + Date.now().toString(36), name: '', parentId: '' };\n"
       "  const parentOpts = departments.filter(x => x.id !== d.id).map(x => '<option value=\"' + esc(x.id) + '\"' + (x.id === d.parentId ? ' selected' : '') + '>' + esc(departmentLabel(x)) + '</option>').join('');\n"
       "  openAdminDlg(id ? 'ویرایش اداره' : 'اداره تازه',\n"
       "    '<label>نام اداره / واحد / زیرمجموعه</label><input id=\"deptName\" value=\"' + esc(d.name) + '\">'\n"
       "    + '<label>زیرمجموعه کدام اداره؟ (خالی = اداره اصلی)</label><select id=\"deptParent\"><option value=\"\">— اداره اصلی —</option>' + parentOpts + '</select>',\n"
       "    '<button class=\"btn\" id=\"deptSave\">ذخیره</button><button class=\"btn ghost\" id=\"deptCancel\">انصراف</button>');\n"
       "  document.getElementById('deptCancel').onclick = closeAdminDlg;\n"
       "  document.getElementById('deptSave').onclick = () => {\n"
       "    const name = document.getElementById('deptName').value.trim();\n"
       "    if (!name) { toast('نام اداره را بنویس.'); return; }\n"
       "    const parentId = document.getElementById('deptParent').value;\n"
       "    const existing = departmentById(d.id);\n"
       "    const before = existing ? (existing.name + (existing.parentId && departmentById(existing.parentId) ? ' ← زیرمجموعه ' + departmentById(existing.parentId).name : '')) : null;\n"
       "    if (existing) { existing.name = name; existing.parentId = parentId; }\n"
       "    else departments.push({ id: d.id, name, parentId });\n"
       "    logRefChange('اداره «' + name + '»', before, name + (parentId && departmentById(parentId) ? ' ← زیرمجموعه ' + departmentById(parentId).name : ''));\n"
       "    store.save(); closeAdminDlg(); renderDepartmentsMgr(); refreshAdminSettings(); toast('ذخیره شد.');\n"
       '  };\n'
       '}\n'
       '// رندر مدیر دسته‌ها.\n'
       '// Renders the cats mgr.\n'
       'function renderCatsMgr() {')
# ---- 35. roster row: department select (after the role select) ----
rep(T, """        <label class="meta">نقش <select class="roster-role">${roles.map(ro => '<option value="' + esc(ro.id) + '"' + (ro.id === (r.roleId || 'role-op') ? ' selected' : '') + '>' + esc(ro.name) + '</option>').join('')}</select></label>""",
       """        <label class="meta">نقش <select class="roster-role">${roles.map(ro => '<option value="' + esc(ro.id) + '"' + (ro.id === (r.roleId || 'role-op') ? ' selected' : '') + '>' + esc(ro.name) + '</option>').join('')}</select></label>
        <label class="meta">اداره <select class="roster-dept"><option value="">— بدون اداره —</option>${departments.map(d => '<option value="' + esc(d.id) + '"' + ((r.departmentId || '') === d.id ? ' selected' : '') + '>' + esc(departmentLabel(d)) + '</option>').join('')}</select></label> <!-- v2.20-DEPT -->""")
# ---- 36. roster row: fine-grained perms block (after the ablagh checkbox) ----
rep(T, """        <label class="meta"><input type="checkbox" class="roster-ablagh"${r.allowAblagh ? ' checked' : ''}> ثبت ابلاغ (فقط با این مجوز — پیش‌فرض: فقط سرپرست)</label> <!-- v2.19-ABLGH-GATE -->""",
       """        <label class="meta"><input type="checkbox" class="roster-ablagh"${r.allowAblagh ? ' checked' : ''}> ثبت ابلاغ (فقط با این مجوز — پیش‌فرض: فقط سرپرست)</label> <!-- v2.19-ABLGH-GATE -->
        <details class="meta roster-perms-wrap"><summary>دسترسی‌های ریز (مجاز/غیرمجاز — فقط سرپرست)</summary>${PERM_CATALOG.map(p => '<label><input type="checkbox" class="roster-perm" value="' + p.key + '"' + (permEffective(r, p.key) ? ' checked' : '') + '> ' + esc(p.title) + '</label>').join(' ')}</details> <!-- v2.20-DEPT-PERMS -->""")
# ---- 37. roster dropdown: show the department next to the role ----
rep(T, """      sel.innerHTML = admin.roster.map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + ' — ' + esc((roleById(r.roleId || 'role-op') || {}).name || '') + (r.test ? ' (تستی)' : '') + (r.disabled ? ' (غیرفعال)' : '') + '</option>').join('');""",
       """      sel.innerHTML = admin.roster.map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + ' — ' + esc((roleById(r.roleId || 'role-op') || {}).name || '') + (r.departmentId && departmentById(r.departmentId) ? ' • ' + esc(departmentById(r.departmentId).name) : '') + (r.test ? ' (تستی)' : '') + (r.disabled ? ' (غیرفعال)' : '') + '</option>').join('');""")

print('--- part 4 done (settings UI + roster row) ---')

# ================= Template: saveRosterEntry + unlock =================
# ---- 38. saveRosterEntry: read department + perms from the row ----
rep(T, "  const responsibilities = (roleId === 'role-sw' || roleId === 'role-net') ? Array.from(row.querySelectorAll('.roster-resp:checked')).map(c => c.value) : []; /*v2.7: multi-select responsibilities */",
       "  const responsibilities = (roleId === 'role-sw' || roleId === 'role-net') ? Array.from(row.querySelectorAll('.roster-resp:checked')).map(c => c.value) : []; /*v2.7: multi-select responsibilities */\n"
       "  const deptId = (row.querySelector('.roster-dept') ? row.querySelector('.roster-dept').value : (entry.departmentId || '')); /* v2.20-DEPT */\n"
       "  const permChecked = Array.from(row.querySelectorAll('.roster-perm:checked')).map(c => c.value); /* v2.20-DEPT-PERMS */\n"
       "  const permDeny = [], permGrant = [];\n"
       "  for (const k of ['servers.manage', 'tickets.manage']) { if (permChecked.indexOf(k) < 0) permDeny.push(k); } /* default allowed — unchecked means deny */\n"
       "  if (permChecked.indexOf('projects.create') >= 0) { if (roleId === 'role-sw' || roleId === 'role-guest') permGrant.push('projects.create'); } /* grant for a role without the default */\n"
       "  else if (roleId === 'role-op' || roleId === 'role-net') { permDeny.push('projects.create'); } /* deny for a role with the default */")
rep(T, '  entry.allowAblagh = allowAblagh; /* v2.19-ABLGH-GATE */',
       '  entry.allowAblagh = allowAblagh; /* v2.19-ABLGH-GATE */\n'
       '  entry.departmentId = deptId; /* v2.20-DEPT */\n'
       '  entry.permGrant = permGrant; entry.permDeny = permDeny; /* v2.20-DEPT-PERMS */')
# ---- 39. logChange before/after: department + perms ----
rep(T, "+ ((entry.roleId === 'role-sw') ? ' • سرورها: ' + ((entry.serverScope || []).length ? (entry.serverScope || []).length + ' سرور انتخاب‌شده' : 'همه') : '');",
       "+ ((entry.roleId === 'role-sw') ? ' • سرورها: ' + ((entry.serverScope || []).length ? (entry.serverScope || []).length + ' سرور انتخاب‌شده' : 'همه') : '') + ' • اداره: ' + ((entry.departmentId && departmentById(entry.departmentId)) ? departmentById(entry.departmentId).name : '—') + ' • دسترسی‌های ریز: ' + permText(entry);")
rep(T, "+ ' • ثبت ابلاغ: ' + (allowAblagh ? 'دارد' : 'ندارد'), { recordId: entry.id });",
       "+ ' • ثبت ابلاغ: ' + (allowAblagh ? 'دارد' : 'ندارد') + ' • اداره: ' + (deptId && departmentById(deptId) ? departmentById(deptId).name : '—') + ' • دسترسی‌های ریز: ' + permText({ roleId: roleId, permGrant: permGrant, permDeny: permDeny }), { recordId: entry.id });")
# ---- 40. unlock: per-person perms travel with the session (like allowAblagh) ----
rep(T, "      this.allowAblagh = true; /* v2.19-ABLGH-GATE: the supervisor always may register an ابلاغ */",
       "      this.allowAblagh = true; /* v2.19-ABLGH-GATE: the supervisor always may register an ابلاغ */\n      this.permGrant = []; this.permDeny = []; /* v2.20-DEPT-PERMS: the supervisor bypasses per-person perms */")
rep(T, "      this.allowAblagh = !!(opts.allowAblagh || (_entry && _entry.allowAblagh)); /* v2.19-ABLGH-GATE: supervisor-granted ابلاغ registration permission, read from the roster entry like scopes */",
       "      this.allowAblagh = !!(opts.allowAblagh || (_entry && _entry.allowAblagh)); /* v2.19-ABLGH-GATE: supervisor-granted ابلاغ registration permission, read from the roster entry like scopes */\n      this.permGrant = (_entry && _entry.permGrant) || []; /* v2.20-DEPT-PERMS: fine-grained permissions, read from the roster entry like scopes */\n      this.permDeny = (_entry && _entry.permDeny) || [];")
# ---- 41. client mirrors of the per-person permissions (after canAblagh) ----
rep(T, "function canAblagh() { try { return admin.level === 'sup' || !!admin.allowAblagh; } catch (e) { return false; } }",
       "function canAblagh() { try { return admin.level === 'sup' || !!admin.allowAblagh; } catch (e) { return false; } }\n"
       "/* ---- v2.20-DEPT-PERMS: آینه سمت کاربر دسترسی‌های ریز ---- */\n"
       "// Client mirrors of the per-person permissions: the buttons are gated\n"
       "// here for clarity, but the server rejects the write either way — the\n"
       "// mirror never grants anything the server would refuse.\n"
       "function canManageServers() { try { return admin.level === 'sup' || ((admin.permDeny || []).indexOf('servers.manage') < 0); } catch (e) { return false; } }\n"
       "function canManageTickets() { try { return admin.level === 'sup' || ((admin.permDeny || []).indexOf('tickets.manage') < 0); } catch (e) { return false; } }\n"
       "/* v2.20-DEPT-PERMS: canCreateProject lives with the Mizito helpers below (single definition) — the duplicate here was removed (it lost to the later definition). */") # (part 7 fix: item 41 used to insert canCreateProject here and F1a removed it, so a re-run re-inserted the whole block — the insert now matches the final state)
# ---- 42. entry-point gates: ticket / project / server create+edit ----
rep(T, "document.getElementById('ticketAddBtn').onclick = () => requireAdmin('ثبت تیکت', () => { resetTicketForm(); document.getElementById('ticketDrawerTitle').textContent = 'تیکت تازه'; openDrawer('ticketDrawer'); }, 'op');",
       "document.getElementById('ticketAddBtn').onclick = () => { if (!canManageTickets()) { toast('مدیریت تیکت‌ها برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('ثبت تیکت', () => { resetTicketForm(); document.getElementById('ticketDrawerTitle').textContent = 'تیکت تازه'; openDrawer('ticketDrawer'); }, 'op'); }; /* v2.20-DEPT-PERMS */")
rep(T, "document.getElementById('mzProjectAddBtn').onclick = () => requireAdmin('پروژه تازه', () => openProjectDrawer(null), 'op');",
       "document.getElementById('mzProjectAddBtn').onclick = () => { if (!canCreateProject()) { toast('ساخت پروژه تازه برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('پروژه تازه', () => openProjectDrawer(null), 'op'); }; /* v2.20-DEPT-PERMS */")
rep(T, "document.getElementById('serverAddBtn').onclick = () => requireAdmin('ثبت سرور/سامانه', () => { openServerForm(null); }, 'op');",
       "document.getElementById('serverAddBtn').onclick = () => { if (!canManageServers()) { toast('مدیریت سرورها و سامانه‌ها برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('ثبت سرور/سامانه', () => { openServerForm(null); }, 'op'); }; /* v2.20-DEPT-PERMS */")
rep(T, "document.getElementById('serverDetailEditBtn').onclick = () => requireAdmin('ویرایش سرور/سامانه', () => { closeDrawers(); openServerForm(currentServerId); }, 'op');",
       "document.getElementById('serverDetailEditBtn').onclick = () => { if (!canManageServers()) { toast('مدیریت سرورها و سامانه‌ها برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('ویرایش سرور/سامانه', () => { closeDrawers(); openServerForm(currentServerId); }, 'op'); }; /* v2.20-DEPT-PERMS */")
rep(T, "    if (b.dataset.sact === 'edit') requireAdmin('ویرایش سرور/سامانه', () => { openServerForm(s.id); }, 'op');",
       "    if (b.dataset.sact === 'edit') { if (!canManageServers()) { toast('مدیریت سرورها و سامانه‌ها برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('ویرایش سرور/سامانه', () => { openServerForm(s.id); }, 'op'); } /* v2.20-DEPT-PERMS */")

# ================= Template: item 1 — coordination row =================
# ---- 43. serverCoordinationText helper (before openServerDetail) ----
rep(T, 'function openServerDetail(id) {',
       '/* ---- v2.20-ROLES: هماهنگی سرور/سامانه (آیتم ۱) ---- */\n'
       '// مدیریت سامانه‌ها با کارشناس نرم‌افزار است و سرورها با کارشناس\n'
       '// سخت‌افزار و شبکه هماهنگ و مشترک چک می‌شوند. نام‌ها از roster خوانده\n'
       '// می‌شوند و هر دو نقش این ردیف را در کارت سرور/سامانه می‌بینند.\n'
       'function serverCoordinationText(s) {\n'
       "  const sw = (admin.roster || []).filter(r => r.roleId === 'role-sw' && !r.disabled).map(r => r.name);\n"
       "  const net = (admin.roster || []).filter(r => r.roleId === 'role-net' && !r.disabled).map(r => r.name);\n"
       "  const swTx = sw.length ? ' (' + sw.join('، ') + ')' : ' (تعیین نشده)';\n"
       "  const netTx = net.length ? ' (' + net.join('، ') + ')' : ' (تعیین نشده)';\n"
       "  if (s.kind === 'system') return 'مدیریت سامانه: کارشناس نرم‌افزار' + swTx;\n"
       "  return 'هماهنگی مشترک: کارشناس نرم‌افزار' + swTx + ' + کارشناس سخت‌افزار و شبکه' + netTx;\n"
       '}\n'
       'function openServerDetail(id) {')
# ---- 44. coordination row in the server/system card (after «مسئول») ----
rep(T, "    + '<dt>مسئول</dt><dd>' + esc(s.ownerName || '—') + '</dd>'",
       "    + '<dt>مسئول</dt><dd>' + esc(s.ownerName || '—') + '</dd>'\n    + '<dt>هماهنگی</dt><dd>' + esc(serverCoordinationText(s)) + '</dd>' /* v2.20-ROLES */")

# ---- 45. pilot roster rebuild: experts start in their department ----
rep(T, "    const entry = { id: p.username, name: p.name, salt, hash, mustChange: false, username: p.username, roleId: p.roleId,\n      scopes: (p.roleId === 'role-admin' || p.roleId === 'role-guest') ? [] : units.slice(), responsibilities: [] };",
       "    const entry = { id: p.username, name: p.name, salt, hash, mustChange: false, username: p.username, roleId: p.roleId,\n      scopes: (p.roleId === 'role-admin' || p.roleId === 'role-guest') ? [] : units.slice(), responsibilities: [],\n      departmentId: p.roleId === 'role-net' ? 'dept-hw-net' : (p.roleId === 'role-sw' ? 'dept-sw' : '') }; /* v2.20-DEPT: pilot experts start in their department */")

# ================= run-v2.sh =================
# ---- 46. test-server seed: departments start empty so the client seed applies ----
rep(RUN, ' "posts": [], "roles": [], "ticketCategories": [],',
       ' "posts": [], "roles": [], "departments": [], "ticketCategories": [],')
# ---- 47. v220 driver block (after v219) ----
rep(RUN, '''  # v2.19: ablagh registration gate — supervisor only, grantable in
  # settings («ثبت ابلاغ»); the form and POST /api/ablagh check it too.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v219 check-v219.js "$DRIVER/profile-v219" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"''',
       '''  # v2.19: ablagh registration gate — supervisor only, grantable in
  # settings («ثبت ابلاغ»); the form and POST /api/ablagh check it too.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v219 check-v219.js "$DRIVER/profile-v219" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.20: departments + fine-grained per-person permissions, roster card
  # rename («کارشناسان و راهبرها»), server/system coordination row.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v220 check-v220.js "$DRIVER/profile-v220" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"''')

# ================= driver version asserts: v2.19 -> v2.20 =================
# Only lines that assert the footer/sidebar/built version (indexOf('v2.19')).
# Comments, file names, profile names and historical markers stay untouched.
def bump_driver_version():
    import glob
    for path in sorted(glob.glob('driver/check-*.js') + glob.glob('driver/visual-*.js')):
        with open(path, encoding='utf-8') as f:
            lines = f.read().split('\n')
        changed = False
        out = []
        for ln in lines:
            if "indexOf('v2.19')" in ln:
                ln = ln.replace('v2.19', 'v2.20')
                changed = True
            out.append(ln)
        if changed:
            with open(path, 'w', encoding='utf-8') as f:
                f.write('\n'.join(out))
            print(f'OK: version asserts bumped: {path}')

bump_driver_version()
print('--- v2.20 patch applied ---')

# ================= FIX-UP (found by the v220 driver run) =================
# ---- F1. canCreateProject was defined TWICE: the patch added a perm-aware
# copy after canAblagh (line ~4450), but the older Mizito definition
# (line ~6303, role-based only) comes LATER in the file, so the later one
# wins at runtime and a granted role-sw still got false. The fix merges
# the permission logic INTO the single surviving definition and removes
# the duplicate. (Integration review, item 12: one definition, not two.)
# ---- F1a. remove the duplicate after canAblagh ----
rep(T, "function canCreateProject() { try { if (admin.level === 'sup') return true; const d = (admin.permDeny || []).indexOf('projects.create') >= 0; const g = (admin.permGrant || []).indexOf('projects.create') >= 0; const def = admin.roleId === 'role-op' || admin.roleId === 'role-net'; return (def && !d) || g; } catch (e) { return false; } }",
       "/* v2.20-DEPT-PERMS: canCreateProject lives with the Mizito helpers below (single definition) — the duplicate here was removed (it lost to the later definition). */")
# ---- F1b. the surviving definition gains the per-person permission ----
rep(T, "function canCreateProject() {\n  if (admin.levelRank(admin.level) >= 2) return true;\n  const rid = admin.roleId || '';\n  return rid === 'role-op' || rid === 'role-net';\n}",
       "function canCreateProject() {\n  try { /* v2.20-DEPT-PERMS: the per-person projects.create grant/deny joins the role default (op/net may, sw/guest may not) */\n    if (admin.levelRank(admin.level) >= 2) return true;\n    const d = (admin.permDeny || []).indexOf('projects.create') >= 0;\n    const g = (admin.permGrant || []).indexOf('projects.create') >= 0;\n    const rid = admin.roleId || '';\n    const def = rid === 'role-op' || rid === 'role-net';\n    return (def && !d) || g;\n  } catch (e) { return false; }\n}")
# ---- F2. whole-state POST never saved departments: handleStatePost has an
# explicit orEmpty + assignment line per collection, and departments was
# missing from both (the client sent it, the server parsed it into
# stateRequest, then dropped it). The driver caught it (V220-16/39/42).
# ---- F2a. orEmpty ----
rep(G, "\treq.TaskTemplates = orEmpty(req.TaskTemplates) /*v2.4: Mizito — task templates*/",
       "\treq.TaskTemplates = orEmpty(req.TaskTemplates) /*v2.4: Mizito — task templates*/\n\treq.Departments = orEmpty(req.Departments) /*v2.20-DEPT*/")
# ---- F2b. assignment ----
rep(G, "\ts.state.TaskTemplates = req.TaskTemplates /*v2.4: Mizito — task templates*/",
       "\ts.state.TaskTemplates = req.TaskTemplates /*v2.4: Mizito — task templates*/\n\ts.state.Departments = req.Departments /*v2.20-DEPT*/")
# ---- F2c. non-supervisor whole-state POST must not overwrite departments
# (supOnlyCollection) — server wins, next to the roles line. ----
rep(R, "\t\treq.Roles = s.state.Roles",
       "\t\treq.Roles = s.state.Roles\n\t\treq.Departments = s.state.Departments /*v2.20-DEPT: departments are supervisor-only (supOnlyCollection) — server wins for a non-supervisor save*/")
# ---- F3. fresh-machine login: the operator's own PC has no local roster,
# so the grant must travel in the login itself (like allowAblagh).
# ---- F3a. verify-operator response carries the per-person fields ----
rep(G, "json.NewEncoder(w).Encode(map[string]any{\"ok\": true, \"level\": \"op\", \"name\": entry.Name, \"mustChange\": entry.MustChange, \"token\": tok, \"roleId\": entry.RoleID, \"scopes\": entry.Scopes, \"serverScope\": entry.ServerScope, \"accountId\": entry.ID, \"allowKeyEdit\": entry.AllowKeyEdit, \"allowAblagh\": entry.AllowAblagh}) /* v2.19-ABLGH-GATE: fresh clients learn the grant at login, like allowKeyEdit */",
       "json.NewEncoder(w).Encode(map[string]any{\"ok\": true, \"level\": \"op\", \"name\": entry.Name, \"mustChange\": entry.MustChange, \"token\": tok, \"roleId\": entry.RoleID, \"scopes\": entry.Scopes, \"serverScope\": entry.ServerScope, \"accountId\": entry.ID, \"allowKeyEdit\": entry.AllowKeyEdit, \"allowAblagh\": entry.AllowAblagh, \"departmentId\": entry.DepartmentID, \"permGrant\": entry.PermGrant, \"permDeny\": entry.PermDeny}) /* v2.19-ABLGH-GATE: fresh clients learn the grant at login, like allowKeyEdit — v2.20-DEPT: same for departmentId/permGrant/permDeny */")
# ---- F3b. fresh-machine rec construction keeps them (and the two v2.17/
# v2.19 grants, which the same line dropped) ----
rep(T, "      const rec = { id: d.accountId, name: d.name || username, mustChange: !!d.mustChange, username: username, roleId: d.roleId || 'role-op', scopes: Array.isArray(d.scopes) ? d.scopes : [], serverScope: Array.isArray(d.serverScope) ? d.serverScope : [], salt: salt, hash: h };",
       "      const rec = { id: d.accountId, name: d.name || username, mustChange: !!d.mustChange, username: username, roleId: d.roleId || 'role-op', scopes: Array.isArray(d.scopes) ? d.scopes : [], serverScope: Array.isArray(d.serverScope) ? d.serverScope : [], salt: salt, hash: h, departmentId: d.departmentId || '', permGrant: Array.isArray(d.permGrant) ? d.permGrant : [], permDeny: Array.isArray(d.permDeny) ? d.permDeny : [], allowKeyEdit: !!d.allowKeyEdit, allowAblagh: !!d.allowAblagh }; /* v2.20-DEPT: a fresh machine learns department + per-person perms at login, like the v2.17/v2.19 grants */")
# ---- F3c. mergeRoster: carry the roster fields down on sync (local
# branch) — without this a supervisor-side perm change never reaches a
# client that already has the entry. ----
rep(T, "          if (Array.isArray(sr.serverScope)) local.serverScope = sr.serverScope; /*VISUAL-FIX-v2.1 (serverScope): roster pull must carry the scope down, else a fresh operator client never sees the supervisor-set scope */",
       "          if (Array.isArray(sr.serverScope)) local.serverScope = sr.serverScope; /*VISUAL-FIX-v2.1 (serverScope): roster pull must carry the scope down, else a fresh operator client never sees the supervisor-set scope */\n          if (sr.departmentId !== undefined) local.departmentId = sr.departmentId; /* v2.20-DEPT */\n          if (Array.isArray(sr.permGrant)) local.permGrant = sr.permGrant; /* v2.20-DEPT-PERMS */\n          if (Array.isArray(sr.permDeny)) local.permDeny = sr.permDeny;\n          if (sr.allowKeyEdit !== undefined) local.allowKeyEdit = !!sr.allowKeyEdit; /* v2.17-KEY-LOCK: same staleness hole as the perms */\n          if (sr.allowAblagh !== undefined) local.allowAblagh = !!sr.allowAblagh; /* v2.19-ABLGH-GATE: same */\n          if (Array.isArray(sr.responsibilities)) local.responsibilities = sr.responsibilities; /* v2.7 */")
# ---- F3d. mergeRoster: fresh branch builds the fields in ----
rep(T, "        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [], adLinked: !!sr.adLinked, disabled: !!sr.disabled, test: !!sr.test };",
       "        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [], adLinked: !!sr.adLinked, disabled: !!sr.disabled, test: !!sr.test, departmentId: sr.departmentId || '', permGrant: Array.isArray(sr.permGrant) ? sr.permGrant : [], permDeny: Array.isArray(sr.permDeny) ? sr.permDeny : [], allowKeyEdit: !!sr.allowKeyEdit, allowAblagh: !!sr.allowAblagh, responsibilities: Array.isArray(sr.responsibilities) ? sr.responsibilities : [] }; /* v2.20-DEPT: a fresh client learns department + perms from the roster pull */")
# ---- F3e. the sync comparison must see perm/department changes, or the
# merge above never runs for a perms-only change. ----
rep(T, "} else if (JSON.stringify((srvRoster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test })))) {",
       "} else if (JSON.stringify((srvRoster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test, departmentId: r.departmentId || '', permGrant: r.permGrant || [], permDeny: r.permDeny || [], allowKeyEdit: !!r.allowKeyEdit, allowAblagh: !!r.allowAblagh, responsibilities: r.responsibilities || [] }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test, departmentId: r.departmentId || '', permGrant: r.permGrant || [], permDeny: r.permDeny || [], allowKeyEdit: !!r.allowKeyEdit, allowAblagh: !!r.allowAblagh, responsibilities: r.responsibilities || [] })))) { /* v2.20-DEPT: the comparison sees department + perms, or a perms-only change never merges */")

print('--- part 6 done (driver-found fixes) ---')

# ---- PART 7. Bug B (driver run 2: V220-16/39/42): departments never reach
# the server through the CLIENT, although the server saves them fine
# (curl whole-state POST proved it) and the server records-POST path is
# already tested green (TestDepartmentsSupOnlyWrite).
# Root cause, found with a fetch-tracing probe (probe-v220-save.js): the
# department-add save goes through v2RecordSave first; it POSTs /api/records
# with the 261-record first-save diff and returns true, so _saveOnce returns
# early and the whole-state POST (the only body that carried departments)
# never runs. Departments were in NEITHER client sync registry: not in
# V2_REC_COLLS (record diff) and not in v2MetaSnapshot (whole-state trigger,
# the accessTypes/userStatuses pattern), so no save ever carried them.
# Fix — departments join roles in the record-sync path (roles are the
# precedent: a sup-only reference collection synced per-record):
#   7a. V2_COLLS accessor (the 30s pull applies records through it; without
#       it v2ApplyRecordToGlobals('departments', ...) is a no-op).
#   7b. V2_REC_COLLS membership (the diff sends new/changed/deleted
#       departments; the sup-only write gate already 403s a non-sup batch,
#       and the client then falls back to whole-state).
#   7c. Guest read parity in recordCollectionAllowed: guests DO get
#       departments from GET /api/state (filterStateForView only empties
#       the listed collections; roles + departments pass through), so the
#       records pull must include them too — otherwise a guest client's
#       snapshot lacks departments and its diff would re-send them as new
#       records on every save (403 + fallback noise).
#   7d. Go test: guest + operator pulls see departments; guest write 403s.
# ----
rep(T, "  roles:          { get: function () { return roles; },          set: function (v) { roles = (v || []).map(normalizeRole); } }, /* V8-v2.4.4: normalize roles on set (IDB restore) */",
       "  roles:          { get: function () { return roles; },          set: function (v) { roles = (v || []).map(normalizeRole); } }, /* V8-v2.4.4: normalize roles on set (IDB restore) */\n  departments:    { get: function () { return departments; },    set: function (v) { departments = (v || []).map(normalizeDepartment); } }, /* v2.20-DEPT: record-sync accessor — the 30s pull applies records through V2_COLLS; without it a department change made on another machine never lands (Bug B) */")
rep(T, "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','ablaghs','projects','tasks','taskTemplates','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash'];",
       "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','ablaghs','projects','tasks','taskTemplates','servers','netEquip','posts','roles','departments','ticketCategories','cannedReplies','loginLog','accessReviews','trash']; /*v2.20-DEPT: departments sync per-record like roles (sup-only write) — the whole-state POST is skipped whenever the record diff has items, so a collection outside this list never reaches the server (Bug B, driver V220-16/39/42) */")
rep(R, "\t\tcase \"projects\", \"tasks\", \"taskTemplates\", \"users\", \"roles\":\n\t\t\treturn true",
       "\t\tcase \"projects\", \"tasks\", \"taskTemplates\", \"users\", \"roles\", \"departments\": /*v2.20-DEPT: guests read departments like roles (GET /api/state already passes them through) */\n\t\t\treturn true")
rep(R, "\t\t\tcase \"projects\", \"tasks\", \"taskTemplates\", \"users\", \"roles\":\n\t\t\t\treturn true",
       "\t\t\tcase \"projects\", \"tasks\", \"taskTemplates\", \"users\", \"roles\", \"departments\": /*v2.20-DEPT: cleared marker parity with the read case above */\n\t\t\t\treturn true")
rep(R, "\t\t// الگوهای وظیفه، کاربران، نقش‌ها و singletonها جز",
       "\t\t// الگوهای وظیفه، کاربران، نقش‌ها، اداره‌ها و singletonها جز")

def append_once(path, marker, text):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if marker in t:
        print(f'SKIP (already applied): {path}: {marker[:60]!r}')
        return
    with open(path, 'a', encoding='utf-8') as f:
        f.write(text)
    print(f'OK (appended): {path}: {marker[:60]!r}')

append_once('work/departments_test.go', 'func TestDepartmentsRecordSyncGuestRead',
'''
// تست همگام‌سازی رکوردی اداره‌ها + خواندن مهمان (باگ B بخش ۷).
// Test: departments sync per-record like roles, and guests can read them
// (recordCollectionAllowed parity with GET /api/state, which already passes
// departments through to guests) but cannot write them.
func TestDepartmentsRecordSyncGuestRead(t *testing.T) {
\ts := newStoreServer(t)
\tdeptTestRoster(s)
\ts.adminTokens["test-guest"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-guest"}
\tdepts := []map[string]any{
\t\t{"collection": "departments", "id": "dept-hw-net", "data": json.RawMessage(`{"id":"dept-hw-net","name":"اداره سخت‌افزار و شبکه","parentId":""}`), "baseVersion": 0},
\t\t{"collection": "departments", "id": "dept-sw", "data": json.RawMessage(`{"id":"dept-sw","name":"اداره نرم‌افزار","parentId":""}`), "baseVersion": 0},
\t}
\tif rec := deptTestRecordsPost(t, s, "test-sup-token", depts); rec.Code != 200 {
\t\tt.Fatalf("sup departments records POST: %d %s", rec.Code, rec.Body.String())
\t}
\tpull := func(token string) []recordSyncItem {
\t\tt.Helper()
\t\treq := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token="+token, nil)
\t\treq.RemoteAddr = "127.0.0.1:1234"
\t\tw := httptest.NewRecorder()
\t\ts.handleRecordsGet(w, req)
\t\tif w.Code != 200 {
\t\t\tt.Fatalf("records GET (%s): %d %s", token, w.Code, w.Body.String())
\t\t}
\t\tvar got struct {
\t\t\tRecords []recordSyncItem `json:"records"`
\t\t}
\t\tif err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
\t\t\tt.Fatal(err)
\t\t}
\t\treturn got.Records
\t}
\tseen := func(recs []recordSyncItem) int {
\t\tn := 0
\t\tfor _, r := range recs {
\t\t\tif r.Collection == "departments" {
\t\t\t\tn++
\t\t\t}
\t\t}
\t\treturn n
\t}
\tif n := seen(pull("test-sup-token")); n != 2 {
\t\tt.Fatalf("sup pull: want 2 departments, got %d", n)
\t}
\tif n := seen(pull("test-op-sw1")); n != 2 {
\t\tt.Fatalf("operator pull: want 2 departments, got %d", n)
\t}
\tif n := seen(pull("test-guest")); n != 2 {
\t\tt.Fatalf("guest pull: want 2 departments, got %d", n)
\t}
\t// A guest write is refused like any other non-supervisor write.
\tif rec := deptTestRecordsPost(t, s, "test-guest", depts[:1]); rec.Code != http.StatusForbidden {
\t\tt.Fatalf("guest departments write: want 403, got %d %s", rec.Code, rec.Body.String())
\t}
}
''')

print('--- part 7 done (Bug B: departments record sync) ---')
