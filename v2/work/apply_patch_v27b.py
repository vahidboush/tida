#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""apply_patch_v27b.py — v2.7 template patch, part B (client UI).
پچ لنگرمحور قالب v2.7 — بخش دوم (رابط کاربری).
Applies the remaining v2.7 client changes to work/template-v2.html:
items 7, 12, 14, 15, 16, 20, 21, 22, 23, 24, 25, 26/27/30, 28, 29.
Anchor-based, idempotent (skips when the unique marker is already
present), fail-loud (any anchor not found exactly once aborts).
Run from ~/workspace/kb-app/v2/work :  python3 apply_patch_v27b.py
"""
import sys

TPL = 'template-v2.html'
with open(TPL, encoding='utf-8') as f:
    src = f.read()

DONE = [0]


def patch(old, new, marker, name):
    """Replace `old` (must occur exactly once) with `new`.

    Skips silently when `marker` is already in the file (idempotent re-run).
    """
    global src
    if marker in src:
        print('SKIP %s: marker present' % name)
        return
    n = src.count(old)
    if n != 1:
        raise SystemExit('FAIL %s: anchor found %dx (want 1): %r' % (name, n, old[:90]))
    src = src.replace(old, new, 1)
    DONE[0] += 1
    print('OK   %s' % name)


# ---------------------------------------------------------------- CSS ---

# C1 — .arow rebuild + new v2.7 styles (items 7, 14, 22, 24, 25).
patch(
    """.arow input[type=text] { font-size: 16px; padding: 6px 8px; }""",
    """.arow input[type=text] { font-size: 16px; padding: 6px 8px; }
/* v2.7: .arow rebuilt (item 22) — the ablagh stamp moves to its own full-width row so it can never cover the note input on mobile; note inputs inherit the app font (Samim). */
.arow { grid-template-areas: "check name note" "stamp stamp stamp"; }
.arow input[type=checkbox] { grid-area: check; }
.arow .aname { grid-area: name; }
.arow input[type=text] { grid-area: note; font-family: inherit; }
.arow .ablagh-stamp { grid-area: stamp; }
.arow .sugg-badge { grid-area: note; justify-self: start; }
.arow.sugg-diff { background: rgba(255, 193, 7, .14); border-radius: 6px; }
.sugg-badge { display: inline-block; background: #ffb300; color: #3a2b00; font-size: 11px; font-weight: 700; border-radius: 8px; padding: 1px 7px; margin-inline-start: 6px; white-space: nowrap; }
.tl-item .tl-first { cursor: pointer; display: flex; justify-content: space-between; gap: 8px; }
.tl-item .tl-toggle { color: var(--muted); font-weight: 700; }
.tick2 { color: #2e7d32; font-weight: 700; }
body.dark .tick2 { color: #81c784; }
.head-icon-wrap { position: relative; flex-shrink: 0; }
.head-panel { min-width: 320px; max-width: 92vw; max-height: 62vh; overflow: auto; padding: 6px; }
.head-panel .hp-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 2px 6px 6px; }
.head-panel .hp-head .btn { width: auto; padding: 4px 8px; }
.head-panel .hp-row { display: block; width: 100%; text-align: right; font-family: inherit; background: none; border: none; padding: 8px 10px; font-size: 13px; color: var(--ink); cursor: pointer; border-bottom: 1px solid var(--line); }
.head-panel .hp-row:hover { background: var(--chip); }
.head-panel .hp-row .hp-t { display: block; color: var(--muted); font-size: 11px; }
.hbtn { position: relative; }
.hbtn .notif-badge { position: absolute; top: -4px; left: -4px; }
.dev-tag { color: var(--muted); font-size: 12px; font-weight: 400; }
.msg-layout { display: grid; grid-template-columns: 300px 1fr; gap: 14px; align-items: start; }
.msg-space-item { display: flex; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; margin-bottom: 8px; cursor: pointer; }
.msg-space-item.on { border-color: var(--blue); background: var(--chip); }
.msg-space-item .ms-name { font-weight: 700; }
.msg-space-item .ms-meta { color: var(--muted); font-size: 12px; }
.msg-chat { max-height: 52vh; overflow: auto; }
.msg-line { margin-bottom: 10px; }
.msg-line .ms-sender { font-weight: 700; font-size: 13px; }
.msg-line .ms-time { color: var(--muted); font-size: 11px; }
@media (max-width: 900px) { .msg-layout { grid-template-columns: 1fr; } }""",
    'v2.7-CSS-AROW',
    'css-arow+head-icons+messenger (items 7/14/22/24/25)')

# C2 — mobile .arow: note and stamp each get their own full-width row.
patch(
    """@media (max-width: 640px) { .arow { grid-template-columns: 26px 1fr; } .arow input[type=text] { grid-column: 2; } }""",
    """@media (max-width: 640px) { .arow { grid-template-columns: 26px 1fr; grid-template-areas: "check name" "note note" "stamp stamp"; } } /*v2.7: mobile row — note and stamp each take their own full-width row (item 22) */""",
    'v2.7-CSS-AROW-MOBILE',
    'css-arow-mobile (item 22)')

# C3 — dead .head-create rules (item 29).
patch(
    """.head-create { position: relative; }
.head-create .hbtn { white-space: nowrap; }""",
    """/* v2.7: .head-create removed (item 29 — quick-create moved to each view's own button). */""",
    'v2.7-CSS-HEAD-CREATE',
    'css-head-create-removed (item 29)')

# C4 — header breathing room so the theme toggle stays visible (item 28).
patch(
    """@media (max-width: 1100px) { .head-lookup, .head-create { display: none; } } /*VISUAL-FIX-v2.1: at 1366 zoom 1.5 the header is ~911px wide — hiding search/create keeps the user box (logout) visible */""",
    """/* v2.7: header breathing room (item 28) — at <=1500px hide the global search (also reachable from the sidebar) and shrink the unit select so the theme toggle and the new bell/urgent icons always stay visible in Electron; the quick-create button is gone (item 29). */
@media (max-width: 1500px) { .head-lookup { display: none; } .main-header .logo small { display: none; } .myunit select { max-width: 140px; } }
@media (max-width: 1100px) { .head-lookup { display: none; } }
.main-header .logo { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.main-header .hbtn { flex-shrink: 0; }
.head-lookup { flex: 1 1 auto; min-width: 0; }
.head-lookup input { width: 100%; max-width: 300px; }""",
    'v2.7-CSS-HEADER-ROOM',
    'css-header-room (item 28)')

# ------------------------------------------------------- HTML: header ---

# H1 — replace the quick-create menu with the bell + urgent icons (items 24, 29).
patch(
    """  <div class="head-create"><button class="hbtn" id="headCreateBtn" title="ثبت تازه"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> ثبت تازه ▾</button>
    <div class="head-menu" id="headCreateMenu" hidden>
      <button type="button" data-hc="delivery"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.28 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg> ثبت تحویل تازه</button>
      <button type="button" data-hc="user"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg> ثبت کاربر تازه</button>
      <button type="button" data-hc="faq"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.4 1 2.3h6c0-.9.4-1.8 1-2.3A7 7 0 0 0 12 2z"/></svg> ثبت ورودی تازه</button>
      <button type="button" data-hc="lesson"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg> ثبت آموزش تازه</button>
    </div></div>""",
    """  <!--v2.7-HEAD-ICONS: header bell + urgent-alert icons (item 24) — bell shows the dashboard notifs, triangle shows urgent items; both role-filtered via notifVisible; badges hidden at zero.-->
  <div class="head-icon-wrap">
    <button class="hbtn" id="headNotifBtn" type="button" title="اعلان‌ها" aria-label="اعلان‌ها"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><span class="notif-badge" id="headNotifBadge" style="display:none"></span></button>
    <div class="head-menu head-panel" id="headNotifPanel" hidden><div class="hp-head"><b>اعلان‌ها</b><button class="btn ghost btn-sm" id="headNotifReadAll" type="button">خوانده‌شدن همه</button></div><div id="headNotifList"></div></div>
  </div>
  <div class="head-icon-wrap">
    <button class="hbtn" id="headUrgentBtn" type="button" title="هشدارهای فوری" aria-label="هشدارهای فوری"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="#e74c3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg><span class="notif-badge" id="headUrgentBadge" style="display:none"></span></button>
    <div class="head-menu head-panel" id="headUrgentPanel" hidden><div class="hp-head"><b>هشدارهای فوری</b></div><div id="headUrgentList"></div></div>
  </div>""",
    'v2.7-HEAD-ICONS',
    'html-header-icons (items 24+29)')

# ------------------------------------------------------ HTML: sidebar ---

# H2 — messenger menu item after tickets (item 25). updateSupLogNav hides
# it automatically for roles that may not open it (VIEW_ROLES.messenger).
patch(
    """    <li><button data-view="tickets"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg></span><span class="lbl">تیکت‌ها</span> <span class="notif-badge" id="ticketBadge" style="display:none"></span></button></li>""",
    """    <li><button data-view="tickets"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg></span><span class="lbl">تیکت‌ها</span> <span class="notif-badge" id="ticketBadge" style="display:none"></span></button></li>
    <li><button data-view="messenger"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg></span><span class="lbl">پیام‌رسان</span> <span class="notif-badge" id="msgBadge" style="display:none"></span></button></li><!--v2.7-MSG-MENU-->""",
    'v2.7-MSG-MENU',
    'html-messenger-menu (item 25)')

# H3 — «در حال توسعه» next to میزکار in the sidebar (item 26).
patch(
    """<span class="lbl">میزکار</span>""",
    """<span class="lbl">میزکار</span><span class="dev-tag" id="mizitoDevTag"> (در حال توسعه)</span>""",
    'mizitoDevTag',
    'html-dev-tag-mizito-menu (item 26)')

# H4 — «در حال توسعه» next to پایگاه دانش section header (item 27).
patch(
    """    <li class="section">پایگاه دانش</li>""",
    """    <li class="section">پایگاه دانش<span class="dev-tag" id="kbDevTag"> (در حال توسعه)</span></li>""",
    'kbDevTag',
    'html-dev-tag-kb-menu (item 27)')

# H5 — «در حال توسعه» in the میزکار section title (item 26).
patch(
    """      <h2>میزکار</h2>""",
    """      <h2>میزکار<span class="dev-tag" id="mizitoDevTagH"> (در حال توسعه)</span></h2>""",
    'mizitoDevTagH',
    'html-dev-tag-mizito-title (item 26)')

# ------------------------------------------------- HTML: messenger view ---

# H6 — the messenger view, right before the trash view (item 25).
patch(
    """  <section class="view" id="view-trash">""",
    """  <!--v2.7-MSG: group + channel messenger (item 25) — no private messages; server-stored; membership-gated; simple polling.-->
  <section class="view" id="view-messenger">
    <div class="view-head">
      <h2>پیام‌رسان</h2>
      <div class="snipe-toolbar">
        <button class="btn accent" id="msgSpaceAddBtn" type="button">＋ فضای تازه</button>
      </div>
    </div>
    <p class="hint">گروه و کانال برای اعلام به همه — بدون پیام خصوصی. فقط اعضای هر فضا آن را می‌بینند.</p>
    <div class="msg-layout">
      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title">فضاها</h3></div>
        <div class="box-body"><div id="msgSpaceList"><p class="meta">در حال بارگذاری…</p></div></div>
      </div>
      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title" id="msgChatTitle">گفت‌وگو</h3><span class="meta" id="msgChatMeta"></span></div>
        <div class="box-body">
          <div class="msg-chat" id="msgChatBody"><p class="meta">فضایی را انتخاب کن.</p></div>
          <div class="row" id="msgSendRow" style="display:none;margin-top:10px"><input id="msgInput" placeholder="پیام بنویس…" maxlength="2000" style="flex:1"><button class="btn accent" id="msgSendBtn" type="button">ارسال</button></div>
          <div class="row" id="msgManageRow" style="display:none;margin-top:8px"><button class="btn ghost btn-sm" id="msgManageBtn" type="button">مدیریت فضا</button></div>
        </div>
      </div>
    </div>
    <div class="box box-primary" id="msgSpaceForm" style="display:none;margin-top:14px">
      <div class="box-header"><h3 class="box-title" id="msgFormTitle">فضای تازه</h3></div>
      <div class="box-body">
        <div class="row"><input id="msgFormName" placeholder="نام فضا" maxlength="60" style="flex:1"></div>
        <div class="row" style="margin-top:8px"><label>نوع فضا <select id="msgFormKind"><option value="group">گروه — همه اعضا می‌نویسند</option><option value="channel">کانال — فقط تیک‌خورده‌ها می‌نویسند</option></select></label></div>
        <h4 style="margin:12px 0 4px">اعضا</h4>
        <div id="msgFormMembers"></div>
        <div id="msgWritersWrap" style="display:none"><h4 style="margin:12px 0 4px">می‌تواند بنویسد (فقط کانال)</h4><div id="msgFormWriters"></div></div>
        <h4 style="margin:12px 0 4px">ادمین فضا</h4>
        <div class="row"><select id="msgFormAdmin"></select></div>
        <div class="row" style="margin-top:10px"><button class="btn accent" id="msgFormSave" type="button">ذخیره</button> <button class="btn ghost" id="msgFormCancel" type="button">انصراف</button></div>
      </div>
    </div>
  </section>
  <section class="view" id="view-trash">""",
    'v2.7-MSG-VIEW',
    'html-messenger-view (item 25)')

# ------------------------------------------- HTML: user form collapse ---

# H7 — accesses start collapsed in the new-user form (item 20).
patch(
    """      <h3 class="sec" style="font-size:19px">دسترسی‌ها <span class="meta" id="uAccessCount"></span> <button class="help-btn" data-help="accessCatalog" title="راهنما">؟</button></h3>
      <div id="userAccesses"></div>""",
    """      <h3 class="sec" style="font-size:19px">دسترسی‌ها <span class="meta" id="uAccessCount"></span> <button class="help-btn" data-help="accessCatalog" title="راهنما">؟</button> <button class="btn ghost btn-sm" id="uAccessToggle" type="button">▸ نمایش دسترسی‌ها</button></h3><!--v2.7-COLLAPSE: accesses start collapsed (item 20).-->
      <div id="userAccessesWrap" style="display:none"><div id="userAccesses"></div></div>""",
    'v2.7-COLLAPSE',
    'html-user-accesses-collapsed (item 20)')

# ---------------------------------------------- HTML: book references ---

# H8 — remove the book mentions from help texts (item 21). The book
# section itself and the book view stay untouched (user decision).
patch(
    """نوع‌های دسترسی (۱۷ مورد کتاب)""",
    """نوع‌های دسترسی (۱۷ مورد)""",
    'v2.7-NOBOOK-1',
    'html-nobook-settings-title (item 21)')
patch(
    """هر کاربر ۱۷ دسترسی کتاب (یوزر شبکه،""",
    """هر کاربر ۱۷ دسترسی (یوزر شبکه،""",
    'v2.7-NOBOOK-2',
    'html-nobook-user-hint (item 21)')
patch(
    """هر کاربر ۱۷ دسترسی کتاب را دارد:""",
    """هر کاربر ۱۷ دسترسی دارد:""",
    'v2.7-NOBOOK-3',
    'html-nobook-catalog-help (item 21)')

# ------------------------------------------------- HTML: terminology ---

# H9 — «نقش سازمانی» instead of «پست سازمانی» in the views v2.7 touches
# (item 12): user form, ablagh form, settings, post editor, toasts, lists.
patch(
    """<label>پست سازمانی<select id="uPost"></select></label>""",
    """<label>نقش سازمانی<select id="uPost"></select></label>""",
    'v2.7-TERM-1',
    'html-term-user-post (item 12)')
patch(
    """<label>پست جدید <span class="req">*</span><select id="abPost"></select></label>""",
    """<label>نقش سازمانی جدید <span class="req">*</span><select id="abPost"></select></label>""",
    'v2.7-TERM-2',
    'html-term-ablagh-post (item 12)')
patch(
    """    <h4 style="margin:12px 0 2px">پست‌های سازمانی و قالب دسترسی <button class="btn ghost btn-sm" id="postAddBtn" type="button">＋ پست تازه</button></h4>""",
    """    <h4 style="margin:12px 0 2px">نقش‌های سازمانی و قالب دسترسی <button class="btn ghost btn-sm" id="postAddBtn" type="button">＋ نقش سازمانی تازه</button></h4>""",
    'v2.7-TERM-3',
    'html-term-settings-posts (item 12)')
patch(
    """لیست راهبرها، نقش‌ها و پست‌های سازمانی""",
    """لیست راهبرها و نقش‌های سازمانی""",
    'v2.7-TERM-3b',
    'html-term-settings-card (item 12)')
patch(
    """دسترسی‌های پست جدید""",
    """دسترسی‌های نقش سازمانی جدید""",
    'v2.7-TERM-3c',
    'html-term-ablagh-acc-title (item 12)')
patch(
    """با انتخاب پست جدید، قالب دسترسی آن پست اعمال می‌شود""",
    """با انتخاب نقش سازمانی جدید، قالب دسترسی آن نقش اعمال می‌شود""",
    'v2.7-TERM-3d',
    'html-term-ablagh-acc-hint (item 12)')
patch(
    """هر پست یک قالب دسترسی پیش‌فرض دارد؛ با انتخاب پست در فرم کاربر تازه، همین دسترسی‌ها تیک می‌خورند. سه دسترسی همگانی (یوزر شبکه، اتوماسیون اداری، چهره و اثر انگشت) در همه پست‌ها هست. حذف پستی که کاربری دارد، با نام آن کاربرها رد می‌شود.""",
    """هر نقش سازمانی یک قالب دسترسی پیش‌فرض دارد؛ با انتخاب نقش سازمانی در فرم کاربر تازه، همین دسترسی‌ها تیک می‌خورند. سه دسترسی همگانی (یوزر شبکه، اتوماسیون اداری، چهره و اثر انگشت) در همه نقش‌های سازمانی هست. حذف نقش سازمانی‌ای که کاربری دارد، با نام آن کاربرها رد می‌شود.""",
    'v2.7-TERM-4',
    'html-term-settings-hint (item 12)')
patch(
    """'<option value="">— بدون پست —</option>'""",
    """'<option value="">— بدون نقش سازمانی —</option>'""",
    'v2.7-TERM-5',
    'html-term-post-empty (item 12)')
patch(
    """'<label>نام پست</label>""",
    """'<label>نام نقش سازمانی</label>""",
    'v2.7-TERM-6',
    'html-term-post-editor-name (item 12)')
patch(
    """دسترسی‌های پیش‌فرض این پست""",
    """دسترسی‌های پیش‌فرض این نقش سازمانی""",
    'v2.7-TERM-7',
    'html-term-post-editor-acc (item 12)')
patch(
    """openAdminDlg(id ? 'ویرایش پست' : 'پست تازه',""",
    """openAdminDlg(id ? 'ویرایش نقش سازمانی' : 'نقش سازمانی تازه',""",
    'v2.7-TERM-7b',
    'html-term-post-editor-title (item 12)')
patch(
    """'قالب دسترسی پست اعمال شد؛ قبل از ذخیره می‌توانی کم‌وزیاد کنی.'""",
    """'قالب دسترسی نقش سازمانی اعمال شد؛ قبل از ذخیره می‌توانی کم‌وزیاد کنی.'""",
    'v2.7-TERM-8',
    'html-term-post-toast (item 12)')
patch(
    """<th>پست جدید</th>""",
    """<th>نقش سازمانی جدید</th>""",
    'v2.7-TERM-9',
    'html-term-ablagh-list (item 12)')
patch(
    """+ '<dt>پست</dt><dd>'""",
    """+ '<dt>نقش سازمانی</dt><dd>'""",
    'v2.7-TERM-10',
    'html-term-timeline-head (item 12)')

# ------------------------------------------- HTML: dev-tag switch (30) ---

# H10 — supervisor-only switch in the config settings card (item 30).
patch(
    """    <div class="row"><button class="btn ghost" id="configSaveBtn" type="button">ثبت پیکربندی</button></div>
  </div>""",
    """    <div class="row"><button class="btn ghost" id="configSaveBtn" type="button">ثبت پیکربندی</button></div>
    <div id="devTagRow" style="margin-top:16px"><!--v2.7-DEV-TAGS: supervisor-only switch (item 30) — hides the «در حال توسعه» labels next to میزکار and پایگاه دانش; default shown; persisted in stats.showDevTags.-->
      <h4 style="margin:0 0 2px">برچسب «در حال توسعه»</h4>
      <p class="hint">برچسب کنار «میزکار» و «پایگاه دانش» در منو (و تیتر میزکار) — فقط سرپرست می‌تواند آن را خاموش یا روشن کند.</p>
      <label class="row" style="align-items:center;gap:8px"><input type="checkbox" id="devTagSwitch"> نمایش برچسب «(در حال توسعه)»</label>
    </div>
  </div>""",
    'v2.7-DEV-TAGS',
    'html-dev-tag-switch (item 30)')

# ------------------------------------------- tickets view reorder (15) ---


def reorder_tickets():
    """Reorder the tickets view top-to-bottom (item 15):
    search/filter, area+summary, ticket list, KPIs, output.
    Line-based, scoped to the view-tickets section: each box is a
    `    <div class="box box-primary">` block closed by the next line
    that is exactly `    </div>`."""
    global src
    if 'v2.7-TICKETS-ORDER' in src:
        print('SKIP tickets-order: marker present')
        return
    lines = src.split('\n')
    sec_start = next(i for i, ln in enumerate(lines)
                     if '<section class="view" id="view-tickets">' in ln)
    sec_end = next(i for i in range(sec_start, len(lines))
                   if lines[i].strip() == '</section>')
    seg = lines[sec_start:sec_end + 1]

    def find_box(title_h3):
        hi = next(i for i, ln in enumerate(seg) if title_h3 in ln)
        si = hi
        while not seg[si].startswith('    <div class="box box-primary">'):
            si -= 1
        ei = si + 1
        while seg[ei] != '    </div>':
            ei += 1
        return si, ei

    kpi = find_box('<h3 class="box-title">شاخص‌های تیکت</h3>')
    srch = find_box('<h3 class="box-title">جست‌وجو و فیلتر</h3>')
    tick = find_box('<h3 class="box-title">تیکت‌ها</h3>')
    outp = find_box('<h3 class="box-title">خروجی</h3>')
    top = next(i for i, ln in enumerate(seg)
               if ln.startswith('    <div class="ticket-top-row">'))
    if not (top < kpi[0] < srch[0] < tick[0] < outp[0]):
        raise SystemExit('FAIL tickets-order: unexpected box order %r'
                         % ([top, kpi, srch, tick, outp],))
    kpi_box = seg[kpi[0]:kpi[1] + 1]
    srch_box = seg[srch[0]:srch[1] + 1]
    tick_box = seg[tick[0]:tick[1] + 1]
    outp_box = seg[outp[0]:outp[1] + 1]
    top_box = seg[top:kpi[0]]
    marker = ['    <!--v2.7-TICKETS-ORDER: search, area+summary, list, KPIs, output (item 15).-->']
    new_seg = (seg[:top] + marker + srch_box + top_box + tick_box
               + kpi_box + outp_box + seg[outp[1] + 1:])
    sec_text = '\n'.join(new_seg)
    order = ['جست‌وجو و فیلتر', 'ticket-top-row',
             '<h3 class="box-title">تیکت‌ها</h3>', 'شاخص‌های تیکت', 'خروجی']
    pos = [sec_text.index(s) for s in order]
    if pos != sorted(pos):
        raise SystemExit('FAIL tickets-order: reorder check failed')
    src = '\n'.join(lines[:sec_start] + new_seg + lines[sec_end + 1:])
    DONE[0] += 1
    print('OK   tickets-view-reorder (item 15)')


reorder_tickets()

# ---------------------------------------------------------------- JS ---

# J1 — messenger in VIEW_TITLES (item 25).
patch(
    """  agents: ['اینونتری کلاینت‌ها', 'خانه / اینونتری کلاینت‌ها'] /*v2.6-AGENTS*/
};""",
    """  agents: ['اینونتری کلاینت‌ها', 'خانه / اینونتری کلاینت‌ها'], /*v2.6-AGENTS*/
  messenger: ['پیام‌رسان', 'خانه / پیام‌رسان'] /*v2.7-MSG-TITLES: group + channel messenger (item 25) */
};""",
    'v2.7-MSG-TITLES',
    'js-view-titles-messenger (item 25)')

# J2 — messenger in VIEW_ROLES (item 25): like tickets, guest excluded.
patch(
    """  agents: ['role-admin', 'role-sup', 'role-op', 'role-net'], /*v2.6-AGENTS: same as delivery */""",
    """  agents: ['role-admin', 'role-sup', 'role-op', 'role-net'], /*v2.6-AGENTS: same as delivery */
  messenger: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.7-MSG: like tickets — guest excluded; spaces are membership-gated on the server anyway */""",
    'v2.7-MSG-ROLES',
    'js-view-roles-messenger (item 25)')

# J3 — showView: render messenger; re-apply dev tags; stop the chat poll
# when leaving the messenger view.
patch(
    """  if (v === 'agents') renderAgents(); /*v2.6-AGENTS*/""",
    """  if (v === 'agents') renderAgents(); /*v2.6-AGENTS*/
  if (v === 'messenger') renderMessenger(); /*v2.7-MSG*/""",
    'v2.7-MSG-SHOWVIEW',
    'js-showview-messenger (item 25)')
patch(
    """  updateMyTasksBadge();
  updateMzBadge(); /*v2.3: Mizito*/
  updateTrashBadge();
  window.scrollTo(0, 0);""",
    """  updateMyTasksBadge();
  updateMzBadge(); /*v2.3: Mizito*/
  updateTrashBadge();
  applyDevTags(); /*v2.7-DEV-TAGS: re-apply the «در حال توسعه» labels on every navigation (item 30) */
  if (v !== 'messenger') msgStopPoll(); /*v2.7-MSG: stop the chat poll when leaving the messenger view */
  window.scrollTo(0, 0);""",
    'v2.7-SHOWVIEW-TAIL',
    'js-showview-tail (items 25+30)')

# J4 — keep the header badges in sync whenever notifs change (item 24).
patch(
    """  const nb = document.getElementById('ticketNotifBadge');
  if (nb) {
    const u = unreadNotifCount();
    nb.style.display = u ? '' : 'none';
    nb.textContent = faNum(u);
  }
}""",
    """  const nb = document.getElementById('ticketNotifBadge');
  if (nb) {
    const u = unreadNotifCount();
    nb.style.display = u ? '' : 'none';
    nb.textContent = faNum(u);
  }
  updateHeadBadges(); /*v2.7-HEAD-ICONS: keep the header bell/urgent badges in sync (item 24) */
}""",
    'v2.7-HEAD-BADGES-HOOK',
    'js-notif-badges-hook (item 24)')

# J5 — remove the quick-create wiring (item 29); bind the header panels.
patch(
    """document.getElementById('headCreateBtn').onclick = ev => {
  ev.stopPropagation();
  const m = document.getElementById('headCreateMenu');
  m.hidden = !m.hidden;
};
document.addEventListener('click', ev => {
  const m = document.getElementById('headCreateMenu');
  if (m && !m.hidden && !ev.target.closest('.head-create')) m.hidden = true;
});
document.querySelectorAll('#headCreateMenu [data-hc]').forEach(b => b.onclick = () => {
  document.getElementById('headCreateMenu').hidden = true;
  const k = b.dataset.hc;
  if (k === 'delivery') document.getElementById('delivAddBtn').click();
  if (k === 'user') document.getElementById('userAddBtn').click();
  if (k === 'faq') document.getElementById('addBtn').click();
  if (k === 'lesson') document.getElementById('addLesBtn').click();
});""",
    """/* v2.7: headCreateBtn removed (item 29) — each view has its own add button now (delivAddBtn / userAddBtn / ticketAddBtn / addBtn / addLesBtn). */
bindHeadPanels(); /*v2.7-HEAD-ICONS: bell + urgent panels (item 24) */""",
    'v2.7-HEAD-CREATE-JS',
    'js-head-create-removed (item 29)')

# J6 — collectUserAccesses must keep the request + confirmation fields
# (item 7): the old version dropped them on every user edit, so a
# confirmed second tick vanished the next time the user was saved.
patch(
    """      ablaghDate: (curByKey[row.dataset.key] || {}).ablaghDate || '',
      ablaghRef: (curByKey[row.dataset.key] || {}).ablaghRef || ''""",
    """      ablaghDate: (curByKey[row.dataset.key] || {}).ablaghDate || '',
      ablaghRef: (curByKey[row.dataset.key] || {}).ablaghRef || '',
      reqAction: (curByKey[row.dataset.key] || {}).reqAction || '', /*v2.7: keep the supervisor request + expert confirmation (item 7 — second tick) */
      reqRef: (curByKey[row.dataset.key] || {}).reqRef || '',
      reqDate: (curByKey[row.dataset.key] || {}).reqDate || '',
      reqTicketId: (curByKey[row.dataset.key] || {}).reqTicketId || '',
      confirmed: !!(curByKey[row.dataset.key] || {}).confirmed,
      confirmedBy: (curByKey[row.dataset.key] || {}).confirmedBy || '',
      confirmedAt: (curByKey[row.dataset.key] || {}).confirmedAt || ''""",
    'v2.7-TICK2-KEEP',
    'js-collect-accesses-keep-tick2 (item 7)')

# J7 — second-tick indicator in the user access rows (item 7): the stamp
# gains the confirmation state (or the pending request).
patch(
    """      <span class="meta ablagh-stamp">${(a.ablaghDate || a.ablaghRef) ? ('ابلاغ: ' + esc(a.ablaghDate || 'نامشخص') + (a.ablaghRef ? ' (' + esc(a.ablaghRef) + ')' : '')) : 'ابلاغ: نامشخص'}</span>""",
    """      <span class="meta ablagh-stamp">${(a.ablaghDate || a.ablaghRef) ? ('ابلاغ: ' + esc(a.ablaghDate || 'نامشخص') + (a.ablaghRef ? ' (' + esc(a.ablaghRef) + ')' : '')) : 'ابلاغ: نامشخص'}${a.confirmed ? ' • ✓ تأیید کارشناس' + (a.confirmedBy ? ' (' + esc(a.confirmedBy) + ')' : '') : (a.reqAction ? ' • در انتظار تأیید: ' + (a.reqAction === 'add' ? 'اضافه شود' : a.reqAction === 'remove' ? 'کم شود' : 'مسدود شود') : '')}</span><!--v2.7-TICK2-->""",
    'v2.7-TICK2',
    'js-user-rows-second-tick (item 7)')

# J8 — suggestion diff in the ablagh form (item 7): highlight the rows
# that differ from the person's current accesses.
patch(
    """function ablaghApplyPostAccesses(keys) {
  document.querySelectorAll('#ablaghAccesses .arow').forEach(row => { row.querySelector('.acheck').checked = keys.indexOf(row.dataset.key) >= 0; });
}""",
    """function ablaghApplyPostAccesses(keys) {
  document.querySelectorAll('#ablaghAccesses .arow').forEach(row => { row.querySelector('.acheck').checked = keys.indexOf(row.dataset.key) >= 0; });
  /* v2.7: highlight the rows that differ from the person's current accesses (item 7 — suggested changes), so the supervisor sees what will change before submitting. */
  document.querySelectorAll('#ablaghAccesses .arow').forEach(row => {
    const cb = row.querySelector('.acheck'); if (!cb) return;
    const cur = (ablaghCurrentAccesses || {})[cb.dataset.key];
    const diff = cur !== undefined && !!cur !== cb.checked;
    row.classList.toggle('sugg-diff', diff);
    let badge = row.querySelector('.sugg-badge');
    if (diff && !badge) { badge = document.createElement('span'); badge.className = 'sugg-badge'; badge.textContent = 'تغییر می‌کند'; row.appendChild(badge); }
    if (!diff && badge) badge.remove();
  });
}""",
    'v2.7-SUGG-DIFF',
    'js-ablagh-suggestion-diff (item 7)')

# J9 — track the person's current accesses for the diff (item 7).
patch(
    """function ablaghLookupPerson() {""",
    """let ablaghCurrentAccesses = {}; /*v2.7-ABL-CUR-VAR: current accesses of the person in the ablagh form (key -> checked) — used for the suggestion diff (item 7) */
function ablaghLookupPerson() {""",
    'v2.7-ABL-CUR-VAR',
    'js-ablagh-current-accesses-var (item 7)')
patch(
    """    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml(u.accesses || []);
  } else {
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }""",
    """    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml(u.accesses || []);
    ablaghCurrentAccesses = {}; (u.accesses || []).forEach(a => { if (a && a.key) ablaghCurrentAccesses[a.key] = !!a.checked; });
  } else {
    ablaghCurrentAccesses = {};
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }""",
    'v2.7-SUGG-DIFF-LOOKUP',
    'js-ablagh-lookup-current (item 7)')
patch(
    """function resetAblaghForm() {
  ablaghCurrentPersonId = '';""",
    """function resetAblaghForm() {
  ablaghCurrentPersonId = '';
  ablaghCurrentAccesses = {}; /*v2.7*/""",
    'v2.7-SUGG-DIFF-RESET',
    'js-ablagh-reset-current (item 7)')

# J10 — timeline items collapse; first line = ticket start/subject (item 14).
patch(
    """  document.getElementById('personTimelineBody').innerHTML = evs.length
    ? evs.map(e => '<div class="msg"><div class="m-head">' + esc(fmtJalaliDT(e.ts)) + (e.reg ? ' • ' + esc(e.reg) : '') + (e.actor ? ' • ' + esc(e.actor) : '') + '</div><div><b>' + esc(e.title) + '</b>' + (e.detail ? '<br>' + esc(e.detail) : '') + '</div></div>').join('')
    : '<p class="meta">رویدادی نیست.</p>';""",
    """  document.getElementById('personTimelineBody').innerHTML = evs.length
    ? evs.map(e => '<div class="msg tl-item"><div class="m-head">' + esc(fmtJalaliDT(e.ts)) + (e.reg ? ' • ' + esc(e.reg) : '') + (e.actor ? ' • ' + esc(e.actor) : '') + '</div><div><div class="tl-first"><b>' + esc(e.title) + '</b><span class="tl-toggle">▸</span></div><div class="tl-detail" style="display:none">' + (e.detail ? esc(e.detail) : '') + '</div></div></div>').join('')
    : '<p class="meta">رویدادی نیست.</p>';
  /* v2.7: timeline items are collapsed (item 14) — first line = ticket start/subject; click expands the full ticket details. */
  document.querySelectorAll('#personTimelineBody .tl-first').forEach(h => h.onclick = () => { const d = h.parentElement.querySelector('.tl-detail'); const t = h.querySelector('.tl-toggle'); const open = d.style.display === 'none'; d.style.display = open ? '' : 'none'; if (t) t.textContent = open ? '▾' : '▸'; });""",
    'v2.7-TL-EXPAND',
    'js-timeline-expand (item 14)')

# J11 — richer ticket attributes in the timeline event (item 14) + refer
# entries from ticket history (item 16).
patch(
    """    evs.push({ ts: t.createdAt, kind: 'ticket', reg: t.code || '', title: 'تیکت: ' + t.title, detail: (t.desc || '') + ' • وضعیت: ' + (TICKET_STATUS_FA[t.status] || t.status) + ' • مسئول: ' + ticketAssigneeName(t) + (t.solution ? ' • راه‌حل: ' + t.solution : ''), actor: '' });
    (t.messages || []).forEach(m => evs.push({ ts: m.ts, kind: 'message', reg: t.code || '', title: 'پیام در تیکت ' + (t.code || ''), detail: m.text || '', actor: m.author || '' }));""",
    """    evs.push({ ts: t.createdAt, kind: 'ticket', reg: t.code || '', title: 'تیکت: ' + t.title, detail: (t.desc || '') + ' • وضعیت: ' + (TICKET_STATUS_FA[t.status] || t.status) + ' • اولویت: ' + (TICKET_PRIO_FA[t.priority] || t.priority || '—') + ' • دسته: ' + ((ticketCatById(t.categoryId) || {}).name || '—') + ' • ثبت: ' + fmtJalaliDT(t.createdAt) + (t.dueAt ? ' • مهلت حل: ' + fmtJalaliDT(t.dueAt) : '') + ' • مسئول: ' + ticketAssigneeName(t) + (t.solution ? ' • راه‌حل: ' + t.solution : ''), actor: '' });
    (t.messages || []).forEach(m => evs.push({ ts: m.ts, kind: 'message', reg: t.code || '', title: 'پیام در تیکت ' + (t.code || ''), detail: m.text || '', actor: m.author || '' }));
    (t.history || []).forEach(h => { if (h && typeof h.text === 'string' && h.text.indexOf('ارجاع شد:') === 0) evs.push({ ts: h.ts, kind: 'refer', reg: t.code || '', title: 'ارجاع تیکت ' + (t.code || ''), detail: h.text, actor: h.actor || '' }); }); /*v2.7-REFER: referral entries (item 16) show in the person's timeline */""",
    'v2.7-TL-REFER',
    'js-timeline-refer-events (items 14+16)')
patch(
    """  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین روی سیستم', part: 'تعویض قطعه', alert: 'هشدار انتقال' };""",
    """  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین روی سیستم', part: 'تعویض قطعه', alert: 'هشدار انتقال', refer: 'ارجاع' }; /*v2.7-REFER*/""",
    'v2.7-TL-KIND-REFER',
    'js-timeline-kind-refer (item 16)')
patch(
    """  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین', part: 'تعویض قطعه', alert: 'هشدار' };""",
    """  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین', part: 'تعویض قطعه', alert: 'هشدار', refer: 'ارجاع' }; /*v2.7-REFER*/""",
    'v2.7-TL-CSV-REFER',
    'js-timeline-csv-kind-refer (item 16)')

# J12 — ticket referral UI (item 16): box in the ticket detail + binding.
patch(
    """    + ablaghTicketBoxHtml(t); /*v2.7: تأیید / قطع دسترسی برای تیکت ابلاغ */""",
    """    + ablaghTicketBoxHtml(t) + referTicketBoxHtml(t); /*v2.7: تأیید / قطع دسترسی برای تیکت ابلاغ + ارجاع (item 16) */""",
    'v2.7-REFER-BOX',
    'js-ticket-detail-refer-box (item 16)')
patch(
    """  bindAblaghTicketBox(t); /*v2.7*/""",
    """  bindAblaghTicketBox(t); /*v2.7*/
  bindReferTicketBox(t); /*v2.7-REFER: ارجاع تیکت (item 16) */""",
    'v2.7-REFER-BIND',
    'js-ticket-detail-refer-bind (item 16)')
patch(
    """function renderTicketDetail() {""",
    """const MSG_ROLE_FA = { 'role-op': 'راهبر', 'role-net': 'کارشناس شبکه و سخت‌افزار', 'role-sw': 'کارشناس نرم‌افزار', 'role-sup': 'سرپرست', 'role-admin': 'مدیر' }; /*v2.7-REFER: display names for the referral destination list (item 16) */
function canReferTicket(t) {
  /* v2.7: only operators/experts (and sup/admin) may refer (item 16) — FA: ارجاع فقط برای راهبر و کارشناس؛ مسئول تیکت یا سرپرست؛ EN: the assignee or a supervisor may refer a ticket (same gate as refer.go on the server). */
  if (!t) return false;
  if (admin.levelRank(admin.level) >= 2) return true;
  const lv = admin.level || '';
  if (['op', 'net', 'sw'].indexOf(lv) < 0) return false;
  return t.assigneeId === (admin.accountId || '') || !t.assigneeId;
}
function referTicketBoxHtml(t) {
  /* v2.7: ارجاع تیکت بین راهبرها و کارشناس‌ها (item 16) — FA: جعبه ارجاع در جزئیات تیکت؛ EN: referral box (destination operator/expert + optional note); the referral is audited server-side (refer.go) and lands in the person's timeline. */
  if (!t || !t.id) return '';
  if (t.status === 'resolved' || t.status === 'closed') return '';
  if (!canReferTicket(t)) return '';
  const roster = (admin.roster || []).filter(u => ['role-op', 'role-net', 'role-sw'].indexOf(u.roleId) >= 0 && u.id !== (t.assigneeId || ''));
  if (!roster.length) return '';
  return '<div class="box" style="margin-top:10px"><div class="box-header"><h3 class="box-title">ارجاع تیکت</h3></div><div class="box-body"><div class="row"><select id="referToSel">' + roster.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name || u.id) + ' — ' + esc(MSG_ROLE_FA[u.roleId] || u.roleId) + '</option>').join('') + '</select><input id="referNoteInp" placeholder="توضیح ارجاع (اختیاری)"></div><div class="row" style="margin-top:8px"><button class="btn accent" id="referTicketBtn" type="button">ارجاع</button></div></div></div>';
}
function bindReferTicketBox(t) {
  const b = document.getElementById('referTicketBtn');
  if (!b) return;
  b.onclick = async () => {
    const toId = (document.getElementById('referToSel') || {}).value || '';
    const note = (document.getElementById('referNoteInp') || {}).value || '';
    if (!toId) { toast('مقصد ارجاع را انتخاب کن.'); return; }
    const r = await aiFetchJSON('/api/tickets/' + encodeURIComponent(t.id) + '/refer', { method: 'POST', body: JSON.stringify({ token: admin.token, toId: toId, note: note }) }, 8000);
    if (!r.ok) { toast('خطا: ' + aiErrText(r)); return; }
    toast('تیکت ارجاع داده شد.');
    await aiPullNow();
    renderTicketDetail();
    renderTicketList();
  };
}
function renderTicketDetail() {""",
    'v2.7-REFER-FNS',
    'js-refer-functions (item 16)')

# J13 — single active filter for live server monitoring (item 23).
patch(
    """  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const p = el.dataset.kpi.split(':'); if (p[0] === 'kind') { serverKindFilter = (serverKindFilter === p[1]) ? 'all' : p[1]; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; } else { serverStatusFilter = (serverStatusFilter === p[1]) ? '' : p[1]; const s = document.getElementById('serverStatusSel'); if (s) s.value = serverStatusFilter; } renderServerList(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */""",
    """  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const p = el.dataset.kpi.split(':'); serverApplyKpiFilter(p[0], p[1]); }); /*v2.7: single filter across all server cards (item 23) — see serverApplyKpiFilter */""",
    'v2.7-KPI-SINGLE-1',
    'js-server-kpi-single (item 23)')
patch(
    """    kc.querySelectorAll('[data-skind]').forEach(el => el.onclick = () => { const v = el.dataset.skind || 'all'; serverKindFilter = (serverKindFilter === v) ? 'all' : v; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; renderServerList(); });""",
    """    kc.querySelectorAll('[data-skind]').forEach(el => el.onclick = () => { serverApplyKpiFilter('kind', el.dataset.skind || 'all'); }); /*v2.7: kind cards join the single-filter rule (item 23) */""",
    'v2.7-KPI-SINGLE-2',
    'js-server-kind-cards-single (item 23)')
patch(
    """  document.getElementById('serverKindSel').addEventListener('change', ev => { serverKindFilter = ev.target.value; renderServerList(); });""",
    """  document.getElementById('serverKindSel').addEventListener('change', ev => { serverApplyKpiFilter('kind', ev.target.value || 'all'); }); /*v2.7: selects obey the single-filter rule (item 23) */""",
    'v2.7-KPI-SINGLE-3',
    'js-server-kind-sel-single (item 23)')
patch(
    """  document.getElementById('serverStatusSel').addEventListener('change', ev => { serverStatusFilter = ev.target.value; renderServerList(); });""",
    """  document.getElementById('serverStatusSel').addEventListener('change', ev => { serverApplyKpiFilter('status', ev.target.value); }); /*v2.7: selects obey the single-filter rule (item 23) */""",
    'v2.7-KPI-SINGLE-4',
    'js-server-status-sel-single (item 23)')
patch(
    """} else if (k === 'servers-down') { serverStatusFilter = 'down'; const s = document.getElementById('serverStatusSel'); if (s) s.value = 'down'; showView('servers'); } else if (k === 'systems-problem') { serverKindFilter = 'system'; const s = document.getElementById('serverKindSel'); if (s) s.value = 'system'; showView('servers'); }""",
    """} else if (k === 'servers-down') { serverStatusFilter = 'down'; serverKindFilter = 'all'; const s = document.getElementById('serverStatusSel'); if (s) s.value = 'down'; const ks = document.getElementById('serverKindSel'); if (ks) ks.value = ''; showView('servers'); } else if (k === 'systems-problem') { serverKindFilter = 'system'; serverStatusFilter = ''; const s = document.getElementById('serverKindSel'); if (s) s.value = 'system'; const ss = document.getElementById('serverStatusSel'); if (ss) ss.value = ''; showView('servers'); } /*v2.7: dashboard cards obey the single-filter rule (item 23) */""",
    'v2.7-KPI-SINGLE-5',
    'js-dashboard-cards-single (item 23)')
patch(
    """function renderServerList() {""",
    """function serverApplyKpiFilter(dim, val) {
  /* v2.7-KPI-FILTER-FN: single active filter for live server monitoring (item 23) — FA: فقط یک فیلتر در آنِ واحد فعال است؛ کلیک دوباره روی کارت فعال فیلتر را پاک می‌کند؛ کارت «همه» همه را پاک می‌کند؛ EN: at most one filter (kind OR status) is active; re-clicking the active card clears it. */
  if (dim === 'kind') {
    if (val === 'all' || serverKindFilter === val) { serverKindFilter = 'all'; serverStatusFilter = ''; }
    else { serverKindFilter = val; serverStatusFilter = ''; }
  } else {
    if (!val || serverStatusFilter === val) { serverStatusFilter = ''; serverKindFilter = 'all'; }
    else { serverStatusFilter = val; serverKindFilter = 'all'; }
  }
  const ks = document.getElementById('serverKindSel'); if (ks) ks.value = serverKindFilter === 'all' ? '' : serverKindFilter;
  const ss = document.getElementById('serverStatusSel'); if (ss) ss.value = serverStatusFilter;
  renderServerList();
}
function renderServerList() {""",
    'v2.7-KPI-FILTER-FN',
    'js-server-apply-kpi-filter (item 23)')

# J14 — «در حال توسعه» labels: visibility + supervisor switch (item 30).
patch(
    """function showSettingsSection(key) {""",
    """function devTagsVisible() {
  /* v2.7: «در حال توسعه» labels (item 30) — FA: پیش‌فرض نمایش؛ سرپرست از تنظیمات خاموش می‌کند؛ EN: shown by default; the supervisor toggles them in Settings; persisted in stats.showDevTags. */
  return !(stats && stats.showDevTags === false);
}
function applyDevTags() {
  const show = devTagsVisible();
  ['mizitoDevTag', 'mizitoDevTagH', 'kbDevTag'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = show ? '' : 'none'; });
}
function refreshDevTagSwitch() {
  /* v2.7: the switch lives in the config settings card and is supervisor-only (item 30). */
  const row = document.getElementById('devTagRow');
  if (row) row.style.display = isSupervisor() ? '' : 'none';
  const sw = document.getElementById('devTagSwitch');
  if (sw) sw.checked = devTagsVisible();
}
function showSettingsSection(key) {""",
    'v2.7-DEV-TAGS-FNS',
    'js-dev-tag-functions (item 30)')
patch(
    """window.refreshAdminSettings = function () {
  refreshAdminSettingsV1();
  v2RenderAdminPanels();
};""",
    """window.refreshAdminSettings = function () {
  refreshAdminSettingsV1();
  v2RenderAdminPanels();
  refreshDevTagSwitch(); /*v2.7-DEV-TAGS: sync the supervisor-only switch (item 30) */
};""",
    'v2.7-DEV-TAGS-HOOK',
    'js-dev-tag-refresh-hook (item 30)')
patch(
    """  add('configSaveBtn', () => requireAdmin('تغییر پیکربندی یکپارچه', () => {
    const ac = Math.max(1, parseInt(document.getElementById('cfgAutoClose').value, 10) || 4);
    const mo = Math.max(0, parseInt(document.getElementById('cfgMonitor').value, 10) || 0);
    setUnifiedConfig({ autoCloseDays: ac, monitorIntervalMin: mo });
    startMonitor();
    toast('پیکربندی یکپارچه ذخیره شد.');
  }, 'sup'));""",
    """  add('configSaveBtn', () => requireAdmin('تغییر پیکربندی یکپارچه', () => {
    const ac = Math.max(1, parseInt(document.getElementById('cfgAutoClose').value, 10) || 4);
    const mo = Math.max(0, parseInt(document.getElementById('cfgMonitor').value, 10) || 0);
    setUnifiedConfig({ autoCloseDays: ac, monitorIntervalMin: mo });
    startMonitor();
    toast('پیکربندی یکپارچه ذخیره شد.');
  }, 'sup'));
  /* v2.7: «در حال توسعه» switch (item 30) — supervisor-only; persisted in stats.showDevTags (synced by store.save) and applied by applyDevTags(). */
  const dts = document.getElementById('devTagSwitch');
  if (dts) dts.addEventListener('change', () => {
    if (!isSupervisor()) { dts.checked = devTagsVisible(); toast('فقط سرپرست می‌تواند این تنظیم را عوض کند.'); return; }
    if (!stats) stats = {};
    stats.showDevTags = dts.checked;
    store.save();
    applyDevTags();
  });""",
    'v2.7-DEV-TAGS-WIRE',
    'js-dev-tag-switch-wire (item 30)')

# J15 — accesses collapse reset + toggle wiring in resetUserForm (item 20).
patch(
    """  toggleUserReturnWrap();
  updateUserAccessCount();
}
function collectUserAccesses() {""",
    """  toggleUserReturnWrap();
  /* v2.7: accesses start collapsed (item 20) — the toggle below shows them on demand. */
  const _uaw = document.getElementById('userAccessesWrap'); if (_uaw) _uaw.style.display = 'none';
  const _uat = document.getElementById('uAccessToggle');
  if (_uat) {
    _uat.textContent = '▸ نمایش دسترسی‌ها';
    _uat.onclick = () => { const w = document.getElementById('userAccessesWrap'); if (!w) return; const open = w.style.display === 'none'; w.style.display = open ? '' : 'none'; _uat.textContent = open ? '▾ پنهان‌کردن دسترسی‌ها' : '▸ نمایش دسترسی‌ها'; };
  }
  updateUserAccessCount();
}
function collectUserAccesses() {""",
    'v2.7-COLLAPSE-JS',
    'js-user-accesses-collapse (item 20)')

# J16 — header bell + urgent panels (item 24).
patch(
    """function renderTicketNotifs() {""",
    """/* ---- v2.7: header bell + urgent panels (item 24) ---- */
let urgentAIList = [], urgentAILastFetch = 0;
function urgentItems() {
  /* v2.7: urgent items for the header warning icon (item 24) — FA: سرور/سامانه قطع + تیکت حادثه اولویت‌بالای باز + هشدارهای AI ردنشده؛ EN: down servers/systems, open high-priority incident tickets, undismissed AI alerts. */
  const out = [];
  (scopedServers() || []).forEach(s => { if (serverEffStatus(s) === 'down') out.push({ kind: 'server', id: s.id, title: 'قطع: ' + (s.name || s.id), ts: s.lastCheckAt || s.lastCheck || '' }); });
  (tickets || []).filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0 && t.type === 'incident' && ['high', 'urgent'].indexOf(t.priority) >= 0 && inScopeTicket(t)).forEach(t => out.push({ kind: 'ticket', id: t.id, title: 'تیکت فوری: ' + (t.title || t.code || ''), ts: t.createdAt || '' }));
  (urgentAIList || []).forEach(a => out.push({ kind: 'ai', id: a.id || '', title: 'هشدار AI: ' + (a.title || ''), ts: '' }));
  return out;
}
async function refreshUrgentAI() {
  /* v2.7: undismissed AI alerts feed the urgent badge (item 24) — throttled to one fetch per minute; only when AI is on. */
  const now = Date.now();
  if (now - urgentAILastFetch < 60000) return;
  urgentAILastFetch = now;
  if (!aiAvailable()) { if (urgentAIList.length) { urgentAIList = []; updateHeadBadges(); } return; }
  const r = await aiFetchJSON('/api/ai/alerts?token=' + encodeURIComponent(admin.token || ''), {}, 8000);
  if (!r.ok) return;
  urgentAIList = (r.data.alerts || []).map(a => ({ id: a.id || '', title: a.title || '' }));
  updateHeadBadges();
}
function updateHeadBadges() {
  /* v2.7: header badges (item 24) — bell = unread notifs (same source as the dashboard), triangle = urgent items; badges hide at zero. */
  const nb = document.getElementById('headNotifBadge');
  if (nb) { const n = unreadNotifCount(); nb.style.display = n ? '' : 'none'; nb.textContent = faNum(n); }
  const ub = document.getElementById('headUrgentBadge');
  if (ub) { const u = urgentItems().length; ub.style.display = u ? '' : 'none'; ub.textContent = faNum(u); }
  refreshUrgentAI(); /* throttled — refreshes the urgent badge when AI alerts change */
  refreshMsgBadge(); /* throttled — refreshes the messenger badge */
}
function renderHeadNotifPanel() {
  const list = document.getElementById('headNotifList'); if (!list) return;
  const vis = notifs.filter(notifVisible);
  list.innerHTML = vis.length ? vis.slice(0, 20).map(n => '<div class="hp-row" style="cursor:default">' + esc(n.text) + '<span class="hp-t">' + esc(fmtJalaliDT(n.ts)) + '</span></div>').join('') : '<p class="meta">اعلانی نیست.</p>';
}
function renderHeadUrgentPanel() {
  const list = document.getElementById('headUrgentList'); if (!list) return;
  const items = urgentItems();
  list.innerHTML = items.length ? items.map(it => '<button class="hp-row" data-uk="' + it.kind + '" data-uid="' + esc(it.id || '') + '">' + esc(it.title) + (it.ts ? '<span class="hp-t">' + esc(fmtJalaliDT(it.ts)) + '</span>' : '') + '</button>').join('') : '<p class="meta">هشدار فوری‌ای نیست.</p>';
  list.querySelectorAll('[data-uk]').forEach(b => b.onclick = () => {
    closeHeadPanels();
    if (b.dataset.uk === 'server') openServerDetail(b.dataset.uid);
    else if (b.dataset.uk === 'ticket') { const t = (tickets || []).find(x => x.id === b.dataset.uid); if (t) { showView('tickets'); openTicketDetail(t.id); } }
    else showView('home');
  });
}
function closeHeadPanels() { const p1 = document.getElementById('headNotifPanel'), p2 = document.getElementById('headUrgentPanel'); if (p1) p1.hidden = true; if (p2) p2.hidden = true; }
function bindHeadPanels() {
  /* v2.7: header bell + urgent panels (item 24) — click toggles its own panel and closes the other; click outside or Esc closes. */
  const nb = document.getElementById('headNotifBtn'), ub = document.getElementById('headUrgentBtn');
  if (nb) nb.onclick = ev => { ev.stopPropagation(); const p = document.getElementById('headNotifPanel'); const other = document.getElementById('headUrgentPanel'); if (other) other.hidden = true; if (!p) return; p.hidden = !p.hidden; if (!p.hidden) renderHeadNotifPanel(); };
  if (ub) ub.onclick = ev => { ev.stopPropagation(); const p = document.getElementById('headUrgentPanel'); const other = document.getElementById('headNotifPanel'); if (other) other.hidden = true; if (!p) return; p.hidden = !p.hidden; if (!p.hidden) renderHeadUrgentPanel(); };
  const ra = document.getElementById('headNotifReadAll');
  if (ra) ra.onclick = () => { markNotifsRead(); renderHeadNotifPanel(); };
  document.addEventListener('click', ev => {
    const p1 = document.getElementById('headNotifPanel'), p2 = document.getElementById('headUrgentPanel');
    if (p1 && !p1.hidden && !p1.contains(ev.target) && !(nb && nb.contains(ev.target))) p1.hidden = true;
    if (p2 && !p2.hidden && !p2.contains(ev.target) && !(ub && ub.contains(ev.target))) p2.hidden = true;
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeHeadPanels(); });
}
function renderTicketNotifs() {""",
    'v2.7-HEAD-ICONS-FNS',
    'js-header-icons-functions (item 24)')

# J17 — messenger client (item 25). Server contract (work/messenger.go):
# list -> {ok, spaces: [msgSpacePublic]}; detail -> {ok, space};
# messages -> {ok, spaceId, messages: [{id, authorId, authorName, text, ts}]};
# post -> {ok, message}; read -> {ok}; manage/create -> {ok, space}.
# msgSpacePublic: id, name, kind, adminId, adminName, memberIds[],
# members[{id,name}], writerIds[], canWrite, canManage, unread,
# lastMessage{text,ts,authorName}|null, createdAt.
patch(
    """function renderTicketDetail() {""",
    """/* ---- v2.7: group + channel messenger (item 25) ---- */
let msgSpaces = [], msgCurrentSpaceId = '', msgCurrentSpace = null, msgChatMessages = [], msgLastTs = '', msgPollTimer = null, msgBadgeLast = 0, msgEditingSpaceId = '';
async function msgApi(path, method, body) {
  /* v2.7-MSG: thin wrapper over aiFetchJSON for the messenger endpoints (item 25) — GETs carry the token in the query string, POSTs in the JSON body; the server checks membership on every call. */
  const opts = { method: method || 'GET' };
  if (body) opts.body = JSON.stringify(Object.assign({ token: admin.token }, body));
  const url = (method && method !== 'GET') ? path : path + (path.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(admin.token || '');
  return aiFetchJSON(url, opts, 8000);
}
async function msgLoadSpaces() {
  const list = document.getElementById('msgSpaceList');
  if (store.mode !== 'network' || !store.online) { if (list) list.innerHTML = '<p class="meta">پیام‌رسان به اتصال به سرور نیاز دارد.</p>'; return; }
  const r = await msgApi('/api/messenger/spaces', 'GET');
  if (!r.ok) { if (list) list.innerHTML = '<p class="meta">خطا در بارگذاری فضاها: ' + esc(aiErrText(r)) + '</p>'; return; }
  msgSpaces = r.data.spaces || [];
  renderMsgSpaceList();
  updateMsgBadgeFromList();
}
function renderMsgSpaceList() {
  const el = document.getElementById('msgSpaceList'); if (!el) return;
  el.innerHTML = msgSpaces.length ? msgSpaces.map(s => '<div class="msg-space-item' + (s.id === msgCurrentSpaceId ? ' on' : '') + '" data-msid="' + esc(s.id) + '"><div><div class="ms-name">' + esc(s.name) + '</div><div class="ms-meta">' + (s.kind === 'channel' ? 'کانال' : 'گروه') + ' • ' + faNum((s.memberIds || []).length) + ' عضو' + (s.lastMessage && s.lastMessage.ts ? ' • ' + esc(fmtJalaliDT(s.lastMessage.ts)) : '') + '</div></div>' + (s.unread ? '<span class="notif-badge">' + faNum(s.unread) + '</span>' : '') + '</div>').join('') : '<p class="meta">هنوز فضایی ساخته نشده است — سرپرست از دکمه «فضای تازه» می‌سازد.</p>';
  el.querySelectorAll('[data-msid]').forEach(row => row.onclick = () => msgOpenSpace(row.dataset.msid));
}
function updateMsgBadgeFromList() {
  const mb = document.getElementById('msgBadge'); if (!mb) return;
  const n = (msgSpaces || []).reduce((a, s) => a + (s.unread || 0), 0);
  mb.style.display = n ? '' : 'none'; mb.textContent = faNum(n);
}
async function refreshMsgBadge() {
  /* v2.7-MSG: sidebar badge (item 25) — throttled to one fetch per minute; skipped when logged out or offline. */
  const now = Date.now();
  if (now - msgBadgeLast < 60000) return;
  msgBadgeLast = now;
  if (admin.level === 'none' || store.mode !== 'network' || !store.online) return;
  const r = await msgApi('/api/messenger/spaces', 'GET');
  if (!r.ok) return;
  msgSpaces = r.data.spaces || [];
  updateMsgBadgeFromList();
  if (view === 'messenger') renderMsgSpaceList();
}
function renderMessenger() {
  /* v2.7-MSG: render the messenger view (item 25) — FA: فهرست فضاها + گفت‌وگو + پولینگ ۱۵ ثانیه‌ای؛ EN: spaces list + chat + 15s polling; the server gates everything by membership. */
  const addBtn = document.getElementById('msgSpaceAddBtn');
  if (addBtn) { addBtn.style.display = isSupervisor() ? '' : 'none'; addBtn.onclick = () => msgShowSpaceForm(null); }
  const sb = document.getElementById('msgSendBtn');
  if (sb) sb.onclick = () => msgSend();
  const inp = document.getElementById('msgInput');
  if (inp) inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); msgSend(); } };
  const cb = document.getElementById('msgFormCancel');
  if (cb) cb.onclick = () => { document.getElementById('msgSpaceForm').style.display = 'none'; };
  const sv = document.getElementById('msgFormSave');
  if (sv) sv.onclick = () => msgSaveSpace();
  msgLoadSpaces();
  msgStartPoll();
}
function msgStartPoll() {
  msgStopPoll();
  msgPollTimer = setInterval(() => { if (view !== 'messenger') { msgStopPoll(); return; } msgPoll(); }, 15000);
}
function msgStopPoll() { if (msgPollTimer) { clearInterval(msgPollTimer); msgPollTimer = null; } }
async function msgOpenSpace(id) {
  msgCurrentSpaceId = id;
  renderMsgSpaceList();
  const body = document.getElementById('msgChatBody');
  const r = await msgApi('/api/messenger/spaces/' + encodeURIComponent(id), 'GET');
  if (!r.ok) { if (body) body.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(r)) + '</p>'; return; }
  msgCurrentSpace = r.data.space || {};
  document.getElementById('msgChatTitle').textContent = msgCurrentSpace.name || 'گفت‌وگو';
  document.getElementById('msgChatMeta').textContent = (msgCurrentSpace.kind === 'channel' ? 'کانال' : 'گروه') + ' • ' + faNum((msgCurrentSpace.memberIds || []).length) + ' عضو';
  const sr = document.getElementById('msgSendRow'); if (sr) sr.style.display = msgCurrentSpace.canWrite ? '' : 'none';
  const mr = document.getElementById('msgManageRow'); if (mr) mr.style.display = msgCurrentSpace.canManage ? '' : 'none';
  const mb = document.getElementById('msgManageBtn'); if (mb) mb.onclick = () => msgShowSpaceForm(msgCurrentSpace);
  const mr2 = await msgApi('/api/messenger/spaces/' + encodeURIComponent(id) + '/messages', 'GET');
  if (!mr2.ok) { if (body) body.innerHTML = '<p class="meta">خطا: ' + esc(aiErrText(mr2)) + '</p>'; return; }
  msgChatMessages = mr2.data.messages || [];
  msgLastTs = '';
  renderMsgChat();
  msgApi('/api/messenger/spaces/' + encodeURIComponent(id) + '/read', 'POST', {}).then(() => { const sp = msgSpaces.find(s => s.id === id); if (sp) sp.unread = 0; updateMsgBadgeFromList(); });
}
function renderMsgChat() {
  const body = document.getElementById('msgChatBody'); if (!body) return;
  if (!msgChatMessages.length) { body.innerHTML = '<p class="meta">هنوز پیامی نیست.</p>'; return; }
  body.innerHTML = msgChatMessages.map(m => '<div class="msg-line"><span class="ms-sender">' + esc(m.authorName || m.authorId || '—') + '</span> <span class="ms-time">' + esc(fmtJalaliDT(m.ts)) + '</span><div>' + esc(m.text || '') + '</div></div>').join('');
  msgChatMessages.forEach(m => { if (!msgLastTs || m.ts > msgLastTs) msgLastTs = m.ts; });
  body.scrollTop = body.scrollHeight;
}
async function msgPoll() {
  if (!msgCurrentSpaceId || view !== 'messenger') return;
  const r = await msgApi('/api/messenger/spaces/' + encodeURIComponent(msgCurrentSpaceId) + '/messages?since=' + encodeURIComponent(msgLastTs || ''), 'GET');
  if (!r.ok) return;
  const fresh = r.data.messages || [];
  if (!fresh.length) return;
  msgChatMessages = msgChatMessages.concat(fresh);
  renderMsgChat();
}
async function msgSend() {
  const inp = document.getElementById('msgInput'); if (!inp) return;
  const text = inp.value.trim(); if (!text || !msgCurrentSpaceId) return;
  const r = await msgApi('/api/messenger/spaces/' + encodeURIComponent(msgCurrentSpaceId) + '/messages', 'POST', { text: text });
  if (!r.ok) { toast('خطا: ' + aiErrText(r)); return; }
  inp.value = '';
  if (r.data && r.data.message) { msgChatMessages.push(r.data.message); renderMsgChat(); }
}
function msgShowSpaceForm(space) {
  /* v2.7-MSG: create / manage form (item 25) — FA: ساخت و مدیریت فضا؛ اعضا از رستر (راهبر و کارشناس)؛ نویسنده‌های کانال فقط از بین اعضا؛ ادمین پیش‌فرض سرپرست؛ EN: members come from the roster; channel writers are a subset of members; default admin is the supervisor. */
  msgEditingSpaceId = space ? space.id : '';
  const form = document.getElementById('msgSpaceForm');
  document.getElementById('msgFormTitle').textContent = space ? 'ویرایش فضا' : 'فضای تازه';
  document.getElementById('msgFormName').value = space ? space.name : '';
  document.getElementById('msgFormKind').value = space ? space.kind : 'group';
  const members = (admin.roster || []).filter(u => ['role-op', 'role-net', 'role-sw'].indexOf(u.roleId) >= 0);
  const curMembers = space ? (space.memberIds || []) : [];
  const curWriters = space ? (space.writerIds || []) : [];
  document.getElementById('msgFormMembers').innerHTML = members.length ? members.map(u => '<label class="arow"><input type="checkbox" class="msg-member" value="' + esc(u.id) + '"' + (curMembers.indexOf(u.id) >= 0 ? ' checked' : '') + '> <span class="aname">' + esc(u.name || u.id) + ' — ' + esc(MSG_ROLE_FA[u.roleId] || u.roleId) + '</span></label>').join('') : '<p class="meta">راهبر یا کارشناسی در رستر نیست.</p>';
  document.getElementById('msgFormWriters').innerHTML = members.map(u => '<label class="arow"><input type="checkbox" class="msg-writer" value="' + esc(u.id) + '"' + (curWriters.indexOf(u.id) >= 0 ? ' checked' : '') + '> <span class="aname">' + esc(u.name || u.id) + '</span></label>').join('');
  document.getElementById('msgFormAdmin').innerHTML = '<option value="">سرپرست</option>' + members.map(u => '<option value="' + esc(u.id) + '"' + (space && space.adminId === u.id ? ' selected' : '') + '>' + esc(u.name || u.id) + '</option>').join('');
  const syncWriters = () => { document.getElementById('msgWritersWrap').style.display = document.getElementById('msgFormKind').value === 'channel' ? '' : 'none'; };
  document.getElementById('msgFormKind').onchange = syncWriters;
  syncWriters();
  form.style.display = '';
  form.scrollIntoView({ behavior: 'smooth' });
}
async function msgSaveSpace() {
  const name = document.getElementById('msgFormName').value.trim();
  if (!name) { toast('نام فضا را بنویس.'); return; }
  const kind = document.getElementById('msgFormKind').value;
  const memberIds = Array.from(document.querySelectorAll('.msg-member:checked')).map(c => c.value);
  const writerIds = kind === 'channel' ? Array.from(document.querySelectorAll('.msg-writer:checked')).map(c => c.value).filter(id => memberIds.indexOf(id) >= 0) : [];
  const adminId = document.getElementById('msgFormAdmin').value || '';
  if (!memberIds.length) { toast('دست‌کم یک عضو انتخاب کن.'); return; }
  let r;
  if (msgEditingSpaceId) r = await msgApi('/api/messenger/spaces/' + encodeURIComponent(msgEditingSpaceId) + '/manage', 'POST', { name: name, kind: kind, memberIds: memberIds, writerIds: writerIds, adminId: adminId });
  else r = await msgApi('/api/messenger/spaces', 'POST', { name: name, kind: kind, memberIds: memberIds, writerIds: writerIds, adminId: adminId });
  if (!r.ok) { toast('خطا: ' + aiErrText(r)); return; }
  document.getElementById('msgSpaceForm').style.display = 'none';
  toast(msgEditingSpaceId ? 'فضا به‌روز شد.' : 'فضا ساخته شد.');
  await msgLoadSpaces();
  if (r.data && r.data.space) msgOpenSpace(r.data.space.id);
}
function renderTicketDetail() {""",
    'v2.7-MSG-FNS',
    'js-messenger-functions (item 25)')

# ---------------------------------------------------------------- write ---

with open(TPL, 'w', encoding='utf-8') as f:
    f.write(src)

print('---')
print('applied %d patches (new this run)' % DONE[0])
for m in ['v2.7-HEAD-ICONS', 'v2.7-MSG', 'v2.7-TICKETS-ORDER', 'serverApplyKpiFilter',
          'applyDevTags', 'referTicketBoxHtml', 'msgLoadSpaces', 'updateHeadBadges',
          'v2.7-COLLAPSE', 'v2.7-SUGG-DIFF', 'v2.7-TL-EXPAND']:
    print('marker %-24s %d' % (m, src.count(m)))
if 'headCreateBtn' in src:
    print('WARNING: headCreateBtn still present')
print('done')
