#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.39 fix1 (v2.39-SKINS) — رکورد سروری skinPrefs برای ماندگاری پوسته چیدمان هر کاربر.
الگوی dashPrefs در v2.38: ۴ رجیستری سروری + فیلد در هر دو استراکت + دو خط whole-state.
سوییچ واقعی applyRecordToState از هلپر set(...) استفاده می‌کند (نه upsertRecord).
Idempotent: هر rep فقط وقتی تغییر می‌دهد که new هنوز در متن نباشد؛ re-run صفر OK می‌دهد.
Fail-loud: اگر لنگر پیدا نشد یا count نادرست بود، با پیام روشن می‌میرد.
نکته ZWNJ: کامنت «ویجت‌های» نیم‌فاصله U+200C دارد — در لنگرها با \u200c نوشته شده.
"""
import sys
from pathlib import Path

U = Path(__file__).resolve().parent
W = U  # اسکریپت داخل work/ زندگی می‌کند؛ U خودش work است (نه U/'work').

def rep(path, old, new, count, tag):
    """یک جایگذاری لنگرمحور؛ اگر new از قبل در متن باشد SKIP می‌کند (idempotent)."""
    t = Path(path).read_text(encoding='utf-8')
    if new in t:
        print(f'SKIP {tag}: already applied')
        return 0
    n = t.count(old)
    if n != count:
        print(f'FAIL {tag}: anchor count={n} want={count} in {path}')
        sys.exit(1)
    Path(path).write_text(t.replace(old, new, count), encoding='utf-8')
    print(f'OK {tag}')
    return 1

total = 0
# 1) main.go — فیلد SkinPrefs در هر دو استراکت (خط ۱۰۲ state و خط ۱۴۶ stateRequest؛
# هر دو خط کاملاً یکسان‌اند، پس count=2 و هر دو با هم درج می‌شوند)
old_field = '\tDashPrefs        []json.RawMessage `json:"dashPrefs"`    /*v2.38-DASHWIDGETS: چیدمان ویجت\u200cهای داشبورد هر کاربر جدا (رکورد dashpref:<accountId>)*/\n'
new_field = old_field + '\tSkinPrefs        []json.RawMessage `json:"skinPrefs"`    /*v2.39-SKINS: پوسته چیدمان هر کاربر جدا (رکورد skinpref:<accountId>)*/\n'
total += rep(W / 'main.go', old_field, new_field, 2, 'main.go state+stateRequest SkinPrefs')
# 2) main.go — whole-state: نرمال‌سازی ورودی (کنار DashPrefs خط ۷۲۷)
total += rep(W / 'main.go',
    '\treq.DashPrefs = orEmpty(req.DashPrefs) /* v2.38-DASHWIDGETS */',
    '\treq.DashPrefs = orEmpty(req.DashPrefs) /* v2.38-DASHWIDGETS */\n\treq.SkinPrefs = orEmpty(req.SkinPrefs) /* v2.39-SKINS */',
    1, 'main.go whole-state orEmpty SkinPrefs')
# 3) main.go — whole-state: انتساب به state (کنار DashPrefs خط ۷۶۲)
total += rep(W / 'main.go',
    '\ts.state.DashPrefs = req.DashPrefs /* v2.38-DASHWIDGETS */',
    '\ts.state.DashPrefs = req.DashPrefs /* v2.38-DASHWIDGETS */\n\ts.state.SkinPrefs = req.SkinPrefs /* v2.39-SKINS */',
    1, 'main.go whole-state assign SkinPrefs')
# 4) records.go — سوییچ applyRecordToState (کنار dashPrefs؛ هلپر set)
total += rep(W / 'records.go',
    '\tcase "dashPrefs":\n\t\ts.state.DashPrefs = set("dashPrefs", s.state.DashPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.38-DASHWIDGETS*/',
    '\tcase "dashPrefs":\n\t\ts.state.DashPrefs = set("dashPrefs", s.state.DashPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.38-DASHWIDGETS*/\n\tcase "skinPrefs": /* v2.39-SKINS: پوسته چیدمان هر کاربر */\n\t\ts.state.SkinPrefs = set("skinPrefs", s.state.SkinPrefs, rec.Data, rec.Deleted, rec.ID)',
    1, 'records.go applyRecordToState skinPrefs')
# 5) store.go — recordCollections
total += rep(W / 'store.go',
    '\t"dashPrefs",                /*v2.38-DASHWIDGETS: چیدمان ویجت\u200cهای داشبورد هر کاربر */',
    '\t"dashPrefs",                /*v2.38-DASHWIDGETS: چیدمان ویجت\u200cهای داشبورد هر کاربر */\n\t"skinPrefs",                /*v2.39-SKINS: پوسته چیدمان هر کاربر */',
    1, 'store.go recordCollections skinPrefs')
# 6) store.go — stateRecordLists
total += rep(W / 'store.go',
    '\t\t"dashPrefs": st.DashPrefs,',
    '\t\t"dashPrefs": st.DashPrefs,\n\t\t"skinPrefs": st.SkinPrefs,                                /*v2.39-SKINS */',
    1, 'store.go stateRecordLists skinPrefs')
# 7) store.go — setStateRecordLists
total += rep(W / 'store.go',
    '\tst.DashPrefs = lists["dashPrefs"]',
    '\tst.DashPrefs = lists["dashPrefs"]\n\tst.SkinPrefs = lists["skinPrefs"]       /*v2.39-SKINS */',
    1, 'store.go setStateRecordLists skinPrefs')

print(f'fix1 done: {total} rep(s) applied')
