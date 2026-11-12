#!/usr/bin/env python3
"""apply_patch_v27.py — v2.7 (ابلاغ workflow + chat ticketing): template patches.

Anchor-based, idempotent, fail-loud (same discipline as
apply_patch_v26.py): every replacement asserts its anchor occurs
exactly once; already-applied patches are detected by the marker
and skipped.
Usage: python3 apply_patch_v27.py [--check]   (check = dry run, no write)
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
TPL = U / 'work' / 'template-v2.html'
MARK = 'v2.7-ABLIGH'

CHECK = '--check' in sys.argv


def rep(tpl, old, new, label):
    n = tpl.count(old)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {old[:100]!r}'
    return tpl.replace(old, new, 1)


def rep_all(tpl, old, new, label, want=2):
    n = tpl.count(old)
    assert n == want, f'{label}: anchor count {n} != {want} :: {old[:100]!r}'
    return tpl.replace(old, new)


def ins_before(tpl, anchor, text, label):
    n = tpl.count(anchor)
    assert n == 1, f'{label}: anchor count {n} != 1 :: {anchor[:100]!r}'
    i = tpl.index(anchor)
    return tpl[:i] + text + tpl[i:]


CLOSE_SVG = """<svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>"""

ABLIGH_DRAWER = """
<aside id="ablaghDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="ablaghDrawerTitle">
  <div class="drawer-head">
    <h3 id="ablaghDrawerTitle">ثبت ابلاغ</h3>
    <div class="drawer-head-actions">
      <button class="drawer-close" id="ablaghDrawerClose" type="button" title="بستن">""" + CLOSE_SVG + """</button>
    </div>
  </div>
  <div class="drawer-body">
      <div id="ablaghErr" class="err"></div>
      <p class="hint">ابلاغ را ثبت کن؛ اپ به‌ازای هر سامانه‌ای که دسترسی‌اش عوض می‌شود یک تیکت برای کارشناس مسئول همان سامانه می‌سازد، واحد/محل شخص را خودکار عوض می‌کند و تیکت‌های بازش را به راهبر تازه می‌سپارد. اگر برای سامانه‌ای مسئول مشخص نشده باشد، تیکت بدون مسئول می‌ماند تا سرپرست بررسی کند.</p>
      <div class="form-grid">
        <label>شماره ابلاغ <span class="req">*</span><input id="abNumber" placeholder="مثلاً ۱۲۳۴"></label>
        <label>تاریخ ابلاغ <span class="req">*</span><input id="abDate" placeholder="۱۴۰۵/۰۸/۱۵" dir="ltr" style="text-align:left"></label>
        <label>کد ملی <span class="req">*</span><input id="abNid" placeholder="۱۰ رقم" dir="ltr" style="text-align:left" maxlength="10"></label>
        <label>نام <span class="req">*</span><input id="abFirstName"></label>
        <label>نام خانوادگی <span class="req">*</span><input id="abLastName"></label>
        <label>پست جدید <span class="req">*</span><select id="abPost"></select></label>
        <label>واحد <span class="req">*</span><select id="abUnit"></select></label>
        <label>محل استقرار (Office)<select id="abOffice"></select></label>
        <label>اقدام<select id="abAction"><option value="update">تغییر دسترسی‌ها (از چک‌لیست زیر)</option><option value="block">مسدود کردن همه دسترسی‌ها</option></select></label>
      </div>
      <h3 class="sec" style="font-size:17px">دسترسی‌های پست جدید</h3>
      <p class="hint">چک‌لیست از دسترسی‌های فعلی شخص پر می‌شود؛ با انتخاب پست جدید، قالب دسترسی آن پست اعمال می‌شود و می‌توانی کم‌وزیاد کنی. فقط سامانه‌هایی که نسبت به وضع فعلی عوض شده‌اند تیکت می‌گیرند.</p>
      <div id="ablaghAccesses"></div>
      <h3 class="sec" style="font-size:17px">ابلاغ‌های ثبت‌شده</h3>
      <div id="ablaghList"></div>
  </div>
  <div class="drawer-foot">
    <button class="btn accent" id="ablaghSaveBtn">ثبت ابلاغ و ساخت تیکت‌ها</button>
    <button class="btn ghost" id="ablaghCancelBtn" type="button">انصراف</button>
  </div>
</aside>
<aside id="personTimelineDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="personTimelineTitle">
  <div class="drawer-head">
    <h3 id="personTimelineTitle">گفت‌وگو</h3>
    <div class="drawer-head-actions">
      <button class="drawer-close" id="personTimelineClose" type="button" title="بستن">""" + CLOSE_SVG + """</button>
    </div>
  </div>
  <div class="drawer-body">
    <div id="personTimelineHead"></div>
    <div id="personTimelineSummary" style="margin:10px 0"></div>
    <div class="row" style="margin:6px 0"><button class="btn btn-sm" id="personTimelineCsvBtn" type="button">خروجی CSV خط زمانی</button></div>
    <div id="personTimelineBody"></div>
  </div>
  <div class="drawer-foot">
    <button class="btn accent" id="personTimelineCloseBtn" type="button">بستن</button>
  </div>
</aside>
"""

V27_JS = """
/* ================= v2.7: ابلاغ + تیکتینگ چت‌محور =================
   ابلاغ: فرم دستی (فقط سرپرست) -> POST /api/ablagh -> تیکت خودکار
   به‌ازای هر سامانه عوض‌شده، برای کارشناس مسئول همان سامانه (از
   فیلد مسئولیت roster)، با کپی برای راهبر واحد. تأیید/قطع دسترسی در
   جزئیات تیکت ابلاغ، تیک «دسترسی کاربران» را با تاریخ و مرجع ابلاغ
   به‌روز می‌کند. گفت‌وگو: لیست گفت‌وگوها به‌ازای هر نفر + خط زمانی
   یکپارچه همه رویدادهای آن شخص (تیکت، ابلاغ، تغییر دسترسی، تعویض
   قطعه، لاگین با کد ملی روی سیستم). */
let ticketViewMode = 'table'; /* 'table' | 'chat' */
let personTimelinePersonId = '';
let ablaghCurrentPersonId = '';
function displayComputerName(n) { /*v2.7: کام‌ نیم با PC بزرگ نمایش داده می‌شود (PC0142)؛ تطابق بدون حساسیت به بزرگی/کوچکی حروف است */
  const m = /^pc(\\d{4})$/i.exec(String(n || '').trim());
  return m ? 'PC' + m[1] : String(n || '');
}
function ablaghActionFa(a) { return { grant: 'اضافه شود', revoke: 'کم شود', block: 'مسدود شود' }[a] || a || '—'; }
function ablaghTicketBoxHtml(t) {
  if (!t || t.origin !== 'ablagh') return '';
  if (['new', 'open', 'pending'].indexOf(t.status) < 0) return '';
  const mayAct = (t.assigneeId && t.assigneeId === (admin.accountId || '')) || admin.levelRank(admin.level) >= 2;
  if (!mayAct) return '<p class="meta">تیکت ابلاغ — در انتظار اقدام «' + esc(ticketAssigneeName(t)) + '» است.</p>';
  return '<div class="box box-primary" style="margin-top:10px"><div class="box-header"><h3 class="box-title">اقدام ابلاغ — ' + esc(accessTitle(t.accessKey)) + ' (' + esc(ablaghActionFa(t.ablaghAction)) + ')</h3></div><div class="box-body">'
    + '<p class="meta">ابلاغ ' + esc(t.ablaghRef || '—') + ' (' + esc(t.ablaghDate || '—') + ') — بعد از انجام کار در خود سامانه، «تأیید» بزن تا تیک در «دسترسی کاربران» به‌روز شود؛ «قطع دسترسی» دسترسی را قطع می‌کند.</p>'
    + '<label style="display:block;font-size:14px;margin:6px 0 3px">توضیحات (اختیاری)<textarea id="abTicketNote" rows="2" placeholder="توضیح کارشناس — در فیلد توضیحات همان دسترسی نوشته می‌شود"></textarea></label>'
    + '<div class="row" style="margin-top:8px"><button class="btn accent btn-sm" id="abTicketConfirmBtn" type="button">تأیید</button> <button class="btn danger btn-sm" id="abTicketCutBtn" type="button">قطع دسترسی</button></div>'
    + '</div></div>';
}
function bindAblaghTicketBox(t) {
  const c = document.getElementById('abTicketConfirmBtn');
  if (c) c.onclick = () => ablaghTicketAction(t, 'confirm');
  const x = document.getElementById('abTicketCutBtn');
  if (x) x.onclick = () => { if (confirm('دسترسی «' + accessTitle(t.accessKey) + '» قطع شود؟')) ablaghTicketAction(t, 'cut'); };
}
async function ablaghTicketAction(t, mode) {
  const note = (document.getElementById('abTicketNote') || {}).value || '';
  const r = await aiFetchJSON('/api/ablagh/tickets/' + encodeURIComponent(t.id) + '/' + mode, { method: 'POST', body: JSON.stringify({ token: admin.token, note: note.trim() }) }, 8000);
  if (!r.ok) { toast('ناموفق: ' + aiErrText(r)); return; }
  await aiPullNow();
  renderTicketDetail(); renderTicketList(); updateNotifBadges();
  toast(mode === 'confirm' ? 'تأیید شد و تیک دسترسی به‌روز شد.' : 'دسترسی قطع شد.');
}
/* ---- ablagh form ---- */
function ablaghAccessesHtml(accesses) {
  const byKey = {};
  (accesses || []).forEach(a => { if (a && a.key) byKey[a.key] = a; });
  return ACCESS_CATALOG.map(c => {
    const a = byKey[c.key] || {};
    return '<label class="arow" data-key="' + esc(c.key) + '"><input type="checkbox" class="acheck" value="' + esc(c.key) + '"' + (a.checked ? ' checked' : '') + '> <span class="aname">' + esc(c.title) + '</span></label>';
  }).join('');
}
function ablaghApplyPostAccesses(keys) {
  document.querySelectorAll('#ablaghAccesses .arow').forEach(row => { row.querySelector('.acheck').checked = keys.indexOf(row.dataset.key) >= 0; });
}
function ablaghCollectAccesses() {
  return Array.from(document.querySelectorAll('#ablaghAccesses .acheck:checked')).map(c => c.closest('.arow').dataset.key);
}
function ablaghLookupPerson() {
  const nid = normNationalId(document.getElementById('abNid').value);
  const u = nid ? users.find(x => x.nationalId && normNationalId(x.nationalId) === nid) : null;
  ablaghCurrentPersonId = u ? u.id : '';
  if (u) {
    document.getElementById('abFirstName').value = u.firstName || '';
    document.getElementById('abLastName').value = u.lastName || '';
    fillPostSelect(document.getElementById('abPost'), u.post || '');
    document.getElementById('abUnit').value = u.unit || '';
    document.getElementById('abOffice').value = u.office || '';
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml(u.accesses || []);
  } else {
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }
}
function resetAblaghForm() {
  ablaghCurrentPersonId = '';
  document.getElementById('ablaghErr').textContent = '';
  document.getElementById('abNumber').value = '';
  document.getElementById('abDate').value = '';
  document.getElementById('abNid').value = '';
  document.getElementById('abFirstName').value = '';
  document.getElementById('abLastName').value = '';
  fillPostSelect(document.getElementById('abPost'), '');
  fillUnitSelect(document.getElementById('abUnit'), '');
  const off = document.getElementById('abOffice');
  off.innerHTML = '<option value="">— انتخاب —</option>' + allUnits().map(u => '<option value="' + esc(u) + '">' + esc(u) + '</option>').join('');
  document.getElementById('abAction').value = 'update';
  document.getElementById('ablaghAccesses').style.display = '';
  document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  renderAblaghList();
}
function renderAblaghList() {
  const el = document.getElementById('ablaghList');
  if (!el) return;
  const list = (ablaghs || []).slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 20);
  el.innerHTML = list.length
    ? '<table class="snipe-mini"><thead><tr><th>ابلاغ</th><th>تاریخ</th><th>شخص</th><th>پست جدید</th><th>تیکت‌ها</th></tr></thead><tbody>'
      + list.map(a => '<tr><td>' + esc(a.number || '') + '</td><td>' + esc(a.date || '') + '</td><td>' + esc(((a.firstName || '') + ' ' + (a.lastName || '')).trim()) + '</td><td>' + esc(a.newPostName || a.newPost || '') + '</td><td>' + faNum((a.ticketIds || []).length) + '</td></tr>').join('')
      + '</tbody></table>'
    : '<p class="meta">ابلاغی ثبت نشده است.</p>';
}
async function saveAblagh() {
  const err = document.getElementById('ablaghErr');
  const number = document.getElementById('abNumber').value.trim();
  const date = document.getElementById('abDate').value.trim();
  const nid = normNationalId(document.getElementById('abNid').value);
  const firstName = document.getElementById('abFirstName').value.trim();
  const lastName = document.getElementById('abLastName').value.trim();
  const postId = document.getElementById('abPost').value;
  const postName = (postById(postId) || {}).name || postId;
  const unit = document.getElementById('abUnit').value;
  const office = document.getElementById('abOffice').value;
  const action = document.getElementById('abAction').value;
  if (!number) { err.textContent = 'شماره ابلاغ را بنویس.'; return; }
  if (!date) { err.textContent = 'تاریخ ابلاغ را بنویس.'; return; }
  if (!/^\\d{10}$/.test(nid)) { err.textContent = 'کد ملی باید دقیقاً ۱۰ رقم باشد.'; return; }
  if (!firstName || !lastName) { err.textContent = 'نام و نام خانوادگی را بنویس.'; return; }
  if (!unit) { err.textContent = 'واحد را انتخاب کن.'; return; }
  err.textContent = '';
  const accesses = action === 'block' ? [] : ablaghCollectAccesses();
  const r = await aiFetchJSON('/api/ablagh', { method: 'POST', body: JSON.stringify({ token: admin.token, number, date, nationalId: nid, firstName, lastName, newPost: postId, newPostName: postName, unit, office, ou: unit, action, accesses }) }, 10000);
  if (!r.ok) { err.textContent = 'ناموفق: ' + aiErrText(r); return; }
  await aiPullNow();
  renderAblaghList(); renderTicketList(); updateNotifBadges();
  closeDrawers();
  toast('ابلاغ ' + number + ' ثبت شد — ' + faNum((r.data.tickets || []).length) + ' تیکت ساخته شد.');
}
/* ---- chat ticketing: conversations per person + unified timeline ---- */
function ticketConversations() {
  const byId = {};
  scopedTickets().forEach(t => {
    const rq = ticketRequester(t);
    if (!rq) return;
    const g = byId[t.requesterId] || (byId[t.requesterId] = { person: rq, tickets: [], lastTs: '', open: 0 });
    g.tickets.push(t);
    if (['new', 'open', 'pending'].indexOf(t.status) >= 0) g.open++;
    [t.createdAt, t.updatedAt].concat((t.messages || []).map(m => m.ts), (t.history || []).map(h => h.ts)).forEach(ts => { if (ts && (!g.lastTs || ts > g.lastTs)) g.lastTs = ts; });
  });
  return Object.keys(byId).map(k => byId[k]).sort((a, b) => String(b.lastTs || '').localeCompare(String(a.lastTs || '')));
}
function syncTicketViewMode() {
  const tb = document.getElementById('ticketViewTableBtn'), cb = document.getElementById('ticketViewChatBtn');
  if (tb) tb.classList.toggle('on', ticketViewMode === 'table');
  if (cb) cb.classList.toggle('on', ticketViewMode === 'chat');
  const tl = document.getElementById('ticketList'), cw = document.getElementById('ticketChatWrap');
  if (tl) tl.style.display = ticketViewMode === 'chat' ? 'none' : '';
  if (cw) cw.style.display = ticketViewMode === 'chat' ? '' : 'none';
}
function renderTicketChat() {
  syncTicketViewMode();
  const el = document.getElementById('ticketChatList');
  if (!el) return;
  const q = ((document.getElementById('ticketChatQ') || {}).value || '').trim();
  let convs = ticketConversations();
  if (q) {
    const nq = norm(q), nidq = normNationalId(q);
    convs = convs.filter(c => {
      const name = userFullName(c.person);
      if (nidq && normNationalId(c.person.nationalId || '') === nidq) return true;
      return norm(name).indexOf(nq) >= 0 || (nidq && normNationalId(c.person.nationalId || '').indexOf(nidq) >= 0);
    });
  }
  if (!convs.length) { el.innerHTML = '<p class="meta">گفت‌وگویی نیست.</p>'; return; }
  el.innerHTML = convs.map(c => {
    const last = c.tickets.slice().sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))[0];
    return '<div class="msg" data-person="' + esc(c.person.id) + '" style="cursor:pointer">'
      + '<div><b>' + esc(userFullName(c.person)) + '</b> <span class="meta">(' + esc(faNum(c.person.nationalId || '')) + ' • ' + esc(c.person.unit || '—') + ')</span></div>'
      + '<div class="meta">' + esc(last ? (last.code || '') + ' — ' + last.title : '') + '</div>'
      + '<div class="meta">' + esc(fmtJalaliDT(c.lastTs)) + (c.open ? ' • ' + faNum(c.open) + ' تیکت باز' : '') + '</div>'
      + '</div>';
  }).join('');
  el.querySelectorAll('[data-person]').forEach(row => row.onclick = () => openPersonTimeline(row.dataset.person));
}
function personTimelineEvents(person) {
  const evs = [];
  const nid = normNationalId(person.nationalId || '');
  const pTickets = tickets.filter(t => t.requesterId === person.id);
  const pTicketIds = pTickets.map(t => t.id);
  pTickets.forEach(t => {
    evs.push({ ts: t.createdAt, kind: 'ticket', reg: t.code || '', title: 'تیکت: ' + t.title, detail: (t.desc || '') + ' • وضعیت: ' + (TICKET_STATUS_FA[t.status] || t.status) + ' • مسئول: ' + ticketAssigneeName(t) + (t.solution ? ' • راه‌حل: ' + t.solution : ''), actor: '' });
    (t.messages || []).forEach(m => evs.push({ ts: m.ts, kind: 'message', reg: t.code || '', title: 'پیام در تیکت ' + (t.code || ''), detail: m.text || '', actor: m.author || '' }));
  });
  (ablaghs || []).forEach(a => {
    if (nid && normNationalId(a.nationalId || '') === nid) evs.push({ ts: a.createdAt, kind: 'ablagh', reg: 'ابلاغ ' + (a.number || ''), title: 'ابلاغ ' + (a.number || '') + ' — ' + ((a.newPostName || a.newPost) || ''), detail: 'تاریخ ابلاغ: ' + (a.date || '—') + ' • ' + faNum((a.ticketIds || []).length) + ' تیکت ساخته شد', actor: 'سرپرست' });
  });
  (changeLog || []).forEach(h => {
    const rid = String((h.meta && (h.meta.recordId || h.meta.recId)) || '');
    if (h.kind === 'user' && rid === String(person.id)) evs.push({ ts: h.ts, kind: 'change', reg: '', title: h.summary || h.target || '', detail: '', actor: h.actor || '' });
    else if (h.kind === 'ticket' && pTicketIds.indexOf(rid) >= 0) evs.push({ ts: h.ts, kind: 'change', reg: '', title: h.summary || h.target || '', detail: '', actor: h.actor || '' });
  });
  scopedDeliveries().forEach(d => {
    const dNid = normNationalId(d.nationalId || '');
    (d.items || []).forEach(it => {
      if (!it || it.item !== 'کیس' || !it.computerName) return;
      const benNid = normNationalId(it.benNid || dNid || '');
      if (!nid || benNid !== nid) return;
      if (it.lastSeen) evs.push({ ts: it.lastSeen, kind: 'login', reg: displayComputerName(it.computerName), title: 'لاگین با کد ملی روی ' + displayComputerName(it.computerName), detail: 'آخرین گزارش کلاینت اینونتری', actor: '' });
      (it.history || []).forEach(h => {
        if (h.action === 'board-change') evs.push({ ts: h.at, kind: 'part', reg: displayComputerName(it.computerName), title: 'تعویض قطعه در ' + displayComputerName(it.computerName), detail: h.note || '', actor: h.by || '' });
        else if (h.action === 'alert-created') evs.push({ ts: h.at, kind: 'alert', reg: displayComputerName(it.computerName), title: 'هشدار کد ملی تازه روی ' + displayComputerName(it.computerName), detail: h.note || '', actor: h.by || '' });
      });
    });
  });
  evs.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
  return evs;
}
function openPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) return;
  personTimelinePersonId = personId;
  document.getElementById('personTimelineTitle').textContent = 'گفت‌وگو — ' + userFullName(p);
  renderPersonTimeline(personId);
  openDrawer('personTimelineDrawer');
}
function renderPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) { closeDrawers(); return; }
  const evs = personTimelineEvents(p);
  document.getElementById('personTimelineHead').innerHTML =
    '<dl class="snipe-kv">'
    + '<dt>شخص</dt><dd>' + esc(userFullName(p)) + ' (' + esc(faNum(p.nationalId || '')) + ')</dd>'
    + '<dt>واحد / محل</dt><dd>' + esc((p.unit || '—') + ' / ' + (p.office || '—')) + '</dd>'
    + '<dt>پست</dt><dd>' + esc((postById(p.post) || {}).name || p.post || '—') + '</dd>'
    + '<dt>وضعیت</dt><dd>' + esc(p.status || '—') + '</dd>'
    + '</dl>';
  const counts = {};
  evs.forEach(e => counts[e.kind] = (counts[e.kind] || 0) + 1);
  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین روی سیستم', part: 'تعویض قطعه', alert: 'هشدار انتقال' };
  document.getElementById('personTimelineSummary').innerHTML = '<div class="kpi-row">'
    + Object.keys(KIND_FA).filter(k => counts[k]).map(k => '<div class="kpi"><div class="k-n">' + faNum(counts[k]) + '</div><div class="k-l">' + KIND_FA[k] + '</div></div>').join('')
    + '</div><p class="meta">خط زمانی کل دوره خدمت — تازه‌ترین رویداد بالا.</p>';
  document.getElementById('personTimelineBody').innerHTML = evs.length
    ? evs.map(e => '<div class="msg"><div class="m-head">' + esc(fmtJalaliDT(e.ts)) + (e.reg ? ' • ' + esc(e.reg) : '') + (e.actor ? ' • ' + esc(e.actor) : '') + '</div><div><b>' + esc(e.title) + '</b>' + (e.detail ? '<br>' + esc(e.detail) : '') + '</div></div>').join('')
    : '<p class="meta">رویدادی نیست.</p>';
}
function personTimelineCsv(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) return;
  const evs = personTimelineEvents(p);
  const KIND_FA = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین', part: 'تعویض قطعه', alert: 'هشدار' };
  const rows = [['ردیف', 'تاریخ', 'نوع', 'شماره ثبت', 'عنوان', 'توضیح', 'انجام‌دهنده']];
  evs.forEach((e, i) => rows.push([faNum(String(i + 1)), fmtJalaliDT(e.ts), KIND_FA[e.kind] || e.kind, e.reg || '', e.title, e.detail || '', e.actor || '']));
  downloadBlob(new Blob([rowsToCSV(rows)], { type: 'text/csv;charset=utf-8' }), 'timeline-' + (p.nationalId || p.id) + '.csv');
  toast('خروجی خط زمانی دانلود شد (' + faNum(evs.length) + ' ردیف).');
}
"""


def main():
    tpl = TPL.read_text()
    if MARK in tpl:
        print('template already patched, skipping')
        return 0

    # T1: version footer.
    tpl = rep(tpl,
              '    <div class="side-ver">v2.6 • شبکه‌ای</div>',
              '    <div class="side-ver">v2.7 • شبکه‌ای</div> <!--' + MARK + '-->',
              'T1-version')
    # T2: KEY_ABL constant.
    tpl = rep(tpl,
              "const KEY_TKT = 'kb-tickets-v3';",
              "const KEY_TKT = 'kb-tickets-v3';\nconst KEY_ABL = 'kb-ablaghs-v3'; /*v2.7: ابلاغ records*/",
              'T2-key')
    # T3: ablaghs global.
    tpl = rep(tpl,
              "let tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket);",
              "let tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket);\nlet ablaghs = loadColl(KEY_ABL, __ABLAGHS_DATA__); /*v2.7: ابلاغ records*/",
              'T3-global')
    # T4: V2_COLLS entry.
    tpl = rep(tpl,
              "  tickets:        { get: function () { return tickets; },        set: function (v) { tickets = v; } },",
              "  tickets:        { get: function () { return tickets; },        set: function (v) { tickets = v; } },\n  ablaghs:        { get: function () { return ablaghs; },        set: function (v) { ablaghs = v; } }, /*v2.7*/",
              'T4-v2colls')
    # T5: V2_REC_COLLS — ablaghs syncs via /api/records.
    tpl = rep(tpl,
              "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','projects','tasks','taskTemplates','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash'];",
              "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','ablaghs','projects','tasks','taskTemplates','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash']; /*v2.7: ablaghs*/",
              'T5-v2recolls')
    # T6: normalizeTicket — ablagh fields + ccIds.
    tpl = rep(tpl,
              "  t.followUpOf = t.followUpOf || '';\n  return t;\n}",
              "  t.followUpOf = t.followUpOf || '';\n  t.origin = t.origin || ''; /*v2.7: 'ablagh' for ابلاغ tickets*/\n  t.ablaghId = t.ablaghId || '';\n  t.ablaghRef = t.ablaghRef || '';\n  t.ablaghDate = t.ablaghDate || '';\n  t.ablaghAction = ['grant', 'revoke', 'block'].indexOf(t.ablaghAction) >= 0 ? t.ablaghAction : '';\n  t.ccIds = Array.isArray(t.ccIds) ? t.ccIds.filter(x => typeof x === 'string' && x) : []; /*v2.7: CC recipients (e.g. راهبر copy)*/\n  return t;\n}",
              'T6-normalize-ticket')
    # T7: inScopeTicket — a CC'd operator sees the ticket.
    tpl = rep(tpl,
              "function inScopeTicket(t) {\n  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw') return t.assigneeId === (admin.accountId || '');",
              "function inScopeTicket(t) {\n  if ((t.ccIds || []).indexOf(admin.accountId || '') >= 0) return true; /*v2.7: a CC'd operator (e.g. راهبر copy of a software ticket) sees it even outside their scope */\n  if (admin.roleId === 'role-net' || admin.roleId === 'role-sw') return t.assigneeId === (admin.accountId || '');",
              'T7-scope-cc')
    # T8: userAccessRowsHtml — ابلاغ date/ref stamp under each access.
    tpl = rep(tpl,
              """    return `<div class="arow" data-key="${c.key}">
      <input type="checkbox" class="acheck"${a.checked ? ' checked' : ''}>
      <span class="aname">${esc(c.title)}</span>
      <input type="text" class="anote" placeholder="توضیحات این دسترسی" value="${esc(a.note || '')}">
    </div>`;""",
              """    return `<div class="arow" data-key="${c.key}">
      <input type="checkbox" class="acheck"${a.checked ? ' checked' : ''}>
      <span class="aname">${esc(c.title)}</span>
      <input type="text" class="anote" placeholder="توضیحات این دسترسی" value="${esc(a.note || '')}">
      <span class="meta ablagh-stamp">${(a.ablaghDate || a.ablaghRef) ? ('ابلاغ: ' + esc(a.ablaghDate || 'نامشخص') + (a.ablaghRef ? ' (' + esc(a.ablaghRef) + ')' : '')) : 'ابلاغ: نامشخص'}</span>
    </div>`;""",
              'T8-access-stamp')
    # T9: user drawer hint + help text — ticks are no longer purely manual.
    tpl = rep_all(tpl,
              "تیک‌ها دستی‌اند و با تغییر وضعیت خودکار عوض نمی‌شوند.",
              "تیک‌ها دستی‌اند و با تغییر وضعیت خودکار عوض نمی‌شوند؛ تنها استثنا تأیید تیکت ابلاغ است که تیک همان سامانه را با تاریخ و مرجع ابلاغ به‌روز می‌کند.",
              'T9-hint')
    # T10: collectUserAccesses — preserve the ابلاغ stamp on save.
    tpl = rep(tpl,
              """function collectUserAccesses() {
  const out = [];
  document.querySelectorAll('#userAccesses .arow').forEach(row => {
    out.push({
      key: row.dataset.key,
      title: accessTitle(row.dataset.key),
      checked: row.querySelector('.acheck').checked,
      note: row.querySelector('.anote').value.trim()
    });
  });""",
              """function collectUserAccesses() {
  const out = [];
  const cur = editingUserId ? (users.find(u => u.id === editingUserId) || {}) : {}; /*v2.7: keep the ابلاغ stamp when a user is edited */
  const curByKey = {};
  ((cur.accesses) || []).forEach(a => { if (a && a.key) curByKey[a.key] = a; });
  document.querySelectorAll('#userAccesses .arow').forEach(row => {
    out.push({
      key: row.dataset.key,
      title: accessTitle(row.dataset.key),
      checked: row.querySelector('.acheck').checked,
      note: row.querySelector('.anote').value.trim(),
      ablaghDate: (curByKey[row.dataset.key] || {}).ablaghDate || '',
      ablaghRef: (curByKey[row.dataset.key] || {}).ablaghRef || ''
    });
  });""",
              'T10-collect-accesses')
    # T11a: roster row — responsibilities picker (role-sw / role-net).
    tpl = rep(tpl,
              """        <details class="meta roster-server-scope-wrap" style="${(r.roleId || 'role-op') === 'role-sw' ? '' : 'display:none'}"><summary>سرورهای قابل‌مشاهده (فقط کارشناس نرم‌افزار — خالی = همه)</summary>${servers.map(s => '<label><input type="checkbox" class="roster-server-scope" value="' + esc(s.id) + '"' + (((r.serverScope || []).indexOf(s.id) >= 0) ? ' checked' : '') + '> ' + esc(s.name) + '</label>').join(' ')}</details>""",
              """        <details class="meta roster-server-scope-wrap" style="${(r.roleId || 'role-op') === 'role-sw' ? '' : 'display:none'}"><summary>سرورهای قابل‌مشاهده (فقط کارشناس نرم‌افزار — خالی = همه)</summary>${servers.map(s => '<label><input type="checkbox" class="roster-server-scope" value="' + esc(s.id) + '"' + (((r.serverScope || []).indexOf(s.id) >= 0) ? ' checked' : '') + '> ' + esc(s.name) + '</label>').join(' ')}</details>
        <details class="meta roster-resp-wrap" style="${((r.roleId || 'role-op') === 'role-sw' || (r.roleId || 'role-op') === 'role-net') ? '' : 'display:none'}"><summary>مسئولیت سامانه‌ها (فقط کارشناس نرم‌افزار / شبکه و سخت‌افزار — تیکت ابلاغ به مسئول همان سامانه می‌رسد؛ چند سامانه را می‌شود با هم تیک زد)</summary>${ACCESS_CATALOG.map(c => '<label><input type="checkbox" class="roster-resp" value="' + esc(c.key) + '"' + (((r.responsibilities || []).indexOf(c.key) >= 0) ? ' checked' : '') + '> ' + esc(c.title) + '</label>').join(' ')}</details>""",
              'T11a-roster-row')
    # T11b: role change toggles both pickers.
    tpl = rep(tpl,
              "    list.querySelectorAll('.roster-role').forEach(sel => sel.onchange = () => { const row = sel.closest('[data-roster-row]'); const wrap = row ? row.querySelector('.roster-server-scope-wrap') : null; if (wrap) wrap.style.display = sel.value === 'role-sw' ? '' : 'none'; }); /*VISUAL-FIX-v2.1: serverScope picker is only meaningful for role-sw */",
              "    list.querySelectorAll('.roster-role').forEach(sel => sel.onchange = () => { const row = sel.closest('[data-roster-row]'); const wrap = row ? row.querySelector('.roster-server-scope-wrap') : null; if (wrap) wrap.style.display = sel.value === 'role-sw' ? '' : 'none'; const rw = row ? row.querySelector('.roster-resp-wrap') : null; if (rw) rw.style.display = (sel.value === 'role-sw' || sel.value === 'role-net') ? '' : 'none'; }); /*VISUAL-FIX-v2.1: serverScope picker is only meaningful for role-sw; v2.7: responsibilities picker for role-sw / role-net */",
              'T11b-roster-role-change')
    # T11c: saveRosterEntry reads responsibilities.
    tpl = rep(tpl,
              "  const serverScope = roleId === 'role-sw' ? Array.from(row.querySelectorAll('.roster-server-scope:checked')).map(c => c.value) : []; /*VISUAL-FIX-v2.1: empty = all servers */",
              "  const serverScope = roleId === 'role-sw' ? Array.from(row.querySelectorAll('.roster-server-scope:checked')).map(c => c.value) : []; /*VISUAL-FIX-v2.1: empty = all servers */\n  const responsibilities = (roleId === 'role-sw' || roleId === 'role-net') ? Array.from(row.querySelectorAll('.roster-resp:checked')).map(c => c.value) : []; /*v2.7: multi-select responsibilities */",
              'T11c-roster-save-read')
    tpl = rep(tpl,
              "  if (entry.roleId === 'role-sw') entry.serverScope = serverScope; else delete entry.serverScope; /*VISUAL-FIX-v2.1: serverScope lives on the roster record */",
              "  if (entry.roleId === 'role-sw') entry.serverScope = serverScope; else delete entry.serverScope; /*VISUAL-FIX-v2.1: serverScope lives on the roster record */\n  if (entry.roleId === 'role-sw' || entry.roleId === 'role-net') entry.responsibilities = responsibilities; else delete entry.responsibilities; /*v2.7 */",
              'T11d-roster-save-write')
    tpl = rep(tpl,
              " + (entry.roleId === 'role-sw' ? ' • سرورها: ' + (serverScope.length ? serverScope.length + ' سرور انتخاب‌شده' : 'همه') : ''), { recordId: entry.id });",
              " + (entry.roleId === 'role-sw' ? ' • سرورها: ' + (serverScope.length ? serverScope.length + ' سرور انتخاب‌شده' : 'همه') : '') + ' • مسئولیت‌ها: ' + (responsibilities.length ? responsibilities.map(k => accessTitle(k)).join('، ') : '—'), { recordId: entry.id });",
              'T11e-roster-save-log')
    # T12a: displayComputerName helper before renderAgents.
    tpl = rep(tpl,
              "function renderAgents() {",
              "function displayComputerName(n) { /*v2.7: کام‌ نیم با PC بزرگ نمایش داده می‌شود (PC0142)؛ تطابق بدون حساسیت به بزرگی/کوچکی حروف است */\n  const m = /^pc(\\d{4})$/i.exec(String(n || '').trim());\n  return m ? 'PC' + m[1] : String(n || '');\n}\nfunction renderAgents() {",
              'T12a-pc-helper')
    # T12b: agents table shows the PC name uppercased.
    tpl = rep(tpl,
              "    html += '<tr><td dir=\"ltr\" style=\"text-align:left\">' + esc(it.computerName) + '</td>",
              "    html += '<tr><td dir=\"ltr\" style=\"text-align:left\">' + esc(displayComputerName(it.computerName)) + '</td>",
              'T12b-pc-display')
    # T13: users view header — «ابلاغ جدید» next to «کاربر تازه» (sup only).
    # (12 Nov 2026, user request: the ablagh form entry lives in the Users
    # section, not in the tickets header.)
    tpl = rep(tpl,
              '      <button class="btn accent" id="userAddBtn">＋ کاربر تازه</button>',
              '      <button class="btn accent" id="userAddBtn">＋ کاربر تازه</button>\n      <button class="btn" id="ablaghAddBtn" style="display:none">ابلاغ جدید</button> <!--v2.7: فقط سرپرست -->',
              'T13-ablagh-btn')
    # T14a: view-mode chips in the filter box.
    tpl = rep(tpl,
              '        <div class="queue-chips" id="ticketQueues"></div>',
              '        <div class="queue-chips" id="ticketQueues"></div>\n        <div class="queue-chips" style="margin-top:8px"><button class="chip on" id="ticketViewTableBtn" type="button">جدول</button> <button class="chip" id="ticketViewChatBtn" type="button">گفت‌وگو</button></div> <!--v2.7: جدول / گفت‌وگو -->',
              'T14a-view-chips')
    # T14b: chat container next to the ticket list.
    tpl = rep(tpl,
              '        <div id="ticketList"><p class="meta">در حال بارگذاری…</p></div>',
              '        <div id="ticketList"><p class="meta">در حال بارگذاری…</p></div>\n        <div id="ticketChatWrap" style="display:none"><div class="search-row"><input type="search" id="ticketChatQ" placeholder="جست‌وجو با کد ملی یا نام شخص…"></div><div id="ticketChatList" style="margin-top:8px"></div></div> <!--v2.7: گفت‌وگوها -->',
              'T14b-chat-wrap')
    # T15: drawers (ابلاغ + timeline) before the project drawer.
    tpl = ins_before(tpl,
                     '<aside id="projectDrawer" class="drawer wide" role="dialog" aria-modal="true" aria-labelledby="projectDrawerTitle">',
                     ABLIGH_DRAWER, 'T15-drawers')
    # T16a: ablagh action box in the ticket detail body.
    tpl = rep(tpl,
              """    + '<label style="display:block;font-size:14px;margin:10px 0 3px;white-space:nowrap">راه‌حل<textarea id="tDetailSolution" rows="2" placeholder="راه‌حل نهایی (برای حل‌شدن اجباری است)">' + esc(t.solution || '') + '</textarea></label>';""",
              """    + '<label style="display:block;font-size:14px;margin:10px 0 3px;white-space:nowrap">راه‌حل<textarea id="tDetailSolution" rows="2" placeholder="راه‌حل نهایی (برای حل‌شدن اجباری است)">' + esc(t.solution || '') + '</textarea></label>'
    + ablaghTicketBoxHtml(t); /*v2.7: تأیید / قطع دسترسی برای تیکت ابلاغ */""",
              'T16a-detail-box')
    # T16c: «کپی: راهبر» line under the assignee select in ticket detail.
    tpl = rep(tpl,
              """    + '<label>مسئول <select id="tDetailAssignee"><option value="">— بدون مسئول —</option>' + admin.roster.filter(r => (r.roleId || '') !== 'role-guest').map(r => '<option value="' + esc(r.id) + '"' + (t.assigneeId === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label>'""",
              """    + '<label>مسئول <select id="tDetailAssignee"><option value="">— بدون مسئول —</option>' + admin.roster.filter(r => (r.roleId || '') !== 'role-guest').map(r => '<option value="' + esc(r.id) + '"' + (t.assigneeId === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select></label>'
    + (Array.isArray(t.ccIds) && t.ccIds.length ? '<div class="hint" style="margin:2px 0 6px">کپی: ' + t.ccIds.map(function (id) { var r = (admin.roster || []).find(function (x) { return x.id === id; }); return esc(r ? r.name : id); }).join('، ') + '</div>' : '') /*v2.7: «کپی: راهبر» — CC recipients see the ticket too */""",
              'T16c-cc-label')
    # T16b: wire the ablagh box buttons in renderTicketDetail.
    tpl = rep(tpl,
              "  const archBtn = document.getElementById('tDetailArchive');",
              "  bindAblaghTicketBox(t); /*v2.7*/\n  const archBtn = document.getElementById('tDetailArchive');",
              'T16b-detail-bind')
    # T17: renderTicketList branches to the chat view.
    tpl = rep(tpl,
              """function renderTicketList() {
  const _v2all = ticketFilteredList();""",
              """function renderTicketList() {
  if (ticketViewMode === 'chat') { renderTicketChat(); return; } /*v2.7*/
  syncTicketViewMode();
  const _v2all = ticketFilteredList();""",
              'T17-list-branch')
    # T18: renderUsers shows the «ابلاغ جدید» button for supervisors.
    tpl = rep(tpl,
              "function renderUsers() {\n  fillUnitSelect(document.getElementById('uUnit'), document.getElementById('uUnit').value || myUnit);",
              "function renderUsers() {\n  const _ab = document.getElementById('ablaghAddBtn'); if (_ab) _ab.style.display = pencilIsSup() ? '' : 'none'; /*v2.7: ابلاغ جدید فقط سرپرست */\n  fillUnitSelect(document.getElementById('uUnit'), document.getElementById('uUnit').value || myUnit);",
              'T18-ablagh-btn-vis')
    # T19: initTickets wiring for the new controls.
    tpl = rep(tpl,
              "  document.getElementById('ticketAddBtn').onclick = () => requireAdmin('ثبت تیکت', () => { resetTicketForm(); document.getElementById('ticketDrawerTitle').textContent = 'تیکت تازه'; openDrawer('ticketDrawer'); }, 'op');",
              """  document.getElementById('ticketAddBtn').onclick = () => requireAdmin('ثبت تیکت', () => { resetTicketForm(); document.getElementById('ticketDrawerTitle').textContent = 'تیکت تازه'; openDrawer('ticketDrawer'); }, 'op');
  document.getElementById('ablaghDrawerClose').onclick = closeDrawers;
  document.getElementById('ablaghCancelBtn').onclick = closeDrawers;
  document.getElementById('ablaghSaveBtn').onclick = () => requireAdmin('ثبت ابلاغ', saveAblagh, 'sup');
  document.getElementById('ticketViewTableBtn').onclick = () => { ticketViewMode = 'table'; renderTicketList(); };
  document.getElementById('ticketViewChatBtn').onclick = () => { ticketViewMode = 'chat'; renderTicketList(); };
  document.getElementById('ticketChatQ').addEventListener('input', () => renderTicketChat());
  document.getElementById('personTimelineClose').onclick = closeDrawers;
  document.getElementById('personTimelineCloseBtn').onclick = closeDrawers;
  document.getElementById('personTimelineCsvBtn').onclick = () => personTimelineCsv(personTimelinePersonId);
  document.getElementById('abNid').addEventListener('change', ablaghLookupPerson);
  document.getElementById('abPost').addEventListener('change', () => { const p = postById(document.getElementById('abPost').value); if (p) ablaghApplyPostAccesses(p.accessKeys || []); });
  document.getElementById('abAction').addEventListener('change', () => { document.getElementById('ablaghAccesses').style.display = document.getElementById('abAction').value === 'block' ? 'none' : ''; });""",
              'T19-init-wiring')
    # T19b: the «ابلاغ جدید» button lives in the users view — bind it next
    # to the «کاربر تازه» button.
    tpl = rep(tpl,
              "document.getElementById('userAddBtn').onclick = ev => { resetUserForm(); document.getElementById('userDrawerTitle').textContent = 'کاربر تازه'; openDrawer('userDrawer', ev.currentTarget); };",
              "document.getElementById('userAddBtn').onclick = ev => { resetUserForm(); document.getElementById('userDrawerTitle').textContent = 'کاربر تازه'; openDrawer('userDrawer', ev.currentTarget); };\n  document.getElementById('ablaghAddBtn').onclick = () => requireAdmin('ثبت ابلاغ', () => { resetAblaghForm(); openDrawer('ablaghDrawer'); }, 'sup'); /*v2.7*/",
              'T19b-ablagh-btn-bind')
    # T20: the v2.7 JS block, before the Mizito section.
    tpl = ins_before(tpl,
                     "/*v2.3: Mizito — internal project & task board (Mizito-like, inside the app) */",
                     V27_JS, 'T20-js-block')

    if not CHECK:
        TPL.write_text(tpl)
    print('template-v2.html: patched OK (T1-T20)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
