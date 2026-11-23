# -*- coding: utf-8 -*-
"""v2.36 fix4 — پاس چشمی دوم (۲۲ نوامبر):
برش بر اساس شمار نویسه کافی نبود — برچسب‌های واحد (~۲۵ نویسه بولد) هنوز از
لبه چپ گره بیرون می‌زدند، چون عرض واقعی نویسه فارسی بولد بیشتر از حدس بود.
رفع قطعی: بعد از رندر، با getComputedTextLength اندازه واقعی هر تیتر/زیرنویس/
نام عضو اندازه گرفته و تا جا شدن در گره کوتاه می‌شود (برش «…»).
همچنین پخش خط‌ها قوی‌تر شد: نقطه اتصال روی لبه گره هم به‌اندازه fan جابه‌جا
می‌شود (نه فقط نقطه کنترل)، و شفافیت خط در نمای بوم کمتر شد تا توده آبی
بین ستون اشخاص و واحدها رشته‌رشته دیده شود.
اجرا:  python3 patch_v236_fix4.py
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
    # ۱) پخش قوی‌تر: نقطه اتصال هم جابه‌جا شود.
    n += rep("""  const fan = id ? topoEdgeFan(id) : 0;
  return 'M ' + x1 + ' ' + y1 + ' C ' + c1x + ' ' + (y1 + fan) + ', ' + c2x + ' ' + (y2 + fan) + ', ' + x2 + ' ' + y2;""",
              """  const fan = id ? topoEdgeFan(id) : 0;
  const fy1 = Math.max(a.y + 8, Math.min(a.y + a.h - 8, y1 + fan * 0.6));
  const fy2 = Math.max(b.y + 8, Math.min(b.y + b.h - 8, y2 + fan * 0.6));
  return 'M ' + x1 + ' ' + fy1 + ' C ' + c1x + ' ' + (fy1 + fan) + ', ' + c2x + ' ' + (fy2 + fan) + ', ' + x2 + ' ' + fy2;""")
    n += rep(".topo-edge{fill:none;stroke:#9aa7b0;stroke-width:2;stroke-opacity:.55}",
            ".topo-edge{fill:none;stroke:#9aa7b0;stroke-width:2;stroke-opacity:.4}")
    # ۲) کلاس مشخص برای تیتر تا برش اندازه‌محور ممکن شود.
    n += rep("""      + '<text x="' + (TOPO_NODE_W - 48) + '" y="23" font-size="13.5" font-weight="700" text-anchor="end">' + esc(label) + '</text>'""",
              """      + '<text class="topo-title" x="' + (TOPO_NODE_W - 48) + '" y="23" font-size="13.5" font-weight="700" text-anchor="end">' + esc(label) + '</text>'""")
    n += rep("""        h += '<text x="' + (TOPO_NODE_W - 14) + '" y="' + (TOPO_NODE_H + 14 + i * 16) + '" font-size="11" class="sub" text-anchor="end">• ' + esc(r.name || mid) + '</text>';""",
              """        h += '<text x="' + (TOPO_NODE_W - 14) + '" y="' + (TOPO_NODE_H + 14 + i * 16) + '" font-size="11" class="sub topo-member" text-anchor="end">• ' + esc(r.name || mid) + '</text>';""")
    # ۳) برش اندازه‌محور بعد از innerHTML — پیش از بایند دکمه‌های گروه.
    n += rep("""  svg.setAttribute('viewBox', '0 0 ' + TOPO_W + ' ' + H);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', H);
  svg.innerHTML = h;""",
              """  svg.setAttribute('viewBox', '0 0 ' + TOPO_W + ' ' + H);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', H);
  svg.innerHTML = h;
  /* برش اندازه‌محور برچسب‌ها (§۱۸: هر گره با یک نگاه خوانا باشد) — شمار
     نویسه برای فارسی بولد کافی نیست؛ عرض واقعی اندازه گرفته می‌شود. */
  const topoTrim = function (el, maxW) {
    try {
      if (!el || el.getComputedTextLength() <= maxW) return;
      let s = el.textContent.replace(/…$/, '');
      while (s.length > 1 && el.getComputedTextLength() > maxW) { s = s.slice(0, -1); el.textContent = s + '…'; }
    } catch (e) { /* SVG بدون رندر — برش نویسه‌ای قبلی کافی است */ }
  };
  svg.querySelectorAll('.topo-title').forEach(function (el) { topoTrim(el, TOPO_NODE_W - 58); });
  svg.querySelectorAll('.topo-node .sub:not(.topo-member)').forEach(function (el) { topoTrim(el, TOPO_NODE_W - 58); });
  svg.querySelectorAll('.topo-member').forEach(function (el) { topoTrim(el, TOPO_NODE_W - 28); });""")
    print('patch_v236_fix4: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
