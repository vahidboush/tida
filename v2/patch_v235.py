#!/usr/bin/env python3
# patch_v235.py — v2.35: دو آیتم تأییدشده کاربر (۲۲ نوامبر ۲۰۲۶).
# ۱) دسته‌بندی تیکت عین سامانه قدیمی (راه ب): سید TICKET_CAT_SEED با ۹ دسته/۵۲ موضوع
#    سامانه قدیمی (تارا 14.7) بازنویسی می‌شود؛ مهاجرت یک‌باره تیکت‌های قدیمی با
#    نگاشت طرح (موضوع خالی مجاز می‌ماند)؛ fallback تریاژ AI در ai.go هم به‌روز می‌شود.
# ۲) فیلتر درخواست‌کننده جستجوشونده در فهرست تیکت: کمبوباکس سفارشی هماهنگ با تم
#    (فیلتر زنده با نرمال‌سازی، انتخاب با کلیک/کیبورد، «همه» = پاک‌کردن، مقدار
#    داخلی همان ticketRequesterFilter) — فقط فیلتر فهرست تیکت.
# + بامپ نسخه 2.34 -> 2.35 (قالب + Go + assertهای build + درایورها + ثبت بخش v235 در باتری).
# مارکر: v2.35-CATS / v2.35-REQFILTER / v2.35-CATS-MIG. Idempotent: هر جایگذاری
# فقط وقتی انجام می‌شود که متن قدیمی هنوز هست و دقیقاً یک بار آمده باشد؛
# اجرای دوم صفر OK می‌دهد. fail-loud: لنگر گم‌شده یا تکراری = خروج ۱.
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent  # v2/

def rep(path, old, new):
    p = ROOT / path
    t = p.read_text(encoding='utf-8')
    if new in t:
        print(f'skip {path}: already applied')
        return 0
    if t.count(old) != 1:
        print(f'FAIL {path}: anchor count={t.count(old)} (want 1): {old[:100]!r}')
        sys.exit(1)
    p.write_text(t.replace(old, new, 1), encoding='utf-8')
    print(f'OK {path}: {old[:70]!r} -> ...')
    return 1

n = 0

# ============ ۱-الف) سید دسته‌های تازه (۹ دسته / ۵۲ موضوع — عین سامانه قدیمی) ============
NEW_SEED = """const TICKET_CAT_SEED = [
  { id: 'tc-internet', name: 'اینترنت', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-internet-1', name: 'درخواست دسترسی به اینترنت' },
    { id: 'tc-internet-2', name: 'شارژ اکانت' },
    { id: 'tc-internet-3', name: 'عدم باز شدن سایت' }
  ] },
  { id: 'tc-saman', name: 'سامان شهر', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-saman-1', name: 'کارت ملی هوشمند' },
    { id: 'tc-saman-2', name: 'سامانه اشتغال' },
    { id: 'tc-saman-3', name: 'سامانه شهروندسپاری' },
    { id: 'tc-saman-4', name: 'سامانه اطلاع رسانی' },
    { id: 'tc-saman-5', name: 'GIS' },
    { id: 'tc-saman-6', name: 'سامانه درخواست آنلاین' },
    { id: 'tc-saman-7', name: 'خدمات الکترونیک' },
    { id: 'tc-saman-8', name: 'سامانه پیامکی' },
    { id: 'tc-saman-9', name: 'فراموشی نام کاربری/رمز عبور' },
    { id: 'tc-saman-10', name: 'سایر مشکلات سامان شهر' }
  ] },
  { id: 'tc-hardware', name: 'سخت افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: true, topics: [
    { id: 'tc-hardware-1', name: 'مشکل پرینتر و اسکنر' },
    { id: 'tc-hardware-2', name: 'مشکل مانیتور' },
    { id: 'tc-hardware-3', name: 'مشکل ماوس و کیبورد' },
    { id: 'tc-hardware-4', name: 'سایر مشکلات سخت افزاری' }
  ] },
  { id: 'tc-network', name: 'شبکه', slaFirstH: 2, slaResolveH: 8, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-network-1', name: 'اتصال به شبکه' },
    { id: 'tc-network-2', name: 'ایجاد کاربر جدید' },
    { id: 'tc-network-3', name: 'تراست مک' },
    { id: 'tc-network-4', name: 'قطعی شبکه' },
    { id: 'tc-network-5', name: 'کابل شبکه' }
  ] },
  { id: 'tc-software', name: 'نرم افزار', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-software-1', name: 'اتوماسیون اداری' },
    { id: 'tc-software-2', name: 'راهکاران' },
    { id: 'tc-software-3', name: 'نرم افزار حقوق و دستمزد' },
    { id: 'tc-software-4', name: 'نرم افزارهای کاربردی' },
    { id: 'tc-software-5', name: 'آنتی ویروس' },
    { id: 'tc-software-6', name: 'سامانه ۱۳۷' },
    { id: 'tc-software-7', name: 'سامانه ۱۴۰' },
    { id: 'tc-software-8', name: 'تلفن VOIP (درخواست ایجاد کاربری یا انتقال)' },
    { id: 'tc-software-9', name: 'پرتال سازمانی' },
    { id: 'tc-software-10', name: 'سامانه یکپارچه شهرسازی' },
    { id: 'tc-software-11', name: 'سامانه املاک و مستغلات' },
    { id: 'tc-software-12', name: 'سامانه‌های تحت وب' },
    { id: 'tc-software-13', name: 'به‌روزرسانی نرم افزار' }
  ] },
  { id: 'tc-timecard', name: 'کارت ساعت', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-timecard-1', name: 'تعریف چهره' },
    { id: 'tc-timecard-2', name: 'فراموشی ثبت تردد' }
  ] },
  { id: 'tc-training', name: 'آموزش', slaFirstH: 8, slaResolveH: 72, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-training-1', name: 'ایجاد کاربری سامانه ایده' },
    { id: 'tc-training-2', name: 'حذف کاربری سامانه ایده' },
    { id: 'tc-training-3', name: 'تغییر رمز عبور سامانه ایده' },
    { id: 'tc-training-4', name: 'خطا در ثبت نام دوره آموزشی' },
    { id: 'tc-training-5', name: 'خطا در دریافت گواهینامه' },
    { id: 'tc-training-6', name: 'مشاهده سوابق آموزشی' }
  ] },
  { id: 'tc-suggest', name: 'نظام پیشنهادات', slaFirstH: 4, slaResolveH: 48, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-suggest-1', name: 'ثبت پیشنهاد تازه' },
    { id: 'tc-suggest-2', name: 'درخواست صدور گواهی' },
    { id: 'tc-suggest-3', name: 'پیگیری وضعیت پیشنهاد' },
    { id: 'tc-suggest-4', name: 'اعتراض به رد پیشنهاد' },
    { id: 'tc-suggest-5', name: 'مشاهده پیشنهادهای پیشین' },
    { id: 'tc-suggest-6', name: 'راهنمای ثبت پیشنهاد' }
  ] },
  { id: 'tc-sibna', name: 'سیبنا', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [
    { id: 'tc-sibna-1', name: 'بودجه' },
    { id: 'tc-sibna-2', name: 'نرم افزار بودجه و قراردادها' },
    { id: 'tc-sibna-3', name: 'سایر مشکلات سیبنا' }
  ] }
];"""

def replace_seed():
    p = ROOT / 'work/template-v2.html'
    t = p.read_text(encoding='utf-8')
    if 'tc-sibna' in t and 'tc-timecard' in t:
        print('skip work/template-v2.html: seed already v2.35')
        return 0
    m = re.search(r"const TICKET_CAT_SEED = \[.*?\n\];", t, re.DOTALL)
    if not m:
        print('FAIL work/template-v2.html: TICKET_CAT_SEED block not found')
        sys.exit(1)
    old = m.group(0)
    for must in ["'tc-hw'", "'tc-com-3'", "'tc-edu'"]:
        if must not in old:
            print(f'FAIL work/template-v2.html: seed block lacks {must} — wrong block?')
            sys.exit(1)
    if 'tc-sibna' in old or 'tc-timecard' in old:
        print('FAIL work/template-v2.html: seed block already partially new')
        sys.exit(1)
    p.write_text(t[:m.start()] + NEW_SEED + t[m.end():], encoding='utf-8')
    print('OK work/template-v2.html: TICKET_CAT_SEED replaced (9 old cats -> 9 new cats, 52 topics)')
    return 1

n += replace_seed()
n += rep('work/template-v2.html',
"""/*v2.33-CATS: ۹ دسته + موضوع‌ها (سند ticket-categories-v2.33-fa.md)؛
  ownerRule خالی = مالک پیش‌فرض دسته؛ مالک واقعی (امور اداری/آموزش) را سرپرست در تنظیمات می‌گذارد — هیچ اسم فرضی سید نمی‌شود. */""",
"""/*v2.35-CATS: ۹ دسته / ۵۲ موضوع — عین سامانه قدیمی (تارا 14.7) به دستور کاربر؛ جایگزین ساختار ITIL نسخه ۲٫۳۳ (سند ticket-categories-v2.33-fa.md)؛
  مالک پیش‌فرض هر دسته (فقط راهنما — در سید ست نمی‌شود): اینترنت/شبکه → کارشناس شبکه؛ سخت افزار → راهبر محل؛ نرم افزار/سیبنا → کارشناس نرم‌افزار؛ سامان شهر → کارشناسان سامان‌شهر (سرپرست تعیین می‌کند؛ تا آن موقع صف سرپرست)؛ کارت ساعت → کارشناس امور اداری؛ آموزش/نظام پیشنهادات → کارشناس اداره آموزش.
  ownerRule خالی = مالک پیش‌فرض دسته؛ مالک واقعی را سرپرست در تنظیمات می‌گذارد — هیچ اسم فرضی سید نمی‌شود. */""")

# ============ ۱-ب) مهاجرت یک‌باره دسته‌های قدیمی (بعد از بلوک v2.33) ============
n += rep('work/template-v2.html',
"""    if (_migChanged) saveColl(KEY_TCAT, ticketCats);
    localStorage.setItem('kb-seed-mig-v2.33-cats', '1');
  }
} catch (e) {}""",
"""    if (_migChanged) saveColl(KEY_TCAT, ticketCats);
    localStorage.setItem('kb-seed-mig-v2.33-cats', '1');
  }
} catch (e) {}
/*v2.35-CATS-MIG: مهاجرت یک‌باره دسته‌های تیکت از ساختار ITIL (v2.33) به ساختار سامانه قدیمی (v2.35) — تیکت‌های قدیمی remap می‌شوند و موضوعشان خالی می‌شود (موضوع‌های قدیمی دیگر نیستند)؛ دسته‌های سید قدیمی حذف و ۹ دسته تازه اضافه می‌شوند؛ دسته‌های سفارشی سرپرست می‌مانند؛ قوانین ارجاع مرده (به شناسه‌های قدیمی) حذف می‌شوند. Idempotent: اگر شناسه قدیمی نماند، هیچ تغییری نمی‌دهد. */
// One-time migration of ticket categories from the v2.33 ITIL structure to the v2.35 legacy-system structure.
function migrateTicketCatsV235() {
  var CATMAP = { 'tc-hw': 'tc-hardware', 'tc-sw': 'tc-software', 'tc-net': 'tc-network', 'tc-sys': 'tc-software', 'tc-acc': 'tc-network', 'tc-sec': 'tc-software', 'tc-com': 'tc-software', 'tc-edu': 'tc-training', 'tc-req': 'tc-software' };
  var OLD_IDS = Object.keys(CATMAP);
  var changed = false;
  // ۱) دسته‌های سید قدیمی حذف، ۹ دسته تازه اضافه (سفارشی‌ها می‌مانند).
  var beforeCats = ticketCats.length;
  ticketCats = ticketCats.filter(function (c) { return OLD_IDS.indexOf(c.id) < 0; });
  TICKET_CAT_SEED.forEach(function (sc) {
    if (!ticketCats.some(function (c) { return c.id === sc.id; })) { ticketCats.push(JSON.parse(JSON.stringify(sc))); }
  });
  if (ticketCats.length !== beforeCats) changed = true;
  // ۲) تیکت‌ها: remap دسته + خالی‌کردن موضوع کهنه (موضوعی که در دسته‌های تازه نیست).
  tickets.forEach(function (t) {
    if (t.categoryId && CATMAP[t.categoryId]) { t.categoryId = CATMAP[t.categoryId]; changed = true; }
    if (t.topicId) {
      var alive = ticketCats.some(function (c) { return (c.topics || []).some(function (tp) { return tp.id === t.topicId; }); });
      if (!alive) { t.topicId = ''; changed = true; }
    }
  });
  // ۳) قوانین ارجاع مرده: موضوع/دسته به شناسه قدیمی اشاره می‌کند.
  var beforeRules = routingRules.length;
  routingRules = routingRules.filter(function (r) {
    if (r.subjectKind === 'category' && OLD_IDS.indexOf(r.subjectId) >= 0) return false;
    if (r.subjectKind === 'topic' && OLD_IDS.some(function (o) { return (r.subjectId || '').indexOf(o + '-') === 0; })) return false;
    return true;
  });
  if (routingRules.length !== beforeRules) changed = true;
  if (changed) { saveColl(KEY_TCAT, ticketCats); saveColl(KEY_TKT, tickets); saveColl(KEY_RRULE, routingRules); }
  return changed;
}
try {
  if (!localStorage.getItem('kb-seed-mig-v2.35-cats')) {
    migrateTicketCatsV235();
    localStorage.setItem('kb-seed-mig-v2.35-cats', '1');
  }
} catch (e) {}""")

# ============ ۱-ج) تیکت‌های میزیتو/افزایش منابع با شناسه قدیمی tc-net ============
# دو جای ساخت تیکت (راه‌اندازی سرور + درخواست افزایش منابع) — هر دو tc-network می‌شوند.
_p = ROOT / 'work/template-v2.html'
_t = _p.read_text(encoding='utf-8')
_old_mz = "categoryId: 'tc-net', priority: 'high', status: 'open' });"
if "categoryId: 'tc-network', priority: 'high', status: 'open' }); /*v2.35-CATS: tc-net -> tc-network*/" in _t:
    print('skip work/template-v2.html: mizito/resreq already v2.35')
elif _t.count(_old_mz) != 2:
    print(f"FAIL work/template-v2.html: mizito anchor count={_t.count(_old_mz)} (want 2)")
    sys.exit(1)
else:
    _p.write_text(_t.replace(_old_mz, "categoryId: 'tc-network', priority: 'high', status: 'open' }); /*v2.35-CATS: tc-net -> tc-network*/"), encoding='utf-8')
    print('OK work/template-v2.html: mizito + resreq tickets tc-net -> tc-network (2x)')
    n += 1

# ============ ۱-د) Go: fallback تریاژ AI (ai.go) ============
n += rep('work/ai.go',
'''		for id, name := range map[string]string{
			"tc-hw": "سخت‌افزار", "tc-sw": "نرم‌افزار", "tc-net": "شبکه",
			"tc-sys": "سامانه‌های شهرداری", "tc-acc": "دسترسی", "tc-sec": "امنیت",
		} {''',
'''		// v2.35-CATS: fallback تریاژ با ۹ دسته سامانه قدیمی (فقط وقتی state هیچ دسته‌ای ندارد).
		for id, name := range map[string]string{
			"tc-internet": "اینترنت", "tc-saman": "سامان شهر", "tc-hardware": "سخت افزار",
			"tc-network": "شبکه", "tc-software": "نرم افزار", "tc-timecard": "کارت ساعت",
			"tc-training": "آموزش", "tc-suggest": "نظام پیشنهادات", "tc-sibna": "سیبنا",
		} {''')

# ============ بامپ نسخه 2.34 -> 2.35 (مدل patch_v234.py) ============
n += rep('work/template-v2.html', '<div class="side-ver">v2.34 • شبکه‌ای</div>', '<div class="side-ver">v2.35 • شبکه‌ای</div>')
n += rep('work/template-v2.html', 'شهرداری اراک — v2.34 • <span id="footStats">', 'شهرداری اراک — v2.35 • <span id="footStats">')
n += rep('work/template-v2.html', "const APP_VERSION = '2.34'; /*v2.34*/", "const APP_VERSION = '2.35'; /*v2.35*/")
n += rep('work/main.go', 'const appVersion = "2.34" /*v2.34*/', 'const appVersion = "2.35" /*v2.35*/')
n += rep('work/webserver_v221_test.go', 'if got.AppVersion != "2.34" { // v2.34: version bump', 'if got.AppVersion != "2.35" { // v2.35: version bump')
n += rep('work/webserver_v221_test.go', 't.Fatalf("health appVersion: want 2.34, got %q", got.AppVersion)', 't.Fatalf("health appVersion: want 2.35, got %q", got.AppVersion)')
n += rep('build_v2.py', "assert 'v2.34 • شبکه‌ای' in tpl  # v2.34", "assert 'v2.35 • شبکه‌ای' in tpl  # v2.35")
n += rep('build_v2.py', '''assert "const APP_VERSION = '2.34';" in tpl  # v2.34''', '''assert "const APP_VERSION = '2.35';" in tpl  # v2.35''')

print(f'PART1 replacements: {n} (marker v2.35-CATS)')

# ============ ۲) فیلتر درخواست‌کننده جستجوشونده (کمبوباکس سفارشی) ============
# --- الف) HTML: سلکت -> کمبوباکس (ورودی متنی + لیست بازشونده) ---
n += rep('work/template-v2.html',
"          <select id=\"ticketRequesterSel\"></select>",
"""          <span class="combo" id="ticketRequesterCombo"><input type="text" id="ticketRequesterInput" placeholder="همه درخواست‌کننده‌ها" autocomplete="off" spellcheck="false"><div class="combo-list" id="ticketRequesterList" role="listbox" style="display:none"></div></span> <!--v2.35-REQFILTER: کمبوباکس جستجوشونده درخواست‌کننده — فقط فیلتر فهرست تیکت (نه فرم ثبت، نه فیلد سرور)-->""")

# --- ب) CSS: هماهنگ با هر دو تم (var(--*))، هم‌اندازه سلکت‌های نوار ابزار ---
n += rep('work/template-v2.html',
".toolbar select { font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); max-width: 220px; } /*UI-OVERHAUL-v1 */",
""".toolbar select { font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); max-width: 220px; } /*UI-OVERHAUL-v1 */
/* v2.35-REQFILTER: کمبوباکس جستجوشونده درخواست‌کننده — هماهنگ با هر دو تم (var(--*))، هم‌اندازه سلکت‌های نوار ابزار. */
.toolbar .combo { position: relative; display: inline-block; }
.toolbar .combo input { font-family: inherit; font-size: 14px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); width: 180px; max-width: 220px; }
.toolbar .combo input:focus { outline: none; border-color: var(--blue); }
.combo-list { position: absolute; top: calc(100% + 4px); right: 0; min-width: 100%; max-width: 320px; max-height: 240px; overflow: auto; background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg); z-index: 1000; }
.combo-item { padding: 6px 10px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.combo-item:hover, .combo-item.active { background: var(--accent); color: #fff; }
.combo-item.more { cursor: default; color: var(--muted); font-size: 12px; }""")

# --- ج) توابع کمبوباکس (پیش از renderTickets) ---
n += rep('work/template-v2.html',
"""// رندر تیکت‌ها.
// Renders the tickets.
function renderTickets() {""",
"""// v2.35-REQFILTER: کمبوباکس جستجوشونده درخواست‌کننده — فیلتر زنده با نرمال‌سازی (ی/ک، نیم‌فاصله، ارقام)، انتخاب با کلیک/کیبورد، «همه درخواست‌کننده‌ها» = پاک‌کردن فیلتر؛ مقدار داخلی همان ticketRequesterFilter (requesterId) می‌ماند.
// Searchable requester combo for the ticket list filter: live filtering with normalization, click/keyboard selection, "all" clears the filter; the internal value stays ticketRequesterFilter.
let _rqComboItems = []; let _rqComboActive = -1;
function rqComboItems() { return users.map(function (u) { return { id: u.id, name: userFullName(u) }; }); }
// رندر کمبوباکس درخواست‌کننده: فهرست کامل تازه می‌شود؛ متن تایپ‌شده موقع فوکوس دست نمی‌خورد.
function renderRequesterCombo() {
  const inp = document.getElementById('ticketRequesterInput'); if (!inp) return;
  _rqComboItems = rqComboItems();
  if (document.activeElement !== inp) { const sel = _rqComboItems.find(function (x) { return x.id === ticketRequesterFilter; }); inp.value = sel ? sel.name : ''; }
  rqComboRenderList();
}
function rqComboRenderList() {
  const list = document.getElementById('ticketRequesterList'); const inp = document.getElementById('ticketRequesterInput'); if (!list || !inp) return;
  const q = norm(inp.value || '');
  let items = _rqComboItems.filter(function (x) { return !q || norm(x.name).indexOf(q) >= 0 || norm(x.id).indexOf(q) >= 0; });
  const total = items.length; items = items.slice(0, 50);
  let html = '<div class="combo-item' + (_rqComboActive === 0 ? ' active' : '') + '" data-id="">همه درخواست‌کننده‌ها</div>';
  html += items.map(function (x, i) { return '<div class="combo-item' + (i + 1 === _rqComboActive ? ' active' : '') + '" data-id="' + esc(x.id) + '">' + esc(x.name) + '</div>'; }).join('');
  if (total > 50) html += '<div class="combo-item more">«' + total + '» نتیجه — دقیق‌تر جستجو کنید</div>';
  if (!items.length && q) html += '<div class="combo-item more">موردی پیدا نشد</div>';
  list.innerHTML = html;
  list.style.display = (list.dataset.open === '1') ? '' : 'none';
}
function rqComboOpen() { const list = document.getElementById('ticketRequesterList'); if (!list) return; list.dataset.open = '1'; _rqComboActive = -1; rqComboRenderList(); }
function rqComboClose() { const list = document.getElementById('ticketRequesterList'); if (!list) return; list.dataset.open = ''; list.style.display = 'none'; renderRequesterCombo(); }
function rqComboSelect(id) {
  ticketRequesterFilter = id || '';
  const inp = document.getElementById('ticketRequesterInput');
  if (inp) { const sel = _rqComboItems.find(function (x) { return x.id === id; }); inp.value = sel ? sel.name : ''; }
  rqComboClose(); renderTicketList();
}
function initRequesterCombo() {
  const inp = document.getElementById('ticketRequesterInput'); const list = document.getElementById('ticketRequesterList'); if (!inp || !list || inp.dataset.rqInit) return; inp.dataset.rqInit = '1';
  inp.addEventListener('focus', function () { rqComboOpen(); });
  inp.addEventListener('input', function () { _rqComboActive = -1; if (list.dataset.open !== '1') rqComboOpen(); else rqComboRenderList(); });
  inp.addEventListener('keydown', function (ev) {
    const items = Array.prototype.slice.call(list.querySelectorAll('.combo-item[data-id]'));
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (list.dataset.open !== '1') rqComboOpen(); _rqComboActive = Math.min(_rqComboActive + 1, items.length - 1); rqComboRenderList(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); _rqComboActive = Math.max(_rqComboActive - 1, 0); rqComboRenderList(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); const el = (_rqComboActive >= 0 ? items[_rqComboActive] : null) || items.filter(function (x) { return x.dataset.id; })[0]; if (el) rqComboSelect(el.dataset.id); }
    else if (ev.key === 'Escape') { ev.preventDefault(); rqComboClose(); }
  });
  list.addEventListener('mousedown', function (ev) { const it = ev.target.closest ? ev.target.closest('.combo-item[data-id]') : null; if (it) { ev.preventDefault(); rqComboSelect(it.dataset.id); } });
  document.addEventListener('click', function (ev) { const combo = document.getElementById('ticketRequesterCombo'); if (combo && ev.target && !combo.contains(ev.target)) rqComboClose(); });
}
// رندر تیکت‌ها.
// Renders the tickets.
function renderTickets() {""")

# --- د) renderTickets: بازسازی سلکت قدیمی -> رندر کمبوباکس ---
n += rep('work/template-v2.html',
"""  const rqF = document.getElementById('ticketRequesterSel');
  if (rqF) rqF.innerHTML = '<option value="">همه درخواست‌کننده‌ها</option>' + users.map(u => '<option value="' + esc(u.id) + '"' + (ticketRequesterFilter === u.id ? ' selected' : '') + '>' + esc(userFullName(u)) + '</option>').join(''); /*v2.33-MGMT*/""",
"""  renderRequesterCombo(); initRequesterCombo(); /*v2.35-REQFILTER: کمبوباکس جستجوشونده به‌جای سلکت*/""")

# --- ه) listener قدیمی change روی سلکت حذف‌شده -> کامنت ---
n += rep('work/template-v2.html',
"  document.getElementById('ticketRequesterSel').addEventListener('change', ev => { ticketRequesterFilter = ev.target.value; renderTicketList(); }); /*v2.33-MGMT*/",
"  /*v2.35-REQFILTER: فیلتر درخواست‌کننده حالا کمبوباکس است — listenerها در initRequesterCombo() وصل می‌شوند. */")

print(f'PART2 replacements: {n} (marker v2.35-REQFILTER)')

# ============ درایورها: دسته‌های قدیمی -> تازه ============
# --- check-v233.js ---
n += rep('driver/check-v233.js',
"check('V233-0b 9 categories with topics in the seed (tc-com/tc-edu/tc-req + tc-com-3)', built.indexOf('tc-com') >= 0 && built.indexOf('tc-edu') >= 0 && built.indexOf('tc-req') >= 0 && built.indexOf('tc-com-3') >= 0 && built.indexOf('کارت ساعت') >= 0, 'tc-com=' + built.indexOf('tc-com') + ' tc-com-3=' + built.indexOf('tc-com-3'));",
"check('V233-0b 9 categories with topics in the seed (tc-timecard/tc-training/tc-suggest/tc-sibna + tc-timecard-1)', built.indexOf('tc-timecard') >= 0 && built.indexOf('tc-training') >= 0 && built.indexOf('tc-suggest') >= 0 && built.indexOf('tc-sibna') >= 0 && built.indexOf('tc-timecard-1') >= 0 && built.indexOf('کارت ساعت') >= 0 && built.indexOf('سیبنا') >= 0, 'tc-timecard=' + built.indexOf('tc-timecard') + ' tc-sibna=' + built.indexOf('tc-sibna'));")
n += rep('driver/check-v233.js',
"  await ev(`(function(){ var c=document.getElementById('tCategory'); c.value='tc-com'; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);",
"  await ev(`(function(){ var c=document.getElementById('tCategory'); c.value='tc-timecard'; c.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);")
n += rep('driver/check-v233.js',
"  const form1 = await evj(`(function(){ var opts=[...document.getElementById('tTopic').options].map(o=>o.textContent); return JSON.stringify({n: opts.length, hasClock: opts.join(' ').indexOf('کارت ساعت') >= 0, hint: (document.getElementById('tRrHint')||{}).textContent||''}); })()`);\n  check('V233-12 category tc-com fills 3 topics incl. «کارت ساعت»', form1.n === 4 && form1.hasClock === true, JSON.stringify(form1));",
"  const form1 = await evj(`(function(){ var opts=[...document.getElementById('tTopic').options].map(o=>o.textContent); return JSON.stringify({n: opts.length, hasClock: opts.join(' ').indexOf('تعریف چهره') >= 0, hint: (document.getElementById('tRrHint')||{}).textContent||''}); })()`);\n  check('V233-12 category tc-timecard fills 2 topics incl. «تعریف چهره»', form1.n === 3 && form1.hasClock === true, JSON.stringify(form1));")
n += rep('driver/check-v233.js',
"  await ev(`(function(){ var rq=document.getElementById('tRequester'); rq.value='U-P023'; var t=document.getElementById('tTopic'); t.value='tc-com-3'; t.dispatchEvent(new Event('change', {bubbles:true})); updateTicketRrHint(); return 'ok'; })()`);",
"  await ev(`(function(){ var rq=document.getElementById('tRequester'); rq.value='U-P023'; var t=document.getElementById('tTopic'); t.value='tc-timecard-1'; t.dispatchEvent(new Event('change', {bubbles:true})); updateTicketRrHint(); return 'ok'; })()`);")
n += rep('driver/check-v233.js',
"  // Topic owner: کارت ساعت -> بهروز کریمی (roster op 2442925281).\n  // Pool منطقه ۲: نیما عسگری + بهروز کریمی. Rule: موضوع tc-edu-1 -> pool-r2.",
"  // Topic owner: کارت ساعت -> بهروز کریمی (roster op 2442925281).\n  // Pool منطقه ۲: نیما عسگری + بهروز کریمی. Rule: موضوع tc-training-1 -> pool-r2.")
n += rep('driver/check-v233.js',
"    var cat = ticketCatById('tc-com');\n    var tp = cat.topics.find(function(x){ return x.id === 'tc-com-3'; });",
"    var cat = ticketCatById('tc-timecard');\n    var tp = cat.topics.find(function(x){ return x.id === 'tc-timecard-1'; });")
n += rep('driver/check-v233.js',
"    routingRules.push({ id: 'RR-TEST-1', subjectKind: 'topic', subjectId: 'tc-edu-1', destKind: 'pool', destId: 'pool-r2' });",
"    routingRules.push({ id: 'RR-TEST-1', subjectKind: 'topic', subjectId: 'tc-training-1', destKind: 'pool', destId: 'pool-r2' });")
n += rep('driver/check-v233.js',
"  const rOwner = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-com', topicId: 'tc-com-3' }, false); return JSON.stringify(r); })()`);",
"  const rOwner = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-timecard', topicId: 'tc-timecard-1' }, false); return JSON.stringify(r); })()`);")
n += rep('driver/check-v233.js',
"  const rRule = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-edu', topicId: 'tc-edu-1' }, false); return JSON.stringify(r); })()`);\n  check('V233-16 general rule wins: tc-edu-1 -> pool-r2 member (قانون ارجاع)',",
"  const rRule = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-training', topicId: 'tc-training-1' }, false); return JSON.stringify(r); })()`);\n  check('V233-16 general rule wins: tc-training-1 -> pool-r2 member (قانون ارجاع)',")
n += rep('driver/check-v233.js',
"  const rLoc = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-req', requesterId: 'U-P023' }, false); return JSON.stringify(r); })()`);",
"  const rLoc = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest', requesterId: 'U-P023' }, false); return JSON.stringify(r); })()`);")
n += rep('driver/check-v233.js',
"  const rQueue = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-req' }, false); return JSON.stringify(r); })()`);",
"  const rQueue = await evj(`(function(){ var r = routeTicketFor({ categoryId: 'tc-suggest' }, false); return JSON.stringify(r); })()`);")
n += rep('driver/check-v233.js',
"    var c = document.getElementById('tCategory'); c.value = 'tc-com'; c.dispatchEvent(new Event('change', {bubbles:true}));\n    var t = document.getElementById('tTopic'); t.value = 'tc-com-3';",
"    var c = document.getElementById('tCategory'); c.value = 'tc-timecard'; c.dispatchEvent(new Event('change', {bubbles:true}));\n    var t = document.getElementById('tTopic'); t.value = 'tc-timecard-1';")
n += rep('driver/check-v233.js',
"  check('V233-21 saveTicket: topic + owner assignee + routing log on the ticket', created && created.topicId === 'tc-com-3' && created.assigneeId === '2442925281' && created.log >= 1 && (created.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(created));",
"  check('V233-21 saveTicket: topic + owner assignee + routing log on the ticket', created && created.topicId === 'tc-timecard-1' && created.assigneeId === '2442925281' && created.log >= 1 && (created.how || '').indexOf('مالک موضوع') >= 0, JSON.stringify(created));")
n += rep('driver/check-v233.js',
"  check('V233-22 ticket detail shows topic + routing log (مالک موضوع -> بهروز کریمی)', det.txt.indexOf('کارت ساعت') >= 0 && det.txt.indexOf('مالک موضوع') >= 0 && det.txt.indexOf('بهروز کریمی') >= 0 && det.topicSel === 'tc-com-3', JSON.stringify({ topicSel: det.topicSel, hasLog: det.txt.indexOf('مالک موضوع') >= 0 }));",
"  check('V233-22 ticket detail shows topic + routing log (مالک موضوع -> بهروز کریمی)', det.txt.indexOf('کارت ساعت') >= 0 && det.txt.indexOf('مالک موضوع') >= 0 && det.txt.indexOf('بهروز کریمی') >= 0 && det.topicSel === 'tc-timecard-1', JSON.stringify({ topicSel: det.topicSel, hasLog: det.txt.indexOf('مالک موضوع') >= 0 }));")
n += rep('driver/check-v233.js',
"    var other = { id: 'T-V233-DUP', code: 'T-V233-DUP', title: 'تست v233 کارت ساعت (تکراری)', desc: 'تکراری', type: 'incident', categoryId: 'tc-com', topicId: 'tc-com-3', priority: 'medium', status: 'new', requesterId: 'U-P023', assigneeId: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [{ text: 'پیام تکراری' }], history: [{ text: 'تاریخچه تکراری' }], routingLog: [] };",
"    var other = { id: 'T-V233-DUP', code: 'T-V233-DUP', title: 'تست v233 کارت ساعت (تکراری)', desc: 'تکراری', type: 'incident', categoryId: 'tc-timecard', topicId: 'tc-timecard-1', priority: 'medium', status: 'new', requesterId: 'U-P023', assigneeId: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [{ text: 'پیام تکراری' }], history: [{ text: 'تاریخچه تکراری' }], routingLog: [] };")
n += rep('driver/check-v233.js',
"    document.getElementById('simCat').value = 'tc-com';\n    document.getElementById('simCat').dispatchEvent(new Event('change', {bubbles:true}));\n    document.getElementById('simTopic').value = 'tc-com-3';",
"    document.getElementById('simCat').value = 'tc-timecard';\n    document.getElementById('simCat').dispatchEvent(new Event('change', {bubbles:true}));\n    document.getElementById('simTopic').value = 'tc-timecard-1';")
n += rep('driver/check-v233.js',
"  await ev(`(function(){ openCatEditor('tc-com'); return 'ok'; })()`);",
"  await ev(`(function(){ openCatEditor('tc-timecard'); return 'ok'; })()`);")
n += rep('driver/check-v233.js',
"    var row = document.querySelector('.cat-topic-row[data-tid=\"tc-com-3\"]');",
"    var row = document.querySelector('.cat-topic-row[data-tid=\"tc-timecard-1\"]');")
n += rep('driver/check-v233.js',
"  check('V233-32 category editor: deleting a topic with tickets is refused (row stays)', catEd.rows === 3 && catEd.hasBtn === true && catEdAfter.rows === 3 && catEdAfter.toast.indexOf('نمی‌شود حذفش کرد') >= 0, JSON.stringify({ before: catEd, after: catEdAfter }));",
"  check('V233-32 category editor: deleting a topic with tickets is refused (row stays)', catEd.rows === 2 && catEd.hasBtn === true && catEdAfter.rows === 2 && catEdAfter.toast.indexOf('نمی‌شود حذفش کرد') >= 0, JSON.stringify({ before: catEd, after: catEdAfter }));")

# --- check-v25.js ---
n += rep('driver/check-v25.js',
"  check('V25-16 pilot ticket T-P01 present (tc-hw/high)', t0.id === 'T-P01' && t0.code === 'T-1405-0001', JSON.stringify(t0));",
"  check('V25-16 pilot ticket T-P01 present (tc-hardware/high)', t0.id === 'T-P01' && t0.code === 'T-1405-0001', JSON.stringify(t0));")
n += rep('driver/check-v25.js',
"    return r.hasApply && r.txt.indexOf('سخت‌افزار') >= 0;",
"    return r.hasApply && r.txt.indexOf('سخت افزار') >= 0;")
n += rep('driver/check-v25.js',
"  check('V25-18 triage suggests سخت‌افزار with an apply button', tri, 'see v25-console.log');",
"  check('V25-18 triage suggests سخت افزار with an apply button', tri, 'see v25-console.log');")
n += rep('driver/check-v25.js',
"  check('V25-19 apply triage: ticket priority becomes medium (mock: no فوری), category stays tc-hw', t1.cat === 'tc-hw' && t1.prio === 'medium', JSON.stringify(t1));",
"  check('V25-19 apply triage: ticket priority becomes medium (mock: no فوری), category stays tc-hardware', t1.cat === 'tc-hardware' && t1.prio === 'medium', JSON.stringify(t1));")

# --- check-unified.js / check-v2.js / check-scale.js / check-org.js ---
n += rep('driver/check-unified.js',
"    document.getElementById('tCategory').value = 'tc-hw';",
"    document.getElementById('tCategory').value = 'tc-hardware';")
n += rep('driver/check-unified.js',
"      document.getElementById('tCategory').value = 'tc-net';",
"      document.getElementById('tCategory').value = 'tc-network';")
n += rep('driver/check-v2.js', "categoryId: 'tc-sw'", "categoryId: 'tc-software'")
n += rep('driver/check-scale.js', "categoryId: 'tc-sw'", "categoryId: 'tc-software'")
n += rep('driver/check-org.js',
"      document.getElementById('tCategory').value = 'tc-sw'; /* tc-hw (default) requires a linked asset */",
"      document.getElementById('tCategory').value = 'tc-software'; /* tc-hardware (default) requires a linked asset */")

# --- check-v225.js / check-v227.js (ghost ticket) ---
for _f in ('driver/check-v225.js', 'driver/check-v227.js'):
    n += rep(_f, "categoryId: 'tc-net'", "categoryId: 'tc-network'")
# --- check-v228.js / check-v229.js ---
for _f in ('driver/check-v228.js', 'driver/check-v229.js'):
    n += rep(_f, "      document.getElementById('tCategory').value = 'tc-net';",
              "      document.getElementById('tCategory').value = 'tc-network';")
# --- qa-audit-v227.js / role-debug-v233.js ---
n += rep('driver/qa-audit-v227.js',
"    await filterTest('tickets', 'ticketCatSel', 'tc-hw', 'tickets: category filter');",
"    await filterTest('tickets', 'ticketCatSel', 'tc-hardware', 'tickets: category filter');")
n += rep('driver/role-debug-v233.js',
"categoryId: 'tc-net', requesterId: 'U-P002'",
"categoryId: 'tc-network', requesterId: 'U-P002'")

# --- درایورها: فقط مقدارهای نسخه در خط‌های check( (مدل v2.34) ---
LITS = [
    ("'v2.34 • شبکه‌ای'", "'v2.35 • شبکه‌ای'"),
    ('"v2.34 • شبکه‌ای"', '"v2.35 • شبکه‌ای"'),
    ('APP_VERSION="2.34"', 'APP_VERSION="2.35"'),
    ("APP_VERSION='2.34'", "APP_VERSION='2.35'"),
    ("'v2.34'", "'v2.35'"),
    ('"v2.34"', '"v2.35"'),
    ("'2.34'", "'2.35'"),
    ('"2.34"', '"2.35"'),
]
changed = 0
for f in sorted((ROOT / 'driver').glob('check-v*.js')):
    lines = f.read_text(encoding='utf-8').splitlines(keepends=True)
    out = []
    for ln in lines:
        if 'check(' in ln and '2.34' in ln:
            new = ln
            for a, b in LITS:
                new = new.replace(a, b)
            if new != ln:
                changed += 1
            out.append(new)
        else:
            out.append(ln)
    f.write_text(''.join(out), encoding='utf-8')
print(f'driver assert lines changed: {changed}')

# --- ثبت بخش v235 در باتری ---
n += rep('run-v2.sh',
'''  TIMEOUT=1500 run_driver v234 check-v234.js "$DRIVER/profile-v234" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''',
'''  TIMEOUT=1500 run_driver v234 check-v234.js "$DRIVER/profile-v234" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.35: ticket categories = legacy system structure (9 cats / 52 topics,
  # راه ب) + migration of old tickets, searchable requester combo in the
  # ticket list. Fresh server; the driver mutates routing fixtures and
  # stages old-category data for the migration test, so it must NOT share
  # v234's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v235 check-v235.js "$DRIVER/profile-v235" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi''')
n += rep('driver/run-section.sh',
'''    v234)       echo "check-v234.js profile-v234 1500 0" ;;''',
'''    v234)       echo "check-v234.js profile-v234 1500 0" ;;
    v235)       echo "check-v235.js profile-v235 1500 0" ;;''')

print(f'TOTAL replacements: {n} + drivers {changed} (marker v2.35)')
