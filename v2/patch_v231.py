#!/usr/bin/env python3
"""v2.31 patch: item 41 (remove «حذف اتصال» button) + item 42 (public
phonebook link on the login page) + version bump 2.30 -> 2.31.
Anchor-based, idempotent (re-run = 0 changes), fail-loud.
Usage: python3 patch_v231.py
"""
import pathlib

U = pathlib.Path(__file__).resolve().parent
TPL = U / 'work' / 'template-v2.html'
MAIN_GO = U / 'work' / 'main.go'
HEALTH_TEST = U / 'work' / 'webserver_v221_test.go'
BUILD = U / 'build_v2.py'

changed = 0


def rep(path, old, new, tag, marker):
    """Replace once; skip if the marker (a distinctive part of the INSERTED
    fragment, never of `old`) is already present; fail otherwise.
    Marker-based skip is what makes insert-after reps idempotent: for those
    `new` contains `old`, so a `new in text` test can never skip."""
    global changed
    text = pathlib.Path(path).read_text(encoding='utf-8')
    if marker in text:
        print(f'SKIP {tag} (already applied)')
        return
    assert text.count(old) == 1, f'{tag}: anchor count={text.count(old)} (want 1)'
    pathlib.Path(path).write_text(text.replace(old, new, 1), encoding='utf-8')
    changed += 1
    print(f'OK   {tag}')


def dele(path, old, tag):
    """Delete a block once; skip if already gone; fail otherwise."""
    global changed
    text = pathlib.Path(path).read_text(encoding='utf-8')
    if old not in text:
        print(f'SKIP {tag} (already gone)')
        return
    assert text.count(old) == 1, f'{tag}: anchor count={text.count(old)} (want 1)'
    pathlib.Path(path).write_text(text.replace(old, '', 1), encoding='utf-8')
    changed += 1
    print(f'OK   {tag}')


# ---------- item 41: remove «حذف اتصال» (button + function + handler) ----------
dele(TPL, '    <button class="btn ghost" id="clearServerBtn">حذف اتصال</button>\n',
     '41-button')
dele(TPL, """// پاک‌کردن تنظیمات سرور.
// Clears the server settings.
async function clearServerSettings() {
  store.setServerUrl('');
  showView('home'); /* v2.21-MGMT-PANEL */
  await store.init();
  toast('اتصال سرور حذف شد.');
  store.showServerDown();
}
document.getElementById('clearServerBtn').onclick = () => requireAdmin('حذف اتصال سرور', clearServerSettings, 'sup');
""", '41-function+handler')

# ---------- item 42: public phonebook on the login page ----------
# P1 — CSS (theme-aware via var(--*), same card language as the login page).
rep(TPL, ".login-foot{font-size:12px;color:var(--muted);margin-top:14px}",
    """.login-foot{font-size:12px;color:var(--muted);margin-top:14px}
.login-phonebook{width:100%;margin-top:12px}
/* v2.31-PHONEBOOK (item 42): public directory overlay — same card language as the login page, theme-aware via var(--*). */
#phonebookView{display:none;position:fixed;inset:0;z-index:2001;align-items:flex-start;justify-content:center;overflow:auto}
#phonebookView .pb-card{position:relative;z-index:1;width:min(620px,94vw);background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-lg);padding:20px 22px;margin:24px 0;text-align:right}
.pb-title{font-size:18px;margin:0 0 2px}
.pb-sub{font-size:13px;color:var(--muted);margin:0 0 12px}
#pbSearch{width:100%;font-family:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--radius);background:var(--input);color:var(--ink);line-height:1.55}
.pb-count{font-size:13px;color:var(--muted);margin:10px 0 4px}
.pb-row{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:9px 2px;border-bottom:1px solid var(--line);font-size:14px}
.pb-row:last-child{border-bottom:none}
.pb-name{font-weight:700}
.pb-meta{color:var(--muted);font-size:13px;line-height:1.7}
.pb-tel{direction:ltr;unicode-bidi:plaintext;white-space:nowrap;font-weight:700;background:var(--chip);border-radius:var(--radius);padding:2px 8px}
.pb-empty{padding:14px 4px;color:var(--muted);font-size:14px}
.pb-back{width:100%;margin-top:14px}
@media (max-width:640px){#phonebookView .pb-card{padding:16px}}""",
    '42-css', '.login-phonebook{width:100%;margin-top:12px}')

# P2 — the link button on the login card, under the supervisor button.
rep(TPL, '    <button class="btn ghost login-sup" id="loginSupBtn" type="button">ورود سرپرست</button>',
    '    <button class="btn ghost login-sup" id="loginSupBtn" type="button">ورود سرپرست</button>\n    <button class="btn ghost login-phonebook" id="loginPhonebookBtn" type="button">دفترچه تلفن</button> <!-- v2.31-PHONEBOOK (item 42): public directory, no login needed -->',
    '42-login-button', 'id="loginPhonebookBtn"')

# P3 — the phonebook overlay, right after the login view.
rep(TPL, """    <div class="login-foot"><span id="loginVer"></span> • کلیه حقوق محفوظ است</div>
  </div>
</div>""",
    """    <div class="login-foot"><span id="loginVer"></span> • کلیه حقوق محفوظ است</div>
  </div>
</div>
<!-- v2.31-PHONEBOOK (item 42): public directory view from the login page — no login needed; data is the reference directory injected at build time (PHONEBOOK_DATA). -->
<div id="phonebookView" aria-label="دفترچه تلفن" style="display:none">
  <div class="login-bg" id="pbBg"></div>
  <div class="pb-card">
    <h3 class="pb-title">دفترچه تلفن سازمانی</h3>
    <p class="pb-sub">شهرداری اراک — جست‌وجو بر اساس نام، واحد، محل کار، سمت یا شماره داخلی</p>
    <input type="search" id="pbSearch" placeholder="جست‌وجو: نام، واحد، شماره داخلی…" aria-label="جست‌وجو در دفترچه تلفن">
    <p class="pb-count" id="pbCount"></p>
    <div id="pbList"></div>
    <button class="btn ghost pb-back" id="pbBackBtn" type="button">← برگشت به ورود</button>
  </div>
</div>""",
    '42-phonebook-view', 'id="phonebookView"')

# P4 — the data constant (placeholder filled by build_v2.py, both builds).
rep(TPL, 'const BOOK_BASE = __BOOK_DATA__;',
    'const BOOK_BASE = __BOOK_DATA__;\nconst PHONEBOOK_DATA = __PHONEBOOK_DATA__; /* v2.31-PHONEBOOK (item 42): reference directory (name/unit/office/post/internalPhone, 100 rows) — injected at build time in BOTH builds, like the book content; no national IDs, no sensitive data. */',
    '42-data-const', 'const PHONEBOOK_DATA = __PHONEBOOK_DATA__;')

# P5 — render/open/close functions, right after v2ShowLoginPage.
rep(TPL, """  const err = document.getElementById('loginAdErr'); if (err) err.textContent = '';
}
async function v2LoginPageAdSubmit(ev) {""",
    """  const err = document.getElementById('loginAdErr'); if (err) err.textContent = '';
}
/* v2.31-PHONEBOOK (item 42): public directory — no login required.
   Search is live over name/unit/office/post/internalPhone; Persian digits
   in the query are normalized to Latin so «۲۱۰۱» finds «2101». */
function pbNormDigits(s) { return String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
function renderPhonebook(q) {
  const list = document.getElementById('pbList'); if (!list) return;
  const query = pbNormDigits((q || '').trim());
  const rows = (typeof PHONEBOOK_DATA !== 'undefined' && Array.isArray(PHONEBOOK_DATA) ? PHONEBOOK_DATA : []).filter(e => {
    if (!query) return true;
    const hay = pbNormDigits([e.name, e.unit, e.office, e.post, e.internalPhone].join(' '));
    return hay.indexOf(query) >= 0;
  });
  const c = document.getElementById('pbCount');
  if (c) c.textContent = faNum(rows.length) + ' نفر';
  list.innerHTML = rows.length ? rows.map(e =>
    '<div class="pb-row"><div><div class="pb-name">' + esc(e.name) + '</div><div class="pb-meta">' + esc(e.post || '') + ' • ' + esc(e.unit || '') + (e.office ? ' • ' + esc(e.office) : '') + '</div></div><span class="pb-tel">' + esc(e.internalPhone || '') + '</span></div>'
  ).join('') : '<p class="pb-empty">موردی با این جست‌وجو پیدا نشد.</p>';
}
function showPhonebook() {
  const v = document.getElementById('phonebookView'); if (!v) return;
  const bg = document.getElementById('loginBg'); const pbg = document.getElementById('pbBg');
  if (bg && pbg && bg.style.backgroundImage) pbg.style.backgroundImage = bg.style.backgroundImage;
  v.style.display = 'flex';
  const s = document.getElementById('pbSearch'); if (s) { s.value = ''; }
  renderPhonebook('');
  if (s) s.focus();
}
function hidePhonebook() { const v = document.getElementById('phonebookView'); if (v) v.style.display = 'none'; }
async function v2LoginPageAdSubmit(ev) {""",
    '42-functions', 'function renderPhonebook(q)')

# P6 — wiring inside v2WireLoginPage.
rep(TPL, """  const sup = document.getElementById('loginSupBtn');
  if (sup) sup.onclick = () => openLoginDialog('ورود سرپرست', null, 'sup');""",
    """  const sup = document.getElementById('loginSupBtn');
  if (sup) sup.onclick = () => openLoginDialog('ورود سرپرست', null, 'sup');
  const pb = document.getElementById('loginPhonebookBtn');
  if (pb) pb.onclick = () => showPhonebook();
  const pbb = document.getElementById('pbBackBtn');
  if (pbb) pbb.onclick = () => hidePhonebook();
  const pbs = document.getElementById('pbSearch');
  if (pbs) pbs.addEventListener('input', () => renderPhonebook(pbs.value));""",
    '42-wiring', "document.getElementById('loginPhonebookBtn')")

# P7 — belt-and-braces: a login never leaves the public directory open.
rep(TPL, """        document.body.classList.remove('v2-locked');
        try { reloadMyUnit(); renderMyUnitSelect(); } catch (e) {}""",
    """        document.body.classList.remove('v2-locked');
        try { var _pbv = document.getElementById('phonebookView'); if (_pbv) _pbv.style.display = 'none'; } catch (e) {} /* v2.31-PHONEBOOK (item 42): never leave the public directory open after a login */
        try { reloadMyUnit(); renderMyUnitSelect(); } catch (e) {}""",
    '42-unlock-hide', 'never leave the public directory open after a login')

# ---------- version bump 2.30 -> 2.31 ----------
rep(TPL, 'v2.30 • شبکه‌ای', 'v2.31 • شبکه‌ای', 'ver-sidebar', 'v2.31 • شبکه‌ای')
rep(TPL, '— v2.30 • <span id="footStats">', '— v2.31 • <span id="footStats">', 'ver-footer', '— v2.31 • <span id="footStats">')
rep(TPL, "const APP_VERSION = '2.30';", "const APP_VERSION = '2.31';", 'ver-app', "const APP_VERSION = '2.31';")
rep(MAIN_GO, 'const appVersion = "2.30"', 'const appVersion = "2.31"', 'ver-go', 'const appVersion = "2.31"')
rep(HEALTH_TEST, 'if got.AppVersion != "2.30" {', 'if got.AppVersion != "2.31" {', 'ver-health-test', 'if got.AppVersion != "2.31" {')
rep(HEALTH_TEST, 't.Fatalf("health appVersion: want 2.30, got %q", got.AppVersion)',
    't.Fatalf("health appVersion: want 2.31, got %q", got.AppVersion)', 'ver-health-msg', 'want 2.31, got %q')

# ---------- build_v2.py: version asserts + phonebook injection (both builds) ----------
rep(BUILD, "assert 'v2.30 • شبکه‌ای' in tpl  # v2.30",
    "assert 'v2.31 • شبکه‌ای' in tpl  # v2.31", 'build-ver-side', "assert 'v2.31 • شبکه‌ای' in tpl")
rep(BUILD, '''assert "const APP_VERSION = '2.30';" in tpl  # v2.30 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).''',
    '''assert "const APP_VERSION = '2.31';" in tpl  # v2.31 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).''',
    'build-ver-app', "assert \"const APP_VERSION = '2.31';\" in tpl")
rep(BUILD, "        '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),",
    "        '__QUIZ_DATA__': read_text(SRC_DIR / 'quiz-data.json'),\n        '__PHONEBOOK_DATA__': read_json_compact(U / 'phonebook' / 'directory.json'),  # v2.31-PHONEBOOK (item 42): reference directory — injected in BOTH builds, like the book content (not pilot seed).",
    'build-phonebook-repl', "'__PHONEBOOK_DATA__': read_json_compact")

print(f'patch_v231: {changed} change(s) applied')
