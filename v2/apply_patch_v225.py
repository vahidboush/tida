#!/usr/bin/env python3
"""apply_patch_v225.py — v2.25 (9 items: 12, 13, 14, 16, 17, 18, 19, 20 + 21 in the roster script).

Anchor-based, idempotent, fail-loud. Re-running must print SKIP for every
already-applied rep (second run: zero OKs). Run from ~/workspace/kb-app/v2:
    python3 apply_patch_v225.py
Then: go build (linux+windows) + python3 build_v2.py + battery.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
TPL = ROOT / 'work' / 'template-v2.html'
MAIN_GO = ROOT / 'work' / 'main.go'
BUILD = ROOT / 'build_v2.py'
GO_TEST = ROOT / 'work' / 'webserver_v221_test.go'
RUNV2 = ROOT / 'run-v2.sh'
DRIVER = ROOT / 'driver'

OK = 0


def rep(path, old, new, count=1, tag=''):
    """Replace `old` with `new` in path. SKIP if already applied (the new text
    is present). NOTE: for append-style reps the new text CONTAINS the old
    anchor, so the SKIP test must be `new in t` alone — testing
    `old not in t` re-applies and duplicates the block (v2.25 lesson)."""
    global OK
    t = path.read_text(encoding='utf-8')
    if new in t:
        print(f'SKIP {path.name} {tag}')
        return
    n = t.count(old)
    assert n == count, f'{path.name} {tag}: expected {count} x {old[:70]!r}, found {n}'
    path.write_text(t.replace(old, new), encoding='utf-8')
    OK += 1
    print(f'OK   {path.name} {tag}')


# ================= version bump 2.24 -> 2.25 =================
rep(TPL, "<div class=\"side-ver\">v2.24 • شبکه‌ای</div>",
    "<div class=\"side-ver\">v2.25 • شبکه‌ای</div>", tag='bump side-ver')
rep(TPL, "const APP_VERSION = '2.24';", "const APP_VERSION = '2.25';",
    tag='bump APP_VERSION')
rep(MAIN_GO, 'const appVersion = "2.24"', 'const appVersion = "2.25"',
    tag='bump main.go')
rep(GO_TEST, 'if got.AppVersion != "2.24" {',
    'if got.AppVersion != "2.25" {', tag='bump go test')
rep(GO_TEST, 't.Fatalf("health appVersion: want 2.24, got %q", got.AppVersion)',
    't.Fatalf("health appVersion: want 2.25, got %q", got.AppVersion)',
    tag='bump go test msg')
rep(BUILD, "assert 'v2.24 • شبکه‌ای' in tpl  # v2.24",
    "assert 'v2.25 • شبکه‌ای' in tpl  # v2.25", tag='bump build_v2 assert 1')
rep(BUILD, """assert "const APP_VERSION = '2.24';" in tpl  # v2.24 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).""",
    """assert "const APP_VERSION = '2.25';" in tpl  # v2.25 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).""",
    tag='bump build_v2 assert 2')
rep(TPL, "شهرداری اراک — v2.24 • <span id=\"footStats\"></span>",
    "شهرداری اراک — v2.25 • <span id=\"footStats\"></span>", tag='bump footer')

# ================= item 12 — bug 6: pull advances store.version even with no records ====
# Both pulls (5s interval + one-off aiPullNow) share the shape:
#   var recs = d.records || []; if (!recs.length) return; ...apply...; if (typeof d.version === 'number') store.version = d.version;
PULL_OLD = """      var recs = d.records || [];
      if (!recs.length) return;"""
PULL_NEW = """      var recs = d.records || [];
      /* v2.25-BUG6: advance the version even when no records arrive — a
         change for another role bumps the server version without sending
         this client a record; leaving store.version stale makes the next
         whole-state save 409. (recs empty means nothing was missed: the
         server returns every record newer than our version.) */
      if (typeof d.version === 'number') store.version = d.version;
      if (!recs.length) return;"""
rep(TPL, PULL_OLD, PULL_NEW, count=1, tag='bug6 interval pull')
PULL2_OLD = """    const recs = d.records || [];
    if (!recs.length) return;"""
PULL2_NEW = """    const recs = d.records || [];
    /* v2.25-BUG6: same as the 5s pull — advance the version even with no records. */
    if (typeof d.version === 'number') store.version = d.version;
    if (!recs.length) return;"""
rep(TPL, PULL2_OLD, PULL2_NEW, count=1, tag='bug6 one-off pull')

# ================= item 18 (M1) — establish must not advance the version ====
# v2EstablishSnapshot sets store.version from d.version without applying the
# records to globals — the next record save then diffs stale globals against
# the fresh snapshot and silently reverts the other user's change on the
# server (probe-v225-bug8c: M1 REVERT). The version only advances when the
# data it describes has been applied (pull / init / save response).
rep(TPL, """    store._recSnapFull = true; /* v2.9 (V29-18): snapshot established from since=0 — complete. Pulls only add newer records and must never set this. */
    store._recMeta = v2MetaSnapshot();
    if (typeof d.version === 'number') store.version = d.version;
    return true;""",
    """    store._recSnapFull = true; /* v2.9 (V29-18): snapshot established from since=0 — complete. Pulls only add newer records and must never set this. */
    store._recMeta = v2MetaSnapshot();
    /* v2.25-BUG8-M1: do NOT advance store.version here — establish only
       learns what the server has; it does not apply the records to globals.
       Advancing the version made the next record save diff stale globals
       against this fresh snapshot and silently revert the other user's
       change on the server. The version advances only where data is applied
       (pull / init / save response). */
    return true;""", tag='bug8-M1 establish')

# v2RecDiff gains an optional snapshot override so the save diffs against the
# snapshot taken BEFORE establish (see v2RecordSave below).
rep(TPL, """function v2RecDiff(store) {
  var snap = store._recSnap || {}, items = [], needWhole = false, meta = v2MetaSnapshot(), oldMeta = store._recMeta || {};""",
    """function v2RecDiff(store, snapOverride) {
  /* v2.25-BUG8-M1: snapOverride lets the save diff against the snapshot
     taken BEFORE v2EstablishSnapshot refreshes it (see v2RecordSave). */
  var snap = (snapOverride && snapOverride.snap) || store._recSnap || {}, items = [], needWhole = false, meta = v2MetaSnapshot(), oldMeta = (snapOverride && snapOverride.meta) || store._recMeta || {};""",
    tag='bug8-M1 recdiff override')
rep(TPL, """  var snapSeen = store._recSnapSeen || {};""",
    """  var snapSeen = (snapOverride && snapOverride.seen) || store._recSnapSeen || {};""",
    tag='bug8-M1 recdiff seen')

# v2RecordSave: capture the old snapshot BEFORE establish, diff against it.
rep(TPL, """  if (!st._recSnapFull) {
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
  }
  var diff = v2RecDiff(st);""",
    """  /* v2.25-BUG8-M1: capture the snapshot BEFORE establish refreshes it,
     and diff the local edits against THAT snapshot. A record the user did
     not touch but the server changed is not in the diff (the pull brings
     it); a record the user touched while the server also changed it gets
     its OLD baseVersion, so the server answers 409 (server wins + stash +
     banner) instead of the save silently reverting it. */
  var diffSnap = null;
  if (!st._recSnapFull) {
    diffSnap = { snap: st._recSnap || {}, meta: st._recMeta || {}, seen: st._recSnapSeen || {} };
    var established = await window.v2EstablishSnapshot(true);
    if (!established) return false; /* fall back to whole-state below */
  }
  var diff = v2RecDiff(st, diffSnap);""",
    tag='bug8-M1 recordSave')


# ================= item 18 (re-auth) — transparent re-auth on 401 in _fetch ====
rep(TPL, """const store = {""",
    """/* v2.25-BUG8-REAUTH: transparent re-auth after a 401 (see store._fetch).
   The server revokes EVERY session token when a password changes
   (SEC-AUDIT-H5, main.go) — including the sessions of other logged-in users
   and the changer themself. Without this, a live session goes comatose:
   pulls 401 silently, saves 401, yet the UI still shows «logged in».
   The stored salted hash IS what /api/admin/verify(-operator) compares, so
   no plaintext password is needed — or stored — for the re-auth. SSO /
   Kerberos sessions carry no stored hash and fall through to the manual
   login prompt (existing behaviour). Single-flight + a 60s cooldown on
   failure, so a dead hash can never hammer the 10/min auth limiter. */
window.v2ReauthOnce = async function () {
  if (typeof admin === 'undefined' || !admin.level || admin.level === 'none') return false;
  if (admin._reauthPromise) return admin._reauthPromise;
  admin._reauthPromise = (async () => {
    try {
      if (typeof store === 'undefined' || !store.online || !store.serverUrl) return false;
      let r = null, d = null;
      if (admin.level === 'sup' && admin.sup && admin.sup.hash) {
        r = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: admin.sup.hash }) }, 4000);
      } else if (admin.level === 'op' && admin.accountId) {
        const entry = (admin.roster || []).find(x => x.id === admin.accountId);
        if (!entry || !entry.hash) return false;
        r = await store._fetch('/api/admin/verify-operator', { method: 'POST', body: JSON.stringify({ adminId: admin.accountId, hash: entry.hash }) }, 4000);
      } else return false;
      if (!r || !r.ok) return false;
      d = await r.json().catch(() => ({}));
      if (!d.token) return false;
      admin.token = d.token;
      try { admin._reauthNotBefore = 0; } catch (e) {}
      return true;
    } catch (e) { return false; } finally { admin._reauthPromise = null; }
  })();
  return admin._reauthPromise;
};

const store = {""", tag='bug8 reauth helper')
rep(TPL, """      const headers = Object.assign({ 'Content-Type': 'application/json' }, (opts && opts.headers) || {});
      if (tok) headers['X-KB-Token'] = tok;
      return await fetch(this._base() + p, Object.assign({ signal: ctrl.signal }, opts || {}, { headers }));""",
    """      const headers = Object.assign({ 'Content-Type': 'application/json' }, (opts && opts.headers) || {});
      if (tok) headers['X-KB-Token'] = tok;
      const doReq = (token) => {
        const h = Object.assign({}, headers);
        if (token) h['X-KB-Token'] = token; else delete h['X-KB-Token'];
        return fetch(this._base() + p, Object.assign({ signal: ctrl.signal }, opts || {}, { headers: h }));
      };
      let r = await doReq(tok);
      /* v2.25-BUG8-REAUTH: a revoked token (password changed elsewhere) must
         heal itself: one transparent re-auth with the stored hash, then a
         single retry with the fresh token. Calls without a token (the login
         verify calls themselves) never enter this branch. */
      if (r.status === 401 && tok && typeof admin !== 'undefined' && admin.level && admin.level !== 'none'
          && (!admin._reauthNotBefore || Date.now() >= admin._reauthNotBefore)
          && typeof window.v2ReauthOnce === 'function') {
        let ok = false;
        try { ok = await window.v2ReauthOnce(); } catch (e) { ok = false; }
        if (ok && admin.token && admin.token !== tok) { try { r = await doReq(admin.token); } catch (e) {} }
        else if (!ok) { try { admin._reauthNotBefore = Date.now() + 60000; } catch (e) {} }
      }
      return r;""", tag='bug8 reauth in _fetch')
rep(TPL, """  unlock(level, actorName, token, opts) {
    this.level = level; this.token = token || null; this.tries = 0;""",
    """  unlock(level, actorName, token, opts) {
    this.level = level; this.token = token || null; this.tries = 0;
    /* v2.25-BUG8-REAUTH: a manual login clears the re-auth cooldown. */
    this._reauthNotBefore = 0; this._reauthPromise = null;""",
    tag='bug8 reauth clear on unlock')
rep(TPL, """    this.level = 'none'; this.token = null; this._pending = null;""",
    """    this.level = 'none'; this.token = null; this._pending = null;
    this._reauthNotBefore = 0; this._reauthPromise = null; /* v2.25-BUG8-REAUTH */""",
    tag='bug8 reauth clear on lock')

# ================= item 17 — bug 7: close the login dialog right after unlock ====
rep(TPL, """      if (r.ok) {
        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });
        /*CACHE-ENC-v2.4.3: derive the cache key from the password and unlock
          the encrypted local cache, then re-sync from the server (store.init
          also pulls the roster with the token — see syncWithServer). */
        await kbCache.deriveAndSet(pw);
        await kbCache.unlockCache();
        if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }
        closeAdminDlg();
        runPending();""",
    """      if (r.ok) {
        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });
        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }
        /* v2.25-BUG7: close the dialog right after unlock — derive /
           unlockCache / re-sync are slow and must not hold the dialog open.
           They continue in the background (same order); a background init
           failure toasts instead of bringing the dialog back. */
        closeAdminDlg();
        (async () => {
          try { await kbCache.deriveAndSet(pw); } catch (e) {}
          try { await kbCache.unlockCache(); } catch (e) {}
          if (store.online && store.serverUrl) { try { await store.init(); } catch (e) { toast('همگام‌سازی بعد از ورود ناموفق بود؛ داده محلی نمایش داده می‌شود.'); } }
          runPending();
        })();""", tag='bug7 supervisor branch')
rep(TPL, """    } else if (r.ok) {
      const role = roleById(who.roleId || 'role-op');
      admin.unlock(role ? role.level : 'op', r.name, r.token || null, { roleId: who.roleId || 'role-op', username: who.username || who.name, scopes: who.scopes || [], accountId: who.id });
      /*CACHE-ENC-v2.4.3: derive the cache key and unlock the encrypted cache. */
      await kbCache.deriveAndSet(pw);
      await kbCache.unlockCache();
      if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
      if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }
      closeAdminDlg();
      if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks'); /* item 12.2: explicit sign-in lands on My tasks (guest: Mizito) */""",
    """    } else if (r.ok) {
      const role = roleById(who.roleId || 'role-op');
      admin.unlock(role ? role.level : 'op', r.name, r.token || null, { roleId: who.roleId || 'role-op', username: who.username || who.name, scopes: who.scopes || [], accountId: who.id });
      if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }
      /* v2.25-BUG7: same as the supervisor branch — close at once, heavy work in the background. */
      closeAdminDlg();
      (async () => {
        try { await kbCache.deriveAndSet(pw); } catch (e) {}
        try { await kbCache.unlockCache(); } catch (e) {}
        if (store.online && store.serverUrl) { try { await store.init(); } catch (e) { toast('همگام‌سازی بعد از ورود ناموفق بود؛ داده محلی نمایش داده می‌شود.'); } }
        if (runPending() === 'nofn' && admin.level === 'op') showView(admin.roleId === 'role-guest' ? 'mizito' : 'mytasks'); /* item 12.2: explicit sign-in lands on My tasks (guest: Mizito) */
      })();""", tag='bug7 operator branch')

# ================= item 13 — move «بررسی اتصال» into the server section ====
rep(TPL, """  <p class="hint" id="serverStatus"></p></div>
  <div class="row dlg-foot">
    <button class="btn" id="saveServerBtn">ذخیره</button>
    <button class="btn ghost" id="checkConnBtn">بررسی اتصال</button>
    <button class="btn ghost" id="clearServerBtn">حذف اتصال</button>""",
    """  <p class="hint" id="serverStatus"></p>
  <div class="row"><button class="btn ghost" id="checkConnBtn">بررسی اتصال</button></div></div>
  <div class="row dlg-foot">
    <button class="btn" id="saveServerBtn">ذخیره</button>
    <button class="btn ghost" id="clearServerBtn">حذف اتصال</button>""",
    tag='item13 checkConnBtn move')

# ================= item 14 — compact settings panel =================
rep(TPL, """#view-settings .admin-sec, #view-settings .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 14px; margin: 10px 0; } /* v2.21-MGMT-PANEL */""",
    """#view-settings .admin-sec, #view-settings .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 10px; margin: 6px 0; } /* v2.21-MGMT-PANEL; v2.25-SETTINGS-COMPACT: 12px/14px -> 8px/10px, margin 10px -> 6px */
/* v2.25-SETTINGS-COMPACT (item 14): one-line manager rows — title+meta on the
   right, edit/delete on the left, ~4px padding, separator line. The <br>
   inside .mgr-main is hidden and replaced by an em-dash, so the row stays
   one flex line even where the meta wraps. */
.mgr-row{display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--line)}
.mgr-row:last-child{border-bottom:0}
.mgr-main{flex:1;min-width:0}
.mgr-main br{display:none}
.mgr-main br + .meta::before{content:' — '}
.mgr-act{flex:none;display:flex;gap:6px}
#view-settings .admin-sec h3, #view-settings .ss-sec h3{margin:0 0 2px}
#view-settings .admin-sec .hint, #view-settings .ss-sec .hint{margin:2px 0 6px}""",
    tag='item14 mgr-row + compact')

# ================= item 19 — round-by-default radius + server form fixes =================
rep(TPL, "  --radius:3px;\n", "  --radius:12px; /* v2.25-ROUND-DEFAULT (item 19): the default radius is round (12px) — every box/input/button follows it; the sharp/round setting stays, only the default changed */\n",
    tag='item19 radius default')
rep(TPL, "const APPEARANCE_DEFAULTS = { theme: 'light', palette: 'blue', fontSize: 'normal', density: 'normal', radius: 'normal', animations: true, hints: true, bg: 'white' };",
    "const APPEARANCE_DEFAULTS = { theme: 'light', palette: 'blue', fontSize: 'normal', density: 'normal', radius: 'round', animations: true, hints: true, bg: 'white' }; /* v2.25-ROUND-DEFAULT: default radius round */",
    tag='item19 appearance default')
# hardcoded light-only border in the resreq rows -> theme variable (dark-theme bug)
rep(TPL, """    return '<div class="resreq-row" style="border:1px solid #dfe4ea;border-radius: var(--radius);padding:8px;margin:6px 0">'""",
    """    return '<div class="resreq-row" style="border:1px solid var(--line);border-radius: var(--radius);padding:8px;margin:6px 0">'""",
    tag='item19 resreq border')
# note / retired labels: inline styles -> shared classes
rep(TPL, """      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>
      <label style="display:flex;gap:6px;align-items:center;font-size:14px;margin:10px 0 3px"><input type="checkbox" id="sRetired" style="width:auto"> خارج از سرویس (در دیتا می‌ماند؛ پایش نمی‌شود)</label>""",
    """      <label class="srv-field-label">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>
      <label class="srv-check-label"><input type="checkbox" id="sRetired" style="width:auto"> خارج از سرویس (در دیتا می‌ماند؛ پایش نمی‌شود)</label>""",
    tag='item19 note/retired labels')
# drawer form controls: one shared look (Samim, 14px, var(--radius)) — the note
# textarea and the .srv-row inputs had no rule at all (browser default font/border).
rep(TPL, """.drawer-body textarea { width: 100%; } /*VISUAL-FIX-v2.1: drawer textareas rendered at the 177px browser default (tDesc/dNote/uNote/tMsgText/tDetailSolution) */""",
    """.drawer-body textarea { width: 100%; } /*VISUAL-FIX-v2.1: drawer textareas rendered at the 177px browser default (tDesc/dNote/uNote/tMsgText/tDetailSolution) */
/* v2.25-FORM (item 19): every drawer control shares one look — Samim 14px,
   var(--line) border, var(--radius). Covers the note textarea and the
   .srv-row inputs, which previously fell back to the browser default. */
.drawer-body input, .drawer-body select, .drawer-body textarea { font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); line-height: 1.55; }
.drawer-body input[type="checkbox"], .drawer-body input[type="radio"] { width: auto; padding: 0; border: 0; background: transparent; }
.srv-field-label{display:block;font-size:14px;margin:10px 0 3px}
.srv-check-label{display:flex;gap:6px;align-items:center;font-size:14px;margin:10px 0 3px}
.srv-row{display:flex;gap:6px;margin-bottom:6px;align-items:center;flex-wrap:wrap}
.srv-row input{flex:1;min-width:110px}""",
    tag='item19 drawer controls + srv-row')


# ================= item 20 — bug 10: every ticket shows in the chat view =================
# (1) registerResourceRequest: the ticket gets its real requester (the
# software expert who filed it) instead of none.
rep(TPL, """  const t = normalizeTicket({ code: ticketCodeNext(), title: 'درخواست افزایش منابع «' + rec.name + '»', desc: 'پیمانکار/مشاور: ' + (contractor || '—') + '\\nمنابع موردنیاز: ' + details + '\\nسرور/سامانه: ' + rec.name, origin: 'resreq', assigneeId: netId, categoryId: 'tc-net', priority: 'high', status: 'open' });""",
    """  const t = normalizeTicket({ code: ticketCodeNext(), title: 'درخواست افزایش منابع «' + rec.name + '»', desc: 'پیمانکار/مشاور: ' + (contractor || '—') + '\\nمنابع موردنیاز: ' + details + '\\nسرور/سامانه: ' + rec.name, origin: 'resreq', requesterId: admin.accountId || '', assigneeId: netId, categoryId: 'tc-net', priority: 'high', status: 'open' }); /* v2.25-BUG10: the resreq ticket carries its real requester (the filing expert) */""",
    tag='bug10 resreq requesterId')
# (2) ticketRequester resolves roster operators too (adapter person).
rep(TPL, """function ticketRequester(t) { return users.find(x => x.id === t.requesterId) || null; }""",
    """/* v2.25-BUG10: a ticket's requester can be a roster operator (the resreq
   filer) as well as a user. The operator adapter keeps userFullName working
   (firstName carries the full roster name) and marks the person _op so the
   chat row / timeline show the role instead of «unit • national id». */
function ticketRequester(t) {
  if (!t || !t.requesterId) return null;
  const u = users.find(x => x.id === t.requesterId);
  if (u) return u;
  const r = (admin.roster || []).find(x => x.id === t.requesterId);
  if (r) return { id: r.id, firstName: r.name || '', lastName: '', nationalId: r.username || '', unit: '', roleId: r.roleId || '', _op: true };
  return null;
}
function ticketPersonById(id) {
  if (!id) return null;
  if (id === '__none__') return { id: '__none__', firstName: 'بدون درخواست‌کننده', lastName: '', nationalId: '', unit: '', _none: true };
  const u = users.find(x => x.id === id);
  if (u) return u;
  const r = (admin.roster || []).find(x => x.id === id);
  if (r) return { id: r.id, firstName: r.name || '', lastName: '', nationalId: r.username || '', unit: '', roleId: r.roleId || '', _op: true };
  return null;
}""", tag='bug10 ticketRequester adapter')
# (3) ticketConversations: never drop a ticket — unresolvable requesters group
# under the «بدون درخواست‌کننده» pseudo-person.
rep(TPL, """function ticketConversations() {
  const byId = {};
  scopedTickets().forEach(t => {
    const rq = ticketRequester(t);
    if (!rq) return;
    const g = byId[t.requesterId] || (byId[t.requesterId] = { person: rq, tickets: [], lastTs: '', open: 0 });""",
    """function ticketConversations() {
  const byId = {};
  scopedTickets().forEach(t => {
    /* v2.25-BUG10: never drop a ticket — a ticket whose requester cannot be
       resolved (legacy resreq) groups under «بدون درخواست‌کننده». */
    const rq = ticketRequester(t) || { id: '__none__', firstName: 'بدون درخواست‌کننده', lastName: '', nationalId: '', unit: '', _none: true };
    const gid = rq.id;
    const g = byId[gid] || (byId[gid] = { person: rq, tickets: [], lastTs: '', open: 0 });""",
    tag='bug10 conversations none-group')
# (4) chat row meta: role label for operators, plain label for the none-group.
rep(TPL, """      + '<div class="meta">' + esc((c.person.unit || '—') + ' • کد ملی ' + faNum(c.person.nationalId || '')) + '</div>'""",
    """      + '<div class="meta">' + esc(c.person._none ? 'ثبت‌کننده مشخص نیست' : (c.person._op ? ((roleById(c.person.roleId) || {}).name || 'راهبر') + (c.person.nationalId ? ' • کد ملی ' + faNum(c.person.nationalId) : '') : ((c.person.unit || '—') + ' • کد ملی ' + faNum(c.person.nationalId || '')))) + '</div>'""",
    tag='bug10 chat row meta')
# (5) timeline: tickets filter by requester id — for '__none__' take the
# tickets whose requester resolves to nobody.
rep(TPL, """  const nid = normNationalId(person.nationalId || '');
  const pTickets = tickets.filter(t => t.requesterId === person.id);""",
    """  const nid = normNationalId(person.nationalId || '');
  /* v2.25-BUG10: '__none__' owns the tickets whose requester resolves to
     nobody; an operator id owns the tickets they filed. */
  const pTickets = person.id === '__none__'
    ? tickets.filter(t => !ticketRequester(t))
    : tickets.filter(t => t.requesterId === person.id);""",
    tag='bug10 timeline filter')
# (6) openPersonTimeline / renderPersonTimeline resolve operators + '__none__'.
rep(TPL, """function openPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) return;""",
    """function openPersonTimeline(personId) {
  const p = ticketPersonById(personId);
  if (!p) return;""",
    tag='bug10 openPersonTimeline')
rep(TPL, """function renderPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) { closeDrawers(); return; }""",
    """function renderPersonTimeline(personId) {
  const p = ticketPersonById(personId);
  if (!p) { closeDrawers(); return; }""",
    tag='bug10 renderPersonTimeline')
rep(TPL, """    '<dl class="snipe-kv">'
    + '<dt>شخص</dt><dd>' + esc(userFullName(p)) + ' (' + esc(faNum(p.nationalId || '')) + ')</dd>'
    + '<dt>واحد / محل</dt><dd>' + esc((p.unit || '—') + ' / ' + (p.office || '—')) + '</dd>'
    + '<dt>نقش سازمانی</dt><dd>' + esc((postById(p.post) || {}).name || p.post || '—') + '</dd>'""",
    """    '<dl class="snipe-kv">'
    + '<dt>شخص</dt><dd>' + esc(userFullName(p)) + (p.nationalId ? ' (' + esc(faNum(p.nationalId)) + ')' : '') + '</dd>'
    + '<dt>واحد / محل</dt><dd>' + esc((p.unit || '—') + ' / ' + (p.office || '—')) + '</dd>'
    + '<dt>نقش سازمانی</dt><dd>' + esc((postById(p.post) || {}).name || p.post || (p._op ? ((roleById(p.roleId) || {}).name || '—') : '') || '—') + '</dd>'""",
    tag='bug10 timeline head')


# ================= item 16 — login page (#loginView) =================
# CSS: the page rides on body.v2-locked (the shell is already hidden then).
rep(TPL, """body.v2-locked .main-header, body.v2-locked .main-sidebar, body.v2-locked .main-footer, body.v2-locked .content-wrapper, body.v2-locked #toast { display: none !important; } /*LOGIN-GATE-v2: nothing is shown before login (guest mode closed) — NOTE: outside @media print */""",
    """body.v2-locked .main-header, body.v2-locked .main-sidebar, body.v2-locked .main-footer, body.v2-locked .content-wrapper, body.v2-locked #toast { display: none !important; } /*LOGIN-GATE-v2: nothing is shown before login (guest mode closed) — NOTE: outside @media print */
/* v2.25-LOGIN-PAGE (item 16): full-screen login page, visible while the
   shell is locked (body.v2-locked); the theme follows the app (var(--card)
   etc.), so the page is light or dark like the rest of the app. */
#loginView{display:none;position:fixed;inset:0;z-index:2000;align-items:center;justify-content:center;overflow:auto}
body.v2-locked #loginView{display:flex}
.login-bg{position:absolute;inset:0;background-size:cover;background-position:center;background-color:#14324a}
.login-bg::after{content:'';position:absolute;inset:0;background:rgba(10,25,35,.55)}
[data-theme="dark"] .login-bg::after{background:rgba(5,12,18,.68)}
.login-card{position:relative;z-index:1;width:min(430px,92vw);background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-lg);padding:22px 24px;margin:16px;text-align:center}
.login-brand{margin-bottom:14px}
.login-logo{width:64px;height:64px;margin:0 auto 8px;color:#0e7c86}
.login-logo svg{width:100%;height:100%}
.login-org{font-size:16px;font-weight:700;line-height:1.6}
.login-sys{font-size:13px;color:var(--muted);line-height:1.6}
.login-sso{width:100%;padding:10px;font-size:15px;margin-top:6px}
.login-hint{font-size:12px;color:var(--muted);margin:6px 0 10px}
.login-ad-toggle{width:100%;margin-bottom:4px}
.login-ad{text-align:right;margin-top:10px}
.login-ad label{display:block;font-size:14px;margin:8px 0 3px}
.login-ad input{width:100%;font-family:inherit;font-size:14px;padding:6px 10px;border:1px solid var(--line);border-radius:var(--radius);background:var(--input);color:var(--ink);line-height:1.55}
.login-ad input:disabled{opacity:.75}
.login-remember{display:flex !important;gap:6px;align-items:center;font-size:13px}
.login-remember input{width:auto !important}
.login-ad .err{min-height:18px}
#loginAdSubmit{width:100%;padding:10px;font-size:15px;margin-top:4px}
.login-forgot{text-align:center;margin:8px 0 0}
.login-sup{width:100%;margin-top:12px}
.login-foot{font-size:12px;color:var(--muted);margin-top:14px}
@media (max-width:640px){.login-card{padding:16px}}
""", tag='item16 login CSS')
# HTML: right after <body>.
rep(TPL, """<body class="v2-locked">""",
    """<body class="v2-locked">
<!-- v2.25-LOGIN-PAGE (item 16): full-screen login page (replaces the login dialog at boot). Background: LOGIN_BG_DATA in the script below (Iranian-tile photo, generated placeholder until the org's real photo arrives — swap the data URI to replace it). The old login dialog stays as the second path (requireAdmin / «ورود با کاربر دیگر»). -->
<div id="loginView" aria-label="ورود به سامانه">
  <div class="login-bg" id="loginBg"></div>
  <div class="login-card">
    <div class="login-brand">
      <div class="login-logo" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M32 4l7 13 13-3-3 13 13 7-13 7 3 13-13-3-7 13-7-13-13 3 3-13-13-7 13-7-3-13 13 3z" fill="currentColor" fill-opacity=".18"/><circle cx="32" cy="32" r="10" fill="currentColor" fill-opacity=".25"/></svg></div>
      <div class="login-org">سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</div>
      <div class="login-sys">سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای</div>
    </div>
    <button class="btn accent login-sso" id="loginSsoBtn" type="button">ورود اتوماتیک (SSO)</button>
    <p class="login-hint">روی PC جوین‌شده به دامین، بدون تایپ رمز وارد می‌شوی.</p>
    <p class="err" id="loginPageErr"></p>
    <button class="btn ghost login-ad-toggle" id="loginAdToggle" type="button">ورود با نام کاربری و رمزعبور</button>
    <form id="loginAdForm" class="login-ad" style="display:none">
      <label>نام کاربری AD (کد ملی)<input id="loginAdUser" dir="ltr" style="text-align:left" autocomplete="username" placeholder="کد ملی ۱۰ رقمی"></label>
      <label>رمز AD<input id="loginAdPw" type="password" dir="ltr" style="text-align:left" autocomplete="current-password"></label>
      <label>دامنه<input id="loginAdDomain" dir="ltr" style="text-align:left" value="AM.LOCAL" disabled></label>
      <label class="login-remember"><input type="checkbox" id="loginRemember" checked> مرا به خاطر بسپار</label>
      <p class="err" id="loginAdErr"></p>
      <button class="btn accent" id="loginAdSubmit" type="submit">ورود به سیستم</button>
      <p class="login-forgot"><button type="button" class="linkbtn" id="loginForgotBtn">رمزعبور را فراموش کرده‌اید؟</button></p>
      <p class="hint" id="loginForgotHint" style="display:none">بازنشانی رمز AD بیرون از سامانه است — برای بازنشانی به هلپ‌دسک سازمان مراجعه کنید.</p>
    </form>
    <button class="btn ghost login-sup" id="loginSupBtn" type="button">ورود سرپرست</button>
    <div class="login-foot"><span id="loginVer"></span> • کلیه حقوق محفوظ است</div>
  </div>
</div>""", tag='item16 login HTML')
# JS: background data + page logic, right before v2BootGate.
_b64 = (ROOT / 'login-bg.b64').read_text(encoding='utf-8').strip()
assert len(_b64) > 10000, 'login-bg.b64 missing or too small'
LOGIN_JS = r"""/* v2.25-LOGIN-PAGE (item 16): the login page logic. The background photo is
   an Iranian-tile image (generated placeholder until the org's real photo
   arrives) — to replace it, swap the LOGIN_BG_DATA data URI below. */
const LOGIN_BG_DATA = 'data:image/jpeg;base64,__LOGIN_BG_B64__';
function v2ShowLoginPage() {
  const bg = document.getElementById('loginBg');
  if (bg && !bg.style.backgroundImage) bg.style.backgroundImage = 'url(' + LOGIN_BG_DATA + ')';
  const v = document.getElementById('loginVer');
  if (v) v.textContent = 'نسخه ' + (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '');
  const u = document.getElementById('loginAdUser');
  if (u && !u.value) { try { const saved = localStorage.getItem('kb-login-user'); if (saved) u.value = saved; } catch (e) {} }
  const err = document.getElementById('loginAdErr'); if (err) err.textContent = '';
}
async function v2LoginPageAdSubmit(ev) {
  if (ev) ev.preventDefault();
  const u = (document.getElementById('loginAdUser').value || '').trim();
  const p = document.getElementById('loginAdPw').value;
  const err = document.getElementById('loginAdErr');
  if (!u || !p) { err.textContent = 'نام کاربری و رمز AD را بنویس.'; return; }
  err.textContent = 'در حال بررسی…';
  try {
    const r = await store._fetch('/api/admin/verify-ad', { method: 'POST', body: JSON.stringify({ username: u, password: p }) }, 8000);
    const d = await r.json().catch(() => ({}));
    if (d.ok && d.token) {
      /* «مرا به خاطر بسپار» only remembers the username for the next visit —
         the AD password is never stored. The session token itself lives only
         in memory (this.token), like every other login path. */
      try {
        if (document.getElementById('loginRemember').checked) localStorage.setItem('kb-login-user', u);
        else localStorage.removeItem('kb-login-user');
      } catch (e) {}
      await kbCache.deriveAndSet('sso:' + d.token);
      admin.unlock('op', d.name || u, d.token);
      await kbCache.unlockCache();
      if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }
      const pp = admin._pending; admin._pending = null;
      if (pp && pp.fn) pp.fn();
      toast('با حساب سازمانی وارد شدی.');
      return;
    }
    if (d.fallback) { err.textContent = 'AD در دسترس نیست — با رمز محلی وارد شو.'; return; }
    err.textContent = d.messageFa || d.error || 'ورود سازمانی ناموفق بود.';
  } catch (e) { err.textContent = 'سرور در دسترس نیست.'; }
}
(function v2WireLoginPage() {
  const sso = document.getElementById('loginSsoBtn');
  if (sso) sso.onclick = async () => {
    const e = document.getElementById('loginPageErr');
    if (e) e.textContent = 'در حال ورود خودکار…';
    const ok = await window.v2KerberosAutoLogin(true);
    if (!ok && e) e.textContent = 'ورود خودکار انجام نشد — با نام کاربری و رمز وارد شو.';
  };
  const tog = document.getElementById('loginAdToggle');
  const form = document.getElementById('loginAdForm');
  if (tog && form) tog.onclick = () => {
    const open = form.style.display === 'none';
    form.style.display = open ? '' : 'none';
    if (open) { const u = document.getElementById('loginAdUser'); if (u) u.focus(); }
  };
  if (form) form.onsubmit = v2LoginPageAdSubmit;
  const sup = document.getElementById('loginSupBtn');
  if (sup) sup.onclick = () => openLoginDialog('ورود سرپرست', null, 'sup');
  const fg = document.getElementById('loginForgotBtn');
  const fgh = document.getElementById('loginForgotHint');
  if (fg && fgh) fg.onclick = () => { fgh.style.display = ''; };
  v2ShowLoginPage();
})();

window.v2BootGate = async function () {"""
LOGIN_JS = LOGIN_JS.replace('__LOGIN_BG_B64__', _b64)
rep(TPL, "window.v2BootGate = async function () {", LOGIN_JS, tag='item16 login JS')
# v2BootGate: show the page (already visible via body.v2-locked) instead of the dialog.
rep(TPL, """    window.__v2KerberosSkip = false;
    openLoginDialog('ورود به سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای', null, 'op');
    var c = document.getElementById('adminCancel');
    if (c) c.style.display = 'none';""",
    """    window.__v2KerberosSkip = false;
    /* v2.25-LOGIN-PAGE: the full-screen login page (#loginView) replaces the
       login dialog at boot — the page is already visible while
       body.v2-locked (CSS). The dialog stays as the second path
       (requireAdmin / «ورود با کاربر دیگر»). */
    if (document.getElementById('loginView')) { try { v2ShowLoginPage(); } catch (e) {} }
    else {
      openLoginDialog('ورود به سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای', null, 'op');
      var c = document.getElementById('adminCancel');
      if (c) c.style.display = 'none';
    }""", tag='item16 boot gate')

# ================= driver version-assert sweep 2.24 -> 2.25 =================
# Only check()/checkAppVersion() lines; history markers (v2.24-XXX, «v2.24: ...»)
# and comments are untouched.
import re as _re
_swept = 0
for _f in sorted(DRIVER.glob('*.js')):
    _t = _f.read_text(encoding='utf-8')
    _lines = _t.split('\n')
    _n = 0
    for _i, _ln in enumerate(_lines):
        if 'check(' in _ln or 'checkAppVersion(' in _ln:
            _nl, _c = _re.subn(r"2\.24(?![-:\w])", '2.25', _ln)
            if _c:
                _lines[_i] = _nl
                _n += _c
    if _n:
        _f.write_text('\n'.join(_lines), encoding='utf-8')
        _swept += _n
        print(f'OK   {_f.name} version sweep ({_n})')
print(f'version sweep total: {_swept}')

# ================= run-v2.sh: add the v225 driver =================
rep(RUNV2, """  TIMEOUT=1500 run_driver v224 check-v224.js "$DRIVER/profile-v224" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR\"""",
    """  TIMEOUT=1500 run_driver v224 check-v224.js "$DRIVER/profile-v224" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  TIMEOUT=1500 run_driver v225 check-v225.js "$DRIVER/profile-v225" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR\"""",
    tag='run-v2.sh v225 driver')

print(f'\nDONE apply_patch_v225.py — {OK} reps applied')
