#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 template patch — part 2: routing engine + ticket form (no manual assignee).
Idempotent, anchor-based, fail-loud. Marker: v2.33-TPL-ROUTE.
Run: python3 patch_v233_tpl_routing.py  (from ~/workspace/kb-app/v2)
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


# ---- 1) Form HTML: topic select replaces the manual assignee select. ----
rep(
    '        <label>مسئول رسیدگی<select id="tAssignee"></select></label>\n',
    '        <label>موضوع<select id="tTopic"></select></label>\n',
)

# ---- 2) resetTicketForm: fill topics, wire category change, drop assignee fill. ----
rep(
    """  document.getElementById('tCategory').innerHTML = ticketCats.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('');""",
    """  document.getElementById('tCategory').innerHTML = ticketCats.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('');
  document.getElementById('tCategory').onchange = function () { fillTicketTopics(this.value); updateTicketRrHint(); }; /*v2.33-CATS: دسته → موضوع*/
  fillTicketTopics(document.getElementById('tCategory').value);""",
)
rep(
    """  document.getElementById('tAssignee').innerHTML = '<option value="">— خودکار —</option>' + admin.roster.filter(r => (r.roleId || '') !== 'role-guest').map(r => '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>').join('');
""",
    "",
)

# ---- 3) updateTicketRrHint: route preview instead of the old RR hint. ----
rep(
    """function updateTicketRrHint() {
  /* Smart routing hint: show who the round-robin would pick for this
     requester's unit, before the ticket is even saved. */
  const el = document.getElementById('tRrHint');
  if (!el) return;
  const rq = users.find(x => x.id === document.getElementById('tRequester').value);
  if (!rq) { el.textContent = ''; return; }
  const rUnit = personRoutingUnit(rq); /*v2.28-AD-UPDATE-TICKET: the hint must match the real routing (latest Office/OU)*/
  const peek = ticketRRPeek(rUnit);
  const name = peek ? (admin.roster.find(r => r.id === peek) || {}).name : '';
  el.textContent = name
    ? 'پیشنهاد چرخشی واحد «' + (rUnit || '—') + '»: ' + name + ' — اگر مسئول را خالی بگذاری، تیکت به او می‌رسد.'
    : 'برای واحد «' + (rUnit || '—') + '» راهبری نیست؛ تیکت بدون مسئول ثبت می‌شود.';
}""",
    """function updateTicketRrHint() {
  /*v2.33-ROUTE: پیش‌نمایش مسیریابی خودکار (بدون جلو بردن اشاره‌گر چرخش). */
  const el = document.getElementById('tRrHint');
  if (!el) return;
  const rq = users.find(x => x.id === document.getElementById('tRequester').value);
  if (!rq) { el.textContent = ''; return; }
  const route = routeTicketFor({ categoryId: (document.getElementById('tCategory') || {}).value || '', topicId: (document.getElementById('tTopic') || {}).value || '', requesterId: rq.id, serverId: (document.getElementById('tServer') || {}).value || '' }, false);
  const name = route.assigneeId ? ((admin.roster.find(r => r.id === route.assigneeId) || {}).name || '') : '';
  el.textContent = name
    ? 'مسیریابی خودکار: «' + name + '» (' + route.how + ') — مقصد را سامانه انتخاب می‌کند.'
    : 'مسئولی برای این تیکت پیدا نشد؛ در صف سرپرست می‌ماند.';
}""",
)

# ---- 4) The routing engine (before saveTicket). ----
rep(
    """// ذخیره‌ی تیکت.
// Saves the ticket.
function saveTicket() {""",
    """// پر کردن موضوع‌های دسته در فرم تیکت.
// Fills the ticket form's topic select for a category.
function fillTicketTopics(catId) {
  const sel = document.getElementById('tTopic');
  if (!sel) return;
  const cat = ticketCatById(catId);
  const topics = (cat && cat.topics) || [];
  sel.innerHTML = '<option value="">— بدون موضوع خاص —</option>' + topics.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('');
}
// موضوع تیکت را با شناسه برمی‌گرداند.
// Returns a ticket topic by id.
function ticketTopicById(catId, topicId) {
  const cat = ticketCatById(catId);
  return cat ? ((cat.topics || []).find(function (t) { return t.id === topicId; }) || null) : null;
}
// غیبت فعال امروز برای یک شخص.
// Active absence today for a person.
function routeAbsenceFor(personId) {
  if (!personId) return null;
  const today = todayISO();
  return (absences || []).find(function (a) { return a.personId === personId && (!a.from || a.from <= today) && (!a.to || a.to >= today); }) || null;
}
// جایگزین شخص غایب (خالی اگر جایگزین ندارد).
// Substitute for an absent person ('' when none).
function routeSubstituteFor(personId) {
  const ab = routeAbsenceFor(personId);
  return ab ? (ab.substituteId || '') : '';
}
// حل مقصد ارجاع: شخص/گروه/اداره → شناسه راهبر (خالی اگر نشد).
// Resolves a routing destination (person/pool/dept) to an operator id.
function routeResolveDest(kind, id, advance) {
  if (!id) return '';
  if (kind === 'person') {
    const r = (admin.roster || []).find(function (x) { return x.id === id; });
    if (!r) return '';
    if (!operatorAvailable(r)) return '';
    const sub = routeSubstituteFor(id);
    if (sub) {
      const sr = (admin.roster || []).find(function (x) { return x.id === sub; });
      return (sr && operatorAvailable(sr)) ? sub : '';
    }
    return routeAbsenceFor(id) ? '' : id;
  }
  if (kind === 'pool') {
    const pool = (ticketPools || []).find(function (p) { return p.id === id; });
    return pool ? routePoolPick(pool, advance) : '';
  }
  return ''; /*v2.33-ROUTE: مقصد «اداره» مسئول مشخصی ندارد — به مرحله بعد می‌رود*/
}
// چرخش گروه پوشش با جایگزینی غایب (بدون تکرار).
// Rotates a coverage pool, substituting absent members (deduped).
function routePoolPick(pool, advance) {
  if (!pool) return '';
  let expanded = [];
  (pool.memberIds || []).forEach(function (id) {
    const sub = routeSubstituteFor(id);
    const pick = sub || id;
    if (expanded.indexOf(pick) < 0) expanded.push(pick);
  });
  expanded = expanded.filter(function (id) {
    const r = (admin.roster || []).find(function (x) { return x.id === id; });
    return r && operatorAvailable(r);
  });
  if (!expanded.length) return '';
  stats.rrPool = stats.rrPool || {};
  const key = 'pool:' + pool.id;
  const last = stats.rrPool[key] || '';
  const idx = expanded.indexOf(last);
  const next = expanded[(idx + 1) % expanded.length];
  if (advance) stats.rrPool[key] = next;
  return next;
}
// چرخشی قدیمی با جایگزینی غایب (ticketRRPick دست نمی‌خورد — v228).
// Legacy round-robin with absence substitution (ticketRRPick untouched — v228).
function routeLegacyRR(unit, advance) {
  const elig = admin.roster.filter(function (r) {
    const role = roleById(r.roleId || 'role-op');
    if (!role || role.level !== 'op') return false;
    if ((r.roleId || '') === 'role-guest') return false;
    if (!operatorAvailable(r)) return false;
    const sc = r.scopes || [];
    return !sc.length || !unit || sc.indexOf(unit) >= 0;
  }).sort(function (a, b) { return a.id.localeCompare(b.id); });
  let expanded = [];
  elig.forEach(function (r) {
    const sub = routeSubstituteFor(r.id);
    const pick = sub || r.id;
    if (expanded.indexOf(pick) < 0) expanded.push(pick);
  });
  expanded = expanded.filter(function (id) {
    const r = (admin.roster || []).find(function (x) { return x.id === id; });
    return r && operatorAvailable(r);
  });
  if (!expanded.length) return '';
  stats.rrPointer = stats.rrPointer || {};
  const key = unit || '—';
  const last = stats.rrPointer[key] || '';
  const idx = expanded.indexOf(last);
  const next = expanded[(idx + 1) % expanded.length];
  if (advance) stats.rrPointer[key] = next;
  return next;
}
// مسیریابی تیکت: موضوع → قانون عمومی → دسته → مکان (گروه/چرخشی) → صف سرپرست.
// Routes a ticket: topic -> general rule -> category -> location (pool/RR) -> supervisor queue.
function routeTicketFor(inp, advance) {
  inp = inp || {};
  const cat = ticketCatById(inp.categoryId || '');
  const topic = (cat && inp.topicId) ? ((cat.topics || []).find(function (x) { return x.id === inp.topicId; }) || null) : null;
  let id = '';
  if (topic && topic.ownerRule) { /* ۱) مالک موضوع */
    id = routeResolveDest(topic.ownerRule.kind, topic.ownerRule.id, advance);
    if (id) return { assigneeId: id, how: 'مالک موضوع «' + topic.name + '»' };
  }
  const subjects = []; /* ۲) قوانین ارجاع عمومی */
  if (inp.topicId) subjects.push(['topic', inp.topicId]);
  if (inp.categoryId) subjects.push(['category', inp.categoryId]);
  if (inp.serverId) subjects.push(['server', inp.serverId]);
  if (inp.systemId) subjects.push(['system', inp.systemId]);
  if (inp.projectId) subjects.push(['project', inp.projectId]);
  for (let i = 0; i < subjects.length; i++) {
    const rule = (routingRules || []).find(function (r) { return r.subjectKind === subjects[i][0] && r.subjectId === subjects[i][1]; });
    if (!rule) continue;
    id = routeResolveDest(rule.destKind, rule.destId, advance);
    if (id) return { assigneeId: id, how: 'قانون ارجاع' };
  }
  if (cat && cat.defaultAssigneeId) { /* ۳) مسئول پیش‌فرض دسته */
    id = routeResolveDest('person', cat.defaultAssigneeId, advance);
    if (id) return { assigneeId: id, how: 'قانون دسته «' + cat.name + '»' };
  }
  let rq = null; /* ۴) مکان — قانون طلایی: آخرین Office/OU درخواست‌کننده */
  if (inp.requesterId) rq = users.find(function (x) { return x.id === inp.requesterId; }) || (admin.roster || []).find(function (x) { return x.id === inp.requesterId; }) || null;
  const unit = rq ? personRoutingUnit(rq) : '';
  if (unit) {
    const pool = (ticketPools || []).find(function (p) { return (p.coverage || []).indexOf(unit) >= 0; });
    if (pool) {
      id = routePoolPick(pool, advance);
      if (id) return { assigneeId: id, how: 'گروه «' + pool.name + '» (چرخشی)' };
    }
    id = routeLegacyRR(unit, advance);
    if (id) return { assigneeId: id, how: 'چرخشی' };
  }
  return { assigneeId: '', how: 'صف سرپرست' }; /* ۵) بدون پوشش */
}
// ذخیره‌ی تیکت.
// Saves the ticket.
function saveTicket() {""",
)

# ---- 5) saveTicket: read topic, route automatically, log the route. ----
rep(
    "  const assigneeSel = document.getElementById('tAssignee').value;\n",
    "",
)
rep(
    "  const categoryId = document.getElementById('tCategory').value;\n",
    "  const categoryId = document.getElementById('tCategory').value;\n"
    "  const topicId = (document.getElementById('tTopic') || {}).value || ''; /*v2.33-CATS*/\n",
)
rep(
    """  const rq = users.find(x => x.id === requesterId);
  const unit = personRoutingUnit(rq); /*v2.28-AD-UPDATE-TICKET: route by the latest Office/OU, never the stale stored unit*/
  let assigneeId = assigneeSel;
  let how = 'دستی';
  if (!assigneeId && cat && cat.defaultAssigneeId) { assigneeId = cat.defaultAssigneeId; how = 'قانون دسته'; }
  if (!assigneeId) { const rr = ticketRRPick(unit); if (rr) { assigneeId = rr; how = 'چرخشی'; } }
  const t = normalizeTicket({ code: ticketCodeNext(), title, desc, type, categoryId, priority, requesterId, assetRef, accessKey, serverId, assigneeId, status: assigneeId ? 'open' : 'new' });""",
    """  const rq = users.find(x => x.id === requesterId);
  const unit = personRoutingUnit(rq); /*v2.28-AD-UPDATE-TICKET: route by the latest Office/OU, never the stale stored unit*/
  const route = routeTicketFor({ categoryId, topicId, requesterId, serverId }, true); /*v2.33-ROUTE: مسیریابی خودکار — مقصد دستی از فرم برداشته شد*/
  const assigneeId = route.assigneeId;
  const how = route.how;
  const t = normalizeTicket({ code: ticketCodeNext(), title, desc, type, categoryId, topicId, priority, requesterId, assetRef, accessKey, serverId, assigneeId, status: assigneeId ? 'open' : 'new', routingLog: [{ ts: new Date().toISOString(), actor: historyActor(), how: how, assigneeId: assigneeId }] });""",
)

# ---- 6) inScopeTicket: role-topic sees only its own tickets (like net/sw). ----
rep(
    "  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw') return t.assigneeId === (admin.accountId || '');",
    "  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw' || admin.roleId === 'role-topic') return t.assigneeId === (admin.accountId || ''); /*v2.33-ROUTE: مسئول موضوع فقط تیکت‌های خودش*/",
)

# ---- 7) MSG_ROLE_FA: display name for role-topic. ----
rep(
    "const MSG_ROLE_FA = { 'role-op': 'راهبر', 'role-net': 'کارشناس شبکه و سخت‌افزار', 'role-sw': 'کارشناس نرم‌افزار', 'role-sup': 'سرپرست', 'role-admin': 'مدیر' };",
    "const MSG_ROLE_FA = { 'role-op': 'راهبر', 'role-net': 'کارشناس شبکه و سخت‌افزار', 'role-sw': 'کارشناس نرم‌افزار', 'role-topic': 'مسئول موضوع', 'role-sup': 'سرپرست', 'role-admin': 'مدیر' }; /*v2.33-ROUTE: role-topic*/",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
print('patch_v233_tpl_routing OK (marker v2.33-TPL-ROUTE)')
