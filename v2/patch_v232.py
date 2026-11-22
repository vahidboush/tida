#!/usr/bin/env python3
# patch_v232.py — v2.32 template + build patches (items 43/44/16 + ADACCESS §2(د)).
# Anchor-based, idempotent, fail-loud. Run from ~/workspace/kb-app/v2:
#   python3 patch_v232.py
# Re-running after success is a no-op (every rep skips when its
# replacement is already present; the check is on the NEW content, not
# on a label — see the v2.32 idempotency lesson in patch_v232_go.py).
# Patches work/template-v2.html AND build_v2.py (brand placeholders +
# phonebook removal + version asserts). The template is NOT minified
# here — build_v2.py does that.
import re
import sys

TPL = "work/template-v2.html"
BUILD = "build_v2.py"
fails = []
done = []
skipped = []


def rep(path, old, new, marker, skip=None):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    # Idempotency: skip when the replacement is already in place. For
    # reps that insert BEFORE a shared anchor, the whole `new` text is
    # NOT a substring after a sibling rep inserts between the block and
    # the anchor — so those reps pass an explicit `skip` string (a line
    # that only exists inside the inserted block).
    if new in text or (skip is not None and skip in text):
        skipped.append(marker)
        return
    if text.count(old) != 1:
        fails.append(f"{path}: anchor not unique/found ({text.count(old)}) for {marker}")
        return
    text = text.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    done.append(marker)


def rep_re(path, pattern, new, marker):
    """Regex variant for long one-line anchors (same skip/fail rules)."""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if new in text:
        skipped.append(marker)
        return
    m = re.findall(pattern, text, flags=re.S)
    if len(m) != 1:
        fails.append(f"{path}: regex anchor matched {len(m)} for {marker}")
        return
    text = re.sub(pattern, lambda _: new, text, count=1, flags=re.S)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    done.append(marker)


def dele(path, old, marker):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if old not in text:
        skipped.append(marker)
        return
    text = text.replace(old, "", 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    done.append(marker)


# ================= VERSION =================
rep(TPL, "const APP_VERSION = '2.31';",
    "const APP_VERSION = '2.32'; /*v2.32*/", "v2.32-VERSION")
rep(TPL, '<div class="side-ver">v2.31 • شبکه‌ای</div>',
    '<div class="side-ver">v2.32 • شبکه‌ای</div>', "v2.32-VERSION-SIDE")
rep(TPL, '— v2.31 • <span id="footStats">',
    '— v2.32 • <span id="footStats">', "v2.32-VERSION-FOOT")

# ================= BRAND (item 16) =================
# Favicon + apple-touch-icon in <head> (base64 placeholders — the small
# resized versions are generated at build time by build_v2.py).
rep(TPL,
    '<title>سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</title>',
    '<title>سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای — سازمان فناوری اطلاعات و ارتباطات شهرداری اراک</title>\n<link rel="icon" type="image/png" href="__ORG_FAVICON_DATA__">\n<link rel="apple-touch-icon" href="__ORG_TOUCH_DATA__"> <!-- v2.32-BRAND (item 16): org icon as favicon + apple-touch-icon -->',
    "v2.32-BRAND-HEAD")
# Login logo: the gear SVG becomes the org logo inside a white rounded chip.
rep(TPL,
    ".login-logo{width:64px;height:64px;margin:0 auto 8px;color:#0e7c86}",
    ".login-logo{max-width:320px;margin:0 auto 8px;background:#fff;border-radius:14px;padding:10px 14px} /* v2.32-BRAND (item 16): white chip for the org logo (the JPEG has a white background) */\n.login-logo img{display:block;width:100%;height:auto} /* v2.32-BRAND */\n.head-logo-img{width:26px;height:26px;vertical-align:-6px;border-radius:6px} /* v2.32-BRAND: header icon */",
    "v2.32-BRAND-CSS")
rep_re(TPL,
    r'<div class="login-logo" aria-hidden="true">.*?</div>',
    '<div class="login-logo"><img src="__ORG_LOGO_DATA__" alt="لوگوی سازمان فناوری اطلاعات و ارتباطات شهرداری اراک"></div> <!-- v2.32-BRAND (item 16): org logo on the login page -->',
    "v2.32-BRAND-LOGIN")
# Header: the shield SVG becomes the transparent org icon.
rep_re(TPL,
    r'<div class="logo"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    '<div class="logo"><img src="__ORG_ICON_DATA__" class="head-logo-img" alt=""> <!-- v2.32-BRAND (item 16): org icon in the header -->',
    "v2.32-BRAND-HEADER")

# ================= PHONEBOOK (item 43) =================
# No static directory in either build any more. The phonebook reads live
# from GET /api/directory when it opens (no cache — always fresh; offline
# it stays empty with a "connect to the server" message).
rep(TPL,
    "const PHONEBOOK_DATA = __PHONEBOOK_DATA__; /* v2.31-PHONEBOOK (item 42): reference directory (name/unit/office/post/internalPhone, 100 rows) — injected at build time in BOTH builds, like the book content; no national IDs, no sensitive data. */",
    "const PHONEBOOK_DATA = []; /* v2.32-PHONEBOOK (item 43): no static directory any more — the phonebook reads live from GET /api/directory when it opens (see renderPhonebook); nothing is injected at build time. */",
    "v2.32-PHONEBOOK-DATA")
rep(TPL,
    "<!-- v2.31-PHONEBOOK (item 42): public directory view from the login page — no login needed; data is the reference directory injected at build time (PHONEBOOK_DATA). -->",
    "<!-- v2.32-PHONEBOOK (item 43): public directory view from the login page — no login needed; data is read LIVE from GET /api/directory when the view opens (no static data in either build). -->",
    "v2.32-PHONEBOOK-COMMENT")
rep(TPL,
    """/* v2.31-PHONEBOOK (item 42): public directory — no login required.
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
}""",
    """/* v2.32-PHONEBOOK (item 43): the directory is LIVE — no static data in
   either build. showPhonebook fetches GET /api/directory fresh from the
   server on every open (no cache, per the approved plan); search filters
   the fetched rows in memory. Offline (or no server) the list stays empty
   with a "connect to the server" message. Search is live over
   name/unit/office/post/internalPhone; Persian digits in the query are
   normalized to Latin so «۲۱۰۱» finds «2101». */
function pbNormDigits(s) { return String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
let pbRows = null; /* rows from the last live fetch, or null before the first fetch */
let pbOffline = false;
function pbRenderRows(q) {
  const list = document.getElementById('pbList'); if (!list) return;
  const query = pbNormDigits((q || '').trim());
  const rows = (pbRows || []).filter(e => {
    if (!query) return true;
    const hay = pbNormDigits([e.name, e.unit, e.office, e.post, e.internalPhone].join(' '));
    return hay.indexOf(query) >= 0;
  });
  const c = document.getElementById('pbCount');
  if (c) c.textContent = pbOffline ? '' : faNum(rows.length) + ' نفر';
  list.innerHTML = pbOffline
    ? '<p class="pb-empty">برای دیدن دفترچه به سرور وصل شوید.</p>'
    : (rows.length ? rows.map(e =>
      '<div class="pb-row"><div><div class="pb-name">' + esc(e.name) + '</div><div class="pb-meta">' + esc(e.post || '') + ' • ' + esc(e.unit || '') + (e.office ? ' • ' + esc(e.office) : '') + '</div></div><span class="pb-tel">' + esc(e.internalPhone || '') + '</span></div>'
    ).join('') : '<p class="pb-empty">موردی با این جست‌وجو پیدا نشد.</p>');
}
function renderPhonebook(q) { pbRenderRows(q); }
async function showPhonebook() {
  const v = document.getElementById('phonebookView'); if (!v) return;
  const bg = document.getElementById('loginBg'); const pbg = document.getElementById('pbBg');
  if (bg && pbg && bg.style.backgroundImage) pbg.style.backgroundImage = bg.style.backgroundImage;
  v.style.display = 'flex';
  const s = document.getElementById('pbSearch'); if (s) { s.value = ''; }
  pbRows = []; pbOffline = false; pbRenderRows('');
  if (s) s.focus();
  if (!store.online || !store.serverUrl) { pbOffline = true; pbRenderRows(''); return; }
  try {
    const r = await store._fetch('/api/directory', {}, 8000);
    const j = await r.json().catch(() => ({}));
    pbRows = Array.isArray(j.entries) ? j.entries : (Array.isArray(j) ? j : []);
    pbOffline = false;
  } catch (e) { pbRows = []; pbOffline = true; }
  pbRenderRows(s ? s.value : '');
}""",
    "v2.32-PHONEBOOK-RENDER")

# ================= AD ACCESS HELPERS (plan §2(د)) =================
# Inserted right before the supervisor-settings section. adCan() /
# adCanEditField() read the per-role tables from /api/ad/status
# (adStatusCache.perms / .fieldPerms); the supervisor's full view is
# all-true. Before the first status load (or offline) non-supervisors
# get "deny" — the server enforces the same rules, so a stale-deny only
# hides a button until the status loads.
rep(TPL,
    "/* ---- supervisor settings ---- */\nfunction renderAdSettings() {",
    """/* v2.32-ADACCESS (plan §2(د)): per-role AD permissions from /api/ad/status.
   The supervisor's full view is all-true. Before the first status load
   (or offline) non-supervisors get "deny" — the server enforces the same
   rules, so a stale-deny only hides a button until the status loads. */
function adPerms() { return (adStatusCache && adStatusCache.perms) || {}; }
function adCan(action) {
  if (pencilIsSup()) return true;
  return !!adPerms()[action];
}
function adFieldPerms() { return (adStatusCache && adStatusCache.fieldPerms) || {}; }
function adCanEditField(key) {
  if (pencilIsSup()) return true;
  return !!adFieldPerms()[key];
}
/* v2.32-ADFIELDS: show/hide user-form fields by the AD fieldShow table
   and mark AD-synced fields with the "change it in AD" hint. Runs on
   every user-form open (editUser/resetUserForm) and after each status
   refresh. A field the server never lists stays visible (safe default). */
const AD_FORM_FIELD_IDS = { internalPhone: 'uInternalPhone', post: 'uPost', orgTitle: 'uOrgTitle', status: 'uStatus', employmentType: 'uEmploymentType', returnDate: 'uReturnDate', note: 'uNote', email: 'uEmail', accesses: 'userAccessesWrap', adDn: 'uAdDn', adSam: 'uAdSam' };
const AD_DEFAULT_FIELD_PERMS = { internalPhone: true, post: true, orgTitle: true }; /* v2.32-ADACCESS: the effective default when a role has no explicit field table yet (server-side adDefaultFieldPerms) */
function adFieldShow(key) {
  const fs = (adStatusCache && adStatusCache.fieldShow) || null;
  if (!fs || fs[key] === undefined) return true;
  return !!fs[key];
}
function adFieldSynced(key) {
  const fs = (adStatusCache && adStatusCache.fieldSync) || null;
  return !!(fs && fs[key]);
}
function applyAdFieldVisibility() {
  Object.keys(AD_FORM_FIELD_IDS).forEach(key => {
    const el = document.getElementById(AD_FORM_FIELD_IDS[key]);
    if (!el) return;
    const show = adFieldShow(key);
    if (key === 'accesses') {
      const h = el.previousElementSibling;
      if (h && h.tagName === 'H3') h.style.display = show ? '' : 'none';
      el.style.display = show ? '' : 'none';
    } else {
      const label = el.closest('label');
      if (label) { if (!show) label.style.display = 'none'; else if (key !== 'returnDate') label.style.display = ''; }
      else el.style.display = show ? '' : 'none';
    }
    let hint = document.getElementById('adSyncHint-' + key);
    if (adFieldSynced(key) && show) {
      if (!hint) {
        hint = document.createElement('span');
        hint.id = 'adSyncHint-' + key;
        hint.className = 'hint ad-sync-hint';
        hint.textContent = 'این فیلد از AD سینک می‌شود — تغییرش را در AD بدهید.';
        (el.parentNode || el).appendChild(hint);
      }
      hint.style.display = '';
    } else if (hint) hint.style.display = 'none';
  });
}
/* v2.32-ADACCESS: disables the user-form fields the current role may not
   edit by hand (plan §2(د)). Only on EDIT of an existing record — a new
   user is supervisor-only, so a fresh form stays fully editable. */
function applyFieldPermsToUserForm() {
  const ids = AD_FORM_FIELD_IDS;
  if (!editingUserId) {
    Object.keys(ids).forEach(key => { const el = document.getElementById(ids[key]); if (el && key !== 'accesses') el.disabled = false; });
    return;
  }
  Object.keys(ids).forEach(key => {
    const el = document.getElementById(ids[key]);
    if (!el) return;
    const ok = adCanEditField(key);
    if (key === 'accesses') {
      el.querySelectorAll('input,textarea,select,button').forEach(i => { i.disabled = !ok; });
      const t = document.getElementById('uAccessToggle'); if (t) t.disabled = !ok;
      return;
    }
    el.disabled = !ok;
  });
}
/* ---- supervisor settings ---- */
function renderAdSettings() {""",
    "v2.32-ADACCESS-HELPERS", skip="function adCan(action) {")

# ================= AD SETTINGS: sync + access sections =================
# The sync + access HTML builders (called from renderAdSettings).
rep(TPL,
    "/* ---- supervisor settings ---- */\nfunction renderAdSettings() {",
    """/* v2.32-ADSYNC (item 44): the sync subsection of the AD settings —
   enable switch (supervisor-only), interval, the per-field show/sync
   table, the manual sync button and the last-sync line. */
function adSyncSectionHtml(st, settings, isSup) {
  const syncCat = (st.adSyncCatalog || []);
  const fieldShow = settings.fieldShow || st.fieldShow || {};
  const fieldSync = settings.fieldSync || st.fieldSync || {};
  const canInterval = isSup || adCan('changeInterval');
  const canFields = isSup || adCan('changeFields');
  const canSyncNow = isSup || adCan('syncNow');
  const lastSync = settings.lastSyncAt
    ? ('آخرین سینک: ' + esc(settings.lastSyncAt) + (settings.lastSyncResult ? ' — ' + esc(settings.lastSyncResult) : ''))
    : 'هنوز سینکی انجام نشده است.';
  let h = '<h4 style="margin:14px 0 2px">همگام‌سازی خودکار با AD</h4>'
    + '<p class="hint">هر چند ساعت یک بار، فیلدهای تیک‌خورده از AD خوانده و روی رکوردهای سامانه می‌نشیند. وقتی تیک سینک روشن است AD برنده است. سینک هیچ رکورد تازه‌ای نمی‌سازد و چیزی را حذف یا غیرفعال نمی‌کند.</p>'
    + '<div class="form-grid">'
    + '<label>همگام‌سازی خودکار<input id="adSyncEnabled" type="checkbox" ' + (settings.syncEnabled ? 'checked' : '') + (isSup ? '' : ' disabled') + '></label>'
    + '<label>فاصله سینک (ساعت، ۱ تا ۲۴)<input id="adSyncInterval" type="number" min="1" max="24" dir="ltr" style="text-align:left" value="' + (settings.syncIntervalHours || 6) + '"' + (canInterval ? '' : ' disabled') + '></label>'
    + '</div>'
    + (isSup ? '' : '<p class="hint">روشن/خاموش‌کردن کلی سینک فقط با سرپرست است.</p>');
  h += '<table class="deliv-table" style="margin-top:6px"><tr><th>فیلد AD</th><th>در سامانه باشد</th><th>با AD سینک شود</th></tr>' + syncCat.map(d => {
    const show = fieldShow[d.key] !== undefined ? !!fieldShow[d.key] : !!d.showDefault;
    const sync = fieldSync[d.key] !== undefined ? !!fieldSync[d.key] : !!d.syncDefault;
    return '<tr><td>' + esc(d.fa) + (d.showLocked ? ' <span class="meta">(همیشه)</span>' : '') + '</td>'
      + '<td><input type="checkbox" class="adFieldShow" data-key="' + esc(d.key) + '"' + (show ? ' checked' : '') + ((d.showLocked || !canFields) ? ' disabled' : '') + '></td>'
      + '<td>' + (d.syncNA ? '<span class="meta">—</span>' : '<input type="checkbox" class="adFieldSync" data-key="' + esc(d.key) + '"' + (sync ? ' checked' : '') + ((!canFields || !show) ? ' disabled' : '') + '>') + '</td></tr>';
  }).join('') + '</table>';
  h += '<div class="row" style="margin-top:8px">'
    + (canSyncNow ? '<button class="btn" id="adSyncNowBtn" type="button">همگام‌سازی اکنون</button>' : '')
    + '<span class="meta" id="adSyncLine">' + lastSync + '</span></div>';
  return h;
}
/* v2.32-ADACCESS (plan §2(د)): the per-role AD tables — supervisor-only.
   7 actions × 4 roles and 11 user-form fields × 4 roles. A role with no
   explicit field table yet shows the effective default (internalPhone,
   post, orgTitle) — the same default the server applies. */
const AD_ACCESS_ROLES = [['role-op', 'راهبر'], ['role-net', 'کارشناس شبکه و سخت‌افزار'], ['role-sw', 'کارشناس نرم‌افزار'], ['role-guest', 'مهمان']];
function adAccessSectionHtml(st, settings) {
  const actions = st.adPermCatalog || [];
  const fields = st.adFieldCatalog || [];
  const rp = settings.adRolePerms || {};
  const fp = settings.adFieldPerms || {};
  const cell = (cls, role, key, on) => '<td><input type="checkbox" class="' + cls + '" data-role="' + esc(role) + '" data-key="' + esc(key) + '"' + (on ? ' checked' : '') + '></td>';
  let h = '<h4 style="margin:14px 0 2px">دسترسی گروه‌ها به AD</h4>'
    + '<p class="hint">سرپرست مشخص می‌کند هر نقش چه کارهایی با AD می‌تواند بکند. پیش‌فرض همه خاموش است (فقط سرپرست). اجرا سمت سرور است — نقش بدون تیک از سرور 403 می‌گیرد، نه فقط پنهان‌شدن دکمه.</p>'
    + '<table class="deliv-table"><tr><th>کنش</th>' + AD_ACCESS_ROLES.map(r => '<th>' + esc(r[1]) + '</th>').join('') + '</tr>'
    + actions.map(d => '<tr><td>' + esc(d.fa) + '</td>' + AD_ACCESS_ROLES.map(r => cell('adRolePerm', r[0], d.key, !!((rp[r[0]] || {})[d.key]))).join('') + '</tr>').join('') + '</table>';
  h += '<h4 style="margin:14px 0 2px">دسترسی فیلدی در فرم کاربر</h4>'
    + '<p class="hint">کدام فیلدها را هر نقش می‌تواند دستی ویرایش کند. پیش‌فرض هر نقش فقط تلفن داخلی، نقش سازمانی و سمت است. شش فیلد کلیدی (کد ملی، نام، نام خانوادگی، واحد، OU، محل) اینجا نیستند — قفل فیلد کلیدی (v2.17) حاکم آن‌هاست.</p>'
    + '<table class="deliv-table"><tr><th>فیلد</th>' + AD_ACCESS_ROLES.map(r => '<th>' + esc(r[1]) + '</th>').join('') + '</tr>'
    + fields.map(d => '<tr><td>' + esc(d.fa) + '</td>' + AD_ACCESS_ROLES.map(r => { const eff = fp[r[0]] || AD_DEFAULT_FIELD_PERMS; return cell('adFieldPerm', r[0], d.key, !!eff[d.key]); }).join('') + '</tr>').join('') + '</table>';
  return h;
}
/* ---- supervisor settings ---- */
function renderAdSettings() {""",
    "v2.32-ADSYNC-SECTION", skip="function adSyncSectionHtml(")

# renderAdSettings: the sup-only gate becomes the viewSettings gate.
rep(TPL,
    """  if (admin.levelRank(admin.level) < 2) {
    box.innerHTML = '<p class="meta">فقط سرپرست می‌تواند اتصال AD را تنظیم کند.</p>';
    return;
  }
  const st = adStatusCache || {};
  const ouMap = st.ouMap || {};""",
    """  const isSup = pencilIsSup(); /* v2.32-ADACCESS (plan §2(د)): a role with the viewSettings tick may open the AD card (read-only connection, sync per its ticks); the access tables stay supervisor-only */
  if (!isSup && !adCan('viewSettings')) {
    box.innerHTML = '<p class="meta">فقط سرپرست می‌تواند اتصال AD را تنظیم کند.</p>';
    return;
  }
  const st = adStatusCache || {};
  const settings = st.settings || {};
  const ouMap = st.ouMap || {};""",
    "v2.32-ADACCESS-SETTINGS-GATE")
# renderAdSettings: the lock box is supervisor-only now.
rep(TPL,
    "  box.innerHTML = '<div style=\"border:1px solid var(--line);border-radius:var(--radius);padding:10px;margin-bottom:10px\"><h4 style=\"margin:0 0 4px\">قفل ایمنی AD</h4><!--v2.28-AD-SAFETY-LOCK--><p class=\"hint\" id=\"adLockNote\"></p><button class=\"btn\" id=\"adLockBtn\" type=\"button\">بازکردن قفل ایمنی AD</button></div>'",
    "  box.innerHTML = (isSup ? '<div style=\"border:1px solid var(--line);border-radius:var(--radius);padding:10px;margin-bottom:10px\"><h4 style=\"margin:0 0 4px\">قفل ایمنی AD</h4><!--v2.28-AD-SAFETY-LOCK--><p class=\"hint\" id=\"adLockNote\"></p><button class=\"btn\" id=\"adLockBtn\" type=\"button\">بازکردن قفل ایمنی AD</button></div>' : '') /* v2.32-ADACCESS: the safety lock is supervisor-only */",
    "v2.32-ADACCESS-LOCKBOX")
# renderAdSettings: the sync section goes in before the save row.
rep(TPL,
    "    + '<div class=\"row\" style=\"margin-top:8px\"><button class=\"btn accent\" id=\"adSaveBtn\" type=\"button\">ثبت اتصال AD</button>'",
    "    + adSyncSectionHtml(st, settings, isSup) /* v2.32-ADSYNC (item 44) */\n    + '<div class=\"row\" style=\"margin-top:8px\"><button class=\"btn accent\" id=\"adSaveBtn\" type=\"button\">ثبت اتصال AD</button>'",
    "v2.32-ADSYNC-INSERT")
# renderAdSettings: the access tables go in before the status line (sup only).
rep(TPL,
    "    + '<p class=\"meta\" id=\"adStatusLine\">' + (st.configured ? 'پیکربندی شده: ' + esc(st.host || '') : 'هنوز پیکربندی نشده است.') + '</p>'",
    "    + (isSup ? adAccessSectionHtml(st, settings) : '') /* v2.32-ADACCESS (plan §2(د)): the group-access tables are supervisor-only */\n    + '<p class=\"meta\" id=\"adStatusLine\">' + (st.configured ? 'پیکربندی شده: ' + esc(st.host || '') : 'هنوز پیکربندی نشده است.') + '</p>'",
    "v2.32-ADACCESS-INSERT")
# renderAdSettings wiring: the save button is open to any operator now
# (the server enforces each part); the test button stays supervisor-only.
rep(TPL,
    "  document.getElementById('adSaveBtn').onclick = () => requireAdmin('تنظیمات AD', adSaveSettings, 'sup');",
    "  document.getElementById('adSaveBtn').onclick = () => requireAdmin('تنظیمات AD', adSaveSettings, 'op'); /* v2.32-ADACCESS: any operator may save; the server enforces each part (connection stays sup-only, interval/fields need their ticks, access tables stay sup-only) */",
    "v2.32-ADACCESS-SAVE-LEVEL")
# renderAdSettings wiring: read-only connection for non-sup + sync-now +
# the show/sync tick coupling.
rep(TPL,
    "  const _lkb = document.getElementById('adLockBtn'); if (_lkb) _lkb.onclick = () => adLockFlow();",
    """  const _lkb = document.getElementById('adLockBtn'); if (_lkb) _lkb.onclick = () => adLockFlow();
  if (!isSup) { /* v2.32-ADACCESS: the connection is read-only for a role that only views the AD settings */
    ['adEnabled', 'adHost', 'adDomain', 'adPort', 'adTlsMode', 'adBaseDN', 'adBindDN', 'adBindPw', 'adAllowInsecure'].forEach(id => { const el = document.getElementById(id); if (el) el.disabled = true; });
    const _tb = document.getElementById('adTestBtn'); if (_tb) _tb.style.display = 'none';
  }
  const _snb = document.getElementById('adSyncNowBtn'); if (_snb) _snb.onclick = () => adSyncNow(); /* v2.32-ADSYNC */
  const _canFields = isSup || adCan('changeFields'); /* v2.32-ADSYNC: a sync tick needs its show tick */
  document.querySelectorAll('.adFieldShow').forEach(c => c.addEventListener('change', () => {
    const s = document.querySelector('.adFieldSync[data-key="' + c.dataset.key + '"]');
    if (s) s.disabled = !c.checked || !_canFields;
  }));""",
    "v2.32-ADACCESS-SETTINGS-WIRING")

# adSaveSettings: send the sync + access parts when they were rendered.
rep(TPL,
    """    ouMap
  };
  if (err) err.textContent = '';""",
    """    ouMap
  };
  /* v2.32-ADSYNC + v2.32-ADACCESS: sync + access parts — only when the
     section rendered them; omitted parts keep the stored value. */
  const _se = document.getElementById('adSyncEnabled'); if (_se) body.syncEnabled = _se.checked;
  const _si = document.getElementById('adSyncInterval'); if (_si) { const _iv = parseInt(_si.value, 10); if (_iv >= 1 && _iv <= 24) body.syncIntervalHours = _iv; }
  const _fs = {}, _fy = {};
  document.querySelectorAll('.adFieldShow').forEach(c => { _fs[c.dataset.key] = !!c.checked; });
  document.querySelectorAll('.adFieldSync').forEach(c => { _fy[c.dataset.key] = !!c.checked; });
  if (Object.keys(_fs).length) { body.fieldShow = _fs; body.fieldSync = _fy; }
  const _rp = {}, _fp = {};
  document.querySelectorAll('.adRolePerm').forEach(c => { (_rp[c.dataset.role] = _rp[c.dataset.role] || {})[c.dataset.key] = !!c.checked; });
  document.querySelectorAll('.adFieldPerm').forEach(c => { (_fp[c.dataset.role] = _fp[c.dataset.role] || {})[c.dataset.key] = !!c.checked; });
  if (Object.keys(_rp).length) { body.adRolePerms = _rp; body.adFieldPerms = _fp; }
  if (err) err.textContent = '';""",
    "v2.32-ADSYNC-SAVE")

# Manual sync trigger + polling (v2.32-ADSYNC). Inserted before adTestConnection.
rep(TPL,
    """// تست اتصال AD.
// Tests the AD connection.
async function adTestConnection() {""",
    """/* v2.32-ADSYNC (item 44): manual sync — the server runs the cycle in
   the background; poll /api/ad/status until it finishes (max ~60s). */
async function adSyncNow() {
  const btn = document.getElementById('adSyncNowBtn');
  const line = document.getElementById('adSyncLine');
  if (btn) btn.disabled = true;
  if (line) line.textContent = 'در حال همگام‌سازی…';
  try {
    await adCall('/api/ad/sync-now', {});
    toast('همگام‌سازی شروع شد.');
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 2000));
      const j = await adRefreshStatus();
      if (j && !j.syncRunning) break;
    }
    renderAdSettings();
  } catch (e) {
    if (line) line.textContent = 'همگام‌سازی ناموفق: ' + e.message;
    toast('خطا در همگام‌سازی: ' + e.message);
  }
  if (btn) btn.disabled = false;
}
// تست اتصال AD.
// Tests the AD connection.
async function adTestConnection() {""",
    "v2.32-ADSYNC-NOW")

# adRefreshStatus: re-run the nav after every status load, so a role with
# the viewSettings tick gets its settings button + AD-only card (plan §2(د)).
rep(TPL,
    """    adStatusCache = j;
    adApplyLockUI();
    if (chip) chip.textContent = j.configured ? 'AD: پیکربندی شده (' + j.host + ')' : 'AD: پیکربندی نشده';
    const line = document.getElementById('adStatusLine');
    if (line && j.configured) line.textContent = 'متصل به ' + j.host + ' — ' + j.baseDN;
    return j;""",
    """    adStatusCache = j;
    adApplyLockUI();
    if (chip) chip.textContent = j.configured ? 'AD: پیکربندی شده (' + j.host + ')' : 'AD: پیکربندی نشده';
    const line = document.getElementById('adStatusLine');
    if (line && j.configured) line.textContent = 'متصل به ' + j.host + ' — ' + j.baseDN;
    if (typeof updateSupLogNav === 'function') { try { updateSupLogNav(); } catch (e) {} } /* v2.32-ADACCESS: the settings nav follows the loaded perms */
    return j;""",
    "v2.32-ADACCESS-STATUS-HOOK")

# ================= SETTINGS NAV FOR viewSettings (plan §2(د)) =================
rep(TPL,
    """function canView(v) {
  if (!v) return true;
  if (admin.level === 'none') return v === 'home'; /* v2.30-SUPLOG (item 7): while logged out only home is viewable — a logged-out deep link must not switch the view (and its hash) away before login */
  if (admin.levelRank(admin.level) >= 2) return true;""",
    """function canView(v) {
  if (!v) return true;
  if (admin.level === 'none') return v === 'home'; /* v2.30-SUPLOG (item 7): while logged out only home is viewable — a logged-out deep link must not switch the view (and its hash) away before login */
  if (v === 'settings' && adCan('viewSettings')) return true; /* v2.32-ADACCESS: a role with the viewSettings tick may open the settings page (AD card only) */
  if (admin.levelRank(admin.level) >= 2) return true;""",
    "v2.32-ADACCESS-CANVIEW")
rep(TPL,
    """  const sb = document.getElementById('serverBtn');
  if (sb) sb.style.display = (admin.level !== 'none' && admin.levelRank(admin.level) < 2) ? 'none' : '';""",
    """  const sb = document.getElementById('serverBtn');
  if (sb) sb.style.display = (admin.level !== 'none' && admin.levelRank(admin.level) < 2 && !adCan('viewSettings')) ? 'none' : ''; /* v2.32-ADACCESS: the settings button shows for a role with the viewSettings tick */
  /* v2.32-ADACCESS: a role that may only view the AD settings sees just the AD card; other roles see no cards at all (they cannot open settings). */
  const _isSupNav = admin.levelRank(admin.level) >= 2;
  document.querySelectorAll('#settingsCards .set-card').forEach(c => {
    c.style.display = (_isSupNav || (adCan('viewSettings') && c.getAttribute('data-setsec') === 'ad')) ? '' : 'none';
  });""",
    "v2.32-ADACCESS-NAV")
# serverBtn: the supervisor panels (roster etc.) must not render for a
# non-supervisor opening the settings page.
rep(TPL,
    """  document.getElementById('serverStatus').textContent = store.mode === 'network' ? 'وضعیت: متصل به سرور' : 'وضعیت: سرور در دسترس نیست';
  refreshAdminSettings();
  renderSettingsManagers(); /*UNIFIED-v1: reference-list managers */""",
    """  document.getElementById('serverStatus').textContent = store.mode === 'network' ? 'وضعیت: متصل به سرور' : 'وضعیت: سرور در دسترس نیست';
  if (pencilIsSup()) { refreshAdminSettings(); renderSettingsManagers(); } /* v2.32-ADACCESS: the roster/panels render only for the supervisor */""",
    "v2.32-ADACCESS-SERVERBTN")

# ================= KEY LOCK: post leaves v2.17 (option B, plan §2(د)) =================
# The org post is now governed by the AD field table, not the key lock.
rep(TPL,
    """/* v2.17-KEY-LOCK: key identity/ابلاغ fields on a user record. Only the supervisor (or an operator the supervisor granted) may change them on an EXISTING record. Creating a new user is still allowed (initial values, not a change); the server enforces the same rule on both save paths (roles.go reinjectKeyFields, records.go).
   آیتم‌های کلیدی رکورد کاربر: نام، کد ملی، ابلاغ (نقش سازمانی)، واحد و محل. */
const USER_KEY_FIELDS = ['nationalId', 'firstName', 'lastName', 'post', 'unit', 'ou', 'office'];""",
    """/* v2.17-KEY-LOCK: key identity fields on a user record. Only the supervisor (or an operator the supervisor granted) may change them on an EXISTING record. Creating a new user is still allowed (initial values, not a change); the server enforces the same rule on both save paths (roles.go reinjectKeyFields, records.go).
   آیتم‌های کلیدی رکورد کاربر: نام، کد ملی، واحد و محل. The org post left the key lock in v2.32 (option B, plan §2(د)): it is governed by the AD field table now. */
const USER_KEY_FIELDS = ['nationalId', 'firstName', 'lastName', 'unit', 'ou', 'office']; /* v2.32-ADACCESS: 'post' removed — the field table governs it */""",
    "v2.32-ADACCESS-KEYFIELDS")
rep(TPL,
    "  const _keyIds = { nationalId: 'uNid', firstName: 'uFirstName', lastName: 'uLastName', post: 'uPost', unit: 'uUnit', ou: 'uOu', office: 'uOffice' };",
    "  const _keyIds = { nationalId: 'uNid', firstName: 'uFirstName', lastName: 'uLastName', unit: 'uUnit', ou: 'uOu', office: 'uOffice' }; /* v2.32-ADACCESS: no 'post' — the field table governs it */",
    "v2.32-ADACCESS-KEYIDS")
rep(TPL,
    "      nid = normNationalId(u.nationalId); firstName = u.firstName || ''; lastName = u.lastName || ''; unit = u.unit || ''; post = u.post || ''; ou = u.ou || ''; office = u.office || '';",
    "      nid = normNationalId(u.nationalId); firstName = u.firstName || ''; lastName = u.lastName || ''; unit = u.unit || ''; ou = u.ou || ''; office = u.office || ''; /* v2.32-ADACCESS: no post restore here — the field table restores it below */",
    "v2.32-ADACCESS-KEYRESTORE")
rep(TPL,
    '<p class="meta" id="userKeyLockNote" style="display:none">آیتم‌های کلیدی (نام، کد ملی، ابلاغ، واحد/محل) قفل است — فقط سرپرست یا با دسترسی سرپرست قابل تغییر است.</p> <!-- v2.17-KEY-LOCK -->',
    '<p class="meta" id="userKeyLockNote" style="display:none">آیتم‌های کلیدی (نام، کد ملی، واحد/محل) قفل است — فقط سرپرست یا با دسترسی سرپرست قابل تغییر است.</p> <!-- v2.17-KEY-LOCK --> <!-- v2.32-ADACCESS: «ابلاغ» out — post is under the field table now -->',
    "v2.32-ADACCESS-KEYNOTE")

# ================= USER FORM: email field (v2.32-ADFIELDS) =================
rep(TPL,
    """        <label>شماره تلفن داخلی<input id="uInternalPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۲۱۰۱"></label>""",
    """        <label>شماره تلفن داخلی<input id="uInternalPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۲۱۰۱"></label>
        <label>ایمیل<input id="uEmail" dir="ltr" style="text-align:left" placeholder="مثلاً name@shahrdari.local"></label> <!-- v2.32-ADFIELDS (item 44): AD mail field -->""",
    "v2.32-ADFIELDS-EMAIL-LABEL")
rep(TPL,
    "  u.internalPhone = u.internalPhone || ''; /*UNIFIED-v1 (item 9) */",
    "  u.internalPhone = u.internalPhone || ''; /*UNIFIED-v1 (item 9) */\n  u.email = u.email || ''; /* v2.32-ADFIELDS (item 44): AD mail */",
    "v2.32-ADFIELDS-NORMALIZE")
# saveUser: read the email + make the field locals mutable for the restores.
rep(TPL,
    """  const internalPhone = (document.getElementById('uInternalPhone') ? document.getElementById('uInternalPhone').value.trim() : '');
  const orgTitle = (document.getElementById('uOrgTitle') ? document.getElementById('uOrgTitle').value.trim() : ''); /*v2.4: B8 */
  const adDn = (document.getElementById('uAdDn') ? document.getElementById('uAdDn').value.trim() : '');
  const adCreateChecked = !!((document.getElementById('uAdCreateChk') || {}).checked); /*v2.28-AD-CREATE-ON-ADD: read before resetUserForm clears the form*/
  const adSam = (document.getElementById('uAdSam') ? document.getElementById('uAdSam').value.trim() : '');""",
    """  let internalPhone = (document.getElementById('uInternalPhone') ? document.getElementById('uInternalPhone').value.trim() : '');
  let orgTitle = (document.getElementById('uOrgTitle') ? document.getElementById('uOrgTitle').value.trim() : ''); /*v2.4: B8 */
  let email = (document.getElementById('uEmail') ? document.getElementById('uEmail').value.trim() : ''); /* v2.32-ADFIELDS */
  let adDn = (document.getElementById('uAdDn') ? document.getElementById('uAdDn').value.trim() : '');
  const adCreateChecked = !!((document.getElementById('uAdCreateChk') || {}).checked); /*v2.28-AD-CREATE-ON-ADD: read before resetUserForm clears the form*/
  let adSam = (document.getElementById('uAdSam') ? document.getElementById('uAdSam').value.trim() : '');""",
    "v2.32-ADFIELDS-SAVE-READ")
rep(TPL,
    """  const status = document.getElementById('uStatus').value;
  const empType = (document.getElementById('uEmploymentType') ? document.getElementById('uEmploymentType').value : 'et-rasmi'); /* v2.30-EMPTYPE */""",
    """  let status = document.getElementById('uStatus').value; /* v2.32-ADACCESS: let — the field-table restore below may overwrite it */
  let empType = (document.getElementById('uEmploymentType') ? document.getElementById('uEmploymentType').value : 'et-rasmi'); /* v2.30-EMPTYPE */ /* v2.32-ADACCESS: let — same */""",
    "v2.32-ADFIELDS-SAVE-STATUS")
rep(TPL,
    """  const accesses = collectUserAccesses();
  const note = document.getElementById('uNote').value.trim();""",
    """  let accesses = collectUserAccesses(); /* v2.32-ADACCESS: let — the field-table restore below may overwrite it */
  let note = document.getElementById('uNote').value.trim(); /* v2.32-ADACCESS: let — same */""",
    "v2.32-ADFIELDS-SAVE-NOTE")
# saveUser edit branch: the field-table restore (after the key-lock restore).
rep(TPL,
    """    if (nid && nid !== normNationalId(u.nationalId)) { /*UNIFIED-v1: no duplicate check on an empty nationalId */""",
    """    if (!pencilIsSup()) { /* v2.32-ADACCESS: without the field tick, the stored value wins (the form disables the field; this guards a tampered DOM — the server enforces the same rule). */
      if (!adCanEditField('internalPhone')) internalPhone = u.internalPhone || '';
      if (!adCanEditField('post')) post = u.post || '';
      if (!adCanEditField('orgTitle')) orgTitle = u.orgTitle || '';
      if (!adCanEditField('status')) status = u.status || '';
      if (!adCanEditField('employmentType')) empType = empTypeIdOf(u);
      if (!adCanEditField('returnDate')) returnDate = u.returnDate || '';
      if (!adCanEditField('note')) note = u.note || '';
      if (!adCanEditField('email')) email = u.email || '';
      if (!adCanEditField('accesses')) accesses = (u.accesses || []).map(a => Object.assign({}, a));
      if (!adCanEditField('adDn')) adDn = u.adDn || '';
      if (!adCanEditField('adSam')) adSam = u.adSam || '';
    }
    if (nid && nid !== normNationalId(u.nationalId)) { /*UNIFIED-v1: no duplicate check on an empty nationalId */""",
    "v2.32-ADACCESS-SAVE-RESTORE")
# saveUser edit branch: store the email.
rep(TPL,
    "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone; u.adDn = adDn; u.adSam = adSam; u.orgTitle = orgTitle; /*UNIFIED-v1 item 9; v2.4: B8 */",
    "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone; u.adDn = adDn; u.adSam = adSam; u.orgTitle = orgTitle; u.email = email; /*UNIFIED-v1 item 9; v2.4: B8; v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-SAVE-STORE")
# saveUser new-record branch: carry the email.
rep(TPL,
    "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone, orgTitle, adDn, adSam, /*v2.4: B8 */",
    "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone, orgTitle, adDn, adSam, email, /*v2.4: B8; v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-SAVE-NEW")
# editUser: fill the email, orgTitle follows the field table, then apply
# the field perms + visibility.
rep(TPL,
    "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = u.internalPhone || '';",
    "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = u.internalPhone || '';\n  const _uem = document.getElementById('uEmail'); if (_uem) _uem.value = u.email || ''; /* v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-EDIT-FILL")
rep(TPL,
    "  const _uorg = document.getElementById('uOrgTitle'); if (_uorg) { _uorg.value = u.orgTitle || ''; _uorg.disabled = !pencilIsSup(); } /*v2.4: B8 — سمت سازمانی فقط سرپرست */",
    "  const _uorg = document.getElementById('uOrgTitle'); if (_uorg) { _uorg.value = u.orgTitle || ''; _uorg.disabled = !adCanEditField('orgTitle'); } /* v2.32-ADACCESS: سمت سازمانی زیر جدول دسترسی فیلدی است (پیش‌فرض: قابل ویرایش) */",
    "v2.32-ADACCESS-EDIT-ORGTITLE")
rep(TPL,
    "  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: key fields are read-only without the grant */",
    "  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: key fields are read-only without the grant */\n  applyFieldPermsToUserForm(); applyAdFieldVisibility(); /* v2.32-ADACCESS + v2.32-ADFIELDS */",
    "v2.32-ADACCESS-EDIT-APPLY")
# resetUserForm: clear the email, orgTitle follows the field table, apply
# the field perms + visibility on the fresh form.
rep(TPL,
    "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = '';",
    "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = '';\n  const _uem0 = document.getElementById('uEmail'); if (_uem0) _uem0.value = ''; /* v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-RESET-CLEAR")
rep(TPL,
    "  const _uorg = document.getElementById('uOrgTitle'); if (_uorg) { _uorg.value = ''; _uorg.disabled = !pencilIsSup(); } /*v2.4: B8 — سمت سازمانی فقط سرپرست */",
    "  const _uorg = document.getElementById('uOrgTitle'); if (_uorg) { _uorg.value = ''; _uorg.disabled = !adCanEditField('orgTitle'); } /* v2.32-ADACCESS: سمت سازمانی زیر جدول دسترسی فیلدی است */",
    "v2.32-ADACCESS-RESET-ORGTITLE")
rep(TPL,
    "  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: a fresh form (new user) has the key fields enabled */",
    "  applyKeyLockToUserForm(); /* v2.17-KEY-LOCK: a fresh form (new user) has the key fields enabled */\n  applyFieldPermsToUserForm(); applyAdFieldVisibility(); /* v2.32-ADACCESS + v2.32-ADFIELDS */",
    "v2.32-ADACCESS-RESET-APPLY")
# fillUserFromAD: email + the DN/sAM field ticks gate their own fill.
rep(TPL,
    """  setVal('uInternalPhone', u.telephoneNumber);
  setVal('uAdDn', u.dn);
  setVal('uAdSam', u.sam);""",
    """  setVal('uInternalPhone', u.telephoneNumber);
  if (adCanEditField('email')) setVal('uEmail', u.mail); /* v2.32-ADFIELDS */
  if (adCanEditField('adDn')) setVal('uAdDn', u.dn); /* v2.32-ADACCESS: the single fetch needs the DN/sAM field ticks to store its result */
  if (adCanEditField('adSam')) setVal('uAdSam', u.sam);""",
    "v2.32-ADFIELDS-FILL")
# updateAdLookupBtn: the fetchSingle tick gates the button (was sup-only).
rep(TPL,
    "  btn.disabled = !(pencilIsSup() && isValidNationalId(nid));",
    "  btn.disabled = !(adCan('fetchSingle') && isValidNationalId(nid)); /* v2.32-ADACCESS: the fetchSingle tick gates the single fetch */",
    "v2.32-ADACCESS-LOOKUPBTN")
# openAdBulkImport: the bulkImport tick gates it (was sup-only).
rep(TPL,
    "  if (!pencilIsSup()) { toast('ایمپورت گروهی از AD فقط با سرپرست است.'); return; } /* v2.28-AD-BULK-IMPORT */",
    "  if (!adCan('bulkImport')) { toast('ایمپورت گروهی از AD فقط با سرپرست یا نقش دارای دسترسی است.'); return; } /* v2.32-ADACCESS */",
    "v2.32-ADACCESS-BULK")
# uAdCreateWrap: the createUser tick gates it (was sup-only), in both spots.
rep(TPL,
    "  const _uacw = document.getElementById('uAdCreateWrap'); if (_uacw) _uacw.style.display = (pencilIsSup() && !adWritesLocked()) ? '' : 'none';",
    "  const _uacw = document.getElementById('uAdCreateWrap'); if (_uacw) _uacw.style.display = (adCan('createUser') && !adWritesLocked()) ? '' : 'none'; /* v2.32-ADACCESS: the createUser tick gates the AD creation checkbox */",
    "v2.32-ADACCESS-CREATEWRAP-RESET")
rep(TPL,
    "  if (cw) cw.style.display = (pencilIsSup() && !locked) ? '' : 'none';",
    "  if (cw) cw.style.display = (adCan('createUser') && !locked) ? '' : 'none'; /* v2.32-ADACCESS: the createUser tick gates the AD creation checkbox */",
    "v2.32-ADACCESS-CREATEWRAP-LOCK")
# adBulkToUser: carry the mail into the new record.
rep(TPL,
    "internalPhone: p.phone || '', orgTitle: p.title || '', status: 'در حال کار',",
    "internalPhone: p.phone || '', orgTitle: p.title || '', email: p.mail || '', status: 'در حال کار', /* v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-BULKTOUSER")
# CSV import: the «ایمیل» column maps into the record.
rep(TPL,
    "  const wanted = USER_EXPORT_HEADERS.concat(['نوع استخدام']);",
    "  const wanted = USER_EXPORT_HEADERS.concat(['نوع استخدام', 'ایمیل']); /* v2.32-ADFIELDS: the email column */",
    "v2.32-ADFIELDS-IMPORT-WANTED")
rep(TPL,
    "      g = { nationalId: nid, firstName, lastName, unit: get('واحد'), post: get('پست سازمانی'), ou: get('OU'), office: get('Office'), internalPhone: get('تلفن داخلی'), status: get('وضعیت'), statusDate: get('تاریخ تغییر وضعیت'), returnDate: get('تاریخ بازگشت'), note: get('یادداشت'), empType: hasEmp ? get('نوع استخدام') : '', accesses: [] };",
    "      g = { nationalId: nid, firstName, lastName, unit: get('واحد'), post: get('پست سازمانی'), ou: get('OU'), office: get('Office'), internalPhone: get('تلفن داخلی'), status: get('وضعیت'), statusDate: get('تاریخ تغییر وضعیت'), returnDate: get('تاریخ بازگشت'), note: get('یادداشت'), empType: hasEmp ? get('نوع استخدام') : '', email: get('ایمیل'), accesses: [] }; /* v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-IMPORT-G")
rep(TPL,
    "      if (!g.empType && hasEmp) g.empType = get('نوع استخدام');",
    "      if (!g.empType && hasEmp) g.empType = get('نوع استخدام');\n      if (!g.email) g.email = get('ایمیل'); /* v2.32-ADFIELDS */",
    "v2.32-ADFIELDS-IMPORT-ELSE")

# ================= BUILD (build_v2.py) =================
# The phonebook placeholder is gone from the template (item 43) — stop
# injecting it. (phonebook/directory.json was removed with the separate
# phonebook mini-app, deleted 22 Nov 2026 by user decision — everything is web-only now.)
dele(BUILD,
    "        '__PHONEBOOK_DATA__': read_json_compact(U / 'phonebook' / 'directory.json'),  # v2.31-PHONEBOOK (item 42): reference directory — injected in BOTH builds, like the book content (not pilot seed).\n",
    "v2.32-PHONEBOOK-BUILD")
# Version asserts follow the bump.
rep(BUILD,
    "    assert 'v2.31 • شبکه‌ای' in tpl  # v2.31",
    "    assert 'v2.32 • شبکه‌ای' in tpl  # v2.32",
    "v2.32-BUILD-ASSERT-SIDE")
rep(BUILD,
    '''    assert "const APP_VERSION = '2.31';" in tpl  # v2.31 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).''',
    '''    assert "const APP_VERSION = '2.32';" in tpl  # v2.32 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).''',
    "v2.32-BUILD-ASSERT-VER")
# Brand assets: small resized versions of the org logo/icon, generated at
# build time (never the full 143KB icon whole — see the assert below).
rep(BUILD,
    """def read_json_compact(p):""",
    """def brand_data_uri(path, size, fmt='PNG', quality=82):
    \"\"\"v2.32-BRAND (item 16): resize an org asset to a small data URI.
    The login logo (1536x408 JPEG) becomes ~360px wide; the icon
    (512x512 PNG, 143KB) becomes 48px (header), 32px (favicon) or 180px
    (apple-touch). The full files are never inlined.\"\"\"
    from PIL import Image
    import io
    im = Image.open(path)
    im.thumbnail(size, Image.LANCZOS)
    buf = io.BytesIO()
    if fmt == 'JPEG':
        im = im.convert('RGB')
        im.save(buf, 'JPEG', quality=quality)
        mime = 'image/jpeg'
    else:
        im.save(buf, 'PNG')
        mime = 'image/png'
    return 'data:' + mime + ';base64,' + base64.b64encode(buf.getvalue()).decode()


def read_json_compact(p):""",
    "v2.32-BRAND-HELPER")
rep(BUILD,
    """        '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf', 'rb').read()).decode(),
        '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf', 'rb').read()).decode(),""",
    """        '__FONT_REG__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim.ttf', 'rb').read()).decode(),
        '__FONT_BOLD__': base64.b64encode(open('/home/hatch/workspace/fonts/Samim-Bold.ttf', 'rb').read()).decode(),
        '__ORG_LOGO_DATA__': brand_data_uri(U / 'assets' / 'org-logo.jpg', (360, 360), 'JPEG'),  # v2.32-BRAND (item 16): login-page logo
        '__ORG_ICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (48, 48)),  # v2.32-BRAND: header icon
        '__ORG_FAVICON_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (32, 32)),  # v2.32-BRAND: favicon
        '__ORG_TOUCH_DATA__': brand_data_uri(U / 'assets' / 'org-icon.png', (180, 180)),  # v2.32-BRAND: apple-touch-icon""",
    "v2.32-BRAND-REPL")
rep(BUILD,
    """    for ph in repl:
        assert ph not in tpl, f'placeholder left: {ph}'""",
    """    for ph in repl:
        assert ph not in tpl, f'placeholder left: {ph}'
    # v2.32-BRAND: the full 143KB org icon must never be inlined whole —
    # only the small resized versions above go into the HTML.
    _full_icon_b64 = base64.b64encode((U / 'assets' / 'org-icon.png').read_bytes()).decode()
    assert _full_icon_b64[:200] not in tpl, 'full org icon inlined!'""",
    "v2.32-BRAND-ASSERT")

print("done:", len(done), "skipped:", len(skipped), "fails:", len(fails))
for f in fails:
    print("FAIL:", f)
if fails:
    sys.exit(1)
