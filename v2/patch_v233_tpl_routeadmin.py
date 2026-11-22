#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 template patch — part 3b: topics in the cat editor + routing admin page.
Idempotent, anchor-based, fail-loud. Marker: v2.33-TPL-ROUTEADMIN.
Run: python3 patch_v233_tpl_routeadmin.py  (from ~/workspace/kb-app/v2)
"""
import sys

P = 'work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s
FAILED = []


def rep(anchor, new, must=True, count=1):
    global s
    if new and new in s:
        print('SKIP (already applied): ' + anchor[:60].replace('\n', ' '))
        return
    if not new and anchor not in s:
        print('SKIP (already removed): ' + anchor[:60].replace('\n', ' '))
        return
    if s.count(anchor) != count:
        FAILED.append('anchor not found x%d: %r' % (count, anchor[:80]))
        return
    s = s.replace(anchor, new, count)
    print('OK: ' + anchor[:60].replace('\n', ' '))


# ---- 1) Settings card: routing. ----
rep(
    """  <button type="button" class="set-card" data-setsec="ad" onclick="showSettingsSection('ad')">""",
    """  <button type="button" class="set-card" data-setsec="routing" onclick="showSettingsSection('routing')"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg><span class="set-tx"><b>مسیریابی تیکت</b><span class="set-d">گروه‌های پوشش، مالک موضوع، قوانین ارجاع، غیبت‌ها و شبیه‌ساز</span></span></button>
  <button type="button" class="set-card" data-setsec="ad" onclick="showSettingsSection('ad')">""",
)

# ---- 2) Settings section: routing (before the AD section). ----
rep(
    """  <div class="set-sec admin-sec" data-setsec="ad">""",
    """  <div class="set-sec admin-sec" data-setsec="routing">
    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection('')">← بازگشت به کارت‌ها</button>
    <h4 style="margin:12px 0 2px">مسیریابی تیکت</h4>
    <p class="hint">ترتیب مسیریابی: اول مالک موضوع، بعد قانون ارجاع، بعد مسئول پیش‌فرض دسته، بعد گروه پوشش یا چرخشی واحد، و در آخر صف سرپرست. غایب از چرخه حذف می‌شود و جایگزینش می‌نشیند.</p>
    <div id="routingMgr"></div>
  </div>
  <div class="set-sec admin-sec" data-setsec="ad">""",
)

# ---- 3) showSettingsSection: render the routing page on open. ----
rep(
    "  else if (key === 'ad') renderAdSettings(); /* v2.32-ADACCESS-FIX: re-render the AD box on open — otherwise a non-sup user sees the previous session's rendered HTML (access tables + enabled controls) */",
    "  else if (key === 'ad') renderAdSettings(); /* v2.32-ADACCESS-FIX: re-render the AD box on open — otherwise a non-sup user sees the previous session's rendered HTML (access tables + enabled controls) */\n"
    "  else if (key === 'routing') renderRoutingMgr(); /*v2.33-ROUTE*/",
)

# ---- 4) renderSettingsManagers: render the routing manager. ----
rep(
    "  renderCatsMgr();\n",
    "  renderCatsMgr();\n"
    "  renderRoutingMgr(); /*v2.33-ROUTE*/\n",
)

# ---- 5) renderCatsMgr: show the topic count. ----
rep(
    " + (c.defaultAssigneeId ? ' • مسئول پیش‌فرض: ' + esc((admin.roster.find(x => x.id === c.defaultAssigneeId) || {}).name || '') : '') + ')</span></div>'",
    " + (c.defaultAssigneeId ? ' • مسئول پیش‌فرض: ' + esc((admin.roster.find(x => x.id === c.defaultAssigneeId) || {}).name || '') : '') + ((c.topics || []).length ? ' • ' + faNum((c.topics || []).length) + ' موضوع' : '') + ')</span></div>'",
)

# ---- 6) Cat editor helpers + topics section (before openCatEditor). ----
rep(
    """// بازکردن ویرایشگر دسته.
// Opens the cat editor.""",
    """// HTML یک ردیف موضوع در ویرایشگر دسته.
// Topic row html in the cat editor.
function catTopicRowHtml(t) {
  return '<div class="cat-topic-row" data-tid="' + esc(t.id || '') + '" style="display:flex;gap:6px;margin:4px 0">'
    + '<input class="cat-topic-name" value="' + esc(t.name || '') + '" placeholder="نام موضوع" style="flex:1">'
    + '<select class="cat-topic-owner">' + catOwnerOptionsHtml(t.ownerRule) + '</select>'
    + '<button class="btn ghost btn-sm cat-topic-del" type="button">حذف</button></div>';
}
// گزینه‌های مالک موضوع (شخص/گروه/اداره).
// Topic owner options (person/pool/dept).
function catOwnerOptionsHtml(sel) {
  const cur = sel ? (sel.kind + ':' + sel.id) : '';
  let h = '<option value="">— مالک پیش‌فرض دسته —</option>';
  h += admin.roster.filter(r => (r.roleId || '') !== 'role-guest').map(r => '<option value="person:' + esc(r.id) + '"' + (cur === 'person:' + r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('');
  h += (ticketPools || []).map(p => '<option value="pool:' + esc(p.id) + '"' + (cur === 'pool:' + p.id ? ' selected' : '') + '>گروه: ' + esc(p.name) + '</option>').join('');
  h += (departments || []).map(d => '<option value="dept:' + esc(d.id) + '"' + (cur === 'dept:' + d.id ? ' selected' : '') + '>اداره: ' + esc(d.name) + '</option>').join('');
  return h;
}
// تجزیه مقدار مالک (kind:id).
// Parses an owner value (kind:id).
function routeOwnerParse(v) {
  if (!v) return null;
  const i = v.indexOf(':');
  if (i < 0) return null;
  const kind = v.slice(0, i), id = v.slice(i + 1);
  return (['person', 'pool', 'dept'].indexOf(kind) >= 0 && id) ? { kind: kind, id: id } : null;
}
// نام نمایشی مقصد ارجاع.
// Display name of a routing destination.
function routeDestLabel(kind, id) {
  if (kind === 'person') return (admin.roster.find(function (r) { return r.id === id; }) || {}).name || id || '—';
  if (kind === 'pool') return 'گروه «' + (((ticketPools || []).find(function (p) { return p.id === id; }) || {}).name || id || '—') + '»';
  if (kind === 'dept') return 'اداره «' + (((departments || []).find(function (d) { return d.id === id; }) || {}).name || id || '—') + '»';
  return id || '—';
}
// نام نمایشی موضوع قانون ارجاع.
// Display name of a routing rule subject.
function routeSubjectLabel(kind, id) {
  if (kind === 'category') return 'دسته «' + (((ticketCats || []).find(function (c) { return c.id === id; }) || {}).name || id) + '»';
  if (kind === 'topic') { let found = null; (ticketCats || []).forEach(function (c) { (c.topics || []).forEach(function (t) { if (t.id === id) found = c.name + ' — ' + t.name; }); }); return 'موضوع «' + (found || id) + '»'; }
  if (kind === 'server' || kind === 'system') return (kind === 'server' ? 'سرور «' : 'سامانه «') + (((servers || []).find(function (s) { return s.id === id; }) || {}).name || id) + '»';
  if (kind === 'project') return 'پروژه «' + (((projects || []).find(function (p) { return p.id === id; }) || {}).name || id) + '»';
  return id;
}
// بازکردن ویرایشگر دسته.
// Opens the cat editor.""",
)

# ---- 7) openCatEditor: new cats get topics; dialog gains the topics section. ----
rep(
    "  const c = id ? ticketCatById(id) : { id: 'C' + Date.now().toString(36), name: '', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false };",
    "  const c = id ? ticketCatById(id) : { id: 'C' + Date.now().toString(36), name: '', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [] }; /*v2.33-CATS*/",
)
rep(
    """    + '<label class="arow"><input type="checkbox" id="catReqAsset"' + (c.requiresAsset ? ' checked' : '') + '><span>دارایی مرتبط اجباری باشد</span></label>',""",
    """    + '<label class="arow"><input type="checkbox" id="catReqAsset"' + (c.requiresAsset ? ' checked' : '') + '><span>دارایی مرتبط اجباری باشد</span></label>'
    + '<h4 style="margin:12px 0 4px">موضوع‌ها</h4><p class="hint">هر موضوع می‌تواند مالک ویژه خودش را داشته باشد؛ خالی یعنی مالک پیش‌فرض دسته. حذف موضوعی که تیکت دارد، رد می‌شود.</p>' /*v2.33-CATS*/
    + '<div id="catTopicsBox">' + (c.topics || []).map(catTopicRowHtml).join('') + '</div>'
    + '<button class="btn ghost btn-sm" id="catTopicAdd" type="button">＋ موضوع تازه</button>',""",
)

# ---- 8) openCatEditor wiring + save with topics. ----
rep(
    """  document.getElementById('catCancel').onclick = closeAdminDlg;
  document.getElementById('catSave').onclick = () => {
    const name = document.getElementById('catName').value.trim();
    if (!name) { toast('نام دسته را بنویس.'); return; }
    const firstH = Math.max(1, parseInt(document.getElementById('catFirstH').value, 10) || 4);
    const resH = Math.max(1, parseInt(document.getElementById('catResH').value, 10) || 24);
    const existing = ticketCatById(c.id);
    const rec = { id: c.id, name, slaFirstH: firstH, slaResolveH: resH, defaultAssigneeId: document.getElementById('catAssignee').value, requiresAsset: document.getElementById('catReqAsset').checked };""",
    """  document.getElementById('catCancel').onclick = closeAdminDlg;
  document.getElementById('catTopicAdd').onclick = () => { /*v2.33-CATS*/
    const box = document.getElementById('catTopicsBox');
    const tmp = document.createElement('div');
    tmp.innerHTML = catTopicRowHtml({ id: '', name: '', ownerRule: null });
    box.appendChild(tmp.firstChild);
  };
  document.getElementById('catTopicsBox').onclick = (ev) => { /*v2.33-CATS: حذف موضوع — اگر تیکت دارد رد می‌شود*/
    const btn = ev.target.closest ? ev.target.closest('.cat-topic-del') : null;
    if (!btn) return;
    const row = btn.closest('.cat-topic-row');
    const tid = row ? row.dataset.tid : '';
    if (tid && tickets.some(function (t) { return t.topicId === tid; })) { mgrRefuse('این موضوع در تیکت استفاده شده و نمی‌شود حذفش کرد؛ اول موضوع تیکت‌ها را عوض کن.'); return; }
    if (row) row.remove();
  };
  document.getElementById('catSave').onclick = () => {
    const name = document.getElementById('catName').value.trim();
    if (!name) { toast('نام دسته را بنویس.'); return; }
    const firstH = Math.max(1, parseInt(document.getElementById('catFirstH').value, 10) || 4);
    const resH = Math.max(1, parseInt(document.getElementById('catResH').value, 10) || 24);
    const existing = ticketCatById(c.id);
    const topics = Array.from(document.querySelectorAll('.cat-topic-row')).map(function (row) { /*v2.33-CATS*/
      const tname = ((row.querySelector('.cat-topic-name') || {}).value || '').trim();
      const ov = ((row.querySelector('.cat-topic-owner') || {}).value || '');
      return { id: row.dataset.tid || ('T' + Date.now().toString(36) + Math.floor(Math.random() * 1000)), name: tname, ownerRule: routeOwnerParse(ov) };
    }).filter(function (t) { return t.name; });
    const rec = { id: c.id, name, slaFirstH: firstH, slaResolveH: resH, defaultAssigneeId: document.getElementById('catAssignee').value, requiresAsset: document.getElementById('catReqAsset').checked, topics: topics };""",
)

# ---- 9) The routing manager (before renderCatsMgr). ----
rep(
    """function renderCatsMgr() {""",
    """// رندر صفحه مدیریت مسیریابی (تنظیمات، فقط سرپرست).
// Renders the routing management page (settings, supervisor only).
function renderRoutingMgr() {
  const el = document.getElementById('routingMgr');
  if (!el) return;
  if (admin.levelRank(admin.level) < 2) { el.innerHTML = '<p class="meta">فقط سرپرست.</p>'; return; }
  const poolRows = (ticketPools || []).map(function (p) {
    const members = (p.memberIds || []).map(function (id) { return esc((admin.roster.find(function (r) { return r.id === id; }) || {}).name || id); }).join('، ') || '—';
    const cov = (p.coverage || []).join('، ') || '—';
    return '<div class="mgr-row"><div class="mgr-main"><b>' + esc(p.name) + '</b> <span class="meta">(پوشش: ' + esc(cov) + ' • اعضا: ' + members + ')</span></div>'
      + '<div class="mgr-act"><button class="btn ghost btn-sm" data-pedit="' + esc(p.id) + '">ویرایش</button>'
      + '<button class="btn danger btn-sm" data-pdel="' + esc(p.id) + '">حذف</button></div></div>';
  }).join('');
  const topicRows = (ticketCats || []).map(function (c) {
    return '<div style="margin:6px 0"><b>' + esc(c.name) + '</b>' + (c.topics || []).map(function (t) {
      return '<div class="mgr-row"><div class="mgr-main">' + esc(t.name) + '</div><div class="mgr-act"><select class="route-topic-owner" data-cat="' + esc(c.id) + '" data-topic="' + esc(t.id) + '">' + catOwnerOptionsHtml(t.ownerRule) + '</select></div></div>';
    }).join('') + '</div>';
  }).join('');
  const ruleRows = (routingRules || []).map(function (r) {
    return '<div class="mgr-row"><div class="mgr-main">' + esc(routeSubjectLabel(r.subjectKind, r.subjectId)) + ' ← ' + esc(routeDestLabel(r.destKind, r.destId)) + '</div>'
      + '<div class="mgr-act"><button class="btn ghost btn-sm" data-rredit="' + esc(r.id) + '">ویرایش</button>'
      + '<button class="btn danger btn-sm" data-rrdel="' + esc(r.id) + '">حذف</button></div></div>';
  }).join('');
  const absRows = (absences || []).map(function (a) {
    const who = esc((admin.roster.find(function (r) { return r.id === a.personId; }) || {}).name || a.personId);
    const sub = a.substituteId ? esc((admin.roster.find(function (r) { return r.id === a.substituteId; }) || {}).name || a.substituteId) : 'بدون جایگزین';
    return '<div class="mgr-row"><div class="mgr-main"><b>' + who + '</b> <span class="meta">(' + esc(a.kind || '') + ' • ' + esc(a.from || '—') + ' تا ' + esc(a.to || '—') + ' • جایگزین: ' + sub + ')</span></div>'
      + '<div class="mgr-act"><button class="btn danger btn-sm" data-absdel="' + esc(a.id) + '">حذف</button></div></div>';
  }).join('');
  el.innerHTML =
    '<div class="box"><div class="box-header"><h3 class="box-title">ترتیب مسیریابی</h3></div><div class="box-body"><p>۱) مالک موضوع &nbsp;→&nbsp; ۲) قانون ارجاع &nbsp;→&nbsp; ۳) مسئول پیش‌فرض دسته &nbsp;→&nbsp; ۴) گروه پوشش یا چرخشی واحد &nbsp;→&nbsp; ۵) صف سرپرست</p></div></div>'
    + '<h4 style="margin:12px 0 2px">گروه‌های پوشش <button class="btn ghost btn-sm" id="routingPoolAdd" type="button">＋ گروه تازه</button></h4>'
    + '<p class="hint">تیکت واحدهای تحت پوشش هر گروه، چرخشی بین اعضای آن گروه می‌چرخد.</p>' + (poolRows || '<p class="meta">گروهی نیست.</p>')
    + '<h4 style="margin:12px 0 2px">مالک موضوع</h4>'
    + '<p class="hint">مالک ویژه هر موضوع بر مالک دسته و مکان تقدم دارد (مثل کارت ساعت → کارشناس امور اداری).</p>' + topicRows
    + '<h4 style="margin:12px 0 2px">قوانین ارجاع عمومی <button class="btn ghost btn-sm" id="routingRuleAdd" type="button">＋ قانون تازه</button></h4>'
    + '<p class="hint">هر موضوع (دسته، پروژه، سرور یا سامانه) به یک مقصد می‌رسد: شخص، گروه یا اداره.</p>' + (ruleRows || '<p class="meta">قانونی نیست.</p>')
    + '<h4 style="margin:12px 0 2px">غیبت و جایگزین <button class="btn ghost btn-sm" id="routingAbsAdd" type="button">＋ غیبت تازه</button></h4>'
    + '<p class="hint">در مدت غیبت، تیکت‌ها به جایگزین می‌روند؛ با پایان بازه، همه‌چیز خودکار برمی‌گردد.</p>' + (absRows || '<p class="meta">غیبتی ثبت نشده است.</p>')
    + '<h4 style="margin:12px 0 2px">شبیه‌ساز مسیریابی</h4>'
    + '<p class="hint">ببین تیکت از کجا به کی می‌رسد — بدون اینکه تیکت واقعی ساخته شود.</p>'
    + '<div class="row" style="flex-wrap:wrap"><label>دسته <select id="simCat">' + (ticketCats || []).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('') + '</select></label>'
    + '<label>موضوع <select id="simTopic"></select></label>'
    + '<label>درخواست‌کننده <select id="simRequester"><option value="">—</option>' + users.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(userFullName(u)) + '</option>'; }).join('') + '</select></label>'
    + '<label>سرور / سامانه <select id="simServer"><option value="">—</option>' + (servers || []).map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('') + '</select></label>'
    + '<button class="btn btn-sm" id="routingSimBtn" type="button">شبیه‌سازی</button></div>'
    + '<div id="routingSimOut" style="margin-top:8px"></div>';
  const fillSimTopics = function () {
    const cat = ticketCatById(document.getElementById('simCat').value);
    document.getElementById('simTopic').innerHTML = '<option value="">— بدون موضوع خاص —</option>' + ((cat && cat.topics) || []).map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('');
  };
  document.getElementById('simCat').onchange = fillSimTopics;
  fillSimTopics();
  document.getElementById('routingSimBtn').onclick = function () {
    const route = routeTicketFor({ categoryId: document.getElementById('simCat').value, topicId: document.getElementById('simTopic').value, requesterId: document.getElementById('simRequester').value, serverId: document.getElementById('simServer').value }, false);
    const name = route.assigneeId ? ((admin.roster.find(function (r) { return r.id === route.assigneeId; }) || {}).name || route.assigneeId) : 'صف سرپرست';
    document.getElementById('routingSimOut').innerHTML = '<p>این تیکت به <b>' + esc(name) + '</b> می‌رسد — ' + esc(route.how) + '</p>';
  };
  el.querySelectorAll('[data-pedit]').forEach(function (b) { b.onclick = function () { openPoolEditor(b.dataset.pedit); }; });
  el.querySelectorAll('[data-pdel]').forEach(function (b) { b.onclick = function () {
    if (!supOnly()) return;
    const p = (ticketPools || []).find(function (x) { return x.id === b.dataset.pdel; });
    if (!p) return;
    if (!confirm('گروه «' + p.name + '» حذف شود؟')) return;
    ticketPools = ticketPools.filter(function (x) { return x.id !== p.id; });
    logRefChange('گروه پوشش «' + p.name + '»', p.name, 'حذف شد');
    store.save(); renderRoutingMgr(); toast('حذف شد.');
  }; });
  const pa = document.getElementById('routingPoolAdd');
  if (pa) pa.onclick = function () { openPoolEditor(null); };
  el.querySelectorAll('.route-topic-owner').forEach(function (sel) {
    sel.onchange = function () {
      const cat = ticketCatById(sel.dataset.cat);
      const topic = cat ? (cat.topics || []).find(function (t) { return t.id === sel.dataset.topic; }) : null;
      if (!topic) return;
      topic.ownerRule = routeOwnerParse(sel.value);
      logRefChange('مالک موضوع «' + topic.name + '»', null, topic.ownerRule ? routeDestLabel(topic.ownerRule.kind, topic.ownerRule.id) : 'مالک پیش‌فرض دسته');
      store.save(); toast('ذخیره شد.');
    };
  });
  el.querySelectorAll('[data-rredit]').forEach(function (b) { b.onclick = function () { openRoutingRuleEditor(b.dataset.rredit); }; });
  el.querySelectorAll('[data-rrdel]').forEach(function (b) { b.onclick = function () {
    if (!supOnly()) return;
    const r = (routingRules || []).find(function (x) { return x.id === b.dataset.rrdel; });
    if (!r) return;
    if (!confirm('قانون «' + routeSubjectLabel(r.subjectKind, r.subjectId) + '» حذف شود؟')) return;
    routingRules = routingRules.filter(function (x) { return x.id !== r.id; });
    store.save(); renderRoutingMgr(); toast('حذف شد.');
  }; });
  const ra = document.getElementById('routingRuleAdd');
  if (ra) ra.onclick = function () { openRoutingRuleEditor(null); };
  el.querySelectorAll('[data-absdel]').forEach(function (b) { b.onclick = function () {
    if (!supOnly()) return;
    absences = absences.filter(function (x) { return x.id !== b.dataset.absdel; });
    store.save(); renderRoutingMgr(); toast('حذف شد.');
  }; });
  const aa = document.getElementById('routingAbsAdd');
  if (aa) aa.onclick = function () { openAbsenceEditor(); };
}
// بازکردن ویرایشگر گروه پوشش.
// Opens the coverage pool editor.
function openPoolEditor(id) {
  if (!supOnly()) return;
  const p = id ? (ticketPools || []).find(function (x) { return x.id === id; }) : { id: 'POOL' + Date.now().toString(36), name: '', memberIds: [], coverage: [] };
  const units = allUnits();
  openAdminDlg(id ? 'ویرایش گروه پوشش' : 'گروه پوشش تازه',
    '<label>نام گروه</label><input id="poolName" value="' + esc(p.name) + '">'
    + '<label>پوشش (واحدها)</label><div>' + units.map(function (u) { return '<label class="arow"><input type="checkbox" class="pool-cov" value="' + esc(u) + '"' + ((p.coverage || []).indexOf(u) >= 0 ? ' checked' : '') + '> <span>' + esc(u) + '</span></label>'; }).join('') + '</div>'
    + '<label>اعضا (چرخش به ترتیب همین فهرست است)</label><div>' + admin.roster.filter(function (r) { return (r.roleId || '') !== 'role-guest'; }).map(function (r) { return '<label class="arow"><input type="checkbox" class="pool-mem" value="' + esc(r.id) + '"' + ((p.memberIds || []).indexOf(r.id) >= 0 ? ' checked' : '') + '> <span>' + esc(r.name) + '</span></label>'; }).join('') + '</div>',
    '<button class="btn" id="poolSave">ذخیره</button><button class="btn ghost" id="poolCancel">انصراف</button>');
  document.getElementById('poolCancel').onclick = closeAdminDlg;
  document.getElementById('poolSave').onclick = function () {
    const name = document.getElementById('poolName').value.trim();
    if (!name) { toast('نام گروه را بنویس.'); return; }
    const coverage = Array.from(document.querySelectorAll('.pool-cov:checked')).map(function (c) { return c.value; });
    const memberIds = Array.from(document.querySelectorAll('.pool-mem:checked')).map(function (c) { return c.value; });
    const rec = normalizeTicketPool({ id: p.id, name: name, memberIds: memberIds, coverage: coverage });
    const ex = (ticketPools || []).find(function (x) { return x.id === p.id; });
    if (ex) Object.assign(ex, rec); else ticketPools.push(rec);
    logRefChange('گروه پوشش «' + name + '»', ex ? 'ویرایش شد' : null, name + ' • ' + memberIds.length + ' عضو');
    store.save(); closeAdminDlg(); renderRoutingMgr(); toast('ذخیره شد.');
  };
}
// بازکردن ویرایشگر قانون ارجاع.
// Opens the routing rule editor.
function openRoutingRuleEditor(id) {
  if (!supOnly()) return;
  const r = id ? (routingRules || []).find(function (x) { return x.id === id; }) : { id: 'RR' + Date.now().toString(36), subjectKind: 'topic', subjectId: '', destKind: 'person', destId: '' };
  const subjectKindOpts = [['topic', 'موضوع'], ['category', 'دسته'], ['server', 'سرور'], ['system', 'سامانه'], ['project', 'پروژه']].map(function (k) { return '<option value="' + k[0] + '"' + (r.subjectKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('');
  const destKindOpts = [['person', 'شخص'], ['pool', 'گروه پوشش'], ['dept', 'اداره']].map(function (k) { return '<option value="' + k[0] + '"' + (r.destKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('');
  openAdminDlg(id ? 'ویرایش قانون ارجاع' : 'قانون ارجاع تازه',
    '<label>موضوع قانون</label><select id="rrSubKind">' + subjectKindOpts + '</select><select id="rrSubId"></select>'
    + '<label>مقصد</label><select id="rrDestKind">' + destKindOpts + '</select><select id="rrDestId"></select>'
    + '<p class="hint">اگر موضوع با چند قانون جور شود، قانون موضوع بر دسته و سرور تقدم دارد.</p>',
    '<button class="btn" id="rrSave">ذخیره</button><button class="btn ghost" id="rrCancel">انصراف</button>');
  const fillSub = function () {
    const k = document.getElementById('rrSubKind').value;
    let opts = [];
    if (k === 'topic') (ticketCats || []).forEach(function (c) { (c.topics || []).forEach(function (t) { opts.push([t.id, c.name + ' — ' + t.name]); }); });
    else if (k === 'category') opts = (ticketCats || []).map(function (c) { return [c.id, c.name]; });
    else if (k === 'server' || k === 'system') opts = (servers || []).map(function (s) { return [s.id, s.name]; });
    else if (k === 'project') opts = (projects || []).map(function (p) { return [p.id, p.name]; });
    document.getElementById('rrSubId').innerHTML = opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (r.subjectId === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  };
  const fillDest = function () {
    const k = document.getElementById('rrDestKind').value;
    let opts = [];
    if (k === 'person') opts = admin.roster.filter(function (x) { return (x.roleId || '') !== 'role-guest'; }).map(function (x) { return [x.id, x.name]; });
    else if (k === 'pool') opts = (ticketPools || []).map(function (p) { return [p.id, p.name]; });
    else if (k === 'dept') opts = (departments || []).map(function (d) { return [d.id, d.name]; });
    document.getElementById('rrDestId').innerHTML = opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (r.destId === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  };
  document.getElementById('rrSubKind').onchange = fillSub;
  document.getElementById('rrDestKind').onchange = fillDest;
  fillSub(); fillDest();
  document.getElementById('rrCancel').onclick = closeAdminDlg;
  document.getElementById('rrSave').onclick = function () {
    const subId = document.getElementById('rrSubId').value;
    const destId = document.getElementById('rrDestId').value;
    if (!subId || !destId) { toast('موضوع و مقصد را انتخاب کن.'); return; }
    const rec = normalizeRoutingRule({ id: r.id, subjectKind: document.getElementById('rrSubKind').value, subjectId: subId, destKind: document.getElementById('rrDestKind').value, destId: destId });
    const ex = (routingRules || []).find(function (x) { return x.id === r.id; });
    if (ex) Object.assign(ex, rec); else routingRules.push(rec);
    logRefChange('قانون ارجاع', ex ? 'ویرایش شد' : null, routeSubjectLabel(rec.subjectKind, rec.subjectId) + ' ← ' + routeDestLabel(rec.destKind, rec.destId));
    store.save(); closeAdminDlg(); renderRoutingMgr(); toast('ذخیره شد.');
  };
}
// بازکردن ویرایشگر غیبت.
// Opens the absence editor.
function openAbsenceEditor() {
  if (!supOnly()) return;
  const rosterOpts = admin.roster.filter(function (r) { return (r.roleId || '') !== 'role-guest'; }).map(function (r) { return '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>'; }).join('');
  openAdminDlg('غیبت تازه',
    '<label>شخص</label><select id="absPerson">' + rosterOpts + '</select>'
    + '<label>نوع غیبت</label><select id="absKind"><option>مرخصی</option><option>مأموریت</option><option>بیماری</option><option>آموزش</option><option>سایر</option></select>'
    + '<label>از تاریخ</label><input type="date" id="absFrom" value="' + todayISO() + '">'
    + '<label>تا تاریخ</label><input type="date" id="absTo" value="' + todayISO() + '">'
    + '<label>جایگزین</label><select id="absSub"><option value="">— بدون جایگزین —</option>' + rosterOpts + '</select>',
    '<button class="btn" id="absSave">ذخیره</button><button class="btn ghost" id="absCancel">انصراف</button>');
  document.getElementById('absCancel').onclick = closeAdminDlg;
  document.getElementById('absSave').onclick = function () {
    const from = document.getElementById('absFrom').value;
    const to = document.getElementById('absTo').value;
    if (!from || !to || to < from) { toast('بازه تاریخ را درست بنویس.'); return; }
    const rec = normalizeAbsence({ id: 'AB' + Date.now().toString(36), personId: document.getElementById('absPerson').value, kind: document.getElementById('absKind').value, from: from, to: to, substituteId: document.getElementById('absSub').value });
    absences.push(rec);
    logRefChange('غیبت', null, (admin.roster.find(function (r) { return r.id === rec.personId; }) || {}).name + ' • ' + rec.kind + ' • ' + from + ' تا ' + to);
    store.save(); closeAdminDlg(); renderRoutingMgr(); toast('ذخیره شد.');
  };
}
function renderCatsMgr() {""",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
print('patch_v233_tpl_routeadmin OK (marker v2.33-TPL-ROUTEADMIN)')
