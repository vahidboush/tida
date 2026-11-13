/* ===== v2: record sync, IndexedDB, pagination, server search, archive, SSO, AD mgmt, status ===== */
/* Injected BEFORE the main script: only function definitions run here;
   every reference to the main script's globals happens at call time. */
(function () {
'use strict';

/* --- one-time temp passwords (v2: no shared default; random, shown once) --- */
window.v2GenTempPassword = function () {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  var out = '', a = new Uint8Array(12), i;
  if (window.crypto && crypto.getRandomValues) { crypto.getRandomValues(a); }
  else { for (i = 0; i < 12; i++) a[i] = Math.floor(Math.random() * 256); }
  for (i = 0; i < 12; i++) out += chars[a[i] % chars.length];
  return out;
};
window.v2ShowTempOnce = function (title, pw, note) { /*v2.12-ROSTER-SYNC: native <dialog> + showModal() — a fixed div with z-index:9999 sits UNDER any open <dialog> (adminDlg settings, AD dialogs: the top layer beats every z-index), so the temp password and the warning were invisible; the newest top-layer dialog paints on top. Optional warning note (e.g. server push failed) shown inside the dialog*/
  var old = document.getElementById('v2TempModal'); if (old) { try { old.close(); } catch (e) {} old.remove(); }
  var d = document.createElement('dialog'); d.id = 'v2TempModal';
  d.style.cssText = 'border:none;border-radius:10px;padding:0;max-width:440px;width:92%;box-shadow:0 8px 30px rgba(0,0,0,.3)';
  d.innerHTML = '<div style="background:#fff;color:#111;border-radius:10px;padding:18px"><h3 style="margin:0 0 8px">' + esc(title) + '</h3><p class="meta">فقط همین یک بار نشان داده می‌شود؛ جای دیگری ذخیره نمی‌شود.</p>' + (note ? '<p class="admin-warn" style="margin:8px 0">' + esc(note) + '</p>' : '') + '<input readonly value="' + esc(pw) + '" dir="ltr" style="width:100%;text-align:left;font-size:18px;padding:8px" onclick="this.select()"><p style="margin-top:12px;text-align:left"><button class="btn" id="v2TempHide" type="button">بستن و پاک‌کردن</button></p></div>';
  document.body.appendChild(d);
  d.addEventListener('close', function () { d.remove(); }); /*v2.12-ROSTER-SYNC: Esc closes a native dialog visually — remove it so the password does not linger in the DOM*/
  document.getElementById('v2TempHide').onclick = function () { try { d.close(); } catch (e) {} d.remove(); };
  d.showModal();
};

/* --- collections (accessors: the main script's globals are `let`, so
       window[name] would NOT see them — closures are the only way) --- */
var V2_COLLS = {
  entries:        { get: function () { return entries; },        set: function (v) { entries = v; } },
  lessons:        { get: function () { return lessons; },        set: function (v) { lessons = v; } },
  deliveries:     { get: function () { return deliveries; },     set: function (v) { deliveries = v; } },
  users:          { get: function () { return users; },          set: function (v) { users = v; } },
  tickets:        { get: function () { return tickets; },        set: function (v) { tickets = v; } },
  projects:       { get: function () { return projects; },       set: function (v) { projects = v; } }, /*v2.3: Mizito*/
  tasks:          { get: function () { return tasks; },          set: function (v) { tasks = v; } }, /*v2.3: Mizito*/
  servers:        { get: function () { return servers; },        set: function (v) { servers = v; } },
  netEquip:       { get: function () { return netEquip; },       set: function (v) { netEquip = v; } },
  posts:          { get: function () { return posts; },          set: function (v) { posts = (v || []).map(normalizePost); } }, /* V8-v2.4.4: normalize posts on set (IDB restore) */
  roles:          { get: function () { return roles; },          set: function (v) { roles = (v || []).map(normalizeRole); } }, /* V8-v2.4.4: normalize roles on set (IDB restore) */
  ticketCategories:{ get: function () { return ticketCats; },    set: function (v) { ticketCats = v; } },
  cannedReplies:  { get: function () { return cannedReplies; }, set: function (v) { cannedReplies = v; } },
  loginLog:       { get: function () { return loginLog; },       set: function (v) { loginLog = v; } },
  accessReviews:  { get: function () { return accessReviews; }, set: function (v) { accessReviews = v; } },
  trash:          { get: function () { return trash; },          set: function (v) { trash = v; } },
  history:        { get: function () { return changeLog; },      set: function (v) { changeLog = v; } },
  quizResults:    { get: function () { return quizResults; },    set: function (v) { quizResults = v; } }
};
var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','projects','tasks','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash']; /*v2.3: Mizito — projects before tasks: a new project applies first, then its tasks*/
/* NOTE: 'history' (changeLog) and 'quizResults' are NOT record collections on
   the server (quizResults is a singleton object, history syncs only via
   whole-state posts) — iterating them here threw in v2RecDiff. */
// کالکشن را به‌صورت آرایه برمی‌گرداند (خالی اگر نبود).
// Returns a collection as an array (empty if missing).
function v2CollArr(coll) { var a = null; try { a = V2_COLLS[coll].get(); } catch (e) {} return Array.isArray(a) ? a : []; }
var V2_IDB_BIG = ['entries','lessons','deliveries','users','tickets','servers','netEquip'];
var V2_LS_KEYS = { entries:'__KEY_E__', lessons:'__KEY_L__', deliveries:'__KEY_D__', users:'__KEY_USR__', tickets:'__KEY_TKT__', servers:'__KEY_SRVS__', netEquip:'__KEY_NETEQ__' };

// هش djb2 رشته به base36 (برای نسخه رکورد).
// djb2 hash of a string as base36 (for record versions).
function v2Hash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; } return h.toString(36); }
// شناسه رکورد را از آبجکت می‌خواند.
// Reads a record's id from an object.
function v2RecIdOf(o) {
  if (!o || typeof o !== 'object') {
    if (typeof o === 'string') return 'str:' + o; /* userStatuses entries are bare strings */
    return null;
  }
  if (o.id) return String(o.id);
  if (o.code) return String(o.code);
  if (o.key) return 'key:' + String(o.key); /* accessTypes */
  if (o.num !== undefined && o.num !== null) return 'num:' + String(o.num); /* lessons */
  if (o.ts && o.username) return 'log:' + o.ts + '|' + o.username; /* loginLog — 'log:' prefix must match the server */
  return null;
}
// اسنپ‌شات رکوردها از گلوبال‌ها با نسخه سرور.
// Snapshots records from globals with server versions.
function v2SnapshotFromGlobals(ver, oldSnap) {
  /* Per-record versions: the snapshot stores the last-known SERVER version
     of each record. Stamping every record with the global version is WRONG:
     the server only bumps the version of records whose data actually
     changed, so a global stamp makes the next save send a baseVersion the
     server never issued and the server 409s it (false conflict — the S4/S5
     org scenarios hit exactly this). Preserve the old version for records
     already known; new records start at 0 and get their version from the
     server (applied list) or from establish. */
  var snap = {};
  var old = oldSnap || {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {
      var id = v2RecIdOf(o);
      if (id) { var key = coll + ':' + id; snap[key] = { v: old[key] ? old[key].v : 0, h: v2Hash(JSON.stringify(o)) }; }
    });
  });
  return snap;
}
/* After a successful record POST, only the records the server confirms
   (applied) advance to the new global version; conflicted records take the
   server's version (their server copy was applied to globals). Every other
   record keeps its old snapshot entry. */
// اعمال نسخه‌های سرور روی اسنپ‌شات بعد از همگام‌سازی.
// Applies server versions to the snapshot after a sync.
function v2SnapApplyServerVersions(st, newVer, applied, conflicts, sent) {
  /* V12: `sent` (optional) maps record key -> {h} of the data actually POSTed.
     When present, stamp from it — the live object may have been edited while
     the POST was in flight, and stamping from the live object would mark the
     mid-flight edit as already synced (lost update). */
  var snap = st._recSnap || {};
  (applied || []).forEach(function (key) {
    var i = key.indexOf(':'), coll = key.slice(0, i), id = key.slice(i + 1);
    var loc = null;
    v2CollArr(coll).forEach(function (o) { if (v2RecIdOf(o) === id) loc = o; });
    if (loc) snap[key] = { v: newVer, h: (sent && sent[key]) ? sent[key].h : v2Hash(JSON.stringify(loc)) };
    else delete snap[key]; /* a deletion the server applied — drop the key */
    /* v2.9 (V27-29): an applied record is in globals now — a later user
       deletion of it is legitimate. (A server-applied deletion drops the
       key, like the snapshot.) */
    st._recSnapSeen = st._recSnapSeen || {};
    if (loc) st._recSnapSeen[key] = 1; else delete st._recSnapSeen[key];
  });
  (conflicts || []).forEach(function (c) {
    var srv = c.serverData;
    if (typeof srv === 'string') { try { srv = JSON.parse(srv); } catch (e) { srv = null; } }
    if (srv) snap[c.collection + ':' + c.id] = { v: c.serverVersion, h: v2Hash(JSON.stringify(srv)) };
  });
  return snap;
}
// اسنپ‌شات متا (تنظیمات و نسخه‌ها) از گلوبال‌ها.
// Snapshots meta (settings and versions) from globals.
function v2MetaSnapshot() {
  /* top-level `let` globals are NOT on window — use typeof-guarded bare
     identifiers (the v2 IIFE shares the global lexical scope). */
  return {
    stats: v2Hash(JSON.stringify(typeof stats !== 'undefined' ? stats : {})),
    book: v2Hash(JSON.stringify(typeof bookOverrides !== 'undefined' ? bookOverrides : {})),
    cleared: v2Hash(JSON.stringify(typeof clearedAt !== 'undefined' ? clearedAt : null)),
    at: v2Hash(JSON.stringify(typeof ACCESS_CATALOG !== 'undefined' ? ACCESS_CATALOG : [])),
    us: v2Hash(JSON.stringify(typeof USER_STATUSES !== 'undefined' ? USER_STATUSES : [])),
    quiz: v2Hash(JSON.stringify(typeof quizResults !== 'undefined' ? quizResults : null))
  };
}
// اعمال یک رکورد سرور روی گلوبال‌های کلاینت.
// Applies one server record to the client globals.
function v2ApplyRecordToGlobals(coll, data, deleted, id) {
  var acc = V2_COLLS[coll]; if (!acc) return;
  var arr = acc.get() || [], rid = id || (data && v2RecIdOf(data));
  if (!rid) return;
  var idx = -1;
  arr.forEach(function (o, i) { if (v2RecIdOf(o) === rid) idx = i; });
  if (deleted) { if (idx >= 0) arr.splice(idx, 1); }
  else if (data) { if (idx >= 0) arr[idx] = data; else arr.push(data); }
  acc.set(arr);
  /* v2.9 (V27-29): keep the diff's seen-set in step with pulls — a record a
     pull just put in globals may legitimately be deleted later; a record a
     pull just removed was deleted server-side, not by this user. */
  try { var _s = (typeof store !== 'undefined' && store) ? store : null; if (_s) { _s._recSnapSeen = _s._recSnapSeen || {}; if (deleted) delete _s._recSnapSeen[coll + ':' + rid]; else _s._recSnapSeen[coll + ':' + rid] = 1; } } catch (e) {}
}

/* --- IndexedDB: big collections live here (localStorage 5MB cap) --- */
var v2IdbDataPromise = null;
// بازکردن IndexedDB (کالکشن‌های بزرگ).
// Opens IndexedDB (big collections).
function v2IdbOpen() {
  return new Promise(function (res, rej) {
    var rq = indexedDB.open('kb-v2', 1);
    rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
    rq.onsuccess = function () { res(rq.result); };
    rq.onerror = function () { rej(rq.error); };
  });
}
// خواندن همه کالکشن‌های IndexedDB (با کش پرامیس).
// Reads all IndexedDB collections (with a promise cache).
function v2IdbReadAll() {
  if (v2IdbDataPromise) return v2IdbDataPromise;
  v2IdbDataPromise = new Promise(function (resolve) {
    if (!('indexedDB' in window)) return resolve({});
    v2IdbOpen().then(function (db) {
      var tx = db.transaction('kv', 'readonly'), st = tx.objectStore('kv'), out = {}, pending = V2_IDB_BIG.length;
      if (!pending) return resolve(out);
      V2_IDB_BIG.forEach(function (coll) {
        var rq = st.get('coll:' + coll);
        rq.onsuccess = function () { try { var v = rq.result; if (v) out[coll] = v; } catch (e) {} if (--pending === 0) resolve(out); };
        rq.onerror = function () { if (--pending === 0) resolve(out); };
      });
    }).catch(function () { resolve({}); });
  });
  return v2IdbDataPromise;
}
/* Runs before store.init(): if localStorage no longer holds a big
   collection (IDB owns it now), restore it from IDB.
   __v2IdbReady gates every IDB write: a debounced save that fires during
   boot (while the globals still hold the 100-user seed) would overwrite
   the good IDB data before the async restore applies it. */
window.__v2IdbReady = false;
window.v2ApplyIdbData = function () {
  return v2IdbReadAll().then(function (data) {
    V2_IDB_BIG.forEach(function (coll) {
      var raw = data[coll];
      if (!raw) return;
      /*CACHE-ENC-v2.4.3: the stored value may be an encrypted envelope —
        decrypt it with the cache key (null while locked: the seed stays). */
      var plain = (typeof kbCacheRead === 'function') ? kbCacheRead(raw) : raw;
      var arr = null;
      try { arr = JSON.parse(plain || ''); } catch (e) {}
      if (!arr || !arr.length) return;
      var key = V2_LS_KEYS[coll], hasLs = false;
      try { hasLs = !!localStorage.getItem(key); } catch (e) {}
      if (!hasLs) V2_COLLS[coll].set(arr);
    });
    window.__v2IdbReady = true;
  });
};
var v2IdbSaveTimer = null;
/* Flush the pending IndexedDB write immediately (used by tests before a
   reload, and by the app before unload). Returns a promise. */
window.v2IdbFlush = function () {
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
};
window.addEventListener('beforeunload', function () { window.v2IdbFlush(); });

window.v2IdbSaveSoon = function () {
  if (!('indexedDB' in window)) return;
  if (!window.__v2IdbReady) return; /* restore not done yet — do not write the seed over good IDB data */
  clearTimeout(v2IdbSaveTimer);
  v2IdbSaveTimer = setTimeout(function () {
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
  }, 800);
};

/* --- record sync: POST /api/records with only the changed records --- */
/* Establish the record snapshot from the server WITHOUT overwriting local
   data. Needed on the first save after connecting: the client has never
   seen the server's versions, so a diff against an empty snapshot would
   send every record with baseVersion 0 and the server would 409 them all.
   The snapshot is "what the server has"; the diff is "what I changed". */
/* v2.9 (V27-29): keys the client currently has in its globals — the "seen"
   set for the record diff. A record is a deletion only if the client HAD it
   in globals when the snapshot was last synchronised; a record the client
   never loaded (role-filtered out of an operator's state, or not yet pulled)
   must never be sent as deleted, or a save diffed against filtered globals
   tombstones server records the user never touched. */
function v2GlobalsKeys() {
  var keys = {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {
      var id = v2RecIdOf(o);
      if (id) keys[coll + ':' + id] = 1;
    });
  });
  return keys;
}
/* The sync helpers live in a different <script> IIFE than the store object,
   so the helper must be on window (like window.v2EstablishSnapshot) for
   _applyState to call it. */
window.v2GlobalsKeys = v2GlobalsKeys;
window.v2EstablishSnapshot = async function (force) {
  try {
    if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return false;
    if (!force && store._recSnap && Object.keys(store._recSnap).length) return true;
    var r = await store._fetch('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return false;
    var d = await r.json();
    var snap = {};
    (d.records || []).forEach(function (it) {
      var data = it.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
      if (data) snap[it.collection + ':' + it.id] = { v: it.version, h: v2Hash(JSON.stringify(data)) };
    });
    store._recSnap = snap;
    store._recSnapSeen = v2GlobalsKeys(); /* v2.9 (V27-29): deletions are only for records the client had in globals when this snapshot was taken — never for records it has not loaded yet. */
    store._recSnapFull = true; /* v2.9 (V29-18): snapshot established from since=0 — complete. Pulls only add newer records and must never set this. */
    store._recMeta = v2MetaSnapshot();
    if (typeof d.version === 'number') store.version = d.version;
    return true;
  } catch (e) { return false; }
};
// تفاوت رکوردهای تغییرکرده با اسنپ‌شات (برای POST همگام).
// Diffs changed records against the snapshot (for the sync POST).
function v2RecDiff(store) {
  var snap = store._recSnap || {}, items = [], needWhole = false, meta = v2MetaSnapshot(), oldMeta = store._recMeta || {};
  if (JSON.stringify(meta) !== JSON.stringify(oldMeta)) needWhole = true;
  var seen = {};
  V2_REC_COLLS.forEach(function (coll) {
    v2CollArr(coll).forEach(function (o) {
      var id = v2RecIdOf(o);
      if (!id) { needWhole = true; return; }
      var key = coll + ':' + id; seen[key] = 1;
      var cur = snap[key];
      if (!cur || cur.h !== v2Hash(JSON.stringify(o))) items.push({ collection: coll, id: id, data: o, baseVersion: cur ? cur.v : 0 });
    });
  });
  /* v2.9 (V27-29): a snapshot key is a deletion ONLY if the client had
     that record in globals when the snapshot was synchronised
     (_recSnapSeen). A key the client never loaded (role-filtered state,
     not-yet-pulled server record) is not a deletion — sending it as
     deleted tombstoned server records the user never touched. */
  var snapSeen = store._recSnapSeen || {};
  Object.keys(snap).forEach(function (key) {
    if (!seen[key] && snapSeen[key]) {
      var i = key.indexOf(':'), coll = key.slice(0, i), id = key.slice(i + 1);
      /* Server-side records the client does not iterate (singletons,
         accessTypes, userStatuses) are synced via whole-state/meta — the
         record diff must never send them as deletions, or the first record
         save would wipe them server-side and only the next whole-state
         save would restore them. */
      if (V2_REC_COLLS.indexOf(coll) < 0) return;
      items.push({ collection: coll, id: id, deleted: true, baseVersion: snap[key].v });
    }
  });
  return { items: items, needWhole: needWhole };
}
window.v2RecDiff = v2RecDiff; /* v2.9 (V27-29): expose for driver/test probes. */
/* CACHE-ENC-v2.4.3: the conflict stash goes through the cache crypto
   hooks (defined by the main script); the IIFE also works standalone,
   so both fall back to plain localStorage. */
// خواندن localStorage (با رمزگشایی کش اگر فعال باشد).
// Reads localStorage (decrypting the cache when enabled).
function v2LsGet(k) { try { var v = localStorage.getItem(k); if (typeof kbCacheRead === 'function') return kbCacheRead(v); return v; } catch (e) { return null; } }
// نوشتن localStorage (همگام، v1 — برای لاگ ورود).
// Writes localStorage (sync, v1 — for the login log).
function v2LsPut(k, s) { try { if (typeof kbCachePut === 'function') { kbCachePut(k, s); return; } localStorage.setItem(k, s); } catch (e) {} }
// ذخیره تعارض 409 برای بازیابی بعدی.
// Stashes a 409 conflict for later restore.
function v2StashConflict(coll, id, data) {
  var all = {};
  try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}
  all[coll + ':' + id] = { collection: coll, id: id, data: data, ts: new Date().toISOString() };
  v2LsPut('kb-conflicts-v2', JSON.stringify(all));
}
window.v2ShowConflictBar = function (conflicts) {
  var old = document.getElementById('v2ConflictBar'); if (old) old.remove();
  var bar = document.createElement('div'); bar.id = 'v2ConflictBar';
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9998;background:#fff3cd;color:#664d03;padding:8px 12px;border-bottom:1px solid #ffda6a;font-size:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  bar.innerHTML = '<b>تعارض همگام‌سازی:</b><span>نسخه سرور اعمال شد؛ نسخه تو نگه داشته شد.</span>' +
    conflicts.map(function (c) { return '<button class="btn btn-sm" data-v2restore="' + esc(c.collection + ':' + c.id) + '" type="button">برگردانی «' + esc(c.id) + '» (رونویسی با نسخه من)</button>'; }).join('') +
    '<button class="btn btn-sm ghost" id="v2ConflictHide" type="button">بستن</button>';
  document.body.appendChild(bar);
  document.getElementById('v2ConflictHide').onclick = function () { bar.remove(); };
  bar.querySelectorAll('[data-v2restore]').forEach(function (b) {
    b.onclick = function () { var p = b.dataset.v2restore.split(':'); v2ForceRestore(p[0], b.dataset.v2restore.slice(p[0].length + 1)); };
  });
};
window.v2ForceRestore = async function (coll, id) {
  var all = {};
  try { all = JSON.parse(v2LsGet('kb-conflicts-v2') || '{}'); } catch (e) {}
  var item = all[coll + ':' + id]; if (!item) return;
  if (admin.level !== 'sup') { toast('رونویسی اجباری فقط با سرپرست است.'); return; }
  try {
    var r = await store._fetch('/api/records', { method: 'POST', body: JSON.stringify({ token: admin.token, force: true, records: [{ collection: coll, id: id, data: item.data, baseVersion: 0 }] }) }, 8000);
    if (r.ok) {
      delete all[coll + ':' + id];
      v2LsPut('kb-conflicts-v2', JSON.stringify(all));
      v2ApplyRecordToGlobals(coll, item.data, false);
      var d = await r.json().catch(function () { return {}; });
      if (typeof d.version === 'number') store.version = d.version;
      var key = coll + ':' + id;
      store._recSnap = store._recSnap || {};
      store._recSnap[key] = { v: (typeof d.version === 'number' ? d.version : ((store._recSnap[key] || {}).v || 0)), h: v2Hash(JSON.stringify(item.data)) };
      store._persistLocal(); renderAll();
      toast('نسخه تو با رونویسی اجباری اعمال شد.');
      var bar = document.getElementById('v2ConflictBar'); if (bar) bar.remove();
    } else toast('رونویسی نشد.');
  } catch (e) { toast('سرور در دسترس نیست.'); }
};
window.v2RecordSave = async function () {
  var st = this;
  if (st.mode !== 'network' || !st.online || !st.serverUrl) return false;
  /* v2.9 (V29-18): a pull-populated snapshot is PARTIAL — pulls only deliver
     records newer than the client's version, so seed records (server version
     == seed version) are never in it. The first incremental save of such a
     record would send baseVersion 0 against a server version > 0 and
     conflict, silently reverting the user's change. Establish the full
     snapshot (since=0) once before the first record save. */
  if (!st._recSnapFull) {
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
  }
  var diff = v2RecDiff(st);
  if (diff.needWhole || !diff.items.length) return false;
  /* V12: capture the hash of the data actually about to be sent, in the same
     synchronous tick as the POST body below — no await in between, so the
     hash matches the bytes on the wire even if the user edits mid-flight. */
  var sent = {};
  diff.items.forEach(function (it) { if (!it.deleted) sent[it.collection + ':' + it.id] = { h: v2Hash(JSON.stringify(it.data)) }; });
  try {
    var r = await st._fetch('/api/records', { method: 'POST', body: JSON.stringify({ token: admin.token || undefined, records: diff.items }) }, 8000);
    if (r.status === 404 || r.status === 405) return false; /* old server: fall back to whole-state */
    if (r.status === 401) {
      st._persistLocal();
      var now = Date.now();
      if (!st._authToastAt || now - st._authToastAt > 60000) { st._authToastAt = now; toast('برای همگام‌سازی شبکه باید وارد شوی (رمز راهبر یا سرپرست).'); }
      return true;
    }
    if (!r.ok) return false;
    var d = await r.json().catch(function () { return {}; });
    if (typeof d.version === 'number') st.version = d.version;
    (d.conflicts || []).forEach(function (c) {
      /* serverData arrives as an embedded JSON object, not a string; the
         server does not send localData — stash the local record from our own
         globals BEFORE the server value overwrites it. */
      var srv = c.serverData;
      if (typeof srv === 'string') { try { srv = JSON.parse(srv); } catch (e) { srv = null; } }
      var loc = null;
      v2CollArr(c.collection).forEach(function (o) { if (v2RecIdOf(o) === c.id) loc = o; });
      if (loc) v2StashConflict(c.collection, c.id, loc);
      if (srv) v2ApplyRecordToGlobals(c.collection, srv, !!c.serverDeleted, c.id);
    });
    if (d.applied) st._recSnap = v2SnapApplyServerVersions(st, st.version, d.applied, d.conflicts, sent);
    else { /* old server without an applied list: re-establish from it */
      if (!(await window.v2EstablishSnapshot(true))) st._recSnap = {};
    }
    st._recMeta = v2MetaSnapshot();
    st._persistLocal();
    if ((d.conflicts || []).length) {
      v2ShowConflictBar(d.conflicts);
      toast('برخی رکوردها را کاربر دیگری تازه تغییر داده؛ نسخه سرور اعمال شد و نسخه تو نگه داشته شد.');
    }
    renderAll();
    return true;
  } catch (e) { return false; }
};
window.v2StartRecPull = function () {
  if (window.__v2PullTimer) return;
  window.__v2PullTimer = setInterval(async function () {
    try {
      if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return;
      var r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token), {}, 6000);
      if (!r.ok) return;
      var d = await r.json();
      var recs = d.records || [];
      if (!recs.length) return;
      store._recSnap = store._recSnap || {};
      recs.forEach(function (it) {
        var data = it.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { data = null; } }
        v2ApplyRecordToGlobals(it.collection, data, !!it.deleted, it.id);
        var key = it.collection + ':' + it.id;
        if (it.deleted) delete store._recSnap[key];
        else if (data) store._recSnap[key] = { v: it.version, h: v2Hash(JSON.stringify(data)) };
      });
      if (typeof d.version === 'number') store.version = d.version;
      store._persistLocal(); renderAll();
    } catch (e) {}
  }, 30000);
};

/* --- pagination (25 rows per page) --- */
var v2Page = { tickets: 1 };
var V2_PAGE_SIZE = 25;
window.v2Paginate = function (key, arr) {
  var total = arr.length, pages = Math.max(1, Math.ceil(total / V2_PAGE_SIZE));
  if (v2Page[key] > pages) v2Page[key] = pages;
  if (v2Page[key] < 1) v2Page[key] = 1;
  var s = (v2Page[key] - 1) * V2_PAGE_SIZE;
  return arr.slice(s, s + V2_PAGE_SIZE);
};
window.v2RenderPager = function (el, key, total) {
  var old = el.querySelector('.v2-pager'); if (old) old.remove();
  var pages = Math.max(1, Math.ceil(total / V2_PAGE_SIZE));
  if (total <= V2_PAGE_SIZE) return;
  var d = document.createElement('div'); d.className = 'v2-pager';
  d.style.cssText = 'display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap';
  d.innerHTML = '<button class="btn btn-sm" data-pg="prev" type="button">‹ قبلی</button><span class="meta">صفحه ' + faNum(v2Page[key]) + ' از ' + faNum(pages) + ' — ' + faNum(total) + ' مورد</span><button class="btn btn-sm" data-pg="next" type="button">بعدی ›</button>';
  el.appendChild(d);
  d.querySelector('[data-pg="prev"]').onclick = function () { if (v2Page[key] > 1) { v2Page[key]--; renderTicketList(); } };
  d.querySelector('[data-pg="next"]').onclick = function () { if (v2Page[key] < pages) { v2Page[key]++; renderTicketList(); } };
};
window.v2InitArchiveToggle = function () {
  if (document.getElementById('v2ShowArchived')) return;
  var sel = document.getElementById('ticketStatusSel');
  if (!sel || !sel.parentNode) return;
  var lab = document.createElement('label');
  lab.style.cssText = 'display:inline-flex;gap:6px;align-items:center;margin-inline-start:10px';
  lab.innerHTML = '<input type="checkbox" id="v2ShowArchived"> نمایش بایگانی‌شده‌ها';
  sel.parentNode.appendChild(lab);
  document.getElementById('v2ShowArchived').onchange = function () { renderTickets(); };
};

/* --- server search (online) with local fallback --- */
window.renderGlobalSearch = function (q) {
  renderGlobalSearchLocal(q);
  try {
    if (store.mode !== 'network' || !store.online || !store.serverUrl || !admin.token) return;
    var nq = (q || '').trim(); if (nq.length < 2) return;
    store._fetch('/api/search?q=' + encodeURIComponent(nq) + '&token=' + encodeURIComponent(admin.token), {}, 5000)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.hits) return;
        var box = document.getElementById('globalSearchResults'); if (!box) return;
        var rows = d.hits.map(function (h) {
          return '<button type="button" class="gs-row" data-v2go="' + h.type + '" data-v2id="' + esc(h.id) + '"><b>' + esc(h.title) + '</b> <span class="meta">' + esc(h.sub || '') + '</span></button>';
        }).join('');
        if (rows) box.innerHTML = '<div class="gs-group"><div class="gs-head">نتایج سرور (' + faNum(d.count) + ')</div>' + rows + '</div>';
        box.style.display = '';
        box.querySelectorAll('[data-v2go]').forEach(function (b) {
          b.onclick = function () {
            box.style.display = '';
            box.style.display = 'none';
            var go = b.dataset.v2go, id = b.dataset.v2id;
            if (go === 'user') openUserDetail(id);
            else if (go === 'ticket') openTicketDetail(id);
            else if (go === 'delivery') openDelivDetail(id);
            else if (go === 'server') openServerDetail(id);
            else if (go === 'netEquip') { showView('netequip'); setTimeout(function () { openNetEqForm(id); }, 60); }
            else if (go === 'entry') { var e = (entries || []).find(function (x) { return x.id === id; }); if (e) openSolution(e.code || id); }
          };
        });
      }).catch(function () {});
  } catch (e) {}
};

/* --- SSO login with an AD account --- */
window.v2SsoLogin = function (label, fn) {
  openAdminDlg('ورود با حساب سازمانی (AD)',
    '<p class="meta">با نام کاربری و رمز اکتیو دایرکتوری سازمان وارد شو. اگر AD در دسترس نباشد، به رمز محلی برمی‌گردی.</p><label>نام کاربری AD</label><input id="v2SsoUser" dir="ltr" style="text-align:left" autocomplete="username"><label>رمز AD</label><input id="v2SsoPw" type="password" dir="ltr" style="text-align:left" autocomplete="current-password"><p class="err" id="adminErr"></p>',
    '<button class="btn" id="v2SsoOk">ورود سازمانی</button><button class="btn ghost" id="v2SsoCancel">انصراف</button>');
  document.getElementById('v2SsoCancel').onclick = closeAdminDlg;
  document.getElementById('v2SsoOk').onclick = async function () {
    var u = document.getElementById('v2SsoUser').value.trim(), p = document.getElementById('v2SsoPw').value, err = document.getElementById('adminErr');
    if (!u || !p) { err.textContent = 'نام کاربری و رمز AD را بنویس.'; return; }
    err.textContent = 'در حال بررسی…';
    try {
      var r = await store._fetch('/api/admin/verify-ad', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }, 8000);
      var d = await r.json().catch(function () { return {}; });
      if (d.ok && d.token) {
        closeAdminDlg();
        admin.unlock('op', d.name || u, d.token);
        var pp = admin._pending; admin._pending = null;
        if (pp && pp.fn) pp.fn();
        toast('با حساب سازمانی وارد شدی.');
        return;
      }
      if (d.fallback) { err.textContent = 'AD در دسترس نیست — با رمز محلی وارد شو.'; return; }
      err.textContent = d.messageFa || d.error || 'ورود سازمانی ناموفق بود.';
    } catch (e) { err.textContent = 'سرور در دسترس نیست.'; }
  };
};

/* --- supervisor panels: server status, retention, AD management --- */
window.v2RenderAdminPanels = function () {
  var host = document.getElementById('adminSettings'); if (!host) return;
  var old = document.getElementById('v2AdminPanels'); if (old) old.remove();
  if (admin.level !== 'sup') return;
  var wrap = document.createElement('div'); wrap.id = 'v2AdminPanels';
  wrap.innerHTML =
    '<div class="admin-sec"><h3>وضعیت سرور و پایش</h3><div id="v2StatusBox"><p class="meta">در حال بارگذاری…</p></div><div class="row"><button class="btn btn-sm" id="v2StatusRefresh" type="button">به‌روزرسانی</button><button class="btn btn-sm" id="v2BackupNow" type="button">پشتیبان فوری</button></div></div>' +
    '<div class="admin-sec"><h3>سیاست نگهداری داده</h3><div class="row"><label>بایگانی تیکت‌های بسته پس از (روز)<input id="v2RetArchive" type="number" min="30" style="width:90px"></label><label>حذف قطعی سطل پس از (روز)<input id="v2RetPurge" type="number" min="7" style="width:90px"></label><label>نگه‌داشتن پشتیبان‌ها (تعداد)<input id="v2RetKeep" type="number" min="7" style="width:90px"></label><button class="btn btn-sm" id="v2RetSave" type="button">ثبت سیاست</button></div><p class="meta">تیکت‌های بسته قدیمی‌تر از این آستانه به‌صورت خودکار بایگانی می‌شوند؛ رکوردهای سطل قدیمی‌تر حذف قطعی می‌شوند.</p></div>' +
    '<div class="admin-sec"><h3>دانلود نسخه دسکتاپ</h3><div class="row"><input id="v2DeskUrl" dir="ltr" style="flex:1;text-align:left" placeholder="لینک دانلود (https://…) — پیش‌فرض: لینک درایو زیپ تحویلی"><button class="btn btn-sm" id="v2DeskSave" type="button">ثبت لینک</button></div><p class="meta" id="v2DeskNote">اگر فایل desktop.zip کنار kb-server.exe باشد، دانلود مستقیم از همان سرور انجام می‌شود و این لینک لازم نیست.</p></div>' +
    '<div class="admin-sec"><h3>مدیریت اکتیو دایرکتوری</h3>' +
    '<div class="row"><input id="v2AdQ" placeholder="جست‌وجوی کاربر در AD (نام یا نام کاربری)" style="flex:1"><button class="btn btn-sm" id="v2AdSearch" type="button">جست‌وجو</button><button class="btn btn-sm ghost" id="v2AdAudit" type="button">لاگ حسابرسی AD</button><button class="btn btn-sm ghost" id="v2AdReview" type="button">بازبینی دسترسی</button></div>' +
    '<div id="v2AdResults"></div>' +
    '<h4 style="margin:14px 0 6px">ساخت کاربر تازه در AD</h4><div class="row" style="flex-wrap:wrap"><input id="v2AdCn" placeholder="نام کامل (CN)"><input id="v2AdGiven" placeholder="نام"><input id="v2AdSn" placeholder="نام خانوادگی"><input id="v2AdSam" placeholder="نام کاربری (sAMAccountName)" dir="ltr"><input id="v2AdOu" placeholder="OU (مثل OU=People,DC=shahrdari,DC=local)" dir="ltr" style="flex:1;min-width:260px"><input id="v2AdOffice" placeholder="Office"><input id="v2AdMail" placeholder="ایمیل" dir="ltr"><input id="v2AdAblagh" placeholder="شماره ابلاغ" style="flex:1;min-width:180px"></div><div class="row"><button class="btn btn-sm" id="v2AdCreate" type="button">ساخت کاربر در AD</button></div>' +
    '<h4 style="margin:14px 0 6px">عملیات دسته‌ای</h4><p class="meta">هر خط یک DN؛ عملیات روی همه ردیف‌ها اجرا می‌شود (حداکثر ۵۰).</p><textarea id="v2AdBatchDns" rows="3" dir="ltr" style="width:100%;text-align:left" placeholder="CN=...,OU=People,DC=shahrdari,DC=local"></textarea><div class="row"><select id="v2AdBatchOp"><option value="disable">غیرفعال‌کردن</option><option value="enable">فعال‌کردن</option><option value="unlock">آنلاک</option><option value="set-office">تغییر Office</option></select><input id="v2AdBatchOffice" placeholder="Office تازه (برای تغییر Office)"><input id="v2AdBatchAblagh" placeholder="شماره ابلاغ"><button class="btn btn-sm" id="v2AdBatchGo" type="button">اجرای دسته‌ای</button></div>' +
    '<div id="v2AdMsg"></div></div>';
  host.appendChild(wrap);
  var msg = function (t) { var m = document.getElementById('v2AdMsg'); if (m) m.innerHTML = '<p class="meta">' + esc(t) + '</p>'; };
  var adErr = function (d) { return (d && (d.messageFa || d.error)) || 'خطای نامشخص'; };
  var adHint = function (d) { return d && d.hintFa ? ' — ' + d.hintFa : ''; };
  /* status */
  var loadStatus = async function () {
    var box = document.getElementById('v2StatusBox'); if (!box) return;
    try {
      var r = await store._fetch('/api/admin/metrics?token=' + encodeURIComponent(admin.token), {}, 5000);
      var d = await r.json();
      var a = await store._fetch('/api/admin/audit?token=' + encodeURIComponent(admin.token) + '&limit=1', {}, 5000);
      var ad = await a.json().catch(function () { return {}; });
      var lastB = d.lastBackup ? new Date(d.lastBackup) : null;
      var ageH = lastB ? Math.round((Date.now() - lastB.getTime()) / 3600000) : null;
      box.innerHTML = '<dl class="kv"><dt>درخواست‌ها</dt><dd>' + faNum(d.requests || 0) + '</dd><dt>ورود ناموفق</dt><dd>' + faNum(d.authFails || 0) + '</dd><dt>تعارض 409</dt><dd>' + faNum(d.conflicts409 || 0) + '</dd><dt>کوئری کند (&gt;۵۰۰ms)</dt><dd>' + faNum(d.slowReqs || 0) + '</dd><dt>آخرین پشتیبان</dt><dd>' + (lastB ? esc(lastB.toLocaleString('fa-IR')) + (ageH > 24 ? ' — <b style="color:#b00">پشتیبان قدیمی است!</b>' : '') : 'هنوز پشتیبان گرفته نشده') + '</dd><dt>زنجیره لاگ حسابرسی</dt><dd>' + (ad.chainOk === false ? '<b style="color:#b00">خراب است!</b>' : 'سالم') + '</dd></dl>';
    } catch (e) { box.innerHTML = '<p class="meta">سرور در دسترس نیست.</p>'; }
  };
  document.getElementById('v2StatusRefresh').onclick = loadStatus;
  document.getElementById('v2BackupNow').onclick = async function () {
    try {
      var r = await store._fetch('/api/admin/backup', { method: 'POST', body: JSON.stringify({ token: admin.token }) }, 10000);
      var d = await r.json().catch(function () { return {}; });
      toast(d.ok ? 'پشتیبان رمزنگاری‌شده گرفته شد.' : 'پشتیبان ناموفق بود.');
      loadStatus();
    } catch (e) { toast('سرور در دسترس نیست.'); }
  };
  loadStatus();
  /* retention */
  (async function () {
    try {
      var r = await store._fetch('/api/admin/retention?token=' + encodeURIComponent(admin.token), {}, 5000);
      var d = await r.json();
      if (d.ok) {
        document.getElementById('v2RetArchive').value = d.archiveAfterDays;
        document.getElementById('v2RetPurge').value = d.purgeTrashAfterDays;
        document.getElementById('v2RetKeep').value = d.backupKeep;
      }
    } catch (e) {}
  })();
  document.getElementById('v2RetSave').onclick = async function () {
    try {
      var r = await store._fetch('/api/admin/retention', { method: 'POST', body: JSON.stringify({ token: admin.token, archiveAfterDays: +document.getElementById('v2RetArchive').value || 180, purgeTrashAfterDays: +document.getElementById('v2RetPurge').value || 30, backupKeep: +document.getElementById('v2RetKeep').value || 30 }) }, 5000);
      var d = await r.json().catch(function () { return {}; });
      toast(d.ok ? 'سیاست نگهداری ثبت شد.' : 'ثبت نشد.');
    } catch (e) { toast('سرور در دسترس نیست.'); }
  };
  /* desktop download link (supervisor sets the external link; a local
     desktop.zip next to the exe takes precedence and needs no link) */
  (async function () {
    try {
      var r = await store._fetch('/api/admin/desktop-link?token=' + encodeURIComponent(admin.token), {}, 5000);
      var d = await r.json();
      if (d.ok) {
        document.getElementById('v2DeskUrl').value = d.url || '';
        if (d.local) document.getElementById('v2DeskNote').textContent = 'بسته دسکتاپ کنار سرور هست و مستقیم از همین سرور دانلود می‌شود.';
      }
    } catch (e) {}
  })();
  document.getElementById('v2DeskSave').onclick = async function () {
    try {
      var r = await store._fetch('/api/admin/desktop-link', { method: 'POST', body: JSON.stringify({ token: admin.token, url: document.getElementById('v2DeskUrl').value.trim() }) }, 5000);
      var d = await r.json().catch(function () { return {}; });
      toast(d.ok ? 'لینک دانلود ثبت شد.' : 'ثبت نشد — لینک باید با http:// یا https:// شروع شود.');
    } catch (e) { toast('سرور در دسترس نیست.'); }
  };
  /* AD search + row actions */
  var renderAdUsers = function (list) {
    var box = document.getElementById('v2AdResults'); if (!box) return;
    if (!list.length) { box.innerHTML = '<p class="meta">کاربری پیدا نشد.</p>'; return; }
    box.innerHTML = '<table class="table"><thead><tr><th>نام</th><th>نام کاربری</th><th>Office</th><th>OU</th><th>اقدامات</th></tr></thead><tbody>' + list.map(function (u) {
      return '<tr><td>' + esc(u.cn || '') + '</td><td dir="ltr">' + esc(u.sam || u.uid || '') + '</td><td>' + esc(u.office || '—') + '</td><td dir="ltr" style="text-align:left">' + esc(u.ou || '') + '</td><td><span class="mini-act"><button type="button" class="btn btn-sm" data-v2ad="toggle" data-dn="' + esc(u.dn) + '" data-dis="' + (u.disabled ? '1' : '0') + '">' + (u.disabled ? 'فعال‌کردن' : 'غیرفعال‌کردن') + '</button><button type="button" class="btn btn-sm" data-v2ad="unlock" data-dn="' + esc(u.dn) + '">آنلاک</button><button type="button" class="btn btn-sm" data-v2ad="reset" data-dn="' + esc(u.dn) + '">ریست رمز</button><button type="button" class="btn btn-sm" data-v2ad="groups" data-dn="' + esc(u.dn) + '">گروه‌ها</button></span></td></tr>';
    }).join('') + '</tbody></table>';
    box.querySelectorAll('[data-v2ad]').forEach(function (b) {
      b.onclick = async function () {
        var dn = b.dataset.dn, act = b.dataset.v2ad;
        var ablagh = prompt('شماره ابلاغ برای این عملیات (الزامی):');
        if (act !== 'groups' && (!ablagh || !ablagh.trim())) { msg('ابلاغ الزامی است.'); return; }
        try {
          var url = act === 'toggle' ? '/api/ad/user/set-enabled' : act === 'unlock' ? '/api/ad/user/unlock' : act === 'reset' ? '/api/ad/user/reset-password' : '/api/ad/user/groups';
          var body = { token: admin.token, dn: dn, ablaghRef: ablagh || '' };
          if (act === 'toggle') body.enabled = b.dataset.dis === '1';
          var r = await store._fetch(url, { method: 'POST', body: JSON.stringify(body) }, 8000);
          var d = await r.json().catch(function () { return {}; });
          if (d.ok) {
            if (act === 'reset' && d.tempPassword) { v2ShowTempOnce('رمز موقت کاربر', d.tempPassword); msg('رمز ریست شد؛ رمز موقت فقط یک بار نشان داده شد.'); }
            else if (act === 'groups') { msg('گروه‌ها: ' + (d.groups || []).map(function (g) { return g.cn; }).join('، ') || 'بدون گروه'); }
            else { msg('انجام شد.'); document.getElementById('v2AdSearch').click(); }
          } else msg('ناموفق: ' + adErr(d) + adHint(d));
        } catch (e) { msg('سرور در دسترس نیست.'); }
      };
    });
  };
  document.getElementById('v2AdSearch').onclick = async function () {
    var q = document.getElementById('v2AdQ').value.trim();
    if (!q) { msg('عبارت جست‌وجو را بنویس.'); return; }
    try {
      var r = await store._fetch('/api/ad/users/search', { method: 'POST', body: JSON.stringify({ token: admin.token, query: q }) }, 8000);
      var d = await r.json().catch(function () { return {}; });
      if (d.ok) renderAdUsers(d.users || []);
      else msg('ناموفق: ' + adErr(d) + adHint(d));
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
  document.getElementById('v2AdAudit').onclick = async function () {
    try {
      var r = await store._fetch('/api/ad/audit?token=' + encodeURIComponent(admin.token), {}, 8000);
      var d = await r.json().catch(function () { return {}; });
      var rows = d.rows || [];
      document.getElementById('v2AdResults').innerHTML = rows.length ? '<table class="table"><thead><tr><th>زمان</th><th>عامل</th><th>عملیات</th><th>جزئیات</th></tr></thead><tbody>' + rows.slice(0, 50).map(function (x) { return '<tr><td>' + esc(x.ts || '') + '</td><td>' + esc(x.actor || '') + '</td><td>' + esc(x.action || '') + '</td><td>' + esc(x.detail || '') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="meta">لاگی نیست.</p>';
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
  document.getElementById('v2AdReview').onclick = async function () {
    try {
      var r = await store._fetch('/api/ad/access-review', { method: 'POST', body: JSON.stringify({ token: admin.token }) }, 8000);
      var d = await r.json().catch(function () { return {}; });
      var rows = d.results || [];
      document.getElementById('v2AdResults').innerHTML = rows.length ? '<table class="table"><thead><tr><th>نام</th><th>نام کاربری</th><th>وضعیت در AD</th></tr></thead><tbody>' + rows.map(function (x) { return '<tr><td>' + esc(x.name || '') + '</td><td dir="ltr">' + esc(x.username || '') + '</td><td>' + esc(x.status || '') + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="meta">نتیجه‌ای نیست.</p>';
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
  document.getElementById('v2AdCreate').onclick = async function () {
    var ablagh = document.getElementById('v2AdAblagh').value.trim();
    var cn = document.getElementById('v2AdCn').value.trim(), sam = document.getElementById('v2AdSam').value.trim(), ou = document.getElementById('v2AdOu').value.trim();
    if (!cn || !sam || !ou || !ablagh) { msg('نام کامل، نام کاربری، OU و شماره ابلاغ الزامی‌اند.'); return; }
    try {
      var r = await store._fetch('/api/ad/user/create', { method: 'POST', body: JSON.stringify({ token: admin.token, cn: cn, givenName: document.getElementById('v2AdGiven').value.trim(), sn: document.getElementById('v2AdSn').value.trim(), samAccountName: sam, ou: ou, office: document.getElementById('v2AdOffice').value.trim(), mail: document.getElementById('v2AdMail').value.trim(), ablaghRef: ablagh }) }, 8000);
      var d = await r.json().catch(function () { return {}; });
      if (d.ok) { v2ShowTempOnce('رمز موقت کاربر تازه «' + cn + '»', d.tempPassword || ''); msg('کاربر ساخته شد: ' + d.dn); }
      else msg('ناموفق: ' + adErr(d) + adHint(d));
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
  document.getElementById('v2AdBatchGo').onclick = async function () {
    var dns = document.getElementById('v2AdBatchDns').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    var op = document.getElementById('v2AdBatchOp').value, ablagh = document.getElementById('v2AdBatchAblagh').value.trim();
    if (!dns.length || !ablagh) { msg('حداقل یک DN و شماره ابلاغ لازم است.'); return; }
    if (dns.length > 50) { msg('حداکثر ۵۰ عملیات در هر دسته.'); return; }
    try {
      var ops = dns.map(function (dn) { var o = { op: op, dn: dn }; if (op === 'set-office') o.office = document.getElementById('v2AdBatchOffice').value.trim(); return o; });
      var r = await store._fetch('/api/ad/users/batch', { method: 'POST', body: JSON.stringify({ token: admin.token, ablaghRef: ablagh, operations: ops }) }, 15000);
      var d = await r.json().catch(function () { return {}; });
      if (d.ok) msg('دسته‌ای انجام شد: ' + d.applied + ' از ' + d.total + ' موفق.' + ((d.failures || []).map(function (f) { return ' ' + f.dn + ': ' + (f.messageFa || f.error || ''); }).join('')));
      else msg('ناموفق: ' + adErr(d) + adHint(d));
    } catch (e) { msg('سرور در دسترس نیست.'); }
  };
};

/* --- desktop download link in the sidebar (web mode only) --- */
window.v2WireDesktopLink = function () {
  if (document.getElementById('v2DeskDl')) return;
  var btn = document.getElementById('serverBtn'); if (!btn || !btn.parentNode) return;
  var a = document.createElement('a');
  a.id = 'v2DeskDl'; a.className = 'side-foot-btn'; a.style.display = 'none';
  a.textContent = 'دانلود نسخه دسکتاپ'; a.target = '_blank'; a.rel = 'noopener';
  btn.parentNode.insertBefore(a, btn.nextSibling);
  var base = '';
  try { base = (typeof store !== 'undefined' && store._base) ? store._base() : ''; } catch (e) {}
  var apiUrl = base ? base + '/api/desktop-link' : ((location.protocol || '').indexOf('http') === 0 ? location.origin + '/api/desktop-link' : '');
  if (!apiUrl) return;
  fetch(apiUrl).then(function (r) { return r.json(); }).then(function (d) {
    if (d && d.ok && (d.local || d.url)) {
      a.href = d.local ? (base || location.origin) + '/download/desktop' : d.url;
      a.style.display = '';
    }
  }).catch(function () {});
};
setTimeout(window.v2WireDesktopLink, 1500);
setTimeout(window.v2WireDesktopLink, 5000);

/* --- login gate (v2): nothing is shown before login --- */
/* On open, the app asks for username+password immediately and hides the
   whole shell (header/sidebar/content/footer, via body.v2-locked) until
   someone logs in. The old guest mode (browse/search without a password)
   is closed in v2. After login, views render per the user's role and
   capabilities (the app's existing canCap / role gating). Locking again
   (idle timeout or manual lock) re-opens the gate. The desktop-download
   link may stay on the login screen: it shows no data. */
window.v2BootGate = async function () {
  try {
    if (typeof admin === 'undefined' || admin.level !== 'none') return;
    document.body.classList.add('v2-locked');
    if (!admin._v2GateWrapped) {
      admin._v2GateWrapped = true;
      var _unlock = admin.unlock.bind(admin);
      admin.unlock = function (level, actorName, token, opts) {
        _unlock(level, actorName, token, opts);
        document.body.classList.remove('v2-locked');
        try { renderAll(); } catch (e) {}
        if (admin.level === 'sup') { try { showView('home'); } catch (e) {} }
      };
      var _lock = admin.lock.bind(admin);
      admin.lock = function () {
        _lock();
        document.body.classList.add('v2-locked');
        var d0 = document.getElementById('adminDlg');
        if (d0 && d0.open && document.getElementById('adminUser')) return; /* already at a login dialog */
        window.v2BootGate();
      };
    }
    var dlg = document.getElementById('adminDlg');
    /* A login dialog is already open — leave it; the gate is satisfied. */
    if (dlg && dlg.open && document.getElementById('adminUser')) return;
    /* Any other open dialog may show data — close it first. */
    document.querySelectorAll('dialog[open]').forEach(function (d) { try { d.close(); } catch (e) {} });
    var hasSup = false;
    try { hasSup = admin.hasSup(); } catch (e) {}
    if (!hasSup) {
      try { var st = await admin.serverStatus(); if (st && st.hasSup) hasSup = true; } catch (e) {}
    }
    /* A login dialog may have opened while the status check was in flight
       (e.g. requireAdmin from a test driver) — do not stomp it. */
    var dlg2 = document.getElementById('adminDlg');
    if (dlg2 && dlg2.open && document.getElementById('adminUser')) return;
    if (!hasSup) {
      /* Fresh install: set the supervisor password first, show the recovery
         code once, then unlock. */
      setupSupervisorPassword(function (code, token) {
        showCodesScreen({ sup: code }, function () { admin.unlock('sup', 'سرپرست', token); });
      });
      var c0 = document.getElementById('adminCancel');
      if (c0) c0.style.display = 'none';
      return;
    }
    openLoginDialog('ورود به سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای', null, 'op');
    var c = document.getElementById('adminCancel');
    if (c) c.style.display = 'none';
    /* Desktop download on the login screen (shows no data). */
    var body = document.getElementById('adminDlgBody');
    if (body && !document.getElementById('v2GateDlRow')) {
      var p = document.createElement('p');
      p.className = 'hint'; p.id = 'v2GateDlRow'; p.style.marginTop = '10px';
      p.innerHTML = 'نسخه دسکتاپ (ویندوز): <a href="#" id="v2GateDl">دانلود</a>';
      body.appendChild(p);
      document.getElementById('v2GateDl').onclick = function (ev) {
        ev.preventDefault();
        var base = '';
        try { base = (typeof store !== 'undefined' && store._base) ? store._base() : ''; } catch (e) {}
        var apiUrl = base ? base + '/api/desktop-link' : ((location.protocol || '').indexOf('http') === 0 ? location.origin + '/api/desktop-link' : '');
        if (!apiUrl) { p.style.display = 'none'; return; }
        fetch(apiUrl).then(function (r) { return r.json(); }).then(function (d) {
          if (d && d.ok && d.local) location.href = (base || location.origin) + '/download/desktop';
          else if (d && d.ok && d.url) window.open(d.url, '_blank');
          else p.style.display = 'none';
        }).catch(function () { p.style.display = 'none'; });
      };
    }
  } catch (e) { /* the gate must never break boot */ }
};

/* refreshAdminSettings wrapper: original (renamed) + v2 panels */
window.refreshAdminSettings = function () {
  refreshAdminSettingsV1();
  v2RenderAdminPanels();
};

/* Expose the names the patched main script calls as bare globals. */
window.v2Page = v2Page;
window.v2SnapshotFromGlobals = v2SnapshotFromGlobals;
window.v2MetaSnapshot = v2MetaSnapshot;
window.V2_PAGE_SIZE = V2_PAGE_SIZE;

})();
