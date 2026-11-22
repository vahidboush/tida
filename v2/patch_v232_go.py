#!/usr/bin/env python3
# patch_v232_go.py — v2.32 Go patches (items 43/44/16 + ADACCESS §2(د)).
# Anchor-based, idempotent, fail-loud. Run from ~/workspace/kb-app/v2:
#   python3 patch_v232_go.py
# Re-running after success is a no-op (every rep skips when its
# replacement is already present) — VERIFIED 21 Nov 2026 on the
# pre-gofmt tree (two consecutive runs: all applied once, all skipped
# on the second run). NOTE: gofmt -w was then run on ad_sync.go, ad.go,
# ad_mgmt.go and main.go, which re-aligned struct fields and route
# comments; three reps (ADSYNC-ROUTE, ADSYNC-SETTINGS-FIELDS,
# ADACCESS-STATUS) fail-loud on their anchors if re-run after gofmt.
# That is the safe failure mode, not a silent duplicate — do NOT
# re-run this script on the gofmt-formatted tree. The
# ADFIELDS-STATUS rep below was applied directly (post-gofmt) and is
# recorded here for the record, with post-gofmt text.
import sys

MARK = "v2.32"
fails = []
done = []
skipped = []

def rep(path, old, new, marker):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    # Idempotency: skip when the replacement is already in place. (The
    # marker label is only for reporting; the check must be on the new
    # content itself — checking the label alone re-applied insert-after
    # reps on the second run, duplicating blocks.)
    if new in text:
        skipped.append(marker)
        return
    if old not in text:
        fails.append(f"{path}: anchor not found for {marker}")
        return
    if text.count(old) != 1:
        fails.append(f"{path}: anchor not unique ({text.count(old)}x) for {marker}")
        return
    text = text.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    done.append(marker)

def dele(path, old, marker):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if old not in text:
        skipped.append(marker)
        return
    if old not in text:
        fails.append(f"{path}: anchor not found for {marker}")
        return
    if text.count(old) != 1:
        fails.append(f"{path}: anchor not unique ({text.count(old)}x) for {marker}")
        return
    text = text.replace(old, "", 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    done.append(marker)

W = "work/"

# ---------- main.go: sync single-flight fields on the server struct ----------
rep(W + "main.go",
    "\tauditMu         sync.Mutex        /*v2: guards server_audit hash chain */\n",
    "\tauditMu         sync.Mutex        /*v2: guards server_audit hash chain */\n"
    "\tsyncMu          sync.Mutex        /*v2.32-ADSYNC: guards syncRunning */\n"
    "\tsyncRunning     bool              /*v2.32-ADSYNC: an AD sync cycle is in flight */\n",
    "v2.32-ADSYNC-SERVER-FIELDS")

# ---------- main.go: version bump ----------
rep(W + "main.go",
    'const appVersion = "2.31"',
    'const appVersion = "2.32" /*v2.32*/',
    "v2.32-VERSION")

# ---------- main.go: sync-now route ----------
rep(W + "main.go",
    '\tmux.HandleFunc("/api/ad/users/import-list", s.withCORS(s.handleADUsersImportList)) /*v2.28-AD-BULK-IMPORT*/',
    '\tmux.HandleFunc("/api/ad/users/import-list", s.withCORS(s.handleADUsersImportList)) /*v2.28-AD-BULK-IMPORT*/\n'
    '\tmux.HandleFunc("/api/ad/sync-now", s.withCORS(s.handleADSyncNow)) /*v2.32-ADSYNC: manual sync trigger (perm-gated) */',
    "v2.32-ADSYNC-ROUTE")

# ---------- main.go: sync ticker next to the backup ticker ----------
rep(W + "main.go",
    "\tgo func() {\n"
    "\t\tfor {\n"
    "\t\t\ttime.Sleep(time.Duration(s.getRetention().BackupIntervalH) * time.Hour)\n"
    "\t\t\ts.mu.RLock()\n"
    "\t\t\ts.backup()\n"
    "\t\t\ts.mu.RUnlock()\n"
    "\t\t}\n"
    "\t}()\n",
    "\tgo func() {\n"
    "\t\tfor {\n"
    "\t\t\ttime.Sleep(time.Duration(s.getRetention().BackupIntervalH) * time.Hour)\n"
    "\t\t\ts.mu.RLock()\n"
    "\t\t\ts.backup()\n"
    "\t\t\ts.mu.RUnlock()\n"
    "\t\t}\n"
    "\t}()\n"
    "\t// v2.32-ADSYNC: automatic AD -> system sync on the supervisor-\n"
    "\t// configured interval (default 6h, 1-24h). The interval is re-read\n"
    "\t// every cycle; while the sync is disabled the ticker re-checks\n"
    "\t// hourly so enabling takes effect without a restart.\n"
    "\tgo func() {\n"
    "\t\tfor {\n"
    "\t\t\tinterval := s.adSyncIntervalH()\n"
    "\t\t\tif !s.adSyncEnabled() {\n"
    "\t\t\t\tinterval = 1\n"
    "\t\t\t}\n"
    "\t\t\ttime.Sleep(time.Duration(interval) * time.Hour)\n"
    "\t\t\tif s.adSyncEnabled() {\n"
    "\t\t\t\ts.runADSyncCycle()\n"
    "\t\t\t}\n"
    "\t\t}\n"
    "\t}()\n",
    "v2.32-ADSYNC-TICKER")

# ---------- ad.go: adSettings gains sync + field + access config ----------
rep(W + "ad.go",
    "\tSafetyLock        bool   `json:\"safetyLock\"`        // v2.28-AD-SAFETY-LOCK: while true, every AD write is refused with 403\n"
    "\tSafetyLockVersion string `json:\"safetyLockVersion\"` // app version the lock was last unlocked for\n"
    "}",
    "\tSafetyLock        bool   `json:\"safetyLock\"`        // v2.28-AD-SAFETY-LOCK: while true, every AD write is refused with 403\n"
    "\tSafetyLockVersion string `json:\"safetyLockVersion\"` // app version the lock was last unlocked for\n"
    "\t// v2.32-ADSYNC (item 44): automatic sync config — enabled flag,\n"
    "\t// interval hours (1-24, default 6), and the per-field show/sync\n"
    "\t// ticks (plan §2(ب)). LastSync* is the last cycle's outcome.\n"
    "\tSyncEnabled     bool              `json:\"syncEnabled\"`\n"
    "\tSyncIntervalHours int             `json:\"syncIntervalHours\"`\n"
    "\tFieldShow       map[string]bool   `json:\"fieldShow\"`\n"
    "\tFieldSync       map[string]bool   `json:\"fieldSync\"`\n"
    "\tLastSyncAt      string            `json:\"lastSyncAt\"`\n"
    "\tLastSyncResult  string            `json:\"lastSyncResult\"`\n"
    "\tLastSyncChanged int               `json:\"lastSyncChanged\"`\n"
    "\tLastSyncTotal   int               `json:\"lastSyncTotal\"`\n"
    "\t// v2.32-ADACCESS (plan §2(د)): per-role AD tables — roleID ->\n"
    "\t// permission key -> allowed. Absent = denied (default off).\n"
    "\tADRolePerms  map[string]map[string]bool `json:\"adRolePerms\"`\n"
    "\tADFieldPerms map[string]map[string]bool `json:\"adFieldPerms\"`\n"
    "}",
    "v2.32-ADSYNC-SETTINGS-FIELDS")

# ---------- ad.go: handleADStatus gains perms + settings + catalogues ----------
rep(W + "ad.go",
    '''func (s *server) handleADStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	s.mu.RLock()
	ad := s.admin.AD
	s.mu.RUnlock()
	// No secrets here: the service password is never returned. bindDN and
	// ouMap are configuration (not secrets) and the settings form needs
	// them to show the current values.
	writeJSON(w, http.StatusOK, map[string]any{
		"configured": ad.configured(), "enabled": ad.Enabled,
		"host": ad.Host, "port": ad.effectivePort(), "useTLS": ad.UseTLS,
		"startTLS": ad.StartTLS, "allowInsecure": ad.AllowInsecure,
		"domain": ad.effectiveDomain(), /* v2.30-AD-DOMAIN (item 16) */
		"baseDN": ad.BaseDN, "bindDN": ad.BindDN, "ouMap": ad.OUMap,
		"ouMappedUnits": len(ad.OUMap),
		"safetyLock": adWritesLocked(ad), "safetyLockVersion": ad.SafetyLockVersion,
	})
}''',
    '''func (s *server) handleADStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// v2.32-ADACCESS: the caller is identified by an optional token
	// (same sources as tokenFromRequest). With a valid session token the
	// response carries the caller's effective AD permissions (its own —
	// never another role's) and, when the caller may view the AD
	// settings, the full sync/field/access configuration. Without a
	// token the response stays the public operational status it always
	// was. The catalogues are static and go to every caller.
	running := s.adSyncRunning()
	s.mu.RLock()
	ad := s.admin.AD
	resp := map[string]any{
		"configured": ad.configured(), "enabled": ad.Enabled,
		"host": ad.Host, "port": ad.effectivePort(), "useTLS": ad.UseTLS,
		"startTLS": ad.StartTLS, "allowInsecure": ad.AllowInsecure,
		"domain": ad.effectiveDomain(), /* v2.30-AD-DOMAIN (item 16) */
		"baseDN": ad.BaseDN, "bindDN": ad.BindDN, "ouMap": ad.OUMap,
		"ouMappedUnits": len(ad.OUMap),
		"safetyLock": adWritesLocked(ad), "safetyLockVersion": ad.SafetyLockVersion,
		"syncRunning": running,
		"adPermCatalog":   adActionPermCatalog,
		"adFieldCatalog":  adFieldPermCatalog,
		"adSyncCatalog":   adSyncFieldCatalog,
	}
	if tok := tokenFromRequest(r); tok != "" {
		if _, ok := s.adminTokenValid(tok, "session", s.clientIP(r)); ok {
			v := s.requestView(tok, s.clientIP(r))
			resp["perms"] = v.adPerms
			resp["fieldPerms"] = v.adFieldPerms
			if v.full || v.adPerms["viewSettings"] {
				cfg := ad.adSyncDefaults()
				resp["settings"] = map[string]any{
					"syncEnabled": cfg.SyncEnabled, "syncIntervalHours": cfg.SyncIntervalHours,
					"fieldShow": cfg.FieldShow, "fieldSync": cfg.FieldSync,
					"adRolePerms": cfg.ADRolePerms, "adFieldPerms": cfg.ADFieldPerms,
					"lastSyncAt": cfg.LastSyncAt, "lastSyncResult": cfg.LastSyncResult,
					"lastSyncChanged": cfg.LastSyncChanged, "lastSyncTotal": cfg.LastSyncTotal,
				}
			}
		}
	}
	s.mu.RUnlock()
	// No secrets here: the service password is never returned. bindDN and
	// ouMap are configuration (not secrets) and the settings form needs
	// them to show the current values.
	writeJSON(w, http.StatusOK, resp)
}''',
    "v2.32-ADACCESS-STATUS")

print("part1 done:", len(done), "skipped:", len(skipped), "fails:", len(fails))
for f in fails:
    print("FAIL:", f)
if fails:
    sys.exit(1)
#!/usr/bin/env python3
# patch_v232_go.py — PART 2 (appended): handleADSettings rewrite + ad_mgmt + roles + records.
# This file is appended to patch_v232_go.py by the builder; run patch_v232_go.py.
import sys

# ---------- ad.go: handleADSettings — per-part authorization (v2.32-ADACCESS) ----------
OLD_SETTINGS_FN = '''// هندلر ذخیره تنظیمات AD (فقط سرپرست).
// Handler: save AD settings (supervisor only).
func (s *server) handleADSettings(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token         string            `json:"token"`
		Enabled       bool              `json:"enabled"`
		Host          string            `json:"host"`
		Domain        string            `json:"domain"` /* v2.30-AD-DOMAIN (item 16) */
		Port          int               `json:"port"`
		UseTLS        bool              `json:"useTLS"`
		StartTLS      bool              `json:"startTLS"`
		AllowInsecure bool              `json:"allowInsecure"`
		BaseDN        string            `json:"baseDN"`
		BindDN        string            `json:"bindDN"`
		Password      string            `json:"password"` // empty = keep existing
		OUMap         map[string]string `json:"ouMap"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	st := adSettings{
		Enabled: req.Enabled, Host: strings.TrimSpace(req.Host), Port: req.Port, Domain: strings.TrimSpace(req.Domain),
		UseTLS: req.UseTLS, StartTLS: req.StartTLS, AllowInsecure: req.AllowInsecure,
		BaseDN: strings.TrimSpace(req.BaseDN), BindDN: strings.TrimSpace(req.BindDN),
		OUMap: req.OUMap, UpdatedAt: time.Now().Format(time.RFC3339),
	}
	st.normalizeAD() /* v2.30-AD-DOMAIN (item 16): default domain + derive Base DN when empty */
	if st.OUMap == nil {
		st.OUMap = map[string]string{}
	}
	// v2 SECURITY: an enabled AD connection without LDAPS/StartTLS is
	// refused outright — the old "plain LDAP, read-only" mode is gone.
	if st.Enabled && !st.secureChannel() {
		writeAdminErr(w, http.StatusBadRequest, "AD requires a secure channel (LDAPS or StartTLS); plain LDAP is not accepted")
		return
	}
	if err := adValidateSettings(st); err != nil {
		writeAdminErr(w, http.StatusBadRequest, err.Error())
		return
	}
	old := s.admin.AD
	st.EncPassword, st.EncSalt = old.EncPassword, old.EncSalt
	st.SafetyLock, st.SafetyLockVersion = old.SafetyLock, old.SafetyLockVersion
	if req.Password != "" {
		key, err := s.adSeedKey()
		if err != nil {
			writeAdminErr(w, http.StatusBadRequest, err.Error())
			return
		}
		enc, salt, err := adEncryptWithKey(key, req.Password)
		if err != nil {
			writeAdminErr(w, http.StatusBadRequest, err.Error())
			return
		}
		st.EncPassword, st.EncSalt = enc, salt
	}
	if st.Enabled && st.EncPassword == "" {
		writeAdminErr(w, http.StatusBadRequest, "service account password required to enable AD")
		return
	}
// v2.28-AD-SAFETY-LOCK: changing any connection setting invalidates the
	// unlock — the lock comes back ON until the supervisor re-accepts.
	ouChanged := len(old.OUMap) != len(st.OUMap)
	if !ouChanged {
		for k, v := range st.OUMap {
			if old.OUMap[k] != v {
				ouChanged = true
				break
			}
		}
	}
	if old.Enabled != st.Enabled || old.Host != st.Host || old.Port != st.Port || old.Domain != st.Domain ||
		old.UseTLS != st.UseTLS || old.StartTLS != st.StartTLS || old.AllowInsecure != st.AllowInsecure ||
		old.BaseDN != st.BaseDN || old.BindDN != st.BindDN || req.Password != "" || ouChanged {
		st.SafetyLock = true
	}
	s.admin.AD = st
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	log.Printf("AD settings saved (enabled=%v host=%s domain=%s baseDN=%s ouMap=%d)", st.Enabled, st.Host, st.Domain, st.BaseDN, len(st.OUMap))
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}'''

NEW_SETTINGS_FN = '''// هندلر ذخیره تنظیمات AD.
// Handler: save AD settings. Any valid session token may call it, but each
// part is authorized separately (v2.32-ADACCESS, plan §2(د)): the
// connection (and the sync on/off switch, which is not one of the 7
// delegated actions) stays supervisor-only; the sync interval needs the
// changeInterval tick; the field ticks need changeFields; the access
// tables stay supervisor-only. The sync/access fields are pointers or
// maps: an omitted field keeps the stored value, so an older client
// cannot wipe the sync config by saving without them.
func (s *server) handleADSettings(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token         string            `json:"token"`
		Enabled       bool              `json:"enabled"`
		Host          string            `json:"host"`
		Domain        string            `json:"domain"` /* v2.30-AD-DOMAIN (item 16) */
		Port          int               `json:"port"`
		UseTLS        bool              `json:"useTLS"`
		StartTLS      bool              `json:"startTLS"`
		AllowInsecure bool              `json:"allowInsecure"`
		BaseDN        string            `json:"baseDN"`
		BindDN        string            `json:"bindDN"`
		Password      string            `json:"password"` // empty = keep existing
		OUMap         map[string]string `json:"ouMap"`
		SyncEnabled     *bool                         `json:"syncEnabled"`     /* v2.32-ADSYNC */
		SyncIntervalHours *int                      `json:"syncIntervalHours"` /* v2.32-ADSYNC */
		FieldShow       map[string]bool             `json:"fieldShow"`       /* v2.32-ADSYNC */
		FieldSync       map[string]bool             `json:"fieldSync"`       /* v2.32-ADSYNC */
		ADRolePerms     map[string]map[string]bool  `json:"adRolePerms"`     /* v2.32-ADACCESS */
		ADFieldPerms    map[string]map[string]bool  `json:"adFieldPerms"`    /* v2.32-ADACCESS */
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.adminTokenValid(req.Token, "session", s.clientIP(r)); !ok {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	old := s.admin.AD
	// Effective new sync/access values: the request wins when present,
	// the stored value wins when omitted.
	syncEnabled := old.SyncEnabled
	if req.SyncEnabled != nil {
		syncEnabled = *req.SyncEnabled
	}
	syncInterval := old.SyncIntervalHours
	if req.SyncIntervalHours != nil {
		syncInterval = *req.SyncIntervalHours
	}
	fieldShow := old.FieldShow
	if req.FieldShow != nil {
		fieldShow = req.FieldShow
	}
	fieldSync := old.FieldSync
	if req.FieldSync != nil {
		fieldSync = req.FieldSync
	}
	rolePerms := old.ADRolePerms
	if req.ADRolePerms != nil {
		rolePerms = req.ADRolePerms
	}
	fieldPerms := old.ADFieldPerms
	if req.ADFieldPerms != nil {
		fieldPerms = req.ADFieldPerms
	}
	st := adSettings{
		Enabled: req.Enabled, Host: strings.TrimSpace(req.Host), Port: req.Port, Domain: strings.TrimSpace(req.Domain),
		UseTLS: req.UseTLS, StartTLS: req.StartTLS, AllowInsecure: req.AllowInsecure,
		BaseDN: strings.TrimSpace(req.BaseDN), BindDN: strings.TrimSpace(req.BindDN),
		OUMap: req.OUMap, UpdatedAt: time.Now().Format(time.RFC3339),
		SyncEnabled: syncEnabled, SyncIntervalHours: syncInterval,
		FieldShow: fieldShow, FieldSync: fieldSync,
		ADRolePerms: rolePerms, ADFieldPerms: fieldPerms,
	}
	st.normalizeAD() /* v2.30-AD-DOMAIN (item 16): default domain + derive Base DN when empty */
	if st.OUMap == nil {
		st.OUMap = map[string]string{}
	}
	st = st.adSyncDefaults()
	// v2 SECURITY: an enabled AD connection without LDAPS/StartTLS is
	// refused outright — the old "plain LDAP, read-only" mode is gone.
	if st.Enabled && !st.secureChannel() {
		writeAdminErr(w, http.StatusBadRequest, "AD requires a secure channel (LDAPS or StartTLS); plain LDAP is not accepted")
		return
	}
	if err := adValidateSettings(st); err != nil {
		writeAdminErr(w, http.StatusBadRequest, err.Error())
		return
	}
	// v2.32-ADACCESS: per-part authorization, comparing the effective new
	// state against the stored one. The stored side is normalized too,
	// so a pre-v2.30 admin.json (empty Domain, derived Base DN) does not
	// look "changed" when the client sends the effective values back.
	oldN := old
	oldN.normalizeAD()
	ouChanged := len(old.OUMap) != len(st.OUMap)
	if !ouChanged {
		for k, v := range st.OUMap {
			if old.OUMap[k] != v {
				ouChanged = true
				break
			}
		}
	}
	connChanged := oldN.Enabled != st.Enabled || oldN.Host != st.Host || oldN.Port != st.Port || oldN.Domain != st.Domain ||
		oldN.UseTLS != st.UseTLS || oldN.StartTLS != st.StartTLS || oldN.AllowInsecure != st.AllowInsecure ||
		oldN.BaseDN != st.BaseDN || oldN.BindDN != st.BindDN || req.Password != "" || ouChanged
	if connChanged && !view.full {
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: only the supervisor may change the AD connection")
		return
	}
	if st.SyncEnabled != old.SyncEnabled && !view.full {
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: only the supervisor may switch the AD sync on or off")
		return
	}
	if st.SyncIntervalHours != old.SyncIntervalHours && !view.full && !view.adPerms["changeInterval"] {
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not change the sync interval")
		return
	}
	if (!boolMapsEqual(st.FieldShow, old.FieldShow) || !boolMapsEqual(st.FieldSync, old.FieldSync)) && !view.full && !view.adPerms["changeFields"] {
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not change the AD field ticks")
		return
	}
	if (!nestedBoolMapsEqual(st.ADRolePerms, old.ADRolePerms) || !nestedBoolMapsEqual(st.ADFieldPerms, old.ADFieldPerms)) && !view.full {
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: only the supervisor may change the AD access tables")
		return
	}
	st.EncPassword, st.EncSalt = old.EncPassword, old.EncSalt
	st.SafetyLock, st.SafetyLockVersion = old.SafetyLock, old.SafetyLockVersion
	st.LastSyncAt, st.LastSyncResult = old.LastSyncAt, old.LastSyncResult
	st.LastSyncChanged, st.LastSyncTotal = old.LastSyncChanged, old.LastSyncTotal
	if req.Password != "" {
		key, err := s.adSeedKey()
		if err != nil {
			writeAdminErr(w, http.StatusBadRequest, err.Error())
			return
		}
		enc, salt, err := adEncryptWithKey(key, req.Password)
		if err != nil {
			writeAdminErr(w, http.StatusBadRequest, err.Error())
			return
		}
		st.EncPassword, st.EncSalt = enc, salt
	}
	if st.Enabled && st.EncPassword == "" {
		writeAdminErr(w, http.StatusBadRequest, "service account password required to enable AD")
		return
	}
// v2.28-AD-SAFETY-LOCK: changing any connection setting invalidates the
	// unlock — the lock comes back ON until the supervisor re-accepts.
	if connChanged {
		st.SafetyLock = true
	}
	s.admin.AD = st
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	log.Printf("AD settings saved (enabled=%v host=%s domain=%s baseDN=%s ouMap=%d)", st.Enabled, st.Host, st.Domain, st.BaseDN, len(st.OUMap))
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}'''

rep(W + "ad.go", OLD_SETTINGS_FN, NEW_SETTINGS_FN, "v2.32-ADACCESS-SETTINGS")

# ---------- ad_mgmt.go: Mail on the bulk person (v2.32-ADSYNC) ----------
rep(W + "ad_mgmt.go",
    "\tTitle       string `json:\"title\"`\n"
    "\tDN          string `json:\"dn\"`",
    "\tTitle       string `json:\"title\"`\n"
    "\tMail        string `json:\"mail\"` /*v2.32-ADSYNC: mail was fetched but dropped */\n"
    "\tDN          string `json:\"dn\"`",
    "v2.32-ADSYNC-BULK-MAIL-FIELD")
rep(W + "ad_mgmt.go",
    "\t\t\tTitle:      e.GetAttributeValue(\"title\"),\n",
    "\t\t\tTitle:      e.GetAttributeValue(\"title\"),\n"
    "\t\t\tMail:       e.GetAttributeValue(\"mail\"), /*v2.32-ADSYNC*/\n",
    "v2.32-ADSYNC-BULK-MAIL-FILL")

# ---------- ad_mgmt.go: lookup — fetchSingle tick (v2.32-ADACCESS) ----------
rep(W + "ad_mgmt.go",
    '''	nid := adNormNationalID(req.NationalID)
	if len(nid) != 10 {
		writeAdminErr(w, http.StatusBadRequest, "nationalId must be 10 digits")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true) // sup-only
	if !ok {
		s.mu.RUnlock()
		return
	}''',
    '''	nid := adNormNationalID(req.NationalID)
	if len(nid) != 10 {
		writeAdminErr(w, http.StatusBadRequest, "nationalId must be 10 digits")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the fetchSingle tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["fetchSingle"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not fetch a single user from AD")
		return
	}''',
    "v2.32-ADACCESS-LOOKUP")

# ---------- ad_mgmt.go: import-list — bulkImport tick (v2.32-ADACCESS) ----------
rep(W + "ad_mgmt.go",
    '''	var req struct {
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
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))''',
    '''	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the bulkImport tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["bulkImport"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not bulk-import from AD")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))''',
    "v2.32-ADACCESS-IMPORT-LIST")

# ---------- ad_mgmt.go: create — createUser tick (v2.32-ADACCESS) ----------
rep(W + "ad_mgmt.go",
    '''		TempPassword string `json:"tempPassword"` // empty = server generates
		AblaghRef    string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true)
	if !ok {
		s.mu.RUnlock()
		return
	}''',
    '''		TempPassword string `json:"tempPassword"` // empty = server generates
		AblaghRef    string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	actor, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // v2.32-ADACCESS: any valid session token, then the createUser tick
	if !ok {
		s.mu.RUnlock()
		return
	}
	if view := s.requestView(req.Token, s.clientIP(r)); !view.full && !view.adPerms["createUser"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not create a user in AD")
		return
	}''',
    "v2.32-ADACCESS-CREATE")

# ---------- roles.go: roleView carries the role + effective AD perms ----------
rep(W + "roles.go",
    """	// Identity of the caller, from the session token ("" for sup and
	// for bootstrap callers without a token).
	operatorID  string
	serverScope []string""",
    """	// Identity of the caller, from the session token ("" for sup and
	// for bootstrap callers without a token).
	operatorID  string
	serverScope []string
	// roleID + effective AD permissions (v2.32-ADACCESS, plan §2(د)):
	// resolved in requestView from the token's RoleID and the AD
	// settings tables. full views get every tick.
	roleID       string
	adPerms      map[string]bool
	adFieldPerms map[string]bool""",
    "v2.32-ADACCESS-VIEW-FIELDS")

# ---------- roles.go: requestView resolves the AD perms ----------
rep(W + "roles.go",
    """		if t, ok := s.adminTokenValid(tok, "session", ip); ok {
			v := viewForRole(t.Level, t.RoleID)
			v.operatorID = t.OperatorID""",
    """		if t, ok := s.adminTokenValid(tok, "session", ip); ok {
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
			}""",
    "v2.32-ADACCESS-VIEW-RESOLVE")

# ---------- roles.go: post leaves the v2.17 key lock (v2.32-ADACCESS) ----------
rep(W + "roles.go",
    """// userKeyFields are the identity/ابلاغ fields only the supervisor (or an
// operator the supervisor granted) may change on an existing user record.
// v2.17-KEY-LOCK.
var userKeyFields = []string{"nationalId", "firstName", "lastName", "post", "unit", "ou", "office"}""",
    """// userKeyFields are the identity fields only the supervisor (or an
// operator the supervisor granted) may change on an existing user record.
// v2.17-KEY-LOCK. v2.32-ADACCESS: post left this list — the user put it in
// the operator's editable set (plan §2(د)), so the per-role field table
// governs it now; the other six stay key-locked.
var userKeyFields = []string{"nationalId", "firstName", "lastName", "unit", "ou", "office"}""",
    "v2.32-ADACCESS-KEYFIELDS")

# ---------- roles.go: whole-state merge enforces the field table ----------
rep(W + "roles.go",
    """	if !v.full && !v.allowKeyEdit {
		req.Users = reinjectKeyFields(req.Users, s.state.Users)
	}""",
    """	if !v.full && !v.allowKeyEdit {
		req.Users = reinjectKeyFields(req.Users, s.state.Users)
	}
	// v2.32-ADACCESS: the per-role field table (plan §2(د)) — a
	// non-supervisor whole-state POST cannot change a user-form field
	// its role may not edit; the server copy wins for those fields.
	if !v.full {
		req.Users = reinjectUserFieldsForView(req.Users, s.state.Users, v.adFieldPerms)
	}""",
    "v2.32-ADACCESS-MERGE")

# ---------- records.go: diff path enforces the field table ----------
rep(W + "records.go",
    """			// v2.17-KEY-LOCK: without the grant, key identity/ابلاغ fields
			// on an existing user keep the server copy (the whole-state
			// POST enforces the same in mergeStatePostForView).
			if rec.Collection == "users" && !view.full && !view.allowKeyEdit {
				rec.Data = reinjectKeyFieldsOne(rec.Data, srv)
			}""",
    """			// v2.17-KEY-LOCK: without the grant, key identity/ابلاغ fields
			// on an existing user keep the server copy (the whole-state
			// POST enforces the same in mergeStatePostForView).
			if rec.Collection == "users" && !view.full && !view.allowKeyEdit {
				rec.Data = reinjectKeyFieldsOne(rec.Data, srv)
			}
			// v2.32-ADACCESS: the per-role field table — same reinject
			// rule on the diff path.
			if rec.Collection == "users" && !view.full {
				rec.Data = reinjectUserFieldsOne(rec.Data, srv, view.adFieldPerms)
			}""",
    "v2.32-ADACCESS-RECORDS")

# ---------- ad.go: status also returns fieldShow/fieldSync (v2.32-ADFIELDS) ----------
# Applied directly to the gofmt-formatted tree (see header note) and
# recorded here with post-gofmt text. The user form needs these for
# every valid role — which fields to show, which are AD-synced — not
# only for roles that may view the settings. UI config, not secrets.
rep(W + "ad.go",
    '''\t\t"adSyncCatalog":  adSyncFieldCatalog,
\t}''',
    '''\t\t"adSyncCatalog":  adSyncFieldCatalog,
\t\t"fieldShow":      ad.adSyncDefaults().FieldShow, /* v2.32-ADFIELDS: the user form needs these for every valid role (which fields to show, which are AD-synced) — UI config, not secrets */
\t\t"fieldSync":      ad.adSyncDefaults().FieldSync,
\t}''',
    "v2.32-ADFIELDS-STATUS")

print("part2 done:", len(done), "skipped:", len(skipped), "fails:", len(fails))
for f in fails:
    print("FAIL:", f)
if fails:
    sys.exit(1)
