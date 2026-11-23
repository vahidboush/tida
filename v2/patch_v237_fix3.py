#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v237_fix3.py — v2.37 آیتم ۳ (RETURNS): رفع پرش 'conn' + دکمه برگشت به نمای قبلی.
لنگرمحور، idempotent، fail-loud. اجرا از ~/workspace/kb-app/v2:
  python3 patch_v237_fix3.py
"""
import sys

TPL = 'work/template-v2.html'
MARK = 'v2.37-RETURNS'


def rep(text, old, new, must=1):
    if new in text:
        print('SKIP (already applied): ' + old[:60])
        return text
    n = text.count(old)
    if n != must:
        print('FAIL: anchor found %d times (want %d): %r' % (n, must, old[:90]))
        sys.exit(1)
    return text.replace(old, new, 1)


def main():
    with open(TPL, encoding='utf-8') as f:
        t = f.read()

    # 1) باگ یک‌خطی: بخش سرور 'server' است نه 'conn' + ذخیره نمای مبدا.
    t = rep(t,
            "      document.getElementById('v2ServerDownChange').onclick = () => { showView('settings'); refreshAdminSettings(); showSettingsSection('conn'); }; /* v2.21-MGMT-PANEL */",
            "      document.getElementById('v2ServerDownChange').onclick = () => { settingsReturnView = view; showView('settings'); refreshAdminSettings(); showSettingsSection('server'); }; /* v2.37-RETURNS: بخش درست 'server' است نه 'conn' + ذخیره نمای مبدا برای برگشت */")

    # 2) openHeadAi: ذخیره نمای مبدا پیش از پرش به تنظیمات.
    t = rep(t,
            "function openHeadAi() {\n  if (aiAvailable()) { showView('ai'); return; }\n  const sb = document.getElementById('serverBtn');",
            "function openHeadAi() {\n  if (aiAvailable()) { showView('ai'); return; }\n  settingsReturnView = view; /*v2.37-RETURNS: ذخیره نمای مبدا برای دکمه برگشت*/\n  const sb = document.getElementById('serverBtn');")

    # 3) دکمه برگشت در سربرگ تنظیمات (پیش‌فرض پنهان).
    t = rep(t,
            "اتصال به سرور، هوش مصنوعی و ظاهر. تغییرها از همین‌جا اعمال می‌شوند.</p></div>",
            "اتصال به سرور، هوش مصنوعی و ظاهر. تغییرها از همین‌جا اعمال می‌شوند.</p><button class=\"btn ghost btn-sm\" id=\"settingsReturnBtn\" type=\"button\" style=\"display:none\">← بازگشت به نمای قبلی</button></div>")

    # 4) متغیر مبدا + نمایش/پنهان دکمه + سیم‌کشی — کنار showSettingsSection.
    t = rep(t,
            "function showSettingsSection(key) {",
            "// نمای مبدا برای دکمه «بازگشت به نمای قبلی» در تنظیمات — فقط پرش‌های کامل (openHeadAi و تغییر آدرس سرور) آن را می‌گذارند؛ هر ناوبری دیگر پاکش می‌کند. /*v2.37-RETURNS*/\nlet settingsReturnView = null;\nfunction showSettingsSection(key) {")
    t = rep(t,
            "  var d = document.getElementById('view-settings');\n  if (d) d.scrollIntoView({ block: 'start' }); /* v2.21-MGMT-PANEL: the panel is a page — scroll the page, not a dialog */\n}",
            "  var d = document.getElementById('view-settings');\n  if (d) d.scrollIntoView({ block: 'start' }); /* v2.21-MGMT-PANEL: the panel is a page — scroll the page, not a dialog */\n  const _rb = document.getElementById('settingsReturnBtn'); if (_rb) _rb.style.display = settingsReturnView ? '' : 'none'; /*v2.37-RETURNS: دکمه برگشت فقط وقتی مبدا ذخیره شده است*/\n}\ndocument.getElementById('settingsReturnBtn').onclick = () => { const v = settingsReturnView; settingsReturnView = null; if (v && v !== 'settings') showView(v); }; /*v2.37-RETURNS: برگشت واقعی به همان‌جایی که بود*/")

    # 5) هر ناوبری به نمایی جز تنظیمات، مبدا ذخیره‌شده را پاک می‌کند.
    t = rep(t,
            "  view = v;\n  if (fromMenu) menuResetView(); /*v2.37-MENURESET: کلیک منو = شروع تازه نما — بعد از گیت نقش، پیش از رندر*/",
            "  view = v;\n  if (v !== 'settings') settingsReturnView = null; /*v2.37-RETURNS: رفتن به نمای دیگر، برگشت ذخیره‌شده را باطل می‌کند*/\n  if (fromMenu) menuResetView(); /*v2.37-MENURESET: کلیک منو = شروع تازه نما — بعد از گیت نقش، پیش از رندر*/")

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('patch_v237_fix3 OK (%s)' % MARK)


if __name__ == '__main__':
    main()
