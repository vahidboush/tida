#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix6.py — v2.38-DASHWIDGETS (fixes from the v238 probe, 24 Nov 2026).
Root causes (proven by driver/probe-v238-dash.js, not guessed):
- BUG A (DOM): applyDashLayout's role-sw block ran AFTER the layout hide
  loop and set display='' for non-role-sw users — un-hiding the assets /
  units / activity boxes the layout had just hidden (V238-6b/7a: exactly
  those three stayed visible). Fix: only hide, never show.
- BUG B (server): /api/records silently dropped dashPrefs — the collection
  was in the client's V2_REC_COLLS/V2_COLLS but in NONE of the server
  registries, so the POST returned 200 and the record never landed
  (V238-6c: reload showed the default layout; probe server-after-5.5s n=0).
  Same class as the v2.30-EMPTYPE bug. Fix: register dashPrefs in all
  three server places (recordCollections, stateRecordLists,
  setStateRecordLists) + the applyRecordToState switch.
- DRIVER FIX: V238-0 required the 'v2.38-DASHWIDGETS' comment marker in the
  MINIFIED build — the minifier strips comments. Replaced with the
  functional marker dashLayoutGet.
Idempotent: marker present -> SKIP. Fail-loud.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix6.py
"""
import pathlib
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = V2 / 'work'
MARK = 'v2.38-DASHWIDGETS-FIX6'


def rep_file(path, old, new, label):
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    assert n == 1, 'anchor count=%d for %s in %s: %r' % (n, label, path.name, old[:70])
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK: %s (%s)' % (label, path.name))


_tpl = WORK / 'template-v2.html'
if MARK in _tpl.read_text(encoding='utf-8'):
    print('SKIP: ' + MARK + ' already present in template-v2.html')
    sys.exit(0)

# BUG A: role-sw block — only hide, never show.
rep_file(_tpl,
         """  ['statRow', 'activityBox', 'unitsMiniBox', 'catsMiniBox', 'recentDelivBox'].forEach(function (id) { var el = document.getElementById(id); var box = el ? el.closest('.box') : null; if (box) box.style.display = admin.roleId === 'role-sw' ? 'none' : ''; });
  var hq = document.getElementById('homeQ'); var hqBox = hq ? hq.closest('.box') : null; if (hqBox) hqBox.style.display = admin.roleId === 'role-sw' ? 'none' : '';""",
         """  /* v2.38-DASHWIDGETS: only hide, never show — setting display='' here undid the layout hiding above (assets/units/activity reappeared after every edit). */
  ['statRow', 'activityBox', 'unitsMiniBox', 'catsMiniBox', 'recentDelivBox'].forEach(function (id) { var el = document.getElementById(id); var box = el ? el.closest('.box') : null; if (box && admin.roleId === 'role-sw') box.style.display = 'none'; });
  var hq = document.getElementById('homeQ'); var hqBox = hq ? hq.closest('.box') : null; if (hqBox && admin.roleId === 'role-sw') hqBox.style.display = 'none';""",
         'applyDashLayout role-sw only-hide')

# BUG B1: recordCollections (validation + GET enumeration + persistence).
rep_file(WORK / 'store.go',
         '\t"topoPrefs", /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر */\n',
         '\t"topoPrefs", /*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر */\n\t"dashPrefs", /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر */\n',
         'recordCollections += dashPrefs')
# BUG B2: stateRecordLists (GET /api/records serves it).
rep_file(WORK / 'store.go',
         '\t\t"topoPrefs":       st.TopoPrefs, /*v2.36-TOPOVIEW */\n',
         '\t\t"topoPrefs":       st.TopoPrefs, /*v2.36-TOPOVIEW */\n\t\t"dashPrefs":       st.DashPrefs, /*v2.38-DASHWIDGETS */\n',
         'stateRecordLists += dashPrefs')
# BUG B3: setStateRecordLists (load from SQLite).
rep_file(WORK / 'store.go',
         '\tst.TopoPrefs = lists["topoPrefs"] /*v2.36-TOPOVIEW*/\n',
         '\tst.TopoPrefs = lists["topoPrefs"] /*v2.36-TOPOVIEW*/\n\tst.DashPrefs = lists["dashPrefs"] /*v2.38-DASHWIDGETS*/\n',
         'setStateRecordLists += dashPrefs')
# BUG B4: applyRecordToState switch (POST /api/records applies it).
rep_file(WORK / 'records.go',
         '\tcase "topoPrefs":\n\t\ts.state.TopoPrefs = set("topoPrefs", s.state.TopoPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOVIEW*/\n',
         '\tcase "topoPrefs":\n\t\ts.state.TopoPrefs = set("topoPrefs", s.state.TopoPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOVIEW*/\n\tcase "dashPrefs":\n\t\ts.state.DashPrefs = set("dashPrefs", s.state.DashPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.38-DASHWIDGETS*/\n',
         'applyRecordToState += dashPrefs')

# DRIVER FIX: V238-0 comment marker -> functional marker.
_d = V2 / 'driver' / 'check-v238.js'
rep_file(_d,
         "built.indexOf('v2.38-DASHWIDGETS') >= 0",
         "built.indexOf('dashLayoutGet') >= 0",
         'V238-0 minified-build marker')

# مارکر انتهای قالب (برای idempotency).
_t = _tpl.read_text(encoding='utf-8')
_tpl.write_text(_t + '\n<!-- ' + MARK + ' -->\n', encoding='utf-8')
print('patch_v238_fix6 OK (%s)' % MARK)
