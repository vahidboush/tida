# patch_v236_fix11b.py — تصحیح fix11: در ذخیره کامل باید نسخه DATA-gated
# (reinjectNationalIDsIfBlank) استفاده شود، نه reinjectNationalIDs.
#
# دلیل: reinjectNationalIDsOne کد ملی ورودی را بی‌قیدوشرط با کپی سرور
# جایگزین می‌کند (برای نمای غیرسرپرست درست است — کلاینت آنجا هیچ‌وقت کد
# واقعی را ندارد). اگر برای نمای کامل هم همان صدا زده شود، تغییر عمدی
# غیرخالی سرپرست برگردانده می‌شود — تست Go همین را گرفت
# («deliberate nationalId change not applied»). نسخه IfBlank فقط وقتی
# ورودی خالی است پر می‌کند و غیرخالی همیشه برنده است (عین مسیر
# /api/records، v2.9 V27-52b/53). Idempotent: اجرای دوم صفر OK.
import sys

ROLES = '/home/hatch/workspace/kb-app/v2/work/roles.go'

old = """\treq.Users = reinjectNationalIDs(req.Users, s.state.Users)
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
"""
new = """\t// DATA-gated (v2.36-NIDWHOLE-2): only a blank incoming ID is restored —
\t// a non-empty one always wins, so a deliberate supervisor edit still
\t// applies. (The unconditional reinjectNationalIDs would revert such
\t// edits; the IfBlank twin is the /api/records rule, v2.9 V27-52b/53.)
\tbyUserID := map[string]json.RawMessage{}
\tfor _, raw := range s.state.Users {
\t\tbyUserID[recordIDOf(raw)] = raw
\t}
\tbyDelivID := map[string]json.RawMessage{}
\tfor _, raw := range s.state.Deliveries {
\t\tbyDelivID[recordIDOf(raw)] = raw
\t}
\tfor i, raw := range req.Users {
\t\tif srv, ok := byUserID[recordIDOf(raw)]; ok {
\t\t\treq.Users[i] = reinjectNationalIDsIfBlank(raw, srv)
\t\t}
\t}
\tfor i, raw := range req.Deliveries {
\t\tif srv, ok := byDelivID[recordIDOf(raw)]; ok {
\t\t\treq.Deliveries[i] = reinjectNationalIDsIfBlank(raw, srv)
\t\t}
\t}
\t// v2.13-SERVER-FIRST (U26/G13): a NEW delivery with a blank NID and no
\t// server copy is resolved from its custodianId instead.
\tfor i, raw := range req.Deliveries {
\t\tif _, ok := byDelivID[recordIDOf(raw)]; !ok {
\t\t\treq.Deliveries[i] = resolveDeliveryNID(raw, s.state.Users)
\t\t}
\t}
"""

t = open(ROLES, encoding='utf-8').read()
if new in t:
    print('SKIP (already applied): NIDWHOLE IfBlank loop')
else:
    if old not in t:
        print('FAIL: anchor not found: unconditional reinject block')
        sys.exit(1)
    t = t.replace(old, new, 1)
    open(ROLES, 'w', encoding='utf-8').write(t)
    print('OK: NIDWHOLE IfBlank loop')
print('patch_v236_fix11b done')
