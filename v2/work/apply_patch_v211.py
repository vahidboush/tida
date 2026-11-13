#!/usr/bin/env python3
"""Apply v2.11 patches (7 items, user-approved 13 Nov 2026).

1. ablagh form: person search (name/family/nationalId) + before/after access
   diff box + ablagh button on the person detail page.
2. merge 3 records sharing one nationalId + fix migrateSeedCustodians
   (check by nationalId first, never create a second record).
3. employment type (official/contract, select) + default-official notice +
   beneficiary as a personnel select + delivery warnings with human
   confirm/cancel + settings card "assets & delivery".
4. nationalId uniqueness server-side + name-match warning in the ablagh form.
5. appearance card: theme (light/dark/auto), palette, font size, density,
   corner radius, animations, hints, background — CSS vars + body classes,
   per-device localStorage, no server change, no Latin digits.
6. mz project cards clickable (filter the board to the project).
7. personnel stats cards: "all users" without retirees + a separate card
   counting retirees too.

Anchor-based, idempotent, fail-loud: every replacement asserts exactly one
occurrence; run twice and the second run fails on the already-patched
anchors (never silently double-applies). New files (check-v211.js,
package_v211.py, delivery_settings.go, *_test.go) are written separately.
Usage: python3 apply_patch_v211.py  (from work/)
"""
import pathlib
import sys

WORK = pathlib.Path(__file__).resolve().parent
U = WORK.parent
TPL = WORK / 'template-v2.html'
ROOT_BUILD = U / 'build_v2.py'


def rep(path, old, new, label):
    t = pathlib.Path(path).read_text(encoding='utf-8')
    n = t.count(old)
    assert n == 1, '%s: anchor count %d (want 1): %r' % (label, n, old[:90])
    pathlib.Path(path).write_text(t.replace(old, new), encoding='utf-8')
    print('  ok: %s' % label)


def insert_after(path, marker, new_text, label):
    """Insert new_text lines after the single line containing marker."""
    lines = pathlib.Path(path).read_text(encoding='utf-8').split('\n')
    idx = [i for i, l in enumerate(lines) if marker in l]
    assert len(idx) == 1, '%s: marker lines %d (want 1): %r' % (label, len(idx), marker[:90])
    i = idx[0]
    lines[i + 1:i + 1] = new_text.split('\n')
    pathlib.Path(path).write_text('\n'.join(lines), encoding='utf-8')
    print('  ok: %s' % label)


def main():
    # ---------- version bump (sidebar + footer + build assert) ----------
    rep(TPL, 'v2.10 • شبکه\u200cای', 'v2.11 • شبکه\u200cای', 'version sidebar')
    rep(TPL, '— v2.10 • <span id="footStats">', '— v2.11 • <span id="footStats">', 'version footer')
    _rb = ROOT_BUILD.read_text(encoding='utf-8')
    assert "assert 'v2.11 • شبکه\u200cای' in tpl  # v2.11" in _rb, 'build_v2 assert is not v2.11 — the root build_v2.py was clobbered by the stale work copy during rollback; restore it from the work copy with the v2.10 assert and re-run'
    print('  ok: build_v2 assert (already v2.11)')

    # ---------- head bootstrap: theme (light/dark/auto) + appearance ----------
    # Replaces the one-line theme script; applies before paint so there is
    # no flash. The full applier lives in the main script (applyAppearance);
    # this only mirrors it for the first paint.
    rep(TPL,
        "<script>try{ if(localStorage.getItem('kb-theme-v3')==='dark') document.documentElement.setAttribute('data-theme','dark'); }catch(e){}</script>",
        "<script>try{var _t=localStorage.getItem('kb-theme-v3');var _a=null;try{_a=JSON.parse(localStorage.getItem('kb-appearance-v1')||'null');}catch(e){}var _dark=_t==='dark'||(_t==='auto'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',_dark?'dark':'light');if(_a){var _p={blue:['#3c8dbc','#367fa9'],green:['#00a65a','#008d4c'],purple:['#605ca8','#4d4996'],orange:['#e08a00','#c47a00']}[_a.palette||'blue']||['#3c8dbc','#367fa9'];if(_dark){var _pd={blue:['#4aa3d8','#3c8dbc'],green:['#00c292','#00a65a'],purple:['#8a86d8','#605ca8'],orange:['#f5a623','#e08a00']}[_a.palette||'blue']||['#4aa3d8','#3c8dbc'];_p=_pd;}document.documentElement.style.setProperty('--accent',_p[0]);document.documentElement.style.setProperty('--accent2',_p[1]);} }catch(e){}</script>",
        'head bootstrap theme+appearance')

    # ---------- appearance CSS (v2.11) ----------
    rep(TPL,
        "  --shadow:0 1px 1px rgba(0,0,0,.4); --shadow-lg:0 2px 6px rgba(0,0,0,.5);\n}",
        """  --shadow-lg:0 2px 6px rgba(0,0,0,.5);
}
/*v2.11-APPEARANCE: font size / density / radius / animations / hints /
  background — all driven by classes on <html> (see applyAppearance). */
html.fs-lg body{font-size:17px}
html.dense .table>thead>tr>th, html.dense .table>tbody>tr>td{padding-top:3px;padding-bottom:3px}
html.dense .kpi{padding:6px 4px}
html.rad-sharp{--radius:0}
html.rad-round{--radius:12px}
html.no-anim *, html.no-anim *::before, html.no-anim *::after{animation-duration:.01ms!important;transition-duration:.01ms!important}
html.hide-hints .hint{display:none!important}
html:not([data-theme="dark"]).bg-cream{--bg:#f5efe2;--card:#fffdf6}
html:not([data-theme="dark"]).bg-gray{--bg:#e8ebee;--card:#f7f8fa}
.mz-card[data-mzproject]{cursor:pointer}
.ablagh-search-results{margin:4px 0 8px}
.ablagh-search-results .sr-row{display:block;width:100%;text-align:right;background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:6px 10px;margin-top:4px;cursor:pointer;font-size:14px}
.ablagh-search-results .sr-row:hover{border-color:var(--accent)}
.ablagh-diff-box{border:1px solid var(--line);border-radius:var(--radius);padding:8px 10px;margin:8px 0;background:var(--card);font-size:14px;line-height:1.8}
.ablagh-diff-box .diff-add{color:var(--good)}
.ablagh-diff-box .diff-del{color:var(--danger)}
.warn-box{border:1px solid var(--yellow);background:rgba(243,156,18,.12);border-radius:var(--radius);padding:8px 10px;margin:8px 0;font-size:14px}""",
        'appearance css')

    # ---------- ablagh drawer HTML: search + diff box + name warn ----------
    rep(TPL, 'تا سرپرست بررسی کند.</p>',
        'تا سرپرست بررسی کند.</p>\n      <label style="display:block;font-size:14px;margin:6px 0 3px">جست‌وجوی شخص<input id="abSearch" placeholder="نام، نام خانوادگی یا کد ملی…" autocomplete="off"></label>\n      <div id="abSearchResults" class="ablagh-search-results"></div>',
        'ablagh search box')
    rep(TPL, '<div id="ablaghAccesses"></div>',
        '<div id="ablaghAccesses"></div>\n      <div id="ablaghDiffBox" class="ablagh-diff-box" style="display:none"></div>',
        'ablagh diff box')
    rep(TPL, '<label>نام خانوادگی <span class="req">*</span><input id="abLastName"></label>',
        '<label>نام خانوادگی <span class="req">*</span><input id="abLastName"></label>\n      <div id="ablaghNameWarn" class="warn-box" style="display:none"></div>',
        'ablagh name warn box')

    # ---------- user drawer HTML: employment type ----------
    rep(TPL, '<label>وضعیت<select id="uStatus"></select></label>',
        '<label>وضعیت<select id="uStatus"></select></label>\n        <label>نوع استخدام<select id="uEmploymentType"><option value="رسمی">رسمی</option><option value="شرکتی">شرکتی</option></select> <span class="meta" id="uEmpDefaultBadge" style="display:none">پیش‌فرض</span><span class="hint" id="uEmpDefaultNote" style="display:none">نوع استخدام به‌صورت پیش‌فرض رسمی ثبت شده؛ اطلاعات دقیق را ثبت کنید.</span></label>',
        'user employment select')

    # ---------- delivery drawer HTML: beneficiary becomes a select ----------
    rep(TPL, '<label>بهره\u200cبردار / استفاده\u200cکننده<input id="dBeneficiary" placeholder="نام بهره\u200cبردار (اختیاری)"></label>',
        '<label>بهره\u200cبردار / استفاده\u200cکننده<select id="dBeneficiary"></select></label>',
        'delivery beneficiary select')

    # ---------- settings cards + sections: appearance + assets/delivery ----------
    insert_after(TPL, "data-setsec=\"agents\" onclick=\"showSettingsSection('agents');renderAgentSettings()\"",
        "  <button type=\"button\" class=\"set-card\" data-setsec=\"appearance\" onclick=\"showSettingsSection('appearance');renderAppearanceSettings()\"><svg class=\"icn\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><line x1=\"3\" y1=\"9\" x2=\"21\" y2=\"9\"/><line x1=\"9\" y1=\"9\" x2=\"9\" y2=\"21\"/></svg><span class=\"set-tx\"><b>ظاهر</b><span class=\"set-d\">تم، پالت رنگی، فونت، تراکم و… — فقط همین دستگاه</span></span></button> <!--v2.11-APPEARANCE-->\n  <button type=\"button\" class=\"set-card\" data-setsec=\"delivery\" onclick=\"showSettingsSection('delivery');renderDeliverySettings()\"><svg class=\"icn\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 8l-9-5-9 5v8l9 5 9-5V8z\"/><path d=\"M3 8l9 5 9-5M12 13v8\"/></svg><span class=\"set-tx\"><b>دارایی‌ها و تحویل</b><span class=\"set-d\">هشدارهای تحویل‌گیرنده و بهره‌بردار</span></span></button> <!--v2.11-DELIVERY-->",
        'settings cards appearance+delivery')
    rep(TPL,
        '    <div id="agentSettingsBox"></div>\n  </div>\n  </div>',
        '    <div id="agentSettingsBox"></div>\n  </div>\n  <div class="set-sec admin-sec" data-setsec="appearance">\n    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection(\'\')">← بازگشت به کارت\u200cها</button>\n    <h3>ظاهر</h3>\n    <p class="hint">این تنظیم‌ها فقط روی همین دستگاه ذخیره می‌شوند؛ به سرور نمی‌روند و برای بقیه عوض نمی‌شوند.</p>\n    <div id="appearanceSettingsBox"></div>\n  </div>\n  <div class="set-sec admin-sec" data-setsec="delivery">\n    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection(\'\')">← بازگشت به کارت\u200cها</button>\n    <h3>دارایی‌ها و تحویل</h3>\n    <p class="hint">هشدارهای تحویل فقط با تأیید انسان ادامه پیدا می‌کنند؛ هیچ‌کدام جلوی ذخیره را نمی‌گیرند.</p>\n    <div id="deliverySettingsBox"></div>\n  </div>\n  </div>',
        'settings sections appearance+delivery')

    # ---------- user list: employment type under the name ----------
    rep(TPL, '<td><a href="javascript:void(0)" class="user-link" data-id="${u.id}">${esc(userFullName(u))}</a></td>',
        '<td><a href="javascript:void(0)" class="user-link" data-id="${u.id}">${esc(userFullName(u))}</a><div class="meta">${esc(empLabel(u))}</div></td>',
        'user list employment line')

    # ---------- user detail page: ablagh button next to edit ----------
    rep(TPL, 'ویرایش</button><button class="btn btn-sm" id="udClearBtn">',
        'ویرایش</button><button class="btn btn-sm" id="udAblaghBtn" style="display:none">ابلاغ جدید</button><button class="btn btn-sm" id="udClearBtn">',
        'userdetail ablagh button')

    # ---------- mz project card: clickable ----------
    rep(TPL, "return '<div class=\"mz-card\"><div class=\"mz-t\">' + esc(p.name) + ' <span class=\"meta\">(' + esc(p.code || '') + ')</span>'",
        "return '<div class=\"mz-card\" data-mzproject=\"' + p.id + '\" title=\"نمایش وظیفه‌های این پروژه\"><div class=\"mz-t\"><a href=\"javascript:void(0)\" class=\"ticket-link\" data-mzproject=\"' + p.id + '\">' + esc(p.name) + '</a> <span class=\"meta\">(' + esc(p.code || '') + ')</span>'",
        'mz project card clickable')


    # ---------- appearance JS + theme cycle (light/dark/auto) ----------
    rep(TPL, """document.getElementById('themeBtn').onclick = () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  document.documentElement.setAttribute('data-theme', dark ? 'light' : 'dark');
  store.setTheme(dark ? 'light' : 'dark');
  applyTheme();
};""",
        """document.getElementById('themeBtn').onclick = () => {
  const a = loadAppearance();
  const order = ['light', 'dark', 'auto'];
  a.theme = order[(order.indexOf(a.theme) + 1) % order.length] || 'light';
  saveAppearance(a);
  applyAppearance();
};
/*v2.11-APPEARANCE: theme (light/dark/auto), palette, font size, density,
  corner radius, animations, hints, background — CSS vars + classes on
  <html>, per-device localStorage (kb-appearance-v1), no server change. */
const APPEARANCE_KEY = 'kb-appearance-v1';
const APPEARANCE_PALETTES = {
  blue: { light: ['#3c8dbc', '#367fa9'], dark: ['#4aa3d8', '#3c8dbc'] },
  green: { light: ['#00a65a', '#008d4c'], dark: ['#00c292', '#00a65a'] },
  purple: { light: ['#605ca8', '#4d4996'], dark: ['#8a86d8', '#605ca8'] },
  orange: { light: ['#e08a00', '#c47a00'], dark: ['#f5a623', '#e08a00'] }
};
const APPEARANCE_DEFAULTS = { theme: 'light', palette: 'blue', fontSize: 'normal', density: 'normal', radius: 'normal', animations: true, hints: true, bg: 'white' };
function loadAppearance() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(APPEARANCE_KEY) || 'null'); } catch (e) {}
  const base = Object.assign({}, APPEARANCE_DEFAULTS, d || {});
  if (!d) { const t = store.getTheme(); if (t === 'dark' || t === 'light' || t === 'auto') base.theme = t; }
  return base;
}
function saveAppearance(a) {
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(a)); } catch (e) {}
  store.setTheme(a.theme);
}
function applyAppearance() {
  const a = loadAppearance();
  const dark = a.theme === 'dark' || (a.theme === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const pal = APPEARANCE_PALETTES[a.palette] || APPEARANCE_PALETTES.blue;
  const pair = dark ? pal.dark : pal.light;
  document.documentElement.style.setProperty('--accent', pair[0]);
  document.documentElement.style.setProperty('--accent2', pair[1]);
  const h = document.documentElement;
  h.classList.toggle('fs-lg', a.fontSize === 'large');
  h.classList.toggle('dense', a.density === 'compact');
  h.classList.toggle('rad-sharp', a.radius === 'sharp');
  h.classList.toggle('rad-round', a.radius === 'round');
  h.classList.toggle('no-anim', a.animations === false);
  h.classList.toggle('hide-hints', a.hints === false);
  h.classList.toggle('bg-cream', a.bg === 'cream');
  h.classList.toggle('bg-gray', a.bg === 'gray');
  const tb = document.getElementById('themeBtn');
  if (tb) tb.title = a.theme === 'auto' ? 'تم خودکار (دنبال سیستم)' : (dark ? 'تم تیره' : 'تم روشن');
  applyTheme();
}
function renderAppearanceSettings() {
  const box = document.getElementById('appearanceSettingsBox');
  if (!box) return;
  const a = loadAppearance();
  const sel = (id, opts, cur) => '<select id="' + id + '">' + opts.map(o => '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
  box.innerHTML = '<label>تم' + sel('apTheme', [['light', 'روشن'], ['dark', 'تیره'], ['auto', 'خودکار (دنبال سیستم)']], a.theme) + '</label>'
    + '<label>پالت رنگی' + sel('apPalette', [['blue', 'آبی'], ['green', 'سبز'], ['purple', 'بنفش'], ['orange', 'نارنجی']], a.palette) + '</label>'
    + '<label>اندازه فونت' + sel('apFontSize', [['normal', 'معمولی'], ['large', 'بزرگ']], a.fontSize) + '</label>'
    + '<label>تراکم جدول‌ها و لیست‌ها' + sel('apDensity', [['normal', 'معمولی'], ['compact', 'فشرده']], a.density) + '</label>'
    + '<label>گردی گوشه‌ها' + sel('apRadius', [['normal', 'معمولی'], ['round', 'گرد'], ['sharp', 'تیز']], a.radius) + '</label>'
    + '<label>رنگ پس‌زمینه' + sel('apBg', [['white', 'سفید'], ['cream', 'کرم'], ['gray', 'خاکستری ملایم']], a.bg) + '</label>'
    + '<label><input type="checkbox" id="apAnimations"' + (a.animations !== false ? ' checked' : '') + '> انیمیشن‌ها</label>'
    + '<label><input type="checkbox" id="apHints"' + (a.hints !== false ? ' checked' : '') + '> نمایش راهنماها</label>'
    + '<p class="hint">تغییرها همان لحظه اعمال و فقط روی همین دستگاه ذخیره می‌شوند.</p>';
  const read = () => {
    const na = { theme: document.getElementById('apTheme').value, palette: document.getElementById('apPalette').value, fontSize: document.getElementById('apFontSize').value, density: document.getElementById('apDensity').value, radius: document.getElementById('apRadius').value, bg: document.getElementById('apBg').value, animations: document.getElementById('apAnimations').checked, hints: document.getElementById('apHints').checked };
    saveAppearance(na); applyAppearance();
  };
  box.querySelectorAll('select, input').forEach(el => el.addEventListener('change', read));
}
if (window.matchMedia) { try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (loadAppearance().theme === 'auto') applyAppearance(); }); } catch (e) {} }""",
        'appearance js + theme cycle')

    # ---------- ablagh: search + diff box + name-match warning ----------
    rep(TPL, """  } else {
    ablaghCurrentAccesses = {};
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }
}""",
        """  } else {
    ablaghCurrentAccesses = {};
    document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  }
}
let ablaghNameWarnShown = false, ablaghNameWarnConfirmed = false;
/*v2.11-ABL-SEARCH: find a person by name/family/nationalId and fill the
  ablagh form (builds on the existing ablaghLookupPerson, which only knew
  the nationalId). */
function ablaghSearchPerson() {
  const box = document.getElementById('abSearchResults');
  if (!box) return;
  const q = norm(document.getElementById('abSearch').value || '');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const hits = users.filter(u => norm(userFullName(u)).indexOf(q) >= 0 || norm(u.nationalId || '').indexOf(q) >= 0).slice(0, 8);
  box.innerHTML = hits.length ? hits.map(u => '<button type="button" class="sr-row" data-id="' + u.id + '">' + esc(userFullName(u)) + ' — ' + esc(u.unit || '') + ' • ' + esc(faNum(u.nationalId || '')) + '</button>').join('') : '<p class="meta">کسی پیدا نشد.</p>';
  box.querySelectorAll('.sr-row').forEach(b => b.onclick = () => {
    const u = users.find(x => x.id === b.dataset.id);
    if (!u) return;
    document.getElementById('abNid').value = u.nationalId || '';
    ablaghLookupPerson();
    renderAblaghDiffBox();
    box.innerHTML = '';
  });
}
/*v2.11-ABL-DIFF: before/after access summary for the supervisor — added and
  removed accesses listed separately, before submitting. */
function renderAblaghDiffBox() {
  const box = document.getElementById('ablaghDiffBox');
  if (!box) return;
  if (!ablaghCurrentPersonId) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const added = [], removed = [];
  ACCESS_CATALOG.forEach(c => {
    const cb = document.querySelector('#ablaghAccesses .arow[data-key="' + c.key + '"] .acheck');
    if (!cb) return;
    const cur = ablaghCurrentAccesses[c.key];
    if (cur === undefined) return;
    if (cb.checked && !cur) added.push(c.title);
    if (!cb.checked && cur) removed.push(c.title);
  });
  if (!added.length && !removed.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = '';
  box.innerHTML = '<b>تغییر نسبت به وضع فعلی:</b>'
    + (added.length ? '<div class="diff-add">＋ اضافه می‌شود: ' + esc(added.join('، ')) + '</div>' : '')
    + (removed.length ? '<div class="diff-del">− حذف می‌شود: ' + esc(removed.join('، ')) + '</div>' : '');
}
/*v2.11-ABL-NAME: a new nationalId whose name matches an existing person is
  probably a typo — warn, and ask for a human confirm in saveAblagh. */
function ablaghNameWarnCheck() {
  const warn = document.getElementById('ablaghNameWarn');
  if (!warn) return;
  const nid = normNationalId(document.getElementById('abNid').value);
  const fn = document.getElementById('abFirstName').value.trim();
  const ln = document.getElementById('abLastName').value.trim();
  ablaghNameWarnShown = false;
  if (!nid || !fn || !ln) { warn.style.display = 'none'; warn.textContent = ''; return; }
  if (users.some(x => normNationalId(x.nationalId) === nid)) { warn.style.display = 'none'; warn.textContent = ''; return; }
  const same = users.find(x => norm(userFullName(x)) === norm(fn + ' ' + ln));
  if (!same) { warn.style.display = 'none'; warn.textContent = ''; return; }
  ablaghNameWarnShown = true;
  warn.style.display = '';
  warn.textContent = 'کد ملی تازه است ولی نام «' + userFullName(same) + '» با کارمند موجود (واحد ' + (same.unit || '—') + ') می‌خواند؛ اگر شخص تازه‌ای است ادامه بده، وگرنه کد ملی را بررسی کن.';
}""",
        'ablagh search/diff/namewarn fns')
    rep(TPL, """    if (!diff && badge) badge.remove();
  });
}""",
        """    if (!diff && badge) badge.remove();
  });
  renderAblaghDiffBox();
}""",
        'diff box refresh in applyPostAccesses')
    insert_after(TPL, "document.getElementById('abNid').addEventListener('change', ablaghLookupPerson);",
        """  document.getElementById('abSearch').addEventListener('input', ablaghSearchPerson);
  document.getElementById('ablaghAccesses').addEventListener('change', renderAblaghDiffBox);
  ['abNid', 'abFirstName', 'abLastName'].forEach(id => document.getElementById(id).addEventListener('input', ablaghNameWarnCheck));""",
        'ablagh search/diff/namewarn bindings')
    rep(TPL, """  document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  renderAblaghList();""",
        """  document.getElementById('ablaghAccesses').innerHTML = ablaghAccessesHtml([]);
  const _abs = document.getElementById('abSearch'); if (_abs) _abs.value = '';
  const _abr = document.getElementById('abSearchResults'); if (_abr) _abr.innerHTML = '';
  const _abw = document.getElementById('ablaghNameWarn'); if (_abw) { _abw.style.display = 'none'; _abw.textContent = ''; }
  const _abd = document.getElementById('ablaghDiffBox'); if (_abd) { _abd.style.display = 'none'; _abd.innerHTML = ''; }
  ablaghNameWarnShown = false; ablaghNameWarnConfirmed = false;
  renderAblaghList();""",
        'resetAblaghForm clears v211 fields')
    rep(TPL, """  err.textContent = '';
  const accesses = action === 'block' ? [] : ablaghCollectAccesses();""",
        """  err.textContent = '';
  if (ablaghNameWarnShown && !ablaghNameWarnConfirmed) {
    if (!confirm('کد ملی تازه است ولی نام با یک کارمند موجود می‌خواند؛ مطمئن هستی شخص تازه‌ای است؟')) return;
    ablaghNameWarnConfirmed = true;
  }
  const accesses = action === 'block' ? [] : ablaghCollectAccesses();""",
        'saveAblagh name-warn confirm')

    # ---------- merge duplicate nationalIds + fix migrateSeedCustodians ----------
    rep(TPL, 'function migrateSeedCustodians() {',
        """/*v2.11-NID-MERGE: merge every group of users that share one nationalId
  (repair + guard — the seed probe found 0 live duplicates, so this runs as
  a safety net and is proven by a synthetic driver test). The record with
  the most active accesses survives; empty fields are filled from the
  others; deliveries/tickets/tasks are re-pointed to the survivor. */
function mergeDuplicateNationalIds() {
  const groups = {};
  users.forEach(u => { const nid = normNationalId(u.nationalId || ''); if (!nid) return; (groups[nid] = groups[nid] || []).push(u); });
  let merged = 0;
  Object.keys(groups).forEach(nid => {
    const g = groups[nid];
    if (g.length < 2) return;
    const score = u => (u.accesses || []).filter(a => a && a.checked).length;
    g.sort((a, b) => score(b) - score(a));
    const keep = g[0];
    g.slice(1).forEach(dup => {
      ['firstName', 'lastName', 'unit', 'post', 'ou', 'office', 'internalPhone', 'orgTitle', 'note'].forEach(f => { if (!keep[f] && dup[f]) keep[f] = dup[f]; });
      (dup.accesses || []).forEach(a => {
        if (!a || !a.key) return;
        const cur = (keep.accesses || []).find(x => x.key === a.key);
        if (cur) { if (a.checked) cur.checked = true; if (!cur.note && a.note) cur.note = a.note; }
        else keep.accesses.push(a);
      });
      deliveries.forEach(d => { if (d.custodianId === dup.id) d.custodianId = keep.id; });
      tickets.forEach(t => { if (t.assigneeId === dup.id) t.assigneeId = keep.id; if (t.requesterId === dup.id) t.requesterId = keep.id; });
      tasks.forEach(t => { if (t.assigneeId === dup.id) t.assigneeId = keep.id; });
      users.splice(users.indexOf(dup), 1);
      merged++;
      logChange('edit', 'user', 'کاربر «' + userFullName(keep) + '»', 'ادغام رکورد تکراری با کد ملی ' + faNum(nid));
    });
  });
  if (merged) store.save();
  return merged;
}
function migrateSeedCustodians() {""",
        'mergeDuplicateNationalIds fn')
    rep(TPL, """    let u = byKey[key];
    if (!u) {""",
        """    let u = byKey[key];
    /*v2.11-NID-MERGE: a delivery whose nationalId already belongs to a user
      reuses that user — never create a second record with the same id. */
    if (!u && normNationalId(d.nationalId || '')) u = users.find(x => normNationalId(x.nationalId || '') === normNationalId(d.nationalId || ''));
    if (!u) {""",
        'migrateSeedCustodians nid check')
    rep(TPL, '      users.push(u); byKey[key] = u; added++;',
        '      users.push(u); added++;',
        'migrateSeedCustodians push')
    rep(TPL, """    }
    if (!d.custodianId) d.custodianId = u.id;""",
        """    }
    byKey[key] = u;
    if (!d.custodianId) d.custodianId = u.id;""",
        'migrateSeedCustodians byKey')
    rep(TPL, 'migrateSeedCustodians(); /*UNIFIED-v1 (item 8): 21 seed custodians -> users */',
        'migrateSeedCustodians(); mergeDuplicateNationalIds(); /*UNIFIED-v1 (item 8): 21 seed custodians -> users; v2.11: merge duplicate nationalIds */',
        'merge call at boot')
    rep(TPL, "    try { if (typeof migrateSeedCustodians === 'function') migrateSeedCustodians(); } catch (e) {}",
        "    try { if (typeof migrateSeedCustodians === 'function') { migrateSeedCustodians(); if (typeof mergeDuplicateNationalIds === 'function') mergeDuplicateNationalIds(); } } catch (e) {}",
        'merge call at sync')

    # ---------- normalizeUser: employment type + helpers ----------
    rep(TPL, "  u.post = u.post || ''; /*UNIFIED-v1 (item 1) */",
        """  u.post = u.post || ''; /*UNIFIED-v1 (item 1) */
  /*v2.11-EMP: employment type — old records default to official (not final);
    employmentTypeSet marks an explicit choice (see saveUser/editUser). */
  u.employmentType = (u.employmentType === 'شرکتی' ? 'شرکتی' : 'رسمی');
  u.employmentTypeSet = !!u.employmentTypeSet;""",
        'normalizeUser employmentType')
    rep(TPL, """function userFullName(u) {
  if (!u) return '';
  return ((u.firstName || '') + ' ' + (u.lastName || '')).trim();
}""",
        """function userFullName(u) {
  if (!u) return '';
  return ((u.firstName || '') + ' ' + (u.lastName || '')).trim();
}
// نوع استخدام مؤثر + برچسب نمایشی (v2.11-EMP).
// Effective employment type + display label.
function employmentTypeEffective(u) { return (u && u.employmentType) || 'رسمی'; }
function empLabel(u) { const t = employmentTypeEffective(u); return t === 'شرکتی' ? 'شرکتی' : (u && u.employmentTypeSet ? 'رسمی' : 'رسمی (پیش‌فرض)'); }""",
        'empLabel helpers')

    # ---------- user form: employment type wiring ----------
    rep(TPL, "  document.getElementById('uStatus').value = 'در حال کار';",
        """  document.getElementById('uStatus').value = 'در حال کار';
  const _uemp0 = document.getElementById('uEmploymentType'); if (_uemp0) { _uemp0.value = 'رسمی'; delete _uemp0.dataset.explicit; }
  const _uemb0 = document.getElementById('uEmpDefaultBadge'); if (_uemb0) _uemb0.style.display = 'none';
  const _uemn0 = document.getElementById('uEmpDefaultNote'); if (_uemn0) _uemn0.style.display = 'none';""",
        'resetUserForm employment reset')
    rep(TPL, "  document.getElementById('uStatus').value = u.status || 'در حال کار';",
        """  document.getElementById('uStatus').value = u.status || 'در حال کار';
  const _uemp = document.getElementById('uEmploymentType');
  if (_uemp) { _uemp.value = u.employmentType || 'رسمی'; if (u.employmentTypeSet) _uemp.dataset.explicit = '1'; else delete _uemp.dataset.explicit; }
  const _uemb = document.getElementById('uEmpDefaultBadge'); if (_uemb) _uemb.style.display = (!u.employmentTypeSet) ? '' : 'none';
  const _uemn = document.getElementById('uEmpDefaultNote'); if (_uemn) _uemn.style.display = (!u.employmentTypeSet) ? '' : 'none';""",
        'editUser employment fill')
    rep(TPL, "  const status = document.getElementById('uStatus').value;",
        """  const status = document.getElementById('uStatus').value;
  const empType = (document.getElementById('uEmploymentType') ? document.getElementById('uEmploymentType').value : 'رسمی');""",
        'saveUser read employmentType')
    rep(TPL, '    u.status = status; u.accesses = accesses; u.note = note;',
        "    u.status = status; u.accesses = accesses; u.note = note; u.employmentType = empType; if (document.getElementById('uEmploymentType').dataset.explicit) u.employmentTypeSet = true;",
        'saveUser edit employmentType')
    rep(TPL, '      statusDate: todayISO(), returnDate, accesses, note',
        '      statusDate: todayISO(), returnDate, accesses, note, employmentType: empType, employmentTypeSet: true',
        'saveUser create employmentType')
    insert_after(TPL, "document.getElementById('userSaveBtn').onclick = () => requireAdmin('ثبت کاربر', saveUser, 'op');",
        "document.getElementById('uEmploymentType').addEventListener('change', () => { const s = document.getElementById('uEmploymentType'); s.dataset.explicit = '1'; const b = document.getElementById('uEmpDefaultBadge'); if (b) b.style.display = 'none'; const n = document.getElementById('uEmpDefaultNote'); if (n) n.style.display = 'none'; });",
        'employment select change listener')

    # ---------- user detail: employment row + ablagh button ----------
    rep(TPL, "    + '<dt>وضعیت</dt><dd>' + esc(u.status) + '</dd>'",
        "    + '<dt>وضعیت</dt><dd>' + esc(u.status) + '</dd>'\n    + '<dt>نوع استخدام</dt><dd>' + esc(empLabel(u)) + '</dd>'",
        'userdetail employment row')
    insert_after(TPL, "document.getElementById('udEditBtn').onclick = ev => requireAdmin('ویرایش کاربر', () => editUser(u.id, ev.currentTarget), 'op');",
        "  const _udab = document.getElementById('udAblaghBtn'); if (_udab) { _udab.style.display = pencilIsSup() ? '' : 'none'; _udab.onclick = () => requireAdmin('ثبت ابلاغ', () => openAblaghForUser(u.id), 'op'); }",
        'userdetail ablagh button wiring')

    # ---------- personnel stats cards: without retirees + with retirees ----------
    rep(TPL, '    if (userStatusFilter && u.status !== userStatusFilter) return false;',
        """    if (userStatusFilter && userStatusFilter !== '__active__' && u.status !== userStatusFilter) return false;
    if (userStatusFilter === '__active__' && u.status === 'بازنشسته') return false;""",
        'userFilteredList __active__')
    rep(TPL, '  const inactiveN = scopedUsers().filter(userInactiveWithAccess).length;',
        """  const inactiveN = scopedUsers().filter(userInactiveWithAccess).length;
  const totalN = scopedUsers().length;
  const activeN = scopedUsers().filter(u => u.status !== 'بازنشسته').length;""",
        'stats cards counts')
    rep(TPL, '<div class="k-l">دسترسی فعال افراد غیرفعال</div></div>\';',
        """<div class="k-l">دسترسی فعال افراد غیرفعال</div></div>'
    + '<div class="kpi' + (userStatusFilter === '__active__' && !userInactiveWithAccessOnly ? ' active' : '') + '" data-kpi="ustatus:__active__" title="همه کاربران به‌جز بازنشسته‌ها"><div class="k-n">' + faNum(activeN) + '</div><div class="k-l">کلیه کاربران</div></div>'
    + '<div class="kpi' + (userStatusFilter === '' && !userInactiveWithAccessOnly ? ' active' : '') + '" data-kpi="ustatus:__all__" title="همه کاربران با احتساب بازنشسته‌ها"><div class="k-n">' + faNum(totalN) + '</div><div class="k-l">با احتساب بازنشسته‌ها</div></div>';""",
        'stats cards two new kpis')
    rep(TPL, """    if (v === '__inactive_access__') setUserInactiveWithAccessOnly(!userInactiveWithAccessOnly);
    else setUserStatusFilter(userStatusFilter === v ? '' : v);""",
        """    if (v === '__inactive_access__') setUserInactiveWithAccessOnly(!userInactiveWithAccessOnly);
    else if (v === '__all__') setUserStatusFilter('');
    else setUserStatusFilter(userStatusFilter === v ? '' : v);""",
        'stats cards click handler')

    # ---------- mz project card click ----------
    insert_after(TPL, "  el.querySelectorAll('[data-mzpdel]').forEach(b => b.onclick = () => { const p = projectById(b.dataset.mzpdel); if (p) mzDeleteProject(p); });",
        "  el.querySelectorAll('.mz-card[data-mzproject]').forEach(c => c.onclick = ev => { if (ev.target.closest('button')) return; mzProjectFilter = c.dataset.mzproject; renderMizito(); }); /*v2.11-MZ: clicking a project card filters the board to that project */",
        'mz project card click')

    # ---------- init: apply appearance + refresh delivery settings ----------
    rep(TPL, 'applyTheme();\nroute();',
        'applyTheme();\napplyAppearance(); /*v2.11-APPEARANCE*/\nrefreshDeliverySettings(); /*v2.11-DELIVERY*/\nroute();',
        'init applyAppearance')


    # ---------- delivery settings JS + beneficiary select + warnings ----------
    rep(TPL, 'function initDelivForm() {',
        """/*v2.11-DELIVERY: supervisor-editable delivery warnings (item 3). A warning
  never blocks a save — it asks the human to confirm or cancel. Settings
  live on the server (meta key "delivery_settings") with a localStorage
  cache for the save path; defaults are the safe ones (warn on). */
const DELIVERY_SETTINGS_KEY = 'kb-delivery-settings-v1';
const DELIVERY_SETTINGS_DEFAULTS = { allowCorpCustodian: false, warnOfficialBeneficiary: true, beneficiaryRequired: false, warnRetiredCustodian: true, warnCorpCustodianText: 'تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟', warnOfficialBeneficiaryText: 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟', warnRetiredCustodianText: 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟' };
let deliverySettingsCache = null;
function loadDeliverySettingsLocal() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DELIVERY_SETTINGS_KEY) || 'null'); } catch (e) {}
  return Object.assign({}, DELIVERY_SETTINGS_DEFAULTS, d || {});
}
function deliverySettings() { return deliverySettingsCache || loadDeliverySettingsLocal(); }
async function refreshDeliverySettings() {
  try {
    const r = await aiFetchJSON('/api/delivery-settings?token=' + encodeURIComponent(admin.token), {}, 5000);
    if (r.ok && r.data) {
      deliverySettingsCache = Object.assign({}, DELIVERY_SETTINGS_DEFAULTS, r.data);
      try { localStorage.setItem(DELIVERY_SETTINGS_KEY, JSON.stringify(deliverySettingsCache)); } catch (e) {}
    }
  } catch (e) {}
  return deliverySettings();
}
async function renderDeliverySettings() {
  const box = document.getElementById('deliverySettingsBox');
  if (!box) return;
  const s = await refreshDeliverySettings();
  if (!pencilIsSup()) { box.innerHTML = '<p class="meta">فقط سرپرست می‌تواند این تنظیمات را تغییر دهد.</p>'; return; }
  box.innerHTML = '<label><input type="checkbox" id="dsAllowCorp"' + (s.allowCorpCustodian ? ' checked' : '') + '> نیروی شرکتی می‌تواند تحویل‌گیرنده باشد؟ (اگر «بله» شود، هشدار شرکتی نمی‌آید)</label>'
    + '<label>متن هشدار تحویل‌گیرنده شرکتی</label><input id="dsWarnCorp" value="' + esc(s.warnCorpCustodianText) + '">'
    + '<label><input type="checkbox" id="dsWarnOff"' + (s.warnOfficialBeneficiary ? ' checked' : '') + '> هشدار بهره‌بردار رسمی</label>'
    + '<label>متن هشدار بهره‌بردار رسمی</label><input id="dsWarnOffText" value="' + esc(s.warnOfficialBeneficiaryText) + '">'
    + '<label><input type="checkbox" id="dsBenReq"' + (s.beneficiaryRequired ? ' checked' : '') + '> بهره‌بردار اجباری باشد؟</label>'
    + '<label><input type="checkbox" id="dsWarnRet"' + (s.warnRetiredCustodian ? ' checked' : '') + '> هشدار تحویل‌گیرنده بازنشسته یا تعلیق‌شده</label>'
    + '<label>متن هشدار بازنشسته/تعلیق‌شده</label><input id="dsWarnRetText" value="' + esc(s.warnRetiredCustodianText) + '">'
    + '<p class="hint" id="dsStatus"></p>'
    + '<div class="row"><button class="btn ghost" id="dsSaveBtn" type="button">ثبت تنظیمات تحویل</button></div>';
  document.getElementById('dsSaveBtn').onclick = async () => {
    const st = document.getElementById('dsStatus');
    const body = { token: admin.token, allowCorpCustodian: document.getElementById('dsAllowCorp').checked, warnOfficialBeneficiary: document.getElementById('dsWarnOff').checked, beneficiaryRequired: document.getElementById('dsBenReq').checked, warnRetiredCustodian: document.getElementById('dsWarnRet').checked, warnCorpCustodianText: document.getElementById('dsWarnCorp').value.trim(), warnOfficialBeneficiaryText: document.getElementById('dsWarnOffText').value.trim(), warnRetiredCustodianText: document.getElementById('dsWarnRetText').value.trim() };
    const rr = await aiFetchJSON('/api/delivery-settings', { method: 'POST', body: JSON.stringify(body) }, 8000);
    if (!rr.ok) { st.textContent = 'خطا: ' + aiErrText(rr); return; }
    deliverySettingsCache = Object.assign({}, DELIVERY_SETTINGS_DEFAULTS, body);
    try { localStorage.setItem(DELIVERY_SETTINGS_KEY, JSON.stringify(deliverySettingsCache)); } catch (e) {}
    st.textContent = 'ثبت شد.';
  };
}
function fillBeneficiarySelect(sel, selectedId) {
  if (!sel) return;
  sel.innerHTML = userOptionsHtml(selectedId || '');
  attachPersonPicker(sel);
}
function initDelivForm() {""",
        'delivery settings js')
    rep(TPL, """    attachSearchPicker(document.getElementById('dUnit'), null, { placeholder: 'جست‌وجوی واحد…' }); /*VISUAL-FIX-v2.1*/
  }
  delivFillItems(null);""",
        """    attachSearchPicker(document.getElementById('dUnit'), null, { placeholder: 'جست‌وجوی واحد…' }); /*VISUAL-FIX-v2.1*/
  }
  fillBeneficiarySelect(document.getElementById('dBeneficiary'), '');
  delivFillItems(null);""",
        'initDelivForm beneficiary fill')
    rep(TPL, "  document.getElementById('dBeneficiary').value = '';",
        "  fillBeneficiarySelect(document.getElementById('dBeneficiary'), '');",
        'resetDelivForm beneficiary fill')
    rep(TPL, "  document.getElementById('dBeneficiary').value = r.beneficiary || '';",
        "  fillBeneficiarySelect(document.getElementById('dBeneficiary'), r.beneficiaryId || (users.find(x => norm(userFullName(x)) === norm(r.beneficiary || '')) || {}).id || '');",
        'editDelivery beneficiary fill')
    rep(TPL, "const beneficiary = document.getElementById('dBeneficiary').value.trim() || ((firstName + ' ' + lastName).trim());",
        """const benSel = document.getElementById('dBeneficiary');
  const benUser = benSel ? users.find(x => x.id === benSel.value) : null;
  const beneficiaryId = benUser ? benUser.id : '';
  const beneficiary = benUser ? userFullName(benUser) : ((firstName + ' ' + lastName).trim()); /*v2.11-DELIVERY: beneficiary is chosen from the personnel list; empty defaults to the custodian */""",
        'saveDelivery beneficiary from select')
    rep(TPL, """  err.textContent = '';
  const items = delivCollectItems(editingDelivId ? (deliveries.find(x => x.id === editingDelivId) || {}).items : null); /*STAGE2-P1: keep itemId/status/history on edit */""",
        """  err.textContent = '';
  /*v2.11-DELIVERY: warnings ask the human to confirm/cancel — none blocks
    the save. The beneficiary-required switch is the only hard check. */
  const ds = deliverySettings();
  if (ds.beneficiaryRequired && !beneficiaryId) { err.textContent = 'بهره‌بردار را از لیست پرسنل انتخاب کن.'; return; }
  if (employmentTypeEffective(custodian) === 'شرکتی' && !ds.allowCorpCustodian) { if (!confirm(ds.warnCorpCustodianText || 'تحویل‌گیرنده نیروی شرکتی است؛ ادامه بدهی؟')) return; }
  if (benUser && employmentTypeEffective(benUser) === 'رسمی' && ds.warnOfficialBeneficiary) { if (!confirm(ds.warnOfficialBeneficiaryText || 'این بهره‌بردار خودش امکان تحویل گرفتن کالا را دارد؛ ادامه بدهی؟')) return; }
  if ((custodian.status === 'بازنشسته' || custodian.status === 'تعلیق از خدمت') && ds.warnRetiredCustodian) { if (!confirm(ds.warnRetiredCustodianText || 'تحویل‌گیرنده بازنشسته یا تعلیق‌شده است؛ ادامه بدهی؟')) return; }
  const items = delivCollectItems(editingDelivId ? (deliveries.find(x => x.id === editingDelivId) || {}).items : null); /*STAGE2-P1: keep itemId/status/history on edit */""",
        'saveDelivery warnings')
    rep(TPL, '    custodianId: custodian.id, nationalId: nid, firstName, lastName, region, organization, unit, location, beneficiary,',
        '    custodianId: custodian.id, nationalId: nid, firstName, lastName, region, organization, unit, location, beneficiary, beneficiaryId,',
        'saveDelivery rec beneficiaryId')
    rep(TPL, 'ex.location = location; ex.beneficiary = beneficiary; ex.date = jalaliToISO(dateJ.jy, dateJ.jm, dateJ.jd);',
        'ex.location = location; ex.beneficiary = beneficiary; ex.beneficiaryId = beneficiaryId; ex.date = jalaliToISO(dateJ.jy, dateJ.jm, dateJ.jd);',
        'saveDelivery edit beneficiaryId')
    rep(TPL, "  d.beneficiary = d.beneficiary || '';",
        "  d.beneficiary = d.beneficiary || '';\n  d.beneficiaryId = d.beneficiaryId || ''; /*v2.11-DELIVERY: beneficiary is a personnel id */",
        'normalizeDelivery beneficiaryId')
    rep(TPL, """window.refreshAdminSettings = function () {
  refreshAdminSettingsV1();
  v2RenderAdminPanels();""",
        """window.refreshAdminSettings = function () {
  refreshAdminSettingsV1();
  v2RenderAdminPanels();
  document.querySelectorAll('[data-setsec="delivery"]').forEach(el => { if (el.classList.contains('set-card')) el.style.display = pencilIsSup() ? '' : 'none'; }); /*v2.11-DELIVERY: delivery settings are supervisor-only */""",
        'delivery card sup gating')

    # ---------- Go: nationalId uniqueness server-side ----------
    rep(WORK / 'records.go', 'func (s *server) applyRecordToState(rec recordSyncItem, idx *recordPosIndex) {',
        """func (s *server) applyRecordToState(rec recordSyncItem, idx *recordPosIndex) bool {
	// v2.11: a users record whose nationalId already belongs to a
	// different record is skipped (server-side uniqueness — the form
	// check alone lets imports/seeds create duplicates). Deletes and
	// empty-data records still apply.
	if rec.Collection == "users" && !rec.Deleted && len(rec.Data) > 0 {
		if nid := userNationalIDOf(rec.Data); nid != "" {
			if s.findUserByNationalIDLocked(nid, rec.ID) != nil {
				return false
			}
		}
	}""",
        'applyRecordToState bool + nid check')
    rep(WORK / 'records.go', """			if err := json.Unmarshal(rec.Data, &ts); err == nil {
				s.state.Cleared[rec.ID] = ts
			}
		}
	}
}""",
        """			if err := json.Unmarshal(rec.Data, &ts); err == nil {
				s.state.Cleared[rec.ID] = ts
			}
		}
	}
	return true
}

// normNationalIDDigits normalizes a nationalId for comparison: Persian /
// Arabic-Indic digits become Latin, everything else is dropped.
// (v2.11: server-side nationalId uniqueness.)
func normNationalIDDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + (r - '۰'))
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + (r - '٠'))
		}
	}
	return b.String()
}

// userNationalIDOf extracts the nationalId field of a user record.
func userNationalIDOf(raw json.RawMessage) string {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		return ""
	}
	var nid string
	_ = json.Unmarshal(m["nationalId"], &nid)
	return normNationalIDDigits(nid)
}

// findUserByNationalIDLocked returns the existing user record that holds
// this nationalId, excluding id (empty = no exclusion). Caller holds s.mu.
func (s *server) findUserByNationalIDLocked(nid, excludeID string) json.RawMessage {
	nid = normNationalIDDigits(nid)
	if nid == "" {
		return nil
	}
	for _, raw := range s.state.Users {
		if recordIDOf(raw) == excludeID {
			continue
		}
		if userNationalIDOf(raw) == nid {
			return raw
		}
	}
	return nil
}""",
        'applyRecordToState return true + nid helpers')
    rep(WORK / 'records.go', """		s.applyRecordToState(rec, idx)
		applied = append(applied, rec.Collection+":"+rec.ID)""",
        """		if !s.applyRecordToState(rec, idx) {
			// v2.11: duplicate nationalId — report the owner as the conflict.
			data := s.findUserByNationalIDLocked(userNationalIDOf(rec.Data), rec.ID)
			conflicts = append(conflicts, recordConflict{Collection: rec.Collection, ID: rec.ID, ServerVersion: curVer, ServerData: data})
			continue
		}
		applied = append(applied, rec.Collection+":"+rec.ID)""",
        'handleRecordsPost nid conflict')
    rep(WORK / 'ai.go', """	s.applyRecordToState(rec, idx)
	s.state.Version++""",
        """	if !s.applyRecordToState(rec, idx) {
		return fmt.Errorf("duplicate-national-id")
	}
	s.state.Version++""",
        'aiApplyRecord nid error')
    rep(WORK / 'roles.go', """func mergeUsersKeepServer(serverRows, clientRows []json.RawMessage) []json.RawMessage {
	byID := map[string]bool{}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range clientRows {
		byID[recordIDOf(raw)] = true
		out = append(out, raw)
	}""",
        """func mergeUsersKeepServer(serverRows, clientRows []json.RawMessage) []json.RawMessage {
	byID := map[string]bool{}
	// v2.11: a client row whose nationalId already belongs to a server
	// row of a different id is dropped — the server record wins, so a
	// whole-state POST can never re-introduce a duplicate nationalId.
	// A client row that IS the same record (same id) is kept.
	serverNIDOwner := map[string]string{}
	for _, raw := range serverRows {
		if nid := userNationalIDOf(raw); nid != "" {
			serverNIDOwner[nid] = recordIDOf(raw)
		}
	}
	clientNIDs := map[string]bool{}
	out := make([]json.RawMessage, 0, len(serverRows)+len(clientRows))
	for _, raw := range clientRows {
		byID[recordIDOf(raw)] = true
		if nid := userNationalIDOf(raw); nid != "" {
			if owner, ok := serverNIDOwner[nid]; ok && owner != recordIDOf(raw) {
				continue
			}
			if clientNIDs[nid] {
				continue
			}
			clientNIDs[nid] = true
		}
		out = append(out, raw)
	}""",
        'mergeUsersKeepServer nid dedup')
    rep(WORK / 'main.go', '\tmux.HandleFunc("/api/ai/settings", s.withCORS(s.handleAISettings))',
        '\tmux.HandleFunc("/api/ai/settings", s.withCORS(s.handleAISettings))\n\tmux.HandleFunc("/api/delivery-settings", s.withCORS(s.handleDeliverySettings)) /*v2.11-DELIVERY: supervisor-editable delivery warnings*/',
        'main.go delivery-settings route')


if __name__ == '__main__':
    main()
    print('apply_patch_v211: done')
