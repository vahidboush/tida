#!/usr/bin/env python3
"""v2.28 template patches — anchor-based, idempotent, fail-loud.
Usage: python3 patch_v228.py   (from ~/workspace/kb-app/v2)
Applies to work/template-v2.html and build_v2.py (asserts).
Every replacement asserts its anchor occurs exactly the expected number
of times; a miss aborts with a clear error and writes nothing.
Markers: v2.28-SESSION-RESTORE, v2.28-SELECT-THEME, v2.28-DELIV-SETTINGS-WRAP,
v2.28-ABLGH-CORP-WARN, v2.28-ITEM28, v2.28-ITEM29, v2.28-ROLE-NET-DEFAULT.
"""
import sys

TPL = 'work/template-v2.html'
BUILD = 'build_v2.py'


def rep(text, old, new, expect=1, name='?'):
    n = text.count(old)
    if n != expect:
        sys.exit('FAIL [%s]: anchor occurs %d times, expected %d:\n%s' % (name, n, expect, old[:200]))
    return text.replace(old, new)


def main():
    with open(TPL, encoding='utf-8') as f:
        t = f.read()
    orig_len = len(t)

    # ---- version bump 2.27 -> 2.28 (template) ----
    t = rep(t, "const APP_VERSION = '2.27';", "const APP_VERSION = '2.28';", name='app-version')
    t = rep(t, '<div class="side-ver">v2.27 • شبکه‌ای</div> <!--v2.23--> <!--v2.7-ABLIGH-->',
            '<div class="side-ver">v2.28 • شبکه‌ای</div> <!--v2.23--> <!--v2.7-ABLIGH-->', name='side-ver')
    t = rep(t, 'اراک — v2.27 • <span id="footStats"></span></footer>',
            'اراک — v2.28 • <span id="footStats"></span></footer>', name='footer')

    # ---- 27b: global select rule (theme) ----
    t = rep(t,
        '.search-row input[type=search]:focus, .toolbar input[type=search]:focus, .card input:focus, .card textarea:focus, dialog input:focus, dialog select:focus, dialog textarea:focus { outline: none; border-color: var(--blue); }',
        '.search-row input[type=search]:focus, .toolbar input[type=search]:focus, .card input:focus, .card textarea:focus, dialog input:focus, dialog select:focus, dialog textarea:focus { outline: none; border-color: var(--blue); }\n'
        '/* v2.28-SELECT-THEME (item 27b): every <select> follows the theme (font, border, radius, colors). The OPEN dropdown list itself is drawn by the OS/browser and keeps the system font — no custom selects. */\n'
        'select { font-family: inherit; font-size: 14px; line-height: 1.5; padding: 5px 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); }\n'
        'select:focus { outline: none; border-color: var(--blue); }',
        name='select-theme')

    # ---- 27c: delivery-settings rows wrap/stack ----
    t = rep(t,
        '#view-settings .admin-sec, #view-settings .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 10px; margin: 6px 0; } /* v2.21-MGMT-PANEL; v2.25-SETTINGS-COMPACT: 12px/14px -> 8px/10px, margin 10px -> 6px */',
        '#view-settings .admin-sec, #view-settings .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 10px; margin: 6px 0; } /* v2.21-MGMT-PANEL; v2.25-SETTINGS-COMPACT: 12px/14px -> 8px/10px, margin 10px -> 6px */\n'
        '/* v2.28-DELIV-SETTINGS-WRAP (item 27c): the delivery-warning checkboxes ran off the page in one horizontal row — stack each row, let the text wrap. */\n'
        '#deliverySettingsBox { display: flex; flex-direction: column; gap: 6px; align-items: stretch; }\n'
        '#deliverySettingsBox > label { display: flex; align-items: flex-start; gap: 6px; flex-wrap: wrap; }\n'
        '#deliverySettingsBox > label > input[type=checkbox] { flex: none; margin-top: 3px; }\n'
        '#deliverySettingsBox > input { width: 100%; box-sizing: border-box; }',
        name='deliv-settings-wrap')

    # ---- 27a: persist the session token on every unlock (wrapped unlock) ----
    t = rep(t,
        "      admin.unlock = function (level, actorName, token, opts) {\n"
        "        _unlock(level, actorName, token, opts);\n"
        "        document.body.classList.remove('v2-locked');",
        "      admin.unlock = function (level, actorName, token, opts) {\n"
        "        _unlock(level, actorName, token, opts);\n"
        "        /* v2.28-SESSION-RESTORE (item 27a): persist the session token so a refresh can restore it. Validated server-side on boot (GET /api/admin/roster with the token); cleared on logout and when the server rejects it. Security note: the token lives in localStorage (same-origin only) and dies with the server-side 30-minute expiry. */\n"
        "        try { if (token) localStorage.setItem('kb-session-v1', JSON.stringify({ token: token, level: admin.level, roleId: admin.roleId, username: admin.username, accountId: admin.accountId, name: actorName, scopes: (admin.scopes || []).slice(), ts: Date.now() })); } catch (e) {}\n"
        "        document.body.classList.remove('v2-locked');",
        name='session-persist')

    # ---- 27a: logout drops the persisted session too ----
    t = rep(t,
        "    try { sessionStorage.removeItem('kb-supervisor-v3'); sessionStorage.removeItem('kb-operator-v3'); localStorage.removeItem(ACTOR_KEY); } catch (e) {}",
        "    try { sessionStorage.removeItem('kb-supervisor-v3'); sessionStorage.removeItem('kb-operator-v3'); localStorage.removeItem(ACTOR_KEY); localStorage.removeItem('kb-session-v1'); } catch (e) {} /* v2.28-SESSION-RESTORE: logout drops the persisted session too */",
        name='session-clear')

    # ---- 27a: restore attempt in v2BootGate (after the wrapper install) ----
    t = rep(t,
        "    var dlg = document.getElementById('adminDlg');\n"
        "    /* A login dialog is already open — leave it; the gate is satisfied. */",
        "    /* v2.28-SESSION-RESTORE (item 27a): a refresh restores the session from\n"
        "       the persisted token — but only after the server accepts it (GET\n"
        "       /api/admin/roster with X-KB-Token; 401/403 = dead token, drop it).\n"
        "       A network error keeps the token for a later retry and falls through\n"
        "       to the login page. Mirrors the SSO login order: derive the cache key\n"
        "       from the token BEFORE unlock() (the login event is logged in unlock\n"
        "       and its write must be encrypted). */\n"
        "    if (!window.__v2RestoreTried) {\n"
        "      window.__v2RestoreTried = true;\n"
        "      try {\n"
        "        var _rsSess = JSON.parse(localStorage.getItem('kb-session-v1') || 'null');\n"
        "        if (_rsSess && _rsSess.token && _rsSess.level && _rsSess.level !== 'none') {\n"
        "          if ((Date.now() - (_rsSess.ts || 0)) >= 30 * 60 * 1000) { try { localStorage.removeItem('kb-session-v1'); } catch (e) {} }\n"
        "          else {\n"
        "            var _rsValid = false;\n"
        "            try {\n"
        "              var _rsR = await store._fetch('/api/admin/roster', { headers: { 'X-KB-Token': _rsSess.token } }, 4000);\n"
        "              if (_rsR && _rsR.ok) _rsValid = true;\n"
        "              else if (_rsR && (_rsR.status === 401 || _rsR.status === 403)) { try { localStorage.removeItem('kb-session-v1'); } catch (e) {} }\n"
        "            } catch (e) { /* offline: keep the token, fall through to login */ }\n"
        "            if (_rsValid) {\n"
        "              try { await kbCache.deriveAndSet('sso:' + _rsSess.token); } catch (e) {}\n"
        "              admin.unlock(_rsSess.level, _rsSess.name || _rsSess.username || 'کاربر', _rsSess.token, { roleId: _rsSess.roleId || 'role-op', username: _rsSess.username || '', scopes: _rsSess.scopes || [], accountId: _rsSess.accountId || '' });\n"
        "              try { await kbCache.unlockCache(); } catch (e) {}\n"
        "              if (store.online && store.serverUrl) { try { await store.init(); } catch (e) {} }\n"
        "              return;\n"
        "            }\n"
        "          }\n"
        "        }\n"
        "      } catch (e) {}\n"
        "    }\n"
        "    var dlg = document.getElementById('adminDlg');\n"
        "    /* A login dialog is already open — leave it; the gate is satisfied. */",
        name='session-restore')

    # ---- ابلاغ corporate warning: defaults ----
    t = rep(t,
        "warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' };",
        "warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟', warnCorpAblagh: true, warnCorpAblaghText: 'این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟' }; /* v2.28-ABLGH-CORP-WARN: corporate staff have no ابلاغ — warn, do not block */",
        name='ablagh-defaults')

    # ---- ابلاغ corporate warning: settings rows ----
    t = rep(t,
        "    + '<label>متن هشدار بازنشسته/تعلیق‌شده</label><input id=\"dsWarnRetText\" value=\"' + esc(s.warnRetiredCustodianText) + '\">'\n"
        "    + '<p class=\"hint\" id=\"dsStatus\"></p>'",
        "    + '<label>متن هشدار بازنشسته/تعلیق‌شده</label><input id=\"dsWarnRetText\" value=\"' + esc(s.warnRetiredCustodianText) + '\">'\n"
        "    + '<label><input type=\"checkbox\" id=\"dsWarnCorpAblagh\"' + (s.warnCorpAblagh ? ' checked' : '') + '> هشدار ابلاغ برای نیروهای شرکتی</label>' /* v2.28-ABLGH-CORP-WARN */\n"
        "    + '<label>متن هشدار ابلاغ شرکتی</label><input id=\"dsWarnCorpAblaghText\" value=\"' + esc(s.warnCorpAblaghText) + '\">'\n"
        "    + '<p class=\"hint\" id=\"dsStatus\"></p>'",
        name='ablagh-settings-rows')

    # ---- ابلاغ corporate warning: save body ----
    t = rep(t,
        "warnRetiredCustodianText: document.getElementById('dsWarnRetText').value.trim() };",
        "warnRetiredCustodianText: document.getElementById('dsWarnRetText').value.trim(), warnCorpAblagh: document.getElementById('dsWarnCorpAblagh').checked, warnCorpAblaghText: document.getElementById('dsWarnCorpAblaghText').value.trim() };",
        name='ablagh-settings-save')

    # ---- ابلاغ corporate warning: check in saveAblagh ----
    t = rep(t,
        "  const accesses = action === 'block' ? [] : ablaghCollectAccesses();",
        "  /* v2.28-ABLGH-CORP-WARN: corporate staff have no ابلاغ — warn (confirm), do not block. Only when the person is known and شرکتی; a brand-new national ID has no employment type yet, so no warning. Mirrors the corporate-delivery warning exactly. */\n"
        "  const _uAbl = users.find(x => normNationalId(x.nationalId) === nid);\n"
        "  const _dsAbl = deliverySettings();\n"
        "  if (_dsAbl.warnCorpAblagh && _uAbl && employmentTypeEffective(_uAbl) === 'شرکتی' && !confirm(_dsAbl.warnCorpAblaghText || 'این نیرو شرکتی است و ابلاغ ندارد؛ ادامه بدهی؟')) return;\n"
        "  const accesses = action === 'block' ? [] : ablaghCollectAccesses();",
        name='ablagh-check')

    # ---- 28: remove the bulk-action toolbar ----
    t = rep(t,
        "  el.innerHTML = `<div class=\"snipe-toolbar\" style=\"margin-bottom:8px\">\n"
        "      <select id=\"delivBulkSel\"><option value=\"\">— اقدام گروهی —</option><option value=\"checkin\">بازگشت اقلام</option><option value=\"checkout\">تحویل اقلام</option></select>\n"
        "      <button type=\"button\" class=\"btn btn-sm\" id=\"delivBulkGo\">اعمال</button>\n"
        "      <span id=\"delivSelCount\" class=\"meta\"></span>\n"
        "      <span class=\"spacer\"></span>",
        "  el.innerHTML = `<div class=\"snipe-toolbar\" style=\"margin-bottom:8px\">\n"
        "      <!-- v2.28-ITEM28: the bulk-action control is gone — deliver/return now lives on the person edit form -->\n"
        "      <span class=\"spacer\"></span>",
        name='bulk-toolbar')

    # ---- 28: remove the checkbox column header ----
    t = rep(t,
        "<thead><tr><th><input type=\"checkbox\" id=\"delivSelAll\" title=\"انتخاب همه این صفحه\"></th><th data-sort=\"name\">",
        "<thead><tr><th data-sort=\"name\">",
        name='bulk-thead')

    # ---- 28: remove the row checkbox cell ----
    t = rep(t,
        "      <td><input type=\"checkbox\" class=\"deliv-check\" data-id=\"${r.id}\"${delivSelected.has(r.id) ? ' checked' : ''}></td>\n",
        "",
        name='bulk-row-check')

    # ---- 28: detail row colspan 13 -> 12 ----
    t = rep(t,
        "<tr class=\"deliv-detail\" data-deliv=\"${r.id}\"><td colspan=\"13\">",
        "<tr class=\"deliv-detail\" data-deliv=\"${r.id}\"><td colspan=\"12\">",
        name='bulk-colspan')

    # ---- 28: remove select-all + row-check bindings + count update ----
    t = rep(t,
        "  const selAll = document.getElementById('delivSelAll');\n"
        "  if (selAll) {\n"
        "    selAll.checked = pageList.length > 0 && pageList.every(r => delivSelected.has(r.id));\n"
        "    selAll.onchange = () => {\n"
        "      pageList.forEach(r => { if (selAll.checked) delivSelected.add(r.id); else delivSelected.delete(r.id); });\n"
        "      renderDelivList();\n"
        "    };\n"
        "  }\n"
        "  el.querySelectorAll('.deliv-check').forEach(c => c.onclick = ev => {\n"
        "    ev.stopPropagation();\n"
        "    if (c.checked) delivSelected.add(c.dataset.id); else delivSelected.delete(c.dataset.id);\n"
        "    updateDelivSelCount();\n"
        "  });\n"
        "  updateDelivSelCount();\n",
        "",
        name='bulk-bindings')

    # ---- 28: remove the bulk-go handler ----
    t = rep(t,
        "  document.getElementById('delivBulkGo').onclick = () => {\n"
        "    const act = document.getElementById('delivBulkSel').value;\n"
        "    if (!act) { toast('اول یک اقدام گروهی انتخاب کن.'); return; }\n"
        "    if (!delivSelected.size) { toast('اول چند تحویل را با تیک انتخاب کن.'); return; }\n"
        "    const sel = deliveries.filter(r => delivSelected.has(r.id));\n"
        "    requireAdmin(act === 'checkin' ? 'بازگشت گروهی اقلام' : 'تحویل گروهی اقلام', () => {\n"
        "      sel.forEach(r => (r.items || []).forEach(it => { if (it && (itemStatusOf(it) === 'delivered' || itemStatusOf(it) === 'stock')) setItemStatus(it, act === 'checkout' ? 'delivered' : 'stock', act === 'checkout' ? 'تحویل گروهی' : 'بازگشت گروهی'); })); /*STAGE2-P1: repair/retired items are not bulk-moved */\n"
        "      logChange('edit', 'delivery', 'اقدام گروهی', (act === 'checkin' ? 'بازگشت اقلام ' : 'تحویل اقلام ') + faNum(sel.length) + ' تحویل');\n"
        "      delivSelected.clear();\n"
        "      store.save(); renderDelivList(); toast(act === 'checkin' ? 'اقلام برگشت خورد.' : 'اقلام تحویل داده شد.');\n"
        "    }, 'op');\n"
        "  };\n",
        "",
        name='bulk-handler')

    # ---- 28: remove updateDelivSelCount ----
    t = rep(t,
        "// Updates the selected delivery count.\n"
        "function updateDelivSelCount() {\n"
        "  const s = document.getElementById('delivSelCount');\n"
        "  if (s) s.textContent = delivSelected.size ? faNum(delivSelected.size) + ' مورد انتخاب شد' : '';\n"
        "}\n\n",
        "",
        name='bulk-count-fn')

    # ---- 28: drop the selection set entirely (declaration + clears + delete) ----
    t = rep(t, "let delivSelected = new Set();\n", "", name='bulk-set-decl')
    n_clear = t.count('delivSelected.clear();')
    t = t.replace('delivSelected.clear(); ', '')
    t = t.replace('delivSelected.clear();', '')
    if t.count('delivSelected.clear();'):
        sys.exit('FAIL [bulk-set-clear]: leftover clear() calls')
    print('bulk: removed %d delivSelected.clear() calls' % n_clear)
    t = rep(t, "      delivSelected.delete(r.id);\n", "", name='bulk-set-delete')
    if 'delivSelected' in t:
        sys.exit('FAIL [bulk-set]: leftover delivSelected references')
    if 'delivBulk' in t or 'delivSelAll' in t or 'delivSelCount' in t or 'deliv-check' in t:
        sys.exit('FAIL [bulk-set]: leftover bulk-control references')

    # ---- 28: deliver/return buttons on the person edit form ----
    t = rep(t,
        "    <button class=\"btn\" id=\"userAblaghBtn\" type=\"button\" style=\"display:none\">ابلاغ تازه</button> <!--v2.8: دکمه ابلاغ در فرم ویرایش کارمند (مورد ۱) -->",
        "    <button class=\"btn\" id=\"userAblaghBtn\" type=\"button\" style=\"display:none\">ابلاغ تازه</button> <!--v2.8: دکمه ابلاغ در فرم ویرایش کارمند (مورد ۱) -->\n"
        "    <button class=\"btn\" id=\"userDelivCheckoutBtn\" type=\"button\" style=\"display:none\">تحویل اقلام</button> <!--v2.28-ITEM28: deliver items to this person -->\n"
        "    <button class=\"btn\" id=\"userDelivCheckinBtn\" type=\"button\" style=\"display:none\">بازگشت اقلام</button> <!--v2.28-ITEM28: return this person's items -->",
        name='user-deliv-btns')

    # ---- 28: wire the buttons in editUser ----
    t = rep(t,
        "  const _uab2 = document.getElementById('userAblaghBtn'); if (_uab2) { _uab2.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; _uab2.onclick = () => requireAblagh('ثبت ابلاغ', () => openAblaghForUser(editingUserId)); } /*v2.8: دکمه ابلاغ در فرم ویرایش (مورد ۱) — v2.19-ABLGH-GATE */",
        "  const _uab2 = document.getElementById('userAblaghBtn'); if (_uab2) { _uab2.style.display = (pencilIsSup() || canAblagh()) ? '' : 'none'; _uab2.onclick = () => requireAblagh('ثبت ابلاغ', () => openAblaghForUser(editingUserId)); } /*v2.8: دکمه ابلاغ در فرم ویرایش (مورد ۱) — v2.19-ABLGH-GATE */\n"
        "  /* v2.28-ITEM28: deliver/return for THIS person (the bulk action is gone from the delivery page). */\n"
        "  const _udc = document.getElementById('userDelivCheckoutBtn'); if (_udc) { _udc.style.display = ''; _udc.onclick = () => { const _u = users.find(x => x.id === editingUserId); if (!_u) return; closeDrawers(); resetDelivForm(); const _dc = document.getElementById('dCustodian'); if (_dc) { _dc.value = _u.id; onDelivCustodianChange(); } document.getElementById('delivDrawerTitle').textContent = 'ثبت تحویل تازه'; openDrawer('delivDrawer'); }; }\n"
        "  const _udk = document.getElementById('userDelivCheckinBtn'); if (_udk) { _udk.style.display = ''; _udk.onclick = () => { const _u = users.find(x => x.id === editingUserId); if (!_u) return; closeDrawers(); showView('delivery'); const _q = document.getElementById('delivQ'); if (_q) _q.value = userFullName(_u); delivPage = 1; renderDelivList(); }; }",
        name='user-deliv-wire')

    # ---- 28: hide the buttons again on the new-user form ----
    t = rep(t,
        "  const _uab = document.getElementById('userAblaghBtn'); if (_uab) _uab.style.display = 'none'; /*v2.8: دکمه ابلاغ فقط در ویرایش کارمند */",
        "  const _uab = document.getElementById('userAblaghBtn'); if (_uab) _uab.style.display = 'none'; /*v2.8: دکمه ابلاغ فقط در ویرایش کارمند */\n"
        "  const _udc0 = document.getElementById('userDelivCheckoutBtn'); if (_udc0) _udc0.style.display = 'none'; const _udk0 = document.getElementById('userDelivCheckinBtn'); if (_udk0) _udk0.style.display = 'none'; /* v2.28-ITEM28: deliver/return only in the edit form */",
        name='user-deliv-hide')

    # ---- 29: the auto-create helper (before addAdmin) ----
    t = rep(t,
        "async function addAdmin(name) {",
        "/* v2.28-ITEM29: a roster (operator) account and its personnel record are ONE\n"
        "   set of people — creating an account whose username is a 10-digit national\n"
        "   ID also creates the matching personnel record (linked by national ID).\n"
        "   Never duplicates: if a record with that national ID already exists,\n"
        "   nothing is created. The record starts minimal (no unit/post yet) — the\n"
        "   supervisor completes it; it exists so tickets and deliveries can target\n"
        "   the person right away. */\n"
        "function ensurePersonnelForRoster(entry) {\n"
        "  if (!entry) return null;\n"
        "  const nid = normNationalId(entry.username || '');\n"
        "  if (!isValidNationalId(nid)) return null;\n"
        "  if (users.some(x => normNationalId(x.nationalId) === nid)) return null;\n"
        "  const parts = (entry.name || '').trim().split(/\\s+/).filter(Boolean);\n"
        "  const rec = {\n"
        "    id: 'U' + Date.now().toString(36) + Math.floor(Math.random() * 1000),\n"
        "    nationalId: nid, firstName: parts[0] || (entry.name || ''), lastName: parts.slice(1).join(' ') || '', unit: '', status: 'در حال کار', post: '', ou: '', office: '', internalPhone: '', orgTitle: '', adDn: '', adSam: '',\n"
        "    statusDate: todayISO(), returnDate: '', accesses: ACCESS_CATALOG.map(c => ({ key: c.key, title: c.title, checked: false, note: '', ablaghDate: '', ablaghRef: '' })), note: '', employmentType: 'رسمی', employmentTypeSet: false\n"
        "  };\n"
        "  users.unshift(rec);\n"
        "  store.save(); renderUserList();\n"
        "  logChange('add', 'user', 'کاربر «' + userFullName(rec) + '»', 'از ساخت حساب ورود ساخته شد • کد ملی: ' + faNum(nid), { recordId: rec.id });\n"
        "  return rec;\n"
        "}\n"
        "async function addAdmin(name) {",
        name='item29-helper')

    # ---- 29: hook into addAdmin ----
    t = rep(t,
        "  admin.saveLocal();\n"
        "  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • نام کاربری: ' + name + ' • نقش: راهبر' + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'), { recordId: entry.id });",
        "  admin.saveLocal();\n"
        "  ensurePersonnelForRoster(entry); /* v2.28-ITEM29 */\n"
        "  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • نام کاربری: ' + name + ' • نقش: راهبر' + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'), { recordId: entry.id });",
        name='item29-addadmin')

    # ---- 29: hook into addAdminFromAD ----
    t = rep(t,
        "  admin.saveLocal();\n"
        "  logChange('add', 'roster', 'راهبر «' + name + '»', 'از AD اضافه شد • نام کاربری: ' + sam + ' • نقش: ' + ((roleById(entry.roleId) || {}).name || '—') + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'));",
        "  admin.saveLocal();\n"
        "  ensurePersonnelForRoster(entry); /* v2.28-ITEM29 */\n"
        "  logChange('add', 'roster', 'راهبر «' + name + '»', 'از AD اضافه شد • نام کاربری: ' + sam + ' • نقش: ' + ((roleById(entry.roleId) || {}).name || '—') + (pushed ? '' : ' • فقط محلی (روی سرور ثبت نشد)'));",
        name='item29-addadmin-ad')

    # ---- 29: hook into saveRosterEntry (username set/changed) ----
    t = rep(t,
        "  entry.scopes = scopes;",
        "  entry.scopes = scopes;\n"
        "  ensurePersonnelForRoster(entry); /* v2.28-ITEM29: a username changed to a national ID creates the personnel record too */",
        name='item29-save-entry')

    # ---- role-net default scopes: addAdminFromAD creation ----
    t = rep(t,
        "  const entry = { id: randHex(8), name, salt: randHex(16), hash: randHex(32), mustChange: false, username: sam, roleId: roleId || 'role-op', scopes: [], adLinked: true };",
        "  const entry = { id: randHex(8), name, salt: randHex(16), hash: randHex(32), mustChange: false, username: sam, roleId: roleId || 'role-op', scopes: (roleId || 'role-op') === 'role-net' ? allUnits() : [], adLinked: true }; /* v2.28-ROLE-NET-DEFAULT: a hardware/network expert starts with every unit (empty scopes would mean NO coverage) */",
        name='rolenet-ad-create')

    # ---- role-net default scopes: saveRosterEntry transition guard ----
    t = rep(t,
        "  const scopes = Array.from(row.querySelectorAll('.roster-scope:checked')).map(c => c.value);",
        "  let scopes = Array.from(row.querySelectorAll('.roster-scope:checked')).map(c => c.value);\n"
        "  /* v2.28-ROLE-NET-DEFAULT: switching INTO role-net defaults to every unit —\n"
        "     but only on the transition in, and only when the supervisor checked\n"
        "     nothing in this save. An existing role-net account keeps exactly what\n"
        "     the supervisor set (an explicit narrowing is never re-granted). */\n"
        "  if (roleId === 'role-net' && entry.roleId !== 'role-net' && scopes.length === 0) scopes = allUnits();",
        name='rolenet-save-guard')

    # ---- role-net default scopes: role-select pre-check in the row editor ----
    t = rep(t,
        "    list.querySelectorAll('.roster-role').forEach(sel => sel.onchange = () => { const row = sel.closest('[data-roster-row]'); const wrap = row ? row.querySelector('.roster-server-scope-wrap') : null; if (wrap) wrap.style.display = sel.value === 'role-sw' ? '' : 'none'; const rw = row ? row.querySelector('.roster-resp-wrap') : null; if (rw) rw.style.display = (sel.value === 'role-sw' || sel.value === 'role-net') ? '' : 'none'; }); /*VISUAL-FIX-v2.1: serverScope picker is only meaningful for role-sw; v2.7: responsibilities picker for role-sw / role-net */",
        "    list.querySelectorAll('.roster-role').forEach(sel => sel.onchange = () => { const row = sel.closest('[data-roster-row]'); const wrap = row ? row.querySelector('.roster-server-scope-wrap') : null; if (wrap) wrap.style.display = sel.value === 'role-sw' ? '' : 'none'; const rw = row ? row.querySelector('.roster-resp-wrap') : null; if (rw) rw.style.display = (sel.value === 'role-sw' || sel.value === 'role-net') ? '' : 'none'; /* v2.28-ROLE-NET-DEFAULT: picking role-net pre-checks every unit scope (full access by default) — the supervisor can narrow it with the scope picker before saving. Only when the stored scopes are still empty, so an explicit narrowing is never re-granted. */ if (sel.value === 'role-net' && row) { const _re = admin.roster.find(r => r.id === row.dataset.rosterRow); if (_re && _re.roleId !== 'role-net' && !(_re.scopes || []).length) { row.querySelectorAll('.roster-scope').forEach(c => { c.checked = true; }); const _sm = row.querySelector('.scope-row-summary'); if (_sm) _sm.textContent = scopeSummaryText({ scopes: allUnits() }); } } }); /*VISUAL-FIX-v2.1: serverScope picker is only meaningful for role-sw; v2.7: responsibilities picker for role-sw / role-net */",
        name='rolenet-role-change')

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('template patched: %d -> %d bytes' % (orig_len, len(t)))

    # ---- build_v2.py version asserts ----
    with open(BUILD, encoding='utf-8') as f:
        b = f.read()
    b = rep(b, "    assert 'v2.27 • شبکه‌ای' in tpl  # v2.27",
            "    assert 'v2.28 • شبکه‌ای' in tpl  # v2.28", name='build-side-ver')
    b = rep(b, "    assert \"const APP_VERSION = '2.27';\" in tpl  # v2.27 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).",
            "    assert \"const APP_VERSION = '2.28';\" in tpl  # v2.28 — the live-page banner compares /api/health appVersion against this; a missed bump here shows the update banner forever (caught by V221-42 in the v2.22 battery).",
            name='build-app-version')
    with open(BUILD, 'w', encoding='utf-8') as f:
        f.write(b)
    print('build_v2.py patched')
    print('PATCH-V228 OK')


if __name__ == '__main__':
    main()
