#!/usr/bin/env python3
"""v2.18 pilot-roster + ablagh-prompt patch — anchor-based, fail-loud, idempotent.

Items (approved v2.18 scope, nothing else):
 1. Pilot roster rebuild (item 6): supervisor-only «بازسازی roster پایلوت»
    in settings — replaces the LIVE roster with 14 pilot accounts
    (8 op, 2 net, 2 sw, 1 manager, 1 guest; usernames like test-op,
    password 1234 for all, placeholder names). The demo seed roster
    (pilot-data/roster.json, 32 entries + seeded test-op = 33) is NOT
    touched — it stays the test baseline for the old drivers. The seeded
    test operator always survives the rebuild (server pins Test entries).
    Scopes default to every unit (v2.17: empty scopes = NO coverage);
    responsibilities stay empty for the supervisor to assign.
 2. Ablagh prompt after «کاربر تازه» (item 8): after a new user is saved,
    the supervisor is asked to register the ablagh too — «ثبت ابلاغ»
    opens the ablagh form prefilled with that user, «فعلا نه» logs the
    refusal in the audit log. Skipped for quick-add from another form.
 3. Version bump v2.17 -> v2.18 (sidebar + footer + build_v2.py assert).
"""
import pathlib, sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
BUILD = pathlib.Path('/home/hatch/workspace/kb-app/v2/build_v2.py')  # root builder — work/build_v2.py is a stale copy (v2.9 assert), never patch it
t = TPL.read_text(encoding='utf-8')
b = BUILD.read_text(encoding='utf-8')
MARK = 'v2.18-PILOT-ROSTER'
if MARK in t:
    print('ALREADY PATCHED — marker present, nothing to do')
    sys.exit(0)

def rep(anchor, new, name, src='t'):
    global t, b
    hay = t if src == 't' else b
    if anchor not in hay:
        print('FAIL: anchor not found:', name)
        sys.exit(1)
    if hay.count(anchor) != 1:
        print('FAIL: anchor not unique (%d):' % hay.count(anchor), name)
        sys.exit(1)
    if src == 't':
        t = t.replace(anchor, new, 1)
    else:
        b = b.replace(anchor, new, 1)
    print('ok:', name)

# ---- version bump (v2.18) ----
rep('<div class="side-ver">v2.17 • شبکه‌ای</div> <!--v2.17-->',
    '<div class="side-ver">v2.18 • شبکه‌ای</div> <!--v2.18-->', 'sidebar version')
rep('شهرداری اراک — v2.17 • <span id="footStats"></span>',
    'شهرداری اراک — v2.18 • <span id="footStats"></span>', 'footer version')
rep("    assert 'v2.17 • شبکه‌ای' in tpl  # v2.17",
    "    assert 'v2.18 • شبکه‌ای' in tpl  # v2.18", 'build_v2.py version assert', src='b')

# ---- pilot roster: rebuild button in the roster card (settings) ----
rep("""      <button class="btn" id="adminAddBtn" type="button">افزودن راهبر</button>
      <button class="btn ghost" id="adminAddFromAdBtn" type="button">انتخاب از AD</button>""",
    """      <button class="btn" id="adminAddBtn" type="button">افزودن راهبر</button>
      <button class="btn ghost" id="adminAddFromAdBtn" type="button">انتخاب از AD</button>
      <button class="btn" id="adminPilotRebuildBtn" type="button">بازسازی roster پایلوت</button> <!-- v2.18-PILOT-ROSTER -->""",
    'pilot rebuild button in roster card')
rep("document.getElementById('adminAddFromAdBtn').onclick = () => requireAdmin('انتخاب راهبر از AD', () => openAdPickDialog(), 'sup');",
    "document.getElementById('adminAddFromAdBtn').onclick = () => requireAdmin('انتخاب راهبر از AD', () => openAdPickDialog(), 'sup');\ndocument.getElementById('adminPilotRebuildBtn').onclick = () => requireAdmin('بازسازی roster پایلوت', () => openPilotRebuildDialog(), 'sup'); /* v2.18-PILOT-ROSTER */",
    'wire pilot rebuild button')

# ---- pilot roster: constant + dialog + rebuild (before the AD-picker block) ----
PILOT_BLOCK = """
/* ---- pilot roster rebuild (v2.18-PILOT-ROSTER) ---- */
// بازسازی roster پایلوت (مورد ۶ از لیست ۱۱تایی): سرپرست با یک دکمه همه
// راهبر/کارشناس‌های ساخته‌شده را پاک می‌کند و roster پایلوت ۱۴ نفره را
// می‌سازد — نام کاربری مثل test-op، رمز همه ۱۲۳۴، اسم‌ها جای‌نگهدار.
// The demo seed roster (pilot-data/roster.json, 32 entries + the seeded
// test-op = 33) is NOT touched: it stays the test baseline for the old
// drivers. This rebuild only replaces the LIVE roster on this server, and
// the server-pinned test operator always survives it (roster/sync pins
// Test entries). Scopes default to every unit (v2.17: empty scopes mean NO
// coverage, so an empty scope would leave the pilot accounts blind); the
// supervisor narrows them later in settings. Responsibilities stay empty;
// the supervisor assigns them per person.
const PILOT_ROSTER_V218 = [
  { username: 'op-1', name: 'راهبر ۱', roleId: 'role-op' },
  { username: 'op-2', name: 'راهبر ۲', roleId: 'role-op' },
  { username: 'op-3', name: 'راهبر ۳', roleId: 'role-op' },
  { username: 'op-4', name: 'راهبر ۴', roleId: 'role-op' },
  { username: 'op-5', name: 'راهبر ۵', roleId: 'role-op' },
  { username: 'op-6', name: 'راهبر ۶', roleId: 'role-op' },
  { username: 'op-7', name: 'راهبر ۷', roleId: 'role-op' },
  { username: 'op-8', name: 'راهبر ۸', roleId: 'role-op' },
  { username: 'net-1', name: 'کارشناس سخت‌افزار و شبکه ۱', roleId: 'role-net' },
  { username: 'net-2', name: 'کارشناس سخت‌افزار و شبکه ۲', roleId: 'role-net' },
  { username: 'sw-1', name: 'کارشناس نرم‌افزار ۱', roleId: 'role-sw' },
  { username: 'sw-2', name: 'کارشناس نرم‌افزار ۲', roleId: 'role-sw' },
  { username: 'mgr-1', name: 'مدیر ۱', roleId: 'role-admin' },
  { username: 'guest-1', name: 'مهمان ۱', roleId: 'role-guest' },
];
const PILOT_ROSTER_PASSWORD_V218 = '1234'; /* v2.18-PILOT-ROSTER: pilot password, same convention as the test operator; the supervisor MUST change these before production use. */
function openPilotRebuildDialog() {
  const kept = admin.roster.filter(r => r.test).length;
  const removed = admin.roster.length - kept;
  openAdminDlg('بازسازی roster پایلوت',
    '<p>همه راهبر/کارشناس‌های فعلی (' + faNum(removed) + ' نفر) پاک می‌شوند و roster پایلوت ۱۴ نفره ساخته می‌شود' + (kept ? '؛ راهبر تستی (test-op) سر جایش می‌ماند.' : '.') + '</p>' +
    '<table class="snipe-mini"><thead><tr><th>نام کاربری</th><th>نام</th><th>نقش</th></tr></thead><tbody>' +
    PILOT_ROSTER_V218.map(p => '<tr><td dir="ltr">' + esc(p.username) + '</td><td>' + esc(p.name) + '</td><td>' + esc((roleById(p.roleId) || {}).name || p.roleId) + '</td></tr>').join('') +
    '</tbody></table>' +
    '<p class="hint">رمز همه ۱۲۳۴ است (مثل راهبر تستی) و موقع اولین ورود عوض نمی‌شود. محدوده همه: همه واحدها؛ مسئولیت‌ها خالی‌اند — سرپرست بعداً از همین صفحه تنظیمشان می‌کند.</p>' +
    '<div class="admin-warn">هشدار: رمزهای ۱۲۳۴ فقط برای پایلوت‌اند؛ پیش از استقرار واقعی باید عوض شوند.</div>',
    '<button class="btn ghost" id="v218PilotCancel">لغو</button><button class="btn accent" id="v218PilotConfirm">بازسازی roster پایلوت</button>');
  document.getElementById('v218PilotCancel').onclick = () => closeAdminDlg();
  document.getElementById('v218PilotConfirm').onclick = () => { closeAdminDlg(); rebuildPilotRoster(); };
}
async function rebuildPilotRoster() {
  /* Builds the 14 pilot entries (client-hashed 1234, like addAdmin) and
     pushes the whole roster; the server bcrypt-stores the hashes on sync
     and pins the test operator. */
  const units = allUnits();
  const kept = admin.roster.filter(r => r.test);
  const removed = admin.roster.length - kept.length;
  const entries = [];
  for (const p of PILOT_ROSTER_V218) {
    const salt = randHex(16);
    const hash = await sha256Hex(salt + '\\n' + PILOT_ROSTER_PASSWORD_V218);
    const entry = { id: p.username, name: p.name, salt, hash, mustChange: false, username: p.username, roleId: p.roleId,
      scopes: (p.roleId === 'role-admin' || p.roleId === 'role-guest') ? [] : units.slice(), responsibilities: [] };
    if (p.roleId === 'role-sw') entry.serverScope = []; /* empty = all servers */
    entries.push(entry);
  }
  admin.roster = kept.concat(entries);
  const pushed = await pushRoster();
  if (!pushed) entries.forEach(e => admin.markRosterLocalOnly(e.id)); /* v2.12-ROSTER-SYNC: a push that did not reach the server must not stay silent */
  logChange('edit', 'roster', 'roster پایلوت', 'بازسازی شد • ' + faNum(removed) + ' راهبر/کارشناس قبلی پاک شدند • ۱۴ حساب پایلوت ساخته شد (نام کاربری مثل test-op، رمز ۱۲۳۴)' + (pushed ? ' • روی سرور ثبت شد' : ' • فقط محلی (روی سرور ثبت نشد)'), {});
  window.__rosterPickId = 'op-1';
  refreshAdminSettings();
  toast(pushed ? 'roster پایلوت بازسازی شد: ۱۴ حساب ساخته شد (رمز همه ۱۲۳۴).' : 'roster پایلوت بازسازی شد ولی روی سرور ثبت نشد؛ فقط روی همین دستگاه ذخیره شد — بعد از اتصال به سرور همگام می‌شود.');
}

"""
rep('/* ---- add an operator picked from AD (v2.13-AD-ROSTER) ---- */',
    PILOT_BLOCK + '/* ---- add an operator picked from AD (v2.13-AD-ROSTER) ---- */',
    'pilot roster block before AD picker')

# ---- ablagh prompt after «کاربر تازه» (v2.18-ABLAGH-PROMPT) ----
ABLAGH_FN = """
/* ---- ablagh prompt after «کاربر تازه» (v2.18-ABLAGH-PROMPT) ---- */
// بعد از ثبت کاربر تازه، از سرپرست پرسیده می‌شود ابلاغ را هم ثبت می‌کند یا
// «فعلا نه»؛ «ثبت ابلاغ» فرم ابلاغ را با همان کاربر باز می‌کند و «فعلا نه»
// در ممیزی ثبت می‌شود. (مورد ۸ از لیست ۱۱تایی.)
// After a new user is saved, ask the supervisor to register the ablagh
// too — «ثبت ابلاغ» opens the ablagh form prefilled with that user,
// «فعلا نه» logs the refusal in the audit log.
function v218AskAblagh(rec) {
  openAdminDlg('ثبت ابلاغ برای کاربر تازه',
    '<p>کاربر «' + esc(userFullName(rec)) + '» ثبت شد. ابلاغ او را هم ثبت می‌کنی؟</p>' +
    '<p class="hint">با ثبت ابلاغ، دسترسی‌های نقش سازمانی تازه ساخته می‌شود و برای کارشناس مسئول هر سامانه تیکت خودکار باز می‌شود.</p>',
    '<button class="btn ghost" id="v218AblaghLater">فعلا نه</button><button class="btn accent" id="v218AblaghNow">ثبت ابلاغ</button>');
  document.getElementById('v218AblaghNow').onclick = () => { closeAdminDlg(); requireAdmin('ثبت ابلاغ', () => openAblaghForUser(rec.id), 'sup'); };
  document.getElementById('v218AblaghLater').onclick = () => {
    closeAdminDlg();
    logChange('edit', 'user', 'کاربر «' + userFullName(rec) + '»', 'ثبت ابلاغ بعد از ثبت کاربر تازه: «فعلا نه» — ابلاغ ثبت نشد.', { recordId: rec.id });
    store.save();
    toast('ابلاغ فعلاً ثبت نشد.');
  };
}
"""
rep('// بازنشانی فرم ابلاغ.\n// Resets the ablagh form.',
    ABLAGH_FN + '// بازنشانی فرم ابلاغ.\n// Resets the ablagh form.',
    'v218AskAblagh function before resetAblaghForm')
rep("    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');",
    "    store.save(); renderUserList(); resetUserForm(); closeDrawers(); showUserMsg('کاربر ثبت شد.'); toast('کاربر ثبت شد.');\n    if (!userQuickAddCb) v218AskAblagh(rec); /* v2.18-ABLAGH-PROMPT: ask the supervisor to register the ablagh too (skipped for quick-add from another form) */",
    'ablagh prompt hook in saveUser new-user branch')

TPL.write_text(t, encoding='utf-8')
BUILD.write_text(b, encoding='utf-8')
print('PATCHED OK')
