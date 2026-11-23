# -*- coding: utf-8 -*-
"""v2.36 fix3 — پولیش دیداری بعد از پاس چشمی شات‌ها (۲۲ نوامبر):
یافته‌های پاس چشمی (هر دو تم): (۱) برچسب فارسی با text-anchor=start از x=48
به‌چپ امتداد می‌یافت و از لبه چپ گره بیرون می‌زد و روی ستون کناری می‌افتاد؛
(۲) خط‌های موازی پوشش با نقطه کنترل یکسان دقیقاً روی هم می‌افتادند و توده
آبی ناخوانا می‌ساختند؛ (۳) نام اعضای گروه هم با همان لنگر اشتباه چپ‌چین بود.
رفع: گره ۲۴۰→۲۶۰ و گام ستون ۲۹۲→۳۱۲؛ آیکن به راست گره؛ تیتر/زیرنویس راست‌چین
(text-anchor=end در x=W-48) با برش ۲۷/۳۰ نویسه + تولتیپ <title> با نام کامل؛
دکمه جمع/باز گروه و بج «قطع» به چپ گره؛ نام اعضا راست‌چین؛ خط‌ها نازک‌تر
(۱٫۱ در بوم) و نیمه‌شفاف؛ پخش تصادفی قطعی (fan-out) روی نقطه‌های کنترل بزیر
تا خط‌های موازی به‌صورت رشته‌های جدا دیده شوند.
اجرا:  python3 patch_v236_fix3.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'


def rep(old, new, must=1):
    t = T.read_text(encoding='utf-8')
    if new in t:
        print('skip:', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL: anchor count %d != %d: %r' % (c, must, old[:90]))
    T.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK:', old[:60].replace('\n', ' '), '-> ...'); return 1


def main():
    n = 0
    # ۱) گره پهن‌تر تا برچسب‌های بلند جا شوند.
    n += rep("const TOPO_NODE_W = 240, TOPO_NODE_H = 52, TOPO_COL_STEP = 292, TOPO_ROW_STEP = 64, TOPO_W = 1180;",
            "const TOPO_NODE_W = 260, TOPO_NODE_H = 52, TOPO_COL_STEP = 312, TOPO_ROW_STEP = 64, TOPO_W = 1240;")
    # ۲) خط‌ها: نازک‌تر + نیمه‌شفاف در نمای بوم.
    n += rep(".topo-edge{fill:none;stroke:#9aa7b0;stroke-width:2}",
            ".topo-edge{fill:none;stroke:#9aa7b0;stroke-width:2;stroke-opacity:.55}")
    # ۳) پخش خط‌های موازی (fan-out قطعی از هش شناسه خط).
    n += rep("""function topoEdgePath(a, b) {
  if (a.x === b.x) { /* هم‌ستون: از پایین یکی به بالای دیگری */""",
              """/* پخش خط‌های موازی (§۱۸: هر خط با یک نگاه قابل‌ردیابی باشد) — جابه‌جایی
   عمودی قطعی از هش شناسه خط، تا خط‌های هم‌مسیر روی هم نیفتند. */
function topoEdgeFan(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ((h % 5) - 2) * 14;
}
function topoEdgePath(a, b, id) {
  if (a.x === b.x) { /* هم‌ستون: از پایین یکی به بالای دیگری */""")
    n += rep("""  const c1x = fromRight ? x1 - 70 : x1 + 70;
  const c2x = fromRight ? x2 + 70 : x2 - 70;
  return 'M ' + x1 + ' ' + y1 + ' C ' + c1x + ' ' + y1 + ', ' + c2x + ' ' + y2 + ', ' + x2 + ' ' + y2;""",
              """  const c1x = fromRight ? x1 - 70 : x1 + 70;
  const c2x = fromRight ? x2 + 70 : x2 - 70;
  const fan = id ? topoEdgeFan(id) : 0;
  return 'M ' + x1 + ' ' + y1 + ' C ' + c1x + ' ' + (y1 + fan) + ', ' + c2x + ' ' + (y2 + fan) + ', ' + x2 + ' ' + y2;""")
    n += rep("""    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoEdgePath(a, b) + '" stroke-width="' + w.toFixed(1) + '" marker-end="url(#topoArr)"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';""",
              """    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoEdgePath(a, b, e.id) + '" stroke-width="' + w.toFixed(1) + '" marker-end="url(#topoArr)"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';""")
    n += rep("""        h += '<circle r="4.5" class="topo-pulse"><title>تیکت ' + esc(code) + '</title><animateMotion dur="4s" begin="' + (i * 1.6) + 's" repeatCount="indefinite" path="' + topoEdgePath(a, b) + '"/></circle>';""",
              """        h += '<circle r="4.5" class="topo-pulse"><title>تیکت ' + esc(code) + '</title><animateMotion dur="4s" begin="' + (i * 1.6) + 's" repeatCount="indefinite" path="' + topoEdgePath(a, b, e.id) + '"/></circle>';""")
    n += rep("    const w = mind ? (1.4 + Math.min(e.weight, 12) * 0.45) : 1.4;",
            "    const w = mind ? (1.4 + Math.min(e.weight, 12) * 0.45) : 1.1;")
    # ۴) برچسب‌های راست‌چین (RTL) + تولتیپ نام کامل.
    n += rep("""    let label = n.label, sub = n.sub || '';
    if (label.length > 30) label = label.slice(0, 29) + '…';
    if (sub.length > 34) sub = sub.slice(0, 33) + '…';""",
              """    let label = n.label, sub = n.sub || '';
    if (label.length > 27) label = label.slice(0, 26) + '…';
    if (sub.length > 30) sub = sub.slice(0, 29) + '…';""")
    n += rep("""      + '<rect class="topo-ico-chip" x="10" y="12" width="28" height="28" rx="8"></rect>'
      + '<circle class="topo-ico-dot" cx="24" cy="26" r="6"></circle>'
      + '<text x="48" y="23" font-size="13.5" font-weight="700">' + esc(label) + '</text>'
      + '<text class="sub" x="48" y="41" font-size="11">' + esc(sub) + '</text>';""",
              """      + '<title>' + esc(n.label + (n.sub ? ' — ' + n.sub : '')) + '</title>'
      + '<rect class="topo-ico-chip" x="' + (TOPO_NODE_W - 38) + '" y="12" width="28" height="28" rx="8"></rect>'
      + '<circle class="topo-ico-dot" cx="' + (TOPO_NODE_W - 24) + '" cy="26" r="6"></circle>'
      + '<text x="' + (TOPO_NODE_W - 48) + '" y="23" font-size="13.5" font-weight="700" text-anchor="end">' + esc(label) + '</text>'
      + '<text class="sub" x="' + (TOPO_NODE_W - 48) + '" y="41" font-size="11" text-anchor="end">' + esc(sub) + '</text>';""")
    n += rep("""    if (down) h += '<text x="' + (TOPO_NODE_W - 12) + '" y="22" font-size="13" text-anchor="end" fill="#e8a13a">⚠ قطع</text>';""",
              """    if (down) h += '<text x="12" y="22" font-size="13" fill="#e8a13a">⚠ قطع</text>';""")
    n += rep("""      h += '<text x="' + (TOPO_NODE_W - 12) + '" y="40" font-size="12" text-anchor="end" class="topo-grp-toggle" data-grp="' + esc(n.dataId) + '">' + (collapsed ? '＋ باز' : '－ جمع') + '</text>';""",
              """      h += '<text x="12" y="40" font-size="12" class="topo-grp-toggle" data-grp="' + esc(n.dataId) + '">' + (collapsed ? '＋ باز' : '－ جمع') + '</text>';""")
    n += rep("""        h += '<text x="14" y="' + (TOPO_NODE_H + 14 + i * 16) + '" font-size="11" class="sub">• ' + esc(r.name || mid) + '</text>';""",
              """        h += '<text x="' + (TOPO_NODE_W - 14) + '" y="' + (TOPO_NODE_H + 14 + i * 16) + '" font-size="11" class="sub" text-anchor="end">• ' + esc(r.name || mid) + '</text>';""")
    print('patch_v236_fix3: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
