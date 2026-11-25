#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix1.py — v2.38-DASHWIDGETS (product): dashboard widgets.
- کالکشن تازه dashPrefs (مدل topoPrefs): رکورد dashpref:<accountId> روی سرور،
  پیش‌فرض سرپرست dashpref:default، وگرنه ترتیب کاتالوگ.
- #view-home بازنویسی می‌شود: #homeWidgets با ۸ ویجت مستقیم (live, attention,
  ticketstats, assets, units, activity, mytickets, serverstatus)؛ بقیه بخش‌ها
  (دسته‌ها، جست‌وجو، تحویل‌های اخیر، عیب‌یاب) بیرون می‌مانند و همیشه دیده می‌شوند.
- renderLiveBox سه‌تکه می‌شود: سربرگ+reviews در #liveBox، بنر توجه در
  #attentionBox، ۴ کارت آمار در #ticketStatsBox (محتوا و هندلرها عین قبل).
- renderHome در انتها applyDashLayout را صدا می‌زند (ترتیب + پنهان + پیام
  داشبورد خالی + پنهان‌سازی role-sw که از بالای renderHome به آنجا می‌رود).
- دیالوگ ویرایش <dialog id="dashEditDlg"> + بلوک پیش‌فرض سرپرست در بخش ظاهر.
Idempotent: marker present -> SKIP. Fail-loud: any anchor missing/count != 1.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix1.py
"""
import sys
import pathlib

P = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
text = P.read_text(encoding='utf-8')
MARK = 'v2.38-DASHWIDGETS'
if MARK in text:
    print('SKIP: ' + MARK + ' already present')
    sys.exit(0)


def rep(old, new, label):
    global text
    assert text.count(old) == 1, 'anchor count=%d for %s: %r' % (text.count(old), label, old[:70])
    text = text.replace(old, new, 1)
    print('OK: ' + label)


# 1) کالکشن dashPrefs در V2_REC_COLLS (بعد از topoPrefs).
rep("'topoPrefs'];", "'topoPrefs','dashPrefs']; /*v2.38-DASHWIDGETS*/", 'V2_REC_COLLS += dashPrefs')

# 2) نگاشت state برای dashPrefs (بعد از topoPrefs).
rep("set: function (v) { topoPrefs = (v || []).map(normalizeTopoPref); } },",
    "set: function (v) { topoPrefs = (v || []).map(normalizeTopoPref); } },\n"
    "  dashPrefs:       { get: function () { return dashPrefs; },     set: function (v) { dashPrefs = (v || []).map(normalizeDashPref); } }, /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر*/",
    'state mapping dashPrefs')

# 3) _applyState: بلوک dashPrefs بعد از بلوک topoPrefs.
rep("""    if (Array.isArray(st.topoPrefs)) { /*v2.36-TOPOVIEW*/
      if (st.topoPrefs.length) topoPrefs = st.topoPrefs.map(normalizeTopoPref);
      else if (st.cleared && st.cleared.topoPrefs && (!_seenClr.topoPrefs || st.cleared.topoPrefs > _seenClr.topoPrefs)) topoPrefs = [];
    }""",
    """    if (Array.isArray(st.topoPrefs)) { /*v2.36-TOPOVIEW*/
      if (st.topoPrefs.length) topoPrefs = st.topoPrefs.map(normalizeTopoPref);
      else if (st.cleared && st.cleared.topoPrefs && (!_seenClr.topoPrefs || st.cleared.topoPrefs > _seenClr.topoPrefs)) topoPrefs = [];
    }
    if (Array.isArray(st.dashPrefs)) { /*v2.38-DASHWIDGETS*/
      if (st.dashPrefs.length) dashPrefs = st.dashPrefs.map(normalizeDashPref);
      else if (st.cleared && st.cleared.dashPrefs && (!_seenClr.dashPrefs || st.cleared.dashPrefs > _seenClr.dashPrefs)) dashPrefs = [];
    }""",
    '_applyState dashPrefs')

# 4) کاتالوگ ویجت‌ها + کلید ذخیره (بعد از KEY_TOPOPREF — پیش از loadColl).
rep("const KEY_TOPOPREF = 'kb-topo-prefs-v3'; /*v2.36-TOPOVIEW*/",
    "const KEY_TOPOPREF = 'kb-topo-prefs-v3'; /*v2.36-TOPOVIEW*/\n"
    "const KEY_DASHPREF = 'kb-dash-prefs-v1'; /*v2.38-DASHWIDGETS*/\n"
    "// کاتالوگ ویجت‌های داشبورد (ترتیب پیش‌فرض).\n"
    "// Dashboard widget catalog (default order).\n"
    "const DASH_WIDGETS = [\n"
    "  { id: 'live', title: 'نمای زنده یکپارچه' },\n"
    "  { id: 'attention', title: 'نیازمند توجه' },\n"
    "  { id: 'ticketstats', title: 'آمار تیکت‌ها' },\n"
    "  { id: 'assets', title: 'دارایی' },\n"
    "  { id: 'units', title: 'واحدها' },\n"
    "  { id: 'activity', title: 'آخرین فعالیت' },\n"
    "  { id: 'mytickets', title: 'تیکت‌های من' },\n"
    "  { id: 'serverstatus', title: 'وضعیت سرورها و سامانه‌ها' }\n"
    "]; /* v2.38-DASHWIDGETS */",
    'DASH_WIDGETS catalog + KEY_DASHPREF')

# 5) متغیر سراسری dashPrefs (بعد از topoPrefs).
rep("let topoPrefs = loadColl(KEY_TOPOPREF, []).map(normalizeTopoPref); /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر*/",
    "let topoPrefs = loadColl(KEY_TOPOPREF, []).map(normalizeTopoPref); /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر*/\n"
    "let dashPrefs = loadColl(KEY_DASHPREF, []).map(normalizeDashPref); /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر*/",
    'let dashPrefs')

# 6) تابع‌های ویجت (بعد از normalizeTopoPref).
rep("""function normalizeTopoPref(p) {
  p = p || {};
  return { id: String(p.id || '').trim(), view: (p.view === 'mind' ? 'mind' : p.view === 'org' ? 'org' : 'canvas') };
}""",
    """function normalizeTopoPref(p) {
  p = p || {};
  return { id: String(p.id || '').trim(), view: (p.view === 'mind' ? 'mind' : p.view === 'org' ? 'org' : 'canvas') };
}
// نرمال‌سازی رکورد چیدمان داشبورد (فقط شناسه‌های کاتالوگ، بدون تکرار).
// Normalizes a dashboard layout record (catalog ids only, deduped).
function normalizeDashPref(p) { /* v2.38-DASHWIDGETS */
  p = p || {};
  var ok = DASH_WIDGETS.map(function (d) { return d.id; });
  var w = Array.isArray(p.widgets) ? p.widgets.filter(function (x, i, a) { return ok.indexOf(x) >= 0 && a.indexOf(x) === i; }) : [];
  return { id: String(p.id || '').trim(), widgets: w };
}
// شناسه رکورد چیدمان این کاربر (سرپرست accountId ندارد — رکورد ثابت supervisor).
// This user's layout record id (supervisor has no accountId — fixed record).
function dashPrefId() { /* v2.38-DASHWIDGETS */
  return 'dashpref:' + (admin.accountId || (admin.level === 'sup' ? 'supervisor' : ''));
}
// چیدمان این کاربر؛ وگرنه پیش‌فرض سرپرست؛ وگرنه ترتیب کاتالوگ.
// This user's layout; else the supervisor default; else the catalog order.
function dashLayoutGet() { /* v2.38-DASHWIDGETS */
  var list = (typeof dashPrefs !== 'undefined' ? dashPrefs : []);
  var rec = list.find(function (p) { return p.id === dashPrefId(); });
  if (rec && Array.isArray(rec.widgets)) return rec.widgets.slice();
  var def = list.find(function (p) { return p.id === 'dashpref:default'; });
  if (def && Array.isArray(def.widgets) && def.widgets.length) return def.widgets.slice();
  return DASH_WIDGETS.map(function (d) { return d.id; });
}
// ذخیره چیدمان این کاربر روی سرور و اعمالش.
// Saves this user's layout on the server and applies it.
function dashLayoutSet(widgets) { /* v2.38-DASHWIDGETS */
  var clean = (widgets || []).filter(function (x, i, a) { return DASH_WIDGETS.some(function (d) { return d.id === x; }) && a.indexOf(x) === i; });
  var id = dashPrefId(), list = (typeof dashPrefs !== 'undefined' ? dashPrefs : []);
  var ex = list.find(function (p) { return p.id === id; });
  if (ex) ex.widgets = clean; else if (typeof dashPrefs !== 'undefined') dashPrefs.push(normalizeDashPref({ id: id, widgets: clean }));
  if (typeof store !== 'undefined' && store.save) store.save();
  applyDashLayout();
}
// ذخیره چیدمان پیش‌فرض همه کاربران (فقط سرپرست — از بخش ظاهر صدا می‌شود).
// Saves the default layout for all users (supervisor only — from appearance).
function dashLayoutSetDefault(widgets) { /* v2.38-DASHWIDGETS */
  var clean = (widgets || []).filter(function (x, i, a) { return DASH_WIDGETS.some(function (d) { return d.id === x; }) && a.indexOf(x) === i; });
  var list = (typeof dashPrefs !== 'undefined' ? dashPrefs : []);
  var ex = list.find(function (p) { return p.id === 'dashpref:default'; });
  if (ex) ex.widgets = clean; else if (typeof dashPrefs !== 'undefined') dashPrefs.push(normalizeDashPref({ id: 'dashpref:default', widgets: clean }));
  if (typeof store !== 'undefined' && store.save) store.save();
}
// اعمال چیدمان روی داشبورد: ترتیب DOM + پنهان‌کردن ویجت‌های بیرون + پیام خالی + پنهان‌سازی role-sw.
// Applies the layout to the dashboard: DOM order + hides off-layout widgets + empty message + role-sw hiding.
function applyDashLayout() { /* v2.38-DASHWIDGETS */
  var host = document.getElementById('homeWidgets'); if (!host) return;
  var layout = dashLayoutGet();
  var seen = {};
  layout.forEach(function (id) {
    var el = host.querySelector('[data-widget="' + id + '"]');
    if (!el || seen[id]) return; seen[id] = true;
    el.style.display = '';
    host.appendChild(el);
  });
  host.querySelectorAll('[data-widget]').forEach(function (el) {
    if (layout.indexOf(el.dataset.widget) < 0) el.style.display = 'none';
  });
  var empty = document.getElementById('dashEmptyMsg');
  if (empty) empty.style.display = layout.length ? 'none' : '';
  /*VISUAL-FIX-v2.1 (moved here from renderHome top): role-sw dashboard — hide every box that points at a view he cannot open (assets, activity, units, categories, quick search, recent deliveries); the live box keeps his own cards. */
  ['statRow', 'activityBox', 'unitsMiniBox', 'catsMiniBox', 'recentDelivBox'].forEach(function (id) { var el = document.getElementById(id); var box = el ? el.closest('.box') : null; if (box) box.style.display = admin.roleId === 'role-sw' ? 'none' : ''; });
  var hq = document.getElementById('homeQ'); var hqBox = hq ? hq.closest('.box') : null; if (hqBox) hqBox.style.display = admin.roleId === 'role-sw' ? 'none' : '';
}
// رندر ویجت «تیکت‌های من» — تیکت‌های باز ارجاع‌شده به من (حداکثر ۸).
// Renders the "my tickets" widget — my open assigned tickets (max 8).
function renderMyTicketsWidget() { /* v2.38-DASHWIDGETS */
  var box = document.getElementById('myTicketsBox'); if (!box) return;
  var me = admin.accountId || '';
  var mine = scopedTickets().filter(function (t) { return t.assigneeId === me && ['new', 'open', 'pending'].indexOf(t.status) >= 0; }).slice(0, 8);
  box.innerHTML = mine.length
    ? '<table class="snipe-mini"><thead><tr><th>تیکت</th><th>وضعیت</th></tr></thead><tbody>' + mine.map(function (t) {
        return '<tr data-tgo="' + esc(t.id) + '"><td>' + esc(t.title || '—') + '</td><td>' + esc((TICKET_STATUS_FA || {})[t.status] || t.status) + '</td></tr>';
      }).join('') + '</tbody></table>'
    : '<p class="meta empty-note">تیکت بازی به شما ارجاع نشده است.</p>';
  box.querySelectorAll('tr[data-tgo]').forEach(function (tr) { tr.onclick = function () { ticketQueue = 'mine'; showView('tickets'); }; });
}
// رندر ویجت «وضعیت سرورها و سامانه‌ها» — غیر upها (حداکثر ۸).
// Renders the "server status" widget — servers/systems not up (max 8).
function renderServerStatusWidget() { /* v2.38-DASHWIDGETS */
  var box = document.getElementById('serverStatusBox'); if (!box) return;
  var bad = scopedServers().filter(function (s) { return !s.retired && s.status !== 'up'; }).slice(0, 8);
  box.innerHTML = bad.length
    ? '<table class="snipe-mini"><thead><tr><th>نام</th><th>نوع</th><th>وضعیت</th></tr></thead><tbody>' + bad.map(function (s) {
        return '<tr><td>' + esc(s.name || s.id) + '</td><td>' + esc(serverKindFa(s)) + '</td><td>' + esc(s.status === 'down' ? 'قطع' : 'مشکل‌دار') + '</td></tr>';
      }).join('') + '</tbody></table>'
    : '<p class="meta empty-note">همه سرورها و سامانه‌ها سالم‌اند.</p>';
}
// بازکردن دیالوگ ویرایش داشبورد (چک‌باکس + بالا/پایین؛ ترتیب ردیف‌ها = ترتیب چیدمان).
// Opens the dashboard edit dialog (checkboxes + up/down; row order = layout order).
function openDashEdit() { /* v2.38-DASHWIDGETS */
  var dlg = document.getElementById('dashEditDlg'); if (!dlg) return;
  var layout = dashLayoutGet();
  var rows = document.getElementById('dashEditRows');
  var order = DASH_WIDGETS.map(function (d) { return d.id; });
  var sorted = layout.concat(order.filter(function (id) { return layout.indexOf(id) < 0; }));
  rows.innerHTML = sorted.map(function (id) {
    var d = DASH_WIDGETS.find(function (x) { return x.id === id; });
    return '<div class="dash-edit-row" data-w="' + id + '"><label><input type="checkbox" data-wcb="' + id + '"' + (layout.indexOf(id) >= 0 ? ' checked' : '') + '> ' + esc(d.title) + '</label><span class="dash-edit-mv"><button class="btn btn-sm" type="button" data-mv="up" data-w="' + id + '" title="بالا">↑</button><button class="btn btn-sm" type="button" data-mv="down" data-w="' + id + '" title="پایین">↓</button></span></div>';
  }).join('');
  rows.querySelectorAll('[data-mv]').forEach(function (b) {
    b.onclick = function () {
      var row = b.closest('.dash-edit-row'); if (!row) return;
      if (b.dataset.mv === 'up' && row.previousElementSibling) rows.insertBefore(row, row.previousElementSibling);
      else if (b.dataset.mv === 'down' && row.nextElementSibling) rows.insertBefore(row.nextElementSibling, row);
    };
  });
  var save = document.getElementById('dashEditSave');
  if (save) save.onclick = function () { dashEditSave(); };
  var cancel = document.getElementById('dashEditCancel');
  if (cancel) cancel.onclick = function () { dlg.close(); };
  var reset = document.getElementById('dashEditReset');
  if (reset) reset.onclick = function () { dashLayoutSet(DASH_WIDGETS.map(function (d) { return d.id; })); openDashEdit(); toast('چیدمان داشبورد به پیش‌فرض برگشت.'); };
  dlg.showModal();
}
// ذخیره چیدمان از روی دیالوگ ویرایش (فقط تیک‌خورده‌ها، به ترتیب ردیف‌ها).
// Saves the layout from the edit dialog (checked rows only, in row order).
function dashEditSave() { /* v2.38-DASHWIDGETS */
  var rows = document.getElementById('dashEditRows'); if (!rows) return;
  var widgets = [];
  rows.querySelectorAll('.dash-edit-row').forEach(function (row) { var cb = row.querySelector('[data-wcb]'); if (cb && cb.checked) widgets.push(row.dataset.w); });
  dashLayoutSet(widgets);
  var dlg = document.getElementById('dashEditDlg'); if (dlg) dlg.close();
  toast('چیدمان داشبورد ذخیره شد.');
}""",
    'widget functions')

# 7) بازنویسی #view-home (جایگزینی برشی با نشانگرها).
NEW_HOME = '''<section class="view on" id="view-home">
    <div class="dash-edit-row"><button class="btn btn-sm" id="dashEditBtn" type="button" onclick="openDashEdit()">ویرایش داشبورد</button></div>
    <div id="homeWidgets" class="dash-widgets">
      <div id="liveBox" data-widget="live" class="dash-widget"></div>
      <div id="attentionBox" data-widget="attention" class="dash-widget dash-widget-full"></div>
      <div id="ticketStatsBox" data-widget="ticketstats" class="dash-widget dash-widget-full"></div>
      <div class="box box-primary dash-widget dash-widget-full" data-widget="assets">
        <div class="box-header"><h3 class="box-title">دارایی</h3></div>
        <div class="box-body">
          <div class="row-stat" id="statRow"></div>
          <div class="box-header" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg> تجهیزات بر اساس دسته</h3></div>
          <div id="donutBox"></div>
        </div>
      </div>
      <div class="box box-primary dash-widget" data-widget="activity">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> آخرین فعالیت</h3><button class="btn ghost btn-sm" id="gotoHistBtn">مشاهده همه</button></div>
        <div class="box-body" id="activityBox"></div>
      </div>
      <div class="box box-primary dash-widget" data-widget="units">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg> واحدها</h3></div>
        <div class="box-body" id="unitsMiniBox"></div>
      </div>
      <div class="box box-primary dash-widget" data-widget="mytickets">
        <div class="box-header"><h3 class="box-title">تیکت‌های من</h3></div>
        <div class="box-body" id="myTicketsBox"></div>
      </div>
      <div class="box box-primary dash-widget" data-widget="serverstatus">
        <div class="box-header"><h3 class="box-title">وضعیت سرورها و سامانه‌ها</h3></div>
        <div class="box-body" id="serverStatusBox"></div>
      </div>
    </div>
    <div id="dashEmptyMsg" class="box box-primary" style="display:none"><div class="box-body"><p class="meta empty-note">داشبورد خالی است — با دکمه «ویرایش داشبورد» ویجت‌هایی که دوست داری اضافه کن.</p></div></div>
    <div id="aiAlertsBox" style="display:none"></div> <!--v2.5-AI-->
    <div class="snipe-dash-grid">
      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> دسته‌بندی اقلام</h3></div>
        <div class="box-body" id="catsMiniBox"></div>
      </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> جست‌وجوی سریع</h3></div>
      <div class="box-body">
        <p class="meta">کد راه‌حل یا کلمه را بنویس؛ یا بگذار عیب‌یاب خودش راه‌حل را پیدا کند.</p>
        <div class="search-row">
          <input type="search" id="homeQ" placeholder="مثلاً: پرینتر چاپ نمی‌کند…">
          <button class="btn accent" id="homeSearchBtn">جست‌وجو</button>
        </div>
        <div id="homeResults"></div>
      </div>
    </div>
    </div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> آخرین تحویل‌ها</h3><button class="btn ghost btn-sm" id="gotoDelivBtn">همه تحویل‌ها</button></div>
      <div class="box-body" id="recentDelivBox"></div>
    </div>
    <div class="card diag-cta">
      <h2><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> عیب‌یاب سریع</h2>
      <p>به ۲ تا ۳ سؤال جواب بده؛ راه‌حل دقیق را بگیر.</p>
      <button class="btn big" id="diagCtaBtn">شروع عیب‌یاب</button>
    </div>
  </section>'''
_i = text.find('<section class="view on" id="view-home">')
assert _i >= 0, 'home section start not found'
_j = text.find('</section>', _i)
assert _j > _i, 'home section end not found'
text = text[:_i] + NEW_HOME + text[_j + len('</section>'):]
print('OK: home section rewrite')

# 8) renderLiveBox سه‌تکه (جایگزینی برشی با نشانگرها).
NEW_LIVEBOX = """function renderLiveBox() {
  const el = document.getElementById('liveBox');
  if (!el) return;
  const srvDown = scopedServers().filter(s => !s.retired && s.status === 'down').length;
  const sysProb = scopedServers().filter(s => s.kind === 'system' && !s.retired && s.status !== 'up').length; /*VISUAL-FIX-v2.1: problem systems = سامانه with status other than up (down or unknown) — retired systems are not problems */
  const tOpen = scopedTickets().filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;
  const tBreach = scopedTickets().filter(t => ticketSlaState(t) === 'breached').length;
  const myReviews = myPendingReviews();
  const unassigned = scopedTickets().filter(t => t.status === 'new' && !t.assigneeId).length;
  const attention = tBreach + srvDown + myReviews.length + unassigned;
  el.innerHTML = '<div class="live-box"><div class="live-head"><h3>نمای زنده یکپارچه</h3><button class="btn btn-sm" id="liveReportBtn" type="button">گزارش یکپارچه</button></div><div class="meta" id="dashAdStatus" style="margin-top:2px">AD: …</div>'
    + '<div id="homeReviews"></div>'
    + scopeNoteHtml() + '</div>';
  var _attn = document.getElementById('attentionBox'); /* v2.38-DASHWIDGETS: بنر «نیازمند توجه» ویجت جداست */
  if (_attn) _attn.innerHTML = attention ? '<div class="live-attn">نیازمند توجه: ' + faNum(attention) + ' مورد'
      + (tBreach ? ' • ' + faNum(tBreach) + ' تیکت نقض SLA' : '')
      + (srvDown ? ' • ' + faNum(srvDown) + ' سرور قطع' : '')
      + (myReviews.length ? ' • ' + faNum(myReviews.length) + ' جابه‌جایی در انتظار بررسی' : '')
      + (unassigned ? ' • ' + faNum(unassigned) + ' تیکت تازه بدون مسئول' : '') + '</div>' : '';
  var _tstats = document.getElementById('ticketStatsBox'); /* v2.38-DASHWIDGETS: کارت‌های آمار تیکت ویجت جداست */
  if (_tstats) _tstats.innerHTML = '<div class="live-grid">'
    + '<button class="live-card" data-live="tickets-open"><div class="lc-n">' + faNum(tOpen) + '</div>' + (tBreach ? '<div class="lc-s"><span class="bad">' + faNum(tBreach) + ' نقض SLA</span></div>' : '') + '<div class="lc-l">تیکت‌های باز</div></button>' /*VISUAL-FIX-v2.1: breach note was inside .lc-n and broke mid-parenthesis — now its own .lc-s line */
    + '<button class="live-card" data-live="servers-down"><div class="lc-n' + (srvDown ? ' bad' : '') + '">' + faNum(srvDown) + '</div><div class="lc-l">سرورهای قطع</div></button>'
    + '<button class="live-card" data-live="systems-problem"><div class="lc-n' + (sysProb ? ' bad' : '') + '">' + faNum(sysProb) + '</div><div class="lc-l">سامانه‌های مشکل‌دار</div></button>'
    + '<button class="live-card" data-live="tickets-unassigned"><div class="lc-n">' + faNum(unassigned) + '</div><div class="lc-l">تیکت‌های بدون مسئول</div></button>'
    + '</div>';
  document.querySelectorAll('#ticketStatsBox [data-live]').forEach(b => b.onclick = () => { const k = b.dataset.live; if (k === 'tickets-open') { ticketQueue = 'open'; showView('tickets'); } else if (k === 'tickets-unassigned') { ticketQueue = 'unassigned'; showView('tickets'); } else if (k === 'servers-down') { serverStatusFilter = 'down'; serverKindFilter = 'all'; const s = document.getElementById('serverStatusSel'); if (s) s.value = 'down'; const ks = document.getElementById('serverKindSel'); if (ks) ks.value = ''; showView('servers'); } else if (k === 'systems-problem') { serverKindFilter = 'system'; serverStatusFilter = ''; const s = document.getElementById('serverKindSel'); if (s) s.value = 'system'; const ss = document.getElementById('serverStatusSel'); if (ss) ss.value = ''; showView('servers'); } /*v2.7: dashboard cards obey the single-filter rule (item 23) */ }); /*VISUAL-FIX-v2.1: operational cards navigate with the matching filter already applied */
  document.getElementById('liveReportBtn').onclick = () => requireAdmin('گزارش یکپارچه', openUnifiedReport, 'op') /*VISUAL-FIX-v2.1: role-based reporting — data is role-scoped, button is not sup-locked */;
  renderHomeReviews();
  if (typeof adRefreshStatus === 'function') adRefreshStatus(); /*UNIFIED-v1 item 9 */
}
"""
_i = text.find('function renderLiveBox() {')
assert _i >= 0, 'renderLiveBox start not found'
_j = text.find('// گزارش داده‌ی یکپارچه.', _i)
assert _j > _i, 'renderLiveBox end not found'
text = text[:_i] + NEW_LIVEBOX + text[_j:]
print('OK: renderLiveBox split')

# 9) renderHome: پنهان‌سازی role-sw از بالا حذف می‌شود (به applyDashLayout رفت).
rep("""  /*VISUAL-FIX-v2.1: role-sw dashboard — hide every box that points at a view he cannot open (assets, activity, units, categories, quick search, recent deliveries); the live box keeps his own cards. */
  ['statRow', 'activityBox', 'unitsMiniBox', 'catsMiniBox', 'recentDelivBox'].forEach(id => { const el = document.getElementById(id); const box = el ? el.closest('.box') : null; if (box) box.style.display = admin.roleId === 'role-sw' ? 'none' : ''; });
  const hq = document.getElementById('homeQ'); const hqBox = hq ? hq.closest('.box') : null; if (hqBox) hqBox.style.display = admin.roleId === 'role-sw' ? 'none' : '';""",
    "  /* v2.38-DASHWIDGETS: پنهان‌سازی role-sw به applyDashLayout رفت (انتهای renderHome) */",
    'renderHome role-sw hiding moved')

# 10) renderHome: انتها — رندر دو ویجت تازه + اعمال چیدمان.
rep("  refreshAIState(false); renderAIAlertsBox(); /*v2.5-AI*/\n}",
    "  refreshAIState(false); renderAIAlertsBox(); /*v2.5-AI*/\n  renderMyTicketsWidget(); renderServerStatusWidget(); applyDashLayout(); /* v2.38-DASHWIDGETS */\n}",
    'renderHome tail widgets')

# 11) دیالوگ ویرایش داشبورد (بعد از helpDlg).
rep("""<dialog id="helpDlg">
  <h2 id="helpDlgTitle">راهنما</h2>
  <div id="helpDlgBody" style="font-size:17px;line-height:1.8"></div>
  <div class="row dlg-foot">
    <button class="btn" id="helpDlgClose">باشه، فهمیدم</button>
  </div>
</dialog>""",
    """<dialog id="helpDlg">
  <h2 id="helpDlgTitle">راهنما</h2>
  <div id="helpDlgBody" style="font-size:17px;line-height:1.8"></div>
  <div class="row dlg-foot">
    <button class="btn" id="helpDlgClose">باشه، فهمیدم</button>
  </div>
</dialog>

<dialog id="dashEditDlg">
  <h2>ویرایش داشبورد</h2>
  <p class="hint">ویجت‌هایی که می‌خواهید ببینید را تیک بزنید؛ با دکمه‌های بالا/پایین ترتیب‌شان را عوض کنید.</p>
  <div id="dashEditRows"></div>
  <div class="row dlg-foot">
    <button class="btn" id="dashEditSave" type="button">ذخیره</button>
    <button class="btn ghost" id="dashEditReset" type="button">بازنشانی به پیش‌فرض</button>
    <button class="btn ghost" id="dashEditCancel" type="button">لغو</button>
  </div>
</dialog>""",
    'dashEditDlg dialog')

# 12) CSS ویجت‌ها (بعد از مدیا snipe-dash-grid).
rep("@media (max-width: 900px) { .snipe-dash-grid { grid-template-columns: 1fr; } }",
    "@media (max-width: 900px) { .snipe-dash-grid { grid-template-columns: 1fr; } }\n"
    ".dash-widgets { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(8px, 1.2vw, 15px); margin-bottom: clamp(8px, 1.4vh, 15px); } /* v2.38-DASHWIDGETS */\n"
    "@media (max-width: 900px) { .dash-widgets { grid-template-columns: 1fr; } }\n"
    ".dash-widget-full { grid-column: 1 / -1; }\n"
    ".dash-edit-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--line); }\n"
    ".dash-edit-row label { display: flex; gap: 8px; align-items: center; cursor: pointer; }\n"
    ".dash-edit-mv { display: flex; gap: 4px; flex-shrink: 0; }",
    'dashboard widgets CSS')

# 13) بخش ظاهر: بلوک چیدمان پیش‌فرض (فقط سرپرست) در innerHTML.
rep("""+ '<p class="hint">سرور — برای همه کاربران: خاموش = آیتم «نقشه سامانه» از منو می‌رود و ورود روی داشبورد فرود می‌آید. فقط سرپرست می‌تواند عوضش کند.</p><p class="hint" id="apTopoMapStatus"></p>'; /*v2.36-TOPOTOGGLE: ردیف تاگل نقشه در بخش ظاهر*/""",
    """+ '<p class="hint">سرور — برای همه کاربران: خاموش = آیتم «نقشه سامانه» از منو می‌رود و ورود روی داشبورد فرود می‌آید. فقط سرپرست می‌تواند عوضش کند.</p><p class="hint" id="apTopoMapStatus"></p>'
    + (isSupervisor() ? '<hr><h4 style="margin:10px 0 4px">چیدمان پیش‌فرض داشبورد</h4><p class="hint">چیدمان فعلی داشبورد شما با دکمه زیر پیش‌فرض همه کاربران می‌شود؛ کاربر تازه همین چیدمان را می‌بیند و هر کاربر می‌تواند مال خودش را عوض کند.</p><div class="row"><button class="btn btn-sm" id="apDashDefaultBtn" type="button">چیدمان فعلی من را پیش‌فرض کن</button><span class="meta" id="apDashDefaultStatus"></span></div>' : ''); /*v2.36-TOPOTOGGLE: ردیف تاگل نقشه در بخش ظاهر*/ /*v2.38-DASHWIDGETS: پیش‌فرض سرپرست*/""",
    'appearance default block')

# 14) بخش ظاهر: سیم‌کشی دکمه پیش‌فرض (پیش از خواندن server-config).
rep("  if (isSupervisor()) { store._fetch('/api/admin/server-config?token=' + encodeURIComponent(admin.token), {}, 5000).then(r => r.json()).then(d => { if (d && typeof d.topoMapEnabled === 'boolean') { __v2TopoEnabled = d.topoMapEnabled; const c = document.getElementById('apTopoMap'); if (c) c.checked = d.topoMapEnabled; } }).catch(() => {}); } /*v2.36-TOPOTOGGLE: مقدار تازه از سرور موقع بازکردن بخش ظاهر*/",
    """  var _ddb = document.getElementById('apDashDefaultBtn'); /* v2.38-DASHWIDGETS */
  if (_ddb) _ddb.onclick = function () {
    if (!isSupervisor()) return;
    dashLayoutSetDefault(dashLayoutGet());
    var _st = document.getElementById('apDashDefaultStatus');
    if (_st) _st.textContent = 'ثبت شد — چیدمان پیش‌فرض همه کاربران همین شد.';
    toast('چیدمان پیش‌فرض داشبورد ثبت شد.');
  };
  if (isSupervisor()) { store._fetch('/api/admin/server-config?token=' + encodeURIComponent(admin.token), {}, 5000).then(r => r.json()).then(d => { if (d && typeof d.topoMapEnabled === 'boolean') { __v2TopoEnabled = d.topoMapEnabled; const c = document.getElementById('apTopoMap'); if (c) c.checked = d.topoMapEnabled; } }).catch(() => {}); } /*v2.36-TOPOTOGGLE: مقدار تازه از سرور موقع بازکردن بخش ظاهر*/""",
    'appearance default wiring')

P.write_text(text, encoding='utf-8')
print('patch_v238_fix1 OK (v2.38-DASHWIDGETS)')
