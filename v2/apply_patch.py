#!/usr/bin/env python3
"""UNIFIED-v1: patch the pristine v3 template into the unified client.

Reads work/template-v3-pristine.bak (md5-checked) + snippets/*.js|css|html,
applies anchor-based (name/markup, never line numbers), idempotent,
fail-loud replacements, and writes work/template-patched.html.

Run: python3 apply_patch.py
"""
import hashlib
import pathlib
import sys

U = pathlib.Path(__file__).resolve().parent
WORK = U / 'work'
SNIP = U / 'snippets'
SRC = WORK / 'template-v3-pristine.bak'
OUT = WORK / 'template-patched.html'
EXPECTED_MD5 = '95e041641c19ab7c8f680ade19e4559a'


def read(p):
    """خواندن فایل متنی با UTF-8. / Reads a text file as UTF-8."""
    return p.read_text(encoding='utf-8')


def snip(name):
    """خواندن یک اسنیپت از پوشه snippets با نام. / Reads a snippet from snippets/ by name."""
    return read(SNIP / name)


def rep(s, old, new, what):
    """جایگذاری لنگرمحور؛ اگر لنگر دقیقاً یک بار نباشد، fail-loud. / Anchor replace; fails loudly unless the anchor occurs exactly once."""
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    return s.replace(old, new)


def ins_before(s, anchor, text, what):
    """درج متن دقیقاً قبل از لنگر. / Inserts text just before an anchor."""
    return rep(s, anchor, text + anchor, what)


def ins_after(s, anchor, text, what):
    """درج متن دقیقاً بعد از لنگر. / Inserts text just after an anchor."""
    return rep(s, anchor, anchor + text, what)


def main():
    """اعتبارسنجی md5 قالب pristine، اعمال همه پچ‌ها و نوشتن template-patched.html. / MD5-checks the pristine template, applies all patches, writes template-patched.html."""
    raw = SRC.read_bytes()
    md5 = hashlib.md5(raw).hexdigest()
    if md5 != EXPECTED_MD5:
        print(f'FAIL pristine md5 mismatch: {md5} != {EXPECTED_MD5}')
        sys.exit(1)
    s = raw.decode('utf-8')
    print(f'pristine ok ({len(s)} chars)')

    # ---------------------------------------------------------------- CSS
    s = ins_before(s, '</style>',
                   '\n/* ===== UNIFIED-v1 ===== */\n' + snip('css-unified.css') + '\n',
                   'css-unified')

    # ---------------------------------------------------------------- HTML: nav
    s = ins_before(s, '    <li class="section">پایگاه دانش</li>',
                   snip('html-nav.html'), 'html-nav')

    # ---------------------------------------------------------------- HTML: views
    s = ins_before(s, '  <section class="view" id="view-history">',
                   snip('html-views.html'), 'html-views')

    # ---------------------------------------------------------------- HTML: drawers
    s = ins_after(s,
                  '    <button class="btn accent" id="userSaveBtn">ثبت کاربر</button>\n'
                  '    <button class="btn ghost" id="userCancelBtn">انصراف</button>\n'
                  '  </div>\n</aside>',
                  '\n' + snip('html-drawers.html'), 'html-drawers')

    # ---------------------------------------------------------------- HTML: settings
    s = ins_after(s, '    <p class="meta" id="bkDirLine"></p>\n',
                  snip('html-settings.html'), 'html-settings')

    # ------------------------------------------------- HTML: global search results
    s = rep(s,
            '  <div class="head-lookup"><input id="headLookup" type="text" placeholder="جست‌وجوی سراسری با شماره اموال…" title="شماره اموال یا سریال را بنویسید و Enter بزنید"></div>',
            '  <div class="head-lookup"><input id="headLookup" type="text" placeholder="جست‌وجوی سراسری با شماره اموال…" title="شماره اموال یا سریال را بنویسید و Enter بزنید"><div id="globalSearchResults" style="display:none"></div></div>',
            'global-search-results-div')

    # ---------------------------------------------------------- HTML: live box
    s = ins_after(s, '    <div class="row-stat" id="statRow"></div>',
                  '\n    <div id="liveBox"></div>', 'live-box-div')

    # ------------------------------------------------------- JS: snippet block
    js_order = ['js-core-early.js', 'js-core.js', 'js-tickets.js', 'js-servers.js',
                'js-netequip.js', 'js-trash.js', 'js-mytasks.js', 'js-globalsearch.js',
                'js-receipt.js', 'js-report-xlsx.js', 'js-dashboard.js',
                'js-settings-mgr.js', 'js-ad.js']
    js_block = '\n/* ================= UNIFIED-v1 (snippets) ================= */\n'
    for name in js_order:
        js_block += f'\n/* --- unified snippet: {name} --- */\n' + snip(name)
    js_block += '\n/* =============== end UNIFIED-v1 snippets =============== */\n'
    s = ins_before(s, '/*SEC-P0-8: explicit clear markers', js_block, 'js-snippets')

    # ------------------------------------------------------- HELP_TEXTS entries
    s = rep(s, "']\n};\nfunction showHelp(key) {",
            "'],\n"
            "  tickets: ['تیکت‌ها', '<p>تیکت را با عنوان، دسته و اولویت ثبت کن؛ درخواست‌کننده از لیست کاربران و دارایی (در دسته سخت‌افزار) از لیست دارایی انتخاب می‌شود. مسئول را می‌شود دستی گذاشت یا خالی گذاشت تا چرخشی بین راهبرهای همان واحد برود.</p><p>در جزئیات تیکت می‌شود پیام عمومی یا یادداشت داخلی نوشت، عکس پیوست کرد و از پاسخ آماده استفاده کرد. تیکت حل‌شده بعد از چند روز خودکار بسته می‌شود.</p>'],\n"
            "  servers: ['سرورها و سامانه‌ها', '<p>هر سرور یا سامانه با نام، نوع، IP/هاست، واحد، مسئول و درخواست‌کننده ثبت می‌شود. هر سامانه به یک سرور وصل است.</p><p>کارت هر سرور دسترسی‌ها، منابع، پیمانکارها، PAM و ریموت خودش را دارد. پایش زنده وضعیت در دسترس/قطع را با دکمه «بررسی اکنون» یا خودکار (وقتی وارد شده‌ای) نشان می‌دهد.</p>']\n"
            "};\nfunction showHelp(key) {",
            'help-texts-tickets-servers')

    # ============================================================ store: _persistLocal
    s = ins_after(s,
                  '      localStorage.setItem(KEY_USR, JSON.stringify(users)); /*USER-ACCESS-v1*/\n',
                  '      localStorage.setItem(KEY_TKT, JSON.stringify(tickets));\n'
                  '      localStorage.setItem(KEY_SRVS, JSON.stringify(servers));\n'
                  '      localStorage.setItem(KEY_NETEQ, JSON.stringify(netEquip));\n'
                  '      localStorage.setItem(KEY_PST, JSON.stringify(posts));\n'
                  '      localStorage.setItem(KEY_ROL, JSON.stringify(roles));\n'
                  '      localStorage.setItem(KEY_TCAT, JSON.stringify(ticketCats));\n'
                  '      localStorage.setItem(KEY_AT, JSON.stringify(ACCESS_CATALOG));\n'
                  '      localStorage.setItem(KEY_UST, JSON.stringify(USER_STATUSES));\n'
                  '      localStorage.setItem(KEY_USR2, JSON.stringify(USER_STATUS_WITH_RETURN));\n'
                  '      localStorage.setItem(KEY_CAN, JSON.stringify(cannedReplies));\n'
                  '      localStorage.setItem(KEY_LG, JSON.stringify(loginLog));\n'
                  '      localStorage.setItem(KEY_ARV, JSON.stringify(accessReviews));\n'
                  '      localStorage.setItem(KEY_TRASH, JSON.stringify(trash));\n'
                  '      localStorage.setItem(KEY_NOTIF, JSON.stringify(notifs));\n',
                  'persist-local-new-colls')

    # ============================================================ store: _applyState
    s = ins_after(s,
                  '    if (Array.isArray(st.users)) {\n'
                  '      if (st.users.length) users = st.users.map(normalizeUser);\n'
                  '      else if (st.cleared && st.cleared.users && (!_seenClr.users || st.cleared.users > _seenClr.users)) users = [];\n'
                  '    }\n',
                  '    /*UNIFIED-v1: new synced collections — same SYNC-FIX-v1 rule: a\n'
                  '      non-empty server array replaces local; an empty one wipes local\n'
                  '      only with a newer clearedAt marker for that collection. */\n'
                  '    if (Array.isArray(st.tickets)) {\n'
                  '      if (st.tickets.length) tickets = st.tickets.map(normalizeTicket);\n'
                  '      else if (st.cleared && st.cleared.tickets && (!_seenClr.tickets || st.cleared.tickets > _seenClr.tickets)) tickets = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.servers)) {\n'
                  '      if (st.servers.length) servers = st.servers.map(normalizeServer);\n'
                  '      else if (st.cleared && st.cleared.servers && (!_seenClr.servers || st.cleared.servers > _seenClr.servers)) servers = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.netEquip)) {\n'
                  '      if (st.netEquip.length) netEquip = st.netEquip.map(normalizeNetEq);\n'
                  '      else if (st.cleared && st.cleared.netEquip && (!_seenClr.netEquip || st.cleared.netEquip > _seenClr.netEquip)) netEquip = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.posts)) {\n'
                  '      if (st.posts.length) posts = st.posts;\n'
                  '      else if (st.cleared && st.cleared.posts && (!_seenClr.posts || st.cleared.posts > _seenClr.posts)) posts = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.roles)) {\n'
                  '      if (st.roles.length) roles = st.roles;\n'
                  '      else if (st.cleared && st.cleared.roles && (!_seenClr.roles || st.cleared.roles > _seenClr.roles)) roles = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.ticketCategories)) {\n'
                  '      if (st.ticketCategories.length) ticketCats = st.ticketCategories.map(normalizeTicketCat);\n'
                  '      else if (st.cleared && st.cleared.ticketCategories && (!_seenClr.ticketCategories || st.cleared.ticketCategories > _seenClr.ticketCategories)) ticketCats = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.accessTypes)) {\n'
                  '      if (st.accessTypes.length) ACCESS_CATALOG = st.accessTypes;\n'
                  '      else if (st.cleared && st.cleared.accessTypes && (!_seenClr.accessTypes || st.cleared.accessTypes > _seenClr.accessTypes)) ACCESS_CATALOG = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.userStatuses)) {\n'
                  '      if (st.userStatuses.length) USER_STATUSES = st.userStatuses;\n'
                  '      else if (st.cleared && st.cleared.userStatuses && (!_seenClr.userStatuses || st.cleared.userStatuses > _seenClr.userStatuses)) USER_STATUSES = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.cannedReplies)) {\n'
                  '      if (st.cannedReplies.length) cannedReplies = st.cannedReplies;\n'
                  '      else if (st.cleared && st.cleared.cannedReplies && (!_seenClr.cannedReplies || st.cleared.cannedReplies > _seenClr.cannedReplies)) cannedReplies = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.loginLog)) {\n'
                  '      if (st.loginLog.length) { /* merge + dedupe on ts+username: a login\n'
                  '        made offline must not be lost when the server state lands. */\n'
                  '        const _seen = {};\n'
                  '        loginLog = st.loginLog.concat(loginLog).filter(l => { const k = (l.ts || "") + "|" + (l.username || ""); if (_seen[k]) return false; _seen[k] = 1; return true; }).sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || ""))).slice(0, 300);\n'
                  '      } else if (st.cleared && st.cleared.loginLog && (!_seenClr.loginLog || st.cleared.loginLog > _seenClr.loginLog)) loginLog = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.accessReviews)) {\n'
                  '      if (st.accessReviews.length) accessReviews = st.accessReviews.map(normalizeAccessReview);\n'
                  '      else if (st.cleared && st.cleared.accessReviews && (!_seenClr.accessReviews || st.cleared.accessReviews > _seenClr.accessReviews)) accessReviews = [];\n'
                  '    }\n'
                  '    if (Array.isArray(st.trash)) {\n'
                  '      if (st.trash.length) trash = st.trash.map(normalizeTrashItem);\n'
                  '      else if (st.cleared && st.cleared.trash && (!_seenClr.trash || st.cleared.trash > _seenClr.trash)) trash = [];\n'
                  '    }\n',
                  'apply-state-new-colls')

    # ============================================================ store: init seed
    s = rep(s,
            '      const serverEmpty = !(((st.entries || []).length) || ((st.lessons || []).length) || ((st.deliveries || []).length) || ((st.users || []).length) || ((st.history || []).length)); /*USER-ACCESS-v1*/',
            '      const serverEmpty = !(((st.entries || []).length) || ((st.lessons || []).length) || ((st.deliveries || []).length) || ((st.users || []).length) || ((st.history || []).length) || ((st.tickets || []).length) || ((st.servers || []).length) || ((st.netEquip || []).length) || ((st.posts || []).length) || ((st.roles || []).length) || ((st.ticketCategories || []).length) || ((st.accessTypes || []).length) || ((st.userStatuses || []).length) || ((st.cannedReplies || []).length) || ((st.loginLog || []).length) || ((st.accessReviews || []).length) || ((st.trash || []).length)); /*UNIFIED-v1*/',
            'init-server-empty')
    s = rep(s,
            '      if (this.version === 0 && serverEmpty && (entries.length || lessons.length || deliveries.length || users.length || changeLog.length)) { /*USER-ACCESS-v1*/',
            '      if (this.version === 0 && serverEmpty && (entries.length || lessons.length || deliveries.length || users.length || changeLog.length || tickets.length || servers.length || netEquip.length || posts.length || roles.length || ticketCats.length || cannedReplies.length || loginLog.length || accessReviews.length || trash.length)) { /*UNIFIED-v1*/',
            'init-local-data-check')
    s = rep(s,
            "        const sr = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify({ baseVersion: 0, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt }) }, 8000); /*USER-ACCESS-v1*/",
            "        const sr = await this._fetch('/api/state', { method: 'POST', body: JSON.stringify({ baseVersion: 0, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash }) }, 8000); /*UNIFIED-v1*/",
            'init-seed-body')

    # ============================================================ store: save body
    s = rep(s,
            '        const body = { baseVersion: this.version, token: admin.token || undefined, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt }; /*USER-ACCESS-v1*/',
            '        const body = { baseVersion: this.version, token: admin.token || undefined, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash }; /*UNIFIED-v1*/',
            'save-body')

    # ============================================================ store: _collLens
    s = rep(s,
            '  return { entries: entries.length, lessons: lessons.length, deliveries: deliveries.length, users: users.length, history: changeLog.length };',
            '  return { entries: entries.length, lessons: lessons.length, deliveries: deliveries.length, users: users.length, history: changeLog.length, tickets: tickets.length, servers: servers.length, netEquip: netEquip.length, posts: posts.length, roles: roles.length, ticketCategories: ticketCats.length, accessTypes: ACCESS_CATALOG.length, userStatuses: USER_STATUSES.length, cannedReplies: cannedReplies.length, loginLog: loginLog.length, accessReviews: accessReviews.length, trash: trash.length };',
            'coll-lens')

    # ============================================================ store: 409 stash/restore
    s = rep(s,
            '  return { ts: Date.now(), baseVersion: store.version, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt };',
            '  return { ts: Date.now(), baseVersion: store.version, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash };',
            'pending409-state')
    s = ins_after(s,
                  '  entries = (st.entries || []).map(normalizeEntry);\n'
                  '  lessons = st.lessons || [];\n'
                  '  deliveries = (st.deliveries || []).map(normalizeDelivery);\n'
                  '  users = (st.users || []).map(normalizeUser);\n',
                  '  tickets = (st.tickets || []).map(normalizeTicket);\n'
                  '  servers = (st.servers || []).map(normalizeServer);\n'
                  '  netEquip = (st.netEquip || []).map(normalizeNetEq);\n'
                  '  posts = st.posts || [];\n'
                  '  roles = st.roles || [];\n'
                  '  ticketCategories = st.ticketCategories || [];\n'
                  '  if (Array.isArray(st.accessTypes)) ACCESS_CATALOG = st.accessTypes;\n'
                  '  if (Array.isArray(st.userStatuses)) USER_STATUSES = st.userStatuses;\n'
                  '  cannedReplies = st.cannedReplies || [];\n'
                  '  loginLog = st.loginLog || [];\n'
                  '  accessReviews = (st.accessReviews || []).map(normalizeAccessReview);\n'
                  '  trash = (st.trash || []).map(normalizeTrashItem);\n',
                  'restore-pending409')

    # ============================================================ dumpData
    s = rep(s,
            "function dumpData() { return JSON.stringify({ app: 'kb-helpdesk', version: 3, entries, lessons, deliveries, users }, null, 1); } /*USER-ACCESS-v1*/",
            "function dumpData() { return JSON.stringify({ app: 'kb-helpdesk', version: 3, entries, lessons, deliveries, users, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash }, null, 1); } /*UNIFIED-v1*/",
            'dump-data')

    # ============================================================ doImport: new collections
    s = ins_before(s,
                   "    if (au || uu) logChange(uu ? 'edit' : 'add', 'user', 'ورود JSON', 'ورود JSON: ' + faNum(au) + ' کاربر تازه، ' + faNum(uu) + ' کاربر به‌روز شد'); /*USER-ACCESS-v1*/",
                   '    /*UNIFIED-v1: import the new collections (by id; accessTypes by key,\n'
                   '      userStatuses by name). Invalid rows are rejected, never crash. */\n'
                   '    const _impColl = (arr, coll, keyFn, normFn, label) => {\n'
                   '      let a = 0, u = 0;\n'
                   '      (arr || []).forEach(n => {\n'
                   '        if (!n || typeof n !== "object") { dlRejected.push("رکورد " + label + " نامعتبر"); return; }\n'
                   '        n = normFn ? normFn(n) : n;\n'
                   '        const k = keyFn(n);\n'
                   '        if (k === undefined || k === null || String(k) === "") { dlRejected.push("رکورد " + label + " بدون شناسه"); return; }\n'
                   '        const i = coll.findIndex(x => String(keyFn(x)) === String(k));\n'
                   '        if (i >= 0) { coll[i] = n; u++; } else { coll.push(n); a++; }\n'
                   '      });\n'
                   '      return [a, u];\n'
                   '    };\n'
                   '    const _imp = {};\n'
                   '    _imp.tickets = _impColl(Array.isArray(d) ? [] : (d.tickets || []), tickets, x => x.id, normalizeTicket, "تیکت");\n'
                   '    _imp.servers = _impColl(Array.isArray(d) ? [] : (d.servers || []), servers, x => x.id, normalizeServer, "سرور/سامانه");\n'
                   '    _imp.netEquip = _impColl(Array.isArray(d) ? [] : (d.netEquip || []), netEquip, x => x.id, normalizeNetEq, "تجهیز شبکه");\n'
                   '    _imp.posts = _impColl(Array.isArray(d) ? [] : (d.posts || []), posts, x => x.id, null, "پست");\n'
                   '    _imp.roles = _impColl(Array.isArray(d) ? [] : (d.roles || []), roles, x => x.id, null, "نقش");\n'
                   '    _imp.ticketCats = _impColl(Array.isArray(d) ? [] : (d.ticketCategories || []), ticketCats, x => x.id, normalizeTicketCat, "دسته تیکت");\n'
                   '    _imp.accessTypes = _impColl(Array.isArray(d) ? [] : (d.accessTypes || []), ACCESS_CATALOG, x => x.key, null, "نوع دسترسی");\n'
                   '    _imp.canned = _impColl(Array.isArray(d) ? [] : (d.cannedReplies || []), cannedReplies, x => x.id, null, "پاسخ آماده");\n'
                   '    _imp.reviews = _impColl(Array.isArray(d) ? [] : (d.accessReviews || []), accessReviews, x => x.id, normalizeAccessReview, "بررسی جابه‌جایی");\n'
                   '    _imp.trash = _impColl(Array.isArray(d) ? [] : (d.trash || []), trash, x => x.id, normalizeTrashItem, "سطل بازیافت");\n'
                   '    (Array.isArray(d) ? [] : (d.userStatuses || [])).forEach(nm => { if (typeof nm === "string" && nm && USER_STATUSES.indexOf(nm) < 0) USER_STATUSES.push(nm); });\n'
                   '    (Array.isArray(d) ? [] : (d.loginLog || [])).forEach(l => { if (l && typeof l === "object" && l.ts && !(loginLog.some(x => x.ts === l.ts && x.username === l.username))) loginLog.push(l); });\n'
                   '    loginLog.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || ""))); loginLog = loginLog.slice(0, 300);\n'
                   '    const _impN = Object.keys(_imp).reduce((a, k) => a + _imp[k][0] + _imp[k][1], 0);\n'
                   '    if (_impN) logChange("add", "import", "ورود JSON", "ورود JSON: " + faNum(_impN) + " رکورد یکپارچه (تیکت/سرور/تجهیز شبکه/پست/نقش/دسته/پاسخ آماده/بررسی/سطل)");\n',
                   'doimport-new-colls')
    s = rep(s,
            "    toast(faNum(ae) + ' پرسش و ' + faNum(al) + ' آموزش و ' + faNum(ad) + ' تحویل و ' + faNum(au) + ' کاربر تازه، ' + faNum(ue) + ' پرسش و ' + faNum(ul) + ' آموزش و ' + faNum(ud) + ' تحویل و ' + faNum(uu) + ' کاربر به‌روز شد.' + (dlRejected.length ? ' ' + faNum(dlRejected.length) + ' رکورد رد شد.' : '')); /*USER-ACCESS-v1*/",
            "    toast(faNum(ae) + ' پرسش و ' + faNum(al) + ' آموزش و ' + faNum(ad) + ' تحویل و ' + faNum(au) + ' کاربر تازه، ' + faNum(ue) + ' پرسش و ' + faNum(ul) + ' آموزش و ' + faNum(ud) + ' تحویل و ' + faNum(uu) + ' کاربر به‌روز شد.' + (_impN ? ' ' + faNum(_impN) + ' رکورد یکپارچه.' : '') + (dlRejected.length ? ' ' + faNum(dlRejected.length) + ' رکورد رد شد.' : '')); /*UNIFIED-v1*/",
            'doimport-toast')

    # ============================================================ admin: fields
    s = ins_after(s,
                  "  lastActive: 0, tries: 0, lockoutUntil: 0,\n"
                  "  token: null, _pending: null, _idleTimer: null,\n",
                  "  roleId: null, roleName: null, username: null, scopes: [], accountId: null, supUsername: 'supervisor', /*UNIFIED-v1: role/session context (item 2) */\n",
                  'admin-fields')
    s = ins_after(s,
                  "      this.lockoutUntil = o.lockoutUntil || 0;\n",
                  "      if (o.supUsername) this.supUsername = o.supUsername;\n",
                  'admin-load-supusername')
    s = rep(s,
            "    try { localStorage.setItem(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, lockoutUntil: this.lockoutUntil })); } catch (e) {}",
            "    try { localStorage.setItem(ADMIN_KEY, JSON.stringify({ sup: this.sup, roster: this.roster, rosterVersion: this.rosterVersion, lockoutUntil: this.lockoutUntil, supUsername: this.supUsername })); } catch (e) {}",
            'admin-save-supusername')

    # ============================================================ admin: unlock
    s = rep(s,
            "  unlock(level, actorName, token) {\n"
            "    this.level = level; this.token = token || null; this.tries = 0;\n",
            "  unlock(level, actorName, token, opts) {\n"
            "    this.level = level; this.token = token || null; this.tries = 0;\n"
            "    opts = opts || {};\n"
            "    /*UNIFIED-v1: role/session context (item 2). When opts is missing\n"
            "      (first-run, supervisor dialog, forced password change), recover\n"
            "      it from the roster entry matching the actor name. */\n"
            "    if (level === 'sup') {\n"
            "      this.roleId = opts.roleId || 'role-sup';\n"
            "      this.roleName = (roleById(this.roleId) || {}).name || 'سرپرست';\n"
            "      this.username = opts.username || this.supUsername || 'supervisor';\n"
            "      this.scopes = [];\n"
            "      this.accountId = null;\n"
            "    } else {\n"
            "      const _entry = (opts.accountId && this.roster.find(r => r.id === opts.accountId)) || this.roster.find(r => r.name === actorName) || null;\n"
            "      this.roleId = opts.roleId || (_entry && _entry.roleId) || 'role-op';\n"
            "      this.roleName = (roleById(this.roleId) || {}).name || 'راهبر';\n"
            "      this.username = opts.username || (_entry && (_entry.username || _entry.name)) || actorName || '';\n"
            "      this.scopes = opts.scopes || (_entry && _entry.scopes) || [];\n"
            "      this.accountId = opts.accountId || (_entry && _entry.id) || null;\n"
            "    }\n"
            "    try { logLoginEvent(); } catch (e) {}\n",
            'admin-unlock-opts')
    s = rep(s,
            "  lock() {\n"
            "    this.level = 'none'; this.token = null; this._pending = null;\n",
            "  lock() {\n"
            "    this.level = 'none'; this.token = null; this._pending = null;\n"
            "    this.roleId = null; this.roleName = null; this.username = null; this.scopes = []; this.accountId = null;\n",
            'admin-lock-clear')

    # ============================================================ admin: getRole
    s = rep(s,
            "function getRole() { try { return sessionStorage.getItem('kb-supervisor-v3') ? 'سرپرست' : 'راهبر'; } catch (e) { return 'راهبر'; } }",
            "function getRole() { if (admin.level !== 'none' && admin.roleName) return admin.roleName; try { return sessionStorage.getItem('kb-supervisor-v3') ? 'سرپرست' : 'راهبر'; } catch (e) { return 'راهبر'; } } /*UNIFIED-v1: prefer the logged-in role */",
            'get-role')

    # ============================================================ admin: mergeRoster
    s = rep(s,
            "    const mergeRoster = (srv) => {\n"
            "      const byId = {};\n"
            "      this.roster.forEach(r => { byId[r.id] = r; });\n"
            "      return (Array.isArray(srv) ? srv : []).map(sr => byId[sr.id] || { id: sr.id, name: sr.name, mustChange: !!sr.mustChange });\n"
            "    };",
            "    const mergeRoster = (srv) => {\n"
            "      const byId = {};\n"
            "      this.roster.forEach(r => { byId[r.id] = r; });\n"
            "      return (Array.isArray(srv) ? srv : []).map(sr => {\n"
            "        const local = byId[sr.id];\n"
            "        if (local) { /* UNIFIED-v1: carry the new roster fields down. */\n"
            "          if (sr.username !== undefined) local.username = sr.username;\n"
            "          if (sr.roleId) local.roleId = sr.roleId;\n"
            "          if (Array.isArray(sr.scopes)) local.scopes = sr.scopes;\n"
            "          if (sr.name) local.name = sr.name;\n"
            "          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;\n"
            "          return local;\n"
            "        }\n"
            "        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [] };\n"
            "      });\n"
            "    };",
            'merge-roster')
    s = rep(s,
            "    } else if (JSON.stringify((st.roster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange })))) {",
            "    } else if (JSON.stringify((st.roster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [] }))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [] })))) {",
            'merge-roster-equality')

    # ============================================================ admin: addAdmin
    s = rep(s,
            "  const entry = { id: randHex(8), name, salt, hash, mustChange: true };",
            "  const entry = { id: randHex(8), name, salt, hash, mustChange: true, username: name, roleId: 'role-op', scopes: [] }; /*UNIFIED-v1: username defaults to the name; the supervisor can change it. */",
            'add-admin-entry')
    s = rep(s,
            "  admin.roster.push(entry);\n"
            "  if (!pushed) admin.rosterVersion++;\n"
            "  admin.saveLocal();\n"
            "  refreshAdminSettings();\n"
            "  return { ok: true, entry };",
            "  admin.roster.push(entry);\n"
            "  if (!pushed) admin.rosterVersion++;\n"
            "  admin.saveLocal();\n"
            "  logChange('add', 'roster', 'راهبر «' + name + '»', 'اضافه شد • یوزرنیم: ' + name + ' • نقش: راهبر', { recordId: entry.id });\n"
            "  refreshAdminSettings();\n"
            "  return { ok: true, entry };",
            'add-admin-log')

    # ============================================================ admin: removeAdmin -> trash
    s = rep(s,
            "    admin.roster = admin.roster.filter(r => r.id !== id);\n"
            "    if (!pushed) admin.rosterVersion++;\n"
            "    admin.saveLocal();\n"
            "    refreshAdminSettings();\n"
            "    toast('«' + entry.name + '» حذف شد.');",
            "    moveToTrash('roster', entry, entry.name);\n"
            "    admin.roster = admin.roster.filter(r => r.id !== id);\n"
            "    if (!pushed) admin.rosterVersion++;\n"
            "    admin.saveLocal();\n"
            "    refreshAdminSettings();\n"
            "    toast('«' + entry.name + '» حذف شد (به سطل بازیافت رفت).');",
            'remove-admin-trash')

    # ============================================================ admin: resetAdmin log
    s = rep(s,
            "    entry.salt = salt; entry.hash = hash; entry.mustChange = true;\n"
            "    if (!pushed) admin.rosterVersion++;\n"
            "    admin.saveLocal();\n"
            "    refreshAdminSettings();\n"
            "    toast('رمز «' + entry.name + '» به پیش‌فرض برگشت.');",
            "    entry.salt = salt; entry.hash = hash; entry.mustChange = true;\n"
            "    if (!pushed) admin.rosterVersion++;\n"
            "    admin.saveLocal();\n"
            "    logChange('edit', 'roster', 'راهبر «' + entry.name + '»', 'رمز به پیش‌فرض برگشت', { recordId: entry.id });\n"
            "    refreshAdminSettings();\n"
            "    toast('رمز «' + entry.name + '» به پیش‌فرض برگشت.');",
            'reset-admin-log')

    # ============================================================ admin: roster rows (username/role/scopes)
    s = rep(s,
            "    list.innerHTML = admin.roster.map(r => `\n"
            "      <div class=\"admin-pw-row\">\n"
            "        <div class=\"admin-pw-info\"><b>${esc(r.name)}</b><div class=\"meta\">${r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است'}</div></div>\n"
            "        <button class=\"btn ghost\" data-reset=\"${r.id}\" type=\"button\">بازنشانی رمز</button>\n"
            "        <button class=\"btn ghost\" data-remove=\"${r.id}\" type=\"button\">حذف</button>\n"
            "      </div>`).join('');\n"
            "    list.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => resetAdmin(b.dataset.reset));\n"
            "    list.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => removeAdmin(b.dataset.remove));",
            "    list.innerHTML = admin.roster.map(r => `\n"
            "      <div class=\"admin-pw-row\" data-roster-row=\"${r.id}\">\n"
            "        <div class=\"admin-pw-info\"><b>${esc(r.name)}</b><div class=\"meta\">${r.mustChange ? 'رمز پیش‌فرض — موقع اولین ویرایش باید عوض شود' : 'رمز تعیین شده است'}</div></div>\n"
            "        <label class=\"meta\">یوزرنیم <input class=\"roster-username\" dir=\"ltr\" style=\"text-align:left\" value=\"${esc(r.username || r.name)}\"></label>\n"
            "        <label class=\"meta\">نقش <select class=\"roster-role\">${roles.map(ro => '<option value=\"' + esc(ro.id) + '\"' + (ro.id === (r.roleId || 'role-op') ? ' selected' : '') + '>' + esc(ro.name) + '</option>').join('')}</select></label>\n"
            "        <details class=\"meta\"><summary>محدوده (واحدها)</summary>${allUnits().map(u => '<label><input type=\"checkbox\" class=\"roster-scope\" value=\"' + esc(u) + '\"' + (((r.scopes || []).indexOf(u) >= 0) ? ' checked' : '') + '> ' + esc(u) + '</label>').join(' ')}</details>\n"
            "        <button class=\"btn ghost\" data-roster-save=\"${r.id}\" type=\"button\">ذخیره</button>\n"
            "        <button class=\"btn ghost\" data-reset=\"${r.id}\" type=\"button\">بازنشانی رمز</button>\n"
            "        <button class=\"btn ghost\" data-remove=\"${r.id}\" type=\"button\">حذف</button>\n"
            "      </div>`).join('');\n"
            "    list.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => resetAdmin(b.dataset.reset));\n"
            "    list.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => removeAdmin(b.dataset.remove));\n"
            "    list.querySelectorAll('[data-roster-save]').forEach(b => b.onclick = () => saveRosterEntry(b.dataset.rosterSave));",
            'roster-rows')

    # ============================================================ admin: requireAdmin -> login dialog
    s = rep(s,
            "async function requireAdmin(label, fn, level) {\n"
            "  level = level || 'sup';\n"
            "  admin.touch();\n"
            "  if (admin.unlockedFor(level)) { fn(); return; }\n",
            "async function requireAdmin(label, fn, level, cap) {\n"
            "  level = level || 'sup';\n"
            "  admin.touch();\n"
            "  if (admin.unlockedFor(level) && (!cap || canCap(cap))) { fn(); return; }\n",
            'require-admin-cap')
    s = rep(s,
            "  if (!admin.hasSup()) { openAdminFirstRun(label, fn, level); return; }\n"
            "  if (level === 'sup') openAdminUnlock(label, fn);\n"
            "  else openOperatorUnlock(label, fn);\n"
            "}",
            "  if (!admin.hasSup()) { openAdminFirstRun(label, fn, level); return; }\n"
            "  openLoginDialog(label, fn, level, cap); /*UNIFIED-v1: username + password */\n"
            "}",
            'require-admin-login-dialog')

    # ============================================================ users: dynamic lists
    s = rep(s, "const USER_STATUSES = ['در حال کار', 'بازنشسته', 'مرخصی بلندمدت', 'مأموریت', 'تعلیق از خدمت'];",
            "let USER_STATUSES = ['در حال کار', 'بازنشسته', 'مرخصی بلندمدت', 'مأموریت', 'تعلیق از خدمت']; /*UNIFIED-v1: supervisor-editable */",
            'user-statuses-let')
    s = rep(s, "const USER_STATUS_WITH_RETURN = ['مرخصی بلندمدت', 'مأموریت'];",
            "let USER_STATUS_WITH_RETURN = ['مرخصی بلندمدت', 'مأموریت']; /*UNIFIED-v1: supervisor-editable */",
            'user-status-return-let')
    s = rep(s, "const ACCESS_CATALOG = [\n  { key: 'a01', title: 'یوزر شبکه (AD)' },",
            "let ACCESS_CATALOG = [\n  { key: 'a01', title: 'یوزر شبکه (AD)' }, /*UNIFIED-v1: supervisor-editable */",
            'access-catalog-let')
    s = rep(s, "  u.note = u.note || '';\n  return u;\n}\nlet users = store.loadUsers();",
            "  u.note = u.note || '';\n  return u;\n}\nACCESS_CATALOG = loadAccessTypes(); loadUserStatuses(); /*UNIFIED-v1: dynamic reference lists before normalizeUser runs */\nlet users = store.loadUsers();",
            'load-dynamic-lists')

    # ============================================================ users: normalizeUser
    s = rep(s,
            "  if (USER_STATUSES.indexOf(u.status) < 0) u.status = 'در حال کار';",
            "  if (!u.status) u.status = 'در حال کار'; /*UNIFIED-v1: an unknown (e.g. supervisor-renamed) status is kept, not silently reset */",
            'normalize-user-status')
    s = rep(s,
            "  u.accesses = ACCESS_CATALOG.map(c => {\n"
            "    const old = byKey[c.key] || {};\n"
            "    return { key: c.key, title: c.title, checked: !!old.checked, note: old.note || '' };\n"
            "  });",
            "  u.accesses = ACCESS_CATALOG.map(c => {\n"
            "    const old = byKey[c.key] || {};\n"
            "    return { key: c.key, title: c.title, checked: !!old.checked, note: old.note || '' };\n"
            "  });\n"
            "  /*UNIFIED-v1: accesses whose key left the catalog are kept (data safety). */\n"
            "  Object.keys(byKey).forEach(k => { if (!ACCESS_CATALOG.some(c => c.key === k)) u.accesses.push({ key: k, title: byKey[k].title || k, checked: !!byKey[k].checked, note: byKey[k].note || '' }); });",
            'normalize-user-keep-unknown-access')
    s = rep(s,
            "  u.note = u.note || '';\n"
            "  return u;\n"
            "}\n"
            "ACCESS_CATALOG = loadAccessTypes(); loadUserStatuses(); /*UNIFIED-v1: dynamic reference lists before normalizeUser runs */\n"
            "let users = store.loadUsers();",
            "  u.post = u.post || ''; /*UNIFIED-v1 (item 1) */\n"
            "  u.ou = u.ou || ''; /*UNIFIED-v1: AD organizational unit */\n"
            "  u.office = u.office || ''; /*UNIFIED-v1: office / workplace */\n"
            "  u.internalPhone = u.internalPhone || ''; /*UNIFIED-v1 (item 9) */\n"
            "  u.note = u.note || '';\n"
            "  return u;\n"
            "}\n"
            "let users = store.loadUsers();",
            'normalize-user-new-fields')

    # ============================================================ users: drawer HTML
    s = rep(s,
            '        <label>واحد<select id="uUnit"></select></label>\n'
            '        <label>وضعیت<select id="uStatus"></select></label>\n',
            '        <label>واحد<select id="uUnit"></select></label>\n'
            '        <label>وضعیت<select id="uStatus"></select></label>\n'
            '        <label>پست سازمانی<select id="uPost"></select></label>\n'
            '        <label>OU (واحد سازمانی AD)<select id="uOu"></select></label>\n'
            '        <label>Office (دفتر / محل کار)<select id="uOffice"></select></label>\n'
            '        <label>شماره تلفن داخلی<input id="uInternalPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۲۱۰۱"></label>\n',
            'user-drawer-fields')

    # ============================================================ users: initUserForm
    s = rep(s,
            "function initUserForm() {\n"
            "  document.getElementById('userAccesses').innerHTML = userAccessRowsHtml([]);\n"
            "  document.getElementById('uStatus').innerHTML = USER_STATUSES.map(s => '<option>' + esc(s) + '</option>').join('');\n"
            "  fillUnitSelect(document.getElementById('uUnit'), myUnit);\n",
            "function initUserForm() {\n"
            "  document.getElementById('userAccesses').innerHTML = userAccessRowsHtml([]);\n"
            "  document.getElementById('uStatus').innerHTML = USER_STATUSES.map(s => '<option>' + esc(s) + '</option>').join('');\n"
            "  fillUnitSelect(document.getElementById('uUnit'), myUnit);\n"
            "  fillPostSelect(document.getElementById('uPost'), ''); /*UNIFIED-v1 (item 1) */\n"
            "  fillOuOfficeSelects('', ''); /*UNIFIED-v1: OU + Office */\n"
            "  const _up = document.getElementById('uPost');\n"
            "  if (_up) _up.addEventListener('change', () => { applyPostTemplate(_up.value); toast('قالب دسترسی پست اعمال شد؛ قبل از ذخیره می‌توانی کم‌وزیاد کنی.'); });\n",
            'init-user-form-post')

    # ============================================================ users: resetUserForm
    s = rep(s,
            "  document.getElementById('uStatus').value = 'در حال کار';\n"
            "  document.getElementById('uReturnDate').value = '';\n"
            "  fillUnitSelect(document.getElementById('uUnit'), myUnit);\n",
            "  document.getElementById('uStatus').value = 'در حال کار';\n"
            "  document.getElementById('uReturnDate').value = '';\n"
            "  fillUnitSelect(document.getElementById('uUnit'), myUnit);\n"
            "  fillPostSelect(document.getElementById('uPost'), '');\n"
            "  fillOuOfficeSelects('', '');\n"
            "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = '';\n",
            'reset-user-form-post')

    # ============================================================ users: saveUser
    s = rep(s,
            "  if (!isValidNationalId(nidRaw)) {\n"
            "    err.textContent = 'کد ملی باید دقیقاً ۱۰ رقم باشد.';",
            "  if ((!editingUserId || nidRaw.trim() !== '') && !isValidNationalId(nidRaw)) { /*UNIFIED-v1: empty nationalId is allowed when editing (like NID-EDIT for deliveries); a new user still needs 10 digits */\n"
            "    err.textContent = 'کد ملی باید دقیقاً ۱۰ رقم باشد.';",
            'save-user-nid-edit')
    s = rep(s,
            "  const unit = document.getElementById('uUnit').value.trim();\n"
            "  const status = document.getElementById('uStatus').value;",
            "  const unit = document.getElementById('uUnit').value.trim();\n"
            "  const status = document.getElementById('uStatus').value;\n"
            "  const post = (document.getElementById('uPost') ? document.getElementById('uPost').value : '');\n"
            "  const ou = (document.getElementById('uOu') ? document.getElementById('uOu').value : '');\n"
            "  const office = (document.getElementById('uOffice') ? document.getElementById('uOffice').value : '');\n"
            "  const internalPhone = (document.getElementById('uInternalPhone') ? document.getElementById('uInternalPhone').value.trim() : '');",
            'save-user-read-fields')
    s = rep(s,
            "    if (nid !== normNationalId(u.nationalId)) {\n"
            "      const ex2 = users.find(x => x.id !== u.id && normNationalId(x.nationalId) === nid);\n"
            "      if (ex2) { showUserDupErr(err, nidEl, ex2); return; }\n"
            "    }\n"
            "    const statusChanged = u.status !== status;\n"
            "    u.firstName = firstName; u.lastName = lastName; u.nationalId = nid; u.unit = unit;\n"
            "    u.status = status; u.accesses = accesses; u.note = note;",
            "    if (nid && nid !== normNationalId(u.nationalId)) { /*UNIFIED-v1: no duplicate check on an empty nationalId */\n"
            "      const ex2 = users.find(x => x.id !== u.id && normNationalId(x.nationalId) === nid);\n"
            "      if (ex2) { showUserDupErr(err, nidEl, ex2); return; }\n"
            "    }\n"
            "    const statusChanged = u.status !== status;\n"
            "    /*UNIFIED-v1: a post/unit change never auto-changes accesses\n"
            "      (confirmed workflow). It opens a manager review; open tickets\n"
            "      move to the operator of the new unit (round-robin). */\n"
            "    const oldPost = u.post || '', oldUnit = u.unit || '';\n"
            "    const postChanged = oldPost !== post, unitChanged = oldUnit !== unit;\n"
            "    u.firstName = firstName; u.lastName = lastName; u.nationalId = nid; u.unit = unit;\n"
            "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone;\n"
            "    u.status = status; u.accesses = accesses; u.note = note;",
            'save-user-edit-branch')
    s = rep(s,
            "    logChange('edit', 'user', 'کاربر «' + userFullName(u) + '»', 'ویرایش شد • ' + faNum(userCheckedCount(u)) + ' دسترسی از ' + faNum(ACCESS_CATALOG.length) + ' فعال • وضعیت: ' + status);\n"
            "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');",
            "    logChange('edit', 'user', 'کاربر «' + userFullName(u) + '»', 'ویرایش شد • ' + faNum(userCheckedCount(u)) + ' دسترسی از ' + faNum(ACCESS_CATALOG.length) + ' فعال • وضعیت: ' + status + (postChanged ? ' • پست: ' + (oldPost || '—') + ' ← ' + (post || '—') : '') + (unitChanged ? ' • واحد: ' + (oldUnit || '—') + ' ← ' + (unit || '—') : ''), { recordId: u.id });\n"
            "    if (postChanged || unitChanged) {\n"
            "      const rev = createAccessReview(u, oldPost, post, oldUnit, unit);\n"
            "      if (unitChanged) reassignTicketsForUser(u.id, unit);\n"
            "      if (unitChanged && scopeActive() && scopeUnits().indexOf(unit) < 0) toast('هشدار: واحد تازه «' + unit + '» بیرون از محدوده دسترسی توست؛ تیکت‌هایش را نمی‌بینی.');\n"
            "      if (rev) toast('تغییر پست/واحد ثبت شد؛ مدیر باید دسترسی‌ها و دارایی‌ها را بررسی کند.');\n"
            "    }\n"
            "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر به‌روز شد.'); toast('کاربر به‌روز شد.');",
            'save-user-edit-log-review')
    s = rep(s,
            "    const rec = {\n"
            "      id: 'U' + Date.now().toString(36) + Math.floor(Math.random() * 1000),\n"
            "      nationalId: nid, firstName, lastName, unit, status,\n"
            "      statusDate: todayISO(), returnDate, accesses, note\n"
            "    };",
            "    const rec = {\n"
            "      id: 'U' + Date.now().toString(36) + Math.floor(Math.random() * 1000),\n"
            "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone,\n"
            "      statusDate: todayISO(), returnDate, accesses, note\n"
            "    };",
            'save-user-create-rec')
    s = rep(s,
            "    logChange('add', 'user', 'کاربر «' + userFullName(rec) + '»', 'ثبت شد • ' + faNum(userCheckedCount(rec)) + ' دسترسی از ' + faNum(ACCESS_CATALOG.length) + ' فعال • وضعیت: ' + status);",
            "    logChange('add', 'user', 'کاربر «' + userFullName(rec) + '»', 'ثبت شد • ' + faNum(userCheckedCount(rec)) + ' دسترسی از ' + faNum(ACCESS_CATALOG.length) + ' فعال • وضعیت: ' + status, { recordId: rec.id });\n"
            "    /*UNIFIED-v1 (exceptions always exist): if the saved accesses differ\n"
            "      from the chosen post template, log the deviation as an exception. */\n"
            "    const tmpl = post ? (postById(post) || {}).accessKeys || null : null;\n"
            "    if (tmpl) {\n"
            "      const diff = ACCESS_CATALOG.filter(c => (tmpl.indexOf(c.key) >= 0) !== !!(accesses.find(a => a.key === c.key) || {}).checked).map(c => c.title);\n"
            "      if (diff.length) logChange('edit', 'user', 'کاربر «' + userFullName(rec) + '»', 'استثنا از قالب پست «' + ((postById(post) || {}).name || post) + '»: ' + diff.join('، '), { recordId: rec.id });\n"
            "    }",
            'save-user-create-log-exception')
    s = rep(s,
            "    users.unshift(rec);\n"
            "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');",
            "    users.unshift(rec);\n"
            "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');\n"
            "    if (userQuickAddCb) { const cb = userQuickAddCb; userQuickAddCb = null; document.getElementById('userDrawerTitle').textContent = 'کاربر تازه'; cb(rec.id); } /*UNIFIED-v1: quick-add from another form */",
            'save-user-quickadd-cb')

    # ============================================================ users: editUser
    s = rep(s,
            "  document.getElementById('uStatus').value = u.status || 'در حال کار';\n"
            "  document.getElementById('uReturnDate').value = u.returnDate ? fmtJalali(u.returnDate) : '';\n"
            "  fillUnitSelect(document.getElementById('uUnit'), u.unit || myUnit);\n",
            "  document.getElementById('uStatus').value = u.status || 'در حال کار';\n"
            "  document.getElementById('uReturnDate').value = u.returnDate ? fmtJalali(u.returnDate) : '';\n"
            "  fillUnitSelect(document.getElementById('uUnit'), u.unit || myUnit);\n"
            "  fillPostSelect(document.getElementById('uPost'), u.post || '');\n"
            "  fillOuOfficeSelects(u.ou || '', u.office || '');\n"
            "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = u.internalPhone || '';\n",
            'edit-user-fill-fields')

    # ============================================================ users: sort + export
    s = rep(s,
            "const USER_SORT_VALS = {\n"
            "  name: u => userFullName(u),\n"
            "  nid: u => u.nationalId || '',\n"
            "  unit: u => u.unit || '',",
            "const USER_SORT_VALS = {\n"
            "  name: u => userFullName(u),\n"
            "  nid: u => u.nationalId || '',\n"
            "  unit: u => u.unit || '',\n"
            "  post: u => (postById(u.post) || {}).name || u.post || '',\n"
            "  ou: u => u.ou || '',\n"
            "  office: u => u.office || '',\n"
            "  internalPhone: u => u.internalPhone || '',",
            'user-sort-vals')
    s = rep(s,
            "const USER_EXPORT_HEADERS = ['ردیف', 'نام', 'نام خانوادگی', 'کد ملی', 'واحد', 'وضعیت', 'تاریخ تغییر وضعیت', 'تاریخ بازگشت', 'دسترسی', 'دارد؟', 'توضیحات دسترسی', 'یادداشت'];",
            "const USER_EXPORT_HEADERS = ['ردیف', 'نام', 'نام خانوادگی', 'کد ملی', 'واحد', 'پست سازمانی', 'OU', 'Office', 'تلفن داخلی', 'وضعیت', 'تاریخ تغییر وضعیت', 'تاریخ بازگشت', 'دسترسی', 'دارد؟', 'توضیحات دسترسی', 'یادداشت']; /*UNIFIED-v1: +4 columns */",
            'user-export-headers')
    s = rep(s,
            "      rows.push([faNum(String(n)), u.firstName || '', u.lastName || '', u.nationalId || '', u.unit || '', u.status || '', fmtJalali(u.statusDate), fmtJalali(u.returnDate), a.title || accessTitle(a.key), a.checked ? 'بله' : 'خیر', a.note || '', u.note || '']);",
            "      rows.push([faNum(String(n)), u.firstName || '', u.lastName || '', u.nationalId || '', u.unit || '', (postById(u.post) || {}).name || u.post || '', u.ou || '', u.office || '', u.internalPhone || '', u.status || '', fmtJalali(u.statusDate), fmtJalali(u.returnDate), a.title || accessTitle(a.key), a.checked ? 'بله' : 'خیر', a.note || '', u.note || '']);",
            'user-export-rows')

    # ============================================================ users: filtered list + scope
    s = rep(s,
            "    if (userStatusFilter && u.status !== userStatusFilter) return false;\n"
            "    return true;\n"
            "  });\n"
            "}\n"
            "function userStatusCounts() {",
            "    if (userStatusFilter && u.status !== userStatusFilter) return false;\n"
            "    if (!inScopeUser(u)) return false; /*UNIFIED-v1 (item 5) */\n"
            "    return true;\n"
            "  });\n"
            "}\n"
            "function userStatusCounts() {",
            'user-filtered-scope')

    # ============================================================ users: renderMyUnitSelect scope
    s = rep(s,
            "function renderMyUnitSelect() {\n"
            "  const sel = document.getElementById('myUnitSel');\n"
            "  if (!sel) return;\n"
            "  sel.innerHTML = '<option value=\"\">— من کجام؟ —</option>' + unitOptionsHtml(myUnit).replace('<option value=\"\">— انتخاب واحد —</option>', '');\n"
            "  sel.value = myUnit || '';\n"
            "}",
            "function renderMyUnitSelect() {\n"
            "  const sel = document.getElementById('myUnitSel');\n"
            "  if (!sel) return;\n"
            "  /*UNIFIED-v1 (item 5): with a scope set, «من کجام» offers only my units. */\n"
            "  if (scopeActive()) {\n"
            "    sel.innerHTML = '<option value=\"\">— من کجام؟ —</option>' + scopeUnits().map(u => '<option value=\"' + esc(u) + '\"' + (u === myUnit ? ' selected' : '') + '>' + esc(u) + '</option>').join('');\n"
            "  } else {\n"
            "    sel.innerHTML = '<option value=\"\">— من کجام؟ —</option>' + unitOptionsHtml(myUnit).replace('<option value=\"\">— انتخاب واحد —</option>', '');\n"
            "  }\n"
            "  sel.value = myUnit || '';\n"
            "}",
            'my-unit-select-scope')

    # ============================================================ users: list columns
    s = rep(s,
            "  el.innerHTML = pager + `<table class=\"table table-hover table-striped\"><thead><tr><th></th><th data-sort=\"name\">نام و نام خانوادگی${sortInd(userSort, 'name')}</th><th data-sort=\"nid\">کد ملی${sortInd(userSort, 'nid')}</th><th data-sort=\"unit\">واحد${sortInd(userSort, 'unit')}</th><th data-sort=\"status\">وضعیت${sortInd(userSort, 'status')}</th><th data-sort=\"access\">دسترسی‌ها${sortInd(userSort, 'access')}</th><th data-sort=\"date\">تاریخ تغییر وضعیت${sortInd(userSort, 'date')}</th><th>اقدامات</th><th class=\"arrow\"></th></tr></thead><tbody>${pageList.map(u => {",
            "  el.innerHTML = pager + `<table class=\"table table-hover table-striped\"><thead><tr><th></th><th data-sort=\"name\">نام و نام خانوادگی${sortInd(userSort, 'name')}</th><th data-sort=\"nid\">کد ملی${sortInd(userSort, 'nid')}</th><th data-sort=\"unit\">واحد${sortInd(userSort, 'unit')}</th><th data-sort=\"post\">پست سازمانی${sortInd(userSort, 'post')}</th><th data-sort=\"ou\">OU${sortInd(userSort, 'ou')}</th><th data-sort=\"office\">Office${sortInd(userSort, 'office')}</th><th data-sort=\"internalPhone\">تلفن داخلی${sortInd(userSort, 'internalPhone')}</th><th data-sort=\"status\">وضعیت${sortInd(userSort, 'status')}</th><th data-sort=\"access\">دسترسی‌ها${sortInd(userSort, 'access')}</th><th data-sort=\"date\">تاریخ تغییر وضعیت${sortInd(userSort, 'date')}</th><th>اقدامات</th><th class=\"arrow\"></th></tr></thead><tbody>${pageList.map(u => {",
            'user-list-head')
    s = rep(s,
            "      <td><a href=\"javascript:void(0)\" class=\"user-link\" data-id=\"${u.id}\">${esc(userFullName(u))}</a></td><td>${esc(u.nationalId)}</td><td>${esc(u.unit || '—')}</td>\n",
            "      <td><a href=\"javascript:void(0)\" class=\"user-link\" data-id=\"${u.id}\">${esc(userFullName(u))}</a></td><td>${esc(u.nationalId)}</td><td>${esc(u.unit || '—')}</td><td>${esc((postById(u.post) || {}).name || u.post || '—')}</td><td>${esc(u.ou || '—')}</td><td>${esc(u.office || '—')}</td><td>${esc(u.internalPhone || '—')}</td>\n",
            'user-list-row')
    s = rep(s,
            "    <tr class=\"user-detail\" data-user=\"${u.id}\"><td colspan=\"9\"><div class=\"detail-in\">\n",
            "    <tr class=\"user-detail\" data-user=\"${u.id}\"><td colspan=\"13\"><div class=\"detail-in\">\n",
            'user-list-colspan')
    s = rep(s,
            "        <p><b>وضعیت:</b> ${esc(u.status)} &nbsp; <b>از تاریخ:</b> ${esc(fmtJalali(u.statusDate))}${u.returnDate ? ` &nbsp; <b>تاریخ بازگشت:</b> ${esc(fmtJalali(u.returnDate))}` : ''} &nbsp; <b>واحد:</b> ${esc(u.unit || '—')}</p>\n",
            "        <p><b>وضعیت:</b> ${esc(u.status)} &nbsp; <b>از تاریخ:</b> ${esc(fmtJalali(u.statusDate))}${u.returnDate ? ` &nbsp; <b>تاریخ بازگشت:</b> ${esc(fmtJalali(u.returnDate))}` : ''} &nbsp; <b>واحد:</b> ${esc(u.unit || '—')} &nbsp; <b>پست:</b> ${esc((postById(u.post) || {}).name || u.post || '—')} &nbsp; <b>OU:</b> ${esc(u.ou || '—')} &nbsp; <b>Office:</b> ${esc(u.office || '—')} &nbsp; <b>تلفن داخلی:</b> ${esc(u.internalPhone || '—')}</p>\n",
            'user-list-detail-p')

    # ============================================================ users: delete -> trash
    s = rep(s,
            "    if (b.dataset.uact === 'del') requireAdmin('حذف کاربر', () => {\n"
            "      if (!confirm('کاربر ' + userFullName(u) + ' حذف شود؟')) return;\n"
            "      logChange('delete', 'user', 'کاربر «' + userFullName(u) + '»', 'حذف شد');\n"
            "      users = users.filter(x => x.id !== u.id);\n"
            "      store.save(); renderUserList(); toast('حذف شد.');\n"
            "    }, 'sup');",
            "    if (b.dataset.uact === 'del') requireAdmin('حذف کاربر', () => {\n"
            "      if (!confirm('کاربر ' + userFullName(u) + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "      moveToTrash('user', u, userFullName(u));\n"
            "      users = users.filter(x => x.id !== u.id);\n"
            "      store.save(); renderUserList(); toast('به سطل بازیافت رفت.');\n"
            "    }, 'sup');",
            'user-list-delete-trash')
    s = rep(s,
            "  document.getElementById('udDelBtn').onclick = () => requireAdmin('حذف کاربر', () => {\n"
            "    if (!confirm('کاربر ' + name + ' حذف شود؟')) return;\n"
            "    logChange('delete', 'user', 'کاربر «' + name + '»', 'حذف شد');\n"
            "    users = users.filter(x => x.id !== u.id);\n"
            "    store.save(); showView('users'); toast('حذف شد.');\n"
            "  }, 'sup');",
            "  document.getElementById('udDelBtn').onclick = () => requireAdmin('حذف کاربر', () => {\n"
            "    if (!confirm('کاربر ' + name + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "    moveToTrash('user', u, name);\n"
            "    users = users.filter(x => x.id !== u.id);\n"
            "    store.save(); showView('users'); toast('به سطل بازیافت رفت.');\n"
            "  }, 'sup');",
            'user-detail-delete-trash')

    # ============================================================ users: userDeliveriesFor custodianId
    s = rep(s,
            "  return deliveries.filter(d => {\n"
            "    if (nid && normNationalId(d.nationalId || '') === nid) return true;",
            "  return deliveries.filter(d => {\n"
            "    if (d.custodianId && d.custodianId === u.id) return true; /*UNIFIED-v1: link by id first */\n"
            "    if (nid && normNationalId(d.nationalId || '') === nid) return true;",
            'user-deliveries-custodian')

    # ============================================================ users: detail info + tabs + history
    s = rep(s,
            "    + '<dt>کد ملی</dt><dd>' + esc(u.nationalId || '—') + '</dd>'\n"
            "    + '<dt>واحد</dt><dd>' + esc(u.unit || '—') + '</dd>'\n"
            "    + '<dt>وضعیت</dt><dd>' + esc(u.status) + '</dd>'",
            "    + '<dt>کد ملی</dt><dd>' + esc(u.nationalId || '—') + '</dd>'\n"
            "    + '<dt>واحد</dt><dd>' + esc(u.unit || '—') + '</dd>'\n"
            "    + '<dt>پست سازمانی</dt><dd>' + esc((postById(u.post) || {}).name || u.post || '—') + '</dd>'\n"
            "    + '<dt>OU</dt><dd>' + esc(u.ou || '—') + '</dd>'\n"
            "    + '<dt>Office</dt><dd>' + esc(u.office || '—') + '</dd>'\n"
            "    + '<dt>تلفن داخلی</dt><dd>' + esc(u.internalPhone || '—') + '</dd>'\n"
            "    + '<dt>وضعیت</dt><dd>' + esc(u.status) + '</dd>'",
            'user-detail-info')
    s = rep(s,
            "  document.getElementById('udPane-equip').innerHTML = eq.length\n"
            "    ? eq.map(d => '<h4 style=\"margin:12px 0 4px\">تحویل ' + esc(fmtJalali(d.date)) + ' — ' + esc(d.unit || '') + '</h4>' + delivTableHtml(d)).join('')\n"
            "    : '<p class=\"meta\">این کاربر الان تجهیز تحویل نگرفته است.</p>';",
            "  document.getElementById('udPane-equip').innerHTML = (eq.length\n"
            "    ? eq.map(d => '<h4 style=\"margin:12px 0 4px\">تحویل ' + esc(fmtJalali(d.date)) + ' — ' + esc(d.unit || '') + '</h4>' + delivTableHtml(d)).join('')\n"
            "    : '<p class=\"meta\">این کاربر الان تجهیز تحویل نگرفته است.</p>')\n"
            "    + '<h4 style=\"margin:14px 0 4px\">تجهیزات شبکه</h4>' + netEqListHtmlForUser(u.id); /*UNIFIED-v1 (item 11) */",
            'user-detail-equip-neteq')
    s = rep(s,
            "  const hist = (changeLog || []).filter(h => h.kind === 'user' && (h.target || '').indexOf(name) >= 0).slice(0, 20);",
            "  const hist = recordHistory('user', u.id, name); /*UNIFIED-v1 (item 13.2) */",
            'user-detail-history')
    s = rep(s,
            "    + '<dt>تجهیزات دست او</dt><dd>' + faNum(eqItems) + ' قلم در ' + faNum(eq.length) + ' تحویل</dd>'",
            "    + '<dt>پست سازمانی</dt><dd>' + esc((postById(u.post) || {}).name || u.post || '—') + '</dd>'\n"
            "    + '<dt>تجهیزات دست او</dt><dd>' + faNum(eqItems) + ' قلم در ' + faNum(eq.length) + ' تحویل</dd>'",
            'user-detail-side')
    s = rep(s,
            "              <button type=\"button\" data-tab=\"history\">تاریخچه</button>\n"
            "            </div>\n"
            "            <div class=\"snipe-panes\">\n"
            "              <div id=\"udPane-info\" class=\"snipe-tabpane on\"></div>",
            "              <button type=\"button\" data-tab=\"history\">تاریخچه</button>\n"
            "              <button type=\"button\" data-tab=\"tickets\">تیکت‌ها</button>\n"
            "            </div>\n"
            "            <div class=\"snipe-panes\">\n"
            "              <div id=\"udPane-info\" class=\"snipe-tabpane on\"></div>",
            'user-detail-tab-btn')
    s = rep(s,
            "              <div id=\"udPane-history\" class=\"snipe-tabpane\"></div>",
            "              <div id=\"udPane-history\" class=\"snipe-tabpane\"></div>\n"
            "              <div id=\"udPane-tickets\" class=\"snipe-tabpane\"></div>",
            'user-detail-tab-pane')
    s = rep(s,
            "  document.getElementById('udPane-access').innerHTML = userAccessTableHtml(u);",
            "  document.getElementById('udPane-access').innerHTML = userAccessTableHtml(u);\n"
            "  const uTickets = tickets.filter(t => t.requesterId === u.id);\n"
            "  document.getElementById('udPane-tickets').innerHTML = uTickets.length ? uTickets.map(t => '<p>• <a href=\"javascript:void(0)\" data-t=\"' + t.id + '\">' + esc(t.code || '') + ' — ' + esc(t.title) + '</a> (' + TICKET_STATUS_FA[t.status] + ')</p>').join('') : '<p class=\"meta\">تیکتی برای این کاربر نیست.</p>';\n"
            "  document.querySelectorAll('#udPane-tickets [data-t]').forEach(a => a.onclick = () => openTicketDetail(a.dataset.t));",
            'user-detail-tickets-pane')

    # ============================================================ deliveries: normalizeDelivery
    s = rep(s,
            "  d.beneficiary = d.beneficiary || '';",
            "  d.custodianId = d.custodianId || ''; /*UNIFIED-v1 (item 8) */\n"
            "  d.receivedAt = d.receivedAt || ''; /*UNIFIED-v1 (item 13.1) */\n"
            "  d.receivedBy = d.receivedBy || '';\n"
            "  d.beneficiary = d.beneficiary || '';",
            'normalize-deliv-fields')
    s = rep(s,
            "  d.items.forEach(it => { if (it && typeof it === 'object') { it.benFirst = it.benFirst || ''; it.benLast = it.benLast || ''; it.benNid = normNationalId(it.benNid || ''); } }); /*UI-OVERHAUL-v1: per-item beneficiary — old records migrate silently */",
            "  d.items.forEach(it => { if (it && typeof it === 'object') { it.benFirst = it.benFirst || ''; it.benLast = it.benLast || ''; it.benNid = normNationalId(it.benNid || ''); it.benUserId = it.benUserId || ''; if (typeof it.benAuto === 'undefined') it.benAuto = false; } }); /*UI-OVERHAUL-v1: per-item beneficiary — old records migrate silently; UNIFIED-v1: benUserId/benAuto */",
            'normalize-deliv-item-ben')

    # ============================================================ deliveries: drawer HTML (custodian select)
    s = rep(s,
            '        <label>نام <span class="req">*</span><input id="dFirstName" required placeholder="نام کارمند"></label> <!--PATCH2-REQUIRED-v1-->\n'
            '        <label>نام خانوادگی <span class="req">*</span><input id="dLastName" required placeholder="نام خانوادگی کارمند"></label> <!--PATCH2-REQUIRED-v1-->\n'
            '        <label>کد ملی کارمند (۱۰ رقم) <span class="req">*</span><input id="dNid" required dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۰۰۱۲۳۴۵۶۷۸"></label> <!--PATCH2-REQUIRED-v1-->\n',
            '        <label>تحویل‌گیرنده <span class="req">*</span><select id="dCustodian"></select></label> <!--UNIFIED-v1 (item 8): chosen from the users list, not typed-->\n'
            '        <label>نام<input id="dFirstName" readonly placeholder="نام کارمند"></label>\n'
            '        <label>نام خانوادگی<input id="dLastName" readonly placeholder="نام خانوادگی کارمند"></label>\n'
            '        <label>کد ملی کارمند (۱۰ رقم)<input id="dNid" readonly dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۰۰۱۲۳۴۵۶۷۸"></label>\n',
            'deliv-drawer-custodian')

    # ============================================================ deliveries: custodian change helper
    s = ins_before(s,
                   "function initDelivForm() {",
                   "function onDelivCustodianChange() {\n"
                   "  /*UNIFIED-v1 (item 8): the name/nationalId mirrors follow the chosen user. */\n"
                   "  const sel = document.getElementById('dCustodian');\n"
                   "  const u = sel ? users.find(x => x.id === sel.value) : null;\n"
                   "  document.getElementById('dFirstName').value = u ? u.firstName || '' : '';\n"
                   "  document.getElementById('dLastName').value = u ? u.lastName || '' : '';\n"
                   "  document.getElementById('dNid').value = u ? u.nationalId || '' : '';\n"
                   "  if (u && u.unit) fillUnitSelect(document.getElementById('dUnit'), u.unit);\n"
                   "}\n",
                   'deliv-custodian-change-fn')

    # ============================================================ deliveries: initDelivForm
    s = rep(s,
            "function initDelivForm() {\n"
            "  delivFillItems(null);",
            "function initDelivForm() {\n"
            "  const _dc = document.getElementById('dCustodian');\n"
            "  if (_dc) {\n"
            "    _dc.innerHTML = userOptionsHtml('', { quickAdd: true });\n"
            "    bindUserSelectQuickAdd(_dc, () => { onDelivCustodianChange(); openDrawer('delivDrawer'); });\n"
            "    _dc.addEventListener('change', onDelivCustodianChange);\n"
            "  }\n"
            "  delivFillItems(null);",
            'init-deliv-form-custodian')

    # ============================================================ deliveries: resetDelivForm
    s = rep(s,
            "  document.getElementById('dNid').value = '';\n"
            "  document.getElementById('dFirstName').value = '';\n"
            "  document.getElementById('dLastName').value = '';\n",
            "  const _dc0 = document.getElementById('dCustodian');\n"
            "  if (_dc0) { _dc0.innerHTML = userOptionsHtml('', { quickAdd: true }); _dc0.value = ''; }\n"
            "  document.getElementById('dNid').value = '';\n"
            "  document.getElementById('dFirstName').value = '';\n"
            "  document.getElementById('dLastName').value = '';\n",
            'reset-deliv-form-custodian')

    # ============================================================ deliveries: item beneficiary select
    s = rep(s,
            "    <div class=\"dben\"><span class=\"blbl\">بهره‌بردار این قلم (اختیاری)</span>\n"
            "    <input type=\"text\" class=\"dbenfirst\" placeholder=\"نام\" value=\"${esc(it.benFirst || '')}\">\n"
            "    <input type=\"text\" class=\"dbenlast\" placeholder=\"نام خانوادگی\" value=\"${esc(it.benLast || '')}\">\n"
            "    <input type=\"text\" class=\"dbennid\" dir=\"ltr\" style=\"text-align:left\" inputmode=\"numeric\" placeholder=\"کد ملی\" value=\"${esc(it.benNid || '')}\">\n"
            "    </div>",
            "    <div class=\"dben\"><span class=\"blbl\">بهره‌بردار این قلم (خالی = همان تحویل‌گیرنده)</span>\n"
            "    <input type=\"hidden\" class=\"dbenfirst\" value=\"${esc(it.benFirst || '')}\">\n"
            "    <input type=\"hidden\" class=\"dbenlast\" value=\"${esc(it.benLast || '')}\">\n"
            "    <input type=\"hidden\" class=\"dbennid\" value=\"${esc(it.benNid || '')}\">\n"
            "    <select class=\"dbenuser\">${userOptionsHtml(it.benUserId || '')}</select>\n"
            "    </div>",
            'deliv-item-ben-select')
    s = rep(s,
            "      row.insertAdjacentHTML('afterend', delivItemRowHtml({ item: row.querySelector('.ditem').value, checked: false, serial: '', asset: '', benFirst: row.querySelector('.dbenfirst').value, benLast: row.querySelector('.dbenlast').value, benNid: row.querySelector('.dbennid').value })); /*UI-OVERHAUL-v1: dup copies the per-item beneficiary */",
            "      row.insertAdjacentHTML('afterend', delivItemRowHtml({ item: row.querySelector('.ditem').value, checked: false, serial: '', asset: '', benFirst: row.querySelector('.dbenfirst').value, benLast: row.querySelector('.dbenlast').value, benNid: row.querySelector('.dbennid').value, benUserId: (row.querySelector('.dbenuser') ? row.querySelector('.dbenuser').value : '') })); /*UI-OVERHAUL-v1: dup copies the per-item beneficiary */",
            'deliv-item-dup-benuser')
    s = ins_after(s,
                  "    row.querySelector('.del').onclick = () => { row.remove(); };\n",
                  "    const _bu = row.querySelector('.dbenuser');\n"
                  "    if (_bu) _bu.onchange = () => { const u = users.find(x => x.id === _bu.value); row.querySelector('.dbenfirst').value = u ? u.firstName || '' : ''; row.querySelector('.dbenlast').value = u ? u.lastName || '' : ''; row.querySelector('.dbennid').value = u ? u.nationalId || '' : ''; };\n",
                  'deliv-item-benuser-change')
    s = rep(s,
            "      benFirst: row.querySelector('.dbenfirst').value.trim(),\n"
            "      benLast: row.querySelector('.dbenlast').value.trim(),\n"
            "      benNid: normNationalId(row.querySelector('.dbennid').value.trim()),\n"
            "      itemId: itemId || ''",
            "      benFirst: row.querySelector('.dbenfirst').value.trim(),\n"
            "      benLast: row.querySelector('.dbenlast').value.trim(),\n"
            "      benNid: normNationalId(row.querySelector('.dbennid').value.trim()),\n"
            "      benUserId: (row.querySelector('.dbenuser') ? row.querySelector('.dbenuser').value : '') || '',\n"
            "      itemId: itemId || ''",
            'deliv-collect-benuser')

    # ============================================================ deliveries: saveDelivery
    s = rep(s,
            "function saveDelivery() {\n"
            "  autofillDelivFromUser(); /*SNIPE-REDESIGN-v1*/\n"
            "  const nidRaw = document.getElementById('dNid').value;\n"
            "  const nid = normNationalId(nidRaw);\n"
            "  const firstName = document.getElementById('dFirstName').value.trim();\n"
            "  const lastName = document.getElementById('dLastName').value.trim();",
            "function saveDelivery() {\n"
            "  /*UNIFIED-v1 (item 8): the custodian is CHOSEN from the users list,\n"
            "    not typed. Name/nationalId come from the chosen user record. */\n"
            "  const custSel = document.getElementById('dCustodian');\n"
            "  const custodian = custSel ? users.find(x => x.id === custSel.value) : null;\n"
            "  if (!custodian) { document.getElementById('delivErr').textContent = 'تحویل‌گیرنده را از لیست کاربران انتخاب کن (یا «کاربر تازه» را بزن).'; return; }\n"
            "  const nidRaw = custodian.nationalId || '';\n"
            "  const nid = normNationalId(nidRaw);\n"
            "  const firstName = custodian.firstName || '';\n"
            "  const lastName = custodian.lastName || '';",
            'save-deliv-custodian')
    s = rep(s,
            "  const beneficiary = document.getElementById('dBeneficiary').value.trim();",
            "  const beneficiary = document.getElementById('dBeneficiary').value.trim() || ((firstName + ' ' + lastName).trim()); /*UNIFIED-v1 (item 4): empty record-level beneficiary defaults to the custodian */",
            'save-deliv-beneficiary-default')
    s = rep(s,
            "  const items = delivCollectItems(editingDelivId ? (deliveries.find(x => x.id === editingDelivId) || {}).items : null); /*STAGE2-P1: keep itemId/status/history on edit */",
            "  const items = delivCollectItems(editingDelivId ? (deliveries.find(x => x.id === editingDelivId) || {}).items : null); /*STAGE2-P1: keep itemId/status/history on edit */\n"
            "  items.forEach(it => fillItemBeneficiary({ custodianId: custodian.id, firstName, lastName, nationalId: nid }, it)); /*UNIFIED-v1 (item 4): empty per-item beneficiary = custodian */",
            'save-deliv-fill-ben')
    s = rep(s,
            "    nationalId: nid, firstName, lastName, region, organization, unit, location, beneficiary,",
            "    custodianId: custodian.id, nationalId: nid, firstName, lastName, region, organization, unit, location, beneficiary,",
            'save-deliv-rec-custodian')
    s = rep(s,
            "      ex.nationalId = nid; ex.firstName = firstName; ex.lastName = lastName; ex.region = region; ex.organization = organization; ex.unit = unit; ex.location = location; ex.beneficiary = beneficiary; ex.date = jalaliToISO(dateJ.jy, dateJ.jm, dateJ.jd); ex.items = items; ex.note = document.getElementById('dNote').value.trim();",
            "      const oldItems = (ex.items || []).map(i => i.itemId || i.item);\n"
            "      const oldCust = ex.custodianId || '';\n"
            "      ex.custodianId = custodian.id; ex.nationalId = nid; ex.firstName = firstName; ex.lastName = lastName; ex.region = region; ex.organization = organization; ex.unit = unit; ex.location = location; ex.beneficiary = beneficiary; ex.date = jalaliToISO(dateJ.jy, dateJ.jm, dateJ.jd); ex.items = items; ex.note = document.getElementById('dNote').value.trim();\n"
            "      const removed = oldItems.filter(oid => !(ex.items || []).some(i => (i.itemId || i.item) === oid));\n"
            "      if (removed.length) logChange('edit', 'delivery', 'تحویل «' + delivFullName(ex) + '»', 'اقلام حذف‌شده: ' + faNum(removed.length) + ' قلم', { recId: ex.id });\n"
            "      if (oldCust && oldCust !== custodian.id) logChange('edit', 'delivery', 'تحویل «' + delivFullName(ex) + '»', 'تحویل‌گیرنده عوض شد', { recId: ex.id });\n"
            "      if (scopeActive() && scopeUnits().indexOf(unit) < 0) toast('هشدار: واحد «' + unit + '» بیرون از محدوده دسترسی توست.');",
            'save-deliv-edit-log')

    # ============================================================ deliveries: editDelivery
    s = rep(s,
            "  document.getElementById('dNid').value = r.nationalId || '';\n"
            "  document.getElementById('dFirstName').value = r.firstName || '';\n"
            "  document.getElementById('dLastName').value = r.lastName || '';\n",
            "  const _dcE = document.getElementById('dCustodian');\n"
            "  if (_dcE) { const _cid = r.custodianId || (users.find(x => norm(userFullName(x)) === norm(delivFullName(r)) && normNationalId(x.nationalId) === normNationalId(r.nationalId)) || {}).id || ''; _dcE.innerHTML = userOptionsHtml(_cid, { quickAdd: true }); _dcE.value = _cid; }\n"
            "  document.getElementById('dNid').value = r.nationalId || '';\n"
            "  document.getElementById('dFirstName').value = r.firstName || '';\n"
            "  document.getElementById('dLastName').value = r.lastName || '';\n",
            'edit-deliv-custodian')

    # ============================================================ deliveries: scope filter
    s = rep(s,
            "    if (delivTypeFilter && !delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)) return false;\n"
            "    return true;",
            "    if (delivTypeFilter && !delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)) return false;\n"
            "    if (!inScopeDeliv(r)) return false; /*UNIFIED-v1 (item 5) */\n"
            "    return true;",
            'deliv-filter-scope')

    # ============================================================ deliveries: detail tabs + receipt
    s = rep(s,
            "              <button type=\"button\" data-tab=\"minutes\">صورت‌جلسه</button>",
            "              <button type=\"button\" data-tab=\"minutes\">صورت‌جلسه</button>\n"
            "              <button type=\"button\" data-tab=\"tickets\">تیکت‌ها</button>",
            'deliv-detail-tab-btn')
    s = rep(s,
            "              <div id=\"ddPane-minutes\" class=\"snipe-tabpane\"></div>",
            "              <div id=\"ddPane-minutes\" class=\"snipe-tabpane\"></div>\n"
            "              <div id=\"ddPane-tickets\" class=\"snipe-tabpane\"></div>",
            'deliv-detail-tab-pane')
    s = rep(s,
            "<button class=\"btn btn-sm danger\" id=\"ddDelBtn\">حذف</button>",
            "<button class=\"btn btn-sm\" id=\"ddReceiptBtn\">رسید تحویل</button><button class=\"btn btn-sm\" id=\"ddConfirmBtn\">تأیید دریافت</button><button class=\"btn btn-sm danger\" id=\"ddDelBtn\">حذف</button>",
            'deliv-detail-toolbar-btns')
    s = rep(s,
            "    + '<dt>تاریخ تحویل</dt><dd>' + esc(fmtJalali(r.date)) + '</dd>'",
            "    + '<dt>تاریخ تحویل</dt><dd>' + esc(fmtJalali(r.date)) + '</dd>'\n"
            "    + (r.receivedAt ? '<dt>تأیید دریافت</dt><dd>' + esc(fmtJalaliDT(r.receivedAt)) + ' — ' + esc(r.receivedBy || '') + '</dd>' : '')",
            'deliv-detail-received')
    s = rep(s,
            "  document.getElementById('ddPane-items').innerHTML = delivTableHtml(r, null, { actions: true }); /*STAGE2-P1: per-item actions */",
            "  document.getElementById('ddPane-items').innerHTML = delivTableHtml(r, null, { actions: true }); /*STAGE2-P1: per-item actions */\n"
            "  const dTickets = tickets.filter(t => t.assetRef && t.assetRef.delivId === r.id);\n"
            "  document.getElementById('ddPane-tickets').innerHTML = dTickets.length ? dTickets.map(t => '<p>• <a href=\"javascript:void(0)\" data-t=\"' + t.id + '\">' + esc(t.code || '') + ' — ' + esc(t.title) + '</a> (' + TICKET_STATUS_FA[t.status] + ')</p>').join('') : '<p class=\"meta\">تیکتی به این تحویل وصل نیست.</p>';\n"
            "  document.querySelectorAll('#ddPane-tickets [data-t]').forEach(a => a.onclick = () => openTicketDetail(a.dataset.t));",
            'deliv-detail-tickets-pane')
    s = rep(s,
            "  document.getElementById('ddPrintBtn').onclick = () => printDelivery(r);",
            "  document.getElementById('ddPrintBtn').onclick = () => printDelivery(r);\n"
            "  document.getElementById('ddReceiptBtn').onclick = () => printDeliveryReceipt(r); /*UNIFIED-v1 (item 12.3) */\n"
            "  document.getElementById('ddConfirmBtn').onclick = () => confirmDeliveryReceipt(r.id); /*UNIFIED-v1 (item 13.1) */",
            'deliv-detail-receipt-binds')

    # ============================================================ deliveries: deletes -> trash
    s = rep(s,
            "  document.getElementById('ddDelBtn').onclick = () => requireAdmin('حذف تحویل', () => {\n"
            "    if (!confirm('تحویل ' + name + ' حذف شود؟')) return;\n"
            "    logChange('delete', 'delivery', 'تحویل «' + name + '»', 'حذف شد');\n"
            "    deliveries = deliveries.filter(x => x.id !== r.id);\n"
            "    store.save(); showView('delivery'); toast('حذف شد.');\n"
            "  }, 'sup');",
            "  document.getElementById('ddDelBtn').onclick = () => requireAdmin('حذف تحویل', () => {\n"
            "    if (!confirm('تحویل ' + name + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "    moveToTrash('delivery', r, name);\n"
            "    deliveries = deliveries.filter(x => x.id !== r.id);\n"
            "    store.save(); showView('delivery'); toast('به سطل بازیافت رفت.');\n"
            "  }, 'sup');",
            'deliv-detail-delete-trash')
    s = rep(s,
            "      requireAdmin('حذف گروهی تحویل', () => {\n"
            "        if (!confirm(faNum(sel.length) + ' تحویل حذف شود؟')) return;\n"
            "        logChange('delete', 'delivery', 'حذف گروهی', faNum(sel.length) + ' تحویل حذف شد');\n"
            "        deliveries = deliveries.filter(r => !delivSelected.has(r.id));\n"
            "        delivSelected.clear();\n"
            "        store.save(); renderDelivList(); toast('حذف شد.');\n"
            "      }, 'sup');",
            "      requireAdmin('حذف گروهی تحویل', () => {\n"
            "        if (!confirm(faNum(sel.length) + ' تحویل حذف شود؟ (به سطل بازیافت می‌روند)')) return;\n"
            "        sel.forEach(r => moveToTrash('delivery', r, delivFullName(r)));\n"
            "        deliveries = deliveries.filter(r => !delivSelected.has(r.id));\n"
            "        delivSelected.clear();\n"
            "        store.save(); renderDelivList(); toast('به سطل بازیافت رفتند.');\n"
            "      }, 'sup');",
            'deliv-bulk-delete-trash')
    s = rep(s,
            "    if (b.dataset.dact === 'del') requireAdmin('حذف تحویل', () => {\n"
            "      if (!confirm('تحویل ' + delivFullName(r) + ' حذف شود؟')) return;\n"
            "      logChange('delete', 'delivery', 'تحویل «' + delivFullName(r) + '»', 'حذف شد');\n"
            "      deliveries = deliveries.filter(x => x.id !== r.id);\n"
            "      delivSelected.delete(r.id);\n"
            "      store.save(); renderDelivList(); toast('حذف شد.');\n"
            "    }, 'sup');",
            "    if (b.dataset.dact === 'del') requireAdmin('حذف تحویل', () => {\n"
            "      if (!confirm('تحویل ' + delivFullName(r) + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "      moveToTrash('delivery', r, delivFullName(r));\n"
            "      deliveries = deliveries.filter(x => x.id !== r.id);\n"
            "      delivSelected.delete(r.id);\n"
            "      store.save(); renderDelivList(); toast('به سطل بازیافت رفت.');\n"
            "    }, 'sup');",
            'deliv-list-delete-trash')

    # ============================================================ entries/lessons: deletes -> trash
    s = rep(s,
            "  if (a === 'del') requireAdmin('حذف ورودی', () => {\n"
            "    if (!confirm('ورودی ' + code + ' حذف شود؟')) return;\n"
            "    logChange('delete', 'faq', code + ' — ' + (e.problem || ''), 'حذف شد');\n"
            "    entries = entries.filter(x => x.code !== code);",
            "  if (a === 'del') requireAdmin('حذف ورودی', () => {\n"
            "    if (!confirm('ورودی ' + code + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "    moveToTrash('entry', e, code + ' — ' + (e.problem || ''));\n"
            "    entries = entries.filter(x => x.code !== code);",
            'entry-delete-trash')
    s = rep(s,
            "  if (a === 'del') requireAdmin('حذف آموزش', () => {\n"
            "    if (!confirm('آموزش «' + l.title + '» حذف شود؟')) return;\n"
            "    logChange('delete', 'lesson', 'درس ' + faNum(num) + ' — ' + l.title, 'حذف شد');\n"
            "    lessons = lessons.filter(x => x.num !== num);",
            "  if (a === 'del') requireAdmin('حذف آموزش', () => {\n"
            "    if (!confirm('آموزش «' + l.title + '» حذف شود؟ (به سطل بازیافت می‌رود)')) return;\n"
            "    moveToTrash('lesson', l, 'درس ' + faNum(num) + ' — ' + l.title);\n"
            "    lessons = lessons.filter(x => x.num !== num);",
            'lesson-delete-trash')

    # ============================================================ nav / titles / routing
    s = rep(s,
            "  supervisorLog: ['لاگ سرپرست', 'خانه / لاگ سرپرست']\n"
            "};",
            "  supervisorLog: ['لاگ سرپرست', 'خانه / لاگ سرپرست'],\n"
            "  tickets: ['تیکت‌ها', 'خانه / تیکت‌ها'],\n"
            "  servers: ['سرورها و سامانه‌ها', 'خانه / سرورها و سامانه‌ها'],\n"
            "  netequip: ['تجهیزات شبکه', 'خانه / تجهیزات شبکه'],\n"
            "  trash: ['سطل بازیافت', 'خانه / سطل بازیافت'],\n"
            "  mytasks: ['کارهای امروز من', 'خانه / کارهای امروز من']\n"
            "};",
            'view-titles')
    s = rep(s,
            "document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => b.onclick = () => {\n"
            "  const v = b.dataset.view;\n"
            "  if (v === 'diag') { diag = { path: null, node: null, stack: [], qIndex: 0, result: null }; }\n"
            "  showView(v);\n"
            "});",
            "document.querySelectorAll('.sidebar-menu [data-view]').forEach(b => b.onclick = () => {\n"
            "  const v = b.dataset.view;\n"
            "  if (v === 'trash') { requireAdmin('سطل بازیافت', () => showView('trash'), 'sup'); return; } /*UNIFIED-v1: trash is supervisor-only */\n"
            "  if (v === 'diag') { diag = { path: null, node: null, stack: [], qIndex: 0, result: null }; }\n"
            "  showView(v);\n"
            "});",
            'menu-trash-gate')
    s = rep(s,
            "  if (v === 'supervisorLog') renderSupLog();\n",
            "  if (v === 'supervisorLog') renderSupLog();\n"
            "  if (v === 'tickets') renderTickets(); /*UNIFIED-v1 */\n"
            "  if (v === 'servers') renderServers();\n"
            "  if (v === 'netequip') renderNetEquip();\n"
            "  if (v === 'trash') renderTrash();\n"
            "  if (v === 'mytasks') renderMyTasks();\n"
            "  updateMyTasksBadge();\n"
            "  updateTrashBadge();\n",
            'show-view-new-views')
    s = rep(s,
            "  else if (view === 'supervisorLog') renderSupLog();\n"
            "  else if (view === 'diag') renderDiag();\n"
            "}",
            "  else if (view === 'supervisorLog') renderSupLog();\n"
            "  else if (view === 'diag') renderDiag();\n"
            "  else if (view === 'tickets') renderTickets();\n"
            "  else if (view === 'servers') renderServers();\n"
            "  else if (view === 'netequip') renderNetEquip();\n"
            "  else if (view === 'trash') renderTrash();\n"
            "  else if (view === 'mytasks') renderMyTasks();\n"
            "  updateMyTasksBadge();\n"
            "  updateTrashBadge();\n"
            "}",
            'render-all-new-views')
    s = rep(s,
            "  else if (h === '#supervisorLog') { if (isSupervisor()) showView('supervisorLog'); else showView('home'); }",
            "  else if (h === '#supervisorLog') { if (isSupervisor()) showView('supervisorLog'); else showView('home'); }\n"
            "  else if (h === '#tickets') showView('tickets');\n"
            "  else if (h === '#servers') showView('servers');\n"
            "  else if (h === '#netequip') showView('netequip');\n"
            "  else if (h === '#trash') showView('trash');\n"
            "  else if (h === '#mytasks') showView('mytasks');",
            'route-new-views')
    s = rep(s,
            "function updateSupLogNav() {\n"
            "  const li = document.getElementById('navSupLogLi');\n"
            "  if (li) li.style.display = isSupervisor() ? '' : 'none';\n"
            "}",
            "function updateSupLogNav() {\n"
            "  const li = document.getElementById('navSupLogLi');\n"
            "  if (li) li.style.display = isSupervisor() ? '' : 'none';\n"
            "  const tr = document.getElementById('navTrashLi');\n"
            "  if (tr) tr.style.display = isSupervisor() ? '' : 'none';\n"
            "  updateTrashBadge();\n"
            "}",
            'sup-log-nav-trash')
    s = rep(s,
            "  document.getElementById('serverStatus').textContent = store.mode === 'network' ? 'وضعیت: متصل به سرور' : 'وضعیت: آفلاین — داده شخصی';\n"
            "  refreshAdminSettings();\n"
            "  document.getElementById('serverDlg').showModal();",
            "  document.getElementById('serverStatus').textContent = store.mode === 'network' ? 'وضعیت: متصل به سرور' : 'وضعیت: آفلاین — داده شخصی';\n"
            "  refreshAdminSettings();\n"
            "  renderSettingsManagers(); /*UNIFIED-v1: reference-list managers */\n"
            "  document.getElementById('serverDlg').showModal();",
            'server-btn-render-managers')

    # ============================================================ renderHome: live box
    s = rep(s,
            "function renderHome() {\n"
            "  const counts = delivTypeCounts();",
            "function renderHome() {\n"
            "  renderLiveBox(); /*UNIFIED-v1 (item 8): live unified dashboard */\n"
            "  const counts = delivTypeCounts();",
            'render-home-livebox')

    # ============================================================ init block
    s = rep(s,
            "initMyUnit();\n"
            "initDelivForm();\n"
            "initUserForm(); /*USER-ACCESS-v1*/\n"
            "applyTheme();\n"
            "route();",
            "initMyUnit();\n"
            "initDelivForm();\n"
            "initUserForm(); /*USER-ACCESS-v1*/\n"
            "initTickets();\n"
            "initServers();\n"
            "initNetEquip();\n"
            "initTrash();\n"
            "initMyTasks();\n"
            "initGlobalSearch();\n"
            "initSettingsManagers();\n"
            "migrateSeedCustodians(); /*UNIFIED-v1 (item 8): 21 seed custodians -> users */\n"
            "applyTheme();\n"
            "route();",
            'init-block')
    s = rep(s,
            "store.init();\n"
            "</script>",
            "store.init();\n"
            "ticketSweeps(); /*UNIFIED-v1: auto-close + SLA warnings */\n"
            "startMonitor(); /*UNIFIED-v1: live server checks while logged in */\n"
            "</script>",
            'init-sweeps-monitor')

    # ============================================================ section 6: AD client (item 9)
    # user drawer: AD link fields (DN + sAMAccountName)
    s = rep(s,
            '<label>شماره تلفن داخلی<input id="uInternalPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۲۱۰۱"></label>',
            '<label>شماره تلفن داخلی<input id="uInternalPhone" dir="ltr" style="text-align:left" inputmode="numeric" placeholder="مثلاً ۲۱۰۱"></label>\n'
            '        <label>DN در اکتیو دایرکتوری<input id="uAdDn" dir="ltr" style="text-align:left" placeholder="CN=...,OU=...,DC=..."></label>\n'
            '        <label>نام کاربری AD (sAMAccountName)<input id="uAdSam" dir="ltr" style="text-align:left" placeholder="مثلاً m.mohammadian"></label>',
            'user-form-ad-fields')
    # editUser: fill AD fields
    s = rep(s,
            "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = u.internalPhone || '';",
            "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = u.internalPhone || '';\n"
            "  const _adDn = document.getElementById('uAdDn'); if (_adDn) _adDn.value = u.adDn || '';\n"
            "  const _adSam = document.getElementById('uAdSam'); if (_adSam) _adSam.value = u.adSam || '';",
            'edit-user-ad-fill')
    # saveUser: read AD fields
    s = rep(s,
            "  const internalPhone = (document.getElementById('uInternalPhone') ? document.getElementById('uInternalPhone').value.trim() : '');",
            "  const internalPhone = (document.getElementById('uInternalPhone') ? document.getElementById('uInternalPhone').value.trim() : '');\n"
            "  const adDn = (document.getElementById('uAdDn') ? document.getElementById('uAdDn').value.trim() : '');\n"
            "  const adSam = (document.getElementById('uAdSam') ? document.getElementById('uAdSam').value.trim() : '');",
            'save-user-ad-read')
    # saveUser edit branch: store AD fields
    s = rep(s,
            "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone;",
            "    u.post = post; u.ou = ou; u.office = office; u.internalPhone = internalPhone; u.adDn = adDn; u.adSam = adSam; /*UNIFIED-v1 item 9 */",
            'save-user-ad-edit')
    # saveUser new branch: include AD fields
    s = rep(s,
            "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone,",
            "      nationalId: nid, firstName, lastName, unit, status, post, ou, office, internalPhone, adDn, adSam,",
            'save-user-ad-new')
    # normalizeUser: AD defaults
    s = rep(s,
            "  u.unit = u.unit || '';\n  if (!u.status) u.status = 'در حال کار';",
            "  u.unit = u.unit || '';\n  u.adDn = u.adDn || ''; u.adSam = u.adSam || ''; /*UNIFIED-v1 item 9 */\n  if (!u.status) u.status = 'در حال کار';",
            'normalize-user-ad')
    # user detail: AD card in the side panel + bind its buttons
    s = rep(s,
            "    + '</dl>';\n  document.querySelectorAll('#udTabs [data-tab]').forEach(b => b.onclick = () => setUserTab(b.dataset.tab));",
            "    + '</dl>' + adCardHtml(u); /*UNIFIED-v1 item 9 */\n  document.querySelectorAll('#udTabs [data-tab]').forEach(b => b.onclick = () => setUserTab(b.dataset.tab));",
            'user-detail-ad-card')
    s = rep(s,
            "  document.getElementById('udEditBtn').onclick = ev => requireAdmin('ویرایش کاربر'",
            "  bindAdCard(u); /*UNIFIED-v1 item 9 */\n  document.getElementById('udEditBtn').onclick = ev => requireAdmin('ویرایش کاربر'",
            'user-detail-ad-bind')
    # settings managers: render AD settings
    s = rep(s,
            "  renderAccessReviews();\n}",
            "  renderAccessReviews();\n  renderAdSettings(); /*UNIFIED-v1 item 9 */\n}",
            'settings-mgr-ad')
    # init block: initAd()
    s = rep(s,
            "initGlobalSearch();\ninitSettingsManagers();",
            "initGlobalSearch();\ninitAd(); /*UNIFIED-v1 item 9 */\ninitSettingsManagers();",
            'init-ad')

    # --- UNIFIED-v1 fix (net test found it): serialize store.save()
    # moveToTrash() saves AND its caller saves again; two concurrent saves
    # share one baseVersion, the second gets a self-inflicted 409 and the
    # server state reverts the local change (delete reappears). Chain saves
    # so each one posts with the fresh version.
    s = rep(s,
            "  async save() {\n    if (this.mode === 'network' && this.online) {",
            "  save() {\n"
            "    /*UNIFIED-v1: serialize saves (see note above). */\n"
            "    const run = () => this._saveOnce();\n"
            "    this._saveChain = (this._saveChain || Promise.resolve()).then(run, run);\n"
            "    return this._saveChain;\n"
            "  },\n"
            "  async _saveOnce() {\n    if (this.mode === 'network' && this.online) {",
            'save-serialize')

    # --- UNIFIED-v1 fix (net test found it): push roster after sup login
    # syncWithServer() only pushes the roster when a supervisor is logged in
    # with a token; at init() nobody is logged in yet, and requireAdmin()
    # returns early while unlocked — so a fresh server's roster stayed empty
    # forever and operators could never log in online (verify-operator 404).
    # Push right after a successful supervisor login.
    s = rep(s,
            "        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });\n        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }",
            "        admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username });\n        if (store.online && store.serverUrl) admin.syncWithServer(); /*UNIFIED-v1: push local roster to a fresh server (see note above) */\n        if (cap && !canCap(cap)) { err.textContent = 'این نقش به این کار دسترسی ندارد.'; admin.lock(); return; }",
            'roster-push-after-sup-login')

    # --- UNIFIED-v1 fix (net test found it): loadLocal must not clobber
    # the seeded rosterVersion. The build seeds `rosterVersion: 1` so a fresh
    # client outranks a fresh server, but loadLocal() did
    # `this.rosterVersion = o.rosterVersion || 0` — with nothing saved yet
    # that reset it to 0, versions tied, and the content-diff branch let an
    # EMPTY server roster wipe the local 31-entry roster (mergeRoster maps
    # over the server list). Keep the literal default when nothing is saved.
    s = rep(s,
            "      this.rosterVersion = o.rosterVersion || 0;",
            "      this.rosterVersion = (o.rosterVersion !== undefined && o.rosterVersion !== null) ? o.rosterVersion : this.rosterVersion; /*UNIFIED-v1: keep seeded literal when nothing saved (see note above) */",
            'loadlocal-roster-version')

    # --- UNIFIED-v1: visible version label. The base template says
    # "نسخه ۳" in the sidebar + footer; this delivery is presented as
    # UNIFIED-v1, so the label shown to the user must say so.
    s = rep(s,
            '<div class="side-ver">نسخه ۳ • شبکه‌ای</div>',
            '<div class="side-ver">UNIFIED-v1 • شبکه‌ای</div>',
            'version-label-sidebar')
    s = rep(s,
            'پایگاه دانش راهبر سیستم سازمان فناوری اطلاعات و ارتباطات شهرداری اراک — نسخه ۳ • <span id="footStats"></span>',
            'پایگاه دانش راهبر سیستم سازمان فناوری اطلاعات و ارتباطات شهرداری اراک — UNIFIED-v1 • <span id="footStats"></span>',
            'version-label-footer')

    # ============================================================ write + verify
    OUT.write_text(s, encoding='utf-8')
    print(f'patched ok ({len(s)} chars) -> {OUT}')
    print(f'md5: {hashlib.md5(OUT.read_bytes()).hexdigest()}')
    # Old unlock dialogs stay as dead code (their only internal link is
    # adminSupLink); requireAdmin must not call them any more.
    for ln in s.splitlines():
        if ('openOperatorUnlock(' in ln or 'openAdminUnlock(' in ln) and 'function ' not in ln and 'adminSupLink' not in ln:
            print(f'FAIL leftover old login call: {ln.strip()[:120]}')
            sys.exit(1)
    if 'openLoginDialog(label, fn, level, cap)' not in s:
        print('FAIL requireAdmin does not call openLoginDialog with cap')
        sys.exit(1)
    print('login calls ok (openLoginDialog with cap)')


if __name__ == '__main__':
    main()
