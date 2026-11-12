#!/usr/bin/env python3
# apply_patch_v2.py — anchor-based patches for the v2 client.
# Base: template-patched.html (UNIFIED-v1) -> template-v2.html.
# Idempotent-ish and fail-loud: every anchor must match exactly once.
import re, sys, pathlib

WORK = pathlib.Path(__file__).parent
BASE = WORK / 'template-patched.html'
OUT = WORK / 'template-v2.html'
V2JS = WORK / 'v2-client.js'

s = BASE.read_text(encoding='utf-8')
v2js = V2JS.read_text(encoding='utf-8')

def rep(old, new, n=1):
    global s
    c = s.count(old)
    assert c == n, f"anchor count {c} (want {n}): {old[:110]!r}"
    s = s.replace(old, new)
    print(f"  ok: {old[:70]!r}")

def rep_re(pattern, repl, n=1, flags=0):
    global s
    found = re.findall(pattern, s, flags)
    assert len(found) == n, f"regex count {len(found)} (want {n}): {pattern[:110]!r}"
    s = re.sub(pattern, repl, s, count=n, flags=flags)
    print(f"  ok-re: {pattern[:70]!r}")

# ---- 0. localStorage keys for the IDB map ----
keys = {}
for name in ('KEY_E', 'KEY_L', 'KEY_D', 'KEY_USR', 'KEY_TKT', 'KEY_SRVS', 'KEY_NETEQ'):
    m = re.search(name + r"\s*=\s*'([^']+)'", s)
    assert m, f"key not found: {name}"
    keys[name] = m.group(1)
print("keys:", keys)
for ph, name in [('__KEY_E__', 'KEY_E'), ('__KEY_L__', 'KEY_L'), ('__KEY_D__', 'KEY_D'),
                 ('__KEY_USR__', 'KEY_USR'), ('__KEY_TKT__', 'KEY_TKT'),
                 ('__KEY_SRVS__', 'KEY_SRVS'), ('__KEY_NETEQ__', 'KEY_NETEQ')]:
    assert ph in v2js, f"placeholder missing in v2-client.js: {ph}"
    v2js = v2js.replace(ph, keys[name])

# ---- 1. inject the v2 script BEFORE the main <script> (last <script> tag) ----
idx = s.rfind('<script>')
assert idx > 0, "no <script> tag"
assert 'store' in s[idx:idx + 20000], "last <script> is not the main script"
s = s[:idx] + '<script>\n' + v2js + '\n</script>\n' + s[idx:]
print("  ok: v2 script injected before main script")

# ---- 2. version labels ----
rep('<div class="side-ver">UNIFIED-v1 • شبکه‌ای</div>',
    '<div class="side-ver">v2 • شبکه‌ای</div>')
rep('— UNIFIED-v1 • <span id="footStats">', '— v2 • <span id="footStats">')

# ---- 3. KPI "حجم (۷ روز)" — explicit definition ----
rep("'<div class=\"kpi\"><div class=\"k-n\">' + faNum(k.week) + '</div><div class=\"k-l\">حجم (۷ روز)</div></div>'",
    "'<div class=\"kpi\" title=\"تیکت‌های ساخته‌شده در ۷ روز گذشته\"><div class=\"k-n\">' + faNum(k.week) + '</div><div class=\"k-l\">حجم (۷ روز)</div></div>'")

# ---- 4. ticket drawer solution label: no wrap ----
rep("'<label style=\"display:block;font-size:14px;margin:10px 0 3px\">راه‌حل",
    "'<label style=\"display:block;font-size:14px;margin:10px 0 3px;white-space:nowrap\">راه‌حل")

# ---- 5. AD form: remove the insecure "plain" option ----
rep("<option value=\"plain\"' + ((!st.useTLS && !st.startTLS && st.host) ? ' selected' : '') + '>بدون رمزنگاری (فقط خواندن؛ ریست رمز کار نمی‌کند)</option>", "")

# ---- 6. adTestConnection: show the friendly Persian error + hint ----
m = re.search(r"async function adTestConnection\(\) \{.*?\n\}\n", s, re.S)
assert m, "adTestConnection not found"
fn = m.group(0)
fn2 = re.sub(r"if \(line\) line\.textContent = j\.ok \? [^;]+;",
             "if (line) line.textContent = j.ok ? 'اتصال برقرار است: ' + j.host + ':' + j.port + ' — ' + j.baseDN : 'ناموفق: ' + (j.messageFa || j.error || 'خطا') + (j.hintFa ? ' — ' + j.hintFa : '');",
             fn, count=1)
assert fn2 != fn, "adTestConnection status line not replaced"
s = s.replace(fn, fn2)
print("  ok: adTestConnection friendly errors")

# ---- 7. temp passwords: no shared default (addAdmin / resetAdmin) ----
rep("""  // The default password is hashed the moment the admin is created; the
  // literal default is never stored in any file.
  const salt = randHex(16);
  const hash = await sha256Hex(salt + '\\n' + DEFAULT_OP_PASSWORD);""",
    """  // v2: no shared default password — a random one-time temp password is
  // generated and shown to the supervisor once (never stored anywhere).
  const salt = randHex(16);
  const tempPw = v2GenTempPassword();
  const hash = await sha256Hex(salt + '\\n' + tempPw);""")
rep("  return { ok: true, entry };",
    "  v2ShowTempOnce('رمز موقت راهبر «' + name + '»', tempPw);\n  return { ok: true, entry };")
rep("    if (!confirm('رمز «' + entry.name + '» به رمز پیش‌فرض برگردد؟ موقع اولین ویرایش بعدی باید عوضش کند.')",
    "    if (!confirm('برای «' + entry.name + '» رمز موقت تازه ساخته شود؟ رمز فقط یک بار نشان داده می‌شود و موقع اولین ورود باید عوض شود.')")
rep("""    const salt = randHex(16);
    const hash = await sha256Hex(salt + '\\n' + DEFAULT_OP_PASSWORD);""",
    """    const salt = randHex(16);
    const tempPw = v2GenTempPassword();
    const hash = await sha256Hex(salt + '\\n' + tempPw);""")
rep("    entry.salt = salt; entry.hash = hash; entry.mustChange = true;",
    "    entry.salt = salt; entry.hash = hash; entry.mustChange = true;\n    v2ShowTempOnce('رمز موقت «' + entry.name + '»', tempPw);")
rep("'رمز به پیش‌فرض برگشت'", "'رمز موقت تازه ساخته شد'")

# ---- 8. password policy: min 10 chars (force-change + supervisor change) ----
rep("    if (nw.length < 6) { err.textContent = 'رمز تازه باید حداقل ۶ نویسه باشد.'; return; }",
    "    if (nw.length < 10) { err.textContent = 'رمز تازه باید حداقل ۱۰ نویسه باشد.'; return; }", n=3)
rep("<label>رمز تازه (حداقل ۶ نویسه)</label>", "<label>رمز تازه (حداقل ۱۰ نویسه)</label>", n=3)
print("  ok: password policy min 10 (force-change + supervisor)")

# ---- 9. history entries get stable ids (record sync) ----
rep("  changeLog.unshift({ ts: new Date().toISOString(), actor: getActor(), role: getRole(), action, kind, target: target || '', summary: summary",
    "  changeLog.unshift({ id: 'H-' + Date.now().toString(36) + '-' + randHex(4), ts: new Date().toISOString(), actor: getActor(), role: getRole(), action, kind, target: target || '', summary: summary")

# ---- 10. rename functions the v2 block wraps ----
rep("function refreshAdminSettings() {", "function refreshAdminSettingsV1() {")
rep("function globalSearch(q) {", "function globalSearchLocal(q) {")
rep("function renderGlobalSearch(q) {", "function renderGlobalSearchLocal(q) {")
rep("  const res = globalSearch(q);", "  const res = globalSearchLocal(q);")

# ---- 11. store.init: token on the state GET; 401 stays network, asks to log in ----
rep("""      const r = await this._fetch('/api/state', {}, 5000);
      if (!r.ok) throw new Error('state failed');""",
    """      const _tok = (typeof admin !== 'undefined' && admin.token) ? ('?token=' + encodeURIComponent(admin.token)) : '';
      const r = await this._fetch('/api/state' + _tok, {}, 5000);
      if (r.status === 401) { this.mode = 'network'; this.online = true; this.setStatus(); toast('برای دیدن داده شبکه وارد شوید (رمز راهبر یا سرپرست).'); renderAll(); return; }
      if (!r.ok) throw new Error('state failed');""")
rep("JSON.stringify({ baseVersion: 0, entries",
    "JSON.stringify({ token: (typeof admin !== 'undefined' && admin.token) || undefined, baseVersion: 0, entries")
rep("""      admin.syncWithServer();
      renderAll();""",
    """      admin.syncWithServer();
      renderAll();
      v2StartRecPull();""")

# ---- 12. _saveOnce: try record sync first; refresh snapshot on whole-state save ----
rep("""        const r = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify(body) }, 8000);""",
    """        if (await v2RecordSave.call(this)) return;
        const r = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify(body) }, 8000);""")
rep("""        if (!r.ok) throw new Error('save failed');
        const d = await r.json().catch(() => ({}));
        if (typeof d.version === 'number') this.version = d.version;
        _applyClearedToLens();
        this._persistLocal();
        return;""",
    """        if (!r.ok) throw new Error('save failed');
        const d = await r.json().catch(() => ({}));
        if (typeof d.version === 'number') this.version = d.version;
        _applyClearedToLens();
        this._persistLocal();
        /* Whole-state POST: the server bumped only the records whose data
           changed, so the client cannot know the per-record versions
           without asking — re-establish from the server; if that fails,
           clear the snapshot so the next record save re-establishes it
           instead of sending baseVersions the server never issued. */
        if (!(await window.v2EstablishSnapshot(true))) this._recSnap = {};
        this._recMeta = v2MetaSnapshot();
        return;""")

# ---- 13. _applyState: refresh the record snapshot after applying ----
rep("    this._persistLocal(); /* cache the synced state for offline reopen */",
    "    this._persistLocal(); /* cache the synced state for offline reopen */\n    this._recSnap = {}; /* per-record versions come from the server (establish on first record save) — never stamp with the global version */\n    this._recMeta = v2MetaSnapshot();")

# ---- 14. _persistLocal: IDB hook + skip big collections once IDB owns them ----
rep("""  _persistLocal() {
    try {""",
    """  _persistLocal() {
    try { v2IdbSaveSoon(); } catch (e) {}
    try {""")
for key, coll in [('KEY_E', 'entries'), ('KEY_L', 'lessons'), ('KEY_D', 'deliveries'),
                  ('KEY_USR', 'users'), ('KEY_TKT', 'tickets'), ('KEY_SRVS', 'servers'),
                  ('KEY_NETEQ', 'netEquip')]:
    var = {'KEY_E': 'entries', 'KEY_L': 'lessons', 'KEY_D': 'deliveries', 'KEY_USR': 'users',
           'KEY_TKT': 'tickets', 'KEY_SRVS': 'servers', 'KEY_NETEQ': 'netEquip'}[key]
    rep(f"      localStorage.setItem({key}, JSON.stringify({var}));",
        f"      if (!window.__v2IdbOn && window.__v2IdbReady) localStorage.setItem({key}, JSON.stringify({var})); /* skip while the boot IDB restore is still running: a seed write to LS would make v2ApplyIdbData think LS owns the collection and skip the restore */")

# ---- 15. boot: restore big collections from IDB before store.init() ----
rep("""store.init();
ticketSweeps();""",
    """v2ApplyIdbData().then(() => store.init()).then(() => v2BootGate());
ticketSweeps();""")

# ---- 15b. login gate CSS: hide the whole shell while locked ----
rep("""  body.print-report #printArea { display: block !important; color: #000; background: #fff; padding: 10px; }
}""",
    """  body.print-report #printArea { display: block !important; color: #000; background: #fff; padding: 10px; }
}
body.v2-locked .main-header, body.v2-locked .main-sidebar, body.v2-locked .main-footer, body.v2-locked .content-wrapper, body.v2-locked #toast { display: none !important; } /*LOGIN-GATE-v2: nothing is shown before login (guest mode closed) — NOTE: outside @media print */""")

# ---- 16. tickets: pagination (25/page) + archive toggle + archive buttons ----
rep("""function renderTickets() {""",
    """function renderTickets() {
  v2Page.tickets = 1; v2InitArchiveToggle();""")
rep("  const list = ticketFilteredList();",
    "  const _v2all = ticketFilteredList();\n  const list = v2Paginate('tickets', _v2all);")
rep("  }).join('') + '</tbody></table>';\n  el.querySelectorAll('.ticket-link').forEach(a => a.onclick = () => openTicketDetail(a.dataset.id));",
    "  }).join('') + '</tbody></table>';\n  v2RenderPager(el, 'tickets', _v2all.length);\n  el.querySelectorAll('.ticket-link').forEach(a => a.onclick = () => openTicketDetail(a.dataset.id));")
rep("    if (!inScopeTicket(t)) return false;",
    "    if (!inScopeTicket(t)) return false;\n    if (t.archived && !((document.getElementById('v2ShowArchived') || {}).checked)) return false;")
rep("    + '<button class=\"btn danger btn-sm\" id=\"tDetailDel\">حذف</button>'",
    "    + (t.archived ? '<button class=\"btn btn-sm\" id=\"tDetailUnarchive\">خروج از بایگانی</button>' : '<button class=\"btn btn-sm\" id=\"tDetailArchive\">بایگانی</button>')\n    + '<button class=\"btn danger btn-sm\" id=\"tDetailDel\">حذف</button>'")
rep("  const resBtn = document.getElementById('tDetailResolve');",
    """  const archBtn = document.getElementById('tDetailArchive');
  if (archBtn) archBtn.onclick = () => requireAdmin('بایگانی تیکت', () => {
    t.archived = true; t.archivedAt = new Date().toISOString();
    store.save(); renderTicketDetail(); renderTicketList(); toast('تیکت بایگانی شد.');
  }, 'op');
  const unarchBtn = document.getElementById('tDetailUnarchive');
  if (unarchBtn) unarchBtn.onclick = () => requireAdmin('خروج تیکت از بایگانی', () => {
    t.archived = false; delete t.archivedAt;
    store.save(); renderTicketDetail(); renderTicketList(); toast('تیکت از بایگانی بیرون آمد.');
  }, 'op');
  const resBtn = document.getElementById('tDetailResolve');""")

# ---- 17. SSO button in the login dialog ----
rep("""<button class="btn" id="adminOk"${roster.length ? '' : ' disabled'}>ورود</button>""",
    """<button class="btn ghost" id="adminSsoBtn" type="button">ورود با حساب سازمانی (AD)</button><button class="btn" id="adminOk"${roster.length ? '' : ' disabled'}>ورود</button>""")
rep("  document.getElementById('adminSupLink').onclick = () => openAdminUnlock(label, fn);",
    """  document.getElementById('adminSupLink').onclick = () => openAdminUnlock(label, fn);
  const ssoBtn = document.getElementById('adminSsoBtn');
  if (ssoBtn) ssoBtn.onclick = () => v2SsoLogin(label, fn);""")

# ---- 17b. SSO button in the username/password login dialog (openLoginDialog) ----
rep("""    `<button class="btn" id="adminOk">ورود</button><button class="btn ghost" id="adminCancel">انصراف</button>`);""",
    """    `<button class="btn ghost" id="adminSsoBtn" type="button">ورود با حساب سازمانی (AD)</button><button class="btn" id="adminOk">ورود</button><button class="btn ghost" id="adminCancel">انصراف</button>`);""")
rep("""  document.getElementById('adminPw').addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });
  setTimeout(() => { const i = document.getElementById('adminUser'); if (i) i.focus(); }, 50);""",
    """  document.getElementById('adminPw').addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });
  const ssoBtn2 = document.getElementById('adminSsoBtn');
  if (ssoBtn2) ssoBtn2.onclick = () => v2SsoLogin(label, fn);
  setTimeout(() => { const i = document.getElementById('adminUser'); if (i) i.focus(); }, 50);""")

# ---- 18. web mode: default server URL is the serving origin ----
# When the app is served by the server itself (browser), the server address
# is the page origin — no manual entry needed. Electron (file://) is unaffected.
rep("  getServerUrl() { try { return localStorage.getItem(KEY_SRV) || ''; } catch (e) { return ''; } },",
    """  getServerUrl() { try { const u = localStorage.getItem(KEY_SRV) || ''; if (u) return u; } catch (e) {}
    try { if (typeof location !== 'undefined' && location.protocol && location.protocol.indexOf('http') === 0) return location.origin; } catch (e) {}
    return ''; },""")

# ---- sanity: no shared-default password left in the client ----
# Drop the definition itself (the value is a literal in the template).
s2, n2 = re.subn(r"const DEFAULT_OP_PASSWORD\s*=\s*[^\n]*\n", "", s)
assert n2 == 1, f"DEFAULT_OP_PASSWORD definition count {n2}"
s = s2
print("  ok: DEFAULT_OP_PASSWORD definition removed")
assert 'DEFAULT_OP_PASSWORD' not in s, "DEFAULT_OP_PASSWORD still present"

OUT.write_text(s, encoding='utf-8')
print(f"wrote {OUT} ({len(s)} bytes)")
