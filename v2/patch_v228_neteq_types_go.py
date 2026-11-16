#!/usr/bin/env python3
# PATCH-V228-NETEQ-TYPES-GO: server-side mirror of userStatuses for netEqTypes.
import sys
for P in ('work/main.go', 'work/roles.go', 'work/store.go'):
    pass
def patch(path, reps):
    t = open(path, encoding='utf-8').read()
    for i, (old, new, n) in enumerate(reps, 1):
        c = t.count(old)
        assert c == n, f'{path} R{i}: expected {n}, found {c}: {old[:70]}'
        t = t.replace(old, new)
    open(path, 'w', encoding='utf-8').write(t)
    print(f'  {path}: {len(reps)} reps OK')
patch('work/main.go', [
 # State + stateRequest structs (2x)
 ("\tUserStatuses     []json.RawMessage `json:\"userStatuses\"`",
  "\tUserStatuses     []json.RawMessage `json:\"userStatuses\"`\n\tNetEqTypes       []json.RawMessage `json:\"netEqTypes\"`", 2),
 # empty-state default
 ("\t\tUserStatuses:     []json.RawMessage{},",
  "\t\tUserStatuses:     []json.RawMessage{},\n\t\tNetEqTypes:       []json.RawMessage{},", 1),
 # nil guard
 ("\tif st.UserStatuses == nil {\n\t\tst.UserStatuses = []json.RawMessage{}\n\t}",
  "\tif st.UserStatuses == nil {\n\t\tst.UserStatuses = []json.RawMessage{}\n\t}\n\tif st.NetEqTypes == nil {\n\t\tst.NetEqTypes = []json.RawMessage{}\n\t}", 1),
 # orEmpty
 ("\treq.UserStatuses = orEmpty(req.UserStatuses)",
  "\treq.UserStatuses = orEmpty(req.UserStatuses)\n\treq.NetEqTypes = orEmpty(req.NetEqTypes)", 1),
 # assignment
 ("\ts.state.UserStatuses = req.UserStatuses",
  "\ts.state.UserStatuses = req.UserStatuses\n\ts.state.NetEqTypes = req.NetEqTypes", 1),
])
patch('work/roles.go', [
 # guest view
 ("\t\tout.UserStatuses = []json.RawMessage{}",
  "\t\tout.UserStatuses = []json.RawMessage{}\n\t\tout.NetEqTypes = []json.RawMessage{}", 1),
 # changed-collection detector
 ("\tif len(req.UserStatuses) > 0 && !jsonValueEqual(rawListJSON(req.UserStatuses), rawListJSON(st.UserStatuses)) {\n\t\treturn \"userStatuses\"\n\t}",
  "\tif len(req.UserStatuses) > 0 && !jsonValueEqual(rawListJSON(req.UserStatuses), rawListJSON(st.UserStatuses)) {\n\t\treturn \"userStatuses\"\n\t}\n\tif len(req.NetEqTypes) > 0 && !jsonValueEqual(rawListJSON(req.NetEqTypes), rawListJSON(st.NetEqTypes)) {\n\t\treturn \"netEqTypes\"\n\t}", 1),
 # supervisor-only sanitize (guest block + !v.full block, 2x)
 ("\t\treq.UserStatuses = s.state.UserStatuses",
  "\t\treq.UserStatuses = s.state.UserStatuses\n\t\treq.NetEqTypes = s.state.NetEqTypes", 2),
])
patch('work/store.go', [
 ("\t\t\"userStatuses\": st.UserStatuses, \"cannedReplies\": st.CannedReplies,",
  "\t\t\"userStatuses\": st.UserStatuses, \"netEqTypes\": st.NetEqTypes, \"cannedReplies\": st.CannedReplies,", 1),
 ("\tst.UserStatuses = lists[\"userStatuses\"]",
  "\tst.UserStatuses = lists[\"userStatuses\"]\n\tst.NetEqTypes = lists[\"netEqTypes\"]", 1),
])
print('PATCH-V228-NETEQ-TYPES-GO OK')
