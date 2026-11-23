# -*- coding: utf-8 -*-
"""v2.36 fix1 — تریاژ ۱۲ FAIL درایور v236 + پولیش دیداری نقشه هم‌سنگ موکاپ‌ها
(mkhp-nqshh-smnh + mkhp-nmy-dhhn) + «همه‌چیز در هر دو نما، بدون کولپس پیش‌فرض».

باگ‌های محصول (با مدرک پروب driver/probe-v236-fix.log):
 F1  topoPrefs سرپرست هرگز روی سرور نمی‌نشست: توکن سرپرست OperatorID ندارد
     (main.go:1962) و گیت roles.go:782 هر رکورد topoPrefs را برای او رد می‌کرد؛
     فقط آینه localStorage کار می‌کرد. رفع: گیت برای نمای کامل (سرپرست) رکورد
     ثابت topoview:supervisor را می‌پذیرد + topoViewId برای سرپرست به
     'supervisor' برمی‌گردد.
 F2  topoConnect در همه شاخه‌ها undefined برمی‌گرداند (return نداشت).
 F3  setPointerCapture روی رویداد مصنوعی خطا می‌دهد (کارت با کلیک واقعی باز
     می‌شد ولی پروب pointer مصنوعی می‌مرد) — guard شد.
 F4  اسکوپ/پوششِ ثبت‌نشده (مثل «کوه مستوفی») هیچ گره و خطی نمی‌گرفت:
     گره خاکستری kind تازه 'unreg' + خط پوشش + کارت با دکمه «ثبت در فهرست
     واحدها» + چیپ سلامت پنجم «نام ثبت‌نشده».
 F5  گره گروه فقط ۵ عضو اول را نشان می‌داد («… و N نفر دیگر») — حالا همه اعضا،
     با چیدمان ردیف‌متغیر تا گره‌های بلند روی هم نیفتند + سرستون‌های چهار ستون.
 F6  پولیش: رنگ هر نوع + چیپ آیکن + سایه نرم + شبکه نقطه‌ای + هاله تنفسی/
     حلقه تازه/حلقه ناهنجاری در نمای ذهن + بج شمار روی چیپ‌های سلامت +
     تاگل نمای سگمنتی + هاله دور نقطه‌های لجند + کارت ۱۴px با سایه موکاپ.

باقی FAILها باگ درایور بودند (پچ جدا: patch_v236_driverfix.py).
اجرا:  python3 patch_v236_fix1.py
"""
import sys
from pathlib import Path

W = Path(__file__).resolve().parent
T = W / 'work' / 'template-v2.html'
R = W / 'work' / 'roles.go'
GT = W / 'work' / 'map_v236_test.go'


def rep(path, old, new, must=1):
    t = path.read_text(encoding='utf-8')
    if new in t:
        print('skip', path.name, ':', old[:60].replace('\n', ' ')); return 0
    c = t.count(old)
    if c != must:
        raise SystemExit('FAIL %s: anchor count %d != %d: %r' % (path.name, c, must, old[:90]))
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK', path.name, ':', old[:60].replace('\n', ' '), '-> ...'); return 1


def rep_span(path, start, end, new):
    """Replace the span from the start of `start` through the end of `end`."""
    t = path.read_text(encoding='utf-8')
    i = t.find(start)
    j = t.find(end)
    if i < 0 or j < 0 or j < i:
        raise SystemExit('FAIL %s: span anchors not found: %r / %r' % (path.name, start[:60], end[:60]))
    j += len(end)
    if new in t[max(0, i - 200):j + 200]:
        print('skip span', path.name, ':', start[:50].replace('\n', ' ')); return 0
    path.write_text(t[:i] + new + t[j:], encoding='utf-8')
    print('OK span', path.name, ':', start[:50].replace('\n', ' ')); return 1


def rep_fn(path, fn_start, fn_end_marker, old, new):
    """Replace `old`->`new` only inside the function starting at fn_start and
    ending just before fn_end_marker."""
    t = path.read_text(encoding='utf-8')
    i = t.find(fn_start)
    j = t.find(fn_end_marker, i)
    if i < 0 or j < 0:
        raise SystemExit('FAIL %s: fn span not found: %r' % (path.name, fn_start[:60]))
    seg = t[i:j]
    if new in seg:
        print('skip fn', path.name, ':', old[:50].replace('\n', ' ')); return 0
    c = seg.count(old)
    if c != 1:
        raise SystemExit('FAIL %s: fn anchor count %d != 1: %r' % (path.name, c, old[:80]))
    seg = seg.replace(old, new, 1)
    path.write_text(t[:i] + seg + t[j:], encoding='utf-8')
    print('OK fn', path.name, ':', old[:50].replace('\n', ' ')); return 1


def main():
    n = 0
    # ---------- Go: گیت topoPrefs برای سرپرست (F1) ----------
    # نکته: recordWriteAllowed با v.full زود برمی‌گردد (roles.go)، پس استثنای
    # topoPrefs باید پیش از آن bypass بیاید، نه داخل switch.
    n += rep(R, """func (s *server) recordWriteAllowed(rec recordSyncItem, v roleView, idx *recordPosIndex) bool {
	if v.full {
		return true
	}""",
              """func (s *server) recordWriteAllowed(rec recordSyncItem, v roleView, idx *recordPosIndex) bool {
	/* v2.36-TOPOVIEW-FIX: view-preference records are per-user even for the
	   supervisor — the sup token carries no OperatorID (main.go:1962), so the
	   supervisor owns only the fixed record topoview:supervisor. This must
	   run before the full-view bypass below, or the sup could overwrite
	   anyone's view record (and their own record would never be checked). */
	if rec.Collection == "topoPrefs" && v.full {
		return !rec.Deleted && rec.ID == "topoview:supervisor"
	}
	if v.full {
		return true
	}""")
    # تست Go: سرپرست رکورد خودش را می‌نویسد، رکورد دیگری را نه.
    n += rep(GT, """func TestTopoPrefsOwnership(t *testing.T) {""",
              """func TestTopoPrefsSupOwnRecord(t *testing.T) {
	// v2.36-TOPOVIEW-FIX: the supervisor token has no OperatorID (like the
	// production sup token in main.go:1962), so the supervisor owns the
	// fixed record topoview:supervisor.
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	own := map[string]any{"collection": "topoPrefs", "id": "topoview:supervisor",
		"data": json.RawMessage(`{"id":"topoview:supervisor","view":"mind"}`),
		"baseVersion": 0}
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{own}})
	if r.Code != 200 {
		t.Fatalf("sup own topoPrefs record: want 200, got %d %s", r.Code, r.Body.String())
	}
	other := map[string]any{"collection": "topoPrefs", "id": "topoview:someone-else",
		"data": json.RawMessage(`{"id":"topoview:someone-else","view":"mind"}`),
		"baseVersion": 0}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{other}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("sup foreign topoPrefs record: want 403, got %d", r.Code)
	}
}

func TestTopoPrefsOwnership(t *testing.T) {""")

    # ---------- قالب: topoViewId برای سرپرست (F1) ----------
    n += rep(T, "function topoViewId() { return 'topoview:' + (admin.accountId || ''); }",
              "/* نمای بوم/ذهن برای این کاربر — سرپرست accountId ندارد (نشست سرپرست فقط سطح دارد)، پس رکورد ثابت topoview:supervisor مال اوست. */\nfunction topoViewId() { return 'topoview:' + (admin.accountId || (admin.level === 'sup' ? 'supervisor' : '')); }")
    n += rep(T, "try { const l = localStorage.getItem('kb-topoview-v1:' + (admin.accountId || '')); if (l === 'mind' || l === 'canvas') return l; } catch (e) {}",
              "try { const l = localStorage.getItem('kb-topoview-v1:' + topoViewId()); if (l === 'mind' || l === 'canvas') return l; } catch (e) {}")
    n += rep(T, "try { localStorage.setItem('kb-topoview-v1:' + (admin.accountId || ''), v); } catch (e) {}",
              "try { localStorage.setItem('kb-topoview-v1:' + topoViewId(), v); } catch (e) {}")

    # ---------- قالب: topoConnect مقدار برمی‌گرداند (F2) ----------
    n += rep_fn(T, "async function topoConnect(from, to, kind) {",
                "/* کارت شناور کنار گره",
                "  if (!supOnly()) { toast('اتصال فقط با سرپرست است.'); return; }",
                "  if (!supOnly()) { toast('اتصال فقط با سرپرست است.'); return false; }")
    n += rep_fn(T, "async function topoConnect(from, to, kind) {",
                "/* کارت شناور کنار گره",
                "    if (!personId) { toast('خط پوشش فقط بین شخص و واحد کشیده می‌شود.'); return; }",
                "    if (!personId) { toast('خط پوشش فقط بین شخص و واحد کشیده می‌شود.'); return false; }")
    n += rep_fn(T, "async function topoConnect(from, to, kind) {",
                "/* کارت شناور کنار گره",
                "    if (!entry) return;",
                "    if (!entry) return false;")
    n += rep_fn(T, "async function topoConnect(from, to, kind) {",
                "/* کارت شناور کنار گره",
                "    renderTopoMap(); return;\n  }\n  if (kind === 'owner') {",
                "    renderTopoMap(); return true;\n  }\n  if (kind === 'owner') {")
    n += rep_fn(T, "async function topoConnect(from, to, kind) {",
                "/* کارت شناور کنار گره",
                "      if (!cat) return;",
                "      if (!cat) return false;")
    # شاخه‌های owner/depends/access که با renderTopoMap(); return; تمام می‌شوند
    seg_start = "async function topoConnect(from, to, kind) {"
    seg_end = "/* کارت شناور کنار گره"
    t = T.read_text(encoding='utf-8')
    i = t.find(seg_start); j = t.find(seg_end, i)
    seg = t[i:j]
    left = seg.count("renderTopoMap(); return;")
    if left:
        seg2 = seg.replace("renderTopoMap(); return;", "renderTopoMap(); return true;")
        # شاخه owner که به openCatEditor ختم می‌شود هم true برمی‌گرداند
        seg2 = seg2.replace("openCatEditor(fid); return;", "openCatEditor(fid); return true;")
        T.write_text(t[:i] + seg2 + t[j:], encoding='utf-8')
        print('OK fn topoConnect returns:', left, 'render branches -> true')
        n += 1
    else:
        print('skip topoConnect returns (already true)')

    # ---------- قالب: guard روی setPointerCapture (F3) ----------
    n += rep(T, "    svg.setPointerCapture(ev.pointerId);",
              "    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* رویداد مصنوعی/لمسی بدون پوینتر فعال — درگ با pointerup ادامه می‌یابد */ }")

    # ---------- قالب: نوع تازه unreg در رجیستری نقشه (F4) ----------
    n += rep(T, "const TOPO_KIND_FA = { person: 'اشخاص', role: 'نقش/سمت', group: 'گروه‌های پوشش', unit: 'واحدها', building: 'ساختمان‌ها', server: 'سرور / سامانه', category: 'دسته‌های تیکت', access: 'دسترسی‌ها' };",
              "const TOPO_KIND_FA = { person: 'اشخاص', role: 'نقش/سمت', group: 'گروه‌های پوشش', unit: 'واحدها', building: 'ساختمان‌ها', server: 'سرور / سامانه', category: 'دسته‌های تیکت', access: 'دسترسی‌ها', unreg: 'ثبت نشده' };")
    n += rep(T, "const TOPO_KIND_COLOR = { person: '#3c8dbc', role: '#3c8dbc', group: '#7b5ea7', unit: '#00a65a', building: '#8a6d3b', server: '#dd4b39', category: '#00c0ef', access: '#605ca8' };",
              "const TOPO_KIND_COLOR = { person: '#3c8dbc', role: '#3c8dbc', group: '#7b5ea7', unit: '#00a65a', building: '#8a6d3b', server: '#dd4b39', category: '#00c0ef', access: '#605ca8', unreg: '#8a8f98' };")
    n += rep(T, "const TOPO_COL_OF = { person: 0, role: 0, group: 0, unit: 1, building: 1, server: 2, category: 3, access: 3 };",
              "const TOPO_COL_OF = { person: 0, role: 0, group: 0, unit: 1, building: 1, server: 2, category: 3, access: 3, unreg: 1 };")
    n += rep(T, "let topoState = { layers: { person: true, role: true, group: true, unit: true, building: true, server: true, category: true, access: true }, collapsed: {}, spotlight: null, lineKind: '', search: '' };",
              "let topoState = { layers: { person: true, role: true, group: true, unit: true, building: true, server: true, category: true, access: true, unreg: true }, collapsed: {}, spotlight: null, lineKind: '', search: '' };")

    # ---------- قالب: گره‌های unreg در topoBuildGraph (F4) ----------
    n += rep(T, "  (typeof ACCESS_CATALOG !== 'undefined' ? ACCESS_CATALOG : []).forEach(function (a) { addNode('access:' + a.key, 'access', a.title || a.key, '', a); });",
              """  (typeof ACCESS_CATALOG !== 'undefined' ? ACCESS_CATALOG : []).forEach(function (a) { addNode('access:' + a.key, 'access', a.title || a.key, '', a); });
  /* v2.36-ALLSEEN: نام‌های اسکوپ/پوشش که هیچ واحد/ساختمانی ندارند هم گره جدا می‌گیرند
     (گره خاکستری «ثبت نشده») تا هیچ حوزه پوششی از قلم نیفتد — مثل «کوه مستوفی» که
     در فهرست واحدها نیست ولی در پوشش مسعود رحمانی‌نیا هست. */
  const knownScopeNames = {};
  (units || []).forEach(function (u) { ['n', 'g', 'b'].forEach(function (k) { if (u[k]) knownScopeNames[u[k]] = true; }); });
  const unregNames = {};
  const collectUnreg = function (name) { if (name && !knownScopeNames[name]) unregNames[name] = true; };
  (admin.roster || []).forEach(function (r) { (r.scopes || []).forEach(collectUnreg); });
  (ticketPools || []).forEach(function (p) { (p.coverage || []).forEach(collectUnreg); });
  Object.keys(unregNames).sort(function (a, b) { return a.localeCompare(b, 'fa'); }).forEach(function (name) {
    addNode('unreg:' + name, 'unreg', name, 'ثبت نشده', { id: name });
  });""")
    # خط پوشش شخص -> unreg (بعد از حلقه اسکوپ‌های شخص، پیش از accesses)
    n += rep(T, """    (r.accesses || []).forEach(function (a) { addEdge('person:' + r.id, 'access:' + a.key, 'access'); });""",
              """    (r.scopes || []).forEach(function (s) {
      if (!unregNames[s]) return;
      const e = addEdge('person:' + r.id, 'unreg:' + s, 'coverage');
      const wfu = function (t) { return t.assigneeId === r.id; };
      e.weight = ticketWeight(wfu);
      e.lastUsed = ticketLast(wfu);
      e.ticketIds = recentTickets.filter(wfu).slice(0, 2).map(function (tk) { return tk.code || tk.id; });
    });
    (r.accesses || []).forEach(function (a) { addEdge('person:' + r.id, 'access:' + a.key, 'access'); });""")
    # خط پوشش گروه -> unreg (هدف خط گروه به‌جای unit، unreg می‌شود)
    n += rep(T, """    (p.coverage || []).forEach(function (u) {
      const e = addEdge('group:' + p.id, 'unit:' + u, 'coverage');""",
              """    (p.coverage || []).forEach(function (u) {
      const e = addEdge('group:' + p.id, (unregNames[u] ? 'unreg:' + u : 'unit:' + u), 'coverage');""")
    # برگرداندن فهرست unreg در خروجی گراف + چیپ سلامت پنجم
    n += rep(T, "  return { nodes: nodes, edges: edges, uncovered: uncovered, ownerless: ownerless, sslSoon: sslSoon, freshIds: freshIds, anomalies: anomalies.slice(0, 3), now: now, d90: d90 };",
              "  return { nodes: nodes, edges: edges, uncovered: uncovered, ownerless: ownerless, sslSoon: sslSoon, unreg: Object.keys(unregNames), freshIds: freshIds, anomalies: anomalies.slice(0, 3), now: now, d90: d90 };")

    # ---------- قالب: دید unreg برای راهبر (F4) ----------
    n += rep(T, "    if (n.kind === 'unit') return myScopes.some(function (s) { return scopeCoversUnit([s], n.dataId); });",
              "    if (n.kind === 'unit') return myScopes.some(function (s) { return scopeCoversUnit([s], n.dataId); });\n    if (n.kind === 'unreg') return myScopes.indexOf(n.dataId) >= 0;")

    # ---------- قالب: کارت شناور گره unreg (F4) ----------
    n += rep(T, "  } else if (n.kind === 'unit') {",
              """  } else if (n.kind === 'unreg') {
    const holders = (admin.roster || []).filter(function (r) { return (r.scopes || []).indexOf(n.dataId) >= 0; }).map(function (r) { return r.name; });
    body = dl([['پوشش‌دهندگان', holders.join('، ') || 'هیچ‌کس'], ['وضعیت', 'این نام در فهرست واحدها ثبت نشده است — از تنظیمات واحد تازه بساز تا گره‌اش رسمی شود']]);
    if (sup) btns.push('<button class="btn ghost btn-sm" data-card-act="unit">ثبت در فهرست واحدها</button>');
  } else if (n.kind === 'unit') {""")

    # ---------- قالب: چیدمان ردیف‌متغیر + سرستون (F5) ----------
    n += rep_span(T, "function topoLayoutGraph(g) {",
                  "  return { layout: layout, H: H };\n}",
                  """function topoLayoutGraph(g) {
  const byCol = { 0: [], 1: [], 2: [], 3: [] };
  g.nodes.forEach(function (n) { if (topoVisible(n) && topoState.layers[n.kind]) byCol[TOPO_COL_OF[n.kind]].push(n); });
  Object.keys(byCol).forEach(function (c) { byCol[c].sort(function (a, b) { return (a.label || '').localeCompare(b.label || '', 'fa'); }); });
  /* ارتفاع هر گره: گروه باز به‌اندازه همه اعضایش بلند است (§۱۸: هیچ‌چیز کولپس نمی‌شود)؛
     ردیف‌ها متغیر چیده می‌شوند تا گره بلند روی گره زیرش نیفتد. */
  const nodeH = function (n) {
    if (n.kind !== 'group' || topoState.collapsed[n.dataId]) return TOPO_NODE_H;
    const m = poolEffectiveMembers(n.data).length;
    return m ? TOPO_NODE_H + m * 16 + 6 : TOPO_NODE_H;
  };
  const layout = {};
  let H = 560;
  Object.keys(byCol).forEach(function (c) {
    const col = +c;
    const x = TOPO_W - 24 - TOPO_NODE_W - col * TOPO_COL_STEP;
    let y = 48; /* جای سرستون‌ها */
    byCol[col].forEach(function (n) {
      const h0 = nodeH(n);
      let x0 = x, y0 = y;
      const saved = (typeof mapPositions !== 'undefined' ? mapPositions : []).find(function (p) { return p.id === n.id; });
      if (saved) { x0 = Math.max(0, Math.min(TOPO_W - TOPO_NODE_W, saved.x)); y0 = Math.max(0, Math.min(H - h0, saved.y)); }
      layout[n.id] = { x: x0, y: y0, w: TOPO_NODE_W, h: h0, node: n };
      y += h0 + 14;
    });
    H = Math.max(H, y + 6);
  });
  return { layout: layout, H: H };
}""")

    # ---------- قالب: سرستون‌ها در topoRenderSvg (F5) ----------
    n += rep(T, "  let h = '<defs><marker id=\"topoArr\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M 0 0 L 10 5 L 0 10 z\" fill=\"#9aa7b0\"/></marker></defs>';",
              """  let h = '<defs><marker id="topoArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#9aa7b0"/></marker></defs>';
  /* سرستون‌ها — هر ستون با یک نگاه فهمیده شود (§۱۸). */
  const colTitles = ['اشخاص، گروه‌ها و نقش‌ها', 'واحدها و ساختمان‌ها', 'سرورها و سامانه‌ها', 'دسته‌ها و دسترسی‌ها'];
  [0, 1, 2, 3].forEach(function (c) {
    const cx = TOPO_W - 24 - TOPO_NODE_W - c * TOPO_COL_STEP + TOPO_NODE_W / 2;
    h += '<text x="' + cx + '" y="30" text-anchor="middle" class="topo-col-head">' + colTitles[c] + '</text>';
  });""")

    # ---------- قالب: spotlight برای unreg ----------
    n += rep(T, "    const ids = topoState.spotlight === 'uncovered' ? g.uncovered.map(function (n) { return 'unit:' + n; })",
              "    const ids = topoState.spotlight === 'uncovered' ? g.uncovered.map(function (n) { return 'unit:' + n; })\n      : topoState.spotlight === 'unreg' ? (g.unreg || []).map(function (n) { return 'unreg:' + n; })")

    # ---------- قالب: گره گروه همه اعضا را نشان می‌دهد (F5) ----------
    n += rep(T, "    const hh = collapsed ? TOPO_NODE_H : (isGroup && members.length ? TOPO_NODE_H + Math.min(members.length, 5) * 16 + 6 : TOPO_NODE_H);",
              "    const hh = collapsed ? TOPO_NODE_H : (isGroup && members.length ? TOPO_NODE_H + members.length * 16 + 6 : TOPO_NODE_H);")
    n += rep(T, "      if (!collapsed) members.slice(0, 5).forEach(function (mid, i) {",
              "      if (!collapsed) members.forEach(function (mid, i) {")
    # حذف خط «… و N نفر دیگر» (حذف صریح — rep با new خالی همیشه skip می‌شود)
    _more = "      if (members.length > 5) h += '<text x=\"14\" y=\"' + (TOPO_NODE_H + 14 + 5 * 16) + '\" font-size=\"11\" class=\"sub\">… و ' + faNum(members.length - 5) + ' نفر دیگر</text>';\n"
    _tt = T.read_text(encoding='utf-8')
    if _more in _tt:
        T.write_text(_tt.replace(_more, '', 1), encoding='utf-8')
        print('OK delete "N نفر دیگر" line'); n += 1
    else:
        print('skip delete "N نفر دیگر" (already gone)')

    # ---------- قالب: رسم گره با چیپ آیکن + هاله/حلقه‌ها (F6) ----------
    n += rep(T, """    h += '<g class="topo-node topo-k-' + n.kind + (fresh ? ' topo-fresh' : '') + (anomaly ? ' topo-anomaly' : '') + (dim ? ' topo-dim' : '') + (hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" transform="translate(' + L.x + ',' + L.y + ')">'
      + '<rect width="' + TOPO_NODE_W + '" height="' + hh + '" rx="8"></rect>'
      + '<circle cx="14" cy="18" r="5" fill="' + TOPO_KIND_COLOR[n.kind] + '"></circle>'
      + '<text x="26" y="22" font-size="13" font-weight="700">' + esc(label) + '</text>'
      + '<text class="sub" x="26" y="40" font-size="11">' + esc(sub) + '</text>';""",
              """    h += '<g class="topo-node topo-k-' + n.kind + (dim ? ' topo-dim' : '') + (hitSet[n.id] ? ' topo-hit' : '') + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '" transform="translate(' + L.x + ',' + L.y + ')">'
      + (mind ? '<rect class="topo-halo" x="-6" y="-6" width="' + (TOPO_NODE_W + 12) + '" height="' + (hh + 12) + '" rx="14"></rect>' : '')
      + '<rect class="topo-node-bg" width="' + TOPO_NODE_W + '" height="' + hh + '" rx="10"></rect>'
      + ((mind && fresh) ? '<rect class="topo-fresh-ring" width="' + TOPO_NODE_W + '" height="' + hh + '" rx="10"></rect>' : '')
      + (anomaly ? '<rect class="topo-anom-ring" width="' + TOPO_NODE_W + '" height="' + hh + '" rx="10"></rect>' : '')
      + '<rect class="topo-ico-chip" x="10" y="12" width="28" height="28" rx="8"></rect>'
      + '<circle class="topo-ico-dot" cx="24" cy="26" r="6"></circle>'
      + '<text x="48" y="23" font-size="13.5" font-weight="700">' + esc(label) + '</text>'
      + '<text class="sub" x="48" y="41" font-size="11">' + esc(sub) + '</text>';""")

    # ---------- قالب: چیپ‌های سلامت با بج شمار (F6) ----------
    n += rep(T, """  const chip = function (key, txt, warn) {
    return '<button type="button" class="topo-chip' + (warn ? ' warn' : '') + (topoState.spotlight === key ? ' on' : '') + '" data-spot="' + key + '">' + txt + '</button>';
  };
  el.innerHTML = chip('', 'گره‌ها: <b>' + faNum(g.nodes.length) + '</b> • خط‌ها: <b>' + faNum(g.edges.length) + '</b>', false)
    + chip('uncovered', 'واحد بی‌پوشش: <b>' + faNum(g.uncovered.length) + '</b>', g.uncovered.length > 0)
    + chip('ownerless', 'دسته بی‌مالک: <b>' + faNum(g.ownerless.length) + '</b>', g.ownerless.length > 0)
    + chip('ssl', 'SSL در شرف انقضا: <b>' + faNum(g.sslSoon.length) + '</b>', g.sslSoon.length > 0);""",
              """  const chip = function (key, label, cnt, warn, amber) {
    return '<button type="button" class="topo-chip' + (warn ? ' warn' : '') + (amber ? ' amber' : '') + (topoState.spotlight === key ? ' on' : '') + '" data-spot="' + key + '">' + label + ' <span class="n">' + faNum(cnt) + '</span></button>';
  };
  el.innerHTML = '<button type="button" class="topo-chip" data-spot="">گره‌ها: <b>' + faNum(g.nodes.length) + '</b> • خط‌ها: <b>' + faNum(g.edges.length) + '</b></button>'
    + chip('uncovered', 'واحد بی‌پوشش', g.uncovered.length, g.uncovered.length > 0, false)
    + chip('ownerless', 'دسته بی‌مالک', g.ownerless.length, g.ownerless.length > 0, false)
    + chip('ssl', 'SSL در شرف انقضا', g.sslSoon.length, g.sslSoon.length > 0, true)
    + chip('unreg', 'نام ثبت‌نشده', (g.unreg || []).length, (g.unreg || []).length > 0, false);""")

    # ---------- قالب: هاله دور نقطه‌های لجند (F6) ----------
    n += rep(T, "      + '<span class=\"topo-dot\" style=\"background:' + TOPO_KIND_COLOR[kind] + '\"></span>'",
              "      + '<span class=\"topo-dot\" style=\"background:' + TOPO_KIND_COLOR[kind] + ';box-shadow:0 0 0 3px ' + TOPO_KIND_COLOR[kind] + '2e\"></span>'")

    # ---------- قالب: CSS پولیش نقشه (F6) ----------
    n += rep_span(T, "/* v2.36-TOPOMAP-POLISH:",
                  ".topo-wrap.topo-wiring .topo-node{cursor:crosshair}",
                  """/* v2.36-TOPOMAP-POLISH: پولیش دیداری نقشه هم‌سنگ موکاپ‌ها (mkhp-nqshh-smnh + mkhp-nmy-dhhn) —
   رنگ هر نوع + چیپ آیکن ملایم، سایه نرم، شبکه نقطه‌ای بوم، هاله تنفسی و حلقه تازه/ناهنجاری در نمای ذهن. */
.topo-wrap{--tc-person:#1e7d46;--tc-person-bg:#e6f3ea;--tc-role:#3c8dbc;--tc-role-bg:#e8f0fa;--tc-group:#8a5a13;--tc-group-bg:#f7ecd4;--tc-unit:#2563a8;--tc-unit-bg:#e8f0fa;--tc-building:#c2711d;--tc-building-bg:#fdf3e3;--tc-server:#4c5b68;--tc-server-bg:#eceff2;--tc-category:#0e7a6d;--tc-category-bg:#e2f2ef;--tc-access:#8a6d1a;--tc-access-bg:#f8f1d8;--tc-unreg:#8a8f98;--tc-unreg-bg:#eef0f2;--tc-grid:rgba(30,50,70,.14);--tc-amber:#d97706;--tc-red:#d43a2f}
[data-theme="dark"] .topo-wrap{--tc-person:#6fce93;--tc-person-bg:#14301f;--tc-role:#7db1e8;--tc-role-bg:#16283d;--tc-group:#d3ab55;--tc-group-bg:#33290f;--tc-unit:#7db1e8;--tc-unit-bg:#16283d;--tc-building:#e0a458;--tc-building-bg:#33270f;--tc-server:#a9bccb;--tc-server-bg:#232e38;--tc-category:#4fc9b6;--tc-category-bg:#0f2f2a;--tc-access:#d8c169;--tc-access-bg:#332e12;--tc-unreg:#9aa3ad;--tc-unreg-bg:#232a31;--tc-grid:rgba(190,215,235,.12);--tc-amber:#f2a93b;--tc-red:#ff6a5e}
.topo-health{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.topo-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:4px 12px 4px 6px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}
.topo-chip .n{background:var(--tc-red);color:#fff;border-radius:999px;min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;padding:0 5px}
.topo-chip.amber .n{background:var(--tc-amber)}
.topo-chip b{font-weight:800}
.topo-chip.on{outline:2px solid var(--tc-red);outline-offset:1px}
.topo-chip.amber.on{outline-color:var(--tc-amber)}
.topo-chip.warn{border-color:var(--tc-amber)}
.topo-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.topo-toolbar input[type=search]{flex:1 1 180px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--input,#fff);color:var(--ink);font-family:inherit}
.topo-layers{display:flex;flex-wrap:wrap;gap:4px}
.topo-layers label{font-size:12px;border:1px solid var(--line);border-radius:999px;padding:3px 10px;cursor:pointer;background:var(--card);color:var(--ink)}
.topo-layers label.off{opacity:.45}
.topo-view-toggle{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:999px;padding:3px;gap:2px}
.topo-view-toggle button{border:0;background:transparent;color:var(--muted);padding:6px 16px;cursor:pointer;font-family:inherit;font-size:13px;font-weight:700;border-radius:999px}
.topo-view-toggle button.on{background:var(--accent);color:#fff}
.topo-main{display:flex;gap:12px;align-items:flex-start}
.topo-legend{flex:0 0 190px;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:8px;box-shadow:0 3px 10px rgba(16,32,44,.08)}
.topo-legend h4{margin:2px 0 8px;font-size:14px}
.topo-leg-row{display:flex;align-items:center;gap:6px;padding:5px 2px;border-top:1px dashed var(--line);font-size:13px;color:var(--ink)}
.topo-leg-row:first-of-type{border-top:0}
.topo-dot{width:11px;height:11px;border-radius:50%;flex:0 0 11px}
.topo-leg-row .nm{flex:1;cursor:pointer}
.topo-leg-row .cnt{color:var(--muted);font-size:12px}
.topo-leg-row .mini{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:5px;padding:1px 7px;cursor:pointer;font-size:12px}
.topo-leg-row.off{opacity:.45}
.topo-leg-line{margin-top:10px;border-top:1px solid var(--line);padding-top:8px;font-size:13px;color:var(--ink)}
.topo-leg-line select{width:100%;padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--input,#fff);color:var(--ink);font-family:inherit;margin-top:4px}
.topo-wrap{flex:1;position:relative;border:1px solid var(--line);border-radius:12px;background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(var(--card),var(--card));overflow:auto;min-height:420px;box-shadow:0 3px 10px rgba(16,32,44,.08)}
.topo-wrap.topo-mind{background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(#f7faf6,#eef4ee)}
[data-theme="dark"] .topo-wrap.topo-mind{background:radial-gradient(circle,var(--tc-grid) 1.2px,transparent 1.3px) 0 0/26px 26px,linear-gradient(#0c1410,#0a100d)}
.topo-svg{display:block}
.topo-node{cursor:pointer;transition:opacity .35s}
.topo-node-bg{fill:var(--card);stroke-width:1.6;filter:drop-shadow(0 3px 8px rgba(16,32,44,.10))}
.topo-k-person .topo-node-bg{stroke:var(--tc-person)}
.topo-k-role .topo-node-bg{stroke:var(--tc-role);stroke-dasharray:5 3}
.topo-k-group .topo-node-bg{stroke:var(--tc-group);stroke-dasharray:6 3}
.topo-k-unit .topo-node-bg{stroke:var(--tc-unit)}
.topo-k-building .topo-node-bg{stroke:var(--tc-building)}
.topo-k-server .topo-node-bg{stroke:var(--tc-server)}
.topo-k-category .topo-node-bg{stroke:var(--tc-category)}
.topo-k-access .topo-node-bg{stroke:var(--tc-access)}
.topo-k-unreg .topo-node-bg{stroke:var(--tc-unreg);stroke-dasharray:5 3}
.topo-ico-chip{stroke:none}
.topo-k-person .topo-ico-chip{fill:var(--tc-person-bg)}
.topo-k-role .topo-ico-chip{fill:var(--tc-role-bg)}
.topo-k-group .topo-ico-chip{fill:var(--tc-group-bg)}
.topo-k-unit .topo-ico-chip{fill:var(--tc-unit-bg)}
.topo-k-building .topo-ico-chip{fill:var(--tc-building-bg)}
.topo-k-server .topo-ico-chip{fill:var(--tc-server-bg)}
.topo-k-category .topo-ico-chip{fill:var(--tc-category-bg)}
.topo-k-access .topo-ico-chip{fill:var(--tc-access-bg)}
.topo-k-unreg .topo-ico-chip{fill:var(--tc-unreg-bg)}
.topo-ico-dot{stroke:none}
.topo-k-person .topo-ico-dot{fill:var(--tc-person)}
.topo-k-role .topo-ico-dot{fill:var(--tc-role)}
.topo-k-group .topo-ico-dot{fill:var(--tc-group)}
.topo-k-unit .topo-ico-dot{fill:var(--tc-unit)}
.topo-k-building .topo-ico-dot{fill:var(--tc-building)}
.topo-k-server .topo-ico-dot{fill:var(--tc-server)}
.topo-k-category .topo-ico-dot{fill:var(--tc-category)}
.topo-k-access .topo-ico-dot{fill:var(--tc-access)}
.topo-k-unreg .topo-ico-dot{fill:var(--tc-unreg)}
.topo-halo{opacity:0}
.topo-wrap.topo-mind .topo-halo{opacity:.16;transform-box:fill-box;transform-origin:center;animation:topoBreathe 3.4s ease-in-out infinite}
.topo-k-person .topo-halo{fill:var(--tc-person)}
.topo-k-role .topo-halo{fill:var(--tc-role)}
.topo-k-group .topo-halo{fill:var(--tc-group)}
.topo-k-unit .topo-halo{fill:var(--tc-unit)}
.topo-k-building .topo-halo{fill:var(--tc-building)}
.topo-k-server .topo-halo{fill:var(--tc-server)}
.topo-k-category .topo-halo{fill:var(--tc-category)}
.topo-k-access .topo-halo{fill:var(--tc-access)}
.topo-k-unreg .topo-halo{fill:var(--tc-unreg)}
@keyframes topoBreathe{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.topo-fresh-ring{fill:none;stroke:var(--tc-amber);stroke-width:2.5;transform-box:fill-box;transform-origin:center;opacity:0}
.topo-wrap.topo-mind .topo-fresh-ring{animation:topoFresh 2.2s ease-out infinite}
@keyframes topoFresh{0%{transform:scale(.92);opacity:.95}70%{transform:scale(1.1);opacity:0}100%{transform:scale(1.1);opacity:0}}
.topo-anom-ring{fill:none;stroke:var(--tc-red);stroke-width:3;opacity:0}
.topo-wrap.topo-mind .topo-anom-ring{animation:topoAnom .9s ease-in-out infinite alternate}
@keyframes topoAnom{from{opacity:.15}to{opacity:1}}
.topo-node text{fill:var(--ink);font-family:inherit}
.topo-node .sub{fill:var(--muted)}
.topo-node:hover .topo-node-bg{stroke-width:2.6}
.topo-node.sel .topo-node-bg{stroke-width:3;stroke:var(--accent)}
.topo-edge{fill:none;stroke:#9aa7b0;stroke-width:2}
.topo-edge.k-coverage{stroke:#2563a8}
.topo-edge.k-owner{stroke:#1e7d46}
.topo-edge.k-depends{stroke:#8a6d3b;stroke-dasharray:6 4}
.topo-edge.k-member{stroke:#9aa7b0;stroke-dasharray:2 3}
.topo-edge.k-access{stroke:#8a6d1a;stroke-dasharray:1 4}
[data-theme="dark"] .topo-edge.k-coverage{stroke:#7db1e8}
[data-theme="dark"] .topo-edge.k-owner{stroke:#6fce93}
[data-theme="dark"] .topo-edge.k-depends{stroke:#e0a458}
[data-theme="dark"] .topo-edge.k-access{stroke:#d8c169}
.topo-edge-label{fill:var(--muted);font-size:11px;paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}
.topo-col-head{font-size:13px;font-weight:800;fill:var(--muted);paint-order:stroke;stroke:var(--card);stroke-width:3px}
.topo-wrap.topo-mind .topo-edge{stroke-width:2}
.topo-wrap.topo-mind .topo-edge.k-prune{stroke-dasharray:4 4;stroke:#c9a227}
.topo-pulse{fill:#f39c12;stroke:#fff;stroke-width:1;filter:drop-shadow(0 0 6px rgba(243,156,18,.9))}
.topo-dim{opacity:.14}
.topo-hit .topo-node-bg{stroke-width:3;stroke:#f39c12}
.topo-card{position:absolute;z-index:5;width:300px;max-width:92%;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 10px 30px rgba(16,32,44,.18),0 2px 8px rgba(16,32,44,.12);padding:12px;font-size:13px;color:var(--ink)}
.topo-card h4{margin:0 0 2px;font-size:16px;font-weight:800}
.topo-card .kind{display:inline-block;color:var(--muted);font-size:11px;font-weight:700;border:1px solid var(--line);border-radius:999px;padding:1px 9px;margin-bottom:8px}
.topo-card dl{margin:0 0 8px}
.topo-card dt{color:var(--muted);font-size:12px}
.topo-card dd{margin:0 0 6px;padding-bottom:6px;border-bottom:1px dashed var(--line)}
.topo-card dd:last-child{border-bottom:0}
.topo-card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.topo-hint{position:absolute;left:10px;bottom:8px;font-size:12px;color:var(--muted);pointer-events:none}
.topo-wrap.topo-wiring .topo-node{cursor:crosshair}
@media (prefers-reduced-motion:reduce){.topo-wrap *{animation:none!important}}""")

    print('patch_v236_fix1: %d OK' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
