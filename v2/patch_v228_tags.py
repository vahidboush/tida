#!/usr/bin/env python3
# PATCH-V228-TAGS: one shared managed tag list for delivered assets + network
# equipment. Records store tag IDS ({id, name} list), so a rename updates every
# chip automatically and no record rewrite is needed. Delete of an in-use tag
# is refused (same pattern as the status/type/item managers).
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:70]}'
    t = t.replace(old, new)

# R1 CSS for tag pickers/chips
rep("select { font-family: inherit; font-size: 14px; line-height: 1.5; padding: 5px 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); }\nselect:focus { outline: none; border-color: var(--blue); }",
    "select { font-family: inherit; font-size: 14px; line-height: 1.5; padding: 5px 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--input); color: var(--ink); }\nselect:focus { outline: none; border-color: var(--blue); }\n.dtags{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px} /*v2.28-ASSET-TAGS*/\n.dtag{display:inline-flex;align-items:center;gap:4px;font-size:13px}\n.tag-chip{margin:1px 2px}", 1, 'R1')

# R2 tag list + helpers (after syncDelivItems)
rep("function syncDelivItems() { DELIVERY_ITEMS = DELIVERY_GROUPS.reduce((a, g) => a.concat(g.items), []); }",
    """function syncDelivItems() { DELIVERY_ITEMS = DELIVERY_GROUPS.reduce((a, g) => a.concat(g.items), []); }
const ASSET_TAG_SEED = []; /*v2.28-ASSET-TAGS: one shared tag list for delivered assets + network equipment — synced data, supervisor-managed; records store tag ids, so a rename updates every chip automatically */
let ASSET_TAGS = [];
const KEY_ATG = 'kb-asset-tags-v1'; /*v2.28-ASSET-TAGS*/
function loadAssetTags() {
  const a = loadColl(KEY_ATG, []);
  if (Array.isArray(a)) ASSET_TAGS = a.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string');
}
function assetTagName(id) { const x = ASSET_TAGS.find(t => t.id === id); return x ? x.name : ''; }
function assetTagChipsHtml(tagIds) {
  return (tagIds || []).map(id => { const n = assetTagName(id); return n ? '<span class="chip tag-chip" data-tag="' + esc(id) + '">' + esc(n) + '</span>' : ''; }).join(' ');
}
function assetTagCheckboxesHtml(tagIds) {
  return ASSET_TAGS.map(t => '<label class="dtag"><input type="checkbox" class="dtagcb" value="' + esc(t.id) + '"' + ((tagIds || []).indexOf(t.id) >= 0 ? ' checked' : '') + '> ' + esc(t.name) + '</label>').join(' ');
}""", 1, 'R2')

# R3 normalizeDelivItem keeps tagIds
rep("  it.itemId = it.itemId || '';",
    "  it.itemId = it.itemId || '';\n  it.tagIds = Array.isArray(it.tagIds) ? it.tagIds.filter(x => typeof x === 'string') : [];", 1, 'R3')

# R4 normalizeNetEq keeps tagIds
rep("  e.note = e.note || '';\n  e.createdAt = e.createdAt || new Date().toISOString();",
    "  e.note = e.note || '';\n  e.tagIds = Array.isArray(e.tagIds) ? e.tagIds.filter(x => typeof x === 'string') : [];\n  e.createdAt = e.createdAt || new Date().toISOString();", 1, 'R4')

# R5 delivery form row: tag checkboxes (only when tags exist)
rep("""    <select class="dbenuser">${userOptionsHtml(it.benUserId || '')}</select>
    </div>
  </div>`;""",
    """    <select class="dbenuser">${userOptionsHtml(it.benUserId || '')}</select>
    </div>
    ${ASSET_TAGS.length ? '<div class="dtags"><span class="blbl">برچسب‌ها</span> ' + assetTagCheckboxesHtml(it.tagIds) + '</div>' : ''}
  </div>`;""", 1, 'R5')

# R6 duplicate row copies the tags
rep("benUserId: (row.querySelector('.dbenuser') ? row.querySelector('.dbenuser').value : '') }));",
    "benUserId: (row.querySelector('.dbenuser') ? row.querySelector('.dbenuser').value : ''), tagIds: Array.from(row.querySelectorAll('.dtagcb:checked')).map(cb => cb.value) }));", 1, 'R6')

# R7 collect tags on save
rep("      itemId: itemId || ''\n    };",
    "      itemId: itemId || '',\n      tagIds: Array.from(row.querySelectorAll('.dtagcb:checked')).map(cb => cb.value)\n    };", 1, 'R7')

# R8 netEq form: fill the tag box
rep("  document.getElementById('neNote').value = e ? e.note : '';",
    """  document.getElementById('neNote').value = e ? e.note : '';
  const ntb = document.getElementById('neTagsBox');
  if (ntb) ntb.innerHTML = ASSET_TAGS.length ? assetTagCheckboxesHtml(e ? e.tagIds : []) : '<span class="meta">هنوز برچسبی ساخته نشده — از تنظیمات «برچسب‌ها» بساز.</span>';""", 1, 'R8')

# R9 saveNetEq stores the picked tags
rep("    note: document.getElementById('neNote').value.trim(),",
    "    note: document.getElementById('neNote').value.trim(),\n    tagIds: Array.from(document.querySelectorAll('#neTagsBox input[type=checkbox]:checked')).map(cb => cb.value),", 1, 'R9')

# R10 netEq drawer HTML: the tag box
rep('      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="neNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>',
    '      <label style="display:block;font-size:14px;margin:10px 0 3px">یادداشت<textarea id="neNote" rows="3" placeholder="توضیح اضافه (اختیاری)"></textarea></label>\n      <div style="margin:10px 0 3px"><span style="font-size:14px">برچسب‌ها</span><div id="neTagsBox" class="dtags"></div></div>', 1, 'R10')

# R11 netEq table row: chips under the name
rep("return '<tr><td><b>' + esc(faNum(e.name)) + '</b></td><td>' + esc(e.type) + '</td>",
    "return '<tr><td><b>' + esc(faNum(e.name)) + '</b>' + (assetTagChipsHtml(e.tagIds) ? '<br>' + assetTagChipsHtml(e.tagIds) : '') + '</td><td>' + esc(e.type) + '</td>", 1, 'R11')

# R12 user-detail equipment tab: chips under the name
rep("    + list.map(e => '<tr><td>' + esc(faNum(e.name)) + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.serial || '—') + '</td><td>' + esc(faNum(e.assetNo || '—')) + '</td><td>' + esc(faNum(e.location || '—')) + '</td><td>' + NETEQ_STATUS_FA[e.status] + '</td></tr>').join('')",
    "    + list.map(e => '<tr><td>' + esc(faNum(e.name)) + (assetTagChipsHtml(e.tagIds) ? '<br>' + assetTagChipsHtml(e.tagIds) : '') + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.serial || '—') + '</td><td>' + esc(faNum(e.assetNo || '—')) + '</td><td>' + esc(faNum(e.location || '—')) + '</td><td>' + NETEQ_STATUS_FA[e.status] + '</td></tr>').join('')", 1, 'R12')

# R13 netEq filter: search matches tag names + tag filter
rep("    if (q && !(norm(e.name).indexOf(q) >= 0 || norm(e.serial).indexOf(q) >= 0 || norm(e.assetNo).indexOf(q) >= 0 || norm(e.location).indexOf(q) >= 0 || norm(e.type).indexOf(q) >= 0)) return false;",
    "    if (q && !(norm(e.name).indexOf(q) >= 0 || norm(e.serial).indexOf(q) >= 0 || norm(e.assetNo).indexOf(q) >= 0 || norm(e.location).indexOf(q) >= 0 || norm(e.type).indexOf(q) >= 0 || (e.tagIds || []).some(id => norm(assetTagName(id)).indexOf(q) >= 0))) return false;",
    1, 'R13a')
rep("    if (netEqStatusFilter && e.status !== netEqStatusFilter) return false;",
    "    if (netEqStatusFilter && e.status !== netEqStatusFilter) return false;\n    if (netEqTagFilter && (e.tagIds || []).indexOf(netEqTagFilter) < 0) return false;", 1, 'R13b')

# R14 netEq filter global
rep("let netEqTypeFilter = '', netEqUnitFilter = '', netEqStatusFilter = '';",
    "let netEqTypeFilter = '', netEqUnitFilter = '', netEqStatusFilter = '', netEqTagFilter = '';", 1, 'R14')

# R15 netEq toolbar: tag select
rep('          <select id="netEqStatusSel"><option value="">همه وضعیت‌ها</option><option value="active">فعال</option><option value="stock">در انبار</option><option value="repair">در تعمیر</option><option value="retired">اسقاط‌شده</option></select>',
    '          <select id="netEqStatusSel"><option value="">همه وضعیت‌ها</option><option value="active">فعال</option><option value="stock">در انبار</option><option value="repair">در تعمیر</option><option value="retired">اسقاط‌شده</option></select>\n          <select id="netEqTagSel" title="فیلتر بر اساس برچسب"></select>', 1, 'R15')

# R16 renderNetEquip builds the tag select (next to the unit select)
rep("  const k = document.getElementById('netEqKpis');",
    """  const tg = document.getElementById('netEqTagSel');
  if (tg) {
    tg.innerHTML = '<option value="">همه برچسب‌ها</option>' + ASSET_TAGS.map(t => '<option value="' + esc(t.id) + '"' + (netEqTagFilter === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('');
    tg.onchange = () => { netEqTagFilter = tg.value; renderNetEquip(); };
  }
  const k = document.getElementById('netEqKpis');""", 1, 'R16')

# R17 delivery toolbar: tag select
rep('      <select id="delivStatusSel" title="فیلتر بر اساس وضعیت تحویل"><option value="">همه وضعیت‌ها</option><option value="delivered">تحویل‌شده</option><option value="returned">برگشته</option><option value="partial">جزئی</option><option value="retired">اسقاط‌شده</option></select>',
    '      <select id="delivStatusSel" title="فیلتر بر اساس وضعیت تحویل"><option value="">همه وضعیت‌ها</option><option value="delivered">تحویل‌شده</option><option value="returned">برگشته</option><option value="partial">جزئی</option><option value="retired">اسقاط‌شده</option></select>\n      <select id="delivTagSel" title="فیلتر بر اساس برچسب"></select>', 1, 'R17')

# R18 delivery filter: search matches tag names + tag filter
rep("|| norm(delivItemType(it.item)).replace(/ /g, '').indexOf(qns) >= 0))) return false;",
    "|| norm(delivItemType(it.item)).replace(/ /g, '').indexOf(qns) >= 0 || (it.tagIds || []).some(id => norm(assetTagName(id)).indexOf(q) >= 0))) return false;", 1, 'R18a')
rep("    if (delivGroupFilter && !delivCheckedItems(r).some(it => delivGroupOf(delivItemType(it.item)) === delivGroupFilter)) return false; /*VISUAL-FIX-v2.1 */",
    "    if (delivGroupFilter && !delivCheckedItems(r).some(it => delivGroupOf(delivItemType(it.item)) === delivGroupFilter)) return false; /*VISUAL-FIX-v2.1 */\n    if (delivTagFilter && !(r.items || []).some(it => (it.tagIds || []).indexOf(delivTagFilter) >= 0)) return false;", 1, 'R18b')

# R19 delivery filter global
rep("let delivTypeFilter = '';",
    "let delivTypeFilter = '';\nlet delivTagFilter = ''; /*v2.28-ASSET-TAGS*/", 1, 'R19')

# R20 buildDelivTypeSelect also builds the tag select
rep("""function buildDelivTypeSelect() {
  const sel = document.getElementById('delivTypeSel');
  sel.innerHTML = '<option value="">همه تجهیزات</option>' + DELIVERY_GROUPS.map(g => '<optgroup label="' + esc(g.group) + '">' + g.items.map(it => '<option value="' + esc(it) + '">' + esc(it) + '</option>').join('') + '</optgroup>').join('');
}""",
    """function buildDelivTypeSelect() {
  const sel = document.getElementById('delivTypeSel');
  sel.innerHTML = '<option value="">همه تجهیزات</option>' + DELIVERY_GROUPS.map(g => '<optgroup label="' + esc(g.group) + '">' + g.items.map(it => '<option value="' + esc(it) + '">' + esc(it) + '</option>').join('') + '</optgroup>').join('');
  const tgs = document.getElementById('delivTagSel');
  if (tgs) {
    tgs.innerHTML = '<option value="">همه برچسب‌ها</option>' + ASSET_TAGS.map(t => '<option value="' + esc(t.id) + '"' + (delivTagFilter === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('');
    tgs.onchange = () => { delivTagFilter = tgs.value; delivPage = 1; renderDelivList(); };
  }
}""", 1, 'R20')

# R21 delivery detail table: chips under the item name
rep("<td>${esc(it.item)}</td><td>${itemBenDisplay(r, it)}</td>",
    "<td>${esc(it.item)}${assetTagChipsHtml(it.tagIds) ? '<br>' + assetTagChipsHtml(it.tagIds) : ''}</td><td>${itemBenDisplay(r, it)}</td>", 1, 'R21')

# R22 state sync (mirror deliveryGroups)
rep("changeLog, ACCESS_CATALOG, USER_STATUSES, NETEQ_TYPES, DELIVERY_GROUPS]));",
    "changeLog, ACCESS_CATALOG, USER_STATUSES, NETEQ_TYPES, DELIVERY_GROUPS, ASSET_TAGS]));", 1, 'R22a')
rep("    dg: v2Hash(JSON.stringify(typeof DELIVERY_GROUPS !== 'undefined' ? DELIVERY_GROUPS : [])),",
    "    dg: v2Hash(JSON.stringify(typeof DELIVERY_GROUPS !== 'undefined' ? DELIVERY_GROUPS : [])),\n    atg: v2Hash(JSON.stringify(typeof ASSET_TAGS !== 'undefined' ? ASSET_TAGS : [])),", 1, 'R22b')
rep("      await kbCachePutAsync(KEY_DG, JSON.stringify(DELIVERY_GROUPS));",
    "      await kbCachePutAsync(KEY_DG, JSON.stringify(DELIVERY_GROUPS));\n      await kbCachePutAsync(KEY_ATG, JSON.stringify(ASSET_TAGS));", 1, 'R22c')
rep("""    if (Array.isArray(st.deliveryGroups)) {
      if (st.deliveryGroups.length) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }
      else if (st.cleared && st.cleared.deliveryGroups && (!_seenClr.deliveryGroups || st.cleared.deliveryGroups > _seenClr.deliveryGroups)) { DELIVERY_GROUPS = []; syncDelivItems(); }
    }""",
    """    if (Array.isArray(st.deliveryGroups)) {
      if (st.deliveryGroups.length) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }
      else if (st.cleared && st.cleared.deliveryGroups && (!_seenClr.deliveryGroups || st.cleared.deliveryGroups > _seenClr.deliveryGroups)) { DELIVERY_GROUPS = []; syncDelivItems(); }
    }
    if (Array.isArray(st.assetTags)) {
      if (st.assetTags.length) ASSET_TAGS = st.assetTags.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string');
      else if (st.cleared && st.cleared.assetTags && (!_seenClr.assetTags || st.cleared.assetTags > _seenClr.assetTags)) ASSET_TAGS = [];
    }""", 1, 'R22d')
rep("  if (Array.isArray(st.deliveryGroups)) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }",
    "  if (Array.isArray(st.deliveryGroups)) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }\n  if (Array.isArray(st.assetTags)) ASSET_TAGS = st.assetTags.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string');", 1, 'R22e')
rep("netEqTypes: NETEQ_TYPES, deliveryGroups: DELIVERY_GROUPS, cannedReplies",
    "netEqTypes: NETEQ_TYPES, deliveryGroups: DELIVERY_GROUPS, assetTags: ASSET_TAGS, cannedReplies", 4, 'R22f')

# R23 settings card + section
rep('</button> <!--v2.28-NETEQ-TYPES-MGR-->',
    '</button> <!--v2.28-NETEQ-TYPES-MGR-->\n  <button type="button" class="set-card" data-setsec="tags" onclick="showSettingsSection(\'tags\')"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg><span class="set-tx"><b>برچسب‌ها</b><span class="set-d">برچسب مشترک اقلام تحویل و تجهیزات شبکه</span></span></button> <!--v2.28-ASSET-TAGS-->', 1, 'R23a')
rep('  <div class="set-sec admin-sec" data-setsec="ai">',
    '''  <div class="set-sec admin-sec" data-setsec="tags">
    <button class="btn ghost btn-sm set-back" type="button" onclick="showSettingsSection('')">← بازگشت به کارت‌ها</button>
    <h4 style="margin:12px 0 2px">برچسب‌ها <button class="btn ghost btn-sm" id="assetTagAddBtn" type="button">＋ برچسب تازه</button></h4>
    <p class="hint">برچسب مشترک اقلام تحویل و تجهیزات شبکه؛ تغییر نام برچسب روی همه چیپ‌ها اعمال می‌شود چون رکوردها شناسه برچسب را ذخیره می‌کنند. حذف برچسبی که قلمی دارد، رد می‌شود.</p>
    <div id="assetTagsMgr"></div>
  </div>
  <div class="set-sec admin-sec" data-setsec="ai">''', 1, 'R23b')

# R24 hooks: renderSettingsManagers + showSettingsSection
rep("  renderNetEqTypesMgr();",
    "  renderNetEqTypesMgr();\n  renderAssetTagsMgr();", 1, 'R24a')
rep("  else if (key === 'neteq') renderNetEqTypesMgr();",
    "  else if (key === 'neteq') renderNetEqTypesMgr();\n  else if (key === 'tags') renderAssetTagsMgr();", 1, 'R24b')

# R25 manager functions before the canned-messages manager
anchor = "// رندر بخش مدیریت پیام‌های آماده."
assert t.count(anchor) == 1, 'R25 anchor not unique'
mgr = """// شمارش استفاده‌های یک برچسب: تجهیزات شبکه + اقلام تحویل.
// Counts of a tag's uses: network equipment + delivered items.
function assetTagUseCounts(id) {
  let ne = 0, di = 0;
  netEquip.forEach(e => { if ((e.tagIds || []).indexOf(id) >= 0) ne++; });
  deliveries.forEach(d => (d.items || []).forEach(it => { if ((it.tagIds || []).indexOf(id) >= 0) di++; }));
  return { ne, di };
}
function assetTagRefreshViews() {
  if (typeof renderNetEquip === 'function') renderNetEquip();
  if (typeof renderDelivList === 'function') renderDelivList();
  /* v2.28-ASSET-TAGS-FIX: rebuild the delivery tag filter select too —
     without this a tag created in settings never appears in #delivTagSel
     until a full reload (renderDelivList does not rebuild it). */
  if (typeof buildDelivTypeSelect === 'function') buildDelivTypeSelect();
}
// رندر مدیر برچسب‌ها. /*v2.28-ASSET-TAGS*/
function renderAssetTagsMgr() {
  const el = document.getElementById('assetTagsMgr');
  if (!el) return;
  el.innerHTML = ASSET_TAGS.map(t => {
    const u = assetTagUseCounts(t.id);
    const useTxt = (u.ne || u.di) ? ' <span class="meta">• ' + (u.ne ? faNum(u.ne) + ' تجهیز شبکه' : '') + (u.ne && u.di ? '، ' : '') + (u.di ? faNum(u.di) + ' قلم تحویل' : '') + '</span>' : '';
    return '<div class="mgr-row"><div class="mgr-main"><span class="chip tag-chip">' + esc(t.name) + '</span>' + useTxt
      + ' <span class="mgr-act"><button class="btn ghost btn-sm" data-atedit="' + esc(t.id) + '">ویرایش</button>'
      + '<button class="btn danger btn-sm" data-atdel="' + esc(t.id) + '">حذف</button></span></div></div>';
  }).join('') || '<p class="meta">هنوز برچسبی نیست.</p>';
  el.querySelectorAll('[data-atedit]').forEach(b => b.onclick = () => openAssetTagEditor(b.dataset.atedit));
  el.querySelectorAll('[data-atdel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const id = b.dataset.atdel;
    const t = ASSET_TAGS.find(x => x.id === id);
    if (!t) return;
    const u = assetTagUseCounts(id);
    if (u.ne || u.di) {
      mgrRefuse('برچسب «' + t.name + '» را نمی‌شود حذف کرد؛ ' + (u.ne ? faNum(u.ne) + ' تجهیز شبکه' : '') + (u.ne && u.di ? ' و ' : '') + (u.di ? faNum(u.di) + ' قلم تحویل' : '') + ' دارند.');
      return;
    }
    if (!confirm('برچسب «' + t.name + '» حذف شود؟')) return;
    ASSET_TAGS = ASSET_TAGS.filter(x => x.id !== id);
    saveColl(KEY_ATG, ASSET_TAGS);
    store.save(); renderAssetTagsMgr(); assetTagRefreshViews(); toast('حذف شد.');
  });
  const ab = document.getElementById('assetTagAddBtn');
  if (ab) ab.onclick = () => openAssetTagEditor(null);
}
// بازکردن ویرایشگر برچسب.
function openAssetTagEditor(id) {
  if (!supOnly()) return;
  const t = id ? ASSET_TAGS.find(x => x.id === id) : null;
  openAdminDlg(t ? 'ویرایش برچسب' : 'برچسب تازه',
    '<label>نام برچسب</label><input id="atName" value="' + esc(t ? t.name : '') + '">',
    '<button class="btn" id="atSave">ذخیره</button><button class="btn ghost" id="atCancel">انصراف</button>');
  document.getElementById('atCancel').onclick = closeAdminDlg;
  document.getElementById('atSave').onclick = () => {
    const n = document.getElementById('atName').value.trim();
    if (!n) { toast('نام برچسب را بنویس.'); return; }
    if (ASSET_TAGS.some(x => x.name === n && x.id !== id)) { toast('این برچسب تکراری است.'); return; }
    if (t) {
      logRefChange('برچسب «' + n + '»', t.name, n);
      t.name = n; /* records store the id, so every chip follows automatically */
    } else {
      const nt = { id: 'TG' + Date.now().toString(36) + Math.floor(Math.random() * 1000), name: n };
      ASSET_TAGS.push(nt);
      logRefChange('برچسب «' + n + '»', null, n);
    }
    saveColl(KEY_ATG, ASSET_TAGS);
    store.save(); closeAdminDlg(); renderAssetTagsMgr(); assetTagRefreshViews(); toast('ذخیره شد.');
  };
}
"""
t = t.replace(anchor, mgr + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-TAGS OK')
