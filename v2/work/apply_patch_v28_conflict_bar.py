#!/usr/bin/env python3
# v2.8-CONFLICT-BAR: cap the sync-conflict bar so it can never cover the
# whole viewport (see the comment in the patch). Anchor-based, idempotent,
# fail-loud. Note: the source has a ZWNJ (\u200c) inside "همگام‌سازی";
# the JS uses single-quoted strings, so HTML attrs are plain double quotes.
import pathlib, sys
P = pathlib.Path('template-v2.html')
s = P.read_text(encoding='utf-8')
if 'v2.8-CONFLICT-BAR' in s:
    print('v28 conflict-bar patch already applied; nothing to do')
    sys.exit(0)
def rep(old, new, n=1):
    global s
    c = s.count(old)
    assert c == n, f'anchor count {c} != {n} for: {old[:80]!r}'
    s = s.replace(old, new, 1)

Z = '\u200c'  # ZWNJ inside "همگام‌سازی"
rep('''  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9998;background:#fff3cd;color:#664d03;padding:8px 12px;border-bottom:1px solid #ffda6a;font-size:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap';''',
'''  /* v2.8-CONFLICT-BAR: the bar used to render one button per conflict with
     no height limit - with ~324 conflicts it grew to 1845px, covered the
     whole viewport and hid its own close button (driver check v27-46b
     failed: the bar covered the note input). Now it shows at most 12
     restore buttons + a count, never grows past 45vh (scrolls), and the
     close button comes first so it is always reachable. */
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9998;background:#fff3cd;color:#664d03;padding:8px 12px;border-bottom:1px solid #ffda6a;font-size:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;max-height:45vh;overflow-y:auto';''')

rep('''  bar.innerHTML = '<b>تعارض همگام''' + Z + '''سازی:</b><span>نسخه سرور اعمال شد؛ نسخه تو نگه داشته شد.</span>' +
    conflicts.map(function (c) { return '<button class="btn btn-sm" data-v2restore="' + esc(c.collection + ':' + c.id) + '" type="button">برگردانی «' + esc(c.id) + '» (رونویسی با نسخه من)</button>'; }).join('') +
    '<button class="btn btn-sm ghost" id="v2ConflictHide" type="button">بستن</button>';''',
'''  var shown = (conflicts || []).slice(0, 12);
  bar.innerHTML = '<b>تعارض همگام''' + Z + '''سازی:</b><span>نسخه سرور اعمال شد؛ نسخه تو نگه داشته شد.</span>' +
    '<button class="btn btn-sm ghost" id="v2ConflictHide" type="button">بستن</button>' +
    shown.map(function (c) { return '<button class="btn btn-sm" data-v2restore="' + esc(c.collection + ':' + c.id) + '" type="button">برگردانی «' + esc(c.id) + '» (رونویسی با نسخه من)</button>'; }).join('') +
    ((conflicts || []).length > 12 ? '<span>و ' + faNum((conflicts || []).length - 12) + ' تعارض دیگر.</span>' : '');''')
P.write_text(s, encoding='utf-8')
print('v28 conflict-bar patch ok')
