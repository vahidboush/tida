#!/usr/bin/env python3
"""Apply the v2.13 patch (anchor-based, fail-loud).

Scope (user-approved, 13 Nov 2026):
  1. v2.13-SERVER-FIRST: server-only — no offline/local-data mode; the page's
     own address (location.origin) is tried first, then the saved address;
     without a server the app shows "server unavailable" and does not work.
  2. v2.13-AD-ROSTER: pick operators/experts from AD (POST /api/ad/users/
     search), username = SAM (national id), login via AD/SSO (no temp pw).
     The supervisor stays password-only (see REPORT §30 for why).
  3. v2.13-TEST-OP: seeded test operator on the server (admin.json), labelled
     "test", disable/remove from inside the app by the supervisor.
  4. v2.13-ORG-RETRY: driver-only fix for the org S1 429 flake (no app change).

Rules: rep() asserts the anchor occurs exactly once (v2.12 lesson: rep()
only replaces the first occurrence). Persian/ZWNJ anchors are kept short.
Run from ~/workspace/kb-app/v2/work. Prints OK + marker counts at the end.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
W = U / 'work'


def rep(path, old, new, label):
    """Replace old with new in path; fail loud unless old occurs exactly once."""
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    if n != 1:
        print(f'FAIL {label}: anchor occurs {n} times in {path.name}')
        sys.exit(1)
    path.write_text(t.replace(old, new), encoding='utf-8')
    print(f'ok {label}')


# =====================================================================
# PART 1 — Go server (main.go, ops.go)
# =====================================================================
MAIN = W / 'main.go'
OPS = W / 'ops.go'

# G1 — roster entry: the three v2.13 flags (AD-linked, disabled, test).
rep(MAIN, r'''	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys (a01-a17) this expert is responsible for; empty = none. Multi-select in the roster editor; ابلاغ tickets route by this, never by personal name.*/
}''', r'''	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys (a01-a17) this expert is responsible for; empty = none. Multi-select in the roster editor; ابلاغ tickets route by this, never by personal name.*/
	AdLinked         bool     `json:"adLinked"`         /*v2.13-AD-ROSTER: login via AD/SSO only; the stored hash is a random unusable value, never a password.*/
	Disabled         bool     `json:"disabled"`         /*v2.13-TEST-OP: the supervisor can deactivate an operator without deleting it; verify refuses disabled accounts.*/
	Test             bool     `json:"test"`             /*v2.13-TEST-OP: seeded test operator; server-pinned (roster/sync cannot wipe it).*/
}''', 'G1 roster entry flags')

# G2 — adminCreds: remember that the supervisor removed the test operator.
rep(MAIN, r'''	Roster        []adminRosterEntry `json:"roster"`
	RosterVersion int                `json:"rosterVersion"`''', r'''	Roster        []adminRosterEntry `json:"roster"`
	RosterVersion int                `json:"rosterVersion"`
	TestOpRemoved bool                `json:"testOpRemoved"` /*v2.13-TEST-OP: the supervisor removed the seeded test operator; loadAdmin must not re-seed it.*/''', 'G2 TestOpRemoved flag')

# G3a — rosterPublic: the three flags are public (never salt/hash).
rep(MAIN, r'''	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys this expert is responsible for*/
} // v2.7-ABLIGH''', r'''	Responsibilities []string `json:"responsibilities"` /*v2.7: access keys this expert is responsible for*/
	AdLinked         bool     `json:"adLinked"`
	Disabled         bool     `json:"disabled"`
	Test             bool     `json:"test"`
} // v2.7-ABLIGH''', 'G3a rosterPublic flags')

# G3b — rosterPublic mapping.
rep(MAIN, r'''		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities})''', r'''		roster = append(roster, rosterPublic{ID: e.ID, Name: e.Name, MustChange: e.MustChange, Username: e.Username, RoleID: e.RoleID, Scopes: e.Scopes, ServerScope: e.ServerScope, Responsibilities: e.Responsibilities, AdLinked: e.AdLinked, Disabled: e.Disabled, Test: e.Test})''', 'G3b rosterPublic mapping')

# G4a — seed the test operator at load; persist when seeded.
rep(MAIN, r'''	s.admin = a
	if (a.ADKeySeed != "" && a.AD.EncPassword != "") || keysNew {''', r'''	// v2.13-TEST-OP: seed the test operator on the server (like the
	// supervisor pilot, it lives in admin.json, not in any browser cache) so
	// operator login can be tested from any machine. Seeded once: if the
	// supervisor removes it, TestOpRemoved stops it coming back. The roster
	// version is NOT bumped — a bumped version would make the client's
	// pilot-roster push look stale and wipe the pilot roster on first sync.
	seededTestOp := seedTestOperator(&a)
	s.admin = a
	if (a.ADKeySeed != "" && a.AD.EncPassword != "") || keysNew || seededTestOp {''', 'G4a seed test operator')

# G4b — the seeder + its identity constants, before saveAdminLocked's comment.
rep(MAIN, r'''// ذخیره admin.json با دسترسی 0600 (فراخواننده قفل را دارد).''', r'''const (
	// v2.13-TEST-OP: seeded test-operator identity (username + password).
	// Same "1234" convention as the supervisor pilot; the supervisor must
	// disable or remove it before production use (see REPORT §30).
	testOpUsername = "test-op"
	testOpPassword = "1234"
)

// seedTestOperator appends the test operator to a (once) and reports whether
// it did. The password is a real one (bcrypt of the salted client hash), so
// the account logs in exactly like any operator; it is marked Test so the
// roster/sync handler pins it server-side and the client shows its badge.
// Seeding the test operator (username test-op, password 1234).
func seedTestOperator(a *adminCreds) bool {
	if a.TestOpRemoved {
		return false
	}
	for _, e := range a.Roster {
		if e.Test || e.Username == testOpUsername || e.ID == testOpUsername {
			return false
		}
	}
	salt, err := newHexKey()
	if err != nil {
		return false
	}
	salt = salt[:32]
	clientHash := sha256HexString(salt + "\n" + testOpPassword)
	bh, err := storePasswordHash(clientHash)
	if err != nil {
		return false
	}
	a.Roster = append(a.Roster, adminRosterEntry{
		ID: testOpUsername, Name: "راهبر تستی", Salt: salt, Hash: bh,
		MustChange: false, Username: testOpUsername, RoleID: "role-op",
		Scopes: []string{}, Test: true,
	})
	return true
}

// ذخیره admin.json با دسترسی 0600 (فراخواننده قفل را دارد).''', 'G4b seedTestOperator')

# G5 — roster/sync: move validation inside the lock (so known server entries
# can keep their stored salt/hash — the client never sees hashes, so a
# server-seeded entry would otherwise fail validation and break the sync),
# and pin server Test entries across a replace.
rep(MAIN, r'''	for _, e := range req.Roster {
		if !validRosterEntry(e) {
			writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
			return
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	if req.RosterVersion <= s.admin.RosterVersion {
		// Stale push: keep the server roster.
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion, "stale": true})
		return
	}''', r'''	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supervisorAuthed(req.Token, "", s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	// v2.13-TEST-OP: entries the server already has keep their stored
	// salt/hash — the client never sees hashes (rosterPublic omits them), so
	// a server-seeded entry (test operator) would otherwise fail validation
	// with empty credentials and break the whole sync. Validation moved
	// inside the lock (after auth) for the same reason; unauthenticated
	// callers no longer learn whether an entry is invalid.
	byID := make(map[string]adminRosterEntry, len(s.admin.Roster))
	for _, e := range s.admin.Roster {
		byID[e.ID] = e
	}
	for i := range req.Roster {
		if srv, ok := byID[req.Roster[i].ID]; ok {
			if req.Roster[i].Salt == "" {
				req.Roster[i].Salt = srv.Salt
			}
			if req.Roster[i].Hash == "" {
				req.Roster[i].Hash = srv.Hash
			}
		}
	}
	for _, e := range req.Roster {
		if !validRosterEntry(e) {
			writeAdminErr(w, http.StatusBadRequest, "invalid admin entry")
			return
		}
	}
	if req.RosterVersion <= s.admin.RosterVersion {
		// Stale push: keep the server roster.
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "rosterVersion": s.admin.RosterVersion, "stale": true})
		return
	}''', 'G5 sync validate-inside-lock + keep credentials')

# G5b — pin server Test entries across the replace.
rep(MAIN, r'''	for i := range req.Roster {
		if !bcryptStored(req.Roster[i].Hash) {
			if bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {
				req.Roster[i].Hash = bh
			}
		}
	}
	s.admin.Roster = req.Roster
	s.admin.RosterVersion = req.RosterVersion''', r'''	for i := range req.Roster {
		if !bcryptStored(req.Roster[i].Hash) {
			if bh, err := storePasswordHash(req.Roster[i].Hash); err == nil {
				req.Roster[i].Hash = bh
			}
		}
	}
	// v2.13-TEST-OP: server-pinned — a push that does not carry the test
	// operator (e.g. a stale client) must not wipe it from the server.
	for _, e := range s.admin.Roster {
		if !e.Test {
			continue
		}
		found := false
		for _, ne := range req.Roster {
			if ne.ID == e.ID {
				found = true
				break
			}
		}
		if !found {
			req.Roster = append(req.Roster, e)
		}
	}
	s.admin.Roster = req.Roster
	s.admin.RosterVersion = req.RosterVersion''', 'G5b pin test entries on sync')

# G6 — roster/remove: removing the test operator sets TestOpRemoved.
rep(MAIN, r'''	for _, e := range s.admin.Roster {
		if e.ID == req.AdminID {
			found = true
			continue
		}
		kept = append(kept, e)
	}''', r'''	for _, e := range s.admin.Roster {
		if e.ID == req.AdminID {
			// v2.13-TEST-OP: removing the seeded test operator must stick —
			// set the flag so loadAdmin never re-seeds it on restart.
			if e.Test {
				s.admin.TestOpRemoved = true
			}
			found = true
			continue
		}
		kept = append(kept, e)
	}''', 'G6 remove sets TestOpRemoved')

# G7 — verify-operator: disabled / AD-only accounts get 403 (before the
# password check, so no password can ever open them).
rep(MAIN, r'''	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	if !hashMatch(entry.Hash, req.Hash) {''', r'''	if entry == nil {
		writeAdminErr(w, http.StatusNotFound, "no such admin")
		return
	}
	// v2.13-AD-ROSTER / v2.13-TEST-OP: a disabled account never verifies, and
	// an AD-linked account never verifies with a stored password — it must
	// come through SSO (verify-ad). Checked before the hash, so no password
	// can open either kind of account.
	if entry.Disabled {
		writeAdminErr(w, http.StatusForbidden, "account disabled")
		return
	}
	if entry.AdLinked {
		writeAdminErr(w, http.StatusForbidden, "ad-only")
		return
	}
	if !hashMatch(entry.Hash, req.Hash) {''', 'G7 verify-operator 403s')

# G8 — verify-ad (SSO): a disabled roster entry must not log in via SSO.
rep(OPS, r'''	for _, en := range s.admin.Roster {
		if en.Username != "" && (strings.EqualFold(en.Username, sam) || strings.EqualFold(en.Username, req.Username) || strings.EqualFold(en.Name, name)) {''', r'''	for _, en := range s.admin.Roster {
		// v2.13-TEST-OP: a disabled roster entry must not log in via SSO either.
		if en.Disabled {
			continue
		}
		if en.Username != "" && (strings.EqualFold(en.Username, sam) || strings.EqualFold(en.Username, req.Username) || strings.EqualFold(en.Name, name)) {''', 'G8 verify-ad skips disabled')

print('PART 1 done (Go).')

# =====================================================================
# PART 2 — client template (template-v2.html)
# =====================================================================
TPL = W / 'template-v2.html'


def rep_all(path, old, new, label, expect):
    """Replace ALL occurrences; fail loud unless the count matches expect."""
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    if n != expect:
        print(f'FAIL {label}: anchor occurs {n} times (expected {expect}) in {path.name}')
        sys.exit(1)
    path.write_text(t.replace(old, new), encoding='utf-8')
    print(f'ok {label} (x{n})')


# T1 — version strings (sidebar + footer).
rep(TPL, r'''<div class="side-ver">v2.12 • شبکه‌ای</div>''', r'''<div class="side-ver">v2.13 • شبکه‌ای</div>''', 'T1 sidebar version')
rep(TPL, r'''— v2.12 • <span id="footStats">''', r'''— v2.13 • <span id="footStats">''', 'T1 footer version')

# T2 — server URL candidates: the page's own address first, then the saved one.
rep(TPL, r'''  getServerUrl() { try { const u = localStorage.getItem(KEY_SRV) || ''; if (u) return u; } catch (e) {}
    try { if (typeof location !== 'undefined' && location.protocol && location.protocol.indexOf('http') === 0) return location.origin; } catch (e) {}
    return ''; },''', r'''  /* v2.13-SERVER-FIRST: candidate server addresses, best first — the
     page's own address (location.origin) beats a saved address that may
     point at a dead server. A stale saved address must never strand the
     app. The saved address is still a candidate (a second server on the
     LAN), just never the first. */
  getServerUrlCandidates() {
    const out = [];
    try { if (typeof location !== 'undefined' && location.protocol && location.protocol.indexOf('http') === 0 && location.origin) out.push(location.origin); } catch (e) {}
    try { const u = localStorage.getItem(KEY_SRV) || ''; if (u && out.indexOf(u) < 0) out.push(u); } catch (e) {}
    return out;
  },
  getServerUrl() { const c = this.getServerUrlCandidates(); return c.length ? c[0] : ''; },''', 'T2 server URL candidates')

# T3 — init(): try the candidates in order; no candidate => stay down.
rep(TPL, r'''  async init() {
    this.serverUrl = this.getServerUrl() || null;
    this.setStatus();
    if (!this.serverUrl) { this.mode = 'offline'; this.online = false; this.setStatus(); return; }
    try {
      const ok = await this.health();
      if (!ok) throw new Error('health failed');''', r'''  async init() {
    /* v2.13-SERVER-FIRST: server-only — try each candidate (page origin
       first, saved address second); if none answers health, the app stays
       down. There is no silent fall-back to local data anymore. */
    const cands = this.getServerUrlCandidates();
    this.serverUrl = null; this.mode = 'offline'; this.online = false; this.setStatus();
    for (const c of cands) { this.serverUrl = c; try { if (await this.health()) break; } catch (e) {} this.serverUrl = null; }
    if (!this.serverUrl) { this.setStatus(); return; }
    try {''', 'T3 init candidates')

# T4 — status text: no more "offline — personal data".
rep(TPL, r'''      el.textContent = 'آفلاین — داده شخصی'; el.classList.remove('on'); el.classList.add('off');''', r'''      el.textContent = 'سرور در دسترس نیست'; el.classList.remove('on'); el.classList.add('off');''', 'T4 setStatus text')
rep(TPL, r'''class="net-status off">آفلاین — داده شخصی</span>''', r'''class="net-status off">سرور در دسترس نیست</span>''', 'T4 header default')
rep(TPL, "'وضعیت: آفلاین — داده شخصی'", "'وضعیت: سرور در دسترس نیست'", 'T4 server settings status')

# T5 — the server-down dialog (store methods, next to setStatus).
rep(TPL, r'''  },
  _applyState(st) {''', r'''  },
  /* v2.13-SERVER-FIRST: the server-down dialog (native <dialog>, so it sits
     above every z-index like the v2.12 temp-password dialog). No close
     button and Esc is blocked — without a server there is nothing to do in
     the app. "Retry" re-runs init (origin first); if the server answers,
     the dialog closes and the login gate opens. "Change address" opens the
     server settings dialog (needed on file://, where location.origin is
     not an http server and the saved address may be dead). */
  showServerDown() {
    let d = document.getElementById('v2ServerDownDlg');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'v2ServerDownDlg';
      d.innerHTML = '<h3>سرور در دسترس نیست</h3><p>اپ بدون سرور کار نمی‌کند. آدرس سرور را بررسی کنید یا دوباره تلاش کنید.</p><p class="meta" id="v2ServerDownAddr"></p><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" id="v2ServerDownChange" type="button">تغییر آدرس سرور</button><button class="btn accent" id="v2ServerDownRetry" type="button">تلاش دوباره</button></div>';
      d.addEventListener('cancel', function (ev) { ev.preventDefault(); });
      document.body.appendChild(d);
      document.getElementById('v2ServerDownRetry').onclick = async () => {
        await store.init();
        if (store.online) { store.closeServerDown(); window.v2BootGate(); }
        else { const a = document.getElementById('v2ServerDownAddr'); if (a) a.textContent = 'آدرس امتحان‌شده: ' + (store.getServerUrlCandidates().join(' ، ') || '—'); }
      };
      document.getElementById('v2ServerDownChange').onclick = () => { const s = document.getElementById('serverDlg'); if (s && !s.open) s.showModal(); };
    }
    const a = document.getElementById('v2ServerDownAddr');
    if (a) a.textContent = 'آدرس امتحان‌شده: ' + (this.getServerUrlCandidates().join(' ، ') || '—');
    if (!d.open) d.showModal();
  },
  closeServerDown() { const d = document.getElementById('v2ServerDownDlg'); if (d && d.open) d.close(); },
  _applyState(st) {''', 'T5 server-down dialog')

# T6 — boot chain: no server => server-down dialog, no login gate.
rep(TPL, r'''v2ApplyIdbData().then(() => store.init()).then(() => v2BootGate());''', r'''v2ApplyIdbData().then(() => store.init()).then(() => { if (store.online) { store.closeServerDown(); window.v2BootGate(); } else { store.showServerDown(); } });''', 'T6 boot chain')

# T7 — v2BootGate guard (covers the lock-out path too, not just boot).
rep(TPL, r'''window.v2BootGate = async function () {
  try {
    if (typeof admin === 'undefined' || admin.level !== 'none') return;''', r'''window.v2BootGate = async function () {
  /* v2.13-SERVER-FIRST: without a server there is no login gate — show the
     server-down dialog instead (covers the lock-out path too, not just boot). */
  if (typeof store === 'undefined' || !store.online || !store.serverUrl) { if (typeof store !== 'undefined') store.showServerDown(); return; }
  try {
    if (typeof admin === 'undefined' || admin.level !== 'none') return;''', 'T7 boot gate guard')

# T8 — verifyPassword: server-only, no local fall-back.
rep(TPL, r'''    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    /*CACHE-ENC-v2.4.3: the saved admin blob may hold a newer supervisor''', r'''    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    /* v2.13-SERVER-FIRST: the supervisor password is verified by the server
       only — a local match must never unlock without a server. */
    if (!store.online || !store.serverUrl) return { ok: false, reason: 'serverdown' };
    /*CACHE-ENC-v2.4.3: the saved admin blob may hold a newer supervisor''', 'T8a verifyPassword guard')
rep(TPL, r'''      } catch (e) { /* server unreachable: fall through to local check */ }
    }
    if (h === this.sup.hash) { await kbCache.deriveAndSet(pw); return { ok: true, level: 'sup', token: null, hash: h }; }
    return { ok: false, reason: 'wrong' };
  },''', r'''      } catch (e) { return { ok: false, reason: 'serverdown' }; }
    }
    return { ok: false, reason: 'wrong' };
  },''', 'T8b verifyPassword no local fall-back')

# T9 — verifyOperator: server-only + 403 (disabled / AD-only).
rep(TPL, r'''    // Only a network ERROR falls back to the last synced local roster.
    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };''', r'''    // v2.13-SERVER-FIRST: there is no local fall-back — without a server
    // the answer is 'serverdown'. A 403 means the account is disabled or
    // AD-only (see the server's verify-operator handler).
    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    if (!store.online || !store.serverUrl) return { ok: false, reason: 'serverdown' };''', 'T9a verifyOperator guard')
rep(TPL, r'''        if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }
        return { ok: false, reason: 'wrong' };
      } catch (e) { /* server unreachable: fall through to local check */ }
    }
    if (h === entry.hash) { await kbCache.deriveAndSet(pw); return { ok: true, name: entry.name, mustChange: !!entry.mustChange, hash: h }; }
    return { ok: false, reason: 'wrong' };
  },''', r'''        if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }
        if (r.status === 403) { const d403 = await r.json().catch(() => ({})); return { ok: false, reason: d403.error === 'ad-only' ? 'adonly' : d403.error === 'account disabled' ? 'disabled' : 'wrong' }; }
        return { ok: false, reason: 'wrong' };
      } catch (e) { return { ok: false, reason: 'serverdown' }; }
    }
    return { ok: false, reason: 'wrong' };
  },''', 'T9b verifyOperator 403 + no local fall-back')

# T10 — verifyOperatorByUsername: server-only + 403 + network errors are
# 'serverdown', not 'noadmin' (the old answer hid a dead server).
rep(TPL, r'''    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    await kbCache.tryAdminUnlock(pw);
    const entry = this.roster.find(r => r.username === username || (!r.username && r.name === username));
    if (entry) return this.verifyOperator(entry.id, pw);
    if (!store.online || !store.serverUrl) return { ok: false, reason: 'noadmin' };''', r'''    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    /* v2.13-SERVER-FIRST: a fresh-machine login is server-only — the old
       'noadmin' answer hid a dead server; now it says so. */
    if (!store.online || !store.serverUrl) return { ok: false, reason: 'serverdown' };
    await kbCache.tryAdminUnlock(pw);
    const entry = this.roster.find(r => r.username === username || (!r.username && r.name === username));
    if (entry) return this.verifyOperator(entry.id, pw);''', 'T10a verifyOperatorByUsername guard')
rep(TPL, r'''      if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }
      if (!r.ok) return { ok: false, reason: 'wrong' };''', r'''      if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }
      if (r.status === 403) { const d403 = await r.json().catch(() => ({})); return { ok: false, reason: d403.error === 'ad-only' ? 'adonly' : d403.error === 'account disabled' ? 'disabled' : 'wrong' }; }
      if (!r.ok) return { ok: false, reason: 'wrong' };''', 'T10b verifyOperatorByUsername 403')
rep_all(TPL, r'''} catch (e) { return { ok: false, reason: 'noadmin' }; }''', r'''} catch (e) { return { ok: false, reason: 'serverdown' }; }''', 'T10c verifyOperatorByUsername network errors', 2)

# T11 — login dialog: exact messages for serverdown / adonly / disabled.
rep(TPL, r'''      } else if (r.reason === 'lockout') {
        admin.setLockout(ADMIN_LOCKOUT_SEC);
        err.textContent = 'به علت چند بار رمز اشتباه، ' + faNum(ADMIN_LOCKOUT_SEC) + ' ثانیه صبر کنید.';
      } else { fail(err, pwEl); }
      return;
    }''', r'''      } else if (r.reason === 'lockout') {
        admin.setLockout(ADMIN_LOCKOUT_SEC);
        err.textContent = 'به علت چند بار رمز اشتباه، ' + faNum(ADMIN_LOCKOUT_SEC) + ' ثانیه صبر کنید.';
      } else if (r.reason === 'serverdown') {
        /*v2.13-SERVER-FIRST: the server is down — say so, do not call it a
          wrong password. */
        err.textContent = 'سرور در دسترس نیست؛ بدون سرور ورود ممکن نیست.';
        store.showServerDown();
      } else { fail(err, pwEl); }
      return;
    }''', 'T11a supervisor login serverdown')
rep(TPL, r'''    } else if (r.reason === 'noadmin') {
      /*v2.12-ROSTER-SYNC: if the operator exists only on this machine, say so precisely — the supervisor must sync with the server connected. */''', r'''    } else if (r.reason === 'serverdown') {
      /*v2.13-SERVER-FIRST: the server is down — say so, do not call it a
        wrong password or a missing user. */
      err.textContent = 'سرور در دسترس نیست؛ بدون سرور ورود ممکن نیست.';
      store.showServerDown();
    } else if (r.reason === 'adonly') {
      /*v2.13-AD-ROSTER: an AD-linked operator has no stored password — they
        must use the organisation-account (SSO) button. */
      err.textContent = 'این حساب با رمز AD وارد می‌شود؛ از «ورود با حساب سازمانی» استفاده کن.';
    } else if (r.reason === 'disabled') {
      /*v2.13-TEST-OP: the supervisor disabled this account. */
      err.textContent = 'این حساب غیرفعال شده است؛ از سرپرست بپرسید.';
    } else if (r.reason === 'noadmin') {
      /*v2.12-ROSTER-SYNC: if the operator exists only on this machine, say so precisely — the supervisor must sync with the server connected. */''', 'T11b operator login reasons')
rep(TPL, r'''    } else if (r.reason === 'noadmin') {
      err.textContent = 'این راهبر دیگر در لیست نیست؛ از سرپرست بپرسید.';
      await admin.syncWithServer();
    } else {''', r'''    } else if (r.reason === 'serverdown') {
      /*v2.13-SERVER-FIRST: same guard as the main login dialog — a dead
        server must never be reported (or counted) as a wrong password. */
      err.textContent = 'سرور در دسترس نیست؛ بدون سرور ورود ممکن نیست.';
      store.showServerDown();
    } else if (r.reason === 'adonly') {
      err.textContent = 'این حساب با رمز AD وارد می‌شود؛ از «ورود با حساب سازمانی» استفاده کن.';
    } else if (r.reason === 'disabled') {
      err.textContent = 'این حساب غیرفعال شده است؛ از سرپرست بپرسید.';
    } else if (r.reason === 'noadmin') {
      err.textContent = 'این راهبر دیگر در لیست نیست؛ از سرپرست بپرسید.';
      await admin.syncWithServer();
    } else {''', 'T11c unlock dialog reasons')

# T12 — _saveOnce: a failed save means the server is gone — show the dialog.
rep(TPL, r'''      } catch (e) {
        this.mode = 'offline'; this.online = false; this.setStatus();
        toast('سرور در دسترس نیست؛ تغییر در حافظه شخصی ذخیره شد.');
      }''', r'''      } catch (e) {
        /* v2.13-SERVER-FIRST: a failed save means the server is gone — say
           so and show the server-down dialog; the record stays in the local
           snapshot for the next save attempt (no silent offline mode). */
        this.mode = 'offline'; this.online = false; this.setStatus();
        toast('سرور در دسترس نیست.');
        this.showServerDown();
      }''', 'T12 saveOnce serverdown')

# T13 — server settings save/clear: show or hide the server-down dialog.
rep(TPL, r'''  await store.init();
  toast(store.mode === 'network' ? 'به سرور وصل شد.' : 'سرور در دسترس نیست؛ حالت آفلاین.');
}''', r'''  await store.init();
  if (store.mode === 'network') { store.closeServerDown(); toast('به سرور وصل شد.'); } else { toast('سرور در دسترس نیست.'); store.showServerDown(); }
}''', 'T13a saveServerSettings')
rep(TPL, r'''  await store.init();
  toast('اتصال سرور حذف شد؛ حالت آفلاین.');
}''', r'''  await store.init();
  toast('اتصال سرور حذف شد.');
  store.showServerDown();
}''', 'T13b clearServerSettings')

print('PART 2a done (server-first client).')

# =====================================================================
# PART 2b — client template: AD pick + test operator (template-v2.html)
# =====================================================================

# T14 — "pick from AD" button next to "add operator".
rep(TPL, r'''      <button class="btn" id="adminAddBtn" type="button">افزودن راهبر</button>''', r'''      <button class="btn" id="adminAddBtn" type="button">افزودن راهبر</button>
      <button class="btn ghost" id="adminAddFromAdBtn" type="button">انتخاب از AD</button>''', 'T14 AD button in settings')

# T15 — addAdminFromAD + openAdPickDialog + toggleAdminDisabled, after addAdmin.
rep(TPL, r'''// حذف سرپرست.
// Removes the admin.''', r'''/* ---- add an operator picked from AD (v2.13-AD-ROSTER) ---- */
// Adds an operator picked from AD: username = SAM (national id), display
// name from AD; login via AD/SSO only (no temp password — the stored hash
// is a random unusable value, so the account can never verify with a
// password). The push carries no pwLen: checkNewPasswordLength accepts a
// hash-only entry (password empty, pwLen absent) and keeps the hash as-is.
async function addAdminFromAD(u, roleId) {
  const sam = (u.sam || u.uid || '').trim();
  const name = (u.displayName || u.cn || '').trim();
  if (!sam || !name) return { ok: false, error: 'کاربر AD نام یا نام کاربری ندارد.' };
  if (admin.roster.some(r => (r.username || '') === sam)) return { ok: false, error: '«' + sam + '» قبلاً در لیست راهبرها است.' };
  if (admin.roster.some(r => r.name === name)) return { ok: false, error: 'این نام قبلاً ثبت شده است.' };
  const entry = { id: randHex(8), name, salt: randHex(16), hash: randHex(32), mustChange: false, username: sam, roleId: roleId || 'role-op', scopes: [], adLinked: true };
  let pushed = false;
  if (store.online && store.serverUrl && admin.token) {
    try {
      const r = await store._fetch('/api/admin/roster/add', { method: 'POST', body: JSON.stringify({ token: admin.token, entry }) }, 4000);
      if (r.ok) { const d = await r.json(); if (d.rosterVersion > admin.rosterVersion) admin.rosterVersion = d.rosterVersion; pushed = true; }
    } catch (e) { /* v2.12-ROSTER-SYNC: offline now — kept local only, warned below (was: silent) */ }
  }
  admin.roster.push(entry);
  if (!pushed) { admin.rosterVersion++; admin.markRosterLocalOnly(entry.id); /*v2.12-ROSTER-SYNC: local-only until a supervisor sync pushes it*/ }
  admin.saveLocal();
  logChange('add', 'roster', 'راهبر «' + name + '»', 'از AD اضافه شد • یوزرنیم: ' + sam + ' • نقش: ' + ((roleById(entry.roleId) || {}).name || '—') + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'));
  refreshAdminSettings();
  return { ok: true, entry, pushed };
}

/* ---- pick an operator from AD (v2.13-AD-ROSTER) ---- */
// Opens the AD picker: search by name/national id, pick a role, add the
// person as an operator (username = SAM, login via AD/SSO). Reuses the
// existing /api/ad/users/search endpoint and the admin dialog.
function openAdPickDialog() {
  const roleOpts = roles.filter(ro => ['role-op', 'role-net', 'role-sw'].includes(ro.id)).map(ro => '<option value="' + esc(ro.id) + '"' + (ro.id === 'role-op' ? ' selected' : '') + '>' + esc(ro.name) + '</option>').join('');
  openAdminDlg('انتخاب راهبر/کارشناس از AD',
    '<p class="hint">جست‌وجو با نام یا کد ملی؛ یوزرنیم راهبر همان کد ملی (SAM) می‌شود و ورودش با رمز AD از راه «ورود با حساب سازمانی» است — رمز موقت ندارد.</p>' +
    '<div class="row"><input id="adPickQ" placeholder="نام یا کد ملی" style="flex:1"><button class="btn" id="adPickSearch" type="button">جست‌وجو</button></div>' +
    '<div class="row"><label class="meta">نقش <select id="adPickRole">' + roleOpts + '</select></label></div>' +
    '<div id="adPickResults" style="margin-top:8px"><p class="meta">هنوز جست‌وجو نکرده‌اید.</p></div>',
    '<button class="btn ghost" id="adPickClose">بستن</button>');
  document.getElementById('adPickClose').onclick = () => closeAdminDlg();
  document.getElementById('adPickSearch').onclick = async () => {
    const q = (document.getElementById('adPickQ').value || '').trim();
    const box = document.getElementById('adPickResults');
    if (!q) { if (box) box.innerHTML = '<p class="meta">عبارت جست‌وجو را بنویس.</p>'; return; }
    if (box) box.innerHTML = '<p class="meta">در حال جست‌وجو…</p>';
    try {
      const r = await store._fetch('/api/ad/users/search', { method: 'POST', body: JSON.stringify({ token: admin.token, query: q }) }, 8000);
      const d = await r.json().catch(() => ({}));
      if (!d.ok || !Array.isArray(d.users)) { if (box) box.innerHTML = '<p class="meta">جست‌وجو ناموفق بود.</p>'; return; }
      if (!d.users.length) { if (box) box.innerHTML = '<p class="meta">کاربری پیدا نشد.</p>'; return; }
      box.innerHTML = d.users.map(u => '<div class="row" style="align-items:center"><div style="flex:1"><b>' + esc(u.displayName || u.cn || '') + '</b> <span class="meta" dir="ltr">' + esc(u.sam || u.uid || '') + '</span></div><button class="btn" data-ad-pick="' + esc(u.sam || u.uid || '') + '" type="button">افزودن</button></div>').join('');
      box.querySelectorAll('[data-ad-pick]').forEach(b => b.onclick = async () => {
        const u = d.users.find(x => (x.sam || x.uid || '') === b.dataset.adPick);
        if (!u) return;
        const roleId = (document.getElementById('adPickRole') || {}).value || 'role-op';
        const res = await addAdminFromAD(u, roleId);
        if (!res.ok) { toast(res.error); return; }
        closeAdminDlg();
        toast(res.pushed ? '«' + res.entry.name + '» از AD اضافه شد و روی سرور ثبت شد.' : '«' + res.entry.name + '» از AD اضافه شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد.');
      });
    } catch (e) { if (box) box.innerHTML = '<p class="meta">سرور در دسترس نیست.</p>'; }
  };
}

/* ---- disable / enable an operator (v2.13-TEST-OP) ---- */
// Flips the Disabled flag and pushes the whole roster (no new endpoint —
// pushRoster carries the flag). A disabled account cannot log in by
// password or SSO until the supervisor enables it again.
async function toggleAdminDisabled(id) {
  const entry = admin.roster.find(r => r.id === id);
  if (!entry) return;
  requireAdmin('غیرفعال‌کردن راهبر', async () => {
    entry.disabled = !entry.disabled;
    const pushed = await pushRoster();
    if (!pushed) admin.markRosterLocalOnly(entry.id);
    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', (entry.disabled ? 'غیرفعال شد' : 'فعال شد') + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'));
    refreshAdminSettings();
    toast(pushed ? ('«' + entry.name + '» ' + (entry.disabled ? 'غیرفعال شد.' : 'فعال شد.')) : 'روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد.');
  }, 'sup');
}

// حذف سرپرست.
// Removes the admin.''', 'T15 AD pick + toggle functions')

# T16 — wire the AD button (after the add-operator button handler).
rep(TPL, r'''  }, 'sup');
};

/* ---- header badge ---- */''', r'''  }, 'sup');
};
document.getElementById('adminAddFromAdBtn').onclick = () => requireAdmin('انتخاب راهبر از AD', () => openAdPickDialog(), 'sup');

/* ---- header badge ---- */''', 'T16 AD button wiring')

# T17 — roster row: AD / test / disabled badges + AD-aware password line.
rep(TPL, r'''        <div class="admin-pw-info"><b>${esc(r.name)}</b>${admin.isRosterLocalOnly(r.id) ? ' <span class="badge-local-only">فقط محلی</span>' : ''}<div class="meta">${r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است'}</div></div>''', r'''        <div class="admin-pw-info"><b>${esc(r.name)}</b>${admin.isRosterLocalOnly(r.id) ? ' <span class="badge-local-only">فقط محلی</span>' : ''}${r.adLinked ? ' <span class="badge-ad">AD</span>' : ''}${r.test ? ' <span class="badge-test">تستی</span>' : ''}${r.disabled ? ' <span class="badge-disabled">غیرفعال</span>' : ''}<div class="meta">${r.adLinked ? 'ورود با رمز AD — بدون رمز موقت' : (r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است')}</div></div>''', 'T17a roster row badges')
rep(TPL, r'''        <button class="btn ghost" data-reset="${r.id}" type="button">بازنشانی رمز</button>''', r'''        ${r.adLinked ? '' : '<button class="btn ghost" data-reset="${r.id}" type="button">بازنشانی رمز</button>'}''', 'T17b hide reset for AD-linked')
rep(TPL, r'''        <button class="btn ghost" data-remove="${r.id}" type="button">حذف</button>''', r'''        <button class="btn ghost" data-remove="${r.id}" type="button">حذف</button>
        <button class="btn ghost" data-toggle-disabled="${r.id}" type="button">${r.disabled ? 'فعال‌کردن' : 'غیرفعال‌کردن'}</button>''', 'T17c toggle-disabled button')
rep(TPL, r'''    list.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => removeAdmin(b.dataset.remove));''', r'''    list.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => removeAdmin(b.dataset.remove));
    list.querySelectorAll('[data-toggle-disabled]').forEach(b => b.onclick = () => toggleAdminDisabled(b.dataset.toggleDisabled));''', 'T17d toggle-disabled wiring')

# T18 — badge CSS (next to .badge-local-only).
rep(TPL, r'''[data-theme="dark"] .badge-local-only { background: #4a3a10; color: #ffd970; border-color: #8a6d1b; }''', r'''[data-theme="dark"] .badge-local-only { background: #4a3a10; color: #ffd970; border-color: #8a6d1b; }
.badge-ad { display: inline-block; background: #e7f0fe; color: #174ea6; border: 1px solid #8ab4f8; border-radius: 4px; padding: 0 6px; margin-inline-start: 4px; font-size: 11px; } /*v2.13-AD-ROSTER*/
.badge-test { display: inline-block; background: #f3e8fd; color: #6c3483; border: 1px solid #c39bd3; border-radius: 4px; padding: 0 6px; margin-inline-start: 4px; font-size: 11px; } /*v2.13-TEST-OP*/
.badge-disabled { display: inline-block; background: #fdecea; color: #9c2b2e; border: 1px solid #f5a3a3; border-radius: 4px; padding: 0 6px; margin-inline-start: 4px; font-size: 11px; } /*v2.13-TEST-OP*/
[data-theme="dark"] .badge-ad { background: #1a2f52; color: #a8c7fa; border-color: #3b5b8c; }
[data-theme="dark"] .badge-test { background: #33244a; color: #d7bde2; border-color: #6c3483; }
[data-theme="dark"] .badge-disabled { background: #4a1f1f; color: #f5a3a3; border-color: #7b2d2d; }''', 'T18 badge CSS')

# T19 — mergeRoster carries the three flags (local branch, new-entry
# projection, equal-version comparison). The equal-version projection matters
# because the test operator is seeded with NO roster-version bump — without
# the flags in the comparison, the client would never notice it.
rep(TPL, r'''          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;''', r'''          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;
          if (sr.adLinked !== undefined) local.adLinked = !!sr.adLinked;
          if (sr.disabled !== undefined) local.disabled = !!sr.disabled;
          if (sr.test !== undefined) local.test = !!sr.test;''', 'T19a mergeRoster local branch')
rep(TPL, r'''        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [] };''', r'''        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [], adLinked: !!sr.adLinked, disabled: !!sr.disabled, test: !!sr.test };''', 'T19b mergeRoster new-entry projection')
rep(TPL, r'''      } else if (JSON.stringify((srvRoster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] })))) {''', r'''      } else if (JSON.stringify((srvRoster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [], adLinked: !!r.adLinked, disabled: !!r.disabled, test: !!r.test })))) {''', 'T19c mergeRoster equal-version projection')

# T20 — drive-by fix: three stale hints still claim a new operator's default
# password is 1234 (the temp password has been random since v2; AD-linked
# operators have none at all). The v2.12 builder fixed the toast but missed
# these three sentences.
rep_all(TPL, 'رمز پیش‌فرض هر راهبر تازه ۱۲۳۴ است و راهبر موقع اولین ویرایش باید عوضش کند', 'رمز موقت هر راهبر تازه تصادفی است و فقط یک بار به سرپرست نشان داده می‌شود؛ راهبر موقع اولین ورود باید عوضش کند', 'T20 stale 1234 hints', 3)
rep(TPL, 'اگر راهبری رمزش را فراموش کند، سرپرست از همین‌جا رمزش را به پیش‌فرض برمی‌گرداند.', 'اگر راهبری رمزش را فراموش کند، سرپرست از همین‌جا برایش رمز موقت تازه می‌سازد.', 'T20b stale reset hint')

print('PART 2b done (AD roster + test operator client).')

# =====================================================================
# PART 3 — drivers (roster count 32 -> 33, org 429 retry) + build assert
# =====================================================================
DRV = U / 'driver'

# The seeded test operator makes the pilot roster 33 entries (was 32).
# check-v244.js uses ">= 32" already — no change needed there.
for name in ('check-v27.js', 'check-v29.js', 'check-v210.js', 'check-v211.js', 'check-v212.js'):
    f = DRV / name
    rep(f, '(32 entries)', '(33 entries)', f'D-{name} name')
    rep(f, 'length === 32', 'length === 33', f'D-{name} assert')

# T-org: retry on 429 in check-org.js srvCall (driver-only; the server rate
# limiter is deliberate and untouched). A 429 means the request was refused,
# never executed, so retrying is safe.
ORG = DRV / 'check-org.js'
rep(ORG, r'''function srvCall(path, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}''', r'''/* v2.13-ORG-RETRY: retry on 429 (the auth rate limiter, CC6.8 — 10 verify
   calls per minute per IP). The v212 driver fires 8-10 verify calls in one
   minute, so the org driver right after it hits the limiter and S1 flakes
   (7/7 when run alone). A 429 means the request was refused, never
   executed, so retrying is safe. Delays 15/20/25s cover the 1-minute
   window; the server and the limiter are untouched (deliberate, security). */
async function srvCall(path, body, attempt) {
  attempt = attempt || 0;
  const res = await new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
  if (res.status === 429 && attempt < 3) {
    await sleep([15000, 20000, 25000][attempt]);
    return srvCall(path, body, attempt + 1);
  }
  return res;
}''', 'D-org 429 retry')

# Build assert bump (root build_v2.py — the work/ copy is stale, never used).
rep(U / 'build_v2.py', r"""    assert 'v2.12 • شبکه‌ای' in tpl  # v2.12""", r"""    assert 'v2.13 • شبکه‌ای' in tpl  # v2.13""", 'B-build assert')

print('PART 3 done (drivers + build assert).')

# =====================================================================
# Verification — marker counts (fail loud on a missing marker)
# =====================================================================
import subprocess


def must_have(path, marker, minimum=1):
    n = path.read_text(encoding='utf-8').count(marker)
    print(f'{path.name}: {marker} x{n}')
    if n < minimum:
        print(f'FAIL: {marker} missing in {path.name}')
        sys.exit(1)


must_have(TPL, 'v2.13-SERVER-FIRST', 10)
must_have(TPL, 'v2.13-AD-ROSTER', 5)
must_have(TPL, 'v2.13-TEST-OP', 5)
must_have(TPL, 'v2.13 • شبکه‌ای', 2)
must_have(MAIN, 'v2.13-AD-ROSTER', 2)
must_have(MAIN, 'v2.13-TEST-OP', 5)
must_have(OPS, 'v2.13-TEST-OP', 1)
must_have(ORG, 'v2.13-ORG-RETRY', 1)
# No stale "offline — personal data" text may remain in the client.
t = TPL.read_text(encoding='utf-8')
for stale in ('آفلاین — داده شخصی', 'حالت آفلاین'):
    if stale in t:
        print(f'FAIL: stale text still present: {stale}')
        sys.exit(1)
print('VERIFY OK — all markers present, no stale offline text.')

# T21 — two more user-facing "offline mode" phrases found by the final
# verify sweep (probe fallback + adCall guard). Applied by hand-edit after
# the main run; kept here so the script documents the full patch.
# (Not re-runnable as a whole — G1..T20 already applied.)
#   'در حالت آفلاین فقط آدرس http(s) پروب می‌شود' -> 'بدون سرور فقط آدرس http(s) پروب می‌شود'
#   'برای کار با AD باید به سرور وصل باشی (حالت آفلاین).' -> '... (سرور در دسترس نیست).'

# G9 — loadAdmin fresh-server seed (found by the v213 driver run, 13 Nov 2026):
# when admin.json did not exist, loadAdmin returned early and the seed never
# ran — the file was only created later by the supervisor setup, so the test
# operator appeared one restart late (the v213 run read 32 entries, not 33).
# Fix: only return early on a real read error; on NotExist, fall through with
# an empty adminCreds so the keys + seeded test operator persist on first boot.
#   old: data, err := os.ReadFile(s.adminPath); if err != nil { warn-if-not-notexist; return }; var a adminCreds; if unmarshal err { return }
#   new: var a adminCreds first; on NotExist fall through; unmarshal only when the read succeeded.

# G10 — init() closes the server-down dialog on success (found by the v26
# driver run, 13 Nov 2026): the boot chain opens the dialog when the app
# starts with no server URL, and a later successful init() never closed it,
# so it covered every screenshot (v26 shots 35/36/37 were 26917-byte captures
# of the dialog while all functional checks passed). Fix: closeServerDown()
# in init()'s success path and in the 401 branch (the server answered).
#   (a) 401 branch: ... this.online = true; this.setStatus(); this.closeServerDown(); ...
#   (b) success path: after this.setStatus(); ... this.closeServerDown(); before admin.syncWithServer();

# G11 — validRosterEntry accepts bcrypt-stored hashes (found by the v212
# driver run, 13 Nov 2026): after the client learns the seeded test-op via
# merge, its entry has no salt/hash; the G5 fill restores the server's stored
# bcrypt hash — but validRosterEntry demanded 64-hex, so every roster/sync
# push carrying test-op failed with 400 and renames/removals never reached
# the server (V212-18/21; the server log showed only 3 sync POSTs, all
# before the client learned test-op). The v213 driver passed only because
# the test-op login had filled the client's entry with a 64-hex hash.
# The stored bcrypt hash is the server's own credential (previously
# validated + bcrypt-stored), so accepting it is safe; the roster/add path
# is unaffected (clients send 64-hex). Fix: (64-hex) OR bcryptStored(hash).
