// roles.go — v2: server-side role filtering for state reads/writes
// (SEC-v2, role×view matrix) + merge-on-write for filtered clients.
//
// Roles (from the roster entry's RoleID, carried on the session token):
//
//	sup / role-sup / role-admin : everything, exactly as before.
//	role-op  (راهبر)            : everything except trash + history.
//	role-net (کارشناس شبکه)     : everything except trash + history,
//	                               but tickets are restricted to the ones
//	                               assigned to the caller (assigneeId ==
//	                               the caller's roster id).
//	role-sw  (کارشناس نرم‌افزار): only servers + own tickets + the
//	                               minimal reference data those two views
//	                               need to render (users without national
//	                               IDs, ticketCategories, roles,
//	                               accessTypes, userStatuses,
//	                               cannedReplies, entries, lessons, stats,
//	                               quizResults). Empty for sw: trash,
//	                               history, netEquip, bookOverrides,
//	                               deliveries, posts, loginLog,
//	                               accessReviews. Servers are further
//	                               limited to the roster entry's
//	                               serverScope (empty = all servers).
//	Mizito (v2.3): projects/tasks are filtered per record.
//	  sup: everything. role-op / role-net: a project is visible when
//	  its units intersect the caller's covered units (roster Scopes;
//	  empty scope = all units), or the caller is a member, or a task of
//	  that project is assigned to them; a task is visible when its
//	  project is visible or it is assigned to them. role-sw has no unit
//	  rule: only membership / own tasks. Projects name members by USER
//	  id and tasks name assignees by USER id; the caller's user id is
//	  resolved by name (roster name == user firstName+lastName — every
//	  pilot roster name exists as a user). Creating a project is
//	  role-op/role-net only (role-sw sees only projects it is a member
//	  of); deleting a project/task record is supervisor-only — the
//	  persistence principle: a mistaken record goes to the bin only via
//	  the supervisor, everything else takes a final (archived) status.
//	role-guest (مهمان، v2.4 B7): the most restricted view — only the
//	  projects they are a member of (or have a task in), only their own
//	  tasks, task templates, users (no national IDs) and roles; only
//	  their own tasks are writable (reporting on a task), nothing else.
//	(no RoleID — legacy entries): treated as role-op (the historical
//	                               operator behaviour).
//	unknown RoleID              : most restrictive view (role-sw).
//
// National IDs are supervisor-only in every read: users/deliveries
// records have their nationalId (and deliveries items' benNid) stripped
// for any non-supervisor role.
//
// Writes: a filtered client does not HAVE the forbidden collections or
// the national IDs, so a naive whole-state save would wipe them. POST
// /api/state therefore merges on write for non-supervisor callers:
// forbidden collections are taken from the server (trash/history are
// unioned by id so a client's own newly-created trash/history rows are
// kept; netEquip/bookOverrides/restricted sets are server-wins),
// tickets are merged per-assignee (server rows assigned to someone else
// stay untouched; the client's rows win only for its own tickets),
// servers are merged per-scope (out-of-scope server rows stay untouched),
// national IDs of existing records are re-injected from the server, and
// cleared markers for forbidden collections are dropped. POST
// /api/records rejects a batch containing a forbidden collection — or a
// ticket/server record outside the caller's view — with 403 (whole
// batch); the client falls back to a whole-state POST, which converges
// through the merge above — see the notes in security-server-notes.md.
package main

import (
	"bytes"
	"encoding/json"
	"reflect"
	"sort"
	"strings"
	"time"
)

// roleView is what one role may see (and, for writes, may change).
type roleView struct {
	full          bool // supervisor-equivalent: no filtering at all
	trash         bool
	history       bool
	netEquip      bool
	bookOverrides bool
	book          bool // v2.30-BOOK (item 10): may read the book (lessons) — technical roles + sup/admin only
	nationalID    bool
	// restrictedSets is the role-sw collection set: deliveries, posts,
	// loginLog and accessReviews are also empty (in addition to trash,
	// history, netEquip, bookOverrides above).
	restrictedSets bool
	// ticketsMineOnly (role-net, role-sw): only tickets whose
	// assigneeId is the caller's own roster id — or whose requesterId
	// is the caller (v2.52-TICKET-FILER, item 20) — are visible/writable.
	ticketsMineOnly bool
	// employee (role-emp, v2.40-PORTALMERGE): the employee view — only
	// the employee's own tickets (by requesterId) and own tasks.
	employee bool
	// ticketsRequesterOnly (role-emp): only tickets whose requesterId
	// is the caller's own user id are visible/writable.
	ticketsRequesterOnly bool
	// serversScoped (role-sw): only servers listed in the caller's
	// roster serverScope are visible/writable. An empty scope means
	// all servers.
	serversScoped bool
	// Identity of the caller, from the session token ("" for sup and
	// for bootstrap callers without a token).
	operatorID  string
	serverScope []string
	// roleID + effective AD permissions (v2.32-ADACCESS, plan §2(د)):
	// resolved in requestView from the token's RoleID and the AD
	// settings tables. full views get every tick.
	roleID       string
	adPerms      map[string]bool
	adFieldPerms map[string]bool
	// guest (role-guest, v2.4 B7): the most restricted view — only the
	// guest's own tasks are writable, and only projects they belong to
	// (or have a task in) are visible.
	guest bool
	// projectsScoped (role-op, role-net, role-sw): Mizito per-record
	// scoping is active. projectsByUnits (role-op, role-net): a project
	// is visible when its units intersect operatorScopes.
	projectsScoped  bool
	projectsByUnits bool
	// operatorScopes: covered unit names from the caller's roster entry.
	// v2.17-COVERAGE-SCOPE: empty means no coverage for the client-side
	// unit lists; the server-side Mizito project rule still treats empty
	// as all (unchanged — projects are membership-gated, not unit-gated).
	// operatorName: the roster name, used to resolve the caller's user
	// record for Mizito membership/assignment.
	operatorScopes []string
	operatorName   string
	// allowKeyEdit (v2.17-KEY-LOCK): the supervisor granted this operator
	// permission to change key identity/ابلاغ fields on existing users.
	allowKeyEdit bool
	// allowAblagh (v2.19-ABLGH-GATE): the supervisor granted this operator
	// permission to register an ابلاغ (AI ablagh.create + POST /api/ablagh).
	allowAblagh bool
	// permServersManage / permTicketsManage / permProjectsCreate
	// (v2.20-DEPT-PERMS): fine-grained per-person permissions from the
	// roster entry (PermGrant/PermDeny). servers/tickets manage default
	// to true for operator roles (a deny removes them); projects.create
	// defaults to the role rule (op/net yes, sw no) and a grant adds it.
	permServersManage  bool
	permTicketsManage  bool
	permProjectsCreate bool
}

// نمای کامل (سرپرست/مدیر: همه‌چیز).
// Full view (supervisor/manager: everything).
func fullView() roleView {
	return roleView{full: true, book: true, trash: true, history: true, netEquip: true, bookOverrides: true, nationalID: true, permServersManage: true, permTicketsManage: true, permProjectsCreate: true} /* v2.20-DEPT-PERMS */
}

// swView is the most restrictive view (role-sw and unknown roles).
func swView() roleView {
	return roleView{trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,
		restrictedSets: true, ticketsMineOnly: true, serversScoped: true, projectsScoped: true}
}

// guestView is the most restricted view (role-guest, v2.4 B7): a guest
// sees only the projects they are a member of (or have an assigned task
// in), only their own tasks, task templates, users (without national
// IDs) and roles — and may only report on (update) their own tasks.
// Everything else is closed, and nothing is writable except own tasks.
func guestView() roleView {
	return roleView{guest: true, trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,
		restrictedSets: true, ticketsMineOnly: true, serversScoped: true, projectsScoped: true}
}

// نمای کارمند (محدودترین نما بعد از مهمان: فقط تیکت‌های خودش و وظیفه‌های خودش).
// Employee view (most restricted after guest: only their own tickets —
// by requesterId — and their own tasks; no servers, no reference data).
func employeeView() roleView {
	return roleView{employee: true, trash: false, history: false, netEquip: false, bookOverrides: false, nationalID: false,
		restrictedSets: true, ticketsRequesterOnly: true, projectsScoped: true}
}

// نمای اپراتور (محدود: بدون سطل/تاریخچه، پروژه‌ها محدود).
// Operator view (restricted: no trash/history, scoped projects).
func opView() roleView {
	return roleView{trash: false, history: false, netEquip: true, bookOverrides: true, book: true, nationalID: false, projectsScoped: true, projectsByUnits: true} /* v2.30-BOOK (item 10) */
}

// نمای نقش از روی سطح نشست و roleID.
// Role view from session level and roleID.
func viewForRole(level, roleID string) roleView {
	if level == "sup" {
		return fullView()
	}
	switch roleID {
	case "role-admin", "role-sup":
		return fullView()
	case "role-op":
		return opView()
	case "role-sw":
		return swView()
	case "role-guest": /*v2.4: B7 — مهمان، محدودترین نما*/
		return guestView()
	case "role-emp": /*v2.40-PORTALMERGE: کارمند — نمای کارمند داخل سامانه*/
		return employeeView()
	case "role-net":
		v := opView()
		v.ticketsMineOnly = true
		return v
	case "":
		// Legacy roster entries without a RoleID: historical operator.
		return opView()
	default:
		// Unknown role: safest interpretation — most restrictive view.
		return swView()
	}
}

// requestView resolves the caller's view from a session token. An invalid
// or absent token falls back to the full view: the caller can only reach
// this point on the first-run bootstrap (no supervisor yet), where reads
// are open by design and there is nothing to hide yet.
func (s *server) requestView(tok, ip string) roleView {
	if tok != "" {
		if t, ok := s.adminTokenValid(tok, "session", ip); ok {
			v := viewForRole(t.Level, t.RoleID)
			v.operatorID = t.OperatorID
			v.roleID = t.RoleID /*v2.32-ADACCESS*/
			if v.full {
				v.adPerms = map[string]bool{}
				for _, d := range adActionPermCatalog {
					v.adPerms[d.Key] = true
				}
				v.adFieldPerms = map[string]bool{}
				for _, d := range adFieldPermCatalog {
					v.adFieldPerms[d.Key] = true
				}
			} else {
				v.adPerms = adEffectiveRolePerms(s.admin.AD.ADRolePerms, t.RoleID, adActionPermCatalog, nil)
				v.adFieldPerms = adEffectiveRolePerms(s.admin.AD.ADFieldPerms, t.RoleID, adFieldPermCatalog, adDefaultFieldPerms())
			}
			v.serverScope = t.ServerScope
			for _, e := range s.admin.Roster { /*v2.3: Mizito scopes + name*/
				if e.ID == t.OperatorID {
					v.operatorScopes = e.Scopes
					v.allowKeyEdit = e.AllowKeyEdit
					v.allowAblagh = e.AllowAblagh                                    /* v2.19-ABLGH-GATE */
					v.permServersManage = !hasPermKey(e.PermDeny, permServersManage) /* v2.20-DEPT-PERMS */
					v.permTicketsManage = !hasPermKey(e.PermDeny, permTicketsManage)
					v.permProjectsCreate = (v.projectsByUnits && !hasPermKey(e.PermDeny, permProjectsCreate)) || hasPermKey(e.PermGrant, permProjectsCreate)
					v.operatorName = e.Name
					break
				}
			}
			return v
		}
	}
	return fullView()
}

// v2.20-DEPT-PERMS: the fine-grained per-person permission catalog.
// servers.manage / tickets.manage default to allowed for operator roles
// (a deny removes them); projects.create defaults to the role rule
// (op/net yes, sw no) and a grant adds it. ablagh.create / key.edit
// stay separate booleans (allowAblagh / allowKeyEdit) and are NOT in
// this list — one source of truth per capability.
const (
	permServersManage  = "servers.manage"
	permTicketsManage  = "tickets.manage"
	permProjectsCreate = "projects.create"
)

func validPermKey(k string) bool {
	return k == permServersManage || k == permTicketsManage || k == permProjectsCreate
}

func hasPermKey(list []string, key string) bool {
	for _, k := range list {
		if k == key {
			return true
		}
	}
	return false
}

// supOnlyCollection reports whether a reference collection is readable
// by every role but writable only by the supervisor (roles,
// departments). v2.20-DEPT: departments join roles here — one shared
// rule, not a second inline special case (integration review, item 12).
// v2.24-REFGATE: the remaining reference collections join them — the
// v2.24 audit proved an operator could rewrite ticket categories,
// access types, user statuses and canned replies through /api/records
// (recordWriteCollectionAllowed fell through to the permissive
// default) and through whole-state POST (mergeStatePostForView never
// re-injected them). Reference data is readable by all roles,
// writable by sup only.
func supOnlyCollection(coll string) bool {
	return coll == "roles" || coll == "departments" ||
		coll == "ticketCategories" || coll == "accessTypes" ||
		coll == "userStatuses" || coll == "cannedReplies" ||
		coll == "employmentTypes" /* v2.30-EMPTYPE */ ||
		// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت + گروه‌های تحویل/انواع تجهیز/تگ‌ها هم فقط-سرپرست‌اند (ممیزی دست سرپرست، شکاف ۱) — ویرایشگرهای supOnly در UI فقط پنهان می‌کردند و /api/records برای اپراتور باز بود.
		coll == "ticketPools" || coll == "routingRules" || coll == "absences" ||
		coll == "deliveryGroups" || coll == "netEqTypes" || coll == "assetTags" ||
		coll == "mapPositions" || coll == "sysRefLists" /* v2.36-TOPOMAP/SYSID */ ||
		coll == "orgNamePrefs" /* v2.49-ORGNAME: نام سازمان فقط سرپرست می‌نویسد */ ||
		coll == "orgLogoPrefs" /* v2.50-ORGLOGO: لوگوی سازمان فقط سرپرست می‌نویسد */ ||
		coll == "smtpPrefs" /* v2.57-SMTP: ایمیل سازمانی فقط سرپرست می‌نویسد */ ||
		coll == "smsPrefs" /* v2.59-SMS: پیامک سازمانی فقط سرپرست می‌نویسد */
}

// recordWriteCollectionAllowed reports whether a caller may WRITE
// records of a collection. Reads may be broader than writes: roles
// are readable reference data for every role (the UI renders the role
// picker from them), but only the supervisor may rewrite them — a
// راهبر injecting a role record was the SEC-AUDIT-C2 proof.
// (SEC-AUDIT-C2)
func recordWriteCollectionAllowed(coll, id string, v roleView) bool {
	if v.employee {
		// کارمند فقط تیکت می‌نویسد — گیت رکوردی در recordWriteAllowed
		// آن را به تیکت‌های خودش محدود می‌کند (بدون حذف).
		return coll == "tickets"
	}
	if v.guest {
		// مهمان (B7) فقط وظیفه می‌نویسد — گیت رکوردی در
		// recordWriteAllowed آن را به وظیفه ارجاع‌شده به خودش محدود
		// می‌کند؛ نقش‌ها طبق قانون C2 فقط سرپرست می‌نویسد.
		return coll == "tasks"
	}
	if supOnlyCollection(coll) { /* v2.20-DEPT: roles + departments */
		return v.full
	}
	if coll == "singletons" && (id == "stats" || id == "bookOverrides") {
		// v2.24-REFGATE: reference singletons are supervisor-only on
		// write. Operators READ them (the unit list, the book content)
		// but never write them — units live in stats, book edits are
		// supervisor-only by the book rule. (quizResults stays open:
		// operators submit quiz results.)
		return v.full
	}
	if coll == "cleared" && (supOnlyCollection(id) || id == "stats" || id == "bookOverrides") {
		// v2.24-REFGATE: a cleared marker for reference data is a
		// reference write too — supervisor-only.
		return v.full
	}
	return recordCollectionAllowed(coll, id, v)
}

// mergeUsersKeepServer merges a filtered client's user list into the
// server's on whole-state POST: the client's rows win on conflict
// (legitimate edits apply), but a server user missing from the client
// list is kept — a non-supervisor cannot delete a user by omitting
// them from a whole-state POST. (SEC-AUDIT-C2)
func mergeUsersKeepServer(serverRows, clientRows []json.RawMessage) []json.RawMessage {
	byID := map[string]bool{}
	// v2.11: a client row whose nationalId already belongs to a server
	// row of a different id is dropped — the server record wins, so a
	// whole-state POST can never re-introduce a duplicate nationalId.
	// A client row that IS the same record (same id) is kept.
	serverNIDOwner := map[string]string{}
	for _, raw := range serverRows {
		if nid := userNationalIDOf(raw); nid != "" {
			serverNIDOwner[nid] = recordIDOf(raw)
		}
	}
	clientNIDs := map[string]bool{}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range clientRows {
		byID[recordIDOf(raw)] = true
		if nid := userNationalIDOf(raw); nid != "" {
			if owner, ok := serverNIDOwner[nid]; ok && owner != recordIDOf(raw) {
				continue
			}
			if clientNIDs[nid] {
				continue
			}
			clientNIDs[nid] = true
		}
		out = append(out, raw)
	}
	for _, raw := range serverRows {
		if !byID[recordIDOf(raw)] {
			out = append(out, raw)
		}
	}
	return out
}

// recordCollectionAllowed reports whether a record collection (or the
// "singletons"/"cleared" pseudo-collections, where id is the field or
// collection name) may be read/written by this view. Per-record scoping
// inside an allowed collection (tickets by assignee, servers by scope)
// is handled separately by recordVisibleInView / recordWriteAllowed.
func recordCollectionAllowed(coll, id string, v roleView) bool {
	if v.full {
		return true
	}
	if v.employee {
		// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش، وظیفه‌های خودش،
		// پروژه‌های دارای وظیفه خودش، الگوهای وظیفه، کاربران (شکل تقلیل‌یافته)،
		// نقش‌ها، اداره‌ها و دسته‌بندی تیکت + singletonهای stats/quizResults؛
		// بقیه — سرور، تجهیز، تحویل، ورودی، درس، پست، نوع دسترسی، وضعیت
		// کاربر، پاسخ آماده، سابقه ورود، بازبینی دسترسی، سطل و
		// bookOverrides — بسته‌اند.
		switch coll {
		case "tickets", "tasks", "projects", "taskTemplates", "users", "roles", "departments", "ticketCategories":
			return true
		case "singletons":
			return id != "bookOverrides"
		case "cleared":
			switch id {
			case "tickets", "tasks", "projects", "taskTemplates", "users", "roles", "departments", "ticketCategories", "stats", "quizResults":
				return true
			}
			return false
		}
		return false
	}
	if v.guest {
		// مهمان (B7) فقط این‌ها را می‌خواند: پروژه‌ها، وظیفه‌ها،
		// الگوهای وظیفه، کاربران، نقش‌ها، اداره‌ها و singletonها جز
		// bookOverrides (stats و quizResults) + نشانگر cleared
		// متناظرشان؛ بقیه — تیکت، سرور، تجهیز، تحویل، ورودی، درس،
		// پست، دسته‌بندی، نوع دسترسی، وضعیت کاربر، پاسخ آماده،
		// سابقه ورود، بازبینی دسترسی، سطل و bookOverrides — بسته‌اند.
		switch coll {
		case "projects", "tasks", "taskTemplates", "users", "roles", "departments": /*v2.20-DEPT: guests read departments like roles (GET /api/state already passes them through) */
			return true
		case "singletons":
			return id != "bookOverrides"
		case "cleared":
			switch id {
			case "projects", "tasks", "taskTemplates", "users", "roles", "departments": /*v2.20-DEPT: cleared marker parity with the read case above */
				return true
			}
			return false
		}
		return false
	}
	switch coll {
	case "msgSpaces", "msgMessages": /*v2.7-MSG: پیام‌رسان — never via /api/records; dedicated /api/messenger/* endpoints enforce membership */
		return false
	case "trash":
		return v.trash
	case "netEquip":
		return v.netEquip
	case "lessons": /* v2.30-BOOK (item 10): the book is visible only to technical roles (op/net) and sup/admin */
		return v.book
	case "deliveries", "posts", "loginLog", "accessReviews", "ablaghs": /*v2.7: ابلاغ records — same rule as deliveries*/
		// role-sw reference set: only servers + own tickets + the
		// minimal reference data for those two views.
		return !v.restrictedSets
	case "singletons":
		if id == "bookOverrides" {
			return v.bookOverrides
		}
		return true
	case "cleared":
		// A cleared marker names a collection; it is only meaningful
		// for a collection the caller may see.
		switch id {
		case "trash":
			return v.trash
		case "history":
			return v.history
		case "netEquip":
			return v.netEquip
		case "bookOverrides":
			return v.bookOverrides
		case "deliveries", "posts", "loginLog", "accessReviews", "ablaghs": /*v2.7*/
			return !v.restrictedSets
		case "msgSpaces", "msgMessages": /*v2.7-MSG: cleared markers for messenger collections are meaningless — they never sync */
			return false
		}
		return true
	}
	return true
}

// --- per-record scoping (tickets by assignee, servers by scope) ---

// recordAssigneeID reads a ticket record's assigneeId ("" if absent).
func recordAssigneeID(raw json.RawMessage) string {
	var m struct {
		AssigneeID string `json:"assigneeId"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.AssigneeID
}

// recordRequesterID reads a ticket record's requesterId ("" if absent).
// شناسه درخواست‌کننده تیکت را می‌خواند.
func recordRequesterID(raw json.RawMessage) string {
	var m struct {
		RequesterID string `json:"requesterId"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.RequesterID
}

// --- Mizito (v2.3): per-record project/task visibility ---

// mizitoCtx carries the cross-collection data Mizito visibility needs:
// the project/task lists and the caller's resolved user id.
type mizitoCtx struct {
	projects []json.RawMessage
	tasks    []json.RawMessage
	userID   string
}

type mizitoProject struct {
	ID        string   `json:"id"`
	Units     []string `json:"units"`
	MemberIDs []string `json:"memberIds"`
	Kind      string   `json:"kind"`      /* v2.21-SETUP: "general" or "setup" (server/system rollout) */
	CreatedBy string   `json:"createdBy"` /* v2.21-SETUP: creator roster name — the merge keeps a project the caller just created even when no matching user record exists */
}

type mizitoTask struct {
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	AssigneeID string `json:"assigneeId"`
}

// تبدیل JSON خام به پروژه میزکار.
// Parses raw JSON into a mizito project.
func parseMizitoProject(raw json.RawMessage) mizitoProject {
	var p mizitoProject
	_ = json.Unmarshal(raw, &p)
	return p
}

// v2.21-RESREQ: a routed ticket is filed by one expert for another
// (resource-increase request → hardware expert, setup project → hardware
// expert). Its origin marks it, so the ticket gates below can tell it
// apart from an ordinary ticket assigned to someone else.
func routedTicketOrigin(raw json.RawMessage) bool {
	var m struct {
		Origin string `json:"origin"`
	}
	_ = json.Unmarshal(raw, &m)
	return m.Origin == "resreq" || m.Origin == "setup"
}

// forceProjectKind rewrites the kind field of a raw project record.
func forceProjectKind(raw json.RawMessage, kind string) json.RawMessage {
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return raw
	}
	m["kind"] = kind
	out, err := json.Marshal(m)
	if err != nil {
		return raw
	}
	return out
}

// تبدیل JSON خام به وظیفه میزکار.
// Parses raw JSON into a mizito task.
func parseMizitoTask(raw json.RawMessage) mizitoTask {
	var t mizitoTask
	_ = json.Unmarshal(raw, &t)
	return t
}

// mizitoUserID resolves the caller's user id by name (roster name == user
// firstName+lastName). A caller with no matching user record matches no
// project/task by person — a safe default, never a disclosure.
func mizitoUserID(users []json.RawMessage, fullName string) string {
	fullName = strings.TrimSpace(fullName)
	if fullName == "" {
		return ""
	}
	for _, raw := range users {
		var u struct {
			ID        string `json:"id"`
			FirstName string `json:"firstName"`
			LastName  string `json:"lastName"`
		}
		if json.Unmarshal(raw, &u) != nil {
			continue
		}
		if strings.TrimSpace(u.FirstName+" "+u.LastName) == fullName {
			return u.ID
		}
	}
	return ""
}

// آیا پروژه برای این نما/کاربر دیده می‌شود.
// Whether a project is visible for this view/user.
func mizitoProjectVisible(p mizitoProject, tasks []json.RawMessage, v roleView, userID string) bool {
	if v.full || !v.projectsScoped {
		return true
	}
	if userID != "" {
		for _, m := range p.MemberIDs {
			if m == userID {
				return true
			}
		}
		for _, raw := range tasks {
			t := parseMizitoTask(raw)
			if t.ProjectID == p.ID && t.AssigneeID == userID {
				return true
			}
		}
	}
	if v.projectsByUnits {
		if len(p.Units) == 0 || len(v.operatorScopes) == 0 {
			return true
		}
		for _, u := range p.Units {
			if scopeContains(v.operatorScopes, u) {
				return true
			}
		}
	}
	return false
}

// شناسه پروژه‌های دیده‌شده برای یک نما.
// IDs of the projects visible for a view.
func mizitoVisibleProjectIDs(projects, tasks []json.RawMessage, v roleView, userID string) map[string]bool {
	out := map[string]bool{}
	for _, raw := range projects {
		p := parseMizitoProject(raw)
		if mizitoProjectVisible(p, tasks, v, userID) {
			out[p.ID] = true
		}
	}
	return out
}

// آیا وظیفه برای این نما/کاربر دیده می‌شود (مهمان فقط وظیفه خودش).
// Whether a task is visible for this view/user (guests see only their own tasks).
func mizitoTaskVisible(t mizitoTask, projects, tasks []json.RawMessage, v roleView, userID string) bool {
	if v.full || !v.projectsScoped {
		return true
	}
	if v.guest {
		// مهمان (B7): وظیفه فقط وقتی دیده می‌شود که به خودش ارجاع
		// شده باشد؛ دیده‌شدن پروژه به‌تنهایی کافی نیست.
		return userID != "" && t.AssigneeID == userID
	}
	if userID != "" && t.AssigneeID == userID {
		return true
	}
	for _, raw := range projects {
		p := parseMizitoProject(raw)
		if p.ID == t.ProjectID {
			return mizitoProjectVisible(p, tasks, v, userID)
		}
	}
	return false
}

// mizitoProjectHasOwnTask reports whether the project has a task assigned
// to the given user (the employee's project visibility rule, v2.40-PORTALMERGE).
func mizitoProjectHasOwnTask(p mizitoProject, tasks []json.RawMessage, userID string) bool {
	for _, raw := range tasks {
		t := parseMizitoTask(raw)
		if t.ProjectID == p.ID && t.AssigneeID == userID {
			return true
		}
	}
	return false
}

// recordVisibleInView reports whether one live record of an allowed
// collection is inside the caller's per-record view.
func recordVisibleInView(coll string, raw json.RawMessage, v roleView, mz mizitoCtx) bool {
	if v.full {
		return true
	}
	switch coll {
	case "tickets":
		if v.ticketsRequesterOnly {
			return recordRequesterID(raw) == v.operatorID
		}
		if v.ticketsMineOnly {
			/* v2.52-TICKET-FILER (item 20): the filing expert sees their own
			   ticket too — a resreq they filed names another expert as
			   assignee, so assignee-only hid it from the filer in both
			   views. Guests keep the old rule (their ticket list is
			   emptied in filterState anyway). */
			if !v.guest && recordRequesterID(raw) == v.operatorID {
				return true
			}
			return recordAssigneeID(raw) == v.operatorID
		}
	case "servers":
		if v.employee {
			return false
		}
		if v.serversScoped && len(v.serverScope) > 0 {
			return scopeContains(v.serverScope, recordIDOf(raw))
		}
	case "projects": /*v2.3: Mizito*/
		if v.employee {
			return mizitoProjectHasOwnTask(parseMizitoProject(raw), mz.tasks, v.operatorID)
		}
		if v.projectsScoped {
			return mizitoProjectVisible(parseMizitoProject(raw), mz.tasks, v, mz.userID)
		}
	case "tasks": /*v2.3: Mizito*/
		if v.employee {
			return parseMizitoTask(raw).AssigneeID == v.operatorID
		}
		if v.projectsScoped {
			return mizitoTaskVisible(parseMizitoTask(raw), mz.projects, mz.tasks, v, mz.userID)
		}
	}
	return true
}

// آیا شناسه در فهرست محدوده هست.
// Whether an id is in a scope list.
func scopeContains(scope []string, id string) bool {
	for _, s := range scope {
		if s == id {
			return true
		}
	}
	return false
}

// فقط تیکت‌های ارجاع‌شده به این اپراتور یا ثبت‌شده توسط او.
// Only the tickets assigned to this operator or filed by them
// (v2.52-TICKET-FILER, item 20: a resreq filed by an expert names
// another expert as assignee — assignee-only hid it from the filer).
func filterTicketsMine(rows []json.RawMessage, operatorID string) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(rows))
	for _, raw := range rows {
		if recordAssigneeID(raw) == operatorID || recordRequesterID(raw) == operatorID {
			out = append(out, raw)
		}
	}
	return out
}

// فقط تیکت‌هایی که درخواست‌کننده‌شان این کاربر است.
// Only the tickets requested by this user.
func filterTicketsRequester(rows []json.RawMessage, operatorID string) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(rows))
	for _, raw := range rows {
		if recordRequesterID(raw) == operatorID {
			out = append(out, raw)
		}
	}
	return out
}

// فیلتر سرورها/سامانه‌ها بر اساس محدوده دید.
// Filters servers/systems by view scope.
func filterServersByScope(rows []json.RawMessage, scope []string) []json.RawMessage {
	if len(scope) == 0 {
		return rows
	}
	out := make([]json.RawMessage, 0, len(rows))
	for _, raw := range rows {
		if scopeContains(scope, recordIDOf(raw)) {
			out = append(out, raw)
		}
	}
	return out
}

// mergeTicketsForView merges a filtered client's ticket list into the
// server's on whole-state POST. Server rows assigned to someone else
// stay untouched; the client's rows win only for its own tickets (a
// client row assigned to someone else is ignored and the server row
// stays); a server ticket assigned to the caller but missing from the
// client's list is dropped — the client's list is authoritative for its
// own tickets inside the baseVersion window, so that is a delete, not
// a concurrent reassignment (a concurrent change would have 409'd).
func mergeTicketsForView(serverRows, clientRows []json.RawMessage, v roleView) []json.RawMessage {
	if !v.ticketsMineOnly {
		return clientRows
	}
	serverByID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		serverByID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range serverRows {
		/* v2.52-TICKET-FILER (item 20): a server row the caller filed is
		   theirs too — it must not be kept verbatim, or the client's own
		   (replied/edited) copy would land alongside it as a duplicate. */
		if recordAssigneeID(raw) != v.operatorID && recordRequesterID(raw) != v.operatorID {
			out = append(out, raw)
		}
	}
	for _, raw := range clientRows {
		a := recordAssigneeID(raw)
		/* v2.52-TICKET-FILER (item 20): the filer's own rows win too — a
		   resreq they filed names another expert as assignee, so without
		   this their reply/edit to their own ticket would be dropped. */
		if a != "" && a != v.operatorID && recordRequesterID(raw) != v.operatorID && !routedTicketOrigin(raw) { /* v2.21-RESREQ: a routed ticket may be filed for another expert */
			continue
		}
		if srv, ok := serverByID[recordIDOf(raw)]; ok && recordAssigneeID(srv) != v.operatorID && recordRequesterID(srv) != v.operatorID {
			continue // contested id: server wins
		}
		out = append(out, raw)
	}
	return out
}

// mergeServersForView merges a scope-filtered client's server list into
// the server's on whole-state POST. Out-of-scope server rows stay
// untouched; in-scope rows are replaced by the client's list; a client
// row for a brand-new id (not on the server yet) is allowed through —
// creating a server the caller cannot yet see is a write, not a
// disclosure, and the supervisor adds it to the scope afterwards.
func mergeServersForView(serverRows, clientRows []json.RawMessage, v roleView) []json.RawMessage {
	if !v.serversScoped || len(v.serverScope) == 0 {
		return clientRows
	}
	serverByID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		serverByID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range serverRows {
		if !scopeContains(v.serverScope, recordIDOf(raw)) {
			out = append(out, raw)
		}
	}
	for _, raw := range clientRows {
		id := recordIDOf(raw)
		if _, ok := serverByID[id]; ok && !scopeContains(v.serverScope, id) {
			continue // existing out-of-scope server: server wins
		}
		out = append(out, raw)
	}
	return out
}

// recordWriteAllowed reports whether one record-sync item may be written
// by this view. Collection-level checks come first (via
// recordCollectionAllowed, done by the caller); this adds the
// per-record rules: a ticket whose assignee is someone else, and (for
// role-sw) an existing server outside the caller's scope. A delete
// carries no data, so the server's current copy decides.
// NOTE: findRecordInState returns (data, deleted) — a live record
// returns deleted=false, so "found" is data != nil, not the boolean.
func (s *server) recordWriteAllowed(rec recordSyncItem, v roleView, idx *recordPosIndex) bool {
	/* v2.36-TOPOVIEW-FIX: view-preference records are per-user even for the
	   supervisor — the sup token carries no OperatorID (main.go:1962), so the
	   supervisor owns only the fixed record topoview:supervisor. This must
	   run before the full-view bypass below, or the sup could overwrite
	   anyone's view record (and their own record would never be checked). */
	if rec.Collection == "topoPrefs" && v.full {
		return !rec.Deleted && rec.ID == "topoview:supervisor"
	}
	if v.full {
		return true
	}
	if v.employee {
		// کارمند (v2.40-PORTALMERGE): فقط تیکت‌های خودش؛ ساخت تیکت
		// تازه با requesterId خودش، ویرایش تیکت خودش، بدون حذف.
		if rec.Collection != "tickets" || rec.Deleted {
			return false
		}
		if len(rec.Data) > 0 {
			if r := recordRequesterID(rec.Data); r != "" && r != v.operatorID {
				return false
			}
		}
		if srv, _ := s.findRecordInState("tickets", rec.ID, idx); srv != nil {
			if recordRequesterID(srv) != v.operatorID {
				return false
			}
		}
		return true
	}
	if v.guest {
		// مهمان (B7): فقط به‌روزرسانی وظیفه ارجاع‌شده به خودش؛ ساخت
		// رکورد تازه، حذف، و ساخت/ویرایش پروژه، کاربر، نقش و بقیه
		// مجموعه‌ها ممنوع است (گیت مجموعه‌ای در
		// recordWriteCollectionAllowed بقیه را پیش‌تر رد کرده است).
		if rec.Collection != "tasks" || rec.Deleted {
			return false
		}
		uid := mizitoUserID(s.state.Users, v.operatorName)
		if uid == "" {
			return false
		}
		srv, _ := s.findRecordInState("tasks", rec.ID, idx)
		if srv == nil {
			return false // ساخت وظیفه تازه توسط مهمان ممنوع
		}
		if parseMizitoTask(srv).AssigneeID != uid {
			return false
		}
		if len(rec.Data) > 0 {
			// وظیفه باید همچنان به خود مهمان ارجاع شده بماند.
			if nt := parseMizitoTask(rec.Data); nt.AssigneeID != uid {
				return false
			}
		}
		return true
	}
	switch rec.Collection {
	case "users":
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
		return true
	case "topoPrefs": /* v2.36-TOPOVIEW: each user owns only their own view record */
		if rec.Deleted {
			return false
		}
		if v.operatorID == "" || rec.ID != "topoview:"+v.operatorID {
			return false
		}
		return true
	case "tickets":
		if !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */
			return false
		}
		if !v.ticketsMineOnly {
			return true
		}
		if routedTicketOrigin(rec.Data) { /* v2.21-RESREQ: a NEW routed ticket may name a foreign assignee (the receiving expert); edits still follow the assignee rule below */
			if srv, _ := s.findRecordInState("tickets", rec.ID, idx); srv == nil {
				return true
			}
		}
		if !rec.Deleted && len(rec.Data) > 0 {
			/* v2.52-TICKET-FILER (item 20): the filer may write their own
			   ticket even when it names another expert as assignee. */
			if a := recordAssigneeID(rec.Data); a != "" && a != v.operatorID && recordRequesterID(rec.Data) != v.operatorID {
				return false
			}
		}
		if srv, _ := s.findRecordInState("tickets", rec.ID, idx); srv != nil {
			if recordAssigneeID(srv) != v.operatorID && recordRequesterID(srv) != v.operatorID {
				return false
			}
		}
		return true
	case "servers":
		if !v.permServersManage { /* v2.20-DEPT-PERMS: supervisor-denied server/system management */
			return false
		}
		if !v.serversScoped || len(v.serverScope) == 0 {
			return true
		}
		if srv, _ := s.findRecordInState("servers", rec.ID, idx); srv != nil {
			return scopeContains(v.serverScope, rec.ID)
		}
		return true // brand-new server id: creation is allowed
	case "projects": /*v2.3: Mizito*/
		// Deletes are supervisor-only (persistence principle).
		if rec.Deleted {
			return false
		}
		if srv, _ := s.findRecordInState("projects", rec.ID, idx); srv != nil {
			// Editing an existing project requires it to be visible.
			if !mizitoProjectVisible(parseMizitoProject(srv), s.state.Tasks, v, mizitoUserID(s.state.Users, v.operatorName)) {
				return false
			}
			// v2.21-SETUP: a setup project must stay a setup project for a
			// caller without the create permission — otherwise a role-sw
			// could create a setup project and flip it to a general one.
			if len(rec.Data) > 0 && parseMizitoProject(srv).Kind == "setup" && parseMizitoProject(rec.Data).Kind != "setup" && !v.permProjectsCreate {
				return false
			}
			return true
		}
		// Creating a project: role-sw cannot by default (it only sees
		// projects it is a member of); role-op/role-net can, like servers.
		// v2.20-DEPT-PERMS: the permission is grantable per person, so a
		// role-sw with a projects.create grant may create one, and a denied
		// role-op/role-net may not.
		// v2.21-SETUP: a setup project (server/system rollout) may be
		// created by a role-sw without the grant — the kind is the gate.
		if len(rec.Data) > 0 && parseMizitoProject(rec.Data).Kind == "setup" {
			return true
		}
		return v.permProjectsCreate
	case "tasks": /*v2.3: Mizito*/
		if rec.Deleted {
			return false
		}
		uid := mizitoUserID(s.state.Users, v.operatorName)
		if srv, _ := s.findRecordInState("tasks", rec.ID, idx); srv != nil {
			// Editing an existing task requires the server copy to be visible.
			if !mizitoTaskVisible(parseMizitoTask(srv), s.state.Projects, s.state.Tasks, v, uid) {
				return false
			}
		}
		if len(rec.Data) > 0 {
			// The new copy must land in a visible project (or be assigned
			// to the caller). An unknown project id is allowed for
			// role-op/role-net (creation rationale, like servers) but not
			// for role-sw, which has no unit rule to check it by.
			nt := parseMizitoTask(rec.Data)
			if nt.AssigneeID != "" && nt.AssigneeID == uid {
				return true
			}
			for _, raw := range s.state.Projects {
				if p := parseMizitoProject(raw); p.ID == nt.ProjectID {
					return mizitoProjectVisible(p, s.state.Tasks, v, uid)
				}
			}
			return v.projectsByUnits
		}
		return true
	}
	return true
}

// --- national-ID stripping ---

var nationalIDKeys = map[string]bool{"nationalid": true, "bennid": true}

// stripNationalIDs removes national-ID fields from one raw record:
// top-level "nationalId" and, inside a delivery's "items" array, each
// item's "benNid". The walk is recursive so nested objects are covered.
func stripNationalIDs(raw json.RawMessage) json.RawMessage {
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return raw
	}
	stripNationalIDsValue(v)
	b, err := json.Marshal(v)
	if err != nil {
		return raw
	}
	return json.RawMessage(b)
}

// حذف بازگشتی کد ملی از مقدار (برای نماهای بدون دسترسی).
// Recursively strips national IDs from a value (for views without access).
func stripNationalIDsValue(v any) {
	switch t := v.(type) {
	case map[string]any:
		for k := range t {
			if nationalIDKeys[strings.ToLower(k)] {
				delete(t, k)
				continue
			}
			stripNationalIDsValue(t[k])
		}
	case []any:
		for _, e := range t {
			stripNationalIDsValue(e)
		}
	}
}

// حذف کد ملی از فهرست رکوردها.
// Strips national IDs from a record list.
func stripNationalIDsList(in []json.RawMessage) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(in))
	for _, raw := range in {
		out = append(out, stripNationalIDs(raw))
	}
	return out
}

// employeeUsersShape reduces user records to the fields an employee may
// see (no national ID, no phone, no status): id, name, office, org title
// and post — enough to render assignee/requester names in tickets/tasks.
// شکل تقلیل‌یافته کاربران برای کارمند (بدون کد ملی، تلفن و وضعیت).
func employeeUsersShape(in []json.RawMessage) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(in))
	for _, raw := range in {
		var m map[string]any
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		keep := map[string]any{}
		for _, k := range []string{"id", "firstName", "lastName", "office", "orgTitle", "post"} {
			if v, ok := m[k]; ok {
				keep[k] = v
			}
		}
		b, err := json.Marshal(keep)
		if err != nil {
			continue
		}
		out = append(out, json.RawMessage(b))
	}
	return out
}

// --- state filtering (reads) ---

// filterStateForView returns a copy of the state with everything outside
// the view removed. Forbidden lists come back as empty arrays (never
// omitted) so client code that reads `.length` keeps working.
func filterStateForView(st State, v roleView) State {
	// v2.7-MSG: پیام‌رسان is server-only — spaces/messages travel only
	// through /api/messenger/* (membership checks there). They never
	// appear in /api/state, for any role including the supervisor.
	// (Persian: فضاها و پیام‌ها فقط از اندپوینت پیام‌رسان خوانده می‌شوند؛
	// در /api/state برای هیچ نقشی — حتی سرپرست — نمی‌آیند.)
	st.MsgSpaces = []json.RawMessage{}
	st.MsgMessages = []json.RawMessage{}
	if v.full {
		return st
	}
	out := st
	if !v.trash {
		out.Trash = []json.RawMessage{}
	}
	if !v.history {
		out.History = []json.RawMessage{}
	}
	if !v.netEquip {
		out.NetEquip = []json.RawMessage{}
	}
	if !v.bookOverrides {
		out.BookOverrides = json.RawMessage("{}")
	}
	if !v.book { /* v2.30-BOOK (item 10) */
		out.Lessons = []json.RawMessage{}
	}
	if v.restrictedSets {
		// role-sw: only servers + own tickets + reference data.
		out.Deliveries = []json.RawMessage{}
		out.Posts = []json.RawMessage{}
		out.LoginLog = []json.RawMessage{}
		out.AccessReviews = []json.RawMessage{}
		out.Ablaghs = []json.RawMessage{} /*v2.7: ابلاغ records*/
	}
	if v.ticketsMineOnly {
		out.Tickets = filterTicketsMine(st.Tickets, v.operatorID)
	}
	if v.serversScoped {
		out.Servers = filterServersByScope(st.Servers, v.serverScope)
	}
	if v.projectsScoped { /*v2.3: Mizito — per-record project/task visibility */
		uid := mizitoUserID(st.Users, v.operatorName)
		vis := mizitoVisibleProjectIDs(st.Projects, st.Tasks, v, uid)
		kept := make([]json.RawMessage, 0, len(st.Projects))
		for _, raw := range st.Projects {
			if vis[recordIDOf(raw)] {
				kept = append(kept, raw)
			}
		}
		out.Projects = kept
		keptT := make([]json.RawMessage, 0, len(st.Tasks))
		for _, raw := range st.Tasks {
			t := parseMizitoTask(raw)
			if (uid != "" && t.AssigneeID == uid) || vis[t.ProjectID] {
				keptT = append(keptT, raw)
			}
		}
		out.Tasks = keptT
	}
	if v.guest { /*v2.4: مهمان — فقط پروژه/وظیفه/الگو/کاربر/نقش/stats؛ بقیه خالی */
		out.Entries = []json.RawMessage{}
		out.Lessons = []json.RawMessage{}
		out.Tickets = []json.RawMessage{}
		out.Servers = []json.RawMessage{}
		out.TicketCategories = []json.RawMessage{}
		out.AccessTypes = []json.RawMessage{}
		out.UserStatuses = []json.RawMessage{}
		out.NetEqTypes = []json.RawMessage{}
		out.DeliveryGroups = []json.RawMessage{}
		out.AssetTags = []json.RawMessage{}
		out.CannedReplies = []json.RawMessage{}
		// وظیفه فقط وقتی که به خود مهمان ارجاع شده باشد — دیده‌شدن
		// پروژه به‌تنهایی کافی نیست (برخلاف نقش‌های دیگر که وظیفه‌های
		// پروژه قابل‌مشاهده را هم می‌بینند).
		uid := mizitoUserID(st.Users, v.operatorName)
		keptT := make([]json.RawMessage, 0, len(st.Tasks))
		for _, raw := range st.Tasks {
			if uid != "" && parseMizitoTask(raw).AssigneeID == uid {
				keptT = append(keptT, raw)
			}
		}
		out.Tasks = keptT
	}
	if v.employee { /*v2.40-PORTALMERGE: کارمند — فقط تیکت‌های خودش + وظیفه‌های خودش + پروژه‌های دارای وظیفه خودش + کاربران به شکل تقلیل‌یافته؛ بقیه خالی */
		out.Entries = []json.RawMessage{}
		out.Lessons = []json.RawMessage{}
		out.Servers = []json.RawMessage{}
		out.AccessTypes = []json.RawMessage{}
		out.UserStatuses = []json.RawMessage{}
		out.NetEqTypes = []json.RawMessage{}
		out.DeliveryGroups = []json.RawMessage{}
		out.AssetTags = []json.RawMessage{}
		out.CannedReplies = []json.RawMessage{}
		out.Tickets = filterTicketsRequester(st.Tickets, v.operatorID)
		keptT := make([]json.RawMessage, 0, len(st.Tasks))
		ownProjectIDs := map[string]bool{}
		for _, raw := range st.Tasks {
			if t := parseMizitoTask(raw); t.AssigneeID == v.operatorID {
				keptT = append(keptT, raw)
				ownProjectIDs[t.ProjectID] = true
			}
		}
		out.Tasks = keptT
		keptP := make([]json.RawMessage, 0, len(st.Projects))
		for _, raw := range st.Projects {
			if ownProjectIDs[recordIDOf(raw)] {
				keptP = append(keptP, raw)
			}
		}
		out.Projects = keptP
		out.Users = employeeUsersShape(st.Users)
	}
	if !v.nationalID {
		// v2.40-PORTALMERGE: the employee branch above already reduced
		// users to the 6 public fields — do not overwrite it with the
		// full record (which keeps internalPhone/unit).
		if !v.employee {
			out.Users = stripNationalIDsList(st.Users)
		}
		// NOTE: only when deliveries are visible at all — the
		// restrictedSets block above already emptied them, and
		// re-striping the server list here would resurrect them.
		if !v.restrictedSets {
			out.Deliveries = stripNationalIDsList(st.Deliveries)
		}
	}
	return out
}

// --- history merge (shared by POST /api/history and merge-on-write) ---

const historyMaxRows = 300

// validHistoryRow reports whether a raw history row carries the fields
// the client needs to render it (id/ts/action/kind) with a parseable ts.
func validHistoryRow(raw json.RawMessage) bool {
	var r struct {
		ID     string `json:"id"`
		TS     string `json:"ts"`
		Action string `json:"action"`
		Kind   string `json:"kind"`
	}
	if err := json.Unmarshal(raw, &r); err != nil {
		return false
	}
	if len(r.ID) == 0 || len(r.ID) > 128 || r.TS == "" || r.Action == "" || r.Kind == "" {
		return false
	}
	if _, err := time.Parse(time.RFC3339, r.TS); err != nil {
		return false
	}
	return true
}

// زمان ردیف تاریخچه.
// Timestamp of a history row.
func historyRowTS(raw json.RawMessage) string {
	var r struct {
		TS string `json:"ts"`
	}
	_ = json.Unmarshal(raw, &r)
	return r.TS
}

// شناسه ردیف تاریخچه.
// ID of a history row.
func historyRowID(raw json.RawMessage) string {
	var r struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(raw, &r)
	return r.ID
}

// mergeHistoryRows unions the stored rows with incoming rows by id
// (stored rows win on a duplicate id), drops invalid rows, sorts
// newest-first by ts and caps at historyMaxRows. It returns the merged
// list and how many incoming rows were actually added.
func mergeHistoryRows(stored, incoming []json.RawMessage) ([]json.RawMessage, int) {
	seen := map[string]bool{}
	out := make([]json.RawMessage, 0, len(stored)+len(incoming))
	for _, raw := range stored {
		if !validHistoryRow(raw) {
			continue
		}
		id := historyRowID(raw)
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, raw)
	}
	added := 0
	for _, raw := range incoming {
		if !validHistoryRow(raw) {
			continue
		}
		id := historyRowID(raw)
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, raw)
		added++
	}
	sort.SliceStable(out, func(i, j int) bool {
		return historyRowTS(out[i]) > historyRowTS(out[j])
	})
	if len(out) > historyMaxRows {
		out = out[:historyMaxRows]
	}
	return out, added
}

// --- merge-on-write (POST /api/state from a filtered client) ---

// unionRawByID unions two record lists by record id (server rows win on
// a duplicate id). Used for trash/history-adjacent lists a filtered
// client may legitimately add to but never delete from.
func unionRawByID(serverRows, clientRows []json.RawMessage) []json.RawMessage {
	seen := map[string]bool{}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range serverRows {
		id := recordIDOf(raw)
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, raw)
	}
	for _, raw := range clientRows {
		id := recordIDOf(raw)
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, raw)
	}
	return out
}

// reinjectNationalIDs copies the national-ID fields of the server's copy
// of each record into the incoming copy (matched by record id), so a
// filtered client's save cannot wipe them. Top-level "nationalId" and
// each delivery item's "benNid" (matched by itemId, else by position).
// Records the server has never seen keep the client's values: a new
// record's national ID is data the caller typed itself, not a disclosure.
func reinjectNationalIDs(incoming, serverRows []json.RawMessage) []json.RawMessage {
	byID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		byID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(incoming))
	for _, raw := range incoming {
		srv, ok := byID[recordIDOf(raw)]
		if !ok {
			out = append(out, raw)
			continue
		}
		out = append(out, reinjectNationalIDsOne(raw, srv))
	}
	return out
}

// برگرداندن کد ملی سرور به رکورد ورودی کلاینت (کلاینت آن را ندارد).
// Re-injects the server's national ID into an incoming client record (the client never has it).
// userKeyFields are the identity fields only the supervisor (or an
// operator the supervisor granted) may change on an existing user record.
// v2.17-KEY-LOCK. v2.32-ADACCESS: post left this list — the user put it in
// the operator's editable set (plan §2(د)), so the per-role field table
// governs it now; the other six stay key-locked.
var userKeyFields = []string{"nationalId", "firstName", "lastName", "unit", "ou", "office"}

// reinjectKeyFields restores the server copy of the key fields on every
// incoming user row the server already has; new users pass through
// untouched. Mirrors reinjectNationalIDs.
func reinjectKeyFields(incoming, serverRows []json.RawMessage) []json.RawMessage {
	byID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		byID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(incoming))
	for _, raw := range incoming {
		srv, ok := byID[recordIDOf(raw)]
		if !ok {
			out = append(out, raw)
			continue
		}
		out = append(out, reinjectKeyFieldsOne(raw, srv))
	}
	return out
}

// reinjectKeyFieldsOne restores the server copy of the key fields on one
// user record. It preserves the incoming JSON key order and the exact
// bytes of every untouched value: Go's map marshal would sort the keys
// (canonical form), and persistStateLocked treats a byte-identical
// record as unchanged and keeps its recVer — so a canonicalised record
// stored by a record save would not get its recVer bumped by a later
// whole-state save, and a delete carrying the state version would
// conflict instead of applying (the same trap the v2.9 (C2) note on
// reinjectNationalIDsIfBlank warns about). A field whose value already
// matches the server copy is left alone, so a no-op restore returns the
// incoming bytes untouched.
func reinjectKeyFieldsOne(incoming, serverRaw json.RawMessage) json.RawMessage {
	var srvMap map[string]any
	if err := json.Unmarshal(serverRaw, &srvMap); err != nil {
		return incoming
	}
	// Server key-field values, looked up case-insensitively.
	srvVals := map[string]string{}
	srvHas := map[string]bool{}
	for _, f := range userKeyFields {
		for sk, sv := range srvMap {
			if strings.EqualFold(sk, f) {
				if s, ok := sv.(string); ok {
					srvVals[f] = s
					srvHas[f] = true
				}
				break
			}
		}
	}
	var inMap map[string]any
	if err := json.Unmarshal(incoming, &inMap); err != nil {
		return incoming
	}
	replace := map[string]string{} // incoming key spelling -> server value
	remove := map[string]bool{}    // incoming key spelling to drop
	seen := map[string]bool{}      // key fields present in the incoming row
	for k, v := range inMap {
		for _, f := range userKeyFields {
			if !strings.EqualFold(k, f) {
				continue
			}
			seen[f] = true
			if !srvHas[f] {
				remove[k] = true
				break
			}
			iv, _ := v.(string)
			if iv != srvVals[f] {
				replace[k] = srvVals[f]
			}
			break
		}
	}
	// A key field the server has but the incoming row lacks is appended
	// (in userKeyFields order, so the result is deterministic).
	var add [][2]string
	for _, f := range userKeyFields {
		if !seen[f] && srvHas[f] {
			add = append(add, [2]string{f, srvVals[f]})
		}
	}
	if len(replace) == 0 && len(remove) == 0 && len(add) == 0 {
		return incoming
	}
	return replaceTopStringFields(incoming, replace, remove, add)
}

// replaceTopStringFields returns a copy of the JSON object in raw with
// the given top-level string fields replaced by the given values, the
// listed keys removed, and the given fields appended at the end —
// preserving the original key order and the exact bytes of every
// untouched value. On any parse error it returns raw untouched.
func replaceTopStringFields(raw json.RawMessage, replace map[string]string, remove map[string]bool, add [][2]string) json.RawMessage {
	dec := json.NewDecoder(bytes.NewReader(raw))
	t, err := dec.Token()
	if err != nil {
		return raw
	}
	d, ok := t.(json.Delim)
	if !ok || d != '{' {
		return raw
	}
	var buf bytes.Buffer
	buf.WriteByte('{')
	first := true
	writeKey := func(key string) {
		if !first {
			buf.WriteByte(',')
		}
		first = false
		kb, _ := json.Marshal(key)
		buf.Write(kb)
		buf.WriteByte(':')
	}
	for dec.More() {
		kt, err := dec.Token()
		if err != nil {
			return raw
		}
		key, _ := kt.(string)
		var val json.RawMessage
		if err := dec.Decode(&val); err != nil {
			return raw
		}
		if remove[key] {
			continue
		}
		writeKey(key)
		if nv, ok := replace[key]; ok {
			vb, _ := json.Marshal(nv)
			buf.Write(vb)
		} else {
			buf.Write(val)
		}
	}
	for _, kv := range add {
		writeKey(kv[0])
		vb, _ := json.Marshal(kv[1])
		buf.Write(vb)
	}
	buf.WriteByte('}')
	return buf.Bytes()
}

func reinjectNationalIDsOne(incoming, serverRaw json.RawMessage) json.RawMessage {
	var inMap map[string]any
	if err := json.Unmarshal(incoming, &inMap); err != nil {
		return incoming
	}
	var srvMap map[string]any
	if err := json.Unmarshal(serverRaw, &srvMap); err != nil {
		return incoming
	}
	for k, v := range srvMap {
		if strings.ToLower(k) == "nationalid" {
			inMap[k] = v
		}
	}
	// Delivery items: benNid per item.
	if srvItems, ok := srvMap["items"].([]any); ok {
		if inItems, ok := inMap["items"].([]any); ok {
			byItemID := map[string]any{}
			for _, si := range srvItems {
				if m, ok := si.(map[string]any); ok {
					if id, _ := m["itemId"].(string); id != "" {
						byItemID[id] = m["benNid"]
					}
				}
			}
			for i, ii := range inItems {
				m, ok := ii.(map[string]any)
				if !ok {
					continue
				}
				if id, _ := m["itemId"].(string); id != "" {
					if ben, ok := byItemID[id]; ok {
						m["benNid"] = ben
						continue
					}
				}
				if i < len(srvItems) {
					if sm, ok := srvItems[i].(map[string]any); ok {
						if ben, ok := sm["benNid"]; ok {
							m["benNid"] = ben
						}
					}
				}
			}
		}
	}
	b, err := json.Marshal(inMap)
	if err != nil {
		return incoming
	}
	return json.RawMessage(b)
}

// reinjectNationalIDsIfBlank copies the national-ID fields of the
// server's copy of a record into the incoming copy, but only where the
// incoming value is missing or empty. Unlike reinjectNationalIDsOne
// (whole-state merge, view-gated), this one is gated on the DATA, not
// the view: a save chain that straddles a re-login can reach the
// record endpoint with a supervisor token but an operator session's
// ID-less data, and the token alone cannot tell the two apart. A
// caller that explicitly provides a non-empty ID always wins; a blank
// one is treated as "never received", not as "clear it" — so a
// supervisor can no longer blank an existing national ID through a
// record save (the whole-state POST still replaces verbatim).
// Records the server has never seen are left untouched.
func reinjectNationalIDsIfBlank(incoming, serverRaw json.RawMessage) json.RawMessage {
	var inMap map[string]any
	if err := json.Unmarshal(incoming, &inMap); err != nil {
		return incoming
	}
	var srvMap map[string]any
	if err := json.Unmarshal(serverRaw, &srvMap); err != nil {
		return incoming
	}
	blankID := func(m map[string]any, want string) bool {
		for k, v := range m {
			if strings.ToLower(k) == want {
				s, _ := v.(string)
				return strings.TrimSpace(s) == ""
			}
		}
		return true
	}
	// v2.9 (C2): return the incoming bytes UNTOUCHED when nothing
	// needs injecting. Re-marshalling here would reorder the keys
	// (Go sorts map keys), and persistStateLocked treats a
	// byte-identical record as unchanged and keeps its recVer — a
	// later whole-state save would then not bump it, and a delete
	// carrying the state version would conflict instead of applying.
	needs := false
	for k, v := range srvMap {
		if strings.ToLower(k) != "nationalid" {
			continue
		}
		if s, _ := v.(string); s != "" && blankID(inMap, "nationalid") {
			needs = true
		}
	}
	if !needs {
		if srvItems, ok := srvMap["items"].([]any); ok {
			if inItems, ok := inMap["items"].([]any); ok {
				byItemID := map[string]string{}
				for _, si := range srvItems {
					if m, ok := si.(map[string]any); ok {
						if id, _ := m["itemId"].(string); id != "" {
							if s, _ := m["benNid"].(string); s != "" {
								byItemID[id] = s
							}
						}
					}
				}
				for i, ii := range inItems {
					m, ok := ii.(map[string]any)
					if !ok || !blankID(m, "bennid") {
						continue
					}
					if id, _ := m["itemId"].(string); id != "" {
						if _, ok := byItemID[id]; ok {
							needs = true
							break
						}
					} else if i < len(srvItems) {
						if sm, ok := srvItems[i].(map[string]any); ok {
							if s, _ := sm["benNid"].(string); s != "" {
								needs = true
								break
							}
						}
					}
				}
			}
		}
	}
	if !needs {
		return incoming
	}
	// Top-level nationalId: fill only when the incoming copy has none.
	for k, v := range srvMap {
		if strings.ToLower(k) != "nationalid" {
			continue
		}
		s, _ := v.(string)
		if s == "" {
			continue
		}
		if blankID(inMap, "nationalid") {
			inMap[k] = v
		}
	}
	// Delivery items: benNid per item (by itemId, else by position).
	if srvItems, ok := srvMap["items"].([]any); ok {
		if inItems, ok := inMap["items"].([]any); ok {
			byItemID := map[string]any{}
			for _, si := range srvItems {
				if m, ok := si.(map[string]any); ok {
					if id, _ := m["itemId"].(string); id != "" {
						byItemID[id] = m["benNid"]
					}
				}
			}
			for i, ii := range inItems {
				m, ok := ii.(map[string]any)
				if !ok {
					continue
				}
				if !blankID(m, "bennid") {
					continue
				}
				if id, _ := m["itemId"].(string); id != "" {
					if ben, ok := byItemID[id]; ok {
						if s, _ := ben.(string); s != "" {
							m["benNid"] = ben
							continue
						}
					}
				}
				if i < len(srvItems) {
					if sm, ok := srvItems[i].(map[string]any); ok {
						if ben, ok := sm["benNid"]; ok {
							if s, _ := ben.(string); s != "" {
								m["benNid"] = ben
							}
						}
					}
				}
			}
		}
	}
	b, err := json.Marshal(inMap)
	if err != nil {
		return incoming
	}
	return json.RawMessage(b)
}

// v2.24-REFGATE helpers: reference-change detection for whole-state
// POSTs (a non-supervisor save that CHANGES reference data is refused
// with 403 in handleStatePost; the merge below is the backstop).

// jsonEmptyValue reports whether a JSON document is empty (missing,
// null, {} or []).
func jsonEmptyValue(b []byte) bool {
	s := bytes.TrimSpace(b)
	return len(s) == 0 || string(s) == "null" || string(s) == "{}" || string(s) == "[]"
}

// jsonValueEqual reports whether two JSON documents hold the same value
// (key order and number spelling do not matter — both sides are
// parsed; empty documents count as equal).
func jsonValueEqual(a, b []byte) bool {
	if jsonEmptyValue(a) && jsonEmptyValue(b) {
		return true
	}
	if jsonEmptyValue(a) != jsonEmptyValue(b) {
		return false
	}
	var va, vb any
	if err := json.Unmarshal(a, &va); err != nil {
		return bytes.Equal(bytes.TrimSpace(a), bytes.TrimSpace(b))
	}
	if err := json.Unmarshal(b, &vb); err != nil {
		return false
	}
	return reflect.DeepEqual(va, vb)
}

// rawListJSON renders a record list as one JSON array document.
func rawListJSON(rows []json.RawMessage) []byte {
	if len(rows) == 0 {
		return []byte("[]")
	}
	out, err := json.Marshal(rows)
	if err != nil {
		return []byte("[]")
	}
	return out
}

// statsUnitsOf extracts the "units" key of a stats object.
func statsUnitsOf(stats json.RawMessage) (json.RawMessage, bool) {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(stats, &m); err != nil {
		return nil, false
	}
	u, ok := m["units"]
	return u, ok
}

// reinjectStatsUnits returns the client's stats with the server's
// units re-injected. An empty client stats keeps the server's stats
// whole (a client that never received stats cannot wipe the units).
// A server without a units key counts as an empty unit list — the
// client's units are always overwritten, never passed through.
func reinjectStatsUnits(client, server json.RawMessage) json.RawMessage {
	if len(client) == 0 {
		return server
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(client, &m); err != nil {
		return server
	}
	su, ok := statsUnitsOf(server)
	if !ok {
		su = json.RawMessage(`[]`)
	}
	if m == nil {
		m = map[string]json.RawMessage{}
	}
	m["units"] = su
	out, err := json.Marshal(m)
	if err != nil {
		return server
	}
	return out
}

// reinjectStatsLoginBg copies the server's login background into a
// non-supervisor whole-state POST body (server-wins): only the
// supervisor may change the login page picture. v2.30-LOGINBG.
func reinjectStatsLoginBg(client, server json.RawMessage) json.RawMessage {
	if len(client) == 0 {
		return server
	}
	var m map[string]json.RawMessage
	if err := json.Unmarshal(client, &m); err != nil {
		return server
	}
	var sm map[string]json.RawMessage
	if err := json.Unmarshal(server, &sm); err == nil {
		if bg, ok := sm["loginBg"]; ok {
			m["loginBg"] = bg
		} else {
			delete(m, "loginBg")
		}
	}
	if m == nil {
		m = map[string]json.RawMessage{}
	}
	out, err := json.Marshal(m)
	if err != nil {
		return server
	}
	return out
}

// referenceChangedByNonSup reports the first reference section a
// non-supervisor whole-state POST body changes against the server
// state ("" when nothing changes). Sections the body does not carry
// are skipped — a partial body (or a client that never received a
// section) is not a change; mergeStatePostForView re-injects the
// server copy for those. Only a present, different value counts.
func referenceChangedByNonSup(req *stateRequest, st *State) string {
	if len(req.Roles) > 0 && !jsonValueEqual(rawListJSON(req.Roles), rawListJSON(st.Roles)) {
		return "roles"
	}
	if len(req.EmploymentTypes) > 0 && !jsonValueEqual(rawListJSON(req.EmploymentTypes), rawListJSON(st.EmploymentTypes)) { /* v2.30-EMPTYPE */
		return "employmentTypes"
	}
	if len(req.Departments) > 0 && !jsonValueEqual(rawListJSON(req.Departments), rawListJSON(st.Departments)) {
		return "departments"
	}
	if len(req.TicketCategories) > 0 && !jsonValueEqual(rawListJSON(req.TicketCategories), rawListJSON(st.TicketCategories)) {
		return "ticketCategories"
	}
	if len(req.AccessTypes) > 0 && !jsonValueEqual(rawListJSON(req.AccessTypes), rawListJSON(st.AccessTypes)) {
		return "accessTypes"
	}
	if len(req.UserStatuses) > 0 && !jsonValueEqual(rawListJSON(req.UserStatuses), rawListJSON(st.UserStatuses)) {
		return "userStatuses"
	}
	if len(req.NetEqTypes) > 0 && !jsonValueEqual(rawListJSON(req.NetEqTypes), rawListJSON(st.NetEqTypes)) {
		return "netEqTypes"
	}
	if len(req.DeliveryGroups) > 0 && !jsonValueEqual(rawListJSON(req.DeliveryGroups), rawListJSON(st.DeliveryGroups)) {
		return "deliveryGroups"
	}
	if len(req.AssetTags) > 0 && !jsonValueEqual(rawListJSON(req.AssetTags), rawListJSON(st.AssetTags)) {
		return "assetTags"
	}
	if len(req.CannedReplies) > 0 && !jsonValueEqual(rawListJSON(req.CannedReplies), rawListJSON(st.CannedReplies)) {
		return "cannedReplies"
	}
	// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت هم مرجع‌اند — تغییرشان از راه whole-state راهبر در audit دیده شود.
	if len(req.TicketPools) > 0 && !jsonValueEqual(rawListJSON(req.TicketPools), rawListJSON(st.TicketPools)) {
		return "ticketPools"
	}
	if len(req.RoutingRules) > 0 && !jsonValueEqual(rawListJSON(req.RoutingRules), rawListJSON(st.RoutingRules)) {
		return "routingRules"
	}
	if len(req.Absences) > 0 && !jsonValueEqual(rawListJSON(req.Absences), rawListJSON(st.Absences)) {
		return "absences"
	}
	if len(req.MapPositions) > 0 && !jsonValueEqual(rawListJSON(req.MapPositions), rawListJSON(st.MapPositions)) { /* v2.36-TOPOMAP */
		return "mapPositions"
	}
	if len(req.SysRefLists) > 0 && !jsonValueEqual(rawListJSON(req.SysRefLists), rawListJSON(st.SysRefLists)) { /* v2.36-SYSID */
		return "sysRefLists"
	}
	if len(req.OrgNamePrefs) > 0 && !jsonValueEqual(rawListJSON(req.OrgNamePrefs), rawListJSON(st.OrgNamePrefs)) { /* v2.49-ORGNAME */
		return "orgNamePrefs"
	}
	if len(req.OrgLogoPrefs) > 0 && !jsonValueEqual(rawListJSON(req.OrgLogoPrefs), rawListJSON(st.OrgLogoPrefs)) { /* v2.50-ORGLOGO */
		return "orgLogoPrefs"
	}
	if len(req.SmtpPrefs) > 0 && !jsonValueEqual(rawListJSON(req.SmtpPrefs), rawListJSON(st.SmtpPrefs)) { /* v2.57-SMTP */
		return "smtpPrefs"
	}
	if len(req.SmsPrefs) > 0 && !jsonValueEqual(rawListJSON(req.SmsPrefs), rawListJSON(st.SmsPrefs)) { /* v2.59-SMS */
		return "smsPrefs"
	}
	if len(req.BookOverrides) > 0 && !jsonValueEqual(req.BookOverrides, st.BookOverrides) {
		return "bookOverrides"
	}
	if len(req.Stats) > 0 {
		cu, cok := statsUnitsOf(req.Stats)
		su, sok := statsUnitsOf(st.Stats)
		switch {
		case sok && !cok:
			return "stats.units" // client dropped the unit list
		case cok && !sok:
			return "stats.units" // client added units where the server has none
		case cok && sok && !jsonValueEqual(cu, su):
			return "stats.units"
		}
	}
	return ""
}

// mergeStatePostForView rewrites a whole-state POST body from a filtered
// client so saving it cannot delete data the client never received.
// Call after the baseVersion check, before the body is applied. No-op
// for a full (supervisor-equivalent) view — EXCEPT the national-ID
// re-injection below, which runs for every view (v2.36-NIDWHOLE).
func (s *server) mergeStatePostForView(req *stateRequest, v roleView) {
	// v2.36-NIDWHOLE (V20): بازگرداندن کد ملی خالی در ذخیره کامل، برای همه نقش‌ها.
	// A supervisor client can carry ID-less user/delivery rows after a
	// guest/operator session in the same browser profile: _applyState
	// replaces users wholesale from the role-filtered /api/state, and the
	// next whole-state save would store the stripped rows verbatim (this
	// function used to return early for a full view, so nothing protected
	// them — one such save blanked all 100 nationalIds and portal login
	// 401'd for every user). Gated on the DATA, not the view — same rule
	// as the /api/records path (v2.9 V27-52b/53): a blank incoming ID is
	// restored from the server's copy; a non-empty one always wins;
	// records the server has never seen keep the client's values.
	// DATA-gated (v2.36-NIDWHOLE-2): only a blank incoming ID is restored —
	// a non-empty one always wins, so a deliberate supervisor edit still
	// applies. (The unconditional reinjectNationalIDs would revert such
	// edits; the IfBlank twin is the /api/records rule, v2.9 V27-52b/53.)
	byUserID := map[string]json.RawMessage{}
	for _, raw := range s.state.Users {
		byUserID[recordIDOf(raw)] = raw
	}
	byDelivID := map[string]json.RawMessage{}
	for _, raw := range s.state.Deliveries {
		byDelivID[recordIDOf(raw)] = raw
	}
	for i, raw := range req.Users {
		if srv, ok := byUserID[recordIDOf(raw)]; ok {
			req.Users[i] = reinjectNationalIDsIfBlank(raw, srv)
		}
	}
	for i, raw := range req.Deliveries {
		if srv, ok := byDelivID[recordIDOf(raw)]; ok {
			req.Deliveries[i] = reinjectNationalIDsIfBlank(raw, srv)
		}
	}
	// v2.13-SERVER-FIRST (U26/G13): a NEW delivery with a blank NID and no
	// server copy is resolved from its custodianId instead.
	for i, raw := range req.Deliveries {
		if _, ok := byDelivID[recordIDOf(raw)]; !ok {
			req.Deliveries[i] = resolveDeliveryNID(raw, s.state.Users)
		}
	}
	if v.full {
		return
	}
	// v2.49-ORGNAME: نام سازمان فقط سرپرست است — اکوی راهبر در whole-state
	// هرگز نام سرور را عوض نمی‌کند (سرور برنده است).
	req.OrgNamePrefs = s.state.OrgNamePrefs
	// v2.50-ORGLOGO: لوگوی سازمان فقط سرپرست است — اکوی راهبر در whole-state
	// هرگز لوگوی سرور را عوض نمی‌کند (سرور برنده است).
	req.OrgLogoPrefs = s.state.OrgLogoPrefs
	// v2.57-SMTP: ایمیل سازمانی فقط سرپرست است — اکوی راهبر در whole-state
	// هرگز تنظیمات سرور را عوض نمی‌کند (سرور برنده است).
	req.SmtpPrefs = s.state.SmtpPrefs
	// v2.59-SMS: پیامک سازمانی فقط سرپرست است — اکوی راهبر در whole-state
	// هرگز تنظیمات سرور را عوض نمی‌کند (سرور برنده است).
	req.SmsPrefs = s.state.SmsPrefs
	// v2.36-TOPOVIEW: هر کاربر فقط رکورد نمای بوم/ذهن خودش را دارد —
	// رکوردهای دیگران از سرور برمی‌گردند و اکوی راهبر نمی‌تواند آن‌ها را عوض کند.
	if v.operatorID != "" {
		own := "topoview:" + v.operatorID
		kept := make([]json.RawMessage, 0, len(s.state.TopoPrefs))
		for _, raw := range s.state.TopoPrefs {
			if recordIDOf(raw) != own {
				kept = append(kept, raw)
			}
		}
		for _, raw := range req.TopoPrefs {
			if recordIDOf(raw) == own {
				kept = append(kept, raw)
			}
		}
		req.TopoPrefs = kept
	} else {
		req.TopoPrefs = s.state.TopoPrefs
	}
	if !v.trash {
		req.Trash = unionRawByID(s.state.Trash, req.Trash)
	}
	if !v.history {
		merged, _ := mergeHistoryRows(s.state.History, req.History)
		req.History = merged
	}
	if !v.netEquip {
		req.NetEquip = s.state.NetEquip
	}
	if !v.bookOverrides {
		req.BookOverrides = s.state.BookOverrides
	}
	if v.restrictedSets {
		// role-sw never receives these collections: server-wins.
		req.Deliveries = s.state.Deliveries
		req.Posts = s.state.Posts
		req.LoginLog = s.state.LoginLog
		req.AccessReviews = s.state.AccessReviews
	}
	if v.ticketsMineOnly {
		req.Tickets = mergeTicketsForView(s.state.Tickets, req.Tickets, v)
	}
	if v.serversScoped {
		req.Servers = mergeServersForView(s.state.Servers, req.Servers, v)
	}
	if !v.permTicketsManage { /* v2.20-DEPT-PERMS: denied ticket management — server wins (after the scope merge, so the merge cannot re-apply the client rows) */
		req.Tickets = s.state.Tickets
	}
	if !v.permServersManage { /* v2.20-DEPT-PERMS: denied server/system management — server wins */
		req.Servers = s.state.Servers
	}
	if v.projectsScoped { /*v2.3: Mizito — merge per visibility, never drop */
		req.Projects = mergeMizitoProjects(s.state.Projects, req.Projects, s.state.Tasks, req.Tasks, v, s.state.Users)
		req.Tasks = mergeMizitoTasks(s.state.Tasks, req.Tasks, req.Projects, s.state.Projects, v, s.state.Users)
		req.TaskTemplates = mergeTaskTemplates(s.state.TaskTemplates, req.TaskTemplates, v) /*v2.4: like projects/tasks */
	}
	if !v.permProjectsCreate { /* v2.20-DEPT-PERMS: a caller without the create permission cannot smuggle a new project through a whole-state POST either (the /api/records gate alone would leave this hole) */
		known := map[string]bool{}
		projKind := map[string]string{}
		for _, raw := range s.state.Projects {
			known[recordIDOf(raw)] = true
			projKind[recordIDOf(raw)] = parseMizitoProject(raw).Kind
		}
		kept := make([]json.RawMessage, 0, len(req.Projects))
		for _, raw := range req.Projects {
			id := recordIDOf(raw)
			if known[id] {
				// v2.21-SETUP: a setup project stays setup — a caller
				// without the create permission cannot flip its kind.
				if projKind[id] == "setup" && parseMizitoProject(raw).Kind != "setup" {
					kept = append(kept, forceProjectKind(raw, "setup"))
				} else {
					kept = append(kept, raw)
				}
			} else if parseMizitoProject(raw).Kind == "setup" { /* v2.21-SETUP: a NEW setup project may pass without the grant */
				kept = append(kept, raw)
			}
		}
		req.Projects = kept
	}
	if v.guest { /*v2.4: مهمان — در ذخیره کامل فقط وظیفه‌های خودش ادغام می‌شوند؛ بقیه سرور برنده است */
		req.Projects = s.state.Projects
		req.TaskTemplates = s.state.TaskTemplates
		req.Entries = s.state.Entries
		req.Lessons = s.state.Lessons
		req.Tickets = s.state.Tickets
		req.Servers = s.state.Servers
		req.Users = s.state.Users
		req.TicketCategories = s.state.TicketCategories
		req.AccessTypes = s.state.AccessTypes
		req.UserStatuses = s.state.UserStatuses
		req.NetEqTypes = s.state.NetEqTypes
		req.DeliveryGroups = s.state.DeliveryGroups
		req.AssetTags = s.state.AssetTags
		req.CannedReplies = s.state.CannedReplies
	}
	if !v.full {
		// SEC-AUDIT-C2: a non-supervisor whole-state POST cannot
		// rewrite roles (server-wins) nor delete users (server users
		// missing from the client list are kept); client edits to
		// existing users still apply.
		req.Roles = s.state.Roles
		req.Departments = s.state.Departments /*v2.20-DEPT: departments are supervisor-only (supOnlyCollection) — server wins for a non-supervisor save*/
		// v2.24-REFGATE: the remaining reference collections are
		// supervisor-only too — server wins for a non-supervisor save
		// (the v2.24 audit proved an operator whole-state POST could
		// rewrite them: they were never re-injected here).
		req.TicketCategories = s.state.TicketCategories
		req.AccessTypes = s.state.AccessTypes
		req.UserStatuses = s.state.UserStatuses
		req.NetEqTypes = s.state.NetEqTypes
		req.DeliveryGroups = s.state.DeliveryGroups
		req.AssetTags = s.state.AssetTags
		req.CannedReplies = s.state.CannedReplies
		// v2.34-REFGATE2: گروه‌های پوشش/قوانین ارجاع/غیبت هم فقط-سرپرست‌اند — whole-state راهبر نمی‌تواند عوضشان کند (server-wins).
		req.TicketPools = s.state.TicketPools
		req.RoutingRules = s.state.RoutingRules
		req.Absences = s.state.Absences
		req.MapPositions = s.state.MapPositions       /* v2.36-TOPOMAP: جای گره‌ها — فقط سرپرست */
		req.SysRefLists = s.state.SysRefLists         /* v2.36-SYSID: فهرست‌های مرجع — فقط سرپرست */
		req.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */
		req.BookOverrides = s.state.BookOverrides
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
	}
	// v2.24-REFGATE: units live inside stats — reinject the server's
	// units so a non-supervisor whole-state POST cannot rewrite the
	// shared unit list (Bug 1's root cause). The login background is
	// supervisor-only too (v2.30-LOGINBG). Any other stats keys pass
	// through unchanged; an empty client stats keeps the server's.
	if !v.full {
		req.Stats = reinjectStatsUnits(req.Stats, s.state.Stats)
		req.Stats = reinjectStatsLoginBg(req.Stats, s.state.Stats) /* v2.30-LOGINBG */
	}
	// v2.17-KEY-LOCK: without the supervisor-granted key-edit permission,
	// an operator's whole-state POST cannot change key identity/ابلاغ
	// fields on existing users — the server copy wins for those fields
	// (same reinject pattern as national IDs). v2.28-NEW-USER-SUP-ONLY:
	// new users no longer pass through — creating a user is
	// supervisor-only (dropped in the !v.full block above); the lock
	// is about changing existing ones.
	if !v.full && !v.allowKeyEdit {
		req.Users = reinjectKeyFields(req.Users, s.state.Users)
	}
	// v2.32-ADACCESS: the per-role field table (plan §2(د)) — a
	// non-supervisor whole-state POST cannot change a user-form field
	// its role may not edit; the server copy wins for those fields.
	if !v.full {
		req.Users = reinjectUserFieldsForView(req.Users, s.state.Users, v.adFieldPerms)
	}
	// (v2.36-NIDWHOLE: the national-ID re-injection moved to the top of this
	// function — it runs for every view now, not only for !v.nationalID.)
	if req.Cleared != nil {
		if !v.trash {
			delete(req.Cleared, "trash")
		}
		if !v.history {
			delete(req.Cleared, "history")
		}
		if !v.netEquip {
			delete(req.Cleared, "netEquip")
		}
		if !v.bookOverrides {
			delete(req.Cleared, "bookOverrides")
		}
		if v.restrictedSets {
			delete(req.Cleared, "deliveries")
			delete(req.Cleared, "posts")
			delete(req.Cleared, "loginLog")
			delete(req.Cleared, "accessReviews")
		}
		// v2.3 (Mizito): a filtered client can never legitimately empty
		// the project/task collections (their deletes are supervisor-only),
		// so a cleared marker for them from a non-supervisor is dropped.
		delete(req.Cleared, "projects")
		delete(req.Cleared, "tasks")
		delete(req.Cleared, "taskTemplates") /*v2.4: like projects/tasks */
		delete(req.Cleared, "departments")   /*v2.20-DEPT: sup-only reference data */
		// v2.4 (مهمان): مهمان هیچ مجموعه‌ای را خالی نمی‌کند — همه
		// نشانگرهای cleared او دور ریخته می‌شوند.
		if v.guest {
			for k := range req.Cleared {
				delete(req.Cleared, k)
			}
		}
	}
}

// mergeMizitoProjects merges a filtered client's project list into the
// server's on whole-state POST. A client's row wins only when the project
// is visible to the caller (judged with the client's task list, so a task
// created in the same save counts); a contested id is server-wins. Unlike
// tickets, server rows are NEVER dropped by omission — a non-supervisor
// cannot delete a project, so a missing row is a stale client, not a delete.
// actorNameOf returns the display-name part of a history actor string:
// "name \u2022 nationalId" (v2.28-ACTOR-IDENTITY) -> "name"; a plain name
// stays as-is. Used wherever the server matches a stored actor/creator
// against the operator's roster name.
func actorNameOf(s string) string {
	if i := strings.Index(s, " \u2022 "); i >= 0 {
		return s[:i]
	}
	return s
}

func mergeMizitoProjects(serverRows, clientRows, serverTasks, clientTasks []json.RawMessage, v roleView, users []json.RawMessage) []json.RawMessage {
	uid := mizitoUserID(users, v.operatorName)
	serverByID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		serverByID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	replaced := map[string]bool{}
	for _, raw := range clientRows {
		p := parseMizitoProject(raw)
		if _, known := serverByID[p.ID]; !known && p.CreatedBy != "" && actorNameOf(p.CreatedBy) == v.operatorName {
			/* v2.21-SETUP: the caller just created this project — it is
			   theirs even when no matching user record exists (myUserId()
			   cannot resolve placeholder/pilot roster names), so the
			   member-based visibility would drop it. v2.28-ACTOR-IDENTITY:
			   CreatedBy is now "name \u2022 nationalId", so compare the name
			   part (actorNameOf), not the whole string — otherwise the
			   rescue never fires and the project is dropped (V221-32).
			   Only NEW projects:
			   an existing id keeps the visibility rules, so nobody can
			   rescue someone else's project by forging createdBy. The
			   permProjectsCreate gate below still enforces the kind
			   rules for it (new general by sw without the grant is
			   dropped, new setup passes). */
			out = append(out, raw)
			replaced[p.ID] = true
			continue
		}
		if !mizitoProjectVisible(p, clientTasks, v, uid) {
			continue
		}
		if srv, ok := serverByID[p.ID]; ok && !mizitoProjectVisible(parseMizitoProject(srv), serverTasks, v, uid) {
			continue // contested id: server wins
		}
		out = append(out, raw)
		replaced[p.ID] = true
	}
	for _, raw := range serverRows {
		if !replaced[recordIDOf(raw)] {
			out = append(out, raw)
		}
	}
	return out
}

// mergeMizitoTasks merges a filtered client's task list the same way.
// Visibility is judged against the merged project list (the project merge
// above runs first), so a task in a project created in the same save counts.
func mergeMizitoTasks(serverRows, clientRows, mergedProjects, serverProjects []json.RawMessage, v roleView, users []json.RawMessage) []json.RawMessage {
	uid := mizitoUserID(users, v.operatorName)
	visProjects := mizitoVisibleProjectIDs(mergedProjects, clientRows, v, uid)
	serverVisProjects := mizitoVisibleProjectIDs(serverProjects, serverRows, v, uid)
	serverByID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		serverByID[recordIDOf(raw)] = raw
	}
	taskVisibleIn := func(t mizitoTask, vis map[string]bool) bool {
		if v.guest {
			// مهمان (B7): فقط وظیفه ارجاع‌شده به خودش — دیده‌شدن
			// پروژه به‌تنهایی کافی نیست.
			return uid != "" && t.AssigneeID == uid
		}
		return (uid != "" && t.AssigneeID == uid) || vis[t.ProjectID]
	}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	replaced := map[string]bool{}
	for _, raw := range clientRows {
		t := parseMizitoTask(raw)
		if !taskVisibleIn(t, visProjects) {
			continue
		}
		if srv, ok := serverByID[t.ID]; ok && !taskVisibleIn(parseMizitoTask(srv), serverVisProjects) {
			continue // contested id: server wins
		}
		out = append(out, raw)
		replaced[t.ID] = true
	}
	for _, raw := range serverRows {
		if !replaced[recordIDOf(raw)] {
			out = append(out, raw)
		}
	}
	return out
}

// mergeTaskTemplates merges a filtered client's task-template list
// into the server's on whole-state POST, like mergeMizitoProjects: a
// client's row wins (templates have no per-record scoping — every role
// that may read them sees all of them), a server row is NEVER dropped by
// omission, and a guest's list is ignored entirely (server-wins: a
// guest may not write templates at all).
func mergeTaskTemplates(serverRows, clientRows []json.RawMessage, v roleView) []json.RawMessage {
	if v.guest {
		return serverRows
	}
	serverByID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		serverByID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	replaced := map[string]bool{}
	for _, raw := range clientRows {
		out = append(out, raw)
		replaced[recordIDOf(raw)] = true
	}
	for _, raw := range serverRows {
		if !replaced[recordIDOf(raw)] {
			out = append(out, raw)
		}
	}
	return out
}
