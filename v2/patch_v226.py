#!/usr/bin/env python3
"""v2.26 visual-polish patches for work/template-v2.html.
Anchor-based, idempotent (SKIP when the rep marker is already present),
fail-loud (raises when an anchor is missing or ambiguous).
Usage: python3 patch_v226.py   (from ~/workspace/kb-app/v2)
"""
import sys

TPL = 'work/template-v2.html'

# (marker, old, new)
REPS = [
    # ---- P1a: KPI cards — centre content vertically, tighter card (A1) ----
    ('v2.26-KPI-CENTER',
     '.kpi { border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; min-width: 110px; }',
     '.kpi { border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 12px; min-width: 110px; display: flex; flex-direction: column; justify-content: center; } /* v2.26-KPI-CENTER: number+label vertically centred; tighter card so a 0 does not sit in a void */'),
    # ---- P1b: dashboard live cards — same centring (A1) ----
    ('v2.26-KPI-CENTER-LIVE',
     '.live-card { font-family: inherit; border-radius: var(--radius); padding: 10px 12px; background: var(--card); cursor: pointer; font-family: inherit; } /*VISUAL-FIX-v2.1: KPI numbers rendered in the browser default button font instead of Samim — .live-card was the only button class without font-family: inherit */',
     '.live-card { font-family: inherit; border-radius: var(--radius); padding: 8px 12px; display: flex; flex-direction: column; justify-content: center; background: var(--card); cursor: pointer; font-family: inherit; } /*VISUAL-FIX-v2.1: KPI numbers rendered in the browser default button font instead of Samim — .live-card was the only button class without font-family: inherit */ /* v2.26-KPI-CENTER-LIVE */'),
    # ---- P2a: scope-note CSS (B1) ----
    ('v2.26-SCOPE-NOTE-CSS',
     '[data-theme="dark"] .live-card .lc-s .ok { color: #a8e6b8; }',
     '[data-theme="dark"] .live-card .lc-s .ok { color: #a8e6b8; }\n.scope-note { margin: 8px 0 0; color: var(--muted); font-size: 13px; } /* v2.26-SCOPE-NOTE-CSS: a long coverage list collapses into <details> */\n.scope-note summary { cursor: pointer; }\n.scope-note p { margin: 6px 0 0; }'),
    # ---- P2b: scope-note helper before renderLiveBox (B1) ----
    ('v2.26-SCOPE-NOTE-FN',
     'function renderLiveBox() {',
     '/* v2.26-SCOPE-NOTE-FN: a long coverage list collapses into <details>; short notes stay a plain line. scopeFilterNote() itself is untouched (V217-14 calls it directly and expects the text to start with the same phrase). */\nfunction scopeNoteHtml() {\n  if (!scopeActive() && !myUnit) return \'\';\n  var cv = (!myUnit && scopeActive()) ? coverageUnits() : null;\n  if (cv && cv.length > 6) return \'<details class="scope-note"><summary>نمایش محدود به واحدهای شما (\' + faNum(cv.length) + \' واحد)</summary><p class="meta">\' + esc(cv.join(\'، \')) + \'</p></details>\';\n  return \'<p class="meta">\' + esc(scopeFilterNote()) + \'</p>\';\n}\nfunction renderLiveBox() {'),
    # ---- P2c: use the helper in renderLiveBox (B1) ----
    ('v2.26-SCOPE-NOTE-USE',
     "    + '</div>' + (scopeActive() || myUnit ? '<p class=\"meta\">' + esc(scopeFilterNote()) + '</p>' : '') + '</div>';",
     "    + '</div>' + scopeNoteHtml() + '</div>'; /* v2.26-SCOPE-NOTE-USE */"),
    # ---- P3a: servers retire button — neutral, not red (C1) ----
    ('v2.26-NORED-SRV',
     """<button class="btn danger btn-sm" data-sact="retire" data-id="' + s.id + '">' + (s.retired ? 'بازگرداندن به سرویس' : 'خارج از سرویس') + '</button></td></tr>';""",
     """<button class="btn ' + (s.retired ? '' : 'ghost ') + 'btn-sm" data-sact="retire" data-id="' + s.id + '">' + (s.retired ? 'بازگرداندن به سرویس' : 'خارج از سرویس') + '</button></td></tr>'; /* v2.26-NORED-SRV: retire is an action, not a status — no red button on every row; labels kept so final-interactive text clicks still match */"""),
    # ---- P3b: netequip scrap button — neutral, not red (C2) ----
    ('v2.26-NORED-NET',
     """<button class="btn danger btn-sm" data-neact="del" data-id="' + e.id + '">اسقاط</button></td></tr>';""",
     """<button class="btn ghost btn-sm" data-neact="del" data-id="' + e.id + '">اسقاط</button></td></tr>'; /* v2.26-NORED-NET */"""),
    # ---- P4a: empty-note CSS (B2/C3/G1) ----
    ('v2.26-EMPTY-NOTE-CSS',
     '.empty .e-s { display: block; font-size: 14px; }',
     '.empty .e-s { display: block; font-size: 14px; }\n.empty-note { display: flex; align-items: center; justify-content: center; min-height: 72px; text-align: center; padding: 10px 12px; } /* v2.26-EMPTY-NOTE-CSS: single-line empty states sit centred, not stranded at the top of a tall box */'),
    # ---- P4b: activity box empty (B2) ----
    ('v2.26-EMPTY-NOTE-ACT',
     ": '<p class=\"meta\">هنوز فعالیتی ثبت نشده است.</p>';",
     ": '<p class=\"meta empty-note\">هنوز فعالیتی ثبت نشده است.</p>'; /* v2.26-EMPTY-NOTE-ACT */"),
    # ---- P4c: mytasks tables empty (G1) ----
    ('v2.26-EMPTY-NOTE-MYTASKS',
     "    : '<p class=\"meta\">موردی نیست.</p>';",
     "    : '<p class=\"meta empty-note\">موردی نیست.</p>'; /* v2.26-EMPTY-NOTE-MYTASKS */"),
    # ---- P4d: mytasks alerts empty (G1) ----
    ('v2.26-EMPTY-NOTE-ALERTS',
     "'<p class=\"meta\">اعلان تازه‌ای نیست.</p>'",
     "'<p class=\"meta empty-note\">اعلان تازه‌ای نیست.</p>' /* v2.26-EMPTY-NOTE-ALERTS */"),
    # ---- P4e: mytasks reviews empty (G1) ----
    ('v2.26-EMPTY-NOTE-REVIEWS',
     "'<p class=\"meta\">بررسی منتظری نیست.</p>'",
     "'<p class=\"meta empty-note\">بررسی منتظری نیست.</p>' /* v2.26-EMPTY-NOTE-REVIEWS */"),
    # ---- P4f: dashboard recent-deliveries empty (B2) ----
    ('v2.26-EMPTY-NOTE-DELIV',
     ": '<p class=\"meta\">هنوز تحویلی ثبت نشده است — اولین تحویل را از بخش دارایی ثبت کن.</p>'; /*SOFT-SKIN-v1*/",
     ": '<p class=\"meta empty-note\">هنوز تحویلی ثبت نشده است — اولین تحویل را از بخش دارایی ثبت کن.</p>'; /*SOFT-SKIN-v1*/ /* v2.26-EMPTY-NOTE-DELIV */"),
    # ---- P4g: mizito kanban column empty ----
    ('v2.26-EMPTY-NOTE-MZ',
     ": '<p class=\"meta\">موردی نیست.</p>') + '</div>';",
     ": '<p class=\"meta empty-note\">موردی نیست.</p>') + '</div>'; /* v2.26-EMPTY-NOTE-MZ */"),
    # ---- P4h: website monitor empty (C3) ----
    ('v2.26-EMPTY-NOTE-WEB',
     "box.innerHTML = '<p class=\"meta\">هنوز وب‌سروری ثبت نشده است — از «سرور تازه» با نوع «وب‌سرور» اضافه کن.</p>'; return;",
     "box.innerHTML = '<p class=\"meta empty-note\">هنوز وب‌سروری ثبت نشده است — از «سرور تازه» با نوع «وب‌سرور» اضافه کن.</p>'; return; /* v2.26-EMPTY-NOTE-WEB */"),
    # ---- P5: tickets top-row boxes — centre content vertically (D1) ----
    ('v2.26-TICKET-BOXES',
     '.ticket-top-row { display: flex; gap: 12px; flex-wrap: wrap; } /*VISUAL-FIX-v2.1: region/org box next to the status summary */',
     '.ticket-top-row { display: flex; gap: 12px; flex-wrap: wrap; } /*VISUAL-FIX-v2.1: region/org box next to the status summary */\n.ticket-top-row .box-body { display: flex; flex-direction: column; justify-content: center; } /* v2.26-TICKET-BOXES: both boxes centre their content so the shorter one has no dead space at the bottom */'),
    # ---- P6a: settings — remove duplicated page title (E1) ----
    ('v2.26-SETTINGS-H2',
     '<div class="mgmt-head"><h2>پنل تنظیمات</h2><p class="hint">',
     '<div class="mgmt-head"><!-- v2.26-SETTINGS-H2: the page title was duplicated here and in the view header --><p class="hint">'),
    # ---- P6b: settings cards — larger (E2) ----
    ('v2.26-SETTINGS-CARD',
     '.set-card { display: flex; gap: 10px; align-items: flex-start; text-align: right; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px; cursor: pointer; font: inherit; color: inherit; }',
     '.set-card { display: flex; gap: 10px; align-items: flex-start; text-align: right; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px 14px; cursor: pointer; font: inherit; color: inherit; } /* v2.26-SETTINGS-CARD */'),
    ('v2.26-SETTINGS-ICN',
     '.set-card .icn { width: 22px; height: 22px; flex: none; margin-top: 2px; }',
     '.set-card .icn { width: 26px; height: 26px; flex: none; margin-top: 2px; } /* v2.26-SETTINGS-ICN */'),
    ('v2.26-SETTINGS-TITLE',
     '.set-card b { display: block; font-size: 15px; }',
     '.set-card b { display: block; font-size: 16px; } /* v2.26-SETTINGS-TITLE */'),
    # ---- P6c: settings grid — 5 columns so the 13th card is not alone (E2) ----
    ('v2.26-SETTINGS-GRID',
     "#view-settings #settingsCards { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); } /* v2.21-MGMT-PANEL: wider page, more cards per row */",
     "#view-settings #settingsCards { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); } /* v2.21-MGMT-PANEL: wider page, more cards per row */ /* v2.26-SETTINGS-GRID: 5 columns (5+5+3) instead of 6+6+1 */"),
    # ---- P7a: dialog widths (F1/F2) ----
    ('v2.26-DLG-WIDE',
     '#scopeDlg { width: min(880px, 96vw); } /* v2.16-SCOPE-COMPACT: wider dialog so two region cards fit side by side */',
     '#scopeDlg { width: min(880px, 96vw); } /* v2.16-SCOPE-COMPACT: wider dialog so two region cards fit side by side */\n#reportDlg { width: min(1080px, 96vw); } /* v2.26-DLG-WIDE: the unified report is a wide table, not a 620px column */\n#unitsDlg { width: min(920px, 96vw); } /* v2.26-DLG-WIDE: the units add-row and rows need room */'),
    # ---- P7b: units add-row wraps instead of truncating (F2) ----
    ('v2.26-UNITS-ADD',
     '.units-add { display: flex; gap: 8px; margin-top: 14px; align-items: center; }',
     '.units-add { display: flex; gap: 8px; margin-top: 14px; align-items: center; flex-wrap: wrap; } /* v2.26-UNITS-ADD */'),
    # ---- P8: roster row — a little more air (E3) ----
    ('v2.26-ADMIN-ROW',
     '.admin-pw-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0; padding: 10px 12px; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); }',
     '.admin-pw-row { display: flex; gap: 10px 14px; align-items: center; flex-wrap: wrap; margin: 8px 0; padding: 14px; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); } /* v2.26-ADMIN-ROW */'),
    # ---- P9a: delivery KPI label — honest wording (A2) ----
    ('v2.26-LABEL-BEN',
     '<div class="k-l">افراد دارای تجهیز</div></div>\';',
     '<div class="k-l">تحویل با بهره‌بردار مشخص</div></div>\'; /* v2.26-LABEL-BEN: the number counts deliveries with a named beneficiary, not people */'),
    # ---- P9b: users KPI label — readable wording (A3) ----
    ('v2.26-LABEL-ACCESS',
     '<div class="k-l">دسترسی فعال افراد غیرفعال</div></div>\'',
     '<div class="k-l">افراد غیرفعال با دسترسی</div></div>\' /* v2.26-LABEL-ACCESS */'),
]

def main():
    with open(TPL, encoding='utf-8') as f:
        text = f.read()
    done = skipped = 0
    for marker, old, new in REPS:
        if marker in text:
            print('SKIP', marker)
            skipped += 1
            continue
        n = text.count(old)
        if n != 1:
            raise SystemExit('FAIL %s: anchor occurs %d times (need exactly 1)' % (marker, n))
        text = text.replace(old, new, 1)
        print('OK  ', marker)
        done += 1
    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(text)
    print('patched=%d skipped=%d' % (done, skipped))

if __name__ == '__main__':
    main()
