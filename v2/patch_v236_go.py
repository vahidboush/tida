#!/usr/bin/env python3
# patch_v236_go.py — v2.36 Go: دو کالکشن تازه + بامپ نسخه.
#   mapPositions: جای گره‌های نقشه روی سرور (فقط-سرپرست نوشتن).
#   sysRefLists: فهرست‌های مرجع شناسنامه سامانه (دسته‌بندی/چرخه حیات/
#     احراز هویت/حساسیت/SLA — فقط-سرپرست نوشتن).
# + بامپ appVersion 2.35 -> 2.36.
# Idempotent + fail-loud (الگوی patch_v235.py). مارکر: v2.36-GO.
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/
W = ROOT / 'work'


def rep(path, old, new):
    p = path if isinstance(path, Path) else ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {p.name}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {p.name}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {p.name}: {old[:70]!r} -> ...')
    return 1


def rep_first_after(path, start_marker, old, new):
    """جایگذاری اولین old بعد از start_marker (برای دو استراکت هم‌شکل
    State و stateRequest که لنگر یکسان دارند)."""
    p = path if isinstance(path, Path) else ROOT / path
    t = p.read_text(encoding='utf-8')
    si = t.find(start_marker)
    if si < 0:
        print(f'FAIL {p.name}: start marker not found: {start_marker[:60]!r}')
        sys.exit(1)
    # idempotency فقط در بازه بعد از start_marker سنجیده می‌شود — چون
    # همان new در استراکت دیگر هم می‌آید (State و stateRequest هم‌شکل‌اند).
    if new in t[si:]:
        print(f'skip {p.name}: already applied (after {start_marker[:30]!r})')
        return 0
    oi = t.find(old, si)
    if oi < 0:
        print(f'FAIL {p.name}: anchor not found after start: {old[:80]!r}')
        sys.exit(1)
    p.write_text(t[:oi] + new + t[oi + len(old):], encoding='utf-8')
    print(f'OK {p.name} (after {start_marker[:30]!r}): {old[:60]!r} -> ...')
    return 1


n = 0

# ---- بامپ نسخه ----
n += rep(W / 'main.go', 'const appVersion = "2.35" /*v2.35*/',
         'const appVersion = "2.36" /*v2.36*/')

# ---- main.go: فیلدهای State و stateRequest ----
ABS = '\tAbsences         []json.RawMessage `json:"absences"`     /*v2.33-ROUTE: غیبت + جایگزین*/'
NEW_FIELDS = (ABS + '\n'
              '\tMapPositions     []json.RawMessage `json:"mapPositions"` /*v2.36-TOPOMAP: جای گره‌های نقشه سامانه روی سرور (فقط-سرپرست نوشتن)*/\n'
              '\tSysRefLists      []json.RawMessage `json:"sysRefLists"`  /*v2.36-SYSID: فهرست‌های مرجع شناسنامه سامانه (فقط-سرپرست نوشتن)*/')
n += rep_first_after(W / 'main.go', 'type State struct {', ABS, NEW_FIELDS)
n += rep_first_after(W / 'main.go', 'type stateRequest struct {', ABS, NEW_FIELDS)
# v2.36-TOPOVIEW: رکورد نمای بوم/ذهن هر کاربر — بعد از SysRefLists می‌آید
# (NEW_FIELDS بالا را نمی‌شود دوباره جایگذاری کرد چون ABS حالا دنباله‌اش
# همان فیلدهای تازه است؛ لنگر خط SysRefLists است).
SYSREF_LINE = '\tSysRefLists      []json.RawMessage `json:"sysRefLists"`  /*v2.36-SYSID: فهرست‌های مرجع شناسنامه سامانه (فقط-سرپرست نوشتن)*/'
n += rep_first_after(W / 'main.go', 'type State struct {', SYSREF_LINE,
                     SYSREF_LINE + '\n\tTopoPrefs        []json.RawMessage `json:"topoPrefs"`    /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر جدا (رکورد topoview:<accountId>)*/')
n += rep_first_after(W / 'main.go', 'type stateRequest struct {', SYSREF_LINE,
                     SYSREF_LINE + '\n\tTopoPrefs        []json.RawMessage `json:"topoPrefs"`    /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر جدا (رکورد topoview:<accountId>)*/')

# ---- main.go: handleStatePost — orEmpty + انتساب ----
# (توجه: درج topoPrefs جدا از درج mapPositions/sysRefLists است؛ لنگرش خط
# SysRefListsِ درج‌شده است — نه گسترش newِ rep قبلی — تا re-run دوباره
# خط‌های قبلی را تکثیر نکند؛ تله idempotency پچ Go ‏v2.36.)
n += rep(W / 'main.go',
         '\treq.Absences = orEmpty(req.Absences)',
         '\treq.Absences = orEmpty(req.Absences)\n'
         '\treq.MapPositions = orEmpty(req.MapPositions) /* v2.36-TOPOMAP */\n'
         '\treq.SysRefLists = orEmpty(req.SysRefLists) /* v2.36-SYSID */')
n += rep(W / 'main.go',
         '\ts.state.Absences = req.Absences',
         '\ts.state.Absences = req.Absences\n'
         '\ts.state.MapPositions = req.MapPositions /* v2.36-TOPOMAP */\n'
         '\ts.state.SysRefLists = req.SysRefLists /* v2.36-SYSID */')
n += rep(W / 'main.go',
         '\treq.SysRefLists = orEmpty(req.SysRefLists) /* v2.36-SYSID */',
         '\treq.SysRefLists = orEmpty(req.SysRefLists) /* v2.36-SYSID */\n'
         '\treq.TopoPrefs = orEmpty(req.TopoPrefs) /* v2.36-TOPOVIEW */')
n += rep(W / 'main.go',
         '\ts.state.SysRefLists = req.SysRefLists /* v2.36-SYSID */',
         '\ts.state.SysRefLists = req.SysRefLists /* v2.36-SYSID */\n'
         '\ts.state.TopoPrefs = req.TopoPrefs /* v2.36-TOPOVIEW */')

# ---- store.go: recordCollections + stateRecordLists + setStateRecordLists ----
n += rep(W / 'store.go',
         '\t"ticketPools", "routingRules", "absences", /*v2.33-ROUTE */',
         '\t"ticketPools", "routingRules", "absences", /*v2.33-ROUTE */\n'
         '\t"mapPositions", "sysRefLists", /*v2.36-TOPOMAP/SYSID */')
n += rep(W / 'store.go',
         '\t\t"ticketPools":     st.TicketPools, "routingRules": st.RoutingRules, "absences": st.Absences, /*v2.33-ROUTE */',
         '\t\t"ticketPools":     st.TicketPools, "routingRules": st.RoutingRules, "absences": st.Absences, /*v2.33-ROUTE */\n'
         '\t\t"mapPositions":    st.MapPositions, "sysRefLists": st.SysRefLists, /*v2.36-TOPOMAP/SYSID */')
n += rep(W / 'store.go',
         '\tst.Absences = lists["absences"]',
         '\tst.Absences = lists["absences"]\n'
         '\tst.MapPositions = lists["mapPositions"] /*v2.36-TOPOMAP*/\n'
         '\tst.SysRefLists = lists["sysRefLists"] /*v2.36-SYSID*/')
# v2.36-TOPOVIEW: درج جدا با لنگر خط‌های درج‌شده (تله idempotency — مثل main.go).
n += rep(W / 'store.go',
         '\t"mapPositions", "sysRefLists", /*v2.36-TOPOMAP/SYSID */',
         '\t"mapPositions", "sysRefLists", /*v2.36-TOPOMAP/SYSID */\n'
         '\t"topoPrefs", /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر */')
n += rep(W / 'store.go',
         '\t\t"mapPositions":    st.MapPositions, "sysRefLists": st.SysRefLists, /*v2.36-TOPOMAP/SYSID */',
         '\t\t"mapPositions":    st.MapPositions, "sysRefLists": st.SysRefLists, /*v2.36-TOPOMAP/SYSID */\n'
         '\t\t"topoPrefs":       st.TopoPrefs, /*v2.36-TOPOVIEW */')
n += rep(W / 'store.go',
         '\tst.SysRefLists = lists["sysRefLists"] /*v2.36-SYSID*/',
         '\tst.SysRefLists = lists["sysRefLists"] /*v2.36-SYSID*/\n'
         '\tst.TopoPrefs = lists["topoPrefs"] /*v2.36-TOPOVIEW*/')

# ---- records.go: caseهای applyRecord ----
n += rep(W / 'records.go',
         '\tcase "absences":\n\t\ts.state.Absences = set("absences", s.state.Absences, rec.Data, rec.Deleted, rec.ID)',
         '\tcase "absences":\n\t\ts.state.Absences = set("absences", s.state.Absences, rec.Data, rec.Deleted, rec.ID)\n'
         '\tcase "mapPositions":\n\t\ts.state.MapPositions = set("mapPositions", s.state.MapPositions, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOMAP*/\n'
         '\tcase "sysRefLists":\n\t\ts.state.SysRefLists = set("sysRefLists", s.state.SysRefLists, rec.Data, rec.Deleted, rec.ID) /*v2.36-SYSID*/')
n += rep(W / 'records.go',
         '\tcase "sysRefLists":\n\t\ts.state.SysRefLists = set("sysRefLists", s.state.SysRefLists, rec.Data, rec.Deleted, rec.ID) /*v2.36-SYSID*/',
         '\tcase "sysRefLists":\n\t\ts.state.SysRefLists = set("sysRefLists", s.state.SysRefLists, rec.Data, rec.Deleted, rec.ID) /*v2.36-SYSID*/\n'
         '\tcase "topoPrefs":\n\t\ts.state.TopoPrefs = set("topoPrefs", s.state.TopoPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOVIEW*/')

# ---- roles.go: supOnlyCollection + re-inject + referenceChangedByNonSup ----
n += rep(W / 'roles.go',
         '\t\tcoll == "deliveryGroups" || coll == "netEqTypes" || coll == "assetTags"',
         '\t\tcoll == "deliveryGroups" || coll == "netEqTypes" || coll == "assetTags" ||\n'
         '\t\tcoll == "mapPositions" || coll == "sysRefLists" /* v2.36-TOPOMAP/SYSID */')
n += rep(W / 'roles.go',
         '\t\treq.Absences = s.state.Absences\n\t\treq.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */',
         '\t\treq.Absences = s.state.Absences\n'
         '\t\treq.MapPositions = s.state.MapPositions /* v2.36-TOPOMAP: جای گره‌ها — فقط سرپرست */\n'
         '\t\treq.SysRefLists = s.state.SysRefLists /* v2.36-SYSID: فهرست‌های مرجع — فقط سرپرست */\n'
         '\t\treq.EmploymentTypes = s.state.EmploymentTypes /* v2.30-EMPTYPE */')
n += rep(W / 'roles.go',
         '\tif len(req.Absences) > 0 && !jsonValueEqual(rawListJSON(req.Absences), rawListJSON(st.Absences)) {\n\t\treturn "absences"\n\t}',
         '\tif len(req.Absences) > 0 && !jsonValueEqual(rawListJSON(req.Absences), rawListJSON(st.Absences)) {\n\t\treturn "absences"\n\t}\n'
         '\tif len(req.MapPositions) > 0 && !jsonValueEqual(rawListJSON(req.MapPositions), rawListJSON(st.MapPositions)) { /* v2.36-TOPOMAP */\n\t\treturn "mapPositions"\n\t}\n'
         '\tif len(req.SysRefLists) > 0 && !jsonValueEqual(rawListJSON(req.SysRefLists), rawListJSON(st.SysRefLists)) { /* v2.36-SYSID */\n\t\treturn "sysRefLists"\n\t}')
# v2.36-TOPOVIEW: در mergeStatePostForView، برای نمای غیرکامل، فقط رکورد
# نمای خودِ کاربر از بدنه‌اش می‌ماند؛ رکوردهای دیگران از سرور برمی‌گردند.
n += rep(W / 'roles.go',
         '\tif !v.trash {\n\t\treq.Trash = unionRawByID(s.state.Trash, req.Trash)\n\t}',
         '\t// v2.36-TOPOVIEW: هر کاربر فقط رکورد نمای بوم/ذهن خودش را دارد —\n'
         '\t// رکوردهای دیگران از سرور برمی‌گردند و اکوی راهبر نمی‌تواند آن‌ها را عوض کند.\n'
         '\tif v.operatorID != "" {\n'
         '\t\town := "topoview:" + v.operatorID\n'
         '\t\tkept := make([]json.RawMessage, 0, len(s.state.TopoPrefs))\n'
         '\t\tfor _, raw := range s.state.TopoPrefs {\n'
         '\t\t\tif recordIDOf(raw) != own {\n'
         '\t\t\t\tkept = append(kept, raw)\n'
         '\t\t\t}\n'
         '\t\t}\n'
         '\t\tfor _, raw := range req.TopoPrefs {\n'
         '\t\t\tif recordIDOf(raw) == own {\n'
         '\t\t\t\tkept = append(kept, raw)\n'
         '\t\t\t}\n'
         '\t\t}\n'
         '\t\treq.TopoPrefs = kept\n'
         '\t} else {\n'
         '\t\treq.TopoPrefs = s.state.TopoPrefs\n'
         '\t}\n'
         '\tif !v.trash {\n\t\treq.Trash = unionRawByID(s.state.Trash, req.Trash)\n\t}')
# v2.36-TOPOVIEW: در /api/records، کاربر غیرسرپرست فقط رکورد نمای خودش
# را می‌تواند بنویسد (نه حذف، نه رکورد دیگری)؛ مهمان از گیت مجموعه‌ای رد نمی‌شود.
n += rep(W / 'roles.go',
         '\tcase "tickets":\n\t\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */',
         '\tcase "topoPrefs": /* v2.36-TOPOVIEW: each user owns only their own view record */\n'
         '\t\tif rec.Deleted {\n'
         '\t\t\treturn false\n'
         '\t\t}\n'
         '\t\tif v.operatorID == "" || rec.ID != "topoview:"+v.operatorID {\n'
         '\t\t\treturn false\n'
         '\t\t}\n'
         '\t\treturn true\n'
         '\tcase "tickets":\n\t\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */')

print(f'patch_v236_go: {n} OK')
