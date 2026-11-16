#!/usr/bin/env python3
# PATCH-V228-ACTOR-IDENTITY: the history/audit actor comes from the LOGGED-IN
# SESSION (full name from the personnel record linked by national ID / login
# username + national ID, «نام نام‌خانوادگی • کد ملی»), not from the free-text
# «نام راهبر» browser field. getActor() itself is unchanged and stays for
# display/comparison call sites (header, my-tasks heading, report own-row
# filtering, ticket message author, receipt signature, storage key).
P = 'work/template-v2.html'
t = open(P, encoding='utf-8').read()
def rep(old, new, n, tag):
    global t
    c = t.count(old)
    assert c == n, f'{tag}: expected {n}, found {c}: {old[:70]}'
    t = t.replace(old, new)

# historyActor() right after getActor()
rep("function getActor() { try { const a = (localStorage.getItem(KEY_ACTOR) || '').trim(); return a || 'راهبر'; } catch (e) { return 'راهبر'; } }",
    """function getActor() { try { const a = (localStorage.getItem(KEY_ACTOR) || '').trim(); return a || 'راهبر'; } catch (e) { return 'راهبر'; } }
// بازیگر تاریخچه از نشست ورود می‌آید، نه از فیلد متن آزاد «نام کاربر».
// The history/audit actor comes from the LOGGED-IN SESSION: the full name
// (from the personnel record linked by national ID / login username, per
// item 29) + national ID, «نام نام‌خانوادگی • کد ملی». Never fabricates a
// name or an ID: no linked record / no national ID (e.g. the standalone
// supervisor account) shows just the stored display name/username; older
// entries keep their stored text.
function historyActor() { /*v2.28-ACTOR-IDENTITY*/
  try {
    const nid = normNationalId(admin.username || '');
    if (nid && nid.length === 10) {
      const u = users.find(x => normNationalId(x.nationalId || '') === nid);
      if (u) return userFullName(u) + ' • ' + faNum(nid);
      /* v2.28-ACTOR-IDENTITY-FIX: an op view strips nationalIds
         (opView nationalID:false), so the record lookup above cannot work
         for a راهبر. admin.name is never set by unlock() — the display name
         lives on the roster entry (accountId) / ACTOR_KEY — so name + nid
         still holds from those. */
      const _re = (admin.accountId && (admin.roster || []).find(r => r.id === admin.accountId)) || null;
      const _nm = (_re && _re.name) || (getActor() !== 'راهبر' ? getActor() : null) || admin.name || null;
      if (_nm) return _nm + ' • ' + faNum(nid);
    }
    if (admin.name) return admin.name;
    if (admin.username) return admin.username;
  } catch (e) {}
  return getActor();
}""", 1, 'DEF')

# item transfer/stock history
rep("action: 'transfer', by: getActor(), note: note || ''",
    "action: 'transfer', by: historyActor(), note: note || ''", 1, 'H1')
rep("action: 'stock', by: getActor(), note: note || ''",
    "action: 'stock', by: historyActor(), note: note || ''", 1, 'H2')
# resource-request createdBy
rep("status: 'pending', createdBy: getActor()",
    "status: 'pending', createdBy: historyActor()", 1, 'H3')
# ticket history
rep("t.history.unshift({ ts: new Date().toISOString(), actor: getActor(), text });",
    "t.history.unshift({ ts: new Date().toISOString(), actor: historyActor(), text });", 1, 'H4')
# project/task history helpers
rep("function projectHist(p, text) { p.history = p.history || []; p.history.unshift({ ts: new Date().toISOString(), actor: getActor(), text: text });",
    "function projectHist(p, text) { p.history = p.history || []; p.history.unshift({ ts: new Date().toISOString(), actor: historyActor(), text: text });", 1, 'H5')
rep("function taskHist(t, text) { t.history = t.history || []; t.history.unshift({ ts: new Date().toISOString(), actor: getActor(), text: text });",
    "function taskHist(t, text) { t.history = t.history || []; t.history.unshift({ ts: new Date().toISOString(), actor: historyActor(), text: text });", 1, 'H6')
# project createdBy (setup)
rep("createdBy: getActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] }); /* v2.21-SETUP */",
    "createdBy: historyActor(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] }); /* v2.21-SETUP */", 1, 'H7')
# task createdBy
rep("priority: priority, labels: labels, checklist: checklist, status: status, createdBy: getActor(),",
    "priority: priority, labels: labels, checklist: checklist, status: status, createdBy: historyActor(),", 1, 'H8')
# task report actor
rep("actor: getActor(), text: text, replies: []",
    "actor: historyActor(), text: text, replies: []", 1, 'H9')
# report reply actor
rep("actor: getActor(), text: text });",
    "actor: historyActor(), text: text });", 1, 'H10')
# task-template createdBy
rep("createdBy: getActor(), createdAt: new Date().toISOString() });",
    "createdBy: historyActor(), createdAt: new Date().toISOString() });", 1, 'H11')
# project copy createdBy
rep("status: 'active', createdBy: getActor(),",
    "status: 'active', createdBy: historyActor(),", 1, 'H12')
# task copy createdBy
rep("status: 'todo', createdBy: getActor(),",
    "status: 'todo', createdBy: historyActor(),", 1, 'H13')
# deletedBy
rep("deletedBy: getActor(),",
    "deletedBy: historyActor(),", 1, 'H14')
# delivery receivedBy
rep("d.receivedBy = getActor();",
    "d.receivedBy = historyActor();", 1, 'H15')
# report generatedBy
rep("generatedBy: getActor(),",
    "generatedBy: historyActor(),", 1, 'H16')
# resource-request decidedBy (2 sites)
rep("r.decidedBy = getActor();",
    "r.decidedBy = historyActor();", 2, 'H17')
# item history (unshift)
rep("it.history.unshift({ at: new Date().toISOString(), action, by: getActor(), note: note || '' });",
    "it.history.unshift({ at: new Date().toISOString(), action, by: historyActor(), note: note || '' });", 1, 'H18')
# item transfer history (2 sites)
rep("action: 'transfer', by: getActor(), note: 'از «'",
    "action: 'transfer', by: historyActor(), note: 'از «'", 2, 'H19')
# import history
rep("action: 'import', by: getActor(), note: 'ایمپورت لیست دارایی'",
    "action: 'import', by: historyActor(), note: 'ایمپورت لیست دارایی'", 1, 'H20')
rep("action: 'import', by: getActor(), note: 'ایمپورت تحویل'",
    "action: 'import', by: historyActor(), note: 'ایمپورت تحویل'", 1, 'H21')
# the main history path: logChange
rep("actor: getActor(), role: getRole(), action, kind, target:",
    "actor: historyActor(), role: getRole(), action, kind, target:", 1, 'H22')
# setup-project visibility: a creator whose createdBy took the new format
# still sees their own project
rep("if (p.kind === 'setup' && p.createdBy && (p.createdBy === myRosterName() || p.createdBy === getActor())) return true;",
    "if (p.kind === 'setup' && p.createdBy && (p.createdBy === myRosterName() || p.createdBy === getActor() || p.createdBy === historyActor())) return true;", 1, 'H23')
# the settings field stays ONLY as the fallback when no session identity exists
rep("  <label>نام کاربر (در تاریخچه تغییرات نمایش داده می‌شود)</label>",
    "  <label>نام کاربر (فقط وقتی وارد نشده‌اید؛ وقتی وارد شده‌اید بازیگر تاریخچه از نشست ورود می‌آید)</label>", 1, 'H24')

open(P, 'w', encoding='utf-8').write(t)
print('PATCH-V228-ACTOR-IDENTITY OK')
