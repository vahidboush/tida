# patch_v228_ad_bulk.py — v2.28-AD-BULK-IMPORT (client side)
# «ایمپورت از AD» button in the users toolbar (sup-only) + the bulk-import
# dialog: counts up front, searchable paginated table (100/page), a header
# «انتخاب همه» tick selecting ALL matching rows across pages, a «فقط تازه‌ها»
# filter, an explicit «رکوردهای موجود هم به‌روز شوند» checkbox (default:
# existing personnel matched by nationalId are SKIPPED), batched import
# (200/save) with progress, per-batch results. Roster accounts NOT created.
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:80]}'
    t = t.replace(old, new)
# R1: button next to the CSV/XLSX import button in the users toolbar.
rep("""      <button class="btn" id="userImportBtn">""",
    """      <button class="btn" id="userAdBulkBtn">ایمپورت از AD</button>
      <button class="btn" id="userImportBtn">""", 1, 'R1')
# R2: binding next to the user-import binding (sup-only — bulk import creates
# personnel records, and creation is supervisor-only in v2.28).
rep("document.getElementById('userImportBtn').onclick = () => requireAdmin('ایمپورت کاربران', () => document.getElementById('userImportFile').click(), 'op'); /* v2.28-USER-IMPORT: same 'op' gating as the users export */",
    "document.getElementById('userImportBtn').onclick = () => requireAdmin('ایمپورت کاربران', () => document.getElementById('userImportFile').click(), 'op'); /* v2.28-USER-IMPORT: same 'op' gating as the users export */\ndocument.getElementById('userAdBulkBtn').onclick = () => requireAdmin('ایمپورت از AD', () => openAdBulkImport(), 'sup'); /* v2.28-AD-BULK-IMPORT: sup-only — bulk import creates personnel records */", 1, 'R2')
# R3: hide the button for non-supervisors (same two spots as refreshUserAddBtn).
rep("function refreshUserAddBtn() { const _ub = document.getElementById('userAddBtn'); if (_ub) _ub.style.display = pencilIsSup() ? '' : 'none'; } /* v2.28-NEW-USER-SUP-ONLY: «کاربر تازه» is supervisor-only — hidden for operators, refreshed at unlock */",
    "function refreshUserAddBtn() { const _ub = document.getElementById('userAddBtn'); if (_ub) _ub.style.display = pencilIsSup() ? '' : 'none'; } /* v2.28-NEW-USER-SUP-ONLY: «کاربر تازه» is supervisor-only — hidden for operators, refreshed at unlock */\nfunction refreshAdBulkBtn() { const _bb = document.getElementById('userAdBulkBtn'); if (_bb) _bb.style.display = pencilIsSup() ? '' : 'none'; } /* v2.28-AD-BULK-IMPORT: the bulk AD import button is supervisor-only */", 1, 'R3a')
rep("    try { refreshUserAddBtn(); } catch (e) {} /* v2.28-NEW-USER-SUP-ONLY */",
    "    try { refreshUserAddBtn(); } catch (e) {} /* v2.28-NEW-USER-SUP-ONLY */\n    try { refreshAdBulkBtn(); } catch (e) {} /* v2.28-AD-BULK-IMPORT */", 1, 'R3b')
# R4: the dialog + helpers, before the disable/enable-operator section.
rep("/* ---- disable / enable an operator (v2.13-TEST-OP) ---- */",
r'''/* ---- bulk import from AD (v2.28-AD-BULK-IMPORT) ----
   Dialog «ایمپورت از AD»: lists every person under BaseDN (LDAP paging,
   no cap — verified at 5000, unbounded by design). Counts up front,
   searchable paginated table (100/page), a header «انتخاب همه» tick that
   selects ALL matching rows across pages, a «فقط تازه‌ها» filter, and an
   explicit «رکوردهای موجود هم به‌روز شوند» checkbox (default: existing
   personnel matched by nationalId are SKIPPED). Import runs in batches
   of 200 saves with progress; one failed batch never loses the others.
   Roster/login accounts are NOT created here — personnel records only.
   On update, only the AD-sourced fields change — a supervisor-fixed
   employment type is never clobbered back to «رسمی». */
let adBulkList = [], adBulkSel = {}, adBulkPage = 0, adBulkQ = '', adBulkOnlyNew = false;
let AD_BULK_PAGE = 100, AD_BULK_BATCH = 200; /* v2.28-AD-BULK-IMPORT: let, not const — the driver shrinks the page size to prove select-all spans pages */
function adBulkClass(p) {
  const sam = normNationalId(p.sam || '');
  if (sam.length !== 10) return { ok: false, reason: 'کد ملی (SAM) ده رقمی نیست' };
  if (p.disabled) return { ok: false, reason: 'حساب در AD غیرفعال است' };
  if (p.locked) return { ok: false, reason: 'حساب در AD قفل است' };
  return { ok: true, sam };
}
function adBulkExisting(p) {
  const sam = normNationalId(p.sam || '');
  return users.some(u => normNationalId(u.nationalId || '') === sam);
}
function adBulkFiltered() {
  const q = norm(adBulkQ || '');
  return adBulkList.filter(p => {
    if (adBulkOnlyNew && adBulkExisting(p)) return false;
    if (!q) return true;
    return norm((p.displayName || '') + ' ' + (p.firstName || '') + ' ' + (p.lastName || '') + ' ' + (p.sam || '') + ' ' + (p.department || '')).indexOf(q) >= 0;
  });
}
function adBulkRender() {
  const counts = document.getElementById('adBulkCounts');
  const tbl = document.getElementById('adBulkTable');
  const pg = document.getElementById('adBulkPager');
  if (!tbl) return;
  let imp = 0, ex = 0, ne = 0, exd = 0;
  adBulkList.forEach(p => {
    const c = adBulkClass(p);
    if (!c.ok) { exd++; return; }
    imp++;
    if (adBulkExisting(p)) ex++; else ne++;
  });
  if (counts) counts.innerHTML = 'کل AD: <b>' + faNum(adBulkList.length) + '</b> — قابل ایمپورت: <b>' + faNum(imp) + '</b> — از قبل در لیست: <b>' + faNum(ex) + '</b> — تازه: <b>' + faNum(ne) + '</b> — غیرفعال یا نامعتبر: <b>' + faNum(exd) + '</b>';
  const f = adBulkFiltered();
  const pages = Math.max(1, Math.ceil(f.length / AD_BULK_PAGE));
  if (adBulkPage >= pages) adBulkPage = pages - 1;
  const rows = f.slice(adBulkPage * AD_BULK_PAGE, (adBulkPage + 1) * AD_BULK_PAGE);
  const impF = f.filter(p => adBulkClass(p).ok);
  const allSel = impF.length > 0 && impF.every(p => adBulkSel[normNationalId(p.sam || '')]);
  let h = '<table class="tbl"><thead><tr><th style="width:34px"><input type="checkbox" id="adBulkAll" ' + (allSel ? 'checked' : '') + ' title="انتخاب همه"></th><th>نام</th><th>کد ملی</th><th>واحد</th><th>وضعیت</th></tr></thead><tbody>';
  rows.forEach(p => {
    const c = adBulkClass(p);
    const sam = normNationalId(p.sam || '');
    const name = esc(((p.firstName || '') + ' ' + (p.lastName || '')).trim() || (p.displayName || ''));
    if (!c.ok) {
      h += '<tr style="opacity:.55"><td></td><td>' + name + '</td><td dir="ltr">' + esc(p.sam || '') + '</td><td>' + esc(p.department || '—') + '</td><td>' + esc(c.reason) + '</td></tr>';
    } else {
      const isEx = adBulkExisting(p);
      h += '<tr><td><input type="checkbox" data-adbulk="' + esc(sam) + '"' + (adBulkSel[sam] ? ' checked' : '') + '></td><td>' + name + '</td><td dir="ltr">' + esc(sam) + '</td><td>' + esc(p.department || '—') + '</td><td>' + (isEx ? 'از قبل در لیست' : 'تازه') + '</td></tr>';
    }
  });
  h += '</tbody></table>';
  tbl.innerHTML = h;
  if (pg) pg.innerHTML = '<button class="btn btn-sm" id="adBulkPrev" type="button"' + (adBulkPage <= 0 ? ' disabled' : '') + '>‹ قبلی</button> <span class="meta">صفحه ' + faNum(adBulkPage + 1) + ' از ' + faNum(pages) + ' (' + faNum(f.length) + ' ردیف)</span> <button class="btn btn-sm" id="adBulkNext" type="button"' + (adBulkPage >= pages - 1 ? ' disabled' : '') + '>بعدی ›</button>';
  const all = document.getElementById('adBulkAll');
  if (all) all.onchange = () => {
    impF.forEach(p => { const s = normNationalId(p.sam || ''); if (all.checked) adBulkSel[s] = true; else delete adBulkSel[s]; });
    adBulkRender();
  };
  tbl.querySelectorAll('[data-adbulk]').forEach(cb => cb.onchange = () => {
    if (cb.checked) adBulkSel[cb.dataset.adbulk] = true; else delete adBulkSel[cb.dataset.adbulk];
    adBulkRender();
  });
  const pv = document.getElementById('adBulkPrev');
  if (pv) pv.onclick = () => { if (adBulkPage > 0) { adBulkPage--; adBulkRender(); } };
  const nx = document.getElementById('adBulkNext');
  if (nx) nx.onclick = () => { adBulkPage++; adBulkRender(); };
}
function adBulkToUser(p) {
  const sam = normNationalId(p.sam || '');
  return { id: 'U-AD-' + sam, nationalId: sam, firstName: p.firstName || '', lastName: p.lastName || '', unit: p.department || '', post: '', ou: p.ou || '', office: p.office || '', internalPhone: p.phone || '', orgTitle: p.title || '', status: 'در حال کار', employmentType: 'رسمی', employmentTypeSet: false, note: 'واردشده از AD', adDn: p.dn || '', adSam: sam, accesses: [] };
}
async function adBulkDoImport() {
  const go = document.getElementById('adBulkGo');
  const prog = document.getElementById('adBulkProg');
  const res = document.getElementById('adBulkResult');
  const upd = (document.getElementById('adBulkUpdateExisting') || {}).checked;
  const sel = adBulkList.filter(p => adBulkSel[normNationalId(p.sam || '')] && adBulkClass(p).ok);
  if (!sel.length) { toast('چیزی انتخاب نشده است.'); return; }
  if (go) go.disabled = true;
  let added = 0, updated = 0, skipped = 0;
  const failedBatches = [];
  const batches = [];
  for (let i = 0; i < sel.length; i += AD_BULK_BATCH) batches.push(sel.slice(i, i + AD_BULK_BATCH));
  for (let bi = 0; bi < batches.length; bi++) {
    if (prog) prog.textContent = 'دسته ' + faNum(bi + 1) + ' از ' + faNum(batches.length) + ' — در حال ذخیره…';
    let batchAdded = 0, batchUpdated = 0, batchSkipped = 0;
    batches[bi].forEach(p => {
      const sam = normNationalId(p.sam || '');
      const ex = users.find(u => normNationalId(u.nationalId || '') === sam);
      if (ex) {
        if (!upd) { batchSkipped++; return; }
        const nu = adBulkToUser(p);
        ex.firstName = nu.firstName; ex.lastName = nu.lastName; ex.unit = nu.unit;
        ex.ou = nu.ou; ex.office = nu.office; ex.internalPhone = nu.internalPhone;
        ex.orgTitle = nu.orgTitle; ex.adDn = nu.adDn; ex.adSam = nu.adSam;
        batchUpdated++;
      } else {
        users.push(adBulkToUser(p));
        batchAdded++;
      }
    });
    try {
      await store.save();
      added += batchAdded; updated += batchUpdated; skipped += batchSkipped;
    } catch (e) {
      failedBatches.push(bi + 1);
      // The batch stays applied locally; the next save retries it.
    }
  }
  if (prog) prog.textContent = '';
  const parts = ['افزوده: ' + faNum(added), 'به‌روز: ' + faNum(updated), 'ردشده: ' + faNum(skipped)];
  if (failedBatches.length) parts.push('دسته‌های ناموفق: ' + failedBatches.map(faNum).join('، ') + ' (در ذخیره بعدی دوباره تلاش می‌شود)');
  if (res) res.innerHTML = '<p class="meta">' + parts.join(' — ') + '</p>';
  toast(parts.join(' — '));
  try { renderUsers(); } catch (e) {}
  adBulkRender();
  if (go) go.disabled = false;
}
async function openAdBulkImport() {
  if (!pencilIsSup()) { toast('ایمپورت گروهی از AD فقط با سرپرست است.'); return; } /* v2.28-AD-BULK-IMPORT */
  adBulkList = []; adBulkSel = {}; adBulkPage = 0; adBulkQ = ''; adBulkOnlyNew = false;
  openAdminDlg('ایمپورت از AD',
    '<p class="hint">همه پرسنل AD (بدون سقف) — قابل ایمپورت یعنی کد ملی ده‌رقمی و حساب فعال؛ رکوردهای موجود به‌صورت پیش‌فرض رد می‌شوند.</p>' +
    '<div id="adBulkCounts" class="meta">در حال دریافت فهرست از AD…</div>' +
    '<div class="row" style="margin-top:8px"><input id="adBulkQ" placeholder="جست‌وجوی نام، کد ملی، واحد…" style="flex:1"><label class="meta" style="display:flex;align-items:center;gap:4px"><input type="checkbox" id="adBulkOnlyNew"> فقط تازه‌ها</label></div>' +
    '<div class="row"><label class="meta" style="display:flex;align-items:center;gap:4px"><input type="checkbox" id="adBulkUpdateExisting"> رکوردهای موجود هم به‌روز شوند</label></div>' +
    '<div id="adBulkTable" style="margin-top:8px;max-height:320px;overflow:auto"></div>' +
    '<div id="adBulkPager" class="row" style="margin-top:6px"></div>' +
    '<div id="adBulkProg" class="meta" style="margin-top:6px"></div>' +
    '<div id="adBulkResult" style="margin-top:4px"></div>',
    '<button class="btn accent" id="adBulkGo" type="button">ایمپورت انتخاب‌شده‌ها</button><button class="btn ghost" id="adBulkClose" type="button">بستن</button>');
  document.getElementById('adBulkClose').onclick = () => closeAdminDlg();
  document.getElementById('adBulkGo').onclick = () => adBulkDoImport();
  document.getElementById('adBulkQ').oninput = ev => { adBulkQ = ev.target.value || ''; adBulkPage = 0; adBulkRender(); };
  document.getElementById('adBulkOnlyNew').onchange = ev => { adBulkOnlyNew = !!ev.target.checked; adBulkPage = 0; adBulkRender(); };
  try {
    const r = await store._fetch('/api/ad/users/import-list', { method: 'POST', body: JSON.stringify({ token: admin.token }) }, 60000);
    const d = await r.json().catch(() => ({}));
    if (!d.ok || !Array.isArray(d.users)) {
      const c = document.getElementById('adBulkCounts');
      if (c) c.textContent = 'دریافت فهرست ناموفق بود' + (d.messageFa ? ': ' + d.messageFa : '') + ' — ' + (d.hintFa || '');
      return;
    }
    adBulkList = d.users;
    adBulkRender();
  } catch (e) {
    const c = document.getElementById('adBulkCounts');
    if (c) c.textContent = 'سرور در دسترس نیست.';
  }
}

/* ---- disable / enable an operator (v2.13-TEST-OP) ---- */''', 1, 'R4')
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-AD-BULK OK')
