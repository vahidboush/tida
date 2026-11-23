# -*- coding: utf-8 -*-
"""v2.36 — پچ قالب: اعضای گروه پوشش خودکار + مالک موضوع از نوع نقش (§۱۴).

مشتق‌گیری زنده از اسکوپ فردی (هر پنج سطح + سطح‌های تازه، با تابع کمکی
عمومی)؛ تیک دستی فقط استثناست (memberAdd/memberRemove).
مالک موضوع از نوع «نقش/سمت» (role-net/role-sw/role-op) با چرخش بین
دارندگان آن نقش؛ انتخاب دستی شخص فقط استثناست.
لنگرمحور + idempotent + fail-loud؛ مارکر: v2.36-POOLAUTO.
اجرا:  python3 patch_v236_tpl_poolauto.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'

def rep(path, old, new):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    if t.count(old) != 1:
        raise SystemExit('FAIL %s: anchor count %d != 1: %r' % (path.name, t.count(old), old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1

POOL_HELPERS = """/* آیا نام داده‌شده (واحد، گروه، ساختمان یا هر سطح تازه) با این واحد می‌خواند؟
   عمومی است — هر فیلد رشته‌ای تازه‌ای که بعداً به رکورد واحد اضافه شود،
   خودش جزو سطح‌های تطبیق می‌شود؛ هاردکد پنج سطح نیست. */
function unitMatchesName(u, name) {
  if (!u || !name) return false;
  return Object.keys(u).some(function (k) { return typeof u[k] === 'string' && u[k] && u[k] === name; });
}
/* آیا اسکوپ یک شخص، واحد داده‌شده را پوشش می‌دهد؟ (هر پنج سطح + سطح‌های تازه) */
function scopeCoversUnit(scope, unitName) {
  const u = (typeof units !== 'undefined' ? units : []).find(function (x) { return x.n === unitName; });
  return (scope || []).some(function (s) { return u ? unitMatchesName(u, s) : s === unitName; });
}
/* اعضای خودکار گروه پوشش: راهبرهایی که اسکوپ‌شان با پوشش گروه هم‌پوشانی دارد.
   فقط role-op — کارشناس شبکه به‌طور پیش‌فرض همه واحدها را دارد و اگر در مشتق
   می‌آمد، هر گروهی او را هم می‌گرفت و چرخش تیکت به راهبرها خراب می‌شد؛
   کارشناس با استثنای دستی یا با مالک «نقش» به گروه/موضوع می‌رسد. */
function poolDerivedMembers(pool) {
  const cov = pool.coverage || [];
  if (!cov.length) return [];
  return (admin.roster || []).filter(function (r) {
    return (r.roleId || '') === 'role-op' && (r.scopes || []).some(function (s) { return cov.some(function (u) { return scopeCoversUnit([s], u); }); });
  }).map(function (r) { return r.id; });
}
/* اعضای مؤثر گروه: مشتق خودکار + اضافه دستی − حذف دستی، به ترتیب roster. */
function poolEffectiveMembers(pool) {
  const derived = poolDerivedMembers(pool);
  const add = (pool.memberAdd || []).filter(function (id) { return derived.indexOf(id) < 0; });
  const remove = new Set(pool.memberRemove || []);
  const eff = derived.filter(function (id) { return !remove.has(id); }).concat(add);
  const order = (admin.roster || []).map(function (r) { return r.id; });
  const rank = function (id) { const i = order.indexOf(id); return i < 0 ? 9999 : i; };
  return eff.sort(function (a, b) { return rank(a) - rank(b); });
}
/* به‌روزرسانی اسنپ‌شات اعضا از روی مشتق زنده + استثناها. */
function refreshPoolMembers(pool) {
  if (!pool) return;
  pool.memberIds = poolEffectiveMembers(pool);
}
function refreshAllPoolMembers() { (ticketPools || []).forEach(refreshPoolMembers); }
/* چرخش بین دارندگان یک نقش/سمت سازمانی (مالک موضوع از نوع نقش). */
function routeRolePick(roleId, advance) {
  let expanded = [];
  (admin.roster || []).filter(function (r) { return (r.roleId || '') === roleId; }).forEach(function (r) {
    const sub = routeSubstituteFor(r.id);
    const pick = sub || r.id;
    if (expanded.indexOf(pick) < 0) expanded.push(pick);
  });
  expanded = expanded.filter(function (id) {
    const r = (admin.roster || []).find(function (x) { return x.id === id; });
    return r && operatorAvailable(r);
  });
  if (!expanded.length) return '';
  stats.rrRole = stats.rrRole || {};
  const key = 'role:' + roleId;
  const last = stats.rrRole[key] || '';
  const idx = expanded.indexOf(last);
  const next = expanded[(idx + 1) % expanded.length];
  if (advance) stats.rrRole[key] = next;
  return next;
}
"""

POOL_EDITOR_HELPERS = """let poolEditorExcSet = new Set(); /* v2.36-POOLAUTO: استثناهای حذف در دیالوگ باز */
let poolEditorAddSet = new Set(); /* v2.36-POOLAUTO: استثناهای اضافه در دیالوگ باز */
/* رندر بخش اعضای ویرایشگر گروه — مشتق خودکار + استثنای دستی، با پوشش فعلی. */
function poolEditorRenderMembers(p) {
  const box = document.getElementById('poolMembersBox');
  if (!box) return;
  const coverage = Array.from(document.querySelectorAll('.pool-cov:checked')).map(function (c) { return c.value; });
  document.querySelectorAll('.pool-exc:checked').forEach(function (c) { poolEditorExcSet.add(c.value); });
  document.querySelectorAll('.pool-exc:not(:checked)').forEach(function (c) { poolEditorExcSet.delete(c.value); });
  document.querySelectorAll('.pool-add:checked').forEach(function (c) { poolEditorAddSet.add(c.value); });
  document.querySelectorAll('.pool-add:not(:checked)').forEach(function (c) { poolEditorAddSet.delete(c.value); });
  const tmp = { id: p.id, name: p.name, coverage: coverage, memberAdd: Array.from(poolEditorAddSet), memberRemove: Array.from(poolEditorExcSet) };
  const derived = poolDerivedMembers(tmp);
  const eff = poolEffectiveMembers(tmp);
  const roster = (admin.roster || []).filter(function (r) { return (r.roleId || '') !== 'role-guest'; });
  let h = '<p class="hint">اعضای خودکار از اسکوپ راهبرها می‌آیند؛ تیک «استثنا» فقط برای اضافه/حذف دستی است.</p>';
  h += '<div style="margin:4px 0"><b>اعضای خودکار (' + faNum(derived.length) + ')</b></div>';
  h += derived.length ? derived.map(function (id) {
    const r = roster.find(function (x) { return x.id === id; }) || { name: id };
    return '<label class="arow"><input type="checkbox" class="pool-exc" value="' + esc(id) + '"' + (poolEditorExcSet.has(id) ? ' checked' : '') + '> <span>' + esc(r.name || id) + ' <span class="meta">• خودکار — استثنا: حذف از گروه</span></span></label>';
  }).join('') : '<p class="meta">با این پوشش، هیچ راهبری خودکار عضو نمی‌شود.</p>';
  const rest = roster.filter(function (r) { return derived.indexOf(r.id) < 0; });
  h += '<div style="margin:8px 0 4px"><b>اضافه دستی (استثنا)</b></div>';
  h += rest.map(function (r) { return '<label class="arow"><input type="checkbox" class="pool-add" value="' + esc(r.id) + '"' + (poolEditorAddSet.has(r.id) ? ' checked' : '') + '> <span>' + esc(r.name) + '</span></label>'; }).join('');
  h += '<p class="meta">اعضای مؤثر: ' + faNum(eff.length) + ' نفر — چرخش به ترتیب فهرست راهبرهاست.</p>';
  box.innerHTML = h;
}
"""

def main():
    n = 0
    # ---- normalizeTicketPool: استثناهای دستی ----
    n += rep(T,
        "  p.coverage = Array.isArray(p.coverage) ? p.coverage.filter(function (x) { return typeof x === 'string' && x; }) : [];",
        "  p.coverage = Array.isArray(p.coverage) ? p.coverage.filter(function (x) { return typeof x === 'string' && x; }) : [];\n"
        "  p.memberAdd = Array.isArray(p.memberAdd) ? p.memberAdd.filter(function (x) { return typeof x === 'string' && x; }) : []; /* v2.36-POOLAUTO: استثنای دستی — اضافه */\n"
        "  p.memberRemove = Array.isArray(p.memberRemove) ? p.memberRemove.filter(function (x) { return typeof x === 'string' && x; }) : []; /* v2.36-POOLAUTO: استثنای دستی — حذف */")
    # ---- هلپرهای مشتق + چرخش نقش (پیش از routePoolPick) ----
    n += rep(T,
        "function routePoolPick(pool, advance) {",
        POOL_HELPERS + "function routePoolPick(pool, advance) {")
    # ---- routePoolPick: چرخش روی اعضای مؤثر (زنده) ----
    n += rep(T,
        "  (pool.memberIds || []).forEach(function (id) {",
        "  poolEffectiveMembers(pool).forEach(function (id) { /* v2.36-POOLAUTO: چرخش روی اعضای مؤثر زنده، نه اسنپ‌شات کهنه */")
    # ---- routeResolveDest: شاخه نقش ----
    n += rep(T,
        "  return ''; /*v2.33-ROUTE: مقصد «اداره» مسئول مشخصی ندارد — به مرحله بعد می‌رود*/",
        "  if (kind === 'role') { /* v2.36-POOLAUTO: مالک از نوع نقش/سمت — چرخش بین دارندگان آن نقش */\n"
        "    return routeRolePick(id, advance);\n"
        "  }\n"
        "  return ''; /*v2.33-ROUTE: مقصد «اداره» مسئول مشخصی ندارد — به مرحله بعد می‌رود*/")
    # ---- routeOwnerParse + normalizeTicketCat + normalizeRoutingRule: 'role' ----
    n += rep(T,
        "  return (['person', 'pool', 'dept'].indexOf(kind) >= 0 && id) ? { kind: kind, id: id } : null;",
        "  return (['person', 'pool', 'dept', 'role'].indexOf(kind) >= 0 && id) ? { kind: kind, id: id } : null; /* v2.36-POOLAUTO: مالک از نوع نقش */")
    n += rep(T,
        "ownerRule: (o && ['person', 'pool', 'dept'].indexOf(o.kind) >= 0 && o.id) ? { kind: o.kind, id: String(o.id) } : null }",
        "ownerRule: (o && ['person', 'pool', 'dept', 'role'].indexOf(o.kind) >= 0 && o.id) ? { kind: o.kind, id: String(o.id) } : null } /* v2.36-POOLAUTO */")
    n += rep(T,
        "  r.destKind = ['person', 'pool', 'dept'].indexOf(r.destKind) >= 0 ? r.destKind : 'person';",
        "  r.destKind = ['person', 'pool', 'dept', 'role'].indexOf(r.destKind) >= 0 ? r.destKind : 'person'; /* v2.36-POOLAUTO: مقصد از نوع نقش */")
    # ---- catOwnerOptionsHtml: گزینه‌های نقش ----
    n += rep(T,
        "  h += (ticketPools || []).map(p => '<option value=\"pool:' + esc(p.id) + '\"' + (cur === 'pool:' + p.id ? ' selected' : '') + '>گروه: ' + esc(p.name) + '</option>').join('');",
        "  h += ['role-net', 'role-sw', 'role-op'].map(function (rid) { return '<option value=\"role:' + rid + '\"' + (cur === 'role:' + rid ? ' selected' : '') + '>نقش: ' + esc((roleById(rid) || {}).name || rid) + ' (چرخشی)</option>'; }).join(''); /* v2.36-POOLAUTO: مالک از نوع نقش/سمت */\n"
        "  h += (ticketPools || []).map(p => '<option value=\"pool:' + esc(p.id) + '\"' + (cur === 'pool:' + p.id ? ' selected' : '') + '>گروه: ' + esc(p.name) + '</option>').join('');")
    # ---- routeDestLabel: برچسب نقش ----
    n += rep(T,
        "  if (kind === 'dept') return 'اداره «' + (((departments || []).find(function (d) { return d.id === id; }) || {}).name || id || '—') + '»';",
        "  if (kind === 'dept') return 'اداره «' + (((departments || []).find(function (d) { return d.id === id; }) || {}).name || id || '—') + '»';\n"
        "  if (kind === 'role') return 'نقش «' + ((roleById(id) || {}).name || id || '—') + '» (چرخشی)'; /* v2.36-POOLAUTO */")
    # ---- ویرایشگر قانون ارجاع: مقصد از نوع نقش ----
    n += rep(T,
        "  const destKindOpts = [['person', 'شخص'], ['pool', 'گروه پوشش'], ['dept', 'اداره']].map(function (k) { return '<option value=\"' + k[0] + '\"' + (r.destKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('');",
        "  const destKindOpts = [['person', 'شخص'], ['pool', 'گروه پوشش'], ['dept', 'اداره'], ['role', 'نقش/سمت (چرخشی)']].map(function (k) { return '<option value=\"' + k[0] + '\"' + (r.destKind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join(''); /* v2.36-POOLAUTO */")
    n += rep(T,
        "    else if (k === 'dept') opts = (departments || []).map(function (d) { return [d.id, d.name]; });",
        "    else if (k === 'dept') opts = (departments || []).map(function (d) { return [d.id, d.name]; });\n"
        "    else if (k === 'role') opts = ['role-net', 'role-sw', 'role-op'].map(function (rid) { return [rid, (roleById(rid) || {}).name || rid]; }); /* v2.36-POOLAUTO */")
    # ---- ویرایشگر گروه: بخش اعضا = باکس زنده + هلپرها پیش از openPoolEditor ----
    n += rep(T,
        "    + '<label>اعضا (چرخش به ترتیب همین فهرست است)</label><div>' + admin.roster.filter(function (r) { return (r.roleId || '') !== 'role-guest'; }).map(function (r) { return '<label class=\"arow\"><input type=\"checkbox\" class=\"pool-mem\" value=\"' + esc(r.id) + '\"' + ((p.memberIds || []).indexOf(r.id) >= 0 ? ' checked' : '') + '> <span>' + esc(r.name) + '</span></label>'; }).join('') + '</div>',",
        "    + '<label>اعضا</label><div id=\"poolMembersBox\"></div>', /* v2.36-POOLAUTO: مشتق خودکار + استثنای دستی — رندر زنده */")
    n += rep(T,
        "function openPoolEditor(id) {",
        POOL_EDITOR_HELPERS + "function openPoolEditor(id) {")
    n += rep(T,
        "  document.getElementById('poolCancel').onclick = closeAdminDlg;\n  document.getElementById('poolSave').onclick = function () {\n    const name = document.getElementById('poolName').value.trim();\n    if (!name) { toast('نام گروه را بنویس.'); return; }\n    const coverage = Array.from(document.querySelectorAll('.pool-cov:checked')).map(function (c) { return c.value; });\n    const memberIds = Array.from(document.querySelectorAll('.pool-mem:checked')).map(function (c) { return c.value; });\n    const rec = normalizeTicketPool({ id: p.id, name: name, memberIds: memberIds, coverage: coverage });",
        "  poolEditorExcSet = new Set(p.memberRemove || []); poolEditorAddSet = new Set(p.memberAdd || []); /* v2.36-POOLAUTO */\n"
        "  poolEditorRenderMembers(p);\n"
        "  document.querySelectorAll('.pool-cov').forEach(function (c) { c.onchange = function () { poolEditorRenderMembers(p); }; });\n"
        "  document.getElementById('poolCancel').onclick = closeAdminDlg;\n  document.getElementById('poolSave').onclick = function () {\n    const name = document.getElementById('poolName').value.trim();\n    if (!name) { toast('نام گروه را بنویس.'); return; }\n    const coverage = Array.from(document.querySelectorAll('.pool-cov:checked')).map(function (c) { return c.value; });\n"
        "    const rec = normalizeTicketPool({ id: p.id, name: name, memberIds: [], coverage: coverage, memberAdd: Array.from(poolEditorAddSet), memberRemove: Array.from(poolEditorExcSet) });\n"
        "    rec.memberIds = poolEffectiveMembers(rec); /* v2.36-POOLAUTO: اسنپ‌شات مؤثر = مشتق خودکار + استثنا */")
    n += rep(T,
        "    logRefChange('گروه پوشش «' + name + '»', ex ? 'ویرایش شد' : null, name + ' • ' + memberIds.length + ' عضو');",
        "    logRefChange('گروه پوشش «' + name + '»', ex ? 'ویرایش شد' : null, name + ' • ' + rec.memberIds.length + ' عضو'); /* v2.36-POOLAUTO */")
    # ---- saveRosterEntry: تغییر اسکوپ → به‌روزرسانی زنده عضویت گروه‌ها ----
    n += rep(T,
        "  entry.scopes = scopes;",
        "  entry.scopes = scopes;\n  refreshAllPoolMembers(); store.save(); /* v2.36-POOLAUTO: تغییر اسکوپ، عضویت گروه‌های پوشش را زنده به‌روز می‌کند */")
    print('patch_v236_tpl_poolauto: %d OK' % n)
    return 0

if __name__ == '__main__':
    sys.exit(main())
