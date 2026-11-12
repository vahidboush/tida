#!/usr/bin/env python3
# apply_patch_v23_client1.py — v2.3 (Mizito) client wiring: collections,
# sync, titles, menu, nav, search, trash. Fail-loud anchors.
import pathlib

WORK = pathlib.Path(__file__).parent
TPL = WORK / 'template-v2.html'
V2JS = WORK / 'v2-client.js'

def rep(path, old, new, n=1):
    s = path.read_text(encoding='utf-8')
    c = s.count(old)
    assert c == n, f'{path.name}: anchor count {c} (want {n}): {old[:110]!r}'
    path.write_text(s.replace(old, new), encoding='utf-8')
    print(f'  ok [{path.name}]: {old[:70]!r}')

# ---- 1. storage keys ----
rep(TPL, "const KEY_TKT = 'kb-tickets-v3';",
    "const KEY_TKT = 'kb-tickets-v3';\nconst KEY_PRJ = 'kb-projects-v3'; /*v2.3: Mizito*/\nconst KEY_TSK = 'kb-tasks-v3'; /*v2.3: Mizito*/")

# ---- 2. collections ----
rep(TPL,
    "let tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket);\nlet servers = loadColl(KEY_SRVS, __SERVERS_DATA__).map(normalizeServer);\nlet netEquip = loadColl(KEY_NETEQ, __NETEQ_DATA__).map(normalizeNetEq); /* item 11 */",
    "let tickets = loadColl(KEY_TKT, __TICKETS_DATA__).map(normalizeTicket);\nlet servers = loadColl(KEY_SRVS, __SERVERS_DATA__).map(normalizeServer);\nlet netEquip = loadColl(KEY_NETEQ, __NETEQ_DATA__).map(normalizeNetEq); /* item 11 */\nlet projects = loadColl(KEY_PRJ, __PROJECTS_DATA__).map(normalizeProject); /*v2.3: Mizito*/\nlet tasks = loadColl(KEY_TSK, __TASKS_DATA__).map(normalizeTask); /*v2.3: Mizito*/")

# ---- 3. normalize functions (after normalizeTicket, before normalizeServer) ----
rep(TPL,
    "  t.followUpOf = t.followUpOf || '';\n  return t;\n}\nfunction normalizeServer(s) {",
    """  t.followUpOf = t.followUpOf || '';
  return t;
}
/*v2.3: Mizito — project/task records */
function normalizeProject(p) {
  if (!p || typeof p !== 'object') return p;
  p.id = p.id || ('PJT' + Date.now().toString(36) + Math.floor(Math.random() * 1000));
  p.code = p.code || '';
  p.name = p.name || '';
  p.desc = p.desc || '';
  p.memberIds = Array.isArray(p.memberIds) ? p.memberIds.filter(x => typeof x === 'string' && x) : [];
  p.units = Array.isArray(p.units) ? p.units.filter(x => typeof x === 'string' && x) : [];
  p.status = p.status === 'archived' ? 'archived' : 'active';
  p.createdBy = p.createdBy || '';
  p.createdAt = p.createdAt || new Date().toISOString();
  p.updatedAt = p.updatedAt || p.createdAt;
  p.archivedAt = p.archivedAt || '';
  p.history = Array.isArray(p.history) ? p.history : [];
  return p;
}
function normalizeTask(t) {
  if (!t || typeof t !== 'object') return t;
  t.id = t.id || ('TSK' + Date.now().toString(36) + Math.floor(Math.random() * 1000));
  t.code = t.code || '';
  t.projectId = t.projectId || '';
  t.title = t.title || '';
  t.desc = t.desc || '';
  t.assigneeId = t.assigneeId || '';
  t.due = t.due || '';
  t.priority = ['low', 'medium', 'high', 'urgent'].indexOf(t.priority) >= 0 ? t.priority : 'medium';
  t.labels = Array.isArray(t.labels) ? t.labels.filter(x => typeof x === 'string' && x) : [];
  t.checklist = Array.isArray(t.checklist) ? t.checklist.filter(x => x && typeof x === 'object').map(x => ({ text: x.text || '', done: !!x.done })) : [];
  t.status = ['todo', 'doing', 'done'].indexOf(t.status) >= 0 ? t.status : 'todo';
  t.createdBy = t.createdBy || '';
  t.createdAt = t.createdAt || new Date().toISOString();
  t.updatedAt = t.updatedAt || t.createdAt;
  t.history = Array.isArray(t.history) ? t.history : [];
  return t;
}
function normalizeServer(s) {""")

# ---- 4. V2_COLLS + V2_REC_COLLS (template inlined copy AND v2-client.js) ----
for path in (TPL, V2JS):
    rep(path,
        "  tickets:        { get: function () { return tickets; },        set: function (v) { tickets = v; } },",
        "  tickets:        { get: function () { return tickets; },        set: function (v) { tickets = v; } },\n  projects:       { get: function () { return projects; },       set: function (v) { projects = v; } }, /*v2.3: Mizito*/\n  tasks:          { get: function () { return tasks; },          set: function (v) { tasks = v; } }, /*v2.3: Mizito*/")
    rep(path,
        "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash'];",
        "var V2_REC_COLLS = ['entries','lessons','deliveries','users','tickets','projects','tasks','servers','netEquip','posts','roles','ticketCategories','cannedReplies','loginLog','accessReviews','trash']; /*v2.3: Mizito — projects before tasks: a new project applies first, then its tasks*/")

# ---- 5. _applyState ----
rep(TPL,
    """    if (Array.isArray(st.tickets)) {
      if (st.tickets.length) tickets = st.tickets.map(normalizeTicket);
      else if (st.cleared && st.cleared.tickets && (!_seenClr.tickets || st.cleared.tickets > _seenClr.tickets)) tickets = [];
    }""",
    """    if (Array.isArray(st.tickets)) {
      if (st.tickets.length) tickets = st.tickets.map(normalizeTicket);
      else if (st.cleared && st.cleared.tickets && (!_seenClr.tickets || st.cleared.tickets > _seenClr.tickets)) tickets = [];
    }
    if (Array.isArray(st.projects)) { /*v2.3: Mizito — same SYNC-FIX-v1 rule */
      if (st.projects.length) projects = st.projects.map(normalizeProject);
      else if (st.cleared && st.cleared.projects && (!_seenClr.projects || st.cleared.projects > _seenClr.projects)) projects = [];
    }
    if (Array.isArray(st.tasks)) { /*v2.3: Mizito */
      if (st.tasks.length) tasks = st.tasks.map(normalizeTask);
      else if (st.cleared && st.cleared.tasks && (!_seenClr.tasks || st.cleared.tasks > _seenClr.tasks)) tasks = [];
    }""")

# ---- 6. _persistLocal (small collections: no IDB guard, like posts) ----
rep(TPL,
    "      localStorage.setItem(KEY_PST, JSON.stringify(posts));",
    "      localStorage.setItem(KEY_PST, JSON.stringify(posts));\n      localStorage.setItem(KEY_PRJ, JSON.stringify(projects)); /*v2.3: Mizito*/\n      localStorage.setItem(KEY_TSK, JSON.stringify(tasks)); /*v2.3: Mizito*/")

# ---- 7. whole-state POST bodies + 409 stash (3 sites, same tail) ----
rep(TPL,
    "cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash }",
    "cleared: clearedAt, tickets, servers, netEquip, posts, roles, ticketCategories: ticketCats, accessTypes: ACCESS_CATALOG, userStatuses: USER_STATUSES, cannedReplies, loginLog, accessReviews, trash, projects, tasks } /*v2.3: Mizito*/", n=3)

# ---- 8. dumpData (backup JSON) ----
rep(TPL,
    "deliveries, users, tickets, servers, netEquip, posts, roles,",
    "deliveries, users, tickets, servers, netEquip, projects, tasks, posts, roles,")

# ---- 9. JSON import ----
rep(TPL,
    '    _imp.netEquip = _impColl(Array.isArray(d) ? [] : (d.netEquip || []), netEquip, x => x.id, normalizeNetEq, "تجهیز شبکه");',
    '''    _imp.netEquip = _impColl(Array.isArray(d) ? [] : (d.netEquip || []), netEquip, x => x.id, normalizeNetEq, "تجهیز شبکه");
    _imp.projects = _impColl(Array.isArray(d) ? [] : (d.projects || []), projects, x => x.id, normalizeProject, "پروژه"); /*v2.3: Mizito*/
    _imp.tasks = _impColl(Array.isArray(d) ? [] : (d.tasks || []), tasks, x => x.id, normalizeTask, "وظیفه"); /*v2.3: Mizito*/''')
rep(TPL,
    '"ورود JSON: " + faNum(_impN) + " رکورد یکپارچه (تیکت/سرور/تجهیز شبکه/پست/نقش/دسته/پاسخ آماده/بررسی/سطل)"',
    '"ورود JSON: " + faNum(_impN) + " رکورد یکپارچه (پروژه/وظیفه/تیکت/سرور/تجهیز شبکه/پست/نقش/دسته/پاسخ آماده/بررسی/سطل)"')

# ---- 10. titles / showView / renderAll / route ----
rep(TPL, "  tickets: ['تیکت‌ها', 'خانه / تیکت‌ها'],",
    "  tickets: ['تیکت‌ها', 'خانه / تیکت‌ها'],\n  mizito: ['میزیتو', 'خانه / میزیتو'], /*v2.3: Mizito*/")
rep(TPL, "  if (v === 'tickets') renderTickets(); /*UNIFIED-v1 */",
    "  if (v === 'tickets') renderTickets(); /*UNIFIED-v1 */\n  if (v === 'mizito') renderMizito(); /*v2.3: Mizito*/")
rep(TPL, "  else if (view === 'tickets') renderTickets();",
    "  else if (view === 'tickets') renderTickets();\n  else if (view === 'mizito') renderMizito(); /*v2.3: Mizito*/")
rep(TPL, "  else if (h === '#tickets') showView('tickets');",
    "  else if (h === '#tickets') showView('tickets');\n  else if (h === '#mizito') showView('mizito'); /*v2.3: Mizito*/")

# ---- 11. menu item under users ----
rep(TPL,
    """<span class="lbl">دسترسی کاربران</span></button></li>""",
    """<span class="lbl">دسترسی کاربران</span></button></li>
    <li><button data-view="mizito"><span class="ic"><svg class="icn" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg></span><span class="lbl">میزیتو</span> <span class="notif-badge" id="mizitoBadge" style="display:none"></span></button></li>""")

# ---- 12. version labels ----
rep(TPL, '<div class="side-ver">v2 • شبکه‌ای</div>', '<div class="side-ver">v2.3 • شبکه‌ای</div>')
rep(TPL, '— v2 • <span id="footStats">', '— v2.3 • <span id="footStats">')

# ---- 13. global search (local) ----
rep(TPL,
    "  const out = { users: [], deliveries: [], tickets: [], servers: [], neteq: [] };",
    "  const out = { users: [], deliveries: [], tickets: [], servers: [], neteq: [], projects: [], tasks: [] }; /*v2.3: Mizito*/")
rep(TPL,
    """  netEquip.filter(e => inScopeNetEq(e)).forEach(e => {
    if (has(e.name) || has(e.type) || has(e.serial) || has(e.assetNo) || has(e.location)) out.neteq.push(e);
  });""",
    """  netEquip.filter(e => inScopeNetEq(e)).forEach(e => {
    if (has(e.name) || has(e.type) || has(e.serial) || has(e.assetNo) || has(e.location)) out.neteq.push(e);
  });
  projects.filter(p => inScopeProject(p)).forEach(p => { /*v2.3: Mizito */
    if (has(p.name) || has(p.desc) || has(p.code)) out.projects.push(p);
  });
  tasks.filter(t => inScopeTask(t)).forEach(t => { /*v2.3: Mizito */
    if (has(t.title) || has(t.desc) || has(t.code)) out.tasks.push(t);
  });""")
rep(TPL,
    """    + grp('تجهیزات شبکه', res.neteq, e => '<button type="button" class="gs-row" data-go="neteq" data-id="' + e.id + '"><b>' + esc(faNum(e.name)) + '</b> <span class="meta">' + (e.serial ? esc(e.serial) : esc(faNum(e.assetNo || ''))) + '</span></button>', 'netequip', 'netEqQ')""",
    """    + grp('تجهیزات شبکه', res.neteq, e => '<button type="button" class="gs-row" data-go="neteq" data-id="' + e.id + '"><b>' + esc(faNum(e.name)) + '</b> <span class="meta">' + (e.serial ? esc(e.serial) : esc(faNum(e.assetNo || ''))) + '</span></button>', 'netequip', 'netEqQ')
    + grp('پروژه‌ها', res.projects, p => '<button type="button" class="gs-row" data-go="project" data-id="' + p.id + '"><b>' + esc(p.name) + '</b> <span class="meta">' + esc((p.units || []).join('، ') || 'همه واحدها') + '</span></button>', 'mizito', 'mzQ')
    + grp('وظیفه‌ها', res.tasks, t => '<button type="button" class="gs-row" data-go="task" data-id="' + t.id + '"><b>' + esc(t.title) + '</b> <span class="meta">' + esc((projectById(t.projectId) || {}).name || '') + ' • ' + MZ_TASK_STATUS_FA[t.status] + '</span></button>', 'mizito', 'mzQ')""")
rep(TPL,
    """    else if (go === 'neteq') { showView('netequip'); setTimeout(() => openNetEqForm(id), 60); }""",
    """    else if (go === 'neteq') { showView('netequip'); setTimeout(() => openNetEqForm(id), 60); }
    else if (go === 'project') { showView('mizito'); setTimeout(() => { mzProjectFilter = id; renderMizito(); }, 60); } /*v2.3: Mizito*/
    else if (go === 'task') { showView('mizito'); setTimeout(() => openTaskDetail(id), 60); } /*v2.3: Mizito*/""")

# ---- 14. trash: kinds + restore ----
rep(TPL,
    "const TRASH_KIND_FA = { delivery: 'تحویل', user: 'کاربر', ticket: 'تیکت', server: 'سرور/سامانه', neteq: 'تجهیز شبکه', entry: 'پرسش', lesson: 'آموزش', roster: 'راهبر' };",
    "const TRASH_KIND_FA = { delivery: 'تحویل', user: 'کاربر', ticket: 'تیکت', server: 'سرور/سامانه', neteq: 'تجهیز شبکه', entry: 'پرسش', lesson: 'آموزش', roster: 'راهبر', project: 'پروژه', task: 'وظیفه' }; /*v2.3: Mizito*/")
rep(TPL,
    "  else if (item.kind === 'ticket' && !clash(tickets, 'id', d.id)) { tickets.push(normalizeTicket(d)); ok = true; label = 'تیکت'; }",
    "  else if (item.kind === 'ticket' && !clash(tickets, 'id', d.id)) { tickets.push(normalizeTicket(d)); ok = true; label = 'تیکت'; }\n  else if (item.kind === 'project' && !clash(projects, 'id', d.id)) { projects.push(normalizeProject(d)); ok = true; label = 'پروژه'; } /*v2.3: Mizito*/\n  else if (item.kind === 'task' && !clash(tasks, 'id', d.id)) { tasks.push(normalizeTask(d)); ok = true; label = 'وظیفه'; } /*v2.3: Mizito*/")

print('client patch part 1 done')
