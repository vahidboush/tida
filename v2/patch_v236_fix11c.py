# patch_v236_fix11c.py — تصحیح تست TestC2: مرحله ۵ حذف باید نسخه رکورد
# را بفرستد، نه نسخه وضعیت.
#
# دلیل: ذخیره whole-state برای ردیف‌های byte-identical نسخه رکورد (recVer)
# را عوض نمی‌کند (persistStateLocked نسخه را فقط وقتی بالا می‌برد که بایت‌ها
# عوض شده باشند) — پس بعد از مرحله ۴، نسخه وضعیت (۳) با نسخه رکورد U-1
# (۲) فرق می‌کند. تست قبلاً فقط به‌خاطر اثر جانبی re-marshal بی‌قید
# reinjectNationalIDs در بلاک قدیمی `if !v.nationalID` پاس می‌شد (marshal
# دوباره کلیدها را مرتب می‌کرد، بایت‌ها عوض می‌شدند و recVer بالا می‌رفت).
# جایگزین byte-preserving یعنی reinjectNationalIDsIfBlank این اثر جانبی را
# ندارد — و نباید هم داشته باشد (قانون v2.9). رفتار محصول درست است؛ تست
# نسخه اشتباه را می‌فرستاد. Idempotent: اجرای دوم صفر OK.
import sys

PATH = '/home/hatch/workspace/kb-app/v2/work/store_test.go'

old = """\t// 5. sup can still delete the user (no regression).
\trec = postJSON(t, s, s.handleRecordsPost, map[string]any{
\t\t"token":   "test-sup-token",
\t\t"records": []map[string]any{{"collection": "users", "id": "U-1", "deleted": true, "baseVersion": s.state.Version}},
\t})"""
new = """\t// 5. sup can still delete the user (no regression).
\t// NOTE (v2.36-NIDWHOLE): the delete carries the RECORD's version, not
\t// the state version — a whole-state POST leaves recVer untouched for
\t// byte-identical rows (persistStateLocked bumps it only when the bytes
\t// change), so the state version and the record version diverge after
\t// step 4. The old unconditional reinjectNationalIDs re-marshal used to
\t// bump recVer as a side effect; the byte-preserving IfBlank
\t// replacement does not (v2.9 rule).
\trec = postJSON(t, s, s.handleRecordsPost, map[string]any{
\t\t"token":   "test-sup-token",
\t\t"records": []map[string]any{{"collection": "users", "id": "U-1", "deleted": true, "baseVersion": s.recVer["users\\x00U-1"]}},
\t})"""

t = open(PATH, encoding='utf-8').read()
if new in t:
    print('SKIP (already applied): TestC2 step 5 record version')
else:
    if old not in t:
        print('FAIL: anchor not found: TestC2 step 5')
        sys.exit(1)
    t = t.replace(old, new, 1)
    open(PATH, 'w', encoding='utf-8').write(t)
    print('OK: TestC2 step 5 record version')
print('patch_v236_fix11c done')
