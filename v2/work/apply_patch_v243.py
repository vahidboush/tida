#!/usr/bin/env python3
"""v2.4.3 client patch — L1 (authenticated roster) + L4 (cache encryption).

Applies anchor-based, idempotent, fail-loud replacements to template-v2.html
(and to v2-client.js for the v2 IIFE parts, which must stay in sync).
The crypto module comes verbatim from crypto-scratch/cache-crypto.js
(pure-JS SHA-256/HMAC/AES-256-CTR/PBKDF2, verified against NIST/RFC vectors).

Usage: python3 apply_patch_v243.py   (run from ~/workspace/kb-app/v2/work)
"""
import re
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
TEMPLATE = W / 'template-v2.html'
CLIENT = W / 'v2-client.js'
CRYPTO = W / 'crypto-scratch' / 'cache-crypto.js'
BUILD = W / 'build_v2.py'

FAILURES = []


def rep(path, old, new, count=1, label=''):
    text = path.read_text(encoding='utf-8')
    n = text.count(old)
    if n == 0:
        FAILURES.append(f'[{path.name}] anchor NOT FOUND: {label or old[:90]!r}')
        return False
    if n != count:
        FAILURES.append(f'[{path.name}] anchor count {n} != {count}: {label or old[:90]!r}')
        return False
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK [{path.name}] {label or old[:60]!r}')
    return True


def rep_re(path, pattern, repl, count, label=''):
    text = path.read_text(encoding='utf-8')
    found = re.findall(pattern, text)
    if len(found) != count:
        FAILURES.append(f'[{path.name}] regex count {len(found)} != {count}: {label}')
        return False
    path.write_text(re.sub(pattern, repl, text), encoding='utf-8')
    print(f'OK [{path.name}] {label} (x{count})')
    return True


# ---------------------------------------------------------------- kbCache block
KBCACHE_JS = r"""
/* ---- L4 cache encryption (CACHE-ENC-v2.4.3) ----
   The local cache (localStorage collections + the admin blob + the
   IndexedDB copies) is encrypted with a key derived from the password
   the user typed at login (PBKDF2, per-machine salt in kb-cache-salt-v3).
   The key lives only in memory: it is derived again on every login and
   dropped on lock/logout, so after a reload without login the cache is
   ciphertext only. A stored value this key cannot open (another
   operator's cache, a password changed on another machine) is NEVER
   overwritten — kbCachePut refuses, so no one's cache is destroyed.
   Known limitation: several operators sharing one browser profile with
   different passwords cannot decrypt each other's cache (fresh-machine
   behaviour + re-sync from the server after login).
   NOTE: kbCache is a `var` (not const) on purpose — the top-level
   collection loads (line ~3425) run before this point in the script, and
   the kbCacheRead/kbCacheWrite/kbCachePut guards below must fall back to
   plaintext (seed data until login) instead of throwing a TDZ error. */
const CACHE_SALT_KEY = 'kb-cache-salt-v3';
const CACHE_LOCK_KEY = 'kb-admin-lock-v3';
function kbConcatBytes(a, b) { const o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; }
var kbCache = {
  key: null, keyPwHash: '',
  saltHex() {
    try {
      let s = localStorage.getItem(CACHE_SALT_KEY);
      if (!s) { s = randHex(16); try { localStorage.setItem(CACHE_SALT_KEY, s); } catch (e) {} }
      return s;
    } catch (e) { return randHex(16); }
  },
  async derive(material) {
    const salt = CacheCrypto.hexToBytes(this.saltHex());
    const pwBytes = CacheCrypto.utf8ToBytes(material);
    try {
      if (window.crypto && window.crypto.subtle && window.crypto.subtle.importKey && window.crypto.subtle.deriveBits) {
        const base = await window.crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveBits']);
        const bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 100000, hash: 'SHA-256' }, base, 256);
        return new Uint8Array(bits);
      }
    } catch (e) { /* fall through to the pure-JS KDF */ }
    return CacheCrypto.pbkdf2Sha256Sync(pwBytes, salt, 2000);
  },
  async deriveAndSet(material) {
    const h = await sha256Hex('kbCache:' + material);
    if (this.key && this.keyPwHash === h) return true;
    this.key = await this.derive(material);
    this.keyPwHash = h;
    return true;
  },
  dropKey() { this.key = null; this.keyPwHash = ''; },
  isEnvelope(s) {
    if (typeof s !== 'string' || s.length < 20 || s.charAt(0) !== '{') return false;
    try { const o = JSON.parse(s); return !!o && o.v === 1 && typeof o.iv === 'string' && typeof o.ct === 'string' && typeof o.mac === 'string'; } catch (e) { return false; }
  },
  /* Read a stored value: plaintext passes through (legacy cache), an
     envelope decrypts with the in-memory key, a locked/foreign envelope
     returns null (never throws, never mutates). */
  read(raw) {
    if (raw === null || raw === undefined) return null;
    if (!this.isEnvelope(raw)) return raw;
    if (!this.key) return null;
    try {
      const o = JSON.parse(raw);
      const iv = CacheCrypto.hexToBytes(o.iv);
      const ct = CacheCrypto.b64d(o.ct);
      const mac = CacheCrypto.hmacSha256Bin(this.key, kbConcatBytes(iv, ct));
      if (mac !== o.mac) return null;
      return CacheCrypto.bytesToUtf8(CacheCrypto.aes256CtrCrypt(this.key, iv, ct));
    } catch (e) { return null; }
  },
  write(plain) {
    if (!this.key) return plain; /* never logged in: legacy plaintext (migrates on first login) */
    const iv = new Uint8Array(16);
    try {
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(iv);
      else { for (let i = 0; i < 16; i++) iv[i] = Math.floor(Math.random() * 256); }
    } catch (e) { for (let i = 0; i < 16; i++) iv[i] = Math.floor(Math.random() * 256); }
    const ct = CacheCrypto.aes256CtrCrypt(this.key, iv, CacheCrypto.utf8ToBytes(plain));
    const mac = CacheCrypto.hmacSha256Bin(this.key, kbConcatBytes(iv, ct));
    return JSON.stringify({ v: 1, iv: CacheCrypto.bytesToHex(iv), ct: CacheCrypto.b64e(ct), mac: mac });
  },
  /* May this key overwrite the value currently stored under lsKey?
     Never when it is an envelope this key cannot open (locked or another
     operator's); always for a missing/plaintext value (migration). */
  canWrite(lsKey) {
    try {
      const cur = localStorage.getItem(lsKey);
      if (!cur) return true;
      if (!this.isEnvelope(cur)) return true;
      if (!this.key) return false;
      return this.read(cur) !== null;
    } catch (e) { return false; }
  },
  put(lsKey, plain) {
    if (!this.canWrite(lsKey)) return false;
    const s = this.write(plain);
    try { localStorage.setItem(lsKey, s); } catch (e) {}
    return true;
  },
  get(lsKey) {
    try { return this.read(localStorage.getItem(lsKey)); } catch (e) { return null; }
  },
  /* If the admin blob is an encrypted envelope, try to open it with the
     typed password and load the (possibly newer) supervisor/roster record
     from it — so offline login works after a password change. Returns
     true only when the blob was an envelope AND it opened. */
  async tryAdminUnlock(pw) {
    try {
      const raw = localStorage.getItem(ADMIN_KEY);
      if (!raw || !this.isEnvelope(raw)) return false;
      await this.deriveAndSet(pw);
      const plain = this.read(raw);
      if (plain === null) { this.dropKey(); return false; }
      const o = JSON.parse(plain);
      if (o.sup) admin.sup = { salt: o.sup.salt || null, hash: o.sup.hash || null, recoveryHash: o.sup.recoveryHash || null };
      if (Array.isArray(o.roster)) admin.roster = o.roster.filter(r => r && r.id && r.name);
      if (o.rosterVersion !== undefined && o.rosterVersion !== null) admin.rosterVersion = o.rosterVersion;
      if (o.supUsername) admin.supUsername = o.supUsername;
      if (o.lockoutUntil) admin.lockoutUntil = o.lockoutUntil;
      return true;
    } catch (e) { return false; }
  },
  /* Re-read every top-level collection from localStorage with the current
     key (after a login) and re-render. Called from unlockCache. */
  reloadLocal() {
    try { admin.loadLocal(); } catch (e) {}
    try { entries = store.loadEntries(); } catch (e) {}
    try { lessons = store.loadLessons(); } catch (e) {}
    try { deliveries = store.loadDeliveries(); } catch (e) {}
    try { users = store.loadUsers(); } catch (e) {}
    try { stats = store.loadStats(); } catch (e) {}
    try { changeLog = store.loadHistory(); } catch (e) {}
    try { quizResults = store.loadQuizResults(); } catch (e) {}
    try { bookOverrides = store.loadBookOverrides(); } catch (e) {}
    try { tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket); } catch (e) {}
    try { servers = loadColl(KEY_SRVS, __SERVERS_DATA__).map(normalizeServer); } catch (e) {}
    try { netEquip = loadColl(KEY_NETEQ, __NETEQ_DATA__).map(normalizeNetEq); } catch (e) {}
    try { projects = loadColl(KEY_PRJ, __PROJECTS_DATA__).map(normalizeProject); } catch (e) {}
    try { tasks = loadColl(KEY_TSK, __TASKS_DATA__).map(normalizeTask); } catch (e) {}
    try { taskTemplates = loadColl(KEY_TTPL, __TASKTEMPLATES_DATA__).map(normalizeTaskTemplate); } catch (e) {}
    try { posts = loadColl(KEY_PST, POST_SEED); } catch (e) {}
    try { roles = loadColl(KEY_ROL, ROLE_SEED); } catch (e) {}
    try { ticketCats = loadColl(KEY_TCAT, TICKET_CAT_SEED); } catch (e) {}
    try { cannedReplies = loadColl(KEY_CAN, CANNED_SEED); } catch (e) {}
    try { loginLog = loadColl(KEY_LG, []); } catch (e) {}
    try { accessReviews = loadColl(KEY_ARV, []).map(normalizeAccessReview); } catch (e) {}
    try { notifs = loadColl(KEY_NOTIF, []); } catch (e) {}
    try { trash = loadColl(KEY_TRASH, []).map(normalizeTrashItem); } catch (e) {}
    try { units = loadUnits(); } catch (e) {}
    try { myUnit = loadMyUnit(); } catch (e) {}
    try { bookTicks = JSON.parse(kbCache.get(KEY_BT) || '{}') || {}; } catch (e) { bookTicks = {}; }
    try { clearedAt = JSON.parse(kbCache.get(KEY_CLR) || '{}') || {}; } catch (e) { clearedAt = {}; }
    try { _syncedLens = JSON.parse(kbCache.get(KEY_SYNCLEN) || '{}') || {}; } catch (e) { _syncedLens = {}; }
    try { _pending409 = null; const s409 = kbCache.get(KEY_P409); if (s409) _pending409 = JSON.parse(s409); } catch (e) {}
  },
  /* After a successful login: re-read the local cache with the key,
     restore the IDB copy, re-render, then re-persist everything
     encrypted (migration of a legacy plaintext cache). */
  async unlockCache() {
    this.reloadLocal();
    try { await v2ApplyIdbData(); } catch (e) {}
    try { renderAll(); } catch (e) {}
    try { store._persistLocal(); } catch (e) {}
    try { if (window.v2IdbFlush) await v2IdbFlush(); } catch (e) {}
  }
};
function kbCacheRead(raw) { try { if (typeof kbCache === 'undefined' || !kbCache) return raw; } catch (e) { return raw; } return kbCache.read(raw); }
function kbCacheWrite(plain) { try { if (typeof kbCache === 'undefined' || !kbCache) return plain; } catch (e) { return plain; } return kbCache.write(plain); }
function kbCachePut(lsKey, plain) { try { if (typeof kbCache === 'undefined' || !kbCache) { try { localStorage.setItem(lsKey, plain); } catch (e) {} return true; } } catch (e) {} return kbCache.put(lsKey, plain); }
"""


# ------------------------------------------------------- template: version
rep(TEMPLATE, '<div class="side-ver">v2.4.2 • شبکه‌ای</div>',
    '<div class="side-ver">v2.4.3 • شبکه‌ای</div>', 1, 'side version')
rep(TEMPLATE, '— v2.4.2 • <span id="footStats"></span>',
    '— v2.4.3 • <span id="footStats"></span>', 1, 'footer version')

# ------------------------------------------- template: crypto + kbCache insert
CRYPTO_TEXT = CRYPTO.read_text(encoding='utf-8')
INSERT_BLOCK = CRYPTO_TEXT.rstrip('\n') + '\n' + KBCACHE_JS
rep(TEMPLATE, '/* ---- admin state: supervisor password + roster ---- */',
    INSERT_BLOCK + '\n/* ---- admin state: supervisor password + roster ---- */',
    1, 'crypto module + kbCache insert')

# ------------------------------------------- template: storage read/write hooks
rep(TEMPLATE, """  _loadArr(key, base) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) { const a = JSON.parse(raw); if (Array.isArray(a) && a.length) return a; }
    } catch (e) {}
    return JSON.parse(JSON.stringify(base));
  },""",
    """  _loadArr(key, base) {
    try {
      const raw = kbCacheRead(localStorage.getItem(key));
      if (raw) { const a = JSON.parse(raw); if (Array.isArray(a) && a.length) return a; }
    } catch (e) {}
    return JSON.parse(JSON.stringify(base));
  },""", 1, '_loadArr decrypt')
rep(TEMPLATE, """  _loadObj(key) {
    try { const o = JSON.parse(localStorage.getItem(key) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  },""",
    """  _loadObj(key) {
    try { const o = JSON.parse(kbCacheRead(localStorage.getItem(key)) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  },""", 1, '_loadObj decrypt')
rep(TEMPLATE, """  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) { const a = JSON.parse(raw); if (Array.isArray(a)) return a; }
  } catch (e) {}
  return JSON.parse(JSON.stringify(seed));""",
    """  try {
    const raw = kbCacheRead(localStorage.getItem(key));
    if (raw !== null) { const a = JSON.parse(raw); if (Array.isArray(a)) return a; }
  } catch (e) {}
  return JSON.parse(JSON.stringify(seed));""", 1, 'loadColl decrypt')
rep(TEMPLATE, "function saveColl(key, arr) { try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {} }",
    "function saveColl(key, arr) { kbCachePut(key, JSON.stringify(arr)); }", 1, 'saveColl encrypt')
# Every remaining localStorage.setItem(KEY_*, JSON.stringify(...)) is a data
# write (persistLocal + units mirror + cleared/lens + book ticks) -> kbCachePut.
# (KEY_SRV / KEY_T / KEY_ACTOR / KEY_BK_LAST use other argument shapes and
# are intentionally NOT matched.)
rep_re(TEMPLATE, r"localStorage\.setItem\((KEY_[A-Z0-9_]+), JSON\.stringify\(",
       r"kbCachePut(\1, JSON.stringify(", 29, 'data setItem -> kbCachePut')
rep(TEMPLATE, "try { clearedAt = JSON.parse(localStorage.getItem(KEY_CLR) || '{}') || {}; } catch (e) { clearedAt = {}; }",
    "try { clearedAt = JSON.parse(kbCacheRead(localStorage.getItem(KEY_CLR)) || '{}') || {}; } catch (e) { clearedAt = {}; }", 1, 'clearedAt read')
rep(TEMPLATE, "try { _syncedLens = JSON.parse(localStorage.getItem(KEY_SYNCLEN) || '{}') || {}; } catch (e) { _syncedLens = {}; }",
    "try { _syncedLens = JSON.parse(kbCacheRead(localStorage.getItem(KEY_SYNCLEN)) || '{}') || {}; } catch (e) { _syncedLens = {}; }", 1, 'syncedLens read')
rep(TEMPLATE, "    if (s.length < 4 * 1024 * 1024) localStorage.setItem(KEY_P409, s);",
    "    if (s.length < 4 * 1024 * 1024) kbCachePut(KEY_P409, s);", 1, '409 stash write')
rep(TEMPLATE, "  try { const s = localStorage.getItem(KEY_P409); if (s) { _pending409 = JSON.parse(s); return _pending409; } } catch (e) {}",
    "  try { const s = kbCacheRead(localStorage.getItem(KEY_P409)); if (s) { _pending409 = JSON.parse(s); return _pending409; } } catch (e) {}", 1, '409 stash read')
rep(TEMPLATE, "  try { const l = cleanUnits(JSON.parse(localStorage.getItem(KEY_U) || 'null')); if (l) return l; } catch (e) {}",
    "  try { const l = cleanUnits(JSON.parse(kbCacheRead(localStorage.getItem(KEY_U)) || 'null')); if (l) return l; } catch (e) {}", 1, 'loadUnits mirror read')
rep(TEMPLATE, "function loadMyUnit() { try { return localStorage.getItem(KEY_MU) || ''; } catch (e) { return ''; } }",
    "function loadMyUnit() { try { return kbCacheRead(localStorage.getItem(KEY_MU)) || ''; } catch (e) { return ''; } }", 1, 'loadMyUnit read')
rep(TEMPLATE, "function saveMyUnit() { try { localStorage.setItem(myUnitKey(), myUnit); } catch (e) {} }",
    "function saveMyUnit() { kbCachePut(myUnitKey(), myUnit); }", 1, 'saveMyUnit write')
rep(TEMPLATE, "try { bookTicks = JSON.parse(localStorage.getItem(KEY_BT) || '{}') || {}; } catch (e) { bookTicks = {}; }",
    "try { bookTicks = JSON.parse(kbCacheRead(localStorage.getItem(KEY_BT)) || '{}') || {}; } catch (e) { bookTicks = {}; }", 1, 'bookTicks read')

# ------------------------------------------------- template: admin.loadLocal
rep(TEMPLATE, """  loadLocal() {
    try {
      const o = JSON.parse(localStorage.getItem(ADMIN_KEY) || '{}');
      if (o.sup) this.sup = { salt: o.sup.salt || null, hash: o.sup.hash || null, recoveryHash: o.sup.recoveryHash || null };
      if (Array.isArray(o.roster)) this.roster = o.roster.filter(r => r && r.id && r.name);
      this.rosterVersion = (o.rosterVersion !== undefined && o.rosterVersion !== null) ? o.rosterVersion : this.rosterVersion; /*UNIFIED-v1: keep seeded literal when nothing saved (see note above) */
      this.lockoutUntil = o.lockoutUntil || 0;
      if (o.supUsername) this.supUsername = o.supUsername;
    } catch (e) {}
  },""",
    """  loadLocal() {
    /*CACHE-ENC-v2.4.3: the lockout timestamp lives in a separate plaintext
      key (kb-admin-lock-v3) so a reload cannot bypass the local lockout
      while the admin blob itself is encrypted. A locked (no key yet) or
      foreign admin blob leaves the in-memory state untouched — the seeded
      roster stays until a login unlocks it. */
    try { const lk = parseInt(localStorage.getItem(CACHE_LOCK_KEY) || '0', 10); if (lk) this.lockoutUntil = lk; } catch (e) {}
    let plain = null;
    try { plain = kbCacheRead(localStorage.getItem(ADMIN_KEY)); } catch (e) { plain = null; }
    if (plain === null) return;
    try {
      const o = JSON.parse(plain);
      if (o.sup) this.sup = { salt: o.sup.salt || null, hash: o.sup.hash || null, recoveryHash: o.sup.recoveryHash || null };
      if (Array.isArray(o.roster)) this.roster = o.roster.filter(r => r && r.id && r.name);
      this.rosterVersion = (o.rosterVersion !== undefined && o.rosterVersion !== null) ? o.rosterVersion : this.rosterVersion; /*UNIFIED-v1: keep seeded literal when nothing saved (see note above) */
      if (o.lockoutUntil) this.lockoutUntil = o.lockoutUntil;
      if (o.supUsername) this.supUsername = o.supUsername;
    } catch (e) {}
  },""", 1, 'admin.loadLocal')

# ------------------------------------------------- template: admin.saveLocal
rep(TEMPLATE, """  saveLocal() {
    try { localStorage.setItem(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, lockoutUntil: this.lockoutUntil, supUsername: this.supUsername })); } catch (e) {}
  },""",
    """  saveLocal() {
    /*CACHE-ENC-v2.4.3: lockoutUntil goes to a separate plaintext key; the
      admin blob (sup hash/salts + roster) is encrypted once a cache key
      exists, and kbCachePut never overwrites a foreign (other-operator)
      blob with this machine's data. */
    try { localStorage.setItem(CACHE_LOCK_KEY, String(this.lockoutUntil || 0)); } catch (e) {}
    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));
  },""", 1, 'admin.saveLocal')

# ------------------------------------------------------ template: admin.lock
rep(TEMPLATE, """  lock() {
    this.level = 'none'; this.token = null; this._pending = null;""",
    """  lock() {
    /*CACHE-ENC-v2.4.3: drop the cache key — the cache locks again. */
    try { kbCache.dropKey(); } catch (e) {}
    this.level = 'none'; this.token = null; this._pending = null;""", 1, 'admin.lock drops key')


# --------------------------------------------- template: syncWithServer (L1)
OLD_SYNC = """  async syncWithServer() {
    if (!store.online || !store.serverUrl) return;
    const st = await this.serverStatus();
    if (!st) return;
    let changed = false;
    /*SEC-P0-10: /api/admin/status no longer returns salts/hashes — the server
      is the source of truth for WHO exists, the local store only keeps
      salts/hashes this machine created itself (offline mode). */
    if (!!st.hasSup !== this.serverHasSup || !!st.hasRecovery !== this.serverHasRecovery) {
      this.serverHasSup = !!st.hasSup; this.serverHasRecovery = !!st.hasRecovery;
      changed = true;
    }
    // Roster: versioned last-writer-wins on NAMES. Merge by id so locally
    // known salts/hashes survive; server entries carry id/name/mustChange.
    const serverVer = st.rosterVersion || 0;
    const mergeRoster = (srv) => {
      const byId = {};
      this.roster.forEach(r => { byId[r.id] = r; });
      return (Array.isArray(srv) ? srv : []).map(sr => {
        const local = byId[sr.id];
        if (local) { /* UNIFIED-v1: carry the new roster fields down. */
          if (sr.username !== undefined) local.username = sr.username;
          if (sr.roleId) local.roleId = sr.roleId;
          if (Array.isArray(sr.scopes)) local.scopes = sr.scopes;
          if (sr.name) local.name = sr.name;
          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;
          if (Array.isArray(sr.serverScope)) local.serverScope = sr.serverScope; /*VISUAL-FIX-v2.1 (serverScope): roster pull must carry the scope down, else a fresh operator client never sees the supervisor-set scope */
          return local;
        }
        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [] };
      });
    };
    if (serverVer > this.rosterVersion) {
      this.roster = mergeRoster(st.roster);
      this.rosterVersion = serverVer;
      changed = true;
    } else if (this.rosterVersion > serverVer) {
      if (this.token && this.level === 'sup') {
        try {
          const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000);
          if (r.ok) { const d = await r.json(); if (d.rosterVersion) this.rosterVersion = d.rosterVersion; }
        } catch (e) { /* retry on the next sync */ }
      }
    } else if (JSON.stringify((st.roster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] })))) {
      this.roster = mergeRoster(st.roster);
      changed = true;
    }
    if (changed) { this.saveLocal(); refreshAdminSettings(); }"""
NEW_SYNC = """  async syncWithServer() {
    if (!store.online || !store.serverUrl) return;
    const st = await this.serverStatus();
    if (!st) return;
    let changed = false;
    /*SEC-P0-10: /api/admin/status no longer returns salts/hashes — the server
      is the source of truth for WHO exists, the local store only keeps
      salts/hashes this machine created itself (offline mode). */
    if (!!st.hasSup !== this.serverHasSup || !!st.hasRecovery !== this.serverHasRecovery) {
      this.serverHasSup = !!st.hasSup; this.serverHasRecovery = !!st.hasRecovery;
      changed = true;
    }
    // Roster: versioned last-writer-wins on NAMES. Merge by id so locally
    // known salts/hashes survive; server entries carry id/name/mustChange.
    const serverVer = st.rosterVersion || 0;
    const mergeRoster = (srv) => {
      const byId = {};
      this.roster.forEach(r => { byId[r.id] = r; });
      return (Array.isArray(srv) ? srv : []).map(sr => {
        const local = byId[sr.id];
        if (local) { /* UNIFIED-v1: carry the new roster fields down. */
          if (sr.username !== undefined) local.username = sr.username;
          if (sr.roleId) local.roleId = sr.roleId;
          if (Array.isArray(sr.scopes)) local.scopes = sr.scopes;
          if (sr.name) local.name = sr.name;
          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;
          if (Array.isArray(sr.serverScope)) local.serverScope = sr.serverScope; /*VISUAL-FIX-v2.1 (serverScope): roster pull must carry the scope down, else a fresh operator client never sees the supervisor-set scope */
          return local;
        }
        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [] };
      });
    };
    /*L1-v2.4.3: /api/admin/status no longer returns the roster (operator
      names are enumerable from a public endpoint). The roster is fetched
      only with a session token from GET /api/admin/roster — after login.
      Without a token there is nothing to merge, and the local roster must
      NEVER be wiped because the public status has no roster anymore. */
    let srvRoster = null;
    if (this.token) {
      const srv = await this.fetchRoster();
      if (srv) srvRoster = srv.roster;
    }
    if (srvRoster) {
      if (serverVer > this.rosterVersion) {
        this.roster = mergeRoster(srvRoster);
        this.rosterVersion = serverVer;
        changed = true;
      } else if (this.rosterVersion > serverVer) {
        if (this.token && this.level === 'sup') {
          try {
            const r = await store._fetch('/api/admin/roster/sync', { method: 'POST', body: JSON.stringify({ token: this.token, roster: this.roster, rosterVersion: this.rosterVersion }) }, 4000);
            if (r.ok) { const d = await r.json(); if (d.rosterVersion) this.rosterVersion = d.rosterVersion; }
          } catch (e) { /* retry on the next sync */ }
        }
      } else if (JSON.stringify((srvRoster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] })))) {
        this.roster = mergeRoster(srvRoster);
        changed = true;
      }
    }
    if (changed) { this.saveLocal(); refreshAdminSettings(); }"""
rep(TEMPLATE, OLD_SYNC, NEW_SYNC, 1, 'syncWithServer L1 rewrite')

# ------------------------------------------------- template: fetchRoster (L1)
rep(TEMPLATE, """  async fetchSalt(which, adminId) {""",
    """  async fetchRoster() {
    // L1-v2.4.3: authenticated roster read (GET /api/admin/roster).
    // Returns {roster, rosterVersion} or null (offline / no token / error).
    if (!store.online || !store.serverUrl || !this.token) return null;
    try {
      const r = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': this.token } }, 4000);
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  },
  async fetchSalt(which, adminId) {""", 1, 'fetchRoster')

# --------------------------------------- template: verifyPassword (L4 + heal)
rep(TEMPLATE, """    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    if (!this.sup.salt) {
      const s = await this.fetchSalt('sup');
      if (s) { this.sup.salt = s; this.saveLocal(); }
    }
    if (!this.sup.salt) return { ok: false, reason: 'nopassword' };
    const h = await sha256Hex(this.sup.salt + '\\n' + pw);
    if (store.online && store.serverUrl) {
      try {
        const r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: h }) }, 4000);
        if (r.status === 429) return { ok: false, reason: 'lockout' };
        if (r.ok) { const d = await r.json(); return { ok: true, level: 'sup', token: d.token || null, hash: h }; }""",
    """    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    /*CACHE-ENC-v2.4.3: the saved admin blob may hold a newer supervisor
      salt/hash than the seed (password changed) — unlock it with the typed
      password first, so offline login works after a change. */
    await kbCache.tryAdminUnlock(pw);
    if (!this.sup.salt) {
      const s = await this.fetchSalt('sup');
      if (s) { this.sup.salt = s; this.saveLocal(); }
    }
    if (!this.sup.salt) return { ok: false, reason: 'nopassword' };
    const h = await sha256Hex(this.sup.salt + '\\n' + pw);
    if (store.online && store.serverUrl) {
      try {
        const r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: h }) }, 4000);
        if (r.status === 429) return { ok: false, reason: 'lockout' };
        if (r.ok) {
          const d = await r.json();
          /*CACHE-ENC-v2.4.3: heal a stale local supervisor record — the
            server just proved this password. The blob is overwritten only
            when this key can open it (kbCachePut refuses a foreign blob),
            so a foreign cache is never destroyed by the heal. */
          if (this.sup.hash !== h) {
            try {
              await kbCache.deriveAndSet(pw);
              if (kbCache.canWrite(ADMIN_KEY)) {
                const s = await this.fetchSalt('sup');
                if (s) {
                  this.sup = { salt: s, hash: await sha256Hex(s + '\\n' + pw), recoveryHash: (this.sup && this.sup.recoveryHash) || null };
                  this.saveLocal();
                }
              }
            } catch (e) { /* healing is best-effort; login already succeeded */ }
          }
          return { ok: true, level: 'sup', token: d.token || null, hash: h };
        }""", 1, 'verifyPassword tryAdminUnlock + heal')

# --------------------------------------- template: verifyOperator (L4 + heal)
rep(TEMPLATE, """    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    const entry = this.roster.find(r => r.id === adminId);
    if (!entry) return { ok: false, reason: 'noadmin' };""",
    """    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    /*CACHE-ENC-v2.4.3: see verifyPassword — the saved blob may be newer. */
    await kbCache.tryAdminUnlock(pw);
    const entry = this.roster.find(r => r.id === adminId);
    if (!entry) return { ok: false, reason: 'noadmin' };""", 1, 'verifyOperator tryAdminUnlock')
rep(TEMPLATE, """        if (r.status === 429) return { ok: false, reason: 'lockout' };
        if (r.ok) { const d = await r.json(); return { ok: true, name: d.name || entry.name, mustChange: !!d.mustChange, hash: h, token: d.token || null }; }
        if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }""",
    """        if (r.status === 429) return { ok: false, reason: 'lockout' };
        if (r.ok) {
          const d = await r.json();
          /*CACHE-ENC-v2.4.3: heal a stale local roster entry (password
            changed on another machine) — the server just proved this
            password. Same foreign-blob guard as verifyPassword. */
          if (entry.hash !== h) {
            try {
              await kbCache.deriveAndSet(pw);
              if (kbCache.canWrite(ADMIN_KEY)) {
                const s = await this.fetchSalt(null, adminId);
                if (s) {
                  entry.salt = s; entry.hash = await sha256Hex(s + '\\n' + pw);
                  if (d.name) entry.name = d.name;
                  if (d.mustChange !== undefined) entry.mustChange = !!d.mustChange;
                  if (d.roleId) entry.roleId = d.roleId;
                  if (Array.isArray(d.scopes)) entry.scopes = d.scopes;
                  if (Array.isArray(d.serverScope)) entry.serverScope = d.serverScope;
                  this.saveLocal();
                }
              }
            } catch (e) { /* healing is best-effort */ }
          }
          return { ok: true, name: d.name || entry.name, mustChange: !!d.mustChange, hash: h, token: d.token || null };
        }
        if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }""", 1, 'verifyOperator heal')

# ------------------------------ template: verifyOperatorByUsername (L1, new)
rep(TEMPLATE, """    if (h === entry.hash) return { ok: true, name: entry.name, mustChange: !!entry.mustChange, hash: h };
    return { ok: false, reason: 'wrong' };
  }
};
admin.loadLocal();""",
    """    if (h === entry.hash) return { ok: true, name: entry.name, mustChange: !!entry.mustChange, hash: h };
    return { ok: false, reason: 'wrong' };
  },
  async verifyOperatorByUsername(username, pw) {
    // L1-v2.4.3: fresh-machine login by username — the client has no local
    // roster entry yet, so the server resolves the username (salt + verify)
    // and returns the session identity. The entry is remembered locally
    // (salt + client hash) so the next login also works offline on this
    // machine. Returns {ok, name?, mustChange?, hash?, token?, roleId?,
    // scopes?, serverScope?, accountId?}.
    if (this.isLockedOut()) return { ok: false, reason: 'lockout' };
    await kbCache.tryAdminUnlock(pw);
    const entry = this.roster.find(r => r.username === username || (!r.username && r.name === username));
    if (entry) return this.verifyOperator(entry.id, pw);
    if (!store.online || !store.serverUrl) return { ok: false, reason: 'noadmin' };
    let salt = null;
    try {
      const r = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify({ username }) }, 4000);
      if (!r.ok) return { ok: false, reason: 'noadmin' };
      const d = await r.json(); salt = d.salt || null;
    } catch (e) { return { ok: false, reason: 'noadmin' }; }
    if (!salt) return { ok: false, reason: 'noadmin' };
    const h = await sha256Hex(salt + '\\n' + pw);
    try {
      const r = await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ username, hash: h }) }, 4000);
      if (r.status === 429) return { ok: false, reason: 'lockout' };
      if (r.status === 404) { this.syncWithServer(); return { ok: false, reason: 'noadmin' }; }
      if (!r.ok) return { ok: false, reason: 'wrong' };
      const d = await r.json();
      const rec = { id: d.accountId, name: d.name || username, mustChange: !!d.mustChange, username: username, roleId: d.roleId || 'role-op', scopes: Array.isArray(d.scopes) ? d.scopes : [], serverScope: Array.isArray(d.serverScope) ? d.serverScope : [], salt: salt, hash: h };
      const ix = this.roster.findIndex(x => x.id === rec.id);
      if (ix >= 0) this.roster[ix] = Object.assign(this.roster[ix], rec); else this.roster.push(rec);
      /* The blob is saved only when this key may overwrite it (a foreign
         blob is left alone — the entry still lives in memory for this
         session and re-syncs from the server after login). */
      try { await kbCache.deriveAndSet(pw); this.saveLocal(); } catch (e) {}
      return { ok: true, name: d.name || username, mustChange: !!d.mustChange, hash: h, token: d.token || null, roleId: d.roleId || 'role-op', scopes: rec.scopes, serverScope: rec.serverScope, accountId: rec.id };
    } catch (e) { return { ok: false, reason: 'noadmin' }; }
  }
};
admin.loadLocal();""", 1, 'verifyOperatorByUsername')


# ------------------------------------ template: openLoginDialog — sup branch
rep(TEMPLATE, """    if (username === supUser) {
      const r = await admin.verifyPassword(pw);
      if (r.ok) {
        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });
        if (store.online && store.serverUrl) admin.syncWithServer(); /*UNIFIED-v1: push local roster to a fresh server (see note above) */
        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }""",
    """    if (username === supUser) {
      const r = await admin.verifyPassword(pw);
      if (r.ok) {
        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });
        /*CACHE-ENC-v2.4.3: derive the cache key from the password and unlock
          the encrypted local cache, then re-sync from the server (store.init
          also pulls the roster with the token — see syncWithServer). */
        await kbCache.deriveAndSet(pw);
        await kbCache.unlockCache();
        if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }""", 1, 'login dialog sup branch')

# ------------------------------------- template: openLoginDialog — op branch
rep(TEMPLATE, """    const entry = admin.roster.find(x => x.username === username || (!x.username && x.name === username));
    if (!entry) { err.textContent = 'چنین یوزرنیمی در لیست راهبرها نیست؛ از سرپرست بپرسید.'; return; }
    const r = await admin.verifyOperator(entry.id, pw);
    if (r.ok && r.mustChange) {
      openAdminForceChange(entry.id, r.name, r.hash, () => {
        if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks'); /*v2.4: guest lands on Mizito */
      });
    } else if (r.ok) {
      const role = roleById(entry.roleId || 'role-op');
      admin.unlock(role ? role.level : 'op', r.name, r.token || null, { roleId: entry.roleId || 'role-op', username: entry.username || entry.name, scopes: entry.scopes || [], accountId: entry.id });
      if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }""",
    """    const entry = admin.roster.find(x => x.username === username || (!x.username && x.name === username));
    /*L1-v2.4.3: no local entry (fresh machine) — resolve the username on
      the server instead of giving up. */
    const r = entry ? await admin.verifyOperator(entry.id, pw) : await admin.verifyOperatorByUsername(username, pw);
    const who = entry || { id: (r && r.accountId) || '', name: (r && r.name) || username, roleId: (r && r.roleId) || 'role-op', username: username, scopes: (r && r.scopes) || [], serverScope: (r && r.serverScope) || [] };
    if (r.ok && r.mustChange) {
      openAdminForceChange(who.id, r.name, r.hash, () => {
        if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks'); /*v2.4: guest lands on Mizito */
      });
    } else if (r.ok) {
      const role = roleById(who.roleId || 'role-op');
      admin.unlock(role ? role.level : 'op', r.name, r.token || null, { roleId: who.roleId || 'role-op', username: who.username || who.name, scopes: who.scopes || [], accountId: who.id });
      /*CACHE-ENC-v2.4.3: derive the cache key and unlock the encrypted cache. */
      await kbCache.deriveAndSet(pw);
      await kbCache.unlockCache();
      if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
      if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }""", 1, 'login dialog op branch')
rep(TEMPLATE, """    } else if (r.reason === 'noadmin') {
      err.textContent = 'این راهبر دیگر در لیست نیست؛ از سرپرست بپرسید.';
      await admin.syncWithServer();
    } else { fail(err, pwEl); }
  };""",
    """    } else if (r.reason === 'noadmin') {
      err.textContent = 'چنین یوزرنیمی در لیست راهبرها نیست؛ از سرپرست بپرسید.';
      await admin.syncWithServer();
    } else { fail(err, pwEl); }
  };""", 1, 'login dialog noadmin message')

# --------------------------------------------- template: openAdminUnlock (sup)
rep(TEMPLATE, """    const r = await admin.verifyPassword(pw);
    if (r.ok) {
      closeAdminDlg();
      admin.unlock('sup', 'سرپرست', r.token || null);
      const p = admin._pending; admin._pending = null;
      if (p && p.fn) p.fn();
    } else if (r.reason === 'lockout') {""",
    """    const r = await admin.verifyPassword(pw);
    if (r.ok) {
      closeAdminDlg();
      admin.unlock('sup', 'سرپرست', r.token || null);
      /*CACHE-ENC-v2.4.3: derive the cache key and unlock the encrypted cache. */
      await kbCache.deriveAndSet(pw);
      await kbCache.unlockCache();
      if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
      const p = admin._pending; admin._pending = null;
      if (p && p.fn) p.fn();
    } else if (r.reason === 'lockout') {""", 1, 'openAdminUnlock cache unlock')

# ------------------------------------------ template: openOperatorUnlock (op)
rep(TEMPLATE, """    } else if (r.ok) {
      closeAdminDlg();
      admin.unlock('op', r.name, r.token || null);
      const p = admin._pending; admin._pending = null;
      if (p && p.fn) p.fn();
    } else if (r.reason === 'lockout') {""",
    """    } else if (r.ok) {
      closeAdminDlg();
      admin.unlock('op', r.name, r.token || null);
      /*CACHE-ENC-v2.4.3: derive the cache key and unlock the encrypted cache. */
      await kbCache.deriveAndSet(pw);
      await kbCache.unlockCache();
      if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
      const p = admin._pending; admin._pending = null;
      if (p && p.fn) p.fn();
    } else if (r.reason === 'lockout') {""", 1, 'openOperatorUnlock cache unlock')

# ----------------------------------------- template: openAdminForceChange (op)
rep(TEMPLATE, """    entry.salt = newSalt; entry.hash = newHash; entry.mustChange = false;
    if (!pushed) admin.rosterVersion++;
    admin.saveLocal();
    closeAdminDlg();
    admin.unlock('op', name, changeToken);
    toast('رمزت ثبت شد؛ حالا می‌توانی ویرایش کنی.');""",
    """    entry.salt = newSalt; entry.hash = newHash; entry.mustChange = false;
    if (!pushed) admin.rosterVersion++;
    /*CACHE-ENC-v2.4.3: re-key the cache to the new password BEFORE saving
      the roster, so the saved blob is readable with the new key. */
    await kbCache.deriveAndSet(nw);
    admin.saveLocal();
    closeAdminDlg();
    admin.unlock('op', name, changeToken);
    await kbCache.unlockCache();
    if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
    toast('رمزت ثبت شد؛ حالا می‌توانی ویرایش کنی.');""", 1, 'forceChange re-key')

# -------------------------------------------- template: openAdminChange (sup)
rep(TEMPLATE, """    admin.sup.hash = hash; admin.saveLocal();
    admin.unlock('sup', 'سرپرست', v.token || admin.token);
    closeAdminDlg();
    refreshAdminSettings();
    toast('رمز سرپرست عوض شد.');""",
    """    /*CACHE-ENC-v2.4.3: re-key the cache to the new password BEFORE saving. */
    await kbCache.deriveAndSet(nw);
    admin.sup.hash = hash; admin.saveLocal();
    admin.unlock('sup', 'سرپرست', v.token || admin.token);
    await kbCache.unlockCache();
    if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
    closeAdminDlg();
    refreshAdminSettings();
    toast('رمز سرپرست عوض شد.');""", 1, 'sup change re-key')

# --------------------------------------- template: setupSupervisorPassword
rep(TEMPLATE, """    admin.sup = { salt, hash, recoveryHash: recHash };
    admin.saveLocal();
    closeAdminDlg();""",
    """    /*CACHE-ENC-v2.4.3: the cache key comes from this password. */
    await kbCache.deriveAndSet(pw);
    admin.sup = { salt, hash, recoveryHash: recHash };
    admin.saveLocal();
    closeAdminDlg();""", 1, 'setup sup password cache key')

# -------------------------------------------- template: first-run codes screen
rep(TEMPLATE, """      setupSupervisorPassword(function (code, token) {
        showCodesScreen({ sup: code }, function () { admin.unlock('sup', 'سرپرست', token); });
      });""",
    """      setupSupervisorPassword(function (code, token) {
        showCodesScreen({ sup: code }, async function () {
          admin.unlock('sup', 'سرپرست', token);
          /*CACHE-ENC-v2.4.3: the key was derived in setup — unlock the cache. */
          await kbCache.unlockCache();
          if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
        });
      });""", 1, 'first-run codes screen cache unlock')

# ------------------------------ template: recovery — new password after code
rep(TEMPLATE, """    admin.sup.hash = hash; admin.sup.recoveryHash = newRecHash; admin.saveLocal();""",
    """    /*CACHE-ENC-v2.4.3: re-key the cache to the new password BEFORE saving. */
    await kbCache.deriveAndSet(nw);
    admin.sup.hash = hash; admin.sup.recoveryHash = newRecHash; admin.saveLocal();""", 1, 'recovery re-key')
rep(TEMPLATE, """    admin.unlock('sup', 'سرپرست', sessionToken);
    closeAdminDlg();
    refreshAdminSettings();
    toast('رمز تازه ثبت شد. کد بازیابی تازه را نگه دار.');""",
    """    admin.unlock('sup', 'سرپرست', sessionToken);
    await kbCache.unlockCache();
    if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
    closeAdminDlg();
    refreshAdminSettings();
    toast('رمز تازه ثبت شد. کد بازیابی تازه را نگه دار.');""", 1, 'recovery cache unlock')

# ------------------------------------------------------- template: SSO login
rep(TEMPLATE, """      if (d.ok && d.token) {
        closeAdminDlg();
        admin.unlock('op', d.name || u, d.token);
        var pp = admin._pending; admin._pending = null;""",
    """      if (d.ok && d.token) {
        closeAdminDlg();
        admin.unlock('op', d.name || u, d.token);
        /*CACHE-ENC-v2.4.3: SSO has no local password — the cache key comes
          from the session token (the cache locks again after reload, when
          the token is gone, and re-syncs from the server on the next SSO). */
        await kbCache.deriveAndSet('sso:' + d.token);
        await kbCache.unlockCache();
        if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
        var pp = admin._pending; admin._pending = null;""", 1, 'SSO cache unlock')


# ============================================================ v2 IIFE (both files)
# The template's first <script> block and v2-client.js must stay identical.
for _f in (TEMPLATE, CLIENT):
    # v2IdbReadAll: keep the raw stored string — it may be an encrypted
    # envelope; v2ApplyIdbData decrypts it (the cached promise holds raw).
    rep(_f, "rq.onsuccess = function () { try { var v = rq.result; if (v) out[coll] = JSON.parse(v); } catch (e) {} if (--pending === 0) resolve(out); };",
        "rq.onsuccess = function () { try { var v = rq.result; if (v) out[coll] = v; } catch (e) {} if (--pending === 0) resolve(out); };",
        1, 'v2IdbReadAll keeps raw strings')
    # v2ApplyIdbData: decrypt (when a key exists) before parsing.
    rep(_f, """    V2_IDB_BIG.forEach(function (coll) {
      var arr = data[coll];
      if (!arr || !arr.length) return;""",
        """    V2_IDB_BIG.forEach(function (coll) {
      var raw = data[coll];
      if (!raw) return;
      /*CACHE-ENC-v2.4.3: the stored value may be an encrypted envelope —
        decrypt it with the cache key (null while locked: the seed stays). */
      var plain = (typeof kbCacheRead === 'function') ? kbCacheRead(raw) : raw;
      var arr = null;
      try { arr = JSON.parse(plain || ''); } catch (e) {}
      if (!arr || !arr.length) return;""", 1, 'v2ApplyIdbData decrypts')
    # IDB writes (flush + saveSoon, 2 sites per file): encrypt with the key,
    # and never overwrite a locked/foreign encrypted copy with plaintext.
    rep(_f, "try { st.put(JSON.stringify(arr), 'coll:' + coll); } catch (e) {}",
        """try {
        var cur = null; try { cur = localStorage.getItem(V2_LS_KEYS[coll]); } catch (e2) {}
        if (cur && typeof kbCacheRead === 'function' && kbCacheRead(cur) === null) return; /* locked/foreign encrypted cache: never overwrite it with plaintext */
        var s = (typeof kbCacheWrite === 'function') ? kbCacheWrite(JSON.stringify(arr)) : JSON.stringify(arr);
        if (s !== null) st.put(s, 'coll:' + coll);
      } catch (e) {}""", 2, 'IDB writes encrypt')
    # Conflict stash through the cache hooks (with standalone fallback).
    rep(_f, "function v2StashConflict(coll, id, data) {",
        """/* CACHE-ENC-v2.4.3: the conflict stash goes through the cache crypto
   hooks (defined by the main script); the IIFE also works standalone,
   so both fall back to plain localStorage. */
function v2LsGet(k) { try { var v = localStorage.getItem(k); if (typeof kbCacheRead === 'function') return kbCacheRead(v); return v; } catch (e) { return null; } }
function v2LsPut(k, s) { try { if (typeof kbCachePut === 'function') { kbCachePut(k, s); return; } localStorage.setItem(k, s); } catch (e) {} }
function v2StashConflict(coll, id, data) {""", 1, 'conflict stash helpers')
    rep(_f, "try { all = JSON.parse(localStorage.getItem('kb-conflicts-v2') || '{}'); } catch (e) {}",
        "try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}", 2, 'conflict stash reads')
    rep(_f, "try { localStorage.setItem('kb-conflicts-v2', JSON.stringify(all)); } catch (e) {}",
        "v2LsPut('kb-conflicts-v2', JSON.stringify(all));", 2, 'conflict stash writes')

# ------------------------------------------------------------ build_v2.py assert
rep(BUILD, "'v2.4.2 • شبکه‌ای'", "'v2.4.3 • شبکه‌ای'", 1, 'build_v2.py version assert')

# ------------------------------------------------------------------- verdict
if FAILURES:
    print('\nPATCH FAILED — %d anchor(s) missed:' % len(FAILURES))
    for f in FAILURES:
        print('  - ' + f)
    sys.exit(1)
print('\nAll v2.4.3 client patches applied.')
