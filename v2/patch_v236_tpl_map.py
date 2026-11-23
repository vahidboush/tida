# -*- coding: utf-8 -*-
"""v2.36 — پچ قالب: نقشه سامانه (§۱ تا §۸ + §۶ + §۱۶ بوم زنده + §۱۸ + §۱۹).

نمای تازه topomap: بوم SVG دستی (بدون کتابخانه خارجی)، چیدمان ستونی لایه‌ای
راست‌به‌چپ، درگ گره با ماندگاری روی سرور، فیلتر لایه، گره گروه جمع‌شونده،
کارت شناور، تیک دوحالته «نمای بوم | نمای ذهن» (§۱۹) با ماندگاری برای هر
کاربر جدا روی سرور (topoPrefs)، لایه زنده (§۱۶: پالس، وزن سیناپس، نورافکن،
چشمک ناهنجاری، درخشش تازه‌ها، کاندید هرس، بازپخش امروز)، نوار سلامت،
لجند = جعبه‌ابزار (§۱۱٫۶)، اتصال با کشیدن خط.
تلفیقی (§۱۸): هیچ‌چیز از سامانه فعلی حذف/جابه‌جا نمی‌شود؛ نقشه فقط یک
لایه تازه است و نمای سنتی کامل یک کلیک فاصله دارد.
لنگرمحور + idempotent + fail-loud؛ مارکرها: v2.36-TOPOMAP / v2.36-TOPOVIEW.
اجرا:  python3 patch_v236_tpl_map.py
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

TOPO_CSS = """
/* v2.36-TOPOMAP: نقشه سامانه — هر دو تم از متغیرهای سراسری می‌آیند */
.topo-health{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.topo-chip{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:20px;padding:4px 12px;font-size:13px;cursor:pointer}
.topo-chip b{font-weight:700}
.topo-chip.on{border-color:var(--accent);color:var(--accent)}
.topo-chip.warn{border-color:#e8a13a;color:#b97f16}
.topo-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.topo-toolbar input[type=search]{flex:1 1 180px;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--input,#fff);color:var(--ink);font-family:inherit}
.topo-layers{display:flex;flex-wrap:wrap;gap:4px}
.topo-layers label{font-size:12px;border:1px solid var(--line);border-radius:14px;padding:3px 9px;cursor:pointer;background:var(--card);color:var(--ink)}
.topo-layers label.off{opacity:.45}
.topo-view-toggle{display:flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.topo-view-toggle button{border:0;background:var(--card);color:var(--ink);padding:7px 14px;cursor:pointer;font-family:inherit;font-size:13px}
.topo-view-toggle button.on{background:var(--accent);color:#fff}
.topo-main{display:flex;gap:12px;align-items:flex-start}
.topo-legend{flex:0 0 190px;border:1px solid var(--line);border-radius:8px;background:var(--card);padding:8px}
.topo-legend h4{margin:2px 0 8px;font-size:14px}
.topo-leg-row{display:flex;align-items:center;gap:6px;padding:5px 2px;border-top:1px solid var(--line);font-size:13px;color:var(--ink)}
.topo-leg-row:first-of-type{border-top:0}
.topo-dot{width:11px;height:11px;border-radius:50%;flex:0 0 11px}
.topo-leg-row .nm{flex:1;cursor:pointer}
.topo-leg-row .cnt{color:var(--muted);font-size:12px}
.topo-leg-row .mini{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:5px;padding:1px 7px;cursor:pointer;font-size:12px}
.topo-leg-row.off{opacity:.45}
.topo-leg-line{margin-top:10px;border-top:1px solid var(--line);padding-top:8px;font-size:13px;color:var(--ink)}
.topo-leg-line select{width:100%;padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--input,#fff);color:var(--ink);font-family:inherit;margin-top:4px}
.topo-wrap{flex:1;position:relative;border:1px solid var(--line);border-radius:8px;background:var(--card);overflow:auto;min-height:420px}
.topo-svg{display:block}
.topo-node{cursor:pointer}
.topo-node rect{fill:var(--card);stroke-width:1.6}
.topo-k-person rect{stroke:#3c8dbc}
.topo-k-role rect{stroke:#3c8dbc;stroke-dasharray:5 3}
.topo-k-group rect{stroke:#7b5ea7}
.topo-k-unit rect{stroke:#00a65a}
.topo-k-building rect{stroke:#8a6d3b}
.topo-k-server rect{stroke:#dd4b39}
.topo-k-category rect{stroke:#00c0ef}
.topo-k-access rect{stroke:#605ca8}
.topo-node text{fill:var(--ink);font-family:inherit}
.topo-node .sub{fill:var(--muted)}
.topo-node.sel rect{stroke-width:3}
.topo-edge{fill:none;stroke:#9aa7b0;stroke-width:1.4}
.topo-edge.k-coverage{stroke:#3c8dbc}
.topo-edge.k-owner{stroke:#00a65a}
.topo-edge.k-depends{stroke:#8a6d3b;stroke-dasharray:6 4}
.topo-edge.k-member{stroke:#b0b8c0;stroke-dasharray:2 3}
.topo-edge.k-access{stroke:#605ca8;stroke-dasharray:1 4}
.topo-edge-label{fill:var(--muted);font-size:11px}
.topo-wrap.topo-mind .topo-edge{stroke-width:2}
.topo-wrap.topo-mind .topo-edge.k-prune{stroke-dasharray:4 4;stroke:#c9a227}
.topo-wrap.topo-mind .topo-node.topo-fresh rect{stroke-width:3;filter:drop-shadow(0 0 6px rgba(0,166,90,.7))}
.topo-anomaly rect{animation:topoBlink 1.2s ease-in-out infinite}
@keyframes topoBlink{0%,100%{stroke-width:1.6}50%{stroke-width:4;stroke:#e8a13a}}
.topo-pulse{fill:#f39c12;stroke:#fff;stroke-width:1}
.topo-dim{opacity:.14}
.topo-hit rect{stroke-width:3;stroke:#f39c12}
.topo-card{position:absolute;z-index:5;width:300px;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:12px;font-size:13px;color:var(--ink)}
.topo-card h4{margin:0 0 2px;font-size:15px}
.topo-card .kind{color:var(--muted);font-size:12px;margin-bottom:8px}
.topo-card dl{margin:0 0 8px}
.topo-card dt{color:var(--muted);font-size:12px}
.topo-card dd{margin:0 0 6px}
.topo-card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}
.topo-wrap.topo-wiring .topo-node{cursor:crosshair}
"""

TOPO_HTML = """  <section class="view" id="view-topomap">
    <div class="view-head">
      <h2><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="6" r="2.4"/><circle cx="19" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M7 7.5 10.5 16M17 7.5 13.5 16M7.4 6h9.2"/></svg> نقشه سامانه</h2>
      <div class="topo-view-toggle" role="group" aria-label="نمای نقشه">
        <button type="button" id="topoViewCanvasBtn" class="on">نمای بوم</button>
        <button type="button" id="topoViewMindBtn">نمای ذهن</button>
      </div>
    </div>
    <div class="box">
      <div class="box-body">
        <div id="topoHealth" class="topo-health"></div>
        <div class="topo-toolbar">
          <input type="search" id="topoSearch" placeholder="جست‌وجوی گره…">
          <span id="topoLayerFilters" class="topo-layers"></span>
          <select id="topoLineKind" title="نوع خط برای کشیدن اتصال تازه">
            <option value="">— کشیدن خط: خاموش —</option>
            <option value="coverage">پوشش (شخص ← واحد)</option>
            <option value="owner">مالکیت (دسته ← شخص/گروه)</option>
            <option value="depends">وابستگی (سرور ← سرور)</option>
            <option value="access">دسترسی (شخص ← دسترسی)</option>
          </select>
          <button class="btn ghost btn-sm" id="topoReplayBtn" type="button">بازپخش امروز</button>
          <button class="btn ghost btn-sm" id="topoAutoBtn" type="button">چیدمان خودکار</button>
        </div>
        <div class="topo-main">
          <div id="topoLegend" class="topo-legend"></div>
          <div id="topoWrap" class="topo-wrap">
            <svg id="topoSvg" class="topo-svg" xmlns="http://www.w3.org/2000/svg"></svg>
            <div id="topoCard" class="topo-card" style="display:none"></div>
            <div id="topoHint" class="topo-hint"></div>
          </div>
        </div>
        <p class="hint">نمای سنتی کامل یک کلیک فاصله دارد: <a href="javascript:void(0)" id="topoGoServers">سرورها و سامانه‌ها</a> • <a href="javascript:void(0)" id="topoGoTickets">تیکت‌ها</a> • <a href="javascript:void(0)" id="topoGoUsers">لیست پرسنل</a> — نقشه همان دیتاست؛ ویرایش از روی نقشه از همان مسیر ذخیره فرم سنتی با همان اعتبارسنجی سرور انجام می‌شود.</p>
      </div>
    </div>
  </section>

"""

TOPO_JS = r"""
/* ================= v2.36-TOPOMAP: نقشه سامانه =================
   بوم SVG دستی، بدون کتابخانه خارجی. همان دیتای فرم‌های سنتی، دو زبان
   دیداری (§۱۹): «نمای بوم» (ساخت‌یافته و قابل‌درک، پیش‌فرض) و «نمای ذهن»
   (زبان زنده §۱۶ — پالس تیکت، وزن سیناپس، نورافکن، چشمک ناهنجاری،
   درخشش تازه‌ها، کاندید هرس). جابه‌جایی نما دیتا را عوض نمی‌کند و چیزی
   را پنهان نمی‌کند؛ جای گره‌ها و فیلترها در هر دو نما یکی است.
   تلفیقی (§۱۸): نقشه فقط یک لایه تازه است؛ هیچ‌چیز جابه‌جا نمی‌شود. */
const TOPO_NODE_W = 240, TOPO_NODE_H = 52, TOPO_COL_STEP = 292, TOPO_ROW_STEP = 64, TOPO_W = 1180;
const TOPO_KIND_FA = { person: 'اشخاص', role: 'نقش/سمت', group: 'گروه‌های پوشش', unit: 'واحدها', building: 'ساختمان‌ها', server: 'سرور / سامانه', category: 'دسته‌های تیکت', access: 'دسترسی‌ها' };
const TOPO_KIND_COLOR = { person: '#3c8dbc', role: '#3c8dbc', group: '#7b5ea7', unit: '#00a65a', building: '#8a6d3b', server: '#dd4b39', category: '#00c0ef', access: '#605ca8' };
const TOPO_COL_OF = { person: 0, role: 0, group: 0, unit: 1, building: 1, server: 2, category: 3, access: 3 };
let topoState = { layers: { person: true, role: true, group: true, unit: true, building: true, server: true, category: true, access: true }, collapsed: {}, spotlight: null, lineKind: '', search: '' };
try { topoState.collapsed = JSON.parse(localStorage.getItem('kb-topo-collapsed-v1') || '{}') || {}; } catch (e) { topoState.collapsed = {}; }
let topoGraph = null, topoLayout = {}, topoDrag = null, topoWire = null, topoCardNode = null, topoInitDone = false, topoReplayTimers = [];
/* نمای بوم/ذهن برای این کاربر — رکورد topoview:<accountId> روی سرور، با آینه لوکال. */
function topoViewId() { return 'topoview:' + (admin.accountId || ''); }
function topoViewGet() {
  const rec = (typeof topoPrefs !== 'undefined' ? topoPrefs : []).find(function (p) { return p.id === topoViewId(); });
  if (rec) return rec.view === 'mind' ? 'mind' : 'canvas';
  try { const l = localStorage.getItem('kb-topoview-v1:' + (admin.accountId || '')); if (l === 'mind' || l === 'canvas') return l; } catch (e) {}
  return 'canvas';
}
function topoViewSet(v) {
  v = v === 'mind' ? 'mind' : 'canvas';
  const id = topoViewId();
  const ex = (typeof topoPrefs !== 'undefined' ? topoPrefs : []).find(function (p) { return p.id === id; });
  if (ex) ex.view = v; else if (typeof topoPrefs !== 'undefined') topoPrefs.push(normalizeTopoPref({ id: id, view: v }));
  try { localStorage.setItem('kb-topoview-v1:' + (admin.accountId || ''), v); } catch (e) {}
  if (typeof store !== 'undefined' && store.save) store.save();
  renderTopoMap();
}
/* آیا نقش جاری این گره را روی نقشه می‌بیند؟ (§۱۱٫۵: راهبر فقط پوشش خودش،
   کارشناس فقط دسته‌های خودش، مهمان نقشه را نمی‌بیند — مهمان از VIEW_ROLES رد نمی‌شود.) */
function topoVisible(n) {
  const role = admin.roleId || '';
  if (admin.levelRank(admin.level) >= 2 || role === 'role-net') return true;
  if (role === 'role-op') {
    const me = admin.accountId || '';
    const myScopes = ((admin.roster || []).find(function (r) { return r.id === me; }) || {}).scopes || [];
    if (n.kind === 'person') return n.dataId === me;
    if (n.kind === 'group') return poolEffectiveMembers((ticketPools || []).find(function (p) { return p.id === n.dataId; }) || {}).indexOf(me) >= 0;
    if (n.kind === 'unit') return myScopes.some(function (s) { return scopeCoversUnit([s], n.dataId); });
    if (n.kind === 'building') return (units || []).some(function (u) { return u.b === n.dataId && myScopes.some(function (s) { return scopeCoversUnit([s], u.n); }); });
    if (n.kind === 'server') return myScopes.some(function (s) { return scopeCoversUnit([s], n.data.unit || ''); });
    if (n.kind === 'category' || n.kind === 'role') return true;
    if (n.kind === 'access') return (((admin.roster || []).find(function (r) { return r.id === me; }) || {}).accesses || []).some(function (a) { return a.key === n.dataId; });
    return false;
  }
  if (role === 'role-sw') {
    const me = admin.accountId || '';
    if (n.kind === 'person') return n.dataId === me;
    if (n.kind === 'server') return true;
    if (n.kind === 'category') {
      const cat = (ticketCats || []).find(function (c) { return c.id === n.dataId; }) || {};
      return (cat.topics || []).some(function (t) { return t.ownerRule && ((t.ownerRule.kind === 'role' && t.ownerRule.id === 'role-sw') || (t.ownerRule.kind === 'person' && t.ownerRule.id === me)); });
    }
    return false;
  }
  return true;
}
/* ساخت گراف از همان دیتای فعلی — یک منبع حقیقت (§۶). */
function topoBuildGraph() {
  const nodes = [], edges = [];
  const now = Date.now(), d30 = now - 30 * 864e5, d90 = now - 90 * 864e5;
  const recentTickets = (tickets || []).filter(function (t) { return t.createdAt && new Date(t.createdAt).getTime() >= d30; });
  const ticketWeight = function (fn) { return (tickets || []).filter(fn).length; };
  const ticketLast = function (fn) { let m = 0; (tickets || []).forEach(function (t) { if (fn(t)) { const ts = t.createdAt ? new Date(t.createdAt).getTime() : 0; if (ts > m) m = ts; } }); return m; };
  const addNode = function (id, kind, label, sub, data) { nodes.push({ id: id, kind: kind, label: label, sub: sub || '', data: data || null, dataId: (data && (data.id || data.key)) || id }); };
  (admin.roster || []).filter(function (r) { return (r.roleId || '') !== 'role-guest'; }).forEach(function (r) {
    addNode('person:' + r.id, 'person', r.name || r.id, ((roleById(r.roleId) || {}).name || r.roleId || ''), r);
  });
  (ticketPools || []).forEach(function (p) {
    addNode('group:' + p.id, 'group', p.name || p.id, faNum(poolEffectiveMembers(p).length) + ' عضو', p);
  });
  const roleOwners = {};
  (ticketCats || []).forEach(function (c) { (c.topics || []).forEach(function (t) { if (t.ownerRule && t.ownerRule.kind === 'role') roleOwners[t.ownerRule.id] = true; }); });
  (routingRules || []).forEach(function (r) { if (r.destKind === 'role') roleOwners[r.destId] = true; });
  Object.keys(roleOwners).forEach(function (rid) { addNode('role:' + rid, 'role', 'نقش: ' + ((roleById(rid) || {}).name || rid), 'چرخشی', { id: rid }); });
  (units || []).forEach(function (u) { addNode('unit:' + u.n, 'unit', u.n, u.g || '', u); });
  const buildings = {};
  (units || []).forEach(function (u) { if (u.b) buildings[u.b] = true; });
  Object.keys(buildings).forEach(function (b) { addNode('building:' + b, 'building', b, 'ساختمان', { id: b }); });
  (servers || []).forEach(function (s) {
    const st = serverEffStatus(s);
    addNode('server:' + s.id, 'server', s.name || s.id, serverKindFa(s) + (st === 'down' ? ' • قطع' : st === 'retired' ? ' • خارج از سرویس' : ''), s);
  });
  (ticketCats || []).forEach(function (c) { addNode('category:' + c.id, 'category', c.name || c.id, faNum((c.topics || []).length) + ' موضوع', c); });
  (typeof ACCESS_CATALOG !== 'undefined' ? ACCESS_CATALOG : []).forEach(function (a) { addNode('access:' + a.key, 'access', a.title || a.key, '', a); });
  const addEdge = function (from, to, kind, label) {
    const e = { id: from + '>' + to + ':' + kind, from: from, to: to, kind: kind, label: label || '', weight: 0, lastUsed: 0, ticketIds: [] };
    edges.push(e); return e;
  };
  (admin.roster || []).filter(function (r) { return (r.roleId || '') !== 'role-guest'; }).forEach(function (r) {
    (r.scopes || []).forEach(function (s) {
      (units || []).forEach(function (u) {
        if (!unitMatchesName(u, s)) return;
        const e = addEdge('person:' + r.id, 'unit:' + u.n, 'coverage');
        const wf = function (t) { return t.assigneeId === r.id && personRoutingUnit((users || []).find(function (x) { return x.id === t.requesterId; }) || {}) === u.n; };
        e.weight = ticketWeight(wf);
        e.lastUsed = ticketLast(wf);
        e.ticketIds = recentTickets.filter(wf).slice(0, 2).map(function (tk) { return tk.code || tk.id; });
      });
    });
    (r.accesses || []).forEach(function (a) { addEdge('person:' + r.id, 'access:' + a.key, 'access'); });
  });
  (ticketPools || []).forEach(function (p) {
    const eff = poolEffectiveMembers(p);
    eff.forEach(function (mid) { addEdge('person:' + mid, 'group:' + p.id, 'member'); });
    (p.coverage || []).forEach(function (u) {
      const e = addEdge('group:' + p.id, 'unit:' + u, 'coverage');
      const wf = function (t) { return eff.indexOf(t.assigneeId) >= 0 && personRoutingUnit((users || []).find(function (x) { return x.id === t.requesterId; }) || {}) === u; };
      e.weight = ticketWeight(wf);
      e.lastUsed = ticketLast(wf);
      e.ticketIds = recentTickets.filter(wf).slice(0, 2).map(function (tk) { return tk.code || tk.id; });
    });
  });
  (ticketCats || []).forEach(function (c) {
    (c.topics || []).forEach(function (t) {
      if (!t.ownerRule) return;
      const o = t.ownerRule;
      const to = o.kind === 'person' ? 'person:' + o.id : o.kind === 'pool' ? 'group:' + o.id : o.kind === 'role' ? 'role:' + o.id : null;
      if (!to) return;
      const e = addEdge('category:' + c.id, to, 'owner', t.name);
      e.weight = ticketWeight(function (tk) { return tk.categoryId === c.id && tk.topicId === t.id; });
      e.lastUsed = ticketLast(function (tk) { return tk.categoryId === c.id && tk.topicId === t.id; });
      e.ticketIds = recentTickets.filter(function (tk) { return tk.categoryId === c.id && tk.topicId === t.id; }).slice(0, 2).map(function (tk) { return tk.code || tk.id; });
    });
  });
  (servers || []).forEach(function (s) {
    if (s.linkedServerId) addEdge('server:' + s.id, 'server:' + s.linkedServerId, 'depends');
    if (s.unit) { /* سرور به ساختمان واحدش هم وصل است */
      const u = (units || []).find(function (x) { return x.n === s.unit; });
      if (u && u.b) addEdge('server:' + s.id, 'building:' + u.b, 'depends');
    }
  });
  /* سلامت: واحد بی‌پوشش، دسته بی‌مالک، SSL در شرف انقضا */
  const coveredUnits = {};
  edges.forEach(function (e) { if (e.kind === 'coverage' && e.to.indexOf('unit:') === 0) coveredUnits[e.to.slice(5)] = true; });
  const uncovered = (units || []).filter(function (u) { return !coveredUnits[u.n]; }).map(function (u) { return u.n; });
  const ownerless = (ticketCats || []).filter(function (c) { return !(c.topics || []).some(function (t) { return !!t.ownerRule; }) && !c.defaultAssigneeId; }).map(function (c) { return c.id; });
  const sslSoon = (servers || []).filter(function (s) {
    if (!s.sslExpiry || s.retired) return false;
    const d = new Date(s.sslExpiry).getTime(); return d > now && d - now <= 30 * 864e5;
  }).map(function (s) { return s.id; });
  const freshIds = {};
  (changeLog || []).forEach(function (e) {
    const ts = e.ts ? new Date(e.ts).getTime() : 0;
    if (ts >= now - 864e5 && (e.recordId || e.id)) freshIds[e.recordId || e.id] = true;
  });
  const anomalies = [];
  uncovered.slice(0, 3).forEach(function (n) { anomalies.push('unit:' + n); });
  ownerless.slice(0, 3 - anomalies.length).forEach(function (id) { anomalies.push('category:' + id); });
  (servers || []).filter(function (s) { return serverEffStatus(s) === 'down'; }).slice(0, Math.max(0, 3 - anomalies.length)).forEach(function (s) { anomalies.push('server:' + s.id); });
  return { nodes: nodes, edges: edges, uncovered: uncovered, ownerless: ownerless, sslSoon: sslSoon, freshIds: freshIds, anomalies: anomalies.slice(0, 3), now: now, d90: d90 };
}
/* چیدمان ستونی لایه‌ای راست‌به‌چپ + جای ذخیره‌شده گره‌ها. */
function topoLayoutGraph(g) {
  const byCol = { 0: [], 1: [], 2: [], 3: [] };
  g.nodes.forEach(function (n) { if (topoVisible(n) && topoState.layers[n.kind]) byCol[TOPO_COL_OF[n.kind]].push(n); });
  Object.keys(byCol).forEach(function (c) { byCol[c].sort(function (a, b) { return (a.label || '').localeCompare(b.label || '', 'fa'); }); });
  const maxRows = Math.max.apply(null, Object.keys(byCol).map(function (c) { return byCol[c].length; }).concat([1]));
  const H = Math.max(560, maxRows * TOPO_ROW_STEP + 40);
  const layout = {};
  Object.keys(byCol).forEach(function (c) {
    const col = +c;
    const x = TOPO_W - 24 - TOPO_NODE_W - col * TOPO_COL_STEP;
    byCol[col].forEach(function (n, i) {
      let x0 = x, y0 = 20 + i * TOPO_ROW_STEP;
      const saved = (typeof mapPositions !== 'undefined' ? mapPositions : []).find(function (p) { return p.id === n.id; });
      if (saved) { x0 = Math.max(0, Math.min(TOPO_W - TOPO_NODE_W, saved.x)); y0 = Math.max(0, Math.min(H - TOPO_NODE_H, saved.y)); }
      layout[n.id] = { x: x0, y: y0, w: TOPO_NODE_W, h: TOPO_NODE_H, node: n };
    });
  });
  return { layout: layout, H: H };
}
function topoEdgePath(a, b) {
  if (a.x === b.x) { /* هم‌ستون: از پایین یکی به بالای دیگری */
    const top = a.y < b.y ? a : b, bot = a.y < b.y ? b : a;
    const x = a.x + a.w / 2;
    return 'M ' + x + ' ' + (top.y + top.h) + ' C ' + x + ' ' + (top.y + top.h + 40) + ', ' + x + ' ' + (bot.y - 40) + ', ' + x + ' ' + bot.y;
  }
  /* جهت خط از مبدأ به مقصد است؛ لنگرها بر حسب راست/چپ بودن گره‌ها می‌چرخند. */
  const fromRight = a.x > b.x;
  const x1 = fromRight ? a.x : a.x + a.w, y1 = a.y + a.h / 2;
  const x2 = fromRight ? b.x + b.w : b.x, y2 = b.y + b.h / 2;
  const c1x = fromRight ? x1 - 70 : x1 + 70;
  const c2x = fromRight ? x2 + 70 : x2 - 70;
  return 'M ' + x1 + ' ' + y1 + ' C ' + c1x + ' ' + y1 + ', ' + c2x + ' ' + y2 + ', ' + x2 + ' ' + y2;
}
function topoRenderHealth(g) {
  const el = document.getElementById('topoHealth');
  if (!el) return;
  const chip = function (key, txt, warn) {
    return '<button type="button" class="topo-chip' + (warn ? ' warn' : '') + (topoState.spotlight === key ? ' on' : '') + '" data-spot="' + key + '">' + txt + '</button>';
  };
  el.innerHTML = chip('', 'گره‌ها: <b>' + faNum(g.nodes.length) + '</b> • خط‌ها: <b>' + faNum(g.edges.length) + '</b>', false)
    + chip('uncovered', 'واحد بی‌پوشش: <b>' + faNum(g.uncovered.length) + '</b>', g.uncovered.length > 0)
    + chip('ownerless', 'دسته بی‌مالک: <b>' + faNum(g.ownerless.length) + '</b>', g.ownerless.length > 0)
    + chip('ssl', 'SSL در شرف انقضا: <b>' + faNum(g.sslSoon.length) + '</b>', g.sslSoon.length > 0);
  el.querySelectorAll('[data-spot]').forEach(function (b) {
    b.onclick = function () {
      const k = b.dataset.spot;
      topoState.spotlight = (topoState.spotlight === k || k === '') ? null : k;
      renderTopoMap();
    };
  });
}
function topoRenderLegend(g) {
  const el = document.getElementById('topoLegend');
  if (!el) return;
  const counts = {};
  g.nodes.forEach(function (n) { counts[n.kind] = (counts[n.kind] || 0) + 1; });
  let h = '<h4>لجند — جعبه‌ابزار</h4>';
  Object.keys(TOPO_KIND_FA).forEach(function (kind) {
    const off = !topoState.layers[kind];
    h += '<div class="topo-leg-row' + (off ? ' off' : '') + '" draggable="true" data-leg="' + kind + '">'
      + '<span class="topo-dot" style="background:' + TOPO_KIND_COLOR[kind] + '"></span>'
      + '<span class="nm" data-leg-filter="' + kind + '" title="فیلتر بوم به همین نوع">' + TOPO_KIND_FA[kind] + '</span>'
      + '<span class="cnt">' + faNum(counts[kind] || 0) + '</span>'
      + '<button type="button" class="mini" data-leg-add="' + kind + '" title="ساخت گره تازه همین نوع">＋</button>'
      + '<button type="button" class="mini" data-leg-mgr="' + kind + '" title="مدیریت فهرست مرجع همین نوع">⚙</button></div>';
  });
  h += '<div class="topo-leg-line"><label>کشیدن خط تازه (فقط سرپرست)</label><select id="topoLegLineKind">'
    + '<option value="">— خاموش —</option>'
    + '<option value="coverage"' + (topoState.lineKind === 'coverage' ? ' selected' : '') + '>پوشش</option>'
    + '<option value="owner"' + (topoState.lineKind === 'owner' ? ' selected' : '') + '>مالکیت</option>'
    + '<option value="depends"' + (topoState.lineKind === 'depends' ? ' selected' : '') + '>وابستگی</option>'
    + '<option value="access"' + (topoState.lineKind === 'access' ? ' selected' : '') + '>دسترسی</option></select></div>';
  el.innerHTML = h;
  el.querySelectorAll('[data-leg-filter]').forEach(function (s) {
    s.onclick = function () {
      const k = s.dataset.legFilter;
      const only = Object.keys(topoState.layers).every(function (x) { return x === k ? topoState.layers[x] : !topoState.layers[x]; });
      if (only) Object.keys(topoState.layers).forEach(function (x) { topoState.layers[x] = true; });
      else Object.keys(topoState.layers).forEach(function (x) { topoState.layers[x] = (x === k); });
      renderTopoMap();
    };
  });
  el.querySelectorAll('[data-leg-add]').forEach(function (b) { b.onclick = function () { topoCreateNode(b.dataset.legAdd); }; });
  el.querySelectorAll('[data-leg-mgr]').forEach(function (b) { b.onclick = function () { topoManageKind(b.dataset.legMgr); }; });
  el.querySelectorAll('[data-leg]').forEach(function (row) {
    row.addEventListener('dragstart', function (ev) { ev.dataTransfer.setData('text/topo-kind', row.dataset.leg); });
  });
  const sel = document.getElementById('topoLegLineKind');
  if (sel) sel.onchange = function () { topoSetLineKind(sel.value); };
}
function topoSetLineKind(k) {
  topoState.lineKind = k || '';
  const wrap = document.getElementById('topoWrap');
  if (wrap) wrap.classList.toggle('topo-wiring', !!topoState.lineKind);
  const sel = document.getElementById('topoLineKind');
  if (sel) sel.value = topoState.lineKind;
  const legSel = document.getElementById('topoLegLineKind');
  if (legSel) legSel.value = topoState.lineKind;
  const hint = document.getElementById('topoHint');
  if (hint) hint.textContent = topoState.lineKind ? 'خط «' + ({ coverage: 'پوشش', owner: 'مالکیت', depends: 'وابستگی', access: 'دسترسی' })[topoState.lineKind] + '» فعال است — از یک گره به گره دیگر بکش.' : '';
}
/* ساخت گره تازه همان نوع (جای خودکار کنار هم‌نوع‌ها — جای ذخیره ندارد). */
function topoCreateNode(kind) {
  if (!supOnly()) { toast('ساخت گره فقط با سرپرست است.'); return; }
  if (kind === 'server') openServerForm(null);
  else if (kind === 'group') openPoolEditor(null);
  else if (kind === 'category') openCatEditor(null);
  else if (kind === 'unit' || kind === 'building') openUnitsDlgPencil();
  else if (kind === 'person') { showView('settings'); showSettingsSection('admins'); toast('کاربر تازه از تنظیمات — بخش کارشناسان و راهبرها — ساخته می‌شود.'); }
  else if (kind === 'access') { showView('settings'); showSettingsSection('users'); toast('نوع دسترسی تازه از تنظیمات — بخش کاربران و واحدها — ساخته می‌شود.'); }
  else if (kind === 'role') { showView('settings'); showSettingsSection('admins'); toast('نقش تازه از تنظیمات — بخش کارشناسان و راهبرها — ساخته می‌شود.'); }
}
/* مدیریت فهرست مرجع همان نوع (فقط سرپرست) — بدون رفتن به تنظیماتِ جدا. */
function topoManageKind(kind) {
  if (!supOnly()) { toast('مدیریت فقط با سرپرست است.'); return; }
  if (kind === 'server') showView('servers');
  else if (kind === 'group') { showView('settings'); showSettingsSection('routing'); }
  else if (kind === 'category') { showView('settings'); showSettingsSection('tickets'); }
  else if (kind === 'unit' || kind === 'building') { showView('settings'); showSettingsSection('users'); }
  else if (kind === 'person' || kind === 'role') { showView('settings'); showSettingsSection('admins'); }
  else if (kind === 'access') { showView('settings'); showSettingsSection('users'); }
}
function topoRenderSvg(g) {
  const svg = document.getElementById('topoSvg');
  const wrap = document.getElementById('topoWrap');
  if (!svg || !wrap) return;
  const mind = topoViewGet() === 'mind';
  wrap.classList.toggle('topo-mind', mind);
  const laid = topoLayoutGraph(g);
  topoLayout = laid.layout;
  const H = laid.H;
  const visible = {};
  g.nodes.forEach(function (n) { visible[n.id] = topoVisible(n) && topoState.layers[n.kind] && !!laid.layout[n.id]; });
  const spotSet = {};
  if (topoState.spotlight) {
    const ids = topoState.spotlight === 'uncovered' ? g.uncovered.map(function (n) { return 'unit:' + n; })
      : topoState.spotlight === 'ownerless' ? g.ownerless.map(function (id) { return 'category:' + id; })
      : g.sslSoon.map(function (id) { return 'server:' + id; });
    ids.forEach(function (id) { spotSet[id] = true; });
    g.edges.forEach(function (e) { if (spotSet[e.from] || spotSet[e.to]) { spotSet[e.from] = true; spotSet[e.to] = true; } });
  }
  const q = norm(topoState.search || '');
  const hitSet = {};
  if (q) g.nodes.forEach(function (n) { if (norm(n.label || '').indexOf(q) >= 0) hitSet[n.id] = true; });
  const collapsedGroups = topoState.collapsed;
  let h = '<defs><marker id="topoArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9aa7b0"/></marker></defs>';
  /* خط‌ها */
  g.edges.forEach(function (e) {
    const a = laid.layout[e.from], b = laid.layout[e.to];
    if (!a || !b || !visible[e.from] || !visible[e.to]) return;
    if (e.from.indexOf('group:') === 0 && collapsedGroups[e.from.slice(6)]) return;
    if (e.to.indexOf('group:') === 0 && collapsedGroups[e.to.slice(6)]) return;
    const prune = mind && (e.kind === 'coverage' || e.kind === 'owner') && e.weight === 0 && e.lastUsed === 0;
    const w = mind ? (1.4 + Math.min(e.weight, 12) * 0.45) : 1.4;
    const dim = (topoState.spotlight && !spotSet[e.from] && !spotSet[e.to]) || (q && !hitSet[e.from] && !hitSet[e.to]);
    h += '<path data-edge="' + esc(e.id) + '" class="topo-edge k-' + e.kind + (prune ? ' k-prune' : '') + (dim ? ' topo-dim' : '') + '" d="' + topoEdgePath(a, b) + '" stroke-width="' + w.toFixed(1) + '" marker-end="url(#topoArr)"><title>' + esc((e.label ? e.label + ' — ' : '') + 'تیکت ۳۰ روز اخیر: ' + faNum(e.weight)) + '</title></path>';
    if (prune) {
      const mx = (a.x + b.x + TOPO_NODE_W) / 2, my = (a.y + b.y + TOPO_NODE_H) / 2;
      h += '<text class="topo-edge-label" x="' + mx + '" y="' + (my - 4) + '" text-anchor="middle">کاندید هرس — بدون تیکت</text>';
    }
  });
  /* پالس تیکت — فقط نمای ذهن؛ هر پالس یک تیکت واقعی است (§۱۶ قانون ۲). */
  if (mind) {
    g.edges.forEach(function (e) {
      const a = laid.layout[e.from], b = laid.layout[e.to];
      if (!a || !b || !visible[e.from] || !visible[e.to] || !e.ticketIds || !e.ticketIds.length) return;
      e.ticketIds.forEach(function (code, i) {
        h += '<circle r="4.5" class="topo-pulse"><title>تیکت ' + esc(code) + '</title><animateMotion dur="4s" begin="' + (i * 1.6) + 's" repeatCount="indefinite" path="' + topoEdgePath(a, b) + '"/></circle>';
      });
    });
  }
  /* گره‌ها */
  g.nodes.forEach(function (n) {
    const L = laid.layout[n.id];
    if (!L || !visible[n.id]) return;
    const isGroup = n.kind === 'group';
    const collapsed = isGroup && !!collapsedGroups[n.dataId];
    const members = isGroup ? poolEffectiveMembers(n.data) : [];
    const hh = collapsed ? TOPO_NODE_H : (isGroup && members.length ? TOPO_NODE_H + Math.min(members.length, 5) * 16 + 6 : TOPO_NODE_H);
    const fresh = g.freshIds[n.dataId] || g.freshIds[n.id];
    const anomaly = mind && g.anomalies.indexOf(n.id) >= 0;
    const dim = (topoState.spotlight && !spotSet[n.id]) || (q && !hitSet[n.id]);
    const sel = topoCardNode === n.id;
    const down = n.kind === 'server' && serverEffStatus(n.data) === 'down';
    let label = n.label, sub = n.sub || '';
    if (label.length > 30) label = label.slice(0, 29) + '…';
    if (sub.length > 34) sub = sub.slice(0, 33) + '…';
    h += '<g class="topo-node topo-k-' + n.kind + (fresh ? ' topo-fresh' : '') + (anomaly ? ' topo-anomaly' : '') + (dim ? ' topo-dim' : '') + (hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" transform="translate(' + L.x + ',' + L.y + ')">'
      + '<rect width="' + TOPO_NODE_W + '" height="' + hh + '" rx="8"></rect>'
      + '<circle cx="14" cy="18" r="5" fill="' + TOPO_KIND_COLOR[n.kind] + '"></circle>'
      + '<text x="26" y="22" font-size="13" font-weight="700">' + esc(label) + '</text>'
      + '<text class="sub" x="26" y="40" font-size="11">' + esc(sub) + '</text>';
    if (down) h += '<text x="' + (TOPO_NODE_W - 12) + '" y="22" font-size="13" text-anchor="end" fill="#e8a13a">⚠ قطع</text>';
    if (isGroup) {
      h += '<text x="' + (TOPO_NODE_W - 12) + '" y="40" font-size="12" text-anchor="end" class="topo-grp-toggle" data-grp="' + esc(n.dataId) + '">' + (collapsed ? '＋ باز' : '－ جمع') + '</text>';
      if (!collapsed) members.slice(0, 5).forEach(function (mid, i) {
        const r = (admin.roster || []).find(function (x) { return x.id === mid; }) || {};
        h += '<text x="14" y="' + (TOPO_NODE_H + 14 + i * 16) + '" font-size="11" class="sub">• ' + esc(r.name || mid) + '</text>';
      });
      if (members.length > 5) h += '<text x="14" y="' + (TOPO_NODE_H + 14 + 5 * 16) + '" font-size="11" class="sub">… و ' + faNum(members.length - 5) + ' نفر دیگر</text>';
    }
    h += '</g>';
  });
  svg.setAttribute('viewBox', '0 0 ' + TOPO_W + ' ' + H);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', H);
  svg.innerHTML = h;
  svg.querySelectorAll('.topo-grp-toggle').forEach(function (t) {
    t.addEventListener('click', function (ev) {
      ev.stopPropagation();
      const id = t.dataset.grp;
      topoState.collapsed[id] = !topoState.collapsed[id];
      try { localStorage.setItem('kb-topo-collapsed-v1', JSON.stringify(topoState.collapsed)); } catch (e) {}
      renderTopoMap();
    });
  });
}
function topoSvgPoint(ev) {
  const svg = document.getElementById('topoSvg');
  const pt = svg.createSVGPoint();
  pt.x = ev.clientX; pt.y = ev.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
function topoSavePos(id, x, y) {
  if (!supOnly()) return;
  const ex = (typeof mapPositions !== 'undefined' ? mapPositions : []).find(function (p) { return p.id === id; });
  if (ex) { ex.x = Math.round(x); ex.y = Math.round(y); }
  else if (typeof mapPositions !== 'undefined') mapPositions.push(normalizeMapPosition({ id: id, x: Math.round(x), y: Math.round(y) }));
  saveColl(KEY_MAPPOS, mapPositions);
  if (typeof store !== 'undefined' && store.save) store.save();
}
function topoBindSvg() {
  const svg = document.getElementById('topoSvg');
  const wrap = document.getElementById('topoWrap');
  if (!svg || svg.dataset.topoBound) return;
  svg.dataset.topoBound = '1';
  svg.addEventListener('pointerdown', function (ev) {
    if (ev.target.closest('.topo-grp-toggle')) return; /* دکمه جمع/باز گروه، درگ نیست */
    const g = ev.target.closest('.topo-node');
    if (!g) { topoCloseCard(); return; }
    const id = g.dataset.id;
    if (topoState.lineKind && supOnly()) {
      topoWire = { from: id, kind: topoState.lineKind, x: 0, y: 0 };
      ev.preventDefault();
      return;
    }
    if (!supOnly()) return; /* غیرسرپرست فقط کارت را باز می‌کند (pointerup) */
    const p = topoSvgPoint(ev);
    const L = topoLayout[id];
    if (!L) return;
    topoDrag = { id: id, startX: p.x, startY: p.y, origX: L.x, origY: L.y, moved: 0 };
    svg.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  svg.addEventListener('pointermove', function (ev) {
    if (topoWire) {
      const p = topoSvgPoint(ev);
      topoWire.x = p.x; topoWire.y = p.y;
      let tmp = document.getElementById('topoWireTmp');
      if (!tmp) { tmp = document.createElementNS('http://www.w3.org/2000/svg', 'line'); tmp.id = 'topoWireTmp'; tmp.setAttribute('stroke', '#f39c12'); tmp.setAttribute('stroke-width', '2'); tmp.setAttribute('stroke-dasharray', '6 4'); svg.appendChild(tmp); }
      const a = topoLayout[topoWire.from];
      if (a) { tmp.setAttribute('x1', a.x + a.w / 2); tmp.setAttribute('y1', a.y + a.h / 2); tmp.setAttribute('x2', p.x); tmp.setAttribute('y2', p.y); }
      return;
    }
    if (!topoDrag) return;
    const p = topoSvgPoint(ev);
    const dx = p.x - topoDrag.startX, dy = p.y - topoDrag.startY;
    topoDrag.moved = Math.max(topoDrag.moved, Math.abs(dx) + Math.abs(dy));
    if (topoDrag.moved < 4) return;
    const L = topoLayout[topoDrag.id];
    if (!L) return;
    L.x = Math.max(0, Math.min(TOPO_W - L.w, topoDrag.origX + dx));
    L.y = Math.max(0, topoDrag.origY + dy);
    const gEl = svg.querySelector('[data-id="' + CSS.escape(topoDrag.id) + '"]');
    if (gEl) gEl.setAttribute('transform', 'translate(' + L.x + ',' + L.y + ')');
    if (!topoDrag.raf) topoDrag.raf = requestAnimationFrame(function () { topoDrag.raf = null; if (topoDrag) topoRenderSvg(topoGraph); });
  });
  const endDrag = function (ev) {
    if (topoWire) {
      const w = topoWire; topoWire = null;
      const tmp = document.getElementById('topoWireTmp'); if (tmp) tmp.remove();
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const g = el ? el.closest('.topo-node') : null;
      if (g && g.dataset.id !== w.from) topoConnect(w.from, g.dataset.id, w.kind);
      return;
    }
    if (!topoDrag) return;
    const d = topoDrag; topoDrag = null;
    if (d.moved < 5) { topoOpenCard(d.id); return; }
    const L = topoLayout[d.id];
    if (L) topoSavePos(d.id, L.x, L.y);
    renderTopoMap();
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', function () { topoDrag = null; topoWire = null; const tmp = document.getElementById('topoWireTmp'); if (tmp) tmp.remove(); });
  wrap.addEventListener('dragover', function (ev) { ev.preventDefault(); });
  wrap.addEventListener('drop', function (ev) {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData('text/topo-kind');
    if (kind) topoCreateNode(kind);
  });
}
/* اتصال با کشیدن خط — از همان مسیر ذخیره فرم سنتی با همان اعتبارسنجی. */
async function topoConnect(from, to, kind) {
  if (!supOnly()) { toast('اتصال فقط با سرپرست است.'); return; }
  const fk = from.split(':')[0], tk = to.split(':')[0];
  const fid = from.slice(from.indexOf(':') + 1), tid = to.slice(to.indexOf(':') + 1);
  if (kind === 'coverage') {
    let personId = null, unitName = null;
    if (fk === 'person' && tk === 'unit') { personId = fid; unitName = tid; }
    else if (fk === 'unit' && tk === 'person') { personId = tid; unitName = fid; }
    if (!personId) { toast('خط پوشش فقط بین شخص و واحد کشیده می‌شود.'); return; }
    const entry = (admin.roster || []).find(function (r) { return r.id === personId; });
    if (!entry) return;
    entry.scopes = entry.scopes || [];
    if (entry.scopes.indexOf(unitName) < 0) entry.scopes.push(unitName);
    refreshAllPoolMembers();
    const pushed = await pushRoster();
    store.save();
    toast(pushed ? '«' + entry.name + '» حالا «' + unitName + '» را پوشش می‌دهد.' : 'پوشش ثبت شد ولی روی سرور نرفت؛ بعد از اتصال همگام می‌شود.');
    renderTopoMap(); return;
  }
  if (kind === 'owner') {
    if (fk !== 'category') { toast('خط مالکیت از دسته تیکت به شخص/گروه/نقش کشیده می‌شود.'); return; }
    if (tk === 'person') {
      const cat = (ticketCats || []).find(function (c) { return c.id === fid; });
      if (!cat) return;
      cat.defaultAssigneeId = tid;
      store.save();
      toast('مسئول پیش‌فرض دسته «' + cat.name + '» شد «' + (((admin.roster || []).find(function (r) { return r.id === tid; }) || {}).name || tid) + '».');
      renderTopoMap(); return;
    }
    toast('مالک گروه/نقش روی موضوع تنظیم می‌شود — ویرایشگر دسته باز شد.');
    openCatEditor(fid); return;
  }
  if (kind === 'depends') {
    if (fk !== 'server' || tk !== 'server') { toast('خط وابستگی فقط بین دو سرور/سامانه کشیده می‌شود.'); return; }
    const s = (servers || []).find(function (x) { return x.id === fid; });
    if (!s) return;
    s.linkedServerId = tid;
    store.save();
    toast('«' + s.name + '» حالا به «' + (((servers || []).find(function (x) { return x.id === tid; }) || {}).name || tid) + '» وابسته است.');
    renderTopoMap(); return;
  }
  if (kind === 'access') {
    if (fk !== 'person' || tk !== 'access') { toast('خط دسترسی فقط از شخص به دسترسی کشیده می‌شود.'); return; }
    const entry = (admin.roster || []).find(function (r) { return r.id === fid; });
    const u = entry ? (users || []).find(function (x) { return userFullName(x) === entry.name; }) : null;
    if (!u) { toast('برای این شخص رکورد پرسنل پیدا نشد؛ دسترسی از لیست پرسنل داده می‌شود.'); return; }
    u.accesses = u.accesses || [];
    const ex = u.accesses.find(function (a) { return a.key === tid; });
    if (ex) ex.checked = true; else u.accesses.push({ key: tid, title: accessTitle(tid), checked: true });
    store.save();
    toast('دسترسی «' + accessTitle(tid) + '» به «' + entry.name + '» داده شد.');
    renderTopoMap(); return;
  }
}
/* کارت شناور کنار گره — خواندن + ویرایش از همان دیالوگ‌های سنتی. */
function topoOpenCard(id) {
  const card = document.getElementById('topoCard');
  const wrap = document.getElementById('topoWrap');
  const svg = document.getElementById('topoSvg');
  if (!card || !topoGraph) return;
  const n = topoGraph.nodes.find(function (x) { return x.id === id; });
  if (!n) return;
  topoCardNode = id;
  const L = topoLayout[id];
  const sup = supOnly();
  let body = '';
  const dl = function (rows) { return '<dl>' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl>'; };
  const btns = [];
  if (n.kind === 'person') {
    const r = n.data || {};
    body = dl([['نقش', ((roleById(r.roleId) || {}).name || '')], ['محدوده', ((r.scopes || []).join('، ') || 'تعیین نشده')], ['دسترسی‌ها', ((r.accesses || []).map(function (a) { return a.title || a.key; }).join('، ') || '—')]]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="roster">ویرایش در تنظیمات</button>');
  } else if (n.kind === 'group') {
    const eff = poolEffectiveMembers(n.data);
    body = dl([['اعضای مؤثر', eff.map(function (mid) { return ((admin.roster || []).find(function (x) { return x.id === mid; }) || {}).name || mid; }).join('، ') || '—'], ['پوشش', ((n.data.coverage || []).join('، ') || '—')]]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="pool">ویرایش گروه</button>');
  } else if (n.kind === 'unit') {
    const cover = (admin.roster || []).filter(function (r) { return (r.scopes || []).some(function (s) { return scopeCoversUnit([s], n.dataId); }); }).map(function (r) { return r.name; });
    body = dl([['گروه', n.data.g || '—'], ['ساختمان', n.data.b || '—'], ['پوشش‌دهندگان', cover.join('، ') || 'هیچ‌کس — واحد بی‌پوشش است']]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="unit">اتصال‌های واحد</button>');
  } else if (n.kind === 'building') {
    const us = (units || []).filter(function (u) { return u.b === n.dataId; }).map(function (u) { return u.n; });
    body = dl([['واحدها', us.join('، ') || '—']]);
  } else if (n.kind === 'server') {
    const s = n.data || {};
    body = dl([['کد شناسایی', s.sysCode], ['نسخه فعلی', s.sysVersion], ['دسته‌بندی', sysRefName('category', s.sysCategory)], ['وضعیت چرخه حیات', sysRefName('lifecycle', s.sysLifecycle)], ['وضعیت رمزنگاری', ({ on: 'فعال', off: 'غیرفعال', unknown: 'نامشخص' })[s.sysCrypto] || ''], ['سطح پشتیبانی', sysRefName('sla', s.sysSla)], ['وضعیت پایش', serverStatusFa(serverEffStatus(s))]]);
    btns.push('<button class="btn ghost btn-sm" data-card-act="serverDetail">کارت کامل</button>');
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="server">ویرایش شناسنامه</button>');
  } else if (n.kind === 'category') {
    const c = n.data || {};
    const owners = (c.topics || []).filter(function (t) { return t.ownerRule; }).map(function (t) { return t.name + ': ' + routeDestLabel(t.ownerRule.kind, t.ownerRule.id); });
    body = dl([['موضوع‌ها', faNum((c.topics || []).length)], ['مالک موضوع‌ها', owners.join('<br>') || 'بی‌مالک'], ['SLA', 'اولین پاسخ ' + faNum(c.slaFirstH || 4) + ' ساعت • حل ' + faNum(c.slaResolveH || 24) + ' ساعت']]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="cat">ویرایش دسته</button>');
  } else if (n.kind === 'access') {
    const holders = (admin.roster || []).filter(function (r) { return (r.accesses || []).some(function (a) { return a.key === n.dataId; }); }).map(function (r) { return r.name; });
    body = dl([['دارندگان', holders.join('، ') || 'هیچ‌کس']]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="access">مدیریت در تنظیمات</button>');
  } else if (n.kind === 'role') {
    const holders = (admin.roster || []).filter(function (r) { return r.roleId === n.dataId; }).map(function (r) { return r.name; });
    body = dl([['دارندگان نقش', holders.join('، ') || 'هیچ‌کس']]);
  }
  card.innerHTML = '<h4>' + esc(n.label) + '</h4><div class="kind">' + TOPO_KIND_FA[n.kind] + (n.sub ? ' • ' + esc(n.sub) : '') + '</div>' + body
    + (btns.length ? '<div class="row">' + btns.join('') + '</div>' : '')
    + '<div class="row"><button class="btn ghost btn-sm" data-card-act="close">بستن</button></div>';
  card.style.display = 'block';
  if (L && svg) {
    const r = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const sx = r.width / TOPO_W, sy = r.height / (topoLayoutGraphH() || 560);
    let left = (L.x + L.w) * sx + 8, top = L.y * sy;
    left = Math.max(8, Math.min(wr.width - 316, left));
    top = Math.max(8, Math.min(wr.height - 120, top));
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }
  card.querySelectorAll('[data-card-act]').forEach(function (b) {
    b.onclick = function () {
      const act = b.dataset.cardAct;
      topoCloseCard();
      if (act === 'close') return;
      if (act === 'roster') { showView('settings'); showSettingsSection('admins'); }
      else if (act === 'pool') openPoolEditor(n.dataId);
      else if (act === 'unit') openUnitsDlgPencil();
      else if (act === 'serverDetail') openServerDetail(n.dataId);
      else if (act === 'server') openServerForm(n.dataId);
      else if (act === 'cat') openCatEditor(n.dataId);
      else if (act === 'access') { showView('settings'); showSettingsSection('users'); }
    };
  });
  renderTopoSvg(topoGraph);
}
function topoLayoutGraphH() { const svg = document.getElementById('topoSvg'); if (!svg) return 560; const vb = svg.getAttribute('viewBox'); return vb ? +vb.split(' ')[3] : 560; }
function topoCloseCard() {
  const card = document.getElementById('topoCard');
  if (card) card.style.display = 'none';
  if (topoCardNode) { const id = topoCardNode; topoCardNode = null; if (topoGraph) topoRenderSvg(topoGraph); }
}
/* بازپخش امروز (§۱۶ قانون ۵): مسیر تیکت‌های امروز، یکی‌یکی، حداکثر ~۱۰ ثانیه. */
function topoReplayToday() {
  if (topoViewGet() !== 'mind') { topoViewSet('mind'); toast('بازپخش در نمای ذهن انجام می‌شود.'); }
  topoReplayTimers.forEach(clearTimeout); topoReplayTimers = [];
  const today = new Date().toISOString().slice(0, 10);
  const list = (tickets || []).filter(function (t) { return (t.createdAt || '').slice(0, 10) === today; }).sort(function (a, b) { return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1; }).slice(0, 12);
  if (!list.length) { toast('امروز هنوز تیکتی ثبت نشده است.'); return; }
  const svg = document.getElementById('topoSvg');
  list.forEach(function (t, i) {
    topoReplayTimers.push(setTimeout(function () {
      if (!svg) return;
      svg.querySelectorAll('.topo-edge').forEach(function (p) { p.style.stroke = ''; p.style.strokeWidth = ''; });
      const cat = (ticketCats || []).find(function (c) { return c.id === t.categoryId; });
      const topic = cat ? (cat.topics || []).find(function (x) { return x.id === t.topicId; }) : null;
      let target = null;
      if (topic && topic.ownerRule) {
        const o = topic.ownerRule;
        target = o.kind === 'person' ? 'person:' + o.id : o.kind === 'pool' ? 'group:' + o.id : o.kind === 'role' ? 'role:' + o.id : null;
      }
      if (!target && t.assigneeId) target = 'person:' + t.assigneeId;
      if (!target) return;
      const from = 'category:' + t.categoryId;
      const hit = svg.querySelector('[data-edge="' + from + '>' + target + ':owner"]');
      if (hit) { hit.style.stroke = '#f39c12'; hit.style.strokeWidth = '4'; }
      toast('تیکت ' + (t.code || '') + ' — ' + (t.title || ''));
    }, i * 850));
  });
  topoReplayTimers.push(setTimeout(function () {
    if (!svg) return;
    svg.querySelectorAll('.topo-edge').forEach(function (p) { p.style.stroke = ''; p.style.strokeWidth = ''; });
  }, list.length * 850 + 600));
}
function topoInit() {
  if (topoInitDone) return;
  topoInitDone = true;
  const layers = document.getElementById('topoLayerFilters');
  if (layers) {
    layers.innerHTML = Object.keys(TOPO_KIND_FA).map(function (k) {
      return '<label data-lay="' + k + '"><input type="checkbox" ' + (topoState.layers[k] ? 'checked' : '') + '> ' + TOPO_KIND_FA[k] + '</label>';
    }).join('');
    layers.querySelectorAll('[data-lay]').forEach(function (l) {
      l.querySelector('input').onchange = function (ev) {
        topoState.layers[l.dataset.lay] = ev.target.checked;
        l.classList.toggle('off', !ev.target.checked);
        renderTopoMap();
      };
    });
  }
  const q = document.getElementById('topoSearch');
  if (q) q.oninput = function () { topoState.search = q.value; renderTopoMap(); };
  const lk = document.getElementById('topoLineKind');
  if (lk) lk.onchange = function () { topoSetLineKind(lk.value); };
  const cb = document.getElementById('topoViewCanvasBtn');
  if (cb) cb.onclick = function () { topoViewSet('canvas'); };
  const mb = document.getElementById('topoViewMindBtn');
  if (mb) mb.onclick = function () { topoViewSet('mind'); };
  const rp = document.getElementById('topoReplayBtn');
  if (rp) rp.onclick = topoReplayToday;
  const ab = document.getElementById('topoAutoBtn');
  if (ab) ab.onclick = function () {
    if (!supOnly()) { toast('چیدمان خودکار فقط با سرپرست است.'); return; }
    if (!confirm('جای ذخیره‌شده همه گره‌ها پاک شود و چیدمان ستونی از نو ساخته شود؟')) return;
    mapPositions = [];
    saveColl(KEY_MAPPOS, []);
    if (typeof store !== 'undefined' && store.save) store.save();
    renderTopoMap();
    toast('چیدمان خودکار اعمال شد.');
  };
  const gs = document.getElementById('topoGoServers');
  if (gs) gs.onclick = function () { showView('servers'); };
  const gt = document.getElementById('topoGoTickets');
  if (gt) gt.onclick = function () { showView('tickets'); };
  const gu = document.getElementById('topoGoUsers');
  if (gu) gu.onclick = function () { showView('users'); };
  topoBindSvg();
}
function updateTopoViewToggle() {
  const v = topoViewGet();
  const cb = document.getElementById('topoViewCanvasBtn'), mb = document.getElementById('topoViewMindBtn');
  if (cb) cb.classList.toggle('on', v === 'canvas');
  if (mb) mb.classList.toggle('on', v === 'mind');
}
function renderTopoMap() {
  if (topoDrag) return; /* حین درگ، پولینگ ۵ ثانیه‌ای بوم را تکان نمی‌دهد (§۶) */
  topoInit();
  const g = topoBuildGraph();
  topoGraph = g;
  topoRenderHealth(g);
  topoRenderLegend(g);
  topoRenderSvg(g);
  updateTopoViewToggle();
  const hint = document.getElementById('topoHint');
  if (hint && !topoState.lineKind) hint.textContent = supOnly() ? 'درگ گره = جابه‌جایی (روی سرور می‌ماند) • کلیک = کارت • از لجند خط انتخاب کن و بین دو گره بکش.' : 'کلیک روی هر گره = کارت آن. ویرایش فقط با سرپرست است.';
}
"""

def main():
    n = 0
    # ---- CSS ----
    n += rep(T,
        "input[data-jalali]{cursor:pointer}\n\n</style>",
        "input[data-jalali]{cursor:pointer}\n" + TOPO_CSS + "\n</style>")
    # ---- HTML بخش نقشه (پیش از تنظیمات) ----
    n += rep(T,
        "  </section>\n\n<section class=\"view\" id=\"view-settings\">",
        "  </section>\n\n" + TOPO_HTML + "<section class=\"view\" id=\"view-settings\">")
    # ---- آیتم منو (بعد از سرورها و سامانه‌ها) ----
    n += rep(T,
        "<span class=\"notif-badge\" id=\"serverBadge\" style=\"display:none\"></span></button></li>",
        "<span class=\"notif-badge\" id=\"serverBadge\" style=\"display:none\"></span></button></li>\n"
        "    <li><button data-view=\"topomap\"><span class=\"ic\"><svg class=\"icn\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"5\" cy=\"6\" r=\"2.4\"/><circle cx=\"19\" cy=\"6\" r=\"2.4\"/><circle cx=\"12\" cy=\"18\" r=\"2.4\"/><path d=\"M7 7.5 10.5 16M17 7.5 13.5 16M7.4 6h9.2\"/></svg></span><span class=\"lbl\">نقشه سامانه</span></button></li> <!--v2.36-TOPOMAP-->")
    # ---- VIEW_TITLES + VIEW_ROLES + showView + renderAll + hash ----
    n += rep(T,
        "  servers: ['سرورها، سامانه‌ها و وب‌سرورها', 'خانه / سرورها، سامانه‌ها و وب‌سرورها'], /* v2.21-WEBSERVER */",
        "  servers: ['سرورها، سامانه‌ها و وب‌سرورها', 'خانه / سرورها، سامانه‌ها و وب‌سرورها'], /* v2.21-WEBSERVER */\n"
        "  topomap: ['نقشه سامانه', 'خانه / نقشه سامانه'], /* v2.36-TOPOMAP */")
    n += rep(T,
        "  servers: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */",
        "  servers: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /*v2.4: explicit — as home */\n"
        "  topomap: ['role-admin', 'role-sup', 'role-op', 'role-net', 'role-sw'], /* v2.36-TOPOMAP: مثل سرورها — مهمان نمی‌بیند */")
    n += rep(T,
        "  if (v === 'servers') renderServers();",
        "  if (v === 'servers') renderServers();\n  if (v === 'topomap') renderTopoMap(); /* v2.36-TOPOMAP */")
    n += rep(T,
        "  else if (view === 'servers') renderServers();",
        "  else if (view === 'servers') renderServers();\n  else if (view === 'topomap') renderTopoMap(); /* v2.36-TOPOMAP */")
    n += rep(T,
        "  else if (h === '#servers') showView('servers');",
        "  else if (h === '#servers') showView('servers');\n  else if (h === '#topomap') showView('topomap'); /* v2.36-TOPOMAP */")
    # ---- JS موتور نقشه (پیش از renderAll) ----
    n += rep(T,
        "function renderAll() {",
        TOPO_JS + "\nfunction renderAll() {")
    print('patch_v236_tpl_map: %d OK' % n)
    return 0

if __name__ == '__main__':
    sys.exit(main())
