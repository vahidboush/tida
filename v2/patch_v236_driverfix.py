# -*- coding: utf-8 -*-
"""v2.36 driverfix — اصلاح assertهای درایور check-v236.js بعد از تریاژ ۱۲ FAIL:
- V236-4: کلاس لجند topo-leg-row است (نه topo-legend-row)؛ ۹ ردیف (unreg تازه)؛
  ۵ چیپ سلامت (نام ثبت‌نشده پنجم).
- V236-5: kind دسته 'category' است (نه 'cat').
- V236-7: data-kinds فهرست نوع‌هاست، نه نام فیلد — سطر با closest('.sysid-field').
- V236-8: بدنه کارت serverDetailBody است (نه serverDetail).
- V236-10: سید دسته‌بندی ۹ ردیف دارد (نه ۵) — بعد از افزودن ۱۰ می‌شود.
- V236-11/12: poolDerivedMembers/poolEffectiveMembers آیدی (رشته) برمی‌گردانند،
  نه آبجکت — ‎.map(m => m.id) روی رشته undefined می‌داد.
- V236-14: saveColl کش رمزنگاری‌شده است — خواندن با loadColl نه localStorage خام.
- V236-15: کلاس topo-mind روی #topoWrap است (نه #view-topomap)؛ رکورد نما با
  topoViewId() خوانده می‌شود (accountId سرپرست null است).
- V236-19: کارت با pointerup باز می‌شود، نه click — pointerdown+pointerup.
- چک‌های تازه V236-26 تا V236-30 (unreg، همه اعضای گروه، سرستون‌ها، هاله ذهن، بج‌ها).
اجرا:  python3 patch_v236_driverfix.py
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


def rep_all(old, new):
    t = D.read_text(encoding='utf-8')
    c = t.count(old)
    if not c:
        raise SystemExit('FAIL: anchor not found: %r' % old[:90])
    D.write_text(t.replace(old, new), encoding='utf-8')
    print('OK x%d:' % c, old[:60].replace('\n', ' ')); return c


def main():
    n = 0
    n += rep("var legends = document.querySelectorAll('.topo-legend-row').length;",
            "var legends = document.querySelectorAll('.topo-leg-row').length;")
    n += rep("topo0.nodes > 20 && topo0.legends === 8 && topo0.chips === 4 && topo0.viewToggle === true",
            "topo0.nodes > 20 && topo0.legends === 9 && topo0.chips === 5 && topo0.viewToggle === true")
    n += rep("check('V236-4 topomap view renders (menu + svg nodes + 8 legend rows + 4 health chips + view toggle)'",
            "check('V236-4 topomap view renders (menu + svg nodes + 9 legend rows + 5 health chips + view toggle)'")
    n += rep("gr.nodes.filter(function(n){ return n.kind === 'cat'; }).length",
            "gr.nodes.filter(function(n){ return n.kind === 'category'; }).length")
    n += rep("var hiddenSrv = document.querySelector('[data-kinds=\"sysVersion\"]').style.display === 'none';",
            "var hiddenSrv = document.getElementById('sysVersion').closest('.sysid-field').style.display === 'none';")
    n += rep("var shownSys = document.querySelector('[data-kinds=\"sysVersion\"]').style.display !== 'none';",
            "var shownSys = document.getElementById('sysVersion').closest('.sysid-field').style.display !== 'none';")
    n += rep("var codeShown = document.querySelector('[data-kinds=\"sysCode\"]').style.display !== 'none';",
            "var codeShown = document.getElementById('sysCode').closest('.sysid-field').style.display !== 'none';")
    n += rep("var html = document.getElementById('serverDetail').innerHTML;",
            "var html = document.getElementById('serverDetailBody').innerHTML;")
    n += rep("check('V236-10 SYSID: supervisor adds a category ref item (5 -> 6)', refAdd.catCount === 6, JSON.stringify(refAdd));",
            "check('V236-10 SYSID: supervisor adds a category ref item (9 -> 10)', refAdd.catCount === 10, JSON.stringify(refAdd));")
    n += rep_all(".map(function(m){ return m.id; })", "")
    n += rep("""    var ls = '';
    try { ls = localStorage.getItem('kb-map-positions-v3') || ''; } catch(e){}
    return JSON.stringify({inMem: rec ? [rec.x, rec.y] : null, inLs: ls.indexOf('person:1149495006') >= 0});""",
            """    var viaLoad = [];
    try { viaLoad = loadColl(KEY_MAPPOS, []); } catch(e){}
    return JSON.stringify({inMem: rec ? [rec.x, rec.y] : null, inLs: viaLoad.some(function(p){ return p.id === 'person:1149495006'; })});""")
    n += rep("    var wrap = document.getElementById('view-topomap');\n    var rec = topoPrefs.find(function(p){ return p.id === 'topoview:supervisor'; });",
            "    var wrap = document.getElementById('topoWrap');\n    var rec = topoPrefs.find(function(p){ return p.id === topoViewId(); });")
    n += rep("    var back = document.getElementById('view-topomap').className;",
            "    var back = document.getElementById('topoWrap').className;")
    n += rep("""    n.dispatchEvent(new MouseEvent('click', {bubbles: true}));""",
            """    var r0 = n.getBoundingClientRect();
    n.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, clientX: r0.x + 20, clientY: r0.y + 20, pointerId: 1}));
    n.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, clientX: r0.x + 20, clientY: r0.y + 20, pointerId: 1}));""")
    # ---- چک‌های تازه V236-26 تا V236-30 (پیش از cleanup) ----
    n += rep("""  // ---- cleanup: remove the staged pool + sysCode, restore scopes ----""",
              """  // ---- unregistered scope name: its own grey node + coverage edge ----
  const unreg = await evj(`(function(){
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = ['کوه مستوفی'];
    var g = topoBuildGraph();
    var node = g.nodes.find(function(x){ return x.id === 'unreg:کوه مستوفی'; });
    var edge = g.edges.find(function(e){ return e.from === 'person:1149495006' && e.to === 'unreg:کوه مستوفی' && e.kind === 'coverage'; });
    topoOpenCard('unreg:کوه مستوفی');
    var c = document.getElementById('topoCard');
    var cardTxt = c ? c.textContent : '';
    var hasRegBtn = !!c && !!c.querySelector('[data-card-act="unit"]');
    return JSON.stringify({nodeKind: node ? node.kind : '', hasEdge: !!edge, cardVis: c && c.style.display !== 'none', hasUnreg: cardTxt.indexOf('ثبت نشده') >= 0, hasRegBtn: hasRegBtn, unregCount: (g.unreg || []).length});
  })()`);
  check('V236-26 unreg: scope «کوه مستوفی» gets its own grey node + coverage edge + card with «ثبت نشده»', unreg.nodeKind === 'unreg' && unreg.hasEdge === true && unreg.cardVis === true && unreg.hasUnreg === true && unreg.hasRegBtn === true && unreg.unregCount >= 1, JSON.stringify(unreg));
  await ev(`(function(){ topoCloseCard(); var op = admin.roster.find(function(r){ return r.id === '1149495006'; }); if (op) op.scopes = []; renderTopoMap(); return 'ok'; })()`);
  await sleep(800);

  // ---- group node lists ALL effective members (no «… و N نفر دیگر») ----
  const grpAll = await evj(`(function(){
    var p = ticketPools.find(function(x){ return x.id === 'POOL-V236'; });
    var ops = admin.roster.filter(function(r){ return r.roleId === 'role-op'; }).map(function(r){ return r.id; }).slice(0, 8);
    p.memberAdd = ops;
    refreshPoolMembers(p);
    renderTopoMap();
    var svg = document.getElementById('topoSvg').innerHTML;
    var names = ops.map(function(id){ var r = admin.roster.find(function(x){ return x.id === id; }); return r ? r.name : id; });
    var shown = names.filter(function(nm){ return svg.indexOf(nm) >= 0; }).length;
    return JSON.stringify({eff: poolEffectiveMembers(p).length, ops: ops.length, shown: shown, hasMore: svg.indexOf('نفر دیگر') >= 0});
  })()`);
  check('V236-27 group node lists ALL effective members (no «نفر دیگر» truncation)', grpAll.eff >= 7 && grpAll.shown === grpAll.ops && grpAll.hasMore === false, JSON.stringify(grpAll));

  // ---- column headers + mind halo + health badges ----
  const cols = await evj(`(function(){ return JSON.stringify({heads: document.querySelectorAll('.topo-col-head').length, texts: Array.prototype.map.call(document.querySelectorAll('.topo-col-head'), function(e){ return e.textContent; }).join('|')}); })()`);
  check('V236-28 topomap has 4 column headers (persons | units | servers | categories)', cols.heads === 4 && cols.texts.indexOf('اشخاص') >= 0 && cols.texts.indexOf('واحدها') >= 0 && cols.texts.indexOf('سرورها') >= 0 && cols.texts.indexOf('دسته‌ها') >= 0, JSON.stringify(cols));
  const mindFx = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var halos = document.querySelectorAll('.topo-halo').length;
    var nodes = document.querySelectorAll('.topo-node').length;
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({halos: halos, nodes: nodes});
  })()`);
  check('V236-29 mind view draws a breathing halo behind every node', mindFx.halos > 20 && mindFx.halos === mindFx.nodes, JSON.stringify(mindFx));
  const badges = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.topo-chip .n').length, chips: document.querySelectorAll('.topo-chip').length}); })()`);
  check('V236-30 health chips carry count badges (4 badges on 5 chips)', badges.n === 4 && badges.chips === 5, JSON.stringify(badges));

  // ---- cleanup: remove the staged pool + sysCode, restore scopes ----""")
    print('patch_v236_driverfix: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
