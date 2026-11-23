# -*- coding: utf-8 -*-
"""Apply VISUAL-FIX-v2.1 settings-cards (§20) + login-gate flash fix (§17)
to the v2 template (or to a copy of the built file — same anchors).

§20 — the settings dialog (#serverDlg) becomes 8 cards:
  security / admins / backup / users / tickets / ad / server / config.
  Each of the 16 existing blocks is moved (not copied, not deleted) into
  its group inside <div class="set-sec" data-setsec="...">; the dialog
  opens on the cards only, a click opens one section, a back button
  returns to the cards. The 4 dynamic supervisor panels rendered by
  v2RenderAdminPanels() are moved into their card groups too, so the
  cards-only default view shows nothing else.
§17 — <body class="v2-locked"> is in the static HTML, so the shell is
  hidden from the very first paint; the JS classList.add in v2BootGate
  stays as a safeguard.

Each replacement asserts its expected occurrence count and aborts on
mismatch; the file is written only at the very end. A no-deletion audit
compares the occurrence count of every settings control id before/after.

Usage:
  python3 apply-patches-settings-gate.py [path-to-html]
  (default: ../../work/template-v2.html relative to this script)
"""
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
DEFAULT = HERE.parent.parent / 'work' / 'template-v2.html'
PATH = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT

t = PATH.read_text(encoding='utf-8')
orig = t

# ---------------------------------------------------------------- helpers
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n} occurrences, found {c}: {old[:100]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

def rep_in(hay, old, new, n, tag):
    c = hay.count(old)
    assert c == n, f"{tag}: expected {n} occurrences, found {c}: {old[:100]!r}"
    return hay.replace(old, new)

# ---------------------------------------------------------------- §17: gate
# <body> occurs twice in the file (real tag + a JS string '<body><h2>...' in
# the print-report writer); the real tag is the one followed by <header.
rep('<body>\n<header', '<body class="v2-locked">\n<header', 1,
    'G1 body carries v2-locked from first paint')

# ---------------------------------------------------------------- §20: CSS
rep('#serverDlg .admin-sec h3, #serverDlg .ss-sec h3 { margin-top: 0; }',
    '#serverDlg .admin-sec h3, #serverDlg .ss-sec h3 { margin-top: 0; }\n'
    '/*VISUAL-FIX-v2.1 (§20): settings as cards — the dialog opens on 8 cards; each card opens its section below the cards */\n'
    '#settingsCards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0 4px; }\n'
    '.set-card { display: flex; gap: 10px; align-items: flex-start; text-align: right; background: var(--bg); border: 1px solid var(--line); border-radius: 14px; padding: 12px; cursor: pointer; font: inherit; color: inherit; }\n'
    '.set-card:hover { border-color: var(--accent); }\n'
    '.set-card.on { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }\n'
    '.set-card .icn { width: 22px; height: 22px; flex: none; margin-top: 2px; }\n'
    '.set-card .set-tx { flex: 1; min-width: 0; }\n'
    '.set-card b { display: block; font-size: 15px; }\n'
    '.set-card .set-d { display: block; font-size: 13px; color: var(--muted); line-height: 1.5; }\n'
    '#serverDlg .set-sec { display: none; }\n'
    '#serverDlg .set-sec.on { display: block; }\n'
    '#serverDlg .set-back { margin: 2px 0 10px; }',
    1, 'S1 settings-cards CSS')

# ---------------------------------------------------------------- §20: icons
# Copy the line icons verbatim out of the IC object — no retyping, so the
# cards use exactly the app's own icons.
icons = dict(re.findall(r"(\w+): '(<svg[^']*?</svg>)',", t))
for k in ('lock', 'users', 'box', 'pin', 'clipboard', 'key', 'gear', 'grid'):
    assert k in icons, f"IC icon missing: {k}"
print('OK IC icons extracted:', ', '.join(sorted(icons.keys()))[:0] or 'lock/users/box/pin/clipboard/key/gear/grid')

CARDS = [
    ('security', 'امنیت', 'رمز سرپرست، کد بازیابی، یوزرنیم و تاریخچه ورود', 'lock'),
    ('admins', 'راهبرها و نقش‌ها', 'لیست راهبرها، نقش‌ها و پست‌های سازمانی', 'users'),
    ('backup', 'پشتیبان‌گیری', 'پشتیبان روزانه رمزدار و بازیابی', 'box'),
    ('users', 'کاربران و واحدها', 'فهرست واحدها، وضعیت‌ها، بررسی جابه‌جایی و نوع‌های دسترسی', 'pin'),
    ('tickets', 'تیکت‌ها', 'دسته‌بندی تیکت و SLA، پاسخ‌های آماده', 'clipboard'),
    ('ad', 'اکتیو دایرکتوری', 'اتصال AD، همگام‌سازی Office و OU و ریست رمز', 'key'),
    ('server', 'اتصال به سرور', 'آدرس سرور شبکه و نام راهبر', 'gear'),
    ('config', 'پیکربندی یکپارچه', 'همه تنظیمات مرجع در یک جا', 'grid'),
]

def card_html(key, title, desc, icon):
    return ('  <button type="button" class="set-card" data-setsec="' + key + '" '
            'onclick="showSettingsSection(\'' + key + '\')">' + icons[icon] +
            '<span class="set-tx"><b>' + title + '</b>'
            '<span class="set-d">' + desc + '</span></span></button>')

cards_html = '  <div id="settingsCards">\n' + '\n'.join(
    card_html(*c) for c in CARDS) + '\n  </div>'

# Cards grid goes right after the dialog <h2>; the outer #adminSettings div
# loses its admin-sec box class (each card section carries its own box now,
# otherwise an empty box would show under the cards in cards-only mode).
rep('تنظیمات</h2>\n  <div class="admin-sec" id="adminSettings">',
    'تنظیمات</h2>\n' + cards_html + '\n  <div id="adminSettings">',
    1, 'S2 cards grid after h2 + outer box class dropped')

# ---------------------------------------------------------------- §20: regroup
# The 16 blocks, in file order, delimited by their heading markers (each
# marker occurs exactly once inside the dialog region). Slices run from the
# start of the heading's line to the start of the next block's line.
MARKERS = [
    ('A', 'تنظیمات ادمین'),
    ('B', 'لیست راهبرها</h4>'),
    ('C', 'پشتیبان‌گیری روزانه</h4>'),
    ('D', 'بررسی جابه‌جایی کاربر (پست / واحد)</h4>'),
    ('E', 'تاریخچه ورود و دسترسی</h4>'),
    ('F', 'پست‌های سازمانی و قالب دسترسی <button'),
    ('G', 'نقش‌ها و دسترسی هر نقش <button'),
    ('H', 'یوزرنیم سرپرست</h4>'),
    ('I', 'دسته‌بندی تیکت و SLA <button'),
    ('J', 'نوع‌های دسترسی (۱۷ مورد کتاب) <button'),
    ('K', 'وضعیت‌های کاربر <button'),
    ('L', 'پاسخ‌های آماده تیکت <button'),
    ('M', 'پیکربندی یکپارچه</h4>'),
    ('N', 'فهرست واحدها</h4>'),
    ('O', 'اتصال اکتیو دایرکتوری (AD)</h4>'),
    ('P', '<div class="ss-sec">'),
]
dlg_start = t.index('<dialog id="serverDlg">')
dlg_end = t.index('</dialog>', dlg_start)
region = t[dlg_start:dlg_end]
for _k, m in MARKERS:
    assert region.count(m) == 1, f"marker {m[:40]!r}: expected 1 in dialog, found {region.count(m)}"

def line_start(s, idx):
    return s.rfind('\n', 0, idx) + 1

starts = {}
for k, m in MARKERS:
    starts[k] = line_start(region, region.index(m))
order = [k for k, _ in MARKERS]
blocks = {}
for i, k in enumerate(order):
    if k == 'O':
        end_anchor = '\n  </div>\n  <div class="ss-sec">'
        assert region.count(end_anchor) == 1, 'O end anchor'
        end = region.index(end_anchor)
    elif k == 'P':
        end_anchor = '\n  <div class="row dlg-foot">\n    <button class="btn" id="saveServerBtn">'
        assert region.count(end_anchor) == 1, 'P end anchor'
        end = region.index(end_anchor)
    else:
        end = starts[order[i + 1]]
    blocks[k] = region[starts[k]:end]
    assert blocks[k].strip(), f"empty block {k}"
    print(f"OK block {k}: {len(blocks[k])} chars :: {blocks[k].strip()[:60]!r}")

# Group order per spec (§20): security = pw + sup username + login log;
# admins = roster + roles + posts; users = units + statuses + reviews +
# access types; tickets = cats + canned.
GROUPS = [
    ('security', ['A', 'H', 'E']),
    ('admins', ['B', 'G', 'F']),
    ('backup', ['C']),
    ('users', ['N', 'K', 'D', 'J']),
    ('tickets', ['I', 'L']),
    ('ad', ['O']),
    ('config', ['M']),
]
BACK = ('    <button class="btn ghost btn-sm set-back" type="button" '
        'onclick="showSettingsSection(\'\')">← بازگشت به کارت‌ها</button>\n')

def section_html(key, keys):
    body = ''.join(blocks[k] for k in keys)
    if not body.endswith('\n'):
        body += '\n'
    return ('  <div class="set-sec admin-sec" data-setsec="' + key + '">\n'
            + BACK + body + '  </div>\n')

# The server block keeps its .ss-sec box (the set-sec becomes the box).
server_body = rep_in(blocks['P'], '  <div class="ss-sec">',
                     '  <div class="set-sec ss-sec" data-setsec="server">\n' + BACK,
                     1, 'S3 server block becomes its own set-sec')

head_end_marker = '  <div id="adminSettings">\n'
head_end = region.index(head_end_marker) + len(head_end_marker)
head = region[:head_end]
tail_marker = '\n  <div class="row dlg-foot">\n    <button class="btn" id="saveServerBtn">'
tail = region[region.index(tail_marker):]
new_region = (head + ''.join(section_html(k, ks) for k, ks in GROUPS)
              + '  </div>\n' + server_body + tail)
for k, b in blocks.items():
    if k == 'P':
        continue  # P is transformed into server_body (opening tag replaced)
    assert b.strip() in new_region, f"block {k} lost in rebuild"
assert server_body.strip() in new_region, 'server block lost in rebuild'
assert new_region.count('data-setsec=') == 16, 'set-sec count (8 sections + 8 cards)'
t = t[:dlg_start] + new_region + t[dlg_end:]
print('OK S4 dialog regrouped into 8 card sections (16 blocks kept)')

# ---------------------------------------------------------------- §20: JS
rep('/* ---- server settings ---- */',
    '/*VISUAL-FIX-v2.1 (§20): settings cards — one section open at a time; \'\' = cards only */\n'
    'function showSettingsSection(key) {\n'
    "  document.querySelectorAll('#serverDlg .set-sec').forEach(function (s) { s.classList.toggle('on', !!key && s.getAttribute('data-setsec') === key); });\n"
    "  document.querySelectorAll('#settingsCards .set-card').forEach(function (c) { c.classList.toggle('on', !!key && c.getAttribute('data-setsec') === key); });\n"
    "  var d = document.getElementById('serverDlg');\n"
    '  if (d) d.scrollTop = 0;\n'
    '}\n'
    '/* ---- server settings ---- */',
    1, 'S5 showSettingsSection()')

rep("  refreshAdminSettings();\n"
    "  renderSettingsManagers(); /*UNIFIED-v1: reference-list managers */\n"
    "  document.getElementById('serverDlg').showModal();",
    "  refreshAdminSettings();\n"
    "  renderSettingsManagers(); /*UNIFIED-v1: reference-list managers */\n"
    "  showSettingsSection(''); /*VISUAL-FIX-v2.1 (§20): default view is cards only */\n"
    "  document.getElementById('serverDlg').showModal();",
    1, 'S6 serverBtn resets to cards-only on open')

# ---------------------------------------------------------------- §20: dynamic panels
# v2RenderAdminPanels() appends 4 extra supervisor panels into
# #adminSettings on every refresh — loose, they would show under the cards
# in the cards-only view. Move each into its card group (server status +
# desktop download -> server; retention policy -> backup; AD mgmt -> ad)
# and tag it so the next refresh removes the moved copy before re-render.
rep("  var old = document.getElementById('v2AdminPanels'); if (old) old.remove();",
    "  var old = document.getElementById('v2AdminPanels'); if (old) old.remove();\n"
    "  document.querySelectorAll('#serverDlg [data-v2panel]').forEach(function (n) { n.remove(); }); /*VISUAL-FIX-v2.1 (§20): drop panels moved into card sections on the previous refresh */",
    1, 'S7 panels cleanup on refresh')
rep('  host.appendChild(wrap);',
    '  host.appendChild(wrap);\n'
    '  /*VISUAL-FIX-v2.1 (§20): move the dynamic supervisor panels into their card groups, so the cards-only default shows nothing else */\n'
    '  try {\n'
    "    wrap.querySelectorAll(':scope > .admin-sec').forEach(function (p) {\n"
    "      var h = p.querySelector('h3'); var tx = h ? h.textContent : '';\n"
    "      var key = tx.indexOf('اکتیو دایرکتوری') >= 0 ? 'ad' : tx.indexOf('سیاست نگهداری') >= 0 ? 'backup' : 'server';\n"
    "      p.setAttribute('data-v2panel', '1');\n"
    "      var sec = document.querySelector('#serverDlg .set-sec[data-setsec=\"' + key + '\"]');\n"
    '      if (sec) sec.appendChild(p);\n'
    '    });\n'
    '    if (!wrap.children.length) wrap.remove();\n'
    '  } catch (e) {}',
    1, 'S8 panels moved into card groups')

# ---------------------------------------------------------------- no-deletion audit
CHECK_IDS = ['supPwBtn', 'supRecBtn', 'supStatusLine', 'adminRosterList',
             'adminNewName', 'adminAddBtn', 'adminRecBox', 'bkPwInput',
             'bkPwSetBtn', 'bkPwStatusLine', 'bkNowBtn', 'bkOpenDirBtn',
             'bkLastLine', 'bkDirLine', 'accessReviewsMgr', 'loginLogBtn',
             'loginLogBox', 'postsMgr', 'postAddBtn', 'rolesMgr', 'roleAddBtn',
             'supUserMgr', 'supUserSaveBtn', 'catsMgr', 'catAddBtn',
             'accessTypesMgr', 'accessTypeAddBtn', 'userStatusesMgr',
             'userStatusAddBtn', 'cannedMgr', 'cannedAddBtn', 'configMgr',
             'configSaveBtn', 'unitsMgrBtn2', 'adSettingsBox', 'serverUrl',
             'actorName', 'serverStatus', 'saveServerBtn', 'checkConnBtn',
             'clearServerBtn', 'closeServerBtn']
for cid in CHECK_IDS:
    assert orig.count('id="' + cid + '"') == t.count('id="' + cid + '"') == 1, \
        f"control id changed/lost: {cid}"
assert t.count('v2-locked') == orig.count('v2-locked') + 1, 'v2-locked count'
assert 'showSettingsSection' in t and 'settingsCards' in t
assert t.count('class="v2-locked"') == 1 or '<body class="v2-locked">' in t
assert t != orig
PATH.write_text(t, encoding='utf-8')
print(f"PATCHED OK: {PATH} new size {len(t)} (was {len(orig)})")
