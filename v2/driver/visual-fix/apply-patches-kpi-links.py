# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (clickable summaries): summary KPI items become filters.
Run from ~/workspace/kb-app/v2/work. Asserts counts; aborts on mismatch.
"""
PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:90]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# --- CSS: clickable KPI affordance + active state ---
rep(".kpi .k-n.bad { color: #c0392b; }",
    ".kpi .k-n.bad { color: #c0392b; }\n.kpi[data-kpi] { cursor: pointer; } /*VISUAL-FIX-v2.1: summary KPI items are clickable filters */\n.kpi[data-kpi]:hover { border-color: var(--accent); }\n.kpi[data-kpi].active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); } /*VISUAL-FIX-v2.1: the currently applied KPI filter */", 1, 'CSS kpi clickable')

# --- NETEQUIP: 5 KPIs -> status filter (تجهیز=all) ---
rep("""  if (k) k.innerHTML =
    '<div class="kpi"><div class="k-n">' + faNum(netEquip.length) + '</div><div class="k-l">تجهیز</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'active').length) + '</div><div class="k-l">فعال</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'stock').length) + '</div><div class="k-l">در انبار</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'repair').length) + '</div><div class="k-l">در تعمیر</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'retired').length) + '</div><div class="k-l">اسقاط‌شده</div></div>';""",
    """  if (k) k.innerHTML =
    '<div class="kpi' + (netEqStatusFilter === '' ? ' active' : '') + '" data-kpi="status:" title="نمایش همه تجهیزات"><div class="k-n">' + faNum(netEquip.length) + '</div><div class="k-l">تجهیز</div></div>' +
    '<div class="kpi' + (netEqStatusFilter === 'active' ? ' active' : '') + '" data-kpi="status:active" title="فقط تجهیزات فعال"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'active').length) + '</div><div class="k-l">فعال</div></div>' +
    '<div class="kpi' + (netEqStatusFilter === 'stock' ? ' active' : '') + '" data-kpi="status:stock" title="فقط تجهیزات در انبار"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'stock').length) + '</div><div class="k-l">در انبار</div></div>' +
    '<div class="kpi' + (netEqStatusFilter === 'repair' ? ' active' : '') + '" data-kpi="status:repair" title="فقط تجهیزات در تعمیر"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'repair').length) + '</div><div class="k-l">در تعمیر</div></div>' +
    '<div class="kpi' + (netEqStatusFilter === 'retired' ? ' active' : '') + '" data-kpi="status:retired" title="فقط تجهیزات اسقاط‌شده"><div class="k-n">' + faNum(netEquip.filter(e => e.status === 'retired').length) + '</div><div class="k-l">اسقاط‌شده</div></div>';
  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const v = el.dataset.kpi.split(':')[1] || ''; netEqStatusFilter = (netEqStatusFilter === v) ? '' : v; const ss = document.getElementById('netEqStatusSel'); if (ss) ss.value = netEqStatusFilter; renderNetEquip(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */""", 1, 'NETEQ kpis clickable')

# --- SERVERS: 4 KPIs -> kind (سرور/سامانه) or status (در دسترس/قطع) ---
rep("""  if (k) k.innerHTML =
    '<div class="kpi"><div class="k-n">' + faNum(servers.filter(s => s.kind === 'server').length) + '</div><div class="k-l">سرور</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(servers.filter(s => s.kind === 'system').length) + '</div><div class="k-l">سامانه</div></div>' +
    '<div class="kpi"><div class="k-n">' + faNum(up) + '</div><div class="k-l">در دسترس</div></div>' +
    '<div class="kpi"><div class="k-n' + (down ? ' bad' : '') + '\">' + faNum(down) + '</div><div class="k-l">قطع</div></div>';""",
    """  if (k) k.innerHTML =
    '<div class="kpi' + (serverKindFilter === 'server' ? ' active' : '') + '" data-kpi="kind:server" title="فقط سرورها"><div class="k-n">' + faNum(servers.filter(s => s.kind === 'server').length) + '</div><div class="k-l">سرور</div></div>' +
    '<div class="kpi' + (serverKindFilter === 'system' ? ' active' : '') + '" data-kpi="kind:system" title="فقط سامانه‌ها"><div class="k-n">' + faNum(servers.filter(s => s.kind === 'system').length) + '</div><div class="k-l">سامانه</div></div>' +
    '<div class="kpi' + (serverStatusFilter === 'up' ? ' active' : '') + '" data-kpi="status:up" title="فقط در دسترس‌ها"><div class="k-n">' + faNum(up) + '</div><div class="k-l">در دسترس</div></div>' +
    '<div class="kpi' + (serverStatusFilter === 'down' ? ' active' : '') + '" data-kpi="status:down" title="فقط قطع‌ها"><div class="k-n' + (down ? ' bad' : '') + '\">' + faNum(down) + '</div><div class="k-l">قطع</div></div>';
  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { const p = el.dataset.kpi.split(':'); if (p[0] === 'kind') { serverKindFilter = (serverKindFilter === p[1]) ? 'all' : p[1]; const s = document.getElementById('serverKindSel'); if (s) s.value = serverKindFilter === 'all' ? '' : serverKindFilter; } else { serverStatusFilter = (serverStatusFilter === p[1]) ? '' : p[1]; const s = document.getElementById('serverStatusSel'); if (s) s.value = serverStatusFilter; } renderServerList(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the list; click again clears */""", 1, 'SERVERS kpis clickable')

# --- TICKETS: بک‌لاگ -> queue open, نقض‌شده -> queue breached (metrics stay static) ---
rep("""    '<div class="kpi"><div class="k-n">' + faNum(k.backlog) + '</div><div class="k-l">بک‌لاگ (باز)</div></div>' +""",
    """    '<div class="kpi' + (ticketQueue === 'open' ? ' active' : '') + '" data-kpi="queue:open" title="فقط تیکت‌های باز"><div class="k-n">' + faNum(k.backlog) + '</div><div class="k-l">بک‌لاگ (باز)</div></div>' +""", 1, 'TICKETS backlog kpi')
rep("""    '<div class="kpi"><div class="k-n' + (k.breached ? ' bad' : '') + '\">' + faNum(k.breached) + '</div><div class="k-l">نقض‌شده</div></div>';""",
    """    '<div class="kpi' + (ticketQueue === 'breached' ? ' active' : '') + '" data-kpi="queue:breached" title="فقط تیکت‌های نقض‌شده"><div class="k-n' + (k.breached ? ' bad' : '') + '\">' + faNum(k.breached) + '</div><div class="k-l">نقض‌شده</div></div>';
  el.querySelectorAll('[data-kpi]').forEach(b => b.onclick = () => { const q = b.dataset.kpi.split(':')[1]; ticketQueue = (ticketQueue === q) ? 'all' : q; renderTicketList(); renderTicketQueues(); }); /*VISUAL-FIX-v2.1: backlog/breached KPIs switch the ticket queue; click again clears */""", 1, 'TICKETS breached kpi + binding')

# --- TRASH: new minimal filter flag (expiring-only); KPIs toggle it ---
rep("function renderTrash() {",
    "let trashExpiringOnly = false; /*VISUAL-FIX-v2.1: summary-KPI filter — only items expiring within 7 days */\nfunction renderTrash() {", 1, 'TRASH flag')
rep("""  if (k) k.innerHTML = '<div class="kpi"><div class="k-n">' + faNum(trash.length) + '</div><div class="k-l">مورد در سطل</div></div>'
    + '<div class="kpi"><div class="k-n">' + faNum(trash.filter(x => Date.parse(x.expiresAt) - Date.now() < 7 * 86400000).length) + '</div><div class="k-l">در آستانه حذف (کمتر از ۷ روز)</div></div>';""",
    """  if (k) k.innerHTML = '<div class="kpi' + (!trashExpiringOnly ? ' active' : '') + '" data-kpi="all" title="همه موارد سطل"><div class="k-n">' + faNum(trash.length) + '</div><div class="k-l">مورد در سطل</div></div>'
    + '<div class="kpi' + (trashExpiringOnly ? ' active' : '') + '" data-kpi="expiring" title="فقط موارد در آستانه حذف"><div class="k-n">' + faNum(trash.filter(x => Date.parse(x.expiresAt) - Date.now() < 7 * 86400000).length) + '</div><div class="k-l">در آستانه حذف (کمتر از ۷ روز)</div></div>';
  if (k) k.querySelectorAll('[data-kpi]').forEach(el => el.onclick = () => { trashExpiringOnly = (el.dataset.kpi === 'expiring'); renderTrash(); }); /*VISUAL-FIX-v2.1: summary KPIs filter the trash list */""", 1, 'TRASH kpis clickable')
rep("""  if (!trash.length) { el.innerHTML = '<div class="empty"><span class="e-t">سطل بازیافت خالی است.</span><span class="e-s">رکوردهای حذف‌شده ۳۰ روز اینجا می‌مانند و قابل برگرداندن‌اند.</span></div>'; return; }
  el.innerHTML = trash.map(x => {""",
    """  const shown = trashExpiringOnly ? trash.filter(x => Date.parse(x.expiresAt) - Date.now() < 7 * 86400000) : trash;
  if (!shown.length) { el.innerHTML = '<div class="empty"><span class="e-t">' + (trash.length ? 'موردی با این فیلتر نیست.' : 'سطل بازیافت خالی است.') + '</span><span class="e-s">' + (trash.length ? 'فیلتر خلاصه را عوض کن.' : 'رکوردهای حذف‌شده ۳۰ روز اینجا می‌مانند و قابل برگرداندن‌اند.') + '</span></div>'; return; }
  el.innerHTML = shown.map(x => {""", 1, 'TRASH list respects flag')

open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK")
