# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (dashboard rearrangement, user-approved 10 Nov):
row1 attention bar more prominent; row2 only 4 operational cards;
assets (equipment/deliveries/laptop/tablet + donut) in ONE box;
remove راه‌حل‌ها + افراد دارای تجهیز from dashboard;
ticket queue 'unassigned' for the unassigned-tickets card.
Run from ~/workspace/kb-app/v2/work. Asserts counts; aborts on mismatch.
"""
import re
PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:100]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# ---------- CSS: live-grid 6 -> 4 cols; attention bar stronger; .lc-n.bad ----------
rep(".live-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; } /*VISUAL-FIX-v2.1: 6 live cards in a 5-col grid wrapped the 6th alone to row 2 */\n@media (max-width: 1100px) { .live-grid { grid-template-columns: repeat(3, 1fr); } }\n@media (max-width: 640px) { .live-grid { grid-template-columns: repeat(2, 1fr); } }",
    ".live-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; } /*VISUAL-FIX-v2.1: dashboard row 2 is now 4 operational cards */\n@media (max-width: 1100px) { .live-grid { grid-template-columns: repeat(2, 1fr); } }\n@media (max-width: 640px) { .live-grid { grid-template-columns: repeat(1, 1fr); } }",
    1, 'CSS live-grid 4 cols')
rep(".live-attn { background: #fff3cd; border: 1px solid #ffecb5; color: #664d03; border-radius: 8px; padding: 8px 12px; margin: 8px 0; font-size: 14px; }",
    ".live-attn { background: #fff3cd; border: 2px solid #e6a817; color: #664d03; border-radius: 8px; padding: 12px 14px; margin: 8px 0; font-size: 15px; font-weight: 700; } /*VISUAL-FIX-v2.1: attention bar is row 1 and must stand out */",
    1, 'CSS live-attn strong')
rep(".live-card .lc-s .bad { color: #c0392b; font-weight: 700; }",
    ".live-card .lc-s .bad { color: #c0392b; font-weight: 700; }\n.live-card .lc-n.bad { color: #c0392b; } /*VISUAL-FIX-v2.1: down/problem counts on the operational cards */\n[data-theme=\"dark\"] .live-card .lc-n.bad { color: #ff9d9d; }",
    1, 'CSS lc-n.bad')

# ---------- HTML: rebuild view-home section ----------
start = t.index('<section class="view on" id="view-home">')
end = t.index('</section>', start) + len('</section>')
old_sec = t[start:end]
ACT = '''      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> آخرین فعالیت</h3><button class="btn ghost btn-sm" id="gotoHistBtn">مشاهده همه</button></div>
        <div class="box-body" id="activityBox"></div>
      </div>'''
DONUT_HEAD = '''<div class="box-header" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg> تجهیزات بر اساس دسته</h3></div>'''
UNITS = '''      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg> واحدها</h3></div>
        <div class="box-body" id="unitsMiniBox"></div>
      </div>'''
CATS = '''      <div class="box box-primary">
        <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> دسته‌بندی اقلام</h3></div>
        <div class="box-body" id="catsMiniBox"></div>
      </div>'''
SEARCH = '''    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> جست‌وجوی سریع</h3></div>
      <div class="box-body">
        <p class="meta">کد راه‌حل یا کلمه را بنویس؛ یا بگذار عیب‌یاب خودش راه‌حل را پیدا کند.</p>
        <div class="search-row">
          <input type="search" id="homeQ" placeholder="مثلاً: پرینتر چاپ نمی‌کند…">
          <button class="btn accent" id="homeSearchBtn">جست‌وجو</button>
        </div>
        <div id="homeResults"></div>
      </div>
    </div>'''
RECENT = '''    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> آخرین تحویل‌ها</h3><button class="btn ghost btn-sm" id="gotoDelivBtn">همه تحویل‌ها</button></div>
      <div class="box-body" id="recentDelivBox"></div>
    </div>'''
DIAG = '''    <div class="card diag-cta">
      <h2><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> عیب‌یاب سریع</h2>
      <p>به ۲ تا ۳ سؤال جواب بده؛ راه‌حل دقیق را بگیر.</p>
      <button class="btn big" id="diagCtaBtn">شروع عیب‌یاب</button>
    </div>'''
new_sec = '''<section class="view on" id="view-home">
    <div id="liveBox"></div>
    <div class="box box-primary">
      <div class="box-header"><h3 class="box-title">دارایی</h3></div>
      <div class="box-body">
        <div class="row-stat" id="statRow"></div>
        ''' + DONUT_HEAD + '''
        <div id="donutBox"></div>
      </div>
    </div>
    <div class="snipe-dash-grid">
''' + ACT + '''
''' + UNITS + '''
    </div>
    <div class="snipe-dash-grid">
''' + CATS + '''
''' + SEARCH + '''
    </div>
''' + RECENT + '''
''' + DIAG + '''
  </section>'''
assert old_sec.count('id="activityBox"') == 1 and old_sec.count('id="donutBox"') == 1
assert old_sec.count('id="topBox"') == 1 and old_sec.count('id="homeQ"') == 1
t = t[:start] + new_sec + t[end:]
print("OK HTML view-home rebuilt (liveBox first; assets box with donut; topBox removed; search moved into grid 2)")

# ---------- renderLiveBox: 4 operational cards with filter navigation ----------
rep("""  const srvUp = servers.filter(s => s.status === 'up').length;
  const srvDown = servers.filter(s => s.status === 'down').length;
  const sysCount = servers.filter(s => s.kind === 'system').length;
  const tOpen = tickets.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;
  const tBreach = tickets.filter(t => ticketSlaState(t) === 'breached').length;
  const itemsCount = deliveries.reduce((a, d) => a + (d.items || []).length, 0);
  const myReviews = myPendingReviews();
  const unassigned = tickets.filter(t => t.status === 'new' && !t.assigneeId).length;""",
    """  const srvDown = servers.filter(s => s.status === 'down').length;
  const sysProb = servers.filter(s => s.kind === 'system' && s.status !== 'up').length; /*VISUAL-FIX-v2.1: problem systems = سامانه with status other than up (down or unknown) */
  const tOpen = tickets.filter(t => ['new', 'open', 'pending'].indexOf(t.status) >= 0).length;
  const tBreach = tickets.filter(t => ticketSlaState(t) === 'breached').length;
  const myReviews = myPendingReviews();
  const unassigned = tickets.filter(t => t.status === 'new' && !t.assigneeId).length;""",
    1, 'renderLiveBox counts')
rep("""    + '<div class="live-grid">'
    + '<button class="live-card" data-goto="servers"><div class="lc-n">' + faNum(srvUp) + ' / ' + faNum(srvDown) + '</div><div class="lc-l">سرورها (در دسترس / قطع)</div></button>'
    + '<button class="live-card" data-goto="servers"><div class="lc-n">' + faNum(sysCount) + '</div><div class="lc-l">سامانه‌ها</div></button>'
    + '<button class="live-card" data-goto="users"><div class="lc-n">' + faNum(users.length) + '</div><div class="lc-l">کاربران</div></button>'
    + '<button class="live-card" data-goto="tickets"><div class="lc-n">' + faNum(tOpen) + '</div>' + (tBreach ? '<div class="lc-s"><span class="bad">' + faNum(tBreach) + ' نقض SLA</span></div>' : '') + '<div class="lc-l">تیکت‌های باز</div></button>' /*VISUAL-FIX-v2.1: breach note was inside .lc-n and broke mid-parenthesis — now its own .lc-s line */
    + '<button class="live-card" data-goto="deliv"><div class="lc-n">' + faNum(deliveries.length) + ' / ' + faNum(itemsCount) + '</div><div class="lc-l">تحویل‌ها / اقلام</div></button>'
    + '<button class="live-card" data-goto="netequip"><div class="lc-n">' + faNum(netEquip.length) + '</div><div class="lc-l">تجهیزات شبکه</div></button>'
    + '</div>' + (scopeActive() ? '<p class="meta">' + esc(scopeFilterNote()) + '</p>' : '') + '</div>';
  el.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => showView(b.dataset.goto));""",
    """    + '<div class="live-grid">'
    + '<button class="live-card" data-live="tickets-open"><div class="lc-n">' + faNum(tOpen) + '</div>' + (tBreach ? '<div class="lc-s"><span class="bad">' + faNum(tBreach) + ' نقض SLA</span></div>' : '') + '<div class="lc-l">تیکت‌های باز</div></button>' /*VISUAL-FIX-v2.1: breach note was inside .lc-n and broke mid-parenthesis — now its own .lc-s line */
    + '<button class="live-card" data-live="servers-down"><div class="lc-n' + (srvDown ? ' bad' : '') + '">' + faNum(srvDown) + '</div><div class="lc-l">سرورهای قطع</div></button>'
    + '<button class="live-card" data-live="systems-problem"><div class="lc-n' + (sysProb ? ' bad' : '') + '">' + faNum(sysProb) + '</div><div class="lc-l">سامانه‌های مشکل‌دار</div></button>'
    + '<button class="live-card" data-live="tickets-unassigned"><div class="lc-n">' + faNum(unassigned) + '</div><div class="lc-l">تیکت‌های بدون مسئول</div></button>'
    + '</div>' + (scopeActive() ? '<p class="meta">' + esc(scopeFilterNote()) + '</p>' : '') + '</div>';
  el.querySelectorAll('[data-live]').forEach(b => b.onclick = () => { const k = b.dataset.live; if (k === 'tickets-open') { ticketQueue = 'open'; showView('tickets'); } else if (k === 'tickets-unassigned') { ticketQueue = 'unassigned'; showView('tickets'); } else if (k === 'servers-down') { serverStatusFilter = 'down'; const s = document.getElementById('serverStatusSel'); if (s) s.value = 'down'; showView('servers'); } else if (k === 'systems-problem') { serverKindFilter = 'system'; const s = document.getElementById('serverKindSel'); if (s) s.value = 'system'; showView('servers'); } }); /*VISUAL-FIX-v2.1: operational cards navigate with the matching filter already applied */""",
    1, 'renderLiveBox 4 cards')

# ---------- renderHome: statDefs 6 -> 4 (drop افراد دارای تجهیز + راه‌حل‌ها) ----------
rep("""  const peopleN = new Set(deliveries.map(d => delivFullName(d)).filter(Boolean)).size;
  const statDefs = [
    { n: itemsN, l: 'تجهیزات', bg: 'bg-cyan', go: 'delivery', filter: '' },
    { n: deliveries.length, l: 'تحویل‌ها', bg: 'bg-pink', go: 'delivery', filter: '' },
    { n: laptopN, l: 'لپ‌تاپ', bg: 'bg-orange', go: 'delivery', filter: 'لپ‌تاپ و شارژر' },
    { n: tabletN, l: 'تبلت', bg: 'bg-purple', go: 'delivery', filter: 'تبلت' },
    { n: peopleN, l: 'افراد دارای تجهیز', bg: 'bg-blue', go: 'delivery', filter: '' },
    { n: entries.length, l: 'راه‌حل‌ها', bg: 'bg-green', go: 'faq', filter: '' }
  ];""",
    """  const statDefs = [ /*VISUAL-FIX-v2.1: assets only — افراد دارای تجهیز (duplicate of deliveries) and راه‌حل‌ها (belongs to the lessons view) left the dashboard */
    { n: itemsN, l: 'تجهیزات', bg: 'bg-cyan', go: 'delivery', filter: '' },
    { n: deliveries.length, l: 'تحویل‌ها', bg: 'bg-pink', go: 'delivery', filter: '' },
    { n: laptopN, l: 'لپ‌تاپ', bg: 'bg-orange', go: 'delivery', filter: 'لپ‌تاپ و شارژر' },
    { n: tabletN, l: 'تبلت', bg: 'bg-purple', go: 'delivery', filter: 'تبلت' }
  ];""",
    1, 'statDefs 4 assets')

# ---------- renderHome: remove topBox (پربازدیدترین راه‌حل‌ها) render block ----------
m = re.search(r"  const top = entries\n.*?openSolution\(tr\.dataset\.open\)\);\n", t, re.DOTALL)
assert m, "topBox render block not found"
t = t[:m.start()] + t[m.end():]
print("OK topBox render block removed")

# ---------- tickets: queue 'unassigned' chip + filter ----------
rep("const qs = [['all', 'همه'], ['new', 'جدید'], ['mine', 'تیکت‌های من'], ['open', 'باز'], ['pending', 'در انتظار'], ['due', 'نزدیک سررسید'], ['breached', 'نقض‌شده']];",
    "const qs = [['all', 'همه'], ['new', 'جدید'], ['mine', 'تیکت‌های من'], ['open', 'باز'], ['pending', 'در انتظار'], ['due', 'نزدیک سررسید'], ['breached', 'نقض‌شده'], ['unassigned', 'بدون مسئول']]; /*VISUAL-FIX-v2.1: dashboard card «تیکت‌های بدون مسئول» lands on this queue */",
    1, 'queue chip unassigned')
rep("    if (ticketQueue === 'breached' && ticketSlaState(t) !== 'breached') return false;",
    "    if (ticketQueue === 'breached' && ticketSlaState(t) !== 'breached') return false;\n    if (ticketQueue === 'unassigned' && !(t.status === 'new' && !t.assigneeId)) return false; /*VISUAL-FIX-v2.1: same definition as the dashboard card count */",
    1, 'queue filter unassigned')

open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK")
