# -*- coding: utf-8 -*-
"""v2.36 driverfix2 — دور دوم تریاژ بخش v236 (۳ FAIL از ۳۲):
- V236-11: فیکسچر پایلوت به 1149495006 همه ۲۸ واحد را اسکوپ داده (V218-32)، پس
  beforeHas از اول true بود — اول اسکوپ‌ها خالی می‌شوند، بعد before خوانده می‌شود.
- V236-15: مقدارهای mindClass/recView بعد از topoViewSet('canvas') خوانده
  می‌شدند (ارجاع زنده به آبجکت/کلاس) — پیش از برگشت به canvas کپچر شوند.
- V236-26: بعد از تغییر اسکوپ، renderTopoMap صدا نشده بود و topoGraph کهنه
  بود — topoOpenCard گره را پیدا نمی‌کرد. render پیش از کارت.
اجرا:  python3 patch_v236_driverfix2.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
D = W / 'driver' / 'check-v236.js'


def rep(old, new, must=1):
    t = D.read_text(encoding='utf-8')
    if new in t:
        print('skip:', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL: anchor count %d != %d: %r' % (c, must, old[:90]))
    D.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK:', old[:60].replace('\n', ' '), '-> ...'); return 1


def main():
    n = 0
    n += rep("""    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    var before = poolDerivedMembers(ticketPools.find(function(p){ return p.id === 'POOL-V236'; }));""",
              """    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = []; /* فیکسچر پایلوت به او همه ۲۸ واحد را داده (V218-32) — اول خالی کن */
    refreshAllPoolMembers();
    var before = poolDerivedMembers(ticketPools.find(function(p){ return p.id === 'POOL-V236'; }));""")
    n += rep("""    topoViewSet('mind');
    var wrap = document.getElementById('topoWrap');
    var rec = topoPrefs.find(function(p){ return p.id === topoViewId(); });
    topoViewSet('canvas');
    var back = document.getElementById('topoWrap').className;
    return JSON.stringify({mindClass: wrap.className.indexOf('topo-mind') >= 0, recView: rec ? rec.view : '', backCanvas: back.indexOf('topo-mind') < 0});""",
              """    topoViewSet('mind');
    var wrap = document.getElementById('topoWrap');
    var rec = topoPrefs.find(function(p){ return p.id === topoViewId(); });
    var mindClass = wrap.className.indexOf('topo-mind') >= 0; /* پیش از برگشت کپچر شود — ارجاع زنده است */
    var recView = rec ? rec.view : '';
    topoViewSet('canvas');
    var back = document.getElementById('topoWrap').className;
    return JSON.stringify({mindClass: mindClass, recView: recView, backCanvas: back.indexOf('topo-mind') < 0});""")
    n += rep("""    var g = topoBuildGraph();
    var node = g.nodes.find(function(x){ return x.id === 'unreg:کوه مستوفی'; });""",
              """    renderTopoMap(); /* وگرنه topoGraph کهنه است و کارت گره تازه را پیدا نمی‌کند */
    var g = topoBuildGraph();
    var node = g.nodes.find(function(x){ return x.id === 'unreg:کوه مستوفی'; });""")
    print('patch_v236_driverfix2: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
