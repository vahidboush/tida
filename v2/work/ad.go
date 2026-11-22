// ad.go — UNIFIED-v1 item 9: Active Directory integration (read + write).
//
// The Go server is the only component that talks LDAP; the browser cannot.
// Two operator write operations, both gated by a session token (sup/op):
//  1. Office + OU change after an employee's ابلاغ (appointment order):
//     writes physicalDeliveryOfficeName and moves the object between OUs
//     (ModifyDN with newSuperior). The ابلاغ reference is required and is
//     logged by the client in the change log; the server logs it too.
//  2. Employee password reset: sets a temporary password and forces a
//     change at next logon (pwdLastSet=0). Requires a secure channel
//     (LDAPS or StartTLS) because AD only accepts unicodePwd writes over one.
//
// Service-account password storage: AES-256-GCM encrypted in admin.json,
// key = SHA-256(supervisor password hash + salt). Changing the supervisor
// password re-encrypts it (see handleAdminChange). The ciphertext never
// leaves the server; /api/ad/status exposes no secrets.
//
// LDAP dialect: AD natively uses the unicodePwd attribute (quoted UTF-16LE).
// Generic LDAP servers (e.g. the OpenLDAP test server) do not have that
// attribute, so on error 17 (undefined attribute) or 53 (unwilling to
// perform) the code falls back to the LDAP Password Modify extended
// operation (RFC 3062), which OpenLDAP and AD both support. The response
// reports which method was used.
//
// NOTE: the final test against the organisation's real AD is still pending
// (no access to the DC from here); the wire tests here run against a local
// OpenLDAP server (see ldap-test/) plus unit tests for the AD-only encodings.
package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"strings"
	"time"
	"unicode/utf16"

	ldap "github.com/go-ldap/ldap/v3"
)

// adSettings is the AD/LDAP connection configuration, stored in admin.json.
// EncPassword is AES-256-GCM ciphertext (base64), never a plaintext password.
type adSettings struct {
	Enabled           bool              `json:"enabled"`
	Host              string            `json:"host"`
	Domain            string            `json:"domain"` /* v2.30-AD-DOMAIN (item 16): AD domain/realm (default am.local); Base DN derives from it when empty */
	Port              int               `json:"port"`
	UseTLS            bool              `json:"useTLS"`        // LDAPS
	StartTLS          bool              `json:"startTLS"`      // StartTLS on the plain port
	AllowInsecure     bool              `json:"allowInsecure"` // skip TLS cert verification (test / self-signed DC only)
	BaseDN            string            `json:"baseDN"`
	BindDN            string            `json:"bindDN"`
	EncPassword       string            `json:"encPassword"`
	EncSalt           string            `json:"encSalt"`
	OUMap             map[string]string `json:"ouMap"` // app unit name -> OU DN in AD
	UpdatedAt         string            `json:"updatedAt"`
	SafetyLock        bool              `json:"safetyLock"`        // v2.28-AD-SAFETY-LOCK: while true, every AD write is refused with 403
	SafetyLockVersion string            `json:"safetyLockVersion"` // app version the lock was last unlocked for
	// v2.32-ADSYNC (item 44): automatic sync config — enabled flag,
	// interval hours (1-24, default 6), and the per-field show/sync
	// ticks (plan §2(ب)). LastSync* is the last cycle's outcome.
	SyncEnabled       bool            `json:"syncEnabled"`
	SyncIntervalHours int             `json:"syncIntervalHours"`
	FieldShow         map[string]bool `json:"fieldShow"`
	FieldSync         map[string]bool `json:"fieldSync"`
	LastSyncAt        string          `json:"lastSyncAt"`
	LastSyncResult    string          `json:"lastSyncResult"`
	LastSyncChanged   int             `json:"lastSyncChanged"`
	LastSyncTotal     int             `json:"lastSyncTotal"`
	// v2.32-ADACCESS (plan §2(د)): per-role AD tables — roleID ->
	// permission key -> allowed. Absent = denied (default off).
	ADRolePerms  map[string]map[string]bool `json:"adRolePerms"`
	ADFieldPerms map[string]map[string]bool `json:"adFieldPerms"`
}

// AD وقتی پیکربندی‌شده حساب می‌شود که فعال باشد و هاست، BindDN و رمز سرویس داشته باشد.
// AD counts as configured only when enabled and host, bind DN and service password are set.
func (a adSettings) configured() bool {
	return a.Enabled && strings.TrimSpace(a.Host) != "" &&
		strings.TrimSpace(a.BindDN) != "" && a.EncPassword != ""
}

// قفل ایمنی AD: وقتی روشن است هیچ نوشتن در AD انجام نمی‌شود.
// The AD safety lock: while ON, every AD write is refused with 403.
// Default ON: a fresh install (zero settings, version "") and a new app
// version (version != appVersion) both lock, until the supervisor explicitly
// unlocks after the acceptance tests.
func adWritesLocked(st adSettings) bool {
	return st.SafetyLock || st.SafetyLockVersion != appVersion
}

// پورت مؤثر: پورت صریح، وگرنه ۶۳۶ برای TLS و ۳۸۹ برای LDAP ساده.
// Effective port: the explicit port, else 636 for TLS and 389 for plain LDAP.
func (a adSettings) effectivePort() int {
	if a.Port != 0 {
		return a.Port
	}
	if a.UseTLS {
		return 636
	}
	return 389
}

// آیا کانال امن است (TLS یا StartTLS).
// Whether the channel is secure (TLS or StartTLS).
func (a adSettings) secureChannel() bool { return a.UseTLS || a.StartTLS }

// effectiveDomain returns the configured AD domain, defaulting to
// am.local (the organisation's domain). v2.30-AD-DOMAIN (item 16).
func (a adSettings) effectiveDomain() string {
	if d := strings.TrimSpace(a.Domain); d != "" {
		return d
	}
	return "am.local"
}

// adBaseDNFromDomain builds a Base DN from a domain (am.local ->
// DC=am,DC=local). v2.30-AD-DOMAIN (item 16).
func adBaseDNFromDomain(domain string) (string, error) {
	domain = strings.TrimSpace(domain)
	if !adValidHost(domain) {
		return "", fmt.Errorf("bad domain")
	}
	parts := strings.Split(domain, ".")
	var b strings.Builder
	for i, p := range parts {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString("DC=")
		b.WriteString(p)
	}
	return b.String(), nil
}

// normalizeAD fills the defaults: an empty domain becomes am.local and
// an empty Base DN is derived from the domain. Call before validation.
// v2.30-AD-DOMAIN (item 16).
func (a *adSettings) normalizeAD() {
	if strings.TrimSpace(a.Domain) == "" {
		a.Domain = "am.local"
	}
	if strings.TrimSpace(a.BaseDN) == "" {
		if dn, err := adBaseDNFromDomain(a.Domain); err == nil {
			a.BaseDN = dn
		}
	}
}

// adKey derives the encryption key for the service password from the
// supervisor password hash stored in admin.json.
func adKey(supHash, saltHex string) ([]byte, error) {
	salt, err := hex.DecodeString(saltHex)
	if err != nil || len(salt) < 8 {
		return nil, fmt.Errorf("bad salt")
	}
	h := sha256.Sum256([]byte(supHash + ":" + saltHex))
	return h[:], nil
}

// رمز سرویس AD را با کلیدی مشتق از هش رمز سرپرست رمز می‌کند.
// Encrypts the AD service password with a key derived from the supervisor password hash.
func adEncryptServicePassword(supHash, plaintext string) (encB64, saltHex string, err error) {
	if supHash == "" {
		return "", "", fmt.Errorf("supervisor password required before saving AD credentials")
	}
	if len(plaintext) == 0 || len(plaintext) > 256 {
		return "", "", fmt.Errorf("bad password")
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", "", err
	}
	saltHex = hex.EncodeToString(salt)
	key, err := adKey(supHash, saltHex)
	if err != nil {
		return "", "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), saltHex, nil
}

// رمز سرویس ذخیره‌شده AD را برمی‌گرداند.
// Decrypts the stored AD service password.
func adDecryptServicePassword(supHash, encB64, saltHex string) (string, error) {
	key, err := adKey(supHash, saltHex)
	if err != nil {
		return "", err
	}
	raw, err := base64.StdEncoding.DecodeString(encB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", fmt.Errorf("ciphertext too short")
	}
	nonce, ct := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	pt, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return "", fmt.Errorf("decrypt failed")
	}
	return string(pt), nil
}

// adReencryptForNewSupHash is a no-op in v2: the AD service password is
// encrypted with the stable ADKeySeed, not with the supervisor hash, so
// changing the supervisor password no longer touches AD credentials.
// Kept for call compatibility.
func (s *server) adReencryptForNewSupHash(oldHash, newHash string) {}

// adSeedKey returns the 32-byte key for the AD service password, from the
// stable seed (hex). A fresh random seed is generated on first use.
func (s *server) adSeedKey() ([]byte, error) {
	if s.admin.ADKeySeed == "" {
		seed := make([]byte, 32)
		if _, err := rand.Read(seed); err != nil {
			return nil, err
		}
		s.admin.ADKeySeed = hex.EncodeToString(seed)
		if s.adminPath != "" {
			if err := s.saveAdminLocked(); err != nil {
				return nil, err
			}
		}
	}
	seed, err := hex.DecodeString(s.admin.ADKeySeed)
	if err != nil || len(seed) != 32 {
		return nil, fmt.Errorf("bad AD key seed")
	}
	return seed, nil
}

// رمزنگاری AES-GCM با کلید داده‌شده و نمک تازه.
// AES-GCM encryption with the given key and a fresh salt.
func adEncryptWithKey(key []byte, plaintext string) (encB64, saltHex string, err error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", "", err
	}
	saltHex = hex.EncodeToString(salt)
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), saltHex, nil
}

// رمزگشایی متناظر adEncryptWithKey.
// Decryption counterpart of adEncryptWithKey.
func adDecryptWithKey(key []byte, encB64, saltHex string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(encB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", fmt.Errorf("ciphertext too short")
	}
	nonce, ct := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	pt, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return "", fmt.Errorf("decrypt failed")
	}
	return string(pt), nil
}

// adDecryptServicePasswordForServer decrypts with the stable seed; if no
// seed exists yet (pre-v2 admin.json), it falls back to the legacy
// supervisor-hash-derived key.
func (s *server) adDecryptServicePasswordForServer(st adSettings) (string, error) {
	if s.admin.ADKeySeed != "" {
		key, err := s.adSeedKey()
		if err != nil {
			return "", err
		}
		return adDecryptWithKey(key, st.EncPassword, st.EncSalt)
	}
	return adDecryptServicePassword(s.admin.Sup.Hash, st.EncPassword, st.EncSalt)
}

// اعتبارسنجی نام هاست AD (حروف/عدد/نقطه/خط‌تیره، حداکثر ۲۵۳ نویسه).
// Validates an AD host name (letters/digits/dot/dash, max 253 chars).
func adValidHost(host string) bool {
	host = strings.TrimSpace(host)
	if host == "" || len(host) > 253 {
		return false
	}
	for _, c := range host {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// اعتبارسنجی کامل تنظیمات AD (هاست، پورت، رمز).
// Validates the full AD settings (host, port, password).
func adValidateSettings(st adSettings) error {
	if !adValidHost(st.Host) {
		return fmt.Errorf("bad host")
	}
	if strings.TrimSpace(st.Domain) != "" && !adValidHost(st.Domain) { /* v2.30-AD-DOMAIN (item 16) */
		return fmt.Errorf("bad domain")
	}
	if st.Port < 0 || st.Port > 65535 {
		return fmt.Errorf("bad port")
	}
	if strings.TrimSpace(st.BaseDN) == "" {
		return fmt.Errorf("baseDN required")
	}
	if _, err := ldap.ParseDN(st.BaseDN); err != nil {
		return fmt.Errorf("bad baseDN: %v", err)
	}
	if strings.TrimSpace(st.BindDN) == "" {
		return fmt.Errorf("bindDN required")
	}
	if _, err := ldap.ParseDN(st.BindDN); err != nil {
		return fmt.Errorf("bad bindDN: %v", err)
	}
	for unit, ou := range st.OUMap {
		if strings.TrimSpace(unit) == "" || strings.TrimSpace(ou) == "" {
			return fmt.Errorf("bad ouMap entry")
		}
		if _, err := ldap.ParseDN(ou); err != nil {
			return fmt.Errorf("bad ouMap OU %q: %v", ou, err)
		}
	}
	return nil
}

// adTLSConfig builds the TLS config for LDAPS/StartTLS.
func (s *server) adTLSConfig(st adSettings) *tls.Config {
	return &tls.Config{ServerName: strings.TrimSpace(st.Host), InsecureSkipVerify: st.AllowInsecure} //nolint:gosec // test/self-signed DCs only; default off
}

// adDial connects and binds as the service account. The caller closes it.
// v2 SECURITY: plain LDAP is refused here — every AD operation (read and
// write alike) requires LDAPS or StartTLS. Callers that need a user-facing
// message should use adDialSecure (same rule, friendly error).
func (s *server) adDial(st adSettings) (*ldap.Conn, error) {
	if !st.secureChannel() {
		return nil, fmt.Errorf("secure channel required: AD works only over LDAPS or StartTLS (insecure channel refused)")
	}
	pw, err := s.adDecryptServicePasswordForServer(st)
	if err != nil {
		return nil, fmt.Errorf("cannot decrypt service password (re-enter it in settings): %v", err)
	}
	host := strings.TrimSpace(st.Host)
	port := st.effectivePort()
	var conn *ldap.Conn
	if st.UseTLS {
		conn, err = ldap.DialURL(fmt.Sprintf("ldaps://%s:%d", host, port), ldap.DialWithTLSConfig(s.adTLSConfig(st)))
	} else {
		conn, err = ldap.DialURL(fmt.Sprintf("ldap://%s:%d", host, port))
	}
	if err != nil {
		return nil, fmt.Errorf("dial %s:%d: %v", host, port, err)
	}
	conn.SetTimeout(5 * time.Second)
	if st.StartTLS && !st.UseTLS {
		if err := conn.StartTLS(s.adTLSConfig(st)); err != nil {
			conn.Close()
			return nil, fmt.Errorf("startTLS: %v", err)
		}
	}
	if err := conn.Bind(st.BindDN, pw); err != nil {
		conn.Close()
		return nil, fmt.Errorf("bind as service account: %v", err)
	}
	return conn, nil
}

// tokenLevel returns the session level ("sup"/"op") for a token.
func (s *server) tokenLevel(tok, ip string) (string, bool) {
	if tok == "" {
		return "", false
	}
	t, ok := s.adminTokenValid(tok, "session", ip)
	if !ok {
		return "", false
	}
	return t.Level, true
}

// توکن نشست سرپرست معتبر است؟
// Whether a supervisor session token is valid.
func (s *server) supTokenValid(tok, ip string) bool {
	lvl, ok := s.tokenLevel(tok, ip)
	return ok && lvl == "sup"
}

// adUserInfo is what /api/ad/user/read returns.
type adUserInfo struct {
	DN          string `json:"dn"`
	CN          string `json:"cn"`
	SAM         string `json:"sam"`
	DisplayName string `json:"displayName"`
	Office      string `json:"office"`
	OU          string `json:"ou"`
	Mail        string `json:"mail"`
	Disabled    bool   `json:"disabled"`
}

// firstRDNComma finds the first top-level comma in a DN (skipping \XX
// escapes and quoted sections).
func firstRDNComma(dn string) int {
	inQuote := false
	for i := 0; i < len(dn); i++ {
		switch dn[i] {
		case '\\':
			i++ // skip the escaped char
		case '"':
			inQuote = !inQuote
		case ',':
			if !inQuote {
				return i
			}
		}
	}
	return -1
}

// cnOfDN returns the first RDN (usually CN=...) of a DN, in its original
// form (no re-escaping: ParseDN's RDN.String() escapes non-ASCII).
func cnOfDN(dn string) string {
	if _, err := ldap.ParseDN(dn); err != nil {
		return ""
	}
	i := firstRDNComma(dn)
	if i < 0 {
		return dn
	}
	return dn[:i]
}

// ouOfDN returns the parent DN (everything after the first RDN).
func ouOfDN(dn string) string {
	if _, err := ldap.ParseDN(dn); err != nil {
		return ""
	}
	i := firstRDNComma(dn)
	if i < 0 {
		return ""
	}
	return dn[i+1:]
}

// یک کاربر AD را با DN می‌خواند (cn، sAMAccountName، uid و...).
// Reads one AD user by DN (cn, sAMAccountName, uid, ...).
func adReadUser(conn *ldap.Conn, dn string) (adUserInfo, error) {
	req := ldap.NewSearchRequest(dn, ldap.ScopeBaseObject, ldap.NeverDerefAliases, 1, 0, false,
		"(objectClass=*)",
		[]string{"cn", "sAMAccountName", "uid", "displayName", "physicalDeliveryOfficeName", "mail", "userAccountControl"},
		nil)
	res, err := conn.Search(req)
	if err != nil {
		return adUserInfo{}, err
	}
	if len(res.Entries) == 0 {
		return adUserInfo{}, fmt.Errorf("no such object: %s", dn)
	}
	e := res.Entries[0]
	sam := e.GetAttributeValue("sAMAccountName")
	if sam == "" {
		sam = e.GetAttributeValue("uid") // generic LDAP servers have no sAMAccountName
	}
	disabled := false
	if uac := e.GetAttributeValue("userAccountControl"); uac != "" {
		var v int
		if _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
			disabled = true
		}
	}
	return adUserInfo{
		DN:          e.DN,
		CN:          e.GetAttributeValue("cn"),
		SAM:         sam,
		DisplayName: e.GetAttributeValue("displayName"),
		Office:      e.GetAttributeValue("physicalDeliveryOfficeName"),
		OU:          ouOfDN(e.DN),
		Mail:        e.GetAttributeValue("mail"),
		Disabled:    disabled,
	}, nil
}

// encodeUnicodePwd renders a password the way AD's unicodePwd wants it:
// quoted, UTF-16LE.
func encodeUnicodePwd(pw string) []byte {
	q := `"` + pw + `"`
	u16 := utf16.Encode([]rune(q))
	b := make([]byte, 0, len(u16)*2)
	for _, v := range u16 {
		b = append(b, byte(v), byte(v>>8))
	}
	return b
}

var tempPwUpper = "ABCDEFGHJKLMNPQRSTUVWXYZ" // no I, O
var tempPwLower = "abcdefghjkmnpqrstuvwxyz"  // no i, l, o
var tempPwDigit = "23456789"                 // no 0, 1
var tempPwSymbol = "!@#$%^&*"

// genTempPassword builds a 12-char password meeting AD complexity
// (3 of 4 classes; here all 4), shuffled with crypto randomness.
func genTempPassword() (string, error) {
	pick := func(set string) (byte, error) {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(set))))
		if err != nil {
			return 0, err
		}
		return set[n.Int64()], nil
	}
	chars := make([]byte, 0, 12)
	for i := 0; i < 3; i++ {
		for _, set := range []string{tempPwUpper, tempPwLower, tempPwDigit, tempPwSymbol} {
			c, err := pick(set)
			if err != nil {
				return "", err
			}
			chars = append(chars, c)
		}
	}
	// Fisher-Yates shuffle.
	for i := len(chars) - 1; i > 0; i-- {
		j, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return "", err
		}
		chars[i], chars[j.Int64()] = chars[j.Int64()], chars[i]
	}
	return string(chars), nil
}

// رمز موقت باید ۸ تا ۱۲۸ نویسه باشد.
// A temporary password must be 8-128 chars.
func validTempPassword(pw string) bool { return len(pw) >= 8 && len(pw) <= 128 }

// --- HTTP handlers ---

func (s *server) handleADStatus(w http.ResponseWriter, r *http.Request) {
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
		"safetyLock":    adWritesLocked(ad), "safetyLockVersion": ad.SafetyLockVersion,
		"syncRunning":    running,
		"adPermCatalog":  adActionPermCatalog,
		"adFieldCatalog": adFieldPermCatalog,
		"adSyncCatalog":  adSyncFieldCatalog,
		"fieldShow":      ad.adSyncDefaults().FieldShow, /* v2.32-ADFIELDS: the user form needs these for every valid role (which fields to show, which are AD-synced) — UI config, not secrets */
		"fieldSync":      ad.adSyncDefaults().FieldSync,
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
}

// هندلر ذخیره تنظیمات AD.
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
		Token             string                     `json:"token"`
		Enabled           bool                       `json:"enabled"`
		Host              string                     `json:"host"`
		Domain            string                     `json:"domain"` /* v2.30-AD-DOMAIN (item 16) */
		Port              int                        `json:"port"`
		UseTLS            bool                       `json:"useTLS"`
		StartTLS          bool                       `json:"startTLS"`
		AllowInsecure     bool                       `json:"allowInsecure"`
		BaseDN            string                     `json:"baseDN"`
		BindDN            string                     `json:"bindDN"`
		Password          string                     `json:"password"` // empty = keep existing
		OUMap             map[string]string          `json:"ouMap"`
		SyncEnabled       *bool                      `json:"syncEnabled"`       /* v2.32-ADSYNC */
		SyncIntervalHours *int                       `json:"syncIntervalHours"` /* v2.32-ADSYNC */
		FieldShow         map[string]bool            `json:"fieldShow"`         /* v2.32-ADSYNC */
		FieldSync         map[string]bool            `json:"fieldSync"`         /* v2.32-ADSYNC */
		ADRolePerms       map[string]map[string]bool `json:"adRolePerms"`       /* v2.32-ADACCESS */
		ADFieldPerms      map[string]map[string]bool `json:"adFieldPerms"`      /* v2.32-ADACCESS */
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
}

// هندلر قفل ایمنی AD (فقط سرپرست): روشن/بازکردن قفل یک‌طرفه.
// Handler: AD safety lock (supervisor only). Locking is one click, any time;
// unlocking records the current app version, so a version change re-locks.
func (s *server) handleADSafetyLock(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token  string `json:"token"`
		Locked bool   `json:"locked"`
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
	st := s.admin.AD
	st.SafetyLock = req.Locked
	if !req.Locked {
		st.SafetyLockVersion = appVersion
	}
	s.admin.AD = st
	if err := s.saveAdminLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
		return
	}
	detail := "unlocked"
	if req.Locked {
		detail = "locked"
	}
	s.audit("sup", "ad-safety-lock", detail)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "safetyLock": adWritesLocked(st)})
}

// هندلر تست اتصال AD با تنظیمات داده‌شده.
// Handler: test the AD connection with the given settings.
func (s *server) handleADTest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	if !s.supTokenValid(req.Token, s.clientIP(r)) {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		code, msg, hint := adErrorFa(fmt.Errorf("AD not configured"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	// v2: an enabled-but-insecure configuration is reported as its own
	// failure, not as a dial error.
	if !st.secureChannel() {
		code, msg, hint := adErrorFa(fmt.Errorf("secure channel required"))
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	conn, err := s.adDial(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	// A cheap base search proves the bind and the base DN both work.
	sr, err := conn.Search(ldap.NewSearchRequest(st.BaseDN, ldap.ScopeBaseObject, ldap.NeverDerefAliases, 1, 0, false, "(objectClass=*)", []string{"namingContexts"}, nil))
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	_ = sr
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "host": st.Host, "port": st.effectivePort(), "baseDN": st.BaseDN})
}

// هندلر خواندن یک کاربر AD.
// Handler: read one AD user.
func (s *server) handleADUserRead(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
		DN    string `json:"dn"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	if !s.checkAllowed(req.Token, s.clientIP(r)) {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	info, err := adReadUser(conn, req.DN)
	if err != nil {
		writeAdminErr(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

// هندلر به‌روزرسانی ویژگی‌های کاربر AD.
// Handler: update AD user attributes.
func (s *server) handleADUserUpdate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token     string `json:"token"`
		DN        string `json:"dn"`
		Office    string `json:"office"`
		OU        string `json:"ou"` // full parent DN to move to; empty = keep
		AblaghRef string `json:"ablaghRef"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// v2.34-AD-UPDATE-SUP: تغییر Office/OU در AD فقط سرپرست است (RD-OP-07b) — راهبر از راه API هم نمی‌تواند عوض کند؛ هم‌الگوی ریست رمز.
	if _, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true); !ok {
		return
	}
	s.mu.RLock()
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	if strings.TrimSpace(req.AblaghRef) == "" || len(req.AblaghRef) > 200 {
		writeAdminErr(w, http.StatusBadRequest, "ablaghRef required (1-200 chars)")
		return
	}
	if req.OU != "" {
		if _, err := ldap.ParseDN(req.OU); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad ou")
			return
		}
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	cur, err := adReadUser(conn, req.DN)
	if err != nil {
		writeAdminErr(w, http.StatusBadGateway, err.Error())
		return
	}
	changed := []string{}
	if req.Office != "" && req.Office != cur.Office {
		mr := ldap.NewModifyRequest(req.DN, nil)
		mr.Replace("physicalDeliveryOfficeName", []string{req.Office})
		if err := conn.Modify(mr); err != nil {
			writeAdminErr(w, http.StatusBadGateway, "office update: "+err.Error())
			return
		}
		changed = append(changed, "office")
	}
	if req.OU != "" && !strings.EqualFold(req.OU, cur.OU) { /* DNs are case-insensitive; servers differ in case */
		rdn := cnOfDN(req.DN)
		if rdn == "" {
			writeAdminErr(w, http.StatusBadGateway, "cannot parse RDN of "+req.DN)
			return
		}
		mr := ldap.NewModifyDNRequest(req.DN, rdn, true, req.OU)
		if err := conn.ModifyDN(mr); err != nil {
			writeAdminErr(w, http.StatusBadGateway, "OU move: "+err.Error())
			return
		}
		changed = append(changed, "ou")
	}
	log.Printf("AD user update dn=%s changed=%v ablaghRef=%s", req.DN, changed, req.AblaghRef)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": changed})
}

// هندلر بازنشانی رمز کاربر AD (رمز موقت).
// Handler: reset an AD user password (temporary password).
func (s *server) handleADUserResetPassword(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token        string `json:"token"`
		DN           string `json:"dn"`
		TempPassword string `json:"tempPassword"` // empty = server generates
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// SEC-AUDIT-C3: resetting an AD password is supervisor-only. Any
	// operator token used to pass this gate (checkAllowed) and could reset
	// any domain account, including the domain admin.
	if _, ok := adCheckToken(w, s, req.Token, s.clientIP(r), true); !ok {
		return
	}
	s.mu.RLock()
	st := s.admin.AD
	s.mu.RUnlock()
	if !st.configured() {
		writeAdminErr(w, http.StatusBadRequest, "AD not configured")
		return
	}
	if adWritesLocked(st) {
		writeAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
		return
	}
	if _, err := ldap.ParseDN(req.DN); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad dn")
		return
	}
	if !st.secureChannel() {
		writeAdminErr(w, http.StatusBadRequest, "password reset requires a secure channel (LDAPS or StartTLS)")
		return
	}
	temp := req.TempPassword
	if temp == "" {
		var err error
		temp, err = genTempPassword()
		if err != nil {
			writeAdminErr(w, http.StatusInternalServerError, "cannot generate password")
			return
		}
	} else if !validTempPassword(temp) {
		writeAdminErr(w, http.StatusBadRequest, "tempPassword must be 8-128 chars")
		return
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		code, msg, hint := adErrorFa(err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
		return
	}
	defer conn.Close()
	// AD-native path first: replace unicodePwd (quoted UTF-16LE).
	method := ""
	warning := ""
	mr := ldap.NewModifyRequest(req.DN, nil)
	mr.Replace("unicodePwd", []string{string(encodeUnicodePwd(temp))})
	if err := conn.Modify(mr); err != nil {
		// Generic LDAP servers have no unicodePwd (error 17/53): fall back
		// to the Password Modify extended operation (RFC 3062).
		if le, ok := err.(*ldap.Error); ok && (le.ResultCode == ldap.LDAPResultUndefinedAttributeType || le.ResultCode == ldap.LDAPResultUnwillingToPerform) {
			presp, perr := conn.PasswordModify(ldap.NewPasswordModifyRequest(req.DN, "", temp))
			if perr != nil {
				// SEC-AUDIT-L2: raw LDAP errors stay in the server log;
				// the client only gets a generic message.
				log.Printf("AD password reset: passwordModify failed for %s: %v", req.DN, perr)
				writeAdminErr(w, http.StatusBadGateway, "password modify failed")
				return
			}
			_ = presp
			method = "passwordModify"
		} else {
			log.Printf("AD password reset: unicodePwd failed for %s: %v", req.DN, err)
			writeAdminErr(w, http.StatusBadGateway, "password reset failed")
			return
		}
	} else {
		method = "unicodePwd"
		// Force change at next logon (AD only; ignored elsewhere).
		mr2 := ldap.NewModifyRequest(req.DN, nil)
		mr2.Replace("pwdLastSet", []string{"0"})
		if err := conn.Modify(mr2); err != nil {
			log.Printf("AD password reset: pwdLastSet=0 failed for %s: %v", req.DN, err)
			warning = "password set, but forcing change at next logon failed"
		}
	}
	log.Printf("AD password reset dn=%s method=%s", req.DN, method)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "tempPassword": temp, "method": method, "warning": warning})
}
