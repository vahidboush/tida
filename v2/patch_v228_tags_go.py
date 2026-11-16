#!/usr/bin/env python3
# PATCH-V228-TAGS-GO: server-side mirror of deliveryGroups for assetTags.
def patch(path, reps):
    t = open(path, encoding='utf-8').read()
    for i, (old, new, n) in enumerate(reps, 1):
        c = t.count(old)
        assert c == n, f'{path} R{i}: expected {n}, found {c}: {old[:70]}'
        t = t.replace(old, new)
    open(path, 'w', encoding='utf-8').write(t)
    print(f'  {path}: {len(reps)} reps OK')
patch('work/main.go', [
 ("\tDeliveryGroups   []json.RawMessage `json:\"deliveryGroups\"`",
  "\tDeliveryGroups   []json.RawMessage `json:\"deliveryGroups\"`\n\tAssetTags        []json.RawMessage `json:\"assetTags\"`", 2),
 ("\t\tDeliveryGroups:   []json.RawMessage{},",
  "\t\tDeliveryGroups:   []json.RawMessage{},\n\t\tAssetTags:        []json.RawMessage{},", 1),
 ("\tif st.DeliveryGroups == nil {\n\t\tst.DeliveryGroups = []json.RawMessage{}\n\t}",
  "\tif st.DeliveryGroups == nil {\n\t\tst.DeliveryGroups = []json.RawMessage{}\n\t}\n\tif st.AssetTags == nil {\n\t\tst.AssetTags = []json.RawMessage{}\n\t}", 1),
 ("\treq.DeliveryGroups = orEmpty(req.DeliveryGroups)",
  "\treq.DeliveryGroups = orEmpty(req.DeliveryGroups)\n\treq.AssetTags = orEmpty(req.AssetTags)", 1),
 ("\ts.state.DeliveryGroups = req.DeliveryGroups",
  "\ts.state.DeliveryGroups = req.DeliveryGroups\n\ts.state.AssetTags = req.AssetTags", 1),
])
patch('work/roles.go', [
 ("\t\tout.DeliveryGroups = []json.RawMessage{}",
  "\t\tout.DeliveryGroups = []json.RawMessage{}\n\t\tout.AssetTags = []json.RawMessage{}", 1),
 ("\tif len(req.DeliveryGroups) > 0 && !jsonValueEqual(rawListJSON(req.DeliveryGroups), rawListJSON(st.DeliveryGroups)) {\n\t\treturn \"deliveryGroups\"\n\t}",
  "\tif len(req.DeliveryGroups) > 0 && !jsonValueEqual(rawListJSON(req.DeliveryGroups), rawListJSON(st.DeliveryGroups)) {\n\t\treturn \"deliveryGroups\"\n\t}\n\tif len(req.AssetTags) > 0 && !jsonValueEqual(rawListJSON(req.AssetTags), rawListJSON(st.AssetTags)) {\n\t\treturn \"assetTags\"\n\t}", 1),
 ("\t\treq.DeliveryGroups = s.state.DeliveryGroups",
  "\t\treq.DeliveryGroups = s.state.DeliveryGroups\n\t\treq.AssetTags = s.state.AssetTags", 2),
])
patch('work/store.go', [
 ("\t\t\"userStatuses\": st.UserStatuses, \"netEqTypes\": st.NetEqTypes, \"deliveryGroups\": st.DeliveryGroups, \"cannedReplies\": st.CannedReplies,",
  "\t\t\"userStatuses\": st.UserStatuses, \"netEqTypes\": st.NetEqTypes, \"deliveryGroups\": st.DeliveryGroups, \"assetTags\": st.AssetTags, \"cannedReplies\": st.CannedReplies,", 1),
 ("\tst.DeliveryGroups = lists[\"deliveryGroups\"]",
  "\tst.DeliveryGroups = lists[\"deliveryGroups\"]\n\tst.AssetTags = lists[\"assetTags\"]", 1),
])
print('PATCH-V228-TAGS-GO OK')
