#!/usr/bin/env python3
"""Patch v2.4.4 (item 1) — WebCrypto AES-GCM cache envelopes (v2).

1. Syncs the inlined CacheCrypto copy in template-v2.html with
   work/crypto-scratch/cache-crypto.js (which now has the async GCM
   helpers, node-tested 34/34 incl. NIST SP 800-38D Cases 1/2/13).
2. Extends kbCache: v2 envelope {v:2,iv,ct,tag}, plaintext mirror,
   writeAsync/putAsync/readAsync, decryptAllToMirror, tryAdminUnlock
   via readAsync, unlockCache mirror-first order, admin.saveLocalAsync.
3. _persistLocal becomes async with a serialising chain.
4. v2IdbFlush / v2IdbSaveSoon encrypt first (async GCM), then one
   short sync IndexedDB transaction (a tx auto-commits if the event
   loop turns while it is open).

Usage: python3 apply_patch_v244_gcm.py
Exits non-zero on any anchor mismatch. Re-running is safe.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'
TPL = WORK / 'template-v2.html'
SCRATCH = WORK / 'crypto-scratch' / 'cache-crypto.js'

fails = []


def rep(path, old, new, expected=1, tag='', marker=None):
    text = path.read_text(encoding='utf-8')
    # marker: a distinctive substring of NEW that is NOT in OLD — for
    # append-style replacements, where NEW contains OLD verbatim and the
    # plain "new in text and old not in text" check can never be true.
    if marker and marker in text:
        print(f'SKIP (already applied): {path.name}: {tag or old[:60]!r}')
        return text
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {tag or old[:60]!r}')
        return text
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {tag or old[:70]!r}, found {count}x')
        fails.append(tag or old[:60])
        return text
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {tag or old[:60]!r} ({count}x)')
    return path.read_text(encoding='utf-8')


# ---- 1. sync the inlined CacheCrypto copy with the scratch module ----
scratch = SCRATCH.read_text(encoding='utf-8').rstrip() + '\n'
tpl = TPL.read_text(encoding='utf-8')
START = '/* cache-crypto.js — pure JavaScript crypto, no dependencies.'
END = "})(typeof self !== 'undefined' ? self : (typeof global !== 'undefined' ? global : this));"
if tpl.count(START) != 1:
    print(f'FAIL: CacheCrypto start marker count {tpl.count(START)} (expected 1)')
    fails.append('cache-crypto start')
elif tpl.count(END) != 1:
    print(f'FAIL: CacheCrypto end marker count {tpl.count(END)} (expected 1)')
    fails.append('cache-crypto end')
else:
    s = tpl.index(START)
    e = tpl.index(END) + len(END)
    if scratch.strip() == tpl[s:e].strip():
        print('SKIP (already in sync): inlined CacheCrypto == scratch module')
    else:
        TPL.write_text(tpl[:s] + scratch + tpl[e:], encoding='utf-8')
        print('OK: inlined CacheCrypto synced with scratch module (GCM helpers in)')

# ---- 2. kbCache ----
rep(TPL,
    """   Known limitation: several operators sharing one browser profile with
   different passwords cannot decrypt each other's cache (fresh-machine
   behaviour + re-sync from the server after login).""",
    """   Known limitation: several operators sharing one browser profile with
   different passwords cannot decrypt each other's cache (fresh-machine
   behaviour + re-sync from the server after login).
   CACHE-ENC-v2.4.4: when WebCrypto subtle is available the envelopes are
   v2 (AES-256-GCM, ~0.9ms per 360KB instead of ~500ms); without subtle
   (plain-HTTP LAN origin) the v1 pure-JS envelope stays the fallback. A
   v2 envelope cannot be opened synchronously, so the login decrypts all
   v2 values once into kbCache.mirror and sync reads hit it; v1 envelopes
   keep the old sync path, and the first v2.4.4 login re-writes every
   collection as v2 (migration). A v2 envelope can only exist where
   subtle exists (localStorage is per-origin), so a no-subtle origin
   never meets a v2 value it cannot open.""",
    tag='L4 header: v2.4.4 paragraph',
    marker='CACHE-ENC-v2.4.4: when WebCrypto subtle is available')

rep(TPL,
    """var kbCache = {
  key: null, keyPwHash: '',""",
    """var kbCache = {
  key: null, keyPwHash: '',
  /* CACHE-ENC-v2.4.4: plaintext mirror for v2 (GCM) envelopes. GCM is
     async but read() is sync, so after a login the v2 envelopes are
     decrypted once into this Map (exact envelope string -> plaintext)
     and sync reads hit it. Rebuilt on every unlockCache, cleared on
     dropKey; it holds only values this key opened. */
  mirror: new Map(),""",
    tag='kbCache: mirror field',
    marker='mirror: new Map(),')

rep(TPL,
    "  dropKey() { this.key = null; this.keyPwHash = ''; },",
    "  dropKey() { this.key = null; this.keyPwHash = ''; try { this.mirror.clear(); } catch (e) {} },",
    tag='dropKey clears mirror')

rep(TPL,
    """  isEnvelope(s) {
    if (typeof s !== 'string' || s.length < 20 || s.charAt(0) !== '{') return false;
    try { const o = JSON.parse(s); return !!o && o.v === 1 && typeof o.iv === 'string' && typeof o.ct === 'string' && typeof o.mac === 'string'; } catch (e) { return false; }
  },""",
    """  isEnvelope(s) {
    if (typeof s !== 'string' || s.length < 20 || s.charAt(0) !== '{') return false;
    try {
      const o = JSON.parse(s);
      if (!o) return false;
      if (o.v === 1) return typeof o.iv === 'string' && typeof o.ct === 'string' && typeof o.mac === 'string';
      if (o.v === 2) return typeof o.iv === 'string' && typeof o.ct === 'string' && typeof o.tag === 'string';
      return false;
    } catch (e) { return false; }
  },
  isEnvelopeV2(s) {
    if (typeof s !== 'string' || s.length < 20 || s.charAt(0) !== '{') return false;
    try { const o = JSON.parse(s); return !!o && o.v === 2 && typeof o.iv === 'string' && typeof o.ct === 'string' && typeof o.tag === 'string'; } catch (e) { return false; }
  },""",
    tag='isEnvelope accepts v2 + isEnvelopeV2')

rep(TPL,
    """  read(raw) {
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
  },""",
    """  read(raw) {
    if (raw === null || raw === undefined) return null;
    if (!this.isEnvelope(raw)) return raw;
    if (!this.key) return null;
    /* CACHE-ENC-v2.4.4: a v2 (GCM) envelope cannot be opened
       synchronously — GCM is async. Sync readers use the plaintext
       mirror, filled by decryptAllToMirror() during unlockCache (and by
       every writeAsync). A miss means "not decrypted yet / locked":
       null, never plaintext. */
    if (this.isEnvelopeV2(raw)) {
      try { const hit = this.mirror.get(raw); return hit === undefined ? null : hit; } catch (e) { return null; }
    }
    try {
      const o = JSON.parse(raw);
      const iv = CacheCrypto.hexToBytes(o.iv);
      const ct = CacheCrypto.b64d(o.ct);
      const mac = CacheCrypto.hmacSha256Bin(this.key, kbConcatBytes(iv, ct));
      if (mac !== o.mac) return null;
      return CacheCrypto.bytesToUtf8(CacheCrypto.aes256CtrCrypt(this.key, iv, ct));
    } catch (e) { return null; }
  },
  /* Async read: opens a v2 envelope directly with WebCrypto (used by
     tryAdminUnlock before the mirror exists, and by decryptAllToMirror).
     A v1 envelope goes through the sync path; a miss/failure is null. */
  async readAsync(raw) {
    if (raw === null || raw === undefined) return null;
    if (!this.isEnvelope(raw)) return raw;
    if (!this.key) return null;
    if (!this.isEnvelopeV2(raw)) return this.read(raw);
    try {
      const hit = this.mirror.get(raw);
      if (hit !== undefined) return hit;
    } catch (e) {}
    try {
      const o = JSON.parse(raw);
      const pt = await CacheCrypto.aes256GcmDecrypt(this.key, CacheCrypto.hexToBytes(o.iv), CacheCrypto.b64d(o.ct), CacheCrypto.b64d(o.tag));
      if (pt === null) return null;
      const plain = CacheCrypto.bytesToUtf8(pt);
      try { this.mirror.set(raw, plain); this.mirrorCap(); } catch (e) {}
      return plain;
    } catch (e) { return null; }
  },
  /* The mirror holds one entry per distinct envelope string; a persist
     writes a fresh envelope (new random IV) per key, so the previous
     entry for that key is dropped by putAsync — but as a safety net the
     mirror never grows past ~100 entries (oldest first, insertion
     order; the live entries are the most recently written). */
  mirrorCap() {
    try {
      while (this.mirror.size > 100) {
        const first = this.mirror.keys().next();
        if (first.done) break;
        this.mirror.delete(first.value);
      }
    } catch (e) {}
  },""",
    tag='read v2 mirror + readAsync + mirrorCap')

rep(TPL,
    "    return JSON.stringify({ v: 1, iv: CacheCrypto.bytesToHex(iv), ct: CacheCrypto.b64e(ct), mac: mac });\n  },",
    """    return JSON.stringify({ v: 1, iv: CacheCrypto.bytesToHex(iv), ct: CacheCrypto.b64e(ct), mac: mac });
  },
  /* CACHE-ENC-v2.4.4: async write — a v2 (AES-256-GCM) envelope when
     WebCrypto subtle is available, otherwise the v1 pure-JS envelope
     (same as write()). The plaintext is mirrored under the exact
     envelope string so later sync reads can open it. */
  async writeAsync(plain) {
    if (!this.key) return plain;
    try {
      const out = await CacheCrypto.aes256GcmEncrypt(this.key, CacheCrypto.utf8ToBytes(plain));
      const env = JSON.stringify({ v: 2, iv: CacheCrypto.bytesToHex(out.iv), ct: CacheCrypto.b64e(out.ct), tag: CacheCrypto.b64e(out.tag) });
      try { this.mirror.set(env, plain); this.mirrorCap(); } catch (e) {}
      return env;
    } catch (e) {
      return this.write(plain); /* no subtle (plain-HTTP LAN): v1 fallback */
    }
  },
  async putAsync(lsKey, plain) {
    if (!this.canWrite(lsKey)) return false;
    let old = null;
    try { old = localStorage.getItem(lsKey); } catch (e) {}
    const s = await this.writeAsync(plain);
    try { localStorage.setItem(lsKey, s); } catch (e) {}
    try { if (old && old !== s) this.mirror.delete(old); } catch (e) {}
    return true;
  },
  /* Decrypt every v2 envelope currently in localStorage and IndexedDB
     into the mirror (called once per login, before reloadLocal). A v1
     envelope needs no mirror — read() opens it synchronously. Returns
     the number of values mirrored. */
  async decryptAllToMirror() {
    if (!this.key) return 0;
    try { this.mirror.clear(); } catch (e) {}
    const jobs = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        let k = null, raw = null;
        try { k = localStorage.key(i); raw = localStorage.getItem(k); } catch (e) { continue; }
        if (raw && this.isEnvelopeV2(raw)) jobs.push(this.readAsync(raw));
      }
    } catch (e) {}
    try {
      if (typeof v2IdbReadAll === 'function') {
        const data = await v2IdbReadAll();
        if (data) {
          Object.keys(data).forEach(k => {
            const raw = data[k];
            if (raw && this.isEnvelopeV2(raw)) jobs.push(this.readAsync(raw));
          });
        }
      }
    } catch (e) {}
    try { await Promise.all(jobs); } catch (e) {}
    return this.mirror.size;
  },""",
    tag='writeAsync + putAsync + decryptAllToMirror',
    marker='async writeAsync(plain) {')

rep(TPL,
    """      await this.deriveAndSet(pw);
      const plain = this.read(raw);""",
    """      await this.deriveAndSet(pw);
      const plain = await this.readAsync(raw);""",
    tag='tryAdminUnlock via readAsync')

rep(TPL,
    """    /*CACHE-ENC-v2.4.3b: order matters. (1) IDB owns the big collections""",
    """    /*CACHE-ENC-v2.4.4: (0) decrypt the v2 envelopes into kbCache.mirror
      FIRST — v2ApplyIdbData and reloadLocal read synchronously, so
      without the mirror a v2 IDB/LS value would read as null (seed
      state). CACHE-ENC-v2.4.3b: order matters. (1) IDB owns the big collections""",
    tag='unlockCache comment: mirror-first')

rep(TPL,
    """    try { await v2ApplyIdbData(); } catch (e) {}
    this.reloadLocal();
    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}
    try { renderAll(); } catch (e) {}
    try { admin.saveLocal(); } catch (e) {}""",
    """    try { await this.decryptAllToMirror(); } catch (e) {}
    try { await v2ApplyIdbData(); } catch (e) {}
    this.reloadLocal();
    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}
    try { renderAll(); } catch (e) {}
    try { await admin.saveLocalAsync(); } catch (e) {}""",
    tag='unlockCache: mirror + saveLocalAsync')

rep(TPL,
    """    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));
  },""",
    """    kbCachePut(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername }));
  },
  /* CACHE-ENC-v2.4.4: async save — the admin blob becomes a v2 envelope
     when subtle is available (v1 fallback otherwise). Used by
     unlockCache so the blob migrates on the first v2.4.4 login; the sync
     saveLocal() stays for the lockout paths (still encrypted, v1). */
  async saveLocalAsync() {
    try { localStorage.setItem(CACHE_LOCK_KEY, String(this.lockoutUntil || 0)); } catch (e) {}
    try { await kbCachePutAsync(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, supUsername: this.supUsername })); } catch (e) {}
  },""",
    tag='admin.saveLocalAsync',
    marker='async saveLocalAsync() {')

rep(TPL,
    "function kbCachePut(lsKey, plain) { try { if (typeof kbCache === 'undefined' || !kbCache) { try { localStorage.setItem(lsKey, plain); } catch (e) {} return true; } } catch (e) {} return kbCache.put(lsKey, plain); }",
    """function kbCachePut(lsKey, plain) { try { if (typeof kbCache === 'undefined' || !kbCache) { try { localStorage.setItem(lsKey, plain); } catch (e) {} return true; } } catch (e) {} return kbCache.put(lsKey, plain); }
async function kbCacheReadAsync(raw) { try { if (typeof kbCache === 'undefined' || !kbCache) return raw; } catch (e) { return raw; } return kbCache.readAsync(raw); }
async function kbCacheWriteAsync(plain) { try { if (typeof kbCache === 'undefined' || !kbCache) return plain; } catch (e) { return plain; } return kbCache.writeAsync(plain); }
async function kbCachePutAsync(lsKey, plain) { try { if (typeof kbCache === 'undefined' || !kbCache) { try { localStorage.setItem(lsKey, plain); } catch (e) {} return true; } } catch (e) {} return kbCache.putAsync(lsKey, plain); }""",
    tag='kbCache*Async wrappers',
    marker='async function kbCachePutAsync(')

# ---- 3. _persistLocal -> async with a serialising chain ----
rep(TPL,
    """  _persistLocal() {
    try { v2IdbSaveSoon(); } catch (e) {}
    try {
      if (!window.__v2IdbOn && window.__v2IdbReady) kbCachePut(KEY_E, JSON.stringify(entries)); /* skip while the boot IDB restore is still running: a seed write to LS would make v2ApplyIdbData think LS owns the collection and skip the restore */""",
    """  _persistLocal() {
    /* CACHE-ENC-v2.4.4: the writes are async now (GCM). Runs are chained
       so a stale state can never overwrite a newer one; callers stay
       fire-and-forget (none of them await this). */
    try { v2IdbSaveSoon(); } catch (e) {}
    const self = this;
    this._persistChain = (this._persistChain || Promise.resolve()).then(function () { return self._persistLocalNow(); }).catch(function () {});
    return this._persistChain;
  },
  async _persistLocalNow() {
    try {
      if (!window.__v2IdbOn && window.__v2IdbReady) await kbCachePutAsync(KEY_E, JSON.stringify(entries)); /* skip while the boot IDB restore is still running: a seed write to LS would make v2ApplyIdbData think LS owns the collection and skip the restore */""",
    tag='_persistLocal chain + _persistLocalNow head')

# scoped: inside _persistLocalNow, convert the remaining kbCachePut( -> await kbCachePutAsync(
tpl = TPL.read_text(encoding='utf-8')
START = '  async _persistLocalNow() {'
END = "    } catch (e) { toast('حافظه پر شد؛ چند عکس را حذف کنید.'); }"
si = tpl.index(START)
ei = tpl.index(END, si)
span = tpl[si:ei]
n = span.count('kbCachePut(')
pre = span.count('await kbCachePutAsync(')
span2 = span.replace('kbCachePut(', 'await kbCachePutAsync(')
if n == 0:
    print('SKIP (already applied): _persistLocalNow kbCachePut conversions')
elif span2.count('await kbCachePutAsync(') == n + pre:
    TPL.write_text(tpl[:si] + span2 + tpl[ei:], encoding='utf-8')
    print(f'OK: _persistLocalNow: converted {n} kbCachePut -> await kbCachePutAsync ({pre} already async)')
else:
    print(f'FAIL: _persistLocalNow conversion count mismatch ({n})')
    fails.append('_persistLocalNow conversion')

# ---- 4. v2IdbFlush / v2IdbSaveSoon: encrypt first, then the transaction ----
rep(TPL,
    """window.v2IdbFlush = function () {
  clearTimeout(v2IdbSaveTimer);
  if (!('indexedDB' in window)) return Promise.resolve(false);
  return v2IdbReadAll().then(function () { return v2IdbOpen(); }).then(function (db) {
    return new Promise(function (resolve) {
      var tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      V2_IDB_BIG.forEach(function (coll) {
        var arr = V2_COLLS[coll].get();
        if (!arr) return;
        try {
        var cur = null; try { cur = localStorage.getItem(V2_LS_KEYS[coll]); } catch (e2) {}
        if (cur && typeof kbCacheRead === 'function' && kbCacheRead(cur) === null) return; /* locked/foreign encrypted cache: never overwrite it with plaintext */
        var s = (typeof kbCacheWrite === 'function') ? kbCacheWrite(JSON.stringify(arr)) : JSON.stringify(arr);
        if (s !== null) st.put(s, 'coll:' + coll);
      } catch (e) {}
      });
      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
        /*IDB-CACHE-v2.4.3f: the read snapshot (v2IdbDataPromise) is cached
          for the page lifetime — after this write it is stale, and the next
          login's v2ApplyIdbData would restore the stale copy over fresh
          in-memory edits (MZ17c). Invalidate it so the next read is fresh. */
        v2IdbDataPromise = null;
        resolve(true);
      };
      tx.onerror = function () { resolve(false); };
    });
  }).catch(function () { return false; });
};""",
    """window.v2IdbFlush = async function () {
  clearTimeout(v2IdbSaveTimer);
  if (!('indexedDB' in window)) return false;
  /* CACHE-ENC-v2.4.4: encrypt FIRST (async GCM), then one short sync
     transaction — an IndexedDB transaction auto-commits if the event
     loop turns while it is open, so no await may happen inside it.
     The old IDB envelope for a collection is forgotten from the mirror
     once the new one is stored. */
  var jobs = [];
  V2_IDB_BIG.forEach(function (coll) {
    var arr = V2_COLLS[coll].get();
    if (!arr) return;
    try {
      var cur = null; try { cur = localStorage.getItem(V2_LS_KEYS[coll]); } catch (e2) {}
      if (cur && typeof kbCacheRead === 'function' && kbCacheRead(cur) === null) return; /* locked/foreign encrypted cache: never overwrite it with plaintext */
      var w = (typeof kbCacheWriteAsync === 'function') ? kbCacheWriteAsync(JSON.stringify(arr)) : Promise.resolve(JSON.stringify(arr));
      jobs.push(w.then(function (s) { return { coll: coll, s: s }; }));
    } catch (e) {}
  });
  var oldVals = null;
  try { oldVals = await v2IdbReadAll(); } catch (e) { oldVals = null; }
  var vals = await Promise.all(jobs);
  var db;
  try { db = await v2IdbOpen(); } catch (e) { return false; }
  return new Promise(function (resolve) {
    var tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
    vals.forEach(function (v) { if (v.s !== null) { try { st.put(v.s, 'coll:' + v.coll); } catch (e) {} } });
    tx.oncomplete = function () {
      window.__v2IdbOn = true;
      V2_IDB_BIG.forEach(function (coll) {
        try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
      });
      try {
        if (oldVals) {
          vals.forEach(function (v) {
            var old = oldVals['coll:' + v.coll];
            if (old && old !== v.s && typeof kbCache !== 'undefined' && kbCache && kbCache.mirror) kbCache.mirror.delete(old);
          });
        }
      } catch (e) {}
      /*IDB-CACHE-v2.4.3f: the read snapshot (v2IdbDataPromise) is cached
        for the page lifetime — after this write it is stale, and the next
        login's v2ApplyIdbData would restore the stale copy over fresh
        in-memory edits (MZ17c). Invalidate it so the next read is fresh. */
      v2IdbDataPromise = null;
      resolve(true);
    };
    tx.onerror = function () { resolve(false); };
  });
};""",
    tag='v2IdbFlush async encrypt-first')

rep(TPL,
    """  v2IdbSaveTimer = setTimeout(function () {
    v2IdbOpen().then(function (db) {
      var tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      V2_IDB_BIG.forEach(function (coll) {
        var arr = V2_COLLS[coll].get();
        if (!arr) return;
        try {
        var cur = null; try { cur = localStorage.getItem(V2_LS_KEYS[coll]); } catch (e2) {}
        if (cur && typeof kbCacheRead === 'function' && kbCacheRead(cur) === null) return; /* locked/foreign encrypted cache: never overwrite it with plaintext */
        var s = (typeof kbCacheWrite === 'function') ? kbCacheWrite(JSON.stringify(arr)) : JSON.stringify(arr);
        if (s !== null) st.put(s, 'coll:' + coll);
      } catch (e) {}
      });
      tx.oncomplete = function () {
        window.__v2IdbOn = true;
        V2_IDB_BIG.forEach(function (coll) {
          try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
        });
        /*IDB-CACHE-v2.4.3f: invalidate the cached read snapshot (see above). */
        v2IdbDataPromise = null;
      };
    }).catch(function () {});
  }, 800);""",
    """  v2IdbSaveTimer = setTimeout(function () {
    /* CACHE-ENC-v2.4.4: encrypt first (async GCM), then the transaction (see v2IdbFlush). */
    var jobs = [];
    V2_IDB_BIG.forEach(function (coll) {
      var arr = V2_COLLS[coll].get();
      if (!arr) return;
      try {
        var cur = null; try { cur = localStorage.getItem(V2_LS_KEYS[coll]); } catch (e2) {}
        if (cur && typeof kbCacheRead === 'function' && kbCacheRead(cur) === null) return; /* locked/foreign encrypted cache: never overwrite it with plaintext */
        var w = (typeof kbCacheWriteAsync === 'function') ? kbCacheWriteAsync(JSON.stringify(arr)) : Promise.resolve(JSON.stringify(arr));
        jobs.push(w.then(function (s) { return { coll: coll, s: s }; }));
      } catch (e) {}
    });
    Promise.all(jobs).then(function (vals) {
      return v2IdbOpen().then(function (db) {
        var tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
        vals.forEach(function (v) { if (v.s !== null) { try { st.put(v.s, 'coll:' + v.coll); } catch (e) {} } });
        tx.oncomplete = function () {
          window.__v2IdbOn = true;
          V2_IDB_BIG.forEach(function (coll) {
            try { localStorage.removeItem(V2_LS_KEYS[coll]); } catch (e) {}
          });
          /*IDB-CACHE-v2.4.3f: invalidate the cached read snapshot (see above). */
          v2IdbDataPromise = null;
        };
      });
    }).catch(function () {});
  }, 800);""",
    tag='v2IdbSaveSoon async encrypt-first')

if fails:
    print(f'{len(fails)} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v244_gcm.py: all replacements applied.')
