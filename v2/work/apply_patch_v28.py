#!/usr/bin/env python3
"""v2.8 patch — items 1-6 (anchor-based, idempotent, fail-loud).
Applies to work/template-v2.html (+ work/agents.go for item 3).
Every replacement asserts its exact occurrence count first.
Run from ~/workspace/kb-app/v2/work (it resolves paths relative to itself).
"""
import pathlib
import re
import sys

U = pathlib.Path(__file__).resolve().parent
T = U / 'template-v2.html'
s = T.read_text(encoding='utf-8')
Z = '\u200c'  # ZWNJ — written explicitly so Persian anchors match byte-for-byte


def rep(old, new, n=1, where='template'):
    global s
    c = s.count(old)
    if c == 0 and s.count(new) == n:
        return  # already applied (idempotent re-run)
    assert c == n, f'[{where}] expected {n} x {old[:80]!r}, found {c}'
    s = s.replace(old, new)


def rep_go(path, old, new, n=1):
    txt = path.read_text(encoding='utf-8')
    c = txt.count(old)
    if c == 0 and txt.count(new) == n:
        return  # already applied (idempotent re-run)
    assert c == n, f'[go] expected {n} x {old[:80]!r}, found {c}'
    path.write_text(txt.replace(old, new), encoding='utf-8')


# ---------------------------------------------------------------- version
rep('v2.7 • شبکه‌ای', 'v2.8 • شبکه‌ای')
rep('— v2.7 •', '— v2.8 •')

# ---------------------------------------------------------------- item 1: rename
rep('<span class="lbl">دسترسی کاربران</span>', '<span class="lbl">لیست پرسنل</span>')
rep('> دسترسی کاربران</h2>', '> لیست پرسنل</h2>')
rep("userdetail: ['جزئیات کاربر', 'خانه / دسترسی کاربران / جزئیات کاربر'],",
    "userdetail: ['جزئیات کاربر', 'خانه / لیست پرسنل / جزئیات کاربر'],")
rep("users: ['دسترسی کاربران', 'خانه / دسترسی کاربران'],",
    "users: ['لیست پرسنل', 'خانه / لیست پرسنل'],")
rep('/* ---- users: دسترسی کاربران (USER-ACCESS-v1) ---- */',
    '/* ---- users: لیست پرسنل (USER-ACCESS-v1) ---- */')
rep('تا تیک در «دسترسی کاربران»', 'تا تیک در «لیست پرسنل»')
rep('تیک «دسترسی کاربران» را با تاریخ و مرجع ابلاغ',
    'تیک «لیست پرسنل» را با تاریخ و مرجع ابلاغ')

# item 1: ablagh.go comment (title reference only)
rep_go(U / 'ablagh.go',
       'تیک همان سامانه در «دسترسی کاربران» رکورد شخص',
       'تیک همان سامانه در «لیست پرسنل» رکورد شخص')

# item 1: «ابلاغ» button in the user row (mini actions, supervisor only)
rep('<button type="button" class="icon-btn" data-uact="edit" data-id="${u.id}" title="ویرایش">${IC.edit}</button>',
    '<button type="button" class="icon-btn" data-uact="edit" data-id="${u.id}" title="ویرایش">${IC.edit}</button>\n'
    '        ${pencilIsSup() ? \'<button type="button" class="icon-btn" data-uact="ablagh" data-id="\' + u.id + \'" title="ابلاغ تازه برای این کارمند">\' + IC.file + \'</button>\' : \'\' /*v2.8: دکمه ابلاغ جلوی اسم هر کارمند (مورد ۱) */}')
# item 1: «ابلاغ تازه» button in the expanded row actions
rep('<button class="btn btn-sm" data-uact="edit" data-id="${u.id}">${IC.edit} ویرایش</button>',
    '<button class="btn btn-sm" data-uact="edit" data-id="${u.id}">${IC.edit} ویرایش</button>\n'
    '      ${pencilIsSup() ? \'<button class="btn btn-sm" data-uact="ablagh" data-id="\' + u.id + \'">ابلاغ تازه</button>\' : \'\' /*v2.8: دکمه ابلاغ در ردیف بازشده (مورد ۱) */}')
# item 1: handler for the new action
rep("if (b.dataset.uact === 'edit') requireAdmin('ویرایش کاربر', () => editUser(u.id, b), 'op');",
    "if (b.dataset.uact === 'edit') requireAdmin('ویرایش کاربر', () => editUser(u.id, b), 'op');\n"
    "    if (b.dataset.uact === 'ablagh') requireAdmin('ثبت ابلاغ', () => openAblaghForUser(u.id), 'sup'); /*v2.8: ابلاغ تازه برای این کارمند (مورد ۱) */")
# item 1: «ابلاغ تازه» button in the user drawer footer
rep('<button class="btn accent" id="userSaveBtn">ثبت کاربر</button>',
    '<button class="btn accent" id="userSaveBtn">ثبت کاربر</button>\n'
    '    <button class="btn" id="userAblaghBtn" type="button" style="display:none">ابلاغ تازه</button> <!--v2.8: دکمه ابلاغ در فرم ویرایش کارمند (مورد ۱) -->')
# item 1: hide it on the new-user form
rep("document.getElementById('userSaveBtn').textContent = 'ثبت کاربر';",
    "document.getElementById('userSaveBtn').textContent = 'ثبت کاربر';\n"
    "  const _uab = document.getElementById('userAblaghBtn'); if (_uab) _uab.style.display = 'none'; /*v2.8: دکمه ابلاغ فقط در ویرایش کارمند */")
# item 1: show + wire it when editing a user
rep("document.getElementById('userSaveBtn').textContent = 'ذخیره ویرایش';",
    "document.getElementById('userSaveBtn').textContent = 'ذخیره ویرایش';\n"
    "  const _uab2 = document.getElementById('userAblaghBtn'); if (_uab2) { _uab2.style.display = pencilIsSup() ? '' : 'none'; _uab2.onclick = () => requireAdmin('ثبت ابلاغ', () => openAblaghForUser(editingUserId), 'sup'); } /*v2.8: دکمه ابلاغ در فرم ویرایش (مورد ۱) */")
# item 1: open the v2.7 ablagh form pre-filled with this person
rep("// بازنشانی فرم ابلاغ.\n// Resets the ablagh form.",
    "// بازکردن فرم ابلاغ با کد ملی همان کارمند (v2.8، مورد ۱): فرم v2.7 با کد ملی مشخصات فعلی را می‌آورد.\n"
    "// Opens the ablagh form pre-filled with this person (v2.8, item 1): the v2.7 form looks the person up by national id.\n"
    "function openAblaghForUser(userId) {\n"
    "  const u = users.find(x => x.id === userId);\n"
    "  if (!u) { toast('کارمند پیدا نشد.'); return; }\n"
    "  resetAblaghForm();\n"
    "  document.getElementById('abNid').value = u.nationalId || '';\n"
    "  ablaghLookupPerson();\n"
    "  openDrawer('ablaghDrawer');\n"
    "}\n"
    "// بازنشانی فرم ابلاغ.\n// Resets the ablagh form.")

# ---------------------------------------------------------------- item 2: chat ticketing like the mockup
# CSS: conversation rows, unread dot, kind chips, copy label (v2.8, item 2)
rep('.tl-item .tl-toggle { color: var(--muted); font-weight: 700; }',
    '.tl-item .tl-toggle { color: var(--muted); font-weight: 700; }\n'
    '/*v2.8-CHAT: conversation rows + unread dot + kind chips + copy label (item 2, like the v27 mockup). */\n'
    '.tk-row { display: flex; align-items: center; gap: 10px; }\n'
    '.tk-row-av { width: 42px; height: 42px; flex: 0 0 42px; border-radius: 50%; background: var(--accent); color: #fff; font-weight: 700; font-size: 18px; display: flex; align-items: center; justify-content: center; }\n'
    '.tk-dot { width: 10px; height: 10px; flex: 0 0 10px; border-radius: 50%; background: var(--danger); }\n'
    '.tl-chip { display: inline-block; font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 10px; margin-left: 4px; vertical-align: 1px; }\n'
    '.tl-chip.info { background: #e8eef4; color: #33506b; }\n'
    '.tl-chip.warn { background: #fff3cd; color: #856404; }\n'
    '.tl-chip.ok { background: #d4edda; color: #155724; }\n'
    '.tl-chip.bad { background: #f8d7da; color: #721c24; }\n'
    '.tl-cc { font-size: 12px; color: var(--muted); margin-top: 4px; }')

# item 2: thread container inside the chat wrap (replaces the drawer)
rep('<div id="ticketChatWrap" style="display:none"><div class="search-row"><input type="search" id="ticketChatQ" placeholder="جست‌وجو با کد ملی یا نام شخص…"></div><div id="ticketChatList" style="margin-top:8px"></div></div> <!--v2.7: گفت‌وگوها -->',
    '<div id="ticketChatWrap" style="display:none"><div class="search-row" id="ticketChatSearchRow"><input type="search" id="ticketChatQ" placeholder="جست‌وجو با کد ملی یا نام شخص…"></div><div id="ticketChatList" style="margin-top:8px"></div><div id="ticketThreadWrap" style="display:none;margin-top:8px"><button class="btn ghost btn-sm" id="ticketThreadBack" type="button">› بازگشت به لیست</button><div id="personTimelineHead" style="margin-top:8px"></div><div id="personTimelineSummary" style="margin:10px 0"></div><div class="row" style="margin:6px 0"><button class="btn btn-sm" id="personTimelineCsvBtn" type="button">خروجی CSV خط زمانی</button></div><div id="personTimelineBody"></div></div></div> <!--v2.8: گفت‌وگوها + رشته چت inline (ماکت) -->')

# item 2: delete the person-timeline drawer (its head/summary/body now live in the thread)
_n = len(re.findall(r'<aside id="personTimelineDrawer".*?</aside>\n', s, flags=re.S))
if _n == 1:
    s = re.sub(r'<aside id="personTimelineDrawer".*?</aside>\n', '', s, count=1, flags=re.S)
elif _n == 0 and 'personTimelineDrawer' not in s:
    pass  # already deleted (idempotent re-run)
else:
    raise AssertionError(f'[drawer] expected 1 personTimelineDrawer aside, found {_n}')

# item 2: chat is the default ticket view (mockup first)
rep("let ticketViewMode = 'table'; /* 'table' | 'chat' */",
    "let ticketViewMode = 'chat'; /* 'table' | 'chat' — v2.8: پیش‌فرض گفت‌وگو (ماکت) */")

# item 2: conversation rows like the mockup (avatar + last message + unread dot)
rep("""  el.innerHTML = convs.map(c => {
    const last = c.tickets.slice().sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))[0];
    return '<div class="msg" data-person="' + esc(c.person.id) + '" style="cursor:pointer">'
      + '<div><b>' + esc(userFullName(c.person)) + '</b> <span class="meta">(' + esc(faNum(c.person.nationalId || '')) + ' • ' + esc(c.person.unit || '—') + ')</span></div>'
      + '<div class="meta">' + esc(last ? (last.code || '') + ' — ' + last.title : '') + '</div>'
      + '<div class="meta">' + esc(fmtJalaliDT(c.lastTs)) + (c.open ? ' • ' + faNum(c.open) + ' تیکت باز' : '') + '</div>'
      + '</div>';
  }).join('');""",
    """  el.innerHTML = convs.map(c => {
    const last = c.tickets.slice().sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))[0];
    const lastMsg = last ? (last.messages || []).slice().sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))[0] : null;
    const lastText = lastMsg && lastMsg.text ? lastMsg.text : (last ? last.title : '');
    const hasNew = c.tickets.some(t => t.status === 'new');
    const initial = (c.person.firstName || '?').trim().charAt(0);
    return '<div class="msg tk-row" data-person="' + esc(c.person.id) + '" style="cursor:pointer">'
      + '<div class="tk-row-av">' + esc(initial) + '</div>'
      + '<div style="flex:1;min-width:0"><div><b>' + esc(userFullName(c.person)) + '</b></div>'
      + '<div class="meta">' + esc((c.person.unit || '—') + ' • کد ملی ' + faNum(c.person.nationalId || '')) + '</div>'
      + '<div class="meta">' + esc(lastText.length > 90 ? lastText.slice(0, 90) + '…' : lastText) + '</div></div>'
      + (hasNew ? '<div class="tk-dot" title="تیکت تازه"></div>' : '')
      + '<div class="meta">' + esc(fmtJalaliDT(c.lastTs)) + (c.open ? ' • ' + faNum(c.open) + ' باز' : '') + '</div>'
      + '</div>';
  }).join(''); /*v2.8: ردیف گفت‌وگو مثل ماکت — آواتار + آخرین پیام + نقطه خوانده‌نشده */""")

# item 2: open the thread inline instead of the drawer
rep("""function openPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) return;
  personTimelinePersonId = personId;
  document.getElementById('personTimelineTitle').textContent = 'گفت‌وگو — ' + userFullName(p);
  renderPersonTimeline(personId);
  openDrawer('personTimelineDrawer');
}""",
    """function openPersonTimeline(personId) {
  const p = users.find(u => u.id === personId);
  if (!p) return;
  personTimelinePersonId = personId;
  renderPersonTimeline(personId);
  document.getElementById('ticketChatList').style.display = 'none';
  document.getElementById('ticketChatSearchRow').style.display = 'none';
  document.getElementById('ticketThreadWrap').style.display = '';
  document.getElementById('ticketThreadWrap').scrollIntoView({ block: 'nearest' });
} /*v2.8: گفت‌وگو inline در صفحه تیکت‌ها، نه کشو (ماکت) */""")

# item 2: back-to-list + drop the dead drawer close bindings
rep("""  document.getElementById('personTimelineClose').onclick = closeDrawers;
  document.getElementById('personTimelineCloseBtn').onclick = closeDrawers;""",
    """  document.getElementById('ticketThreadBack').onclick = () => { document.getElementById('ticketThreadWrap').style.display = 'none'; document.getElementById('ticketChatList').style.display = ''; document.getElementById('ticketChatSearchRow').style.display = ''; renderTicketChat(); }; /*v2.8: بازگشت از رشته چت به لیست گفت‌وگوها */""")

# item 2: switching to chat mode always starts at the list
rep("document.getElementById('ticketViewChatBtn').onclick = () => { ticketViewMode = 'chat'; renderTicketList(); };",
    "document.getElementById('ticketViewChatBtn').onclick = () => { ticketViewMode = 'chat'; document.getElementById('ticketThreadWrap').style.display = 'none'; document.getElementById('ticketChatList').style.display = ''; document.getElementById('ticketChatSearchRow').style.display = ''; renderTicketList(); }; /*v2.8: ورود به نمای گفت‌وگو از لیست شروع می‌شود */")

# item 2: timeline events carry what the thread UI needs (ticket id, status, copy flag, pending ablagh, referable)
rep("""    evs.push({ ts: t.createdAt, kind: 'ticket', reg: t.code || '', title: 'تیکت: ' + t.title, detail: (t.desc || '') + ' • وضعیت: ' + (TICKET_STATUS_FA[t.status] || t.status) + ' • اولویت: ' + (TICKET_PRIO_FA[t.priority] || t.priority || '—') + ' • دسته: ' + ((ticketCatById(t.categoryId) || {}).name || '—') + ' • ثبت: ' + fmtJalaliDT(t.createdAt) + (t.dueAt ? ' • مهلت حل: ' + fmtJalaliDT(t.dueAt) : '') + ' • مسئول: ' + ticketAssigneeName(t) + (t.solution ? ' • راه‌حل: ' + t.solution : ''), actor: '' });""",
    """    evs.push({ ts: t.createdAt, kind: 'ticket', reg: t.code || '', title: 'تیکت: ' + t.title, detail: (t.desc || '') + ' • وضعیت: ' + (TICKET_STATUS_FA[t.status] || t.status) + ' • اولویت: ' + (TICKET_PRIO_FA[t.priority] || t.priority || '—') + ' • دسته: ' + ((ticketCatById(t.categoryId) || {}).name || '—') + ' • ثبت: ' + fmtJalaliDT(t.createdAt) + (t.dueAt ? ' • مهلت حل: ' + fmtJalaliDT(t.dueAt) : '') + ' • مسئول: ' + ticketAssigneeName(t) + (t.solution ? ' • راه‌حل: ' + t.solution : ''), actor: '', ticketId: t.id, st: t.status, assigneeId: t.assigneeId, cc: !!(t.ccIds && t.ccIds.length), pendingAblagh: t.origin === 'ablagh' && ['new', 'open', 'pending'].indexOf(t.status) >= 0, mayAct: (t.assigneeId && t.assigneeId === (admin.accountId || '')) || admin.levelRank(admin.level) >= 2, referable: canReferTicket(t) && ['resolved', 'closed'].indexOf(t.status) < 0 }); /*v2.8: فیلدهای رشته چت */""")
rep("""    (t.messages || []).forEach(m => evs.push({ ts: m.ts, kind: 'message', reg: t.code || '', title: 'پیام در تیکت ' + (t.code || ''), detail: m.text || '', actor: m.author || '' }));""",
    """    (t.messages || []).forEach(m => evs.push({ ts: m.ts, kind: 'message', reg: t.code || '', title: 'پیام در تیکت ' + (t.code || ''), detail: m.text || '', actor: m.author || '', ticketId: t.id, cc: !!(t.ccIds && t.ccIds.length) })); /*v2.8: فیلدهای رشته چت */""")
rep("""evs.push({ ts: h.ts, kind: 'refer', reg: t.code || '', title: 'ارجاع تیکت ' + (t.code || ''), detail: h.text, actor: h.actor || '' });""",
    """evs.push({ ts: h.ts, kind: 'refer', reg: t.code || '', title: 'ارجاع تیکت ' + (t.code || ''), detail: h.text, actor: h.actor || '', ticketId: t.id, cc: !!(t.ccIds && t.ccIds.length) }); /*v2.8: فیلدهای رشته چت */""")

# item 2: event HTML via a helper (chips + copy label + inline actions)
rep("""  document.getElementById('personTimelineBody').innerHTML = evs.length
    ? evs.map(e => '<div class="msg tl-item"><div class="m-head">' + esc(fmtJalaliDT(e.ts)) + (e.reg ? ' • ' + esc(e.reg) : '') + (e.actor ? ' • ' + esc(e.actor) : '') + '</div><div><div class="tl-first"><b>' + esc(e.title) + '</b><span class="tl-toggle">▸</span></div><div class="tl-detail" style="display:none">' + (e.detail ? esc(e.detail) : '') + '</div></div></div>').join('')
    : '<p class="meta">رویدادی نیست.</p>';""",
    """  document.getElementById('personTimelineBody').innerHTML = evs.length
    ? evs.map(e => personTimelineEventHtml(e)).join('')
    : '<p class="meta">رویدادی نیست.</p>';""")

# item 2: the helper + inline actions, right after renderPersonTimeline (before personTimelineCsv)
rep("""// CSV خط زمانی شخص را برمی‌گرداند.
// Returns the person timeline csv.
function personTimelineCsv(personId) {""",
    """// HTML یک رویداد خط زمانی در رشته چت (v2.8، مورد ۲ — مثل ماکت): چیپ نوع رنگی، برچسب «کپی: راهبر»، دکمه‌های تأیید/قطع دسترسی و ارجاع inline.
// HTML for one timeline event in the chat thread (v2.8, item 2 — like the mockup): colored kind chip, «copy: rahbari» label, inline confirm/cut and refer.
function personTimelineEventHtml(e) {
  const chipCls = e.kind === 'alert' ? 'bad' : (e.kind === 'ticket' ? (['new', 'open', 'pending'].indexOf(e.st) >= 0 ? 'warn' : (e.st === 'resolved' ? 'ok' : 'info')) : 'info');
  const kindFa = { ticket: 'تیکت', message: 'پیام', ablagh: 'ابلاغ', change: 'تغییر', login: 'لاگین روی سیستم', part: 'تعویض قطعه', alert: 'هشدار انتقال', refer: 'ارجاع' };
  let h = '<div class="msg tl-item"><div class="m-head">' + esc(fmtJalaliDT(e.ts)) + (e.reg ? ' • ' + esc(e.reg) : '') + (e.actor ? ' • ' + esc(e.actor) : '') + '</div><div>'
    + '<div class="tl-first"><span><span class="tl-chip ' + chipCls + '">' + (kindFa[e.kind] || e.kind) + '</span> <b>' + esc(e.title) + '</b></span><span class="tl-toggle">▸</span></div>'
    + '<div class="tl-detail" style="display:none">' + (e.detail ? esc(e.detail) : '') + '</div>'
    + (e.cc ? '<div class="tl-cc">کپی: راهبر (مطلع)</div>' : '');
  if (e.kind === 'ticket' && e.pendingAblagh && e.ticketId) {
    if (e.mayAct) {
      h += '<div style="margin-top:8px"><input data-note-for="' + esc(e.ticketId) + '" placeholder="توضیحات (اختیاری)…" style="width:100%;margin-bottom:6px"><button class="btn accent btn-sm" data-tl-confirm="' + esc(e.ticketId) + '" type="button">تأیید</button> <button class="btn danger btn-sm" data-tl-cut="' + esc(e.ticketId) + '" type="button">قطع دسترسی</button></div>';
    } else {
      h += '<div class="meta" style="margin-top:8px">در انتظار تأیید مسئول تیکت است.</div>';
    }
  }
  if (e.kind === 'ticket' && e.referable && e.ticketId) {
    const roster = (admin.roster || []).filter(u => ['role-op', 'role-net', 'role-sw'].indexOf(u.roleId) >= 0 && u.id !== e.assigneeId);
    h += '<div style="margin-top:8px"><select data-refer-to="' + esc(e.ticketId) + '">' + roster.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name || u.id) + '</option>').join('') + '</select> <input data-refer-note="' + esc(e.ticketId) + '" placeholder="توضیح ارجاع (اختیاری)"><button class="btn btn-sm" data-tl-refer="' + esc(e.ticketId) + '" type="button">ارجاع</button></div>';
  }
  if (e.kind === 'ticket' && e.ticketId) h += '<div style="margin-top:6px"><button class="btn ghost btn-sm" data-tl-detail="' + esc(e.ticketId) + '" type="button">جزئیات تیکت</button></div>';
  return h + '</div></div>';
}
// اقدام‌های inline در رشته چت (v2.8، مورد ۲): تأیید/قطع دسترسی تیکت ابلاغ، ارجاع، بازکردن جزئیات.
// Inline actions in the chat thread (v2.8, item 2): confirm/cut for a pending ablagh ticket, refer, open detail.
function bindTimelineThreadActions() {
  document.getElementById('personTimelineBody').onclick = async (ev) => {
    const b = ev.target.closest ? ev.target.closest('[data-tl-confirm],[data-tl-cut],[data-tl-refer],[data-tl-detail]') : null;
    if (!b) return;
    const tid = b.dataset.tlConfirm || b.dataset.tlCut || b.dataset.tlRefer || b.dataset.tlDetail;
    const t = tickets.find(x => x.id === tid);
    if (!t) return;
    if (b.dataset.tlDetail) { openTicketDetail(tid); return; }
    if (b.dataset.tlRefer) {
      const toSel = document.querySelector('[data-refer-to="' + tid + '"]');
      const noteInp = document.querySelector('[data-refer-note="' + tid + '"]');
      const toId = toSel ? toSel.value : '';
      if (!toId) { toast('مقصد ارجاع را انتخاب کن.'); return; }
      const r = await aiFetchJSON('/api/tickets/' + encodeURIComponent(tid) + '/refer', { method: 'POST', body: JSON.stringify({ token: admin.token, toId: toId, note: (noteInp ? noteInp.value : '') || '' }) }, 8000);
      if (!r.ok) { toast('خطا: ' + aiErrText(r)); return; }
      toast('تیکت ارجاع داده شد.');
      await aiPullNow();
      renderPersonTimeline(personTimelinePersonId); renderTicketList();
      return;
    }
    const mode = b.dataset.tlConfirm ? 'confirm' : 'cut';
    if (mode === 'cut' && !confirm('دسترسی «' + accessTitle(t.accessKey) + '» قطع شود؟')) return;
    const noteInp = document.querySelector('[data-note-for="' + tid + '"]');
    const r = await aiFetchJSON('/api/ablagh/tickets/' + encodeURIComponent(tid) + '/' + mode, { method: 'POST', body: JSON.stringify({ token: admin.token, note: (noteInp ? noteInp.value : '') || '' }) }, 8000);
    if (!r.ok) { toast('ناموفق: ' + aiErrText(r)); return; }
    await aiPullNow();
    renderPersonTimeline(personTimelinePersonId); renderTicketList(); updateNotifBadges();
    toast(mode === 'confirm' ? 'تأیید شد و تیک دسترسی به‌روز شد.' : 'دسترسی قطع شد.');
  };
}

// خروجی CSV از خط زمانی.
function personTimelineCsv(personId) {""")

# item 2: wire the thread actions after each render
rep("""  document.querySelectorAll('#personTimelineBody .tl-first').forEach(h => h.onclick = () => { const d = h.parentElement.querySelector('.tl-detail'); const t = h.querySelector('.tl-toggle'); const open = d.style.display === 'none'; d.style.display = open ? '' : 'none'; if (t) t.textContent = open ? '▾' : '▸'; });""",
    """  document.querySelectorAll('#personTimelineBody .tl-first').forEach(h => h.onclick = () => { const d = h.parentElement.querySelector('.tl-detail'); const t = h.querySelector('.tl-toggle'); const open = d.style.display === 'none'; d.style.display = open ? '' : 'none'; if (t) t.textContent = open ? '▾' : '▸'; });
  bindTimelineThreadActions(); /*v2.8: اقدام‌های inline رشته چت */""")

# ---------------------------------------------------------------- item 3: rename inventory
rep('<span class="lbl">اینونتری کلاینت' + Z + 'ها</span>',
    '<span class="lbl">موجودی سیستم' + Z + 'ها</span>')
rep('<h2>اینونتری کلاینت' + Z + 'ها</h2>', '<h2>موجودی سیستم' + Z + 'ها</h2>')
rep('PCهایی که کلاینت اینونتری گزارش داده' + Z + 'اند — تطابق با کام' + Z + ' نیم (یکتا، از خرید تا اسقاط)، مالک از کد ملی + ابلاغ، و هشدارهای انتقال در انتظار تصمیم راهبر.',
    'سیستم' + Z + 'هایی که کلاینت گزارش داده' + Z + 'اند — تطابق با Computer Name (یکتا، از خرید تا اسقاط)، مالک از کد ملی + ابلاغ، و هشدارهای انتقال در انتظار تصمیم راهبر.')
rep('<b>توکن ایجنت اینونتری</b>', '<b>توکن ایجنت سیستم' + Z + 'ها</b>')
rep('<h3>توکن ایجنت اینونتری</h3>', '<h3>توکن ایجنت سیستم' + Z + 'ها</h3>')
rep('توکن مشترک کلاینت' + Z + 'های اینونتری (Bearer)',
    'توکن مشترک کلاینت' + Z + 'های سیستم' + Z + 'ها (Bearer)')
rep("'آخرین گزارش کلاینت اینونتری'", "'آخرین گزارش کلاینت سیستم" + Z + "ها'")
rep("agents: ['اینونتری کلاینت" + Z + "ها', 'خانه / اینونتری کلاینت" + Z + "ها'],",
    "agents: ['موجودی سیستم" + Z + "ها', 'خانه / موجودی سیستم" + Z + "ها'],")
rep('هنوز گزارشی از کلاینت اینونتری نرسیده است',
    'هنوز گزارشی از کلاینت سیستم' + Z + 'ها نرسیده است')
rep('<label>توکن ایجنت اینونتری</label>', '<label>توکن ایجنت سیستم' + Z + 'ها</label>')
rep_go(U / 'agents.go', '"کشف' + Z + 'شده توسط ایجنت اینونتری"',
       '"کشف' + Z + 'شده توسط ایجنت سیستم' + Z + 'ها"')

# ---------------------------------------------------------------- item 4: no book references in user-facing text
rep("/* کاتالوگ دسترسی" + Z + "ها = اتحاد عنوان" + Z + "های آیتم" + Z + "های ۴ چک" + Z + "لیست جابجایی کتاب\n"
    "   (tr1 جابجایی داخلی، tr2 ورود، tr3 خروج موقت، tr4 خروج دائم) — ۱۷ دسترسی.\n"
    "   هر آیتم t در کتاب «نام: شرح اقدام» است؛ نام همان بخش پیش از «:» است. */",
    "/* کاتالوگ دسترسی" + Z + "ها = اتحاد عنوان" + Z + "های آیتم" + Z + "های ۴ چک" + Z + "لیست جابجایی\n"
    "   (tr1 جابجایی داخلی، tr2 ورود، tr3 خروج موقت، tr4 خروج دائم) — ۱۷ دسترسی.\n"
    "   هر آیتم t «نام: شرح اقدام» است؛ نام همان بخش پیش از «:» است. */")

# ---------------------------------------------------------------- item 5: «where am I» shows the place name only
rep("""function renderMyUnitSelect() {""",
    """// کوتاه‌کردن نام محل برای «من کجام» (v2.8، مورد ۵): فقط نام محل، نه کل مسیر؛ مسیر کامل در title می‌ماند.
// Shortens a place label for «where am I» (v2.8, item 5): place name only, not the full path; the full path stays in the title.
function shortUnitLabel(s) {
  const parts = String(s || '').split(/ \\/ | › | — | \\| /).map(x => x.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(s || '');
}
function renderMyUnitSelect() {""")
rep("""    sel.innerHTML = '<option value="">همه تحت پوشش</option>' + scopeUnits().map(u => '<option value="' + esc(u) + '"' + (u === myUnit ? ' selected' : '') + '>' + esc(u) + '</option>').join(''); /*VISUAL-FIX-v2.1: default is explicit — all covered places, not an ambiguous placeholder */""",
    """    sel.innerHTML = '<option value="">همه تحت پوشش</option>' + scopeUnits().map(u => '<option value="' + esc(u) + '"' + (u === myUnit ? ' selected' : '') + ' title="' + esc(u) + '">' + esc(shortUnitLabel(u)) + '</option>').join(''); /*VISUAL-FIX-v2.1: default is explicit — all covered places, not an ambiguous placeholder */ /*v2.8: فقط نام محل، نه کل مسیر (مورد ۵) */""")
rep("""function unitOptionsHtml(current) {
  const cur = (current || '').trim();""",
    """function unitOptionsHtml(current, short) {
  const cur = (current || '').trim();""")
rep("""    html += '<optgroup label="' + esc(g) + '">' + items.map(u =>
      '<option value="' + esc(u.n) + '"' + (u.n === cur ? ' selected' : '') + '>' + esc(u.n) + '</option>').join('') + '</optgroup>';""",
    """    html += '<optgroup label="' + esc(g) + '">' + items.map(u =>
      '<option value="' + esc(u.n) + '"' + (u.n === cur ? ' selected' : '') + (short ? ' title="' + esc(u.n) + '"' : '') + '>' + esc(short ? shortUnitLabel(u.n) : u.n) + '</option>').join('') + '</optgroup>'; /*v2.8: short=true → فقط نام محل (مورد ۵) */""")
rep("""    sel.innerHTML = '<option value="">همه واحدها</option>' + unitOptionsHtml(myUnit).replace('<option value="">— انتخاب واحد —</option>', '');""",
    """    sel.innerHTML = '<option value="">همه واحدها</option>' + unitOptionsHtml(myUnit, true).replace('<option value="">— انتخاب واحد —</option>', ''); /*v2.8: فقط نام محل (مورد ۵) */""")

# item 5 (cont.): the out-of-list fallback option also shortens when short=true
rep("""    html += '<optgroup label="خارج از فهرست"><option value="' + esc(cur) + '" selected>' + esc(cur) + ' (خارج از فهرست)</option></optgroup>';""",
    """    html += '<optgroup label="خارج از فهرست"><option value="' + esc(cur) + '" selected' + (short ? ' title="' + esc(cur) + '"' : '') + '>' + esc(short ? shortUnitLabel(cur) : cur) + ' (خارج از فهرست)</option></optgroup>'; /*v2.8: short=true → فقط نام محل (مورد ۵) */""")

# ---------------------------------------------------------------- item 6: prominent AI button in the header
# CSS: accent button with icon + label; outline style when AI is off
rep('.hbtn svg { width: 17px; height: 17px; }',
    '.hbtn svg { width: 17px; height: 17px; }\n'
    '/*v2.8-AIBTN: prominent AI button in the header (item 6) — accent background, icon + label; outline when AI is off. */\n'
    '.hbtn.ai-head-btn { background: var(--accent); color: #fff; font-weight: 700; font-size: 15px; padding: 7px 12px; display: inline-flex; align-items: center; gap: 6px; border-radius: 6px; }\n'
    '.hbtn.ai-head-btn:hover { background: var(--accent2); }\n'
    '.hbtn.ai-head-btn svg { width: 16px; height: 16px; }\n'
    '.hbtn.ai-head-btn.off { background: transparent; border: 1px solid var(--accent); color: var(--accent); }')

# item 6: the button itself, before the spacer (next to the head icons)
rep('  <div class="spacer"></div>',
    '  <!--v2.8-AIBTN: prominent AI button in the header (item 6) — opens the command assistant when AI is on, the AI settings card when off; same audience as the AI menu entry (all logged-in roles).-->\n'
    '  <button class="hbtn ai-head-btn" id="headAiBtn" type="button" style="display:none" title="دستیار هوش مصنوعی"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg><span>هوش مصنوعی</span></button>\n'
    '  <div class="spacer"></div>')

# item 6: the click action (defined right after updateAIVisibility)
rep("      : (aiState.enabled ? 'Ollama در دسترس نیست — قابلیت‌های AI خاموش" + Z + "اند' : 'هوش مصنوعی خاموش است — از تنظیمات (کارت هوش مصنوعی) فعالش کن');\n"
    "  }\n"
    "}",
    "      : (aiState.enabled ? 'Ollama در دسترس نیست — قابلیت‌های AI خاموش" + Z + "اند' : 'هوش مصنوعی خاموش است — از تنظیمات (کارت هوش مصنوعی) فعالش کن');\n"
    "  }\n"
    "}\n"
    "\n"
    "// دکمه AI در هدر (v2.8، مورد ۶): وقتی AI روشن و سالم است دستیار فرمان را باز می‌کند، وگرنه به کارت تنظیمات AI می‌رود (اسکرول + هایلایت).\n"
    "// Header AI button (v2.8, item 6): opens the command assistant when AI is on and healthy, else jumps to the AI settings card (scroll + highlight).\n"
    "function openHeadAi() {\n"
    "  if (aiAvailable()) { showView('ai'); return; }\n"
    "  const sb = document.getElementById('serverBtn');\n"
    "  if (sb) sb.click(); /* reuse the settings-dialog opener */\n"
    "  showSettingsSection('ai');\n"
    "  renderAISettings();\n"
    "  const sec = document.querySelector('#serverDlg .set-sec[data-setsec=\"ai\"]');\n"
    "  if (sec) sec.scrollIntoView({ block: 'start' });\n"
    "  toast(aiState.enabled ? 'Ollama در دسترس نیست — وضعیت را در کارت هوش مصنوعی ببین.' : 'هوش مصنوعی خاموش است — از کارت هوش مصنوعی فعالش کن.');\n"
    "}")

# item 6: sync the button state with AI availability (style + title + wiring)
rep("  if (btn) btn.style.display = on ? '' : 'none';",
    "  if (btn) btn.style.display = on ? '' : 'none';\n"
    "  const hb = document.getElementById('headAiBtn');\n"
    "  if (hb) { hb.classList.toggle('off', !on); hb.title = on ? 'دستیار هوش مصنوعی — فرمان با زبان طبیعی' : 'هوش مصنوعی خاموش است — برای فعال‌کردن کلیک کن'; if (!hb._wired) { hb._wired = true; hb.onclick = openHeadAi; } } /*v2.8-AIBTN */")

# item 6: show the button for logged-in users (same audience as the AI menu entry), wire it
rep("  loginBtn.style.display = logged ? 'none' : '';",
    "  loginBtn.style.display = logged ? 'none' : '';\n"
    "  const _aiH = document.getElementById('headAiBtn'); if (_aiH) { _aiH.style.display = logged ? '' : 'none'; if (!_aiH._wired) { _aiH._wired = true; _aiH.onclick = openHeadAi; } } /*v2.8-AIBTN: same audience as the AI menu entry — all logged-in roles */")

T.write_text(s, encoding='utf-8')
print('v28 patch ok — template-v2.html + agents.go + ablagh.go updated')
