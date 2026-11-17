#!/usr/bin/env python3
# patch_v230_selfsup_client.py — supervisor self-sufficiency, client side:
# poll interval (stats.pollSec 5-120s) + default ticket priority
# (stats.ticketDefaultPrio) + session-timeout UI (server-config) +
# backup-interval UI (retention, incl. fixing the nested-response read) +
# lessons manager (custom:true editable, book lessons read-only, quiz-ref
# guard on delete). Anchor-based, idempotent, fail-loud.
import sys

MARK = 'v2.30-SELFSUP'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch(path):
    s = open(path, encoding='utf-8').read()
    # -- 1. Poll/priority helpers + restart timer --
    s = rep(s,
            """window.v2StartRecPull = function () {""",
            """/* v2.30-SELFSUP: supervisor-configurable sync interval (stats.pollSec,
   5-120 s, default 5) and default ticket priority
   (stats.ticketDefaultPrio, default medium). */
function v2PollSec() {
  const v = +(stats && stats.pollSec);
  return (v >= 5 && v <= 120) ? Math.floor(v) : 5;
}
function v2TicketDefaultPrio() {
  const p = stats && stats.ticketDefaultPrio;
  return ['low', 'medium', 'high', 'urgent'].indexOf(p) >= 0 ? p : 'medium';
}
window.v2RestartPullTimer = function () {
  if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; }
  window.v2StartRecPull();
};
window.v2StartRecPull = function () {""",
            'selfsup-poll-helpers')
    # -- 2. Pull interval from the setting --
    s = rep(s,
            """  }, 5000); /* v2.23-POLL: records pull every 5s (was 30s) — ManageEngine OpManager standard refresh */""",
            """  }, v2PollSec() * 1000); /* v2.30-SELFSUP: pull interval from stats.pollSec (5-120s, default 5) */""",
            'selfsup-poll-interval')
    # -- 3. Server-config cache var (before renderConfigMgr) --
    s = rep(s,
            """function renderConfigMgr() {""",
            """let __v2ServerCfg = { sessionTimeoutMin: 30 }; /* v2.30-SELFSUP: server-side session timeout, loaded from /api/admin/server-config (default 30 min) */
function renderConfigMgr() {""",
            'selfsup-servercfg-var')
    # -- 4. Config rows: pollSec + ticket prio + session timeout --
    s = rep(s,
            """  el.innerHTML = '<label>بستن خودکار تیکت حل‌شده بعد از (روز)</label><input id="cfgAutoClose" type="number" min="1" max="30" value="' + cfg.autoCloseDays + '">'
    + '<label>فاصله پایش سرورها (دقیقه؛ ۰ یعنی خاموش)</label><input id="cfgMonitor" type="number" min="0" max="1440" value="' + cfg.monitorIntervalMin + '">';""",
            """  el.innerHTML = '<label>بستن خودکار تیکت حل‌شده بعد از (روز)</label><input id="cfgAutoClose" type="number" min="1" max="30" value="' + cfg.autoCloseDays + '">'
    + '<label>فاصله پایش سرورها (دقیقه؛ ۰ یعنی خاموش)</label><input id="cfgMonitor" type="number" min="0" max="1440" value="' + cfg.monitorIntervalMin + '">'
    + '<label>فاصله همگام‌سازی رکوردها (ثانیه؛ ۵ تا ۱۲۰)</label><input id="cfgPollSec" type="number" min="5" max="120" value="' + v2PollSec() + '">'
    + '<label>اولویت پیش‌فرض تیکت تازه</label><select id="cfgTicketPrio">' + ['low', 'medium', 'high', 'urgent'].map(k => '<option value="' + k + '"' + (v2TicketDefaultPrio() === k ? ' selected' : '') + '>' + (TICKET_PRIO_FA[k] || k) + '</option>').join('') + '</select>'
    + '<label>مهلت نشست سرور (دقیقه؛ ۵ تا ۴۸۰ — برای نشست‌های تازه)</label><input id="cfgSessionMin" type="number" min="5" max="480" value="' + (__v2ServerCfg.sessionTimeoutMin || 30) + '">'; /* v2.30-SELFSUP */""",
            'selfsup-config-rows')
    # -- 5. Config save: pollSec + ticket prio + session timeout --
    s = rep(s,
            """    const ac = Math.max(1, parseInt(document.getElementById('cfgAutoClose').value, 10) || 4);
    const mo = Math.max(0, parseInt(document.getElementById('cfgMonitor').value, 10) || 0);
    setUnifiedConfig({ autoCloseDays: ac, monitorIntervalMin: mo });
    startMonitor();
    toast('پیکربندی یکپارچه ذخیره شد.');""",
            """    const ac = Math.max(1, parseInt(document.getElementById('cfgAutoClose').value, 10) || 4);
    const mo = Math.max(0, parseInt(document.getElementById('cfgMonitor').value, 10) || 0);
    setUnifiedConfig({ autoCloseDays: ac, monitorIntervalMin: mo });
    startMonitor();
    if (!stats) stats = {};
    stats.pollSec = Math.min(120, Math.max(5, parseInt(document.getElementById('cfgPollSec').value, 10) || 5));
    stats.ticketDefaultPrio = ['low', 'medium', 'high', 'urgent'].indexOf(document.getElementById('cfgTicketPrio').value) >= 0 ? document.getElementById('cfgTicketPrio').value : 'medium';
    store.save();
    v2RestartPullTimer(); /* v2.30-SELFSUP: the new interval applies immediately */
    const sm = Math.min(480, Math.max(5, parseInt(document.getElementById('cfgSessionMin').value, 10) || 30));
    __v2ServerCfg.sessionTimeoutMin = sm;
    (async () => { try { const r = await store._fetch('/api/admin/server-config', { method: 'POST', body: JSON.stringify({ token: admin.token, sessionTimeoutMin: sm }) }, 5000); const d = await r.json().catch(() => ({})); if (!d.ok) toast('مهلت نشست ثبت نشد — سرور در دسترس نیست.'); } catch (e) { toast('مهلت نشست ثبت نشد — سرور در دسترس نیست.'); } })(); /* v2.30-SELFSUP */
    toast('پیکربندی یکپارچه ذخیره شد.');""",
            'selfsup-config-save')
    # -- 6. Ticket form reset uses the configured default --
    s = rep(s,
            """  document.getElementById('tPriority').value = 'medium';""",
            """  document.getElementById('tPriority').value = v2TicketDefaultPrio(); /* v2.30-SELFSUP */""",
            'selfsup-ticket-reset')
    # -- 7. normalizeTicket fallback uses the configured default --
    s = rep(s,
            """  t.priority = ['low', 'medium', 'high', 'urgent'].indexOf(t.priority) >= 0 ? t.priority : 'medium';
  t.status = ['new', 'open', 'pending', 'resolved', 'closed'].indexOf(t.status) >= 0 ? t.status : 'new';""",
            """  t.priority = ['low', 'medium', 'high', 'urgent'].indexOf(t.priority) >= 0 ? t.priority : v2TicketDefaultPrio(); /* v2.30-SELFSUP */
  t.status = ['new', 'open', 'pending', 'resolved', 'closed'].indexOf(t.status) >= 0 ? t.status : 'new';""",
            'selfsup-ticket-norm')
    # -- 8. Retention section: backup-interval input --
    s = rep(s,
            """<label>نگه‌داشتن پشتیبان‌ها (تعداد)<input id="v2RetKeep" type="number" min="7" style="width:90px"></label><button class="btn btn-sm" id="v2RetSave" type="button">ثبت سیاست</button></div><p class="meta">تیکت‌های بسته قدیمی‌تر از این آستانه به‌صورت خودکار بایگانی می‌شوند؛ رکوردهای سطل قدیمی‌تر حذف قطعی می‌شوند.</p></div>' +""",
            """<label>نگه‌داشتن پشتیبان‌ها (تعداد)<input id="v2RetKeep" type="number" min="7" style="width:90px"></label><label>فاصله پشتیبان خودکار (ساعت)<input id="v2RetBackupH" type="number" min="1" max="24" style="width:90px"></label><button class="btn btn-sm" id="v2RetSave" type="button">ثبت سیاست</button></div><p class="meta">تیکت‌های بسته قدیمی‌تر از این آستانه به‌صورت خودکار بایگانی می‌شوند؛ رکوردهای سطل قدیمی‌تر حذف قطعی می‌شوند. پشتیبان رمزنگاری‌شده هر چند ساعت یک‌بار گرفته می‌شود.</p></div>' +""",
            'selfsup-ret-input')
    # -- 9. Retention load: nested response + backup interval (drive-by fix) --
    s = rep(s,
            """      if (d.ok) {
        document.getElementById('v2RetArchive').value = d.archiveAfterDays;
        document.getElementById('v2RetPurge').value = d.purgeTrashAfterDays;
        document.getElementById('v2RetKeep').value = d.backupKeep;
      }""",
            """      if (d.ok) {
        const rt = d.retention || d; /* v2.30-SELFSUP: the server nests the values under "retention" — the old flat read left the inputs "undefined" */
        document.getElementById('v2RetArchive').value = rt.archiveAfterDays;
        document.getElementById('v2RetPurge').value = rt.purgeTrashAfterDays;
        document.getElementById('v2RetKeep').value = rt.backupKeep;
        document.getElementById('v2RetBackupH').value = rt.backupIntervalH || 6;
      }""",
            'selfsup-ret-load')
    # -- 10. Retention save: send backupIntervalH --
    s = rep(s,
            """      var r = await store._fetch('/api/admin/retention', { method: 'POST', body: JSON.stringify({ token: admin.token, archiveAfterDays: +document.getElementById('v2RetArchive').value || 180, purgeTrashAfterDays: +document.getElementById('v2RetPurge').value || 30, backupKeep: +document.getElementById('v2RetKeep').value || 30 }) }, 5000);""",
            """      var r = await store._fetch('/api/admin/retention', { method: 'POST', body: JSON.stringify({ token: admin.token, archiveAfterDays: +document.getElementById('v2RetArchive').value || 180, purgeTrashAfterDays: +document.getElementById('v2RetPurge').value || 30, backupKeep: +document.getElementById('v2RetKeep').value || 30, backupIntervalH: +document.getElementById('v2RetBackupH').value || 6 }) }, 5000); /* v2.30-SELFSUP */""",
            'selfsup-ret-save')
    # -- 11. Session-timeout loader (after the retention save wiring) --
    s = rep(s,
            """  document.getElementById('v2RetSave').onclick = async function () {
    try {
      var r = await store._fetch('/api/admin/retention', { method: 'POST', body: JSON.stringify({ token: admin.token, archiveAfterDays: +document.getElementById('v2RetArchive').value || 180, purgeTrashAfterDays: +document.getElementById('v2RetPurge').value || 30, backupKeep: +document.getElementById('v2RetKeep').value || 30, backupIntervalH: +document.getElementById('v2RetBackupH').value || 6 }) }, 5000); /* v2.30-SELFSUP */
      var d = await r.json().catch(function () { return {}; });
      toast(d.ok ? 'سیاست نگهداری ثبت شد.' : 'ثبت نشد.');
    } catch (e) { toast('سرور در دسترس نیست.'); }
  };""",
            """  document.getElementById('v2RetSave').onclick = async function () {
    try {
      var r = await store._fetch('/api/admin/retention', { method: 'POST', body: JSON.stringify({ token: admin.token, archiveAfterDays: +document.getElementById('v2RetArchive').value || 180, purgeTrashAfterDays: +document.getElementById('v2RetPurge').value || 30, backupKeep: +document.getElementById('v2RetKeep').value || 30, backupIntervalH: +document.getElementById('v2RetBackupH').value || 6 }) }, 5000); /* v2.30-SELFSUP */
      var d = await r.json().catch(function () { return {}; });
      toast(d.ok ? 'سیاست نگهداری ثبت شد.' : 'ثبت نشد.');
    } catch (e) { toast('سرور در دسترس نیست.'); }
  };
  /* v2.30-SELFSUP: server session timeout — loaded from /api/admin/server-config (sup-only); the input in renderConfigMgr reads __v2ServerCfg. */
  (async function () {
    try {
      var r = await store._fetch('/api/admin/server-config?token=' + encodeURIComponent(admin.token), {}, 5000);
      var d = await r.json();
      if (d.ok && d.sessionTimeoutMin) { __v2ServerCfg.sessionTimeoutMin = d.sessionTimeoutMin; var si = document.getElementById('cfgSessionMin'); if (si) si.value = d.sessionTimeoutMin; }
    } catch (e) {}
  })();""",
            'selfsup-session-load')
    # -- 12. Lesson helpers (before lessonItem) --
    s = rep(s,
            """function lessonItem(l) {""",
            """/* v2.30-SELFSUP: a lesson is custom (editable) when a user added it —
   the explicit flag wins; otherwise a number that is not one of the 28
   book lessons means custom. Book lessons are read-only. */
function lessonIsCustom(l) {
  if (!l) return false;
  if (l.custom === true) return true;
  if (l.custom === false) return false;
  return !LESSONS_BASE.some(b => b.num === l.num);
}
// Quiz questions that reference one lesson, by number (the v2.30 bank is
// chapter-based, so this is empty today — the guard stands for later banks).
function lessonQuizRefs(num) {
  const fa = String(faNum(num)), lat = String(num);
  const bank = (typeof QUIZ_BANK !== 'undefined' && Array.isArray(QUIZ_BANK)) ? QUIZ_BANK : [];
  return bank.filter(q => {
    const t = (q.ref || '') + ' ' + (q.q || '');
    return [' ', '‌', ''].some(sep => t.indexOf('درس' + sep + fa) >= 0 || t.indexOf('درس' + sep + lat) >= 0);
  }).length;
}
function lessonItem(l) {""",
            'selfsup-lesson-helpers')
    # -- 13. lessonItem: read-only badge + custom-only edit/delete --
    s = rep(s,
            """function lessonItem(l) {
  const body = (l.body || '').includes('<') ? sanitizeLessonHtml(l.body) : esc(l.body).split(/\\n+/).map(p => `<p>${p}</p>`).join('');
  return `<div class="acc${l.num === openLes ? ' open' : ''}" data-num="${l.num}">
    <button class="acc-head"><span class="code">درس ${faNum(l.num)}</span><span class="q">${esc(l.title)}</span>${pencilIsSup() ? `<span class="icon-btn" data-act="edit" data-num="${l.num}" title="ویرایش">${IC.edit}</span>` : '' }<span class="cat">${esc(l.cat)}</span><span class="arrow">▼</span></button>
    <div class="acc-body"><div class="acc-body-in"><div class="acc-body-pad">${body}
      <div class="actions">
        <button class="btn ghost" data-act="print" data-num="${l.num}">چاپ</button>
        ${isSupervisor() ? '<button class="btn ghost" data-act="edit" data-num="' + l.num + '">ویرایش</button>' : ''}
        ${isSupervisor() ? '<button class="btn danger" data-act="del" data-num="' + l.num + '">حذف</button>' : ''}
      </div>""",
            """function lessonItem(l) {
  const body = (l.body || '').includes('<') ? sanitizeLessonHtml(l.body) : esc(l.body).split(/\\n+/).map(p => `<p>${p}</p>`).join('');
  const _custom = lessonIsCustom(l); /* v2.30-SELFSUP: book lessons are read-only */
  return `<div class="acc${l.num === openLes ? ' open' : ''}" data-num="${l.num}">
    <button class="acc-head"><span class="code">درس ${faNum(l.num)}</span><span class="q">${esc(l.title)}</span>${_custom ? '' : '<span class="meta">کتاب</span>'}${(pencilIsSup() && _custom) ? `<span class="icon-btn" data-act="edit" data-num="${l.num}" title="ویرایش">${IC.edit}</span>` : '' }<span class="cat">${esc(l.cat)}</span><span class="arrow">▼</span></button>
    <div class="acc-body"><div class="acc-body-in"><div class="acc-body-pad">${body}
      <div class="actions">
        <button class="btn ghost" data-act="print" data-num="${l.num}">چاپ</button>
        ${(isSupervisor() && _custom) ? '<button class="btn ghost" data-act="edit" data-num="' + l.num + '">ویرایش</button>' : ''}
        ${(isSupervisor() && _custom) ? '<button class="btn danger" data-act="del" data-num="' + l.num + '">حذف</button>' : ''}
      </div>""",
            'selfsup-lesson-item')
    # -- 14. actLesson: read-only + quiz-ref guards --
    s = rep(s,
            """  if (a === 'edit') requireAdmin('ویرایش آموزش', () => openLessonDlg(l), 'sup'); /*VISUAL-FIX-v2.1 «قانون کتاب باشه» */
  if (a === 'del') requireAdmin('حذف آموزش', () => {
    if (!confirm('آموزش «' + l.title + '» حذف شود؟ (به سطل بازیافت می‌رود)')) return;""",
            """  if (a === 'edit') { if (!lessonIsCustom(l)) { toast('درس‌های کتاب فقط‌خواندنی‌اند؛ فقط درس‌های سفارشی قابل ویرایش‌اند.'); return; } requireAdmin('ویرایش آموزش', () => openLessonDlg(l), 'sup'); } /* v2.30-SELFSUP: book lessons are read-only */
  if (a === 'del') requireAdmin('حذف آموزش', () => {
    if (!lessonIsCustom(l)) { toast('درس‌های کتاب فقط‌خواندنی‌اند؛ فقط درس‌های سفارشی قابل حذف‌اند.'); return; }
    const _qr = lessonQuizRefs(num);
    if (_qr) { toast('این درس در آزمون ارجاع شده است (' + faNum(_qr) + ' سؤال)؛ اول ارجاع را از بانک سؤال بردار.'); return; }
    if (!confirm('آموزش «' + l.title + '» حذف شود؟ (به سطل بازیافت می‌رود)')) return;""",
            'selfsup-lesson-act')
    # -- 15. New lessons are custom --
    s = rep(s,
            """      lessons.push({ num, title, cat: document.getElementById('fLCat').value, body });""",
            """      lessons.push({ num, title, cat: document.getElementById('fLCat').value, body, custom: true }); /* v2.30-SELFSUP: user-added lessons are custom */""",
            'selfsup-lesson-new')
    # -- 16. Import: new lessons are custom, replaced ones keep the flag --
    s = rep(s,
            """      if (i >= 0 && n.num) { lessons[i] = n; ul++; }
      else { n.num = Math.max(0, ...lessons.map(x => x.num)) + 1; lessons.push(n); al++; }""",
            """      if (i >= 0 && n.num) { if (n.custom !== true && n.custom !== false && lessons[i].custom === true) n.custom = true; lessons[i] = n; ul++; }
      else { n.num = Math.max(0, ...lessons.map(x => x.num)) + 1; n.custom = true; lessons.push(n); al++; } /* v2.30-SELFSUP: imported new lessons are custom */""",
            'selfsup-lesson-import')
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)) + '/work')
    patch('template-v2.html')
    print(f'patch_v230_selfsup_client ({MARK}) DONE')
