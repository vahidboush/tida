#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v237_fix1.py — v2.37 آیتم ۱ (PENCILS): ۵ مداد جاافتاده + چرخ‌دنده نمای AI.
لنگرمحور، idempotent، fail-loud. اجرا از ~/workspace/kb-app/v2:
  python3 patch_v237_fix1.py
"""
import sys

TPL = 'work/template-v2.html'
MARK = 'v2.37-PENCILS'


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

    pencil_svg = ('<svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
                  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
                  '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>')

    # 1) دکمه‌های مداد در HTML — کنار هر سلکت.
    t = rep(t,
            '<select id="ticketUnitSel"></select> <!--VISUAL-FIX-v2.1: unit filter -->',
            '<select id="ticketUnitSel"></select> <button type="button" class="icon-btn" id="ticketUnitPencil" style="display:none" title="مدیریت واحدها">' + pencil_svg + '</button> <!--VISUAL-FIX-v2.1: unit filter -->')
    t = rep(t,
            '<select id="netEqTypeSel"></select>',
            '<select id="netEqTypeSel"></select> <button type="button" class="icon-btn" id="netEqTypePencil" style="display:none" title="ویرایش نوع‌های تجهیز">' + pencil_svg + '</button>')
    t = rep(t,
            '<select id="netEqTagSel" title="فیلتر بر اساس برچسب"></select>',
            '<select id="netEqTagSel" title="فیلتر بر اساس برچسب"></select> <button type="button" class="icon-btn" id="netEqTagPencil" style="display:none" title="ویرایش برچسب‌ها">' + pencil_svg + '</button>')
    t = rep(t,
            '<select id="delivTypeSel" title="فیلتر بر اساس نوع تجهیز"></select>',
            '<select id="delivTypeSel" title="فیلتر بر اساس نوع تجهیز"></select> <button type="button" class="icon-btn" id="delivTypePencil" style="display:none" title="ویرایش گروه‌های تحویل">' + pencil_svg + '</button>')
    t = rep(t,
            '<select id="delivTagSel" title="فیلتر بر اساس برچسب"></select>',
            '<select id="delivTagSel" title="فیلتر بر اساس برچسب"></select> <button type="button" class="icon-btn" id="delivTagPencil" style="display:none" title="ویرایش برچسب‌ها">' + pencil_svg + '</button>')
    # 2) چرخ‌دنده در سربرگ نمای AI.
    t = rep(t,
            '      <h2>دستیار هوش مصنوعی</h2>',
            '      <h2>دستیار هوش مصنوعی</h2>\n      <button type="button" class="icon-btn" id="aiSettingsBtn" style="display:none" title="تنظیمات هوش مصنوعی">⚙</button>')

    # 3) سیم‌کشی onclick — کنار مداد دسته تیکت (الگوی PENCILS-v1).
    anchor = ("document.getElementById('ticketCatPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => renderTickets()); openCatEditor(null); }; /*PENCILS-v1: filter pencil opens the same category editor as Settings (add-new); renderTickets rebuilds the filter when the dialog closes */")
    wiring = anchor + """
/* v2.37-PENCILS: مدادهای جاافتاده کنار فیلترها — همان الگوی PENCILS-v1 (فقط-سرپرست، دیالوگ تنظیمات، تازه‌سازی بعد از بستن). */
document.getElementById('ticketUnitPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('unitsDlg', () => renderTickets()); openUnitsDlgPencil(); }; /*v2.37-PENCILS: مداد واحد تیکت → دیالوگ واحدها*/
document.getElementById('netEqTypePencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => renderNetEquip()); openNetEqTypeEditor(null); }; /*v2.37-PENCILS: مداد نوع تجهیز → ویرایشگر نوع*/
document.getElementById('netEqTagPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => renderNetEquip()); openAssetTagEditor(null); }; /*v2.37-PENCILS: مداد برچسب تجهیز → ویرایشگر برچسب*/
document.getElementById('delivTypePencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => { buildDelivTypeSelect(); renderDelivList(); }); openDelivGroupEditor(null); }; /*v2.37-PENCILS: مداد نوع تحویل → ویرایشگر گروه تحویل*/
document.getElementById('delivTagPencil').onclick = () => { if (!supOnly()) return; pencilAfterDlg('adminDlg', () => { buildDelivTypeSelect(); renderDelivList(); }); openAssetTagEditor(null); }; /*v2.37-PENCILS: مداد برچسب تحویل → ویرایشگر برچسب*/
document.getElementById('aiSettingsBtn').onclick = () => { if (!supOnly()) return; openHeadAi(); }; /*v2.37-PENCILS: چرخ‌دنده نمای AI → کارت هوش مصنوعی در تنظیمات (با برگشت آیتم ۳)*/"""
    t = rep(t, anchor, wiring)

    # 4) نمایش مدادها فقط برای سرپرست — در رندر هر نما.
    t = rep(t,
            "  const _cp = document.getElementById('ticketCatPencil'); if (_cp) _cp.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */",
            "  const _cp = document.getElementById('ticketCatPencil'); if (_cp) _cp.style.display = pencilIsSup() ? '' : 'none'; /*PENCILS-v1 */\n  const _tup = document.getElementById('ticketUnitPencil'); if (_tup) _tup.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS*/")
    t = rep(t,
            "    ts2.onchange = () => { netEqTypeFilter = ts2.value; renderNetEquip(); };",
            "    ts2.onchange = () => { netEqTypeFilter = ts2.value; renderNetEquip(); };\n    const _netp = document.getElementById('netEqTypePencil'); if (_netp) _netp.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS*/")
    t = rep(t,
            "    tg.onchange = () => { netEqTagFilter = tg.value; renderNetEquip(); };",
            "    tg.onchange = () => { netEqTagFilter = tg.value; renderNetEquip(); };\n    const _netgp = document.getElementById('netEqTagPencil'); if (_netgp) _netgp.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS*/")
    t = rep(t,
            "function renderDelivList() {\n  const list = sortListCopy(delivTypeFilteredList(), delivSort, DELIV_SORT_VALS); /*SOFT-SKIN-SORT-v1*/",
            "function renderDelivList() {\n  const _dtp = document.getElementById('delivTypePencil'); if (_dtp) _dtp.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS*/\n  const _dgtp = document.getElementById('delivTagPencil'); if (_dgtp) _dgtp.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS*/\n  const list = sortListCopy(delivTypeFilteredList(), delivSort, DELIV_SORT_VALS); /*SOFT-SKIN-SORT-v1*/")
    t = rep(t,
            "function renderAI() {\n  const el = document.getElementById('aiCmdResult');",
            "function renderAI() {\n  const _ag = document.getElementById('aiSettingsBtn'); if (_ag) _ag.style.display = pencilIsSup() ? '' : 'none'; /*v2.37-PENCILS: چرخ‌دنده تنظیمات AI فقط برای سرپرست*/\n  const el = document.getElementById('aiCmdResult');")

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('patch_v237_fix1 OK (%s)' % MARK)


if __name__ == '__main__':
    main()
