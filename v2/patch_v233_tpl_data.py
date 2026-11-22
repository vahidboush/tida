#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v2.33 template patch — part 1: data layer (collections, seeds, normalize).
Idempotent, anchor-based, fail-loud. Marker: v2.33-TPL-DATA.
Run: python3 patch_v233_tpl_data.py  (from ~/workspace/kb-app/v2)
"""
import re, sys

P = 'work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s
FAILED = []


def rep(anchor, new, must=True, count=1):
    global s
    if new in s:
        print('SKIP (already applied): ' + anchor[:60].replace('\n', ' '))
        return
    if s.count(anchor) != count:
        FAILED.append('anchor not found x%d: %r' % (count, anchor[:80]))
        return
    s = s.replace(anchor, new, count)
    print('OK: ' + anchor[:60].replace('\n', ' '))


# ---- 1) V2_COLLS: three new collection accessors. ----
rep(
    "  ticketCategories:{ get: function () { return ticketCats; },    set: function (v) { ticketCats = v; } },\n",
    "  ticketCategories:{ get: function () { return ticketCats; },    set: function (v) { ticketCats = v; } },\n"
    "  ticketPools:     { get: function () { return ticketPools; },   set: function (v) { ticketPools = v; } }, /*v2.33-ROUTE: گروه‌های پوشش*/\n"
    "  routingRules:    { get: function () { return routingRules; },  set: function (v) { routingRules = v; } }, /*v2.33-ROUTE: قوانین ارجاع عمومی*/\n"
    "  absences:        { get: function () { return absences; },      set: function (v) { absences = v; } }, /*v2.33-ROUTE: غیبت‌ها و جایگزین*/\n",
)

# ---- 2) V2_REC_COLLS: per-record sync for the three collections. ----
rep(
    "'cannedReplies','loginLog','accessReviews','trash'];",
    "'cannedReplies','loginLog','accessReviews','trash','ticketPools','routingRules','absences']; /*v2.33-ROUTE*/",
)

# ---- 3) v2LocalFp: include the new collections in the fingerprint. ----
rep(
    "posts, roles, departments, ticketCats, cannedReplies, accessReviews, trash, projects, tasks, taskTemplates, changeLog,",
    "posts, roles, departments, ticketCats, ticketPools, routingRules, absences, cannedReplies, accessReviews, trash, projects, tasks, taskTemplates, changeLog,",
)

# ---- 4) whole-state POST bodies (seed + save): carry the three collections. ----
rep(
    "ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG,",
    "ticketCategories: ticketCats, ticketPools, routingRules, absences, accessTypes: ACCESS_CATALOG,",
    count=4,
)

# ---- 4b) JSON import: the three collections merge by id like the rest. ----
rep(
    '    _imp.ticketCats = _impColl(Array.isArray(d) ? [] : (d.ticketCategories || []), ticketCats, x => x.id, normalizeTicketCat, "دسته تیکت");',
    '    _imp.ticketCats = _impColl(Array.isArray(d) ? [] : (d.ticketCategories || []), ticketCats, x => x.id, normalizeTicketCat, "دسته تیکت");\n'
    '    _imp.ticketPools = _impColl(Array.isArray(d) ? [] : (d.ticketPools || []), ticketPools, x => x.id, normalizeTicketPool, "گروه پوشش"); /*v2.33-ROUTE*/\n'
    '    _imp.routingRules = _impColl(Array.isArray(d) ? [] : (d.routingRules || []), routingRules, x => x.id, normalizeRoutingRule, "قانون ارجاع"); /*v2.33-ROUTE*/\n'
    '    _imp.absences = _impColl(Array.isArray(d) ? [] : (d.absences || []), absences, x => x.id, normalizeAbsence, "غیبت"); /*v2.33-ROUTE*/',
)

# ---- 5) serverEmpty + seed-check: the new collections count as data. ----
rep(
    "|| ((st.ticketCategories || []).length) || ((st.accessTypes || []).length)",
    "|| ((st.ticketCategories || []).length) || ((st.ticketPools || []).length) || ((st.routingRules || []).length) || ((st.absences || []).length) || ((st.accessTypes || []).length)",
)
rep(
    "posts.length || roles.length || ticketCats.length || cannedReplies.length",
    "posts.length || roles.length || ticketCats.length || ticketPools.length || routingRules.length || absences.length || cannedReplies.length",
)

# ---- 6) _applyState: apply the three collections from the server. ----
rep(
    """    if (Array.isArray(st.ticketCategories)) {
      if (st.ticketCategories.length) ticketCats = st.ticketCategories.map(normalizeTicketCat);
      else if (st.cleared && st.cleared.ticketCategories && (!_seenClr.ticketCategories || st.cleared.ticketCategories > _seenClr.ticketCategories)) ticketCats = [];
    }
""",
    """    if (Array.isArray(st.ticketCategories)) {
      if (st.ticketCategories.length) ticketCats = st.ticketCategories.map(normalizeTicketCat);
      else if (st.cleared && st.cleared.ticketCategories && (!_seenClr.ticketCategories || st.cleared.ticketCategories > _seenClr.ticketCategories)) ticketCats = [];
    }
    if (Array.isArray(st.ticketPools)) { /*v2.33-ROUTE*/
      if (st.ticketPools.length) ticketPools = st.ticketPools.map(normalizeTicketPool);
      else if (st.cleared && st.cleared.ticketPools && (!_seenClr.ticketPools || st.cleared.ticketPools > _seenClr.ticketPools)) ticketPools = [];
    }
    if (Array.isArray(st.routingRules)) { /*v2.33-ROUTE*/
      if (st.routingRules.length) routingRules = st.routingRules.map(normalizeRoutingRule);
      else if (st.cleared && st.cleared.routingRules && (!_seenClr.routingRules || st.cleared.routingRules > _seenClr.routingRules)) routingRules = [];
    }
    if (Array.isArray(st.absences)) { /*v2.33-ROUTE*/
      if (st.absences.length) absences = st.absences.map(normalizeAbsence);
      else if (st.cleared && st.cleared.absences && (!_seenClr.absences || st.cleared.absences > _seenClr.absences)) absences = [];
    }
""",
)

# ---- 7) ROLE_SEED: role-topic (مسئول موضوع، بیرون سازمان فناوری). ----
rep(
    "  { id: 'role-op', name: 'راهبر', level: 'op', caps: ['addEdit', 'tickets', 'servers'] },\n",
    "  { id: 'role-op', name: 'راهبر', level: 'op', caps: ['addEdit', 'tickets', 'servers'] },\n"
    "  { id: 'role-topic', name: 'مسئول موضوع', level: 'op', caps: ['tickets'] }, /*v2.33-ROUTE: مالک موضوع بیرون سازمان فناوری (امور اداری/آموزش) — فقط تیکت‌های خودش*/\n",
)

# ---- 8) TICKET_CAT_SEED: 9 categories with topics (doc ticket-categories-v2.33). ----
rep(
    """const TICKET_CAT_SEED = [
  { id: 'tc-hw', name: 'سخت‌افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: true },
  { id: 'tc-sw', name: 'نرم‌افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false },
  { id: 'tc-net', name: 'شبکه', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false },
  { id: 'tc-sys', name: 'سامانه‌های شهرداری', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false },
  { id: 'tc-acc', name: 'دسترسی', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false },
  { id: 'tc-sec', name: 'امنیت', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false }
];""",
    """/*v2.33-CATS: ۹ دسته + موضوع‌ها (سند ticket-categories-v2.33-fa.md)؛
  ownerRule خالی = مالک پیش‌فرض دسته؛ مالک واقعی (امور اداری/آموزش) را سرپرست در تنظیمات می‌گذارد — هیچ اسم فرضی سید نمی‌شود. */
const TICKET_CAT_SEED = [
  { id: 'tc-hw', name: 'سخت‌افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: true, topics: [
    { id: 'tc-hw-1', name: 'کامپیوتر رومیزی روشن نمی‌شود / خراب است' },
    { id: 'tc-hw-2', name: 'لپ‌تاپ (خرابی / روشن نشدن)' },
    { id: 'tc-hw-3', name: 'مانیتور / نمایشگر' },
    { id: 'tc-hw-4', name: 'پرینتر و اسکنر' },
    { id: 'tc-hw-5', name: 'کیبورد، ماوس و تجهیزات جانبی' },
    { id: 'tc-hw-6', name: 'خرابی قطعه (هارد، رم، پاور و…)' },
    { id: 'tc-hw-7', name: 'ارتقا / تعویض قطعه' } ] },
  { id: 'tc-sw', name: 'نرم‌افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-sw-1', name: 'نصب نرم‌افزار تازه' },
    { id: 'tc-sw-2', name: 'خطا / بسته‌شدن نرم‌افزار' },
    { id: 'tc-sw-3', name: 'به‌روزرسانی نرم‌افزار' },
    { id: 'tc-sw-4', name: 'مشکل لایسنس / فعال‌سازی' } ] },
  { id: 'tc-net', name: 'شبکه و اینترنت', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-net-1', name: 'قطعی شبکه / اینترنت' },
    { id: 'tc-net-2', name: 'کندی اینترنت' },
    { id: 'tc-net-3', name: 'وای‌فای' },
    { id: 'tc-net-4', name: 'کابل / پریز شبکه' },
    { id: 'tc-net-5', name: 'VPN (دورکاری)' },
    { id: 'tc-net-6', name: 'مشکل IP / DNS' } ] },
  { id: 'tc-sys', name: 'سامانه‌های شهرداری', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-sys-1', name: 'سامان‌شهر' },
    { id: 'tc-sys-2', name: 'اتوماسیون اداری' },
    { id: 'tc-sys-3', name: 'مارلیک / شهرآذین (شهرسازی)' },
    { id: 'tc-sys-4', name: 'سبا' },
    { id: 'tc-sys-5', name: 'املاک و مستغلات' },
    { id: 'tc-sys-6', name: 'راهکاران' },
    { id: 'tc-sys-7', name: 'سامانه آموزش' },
    { id: 'tc-sys-8', name: 'سایر سامانه‌های تخصصی واحد' } ] },
  { id: 'tc-acc', name: 'حساب کاربری و دسترسی', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-acc-1', name: 'ساخت حساب کاربری تازه' },
    { id: 'tc-acc-2', name: 'فراموشی / ریست رمز عبور' },
    { id: 'tc-acc-3', name: 'قفل‌شدن حساب' },
    { id: 'tc-acc-4', name: 'دسترسی به سامانه / پوشه اشتراکی' },
    { id: 'tc-acc-5', name: 'تغییر سطح دسترسی' },
    { id: 'tc-acc-6', name: 'تراست مک‌آدرس دستگاه' } ] },
  { id: 'tc-sec', name: 'امنیت اطلاعات', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-sec-1', name: 'ویروس / بدافزار' },
    { id: 'tc-sec-2', name: 'ایمیل مشکوک / فیشینگ' },
    { id: 'tc-sec-3', name: 'نشت یا دسترسی غیرمجاز' },
    { id: 'tc-sec-4', name: 'چرخش رمزهای مشترک واحد' } ] },
  { id: 'tc-com', name: 'ارتباطات', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-com-1', name: 'ایمیل سازمانی (ارسال / دریافت نمی‌شود)' },
    { id: 'tc-com-2', name: 'تلفن داخلی / وویپ' },
    { id: 'tc-com-3', name: 'کارت ساعت — چهره / اثر انگشت / کارت' } ] },
  { id: 'tc-edu', name: 'آموزش', slaFirstH: 8, slaResolveH: 72, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-edu-1', name: 'درخواست آموزش کار با سامانه' },
    { id: 'tc-edu-2', name: 'درخواست راهنمای کاربری / مستندات' },
    { id: 'tc-edu-3', name: 'آموزش گروهی / کارگاه' } ] },
  { id: 'tc-req', name: 'درخواست خدمات', slaFirstH: 4, slaResolveH: 48, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-req-1', name: 'تحویل تجهیزات تازه' },
    { id: 'tc-req-2', name: 'جابه‌جایی سیستم / میز کار' },
    { id: 'tc-req-3', name: 'نصب سیستم تازه' },
    { id: 'tc-req-4', name: 'درخواست خرید / قطعه' },
    { id: 'tc-req-5', name: 'سایر درخواست‌ها' } ] }
];""",
)

# ---- 9) Seeds for the new collections + localStorage keys. ----
rep(
    "const KEY_TCAT = 'kb-ticket-cats-v3';",
    "const KEY_TCAT = 'kb-ticket-cats-v3';\n"
    "const KEY_TPOOL = 'kb-ticket-pools-v3'; /*v2.33-ROUTE*/\n"
    "const KEY_RRULE = 'kb-routing-rules-v3'; /*v2.33-ROUTE*/\n"
    "const KEY_ABS = 'kb-absences-v3'; /*v2.33-ROUTE*/",
)
rep(
    "const ACCESS_SEED = [",
    """/*v2.33-ROUTE: سید گروه‌های پوشش — فقط ساختار؛ اعضا خالی می‌مانند و سرپرست در تنظیمات پر می‌کند. */
const TICKET_POOL_SEED = [
  { id: 'pool-center', name: 'شهرداری مرکز', memberIds: [], coverage: ['شهرداری مرکز'] },
  { id: 'pool-r2', name: 'منطقه ۲', memberIds: [], coverage: ['منطقه ۲', 'منطقه ۳', 'معاونت زیربنایی', 'مرکز پایش'] }
];
const ROUTING_RULE_SEED = []; /*v2.33-ROUTE: قانون عمومی موضوع → مقصد را سرپرست می‌سازد (مثل سامان‌شهر) */
const ABSENCE_SEED = [];
const ACCESS_SEED = [""",
)

# ---- 10) Globals + one-time category migration (old installs: 6 cats, no topics). ----
rep(
    "let ticketCats = loadColl(KEY_TCAT, TICKET_CAT_SEED);",
    """let ticketCats = loadColl(KEY_TCAT, TICKET_CAT_SEED);
let ticketPools = loadColl(KEY_TPOOL, TICKET_POOL_SEED).map(normalizeTicketPool); /*v2.33-ROUTE*/
let routingRules = loadColl(KEY_RRULE, ROUTING_RULE_SEED).map(normalizeRoutingRule); /*v2.33-ROUTE*/
let absences = loadColl(KEY_ABS, ABSENCE_SEED).map(normalizeAbsence); /*v2.33-ROUTE*/
/*v2.33-CATS-MIG: نصب‌های قدیمی ۶ دسته بدون موضوع دارند — یک‌بار: دسته‌های سیدِ جاافتاده اضافه و موضوع‌های سید به دسته‌هایی که موضوع ندارند داده می‌شوند. نام دسته را دست نمی‌زنیم (سرپرست ممکن است عوض کرده باشد). */
try {
  if (!localStorage.getItem('kb-seed-mig-v2.33-cats')) {
    var _migChanged = false;
    TICKET_CAT_SEED.forEach(function (sc) {
      var ex = ticketCats.find(function (c) { return c.id === sc.id; });
      if (!ex) { ticketCats.push(JSON.parse(JSON.stringify(sc))); _migChanged = true; }
      else if (!Array.isArray(ex.topics) || !ex.topics.length) { ex.topics = JSON.parse(JSON.stringify(sc.topics || [])); _migChanged = true; }
    });
    if (_migChanged) saveColl(KEY_TCAT, ticketCats);
    localStorage.setItem('kb-seed-mig-v2.33-cats', '1');
  }
} catch (e) {}""",
)

# ---- 11) normalizeTicket: topicId + routingLog. ----
rep(
    "  t.categoryId = t.categoryId || '';\n",
    "  t.categoryId = t.categoryId || '';\n"
    "  t.topicId = t.topicId || ''; /*v2.33-CATS: موضوع تیکت (اختیاری — تیکت قدیمی بدون موضوع سالم می‌ماند)*/\n"
    "  t.routingLog = Array.isArray(t.routingLog) ? t.routingLog : []; /*v2.33-ROUTE: چرا به کی رفت*/\n",
)

# ---- 12) normalizeTicketCat: normalize topics + ownerRule. ----
rep(
    """  c.defaultAssigneeId = c.defaultAssigneeId || '';
  c.requiresAsset = !!c.requiresAsset;
  return c;
}""",
    """  c.defaultAssigneeId = c.defaultAssigneeId || '';
  c.requiresAsset = !!c.requiresAsset;
  c.topics = Array.isArray(c.topics) ? c.topics.filter(function (t) { return t && typeof t === 'object' && t.id && t.name; }).map(function (t) {
    var o = t.ownerRule && typeof t.ownerRule === 'object' ? t.ownerRule : null;
    return { id: String(t.id), name: String(t.name), ownerRule: (o && ['person', 'pool', 'dept'].indexOf(o.kind) >= 0 && o.id) ? { kind: o.kind, id: String(o.id) } : null };
  }) : [];
  return c;
}""",
)

# ---- 13) New normalizers: pool / rule / absence (after normalizeTicketCat). ----
rep(
    """// نرمال‌سازی پیام آماده.
// Normalizes a canned message.""",
    """// نرمال‌سازی گروه پوشش تیکت.
// Normalizes a ticket coverage pool.
function normalizeTicketPool(p) {
  if (!p || typeof p !== 'object') return p;
  p.id = p.id || ('POOL' + Date.now().toString(36));
  p.name = p.name || '';
  p.memberIds = Array.isArray(p.memberIds) ? p.memberIds.filter(function (x) { return typeof x === 'string' && x; }) : [];
  p.coverage = Array.isArray(p.coverage) ? p.coverage.filter(function (x) { return typeof x === 'string' && x; }) : [];
  return p;
}
// نرمال‌سازی قانون ارجاع عمومی.
// Normalizes a general routing rule.
function normalizeRoutingRule(r) {
  if (!r || typeof r !== 'object') return r;
  r.id = r.id || ('RR' + Date.now().toString(36));
  r.subjectKind = ['category', 'topic', 'project', 'server', 'system'].indexOf(r.subjectKind) >= 0 ? r.subjectKind : 'topic';
  r.subjectId = r.subjectId || '';
  r.destKind = ['person', 'pool', 'dept'].indexOf(r.destKind) >= 0 ? r.destKind : 'person';
  r.destId = r.destId || '';
  return r;
}
// نرمال‌سازی غیبت با جایگزین.
// Normalizes an absence with a substitute.
function normalizeAbsence(a) {
  if (!a || typeof a !== 'object') return a;
  a.id = a.id || ('AB' + Date.now().toString(36));
  a.personId = a.personId || '';
  a.kind = a.kind || 'مرخصی';
  a.from = a.from || '';
  a.to = a.to || '';
  a.substituteId = a.substituteId || '';
  return a;
}
// نرمال‌سازی پیام آماده.
// Normalizes a canned message.""",
)

# ---- 14) normalizeUser: new AD fields + mobilePersonal + write-back stamp. ----
rep(
    "  u.email = u.email || ''; /* v2.32-ADFIELDS (item 44): AD mail */\n",
    "  u.email = u.email || ''; /* v2.32-ADFIELDS (item 44): AD mail */\n"
    "  u.mobile = u.mobile || ''; /*v2.33-ADFIELDS: موبایل سازمانی (AD mobile) — در دفترچه عمومی دیده می‌شود*/\n"
    "  u.mobilePersonal = u.mobilePersonal || ''; /*v2.33-ADFIELDS: موبایل شخصی — فقط-سامانه، فقط بعد از ورود*/\n"
    "  u.ipPhone = u.ipPhone || ''; /*v2.33-ADFIELDS: تلفن وویپ*/\n"
    "  u.employeeID = u.employeeID || ''; /*v2.33-ADFIELDS: کد پرسنلی*/\n"
    "  u.displayName = u.displayName || ''; /*v2.33-ADFIELDS: نام نمایشی*/\n"
    "  u.description = u.description || ''; /*v2.33-ADFIELDS: توضیحات*/\n"
    "  u.userPrincipalName = u.userPrincipalName || ''; /*v2.33-ADFIELDS: نام کاربری کامل*/\n"
    "  u.manager = u.manager || ''; /*v2.33-ADFIELDS: مدیر مستقیم (نام نمایشی، نه DN)*/\n"
    "  u.memberOf = Array.isArray(u.memberOf) ? u.memberOf.filter(function (x) { return typeof x === 'string' && x; }) : []; /*v2.33-ADFIELDS: گروه‌های AD*/\n"
    "  u.company = u.company || ''; /*v2.33-ADFIELDS: شرکت/سازمان*/\n"
    "  u.division = u.division || ''; /*v2.33-ADFIELDS: بخش*/\n"
    "  u.whenCreated = u.whenCreated || ''; /*v2.33-ADFIELDS: تاریخ ساخت در AD (فقط نمایشی)*/\n"
    "  u.lastLogon = u.lastLogon || ''; /*v2.33-ADFIELDS: آخرین ورود به AD (فقط نمایشی)*/\n"
    "  u.adWriteBackAt = (u.adWriteBackAt && typeof u.adWriteBackAt === 'object') ? u.adWriteBackAt : {}; /*v2.33-WRITEBACK: مهر زمانی نوشتن دستی هر فیلد در AD*/\n",
)

if FAILED:
    print('FAILED:')
    for f in FAILED:
        print(' - ' + f)
    sys.exit(1)
if s != orig:
    open(P, 'w', encoding='utf-8').write(s)
print('patch_v233_tpl_data OK (marker v2.33-TPL-DATA)')
