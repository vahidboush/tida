# patch_v236_fix11.py — v2.36: ریشه FAILهای V20/V21/V22 (پورتال) — پاک‌شدن کد ملی
# همه کاربران در ذخیره کامل (whole-state) با توکن سرپرست.
#
# ریشه (ثابت‌شده با مدرک، نه حدس):
# - بخش v2 لاگین مهمان (اصغر نجفی، role-guest) دارد (MZ16a/MZ16e). حالت مهمان
#   در GET /api/state کد ملی‌ها را strip می‌کند (filterStateForView) و
#   _applyState کلاینت users را wholesale جایگزین می‌کند (بدون گارد NID-KEEP
#   که فقط در مسیر record-pull یعنی v2ApplyRecordToGlobals هست) — پس users
#   محلی کلاینت همه کد ملی‌شان را از دست می‌دهند.
# - بعد از ورود دوباره سرپرست (MZ16b)، یک ذخیره مسیر whole-state می‌رود
#   (POST /api/state با توکن sup). mergeStatePostForView برای نمای کامل
#   (v.full) همان اول return می‌کرد و body را verbatim اعمال می‌کرد —
#   ۹۸ کاربر در یک ذخیره (۱۹:۵۷:۵۰، state save v23) با nationalId خالی
#   نوشته شدند؛ U-P001 هم ۱۹:۵۸:۲۴. بعدش ورود پورتال با کد ملی درست 401
#   می‌دهد (دقیقاً ۲ ردیف portal.login.failed در audit، صفر موفق) و V21/V22
#   هم آبشاری می‌خورند. دلیوری‌ها سالم ماندند چون whole-state آن‌ها را
#   ننوشت؛ مسیر /api/records از v2.9 (V27-52b/53) همین سوراخ را با
#   reinjectNationalIDsIfBlank بسته بود — ولی مسیر whole-state نه.
#
# رفع: re-injection کد ملی در mergeStatePostForView برای همه نما‌ها اجرا
# می‌شود (gated on the DATA, not the view — عین قانون مسیر records):
# خالی ورودی از روی کپی سرور برگردانده می‌شود؛ غیرخالی همیشه برنده است؛
# رکوردی که سرور نمی‌شناسد مقدار کلاینت را نگه می‌دارد. تحویل تازه با
# nationalId خالی هم از روی custodianId حل می‌شود (v2.13-SERVER-FIRST).
# بلاک قدیمی `if !v.nationalID` که همین کار را فقط برای غیرسرپرست می‌کرد
# حذف می‌شود (تکراری است؛ همان منطق حالا بالای تابع است).
#
# Idempotent: اجرای دوم صفر OK می‌دهد (SKIP وقتی مارکر/متن تازه هست).
import os
import sys

ROLES = '/home/hatch/workspace/kb-app/v2/work/roles.go'
TESTF = '/home/hatch/workspace/kb-app/v2/work/state_nid_v236_test.go'
MARKER = 'v2.36-NIDWHOLE'

t = open(ROLES, encoding='utf-8').read()
ok = 0

old_open = """// mergeStatePostForView rewrites a whole-state POST body from a filtered
// client so saving it cannot delete data the client never received.
// Call after the baseVersion check, before the body is applied. No-op
// for a full (supervisor-equivalent) view.
func (s *server) mergeStatePostForView(req *stateRequest, v roleView) {
\tif v.full {
\t\treturn
\t}"""
new_open = """// mergeStatePostForView rewrites a whole-state POST body from a filtered
// client so saving it cannot delete data the client never received.
// Call after the baseVersion check, before the body is applied. No-op
// for a full (supervisor-equivalent) view — EXCEPT the national-ID
// re-injection below, which runs for every view (v2.36-NIDWHOLE).
func (s *server) mergeStatePostForView(req *stateRequest, v roleView) {
\t// v2.36-NIDWHOLE (V20): بازگرداندن کد ملی خالی در ذخیره کامل، برای همه نقش‌ها.
\t// A supervisor client can carry ID-less user/delivery rows after a
\t// guest/operator session in the same browser profile: _applyState
\t// replaces users wholesale from the role-filtered /api/state, and the
\t// next whole-state save would store the stripped rows verbatim (this
\t// function used to return early for a full view, so nothing protected
\t// them — one such save blanked all 100 nationalIds and portal login
\t// 401'd for every user). Gated on the DATA, not the view — same rule
\t// as the /api/records path (v2.9 V27-52b/53): a blank incoming ID is
\t// restored from the server's copy; a non-empty one always wins;
\t// records the server has never seen keep the client's values.
\treq.Users = reinjectNationalIDs(req.Users, s.state.Users)
\treq.Deliveries = reinjectNationalIDs(req.Deliveries, s.state.Deliveries)
\t// v2.13-SERVER-FIRST (U26/G13): a NEW delivery with a blank NID and no
\t// server copy is resolved from its custodianId instead.
\tbyDelivID := map[string]bool{}
\tfor _, raw := range s.state.Deliveries {
\t\tbyDelivID[recordIDOf(raw)] = true
\t}
\tfor i, raw := range req.Deliveries {
\t\tif !byDelivID[recordIDOf(raw)] {
\t\t\treq.Deliveries[i] = resolveDeliveryNID(raw, s.state.Users)
\t\t}
\t}
\tif v.full {
\t\treturn
\t}"""
if new_open in t:
    print('SKIP (already applied): merge open + NIDWHOLE block')
else:
    if old_open not in t:
        print('FAIL: anchor not found: mergeStatePostForView opening')
        sys.exit(1)
    t = t.replace(old_open, new_open, 1)
    ok += 1
    print('OK: merge open + NIDWHOLE block')

old_nid_block = """\tif !v.nationalID {
\t\treq.Users = reinjectNationalIDs(req.Users, s.state.Users)
\t\treq.Deliveries = reinjectNationalIDs(req.Deliveries, s.state.Deliveries)
\t\t// v2.13-SERVER-FIRST (U26/G13): reinjectNationalIDs only restores
\t\t// NIDs for records the server already has — a NEW delivery from a
\t\t// non-supervisor client has a blank NID and no server copy, so
\t\t// resolve it from the custodianId instead.
\t\tbyDelivID := map[string]bool{}
\t\tfor _, raw := range s.state.Deliveries {
\t\t\tbyDelivID[recordIDOf(raw)] = true
\t\t}
\t\tfor i, raw := range req.Deliveries {
\t\t\tif !byDelivID[recordIDOf(raw)] {
\t\t\t\treq.Deliveries[i] = resolveDeliveryNID(raw, s.state.Users)
\t\t\t}
\t\t}
\t}
"""
new_nid_note = """\t// (v2.36-NIDWHOLE: the national-ID re-injection moved to the top of this
\t// function — it runs for every view now, not only for !v.nationalID.)
"""
if new_nid_note in t:
    print('SKIP (already applied): old !v.nationalID block removed')
else:
    if old_nid_block not in t:
        print('FAIL: anchor not found: old if !v.nationalID block')
        sys.exit(1)
    t = t.replace(old_nid_block, new_nid_note, 1)
    ok += 1
    print('OK: old !v.nationalID block removed')

open(ROLES, 'w', encoding='utf-8').write(t)
print('patch_v236_fix11 roles.go: %d applied' % ok)

# --- تست Go تازه: ذخیره کامل سرپرست با کد ملی خالی، کد ملی را پاک نمی‌کند ---
TEST_SRC = '''package main

// v2.36-NIDWHOLE tests (V20): a whole-state POST must never blank a national
// ID — the re-injection runs for every view, including a supervisor's,
// because a supervisor client can carry ID-less rows after a guest /
// operator session in the same browser profile (_applyState replaces users
// wholesale from the role-filtered /api/state).

import (
\t"encoding/json"
\t"testing"
)

// تست: ذخیره کامل سرپرست با کد ملی خالی، کد ملی سرور را پاک نمی‌کند.
// Test: a supervisor whole-state POST with blank nationalIds keeps the server's.
func TestWholeStateNIDReinjectSup(t *testing.T) {
\ts := newStoreServer(t)
\ts.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078","internalPhone":"2101"}`)}
\ts.state.Deliveries = []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`)}
\t// اکوی stripped: همان رکوردها با nationalId خالی (مثل کلاینت بعد از نشست مهمان).
\trec := postJSON(t, s, s.handleStatePost, map[string]any{
\t\t"baseVersion": 0, "token": "test-sup-token",
\t\t"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"","internalPhone":"2101"}`)},
\t\t"deliveries": []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":""}`)},
\t})
\tif rec.Code != 200 {
\t\tt.Fatalf("sup whole-state POST: %d %s", rec.Code, rec.Body.String())
\t}
\tvar u map[string]any
\tif err := json.Unmarshal(s.state.Users[0], &u); err != nil {
\t\tt.Fatalf("unmarshal user: %v", err)
\t}
\tif u["nationalId"] != "1389296078" {
\t\tt.Fatalf("user nationalId blanked by sup whole-state POST: %v", u["nationalId"])
\t}
\tvar d map[string]any
\tif err := json.Unmarshal(s.state.Deliveries[0], &d); err != nil {
\t\tt.Fatalf("unmarshal delivery: %v", err)
\t}
\tif d["nationalId"] != "1389296078" {
\t\tt.Fatalf("delivery nationalId blanked by sup whole-state POST: %v", d["nationalId"])
\t}
\t// تغییر عمدیِ غیرخالی هنوز اعمال می‌شود.
\trec = postJSON(t, s, s.handleStatePost, map[string]any{
\t\t"baseVersion": s.state.Version, "token": "test-sup-token",
\t\t"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1111111111","internalPhone":"2101"}`)},
\t\t"deliveries": []json.RawMessage{json.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`)},
\t})
\tif rec.Code != 200 {
\t\tt.Fatalf("second sup whole-state POST: %d %s", rec.Code, rec.Body.String())
\t}
\tif err := json.Unmarshal(s.state.Users[0], &u); err != nil {
\t\tt.Fatalf("unmarshal user: %v", err)
\t}
\tif u["nationalId"] != "1111111111" {
\t\tt.Fatalf("deliberate nationalId change not applied: %v", u["nationalId"])
\t}
\t// تحویل تازه با nationalId خالی از روی custodian حل می‌شود.
\trec = postJSON(t, s, s.handleStatePost, map[string]any{
\t\t"baseVersion": s.state.Version, "token": "test-sup-token",
\t\t"users":      []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1111111111","internalPhone":"2101"}`)},
\t\t"deliveries": []json.RawMessage{
\t\t\tjson.RawMessage(`{"id":"D-1","custodianId":"U-1","nationalId":"1389296078"}`),
\t\t\tjson.RawMessage(`{"id":"D-2","custodianId":"U-1","nationalId":""}`),
\t\t},
\t})
\tif rec.Code != 200 {
\t\tt.Fatalf("third sup whole-state POST: %d %s", rec.Code, rec.Body.String())
\t}
\tif len(s.state.Deliveries) != 2 {
\t\tt.Fatalf("new delivery lost: %d", len(s.state.Deliveries))
\t}
\tvar d2 map[string]any
\tfor _, raw := range s.state.Deliveries {
\t\tvar m map[string]any
\t\t_ = json.Unmarshal(raw, &m)
\t\tif m["id"] == "D-2" {
\t\t\td2 = m
\t\t}
\t}
\tif d2 == nil || d2["nationalId"] != "1111111111" {
\t\tt.Fatalf("new delivery NID not resolved from custodian: %v", d2)
\t}
}
'''
if os.path.exists(TESTF) and MARKER in open(TESTF, encoding='utf-8').read():
    print('SKIP (already applied): Go test file exists')
else:
    open(TESTF, 'w', encoding='utf-8').write(TEST_SRC)
    print('OK: Go test file written: ' + TESTF)
print('patch_v236_fix11 done')
