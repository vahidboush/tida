#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.39 fix2 (v2.39-SKINS) — پوسته‌های چیدمان در قالب:
CSS پوسته‌ها + رکورد skinPrefs کلاینت (V2_REC_COLLS + نگاشت state + مرج + KEY + let)
+ هلپرها (normalizeSkinPref/skinPrefId/skinGet/skinSet/applySkin) + صدای applySkin در
applyAppearance + سلکت پوسته در بخش «ظاهر» + کلاس tk-adv و دکمه پیشرفته در تولبار تیکت
+ بایندینگ جمع/باز خلاصه‌های تیکت.
Idempotent + fail-loud. لنگرها خط کامل‌اند (درس fix1: پیشوند خط کامنت ترازشده را جابه‌جا می‌کند).
"""
import re
import sys
from pathlib import Path

W = Path(__file__).resolve().parent

def rep(path, old, new, count, tag):
    """جایگذاری لفظی لنگرمحور؛ اگر new از قبل در متن باشد SKIP (idempotent)."""
    t = Path(path).read_text(encoding='utf-8')
    if new in t:
        print(f'SKIP {tag}: already applied')
        return 0
    n = t.count(old)
    if n != count:
        print(f'FAIL {tag}: anchor count={n} want={count} in {path}')
        sys.exit(1)
    Path(path).write_text(t.replace(old, new, count), encoding='utf-8')
    print(f'OK {tag}')
    return 1

def rep_re(path, pattern, repl, count, tag):
    """جایگذاری regex لنگرمحور (برای خط‌هایی با کامنت ZWNJ/تراز — لنگر متن کامل خط را می‌گیرد)."""
    t = Path(path).read_text(encoding='utf-8')
    if repl in t:
        print(f'SKIP {tag}: already applied')
        return 0
    ms = list(re.finditer(pattern, t, re.M))
    if len(ms) != count:
        print(f'FAIL {tag}: pattern matches={len(ms)} want={count} in {path}')
        sys.exit(1)
    Path(path).write_text(re.sub(pattern, lambda m: m.group(0) + repl, t, count=count, flags=re.M), encoding='utf-8')
    print(f'OK {tag}')
    return 1

TPL = W / 'template-v2.html'
total = 0

# 1) CSS پوسته‌ها — بعد از مدیاکوئری داشبورد (خط ۱۸۷)
CSS = '''
/* v2.39-SKINS: پوسته‌های چیدمان — کلاسیک پیش‌فرض است؛ بقیه با html[data-skin] */
#ticketAdvBtn{display:none}
html[data-skin="compact"] #homeWidgets.dash-widgets{gap:6px}
html[data-skin="compact"] .dash-widget{padding:6px 8px}
html[data-skin="compact"] .live-attn{padding:6px 10px;margin:4px 0;font-size:13px}
html[data-skin="compact"] .live-grid{gap:6px}
html[data-skin="compact"] .live-card{padding:6px 8px}
html[data-skin="compact"] #liveBox .live-box{padding:8px 10px}
html[data-skin="tickets"] #view-tickets .toolbar{flex-wrap:nowrap}
html[data-skin="tickets"] #view-tickets .toolbar input[type=search]{flex:1 1 140px}
html[data-skin="tickets"] #view-tickets .toolbar .tk-adv{display:none}
html[data-skin="tickets"] #view-tickets .toolbar.show-adv .tk-adv{display:inline-block}
html[data-skin="tickets"] #ticketAdvBtn{display:inline-block}
html[data-skin="tickets"] #view-tickets .ticket-top-row .box .box-header{cursor:pointer}
html[data-skin="tickets"] #view-tickets .ticket-top-row .box .box-header::after{content:'▾';margin-inline-start:auto}
html[data-skin="tickets"] #view-tickets .ticket-top-row .box.collapsed .box-header::after{content:'▸'}
html[data-skin="tickets"] #view-tickets .ticket-top-row .box.collapsed .box-body{display:none}
html[data-skin="tickets"] #view-tickets #ticketList{overflow:visible}
html[data-skin="side"] #view-settings{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}
html[data-skin="side"] #view-settings .mgmt-head{flex:1 1 100%}
html[data-skin="side"] #view-settings #settingsCards{flex:0 0 260px;display:flex;flex-direction:column;gap:6px;position:sticky;top:8px;max-height:calc(100vh - 16px);overflow:auto}
html[data-skin="side"] #view-settings #settingsCards .set-card{padding:8px 10px}
html[data-skin="side"] #view-settings #settingsCards .set-card .set-d{display:none}
html[data-skin="side"] #view-settings #adminSettings{flex:1 1 0;min-width:0}'''
total += rep(TPL,
    '@media (max-width: 900px) { .dash-widgets { grid-template-columns: 1fr; } }',
    '@media (max-width: 900px) { .dash-widgets { grid-template-columns: 1fr; } }' + CSS,
    1, 'template CSS skins')

# 2) V2_REC_COLLS — skinPrefs کنار dashPrefs
total += rep(TPL,
    "'topoPrefs','dashPrefs'];",
    "'topoPrefs','dashPrefs','skinPrefs'];",
    1, 'template V2_REC_COLLS skinPrefs')

# 3) نگاشت state — خط کامل dashPrefs + کامنت‌ها (regex؛ ZWNJ در کامنت است)
total += rep_re(TPL,
    r"^  dashPrefs: +\{ get: function \(\) \{ return dashPrefs; \}, +set: function \(v\) \{ dashPrefs = \(v \|\| \[\]\)\.map\(normalizeDashPref\); \} \},.*$",
    "\n  skinPrefs:       { get: function () { return skinPrefs; },     set: function (v) { skinPrefs = (v || []).map(normalizeSkinPref); } }, /*v2.39-SKINS: پوسته چیدمان هر کاربر*/",
    1, 'template state map skinPrefs')

# 4) مرج whole-state — بلوک ۴ خطی dashPrefs
total += rep(TPL,
    "    if (Array.isArray(st.dashPrefs)) { /*v2.38-DASHWIDGETS*/\n      if (st.dashPrefs.length) dashPrefs = st.dashPrefs.map(normalizeDashPref);\n      else if (st.cleared && st.cleared.dashPrefs && (!_seenClr.dashPrefs || st.cleared.dashPrefs > _seenClr.dashPrefs)) dashPrefs = [];\n    }",
    "    if (Array.isArray(st.dashPrefs)) { /*v2.38-DASHWIDGETS*/\n      if (st.dashPrefs.length) dashPrefs = st.dashPrefs.map(normalizeDashPref);\n      else if (st.cleared && st.cleared.dashPrefs && (!_seenClr.dashPrefs || st.cleared.dashPrefs > _seenClr.dashPrefs)) dashPrefs = [];\n    }\n    if (Array.isArray(st.skinPrefs)) { /*v2.39-SKINS*/\n      if (st.skinPrefs.length) skinPrefs = st.skinPrefs.map(normalizeSkinPref);\n      else if (st.cleared && st.cleared.skinPrefs && (!_seenClr.skinPrefs || st.cleared.skinPrefs > _seenClr.skinPrefs)) skinPrefs = [];\n    }",
    1, 'template merge skinPrefs')

# 5) KEY_SKINPREF — بعد از KEY_DASHPREF
total += rep(TPL,
    "const KEY_DASHPREF = 'kb-dash-prefs-v1'; /*v2.38-DASHWIDGETS*/",
    "const KEY_DASHPREF = 'kb-dash-prefs-v1'; /*v2.38-DASHWIDGETS*/\nconst KEY_SKINPREF = 'kb-skin-prefs-v1'; /*v2.39-SKINS*/",
    1, 'template KEY_SKINPREF')

# 6) let skinPrefs — بعد از let dashPrefs (کامنت ZWNJ دارد — با \u200c)
total += rep(TPL,
    "let dashPrefs = loadColl(KEY_DASHPREF, []).map(normalizeDashPref); /*v2.38-DASHWIDGETS: چیدمان ویجت\u200cهای داشبورد هر کاربر*/",
    "let dashPrefs = loadColl(KEY_DASHPREF, []).map(normalizeDashPref); /*v2.38-DASHWIDGETS: چیدمان ویجت\u200cهای داشبورد هر کاربر*/\nlet skinPrefs = loadColl(KEY_SKINPREF, []).map(normalizeSkinPref); /*v2.39-SKINS: پوسته چیدمان هر کاربر*/",
    1, 'template let skinPrefs')

# 7) هلپرهای پوسته — پیش از کامنت «اعمال چیدمان روی داشبورد»
HELPERS = '''// پوسته‌های چیدمان (v2.39-SKINS): کلاسیک پیش‌فرض؛ مقدار per-user روی سرور.
// Layout skins: classic is the default; the value is per-user on the server.
var SKIN_IDS = ['classic', 'compact', 'tickets', 'side']; /*v2.39-SKINS*/
var __v2SkinSummaryInit = false; /*v2.39-SKINS: خلاصه‌های تیکت فقط یک بار (اولین ورود به پوسته تیکت‌ها) خودکار جمع می‌شوند*/
function normalizeSkinPref(p) { /* v2.39-SKINS */
  p = p || {};
  var skin = String(p.skin || '').trim();
  if (SKIN_IDS.indexOf(skin) < 0) skin = 'classic';
  return { id: String(p.id || '').trim(), skin: skin };
}
// شناسه رکورد پوسته این کاربر (سرپرست accountId ندارد — رکورد ثابت supervisor).
// This user's skin record id (supervisor has no accountId — fixed record).
function skinPrefId() { /* v2.39-SKINS */
  return 'skinpref:' + (admin.accountId || (admin.level === 'sup' ? 'supervisor' : ''));
}
// پوسته این کاربر؛ وگرنه کلاسیک.
// This user's skin; else classic.
function skinGet() { /* v2.39-SKINS */
  var list = (typeof skinPrefs !== 'undefined' ? skinPrefs : []);
  var rec = list.find(function (p) { return p.id === skinPrefId(); });
  return (rec && rec.skin) ? rec.skin : 'classic';
}
// ذخیره پوسته این کاربر روی سرور و اعمالش.
// Saves this user's skin on the server and applies it.
function skinSet(skin) { /* v2.39-SKINS */
  if (SKIN_IDS.indexOf(skin) < 0) skin = 'classic';
  var id = skinPrefId(), list = (typeof skinPrefs !== 'undefined' ? skinPrefs : []);
  var ex = list.find(function (p) { return p.id === id; });
  if (ex) ex.skin = skin; else if (typeof skinPrefs !== 'undefined') skinPrefs.push(normalizeSkinPref({ id: id, skin: skin }));
  if (typeof store !== 'undefined' && store.save) store.save();
  applySkin();
}
// جمع‌کردن هر دو باکس خلاصه تیکت (منطقه/سازمان + وضعیت).
// Collapses both ticket summary boxes (region/org + status).
function collapseTicketSummaries() { /* v2.39-SKINS */
  document.querySelectorAll('#view-tickets .ticket-top-row .box').forEach(function (b) { b.classList.add('collapsed'); });
}
// اعمال پوسته روی <html data-skin> (کلاسیک = مقدار پیش‌فرض، بدون تغییر چیدمان).
// Applies the skin on <html data-skin> (classic = the default, no layout change).
function applySkin() { /* v2.39-SKINS */
  var skin = skinGet();
  document.documentElement.setAttribute('data-skin', skin);
  if (skin === 'tickets' && !__v2SkinSummaryInit) { __v2SkinSummaryInit = true; collapseTicketSummaries(); }
}
'''
total += rep(TPL,
    '// اعمال چیدمان روی داشبورد: ترتیب DOM + پنهان‌کردن ویجت‌های بیرون + پیام خالی + پنهان‌سازی role-sw.',
    HELPERS + '// اعمال چیدمان روی داشبورد: ترتیب DOM + پنهان‌کردن ویجت‌های بیرون + پیام خالی + پنهان‌سازی role-sw.',
    1, 'template skin helpers')

# 8) applySkin در انتهای applyAppearance (پیش از applyTheme)
total += rep(TPL,
    "  applyTheme();\n}\nfunction renderAppearanceSettings() {",
    "  applySkin(); /*v2.39-SKINS*/\n  applyTheme();\n}\nfunction renderAppearanceSettings() {",
    1, 'template applySkin in applyAppearance')

# 9) سلکت پوسته در بخش «ظاهر» — بعد از ردیف رنگ پس‌زمینه
total += rep(TPL,
    "    + '<label>رنگ پس‌زمینه' + sel('apBg', [['white', 'سفید'], ['cream', 'کرم'], ['gray', 'خاکستری ملایم']], a.bg) + '<span class=\"hint apbg-note\">فقط در تم روشن اثر دارد</span></label>' /* v2.29-U3-BG-DARK (audit U-3) */",
    "    + '<label>رنگ پس‌زمینه' + sel('apBg', [['white', 'سفید'], ['cream', 'کرم'], ['gray', 'خاکستری ملایم']], a.bg) + '<span class=\"hint apbg-note\">فقط در تم روشن اثر دارد</span></label>' /* v2.29-U3-BG-DARK (audit U-3) */\n    + '<label>پوسته چیدمان' + sel('apSkin', [['classic', 'کلاسیک'], ['compact', 'داشبورد جمع‌وجور'], ['tickets', 'تیکت‌ها زودتر'], ['side', 'تنظیمات کناری']], skinGet()) + '<span class=\"hint\">روی سرور و برای همین کاربر ذخیره می‌شود.</span></label>' /*v2.39-SKINS*/",
    1, 'template appearance skin select')

# 10) apSkin از بایندینگ عمومی read مستثنا + هندلر جدا
total += rep(TPL,
    "  box.querySelectorAll('select, input').forEach(el => el.addEventListener('change', read));",
    "  box.querySelectorAll('select, input').forEach(el => { if (el.id === 'apSkin') return; /*v2.39-SKINS: پوسته هندلر جدا دارد*/ el.addEventListener('change', read); });\n  const skinSel = document.getElementById('apSkin'); /*v2.39-SKINS*/\n  if (skinSel) skinSel.addEventListener('change', () => skinSet(skinSel.value));",
    1, 'template appearance skin binding')

# 11) تولبار تیکت — کلاس tk-adv روی کنترل‌های پیشرفته + دکمه «پیشرفته»
total += rep(TPL, '<select id="ticketPrioSel"></select>', '<select id="ticketPrioSel" class="tk-adv"></select>', 1, 'template toolbar prio tk-adv')
total += rep(TPL, '<select id="ticketCatSel"></select>', '<select id="ticketCatSel" class="tk-adv"></select>', 1, 'template toolbar cat tk-adv')
total += rep(TPL, '<button type="button" class="icon-btn" id="ticketCatPencil"', '<button type="button" class="icon-btn tk-adv" id="ticketCatPencil"', 1, 'template toolbar catPencil tk-adv')
total += rep(TPL, '<span class="combo" id="ticketRequesterCombo">', '<span class="combo tk-adv" id="ticketRequesterCombo">', 1, 'template toolbar requester tk-adv')
total += rep(TPL, '<input type="text" id="ticketDateFrom" title="از تاریخ" data-jalali readonly>', '<input type="text" id="ticketDateFrom" class="tk-adv" title="از تاریخ" data-jalali readonly>', 1, 'template toolbar dateFrom tk-adv')
total += rep(TPL, '<input type="text" id="ticketDateTo" title="تا تاریخ" data-jalali readonly>', '<input type="text" id="ticketDateTo" class="tk-adv" title="تا تاریخ" data-jalali readonly>', 1, 'template toolbar dateTo tk-adv')
total += rep(TPL,
    '<input type="text" id="ticketDateTo" class="tk-adv" title="تا تاریخ" data-jalali readonly>\n        </div>',
    '<input type="text" id="ticketDateTo" class="tk-adv" title="تا تاریخ" data-jalali readonly>\n          <button type="button" class="chip" id="ticketAdvBtn" title="نمایش فیلترهای پیشرفته">پیشرفته</button>\n        </div>',
    1, 'template toolbar AdvBtn')

# 12) بایندینگ‌ها — دکمه پیشرفته + کلیک هدر خلاصه‌ها (بعد از ticketViewTableBtn)
total += rep(TPL,
    "  document.getElementById('ticketViewTableBtn').onclick = () => { ticketViewMode = 'table'; renderTicketList(); };",
    "  document.getElementById('ticketViewTableBtn').onclick = () => { ticketViewMode = 'table'; renderTicketList(); };\n  document.getElementById('ticketAdvBtn').onclick = () => { /*v2.39-SKINS: باز/بسته فیلترهای پیشرفته تیکت*/ document.querySelector('#view-tickets .toolbar').classList.toggle('show-adv'); document.getElementById('ticketAdvBtn').classList.toggle('on'); };\n  document.querySelectorAll('#view-tickets .ticket-top-row .box .box-header').forEach(function (hd) { hd.addEventListener('click', function (ev) { if (document.documentElement.getAttribute('data-skin') !== 'tickets') return; if (ev.target.closest('button, a, select, input')) return; __v2SkinSummaryInit = true; hd.parentElement.classList.toggle('collapsed'); }); }); /*v2.39-SKINS: جمع/باز خلاصه‌های تیکت با کلیک روی هدر (فقط پوسته تیکت‌ها)*/",
    1, 'template ticket skin bindings')

print(f'fix2 done: {total} rep(s) applied')
