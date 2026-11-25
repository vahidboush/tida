#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Repair v2.39 fix1 (v2.39-SKINS) — دو rep در store.go لنگرشان پیشوند خط بود و کامنت
/*v2.38-DASHWIDGETS*/ خط dashPrefs را به انتهای خط skinPrefs چسبانده بودند؛ اینجا
کامنت‌ها سر جای خودشان برمی‌گردند. + تراز کامنت‌های whole-state در main.go طبق gofmt.
Idempotent + fail-loud (مثل fix1).
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent

def rep(path, old, new, count, tag):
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
# stateRecordLists: کامنت dashPrefs به خط خودش برمی‌گردد
total += rep(W / 'store.go',
    '\t\t"dashPrefs": st.DashPrefs,\n\t\t"skinPrefs": st.SkinPrefs,                                /*v2.39-SKINS */                                /*v2.38-DASHWIDGETS */',
    '\t\t"dashPrefs": st.DashPrefs,                                /*v2.38-DASHWIDGETS */\n\t\t"skinPrefs": st.SkinPrefs,                                /*v2.39-SKINS */',
    1, 'store.go stateRecordLists comment restore')
# setStateRecordLists: کامنت dashPrefs به خط خودش برمی‌گردد
total += rep(W / 'store.go',
    '\tst.DashPrefs = lists["dashPrefs"]\n\tst.SkinPrefs = lists["skinPrefs"]       /*v2.39-SKINS */       /*v2.38-DASHWIDGETS*/',
    '\tst.DashPrefs = lists["dashPrefs"]       /*v2.38-DASHWIDGETS*/\n\tst.SkinPrefs = lists["skinPrefs"]       /*v2.39-SKINS */',
    1, 'store.go setStateRecordLists comment restore')
# main.go whole-state: تراز کامنت طبق gofmt
total += rep(W / 'main.go',
    '\treq.SkinPrefs = orEmpty(req.SkinPrefs) /* v2.39-SKINS */',
    '\treq.SkinPrefs = orEmpty(req.SkinPrefs)       /* v2.39-SKINS */',
    1, 'main.go orEmpty comment align')
total += rep(W / 'main.go',
    '\ts.state.SkinPrefs = req.SkinPrefs /* v2.39-SKINS */',
    '\ts.state.SkinPrefs = req.SkinPrefs       /* v2.39-SKINS */',
    1, 'main.go assign comment align')
print(f'fix1b done: {total} rep(s) applied')
