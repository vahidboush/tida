#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""driver patch v2.36-MINDZOOM — چک‌های زوم پلکانی در check-v236.js.
- V236-45 استاتیک: + topoMindZoom/topoMindZoomTo.
- V236-29: معنای تازه — زوم دور: هاله فقط روی لنگرها (~۲۰)؛ زوم نزدیک: هاله روی همه.
- V236-46 تازه: زوم دور — ~۲۰ برچسب، ولی هر ۹۲ گره در DOM هست (نقطه‌ها دیده می‌شوند).
- V236-47 تازه: زوم نزدیک (z=2.4) — هر ۹۲ گره برچسب دارد و هیچ دو برچسبی روی هم نیست.
- V236-48 تازه: کنترل‌های زوم (دکمه‌ها + درصد) فقط در نمای ذهن دیده می‌شوند؛
  topoMindZoomTo زوم را عوض می‌کند؛ reset به ۱۰۰٪ برمی‌گردد.
Idempotent + fail-loud.
"""
import sys

D = '/home/hatch/workspace/kb-app/v2/driver/check-v236.js'

def rep(t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d' % t.count(old))
    return t.replace(old, new), True

t = open(D, encoding='utf-8').read()
n = 0

# V236-45 استاتیک: + نمادهای زوم.
t, ok = rep(t,
  "  check('V236-45 visual pass: separate mind renderer + HTML node cards + scaled world + side panel', built.indexOf('topoLayoutMind') >= 0 && built.indexOf('topoRenderMind') >= 0 && built.indexOf('topoNodeCardHtml') >= 0 && built.indexOf('topoWorld') >= 0 && built.indexOf('topoSideLegend') >= 0, 'mind=' + built.indexOf('topoRenderMind'));",
  "  check('V236-45 visual pass: separate mind renderer + HTML node cards + scaled world + side panel', built.indexOf('topoLayoutMind') >= 0 && built.indexOf('topoRenderMind') >= 0 && built.indexOf('topoNodeCardHtml') >= 0 && built.indexOf('topoWorld') >= 0 && built.indexOf('topoSideLegend') >= 0, 'mind=' + built.indexOf('topoRenderMind'));\n  check('V236-45b semantic zoom symbols present in build', built.indexOf('topoMindZoom') >= 0 && built.indexOf('topoMindZoomTo') >= 0 && built.indexOf('topo-dot') >= 0 && built.indexOf('topoZoomFit') >= 0, 'zoom=' + built.indexOf('topoMindZoomTo'));",
  'v236-45b-static')
n += ok

# V236-29: معنای تازه با زوم پلکانی.
t, ok = rep(t,
  """  const mindFx = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var halos = document.querySelectorAll('.topo-halo').length;
    var nodes = document.querySelectorAll('.topo-node').length;
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({halos: halos, nodes: nodes});
  })()`);
  check('V236-29 mind view draws a breathing halo behind every node', mindFx.halos > 20 && mindFx.halos === mindFx.nodes, JSON.stringify(mindFx));""",
  """  const mindFx = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var halosFar = document.querySelectorAll('.topo-halo').length;
    var nodesFar = document.querySelectorAll('.topo-node').length;
    var labelsFar = document.querySelectorAll('.topo-mlabel').length;
    topoMindZoomTo(2.4);
    var halosNear = document.querySelectorAll('.topo-halo').length;
    var labelsNear = document.querySelectorAll('.topo-mlabel').length;
    topoMindZoomReset();
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({halosFar: halosFar, nodesFar: nodesFar, labelsFar: labelsFar, halosNear: halosNear, labelsNear: labelsNear});
  })()`);
  check('V236-29 semantic zoom: far view halos only on anchors (~20, < nodes); near view halo on every node', mindFx.halosFar >= 10 && mindFx.halosFar <= 40 && mindFx.halosFar < mindFx.nodesFar && mindFx.halosNear === mindFx.nodesFar && mindFx.labelsNear === mindFx.nodesFar, JSON.stringify(mindFx));""",
  'v236-29-mindzoom')
n += ok

# V236-46/47/48 تازه — بعد از V236-30، پیش از cleanup.
t, ok = rep(t,
  """  const badges = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.topo-chip .n').length, chips: document.querySelectorAll('.topo-chip').length}); })()`);
  check('V236-30 health chips carry count badges (4 badges on 4 chips)', badges.n === 4 && badges.chips === 4, JSON.stringify(badges));""",
  """  const badges = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.topo-chip .n').length, chips: document.querySelectorAll('.topo-chip').length}); })()`);
  check('V236-30 health chips carry count badges (4 badges on 4 chips)', badges.n === 4 && badges.chips === 4, JSON.stringify(badges));

  // ---- semantic zoom tiers (v2.36-MINDZOOM) ----
  const zoomFar = await evj(`(function(){
    topoViewSet('mind');
    topoMindZoomReset();
    var nodes = document.querySelectorAll('#topoSvg .topo-node').length;
    var dots = document.querySelectorAll('#topoSvg .topo-dot').length;
    var labels = document.querySelectorAll('#topoSvg .topo-mlabel').length;
    return JSON.stringify({nodes: nodes, dots: dots, labels: labels, z: topoMindZoom.z});
  })()`);
  check('V236-46 far zoom (fit): ~20 labeled anchors, all 92 nodes present as dots (nothing hidden)', zoomFar.nodes === 92 && zoomFar.labels >= 15 && zoomFar.labels <= 30 && zoomFar.dots === zoomFar.nodes - zoomFar.labels && zoomFar.z === 1, JSON.stringify(zoomFar));
  const zoomNear = await evj(`(function(){
    topoMindZoomTo(2.4);
    var labels = Array.prototype.map.call(document.querySelectorAll('#topoSvg .topo-mlabel'), function(e){ var r = e.getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height}; });
    var overlap = 0;
    for (var i = 0; i < labels.length; i++) for (var j = i + 1; j < labels.length; j++) {
      var a = labels[i], b = labels[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlap++;
    }
    var subs = document.querySelectorAll('#topoSvg .topo-msub').length;
    topoMindZoomReset();
    topoViewSet('canvas');
    renderTopoMap();
    return JSON.stringify({labels: labels.length, overlap: overlap, subs: subs, z: topoMindZoom.z});
  })()`);
  check('V236-47 near zoom (z=2.4): all 92 labels visible, zero label overlaps', zoomNear.labels === 92 && zoomNear.overlap === 0, JSON.stringify(zoomNear));
  const zoomCtl = await evj(`(function(){
    topoViewSet('mind');
    renderTopoMap();
    var visMind = document.getElementById('topoZoomCtl').style.display !== 'none';
    var hasBtns = !!document.getElementById('topoZoomIn') && !!document.getElementById('topoZoomOut') && !!document.getElementById('topoZoomFit');
    topoMindZoomTo(2);
    var z2 = topoMindZoom.z, pct2 = document.getElementById('topoZoomPct').textContent;
    topoMindZoomReset();
    var z1 = topoMindZoom.z, pct1 = document.getElementById('topoZoomPct').textContent;
    topoViewSet('canvas');
    renderTopoMap();
    var visCanvas = document.getElementById('topoZoomCtl').style.display !== 'none';
    return JSON.stringify({visMind: visMind, hasBtns: hasBtns, z2: z2, pct2: pct2, z1: z1, pct1: pct1, visCanvas: visCanvas});
  })()`);
  check('V236-48 zoom controls: visible only in mind view; zoomTo(2) sets z=2 + pct; reset returns to 100%', zoomCtl.visMind === true && zoomCtl.hasBtns === true && zoomCtl.z2 === 2 && zoomCtl.z1 === 1 && zoomCtl.visCanvas === false, JSON.stringify(zoomCtl));""",
  'v236-46-47-48')
n += ok

open(D, 'w', encoding='utf-8').write(t)
print('OK %d' % n)
