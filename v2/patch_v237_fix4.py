#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v237_fix4.py — v2.37 آیتم ۴ (ORGVIEW): نمای سازمانی + نام‌های تازه نماها.
لنگرمحور، idempotent، fail-loud. اجرا از ~/workspace/kb-app/v2:
  python3 patch_v237_fix4.py
نکته: «لجند» در UI دیگر نیست (فقط مارکر تاریخی v2.36-RAHNAMA در کامنت مانده) — آیتم ۶ عملاً در v2.36 انجام شده است.
"""
import sys

TPL = 'work/template-v2.html'
MARK = 'v2.37-ORGVIEW'


def rep(text, old, new, must=1):
    if new in text:
        print('SKIP (already applied): ' + old[:60])
        return text
    n = text.count(old)
    if n != must:
        print('FAIL: anchor found %d times (want %d): %r' % (n, must, old[:90]))
        sys.exit(1)
    return text.replace(old, new, 1)


ORG_CSS = r"""
/* نمای سازمانی نقشه — درخت سلسله‌مراتبی (v2.37-ORGVIEW) */
.topo-org-wrap{position:absolute;inset:0;overflow:auto;padding:10px 12px;background:var(--card)}
.topo-org-row{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:var(--radius);cursor:pointer}
.topo-org-row:hover{background:var(--hover,rgba(0,0,0,.04))}
.topo-org-row.drop-ok{background:#e6f3ea;outline:2px dashed #1e7d46}
[data-theme="dark"] .topo-org-row.drop-ok{background:#14301f}
.topo-org-tw{width:20px;height:20px;flex:0 0 20px;border:0;background:none;cursor:pointer;font-size:13px;color:var(--muted)}
.topo-org-ic{width:26px;height:26px;flex:0 0 26px;border-radius:var(--radius);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:#fff}
.topo-org-lb{font-weight:700}
.topo-org-sub{color:var(--muted);font-size:12px}
.topo-org-cnt{background:var(--line);border-radius:999px;padding:0 7px;font-size:12px;color:var(--muted)}
.topo-org-children{margin-right:26px;border-right:2px solid var(--line);padding-right:6px}
.topo-org-empty{color:var(--muted);font-size:12px;padding:2px 6px 6px}"""

ORG_JS = r"""
// ===== نمای سازمانی نقشه (v2.37-ORGVIEW) =====
// درخت سلسله‌مراتبی فقط از رابطه پوشش/مسئولیت — همان دیتای نقشه، نمای سوم کنار ستونی و زنده.
// ریشه: سرپرست سامانه (گره مصنوعی) → راهبرها و کارشناس‌ها → زیر هر شخص چیزی که مسئول آن است
// (راهبر: محل‌های پوشش؛ کارشناس نرم‌افزار: سامانه/سرورها و موضوع‌های مالک؛ کارشناس شبکه: همه واحدها + سرورها)
// → زیر هر محل، پرسنل همان آفیس. شاخه‌ها پیش‌فرض جمع‌اند، فقط دو سطح بالا باز؛ جست‌وجو فقط همان مسیر را باز می‌کند.
if (typeof topoState.orgCollapsed === 'undefined') { try { topoState.orgCollapsed = JSON.parse(localStorage.getItem('kb-topo-org-collapsed-v1') || '{}') || {}; } catch (e) { topoState.orgCollapsed = {}; } }
let topoOrgDrag = null;
// ذخیره وضعیت جمع/باز شاخه‌های نمای سازمانی.
function topoOrgSaveCollapsed() { try { localStorage.setItem('kb-topo-org-collapsed-v1', JSON.stringify(topoState.orgCollapsed || {})); } catch (e) {} }
// شمار همه نوادگان یک گره (برای نشان روی گره جمع‌شده).
function topoOrgDescCount(n) { let c = 0; (n.children || []).forEach(function (k) { c += 1 + topoOrgDescCount(k); }); return c; }
// آیا لایه این نوع گره در راهنما روشن است؟ (پرسنل زیر لایه اشخاص می‌آیند.)
function topoOrgLayerOn(kind) { const k = kind === 'staff' ? 'person' : kind; return (topoState.layers || {})[k] !== false; }
// جفت‌های مجاز جابه‌جایی در نمای سازمانی: واحد→راهبر، سرور/سامانه→شخص، پرسنل→واحد.
function topoOrgDropOk(dragKind, dropKind) {
  if (dragKind === 'unit' && dropKind === 'person') return true;
  if (dragKind === 'server' && dropKind === 'person') return true;
  if (dragKind === 'staff' && dropKind === 'unit') return true;
  return false;
}
// ساخت درخت سازمانی از همان گراف نقشه.
function topoBuildOrgTree(g) {
  const byId = {};
  (g.nodes || []).forEach(function (n) { byId[n.id] = n; });
  const vis = function (n) { if (!n) return false; try { return topoVisible(n); } catch (e) { return true; } };
  const q = norm(topoState.search || '');
  const roster = (admin.roster || []).filter(function (r) { return (r.roleId || '') !== 'role-guest'; });
  const rosterIds = {};
  roster.forEach(function (r) { rosterIds[r.id] = true; if (r.nationalId) rosterIds['nid:' + normNationalId(r.nationalId)] = true; });
  const staffOf = function (unitName) {
    return (users || []).filter(function (u) {
      if (u.unit !== unitName) return false;
      if (rosterIds[u.id]) return false;
      if (u.nationalId && rosterIds['nid:' + normNationalId(u.nationalId)]) return false;
      return true;
    }).map(function (u) {
      return { id: 'org-staff:' + u.id, kind: 'staff', label: ((u.firstName || '') + ' ' + (u.lastName || '')).trim() || u.id, sub: u.post || 'کارمند', graphId: '', dataId: u.id, children: [] };
    });
  };
  const unitRow = function (name) {
    const reg = (units || []).some(function (u) { return u.n === name; });
    const gn = reg ? byId['unit:' + name] : byId['unreg:' + name];
    if (gn && !vis(gn)) return null;
    return { id: 'org-unit:' + name, kind: 'unit', label: name, sub: reg ? ((gn && gn.data && gn.data.g) || 'واحد') : 'ثبت‌نشده در فهرست واحدها', graphId: gn ? gn.id : '', dataId: name, children: staffOf(name) };
  };
  const serverRow = function (s) {
    const gn = byId['server:' + s.id];
    if (gn && !vis(gn)) return null;
    return { id: 'org-server:' + s.id, kind: 'server', label: s.name || s.id, sub: s.kind === 'system' ? 'سامانه' : s.kind === 'webserver' ? 'وب‌سرور' : 'سرور', graphId: gn ? gn.id : '', dataId: s.id, children: [] };
  };
  const topicRows = function (r) {
    const out = [];
    (ticketCats || []).forEach(function (c) {
      const cn = byId['category:' + c.id];
      (c.topics || []).forEach(function (t) {
        const o = t.ownerRule;
        if (!o) return;
        const mine = (o.kind === 'person' && o.id === r.id) || (o.kind === 'role' && o.id === r.roleId);
        if (!mine) return;
        if (cn && !vis(cn)) return;
        out.push({ id: 'org-topic:' + t.id, kind: 'category', label: t.name, sub: 'موضوع • ' + c.name + (o.kind === 'role' ? ' (مالکیت نقش)' : ''), graphId: cn ? cn.id : '', dataId: t.id, children: [] });
      });
    });
    return out;
  };
  // قانون تک‌والد (طرح §۲۰): هر واحد دقیقاً زیر یک نفر می‌آید — اولین راهبر پوشش‌دهنده (به ترتیب roster)؛
  // واحد بی‌پوشش زیر ریشه می‌آید تا چیزی از قلم نیفتد (§۱۸). پوشش کامل هر واحد در کارت آن («پوشش‌دهندگان») هست.
  const firstHolder = {};
  roster.forEach(function (r) {
    if (r.roleId !== 'role-op') return;
    (r.scopes || []).forEach(function (s) { if (!firstHolder[s]) firstHolder[s] = r.id; });
  });
  const personKids = function (r) {
    if (r.roleId === 'role-op') {
      return (r.scopes || []).filter(function (s) { return firstHolder[s] === r.id; }).map(unitRow).filter(Boolean);
    }
    if (r.roleId === 'role-net') {
      const rows = [];
      (servers || []).forEach(function (s) {
        if (s.ownerId === r.id) { const row = serverRow(s); if (row) rows.push(row); }
      });
      const firstNet = roster.filter(function (x) { return x.roleId === 'role-net'; })[0];
      if (firstNet && firstNet.id === r.id) {
        (servers || []).forEach(function (s) {
          if (!s.ownerId) { const row = serverRow(s); if (row) { row.sub = 'سرور • بی‌مالک'; rows.push(row); } }
        });
      }
      return rows.concat(topicRows(r));
    }
    if (r.roleId === 'role-sw') {
      const rows = [];
      (servers || []).forEach(function (s) { if (s.ownerId === r.id) { const row = serverRow(s); if (row) rows.push(row); } });
      return rows.concat(topicRows(r));
    }
    return [];
  };
  const persons = roster.map(function (r) {
    const gn = byId['person:' + r.id];
    if (gn && !vis(gn)) return null;
    if (!topoOrgLayerOn('person')) return null;
    return { id: 'org-person:' + r.id, kind: 'person', label: r.name || r.id, sub: (roleById(r.roleId) || {}).name || r.roleId || '', graphId: gn ? gn.id : '', dataId: r.id, children: personKids(r) };
  }).filter(Boolean);
  const root = { id: 'org-root', kind: 'root', label: 'سرپرست سامانه', sub: 'ریشه درخت سازمانی', graphId: '', dataId: '', children: persons };
  // واحدهای بی‌پوشش زیر ریشه می‌آیند (با پرسنلشان) تا در درخت گم نشوند.
  (units || []).forEach(function (u) {
    if (firstHolder[u.n]) return;
    const row = unitRow(u.n);
    if (row) { row.sub = 'بی‌پوشش — راهبر ندارد'; root.children.push(row); }
  });
  // جست‌وجو: فقط گره منطبق + اجدادش می‌مانند؛ شاخه‌های مسیر باز می‌شوند.
  if (q) {
    const match = function (n) {
      const hit = norm(n.label + ' ' + (n.sub || '')).indexOf(q) >= 0;
      const kids = (n.children || []).map(match).filter(Boolean);
      if (!hit && !kids.length) return null;
      return Object.assign({}, n, { children: kids });
    };
    const m = match(root);
    return m ? [m] : [];
  }
  return [root];
}
// آیا این شاخه جمع است؟ پیش‌فرض: فقط دو سطح بالا باز؛ انتخاب کاربر در localStorage می‌ماند.
function topoOrgIsCollapsed(id, depth) {
  const stored = (topoState.orgCollapsed || {})[id];
  if (stored !== undefined) return !!stored;
  return depth >= 1;
}
// HTML درخت سازمانی — شاخه جمع‌شده فقط شمار نوادگان را نشان می‌دهد، نه فرزندان را.
function topoOrgHtml(nodes, depth) {
  depth = depth || 0;
  return nodes.map(function (n) {
    const kids = n.children || [];
    const collapsed = topoOrgIsCollapsed(n.id, depth);
    const hasKids = kids.length > 0;
    const searching = !!norm(topoState.search || '');
    const showKids = hasKids && (!collapsed || searching);
    const cnt = hasKids ? topoOrgDescCount(n) : 0;
    const ic = { root: ['#b7791f', 'س'], person: ['var(--tc-person)', 'ش'], unit: ['var(--tc-unit)', 'و'], server: ['var(--tc-server)', 'س'], category: ['var(--tc-category)', 'م'], staff: ['#0e7c86', 'ک'] }[n.kind] || ['#8a8f98', '؟'];
    const drag = supOnly() && (n.kind === 'unit' || n.kind === 'server' || n.kind === 'staff');
    return '<div class="topo-org-row" data-org-id="' + esc(n.id) + '" data-org-kind="' + n.kind + '" data-org-data="' + esc(n.dataId || '') + '" data-org-graph="' + esc(n.graphId || '') + '" data-org-depth="' + depth + '" draggable="' + (drag ? 'true' : 'false') + '">'
      + (hasKids ? '<button type="button" class="topo-org-tw" data-org-toggle="' + esc(n.id) + '">' + (collapsed && !searching ? '◂' : '▾') + '</button>' : '<span class="topo-org-tw"></span>')
      + '<span class="topo-org-ic" style="background:' + ic[0] + '">' + ic[1] + '</span>'
      + '<span class="topo-org-lb">' + esc(n.label) + '</span>'
      + (n.sub ? '<span class="topo-org-sub">' + esc(n.sub) + '</span>' : '')
      + (hasKids && collapsed && !searching ? '<span class="topo-org-cnt">' + faNum(cnt) + ' زیرشاخه</span>' : '')
      + '</div>'
      + (hasKids ? '<div class="topo-org-children"' + (showKids ? '' : ' style="display:none"') + '>' + topoOrgHtml(kids, depth + 1) + '</div>' : '');
  }).join('');
}
// سیم‌کشی درخت سازمانی: باز/بسته، کلیک = کارت، درگ = جابه‌جایی والد (فقط سرپرست).
function topoOrgBind(ow) {
  ow.querySelectorAll('[data-org-toggle]').forEach(function (b) {
    b.onclick = function (ev) {
      ev.stopPropagation();
      const row = b.closest('.topo-org-row');
      const depth = parseInt((row && row.dataset.orgDepth) || '0', 10);
      const id = b.dataset.orgToggle;
      topoState.orgCollapsed[id] = !topoOrgIsCollapsed(id, depth);
      topoOrgSaveCollapsed();
      renderTopoMap();
    };
  });
  ow.querySelectorAll('.topo-org-row').forEach(function (row) {
    row.onclick = function () { topoOrgOpenCard(row); };
    row.addEventListener('dragstart', function (ev) {
      if (!supOnly()) { ev.preventDefault(); return; }
      try { ev.dataTransfer.setData('text/plain', row.dataset.orgId); ev.dataTransfer.effectAllowed = 'move'; } catch (e) {}
      topoOrgDrag = { id: row.dataset.orgId, kind: row.dataset.orgKind, data: row.dataset.orgData };
    });
    row.addEventListener('dragover', function (ev) {
      if (!topoOrgDrag) return;
      if (!topoOrgDropOk(topoOrgDrag.kind, row.dataset.orgKind)) return;
      ev.preventDefault();
      row.classList.add('drop-ok');
    });
    row.addEventListener('dragleave', function () { row.classList.remove('drop-ok'); });
    row.addEventListener('drop', function (ev) {
      ev.preventDefault();
      row.classList.remove('drop-ok');
      if (topoOrgDrag) topoOrgDrop(topoOrgDrag, { kind: row.dataset.orgKind, data: row.dataset.orgData, id: row.dataset.orgId });
      topoOrgDrag = null;
    });
  });
}
// کلیک روی ردیف درخت = کارت همان گره (عین ستونی)؛ پرسنل و ریشه کارت ساده خودشان را دارند.
function topoOrgOpenCard(row) {
  const graphId = row.dataset.orgGraph || '';
  if (graphId) {
    topoOpenCard(graphId);
    topoOrgPlaceCard(row);
    return;
  }
  const kind = row.dataset.orgKind;
  const card = document.getElementById('topoCard');
  if (!card) return;
  if (kind === 'staff') {
    const u = (users || []).find(function (x) { return x.id === row.dataset.orgData; });
    if (!u) return;
    topoCardNode = 'org-staff:' + u.id;
    const name = ((u.firstName || '') + ' ' + (u.lastName || '')).trim() || u.id;
    card.innerHTML = '<h4>' + esc(name) + '</h4><div class="kind">کارمند • ' + esc(u.post || '') + '</div>'
      + '<dl><dt>واحد</dt><dd>' + esc(u.unit || '—') + '</dd><dt>محل</dt><dd>' + esc(u.office || '—') + '</dd><dt>تلفن داخلی</dt><dd>' + esc(u.internalPhone || '—') + '</dd><dt>وضعیت</dt><dd>' + esc(u.status || '—') + '</dd></dl>'
      + '<div class="row"><button class="btn ghost btn-sm" data-org-staff-detail="' + esc(u.id) + '">جزئیات کارمند</button><button class="btn ghost btn-sm" data-card-act="close">بستن</button></div>';
  } else if (kind === 'root') {
    topoCardNode = 'org-root';
    card.innerHTML = '<h4>سرپرست سامانه</h4><div class="kind">ریشه درخت سازمانی</div>'
      + '<dl><dt>زیرمجموعه</dt><dd>همه راهبرها و کارشناس‌ها</dd></dl>'
      + '<p class="meta">درخت فقط رابطه پوشش/مسئولیت را نشان می‌دهد؛ مالکیت تیکت، وابستگی و دسترسی در نمای ستونی و زنده‌اند.</p>'
      + '<div class="row"><button class="btn ghost btn-sm" data-card-act="close">بستن</button></div>';
  } else {
    return;
  }
  card.style.display = 'block';
  topoOrgPlaceCard(row);
  card.querySelectorAll('[data-org-staff-detail]').forEach(function (b) {
    b.onclick = function () { topoCloseCard(); openUserDetail(b.dataset.orgStaffDetail); };
  });
  card.querySelectorAll('[data-card-act="close"]').forEach(function (b) {
    b.onclick = function () { topoCloseCard(); };
  });
}
// جای کارت شناور کنار ردیف درخت — سمت خالی (چپ) ردیف.
function topoOrgPlaceCard(row) {
  const card = document.getElementById('topoCard');
  const wrap = document.getElementById('topoWrap');
  if (!card || !row || !wrap) return;
  const wr = wrap.getBoundingClientRect(), rr = row.getBoundingClientRect();
  const left = Math.max(8, Math.min(wr.width - 316, (rr.left - wr.left) - 324));
  const top = Math.max(8, Math.min(wr.height - 120, rr.top - wr.top));
  card.style.left = left + 'px';
  card.style.top = top + 'px';
}
// جابه‌جایی والد در نمای سازمانی — همان مسیر ذخیره فرم سنتی، با همان اعتبارسنجی (فقط سرپرست).
function topoOrgDrop(drag, drop) {
  if (!supOnly()) { toast('جابه‌جایی فقط با سرپرست است.'); return; }
  if (drag.kind === 'unit' && drop.kind === 'person') {
    const p = (admin.roster || []).find(function (r) { return r.id === drop.data; });
    if (!p || p.roleId !== 'role-op') { toast('واحد فقط زیر راهبر می‌آید.'); return; }
    (admin.roster || []).forEach(function (r) { const i = (r.scopes || []).indexOf(drag.data); if (i >= 0) r.scopes.splice(i, 1); });
    if (((p.scopes || []).indexOf(drag.data)) < 0) { p.scopes = (p.scopes || []).concat([drag.data]); }
    refreshAllPoolMembers();
    store.save();
    logChange('edit', 'roster', '«' + p.name + '»', 'پوشش واحد «' + drag.data + '» از نمای سازمانی به او منتقل شد');
    pushRoster().then(function (ok) { if (!ok) { try { admin.markRosterLocalOnly('ویرایش از نمای سازمانی'); } catch (e) {} toast('در سرور ذخیره نشد؛ به‌صورت محلی ذخیره شد.'); } });
    toast('«' + drag.data + '» زیر «' + p.name + '» آمد.');
    renderTopoMap();
  } else if (drag.kind === 'server' && drop.kind === 'person') {
    const s = (servers || []).find(function (x) { return x.id === drag.data; });
    const p = (admin.roster || []).find(function (r) { return r.id === drop.data; });
    if (!s || !p) return;
    const old = s.ownerName || s.ownerId || '—';
    s.ownerId = p.id; s.ownerName = p.name;
    store.save();
    logChange('edit', 'server', '«' + (s.name || s.id) + '»', 'مالک از «' + old + '» به «' + p.name + '» (از نمای سازمانی)');
    toast('مالک «' + (s.name || s.id) + '» به «' + p.name + '» تغییر کرد.');
    renderTopoMap();
  } else if (drag.kind === 'staff' && drop.kind === 'unit') {
    const u = (users || []).find(function (x) { return x.id === drag.data; });
    if (!u) return;
    const old = u.unit || '—';
    u.unit = drop.data; u.ou = drop.data;
    store.save();
    logChange('edit', 'user', '«' + (((u.firstName || '') + ' ' + (u.lastName || ''))).trim() + '»', 'واحد از «' + old + '» به «' + drop.data + '» (از نمای سازمانی)');
    toast('واحد کارمند به «' + drop.data + '» تغییر کرد.');
    renderTopoMap();
  } else {
    toast('این جابه‌جایی در نمای سازمانی معنا ندارد.');
  }
}
// رندر نمای سازمانی — بوم SVG پنهان می‌شود و درخت جای آن می‌نشیند.
function topoRenderOrg(g) {
  const wrap = document.getElementById('topoWrap');
  const world = document.getElementById('topoWorld');
  const ow = document.getElementById('topoOrgWrap');
  if (!ow) return;
  if (wrap) wrap.classList.remove('topo-mind');
  const sec = document.getElementById('view-topomap'); if (sec) sec.classList.remove('topo-mind');
  if (world) world.style.display = 'none';
  const svg = document.getElementById('topoSvg'); if (svg) svg.style.display = 'none';
  ow.style.display = '';
  const tree = topoBuildOrgTree(g);
  ow.innerHTML = tree.length ? topoOrgHtml(tree, 0) : '<p class="topo-org-empty">در این نما چیزی برای نمایش نیست — فیلترها یا محدوده دسترسی‌تان را چک کنید.</p>';
  topoOrgBind(ow);
  const hint = document.getElementById('topoHint');
  if (hint) hint.textContent = supOnly() ? 'درگ ردیف = جابه‌جایی پوشش/مسئولیت (فقط سرپرست) • کلیک = کارت • شاخه‌ها را باز و بسته کن.' : 'کلیک روی هر ردیف = کارت آن. ویرایش فقط با سرپرست است.';
}
"""


def main():
    with open(TPL, encoding='utf-8') as f:
        t = f.read()

    # A) CSS نمای سازمانی.
    t = rep(t, '.topo-nodes{position:absolute;inset:0}',
            '.topo-nodes{position:absolute;inset:0}' + ORG_CSS)

    # B) دکمه‌های تیک نما: ستونی | زنده | سازمانی.
    t = rep(t,
            '        <button type="button" id="topoViewCanvasBtn" class="on">نمای بوم</button>\n        <button type="button" id="topoViewMindBtn">نمای ذهن</button>',
            '        <button type="button" id="topoViewCanvasBtn" class="on">نمای ستونی</button>\n        <button type="button" id="topoViewMindBtn">نمای زنده</button>\n        <button type="button" id="topoViewOrgBtn">نمای سازمانی</button>')

    # C) کانتینر درخت کنار بوم.
    t = rep(t,
            '            <div id="topoCard" class="topo-card" style="display:none"></div>',
            '            <div id="topoOrgWrap" class="topo-org-wrap" style="display:none"></div>\n            <div id="topoCard" class="topo-card" style="display:none"></div>')

    # D) نام‌های تازه در کامنت §۱۹.
    t = rep(t,
            "   دیداری (§۱۹): «نمای بوم» (ساخت‌یافته و قابل‌درک، پیش‌فرض) و «نمای ذهن»\n   (زبان زنده §۱۶ — پالس تیکت، وزن سیناپس، نورافکن، چشمک ناهنجاری،\n   درخشش تازه‌ها، کاندید هرس). جابه‌جایی نما دیتا را عوض نمی‌کند و چیزی\n   را پنهان نمی‌کند؛ جای گره‌ها و فیلترها در هر دو نما یکی است.",
            "   دیداری (§۱۹): «نمای ستونی» (ساخت‌یافته و قابل‌درک، پیش‌فرض)، «نمای زنده»\n   (زبان زنده §۱۶ — پالس تیکت، وزن سیناپس، نورافکن، چشمک ناهنجاری،\n   درخشش تازه‌ها، کاندید هرس) و «نمای سازمانی» (درخت سلسله‌مراتبی پوشش/مسئولیت، §۲۰).\n   جابه‌جایی نما دیتا را عوض نمی‌کند و چیزی\n   را پنهان نمی‌کند؛ جای گره‌ها و فیلترها در هر سه نما یکی است.")

    # E) normalizeTopoPref: مقدار سوم 'org'.
    t = rep(t,
            "/* نرمال‌سازی رکورد نمای بوم/ذهن — view فقط 'canvas' یا 'mind' است. */\nfunction normalizeTopoPref(p) {\n  p = p || {};\n  return { id: String(p.id || '').trim(), view: (p.view === 'mind' ? 'mind' : 'canvas') };\n}",
            "/* نرمال‌سازی رکورد نمای ستونی/زنده/سازمانی — view فقط 'canvas' یا 'mind' یا 'org' است. */\nfunction normalizeTopoPref(p) {\n  p = p || {};\n  return { id: String(p.id || '').trim(), view: (p.view === 'mind' ? 'mind' : p.view === 'org' ? 'org' : 'canvas') };\n}")

    # F) کامنت‌های topoViewGet/Set.
    t = rep(t,
            "/* نمای بوم/ذهن برای این کاربر — رکورد topoview:<accountId> روی سرور، با آینه لوکال. */\n/* نمای بوم/ذهن برای این کاربر — سرپرست accountId ندارد (نشست سرپرست فقط سطح دارد)، پس رکورد ثابت topoview:supervisor مال اوست. */",
            "/* نمای ستونی/زنده/سازمانی برای این کاربر — رکورد topoview:<accountId> روی سرور، با آینه لوکال. */\n/* نمای ستونی/زنده/سازمانی برای این کاربر — سرپرست accountId ندارد (نشست سرپرست فقط سطح دارد)، پس رکورد ثابت topoview:supervisor مال اوست. */")
    t = rep(t,
            "  if (rec) return rec.view === 'mind' ? 'mind' : 'canvas';\n  try { const l = localStorage.getItem('kb-topoview-v1:' + topoViewId()); if (l === 'mind' || l === 'canvas') return l; } catch (e) {}\n  return 'canvas';",
            "  if (rec) return rec.view === 'mind' ? 'mind' : rec.view === 'org' ? 'org' : 'canvas';\n  try { const l = localStorage.getItem('kb-topoview-v1:' + topoViewId()); if (l === 'mind' || l === 'canvas' || l === 'org') return l; } catch (e) {}\n  return 'canvas';")
    t = rep(t,
            "function topoViewSet(v) {\n  v = v === 'mind' ? 'mind' : 'canvas';",
            "function topoViewSet(v) {\n  v = v === 'mind' ? 'mind' : v === 'org' ? 'org' : 'canvas';")

    # G) کامنت‌های TOPOVIEW در store و loadColl (دو مورد یکسان).
    t = rep(t, "/*v2.36-TOPOVIEW: نمای بوم/ذهن هر کاربر*/",
            "/*v2.36-TOPOVIEW: نمای ستونی/زنده/سازمانی هر کاربر*/", must=2)

    # H) توست بازپخش.
    t = rep(t,
            "toast('بازپخش در نمای ذهن انجام می‌شود.');",
            "toast('بازپخش در نمای زنده انجام می‌شود.');")

    # I) سیم‌کشی دکمه سوم در topoInit.
    t = rep(t,
            "  const mb = document.getElementById('topoViewMindBtn');\n  if (mb) mb.onclick = function () { topoViewSet('mind'); };",
            "  const mb = document.getElementById('topoViewMindBtn');\n  if (mb) mb.onclick = function () { topoViewSet('mind'); };\n  const ob = document.getElementById('topoViewOrgBtn');\n  if (ob) ob.onclick = function () { topoViewSet('org'); }; /*v2.37-ORGVIEW*/")

    # J) updateTopoViewToggle: دکمه سوم + پنهان‌کردن انتخاب نوع خط در نمای سازمانی.
    t = rep(t,
            "  const cb = document.getElementById('topoViewCanvasBtn'), mb = document.getElementById('topoViewMindBtn');\n  if (cb) cb.classList.toggle('on', v === 'canvas');\n  if (mb) mb.classList.toggle('on', v === 'mind');\n  const zc = document.getElementById('topoZoomCtl');\n  if (zc) zc.style.display = v === 'mind' ? '' : 'none';",
            "  const cb = document.getElementById('topoViewCanvasBtn'), mb = document.getElementById('topoViewMindBtn'), ob = document.getElementById('topoViewOrgBtn');\n  if (cb) cb.classList.toggle('on', v === 'canvas');\n  if (mb) mb.classList.toggle('on', v === 'mind');\n  if (ob) ob.classList.toggle('on', v === 'org');\n  const zc = document.getElementById('topoZoomCtl');\n  if (zc) zc.style.display = v === 'mind' ? '' : 'none';\n  const lk = document.getElementById('topoLineKind');\n  if (lk) lk.style.display = v === 'org' ? 'none' : ''; /*v2.37-ORGVIEW: در نمای سازمانی کشیدن خط معنا ندارد — جابه‌جایی با درگ است*/")

    # K) topoRenderSvg: پنهان‌کردن درخت و برگرداندن بوم وقتی نما عوض می‌شود.
    t = rep(t,
            "  if (!svg || !wrap || !world) return;\n  const mind = topoViewGet() === 'mind';",
            "  if (!svg || !wrap || !world) return;\n  const ow = document.getElementById('topoOrgWrap'); if (ow) ow.style.display = 'none'; /*v2.37-ORGVIEW: برگشت از نمای سازمانی به بوم/ذهن*/\n  world.style.display = ''; svg.style.display = '';\n  const mind = topoViewGet() === 'mind';")

    # L) بلوک توابع نمای سازمانی + شاخه در renderTopoMap + hint فقط وقتی org نیست.
    t = rep(t, 'function renderTopoMap() {', ORG_JS + '\nfunction renderTopoMap() {')
    t = rep(t,
            "  topoRenderLegend(g);\n  topoRenderSvg(g);\n  updateTopoViewToggle();",
            "  topoRenderLegend(g);\n  if (topoViewGet() === 'org') topoRenderOrg(g); else topoRenderSvg(g); /*v2.37-ORGVIEW*/\n  updateTopoViewToggle();")
    t = rep(t,
            "  if (hint && !topoState.lineKind) hint.textContent = supOnly() ?",
            "  if (hint && topoViewGet() !== 'org' && !topoState.lineKind) hint.textContent = supOnly() ?")

    with open(TPL, 'w', encoding='utf-8') as f:
        f.write(t)
    print('patch_v237_fix4 OK (%s)' % MARK)


if __name__ == '__main__':
    main()
