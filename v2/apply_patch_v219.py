#!/usr/bin/env python3
"""v2.19 patch — ablagh registration gate (v2.19-ABLGH-GATE).
FA+EN comments; anchor-based, fail-loud, idempotent (skips already-applied).
Applies to work/template-v2.html, work/main.go, work/roles.go,
work/ablagh.go, work/ai.go, work/ablagh_test.go, build_v2.py, run-v2.sh.
Run from ~/workspace/kb-app/v2.
"""
import sys

def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t:
        # Full replacement text already present: the patch is applied.
        # (Checked on `new`, not `old`, because insertions contain the
        # anchor — checking `old` would re-apply them forever.)
        print(f'SKIP (already applied): {path}: {old[:60]!r}')
        return
    n = t.count(old)
    assert n == count, f'{path}: anchor found {n}x, want {count}: {old[:100]!r}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t.replace(old, new, count))
    print(f'OK: {path}: {old[:60]!r}')

T = 'work/template-v2.html'
G = 'work/main.go'
R = 'work/roles.go'
A = 'work/ablagh.go'
AI = 'work/ai.go'
AT = 'work/ablagh_test.go'

# ---- 1. version bump (sidebar + footer) ----
rep(T, '<div class="side-ver">v2.18 • شبکه‌ای</div> <!--v2.18-->',
       '<div class="side-ver">v2.19 • شبکه‌ای</div> <!--v2.19-->')
rep(T, 'شهرداری اراک — v2.18 • <span id="footStats"></span>',
       'شهرداری اراک — v2.19 • <span id="footStats"></span>')

# ---- 2. canAblagh() + requireAblagh() right after canCap() ----
rep(T, """function canCap(cap) {
  if (admin.level === 'sup') { const c = roleCaps(admin.roleId); return (admin.roleId ? c : CAPS_ALL).indexOf(cap) >= 0; }
  if (admin.level === 'op') { const c = roleCaps(admin.roleId); return (admin.roleId ? c : ['addEdit', 'tickets', 'servers']).indexOf(cap) >= 0; }
  return false;
}""",
"""function canCap(cap) {
  if (admin.level === 'sup') { const c = roleCaps(admin.roleId); return (admin.roleId ? c : CAPS_ALL).indexOf(cap) >= 0; }
  if (admin.level === 'op') { const c = roleCaps(admin.roleId); return (admin.roleId ? c : ['addEdit', 'tickets', 'servers']).indexOf(cap) >= 0; }
  return false;
}
/* ---- v2.19-ABLGH-GATE: who may register an ابلاغ ---- */
// چه کسی می‌تواند ابلاغ ثبت کند: سرپرست (یا مدیر — هر دو در سطح sup
// آنلاک می‌شوند)، یا راهبر/کارشناسی که سرپرست در تنظیمات مجوز «ثبت
// ابلاغ» (allowAblagh روی رکورد roster، مثل allowKeyEdit در v2.17) را به
// او داده است. پیام فقط سطح دیده‌شدن است؛ فرم ابلاغ و اندپوینت سروری
// ثبت ابلاغ هم همین مجوز را چک می‌کنند.
// Who may register an ابلاغ: the supervisor (or a manager — both unlock
// at 'sup' level), or an operator the supervisor granted «ثبت ابلاغ»
// (allowAblagh on the roster entry, like allowKeyEdit in v2.17). The
// prompt is only the visible level; the form and the server endpoint
// check the same permission.
function canAblagh() { try { return admin.level === 'sup' || !!admin.allowAblagh; } catch (e) { return false; } }
async function requireAblagh(label, fn) {
  if (canAblagh()) { fn(); return; }
  requireAdmin(label, fn, 'sup'); /* escalation: the supervisor can sign in and do it */
}""")

# ---- 3. unlock(): allowAblagh on the session (like allowKeyEdit) ----
rep(T, "      this.allowKeyEdit = true; /* v2.17-KEY-LOCK: the supervisor always may edit key fields */",
       "      this.allowKeyEdit = true; /* v2.17-KEY-LOCK: the supervisor always may edit key fields */\n      this.allowAblagh = true; /* v2.19-ABLGH-GATE: the supervisor always may register an ابلاغ */")
rep(T, "      this.allowKeyEdit = !!(opts.allowKeyEdit || (_entry && _entry.allowKeyEdit)); /* v2.17-KEY-LOCK: supervisor-granted key-field edit permission, read from the roster entry like scopes */",
       "      this.allowKeyEdit = !!(opts.allowKeyEdit || (_entry && _entry.allowKeyEdit)); /* v2.17-KEY-LOCK: supervisor-granted key-field edit permission, read from the roster entry like scopes */\n      this.allowAblagh = !!(opts.allowAblagh || (_entry && _entry.allowAblagh)); /* v2.19-ABLGH-GATE: supervisor-granted ابلاغ registration permission, read from the roster entry like scopes */")

# ---- 4. prompt gate: only ask when the signer may register an ابلاغ ----
rep(T, "    if (!userQuickAddCb) v218AskAblagh(rec); /* v2.18-ABLAGH-PROMPT: ask the supervisor to register the ablagh too (skipped for quick-add from another form) */",
       "    if (!userQuickAddCb && canAblagh()) v218AskAblagh(rec); /* v2.19-ABLGH-GATE: only the supervisor or a granted operator is asked (skipped for quick-add from another form) */")
rep(T, "  document.getElementById('v218AblaghNow').onclick = () => { closeAdminDlg(); requireAdmin('ثبت ابلاغ', () => openAblaghForUser(rec.id), 'sup'); };",
       "  document.getElementById('v218AblaghNow').onclick = () => { closeAdminDlg(); requireAblagh('ثبت ابلاغ', () => openAblaghForUser(rec.id)); }; /* v2.19-ABLGH-GATE */")

# ---- 5. openAblaghForUser + saveAblagh: the form itself is locked ----
rep(T, """function openAblaghForUser(userId) {
  const u = users.find(x => x.id === userId);""",
"""function openAblaghForUser(userId) {
  if (!canAblagh()) { toast('ثبت ابلاغ فقط با دسترسی سرپرست یا مجوز «ثبت ابلاغ» ممکن است.'); return; } /* v2.19-ABLGH-GATE: the form itself is locked, not just its buttons */
  const u = users.find(x => x.id === userId);""")
rep(T, """async function saveAblagh() {
  const err = document.getElementById('ablaghErr');""",
"""async function saveAblagh() {
  const err = document.getElementById('ablaghErr');
  if (!canAblagh()) { if (err) err.textContent = 'ثبت ابلاغ فقط با دسترسی سرپرست یا مجوز «ثبت ابلاغ» ممکن است.'; return; } /* v2.19-ABLGH-GATE: the form itself is locked, not just its buttons */""")

# ---- 6. roster row: «ثبت ابلاغ» grant checkbox next to the key-edit one ----
rep(T, """        <label class="meta"><input type="checkbox" class="roster-keyedit"${r.allowKeyEdit ? ' checked' : ''}> ویرایش آیتم‌های کلیدی (نام، کد ملی، ابلاغ، واحد)</label> <!-- v2.17-KEY-LOCK -->""",
"""        <label class="meta"><input type="checkbox" class="roster-keyedit"${r.allowKeyEdit ? ' checked' : ''}> ویرایش آیتم‌های کلیدی (نام، کد ملی، ابلاغ، واحد)</label> <!-- v2.17-KEY-LOCK -->
        <label class="meta"><input type="checkbox" class="roster-ablagh"${r.allowAblagh ? ' checked' : ''}> ثبت ابلاغ (فقط با این مجوز — پیش‌فرض: فقط سرپرست)</label> <!-- v2.19-ABLGH-GATE -->""")

# ---- 7. saveRosterEntry: read + store + log the grant ----
rep(T, "  const allowKeyEdit = !!(row.querySelector('.roster-keyedit') && row.querySelector('.roster-keyedit').checked); /* v2.17-KEY-LOCK: supervisor-granted key-field edit permission */",
       "  const allowKeyEdit = !!(row.querySelector('.roster-keyedit') && row.querySelector('.roster-keyedit').checked); /* v2.17-KEY-LOCK: supervisor-granted key-field edit permission */\n  const allowAblagh = !!(row.querySelector('.roster-ablagh') && row.querySelector('.roster-ablagh').checked); /* v2.19-ABLGH-GATE: supervisor-granted ابلاغ registration permission */")
rep(T, "  entry.allowKeyEdit = allowKeyEdit; /* v2.17-KEY-LOCK */",
       "  entry.allowKeyEdit = allowKeyEdit; /* v2.17-KEY-LOCK */\n  entry.allowAblagh = allowAblagh; /* v2.19-ABLGH-GATE */")
rep(T, " • ویرایش آیتم‌های کلیدی: ' + (allowKeyEdit ? 'دارد' : 'ندارد')",
       " • ویرایش آیتم‌های کلیدی: ' + (allowKeyEdit ? 'دارد' : 'ندارد') + ' • ثبت ابلاغ: ' + (allowAblagh ? 'دارد' : 'ندارد')")

# ---- 8. every ablagh entry point behind the same permission ----
rep(T, "  const _udab = document.getElementById('udAblaghBtn'); if (_udab) { _udab.style.display = pencilIsSup() ? '' : 'none'; _udab.onclick = () => requireAdmin('ثبت ابلاغ', () => openAblaghForUser(u.id), 'op'); }",
       "  const _udab = document.getElementById('udAblaghBtn'); if (_udab) { _udab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; _udab.onclick = () => requireAblagh('ثبت ابلاغ', () => openAblaghForUser(u.id)); } /* v2.19-ABLGH-GATE: was requireAdmin 'op' — any unlocked operator could open the form */")
rep(T, "  document.getElementById('ablaghAddBtn').onclick = () => requireAdmin('ثبت ابلاغ', () => { resetAblaghForm(); openDrawer('ablaghDrawer'); }, 'sup'); /*v2.7*/",
       "  document.getElementById('ablaghAddBtn').onclick = () => requireAblagh('ثبت ابلاغ', () => { resetAblaghForm(); openDrawer('ablaghDrawer'); }); /* v2.19-ABLGH-GATE */")
rep(T, "  const _uab2 = document.getElementById('userAblaghBtn'); if (_uab2) { _uab2.style.display = pencilIsSup() ? '' : 'none'; _uab2.onclick = () => requireAdmin('ثبت ابلاغ', () => openAblaghForUser(editingUserId), 'sup'); } /*v2.8: دکمه ابلاغ در فرم ویرایش (مورد ۱) */",
       "  const _uab2 = document.getElementById('userAblaghBtn'); if (_uab2) { _uab2.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; _uab2.onclick = () => requireAblagh('ثبت ابلاغ', () => openAblaghForUser(editingUserId)); } /*v2.8: دکمه ابلاغ در فرم ویرایش (مورد ۱) — v2.19-ABLGH-GATE */")
rep(T, "    if (b.dataset.uact === 'ablagh') requireAdmin('ثبت ابلاغ', () => openAblaghForUser(u.id), 'sup'); /*v2.8: ابلاغ تازه برای این کارمند (مورد ۱) */",
       "    if (b.dataset.uact === 'ablagh') requireAblagh('ثبت ابلاغ', () => openAblaghForUser(u.id)); /*v2.8: ابلاغ تازه برای این کارمند (مورد ۱) — v2.19-ABLGH-GATE */")
rep(T, "  const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = pencilIsSup() ? '' : 'none'; /*v2.7: ابلاغ جدید فقط سرپرست */",
       "  const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; /*v2.7: ابلاغ جدید فقط سرپرست — v2.19-ABLGH-GATE: یا با مجوز «ثبت ابلاغ» */")
rep(T, "${pencilIsSup() ? '<button type=\"button\" class=\"icon-btn\" data-uact=\"ablagh\" data-id=\"' + u.id + '\" title=\"ابلاغ تازه برای این کارمند\">' + IC.file + '</button>' : '' /*v2.8: دکمه ابلاغ جلوی اسم هر کارمند (مورد ۱) */}",
       "${(pencilIsSup() || canAblagh()) ? '<button type=\"button\" class=\"icon-btn\" data-uact=\"ablagh\" data-id=\"' + u.id + '\" title=\"ابلاغ تازه برای این کارمند\">' + IC.file + '</button>' : '' /*v2.8: دکمه ابلاغ جلوی اسم هر کارمند (مورد ۱) — v2.19-ABLGH-GATE */}")
rep(T, "      ${pencilIsSup() ? '<button class=\"btn btn-sm\" data-uact=\"ablagh\" data-id=\"' + u.id + '\">ابلاغ تازه</button>' : '' /*v2.8: دکمه ابلاغ در ردیف بازشده (مورد ۱) */}",
       "      ${(pencilIsSup() || canAblagh()) ? '<button class=\"btn btn-sm\" data-uact=\"ablagh\" data-id=\"' + u.id + '\">ابلاغ تازه</button>' : '' /*v2.8: دکمه ابلاغ در ردیف بازشده (مورد ۱) — v2.19-ABLGH-GATE */}")

# ---- 9. Go: roster entry + public roster + verify-operator round-trip ----
rep(G, """	AllowKeyEdit     bool     `json:"allowKeyEdit"`     /*v2.17-KEY-LOCK: supervisor-granted permission to change key identity/ابلاغ fields (nationalId, firstName, lastName, post, unit, ou, office) on existing user records; default false. Only the supervisor sets it (roster/sync is sup-only).*/""",
"""	AllowKeyEdit     bool     `json:"allowKeyEdit"`     /*v2.17-KEY-LOCK: supervisor-granted permission to change key identity/ابلاغ fields (nationalId, firstName, lastName, post, unit, ou, office) on existing user records; default false. Only the supervisor sets it (roster/sync is sup-only).*/
	AllowAblagh      bool     `json:"allowAblagh"`      /*v2.19-ABLGH-GATE: supervisor-granted permission to register an ابلاغ (manual form + POST /api/ablagh + AI ablagh.create); default false. Only the supervisor sets it (roster/sync is sup-only).*/""")
rep(G, """	AllowKeyEdit     bool     `json:"allowKeyEdit"` /*v2.17-KEY-LOCK: round-trips in roster/sync like ServerScope*/""",
"""	AllowKeyEdit     bool     `json:"allowKeyEdit"` /*v2.17-KEY-LOCK: round-trips in roster/sync like ServerScope*/
	AllowAblagh      bool     `json:"allowAblagh"`  /*v2.19-ABLGH-GATE: round-trips in roster/sync like AllowKeyEdit*/""")
rep(G, """roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities, AdLinked: e.AdLinked, Disabled: e.Disabled, Test: e.Test, AllowKeyEdit: e.AllowKeyEdit}) /* v2.17-KEY-LOCK: the public roster must carry the grant or a fresh client loses it on sync */""",
"""roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities, AdLinked: e.AdLinked, Disabled: e.Disabled, Test: e.Test, AllowKeyEdit: e.AllowKeyEdit, AllowAblagh: e.AllowAblagh}) /* v2.17-KEY-LOCK: the public roster must carry the grant or a fresh client loses it on sync — v2.19-ABLGH-GATE: same for allowAblagh */""")
rep(G, """json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok, "roleId": entry.RoleID, "scopes": entry.Scopes, "serverScope": entry.ServerScope, "accountId": entry.ID, "allowKeyEdit": entry.AllowKeyEdit})""",
"""json.NewEncoder(w).Encode(map[string]any{"ok": true, "level": "op", "name": entry.Name, "mustChange": entry.MustChange, "token": tok, "roleId": entry.RoleID, "scopes": entry.Scopes, "serverScope": entry.ServerScope, "accountId": entry.ID, "allowKeyEdit": entry.AllowKeyEdit, "allowAblagh": entry.AllowAblagh}) /* v2.19-ABLGH-GATE: fresh clients learn the grant at login, like allowKeyEdit */""")

# ---- 10. Go: roleView carries the grant (for the AI tool gate) ----
rep(R, """	// allowKeyEdit (v2.17-KEY-LOCK): the supervisor granted this operator
	// permission to change key identity/ابلاغ fields on existing users.
	allowKeyEdit bool""",
"""	// allowKeyEdit (v2.17-KEY-LOCK): the supervisor granted this operator
	// permission to change key identity/ابلاغ fields on existing users.
	allowKeyEdit bool
	// allowAblagh (v2.19-ABLGH-GATE): the supervisor granted this operator
	// permission to register an ابلاغ (AI ablagh.create + POST /api/ablagh).
	allowAblagh bool""")
rep(R, """					v.allowKeyEdit = e.AllowKeyEdit""",
"""					v.allowKeyEdit = e.AllowKeyEdit
					v.allowAblagh = e.AllowAblagh /* v2.19-ABLGH-GATE */""")

# ---- 11. Go: POST /api/ablagh — sup token OR granted operator ----
rep(A, """	if !s.supTokenValid(tok, ip) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}""",
"""	if !s.ablaghCreateAllowed(tok, ip) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}""")
rep(A, """func (s *server) handleAblaghCreate(w http.ResponseWriter, r *http.Request) {""",
"""// v2.19-ABLGH-GATE: registering an ابلاغ needs the supervisor session, or
// an operator session whose roster entry carries the supervisor-granted
// allowAblagh permission. The token's OperatorID resolves the roster
// entry, so password, AD and Kerberos logins are all covered the same way.
// (Called with s.mu held by handleAblaghCreate, like supTokenValid was.)
func (s *server) ablaghCreateAllowed(tok, ip string) bool {
	if s.supTokenValid(tok, ip) {
		return true
	}
	if t, ok := s.adminTokenValid(tok, "session", ip); ok && t.Level == "op" {
		for _, e := range s.admin.Roster {
			if e.ID == t.OperatorID {
				return e.AllowAblagh
			}
		}
	}
	return false
}

func (s *server) handleAblaghCreate(w http.ResponseWriter, r *http.Request) {""")

# ---- 12. Go: AI ablagh.create — same permission (validate + exec) ----
rep(AI, """	case "ablagh.create":
		// فقط سرپرست ابلاغ ثبت می‌کند (فرم دستی هم همین‌طور است).
		// Only the supervisor files an ابلاغ (same as the manual form).
		if !view.full {""",
"""	case "ablagh.create":
		// فقط سرپرست (یا کسی که مجوز «ثبت ابلاغ» گرفته) ابلاغ ثبت می‌کند
		// (فرم دستی هم همین‌طور است). — v2.19-ABLGH-GATE
		// Only the supervisor (or a granted operator) files an ابلاغ
		// (same as the manual form).
		if !view.full && !view.allowAblagh {""")
rep(AI, """	case "ablagh.create":
		// موتور ابلاغ v2.7 را صدا می‌زند (همان workflow فرم دستی)؛
		// کد ملی و مشخصات شخص از رکورد سرور می‌آیند، نه از مدل.
		ra, _, err := s.aiResolveAblaghArgs(view, args)""",
"""	case "ablagh.create":
		// موتور ابلاغ v2.7 را صدا می‌زند (همان workflow فرم دستی)؛
		// کد ملی و مشخصات شخص از رکورد سرور می‌آیند، نه از مدل.
		// v2.19-ABLGH-GATE: re-check here too — the confirm step runs
		// after the preview, and a grant revoked in between must not
		// let the exec through.
		if !view.full && !view.allowAblagh {
			return nil, fmt.Errorf("forbidden")
		}
		ra, _, err := s.aiResolveAblaghArgs(view, args)""")

# ---- 13. Go test: the gate on POST /api/ablagh ----
rep(AT, """// تست تأیید ابلاغ: تیک دوم زده می‌شود.""",
"""// v2.19-ABLGH-GATE: POST /api/ablagh needs the supervisor, or an
// operator whose roster entry carries the supervisor-granted allowAblagh.
func TestAblaghCreateAblaghGate(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	body := map[string]any{
		"number": "۹۰۲۰", "date": "۱۴۰۵/۰۸/۱۷", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "post-6",
		"newPostName": "کارشناس فناوری اطلاعات", "unit": "مالی و اقتصادی",
		"office": "ساختمان منطقه ۲", "ou": "مالی و اقتصادی",
		"action": "update", "accesses": []string{"a04"},
	}
	mk := func(token string) *httptest.ResponseRecorder {
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/ablagh", bytes.NewReader(b))
		req.Header.Set("X-KB-Token", token)
		req.RemoteAddr = "127.0.0.1:1234"
		rec := httptest.NewRecorder()
		s.handleAblaghCreate(rec, req)
		return rec
	}
	// Operator without the grant: refused.
	if rec := mk("test-op-sw1"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("ungranted operator: status %d, want 401 (%s)", rec.Code, rec.Body.String())
	}
	// Supervisor grants it on the roster entry: accepted.
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = true
		}
	}
	if rec := mk("test-op-sw1"); rec.Code != http.StatusOK {
		t.Fatalf("granted operator: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	// Grant revoked: refused again.
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = false
		}
	}
	if rec := mk("test-op-sw1"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked operator: status %d, want 401 (%s)", rec.Code, rec.Body.String())
	}
	// The view carries the grant too (AI ablagh.create gate).
	v := s.requestView("test-op-sw1", "127.0.0.1")
	if v.allowAblagh {
		t.Fatalf("requestView: allowAblagh true before grant")
	}
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = true
		}
	}
	if v := s.requestView("test-op-sw1", "127.0.0.1"); !v.allowAblagh {
		t.Fatalf("requestView: allowAblagh false after grant")
	}
}

// تست تأیید ابلاغ: تیک دوم زده می‌شود.""", count=1)

# ---- 14. build assert + battery block ----
rep('build_v2.py', "    assert 'v2.18 • شبکه‌ای' in tpl  # v2.18",
       "    assert 'v2.19 • شبکه‌ای' in tpl  # v2.19")
rep('run-v2.sh', """  # v2.18: pilot roster rebuild (14 accounts, usernames like test-op,
  # password 1234) + ablagh prompt after «کاربر تازه».
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v218 check-v218.js "$DRIVER/profile-v218" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR\"""",
"""  # v2.18: pilot roster rebuild (14 accounts, usernames like test-op,
  # password 1234) + ablagh prompt after «کاربر تازه».
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v218 check-v218.js "$DRIVER/profile-v218" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.19: ablagh registration gate — supervisor only, grantable in
  # settings («ثبت ابلاغ»); the form and POST /api/ablagh check it too.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v219 check-v219.js "$DRIVER/profile-v219" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR\"""")

print('ALL PATCHES APPLIED')

# ---- 15. (supplement) the ablagh SAVE button is an entry point too ----
# Found while listing every ablagh entry point: the save button itself was
# still requireAdmin 'sup' — a granted operator could open the form but
# never submit it. Same permission as the form open.
rep(T, "  document.getElementById('ablaghSaveBtn').onclick = () => requireAdmin('ثبت ابلاغ', saveAblagh, 'sup');",
       "  document.getElementById('ablaghSaveBtn').onclick = () => requireAblagh('ثبت ابلاغ', saveAblagh); /* v2.19-ABLGH-GATE: the save button is an ablagh entry point too */")

# ---- 16. (supplement) Go test: the AI ablagh.create gate ----
rep('work/ai_test.go', """	if p, err := s.aiValidateToolCall(view, "ticket.assign", map[string]any{"ticketRef": "T-1405-0001", "assignee": "علی رضایی"}); err != nil || !strings.Contains(p, "علی رضایی") {
		t.Errorf("valid assign rejected: %v %q", err, p)
	}
}""",
"""	if p, err := s.aiValidateToolCall(view, "ticket.assign", map[string]any{"ticketRef": "T-1405-0001", "assignee": "علی رضایی"}); err != nil || !strings.Contains(p, "علی رضایی") {
		t.Errorf("valid assign rejected: %v %q", err, p)
	}
}

// v2.19-ABLGH-GATE: the AI ablagh.create tool needs the supervisor, or an
// operator with the supervisor-granted allowAblagh — same permission as
// the manual form and POST /api/ablagh.
func TestAIAblaghCreateGate(t *testing.T) {
	s := newTestServer()
	op := opView() // ungranted operator view
	if _, err := s.aiValidateToolCall(op, "ablagh.create", map[string]any{}); err == nil || err.Error() != "forbidden" {
		t.Errorf("ungranted operator validate: err = %v, want forbidden", err)
	}
	if _, err := s.aiExecWrite(op, "op", "ablagh.create", map[string]any{}); err == nil || err.Error() != "forbidden" {
		t.Errorf("ungranted operator exec: err = %v, want forbidden", err)
	}
	granted := opView()
	granted.allowAblagh = true
	if _, err := s.aiValidateToolCall(granted, "ablagh.create", map[string]any{}); err != nil && err.Error() == "forbidden" {
		t.Errorf("granted operator validate: forbidden, want a resolve error (or nil)")
	}
	if _, err := s.aiExecWrite(granted, "op", "ablagh.create", map[string]any{}); err != nil && err.Error() == "forbidden" {
		t.Errorf("granted operator exec: forbidden, want a resolve error (or nil)")
	}
}""")
print('SUPPLEMENT PATCHES DONE')

# ---- 17. (supplement) aiResolveAblaghArgs has its own !view.full gate ----
# The validate gate (patch 13) passed a granted operator, but resolve
# re-forbade every non-full view — the AI path would still reject a
# granted operator. Same permission in both places.
rep('work/ai.go', """func (s *server) aiResolveAblaghArgs(view roleView, args map[string]any) (map[string]any, string, error) {
	if !view.full {
		return nil, "", fmt.Errorf("forbidden")
	}""",
"""func (s *server) aiResolveAblaghArgs(view roleView, args map[string]any) (map[string]any, string, error) {
	if !view.full && !view.allowAblagh { /* v2.19-ABLGH-GATE: a granted operator resolves ablagh args too */
		return nil, "", fmt.Errorf("forbidden")
	}""")
print('SUPPLEMENT-2 DONE')

# ---- 18. (supplement) «ابلاغ جدید» went stale after login ----
# The button's display is refreshed only in renderUsers(), so a granted
# operator who just logged in (dashboard view) still saw it hidden until
# the users view rendered. Refresh it at unlock, when the permission is
# known. Found by the v219 driver (V219-22: can=true but display none).
rep(T, """function renderUsers() {
  const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; /*v2.7: ابلاغ جدید فقط سرپرست — v2.19-ABLGH-GATE: یا با مجوز «ثبت ابلاغ» */""",
"""function refreshAblaghAddBtn() { const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; } /* v2.19-ABLGH-GATE: «ابلاغ جدید» is visible to the supervisor or a granted operator — refreshed at unlock too, not only when the users view renders */
function renderUsers() {
  refreshAblaghAddBtn(); /*v2.7: ابلاغ جدید فقط سرپرست — v2.19-ABLGH-GATE: یا با مجوز «ثبت ابلاغ» */""")
rep(T, """    try { logLoginEvent(); } catch (e) {}
    this.touch();
    this.showBadge();""",
"""    try { logLoginEvent(); } catch (e) {}
    this.touch();
    this.showBadge();
    try { refreshAblaghAddBtn(); } catch (e) {} /* v2.19-ABLGH-GATE: the grant is known at unlock — show/hide «ابلاغ جدید» right away */""")
print('SUPPLEMENT-3 DONE')
