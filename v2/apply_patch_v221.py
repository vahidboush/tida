#!/usr/bin/env python3
"""v2.21 patch — web servers (item 3), SSL + contracts (item 5),
resource-increase requests (item 6), setup projects incl. role-sw creation
(item 2), management panel (item 14), login busy state (item 15),
always-live page (item 16), integration review (item 12).
FA+EN comments; anchor-based, fail-loud, idempotent (skips already-applied).
Applies to work/template-v2.html, work/main.go, work/roles.go,
build_v2.py, run-v2.sh, driver/*.js (version asserts + settings selectors).
Run from ~/workspace/kb-app/v2.
"""
import pathlib
import re
import sys

def _norm_ws(s):
    return re.sub(r'[ \t]+', ' ', s)

def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        t = f.read()
    if new in t or _norm_ws(new) in _norm_ws(t):
        print(f'SKIP (already applied): {path}: {old[:60]!r}')
        return
    n = t.count(old)
    assert n == count, f'{path}: anchor found {n}x, want {count}: {old[:100]!r}'
    with open(path, 'w', encoding='utf-8') as f:
        f.write(t.replace(old, new, count))
    print(f'OK: {path}: {old[:60]!r}')

T = 'work/template-v2.html'
G = 'work/main.go'
R = 'work/roles.go'
B = 'build_v2.py'
RUN = 'run-v2.sh'

# ---- 0. version bump (sidebar + footer + build assert + appVersion const) ----
rep(T, '<div class="side-ver">v2.20 • شبکه‌ای</div> <!--v2.20-->',
       '<div class="side-ver">v2.21 • شبکه‌ای</div> <!--v2.21-->')
rep(T, 'شهرداری اراک — v2.20 • <span id="footStats"></span>',
       'شهرداری اراک — v2.21 • <span id="footStats"></span>')
rep(B, "    assert 'v2.20 • شبکه‌ای' in tpl  # v2.20",
       "    assert 'v2.21 • شبکه‌ای' in tpl  # v2.21")

# ---- 0b. old drivers: version asserts + settings-dialog selectors ----
# (v2.20 precedent: version asserts move with the bump; v2.21 also moves the
# settings container — the panel is #view-settings now, not #serverDlg.)
for f, v1, v5 in [
    ('driver/check-v217.js', 'V217-1 built HTML shows v2.20', 'V217-5 footer + sidebar show v2.20'),
    ('driver/check-v218.js', 'V218-1 built HTML shows v2.20', 'V218-7 footer + sidebar show v2.20'),
    ('driver/check-v219.js', 'V219-1 built HTML shows v2.20', 'V219-5 footer + sidebar show v2.20'),
    ('driver/check-v220.js', 'V220-1 built HTML shows v2.20', 'V220-5 footer + sidebar show v2.20'),
]:
    rep(f, v1, v1.replace('v2.20', 'v2.21'))
    rep(f, v5, v5.replace('v2.20', 'v2.21'))
    rep(f, "built.indexOf('v2.20 • شبکه‌ای')", "built.indexOf('v2.21 • شبکه‌ای')")
    rep(f, "ver.side.indexOf('v2.20') >= 0 && ver.foot.indexOf('v2.20') >= 0",
           "ver.side.indexOf('v2.21') >= 0 && ver.foot.indexOf('v2.21') >= 0")
# check-v220 reads the roster card through the old dialog id.
rep('driver/check-v220.js', "document.querySelectorAll('#serverDlg h4')",
       "document.querySelectorAll('#view-settings h4')")
# check-v216 reads the supervisor user manager through the old dialog id.
rep('driver/check-v216.js', "var s=document.getElementById('serverDlg'); return s ? s.textContent : '';",
       "var s=document.getElementById('view-settings'); return s ? s.textContent : '';")
# check-v2 + check-org opened the settings dialog with showModal() (both run
# as supervisor, so the sup-only panel view opens the same way).
rep('driver/check-v2.js', "document.getElementById('serverDlg').showModal(); refreshAdminSettings();",
       "showView('settings'); refreshAdminSettings();", count=2)
rep('driver/check-org.js', "document.getElementById('serverDlg').showModal(); refreshAdminSettings();",
       "showView('settings'); refreshAdminSettings();")

# ================= Go: main.go =================
# ---- 1. appVersion const (v2.21-LIVE) ----
rep(G, '\tadminLockoutSecs = 60\n)',
       '\tadminLockoutSecs = 60\n)\n\n// v2.21-LIVE: نسخه اپ که سرور سرو می‌کند — در پاسخ /api/health برمی‌گردد تا\n// کلاینت بفهمد نسخه تازه‌ای روی سرور آماده است (آیتم ۱۶). با هر بامپ نسخه\n// این ثابت هم با رشته‌های نسخه در قالب بالا می‌رود.\nconst appVersion = "2.21"')
# ---- 2. /api/health returns the app version ----
rep(G, 'writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v, "db": "sqlite", "records": records, "uptimeSec": uptime, "tls": s.tlsEnabled})',
       'writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": v, "appVersion": appVersion, "db": "sqlite", "records": records, "uptimeSec": uptime, "tls": s.tlsEnabled}) /* v2.21-LIVE: appVersion for the client update banner */')
# ---- 3. the app page is never cached (v2.21-LIVE, item 16) ----
rep(G, '\tw.Header().Set("Content-Type", "text/html; charset=utf-8")\n\t_, _ = w.Write(data)',
       '\tw.Header().Set("Content-Type", "text/html; charset=utf-8")\n\t/* v2.21-LIVE (item 16): the app page is always fresh — never cache it,\n\t   so no one ever needs to clear the browser cache after an update. */\n\tw.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")\n\tw.Header().Set("Pragma", "no-cache")\n\tw.Header().Set("Expires", "0")\n\t_, _ = w.Write(data)')

# ================= Go: roles.go =================
# ---- 4. mizitoProject carries the kind (v2.21-SETUP) ----
rep(R, 'type mizitoProject struct {\n\tID        string   `json:"id"`\n\tUnits     []string `json:"units"`\n\tMemberIDs []string `json:"memberIds"`\n}',
       'type mizitoProject struct {\n\tID        string   `json:"id"`\n\tUnits     []string `json:"units"`\n\tMemberIDs []string `json:"memberIds"`\n\tKind      string   `json:"kind"` /* v2.21-SETUP: "general" or "setup" (server/system rollout) */\n\tCreatedBy string   `json:"createdBy"` /* v2.21-SETUP: creator roster name — the merge keeps a project the caller just created even when no matching user record exists */\n}')
# ---- 5. routed-ticket origin + kind-forcing helpers ----
rep(R, 'func parseMizitoProject(raw json.RawMessage) mizitoProject {\n\tvar p mizitoProject\n\t_ = json.Unmarshal(raw, &p)\n\treturn p\n}',
       'func parseMizitoProject(raw json.RawMessage) mizitoProject {\n\tvar p mizitoProject\n\t_ = json.Unmarshal(raw, &p)\n\treturn p\n}\n\n// v2.21-RESREQ: a routed ticket is filed by one expert for another\n// (resource-increase request → hardware expert, setup project → hardware\n// expert). Its origin marks it, so the ticket gates below can tell it\n// apart from an ordinary ticket assigned to someone else.\nfunc routedTicketOrigin(raw json.RawMessage) bool {\n\tvar m struct {\n\t\tOrigin string `json:"origin"`\n\t}\n\t_ = json.Unmarshal(raw, &m)\n\treturn m.Origin == "resreq" || m.Origin == "setup"\n}\n\n// forceProjectKind rewrites the kind field of a raw project record.\nfunc forceProjectKind(raw json.RawMessage, kind string) json.RawMessage {\n\tvar m map[string]any\n\tif err := json.Unmarshal(raw, &m); err != nil {\n\t\treturn raw\n\t}\n\tm["kind"] = kind\n\tout, err := json.Marshal(m)\n\tif err != nil {\n\t\treturn raw\n\t}\n\treturn out\n}')
# ---- 6. recordWriteAllowed: routed tickets may name a foreign assignee ----
rep(R, '\tcase "tickets":\n\t\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */\n\t\t\treturn false\n\t\t}\n\t\tif !v.ticketsMineOnly {\n\t\t\treturn true\n\t\t}',
       '\tcase "tickets":\n\t\tif !v.permTicketsManage { /* v2.20-DEPT-PERMS: supervisor-denied ticket management */\n\t\t\treturn false\n\t\t}\n\t\tif !v.ticketsMineOnly {\n\t\t\treturn true\n\t\t}\n\t\tif routedTicketOrigin(rec.Data) { /* v2.21-RESREQ: a NEW routed ticket may name a foreign assignee (the receiving expert); edits still follow the assignee rule below */\n\t\t\tif srv, _ := s.findRecordInState("tickets", rec.ID, idx); srv == nil {\n\t\t\t\treturn true\n\t\t\t}\n\t\t}')
# ---- 7. mergeTicketsForView: routed client rows are not dropped ----
rep(R, '\tfor _, raw := range clientRows {\n\t\ta := recordAssigneeID(raw)\n\t\tif a != "" && a != v.operatorID {\n\t\t\tcontinue\n\t\t}',
       '\tfor _, raw := range clientRows {\n\t\ta := recordAssigneeID(raw)\n\t\tif a != "" && a != v.operatorID && !routedTicketOrigin(raw) { /* v2.21-RESREQ: a routed ticket may be filed for another expert */\n\t\t\tcontinue\n\t\t}')
# ---- 8. recordWriteAllowed: setup-project creation + kind lock ----
rep(R, '\t\tif srv, _ := s.findRecordInState("projects", rec.ID, idx); srv != nil {\n\t\t\t// Editing an existing project requires it to be visible.\n\t\t\treturn mizitoProjectVisible(parseMizitoProject(srv), s.state.Tasks, v, mizitoUserID(s.state.Users, v.operatorName))\n\t\t}\n\t\t// Creating a project: role-sw cannot by default (it only sees\n\t\t// projects it is a member of); role-op/role-net can, like servers.\n\t\t// v2.20-DEPT-PERMS: the permission is grantable per person, so a\n\t\t// role-sw with a projects.create grant may create one, and a denied\n\t\t// role-op/role-net may not.\n\t\treturn v.permProjectsCreate',
       '\t\tif srv, _ := s.findRecordInState("projects", rec.ID, idx); srv != nil {\n\t\t\t// Editing an existing project requires it to be visible.\n\t\t\tif !mizitoProjectVisible(parseMizitoProject(srv), s.state.Tasks, v, mizitoUserID(s.state.Users, v.operatorName)) {\n\t\t\t\treturn false\n\t\t\t}\n\t\t\t// v2.21-SETUP: a setup project must stay a setup project for a\n\t\t\t// caller without the create permission — otherwise a role-sw\n\t\t\t// could create a setup project and flip it to a general one.\n\t\t\tif len(rec.Data) > 0 && parseMizitoProject(srv).Kind == "setup" && parseMizitoProject(rec.Data).Kind != "setup" && !v.permProjectsCreate {\n\t\t\t\treturn false\n\t\t\t}\n\t\t\treturn true\n\t\t}\n\t\t// Creating a project: role-sw cannot by default (it only sees\n\t\t// projects it is a member of); role-op/role-net can, like servers.\n\t\t// v2.20-DEPT-PERMS: the permission is grantable per person, so a\n\t\t// role-sw with a projects.create grant may create one, and a denied\n\t\t// role-op/role-net may not.\n\t\t// v2.21-SETUP: a setup project (server/system rollout) may be\n\t\t// created by a role-sw without the grant — the kind is the gate.\n\t\tif len(rec.Data) > 0 && parseMizitoProject(rec.Data).Kind == "setup" {\n\t\t\treturn true\n\t\t}\n\t\treturn v.permProjectsCreate')
# ---- 9. whole-state POST: new setup projects pass; kind stays setup ----
rep(R, '\tif !v.permProjectsCreate { /* v2.20-DEPT-PERMS: a caller without the create permission cannot smuggle a new project through a whole-state POST either (the /api/records gate alone would leave this hole) */\n\t\tknown := map[string]bool{}\n\t\tfor _, raw := range s.state.Projects {\n\t\t\tknown[recordIDOf(raw)] = true\n\t\t}\n\t\tkept := make([]json.RawMessage, 0, len(req.Projects))\n\t\tfor _, raw := range req.Projects {\n\t\t\tif known[recordIDOf(raw)] {\n\t\t\t\tkept = append(kept, raw)\n\t\t\t}\n\t\t}\n\t\treq.Projects = kept\n\t}',
       '\tif !v.permProjectsCreate { /* v2.20-DEPT-PERMS: a caller without the create permission cannot smuggle a new project through a whole-state POST either (the /api/records gate alone would leave this hole) */\n\t\tknown := map[string]bool{}\n\t\tprojKind := map[string]string{}\n\t\tfor _, raw := range s.state.Projects {\n\t\t\tknown[recordIDOf(raw)] = true\n\t\t\tprojKind[recordIDOf(raw)] = parseMizitoProject(raw).Kind\n\t\t}\n\t\tkept := make([]json.RawMessage, 0, len(req.Projects))\n\t\tfor _, raw := range req.Projects {\n\t\t\tid := recordIDOf(raw)\n\t\t\tif known[id] {\n\t\t\t\t// v2.21-SETUP: a setup project stays setup — a caller\n\t\t\t\t// without the create permission cannot flip its kind.\n\t\t\t\tif projKind[id] == "setup" && parseMizitoProject(raw).Kind != "setup" {\n\t\t\t\t\tkept = append(kept, forceProjectKind(raw, "setup"))\n\t\t\t\t} else {\n\t\t\t\t\tkept = append(kept, raw)\n\t\t\t\t}\n\t\t\t} else if parseMizitoProject(raw).Kind == "setup" { /* v2.21-SETUP: a NEW setup project may pass without the grant */\n\t\t\t\tkept = append(kept, raw)\n\t\t\t}\n\t\t}\n\t\treq.Projects = kept\n\t}')
print('--- part 1 done (version + Go) ---')

# ================= Template: server kind (item 3) =================
# ---- 10. serverKindFa helper ----
rep(T, "function serverStatusFa(s) { return s === 'retired' ? 'خارج از سرویس' : s === 'up' ? 'در دسترس' : s === 'down' ? 'قطع' : 'نامشخص'; }",
       "function serverStatusFa(s) { return s === 'retired' ? 'خارج از سرویس' : s === 'up' ? 'در دسترس' : s === 'down' ? 'قطع' : 'نامشخص'; }\n/* v2.21-WEBSERVER: نوع سرور/سامانه/وب‌سرور — یک هلپر برای همه نمایش‌ها، تا سه‌حالته شدن kind جایی جا نماند. */")
# ---- 11. normalizeServer: webserver kind + SSL/contract + resource requests ----
rep(T, "  s.kind = s.kind === 'system' ? 'system' : 'server';",
       "  s.kind = ['server', 'system', 'webserver'].indexOf(s.kind) >= 0 ? s.kind : 'server'; /* v2.21-WEBSERVER */\n  s.sslExpiry = s.sslExpiry || ''; /* v2.21-SSL: انقضای گواهی SSL (ISO YYYY-MM-DD) */\n  s.contractStart = s.contractStart || ''; /* v2.21-SSL: شروع قرارداد */\n  s.contractEnd = s.contractEnd || ''; /* v2.21-SSL: اتمام قرارداد */\n  s.resourceRequests = Array.isArray(s.resourceRequests) ? s.resourceRequests.filter(x => x && typeof x === 'object').map(x => ({ id: x.id || ('RR' + Date.now().toString(36) + Math.floor(Math.random() * 1000)), contractor: x.contractor || '', details: x.details || '', status: ['pending', 'approved', 'rejected'].indexOf(x.status) >= 0 ? x.status : 'pending', note: x.note || '', requestedBy: x.requestedBy || '', requestedByName: x.requestedByName || '', createdAt: x.createdAt || '', decidedBy: x.decidedBy || '', decidedAt: x.decidedAt || '', ticketId: x.ticketId || '', ticketStatus: x.ticketStatus || '' })) : []; /* v2.21-RESREQ: درخواست‌های افزایش منابع روی رکورد سرور */")
# ---- 12. kind selects (form + filter) ----
rep(T, '<label>نوع<select id="sKind"><option value="server">سرور</option><option value="system">سامانه</option></select></label>',
       '<label>نوع<select id="sKind"><option value="server">سرور</option><option value="system">سامانه</option><option value="webserver">وب‌سرور</option></select></label>')
rep(T, '<select id="serverKindSel"><option value="">همه نوع‌ها</option><option value="server">سرور</option><option value="system">سامانه</option></select>',
       '<select id="serverKindSel"><option value="">همه نوع‌ها</option><option value="server">سرور</option><option value="system">سامانه</option><option value="webserver">وب‌سرور</option></select>')
# ---- 13. serverOptionsHtml: kind helper + array kinds ----
rep(T, "  servers.filter(s => !kind || s.kind === kind).filter(s => inScopeServer(s)).forEach(s => {\n    h += '<option value=\"' + esc(s.id) + '\"' + (s.id === selectedId ? ' selected' : '') + '>' + esc(s.name) + ' (' + (s.kind === 'server' ? 'سرور' : 'سامانه') + ')' + '</option>';",
       "  servers.filter(s => !kind || (Array.isArray(kind) ? kind.indexOf(s.kind) >= 0 : s.kind === kind)).filter(s => inScopeServer(s)).forEach(s => {\n    h += '<option value=\"' + esc(s.id) + '\"' + (s.id === selectedId ? ' selected' : '') + '>' + esc(s.name) + ' (' + serverKindFa(s) + ')' + '</option>';")
# ---- 14. a system may live on a server OR a web server ----
rep(T, "  document.getElementById('sLinkedServer').innerHTML = serverOptionsHtml('', 'server');",
       "  document.getElementById('sLinkedServer').innerHTML = serverOptionsHtml('', ['server', 'webserver']); /* v2.21-WEBSERVER: a system may live on a server or a web server */")
# ---- 15. kind cards (KPIs + kind filter cards) ----
rep(T, "    '<div class=\"kpi' + (serverKindFilter === 'system' ? ' active' : '') + '\" data-kpi=\"kind:system\" title=\"فقط سامانه‌ها\"><div class=\"k-n\">' + faNum(scopedServers().filter(s => s.kind === 'system').length) + '</div><div class=\"k-l\">سامانه</div></div>' +",
       "    '<div class=\"kpi' + (serverKindFilter === 'system' ? ' active' : '') + '\" data-kpi=\"kind:system\" title=\"فقط سامانه‌ها\"><div class=\"k-n\">' + faNum(scopedServers().filter(s => s.kind === 'system').length) + '</div><div class=\"k-l\">سامانه</div></div>' +\n    '<div class=\"kpi' + (serverKindFilter === 'webserver' ? ' active' : '') + '\" data-kpi=\"kind:webserver\" title=\"فقط وب‌سرورها\"><div class=\"k-n\">' + faNum(scopedServers().filter(s => s.kind === 'webserver').length) + '</div><div class=\"k-l\">وب‌سرور</div></div>' + /* v2.21-WEBSERVER */")
rep(T, "      '<div class=\"kpi' + (serverKindFilter === 'system' ? ' active' : '') + '\" data-skind=\"system\" title=\"فقط سامانه‌ها\"><div class=\"k-n\">' + faNum(allSrv.filter(s => s.kind === 'system').length) + '</div><div class=\"k-l\">سامانه</div></div>';",
       "      '<div class=\"kpi' + (serverKindFilter === 'system' ? ' active' : '') + '\" data-skind=\"system\" title=\"فقط سامانه‌ها\"><div class=\"k-n\">' + faNum(allSrv.filter(s => s.kind === 'system').length) + '</div><div class=\"k-l\">سامانه</div></div>' +\n      '<div class=\"kpi' + (serverKindFilter === 'webserver' ? ' active' : '') + '\" data-skind=\"webserver\" title=\"فقط وب‌سرورها\"><div class=\"k-n\">' + faNum(allSrv.filter(s => s.kind === 'webserver').length) + '</div><div class=\"k-l\">وب‌سرور</div></div>'; /* v2.21-WEBSERVER */")
# ---- 16. list row (kind helper + SSL badge) + save log + detail type + auto-ticket title ----
# (merged: the SSL badge lives in the same rep, so a second run skips cleanly)
rep(T, "    return '<tr><td><b>' + esc(s.name) + '</b></td><td>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</td><td><span class=\"srv-badge ' + serverEffStatus(s) + '\">'",
       "    return '<tr><td><b>' + esc(s.name) + '</b>' + ((s.kind === 'system' || s.kind === 'webserver') && s.sslExpiry && daysUntilDate(s.sslExpiry) !== null && daysUntilDate(s.sslExpiry) <= 30 ? '<br><span class=\"hint\" style=\"color:#c0392b\">' + esc(sslStatusText(s.sslExpiry)) + '</span>' : '') + '</td><td>' + serverKindFa(s) + '</td><td><span class=\"srv-badge ' + serverEffStatus(s) + '\">' /* v2.21-SSL: expiring SSL warns inline */")
rep(T, "  logChange(wasNew ? 'add' : 'edit', 'server', '«' + rec.name + '»', (wasNew ? 'ثبت شد' : 'ویرایش شد') + ' • ' + (rec.kind === 'server' ? 'سرور' : 'سامانه') + ' • ' + (rec.host || '—'));",
       "  logChange(wasNew ? 'add' : 'edit', 'server', '«' + rec.name + '»', (wasNew ? 'ثبت شد' : 'ویرایش شد') + ' • ' + serverKindFa(rec) + ' • ' + (rec.host || '—'));")
rep(T, "    + '<dt>نوع</dt><dd>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</dd>'",
       "    + '<dt>نوع</dt><dd>' + serverKindFa(s) + '</dd>'")
rep(T, "  const t = normalizeTicket({ code: ticketCodeNext(), title: 'قطع ' + (s.kind === 'system' ? 'سامانه' : 'سرور') + ' «' + s.name + '»',",
       "  const t = normalizeTicket({ code: ticketCodeNext(), title: 'قطع ' + serverKindFa(s) + ' «' + s.name + '»',")
# ---- 17. detail: hosted systems also on a web server ----
rep(T, "    + (s.kind === 'server' && hosted.length ? '<dt>سامانه‌های روی این سرور</dt><dd>' + hosted.map(x => esc(x.name)).join('، ') + '</dd>' : '')",
       "    + ((s.kind === 'server' || s.kind === 'webserver') && hosted.length ? '<dt>سامانه‌های روی این سرور</dt><dd>' + hosted.map(x => esc(x.name)).join('، ') + '</dd>' : '') /* v2.21-WEBSERVER */")
# ---- 18. view titles + headings ----
rep(T, "  servers: ['سرورها و سامانه‌ها', 'خانه / سرورها و سامانه‌ها'],",
       "  servers: ['سرورها، سامانه‌ها و وب‌سرورها', 'خانه / سرورها، سامانه‌ها و وب‌سرورها'], /* v2.21-WEBSERVER */")
rep(T, "سرورها و سامانه‌ها</h2>\n      <button class=\"btn accent\" id=\"serverAddBtn\">＋ سرور / سامانه تازه</button>",
       "سرورها، سامانه‌ها و وب‌سرورها</h2>\n      <button class=\"btn accent\" id=\"serverAddBtn\">＋ سرور / سامانه / وب‌سرور تازه</button>")
rep(T, "<div class=\"box-header\"><h3 class=\"box-title\">نوع سرور / سامانه</h3></div>",
       "<div class=\"box-header\"><h3 class=\"box-title\">نوع سرور / سامانه / وب‌سرور</h3></div>")
rep(T, "<div class=\"box-header\"><h3 class=\"box-title\">سرورها و سامانه‌ها</h3></div>",
       "<div class=\"box-header\"><h3 class=\"box-title\">سرورها، سامانه‌ها و وب‌سرورها</h3></div>")
rep(T, "if (!list.length) { el.innerHTML = '<div class=\"empty\"><span class=\"e-t\">سرور یا سامانه‌ای نیست.</span><span class=\"e-s\">اولین سرور/سامانه را ثبت کن.</span></div>'; return; }",
       "if (!list.length) { el.innerHTML = '<div class=\"empty\"><span class=\"e-t\">سرور، سامانه یا وب‌سروری نیست.</span><span class=\"e-s\">اولین سرور/سامانه/وب‌سرور را ثبت کن.</span></div>'; return; }")
# ---- 19. export + unified report use the kind helper + SSL/contract columns ----
rep(T, "const SERVER_EXPORT_HEADERS = ['ردیف', 'نام', 'نوع', 'هاست/IP', 'پورت', 'آدرس سامانه', 'واحد', 'محل', 'مسئول', 'درخواست‌کننده', 'پشتیبان', 'دارایی مرتبط', 'سرور میزبان', 'وضعیت', 'آخرین بررسی', 'تأخیر (م‌ث)'];",
       "const SERVER_EXPORT_HEADERS = ['ردیف', 'نام', 'نوع', 'هاست/IP', 'پورت', 'آدرس سامانه', 'واحد', 'محل', 'مسئول', 'درخواست‌کننده', 'پشتیبان', 'دارایی مرتبط', 'سرور میزبان', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'شروع قرارداد', 'اتمام قرارداد', 'تأخیر (م‌ث)']; /* v2.21-SSL */")
rep(T, "    rows.push([faNum(String(n)), s.name || '', s.kind === 'server' ? 'سرور' : 'سامانه', s.host || '', s.port || '', s.address || '', s.unit || '', s.location || '', s.ownerName || '', s.requesterName || '', s.backup || '', (s.linkedAssetRef && s.linkedAssetRef.label) || '', (servers.find(x => x.id === s.linkedServerId) || {}).name || '', serverStatusFa(serverEffStatus(s)), s.lastCheck ? fmtJalaliDT(s.lastCheck) : '', (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '']);",
       "    rows.push([faNum(String(n)), s.name || '', serverKindFa(s), s.host || '', s.port || '', s.address || '', s.unit || '', s.location || '', s.ownerName || '', s.requesterName || '', s.backup || '', (s.linkedAssetRef && s.linkedAssetRef.label) || '', (servers.find(x => x.id === s.linkedServerId) || {}).name || '', serverStatusFa(serverEffStatus(s)), s.lastCheck ? fmtJalaliDT(s.lastCheck) : '', (s.sslExpiry ? fmtJalali(s.sslExpiry) : '—'), (s.contractStart ? fmtJalali(s.contractStart) : '—'), (s.contractEnd ? fmtJalali(s.contractEnd) : '—'), (s.latencyMs !== null && s.latencyMs !== undefined) ? String(s.latencyMs) : '']);")
rep(T, "  sheets.push({ name: 'سرورها و سامانه‌ها', rows: [['نام', 'نوع', 'هاست', 'پورت', 'آدرس سامانه', 'واحد', 'مسئول', 'وضعیت', 'آخرین بررسی']]\n    .concat(scopedServers().map(s => [s.name, s.kind === 'server' ? 'سرور' : 'سامانه', s.host, s.port, s.address || '', s.unit || '', s.ownerName || '', serverStatusFa(s.status), s.lastCheck ? fmtJalaliDT(s.lastCheck) : ''])) });",
       "  sheets.push({ name: 'سرورها و سامانه‌ها', rows: [['نام', 'نوع', 'هاست', 'پورت', 'آدرس سامانه', 'واحد', 'مسئول', 'وضعیت', 'آخرین بررسی', 'انقضای SSL', 'اتمام قرارداد']]\n    .concat(scopedServers().map(s => [s.name, serverKindFa(s), s.host, s.port, s.address || '', s.unit || '', s.ownerName || '', serverStatusFa(s.status), s.lastCheck ? fmtJalaliDT(s.lastCheck) : '', (s.sslExpiry ? fmtJalali(s.sslExpiry) : '—'), (s.contractEnd ? fmtJalali(s.contractEnd) : '—')])) }); /* v2.21-SSL */")
# ---- 20. unified report: webserver count + SSL/contract columns ----
rep(T, "    counts: { servers: sSrv.length, systems: sSrv.filter(s => s.kind === 'system').length,",
       "    counts: { servers: sSrv.length, systems: sSrv.filter(s => s.kind === 'system').length, webservers: sSrv.filter(s => s.kind === 'webserver').length, /* v2.21-WEBSERVER */")
rep(T, "    ['سرورها', d.counts.servers], ['سامانه‌ها', d.counts.systems],",
       "    ['سرورها', d.counts.servers], ['سامانه‌ها', d.counts.systems], ['وب‌سرورها', d.counts.webservers], /* v2.21-WEBSERVER */")
rep(T, "    servers: sSrv.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: serverEffStatus(s), lastCheck: s.lastCheck })),",
       "    servers: sSrv.map(s => ({ name: s.name, kind: s.kind, host: s.host, unit: s.unit, status: serverEffStatus(s), lastCheck: s.lastCheck, sslExpiry: s.sslExpiry || '', contractEnd: s.contractEnd || '' })), /* v2.21-SSL */")
rep(T, "    + '<h4>وضعیت سرورها</h4><table class=\"snipe-mini\"><thead><tr><th>نام</th><th>نوع</th><th>وضعیت</th><th>آخرین بررسی</th></tr></thead><tbody>' + d.servers.map(s => '<tr><td>' + esc(s.name) + '</td><td>' + (s.kind === 'server' ? 'سرور' : 'سامانه') + '</td><td>' + serverStatusFa(serverEffStatus(s)) + '</td><td>' + (s.lastCheck ? esc(fmtJalaliDT(s.lastCheck)) : '—') + '</td></tr>').join('') + '</tbody></table>'",
       "    + '<h4>وضعیت سرورها</h4><table class=\"snipe-mini\"><thead><tr><th>نام</th><th>نوع</th><th>وضعیت</th><th>آخرین بررسی</th><th>انقضای SSL</th><th>اتمام قرارداد</th></tr></thead><tbody>' + d.servers.map(s => '<tr><td>' + esc(s.name) + '</td><td>' + serverKindFa(s) + '</td><td>' + serverStatusFa(serverEffStatus(s)) + '</td><td>' + (s.lastCheck ? esc(fmtJalaliDT(s.lastCheck)) : '—') + '</td><td>' + (s.sslExpiry ? esc(fmtJalali(s.sslExpiry)) : '—') + '</td><td>' + (s.contractEnd ? esc(fmtJalali(s.contractEnd)) : '—') + '</td></tr>').join('') + '</tbody></table>' /* v2.21-SSL */")
print('--- part 2 done (server kind) ---')

# ================= Template: SSL + contract (item 5) =================
# ---- 21. SSL/contract form labels (only for system/webserver) + helpers ----
rep(T, '        <label id="sLinkedServerRow">سرورِ این سامانه<select id="sLinkedServer"></select></label>',
       '        <label id="sLinkedServerRow">سرورِ این سامانه<select id="sLinkedServer"></select></label>\n        <label class="ssl-contract-field" style="display:none">انقضای گواهی SSL<input type="date" id="sSslExpiry"></label>\n        <label class="ssl-contract-field" style="display:none">شروع قرارداد<input type="date" id="sContractStart"></label>\n        <label class="ssl-contract-field" style="display:none">اتمام قرارداد<input type="date" id="sContractEnd"></label> <!-- v2.21-SSL -->')
rep(T, "/* v2.21-WEBSERVER: نوع سرور/سامانه/وب‌سرور — یک هلپر برای همه نمایش‌ها، تا سه‌حالته شدن kind جایی جا نماند. */",
       "/* v2.21-WEBSERVER: نوع سرور/سامانه/وب‌سرور — یک هلپر برای همه نمایش‌ها، تا سه‌حالته شدن kind جایی جا نماند. */\n/* v2.21-SSL: روزهای مانده تا یک تاریخ ISO و متن وضعیت SSL/قرارداد. */\nfunction daysUntilDate(iso) { if (!iso) return null; const t = new Date(iso + 'T00:00:00'); if (isNaN(t)) return null; return Math.round((t.getTime() - Date.now()) / 86400000); }\nfunction sslStatusText(iso) { const d = daysUntilDate(iso); if (d === null) return '—'; if (d < 0) return 'منقضی شده (' + faNum(Math.abs(d)) + ' روز پیش)'; if (d <= 30) return 'رو به اتمام — ' + faNum(d) + ' روز مانده'; return 'معتبر تا ' + fmtJalali(iso); }\nfunction contractStatusText(iso) { const d = daysUntilDate(iso); if (d === null) return '—'; if (d < 0) return 'تمام شده (' + faNum(Math.abs(d)) + ' روز پیش)'; if (d <= 30) return 'رو به اتمام — ' + faNum(d) + ' روز مانده'; return fmtJalali(iso); }")
# ---- 22. form: reset + fill + toggle + save ----
rep(T, "  document.getElementById('sKind').value = 'server';",
       "  document.getElementById('sKind').value = 'server';\n  document.getElementById('sSslExpiry').value = ''; document.getElementById('sContractStart').value = ''; document.getElementById('sContractEnd').value = ''; /* v2.21-SSL */")
rep(T, "  document.getElementById('sKind').onchange = ev => {\n    document.getElementById('sLinkedServerRow').style.display = ev.target.value === 'system' ? '' : 'none';\n  };",
       "  document.getElementById('sKind').onchange = ev => {\n    document.getElementById('sLinkedServerRow').style.display = ev.target.value === 'system' ? '' : 'none';\n    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (ev.target.value === 'system' || ev.target.value === 'webserver') ? '' : 'none'); /* v2.21-SSL */\n  };")
rep(T, "    document.getElementById('sKind').value = s.kind;",
       "    document.getElementById('sKind').value = s.kind;\n    document.getElementById('sSslExpiry').value = s.sslExpiry || ''; document.getElementById('sContractStart').value = s.contractStart || ''; document.getElementById('sContractEnd').value = s.contractEnd || '';\n    document.querySelectorAll('.ssl-contract-field').forEach(l => l.style.display = (s.kind === 'system' || s.kind === 'webserver') ? '' : 'none'); /* v2.21-SSL */\n    renderResourceRequests(s); /* v2.21-RESREQ */")
rep(T, "  rec.linkedServerId = (rec.kind === 'system') ? document.getElementById('sLinkedServer').value : '';",
       "  rec.linkedServerId = (rec.kind === 'system') ? document.getElementById('sLinkedServer').value : '';\n  rec.sslExpiry = document.getElementById('sSslExpiry').value || ''; rec.contractStart = document.getElementById('sContractStart').value || ''; rec.contractEnd = document.getElementById('sContractEnd').value || ''; /* v2.21-SSL */")
# ---- 23. detail card: SSL + contract + resource-request rows ----
rep(T, "    + '<dt>وضعیت پایش</dt><dd><span class=\"srv-badge ' + serverEffStatus(s) + '\">' + serverStatusFa(serverEffStatus(s)) + '</span> ' + (s.lastCheck ? '• آخرین بررسی: ' + esc(fmtJalaliDT(s.lastCheck)) + (s.latencyMs !== null && s.latencyMs !== undefined ? ' • ' + faNum(s.latencyMs) + ' م‌ث' : '') : '• هنوز بررسی نشده') + '</dd>'",
       "    + '<dt>وضعیت پایش</dt><dd><span class=\"srv-badge ' + serverEffStatus(s) + '\">' + serverStatusFa(serverEffStatus(s)) + '</span> ' + (s.lastCheck ? '• آخرین بررسی: ' + esc(fmtJalaliDT(s.lastCheck)) + (s.latencyMs !== null && s.latencyMs !== undefined ? ' • ' + faNum(s.latencyMs) + ' م‌ث' : '') : '• هنوز بررسی نشده') + '</dd>'\n    + ((s.kind === 'system' || s.kind === 'webserver') ? '<dt>گواهی SSL</dt><dd>' + sslStatusText(s.sslExpiry) + '</dd><dt>قرارداد</dt><dd>' + (s.contractStart ? 'از ' + fmtJalali(s.contractStart) + ' ' : '') + 'تا ' + contractStatusText(s.contractEnd) + '</dd>' : '') /* v2.21-SSL */\n    + (Array.isArray(s.resourceRequests) && s.resourceRequests.length ? '<dt>درخواست افزایش منابع</dt><dd>' + s.resourceRequests.map(r => esc(resReqStatusFa(r.status)) + ' — ' + esc(r.details || '—') + ' (' + esc(r.contractor || 'پیمانکار/مشاور') + ')').join('<br>') + '</dd>' : '') /* v2.21-RESREQ */")
# ================= Template: resource-increase requests (item 6) =================
# ---- 25. resreq helpers (render + register + decide) ----
rep(T, '// وضعیت مؤثر سرور.\n// Effective server status.\nfunction serverEffStatus(s) {',
       '/* v2.21-RESREQ: درخواست افزایش منابع — ثبت توسط کارشناس نرم\u200cافزار (درخواست پیمانکار/مشاور) → تیکت به کارشناس سخت\u200cافزار → تأیید/رد با توضیح.\n   The request lives on the server record (no new collection — v2.20 lesson B); the ticket is the standard routed ticket (origin \'resreq\').\n   SEAM-AUTO-RESREQ: today the contractor\'s request arrives typed by the software expert; the future seam is an API from the contractor/consultant system that files the request itself. */\nfunction resReqStatusFa(st) { return st === \'approved\' ? \'تأیید شده\' : st === \'rejected\' ? \'رد شده\' : \'در انتظار بررسی\'; }\nfunction firstNetRosterId() { const roster = ((admin && admin.roster) || []).filter(r => r.roleId === \'role-net\' && !r.disabled && operatorAvailable(r.id)); return roster.length ? roster[0].id : \'\'; }\nfunction myRosterName() { const r = (admin && admin.accountId && admin.roster) ? admin.roster.find(x => x.id === admin.accountId) : null; return r ? r.name : \'\'; } /* v2.21-SETUP: admin has no .name field — resolve the operator\'s roster name from admin.accountId (same lookup as canCreateSetupProject) */\nfunction canDecideResReq() { return canManageServers() || isSupervisor() || (admin && admin.accountId && firstNetRosterId() === admin.accountId); }\nfunction renderResourceRequests(d) {\n  const box = document.getElementById(\'sResReqBox\'); if (!box) return;\n  const list = Array.isArray(d.resourceRequests) ? d.resourceRequests : [];\n  const canFile = canManageServers() || isSupervisor();\n  let h = \'<div class="box-header"><h3 class="box-title">درخواست افزایش منابع</h3></div>\';\n  h += list.length ? list.map(r => {\n    const tk = (tickets || []).find(x => x.id === r.ticketId);\n    const tkVisible = tk && typeof inScopeTicket === \'function\' ? inScopeTicket(tk) : false;\n    return \'<div class="resreq-row" style="border:1px solid #dfe4ea;border-radius:8px;padding:8px;margin:6px 0">\'\n    + \'<div><b>\' + esc(resReqStatusFa(r.status)) + \'</b> — \' + esc(r.details || \'—\') + \'</div>\'\n    + \'<div class="hint">\' + esc(r.contractor || \'پیمانکار/مشاور\') + \' • ثبت\u200cکننده: \' + esc(r.requestedByName || \'—\') + \' • \' + (r.createdAt ? fmtJalaliDT(r.createdAt) : \'\') + (tk ? \' • تیکت: \' + esc(TICKET_STATUS_FA[tk.status] || tk.status) : \'\') + (tkVisible ? \' • <button class="linkbtn" data-open-ticket="\' + esc(r.ticketId) + \'">مشاهده تیکت</button>\' : \'\') + \'</div>\'\n    + (r.note ? \'<div class="hint">توضیح تصمیم: \' + esc(r.note) + \'</div>\' : \'\')\n    + (r.status === \'pending\' && canDecideResReq() ? \'<div class="row" style="margin-top:6px"><input type="text" id="rrNote-\' + esc(r.id) + \'" placeholder="توضیح تصمیم (اختیاری)" style="flex:1"><button class="btn ok" data-resreq-approve="\' + esc(r.id) + \'">تأیید</button><button class="btn danger" data-resreq-reject="\' + esc(r.id) + \'">رد</button></div>\' : \'\')\n    + \'</div>\';\n  }).join(\'\') : \'<p class="hint">هنوز درخواستی ثبت نشده است.</p>\';\n  h += canFile ? \'<div class="row"><input type="text" id="sResReqContractor" placeholder="پیمانکار/مشاور درخواست\u200cکننده" style="flex:1"><input type="text" id="sResReqDetails" placeholder="منابع تازه موردنیاز (مثلاً: ۳۲ گیگ رم + ۲ ترابایت دیسک)" style="flex:2"><button class="btn accent" id="sResReqAdd">ثبت درخواست</button></div><p class="hint">با ثبت، یک تیکت به کارشناس سخت\u200cافزار می\u200cرسد و تصمیم او اینجا ثبت می\u200cشود.</p>\' : \'\';\n  box.innerHTML = h;\n  box.querySelectorAll(\'[data-open-ticket]\').forEach(b => b.onclick = () => { closeDrawers(); openTicketDetail(b.dataset.openTicket); });\n  box.querySelectorAll(\'[data-resreq-approve]\').forEach(b => b.onclick = () => decideResourceRequest(b.dataset.resreqApprove, \'approved\'));\n  box.querySelectorAll(\'[data-resreq-reject]\').forEach(b => b.onclick = () => decideResourceRequest(b.dataset.resreqReject, \'rejected\'));\n  const add = document.getElementById(\'sResReqAdd\');\n  if (add) add.onclick = () => { const det = document.getElementById(\'sResReqDetails\').value.trim(); const con = document.getElementById(\'sResReqContractor\').value.trim(); if (!det) { toast(\'منابع موردنیاز را بنویسید\'); return; } registerResourceRequest(det, con); };\n}\nfunction registerResourceRequest(details, contractor) {\n  let rec = saveServerDraft(); /* persists the form first — also creates the record (and srvEditId) for a brand-new server */\n  if (!rec) { toast(\'اول نام سرور را بنویسید\'); return; }\n  const netId = firstNetRosterId();\n  if (!netId) { toast(\'کارشناس سخت\u200cافزار فعالی پیدا نشد\'); return; }\n  rec = normalizeServer(servers.find(s => s.id === rec.id) || rec);\n  const rr = { id: \'RR\' + Date.now().toString(36), contractor: contractor || \'\', details: details, status: \'pending\', note: \'\', requestedBy: admin.accountId || \'\', requestedByName: myRosterName(), createdAt: new Date().toISOString(), decidedBy: \'\', decidedAt: \'\', ticketId: \'\', ticketStatus: \'open\' };\n  rec.resourceRequests.push(rr);\n  const t = normalizeTicket({ code: ticketCodeNext(), title: \'درخواست افزایش منابع «\' + rec.name + \'»\', desc: \'پیمانکار/مشاور: \' + (contractor || \'—\') + \'\\nمنابع موردنیاز: \' + details + \'\\nسرور/سامانه: \' + rec.name, origin: \'resreq\', assigneeId: netId, categoryId: \'tc-net\', priority: \'high\', status: \'open\' });\n  rr.ticketId = t.id;\n  const i = servers.findIndex(s => s.id === rec.id); if (i >= 0) servers[i] = rec; else servers.push(rec);\n  tickets.push(t);\n  store.save().then(() => { renderResourceRequests(rec); toast(\'درخواست ثبت شد و تیکت به کارشناس سخت\u200cافزار رفت\'); });\n}\nfunction decideResourceRequest(rrId, status) {\n  const id = srvEditId; const d = id ? servers.find(s => s.id === id) : null; if (!d) return;\n  const rec = normalizeServer(servers.find(s => s.id === id) || d);\n  const rr = (rec.resourceRequests || []).find(x => x.id === rrId); if (!rr) return;\n  const noteEl = document.getElementById(\'rrNote-\' + rrId); rr.status = status; rr.note = noteEl ? noteEl.value.trim() : \'\';\n  rr.decidedBy = admin.accountId || \'\'; rr.decidedAt = new Date().toISOString();\n  if (rr.ticketId) {\n    const tk = tickets.find(x => x.id === rr.ticketId);\n    if (tk) { tk.status = \'resolved\'; tk.solution = \'درخواست افزایش منابع \' + (status === \'approved\' ? \'تأیید شد\' : \'رد شد\') + (rr.note ? \' — \' + rr.note : \'\'); tk.resolvedAt = new Date().toISOString(); }\n  }\n  const i = servers.findIndex(s => s.id === rec.id); if (i >= 0) servers[i] = rec;\n  store.save().then(() => { renderResourceRequests(rec); toast(status === \'approved\' ? \'درخواست تأیید شد\' : \'درخواست رد شد\'); });\n}\nfunction serverKindFa(s) { const k = s && s.kind; return k === \'system\' ? \'سامانه\' : k === \'webserver\' ? \'وب\u200cسرور\' : \'سرور\'; }\n// وضعیت مؤثر سرور.\n// Effective server status.\nfunction serverEffStatus(s) {')
# ---- 26b. reset clears the request box for a new server ----
rep(T, "  document.getElementById('serverMonitorBox').innerHTML = '<p class=\"meta\">پس از ثبت، وضعیت با دکمه «بررسی الان» یا پایش دوره‌ای به‌روز می‌شود.</p>';",
       "  document.getElementById('serverMonitorBox').innerHTML = '<p class=\"meta\">پس از ثبت، وضعیت با دکمه «بررسی الان» یا پایش دوره‌ای به‌روز می‌شود.</p>';\n  renderResourceRequests(normalizeServer({})); /* v2.21-RESREQ: clear the request box for a new server */")
# ---- 26. resreq box in the server form ----
rep(T, "      <div id=\"serverSections\"></div>",
       "      <div id=\"sResReqBox\" style=\"margin:8px 0\"></div><!-- v2.21-RESREQ -->\n      <div id=\"serverSections\"></div>")
# ---- 27. ticket detail: link back to the server card ----
rep(T, "function renderTicketDetail() {",
       "/* v2.21-RESREQ: در جزئیات تیکتِ درخواست افزایش منابع، دکمه باز کردن کارت سرور. */\nfunction ticketResReqServer(t) { if (!t || t.origin !== 'resreq') return null; const s = servers.find(x => (x.resourceRequests || []).some(r => r.ticketId === t.id)); return s || null; }\nfunction renderTicketDetail() {")
rep(T, "    + '<dt>سرور / سامانه</dt><dd>' + esc((servers.find(s => s.id === t.serverId) || {}).name || '—') + '</dd>'",
       "    + '<dt>سرور / سامانه</dt><dd>' + esc((servers.find(s => s.id === t.serverId) || {}).name || '—') + '</dd>'\n    + (ticketResReqServer(t) ? '<dt>سرور مرتبط</dt><dd><button class=\"linkbtn\" id=\"tkOpenSrvBtn\">باز کردن کارت سرور</button></dd>' : '') /* v2.21-RESREQ */")
rep(T, "  bindReferTicketBox(t); /*v2.7-REFER: ارجاع تیکت (item 16) */",
       "  bindReferTicketBox(t); /*v2.7-REFER: ارجاع تیکت (item 16) */\n  const tkSrv = document.getElementById('tkOpenSrvBtn'); if (tkSrv) tkSrv.onclick = () => { const s = ticketResReqServer(t); if (s) { closeDrawers(); openServerDetail(s.id); } }; /* v2.21-RESREQ */")
print('--- part 3 done (SSL + resreq) ---')
# ================= Template: setup projects (item 2) =================
# ---- 28. normalizeProject: kind + setup fields ----
rep(T, "  p.name = p.name || '';\n  p.desc = p.desc || '';",
       "  p.name = p.name || '';\n  p.kind = p.kind === 'setup' ? 'setup' : 'general'; /* v2.21-SETUP: 'setup' = server/system rollout project */\n  p.serverId = p.serverId || ''; /* v2.21-SETUP: target server/system/webserver */\n  p.contractor = p.contractor || ''; /* v2.21-SETUP: پیمانکار/مشاور */\n  p.ticketId = p.ticketId || ''; /* v2.21-SETUP: تیکت مرتبط از اداره نرم‌افزار */\n  p.resSoftware = p.resSoftware || ''; p.resHardware = p.resHardware || ''; p.resVersions = p.resVersions || ''; p.resWindows = p.resWindows || ''; p.resLinux = p.resLinux || ''; /* v2.21-SETUP: اعلام منابع */\n  p.desc = p.desc || '';")
# ---- 29. canCreateSetupProject + kind helpers + canEditProject for setup ----
rep(T, "function canCreateProject() {",
       "/* v2.21-SETUP: a software expert may open a setup project (server/system rollout) even without the general projects.create grant — item 2. */\nfunction canCreateSetupProject() { return canCreateProject() || (admin && admin.accountId && admin.roster && ((admin.roster.find(r => r.id === admin.accountId) || {}).roleId === 'role-sw')); }\nfunction projectKindFa(p) { return p && p.kind === 'setup' ? 'راه‌اندازی سرور/سامانه' : 'عمومی'; }\nfunction mzSetupSummary(p) { if (!p || p.kind !== 'setup') return ''; const s = servers.find(x => x.id === p.serverId); return (s ? 'هدف: ' + s.name + ' • ' : '') + (p.contractor ? 'پیمانکار/مشاور: ' + p.contractor + ' • ' : '') + (p.resSoftware ? 'نرم‌افزار: ' + p.resSoftware : ''); }\nfunction canCreateProject() {")
rep(T, "function canEditProject(p) {\n  if (admin.levelRank(admin.level) >= 2) return true;\n  if (!canCreateProject()) return false;\n  return inScopeProject(p);\n}",
       "function canEditProject(p) {\n  if (admin.levelRank(admin.level) >= 2) return true;\n  if (!canCreateProject() && !(p && p.kind === 'setup' && canCreateSetupProject())) return false; /* v2.21-SETUP: a software expert who created a setup project may keep editing it */\n  return inScopeProject(p);\n}")
# ---- 30. setup section renderer + drawer wiring ----
rep(T, "function openProjectDrawer(id) {",
       "/* v2.21-SETUP: the rollout section of the project drawer — target server/system, contractor, linked ticket, declared resources. */\nfunction renderMzSetupSection(p) {\n  const box = document.getElementById('mzSetupBox'); if (!box) return;\n  if (!p) { box.innerHTML = ''; return; }\n  box.innerHTML = '<div class=\"box\" style=\"margin-top:8px\"><div class=\"box-header\"><h3 class=\"box-title\">راه‌اندازی سرور/سامانه</h3></div>'\n    + '<label>سرور/سامانه هدف *<select id=\"mzSetupServer\">' + serverOptionsHtml(p.serverId || '', ['server', 'system', 'webserver']) + '</select></label>'\n    + '<label>پیمانکار/مشاور<input type=\"text\" id=\"mzSetupContractor\" value=\"' + esc(p.contractor || '') + '\"></label>'\n    + '<label>تیکت مرتبط (از اداره نرم‌افزار)<select id=\"mzSetupTicket\"><option value=\"\">—</option>' + (tickets || []).filter(t => t.origin === 'setup' || t.categoryId === 'tc-sw').map(t => '<option value=\"' + esc(t.id) + '\"' + (t.id === p.ticketId ? ' selected' : '') + '>' + esc(t.title || '') + '</option>').join('') + '</select></label>'\n    + '<div class=\"row\"><button class=\"btn\" id=\"mzSetupNewTicket\" type=\"button\">ثبت تیکت تازه برای کارشناس سخت‌افزار</button></div>'\n    + '<label>منابع نرم‌افزاری<textarea id=\"mzSetupResSw\" rows=\"2\">' + esc(p.resSoftware || '') + '</textarea></label>'\n    + '<label>منابع سخت‌افزاری<textarea id=\"mzSetupResHw\" rows=\"2\">' + esc(p.resHardware || '') + '</textarea></label>'\n    + '<label>نسخه‌های نرم‌افزار<textarea id=\"mzSetupResVer\" rows=\"2\">' + esc(p.resVersions || '') + '</textarea></label>'\n    + '<label>ویندوز<textarea id=\"mzSetupResWin\" rows=\"2\">' + esc(p.resWindows || '') + '</textarea></label>'\n    + '<label>لینوکس<textarea id=\"mzSetupResLin\" rows=\"2\">' + esc(p.resLinux || '') + '</textarea></label>'\n    + '</div>';\n  const nt = document.getElementById('mzSetupNewTicket');\n  if (nt) nt.onclick = () => { const srv = document.getElementById('mzSetupServer'); const sid = srv ? srv.value : ''; if (!sid) { toast('اول سرور/سامانه هدف را انتخاب کنید'); return; } const netId = firstNetRosterId(); if (!netId) { toast('کارشناس سخت‌افزار فعالی پیدا نشد'); return; } const s = servers.find(x => x.id === sid); const t = normalizeTicket({ code: ticketCodeNext(), title: 'راه‌اندازی «' + (s ? s.name : '') + '»', desc: 'پروژه راه‌اندازی سرور/سامانه — ثبت‌شده از اداره نرم‌افزار', origin: 'setup', assigneeId: netId, categoryId: 'tc-net', priority: 'high', status: 'open' }); tickets.push(t); store.save().then(() => { const sel = document.getElementById('mzSetupTicket'); if (sel) { const o = document.createElement('option'); o.value = t.id; o.textContent = t.title; o.selected = true; sel.appendChild(o); } toast('تیکت به کارشناس سخت‌افزار رفت'); }); };\n}\nfunction openProjectDrawer(id, isSetup) { /* v2.21-SETUP: isSetup opens the drawer in setup-project mode */")
rep(T, "  if (!p && !canCreateProject()) { toast('ایجاد پروژه فقط با سرپرست و راهبرهاست.'); return; }",
       "  if (!p && !canCreateProject() && !(isSetup && canCreateSetupProject())) { toast('ایجاد پروژه فقط با سرپرست و راهبرهاست.'); return; } /* v2.21-SETUP */")
rep(T, "  document.getElementById('projectDrawerTitle').textContent = p ? 'ویرایش پروژه' : 'پروژه تازه';",
       "  document.getElementById('projectDrawerTitle').textContent = p ? 'ویرایش پروژه' : (isSetup ? 'پروژه راه‌اندازی سرور/سامانه' : 'پروژه تازه'); /* v2.21-SETUP */")
rep(T, "  renderMzPhaseEditor(p ? p.phases : []);",
       "  renderMzPhaseEditor(p ? p.phases : []);\n  renderMzSetupSection(isSetup || (p && p.kind === 'setup') ? (p || {}) : null); /* v2.21-SETUP */")
# ---- 31. drawer HTML container ----
rep(T, '    <label>وضعیت</label><select id="pStatus"><option value="active">فعال</option><option value="archived">بایگانی‌شده</option></select>',
       '    <label>وضعیت</label><select id="pStatus"><option value="active">فعال</option><option value="archived">بایگانی‌شده</option></select>\n    <div id="mzSetupBox"></div><!-- v2.21-SETUP -->')
# ---- 32. saveProject: edit + create paths ----
rep(T, "      p.name = name; p.desc = desc; p.memberIds = memberIds; p.units = units; p.phases = phases;",
       "      p.name = name; p.desc = desc; p.memberIds = memberIds; p.units = units; p.phases = phases;\n      if (document.getElementById('mzSetupServer')) { p.kind = 'setup'; p.serverId = document.getElementById('mzSetupServer').value; p.contractor = document.getElementById('mzSetupContractor').value.trim(); p.ticketId = document.getElementById('mzSetupTicket').value; p.resSoftware = document.getElementById('mzSetupResSw').value.trim(); p.resHardware = document.getElementById('mzSetupResHw').value.trim(); p.resVersions = document.getElementById('mzSetupResVer').value.trim(); p.resWindows = document.getElementById('mzSetupResWin').value.trim(); p.resLinux = document.getElementById('mzSetupResLin').value.trim(); } /* v2.21-SETUP */")
rep(T, "      p = normalizeProject({ id: 'PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('PJT', projects), name: name, desc: desc, memberIds: memberIds, units: units, phases: phases, status: status, createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });",
       "      p = normalizeProject({ id: 'PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('PJT', projects), name: name, desc: desc, memberIds: memberIds, units: units, phases: phases, status: status, kind: document.getElementById('mzSetupServer') ? 'setup' : 'general', serverId: document.getElementById('mzSetupServer') ? document.getElementById('mzSetupServer').value : '', contractor: document.getElementById('mzSetupContractor') ? document.getElementById('mzSetupContractor').value.trim() : '', ticketId: document.getElementById('mzSetupTicket') ? document.getElementById('mzSetupTicket').value : '', resSoftware: document.getElementById('mzSetupResSw') ? document.getElementById('mzSetupResSw').value.trim() : '', resHardware: document.getElementById('mzSetupResHw') ? document.getElementById('mzSetupResHw').value.trim() : '', resVersions: document.getElementById('mzSetupResVer') ? document.getElementById('mzSetupResVer').value.trim() : '', resWindows: document.getElementById('mzSetupResWin') ? document.getElementById('mzSetupResWin').value.trim() : '', resLinux: document.getElementById('mzSetupResLin') ? document.getElementById('mzSetupResLin').value.trim() : '', createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] }); /* v2.21-SETUP */")
rep(T, "      projectHist(p, 'ایجاد شد');",
       "      if (p.kind === 'setup') { const me = myUserId(); if (me && p.memberIds.indexOf(me) < 0) p.memberIds.push(me); } /* v2.21-SETUP: memberIds hold USER ids (U-…), not roster ids — add the creator's user id when it resolves; when it does not (no matching user record), the creator rule in inScopeProject still shows the project to its creator */\n      projectHist(p, 'ایجاد شد');")
rep(T, "      logChange('add', 'project', 'پروژه ' + p.code + ' «' + name + '»', 'ایجاد شد', { recordId: p.id });",
       "      logChange('add', 'project', 'پروژه ' + p.code + ' «' + name + '»', 'ایجاد شد' + (p.kind === 'setup' ? ' • راه‌اندازی سرور/سامانه' : ''), { recordId: p.id }); /* v2.21-SETUP */")
# ---- 33. setup button + visibility + card badge/summary ----
rep(T, '        <button class="btn accent" id="mzProjectAddBtn" type="button">＋ پروژه تازه</button>',
       '        <button class="btn accent" id="mzProjectAddBtn" type="button">＋ پروژه تازه</button>\n        <button class="btn" id="mzSetupProjectBtn" type="button" style="display:none">＋ پروژه راه‌اندازی سرور/سامانه</button> <!-- v2.21-SETUP -->')
rep(T, "  document.getElementById('mzProjectAddBtn').style.display = canCreateProject() ? '' : 'none'; /*v2.4: guest/sw cannot create projects */",
       "  document.getElementById('mzProjectAddBtn').style.display = canCreateProject() ? '' : 'none'; /*v2.4: guest/sw cannot create projects */\n  document.getElementById('mzSetupProjectBtn').style.display = canCreateSetupProject() ? '' : 'none'; /* v2.21-SETUP */")
rep(T, "document.getElementById('mzProjectAddBtn').onclick = () => { if (!canCreateProject()) { toast('ساخت پروژه تازه برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('پروژه تازه', () => openProjectDrawer(null), 'op'); }; /* v2.20-DEPT-PERMS */",
       "document.getElementById('mzProjectAddBtn').onclick = () => { if (!canCreateProject()) { toast('ساخت پروژه تازه برای شما مجاز نیست؛ از سرپرست بخواهید دسترسی را بدهد.'); return; } requireAdmin('پروژه تازه', () => openProjectDrawer(null), 'op'); }; /* v2.20-DEPT-PERMS */\ndocument.getElementById('mzSetupProjectBtn').onclick = () => { if (!canCreateSetupProject()) { toast('ساخت پروژه راه‌اندازی برای شما مجاز نیست.'); return; } requireAdmin('پروژه راه‌اندازی سرور/سامانه', () => openProjectDrawer(null, true), 'op'); }; /* v2.21-SETUP */")
rep(T, "      + '<div class=\"mz-t\">' + esc(p.name) + ' <span class=\"meta\">(' + esc(p.code || '') + ')</span></div>'",
       "      + '<div class=\"mz-t\">' + esc(p.name) + ' <span class=\"meta\">(' + esc(p.code || '') + ')</span>' + (p.kind === 'setup' ? ' <span class=\"srv-badge unknown\">راه‌اندازی سرور/سامانه</span>' : '') + '</div>' /* v2.21-SETUP */")
rep(T, "      + (p.desc ? '<div class=\"meta\">' + esc(p.desc) + '</div>' : '')",
       "      + (p.desc ? '<div class=\"meta\">' + esc(p.desc) + '</div>' : '')\n      + (p.kind === 'setup' && mzSetupSummary(p) ? '<div class=\"meta\">' + esc(mzSetupSummary(p)) + '</div>' : '') /* v2.21-SETUP */")
# ---- 34. copy does not carry the kind (a copy starts as a general project) ----
rep(T, "    const np = normalizeProject({ id: 'PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('PJT', projects), name: p.name + ' (کپی)', desc: p.desc, memberIds: (p.memberIds || []).slice(), units: (p.units || []).slice(), phases: (p.phases || []).slice(), status: 'active', createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });",
       "    const np = normalizeProject({ id: 'PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000), code: mzCodeNext('PJT', projects), name: p.name + ' (کپی)', desc: p.desc, memberIds: (p.memberIds || []).slice(), units: (p.units || []).slice(), phases: (p.phases || []).slice(), status: 'active', createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] }); /* v2.21-SETUP: kind/setup fields are NOT copied — a copy starts as a general project */")
print('--- part 4 done (setup projects) ---')
# ================= Template: management panel (item 14) =================
# ---- 36. move the settings dialog into a full page view ----
def move_settings_to_panel():
    with open(T, encoding='utf-8') as f:
        t = f.read()
    if 'id="view-settings"' in t:
        print('SKIP (already applied): settings panel exists')
        return
    start = t.find('<dialog id="serverDlg">')
    assert start >= 0, 'serverDlg not found'
    end = t.find('</dialog>', start)
    assert end >= 0, 'serverDlg close not found'
    end += len('</dialog>')
    block = t[start:end]
    inner = block[len('<dialog id="serverDlg">'):-len('</dialog>')]
    m = re.search(r'<h2>.*?</h2>', inner, flags=re.S)
    assert m, 'settings h2 not found'
    head = ('<div class="mgmt-head"><h2>پنل مدیریتی</h2>'
            '<p class="hint">همه تنظیمات سامانه در یک صفحه — امنیت، کارشناسان و راهبرها، '
            'پشتیبان‌گیری، تیکت‌ها، اکتیو دایرکتوری، اتصال به سرور، هوش مصنوعی و ظاهر. '
            'تغییرها از همین‌جا اعمال می‌شوند.</p></div>')
    inner2 = inner[:m.start()] + head + inner[m.end():]
    assert inner2.count('id="closeServerBtn">بستن</button>') == 1, 'closeServerBtn label anchor'
    inner2 = inner2.replace('id="closeServerBtn">بستن</button>', 'id="closeServerBtn">بازگشت به داشبورد</button>', 1)
    section = '<section class="view" id="view-settings">\n' + inner2 + '\n  </section>\n\n'
    anchor = '  <section class="view" id="view-history">'
    assert t.count(anchor) == 1, 'view-history anchor'
    t2 = t.replace(anchor, section + anchor, 1)
    assert t2.count(block) == 1, 'dialog block must appear once after insert'
    t2 = t2.replace(block, '<!-- v2.21-MGMT-PANEL: settings moved to #view-settings (full page) -->', 1)
    with open(T, 'w', encoding='utf-8') as f:
        f.write(t2)
    print('OK: settings dialog -> #view-settings panel')
move_settings_to_panel()

# ---- 37. CSS: #serverDlg -> #view-settings, mgmt head, update banner ----
rep(T, "#serverDlg .admin-sec, #serverDlg .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; margin: 10px 0; }",
       "#view-settings .admin-sec, #view-settings .ss-sec { background: var(--bg); border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; margin: 10px 0; } /* v2.21-MGMT-PANEL */")
rep(T, "#serverDlg .admin-sec h3, #serverDlg .ss-sec h3 { margin-top: 0; }",
       "#view-settings .admin-sec h3, #view-settings .ss-sec h3 { margin-top: 0; } /* v2.21-MGMT-PANEL */")
rep(T, "#serverDlg .set-sec { display: none; }",
       "#view-settings .set-sec { display: none; } /* v2.21-MGMT-PANEL */")
rep(T, "#serverDlg .set-sec.on { display: block; }",
       "#view-settings .set-sec.on { display: block; } /* v2.21-MGMT-PANEL */")
rep(T, "#serverDlg .set-back { margin: 2px 0 10px; }",
       "#view-settings .set-back { margin: 2px 0 10px; } /* v2.21-MGMT-PANEL */")
rep(T, "#settingsCards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0 4px; }",
       "#settingsCards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0 4px; }\n#view-settings #settingsCards { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); } /* v2.21-MGMT-PANEL: wider page, more cards per row */\n.mgmt-head { margin: 4px 0 12px; }\n.mgmt-head h2 { margin: 0 0 4px; }\n#updateBanner { display: none; background: #fff8e1; border: 1px solid #ffd54f; border-radius: 10px; padding: 10px 14px; margin: 10px 0; align-items: center; gap: 10px; }\n#updateBanner.on { display: flex; }\n#updateBanner .ub-t { flex: 1; } /* v2.21-LIVE: update banner */")
# ---- 38. sidebar button label (the only «تنظیمات</button>» in the file) ----
rep(T, " تنظیمات</button>",
       " پنل مدیریتی</button> <!-- v2.21-MGMT-PANEL -->")
# ---- 39. view registry + showView branch ----
rep(T, "  servers: ['سرورها، سامانه‌ها و وب‌سرورها', 'خانه / سرورها، سامانه‌ها و وب‌سرورها'], /* v2.21-WEBSERVER */",
       "  servers: ['سرورها، سامانه‌ها و وب‌سرورها', 'خانه / سرورها، سامانه‌ها و وب‌سرورها'], /* v2.21-WEBSERVER */\n  settings: ['پنل مدیریتی', 'خانه / پنل مدیریتی'], /* v2.21-MGMT-PANEL */")
rep(T, "  history: ['role-admin', 'role-sup', 'role-op', 'role-net']",
       "  history: ['role-admin', 'role-sup', 'role-op', 'role-net'],\n  settings: ['role-admin', 'role-sup'], /* v2.21-MGMT-PANEL: supervisor-only, like the old dialog */")
rep(T, "  if (v === 'history') renderHistory();",
       "  if (v === 'settings') { v2RenderAdminPanels(); refreshAdminSettings(); } /* v2.21-MGMT-PANEL */\n  if (v === 'history') renderHistory();")
# ---- 40. all remaining #serverDlg references ----
rep(T, "  document.querySelectorAll('#serverDlg [data-v2panel]').forEach(function (n) { n.remove(); }); /*VISUAL-FIX-v2.1 (§20): drop panels moved into card sections on the previous refresh */",
       "  document.querySelectorAll('#view-settings [data-v2panel]').forEach(function (n) { n.remove(); }); /*VISUAL-FIX-v2.1 (§20): drop panels moved into card sections on the previous refresh — v2.21-MGMT-PANEL */")
rep(T, "      var sec = document.querySelector('#serverDlg .set-sec[data-setsec=\"' + key + '\"]');",
       "      var sec = document.querySelector('#view-settings .set-sec[data-setsec=\"' + key + '\"]'); /* v2.21-MGMT-PANEL */")
rep(T, "      document.getElementById('v2ServerDownChange').onclick = () => { const s = document.getElementById('serverDlg'); if (s && !s.open) s.showModal(); };",
       "      document.getElementById('v2ServerDownChange').onclick = () => { showView('settings'); refreshAdminSettings(); showSettingsSection('conn'); }; /* v2.21-MGMT-PANEL */")
rep(T, "  const sec = document.querySelector('#serverDlg .set-sec[data-setsec=\"ai\"]');",
       "  const sec = document.querySelector('#view-settings .set-sec[data-setsec=\"ai\"]'); /* v2.21-MGMT-PANEL */")
rep(T, "  if (sb) sb.click(); /* reuse the settings-dialog opener */",
       "  if (sb) sb.click(); /* reuse the settings opener */")
rep(T, "  document.querySelectorAll('#serverDlg .set-sec').forEach(function (s) { s.classList.toggle('on', !!key && s.getAttribute('data-setsec') === key); });",
       "  document.querySelectorAll('#view-settings .set-sec').forEach(function (s) { s.classList.toggle('on', !!key && s.getAttribute('data-setsec') === key); }); /* v2.21-MGMT-PANEL */")
rep(T, "  var d = document.getElementById('serverDlg');\n  if (d) d.scrollTop = 0;",
       "  var d = document.getElementById('view-settings');\n  if (d) d.scrollIntoView({ block: 'start' }); /* v2.21-MGMT-PANEL: the panel is a page — scroll the page, not a dialog */")
rep(T, "  showSettingsSection(''); /*VISUAL-FIX-v2.1 (§20): default view is cards only */\n  document.getElementById('serverDlg').showModal();",
       "  showSettingsSection(''); /*VISUAL-FIX-v2.1 (§20): default view is cards only */\n  showView('settings'); /* v2.21-MGMT-PANEL */")
rep(T, "  store.setServerUrl(u);\n  document.getElementById('serverDlg').close();",
       "  store.setServerUrl(u);\n  showView('home'); /* v2.21-MGMT-PANEL */")
rep(T, "  store.setServerUrl('');\n  document.getElementById('serverDlg').close();",
       "  store.setServerUrl('');\n  showView('home'); /* v2.21-MGMT-PANEL */")
rep(T, "document.getElementById('closeServerBtn').onclick = () => document.getElementById('serverDlg').close();",
       "document.getElementById('closeServerBtn').onclick = () => showView('home'); /* v2.21-MGMT-PANEL */")
print('--- part 5 done (management panel) ---')

# ================= Template: login busy state (item 15) =================
# ---- 41. setLoginBusy helper + doSubmit wrapper ----
rep(T, "    if (pwEl) { pwEl.value = ''; pwEl.focus(); }\n  };\n  const submit = async () => {",
       "    if (pwEl) { pwEl.value = ''; pwEl.focus(); }\n  };\n  /* v2.21-LOGIN-BUSY (item 15): the login dialog used to sit idle for seconds\n     while deriveAndSet + unlockCache + store.init() ran — show «در حال ورود…»\n     and lock the form at once, so the user sees the login is in progress.\n     The wrapper re-enables the form on failure, so a wrong password still\n     reopens the form with its message. The busy text lives on the submit\n     button, never on #adminErr (see setLoginBusy). */\n  let loginBusy = false;\n  const setLoginBusy = (on) => {\n    const ok = document.getElementById('adminOk');\n    const cancel = document.getElementById('adminCancel');\n    const userEl = document.getElementById('adminUser');\n    const pwEl = document.getElementById('adminPw');\n    [ok, cancel, userEl, pwEl].forEach(el => { if (el) el.disabled = !!on; });\n    /* v2.21-LOGIN-BUSY-FIX: the busy text goes on the submit button, NEVER\n       on #adminErr — that element is the login-failure signal (a non-empty\n       #adminErr means «the login failed»), so writing progress into it made\n       an in-flight login look failed (unified U2-U10 regressed in the\n       v2.21 battery). The label is saved/restored via dataset, so no label\n       is hardcoded. */\n    if (ok) {\n      if (on) { ok.dataset.busyPrev = ok.textContent; ok.textContent = 'در حال ورود…'; }\n      else if (ok.dataset.busyPrev !== undefined) { ok.textContent = ok.dataset.busyPrev; delete ok.dataset.busyPrev; }\n    }\n  };\n  const doSubmit = async () => {")
rep(T, "  document.getElementById('adminOk').onclick = submit;\n  document.getElementById('adminPw').addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });\n  const ssoBtn2 = document.getElementById('adminSsoBtn');",
       "  const submit = async () => {\n    if (loginBusy) return;\n    loginBusy = true; setLoginBusy(true);\n    try { await doSubmit(); } finally { loginBusy = false; setLoginBusy(false); }\n  };\n  document.getElementById('adminOk').onclick = submit;\n  document.getElementById('adminPw').addEventListener('keydown', ev => { if (ev.key === 'Enter') submit(); });\n  const ssoBtn2 = document.getElementById('adminSsoBtn');")

# ================= Template: always-live page (item 16) =================
# ---- 42. APP_VERSION const ----
rep(T, "const VIEW_TITLES = {",
       "/* v2.21-LIVE (item 16): the app version this page was built from — compared\n   with the server's appVersion in /api/health to offer a refresh when a\n   newer build is deployed. Bump with the version strings. */\nconst APP_VERSION = '2.21';\nconst VIEW_TITLES = {")
# ---- 43. update banner before the toast ----
rep(T, "<div id=\"toast\"></div>",
       "<div id=\"updateBanner\"><span class=\"ub-t\"></span><button class=\"btn btn-sm\" id=\"updateBannerBtn\" type=\"button\">تازه‌کردن صفحه</button></div><!-- v2.21-LIVE -->\n<div id=\"toast\"></div>")
# ---- 44. version check + poll ----
rep(T, "setInterval(() => { maybeDailyBackup(); }, 3600000);",
       "setInterval(() => { maybeDailyBackup(); }, 3600000);\n/* v2.21-LIVE (item 16): the page is always fresh — the server sends\n   no-store headers for app.html (main.go), and this poll notices when the\n   server serves a newer build, so no one ever needs to clear the browser\n   cache after an update. */\nasync function checkAppVersion(data) {\n  try {\n    const d = data || await (await fetch('/api/health', { cache: 'no-store' })).json();\n    if (!d || !d.appVersion) return;\n    const b = document.getElementById('updateBanner');\n    if (!b) return;\n    if (d.appVersion !== APP_VERSION) {\n      b.querySelector('.ub-t').textContent = 'نسخه تازه ' + d.appVersion + ' روی سرور آماده است — صفحه را تازه کنید تا نسخه تازه را بگیرید.';\n      b.classList.add('on');\n    } else { b.classList.remove('on'); }\n  } catch (e) {}\n}\nfunction pollAppVersion() { checkAppVersion(); setInterval(checkAppVersion, 60000); }\npollAppVersion();\ndocument.addEventListener('visibilitychange', () => { if (!document.hidden) checkAppVersion(); });\n(function () { const rb = document.getElementById('updateBannerBtn'); if (rb) rb.onclick = () => location.reload(); })();")

# ================= Packaging + battery wiring =================
# ---- 45. package_v221.py (from package_v220.py + v2.21 marker asserts) ----
def make_package_v221():
    src = pathlib.Path('package_v220.py').read_text(encoding='utf-8')
    assert 'v2.20' in src
    dst = src.replace('v2.20', 'v2.21').replace('package_v218.py', 'package_v221.py').replace("'§37'", "'§38'").replace('§37 yet', '§38 yet')
    anchor = "    assert 'افزودن کارشناس و راهبر' in html, 'built html lacks the v2.21 renamed add button'"
    assert dst.count(anchor) == 1, 'package v2.21 assert anchor'
    dst = dst.replace(anchor, anchor + "\n    # v2.21: web servers, SSL + contracts, resource-increase requests,\n    # setup projects (incl. role-sw creation), management panel, login\n    # busy state, always-live page.\n    assert 'serverKindFa' in html, 'built html lacks the v2.21 server kind helper'\n    assert 'webserver' in html, 'built html lacks the v2.21 webserver kind'\n    assert 'sslExpiry' in html, 'built html lacks the v2.21 SSL expiry field'\n    assert 'renderResourceRequests' in html, 'built html lacks the v2.21 resource requests'\n    assert 'canCreateSetupProject' in html, 'built html lacks the v2.21 setup-project gate'\n    assert 'view-settings' in html, 'built html lacks the v2.21 management panel view'\n    assert 'setLoginBusy' in html, 'built html lacks the v2.21 login busy state'\n    assert 'checkAppVersion' in html, 'built html lacks the v2.21 live-page version check'\n    assert 'updateBanner' in html, 'built html lacks the v2.21 update banner'", 1)
    out = pathlib.Path('package_v221.py')
    if out.exists():
        print('SKIP (already applied): package_v221.py exists')
        return
    out.write_text(dst, encoding='utf-8')
    print('OK: package_v221.py created')
make_package_v221()

# ---- 46. run-v221-only.sh (from run-v220-only.sh) ----
def make_run_v221_only():
    src = pathlib.Path('driver/run-v220-only.sh').read_text(encoding='utf-8')
    dst = src.replace('v220', 'v221').replace('V220', 'V221')
    out = pathlib.Path('driver/run-v221-only.sh')
    if out.exists():
        print('SKIP (already applied): driver/run-v221-only.sh exists')
        return
    out.write_text(dst, encoding='utf-8')
    print('OK: driver/run-v221-only.sh created')
make_run_v221_only()

# ---- 47. battery: run check-v221.js after check-v220.js ----
rep(RUN, '  TIMEOUT=1500 run_driver v220 check-v220.js "$DRIVER/profile-v220" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"',
       '  TIMEOUT=1500 run_driver v220 check-v220.js "$DRIVER/profile-v220" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"\n  # v2.21: web servers, SSL + contracts, resource requests, setup projects,\n  # management panel, login busy state, always-live page.\n  kill_server\n  setup_server\n  TIMEOUT=1500 run_driver v221 check-v221.js "$DRIVER/profile-v221" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"')

# ---- part 6: creator visibility for setup projects (driver v221 39/42) ----
# Root cause found by the v221 driver (real bug, not a driver artifact):
# a setup project created by role-sw never reached the server AND its
# creator could not see its card, because Mizito visibility is USER-id
# based (memberIds hold U-... ids, myUserId() resolves the operator by
# name) and no user record matches a placeholder/pilot roster name
# ('کارشناس نرم‌افزار ۱'): the whole-state POST merge dropped the project
# and inScopeProject returned false for its creator. Fix on both sides:
# (a) the server merge keeps a NEW project whose createdBy is the caller;
# (b) the client shows a setup project to its creator by name;
# (c) memberIds gets the creator's USER id (not the roster id).
# ---- 48. roles.go: CreatedBy on mizitoProject ----
rep(R, '\tKind      string   `json:"kind"` /* v2.21-SETUP: "general" or "setup" (server/system rollout) */',
       '\tKind      string   `json:"kind"` /* v2.21-SETUP: "general" or "setup" (server/system rollout) */\n\tCreatedBy string   `json:"createdBy"` /* v2.21-SETUP: creator roster name — the merge keeps a project the caller just created even when no matching user record exists */')
# ---- 49. roles.go: merge keeps a NEW project created by the caller ----
rep(R, """	for _, raw := range clientRows {
		p := parseMizitoProject(raw)
		if !mizitoProjectVisible(p, clientTasks, v, uid) {
			continue
		}""",
       """	for _, raw := range clientRows {
		p := parseMizitoProject(raw)
		if _, known := serverByID[p.ID]; !known && p.CreatedBy != "" && p.CreatedBy == v.operatorName {
			/* v2.21-SETUP: the caller just created this project — it is
			   theirs even when no matching user record exists (myUserId()
			   cannot resolve placeholder/pilot roster names), so the
			   member-based visibility would drop it. Only NEW projects:
			   an existing id keeps the visibility rules, so nobody can
			   rescue someone else's project by forging createdBy. The
			   permProjectsCreate gate below still enforces the kind
			   rules for it (new general by sw without the grant is
			   dropped, new setup passes). */
			out = append(out, raw)
			replaced[p.ID] = true
			continue
		}
		if !mizitoProjectVisible(p, clientTasks, v, uid) {
			continue
		}""")
# ---- 50. template: creator of a setup project always sees it ----
rep(T, "  if ((admin.roleId || '') === 'role-sw') return false;\n  return inScopeVals(p.units || []);",
       "  if (p.kind === 'setup' && p.createdBy && (p.createdBy === myRosterName() || p.createdBy === getActor())) return true; /* v2.21-SETUP: the creator of a setup project always sees it, even when no matching user record exists (myUserId() cannot resolve placeholder/pilot roster names) — admin has no .name field, the roster name comes from myRosterName() (getActor() covers a changed display name) */\n  if ((admin.roleId || '') === 'role-sw') return false;\n  return inScopeVals(p.units || []);")
# ---- 51. template: memberIds gets the creator's USER id, not roster id ----
rep(T, "      if (p.kind === 'setup' && admin.accountId && p.memberIds.indexOf(admin.accountId) < 0) p.memberIds.push(admin.accountId); /* v2.21-SETUP: the creator is a member so the project stays visible to them */",
       "      if (p.kind === 'setup') { const me = myUserId(); if (me && p.memberIds.indexOf(me) < 0) p.memberIds.push(me); } /* v2.21-SETUP: memberIds hold USER ids (U-…), not roster ids — add the creator's user id when it resolves; when it does not (no matching user record), the creator rule in inScopeProject still shows the project to its creator */")

# ---- part 7: card badge on the project board (driver v221 40/42) ----
# The part-4 badge rep landed on renderMzMonitor's title line only — the
# .mz-card board (renderMzProjects) has a different title line (with the
# <a> link), so the setup badge never showed on the board the driver
# checks. Add it there too. (The part-4 projectHist rep was also
# corrected to insert the final myUserId line: the part-6 rewrite of its
# result made the second patch run re-insert the old roster-id push line.)
# ---- 52. template: setup badge on renderMzProjects cards ----
rep(T, '    return \'<div class="mz-card" data-mzproject="\' + p.id + \'" title="نمایش وظیفه\u200cهای این پروژه"><div class="mz-t"><a href="javascript:void(0)" class="ticket-link" data-mzproject="\' + p.id + \'">\' + esc(p.name) + \'</a> <span class="meta">(\' + esc(p.code || \'\') + \')</span>\' + (p.status === \'archived\' ? \' <span class="srv-badge unknown">بایگانی\u200cشده</span>\' : \'\') + \'</div>\'',
       '    return \'<div class="mz-card" data-mzproject="\' + p.id + \'" title="نمایش وظیفه\u200cهای این پروژه"><div class="mz-t"><a href="javascript:void(0)" class="ticket-link" data-mzproject="\' + p.id + \'">\' + esc(p.name) + \'</a> <span class="meta">(\' + esc(p.code || \'\') + \')</span>\' + (p.status === \'archived\' ? \' <span class="srv-badge unknown">بایگانی\u200cشده</span>\' : \'\') + (p.kind === \'setup\' ? \' <span class="srv-badge unknown">راه\u200cاندازی سرور/سامانه</span>\' : \'\') + \'</div>\' /* v2.21-SETUP */')

print('--- part 7 done (board card badge) ---')

# ---- part 8: myRosterName() helper (driver v221 41/42) ----
# admin has no .name field (unlock() never sets this.name), so the
# part-6 creator rule and the resreq requester name silently read
# undefined. Resolve the roster name from admin.accountId instead.
# ---- 53. template: myRosterName() helper ----
rep(T, "function firstNetRosterId() { const roster = ((admin && admin.roster) || []).filter(r => r.roleId === 'role-net' && !r.disabled && operatorAvailable(r.id)); return roster.length ? roster[0].id : ''; }",
       "function firstNetRosterId() { const roster = ((admin && admin.roster) || []).filter(r => r.roleId === 'role-net' && !r.disabled && operatorAvailable(r.id)); return roster.length ? roster[0].id : ''; }\nfunction myRosterName() { const r = (admin && admin.accountId && admin.roster) ? admin.roster.find(x => x.id === admin.accountId) : null; return r ? r.name : ''; } /* v2.21-SETUP: admin has no .name field — resolve the operator's roster name from admin.accountId (same lookup as canCreateSetupProject) */")

print('--- part 8 done (myRosterName helper) ---')

print('--- part 6 done (setup creator visibility) ---')

print('--- v2.21 patch applied ---')
