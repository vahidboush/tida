# -*- coding: utf-8 -*-
"""VISUAL-FIX-v2.1 (persistence principle, user 10 Nov):
Nothing is ever deleted — a record takes a final status instead.
- ticket row delete -> close the ticket (op); detail delete -> mistaken-record delete (sup, trash)
- user row delete -> retire the user (op); detail delete -> mistaken-record delete (sup, trash)
- server row delete -> retire/out-of-service toggle (op) + new `retired` field; detail gets mistaken-record delete (sup, trash)
- neteq row delete -> scrap the equipment (op); form gets mistaken-record delete (sup, trash)
- delivery row delete -> return all items to stock (op); bulk delete removed; detail delete -> mistaken-record delete (sup, trash)
- delivery status filter added (delivered/returned/partial/retired)
- retired servers are excluded from down/problem counts and from monitoring; a retired KPI + filter option are added.
Run from ~/workspace/kb-app/v2/work. Asserts counts; aborts on mismatch.
"""
PATH = 'template-v2.html'
t = open(PATH, encoding='utf-8').read()

def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f"{tag}: expected {n}, found {c}: {old[:120]!r}"
    t = t.replace(old, new)
    print(f"OK {tag} x{n}")

# ---------- 0. trash header comment + empty-state text ----------
rep("""/*UNIFIED-v1 item 12.1: recycle bin — nothing is ever permanently deleted
  from the UI. A deleted record goes to trash for 30 days; only the
  supervisor can restore it or delete it permanently. */""",
    """/*UNIFIED-v1 item 12.1: recycle bin — nothing is ever permanently deleted
  from the UI. A deleted record goes to trash for 30 days; only the
  supervisor can restore it or delete it permanently.
  VISUAL-FIX-v2.1 (persistence principle): only a record entered BY MISTAKE
  ever enters trash. A normal record takes a final status instead (ticket
  closed, user retired, server out-of-service, equipment scrapped, delivery
  returned to stock) and stays in the data. The 30-day purge therefore only
  ever purges mistaken records. */""",
    1, 'trash comment')
rep("'رکوردهای حذف‌شده ۳۰ روز اینجا می‌مانند و قابل برگرداندن‌اند.'",
    "'فقط رکوردهای اشتباه واردشده اینجا می‌آیند (۳۰ روز قابل برگرداندن‌اند)؛ رکورد درست هرگز حذف نمی‌شود و وضعیت نهایی می‌گیرد.'",
    1, 'trash empty text')

# ---------- 0b. shared helper: mistaken-record delete ----------
rep("""function moveToTrash(kind, record, name) {""",
    """function deleteMistaken(kind, record, name, after) {
  /*VISUAL-FIX-v2.1 (persistence principle): real deletion exists ONLY for a
     record entered by mistake. The caller gates it to the supervisor; the
     confirm names it as a mistaken record; the audit log is written by
     moveToTrash; the record goes to the bin (recoverable for 30 days). */
  if (!confirm('«' + name + '» فقط چون اشتباه وارد شده حذف شود؟ این رکورد به سطل بازیافت می‌رود و تا ۳۰ روز قابل برگرداندن است. (رکورد درست هرگز حذف نمی‌شود؛ وضعیت نهایی می‌گیرد.)')) return false;
  moveToTrash(kind, record, name);
  if (typeof after === 'function') after();
  return true;
}
function moveToTrash(kind, record, name) {""",
    1, 'deleteMistaken helper')

# ================= TICKET =================
rep("""<button type="button" class="icon-btn" data-tact="detail" data-id="' + t.id + '" title="جزئیات">' + IC.eye + '</button><button type="button" class="icon-btn" data-tact="del" data-id="' + t.id + '" title="حذف">' + IC.trash + '</button>""",
    """<button type="button" class="icon-btn" data-tact="detail" data-id="' + t.id + '" title="جزئیات">' + IC.eye + '</button><button type="button" class="icon-btn" data-tact="close" data-id="' + t.id + '" title="بستن تیکت (حذف نمی‌شود)">' + IC.check + '</button>""",
    1, 'ticket row close button')
rep("""    if (b.dataset.tact === 'del') requireAdmin('حذف تیکت', () => {
      if (!confirm('تیکت ' + (t.code || t.title) + ' به سطل بازیافت برود؟')) return;
      moveToTrash('ticket', t, t.code + ' — ' + t.title);
      tickets = tickets.filter(x => x.id !== t.id);
      store.save(); renderTicketList(); updateNotifBadges(); toast('به سطل بازیافت رفت.');
    }, 'sup');""",
    """    if (b.dataset.tact === 'close') requireAdmin('بستن تیکت', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action closes the ticket — it stays in the data */
      if (t.status === 'closed') { toast('این تیکت از قبل بسته است.'); return; }
      if (!confirm('تیکت ' + (t.code || t.title) + ' بسته شود؟ تیکت در دیتا می‌ماند و حذف نمی‌شود.')) return;
      t.status = 'closed';
      ticketHist(t, 'بسته شد (به‌جای حذف — اصل ماندگاری)');
      logChange('edit', 'ticket', 'تیکت ' + (t.code || '') + ' «' + t.title + '»', 'بسته شد — در دیتا می‌ماند');
      store.save(); renderTicketList(); updateNotifBadges(); toast('تیکت بسته شد.');
    }, 'op');""",
    1, 'ticket row close handler')
rep("""    + '<button class="btn danger btn-sm" id="tDetailDel">حذف</button>'""",
    """    + '<button class="btn danger btn-sm" id="tDetailDel">حذف رکورد اشتباه</button>'""",
    1, 'ticket detail del label')
rep("""  document.getElementById('tDetailDel').onclick = () => requireAdmin('حذف تیکت', () => {
    if (!confirm('تیکت ' + (t.code || t.title) + ' به سطل بازیافت برود؟')) return;
    moveToTrash('ticket', t, t.code + ' — ' + t.title);
    tickets = tickets.filter(x => x.id !== t.id);
    store.save(); closeDrawers(); renderTicketList(); updateNotifBadges(); toast('به سطل بازیافت رفت.');
  }, 'sup');""",
    """  document.getElementById('tDetailDel').onclick = () => requireAdmin('حذف رکورد اشتباه', () => { /*VISUAL-FIX-v2.1: real delete only for a mistakenly-entered ticket */
    deleteMistaken('ticket', t, t.code + ' — ' + t.title, () => {
      tickets = tickets.filter(x => x.id !== t.id);
      store.save(); closeDrawers(); renderTicketList(); updateNotifBadges(); toast('رکورد اشتباه به سطل بازیافت رفت.');
    });
  }, 'sup');""",
    1, 'ticket detail mistaken delete')

# ================= USER =================
rep("""<button type="button" class="icon-btn" data-uact="del" data-id="${u.id}" title="حذف">${IC.trash}</button>""",
    """<button type="button" class="icon-btn" data-uact="del" data-id="${u.id}" title="بازنشسته کردن (حذف نمی‌شود)">${IC.trash}</button>""",
    1, 'user row retire button title')
rep("""          <button class="btn danger btn-sm" data-uact="del" data-id="${u.id}">حذف</button>""",
    """          <button class="btn danger btn-sm" data-uact="del" data-id="${u.id}">بازنشسته</button>""",
    1, 'user expanded retire button')
rep("""    if (b.dataset.uact === 'del') requireAdmin('حذف کاربر', () => {
      if (!confirm('کاربر ' + userFullName(u) + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;
      moveToTrash('user', u, userFullName(u));
      users = users.filter(x => x.id !== u.id);
      store.save(); renderUserList(); toast('به سطل بازیافت رفت.');
    }, 'sup');""",
    """    if (b.dataset.uact === 'del') requireAdmin('بازنشسته کردن کاربر', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action retires the user — access rights are NOT touched */
      if (u.status === 'بازنشسته') { toast('این کاربر از قبل بازنشسته است.'); return; }
      if (!confirm('کاربر ' + userFullName(u) + ' بازنشسته شود؟ در دیتا می‌ماند و با فیلتر وضعیت «بازنشسته» دیده می‌شود؛ دسترسی‌هایش عوض نمی‌شوند.')) return;
      u.status = 'بازنشسته';
      logChange('edit', 'user', 'کاربر «' + userFullName(u) + '»', 'بازنشسته شد — در دیتا می‌ماند');
      store.save(); renderUserList(); toast('کاربر بازنشسته شد.');
    }, 'op');""",
    1, 'user row retire handler')
rep("""<button class="btn btn-sm danger" id="udDelBtn">حذف</button>""",
    """<button class="btn btn-sm danger" id="udDelBtn">حذف رکورد اشتباه</button>""",
    1, 'user detail del label')
rep("""  document.getElementById('udDelBtn').onclick = () => requireAdmin('حذف کاربر', () => {
    if (!confirm('کاربر ' + name + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;
    moveToTrash('user', u, name);
    users = users.filter(x => x.id !== u.id);
    store.save(); showView('users'); toast('به سطل بازیافت رفت.');
  }, 'sup');""",
    """  document.getElementById('udDelBtn').onclick = () => requireAdmin('حذف رکورد اشتباه', () => { /*VISUAL-FIX-v2.1: real delete only for a mistakenly-entered user */
    deleteMistaken('user', u, name, () => {
      users = users.filter(x => x.id !== u.id);
      store.save(); showView('users'); toast('رکورد اشتباه به سطل بازیافت رفت.');
    });
  }, 'sup');""",
    1, 'user detail mistaken delete')

# ================= SERVER =================
rep("""  s.status = ['up', 'down', 'unknown'].indexOf(s.status) >= 0 ? s.status : 'unknown';""",
    """  s.status = ['up', 'down', 'unknown'].indexOf(s.status) >= 0 ? s.status : 'unknown';
  s.retired = !!s.retired; /*VISUAL-FIX-v2.1 (persistence principle): final status of a server/system — out of service, stays in the data */""",
    1, 'normalizeServer retired')
rep("""function serverStatusFa(s) { return s === 'up' ? 'در دسترس' : s === 'down' ? 'قطع' : 'نامشخص'; }""",
    """function serverStatusFa(s) { return s === 'retired' ? 'خارج از سرویس' : s === 'up' ? 'در دسترس' : s === 'down' ? 'قطع' : 'نامشخص'; }
function serverEffStatus(s) { return (s && s.retired) ? 'retired' : (s ? s.status : 'unknown'); } /*VISUAL-FIX-v2.1: a retired server's effective status is 'retired' whatever the last probe said */""",
    1, 'serverEffStatus')
rep("""    if (serverStatusFilter && s.status !== serverStatusFilter) return false;""",
    """    if (serverStatusFilter === 'retired') { if (!s.retired) return false; }
    else if (serverStatusFilter && (s.retired || s.status !== serverStatusFilter)) return false;""",
    1, 'serverFilteredList retired')
rep("""  const up = servers.filter(s => s.status === 'up').length;
  const down = servers.filter(s => s.status === 'down').length;""",
    """  const up = servers.filter(s => !s.retired && s.status === 'up').length;
  const down = servers.filter(s => !s.retired && s.status === 'down').length;
  const retired = servers.filter(s => s.retired).length; /*VISUAL-FIX-v2.1: final-status KPI, linkable like the others */""",
    1, 'server KPI counts')
rep("""    '<div class="kpi' + (serverStatusFilter === 'down' ? ' active' : '') + '" data-kpi="status:down" title="فقط قطع‌ها"><div class="k-n' + (down ? ' bad' : '') + '">' + faNum(down) + '</div><div class="k-l">قطع</div></div>';""",
    """    '<div class="kpi' + (serverStatusFilter === 'down' ? ' active' : '') + '" data-kpi="status:down" title="فقط قطع‌ها"><div class="k-n' + (down ? ' bad' : '') + '">' + faNum(down) + '</div><div class="k-l">قطع</div></div>'
    + '<div class="kpi' + (serverStatusFilter === 'retired' ? ' active' : '') + '" data-kpi="status:retired" title="فقط خارج از سرویس‌ها"><div class="k-n">' + faNum(retired) + '</div><div class="k-l">خارج از سرویس</div></div>';""",
    1, 'server retired KPI')
rep("""<select id="serverStatusSel"><option value="">همه وضعیت‌ها</option><option value="up">در دسترس</option><option value="down">قطع</option><option value="unknown">نامشخص</option></select>""",
    """<select id="serverStatusSel"><option value="">همه وضعیت‌ها</option><option value="up">در دسترس</option><option value="down">قطع</option><option value="unknown">نامشخص</option><option value="retired">خارج از سرویس</option></select>""",
    1, 'server status select retired option')
rep("""    return '<div class="srv-card"><div class="srv-head"><div><b>' + esc(s.name) + '</b> <span class="meta">(' + (s.kind === 'server' ? 'سرور' : 'سامانه') + ')</span></div><span class="srv-badge ' + s.status + '">' + serverStatusFa(s.status) + '</span></div>'""",
    """    return '<div class="srv-card"><div class="srv-head"><div><b>' + esc(s.name) + '</b> <span class="meta">(' + (s.kind === 'server' ? 'سرور' : 'سامانه') + ')</span></div><span class="srv-badge ' + serverEffStatus(s) + '">' + serverStatusFa(serverEffStatus(s)) + '</span></div>'""",
    1, 'server card badge retired')
rep("""<button class="btn danger btn-sm" data-sact="del" data-id="' + s.id + '">حذف</button>""",
    """<button class="btn danger btn-sm" data-sact="retire" data-id="' + s.id + '">' + (s.retired ? 'بازگرداندن به سرویس' : 'خارج از سرویس') + '</button>""",
    1, 'server row retire button')
rep("""    if (b.dataset.sact === 'del') requireAdmin('حذف سرور/سامانه', () => {
      if (!confirm('«' + s.name + '» به سطل بازیافت برود؟ سامانه‌هایی که به آن وصل‌اند، اتصالشان خالی می‌شود.')) return;
      servers.forEach(x => { if (x.linkedServerId === s.id) x.linkedServerId = ''; });
      moveToTrash('server', s, s.name);
      servers = servers.filter(x => x.id !== s.id);
      store.save(); renderServerList(); updateNotifBadges(); toast('به سطل بازیافت رفت.');
    }, 'sup');""",
    """    if (b.dataset.sact === 'retire') requireAdmin('تغییر وضعیت سرویس سرور/سامانه', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action toggles out-of-service — the record and its links stay */
      if (!s.retired) {
        if (!confirm('«' + s.name + '» خارج از سرویس شود؟ در دیتا می‌ماند، پایش نمی‌شود و در «قطع» شمرده نمی‌شود.')) return;
        s.retired = true;
        logChange('edit', 'server', '«' + s.name + '»', 'خارج از سرویس شد — در دیتا می‌ماند');
        toast('خارج از سرویس شد.');
      } else {
        if (!confirm('«' + s.name + '» به سرویس برگردد؟ پایش دوباره فعال می‌شود.')) return;
        s.retired = false; s.status = 'unknown';
        logChange('edit', 'server', '«' + s.name + '»', 'به سرویس برگشت');
        toast('به سرویس برگشت.');
      }
      store.save(); renderServerList(); updateNotifBadges();
    }, 'op');""",
    1, 'server row retire handler')
rep("""  const wasDown = s.status === 'down';""",
    """  if (s.retired) { toast('«' + s.name + '» خارج از سرویس است؛ بررسی نمی‌شود.'); return; } /*VISUAL-FIX-v2.1: retired servers are not probed and never alert */
  const wasDown = s.status === 'down';""",
    1, 'checkServerNow skips retired')
rep("""    document.getElementById('serverMonitorBox').innerHTML = '<p>وضعیت: <b>' + serverStatusFa(s.status) + '</b>'""",
    """    document.getElementById('serverMonitorBox').innerHTML = '<p>وضعیت: <b>' + serverStatusFa(serverEffStatus(s)) + '</b>'""",
    1, 'server monitor box retired')
rep("""    + '<dt>وضعیت پایش</dt><dd><span class="srv-badge ' + s.status + '">' + serverStatusFa(s.status) + '</span> '""",
    """    + '<dt>وضعیت پایش</dt><dd><span class="srv-badge ' + serverEffStatus(s) + '">' + serverStatusFa(serverEffStatus(s)) + '</span> '""",
    1, 'server detail badge retired')
rep("""  const srvDown = servers.filter(s => s.status === 'down').length;
  const sysProb = servers.filter(s => s.kind === 'system' && s.status !== 'up').length; /*VISUAL-FIX-v2.1: problem systems = سامانه with status other than up (down or unknown) */""",
    """  const srvDown = servers.filter(s => !s.retired && s.status === 'down').length;
  const sysProb = servers.filter(s => s.kind === 'system' && !s.retired && s.status !== 'up').length; /*VISUAL-FIX-v2.1: problem systems = سامانه with status other than up (down or unknown) — retired systems are not problems */""",
    1, 'liveBox excludes retired')
# server form: retired checkbox
rep("""      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>""",
    """      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="sNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>
      <label style="display:flex;gap:6px;align-items:center;font-size:14px;margin:10px 0 3px"><input type="checkbox" id="sRetired" style="width:auto"> خارج از سرویس (در دیتا می‌ماند؛ پایش نمی‌شود)</label>""",
    1, 'server form retired checkbox')
rep("""  document.getElementById('sNote').value = '';
  document.getElementById('serverMonitorBox').innerHTML = '<p class="meta">پس از ثبت، وضعیت با دکمه «بررسی الان» یا پایش دوره‌ای به‌روز می‌شود.</p>';""",
    """  document.getElementById('sNote').value = '';
  document.getElementById('sRetired').checked = false;
  document.getElementById('serverMonitorBox').innerHTML = '<p class="meta">پس از ثبت، وضعیت با دکمه «بررسی الان» یا پایش دوره‌ای به‌روز می‌شود.</p>';""",
    1, 'resetServerForm retired')
rep("""    document.getElementById('sNote').value = s.note || '';""",
    """    document.getElementById('sNote').value = s.note || '';
    document.getElementById('sRetired').checked = !!s.retired;""",
    1, 'openServerForm retired fill')
rep("""  rec.note = document.getElementById('sNote').value.trim();""",
    """  rec.note = document.getElementById('sNote').value.trim();
  rec.retired = document.getElementById('sRetired').checked; /*VISUAL-FIX-v2.1: un-retire from the form */""",
    1, 'saveServerDraft retired')
# server detail drawer: mistaken-record delete button + binding
rep("""    <button class="btn accent" id="serverDetailEditBtn" type="button">ویرایش</button>""",
    """    <button class="btn accent" id="serverDetailEditBtn" type="button">ویرایش</button>
    <button class="btn danger" id="serverDetailDelBtn" type="button">حذف رکورد اشتباه</button>""",
    1, 'server detail del button')
rep("""  document.querySelectorAll('#serverDetailBody [data-t]').forEach(a => a.onclick = () => { closeDrawers(); openTicketDetail(a.dataset.t); });""",
    """  document.querySelectorAll('#serverDetailBody [data-t]').forEach(a => a.onclick = () => { closeDrawers(); openTicketDetail(a.dataset.t); });
  document.getElementById('serverDetailDelBtn').onclick = () => requireAdmin('حذف رکورد اشتباه', () => { /*VISUAL-FIX-v2.1: real delete only for a mistakenly-entered server/system */
    deleteMistaken('server', s, s.name, () => {
      servers = servers.filter(x => x.id !== s.id);
      store.save(); closeDrawers(); renderServerList(); updateNotifBadges(); toast('رکورد اشتباه به سطل بازیافت رفت.');
    });
  }, 'sup');""",
    1, 'server detail del binding')
# server exports/reports: effective status
rep("""serverStatusFa(s.status), s.lastCheck ? fmtJalaliDT(s.lastCheck) : '', (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '']);""",
    """serverStatusFa(serverEffStatus(s)), s.lastCheck ? fmtJalaliDT(s.lastCheck) : '', (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '']);""",
    1, 'server CSV export retired')
rep("""    servers: servers.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: s.status, lastCheck: s.lastCheck })),""",
    """    servers: servers.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: serverEffStatus(s), lastCheck: s.lastCheck })),""",
    1, 'unified report servers retired')
rep("""    counts: { servers: servers.length, systems: servers.filter(s => s.kind === 'system').length, serversUp: servers.filter(s => s.status === 'up').length, serversDown: servers.filter(s => s.status === 'down').length,""",
    """    counts: { servers: servers.length, systems: servers.filter(s => s.kind === 'system').length, serversUp: servers.filter(s => !s.retired && s.status === 'up').length, serversDown: servers.filter(s => !s.retired && s.status === 'down').length, serversRetired: servers.filter(s => s.retired).length,""",
    1, 'unified report counts retired')
rep("""'<tr><td>' + esc(s.name) + '</td><td>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</td><td>' + serverStatusFa(s.status) + '</td><td>' + (s.lastCheck ? esc(fmtJalaliDT(s.lastCheck)) : '—') + '</td></tr>'""",
    """'<tr><td>' + esc(s.name) + '</td><td>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</td><td>' + serverStatusFa(serverEffStatus(s)) + '</td><td>' + (s.lastCheck ? esc(fmtJalaliDT(s.lastCheck)) : '—') + '</td></tr>'""",
    1, 'unified report table retired')

# ================= NETEQ =================
rep("""<button class="btn danger btn-sm" data-neact="del" data-id="' + e.id + '">حذف</button>""",
    """<button class="btn danger btn-sm" data-neact="del" data-id="' + e.id + '">اسقاط</button>""",
    1, 'neteq row scrap button')
rep("""    if (b.dataset.neact === 'del') requireAdmin('حذف تجهیز شبکه', () => {
      if (!confirm('«' + e.name + '» به سطل بازیافت برود؟')) return;
      moveToTrash('neteq', e, e.name);
      netEquip = netEquip.filter(x => x.id !== e.id);
      store.save(); renderNetEquip(); updateNotifBadges(); toast('به سطل بازیافت رفت.');
    }, 'sup');""",
    """    if (b.dataset.neact === 'del') requireAdmin('اسقاط تجهیز شبکه', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action scraps the equipment — it stays in the data */
      if (e.status === 'retired') { toast('این تجهیز از قبل اسقاط‌شده است.'); return; }
      if (!confirm('«' + e.name + '» اسقاط شود؟ در دیتا می‌ماند و با فیلتر وضعیت «اسقاط‌شده» دیده می‌شود.')) return;
      e.status = 'retired';
      logChange('edit', 'neteq', '«' + e.name + '»', 'اسقاط شد — در دیتا می‌ماند');
      store.save(); renderNetEquip(); updateNotifBadges(); toast('اسقاط شد.');
    }, 'op');""",
    1, 'neteq row scrap handler')
rep("""    <button class="btn accent" id="netEqSaveBtn">ثبت تجهیز</button>
    <button class="btn ghost" id="netEqDrawerCancel" type="button">انصراف</button>""",
    """    <button class="btn accent" id="netEqSaveBtn">ثبت تجهیز</button>
    <button class="btn danger" id="netEqDelBtn" type="button" style="display:none">حذف رکورد اشتباه</button>
    <button class="btn ghost" id="netEqDrawerCancel" type="button">انصراف</button>""",
    1, 'neteq form del button')
rep("""  document.getElementById('neNote').value = e ? e.note : '';
  openDrawer('netEqDrawer');""",
    """  document.getElementById('neNote').value = e ? e.note : '';
  document.getElementById('netEqDelBtn').style.display = e ? '' : 'none'; /*VISUAL-FIX-v2.1: mistaken-record delete only when editing an existing item */
  openDrawer('netEqDrawer');""",
    1, 'neteq form del visibility')
rep("""  const sv = document.getElementById('netEqSaveBtn');
  if (sv) sv.onclick = () => requireAdmin('ثبت تجهیز شبکه', saveNetEq, 'op');""",
    """  const sv = document.getElementById('netEqSaveBtn');
  if (sv) sv.onclick = () => requireAdmin('ثبت تجهیز شبکه', saveNetEq, 'op');
  const nd = document.getElementById('netEqDelBtn');
  if (nd) nd.onclick = () => requireAdmin('حذف رکورد اشتباه', () => { /*VISUAL-FIX-v2.1: real delete only for a mistakenly-entered item */
    const e = netEquip.find(x => x.id === netEqEditId);
    if (!e) return;
    deleteMistaken('neteq', e, e.name, () => {
      netEquip = netEquip.filter(x => x.id !== e.id);
      store.save(); closeDrawers(); renderNetEquip(); updateNotifBadges(); toast('رکورد اشتباه به سطل بازیافت رفت.');
    });
  }, 'sup');""",
    1, 'neteq form del binding')

# ================= DELIVERY =================
rep("""<button type="button" class="icon-btn" data-dact="del" data-id="${r.id}" title="حذف">${IC.trash}</button>""",
    """<button type="button" class="icon-btn" data-dact="del" data-id="${r.id}" title="بازگرداندن همه اقلام به انبار (حذف نمی‌شود)">${IC.trash}</button>""",
    1, 'delivery row return button title')
rep("""          <button class="btn danger btn-sm" data-dact="del" data-id="${r.id}">حذف</button>""",
    """          <button class="btn danger btn-sm" data-dact="del" data-id="${r.id}">بازگرداندن به انبار</button>""",
    1, 'delivery expanded return button')
rep("""    if (b.dataset.dact === 'del') requireAdmin('حذف تحویل', () => {
      if (!confirm('تحویل ' + delivFullName(r) + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;
      moveToTrash('delivery', r, delivFullName(r));
      deliveries = deliveries.filter(x => x.id !== r.id);
      delivSelected.delete(r.id);
      store.save(); renderDelivList(); toast('به سطل بازیافت رفت.');
    }, 'sup');""",
    """    if (b.dataset.dact === 'del') requireAdmin('بازگرداندن تحویل به انبار', () => { /*VISUAL-FIX-v2.1 (persistence principle): the row action returns every deliverable item to stock — the custody record stays as history */
      const mov = (r.items || []).filter(it => it && (itemStatusOf(it) === 'delivered' || itemStatusOf(it) === 'stock'));
      if (!mov.length || mov.every(it => itemStatusOf(it) === 'stock')) { toast('همه اقلام این تحویل از قبل در انبار است.'); return; }
      if (!confirm('همه اقلام تحویل «' + delivFullName(r) + '» به انبار برگردد؟ رکورد تحویل در دیتا می‌ماند و حذف نمی‌شود.')) return;
      mov.forEach(it => setItemStatus(it, 'stock', 'بازگشت گروهی (به‌جای حذف)'));
      logChange('edit', 'delivery', 'تحویل «' + delivFullName(r) + '»', 'همه اقلام به انبار برگشت — تحویل در دیتا می‌ماند');
      delivSelected.delete(r.id);
      store.save(); renderDelivList(); toast('اقلام به انبار برگشت.');
    }, 'op');""",
    1, 'delivery row return handler')
rep("""<select id="delivBulkSel"><option value="">— اقدام گروهی —</option><option value="checkin">بازگشت اقلام</option><option value="checkout">تحویل اقلام</option><option value="del">حذف</option></select>""",
    """<select id="delivBulkSel"><option value="">— اقدام گروهی —</option><option value="checkin">بازگشت اقلام</option><option value="checkout">تحویل اقلام</option></select>""",
    1, 'bulk del option removed')
rep("""    if (act === 'del') {
      requireAdmin('حذف گروهی تحویل', () => {
        if (!confirm(faNum(sel.length) + ' تحویل حذف شود؟ (به سطل بازیافت می‌روند)')) return;
        sel.forEach(r => moveToTrash('delivery', r, delivFullName(r)));
        deliveries = deliveries.filter(r => !delivSelected.has(r.id));
        delivSelected.clear();
        store.save(); renderDelivList(); toast('به سطل بازیافت رفتند.');
      }, 'sup');
      return;
    }
""",
    """""",
    1, 'bulk del branch removed')
rep("""<button class="btn btn-sm danger" id="ddDelBtn">حذف</button>""",
    """<button class="btn btn-sm danger" id="ddDelBtn">حذف رکورد اشتباه</button>""",
    1, 'delivery detail del label')
rep("""  document.getElementById('ddDelBtn').onclick = () => requireAdmin('حذف تحویل', () => {
    if (!confirm('تحویل ' + name + ' حذف شود؟ (به سطل بازیافت می‌رود)')) return;
    moveToTrash('delivery', r, name);
    deliveries = deliveries.filter(x => x.id !== r.id);
    store.save(); showView('delivery'); toast('به سطل بازیافت رفت.');
  }, 'sup');""",
    """  document.getElementById('ddDelBtn').onclick = () => requireAdmin('حذف رکورد اشتباه', () => { /*VISUAL-FIX-v2.1: real delete only for a mistakenly-entered delivery */
    deleteMistaken('delivery', r, name, () => {
      deliveries = deliveries.filter(x => x.id !== r.id);
      store.save(); showView('delivery'); toast('رکورد اشتباه به سطل بازیافت رفت.');
    });
  }, 'sup');""",
    1, 'delivery detail mistaken delete')
# delivery status filter (final statuses as a filter)
rep("""    <div class="toolbar"><input type="search" id="delivQ" placeholder="جست‌وجو: نام، بهره‌بردار، کد ملی، سریال، اموال…">
      <select id="delivTypeSel" title="فیلتر بر اساس نوع تجهیز"></select>""",
    """    <div class="toolbar"><input type="search" id="delivQ" placeholder="جست‌وجو: نام، بهره‌بردار، کد ملی، سریال، اموال…">
      <select id="delivTypeSel" title="فیلتر بر اساس نوع تجهیز"></select>
      <select id="delivStatusSel" title="فیلتر بر اساس وضعیت تحویل"><option value="">همه وضعیت‌ها</option><option value="delivered">تحویل‌شده</option><option value="returned">برگشته</option><option value="partial">جزئی</option><option value="retired">اسقاط‌شده</option></select>""",
    1, 'delivery status select')
rep("""function delivTypeFilteredList() {""",
    """let delivStatusFilter = ''; /*VISUAL-FIX-v2.1 (persistence principle): final statuses are filters — returned deliveries stay visible */
function delivStatusOf(d) { const l = delivStatusSummary(d).label; return l === 'کامل' ? 'delivered' : l === 'برگشته' ? 'returned' : l === 'جزئی' ? 'partial' : l === 'اسقاط‌شده' ? 'retired' : ''; }
function delivTypeFilteredList() {""",
    1, 'delivStatusFilter var')
rep("""    if (delivTypeFilter && !delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)) return false;""",
    """    if (delivTypeFilter && !delivCheckedItems(r).some(it => delivItemType(it.item) === delivTypeFilter)) return false;
    if (delivStatusFilter && delivStatusOf(r) !== delivStatusFilter) return false;""",
    1, 'delivTypeFilteredList status')
rep("""document.getElementById('delivTypeSel').addEventListener('change', ev => setDelivTypeFilter(ev.target.value));""",
    """document.getElementById('delivTypeSel').addEventListener('change', ev => setDelivTypeFilter(ev.target.value));
document.getElementById('delivStatusSel').addEventListener('change', ev => { delivStatusFilter = ev.target.value; renderDelivList(); });""",
    1, 'delivStatusSel listener')

open(PATH, 'w', encoding='utf-8').write(t)
print("PATCHED OK")
