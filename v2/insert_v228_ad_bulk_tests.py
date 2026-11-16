# insert_v228_ad_bulk_tests.py — V228-121..130 (bulk AD import + 5000 scale)
# Anchor: the V228-55 console check at the end of run(). Idempotent.
# Note: the lock block (V228-116..120) already inserted before V228-55, so
# this block goes after it (order in the file: 116..120, then 121..130).
P = 'driver/check-v228.js'
t = open(P, encoding='utf-8').read()
ANCHOR = "  check('V228-55 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);"
assert t.count(ANCHOR) == 1, f'anchor count {t.count(ANCHOR)}'
assert 'V228-121' not in t, 'already inserted'
BLOCK = r'''
  // ---- v2.28-AD-BULK-IMPORT: V228-121..130 ----
  const sup121 = await loginAs('supervisor', '1234', 'sup');
  const supTok121 = sup121.token || '';
  // V228-121: open the dialog — counts up front, past the old 50-cap.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAdBulkBtn').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const c = document.getElementById('adBulkCounts'); return c ? c.textContent : ''; })()`);
    return tx.indexOf('در حال دریافت') < 0;
  }, 60000, 'bulk counts');
  const counts121 = await ev(`(function(){ const c = document.getElementById('adBulkCounts'); return c ? c.textContent : ''; })()`); /* waitFor returns true, not the value */
  const nums121 = (counts121 || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).match(/\d+/g) || [];
  // counts order: total, importable, existing, new, excluded.
  const tot121 = +(nums121[0] || 0), imp121 = +(nums121[1] || 0), ex121 = +(nums121[2] || 0), ne121 = +(nums121[3] || 0), xd121 = +(nums121[4] || 0);
  check('V228-121 bulk dialog counts: total past the 50-cap, importable + excluded == total, new + existing == importable',
    tot121 > 50 && imp121 + xd121 === tot121 && ne121 + ex121 === imp121 && xd121 >= 4,
    JSON.stringify({ counts121, tot121, imp121, ex121, ne121, xd121 }));
  // V228-122: search by SAM finds exactly that row, with an enabled checkbox.
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '0099888001'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(500);
  const srch122 = await evj(`(function(){ const rows = document.querySelectorAll('#adBulkTable tbody tr'); const cb = document.querySelector('[data-adbulk="0099888001"]'); return JSON.stringify({ rows: rows.length, cb: cb ? !cb.disabled : null, txt: rows.length ? rows[0].textContent : '' }); })()`);
  const s122 = srch122; /* evj already parsed */
  check('V228-122 search by SAM finds exactly that row with an enabled checkbox', s122.rows === 1 && s122.cb === true && s122.txt.indexOf('کاربر تست 1') >= 0, JSON.stringify(s122));
  // V228-123: select-all across pages (page size shrunk to 2 for the test).
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); AD_BULK_PAGE = 2; adBulkPage = 0; adBulkRender(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adBulkAll').click(); return 'ok'; })()`);
  await sleep(500);
  const sel123 = await evj(`(function(){
    const pages = Math.max(1, Math.ceil(adBulkFiltered().length / AD_BULK_PAGE));
    let pagesWithCb = 0, allChecked = true;
    for (let p = 0; p < pages; p++) {
      adBulkPage = p; adBulkRender();
      const cbs = document.querySelectorAll('#adBulkTable [data-adbulk]');
      if (!cbs.length) continue;
      pagesWithCb++;
      cbs.forEach(cb => { if (!cb.checked) allChecked = false; });
    }
    return JSON.stringify({ n: Object.keys(adBulkSel).length, page2checked: allChecked && pagesWithCb >= 2, pagesWithCb });
  })()`);
  const s123 = sel123; /* evj already parsed */
  await ev(`(function(){ document.getElementById('adBulkAll').click(); AD_BULK_PAGE = 100; adBulkPage = 0; adBulkRender(); return 'ok'; })()`);
  await sleep(400);
  const cleared123 = await evj(`(function(){ return Object.keys(adBulkSel).length; })()`);
  check('V228-123 header «انتخاب همه» selects ALL matching rows across pages (page 2 rows checked too), and unchecking clears all',
    s123.n === imp121 && s123.page2checked === true && +cleared123 === 0,
    JSON.stringify({ s123, cleared123, imp121 }));
  // V228-124: «فقط تازه‌ها» hides the already-listed test user 0099887721.
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '0099887721'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(400);
  const before124 = await evj(`(function(){ return document.querySelectorAll('#adBulkTable tbody tr').length; })()`);
  await ev(`(function(){ document.getElementById('adBulkOnlyNew').click(); return 'ok'; })()`);
  await sleep(400);
  const after124 = await evj(`(function(){ return document.querySelectorAll('#adBulkTable tbody tr').length; })()`);
  await ev(`(function(){ document.getElementById('adBulkOnlyNew').click(); const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(400);
  check('V228-124 «فقط تازه‌ها» hides the already-listed user (1 row -> 0)', +before124 === 1 && +after124 === 0, 'before=' + before124 + ' after=' + after124);
  // V228-125: import 3 selected bulk users (batch of 3) — personnel records, no roster.
  for (const sam of ['0099888001', '0099888002', '0099888003']) {
    await ev(`(function(){ const cb = document.querySelector('[data-adbulk="${sam}"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
    await sleep(200);
  }
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('افزوده') >= 0;
  }, 60000, 'bulk import result');
  const res125 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const imp125 = await evj(`(function(){ const got = ['0099888001', '0099888002', '0099888003'].map(sam => { const u = users.find(x => x.nationalId === sam); return u ? { id: u.id, status: u.status, note: u.note } : null; }); const rosterHit = (admin.roster || []).some(r => ['0099888001', '0099888002', '0099888003'].indexOf(r.username) >= 0); return JSON.stringify({ got, rosterHit }); })()`);
  const i125 = imp125; /* evj already parsed */
  const stSup125 = (await api('/api/state', supTok121)).body || {};
  const landed125 = ['0099888001', '0099888002', '0099888003'].every(sam => (stSup125.users || []).some(u => u.nationalId === sam && u.id === 'U-AD-' + sam));
  check('V228-125 importing 3 selected bulk users creates personnel records (U-AD- ids, status + note) and no roster accounts',
    (res125 || '').indexOf('۳') >= 0 && i125.got.every(g => g && g.id.indexOf('U-AD-') === 0 && g.status === 'در حال کار' && g.note === 'واردشده از AD') && i125.rosterHit === false && landed125 === true,
    JSON.stringify({ res125, i125, landed125 }));
  // V228-126: skip-existing default — the same 3 + 2 new ones: 2 added, 3 skipped.
  for (const sam of ['0099888001', '0099888002', '0099888003', '0099888004', '0099888005']) {
    await ev(`(function(){ const cb = document.querySelector('[data-adbulk="${sam}"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
    await sleep(200);
  }
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('ردشده: ۳') >= 0;
  }, 60000, 'bulk skip result');
  const res126 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const has126 = await evj(`(function(){ return JSON.stringify(['0099888004', '0099888005'].map(sam => !!users.find(x => x.nationalId === sam))); })()`);
  check('V228-126 existing personnel are skipped by default (2 added, 3 skipped)', !!res126 && (res126 || '').indexOf('افزوده: ۲') >= 0 && Array.isArray(has126) && has126.length === 2 && has126[0] === true && has126[1] === true, JSON.stringify({ res126, has126 }));
  // V228-127: update-existing — change a unit locally, re-import with the box: AD wins.
  await ev(`(function(){ const u = users.find(x => x.nationalId === '0099888001'); if (u) u.unit = 'منطقه ۹۹'; adBulkSel = {}; adBulkRender(); document.getElementById('adBulkUpdateExisting').checked = true; const cb = document.querySelector('[data-adbulk="0099888001"]'); if (cb && !cb.checked) cb.click(); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ document.getElementById('adBulkGo').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`);
    return tx.indexOf('به‌روز: ۱') >= 0;
  }, 60000, 'bulk update result');
  const res127 = await ev(`(function(){ const r = document.getElementById('adBulkResult'); return r ? r.textContent : ''; })()`); /* waitFor returns true, not the value */
  const unit127 = await evj(`(function(){ const u = users.find(x => x.nationalId === '0099888001'); return u ? u.unit : null; })()`);
  await ev(`(function(){ document.getElementById('adBulkUpdateExisting').checked = false; return 'ok'; })()`);
  check('V228-127 with «رکوردهای موجود هم به‌روز شوند» the AD department overwrites the local unit', !!res127 && unit127 === 'منطقه ۱', JSON.stringify({ res127, unit127 }));
  // V228-128: excluded rows list the reason and have no checkbox.
  const ex128 = [];
  for (const [sam, reason] of [['bulkuser01', 'کد ملی (SAM) ده رقمی نیست'], ['0099888061', 'حساب در AD غیرفعال است'], ['0099888062', 'حساب در AD قفل است']]) {
    await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = '${sam}'; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
    await sleep(400);
    const r = await evj(`(function(){ const rows = document.querySelectorAll('#adBulkTable tbody tr'); const cb = document.querySelector('[data-adbulk="${sam}"]'); return JSON.stringify({ rows: rows.length, hasCb: !!cb, txt: rows.length ? rows[0].textContent : '' }); })()`);
    const o = r; /* evj already parsed */
    ex128.push({ sam, ok: o.rows === 1 && o.hasCb === false && o.txt.indexOf(reason) >= 0, o });
  }
  check('V228-128 excluded rows show the reason and have no checkbox', ex128.every(x => x.ok), JSON.stringify(ex128));
  await ev(`(function(){ const q = document.getElementById('adBulkQ'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('adBulkClose').click(); return 'ok'; })()`);
  await sleep(400);
  // V228-129: the bulk button is supervisor-only.
  await loginAs('2442925281', '1234', 'op');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const btn129op = await evj(`(function(){ const b = document.getElementById('userAdBulkBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  const btn129sup = await evj(`(function(){ const b = document.getElementById('userAdBulkBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
  check('V228-129 «ایمپورت از AD» is hidden for a راهبر and visible for the supervisor', btn129op === 'none' && btn129sup !== 'none' && btn129sup !== 'missing', 'op=' + btn129op + ' sup=' + btn129sup);
  // V228-130: the users list still paginates at 25/page with 5000 rows.
  const scale130 = await evj(`(function(){
    const before = users.length;
    for (let i = 0; i < 5000; i++) users.push({ id: 'U-SC-' + i, firstName: 'مقیاس', lastName: 'تست ' + i, nationalId: '00990' + String(10000 + i), unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'رسمی', post: '', ou: '', office: '', internalPhone: '', accesses: [] });
    userPage = 1; showView('users'); renderUsers();
    const rows = document.querySelectorAll('#userList tbody tr.user-row').length; /* each row carries a 17-row access table in its detail — count main rows only */
    const pager = (document.querySelector('#userList .snipe-pager') || {}).textContent || '';
    return JSON.stringify({ before, total: users.length, rows, pages: Math.ceil(users.length / 25), pager });
  })()`);
  const s130 = scale130; /* evj already parsed */
  check('V228-130 users list paginates at 25/page with 5000 rows (25 rows on page 1, 200+ pages)',
    s130.total === s130.before + 5000 && s130.rows === 25 && s130.pages >= 200 && s130.pager.indexOf('از ' + String(s130.pages).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])) >= 0,
    JSON.stringify(s130));
'''
t = t.replace(ANCHOR, BLOCK + '\n' + ANCHOR)
open(P, 'w', encoding='utf-8').write(t)
print('INSERT-V228-AD-BULK-TESTS OK')
