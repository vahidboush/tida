# -*- coding: utf-8 -*-
"""v2.36 — پچ قالب: ثبت سه کالکشن تازه (mapPositions / sysRefLists / topoPrefs).

لنگرمحور + idempotent + fail-loud؛ مارکرها: v2.36-TOPOMAP / v2.36-SYSID / v2.36-TOPOVIEW.
اجرا:  python3 patch_v236_tpl_colls.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'

def rep(path, old, new):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    if t.count(old) != 1:
        raise SystemExit('FAIL %s: anchor count %d != 1: %r' % (path.name, t.count(old), old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1

def main():
    n = 0
    # ---- V2_COLLS: accessor هر سه کالکشن ----
    n += rep(T,
        "  absences:        { get: function () { return absences; },      set: function (v) { absences = v; } }, /*v2.33-ROUTE: غیبت‌ها و جایگزین*/",
        "  absences:        { get: function () { return absences; },      set: function (v) { absences = v; } }, /*v2.33-ROUTE: غیبت‌ها و جایگزین*/\n"
        "  mapPositions:    { get: function () { return mapPositions; },  set: function (v) { mapPositions = (v || []).map(normalizeMapPosition); } }, /*v2.36-TOPOMAP: جای گره‌های نقشه*/\n"
        "  sysRefLists:     { get: function () { return sysRefLists; },   set: function (v) { sysRefLists = (v || []).map(normalizeSysRefList); } }, /*v2.36-SYSID: فهرست‌های مرجع شناسنامه*/\n"
        "  topoPrefs:       { get: function () { return topoPrefs; },     set: function (v) { topoPrefs = (v || []).map(normalizeTopoPref); } }, /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر*/")
    # ---- V2_REC_COLLS: هر سه در دیف رکوردی ----
    n += rep(T,
        "'ticketPools','routingRules','absences']; /*v2.33-ROUTE*/",
        "'ticketPools','routingRules','absences','mapPositions','sysRefLists','topoPrefs']; /*v2.33-ROUTE*/ /*v2.36-TOPOMAP/SYSID/TOPOVIEW*/")
    # ---- V2_SUP_ONLY_COLLS: فقط mapPositions و sysRefLists (topoPrefs مال هر
    # کاربر است؛ گیت مالکیتش سمت سرور است — recordWriteAllowed در roles.go) ----
    n += rep(T,
        "var V2_SUP_ONLY_COLLS = ['roles', 'departments', 'employmentTypes', 'ticketCategories', 'accessTypes', 'userStatuses', 'cannedReplies']; /* v2.30-EMPTYPE */",
        "var V2_SUP_ONLY_COLLS = ['roles', 'departments', 'employmentTypes', 'ticketCategories', 'accessTypes', 'userStatuses', 'cannedReplies', 'mapPositions', 'sysRefLists']; /* v2.30-EMPTYPE */ /*v2.36-TOPOMAP/SYSID*/")
    # ---- handleStatePost: بلوک هر سه کالکشن (الگوی absences) ----
    n += rep(T,
        "    if (Array.isArray(st.absences)) { /*v2.33-ROUTE*/\n"
        "      if (st.absences.length) absences = st.absences.map(normalizeAbsence);\n"
        "      else if (st.cleared && st.cleared.absences && (!_seenClr.absences || st.cleared.absences > _seenClr.absences)) absences = [];\n"
        "    }",
        "    if (Array.isArray(st.absences)) { /*v2.33-ROUTE*/\n"
        "      if (st.absences.length) absences = st.absences.map(normalizeAbsence);\n"
        "      else if (st.cleared && st.cleared.absences && (!_seenClr.absences || st.cleared.absences > _seenClr.absences)) absences = [];\n"
        "    }\n"
        "    if (Array.isArray(st.mapPositions)) { /*v2.36-TOPOMAP*/\n"
        "      if (st.mapPositions.length) mapPositions = st.mapPositions.map(normalizeMapPosition);\n"
        "      else if (st.cleared && st.cleared.mapPositions && (!_seenClr.mapPositions || st.cleared.mapPositions > _seenClr.mapPositions)) mapPositions = [];\n"
        "    }\n"
        "    if (Array.isArray(st.sysRefLists)) { /*v2.36-SYSID*/\n"
        "      if (st.sysRefLists.length) sysRefLists = st.sysRefLists.map(normalizeSysRefList);\n"
        "      else if (st.cleared && st.cleared.sysRefLists && (!_seenClr.sysRefLists || st.cleared.sysRefLists > _seenClr.sysRefLists)) sysRefLists = [];\n"
        "    }\n"
        "    if (Array.isArray(st.topoPrefs)) { /*v2.36-TOPOVIEW*/\n"
        "      if (st.topoPrefs.length) topoPrefs = st.topoPrefs.map(normalizeTopoPref);\n"
        "      else if (st.cleared && st.cleared.topoPrefs && (!_seenClr.topoPrefs || st.cleared.topoPrefs > _seenClr.topoPrefs)) topoPrefs = [];\n"
        "    }")
    # ---- seed اولیه: serverEmpty + شرط سید + بدنه POST ----
    n += rep(T,
        "|| ((st.absences || []).length) || ((st.accessTypes || []).length)",
        "|| ((st.absences || []).length) || ((st.mapPositions || []).length) || ((st.sysRefLists || []).length) || ((st.topoPrefs || []).length) || ((st.accessTypes || []).length)")
    n += rep(T,
        "|| ticketPools.length || routingRules.length || absences.length || cannedReplies.length",
        "|| ticketPools.length || routingRules.length || absences.length || mapPositions.length || sysRefLists.length || topoPrefs.length || cannedReplies.length")
    n += rep(T,
        "baseVersion: 0, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, ticketPools, routingRules, absences, accessTypes: ACCESS_CATALOG",
        "baseVersion: 0, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, ticketPools, routingRules, absences, mapPositions, sysRefLists, topoPrefs, accessTypes: ACCESS_CATALOG")
    # ---- whole-state fallback: بدنه POST ----
    n += rep(T,
        "const body = { baseVersion: this.version, token: admin.token || undefined, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, ticketPools, routingRules, absences, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES",
        "const body = { baseVersion: this.version, token: admin.token || undefined, entries, lessons, deliveries, users, stats, history: changeLog, quizResults, bookOverrides, cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, ticketPools, routingRules, absences, mapPositions, sysRefLists, topoPrefs, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES")
    # ---- KEYهای لوکال ----
    n += rep(T,
        "const KEY_ABS = 'kb-absences-v3'; /*v2.33-ROUTE*/",
        "const KEY_ABS = 'kb-absences-v3'; /*v2.33-ROUTE*/\n"
        "const KEY_MAPPOS = 'kb-map-positions-v3'; /*v2.36-TOPOMAP*/\n"
        "const KEY_SYSREF = 'kb-sys-ref-lists-v3'; /*v2.36-SYSID*/\n"
        "const KEY_TOPOPREF = 'kb-topo-prefs-v3'; /*v2.36-TOPOVIEW*/")
    # ---- SYSREF_SEED: فهرست‌های مرجع شناسنامه (نام‌ها عین اکسل کارشناس نرم‌افزار) ----
    n += rep(T,
        "const KEY_EMT = 'kb-employment-types-v3'; /* v2.30-EMPTYPE */",
        "const KEY_EMT = 'kb-employment-types-v3'; /* v2.30-EMPTYPE */\n"
        "/*v2.36-SYSID: فهرست‌های مرجع شناسنامه سامانه — نام‌ها عین اکسل کارشناس نرم‌افزار؛\n"
        "  سرپرست از تنظیمات می‌تواند مورد تازه اضافه کند یا نام را عوض کند. */\n"
        "const SYSREF_SEED = [\n"
        "  { id: 'sr-cat-erp', list: 'category', name: 'ERP' },\n"
        "  { id: 'sr-cat-crm', list: 'category', name: 'CRM' },\n"
        "  { id: 'sr-cat-iot', list: 'category', name: 'IoT' },\n"
        "  { id: 'sr-cat-sec', list: 'category', name: 'Security' },\n"
        "  { id: 'sr-cat-bi', list: 'category', name: 'BI' },\n"
        "  { id: 'sr-cat-fin', list: 'category', name: 'مالی' },\n"
        "  { id: 'sr-cat-adm', list: 'category', name: 'اداری' },\n"
        "  { id: 'sr-cat-edu', list: 'category', name: 'آموزشی' },\n"
        "  { id: 'sr-cat-oth', list: 'category', name: 'سایر' },\n"
        "  { id: 'sr-lc-active', list: 'lifecycle', name: 'فعال' },\n"
        "  { id: 'sr-lc-legacy', list: 'lifecycle', name: 'قدیمی' },\n"
        "  { id: 'sr-lc-retired', list: 'lifecycle', name: 'خارج از سرویس' },\n"
        "  { id: 'sr-lc-dev', list: 'lifecycle', name: 'در حال توسعه' },\n"
        "  { id: 'sr-auth-ldap', list: 'auth', name: 'LDAP' },\n"
        "  { id: 'sr-auth-ad', list: 'auth', name: 'AD' },\n"
        "  { id: 'sr-auth-oauth2', list: 'auth', name: 'OAuth2' },\n"
        "  { id: 'sr-auth-local', list: 'auth', name: 'Local' },\n"
        "  { id: 'sr-auth-sso', list: 'auth', name: 'SSO' },\n"
        "  { id: 'sr-sen-pub', list: 'sensitivity', name: 'عمومی' },\n"
        "  { id: 'sr-sen-int', list: 'sensitivity', name: 'داخلی' },\n"
        "  { id: 'sr-sen-conf', list: 'sensitivity', name: 'محرمانه' },\n"
        "  { id: 'sr-sen-secret', list: 'sensitivity', name: 'سری' },\n"
        "  { id: 'sr-sla-247', list: 'sla', name: '24/7' },\n"
        "  { id: 'sr-sla-85', list: 'sla', name: '8/5' },\n"
        "  { id: 'sr-sla-none', list: 'sla', name: 'بدون پشتیبانی' }\n"
        "];")
    # ---- گلوبال‌ها (کنار absences) ----
    n += rep(T,
        "let absences = loadColl(KEY_ABS, ABSENCE_SEED).map(normalizeAbsence); /*v2.33-ROUTE*/",
        "let absences = loadColl(KEY_ABS, ABSENCE_SEED).map(normalizeAbsence); /*v2.33-ROUTE*/\n"
        "let mapPositions = loadColl(KEY_MAPPOS, []).map(normalizeMapPosition); /*v2.36-TOPOMAP: جای گره‌های نقشه روی سرور*/\n"
        "let sysRefLists = loadColl(KEY_SYSREF, SYSREF_SEED).map(normalizeSysRefList); /*v2.36-SYSID: فهرست‌های مرجع شناسنامه*/\n"
        "let topoPrefs = loadColl(KEY_TOPOPREF, []).map(normalizeTopoPref); /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر*/")
    # ---- normalizeها (پیش از normalizeEmploymentType) ----
    n += rep(T,
        "function normalizeEmploymentType(t) {",
        "/* نرمال‌سازی جای یک گره روی نقشه — مختصات عددی، خارج از بوم صفر می‌شود. */\n"
        "function normalizeMapPosition(p) {\n"
        "  p = p || {};\n"
        "  const x = Math.max(0, Math.round(Number(p.x) || 0));\n"
        "  const y = Math.max(0, Math.round(Number(p.y) || 0));\n"
        "  return { id: String(p.id || '').trim(), x: x, y: y };\n"
        "}\n"
        "/* نرمال‌سازی یک ردیف فهرست مرجع شناسنامه — list فقط یکی از پنج فهرست است. */\n"
        "function normalizeSysRefList(r) {\n"
        "  r = r || {};\n"
        "  const list = ['category', 'lifecycle', 'auth', 'sensitivity', 'sla'].indexOf(String(r.list || '')) >= 0 ? String(r.list) : 'category';\n"
        "  return { id: String(r.id || '').trim() || ('sr-' + Date.now().toString(36)), list: list, name: String(r.name || '').trim() || 'نامشخص' };\n"
        "}\n"
        "/* نرمال‌سازی رکورد نمای بوم/ذهن — view فقط 'canvas' یا 'mind' است. */\n"
        "function normalizeTopoPref(p) {\n"
        "  p = p || {};\n"
        "  return { id: String(p.id || '').trim(), view: (p.view === 'mind' ? 'mind' : 'canvas') };\n"
        "}\n"
        "function normalizeEmploymentType(t) {")
    print('patch_v236_tpl_colls: %d OK' % n)
    return 0

if __name__ == '__main__':
    sys.exit(main())
