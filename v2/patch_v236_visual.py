# -*- coding: utf-8 -*-
"""v2.36 visual pass — برابری دیداری نقشه با موکاپ‌ها (دستور قاطع کاربر ۲۲ نوامبر ۱۱:۳۲–۱۱:۴۰ EST).

مشکل (با چشم کاربر + شات‌های ۱۰:۵۶): نمای بوم و نمای ذهن «دقیقاً یکی» بودند —
تیک فقط کلاس پس‌زمینه را عوض می‌کرد و هر دو نما یک رندر ستونی کارت‌مانند
داشتند؛ کارت‌ها تخت و خشک بودند، متن‌ها بریده می‌شدند، خط‌ها کلاف آبی بودند،
نمای ذهن هیچ زبان زنده‌ای نداشت و نوار ابزار شلوغ بود.

اصلاح (مرجع دقیق: mkhp-nqshh-smnh + mkhp-nmy-dhhn):
- نمای بوم = رندر ستونی کارت‌مانند n8n: گره‌ها کارت HTML (آیکون + تیتر +
  زیرعنوان + تگ‌ها + پورت‌های اتصال) روی لایه SVG خط‌ها؛ متن‌ها می‌شکنند
  (دیگر برش JS نیست)؛ چیدمان دوپاسه با ارتفاع واقعی کارت؛ خط‌ها نازک و
  خاکستریِ خنثی بدون پیکان (عین موکاپ)؛ نوار ابزار مرتب (جست‌وجو + نوع خط +
  بازپخش + چیدمان) و نوار لایه‌ها به‌سبک موکاپ (چیپ + شمار + ＋/⚙).
- نمای ذهن = رندر کاملاً جدا: چیدمان آزاد نیروی فنری قطعی (بذر ثابت —
  هر بار یکی می‌ماند) + نورون‌های دایره‌ای درخشان (هاله تنفسی، هسته به‌اندازه
  فعالیت، حلقه تازه/ناهنجاری، پالس تیکت، ضخامت = وزن، خط نقطه‌چین هرس) +
  پنل کناری (لجند عمودی + «نشانه‌ها را چطور بخوانیم؟»).
- تیک نما حالا رندرر را عوض می‌کند، نه فقط کلاس پس‌زمینه؛ جای ذخیره‌شده
  گره‌ها در هر دو نما پین می‌شود.
- نوار سلامت به‌سبک موکاپ ذهن (برچسب «سلامت سامانه:» + ۴ چیپ با بج شمار)؛
  شمار گره/خط به خط stat-mini در نوار لایه‌ها رفت.
- کارت شناور به‌سبک inspector موکاپ (۳۲۰px، سایه نرم)؛ بخش تیکت TOPOSCOPE
  سر جایش می‌ماند.

سازگاری: کلاس‌های درایور حفظ شدند (.topo-node/.topo-k-*/.topo-leg-row/
.topo-col-head/.topo-halo/.topo-chip .n/.topo-pulse)؛ فقط V236-21/27/30
در پچ درایور جدا به‌روز می‌شوند.

اجرا:  python3 patch_v236_visual.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(path, old, new, must=1):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL %s: anchor count %d != %d: %r' % (path.name, c, must, old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1


def rep_span(path, start, end, new):
    """Replace the span from the start of `start` through the end of `end`."""
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip span', path.name, ':', start[:50].replace('\n', ' ')); return 0
    i = t.find(start)
    j = t.find(end)
    if i < 0 or j < 0 or j < i:
        raise SystemExit('FAIL %s: span anchors not found: %r / %r' % (path.name, start[:60], end[:60]))
    j += len(end)
    path.write_text(t[:i] + new + t[j:], encoding='utf-8')
    print('OK span', path.name, ':', start[:50].replace('\n', ' ')); return 1


n = 0

# ── ۱) HTML نما: نوار لایه‌ها + پنل کناری ذهن + جهان بوم (SVG خط‌ها + لایه کارت‌ها) ──
n += rep(T,
"""        <div id="topoHealth" class="topo-health"></div>
        <div class="topo-toolbar">
          <input type="search" id="topoSearch" placeholder="جست‌وجوی گره…">
          <span id="topoLayerFilters" class="topo-layers"></span>
          <select id="topoLineKind" title="نوع خط برای کشیدن اتصال تازه">""",
"""        <div id="topoHealth" class="topo-health"></div>
        <div class="topo-toolbar">
          <input type="search" id="topoSearch" placeholder="جست‌وجوی گره…">
          <select id="topoLineKind" title="نوع خط برای کشیدن اتصال تازه">""")
n += rep(T,
"""        <div class="topo-main">
          <div id="topoLegend" class="topo-legend"></div>
          <div id="topoWrap" class="topo-wrap">
            <svg id="topoSvg" class="topo-svg" xmlns="http://www.w3.org/2000/svg"></svg>
            <div id="topoCard" class="topo-card" style="display:none"></div>
            <div id="topoHint" class="topo-hint"></div>
          </div>
        </div>""",
"""        <div class="topo-layers-bar"><span class="lbl">لایه‌ها — چشم: نمایش/پنهان · ＋: ساخت · ⚙: مدیریت:</span><span id="topoLayerFilters" class="topo-layers"></span><span class="spacer"></span><span class="topo-stat-mini" id="topoStatMini"></span></div>
        <div class="topo-main">
          <div id="topoSidePanel" class="topo-side">
            <div class="topo-side-legend"><h4>انواع گره</h4><div id="topoSideLegend"></div></div>
            <div class="topo-side-signs"><h4>نشانه‌ها را چطور بخوانیم؟</h4><ul class="topo-signs">
              <li><span class="sig"><span class="topo-sigpulse"></span></span><span><b>پالس تیکت:</b> نقطه نورانی روی خط = یک تیکت واقعی در ۳۰ روز اخیر.</span></li>
              <li><span class="sig"><span class="topo-sighalo"></span></span><span><b>هاله تنفسی:</b> هر نورون می‌تپد؛ ضخامت خط = وزن سیناپس (حجم تیکت).</span></li>
              <li><span class="sig"><span class="topo-sigline"></span></span><span><b>خط ضخیم:</b> مسیر پرتردد (۱۰ تیکت یا بیشتر در ۳۰ روز = تثبیت‌شده).</span></li>
              <li><span class="sig"><span class="topo-sigdash"></span></span><span><b>خط نقطه‌چین:</b> کاندید هرس — نزدیک ۹۰ روز بدون تیکت؛ فقط با تأیید سرپرست.</span></li>
              <li><span class="sig"><span class="topo-sigblink"></span></span><span><b>چشمک قرمز:</b> ناهنجاری — واحد بی‌پوشش، دسته بی‌مالک یا سرور قطع.</span></li>
            </ul></div>
          </div>
          <div id="topoWrap" class="topo-wrap">
            <div id="topoWorld" class="topo-world">
              <svg id="topoSvg" class="topo-svg" xmlns="http://www.w3.org/2000/svg"></svg>
              <div id="topoNodes" class="topo-nodes"></div>
            </div>
            <div id="topoCard" class="topo-card" style="display:none"></div>
            <div id="topoHint" class="topo-hint"></div>
          </div>
        </div>""")

print('visual part1: %d OK' % n)

# ── ۲) CSS کامل بلوک نقشه (جایگزینی از .topo-health تا .topo-hint + سیم‌کشی + reduced-motion) ──
CSS_NEW = r'''.topo-health{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.topo-health .hlabel{font-size:12px;font-weight:800;color:var(--muted)}
.topo-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:4px 12px 4px 6px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}
.topo-chip .n{background:var(--tc-red);color:#fff;border-radius:999px;min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;padding:0 5px}
.topo-chip.amber .n{background:var(--tc-amber)}
.topo-chip b{font-weight:800}
.topo-chip.on{outline:2px solid var(--tc-red);outline-offset:1px}
.topo-chip.amber.on{outline-color:var(--tc-amber)}
.topo-chip.warn{border-color:var(--tc-amber)}
.topo-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.topo-toolbar input[type=search]{flex:1 1 180px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--input,#fff);color:var(--ink);font-family:inherit}
.topo-toolbar select{padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font-family:inherit}
.topo-layers-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:var(--card);border:1px solid var(--line);border-radius:10px;margin-bottom:10px}
.topo-layers-bar .lbl{font-size:12px;color:var(--muted);font-weight:700}
.topo-layers-bar .spacer{flex:1}
.topo-stat-mini{font-size:12px;color:var(--muted);white-space:nowrap}
.topo-stat-mini b{color:var(--ink)}
.topo-layers{display:flex;flex-wrap:wrap;gap:4px}
.chip-wrap{display:inline-flex;align-items:center;gap:0}
.chip{display:inline-flex;align-items:center;gap:6px;border:1.5px solid currentColor;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;cursor:pointer;background:var(--card);font-family:inherit;color:var(--ink)}
.chip .dot{width:9px;height:9px;border-radius:50%;background:currentColor}
.chip .cnt{font-weight:800;opacity:.75}
.chip.off{opacity:.38;border-style:dashed}
.chip[data-t="building"]{color:var(--tc-building)}
.chip[data-t="unit"]{color:var(--tc-unit)}
.chip[data-t="person"]{color:var(--tc-person)}
.chip[data-t="group"]{color:var(--tc-group)}
.chip[data-t="server"]{color:var(--tc-server)}
.chip[data-t="category"]{color:var(--tc-category)}
.chip[data-t="access"]{color:var(--tc-access)}
.chip[data-t="role"]{color:var(--tc-role)}
.chip[data-t="unreg"]{color:var(--tc-unreg)}
.chip-add{width:24px;height:24px;border:1px solid var(--line);background:var(--card);border-radius:6px;cursor:pointer;font-size:13px;color:var(--muted);font-family:inherit;line-height:1}
.chip-add:hover{border-color:var(--accent);color:var(--accent)}
.topo-view-toggle{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:999px;padding:3px;gap:2px}
.topo-view-toggle button{border:0;background:transparent;color:var(--muted);padding:6px 16px;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;border-radius:999px}
.topo-view-toggle button.on{background:var(--accent);color:#fff}
.topo-main{display:flex;gap:10px;align-items:flex-start}
.topo-side{display:none;flex:0 0 232px;flex-direction:column;gap:10px}
#view-topomap.topo-mind .topo-side{display:flex}
#view-topomap.topo-mind .topo-layers-bar{display:none}
.topo-side-legend,.topo-side-signs{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 12px;box-shadow:0 3px 10px rgba(16,32,44,.08)}
.topo-side h4{margin:2px 0 8px;font-size:14px;font-weight:800}
.topo-leg-row{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--line);font-size:13px}
.topo-leg-row:last-child{border-bottom:0}
.topo-leg-row.off{opacity:.45}
.topo-leg-row .nm{flex:1;font-weight:600;cursor:pointer}
.topo-leg-row .cnt{color:var(--muted);font-size:12px;min-width:2.2rem;text-align:center}
.topo-leg-row .mini{width:26px;height:26px;border:1px solid var(--line);background:var(--card);border-radius:6px;cursor:pointer;font-size:13px;color:var(--muted);font-family:inherit;line-height:1}
.topo-leg-row .mini:hover{border-color:var(--accent);color:var(--accent)}
.topo-dot{width:10px;height:10px;border-radius:50%;flex:none}
.topo-signs{font-size:12.5px;color:var(--muted);line-height:1.9;margin:0;padding:0;list-style:none}
.topo-signs li{display:flex;gap:8px;align-items:flex-start}
.topo-signs .sig{flex:none;width:2.2rem;text-align:center;margin-top:2px}
.topo-signs b{color:var(--ink)}
.topo-sigpulse{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--tc-amber);box-shadow:0 0 8px 2px var(--tc-amber)}
.topo-sighalo{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid var(--tc-amber);box-shadow:0 0 8px 1px var(--tc-amber)}
.topo-sigline{display:inline-block;width:2rem;height:0;border-top:3px solid var(--muted);vertical-align:middle}
.topo-sigdash{display:inline-block;width:2rem;height:0;border-top:2px dashed var(--muted);vertical-align:middle}
.topo-sigblink{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--tc-red);box-shadow:0 0 8px 2px var(--tc-red)}
.topo-wrap{flex:1;position:relative;border:1px solid var(--line);border-radius:12px;background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(var(--card),var(--card));overflow:hidden;min-height:420px;box-shadow:0 3px 10px rgba(16,32,44,.08)}
.topo-wrap.topo-mind{background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(#f7faf6,#eef4ee)}
[data-theme="dark"] .topo-wrap.topo-mind{background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(#0c1410,#0a100d)}
.topo-world{position:absolute;top:0;right:0;transform-origin:top right}
.topo-svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.topo-svg .gnode{pointer-events:auto}
.topo-nodes{position:absolute;inset:0}
.topo-wrap.topo-mind .topo-nodes{display:none}
.topo-col-head{font-size:13px;font-weight:800;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:3px}
.topo-edge{fill:none;stroke:#aeb9c2;stroke-width:1.8;stroke-opacity:.8}
[data-theme="dark"] .topo-edge{stroke:#46586a}
.topo-edge.k-depends{stroke-dasharray:6 4}
.topo-edge.k-member{stroke-dasharray:2 3}
.topo-edge.k-access{stroke-dasharray:1 4}
.topo-wrap.topo-mind .topo-edge{stroke-width:2}
.topo-wrap.topo-mind .topo-edge.k-prune{stroke-dasharray:4 4;stroke:#c9a227}
.topo-edge-label{fill:var(--muted);font-size:11px;paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}
.topo-pulse{fill:#f39c12;stroke:#fff;stroke-width:1;filter:drop-shadow(0 0 6px rgba(243,156,18,.9))}
.topo-dim{opacity:.14}
/* گره کارت‌مانند نمای بوم — عین موکاپ mkhp-nqshh-smnh */
.topo-nodes .topo-node{position:absolute;left:0;top:0;width:260px;background:var(--card);border:1.5px solid var(--line);border-radius:12px;padding:7px 10px 6px;cursor:grab;user-select:none;box-shadow:0 3px 10px rgba(16,32,44,.10)}
.topo-nodes .topo-node:active{cursor:grabbing}
.topo-nodes .topo-node .n-head{display:flex;align-items:flex-start;gap:8px}
.topo-nodes .topo-node .n-ico{flex:0 0 auto;width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center}
.topo-nodes .topo-node .n-ico svg{width:20px;height:20px}
.topo-nodes .topo-node .n-title{font-weight:800;font-size:13.5px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.topo-nodes .topo-node .n-sub{font-size:11.5px;color:var(--muted);line-height:1.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.topo-nodes .topo-node .n-meta{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}
.topo-nodes .topo-node .tag{font-size:10.5px;font-weight:600;border-radius:999px;padding:0 8px;background:var(--surface,var(--card));border:1px solid var(--line);color:var(--muted);line-height:1.9}
.topo-nodes .topo-node .tag.st-down{color:var(--tc-red);border-color:var(--tc-red)}
.topo-nodes .topo-node .topo-member{font-size:11px;color:var(--muted);padding:1px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.topo-nodes .topo-node .grp-btn{margin-top:7px;width:100%;font-family:inherit;font-size:11.5px;font-weight:700;cursor:pointer;border:1px dashed var(--tc-group);color:var(--tc-group);background:transparent;border-radius:7px;padding:3px;min-height:32px}
.topo-nodes .topo-node .port{position:absolute;top:50%;width:15px;height:15px;border-radius:50%;background:var(--card);border:2.5px solid var(--muted);transform:translateY(-50%);cursor:crosshair;z-index:2}
.topo-nodes .topo-node .port:hover{border-color:var(--accent)}
.topo-nodes .topo-node .port.in{right:-9px}
.topo-nodes .topo-node .port.out{left:-9px}
.topo-nodes .topo-node.sel{outline:3px solid var(--accent);outline-offset:2px;z-index:5}
.topo-nodes .topo-node.topo-hit{outline:3px solid var(--tc-amber);outline-offset:2px}
.topo-nodes .topo-k-person{border-color:var(--tc-person)}
.topo-nodes .topo-k-person .n-ico{background:var(--tc-person-bg);color:var(--tc-person)}
.topo-nodes .topo-k-role{border-color:var(--tc-role);border-style:dashed}
.topo-nodes .topo-k-role .n-ico{background:var(--tc-role-bg);color:var(--tc-role)}
.topo-nodes .topo-k-group{border-color:var(--tc-group);border-style:dashed;border-width:2px}
.topo-nodes .topo-k-group .n-ico{background:var(--tc-group-bg);color:var(--tc-group)}
.topo-nodes .topo-k-unit{border-color:var(--tc-unit)}
.topo-nodes .topo-k-unit .n-ico{background:var(--tc-unit-bg);color:var(--tc-unit)}
.topo-nodes .topo-k-building{border-color:var(--tc-building)}
.topo-nodes .topo-k-building .n-ico{background:var(--tc-building-bg);color:var(--tc-building)}
.topo-nodes .topo-k-server{border-color:var(--tc-server)}
.topo-nodes .topo-k-server .n-ico{background:var(--tc-server-bg);color:var(--tc-server)}
.topo-nodes .topo-k-category{border-color:var(--tc-category)}
.topo-nodes .topo-k-category .n-ico{background:var(--tc-category-bg);color:var(--tc-category)}
.topo-nodes .topo-k-access{border-color:var(--tc-access)}
.topo-nodes .topo-k-access .n-ico{background:var(--tc-access-bg);color:var(--tc-access)}
.topo-nodes .topo-k-unreg{border-color:var(--tc-unreg);border-style:dashed}
.topo-nodes .topo-k-unreg .n-ico{background:var(--tc-unreg-bg);color:var(--tc-unreg)}
/* نورون‌های نمای ذهن — عین موکاپ mkhp-nmy-dhhn */
.topo-svg .gnode{cursor:pointer;transition:opacity .35s}
.topo-svg .gnode text{font-family:inherit;pointer-events:none}
.topo-svg .gnode .topo-halo{opacity:.28;transform-box:fill-box;transform-origin:center}
.topo-wrap.topo-mind .topo-svg .gnode .topo-halo{animation:topoBreathe 3.4s ease-in-out infinite}
.topo-svg .gnode .topo-core{stroke:var(--card);stroke-width:1.5}
.topo-svg .gnode.sel .topo-core{stroke:var(--accent);stroke-width:3}
.topo-svg .gnode.topo-hit .topo-core{stroke:var(--tc-amber);stroke-width:3}
.topo-svg .topo-k-person .topo-halo,.topo-svg .topo-k-person .topo-core{fill:var(--tc-person)}
.topo-svg .topo-k-role .topo-halo,.topo-svg .topo-k-role .topo-core{fill:var(--tc-role)}
.topo-svg .topo-k-group .topo-halo,.topo-svg .topo-k-group .topo-core{fill:var(--tc-group)}
.topo-svg .topo-k-unit .topo-halo,.topo-svg .topo-k-unit .topo-core{fill:var(--tc-unit)}
.topo-svg .topo-k-building .topo-halo,.topo-svg .topo-k-building .topo-core{fill:var(--tc-building)}
.topo-svg .topo-k-server .topo-halo,.topo-svg .topo-k-server .topo-core{fill:var(--tc-server)}
.topo-svg .topo-k-category .topo-halo,.topo-svg .topo-k-category .topo-core{fill:var(--tc-category)}
.topo-svg .topo-k-access .topo-halo,.topo-svg .topo-k-access .topo-core{fill:var(--tc-access)}
.topo-svg .topo-k-unreg .topo-halo,.topo-svg .topo-k-unreg .topo-core{fill:var(--tc-unreg)}
.topo-mlabel{font-size:12.5px;font-weight:700;fill:var(--ink);paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}
.topo-msub{font-size:11px;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}
.topo-fresh-ring{fill:none;stroke:var(--tc-amber);stroke-width:2.5;opacity:.9;transform-box:fill-box;transform-origin:center}
.topo-wrap.topo-mind .topo-fresh-ring{animation:topoFresh 2.2s ease-out infinite}
.topo-anom-ring{fill:none;stroke:var(--tc-red);stroke-width:3;transform-box:fill-box;transform-origin:center}
.topo-wrap.topo-mind .topo-anom-ring{animation:topoAnom .9s ease-in-out infinite alternate}
@keyframes topoBreathe{0%,100%{transform:scale(1)}50%{transform:scale(1.45)}}
@keyframes topoFresh{0%{transform:scale(.8);opacity:.95}70%{transform:scale(1.8);opacity:0}100%{opacity:0}}
@keyframes topoAnom{from{opacity:.15}to{opacity:1}}
.topo-card{position:absolute;z-index:5;width:320px;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 10px 30px rgba(16,32,44,.18),0 2px 8px rgba(16,32,44,.12);padding:12px;font-size:13px;color:var(--ink)}
.topo-card h4{margin:0 0 2px;font-size:16px;font-weight:800}
.topo-card .kind{display:inline-block;color:var(--muted);font-size:11px;font-weight:700;border:1px solid var(--line);border-radius:999px;padding:1px 9px;margin-bottom:8px}
.topo-card dl{margin:0 0 8px}
.topo-card dt{color:var(--muted);font-size:12px}
.topo-card dd{margin:0 0 6px;padding-bottom:6px;border-bottom:1px dashed var(--line)}
.topo-card dd:last-child{border-bottom:0}
.topo-card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.topo-card-tickets{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}
.topo-card-tickets h5{margin:0 0 6px;font-size:13px;font-weight:800}
.topo-ticket-row{display:flex;gap:6px;align-items:center;width:100%;text-align:right;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:5px 8px;margin-bottom:5px;cursor:pointer;font-size:12px;color:var(--ink)}
.topo-ticket-row:hover{border-color:var(--accent)}
.topo-ticket-code{font-size:11px;color:var(--muted);white-space:nowrap}
.topo-ticket-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.topo-ticket-status{font-size:11px;color:var(--muted);white-space:nowrap}
.topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}
'''
n += rep_span(T, '.topo-health{', '.topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}', CSS_NEW)
print('visual part2 css: %d OK' % n)

# ── ۳) JS: هلپرهای رندر جدا (بوم/ذهن) + دیسپچر + کارت HTML + دنیای مقیاس‌پذیر ──
JS_HELPERS = r'''
// آیکون هر نوع گره روی کارت بوم (SVG خطی، عین موکاپ). /*v2.36-TOPOVIEW*/
// One inline icon per node kind on the canvas card.
const TOPO_ICONS = {
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M5 19c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5"/></svg>',
  role: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  group: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.8-2.8 2.8-4.3 5.5-4.3s4.7 1.5 5.5 4.3"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.6c2.3.3 4.2 1.7 5 4.4"/></svg>',
  unit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 9h3a1 1 0 0 1 1 1v11"/><path d="M2 21h20"/><path d="M8 7h2M8 11h2M8 15h2"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M8 7h.01M8 17h.01"/></svg>',
  category: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h7l11 11-7 7L3 10z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
  access: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="M11 12L20 3M16 7l3 3M13 10l2 2"/></svg>',
  unreg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.1 1-1.1 1.8"/><path d="M12 17h.01"/></svg>'
};
let topoMindCache = { sig: '', layout: null, H: 560 };
let topoMeasuredH = {};
let topoMeasureDone = false;
let topoWorldH = 560;
// تولید عدد شبه‌تصادفی قطعی با بذر ثابت (چیدمان ذهن هر بار یکی می‌ماند). /*v2.36-TOPOVIEW*/
// Deterministic seeded PRNG (the mind layout stays the same every render).
function topoMulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// چیدمان آزاد نمای ذهن — شبیه‌سازی نیروی فنری قطعی؛ جای ذخیره‌شده پین می‌شود. /*v2.36-TOPOVIEW*/
// Free mind-view layout: deterministic force simulation; saved positions pin nodes.
function topoLayoutMind(g) {
  const sig = g.nodes.map(function (n) { return n.id; }).join('|') + '##' + g.edges.map(function (e) { return e.from + '>' + e.to; }).join('|') + '##' + (topoState.collapsed ? Object.keys(topoState.collapsed).filter(function (k) { return topoState.collapsed[k]; }).join(',') : '');
  if (topoMindCache.sig === sig && topoMindCache.layout) return topoMindCache;
  const rng = topoMulberry32(20261122);
  const W = TOPO_W, H = 560, N = g.nodes.length || 1;
  const pts = {};
  g.nodes.forEach(function (n, i) {
    const saved = (typeof mapPositions !== 'undefined' ? mapPositions : []).find(function (p) { return p.id === n.id; });
    if (saved && typeof saved.x === 'number') pts[n.id] = { x: saved.x, y: saved.y, pinned: true };
    else {
      const a = (i / N) * Math.PI * 2, r = 60 + rng() * 200;
      pts[n.id] = { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r, pinned: false };
    }
  });
  const adj = {};
  g.edges.forEach(function (e) { (adj[e.from] = adj[e.from] || []).push(e.to); (adj[e.to] = adj[e.to] || []).push(e.from); });
  const ids = Object.keys(pts);
  for (let it = 0; it < 240; it++) {
    const fx = {}, fy = {};
    ids.forEach(function (id) { fx[id] = 0; fy[id] = 0; });
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j], dx = pts[a].x - pts[b].x, dy = pts[a].y - pts[b].y;
      let d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d < 150) { const f = (150 - d) * 0.06; fx[a] += dx / d * f; fy[a] += dy / d * f; fx[b] -= dx / d * f; fy[b] -= dy / d * f; }
    }
    g.edges.forEach(function (e) {
      const a = e.from, b = e.to, dx = pts[b].x - pts[a].x, dy = pts[b].y - pts[a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 130) * 0.02;
      fx[a] += dx / d * f; fy[a] += dy / d * f; fx[b] -= dx / d * f; fy[b] -= dy / d * f;
    });
    ids.forEach(function (id) {
      if (pts[id].pinned) return;
      fx[id] += (W / 2 - pts[id].x) * 0.012; fy[id] += (H / 2 - pts[id].y) * 0.012;
      pts[id].x += Math.max(-6, Math.min(6, fx[id]));
      pts[id].y += Math.max(-6, Math.min(6, fy[id]));
    });
  }
  const layout = {};
  g.nodes.forEach(function (n) { const p = pts[n.id]; layout[n.id] = { x: Math.max(0, Math.min(W - 68, p.x - 34)), y: Math.max(0, Math.min(H - 68, p.y - 34)), w: 68, h: 68 }; });
  topoMindCache = { sig: sig, layout: layout, H: H };
  return topoMindCache;
}
// مسیر منحنی خط در نمای ذهن — از مرکز نورون به مرکز نورون. /*v2.36-TOPOVIEW*/
function topoMindEdgePath(a, b, id) {
  const x1 = a.x + a.w / 2, y1 = a.y + a.h / 2, x2 = b.x + b.w / 2, y2 = b.y + b.h / 2;
  const bow = 16 + Math.abs(topoEdgeFan(id)) * 0.5;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + bow;
  return 'M' + x1 + ' ' + y1 + ' Q' + mx + ' ' + my + ' ' + x2 + ' ' + y2;
}
// نقطه رویداد در مختصات جهان بوم (با مقیاس transform). /*v2.36-TOPOVIEW*/
function topoWorldPoint(ev) {
  const w = document.getElementById('topoWorld');
  if (!w) return { x: 0, y: 0 };
  const r = w.getBoundingClientRect();
  const s = r.width / TOPO_W || 1;
  return { x: (ev.clientX - r.left) / s, y: (ev.clientY - r.top) / s };
}
// جهان بوم را به عرض wrap می‌چسباند و ارتفاع wrap را ست می‌کند. /*v2.36-TOPOVIEW*/
function topoFitWorld() {
  const wrap = document.getElementById('topoWrap'), world = document.getElementById('topoWorld');
  if (!wrap || !world || !wrap.clientWidth) return;
  const s = Math.min(1.6, wrap.clientWidth / TOPO_W);
  world.style.transform = 'scale(' + s + ')';
  wrap.style.height = Math.round((topoWorldH || 560) * s) + 'px';
}
// جابه‌جایی عنصر گره هنگام درگ — کارت HTML یا گروه SVG. /*v2.36-TOPOVIEW*/
function topoMoveNodeEl(id, L) {
  const world = document.getElementById('topoWorld');
  if (!world) return;
  const el = world.querySelector('[data-id="' + CSS.escape(id) + '"]');
  if (!el) return;
  if (topoViewGet() === 'mind') el.setAttribute('transform', 'translate(' + (L.x + L.w / 2) + ',' + (L.y + L.h / 2) + ')');
  else { el.style.left = L.x + 'px'; el.style.top = L.y + 'px'; }
}
// مجموعه گره‌های نورافکن (سلامت/جست‌وجو) برای کم‌نورکردن بقیه. /*v2.36-TOPOVIEW*/
function topoSpotSet(g) {
  const spotSet = {};
  if (topoState.spotlight) {
    const ids = topoState.spotlight === 'uncovered' ? g.uncovered.map(function (n) { return 'unit:' + n; })
      : topoState.spotlight === 'unreg' ? (g.unreg || []).map(function (n) { return 'unreg:' + n; })
      : topoState.spotlight === 'ownerless' ? g.ownerless.map(function (id) { return 'category:' + id; })
      : g.sslSoon.map(function (id) { return 'server:' + id; });
    ids.forEach(function (id) { spotSet[id] = true; });
    g.edges.forEach(function (e) { if (spotSet[e.from] || spotSet[e.to]) { spotSet[e.from] = true; spotSet[e.to] = true; } });
  }
  return spotSet;
}
// HTML کارت گره در نمای بوم — عین موکاپ (آیکون + تیتر + زیرعنوان + تگ‌ها). /*v2.36-TOPOVIEW*/
function topoNodeCardHtml(n, L, ctx) {
  const collapsed = n.kind === 'group' && !!topoState.collapsed[n.dataId];
  const members = n.kind === 'group' ? poolEffectiveMembers(n.data) : [];
  const dim = (topoState.spotlight && !ctx.spotSet[n.id]) || (ctx.q && !ctx.hitSet[n.id]);
  const sel = topoCardNode === n.id;
  const meta = [];
  if (n.kind === 'server') {
    const st = serverEffStatus(n.data);
    if (st === 'down') meta.push('<span class="tag st-down">قطع</span>');
    else if (st === 'retired') meta.push('<span class="tag">خارج از سرویس</span>');
    if (n.data.sysVersion) meta.push('<span class="tag">' + esc(n.data.sysVersion) + '</span>');
  }
  if (n.kind === 'group') meta.push('<span class="tag">' + faNum(members.length) + ' عضو</span>');
  if (n.kind === 'category') meta.push('<span class="tag">' + faNum((n.data.topics || []).length) + ' موضوع</span>');
  if (n.kind === 'unreg') meta.push('<span class="tag">ثبت نشده</span>');
  let h = '<div class="topo-node topo-k-' + n.kind + (dim ? ' topo-dim' : '') + (ctx.hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" style="left:' + L.x + 'px;top:' + L.y + 'px" title="' + esc(n.label + (n.sub ? ' — ' + n.sub : '')) + '">'
    + '<div class="n-head"><div class="n-ico">' + (TOPO_ICONS[n.kind] || TOPO_ICONS.server) + '</div><div class="n-text"><div class="n-title">' + esc(n.label) + '</div><div class="n-sub">' + esc(n.sub || '') + '</div></div></div>';
  if (meta.length) h += '<div class="n-meta">' + meta.join('') + '</div>';
  if (n.kind === 'group') {
    h += '<button class="grp-btn" type="button" data-grp="' + esc(n.dataId) + '">' + (collapsed ? '＋ باز کردن گروه — دیدن اعضا' : '－ جمع کردن گروه') + '</button>';
    if (!collapsed) members.forEach(function (mid) {
      const r = (admin.roster || []).find(function (x) { return x.id === mid; }) || {};
      h += '<div class="topo-member">• ' + esc(r.name || mid) + '</div>';
    });
  }
  h += '<span class="port in" title="ورودی اتصال"></span><span class="port out" title="خروجی اتصال — برای وصل کردن بکشید"></span></div>';
  return h;
}
'''
n += rep(T, "function topoRenderSvg(g) {", JS_HELPERS + "function topoRenderSvg(g) {")

# ── ۴) دیسپچر + دو رندر جدا (جایگزینی topoRenderSvg کهنه) ──
OLD_RENDER_START = "function topoRenderSvg(g) {\n  const svg = document.getElementById('topoSvg');"
OLD_RENDER_END = "  topoBindSvg();\n}"
n += rep_span(T, OLD_RENDER_START, OLD_RENDER_END, r'''function topoRenderSvg(g) {
  const svg = document.getElementById('topoSvg');
  const wrap = document.getElementById('topoWrap');
  const world = document.getElementById('topoWorld');
  if (!svg || !wrap || !world) return;
  const mind = topoViewGet() === 'mind';
  wrap.classList.toggle('topo-mind', mind);
  const sec = document.getElementById('view-topomap');
  if (sec) sec.classList.toggle('topo-mind', mind);
  const laid = mind ? topoLayoutMind(g) : topoLayoutGraph(g, topoMeasuredH);
  topoLayout = laid.layout;
  topoWorldH = laid.H;
  world.style.width = TOPO_W + 'px';
  world.style.height = laid.H + 'px';
  svg.setAttribute('viewBox', '0 0 ' + TOPO_W + ' ' + laid.H);
  svg.setAttribute('width', TOPO_W);
  svg.setAttribute('height', laid.H);
  topoMeasureDone = false;
  if (mind) topoRenderMind(g, laid); else topoRenderCanvas(g, laid);
  topoFitWorld();
}
// رندر نمای بوم — کارت‌های HTML روی لایه SVG خط‌ها (عین موکاپ). /*v2.36-TOPOVIEW*/
function topoRenderCanvas(g, laid) {
  const svg = document.getElementById('topoSvg');
  const nodesEl = document.getElementById('topoNodes');
  const visible = {};
  g.nodes.forEach(function (n) { visible[n.id] = topoVisible(n) && topoState.layers[n.kind] && !!laid.layout[n.id]; });
  const spotSet = topoSpotSet(g);
  const q = norm(topoState.search || '');
  const hitSet = {};
  if (q) g.nodes.forEach(function (n) { if (norm(n.label || '').indexOf(q) >= 0) hitSet[n.id] = true; });
  const collapsedGroups = topoState.collapsed;
  let h = '';
  const colTitles = ['اشخاص، گروه‌ها و نقش‌ها', 'واحدها و ساختمان‌ها', 'سرورها و سامانه‌ها', 'دسته‌ها و دسترسی‌ها'];
  [0, 1, 2, 3].forEach(function (c) {
    const cx = TOPO_W - 24 - TOPO_NODE_W - c * TOPO_COL_STEP + TOPO_NODE_W / 2;
    h += '<text x="' + cx + '" y="30" text-anchor="middle" class="topo-col-head">' + colTitles[c] + '</text>';
  });
  g.edges.forEach(function (e) {
    const a = laid.layout[e.from], b = laid.layout[e.to];
    if (!a || !b || !visible[e.from] || !visible[e.to]) return;
    if (e.from.indexOf('group:') === 0 && collapsedGroups[e.from.slice(6)]) return;
    if (e.to.indexOf('group:') === 0 && collapsedGroups[e.to.slice(6)]) return;
    const dim = (topoState.spotlight && !spotSet[e.from] && !spotSet[e.to]) || (q && !hitSet[e.from] && !hitSet[e.to]);
    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (dim ? ' topo-dim' : '') + '" d="' + topoEdgePath(a, b, e.id) + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';
  });
  svg.innerHTML = h;
  let nh = '';
  g.nodes.forEach(function (n) {
    const L = laid.layout[n.id];
    if (!L || !visible[n.id]) return;
    nh += topoNodeCardHtml(n, L, { spotSet: spotSet, hitSet: hitSet, q: q });
  });
  nodesEl.innerHTML = nh;
  nodesEl.querySelectorAll('.grp-btn').forEach(function (t) {
    t.addEventListener('click', function (ev) {
      ev.stopPropagation();
      const id = t.dataset.grp;
      topoState.collapsed[id] = !topoState.collapsed[id];
      try { localStorage.setItem('kb-topo-collapsed-v1', JSON.stringify(topoState.collapsed)); } catch (e) {}
      renderTopoMap();
    });
  });
  /* پاس دوم: ارتفاع واقعی کارت‌ها (تیتر دوخطی) — چیدمان با ارتفاع اندازه‌گرفته‌شده از نو. */
  requestAnimationFrame(function () {
    if (topoDrag || !topoGraph || topoViewGet() !== 'canvas') return;
    let changed = false;
    nodesEl.querySelectorAll('.topo-node').forEach(function (el) {
      const id = el.dataset.id, hh = el.offsetHeight;
      if (hh && (!topoMeasuredH[id] || Math.abs(topoMeasuredH[id] - hh) > 1)) { topoMeasuredH[id] = hh; changed = true; }
    });
    if (changed && !topoMeasureDone) { topoMeasureDone = true; topoRenderSvg(topoGraph); }
  });
}
// رندر نمای ذهن — نورون‌های درخشان در چیدمان آزاد (عین موکاپ). /*v2.36-TOPOVIEW*/
function topoRenderMind(g, laid) {
  const svg = document.getElementById('topoSvg');
  const nodesEl = document.getElementById('topoNodes');
  if (nodesEl) nodesEl.innerHTML = '';
  const visible = {};
  g.nodes.forEach(function (n) { visible[n.id] = topoVisible(n) && topoState.layers[n.kind] && !!laid.layout[n.id]; });
  const spotSet = topoSpotSet(g);
  const q = norm(topoState.search || '');
  const hitSet = {};
  if (q) g.nodes.forEach(function (n) { if (norm(n.label || '').indexOf(q) >= 0) hitSet[n.id] = true; });
  const collapsedGroups = topoState.collapsed;
  const wsum = {};
  g.edges.forEach(function (e) { if (e.weight) { wsum[e.from] = (wsum[e.from] || 0) + e.weight; wsum[e.to] = (wsum[e.to] || 0) + e.weight; } });
  let h = '';
  g.edges.forEach(function (e) {
    const a = laid.layout[e.from], b = laid.layout[e.to];
    if (!a || !b || !visible[e.from] || !visible[e.to]) return;
    if (e.from.indexOf('group:') === 0 && collapsedGroups[e.from.slice(6)]) return;
    if (e.to.indexOf('group:') === 0 && collapsedGroups[e.to.slice(6)]) return;
    const prune = (e.kind === 'coverage' || e.kind === 'owner') && e.weight === 0 && e.lastUsed === 0;
    const w = (1.4 + Math.min(e.weight, 12) * 0.45).toFixed(1);
    const dim = (topoState.spotlight && !spotSet[e.from] && !spotSet[e.to]) || (q && !hitSet[e.from] && !hitSet[e.to]);
    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoMindEdgePath(a, b, e.id) + '" stroke-width="' + w + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';
    if (prune) {
      const mx = (a.x + b.x + a.w) / 2, my = (a.y + b.y + a.h) / 2;
      h += '<text class="topo-edge-label" x="' + mx + '" y="' + (my - 4) + '" text-anchor="middle">کاندید هرس — بدون تیکت</text>';
    }
  });
  g.edges.forEach(function (e) {
    const a = laid.layout[e.from], b = laid.layout[e.to];
    if (!a || !b || !visible[e.from] || !visible[e.to] || !e.ticketIds || !e.ticketIds.length) return;
    e.ticketIds.forEach(function (code, i) {
      h += '<circle r="4.5" class="topo-pulse"><title>تیکت ' + esc(code) + '</title><animateMotion dur="4s" begin="' + (i * 1.6) + 's" repeatCount="indefinite" path="' + topoMindEdgePath(a, b, e.id) + '"/></circle>';
    });
  });
  g.nodes.forEach(function (n) {
    const L = laid.layout[n.id];
    if (!L || !visible[n.id]) return;
    const r = 14 + Math.min(10, Math.sqrt(wsum[n.id] || 0) * 2);
    const cxp = L.x + L.w / 2, cyp = L.y + L.h / 2;
    const fresh = g.freshIds[n.dataId] || g.freshIds[n.id];
    const anomaly = g.anomalies.indexOf(n.id) >= 0;
    const dim = (topoState.spotlight && !spotSet[n.id]) || (q && !hitSet[n.id]);
    const sel = topoCardNode === n.id;
    let label = n.label, sub = n.sub || '';
    if (label.length > 22) label = label.slice(0, 21) + '…';
    if (sub.length > 26) sub = sub.slice(0, 25) + '…';
    h += '<g class="topo-node gnode topo-k-' + n.kind + (dim ? ' topo-dim' : '') + (hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" transform="translate(' + cxp + ',' + cyp + ')">'
      + '<circle class="topo-halo" r="26"></circle>'
      + '<circle class="topo-core" r="' + r.toFixed(1) + '"></circle>'
      + (fresh ? '<circle class="topo-fresh-ring" r="' + (r + 4).toFixed(1) + '"></circle>' : '')
      + (anomaly ? '<circle class="topo-anom-ring" r="' + (r + 5).toFixed(1) + '"></circle>' : '')
      + '<title>' + esc(n.label + (n.sub ? ' — ' + n.sub : '')) + '</title>'
      + '<text class="topo-mlabel" y="' + (r + 20).toFixed(1) + '" text-anchor="middle">' + esc(label) + '</text>'
      + (sub ? '<text class="topo-msub" y="' + (r + 36).toFixed(1) + '" text-anchor="middle">' + esc(sub) + '</text>' : '')
      + '</g>';
  });
  svg.innerHTML = h;
}''')
print('visual part3 js renderers: %d OK' % n)

# ── ۵) هندلرهای دنیای تازه (درگ/اتصال/کارت روی #topoWorld) ──
n += rep_span(T,
"function topoBindSvg() {\n  const svg = document.getElementById('topoSvg');",
"  svg.addEventListener('pointercancel', function () { topoDrag = null; topoWire = null; const tmp = document.getElementById('topoWireTmp'); if (tmp) tmp.remove(); });\n  wrap.addEventListener('dragover', function (ev) { ev.preventDefault(); });\n  wrap.addEventListener('drop', function (ev) {\n    ev.preventDefault();\n    const kind = ev.dataTransfer.getData('text/topo-kind');\n    if (kind) topoCreateNode(kind);\n  });\n}",
r'''function topoBindSvg() {
  const world = document.getElementById('topoWorld');
  const svg = document.getElementById('topoSvg');
  const wrap = document.getElementById('topoWrap');
  if (!world || !svg || world.dataset.topoBound) return;
  world.dataset.topoBound = '1';
  world.addEventListener('pointerdown', function (ev) {
    if (ev.target.closest('.grp-btn')) return;
    const g = ev.target.closest('.topo-node');
    if (!g) { topoCloseCard(); return; }
    const id = g.dataset.id;
    if (topoState.lineKind && supOnly()) {
      topoWire = { from: id, kind: topoState.lineKind, x: 0, y: 0 };
      ev.preventDefault();
      return;
    }
    if (!supOnly()) return;
    const p = topoWorldPoint(ev);
    const L = topoLayout[id];
    if (!L) return;
    topoDrag = { id: id, startX: p.x, startY: p.y, origX: L.x, origY: L.y, moved: 0 };
    try { world.setPointerCapture(ev.pointerId); } catch (e) {}
    ev.preventDefault();
  });
  world.addEventListener('pointermove', function (ev) {
    if (topoWire) {
      const p = topoWorldPoint(ev);
      topoWire.x = p.x; topoWire.y = p.y;
      let tmp = document.getElementById('topoWireTmp');
      if (!tmp) { tmp = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tmp.id = 'topoWireTmp'; tmp.setAttribute('stroke', '#f39c12'); tmp.setAttribute('stroke-width', '2'); tmp.setAttribute('stroke-dasharray', '6 4'); svg.appendChild(tmp); }
      const a = topoLayout[topoWire.from];
      if (a) { tmp.setAttribute('x1', a.x + a.w / 2); tmp.setAttribute('y1', a.y + a.h / 2); tmp.setAttribute('x2', p.x); tmp.setAttribute('y2', p.y); }
      return;
    }
    if (!topoDrag) return;
    const p = topoWorldPoint(ev);
    const dx = p.x - topoDrag.startX, dy = p.y - topoDrag.startY;
    topoDrag.moved = Math.max(topoDrag.moved, Math.abs(dx) + Math.abs(dy));
    if (topoDrag.moved < 4) return;
    const L = topoLayout[topoDrag.id];
    if (!L) return;
    L.x = Math.max(0, Math.min(TOPO_W - L.w, topoDrag.origX + dx));
    L.y = Math.max(0, topoDrag.origY + dy);
    topoMoveNodeEl(topoDrag.id, L);
    if (!topoDrag.raf) topoDrag.raf = requestAnimationFrame(function () { topoDrag.raf = null; if (topoDrag) topoRenderSvg(topoGraph); });
  });
  const endDrag = function (ev) {
    if (topoWire) {
      const w = topoWire; topoWire = null;
      const tmp = document.getElementById('topoWireTmp'); if (tmp) tmp.remove();
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const g = el ? el.closest('.topo-node') : null;
      if (g && g.dataset.id !== w.from) topoConnect(w.from, g.dataset.id, w.kind);
      return;
    }
    if (!topoDrag) return;
    const d = topoDrag; topoDrag = null;
    if (d.moved < 5) { topoOpenCard(d.id); return; }
    const L = topoLayout[d.id];
    if (L) topoSavePos(d.id, L.x, L.y);
    renderTopoMap();
  };
  world.addEventListener('pointerup', endDrag);
  world.addEventListener('pointercancel', function () { topoDrag = null; topoWire = null; const tmp = document.getElementById('topoWireTmp'); if (tmp) tmp.remove(); });
  wrap.addEventListener('dragover', function (ev) { ev.preventDefault(); });
  wrap.addEventListener('drop', function (ev) {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData('text/topo-kind');
    if (kind) topoCreateNode(kind);
  });
}''')

# ── ۶) جای کارت شناور نسبت به دنیای مقیاس‌پذیر ──
n += rep(T,
"""  card.style.display = 'block';
  if (L && svg) {
    const r = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const sx = r.width / TOPO_W, sy = r.height / (topoLayoutGraphH() || 560);
    let left = (L.x + L.w) * sx + 8, top = L.y * sy;
    left = Math.max(8, Math.min(wr.width - 316, left));
    top = Math.max(8, Math.min(wr.height - 120, top));
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }""",
"""  card.style.display = 'block';
  if (L) {
    const world = document.getElementById('topoWorld');
    const wr = wrap.getBoundingClientRect(), wrd = world ? world.getBoundingClientRect() : wr;
    const s = wrd.width / TOPO_W || 1;
    let left = (wrd.left - wr.left) + (L.x + L.w) * s + 8, top = (wrd.top - wr.top) + L.y * s;
    left = Math.max(8, Math.min(wr.width - 316, left));
    top = Math.max(8, Math.min(wr.height - 120, top));
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }""")

# ── ۷) نوار سلامت به‌سبک موکاپ ذهن (۴ چیپ با بج) + شمار به stat-mini ──
n += rep_span(T,
"function topoRenderHealth(g) {\n  const el = document.getElementById('topoHealth');",
"  el.querySelectorAll('[data-spot]').forEach(function (b) {\n    b.onclick = function () {\n      const k = b.dataset.spot;\n      topoState.spotlight = (topoState.spotlight === k || k === '') ? null : k;\n      renderTopoMap();\n    };\n  });\n}",
r'''function topoRenderHealth(g) {
  const el = document.getElementById('topoHealth');
  const stat = document.getElementById('topoStatMini');
  if (stat) stat.innerHTML = '<b>' + faNum(g.nodes.length) + '</b> گره روی نقشه · <b>' + faNum(g.edges.length) + '</b> اتصال روی نقشه';
  if (!el) return;
  const chip = function (key, label, cnt, warn, amber) {
    return '<button type="button" class="topo-chip' + (warn ? ' warn' : '') + (amber ? ' amber' : '') + (topoState.spotlight === key ? ' on' : '') + '" data-spot="' + key + '">' + label + ' <span class="n">' + faNum(cnt) + '</span></button>';
  };
  el.innerHTML = '<span class="hlabel">سلامت سامانه:</span>'
    + chip('uncovered', 'واحد بی‌پوشش', g.uncovered.length, g.uncovered.length > 0, false)
    + chip('ownerless', 'دسته بی‌مالک', g.ownerless.length, g.ownerless.length > 0, false)
    + chip('ssl', 'SSL در شرف انقضا', g.sslSoon.length, g.sslSoon.length > 0, true)
    + chip('unreg', 'نام ثبت‌نشده', (g.unreg || []).length, (g.unreg || []).length > 0, false);
  el.querySelectorAll('[data-spot]').forEach(function (b) {
    b.onclick = function () {
      const k = b.dataset.spot;
      topoState.spotlight = (topoState.spotlight === k) ? null : k;
      renderTopoMap();
    };
  });
}''')

# ── ۸) لجند = جعبه‌ابزار تازه (چیپ‌های نوار لایه‌ها + ردیف‌های پنل کناری ذهن) ──
n += rep_span(T,
"function topoRenderLegend(g) {\n  const el = document.getElementById('topoLegend');",
"  const sel = document.getElementById('topoLegLineKind');\n  if (sel) sel.onchange = function () { topoSetLineKind(sel.value); };\n}",
r'''function topoRenderLegend(g) {
  const counts = {};
  g.nodes.forEach(function (n) { counts[n.kind] = (counts[n.kind] || 0) + 1; });
  const chips = document.getElementById('topoLayerFilters');
  if (chips) {
    chips.innerHTML = Object.keys(TOPO_KIND_FA).map(function (kind) {
      const off = !topoState.layers[kind];
      return '<span class="chip-wrap"><button type="button" class="chip' + (off ? ' off' : '') + '" data-t="' + kind + '" data-leg-filter="' + kind + '" title="چشم — نمایش/پنهان کردن همین نوع"><span class="dot"></span>' + TOPO_KIND_FA[kind] + ' <span class="cnt">' + faNum(counts[kind] || 0) + '</span></button>'
        + '<button type="button" class="chip-add" data-leg-add="' + kind + '" title="ساخت گره تازه همین نوع">＋</button>'
        + '<button type="button" class="chip-add" data-leg-mgr="' + kind + '" title="مدیریت فهرست مرجع همین نوع">⚙</button></span>';
    }).join('');
  }
  const side = document.getElementById('topoSideLegend');
  if (side) {
    side.innerHTML = Object.keys(TOPO_KIND_FA).map(function (kind) {
      const off = !topoState.layers[kind];
      return '<div class="topo-leg-row' + (off ? ' off' : '') + '" draggable="true" data-leg="' + kind + '">'
        + '<span class="topo-dot" style="background:' + TOPO_KIND_COLOR[kind] + ';box-shadow:0 0 0 3px ' + TOPO_KIND_COLOR[kind] + '2e"></span>'
        + '<span class="nm" data-leg-filter="' + kind + '" title="چشم — نمایش/پنهان کردن همین نوع">' + TOPO_KIND_FA[kind] + '</span>'
        + '<span class="cnt">' + faNum(counts[kind] || 0) + '</span>'
        + '<button type="button" class="mini" data-leg-add="' + kind + '" title="ساخت گره تازه همین نوع">＋</button>'
        + '<button type="button" class="mini" data-leg-mgr="' + kind + '" title="مدیریت فهرست مرجع همین نوع">⚙</button></div>';
    }).join('');
  }
  const bind = function (root) {
    if (!root) return;
    root.querySelectorAll('[data-leg-filter]').forEach(function (s) {
      s.onclick = function () {
        const k = s.dataset.legFilter;
        topoState.layers[k] = !topoState.layers[k];
        renderTopoMap();
      };
    });
    root.querySelectorAll('[data-leg-add]').forEach(function (b) { b.onclick = function () { topoCreateNode(b.dataset.legAdd); }; });
    root.querySelectorAll('[data-leg-mgr]').forEach(function (b) { b.onclick = function () { topoManageKind(b.dataset.legMgr); }; });
    root.querySelectorAll('[data-leg]').forEach(function (row) {
      row.addEventListener('dragstart', function (ev) { ev.dataTransfer.setData('text/topo-kind', row.dataset.leg); });
    });
  };
  bind(chips); bind(side);
}''')

# ── ۹) topoInit: حذف ساخت چک‌باکس‌های لایه + listener تغییر اندازه ──
n += rep(T,
"""  const layers = document.getElementById('topoLayerFilters');
  if (layers) {
    layers.innerHTML = Object.keys(TOPO_KIND_FA).map(function (k) {
      return '<label data-lay="' + k + '"><input type="checkbox" ' + (topoState.layers[k] ? 'checked' : '') + '> ' + TOPO_KIND_FA[k] + '</label>';
    }).join('');
    layers.querySelectorAll('[data-lay]').forEach(function (l) {
      l.querySelector('input').onchange = function (ev) {
        topoState.layers[l.dataset.lay] = ev.target.checked;
        l.classList.toggle('off', !ev.target.checked);
        renderTopoMap();
      };
    });
  }""",
"""  window.addEventListener('resize', topoFitWorld);""")

print('visual part4-5: %d OK' % n)
