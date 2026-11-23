#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TOPOVISUAL v2.36 — پولیش گرافیکی نقشه سامانه (بوم + ذهن) عین موکاپ‌ها.
دستور کاربر ۲۲ نوامبر ۱۲:۴۶ EST: «مشکل طرحیه که ساختی، توی موکاپ گرافیک
به شدت زیباست، اما در واقعیت اصلا جالب نشده». مقدارها دقیقاً از موکاپ‌ها
خوانده شده‌اند (ts-spaces/mkhp-nqshh-smnh و mkhp-nmy-dhhn)، نه حدس:
  - خط ذهن موکاپ: سبز-خاکستری #8aa393 (تیره #4d7a63)، پایه ۱٫۱، تیکت
    1.1+w*0.5 (سقف ۸٫۵)، شفافیت w=0 → ۰٫۱۵ وگرنه 0.35+min(0.6,w*0.05)؛
    خط‌ها توپر، فقط هرس نقطه‌چین؛ طلایی فقط .hot (مسیر کانونی).
  - خط بوم موکاپ: ۲px با accent برای هایلایت؛ در بیلد ۱٫۸/۰٫۸ بود — به
    ۱٫۵/۰٫۵۵ می‌رسد (نازک + کم‌رنگ).
  - هاله موکاپ: هر نورون هاله دارد (r=10، opacity .28)؛ در بیلد فقط گره‌های
    کامل هاله داشتند و نقطه‌های زوم دور خشک بودند — هاله ملایم (r=11،
    opacity .16، بدون تنفس) به همه نقطه‌ها می‌رسد؛ هاله گره کامل هم
    چسبیده به هسته می‌شود (r = هسته+۲) عین موکاپ.
  - گرید نقطه‌ای موکاپ نرم‌تر است: نقطه ۱px، فاصله ۳۰px، آلفا ۰٫۱۰/۰٫۰۹.
  - برچسب ذهن: stroke پس‌زمینه صحنه (#f7faf6 / #0c1410) نه var(--card)؛
    هسته: stroke صحنه ۲px؛ سایه کارت در تم تیره rgba(0,0,0,.45).
Idempotent + fail-loud؛ مارکر v2.36-TOPOVISUAL.
"""
import sys

TPL = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'

def rep(t, old, new, name):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != 1: raise SystemExit('FAIL ' + name + ': anchor count %d' % t.count(old))
    return t.replace(old, new), True

def rep_n(t, old, new, name, n):
    if new in t:
        print('SKIP ' + name); return t, False
    if old not in t: raise SystemExit('FAIL ' + name + ': anchor missing')
    if t.count(old) != n: raise SystemExit('FAIL ' + name + ': anchor count %d (want %d)' % (t.count(old), n))
    return t.replace(old, new), True

t = open(TPL, encoding='utf-8').read()
n = 0
# ۱) متغیر رنگ خط ذهن + گرید نرم‌تر (روشن).
t, ok = rep(t,
  "--tc-grid:rgba(30,50,70,.14);--tc-amber:#d97706;--tc-red:#d43a2f}",
  "--tc-grid:rgba(30,50,70,.10);--tc-amber:#d97706;--tc-red:#d43a2f;--tc-edge:#8aa393} /*v2.36-TOPOVISUAL: خط ذهن سبز-خاکستری موکاپ؛ گرید نرم‌تر*/",
  'tc-edge-light')
n += ok
# ۲) همان، تم تیره.
t, ok = rep(t,
  "--tc-grid:rgba(190,215,235,.12);--tc-amber:#f2a93b;--tc-red:#ff6a5e}",
  "--tc-grid:rgba(190,215,235,.09);--tc-amber:#f2a93b;--tc-red:#ff6a5e;--tc-edge:#4d7a63} /*v2.36-TOPOVISUAL*/",
  'tc-edge-dark')
n += ok
# ۳) گرید نقطه‌ای: نقطه ۱px، فاصله ۳۰px (در هر سه قانون پس‌زمینه).
t, ok = rep_n(t,
  "radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px",
  "radial-gradient(circle,var(--tc-grid) 1px,transparent 1.2px) 0 0/30px 30px",
  'grid-spacing', 3)
n += ok
# ۴) خط بوم: نازک‌تر و کم‌رنگ‌تر عین موکاپ.
t, ok = rep(t,
  ".topo-edge{fill:none;stroke:#aeb9c2;stroke-width:1.8;stroke-opacity:.8}",
  ".topo-edge{fill:none;stroke:#aeb9c2;stroke-width:1.5;stroke-opacity:.55} /*v2.36-TOPOVISUAL: خط بوم نازک‌تر و کم‌رنگ‌تر عین موکاپ*/",
  'canvas-edge-thin')
n += ok
# ۵) خط ذهن: رنگ موکاپ + نازک؛ همه خط‌ها توپر؛ طلایی فقط کانونی.
#    (سلکتور با .topo-svg است تا از قانون‌های دش نوع‌ها (۴ کلاس) ببرد.)
t, ok = rep(t,
  ".topo-wrap.topo-mind .topo-edge{stroke-width:2}",
  ".topo-wrap.topo-mind .topo-edge{stroke:var(--tc-edge);stroke-width:1.4} /*v2.36-TOPOVISUAL: خط ذهن هم‌رنگ موکاپ + نازک*/\n.topo-wrap.topo-mind .topo-svg .topo-edge.k-depends,.topo-wrap.topo-mind .topo-svg .topo-edge.k-member,.topo-wrap.topo-mind .topo-svg .topo-edge.k-access{stroke-dasharray:none} /*v2.36-TOPOVISUAL: در ذهن همه خط‌ها توپر — فقط هرس نقطه‌چین است*/\n.topo-wrap.topo-mind .topo-svg .topo-edge.topo-hot{stroke:var(--tc-amber);stroke-opacity:1} /*v2.36-TOPOVISUAL: طلایی فقط مسیر کانونی*/",
  'mind-edge-base')
n += ok
# ۶) هرس در ذهن: هم‌رنگ خط با شفافیت کم — دیگر طلایی ضخیم نیست.
t, ok = rep(t,
  ".topo-wrap.topo-mind .topo-edge.k-prune{stroke-dasharray:4 4;stroke:#c9a227}",
  ".topo-wrap.topo-mind .topo-edge.k-prune{stroke-dasharray:4 4;stroke:var(--tc-edge);stroke-opacity:.35} /*v2.36-TOPOVISUAL: هرس هم‌رنگ خط با شفافیت کم*/",
  'mind-prune-soft')
n += ok
# ۷) هاله ملایم نقطه‌های زوم دور (CSS).
t, ok = rep(t,
  ".topo-svg .gnode .topo-halo{opacity:.28;transform-box:fill-box;transform-origin:center}",
  ".topo-svg .gnode .topo-halo{opacity:.28;transform-box:fill-box;transform-origin:center}\n.topo-svg .gnode .topo-dot-halo{opacity:.16;transform-box:fill-box;transform-origin:center} /*v2.36-TOPOVISUAL: هاله ملایم نقطه‌های زوم دور — همه گره‌ها هاله دارند عین موکاپ*/",
  'dot-halo-css')
n += ok
# ۸) هاله ملایم نقطه‌ها (JS — کلاس جدا از topo-halo تا چک V236-29 دست‌نخورده بماند).
t, ok = rep(t,
  """h += gCls + '<circle class="topo-dot-hit" r="16" fill="transparent"></circle><circle class="topo-dot" r="5" fill="' + (TOPO_KIND_COLOR[n.kind] || '#8a8f98') + '"></circle><title>'""",
  """h += gCls + '<circle class="topo-dot-hit" r="16" fill="transparent"></circle><circle class="topo-dot-halo" r="11" fill="' + (TOPO_KIND_COLOR[n.kind] || '#8a8f98') + '"></circle><circle class="topo-dot" r="5" fill="' + (TOPO_KIND_COLOR[n.kind] || '#8a8f98') + '"></circle><title>' /*v2.36-TOPOVISUAL*/""",
  'dot-halo-js')
n += ok
# ۹) هاله گره کامل چسبیده به هسته (r = هسته+۲) عین موکاپ.
t, ok = rep(t,
  """+ '<circle class="topo-halo" r="26"></circle>'""",
  """+ '<circle class="topo-halo" r="' + (r + 2).toFixed(1) + '"></circle>' /*v2.36-TOPOVISUAL: هاله چسبیده به هسته عین موکاپ*/""",
  'halo-radius')
n += ok
# ۱۰) عرض و شفافیت وزن‌محور خط ذهن + کلاس کانونی (JS).
t, ok = rep(t,
  """    const w = (1.4 + Math.min(e.weight, 12) * 0.45).toFixed(1);
    const dim = (topoState.spotlight && !spotSet[e.from] && !spotSet[e.to]) || (q && !hitSet[e.from] && !hitSet[e.to]);
    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoMindEdgePath(a, b, e.id) + '" stroke-width="' + w + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight) + (prune ? ' — کاندید هرس (بدون تیکت)' : '')) + '</title></path>';""",
  """    const w = (1.1 + Math.min(e.weight, 12) * 0.5).toFixed(1); /*v2.36-TOPOVISUAL: عرض عین موکاپ — پایه ۱٫۱، فقط جریان تیکت ضخیم می‌شود*/
    const hot = topoState.spotlight && (spotSet[e.from] || spotSet[e.to]); /*v2.36-TOPOVISUAL: مسیر کانونی*/
    const op = e.weight === 0 ? '0.15' : (0.35 + Math.min(0.6, e.weight * 0.05)).toFixed(2); /*v2.36-TOPOVISUAL: شفافیت عین موکاپ — خط بی‌تیکت محو*/
    const dim = (topoState.spotlight && !spotSet[e.from] && !spotSet[e.to]) || (q && !hitSet[e.from] && !hitSet[e.to]);
    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (hot ? ' topo-hot' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoMindEdgePath(a, b, e.id) + '" stroke-width="' + w + '" opacity="' + op + '"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight) + (prune ? ' — کاندید هرس (بدون تیکت)' : '')) + '</title></path>';""",
  'mind-edge-width-opacity')
n += ok
# ۱۱) حاشیه هسته در ذهن هم‌رنگ صحنه (۲px) عین موکاپ.
t, ok = rep(t,
  ".topo-svg .gnode .topo-core{stroke:var(--card);stroke-width:1.5}",
  ".topo-svg .gnode .topo-core{stroke:var(--card);stroke-width:1.5}\n.topo-wrap.topo-mind .topo-svg .gnode .topo-core{stroke:#f7faf6;stroke-width:2} /*v2.36-TOPOVISUAL: حاشیه هسته هم‌رنگ صحنه عین موکاپ*/\n[data-theme=\"dark\"] .topo-wrap.topo-mind .topo-svg .gnode .topo-core{stroke:#0c1410}",
  'mind-core-stroke')
n += ok
# ۱۲) هاله برچسب ذهن هم‌رنگ پس‌زمینه صحنه عین موکاپ.
t, ok = rep(t,
  ".topo-msub{font-size:11px;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}",
  ".topo-msub{font-size:11px;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}\n.topo-wrap.topo-mind .topo-mlabel,.topo-wrap.topo-mind .topo-msub{stroke:#f7faf6} /*v2.36-TOPOVISUAL: هاله برچسب هم‌رنگ صحنه عین موکاپ*/\n[data-theme=\"dark\"] .topo-wrap.topo-mind .topo-mlabel,[data-theme=\"dark\"] .topo-wrap.topo-mind .topo-msub{stroke:#0c1410}",
  'mind-label-halo')
n += ok
# ۱۳) سایه کارت بوم در تم تیره عین موکاپ.
t, ok = rep(t,
  ".topo-nodes .topo-node{position:absolute;left:0;top:0;width:260px;background:var(--card);border:1.5px solid var(--line);border-radius:12px;padding:7px 10px 6px;cursor:grab;user-select:none;box-shadow:0 3px 10px rgba(16,32,44,.10)}",
  ".topo-nodes .topo-node{position:absolute;left:0;top:0;width:260px;background:var(--card);border:1.5px solid var(--line);border-radius:12px;padding:7px 10px 6px;cursor:grab;user-select:none;box-shadow:0 3px 10px rgba(16,32,44,.10)}\n[data-theme=\"dark\"] .topo-nodes .topo-node{box-shadow:0 3px 10px rgba(0,0,0,.45)} /*v2.36-TOPOVISUAL: سایه کارت در تم تیره عین موکاپ*/",
  'dark-node-shadow')
n += ok
open(TPL, 'w', encoding='utf-8').write(t)
print('OK %d' % n)
