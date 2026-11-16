#!/usr/bin/env python3
"""v2.28 USERS import (CSV/XLSX) — template patch.
- Import buttons next to the users export buttons (same requireAdmin 'op'
  gating as the export), hint + #userImportResult box.
- processUserImport: the app's own export format round-trips (rows group by
  national ID, access rows merge per person); match by nationalId (update in
  place) else add with a fresh id; invalid rows rejected with reasons, never
  crash; result summary like delivImportResult. Roster untouched.
- Reuses parseCSVText / parseXLSXBuffer / parseImportDate.
- Exposes window.__userImport for the driver tests.
Anchors are unique strings; fail-loud if any is missing/ambiguous.
Usage: python3 patch_v228_userimport.py   (from ~/workspace/kb-app/v2)
"""
import sys

TPL = 'work/template-v2.html'
with open(TPL, encoding='utf-8') as f:
    text = f.read()

def rep_once(old, new, label):
    global text
    n = text.count(old)
    if n != 1:
        print('FAIL %s: pattern found %d times, expected 1' % (label, n))
        sys.exit(1)
    text = text.replace(old, new)
    print('ok', label)

# ---------- 1. HTML: import button + file input inside the users toolbar ----------
lines = text.split('\n')
csv_idx = None
for i, ln in enumerate(lines):
    if 'id="userCsvBtn"' in ln:
        csv_idx = i
        break
if csv_idx is None:
    print('FAIL html: userCsvBtn line not found'); sys.exit(1)
# the toolbar closes at the first line starting with 4 spaces + </div> after csv_idx
close_idx = None
for j in range(csv_idx + 1, len(lines)):
    if lines[j] == '    </div>':
        close_idx = j
        break
if close_idx is None:
    print('FAIL html: toolbar close not found'); sys.exit(1)
import_btn = ('      <button class="btn" id="userImportBtn"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> ایمپورت</button>\n'
              '      <input type="file" id="userImportFile" accept=".xlsx,.csv" hidden>')
hint = ('    <p class="hint">ایمپورت کاربران: فایل اکسل (.xlsx) یا CSV با همان ستون‌های خروجی (ردیف، نام، نام خانوادگی، کد ملی، واحد، پست سازمانی، OU، Office، تلفن داخلی، وضعیت، تاریخ تغییر وضعیت، تاریخ بازگشت، دسترسی، دارد؟، توضیحات دسترسی، یادداشت). هر کاربر چند ردیف دارد (یک ردیف برای هر دسترسی) و ردیف‌ها با کد ملی یکی می‌شوند؛ فایل تک‌ردیفی برای هر نفر هم پذیرفته می‌شود. کد ملی ۱۰ رقمی (ارقام فارسی هم قبول است)؛ رکورد تازه به کد ملی نیاز دارد. تاریخ شمسی (۱۴۰۵/۰۸/۱۷) یا میلادی (2026-11-08) پذیرفته می‌شود؛ ستون «ردیف» نادیده گرفته می‌شود. ستون اختیاری «نوع استخدام» (رسمی/شرکتی) اگر نباشد رسمی در نظر گرفته می‌شود. حساب‌های ورود (roster) جزو این ایمپورت نیستند.</p>\n'
        '    <div id="userImportResult"></div>')
lines[csv_idx] = lines[csv_idx] + '\n' + import_btn
lines.insert(close_idx + 1, hint)
text = '\n'.join(lines)
print('ok html: import button + hint + result div')

# ---------- 2. JS: import implementation after the export bindings ----------
JS_ANCHOR = """document.getElementById('userCsvBtn').onclick = () => requireAdmin('خروجی CSV کاربران', () => exportUsers('csv'), 'op') /*VISUAL-FIX-v2.1: role-based reporting — data is role-scoped, button is not sup-locked */;"""
JS_NEW = JS_ANCHOR + """

/* ---- users import (v2.28-USER-IMPORT) ---- */
// ایمپورت کاربران از CSV/XLSX با همان ستون‌های خروجی؛ ردیف‌ها با کد ملی یکی
// می‌شوند و دسترسی‌ها برای هر نفر جمع می‌شوند. کاربر موجود با کد ملی به‌روز
// می‌شود، بقیه با شناسه تازه اضافه می‌شوند. ردیف نامعتبر با دلیل رد می‌شود
// و هرگز کرش نمی‌کند. حساب‌های ورود (roster) جزو این ایمپورت نیستند.
function _impMapUserHeaders(headerRow) {
  const wanted = USER_EXPORT_HEADERS.concat(['نوع استخدام']);
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const nh = norm(h);
    wanted.forEach(w => { if (nh === norm(w) && map[w] === undefined) map[w] = i; });
  });
  return { map, missing: wanted.filter(w => map[w] === undefined) };
}
function processUserImport(rows) {
  const sum = { added: 0, updated: 0, rejected: [], warnings: [], unknownPosts: [], unknownUnits: [], paddedNids: 0, totalRows: 0, error: '' };
  if (!rows || !rows.length) { sum.error = 'فایل خالی است.'; return sum; }
  const hm = _impMapUserHeaders(rows[0]);
  const missingReq = ['نام', 'نام خانوادگی', 'کد ملی'].filter(c => hm.map[c] === undefined);
  if (missingReq.length) { sum.error = 'ستون‌های لازم پیدا نشد: ' + missingReq.join('، '); return sum; }
  const map = hm.map;
  const hasEmp = map['نوع استخدام'] !== undefined;
  const unitSet = new Set(allUnits());
  const byNid = new Map();
  users.forEach(u => { const n = normNationalId(u.nationalId || ''); if (n) byNid.set(n, u); });
  const groups = new Map(); const groupOrder = [];
  rows.slice(1).forEach((row, idx) => {
    const fileRow = idx + 2;
    sum.totalRows++;
    const get = c => (map[c] === undefined ? '' : String(row[map[c]] == null ? '' : row[map[c]]).trim());
    const firstName = get('نام'), lastName = get('نام خانوادگی');
    let nid = normNationalId(get('کد ملی'));
    if (/^[0-9]{9}$/.test(nid)) { nid = '0' + nid; sum.paddedNids++; }
    if (!firstName || !lastName) { sum.rejected.push({ row: fileRow, why: 'نام یا نام خانوادگی خالی است' }); return; }
    if (!nid) { sum.rejected.push({ row: fileRow, why: 'کد ملی ندارد (رکورد تازه به کد ملی ۱۰ رقمی نیاز دارد)' }); return; }
    if (!isValidNationalId(nid)) { sum.rejected.push({ row: fileRow, why: 'کد ملی باید دقیقاً ۱۰ رقم باشد' }); return; }
    let g = groups.get(nid);
    if (!g) {
      g = { nationalId: nid, firstName, lastName, unit: get('واحد'), post: get('پست سازمانی'), ou: get('OU'), office: get('Office'), internalPhone: get('تلفن داخلی'), status: get('وضعیت'), statusDate: get('تاریخ تغییر وضعیت'), returnDate: get('تاریخ بازگشت'), note: get('یادداشت'), empType: hasEmp ? get('نوع استخدام') : '', accesses: [] };
      groups.set(nid, g); groupOrder.push(nid);
    } else {
      const clash = (a, b) => a && b && norm(a) !== norm(b);
      if (clash(g.firstName, firstName) || clash(g.lastName, lastName)) { sum.rejected.push({ row: fileRow, why: 'نام با ردیف‌های همین کد ملی نمی‌خواند' }); return; }
      if (!g.unit) g.unit = get('واحد');
      if (!g.post) g.post = get('پست سازمانی');
      if (!g.ou) g.ou = get('OU');
      if (!g.office) g.office = get('Office');
      if (!g.internalPhone) g.internalPhone = get('تلفن داخلی');
      if (!g.status) g.status = get('وضعیت');
      if (!g.statusDate) g.statusDate = get('تاریخ تغییر وضعیت');
      if (!g.returnDate) g.returnDate = get('تاریخ بازگشت');
      if (!g.note) g.note = get('یادداشت');
      if (!g.empType && hasEmp) g.empType = get('نوع استخدام');
    }
    const accTitle = get('دسترسی');
    if (accTitle) {
      const cat = ACCESS_CATALOG.find(c => c.title === accTitle || c.key === accTitle);
      if (!cat) { sum.warnings.push({ row: fileRow, why: 'دسترسی «' + accTitle + '» در فهرست نیست؛ نادیده گرفته شد' }); }
      else {
        const has = get('دارد؟');
        const checked = has === 'بله' || has === 'yes' || has === 'true' || has === '1' || has === '✓';
        g.accesses.push({ key: cat.key, checked, note: get('توضیحات دسترسی') });
      }
    }
  });
  let idSeq = 0;
  const usedIds = new Set(users.map(u => u.id));
  groupOrder.forEach(nid => {
    const g = groups.get(nid);
    const ex = byNid.get(nid);
    let postVal = '';
    if (g.post) {
      const p = posts.find(p => p.name === g.post);
      if (p) postVal = p.id;
      else { postVal = g.post; if (!sum.unknownPosts.some(x => x.name === g.post)) sum.unknownPosts.push({ name: g.post }); }
    }
    if (g.unit && !unitSet.has(g.unit) && !sum.unknownUnits.some(x => x.name === g.unit)) sum.unknownUnits.push({ name: g.unit });
    const statusDateIso = g.statusDate ? parseImportDate(g.statusDate) : null;
    const returnDateIso = g.returnDate ? parseImportDate(g.returnDate) : null;
    if (g.statusDate && !statusDateIso) sum.warnings.push({ row: 0, why: 'تاریخ تغییر وضعیت «' + g.statusDate + '» برای کد ملی ' + nid + ' خوانده نشد' });
    if (g.returnDate && !returnDateIso) sum.warnings.push({ row: 0, why: 'تاریخ بازگشت «' + g.returnDate + '» برای کد ملی ' + nid + ' خوانده نشد' });
    if (ex) {
      if (g.firstName) ex.firstName = g.firstName;
      if (g.lastName) ex.lastName = g.lastName;
      if (g.unit) ex.unit = g.unit;
      if (postVal) ex.post = postVal;
      if (g.ou) ex.ou = g.ou;
      if (g.office) ex.office = g.office;
      if (g.internalPhone) ex.internalPhone = g.internalPhone;
      if (g.status) ex.status = g.status;
      if (statusDateIso) ex.statusDate = statusDateIso;
      if (returnDateIso) ex.returnDate = returnDateIso;
      if (g.note) ex.note = g.note;
      if (hasEmp && g.empType) { ex.employmentType = g.empType === 'شرکتی' ? 'شرکتی' : 'رسمی'; ex.employmentTypeSet = true; }
      g.accesses.forEach(a => {
        const slot = (ex.accesses || []).find(x => x.key === a.key);
        if (slot) { slot.checked = a.checked; slot.note = a.note; }
        else (ex.accesses = ex.accesses || []).push({ key: a.key, title: accessTitle(a.key), checked: a.checked, note: a.note });
      });
      normalizeUser(ex);
      sum.updated++;
    } else {
      let id = '';
      do { id = 'U' + Date.now().toString(36) + (1000 + idSeq++) + Math.floor(Math.random() * 900); } while (usedIds.has(id));
      usedIds.add(id);
      const rec = normalizeUser({
        id, nationalId: nid, firstName: g.firstName, lastName: g.lastName,
        unit: g.unit || '', post: postVal, ou: g.ou || '', office: g.office || '',
        internalPhone: g.internalPhone || '', status: g.status || 'در حال کار',
        statusDate: statusDateIso || todayISO(), returnDate: returnDateIso || '',
        note: g.note || '',
        employmentType: (hasEmp && g.empType === 'شرکتی') ? 'شرکتی' : 'رسمی',
        employmentTypeSet: !!(hasEmp && g.empType),
        accesses: ACCESS_CATALOG.map(c => {
          const got = g.accesses.find(a => a.key === c.key);
          return { key: c.key, title: c.title, checked: !!(got && got.checked), note: (got && got.note) || '' };
        })
      });
      users.unshift(rec);
      byNid.set(nid, rec);
      sum.added++;
    }
  });
  if (sum.added || sum.updated) { store.save(); renderUserList(); }
  if ((sum.added || sum.updated || (!sum.error && sum.totalRows > 0)) && typeof logChange === 'function') {
    logChange('import', 'user', 'ایمپورت کاربران',
      faNum(sum.added) + ' تازه، ' + faNum(sum.updated) + ' به‌روز شد' +
      (sum.rejected.length ? '، ' + faNum(sum.rejected.length) + ' نامعتبر' : ''));
  }
  return sum;
}
function renderUserImportSummary(sum) {
  const el = document.getElementById('userImportResult');
  if (!el) return;
  if (sum.error) {
    el.innerHTML = '<div class="err">' + esc(sum.error) + '</div>';
    toast('ایمپورت انجام نشد.');
    return;
  }
  const listHtml = (title, arr) => {
    if (!arr.length) return '';
    const shown = arr.slice(0, 30);
    return '<p><b>' + esc(title) + '</b></p><ul>' +
      shown.map(x => '<li>' + (x.row ? 'ردیف ' + faNum(x.row) + ' — ' : '') + esc(x.why) + '</li>').join('') +
      (arr.length > 30 ? '<li>و ' + faNum(arr.length - 30) + ' مورد دیگر…</li>' : '') + '</ul>';
  };
  const namesHtml = (title, arr, note) => {
    if (!arr.length) return '';
    return '<p><b>' + esc(title) + '</b> ' + arr.slice(0, 30).map(x => esc(x.name)).join('، ') + (note ? ' — ' + esc(note) : '') + '</p>';
  };
  el.innerHTML = '<div class="card" style="margin-top:10px"><h3 style="margin-top:0">نتیجه ایمپورت</h3>' +
    '<p>' + faNum(sum.added) + ' کاربر تازه اضافه شد • ' + faNum(sum.updated) + ' کاربر به‌روز شد • ' + faNum(sum.rejected.length) + ' ردیف نامعتبر رد شد</p>' +
    (sum.paddedNids ? '<p>نکته: ' + faNum(sum.paddedNids) + ' کد ملی ۹ رقمی بود و صفر اول آن اضافه شد (در اکسل صفر اول می‌افتد).</p>' : '') +
    namesHtml('پست‌های ناشناخته (نام خام ذخیره شد):', sum.unknownPosts, '') +
    namesHtml('واحدهای خارج از فهرست (همان‌طور ذخیره شد):', sum.unknownUnits, 'برای انتخاب‌شدن در فرم‌ها اول از تنظیمات اضافه‌اش کن') +
    listHtml('ردیف‌های نامعتبر — ثبت نشد:', sum.rejected) +
    listHtml('هشدارها:', sum.warnings) +
    '</div>';
  toast('ایمپورت کاربران: ' + faNum(sum.added) + ' تازه، ' + faNum(sum.updated) + ' به‌روز، ' + faNum(sum.rejected.length) + ' نامعتبر.');
}
async function importUserFile(file) {
  const name = (file.name || '').toLowerCase();
  const ab = await file.arrayBuffer();
  let rows;
  if (name.endsWith('.csv')) rows = parseCSVText(new TextDecoder('utf-8').decode(new Uint8Array(ab)));
  else if (name.endsWith('.xlsx')) rows = await parseXLSXBuffer(ab);
  else throw new Error('فقط فایل .xlsx یا .csv');
  return processUserImport(rows);
}
document.getElementById('userImportBtn').onclick = () => requireAdmin('ایمپورت کاربران', () => document.getElementById('userImportFile').click(), 'op'); /* v2.28-USER-IMPORT: same 'op' gating as the users export */
document.getElementById('userImportFile').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  const res = document.getElementById('userImportResult');
  if (window.__userImportBusy) return;
  window.__userImportBusy = true;
  if (res) res.innerHTML = '<p class="hint">در حال خواندن فایل…</p>';
  try {
    const sum = await importUserFile(f);
    renderUserImportSummary(sum);
  } catch (e) {
    if (res) res.innerHTML = '<div class="err">خواندن فایل ناموفق بود. مطمئن شوید فایل اکسل یا CSV با ستون‌های خروجی کاربران است.</div>';
    toast('خواندن فایل ناموفق بود.');
  }
  window.__userImportBusy = false;
});
window.__userImport = { parseCSVText, parseXLSXBuffer, processUserImport, parseImportDate, renderUserImportSummary };"""

rep_once(JS_ANCHOR, JS_NEW, 'js: import implementation')

with open(TPL, 'w', encoding='utf-8') as f:
    f.write(text)
print('PATCH-V228-USERIMPORT OK')
