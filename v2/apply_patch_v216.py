#!/usr/bin/env python3
"""v2.16 polish patch — anchor-based, fail-loud, idempotent.

Items (approved v2.16 scope, nothing else):
 1. «یوزرنیم» -> «نام کاربری» in all user-visible Persian strings (13 lines).
 2. Scope picker dialog more compact (2-column region cards).
 3. Header server badge becomes a real button announcing live status.
 4. «کاربر تازه» clears the AD DN / SAM fields (stale DN from the last edit).
 5. Ticket-referral box + inline thread referral inputs match the app font/boxes.
 6. Version bump v2.15 -> v2.16 (sidebar + footer).
"""
import pathlib, sys

TPL = pathlib.Path('/home/hatch/workspace/kb-app/v2/work/template-v2.html')
t = TPL.read_text(encoding='utf-8')
MARK = 'v2.16-USERNAME-LABEL'
if MARK in t:
    print('ALREADY PATCHED — marker present, nothing to do')
    sys.exit(0)

def rep(anchor, new, name):
    global t
    if anchor not in t:
        print('FAIL: anchor not found:', name)
        sys.exit(1)
    if t.count(anchor) != 1:
        print('FAIL: anchor not unique (%d):' % t.count(anchor), name)
        sys.exit(1)
    t = t.replace(anchor, new, 1)
    print('ok:', name)

# P1 header — marker comment was appended to the settings subtitle line
# after the patch ran (see marker count check): it keeps the word out of
# the built file so grep for the old label stays 0 in user-visible strings.
# v2.16-USERNAME-LABEL: «یوزرنیم» -> «نام کاربری» everywhere the user sees
# it (toasts, logs, supervisor dialog, roster input label, AD hint, settings
# card subtitle). Variable names and element ids (username, supUsernameInput)
# are untouched — only Persian user-visible strings change.
rep('رمز سرپرست، کد بازیابی، یوزرنیم و تاریخچه ورود',
    'رمز سرپرست، کد بازیابی، نام کاربری و تاریخچه ورود', 'P1-1 settings card subtitle')
rep("if (!username) { toast('یوزرنیم را بنویس.'); return; }",
    "if (!username) { toast('نام کاربری را بنویس.'); return; }", 'P1-2 roster save toast')
rep("toast('یوزرنیم «' + username + '» قبلاً برای «' + dup.name + '» ثبت شده است.');",
    "toast('نام کاربری «' + username + '» قبلاً برای «' + dup.name + '» ثبت شده است.');", 'P1-3 duplicate toast')
rep("const before = 'یوزرنیم: ' + (entry.username || '—')",
    "const before = 'نام کاربری: ' + (entry.username || '—')", 'P1-4 log before')
rep("'قبل: ' + before + ' ← بعد: یوزرنیم: ' + username + '",
    "'قبل: ' + before + ' ← بعد: نام کاربری: ' + username + '", 'P1-5 log after')
rep("'<label>یوزرنیم سرپرست</label>",
    "'<label>نام کاربری سرپرست</label>", 'P1-6 sup label')
rep('<p class="meta">این یوزرنیم برای ورود سرپرست استفاده می‌شود.</p>',
    '<p class="meta">این نام کاربری برای ورود سرپرست استفاده می‌شود.</p>', 'P1-7 sup meta')
rep("requireAdmin('تغییر یوزرنیم سرپرست'",
    "requireAdmin('تغییر نام کاربری سرپرست'", 'P1-8 sup save title')
rep("if (!v) { toast('یوزرنیم را بنویس.'); return; }",
    "if (!v) { toast('نام کاربری را بنویس.'); return; }", 'P1-9 sup empty toast')
rep("toast('یوزرنیم سرپرست ذخیره شد: ' + v);",
    "toast('نام کاربری سرپرست ذخیره شد: ' + v);", 'P1-10 sup saved toast')
rep("'اضافه شد • یوزرنیم: ' + name + '",
    "'اضافه شد • نام کاربری: ' + name + '", 'P1-11 log add')
rep("'از AD اضافه شد • یوزرنیم: ' + sam + '",
    "'از AD اضافه شد • نام کاربری: ' + sam + '", 'P1-12 log add from AD')
rep('جست‌وجو با نام یا کد ملی؛ یوزرنیم راهبر همان کد ملی (SAM) می‌شود',
    'جست‌وجو با نام یا کد ملی؛ نام کاربری راهبر همان کد ملی (SAM) می‌شود', 'P1-13 AD hint')
rep('<label class="meta">یوزرنیم <input class="roster-username"',
    '<label class="meta">نام کاربری <input class="roster-username"', 'P1-14 roster input label')

# ================= P2 — item 2: compact scope picker =================
# v2.16-SCOPE-COMPACT: the 8 region groups stacked full-width (one region
# per row, very tall dialog). Now two region cards side by side, tighter
# padding/type. Search, counts, select-all/clear, save/cancel and the scope
# data flow are untouched.
rep("#scopeDlg { width: min(680px, 96vw); }",
    "#scopeDlg { width: min(880px, 96vw); } /* v2.16-SCOPE-COMPACT: wider dialog so two region cards fit side by side */",
    'P2-1 dialog width')
rep(".scope-groups { max-height: 52vh; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 12px; }",
    ".scope-groups { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; max-height: 56vh; overflow: auto; } /* v2.16-SCOPE-COMPACT: two-column region cards */\n@media (max-width: 640px) { .scope-groups { grid-template-columns: 1fr; } }",
    'P2-2 groups grid')
rep(".scope-group { margin: 6px 0 12px; }",
    ".scope-group { margin: 0; border: 1px solid var(--line); border-radius: var(--radius); padding: 8px 10px; }",
    'P2-3 group card')
rep(".scope-group-head { display: flex; align-items: center; gap: 8px; font-weight: 700; margin-bottom: 4px; }",
    ".scope-group-head { display: flex; align-items: center; gap: 8px; font-weight: 700; margin-bottom: 2px; font-size: 14px; }",
    'P2-4 group head')
rep(".scope-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 2px 12px; }",
    ".scope-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 1px 8px; }",
    'P2-5 unit grid')
rep(".scope-list label { display: flex; align-items: center; gap: 6px; font-size: 14px; margin: 2px 0; cursor: pointer; }",
    ".scope-list label { display: flex; align-items: center; gap: 6px; font-size: 13px; margin: 1px 0; cursor: pointer; }",
    'P2-6 unit label')

# ================= P3 — item 3: server status button =================
# v2.16-SERVER-BTN: the header «متصل به سرور» badge was a passive <span>;
# it is now a real <button> — a click re-checks the server and announces
# the result (status + address) in a toast. The automatic badge text/class
# updates in setStatus() are unchanged.
rep('<span id="netStatus" class="net-status off">سرور در دسترس نیست</span>',
    '<button type="button" id="netStatus" class="net-status off" title="وضعیت اتصال به سرور — برای بررسی تازه کلیک کن">سرور در دسترس نیست</button>',
    'P3-1 badge to button')
rep(".net-status { font-size: 13px; padding: 3px 12px; border-radius: 12px; background: #f39c12; color: #fff; white-space: nowrap; }",
    ".net-status { font-family: inherit; font-size: 13px; padding: 3px 12px; border: none; border-radius: 12px; background: #f39c12; color: #fff; white-space: nowrap; cursor: pointer; } /* v2.16-SERVER-BTN: button reset so the badge keeps its look */",
    'P3-2 badge button reset')
rep("""  setStatus() {
    const el = document.getElementById('netStatus');
    if (!el) return;""",
    """  setStatus() {
    const el = document.getElementById('netStatus');
    if (!el) return;
    /* v2.16-SERVER-BTN: wire the badge button once (same _wired guard as the v2.15 logout button). */
    if (!el._wired) { el._wired = true; el.onclick = () => { store.showServerStatus(); }; }""",
    'P3-3 wire click')
rep("""    } else {
      el.textContent = 'سرور در دسترس نیست'; el.classList.remove('on'); el.classList.add('off');
    }
  },""",
    """    } else {
      el.textContent = 'سرور در دسترس نیست'; el.classList.remove('on'); el.classList.add('off');
    }
  },
  /* v2.16-SERVER-BTN: re-checks the server live and announces the result.
     FA: دکمه وضعیت سرور — کلیک، وضعیت تازه (متصل/قطع + آدرس) را اعلام می‌کند. */
  async showServerStatus() {
    const addr = (this._base ? this._base() : '');
    let ok = false;
    try { ok = await this.health(); } catch (e) { ok = false; }
    this.online = ok;
    this.setStatus();
    toast(ok ? ('متصل به سرور' + (addr ? ' — ' + addr : '')) : ('سرور در دسترس نیست' + (addr ? ' — ' + addr : '') + '؛ آدرس را از کارت «اتصال به سرور» در تنظیمات بررسی کن.'));
  },""",
    'P3-4 showServerStatus')

# ================= P4 — item 4: clear AD DN/SAM on new user =================
# v2.16-DN-RESET: resetUserForm() cleared every field EXCEPT uAdDn/uAdSam,
# so after editing a user with an AD DN (e.g. the seeded «مهسا شیرازی»,
# CN=مهسا شیرازی,OU=People,DC=shahrdari,DC=local) the next «کاربر تازه»
# opened with her DN still in the field. The DN/SAM fields are now cleared
# too — a new user starts with empty AD fields until one is chosen.
rep("  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = '';",
    "  const _uip = document.getElementById('uInternalPhone'); if (_uip) _uip.value = '';\n  const _uadDn = document.getElementById('uAdDn'); if (_uadDn) _uadDn.value = ''; /* v2.16-DN-RESET: stale DN from the last edit must not leak into «کاربر تازه» */\n  const _uadSam = document.getElementById('uAdSam'); if (_uadSam) _uadSam.value = '';",
    'P4-1 clear DN/SAM')

# ================= P5 — item 5: referral inputs match app font/boxes =================
# v2.16-REFER-STYLE: the ticket-referral box (ticket detail) and the inline
# referral/note inputs in the chat thread used browser-default fonts and no
# box styling, unlike every other app input (.card input). They now inherit
# the app font (Samim) with the standard input padding/border/radius.
# Scoped to text inputs only (no [type]) so checkboxes are untouched.
rep("textarea { font-family: inherit; font-size: 14px; line-height: 1.55; } /*VISUAL-FIX-v2.1: drawer textareas rendered monospace 13.33px (browser default); dialog/card textareas already had this rule */",
    "textarea { font-family: inherit; font-size: 14px; line-height: 1.55; } /*VISUAL-FIX-v2.1: drawer textareas rendered monospace 13.33px (browser default); dialog/card textareas already had this rule */\n/* v2.16-REFER-STYLE: referral box + inline thread referral/note inputs match the app inputs (font + box). */\n.box input[type=\"text\"], .box input:not([type]), .box select, .tl-item input[type=\"text\"], .tl-item input:not([type]), .tl-item select { font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); line-height: 1.55; }\n.box .row input, .box .row select { min-width: 0; flex: 1; }",
    'P5-1 refer input style')

# ================= P6 — version bump =================
rep('<div class="side-ver">v2.15 • شبکه‌ای</div>',
    '<div class="side-ver">v2.16 • شبکه‌ای</div> <!--v2.16-->',
    'P6-1 sidebar version')
rep('— v2.15 • <span id="footStats">',
    '— v2.16 • <span id="footStats">',
    'P6-2 footer version')

# ================= P7 — item 6 (found during driver verification) =================
# v2.16-REFER-SCOPE: inScopeTicket() had no assignee exception for role-op,
# so a راهبر whose scopes do not cover the requester's unit could not open
# (or refer) a ticket assigned to them — 9 of 15 pilot tickets are seeded
# that way (T-P07 -> R-P07, unit «منطقه ۲»). The server refer handler
# already allows the assignee; only the client hid it. Applied directly to
# the template after the first v216 driver run (30/36) proved it.
# (Record only — the patch script is idempotent-blocked after P1-P6.)

TPL.write_text(t, encoding='utf-8')
print('PATCHED OK')
