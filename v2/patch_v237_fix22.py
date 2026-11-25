#!/usr/bin/env python3
"""v2.37 fix22 — v2.37-WB-LDAP-TRUTH: مرجع «unchanged» در write-back مقدار
فعلی LDAP باشد، نه رکورد سامانه.

ریشه V234-19 (باتری full12، فلیک: در full10/full11 و ایزوله v234 سبز بود):
ذخیره رکورد (store.save) و write-back دو POST هم‌زمان‌اند؛ اگر ذخیره زودتر
به سرور برسد، رکورد سرور از قبل مقدار تازه را دارد و چک قدیمیِ `rec[field]
== val` نوشتن در LDAP را با «unchanged» رد می‌کرد (توست
«AD: internalPhone:unchanged»، LDAP روی 2209 ماند). مرجع درستِ «تغییر
نکرده» فقط مقدار فعلی LDAP است.
Idempotent: هر rep با گارد مارکر محافظت می‌شود.
"""
import sys

MARKER = "v2.37-WB-LDAP-TRUTH"

OLD_FILTER = """\t// فیلدهای مجاز و عوض‌شده را جدا کن.
\tallowed := map[string]string{}
\tskipped := []string{}
\tfor field, val := range req.Fields {
\t\tdef, ok := adWritebackFieldDef(field)
\t\tif !ok || def.DisplayOnly {
\t\t\tskipped = append(skipped, field+":not-mapped")
\t\t\tcontinue
\t\t}
\t\tattr, ok := adWritebackAttrs[field]
\t\tif !ok {
\t\t\tskipped = append(skipped, field+":not-writable")
\t\t\tcontinue
\t\t}
\t\tif !view.full && !view.adFieldPerms[field] {
\t\t\tskipped = append(skipped, field+":perm-denied")
\t\t\tcontinue
\t\t}
\t\tcur, _ := rec[field].(string)
\t\tif cur == val {
\t\t\tskipped = append(skipped, field+":unchanged")
\t\t\tcontinue
\t\t}
\t\tallowed[field] = attr
\t}
\tif len(allowed) == 0 {
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": []string{}, "skipped": skipped})
\t\treturn
\t}
\tconn, err := s.adDialSecure(st)
\tif err != nil {
\t\tcode, msg, hint := adErrorFa(err)
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
\t\treturn
\t}
\tdefer conn.Close()
\tif _, err := ldap.ParseDN(dn); err != nil {
\t\twriteAdminErr(w, http.StatusBadRequest, "bad dn")
\t\treturn
\t}
"""

NEW_FILTER = """\t// فیلدهای مجاز را جدا کن (نگاشت + تیک ویرایش)؛ «تغییر نکرده» را با مقدار
\t// فعلی LDAP می‌سنجیم، نه با رکورد سامانه.
\t// v2.37-WB-LDAP-TRUTH (fix22): ذخیره رکورد و write-back دو POST هم‌زمان‌اند
\t// — اگر ذخیره زودتر برسد، رکورد سرور از قبل مقدار تازه را دارد و چک قدیمی
\t// روی رکورد، نوشتن در LDAP را با «unchanged» رد می‌کرد (فلیک V234-19 در
\t// باتری full12: توست «AD: internalPhone:unchanged»، LDAP روی 2209 ماند).
\t// مرجع درستِ «تغییر نکرده» فقط مقدار فعلی LDAP است.
\tskipped := []string{}
\tcandidates := map[string]string{}
\tfor field := range req.Fields {
\t\tdef, ok := adWritebackFieldDef(field)
\t\tif !ok || def.DisplayOnly {
\t\t\tskipped = append(skipped, field+":not-mapped")
\t\t\tcontinue
\t\t}
\t\tattr, ok := adWritebackAttrs[field]
\t\tif !ok {
\t\t\tskipped = append(skipped, field+":not-writable")
\t\t\tcontinue
\t\t}
\t\tif !view.full && !view.adFieldPerms[field] {
\t\t\tskipped = append(skipped, field+":perm-denied")
\t\t\tcontinue
\t\t}
\t\tcandidates[field] = attr
\t}
\tif len(candidates) == 0 {
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": []string{}, "skipped": skipped})
\t\treturn
\t}
\tconn, err := s.adDialSecure(st)
\tif err != nil {
\t\tcode, msg, hint := adErrorFa(err)
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": code, "error": msg, "messageFa": msg, "hintFa": hint})
\t\treturn
\t}
\tdefer conn.Close()
\t// مقدارهای فعلی LDAP برای کاندیدها؛ اگر کاربر در LDAP پیدا نشد، همه
\t// کاندیدها نوشته می‌شوند و خطا از Modify برمی‌گردد (رفتار قبلی).
\tlookupSAM, _ := rec["adSam"].(string)
\tif lookupSAM == "" {
\t\tlookupSAM = req.NationalID
\t}
\tldapCur := map[string]string{}
\tif lu, lerr := adLookupUserBySAM(conn, st.BaseDN, lookupSAM); lerr == nil && lu != nil {
\t\tldapCur = map[string]string{
\t\t\t"internalPhone": lu.Telephone, "email": lu.Mail, "mobile": lu.Mobile,
\t\t\t"ipPhone": lu.IpPhone, "employeeID": lu.EmployeeID, "displayName": lu.DisplayName,
\t\t\t"description": lu.Description, "userPrincipalName": lu.UPN,
\t\t\t"company": lu.Company, "division": lu.Division,
\t\t}
\t}
\tallowed := map[string]string{}
\tfor field, attr := range candidates {
\t\tif cur, ok := ldapCur[field]; ok && cur == req.Fields[field] {
\t\t\tskipped = append(skipped, field+":unchanged")
\t\t\tcontinue
\t\t}
\t\tallowed[field] = attr
\t}
\tif len(allowed) == 0 {
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "changed": []string{}, "skipped": skipped})
\t\treturn
\t}
\tif _, err := ldap.ParseDN(dn); err != nil {
\t\twriteAdminErr(w, http.StatusBadRequest, "bad dn")
\t\treturn
\t}
"""

NEW_TEST = """
// تست: رکورد سامانه جلوتر از LDAP است (ذخیره رکورد زودتر از write-back رسید —
// مسابقه V234-19 در باتری full12): مقدار تازه باید باز هم در LDAP نوشته شود،
// نه اینکه با «unchanged» رد شود. مرجع «تغییر نکرده» مقدار فعلی LDAP است.
// Test: the app record is ahead of LDAP (the record save landed before the
// write-back — the V234-19 race in battery full12): the new value must still
// be written to LDAP, not skipped as "unchanged". The unchanged reference is
// the current LDAP value.
func TestWritebackRaceRecordAhead(t *testing.T) {
\tif os.Getenv("AD_TEST_LDAP") != "1" {
\t\tt.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
\t}
\ts := adTestServer(t)
\tadPost(t, s, s.handleADSettings, map[string]any{
\t\t"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
\t\t"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
\t\t"password": adTestBindPW,
\t})
\tadUnlockForTest(t, s)
\tsam := "0099887721"
\tconn, err := s.adDialSecure(s.admin.AD)
\tif err != nil {
\t\tt.Fatalf("dial: %v", err)
\t}
\tdefer conn.Close()
\tu0, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
\tif err != nil || u0 == nil {
\t\tt.Fatalf("lookup: %v %+v", err, u0)
\t}
\torig := u0.Mobile
\tnewVal := "09120000999"
\tif orig == newVal {
\t\tnewVal = "09120000888"
\t}
\t// رکورد سامانه مقدار تازه را دارد؛ LDAP هنوز مقدار قدیمی را دارد.
\tadSeedUser(t, s, map[string]any{"id": "U-WB-RACE", "firstName": "تست", "lastName": "ای‌دی", "nationalId": sam, "adSam": sam, "adDn": "CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local", "mobile": newVal})
\trec := adPost(t, s, s.handleADWriteFields, map[string]any{"token": "test-sup-token", "nationalId": sam, "fields": map[string]string{"mobile": newVal}})
\tvar d map[string]any
\t_ = json.Unmarshal(rec.Body.Bytes(), &d)
\tif rec.Code != 200 || d["ok"] != true {
\t\tt.Fatalf("write-back: status %d body %s", rec.Code, rec.Body.String())
\t}
\tch, _ := d["changed"].([]any)
\tif len(ch) != 1 || ch[0].(string) != "mobile" {
\t\tt.Fatalf("changed=%v skipped=%v, want changed=[mobile]", ch, d["skipped"])
\t}
\tu2, err := adLookupUserBySAM(conn, s.admin.AD.BaseDN, sam)
\tif err != nil || u2 == nil || u2.Mobile != newVal {
\t\tt.Fatalf("AD mobile after write-back: %+v err=%v", u2, err)
\t}
\t// بازگردانی LDAP به مقدار قبلی.
\tmr := ldap.NewModifyRequest(u2.DN, nil)
\tif orig == "" {
\t\tmr.Delete("mobile", nil)
\t} else {
\t\tmr.Replace("mobile", []string{orig})
\t}
\tif err := conn.Modify(mr); err != nil {
\t\tt.Fatalf("restore mobile: %v", err)
\t}
}
"""


def rep(path, old, new, marker):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if marker in text:
        print("SKIP %s (marker %s present)" % (path, marker))
        return
    if old not in text:
        print("FAIL %s: anchor not found" % path)
        sys.exit(1)
    text = text.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print("OK %s" % path)


def main():
    rep("work/ad_writeback.go", OLD_FILTER, NEW_FILTER, MARKER)
    with open("work/ad_writeback_test.go", encoding="utf-8") as f:
        ttext = f.read()
    if "TestWritebackRaceRecordAhead" in ttext:
        print("SKIP work/ad_writeback_test.go (test present)")
    else:
        with open("work/ad_writeback_test.go", "a", encoding="utf-8") as f:
            f.write(NEW_TEST)
        print("OK work/ad_writeback_test.go (test appended)")


if __name__ == "__main__":
    main()
