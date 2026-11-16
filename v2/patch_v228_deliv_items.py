#!/usr/bin/env python3
# PATCH-V228-DELIV-ITEMS: supervisor-editable delivery item/group list.
# Mirrors the NETEQ_TYPES reference-manager pattern (seed + let + KEY_* local
# cache + whole-state sync + settings manager with rename-follows-records and
# in-use delete refusal). Consumers (group cards, filter, type stats, form
# rows, datalist) already read DELIVERY_GROUPS/DELIVERY_ITEMS, so they follow
# the managed list as-is. The free-text canonical fallbacks in delivItemType
# / delivItemGroup now resolve through the CURRENT list, so renaming a
# canonical item/group does not leave a stale fallback name behind.
import re, sys
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:70]}'
    t = t.replace(old, new)

OLD_GROUPS = """const DELIVERY_GROUPS = [
  { group: 'سیستم و متعلقات', items: ['کیس', 'مانیتور', 'موس', 'کیبورد', 'وبکم', 'اسپیکر'] },
  { group: 'همراه', items: ['لپ‌تاپ و شارژر', 'تبلت', 'گوشی', 'سیم‌کارت', 'پاوربانک'] },
  { group: 'تلفن و صدا', items: ['تلفن تحت شبکه', 'هدست'] },
  { group: 'چاپ و اسکن', items: ['پرینتر', 'اسکنر'] },
  { group: 'شبکه', items: ['مودم اینترنت', 'روتر/سوئیچ', 'رادیو وایرلس'] },
  { group: 'ذخیره‌سازی', items: ['هارد اکسترنال', 'فلش'] },
  { group: 'دسترسی', items: ['توکن سامانه مزایدات'] }
];
const DELIVERY_ITEMS = DELIVERY_GROUPS.reduce((a, g) => a.concat(g.items), []);"""
NEW_GROUPS = """const DELIVERY_GROUP_SEED = [
  { group: 'سیستم و متعلقات', items: ['کیس', 'مانیتور', 'موس', 'کیبورد', 'وبکم', 'اسپیکر'] },
  { group: 'همراه', items: ['لپ‌تاپ و شارژر', 'تبلت', 'گوشی', 'سیم‌کارت', 'پاوربانک'] },
  { group: 'تلفن و صدا', items: ['تلفن تحت شبکه', 'هدست'] },
  { group: 'چاپ و اسکن', items: ['پرینتر', 'اسکنر'] },
  { group: 'شبکه', items: ['مودم اینترنت', 'روتر/سوئیچ', 'رادیو وایرلس'] },
  { group: 'ذخیره‌سازی', items: ['هارد اکسترنال', 'فلش'] },
  { group: 'دسترسی', items: ['توکن سامانه مزایدات'] }
]; /*v2.28-DELIVERY-ITEMS-MGR: the delivery item list is supervisor-editable synced data now — a brand-new device that never existed before must be addable */
let DELIVERY_GROUPS = JSON.parse(JSON.stringify(DELIVERY_GROUP_SEED));
let DELIVERY_ITEMS = DELIVERY_GROUPS.reduce((a, g) => a.concat(g.items), []);
function syncDelivItems() { DELIVERY_ITEMS = DELIVERY_GROUPS.reduce((a, g) => a.concat(g.items), []); }"""
rep(OLD_GROUPS, NEW_GROUPS, 1, 'R1')

# R2 KEY + loader after loadNetEqTypes
rep("function loadNetEqTypes() {\n  const a = loadColl(KEY_NET, NETEQ_TYPE_SEED).filter(x => typeof x === 'string' && x);\n  NETEQ_TYPES = a.length ? a : NETEQ_TYPE_SEED.slice();\n}",
    "function loadNetEqTypes() {\n  const a = loadColl(KEY_NET, NETEQ_TYPE_SEED).filter(x => typeof x === 'string' && x);\n  NETEQ_TYPES = a.length ? a : NETEQ_TYPE_SEED.slice();\n}\nconst KEY_DG = 'kb-delivery-groups-v1'; /*v2.28-DELIVERY-ITEMS-MGR*/\nfunction loadDelivGroups() {\n  const a = loadColl(KEY_DG, DELIVERY_GROUP_SEED);\n  if (Array.isArray(a) && a.length && a.every(g => g && typeof g.group === 'string' && Array.isArray(g.items))) { DELIVERY_GROUPS = a; syncDelivItems(); }\n}", 1, 'R2')

# R3 canonical fallbacks resolve through the current list.
helper = """// قلم متعارف متن آزاد را از فهرست جاری می‌گیرد، نه از نام هاردکدشده.
// Resolves a canonical item through the CURRENT managed list, so renaming a
// canonical item keeps its free-text fallback working (else the old name).
function delivFallbackItem(oldName) {
  const words = norm(oldName).split(/[^\\u0600-\\u06FFa-z0-9]+/i).filter(w => w.length >= 3);
  for (const w of words) {
    const hit = DELIVERY_ITEMS.find(it => norm(it).indexOf(w) >= 0);
    if (hit) return hit;
  }
  return oldName;
}
function delivFallbackGroup(oldName) {
  const hit = DELIVERY_GROUPS.find(g => norm(g.group).indexOf(norm(oldName)) >= 0);
  return hit ? hit.group : oldName;
}
"""
anchor_fn = "function delivItemType(raw) {"
assert t.count(anchor_fn) == 1, 'R3 anchor not unique'
t = t.replace(anchor_fn, helper + anchor_fn)
# inside delivItemType only: replace the 21 quoted canonical returns
m = re.search(r"function delivItemType\(raw\) \{.*?\n\}\n", t, re.S)
assert m, 'R3 delivItemType body not found'
body = m.group(0)
CANON = ['تبلت', 'لپ‌تاپ و شارژر', 'مانیتور', 'موس', 'کیبورد', 'کیس', 'وبکم', 'اسپیکر', 'گوشی', 'سیم‌کارت', 'پاوربانک', 'تلفن تحت شبکه', 'هدست', 'پرینتر', 'اسکنر', 'مودم اینترنت', 'روتر/سوئیچ', 'رادیو وایرلس', 'هارد اکسترنال', 'فلش', 'توکن سامانه مزایدات']
n_sub = 0
for name in CANON:
    old_ret = "return '" + name + "';"
    assert body.count(old_ret) == 1, f'R3 canonical return not unique: {name} ({body.count(old_ret)})'
    body = body.replace(old_ret, "return delivFallbackItem('" + name + "');")
    n_sub += 1
assert n_sub == 21, f'R3 expected 21, got {n_sub}'
t = t[:m.start()] + body + t[m.end():]
# delivItemGroup fallback 'همراه'
rep("  if (t.indexOf('تبلت') >= 0 || t.indexOf('لپ') >= 0 || t.indexOf('لب') >= 0 || t.indexOf('laptop') >= 0 || t.indexOf('notebook') >= 0) return 'همراه';",
    "  if (t.indexOf('تبلت') >= 0 || t.indexOf('لپ') >= 0 || t.indexOf('لب') >= 0 || t.indexOf('laptop') >= 0 || t.indexOf('notebook') >= 0) return delivFallbackGroup('همراه');", 1, 'R3b')

# R4 state sync (mirror netEqTypes)
rep("changeLog, ACCESS_CATALOG, USER_STATUSES, NETEQ_TYPES]));",
    "changeLog, ACCESS_CATALOG, USER_STATUSES, NETEQ_TYPES, DELIVERY_GROUPS]));", 1, 'R4a')
rep("    net: v2Hash(JSON.stringify(typeof NETEQ_TYPES !== 'undefined' ? NETEQ_TYPES : [])),",
    "    net: v2Hash(JSON.stringify(typeof NETEQ_TYPES !== 'undefined' ? NETEQ_TYPES : [])),\n    dg: v2Hash(JSON.stringify(typeof DELIVERY_GROUPS !== 'undefined' ? DELIVERY_GROUPS : [])),", 1, 'R4b')
rep("      await kbCachePutAsync(KEY_NET, JSON.stringify(NETEQ_TYPES));",
    "      await kbCachePutAsync(KEY_NET, JSON.stringify(NETEQ_TYPES));\n      await kbCachePutAsync(KEY_DG, JSON.stringify(DELIVERY_GROUPS));", 1, 'R4c')
rep("    if (Array.isArray(st.netEqTypes)) {\n      if (st.netEqTypes.length) NETEQ_TYPES = st.netEqTypes;\n      else if (st.cleared && st.cleared.netEqTypes && (!_seenClr.netEqTypes || st.cleared.netEqTypes > _seenClr.netEqTypes)) NETEQ_TYPES = [];\n    }",
    "    if (Array.isArray(st.netEqTypes)) {\n      if (st.netEqTypes.length) NETEQ_TYPES = st.netEqTypes;\n      else if (st.cleared && st.cleared.netEqTypes && (!_seenClr.netEqTypes || st.cleared.netEqTypes > _seenClr.netEqTypes)) NETEQ_TYPES = [];\n    }\n    if (Array.isArray(st.deliveryGroups)) {\n      if (st.deliveryGroups.length) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }\n      else if (st.cleared && st.cleared.deliveryGroups && (!_seenClr.deliveryGroups || st.cleared.deliveryGroups > _seenClr.deliveryGroups)) { DELIVERY_GROUPS = []; syncDelivItems(); }\n    }", 1, 'R4d')
rep("  if (Array.isArray(st.netEqTypes)) NETEQ_TYPES = st.netEqTypes;",
    "  if (Array.isArray(st.netEqTypes)) NETEQ_TYPES = st.netEqTypes;\n  if (Array.isArray(st.deliveryGroups)) { DELIVERY_GROUPS = st.deliveryGroups; syncDelivItems(); }", 1, 'R4e')
rep("netEqTypes: NETEQ_TYPES, cannedReplies",
    "netEqTypes: NETEQ_TYPES, deliveryGroups: DELIVERY_GROUPS, cannedReplies", 4, 'R4f')

# R5 manager HTML in the delivery settings section
rep('    <div id="deliverySettingsBox"></div>',
    '    <div id="deliverySettingsBox"></div>\n    <h4 style="margin:12px 0 2px">اقلام تحویل <button class="btn ghost btn-sm" id="delivItemAddBtn" type="button">＋ قلم تازه</button> <button class="btn ghost btn-sm" id="delivGroupAddBtn" type="button">＋ گروه تازه</button></h4>\n    <p class="hint">قلم تازه به گروه موجود اضافه کن یا گروه تازه بساز؛ دستگاهی که تا امروز وجود نداشته هم از همین‌جا اضافه می‌شود. تغییر نام روی همه تحویل‌هایی که آن قلم را دارند اعمال می‌شود. حذف قلم یا گروهی که تحویل دارد، رد می‌شود.</p>\n    <div id="delivItemsMgr"></div>', 1, 'R5')

# R6 render the manager when the delivery settings render (before the sup gate)
rep("  const s = await refreshDeliverySettings();",
    "  renderDelivItemsMgr();\n  const s = await refreshDeliverySettings();", 1, 'R6')

# R7 manager functions before the canned-messages manager
anchor = "// رندر بخش مدیریت پیام‌های آماده."
assert t.count(anchor) == 1, 'R7 anchor not unique'
mgr = """// قلم‌های تحویلِ یک تحویل که نوع متعارفشان قلم داده‌شده است.
// Deliveries whose canonical item type is the given item.
function delivUseOfItem(itemName) {
  const out = [];
  deliveries.forEach(d => {
    (d.items || []).forEach(it => {
      if (it && delivItemType(it.item) === itemName) { if (out.indexOf(d) < 0) out.push(d); }
    });
  });
  return out;
}
function delivUseOfGroup(groupName) {
  const g = DELIVERY_GROUPS.find(x => x.group === groupName);
  if (!g) return [];
  const out = [];
  g.items.forEach(it => delivUseOfItem(it).forEach(d => { if (out.indexOf(d) < 0) out.push(d); }));
  return out;
}
function delivRefreshViews() {
  if (typeof renderDelivList === 'function') renderDelivList();
  if (typeof renderDelivGroupCards === 'function') renderDelivGroupCards();
  if (typeof buildDelivTypeSelect === 'function') buildDelivTypeSelect();
  if (typeof renderDelivTypeStats === 'function') renderDelivTypeStats();
  const dl = document.getElementById('delivItemsList');
  if (dl) dl.innerHTML = DELIVERY_ITEMS.map(it => '<option value="' + esc(it) + '">').join('');
}
// رندر مدیر اقلام تحویل. /*v2.28-DELIVERY-ITEMS-MGR*/
function renderDelivItemsMgr() {
  const el = document.getElementById('delivItemsMgr');
  if (!el) return;
  el.innerHTML = DELIVERY_GROUPS.map(g => {
    const gUse = delivUseOfGroup(g.group).length;
    return '<div class="mgr-row" style="display:block"><div class="mgr-main"><b>' + esc(g.group) + '</b>' + (gUse ? ' <span class="meta">• ' + faNum(gUse) + ' تحویل</span>' : '')
      + ' <span class="mgr-act"><button class="btn ghost btn-sm" data-dgedit="' + esc(g.group) + '">ویرایش گروه</button>'
      + '<button class="btn danger btn-sm" data-dgdel="' + esc(g.group) + '">حذف گروه</button></span></div>'
      + '<div style="margin:4px 0 0 8px">' + g.items.map(it => {
        const n = delivUseOfItem(it).length;
        return '<span class="chip" style="margin:2px">' + esc(it) + (n ? ' • ' + faNum(n) : '') + '</span>'
          + ' <button class="btn ghost btn-sm" data-diedit="' + esc(it) + '" title="ویرایش قلم">✎</button>'
          + ' <button class="btn danger btn-sm" data-didel="' + esc(it) + '" title="حذف قلم">✕</button>';
      }).join(' ') + '</div></div>';
  }).join('');
  el.querySelectorAll('[data-diedit]').forEach(b => b.onclick = () => openDelivItemEditor(b.dataset.diedit));
  el.querySelectorAll('[data-didel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const name = b.dataset.didel;
    const inUse = delivUseOfItem(name);
    if (inUse.length) { mgrRefuse('قلم «' + name + '» را نمی‌شود حذف کرد؛ ' + faNum(inUse.length) + ' تحویل دارند: ' + inUse.map(d => delivFullName(d)).join('، ')); return; }
    if (!confirm('قلم «' + name + '» حذف شود؟')) return;
    DELIVERY_GROUPS.forEach(g => { g.items = g.items.filter(x => x !== name); });
    saveColl(KEY_DG, DELIVERY_GROUPS);
    syncDelivItems(); store.save(); renderDelivItemsMgr(); delivRefreshViews(); toast('حذف شد.');
  });
  el.querySelectorAll('[data-dgedit]').forEach(b => b.onclick = () => openDelivGroupEditor(b.dataset.dgedit));
  el.querySelectorAll('[data-dgdel]').forEach(b => b.onclick = () => {
    if (!supOnly()) return;
    const name = b.dataset.dgdel;
    const inUse = delivUseOfGroup(name);
    if (inUse.length) { mgrRefuse('گروه «' + name + '» را نمی‌شود حذف کرد؛ ' + faNum(inUse.length) + ' تحویل از قلم‌هایش دارند.'); return; }
    if (!confirm('گروه «' + name + '» با همه قلم‌هایش حذف شود؟')) return;
    DELIVERY_GROUPS = DELIVERY_GROUPS.filter(g => g.group !== name);
    if (delivGroupFilter === name) delivGroupFilter = '';
    saveColl(KEY_DG, DELIVERY_GROUPS);
    syncDelivItems(); store.save(); renderDelivItemsMgr(); delivRefreshViews(); toast('حذف شد.');
  });
  const ai = document.getElementById('delivItemAddBtn');
  if (ai) ai.onclick = () => openDelivItemEditor(null);
  const ag = document.getElementById('delivGroupAddBtn');
  if (ag) ag.onclick = () => openDelivGroupEditor(null);
}
// بازکردن ویرایشگر قلم تحویل.
function openDelivItemEditor(name) {
  if (!supOnly()) return;
  const s = name || '';
  const curGroup = s ? (DELIVERY_GROUPS.find(g => g.items.indexOf(s) >= 0) || {}).group || '' : '';
  openAdminDlg(name ? 'ویرایش قلم تحویل' : 'قلم تحویل تازه',
    '<label>نام قلم</label><input id="diName" value="' + esc(s) + '">'
    + '<label>گروه</label><select id="diGroup">' + DELIVERY_GROUPS.map(g => '<option value="' + esc(g.group) + '"' + (g.group === curGroup ? ' selected' : '') + '>' + esc(g.group) + '</option>').join('') + '</select>',
    '<button class="btn" id="diSave">ذخیره</button><button class="btn ghost" id="diCancel">انصراف</button>');
  document.getElementById('diCancel').onclick = closeAdminDlg;
  document.getElementById('diSave').onclick = () => {
    const n = document.getElementById('diName').value.trim();
    const grp = document.getElementById('diGroup').value;
    if (!n) { toast('نام قلم را بنویس.'); return; }
    if (!grp) { toast('گروه را انتخاب کن.'); return; }
    if (s) {
      if (n !== s && DELIVERY_ITEMS.indexOf(n) >= 0) { toast('این قلم تکراری است.'); return; }
      const affected = deliveries.reduce((a, d) => a + (d.items || []).filter(it => it && norm(it.item) === norm(s)).length, 0);
      deliveries.forEach(d => (d.items || []).forEach(it => { if (it && norm(it.item) === norm(s)) it.item = n; }));
      const srcG = DELIVERY_GROUPS.find(g => g.items.indexOf(s) >= 0);
      const tg = DELIVERY_GROUPS.find(g => g.group === grp);
      if (srcG && tg && srcG.group === tg.group) {
        const i = srcG.items.indexOf(s);
        if (i >= 0) srcG.items[i] = n;
      } else {
        DELIVERY_GROUPS.forEach(g => { const i = g.items.indexOf(s); if (i >= 0) g.items.splice(i, 1); });
        if (tg && tg.items.indexOf(n) < 0) tg.items.push(n);
      }
      logRefChange('قلم تحویل «' + n + '»', s + (affected ? ' • ' + affected + ' قلم در تحویل‌ها' : ''), n + (affected ? ' • ' + affected + ' قلم در تحویل‌ها' : ''));
    } else {
      if (DELIVERY_ITEMS.indexOf(n) >= 0) { toast('این قلم تکراری است.'); return; }
      const tg = DELIVERY_GROUPS.find(g => g.group === grp);
      if (!tg) { toast('گروه پیدا نشد.'); return; }
      tg.items.push(n);
      logRefChange('قلم تحویل «' + n + '»', null, n + ' — گروه «' + grp + '»');
    }
    saveColl(KEY_DG, DELIVERY_GROUPS);
    syncDelivItems(); store.save(); closeAdminDlg(); renderDelivItemsMgr(); delivRefreshViews(); toast('ذخیره شد.');
  };
}
// بازکردن ویرایشگر گروه تحویل.
function openDelivGroupEditor(name) {
  if (!supOnly()) return;
  const s = name || '';
  openAdminDlg(name ? 'ویرایش گروه تحویل' : 'گروه تحویل تازه',
    '<label>نام گروه</label><input id="dgName" value="' + esc(s) + '">',
    '<button class="btn" id="dgSave">ذخیره</button><button class="btn ghost" id="dgCancel">انصراف</button>');
  document.getElementById('dgCancel').onclick = closeAdminDlg;
  document.getElementById('dgSave').onclick = () => {
    const n = document.getElementById('dgName').value.trim();
    if (!n) { toast('نام گروه را بنویس.'); return; }
    if (s) {
      if (n !== s && DELIVERY_GROUPS.some(g => g.group === n)) { toast('این گروه تکراری است.'); return; }
      const g = DELIVERY_GROUPS.find(x => x.group === s);
      if (g) g.group = n;
      if (delivGroupFilter === s) delivGroupFilter = n;
      logRefChange('گروه تحویل «' + n + '»', s, n);
    } else {
      if (DELIVERY_GROUPS.some(g => g.group === n)) { toast('این گروه تکراری است.'); return; }
      DELIVERY_GROUPS.push({ group: n, items: [] });
      logRefChange('گروه تحویل «' + n + '»', null, n);
    }
    saveColl(KEY_DG, DELIVERY_GROUPS);
    syncDelivItems(); store.save(); closeAdminDlg(); renderDelivItemsMgr(); delivRefreshViews(); toast('ذخیره شد.');
  };
}
"""
t = t.replace(anchor, mgr + anchor)
open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-DELIV-ITEMS OK')
