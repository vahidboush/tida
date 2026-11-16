#!/usr/bin/env python3
# PATCH-V228-DELIV-ITEMS-GO: server-side mirror of netEqTypes for deliveryGroups.
def patch(path, reps):
    t = open(path, encoding='utf-8').read()
    for i, (old, new, n) in enumerate(reps, 1):
        c = t.count(old)
        assert c == n, f'{path} R{i}: expected {n}, found {c}: {old[:70]}'
        t = t.replace(old, new)
    open(path, 'w', encoding='utf-8').write(t)
    print(f'  {path}: {len(reps)} reps OK')
patch('work/main.go', [
 ("\tNetEqTypes       []json.RawMessage `json:\"netEqTypes\"`",
  "\tNetEqTypes       []json.RawMessage `json:\"netEqTypes\"`\n\tDeliveryGroups   []json.RawMessage `json:\"deliveryGroups\"`", 2),
 ("\t\tNetEqTypes:       []json.RawMessage{},",
  "\t\tNetEqTypes:       []json.RawMessage{},\n\t\tDeliveryGroups:   []json.RawMessage{},", 1),
 ("\tif st.NetEqTypes == nil {\n\t\tst.NetEqTypes = []json.RawMessage{}\n\t}",
  "\tif st.NetEqTypes == nil {\n\t\tst.NetEqTypes = []json.RawMessage{}\n\t}\n\tif st.DeliveryGroups == nil {\n\t\tst.DeliveryGroups = []json.RawMessage{}\n\t}", 1),
 ("\treq.NetEqTypes = orEmpty(req.NetEqTypes)",
  "\treq.NetEqTypes = orEmpty(req.NetEqTypes)\n\treq.DeliveryGroups = orEmpty(req.DeliveryGroups)", 1),
 ("\ts.state.NetEqTypes = req.NetEqTypes",
  "\ts.state.NetEqTypes = req.NetEqTypes\n\ts.state.DeliveryGroups = req.DeliveryGroups", 1),
])
patch('work/roles.go', [
 ("\t\tout.NetEqTypes = []json.RawMessage{}",
  "\t\tout.NetEqTypes = []json.RawMessage{}\n\t\tout.DeliveryGroups = []json.RawMessage{}", 1),
 ("\tif len(req.NetEqTypes) > 0 && !jsonValueEqual(rawListJSON(req.NetEqTypes), rawListJSON(st.NetEqTypes)) {\n\t\treturn \"netEqTypes\"\n\t}",
  "\tif len(req.NetEqTypes) > 0 && !jsonValueEqual(rawListJSON(req.NetEqTypes), rawListJSON(st.NetEqTypes)) {\n\t\treturn \"netEqTypes\"\n\t}\n\tif len(req.DeliveryGroups) > 0 && !jsonValueEqual(rawListJSON(req.DeliveryGroups), rawListJSON(st.DeliveryGroups)) {\n\t\treturn \"deliveryGroups\"\n\t}", 1),
 ("\t\treq.NetEqTypes = s.state.NetEqTypes",
  "\t\treq.NetEqTypes = s.state.NetEqTypes\n\t\treq.DeliveryGroups = s.state.DeliveryGroups", 2),
])
patch('work/store.go', [
 ("\t\t\"userStatuses\": st.UserStatuses, \"netEqTypes\": st.NetEqTypes, \"cannedReplies\": st.CannedReplies,",
  "\t\t\"userStatuses\": st.UserStatuses, \"netEqTypes\": st.NetEqTypes, \"deliveryGroups\": st.DeliveryGroups, \"cannedReplies\": st.CannedReplies,", 1),
 ("\tst.NetEqTypes = lists[\"netEqTypes\"]",
  "\tst.NetEqTypes = lists[\"netEqTypes\"]\n\tst.DeliveryGroups = lists[\"deliveryGroups\"]", 1),
])
print('PATCH-V228-DELIV-ITEMS-GO OK')
