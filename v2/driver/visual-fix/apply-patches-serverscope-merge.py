#!/usr/bin/env python3
"""Fix: mergeRoster drops serverScope when pulling the server roster.
- mergeRoster must carry sr.serverScope down to the local entry (both the
  known-entry branch and the new-entry branch).
- the equal-version equality projection must include serverScope, so a
  scope-only change on the server still triggers a merge.
Anchors are unique; the script asserts counts before writing."""
import sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
s = open(P, encoding='utf-8').read()
orig = s

# 1. known-entry branch: carry serverScope down
a1 = "          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;\n          return local;"
assert s.count(a1) == 1, 'a1 count=%d' % s.count(a1)
s = s.replace(a1, "          if (sr.mustChange !== undefined) local.mustChange = !!sr.mustChange;\n          if (Array.isArray(sr.serverScope)) local.serverScope = sr.serverScope; /*VISUAL-FIX-v2.1 (serverScope): roster pull must carry the scope down, else a fresh operator client never sees the supervisor-set scope */\n          return local;")

# 2. new-entry branch: include serverScope
a2 = "        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [] };"
assert s.count(a2) == 1, 'a2 count=%d' % s.count(a2)
s = s.replace(a2, "        return { id: sr.id, name: sr.name, mustChange: !!sr.mustChange, username: sr.username || sr.name, roleId: sr.roleId || 'role-op', scopes: Array.isArray(sr.scopes) ? sr.scopes : [], serverScope: Array.isArray(sr.serverScope) ? sr.serverScope : [] };")

# 3. equal-version projection: include serverScope on both sides
a3 = "}))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [] })))) {"
assert s.count(a3) == 1, 'a3 count=%d' % s.count(a3)
s = s.replace(a3, "}))) !== JSON.stringify(this.roster.map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] })))) {")
a4 = "JSON.stringify((st.roster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [] })))"
assert s.count(a4) == 1, 'a4 count=%d' % s.count(a4)
s = s.replace(a4, "JSON.stringify((st.roster || []).map(r => ({ id: r.id, name: r.name, mustChange: !!r.mustChange, username: r.username || '', roleId: r.roleId || '', scopes: r.scopes || [], serverScope: r.serverScope || [] })))")

assert s != orig
open(P, 'w', encoding='utf-8').write(s)
print('OK — SERVER-SCOPE-MERGE applied (4 replacements)')
