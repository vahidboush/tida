#!/usr/bin/env python3
"""pwLen follow-up (Go notes §6.1): the client sends the rune count of every
new password it sets, so the server-side §18 minimum-length check (10 runes)
bites for client flows too. Also aligns the first-run setup dialog's local
check (was 6) with the server minimum (10), and fixes the stale «حداقل ۶
نویسه» label on the supervisor-change dialog (its check is already 10).
Applies to ~/workspace/kb-app/v2/work/template-v2.html only.
Each patch asserts its anchor occurs exactly once; aborts without writing
if any assert fails."""
import sys

P = '/home/hatch/workspace/kb-app/v2/work/template-v2.html'
t = open(P, encoding='utf-8').read()

def patch(name, old, new):
    n = t.count(old)
    assert n == 1, f'{name}: anchor occurs {n}x (want 1): {old[:90]!r}'
    globals()['t'] = t.replace(old, new)
    print(f'OK {name} x1')

# P1a. First-run setup: local check 6 -> 10 (else the server 400s the setup).
patch('setup local min 6->10',
      "if (pw.length < 6) { err.textContent = 'رمز باید حداقل ۶ نویسه باشد.'; return; }",
      "if (pw.length < 10) { err.textContent = 'رمز باید حداقل ۱۰ نویسه باشد.'; return; }")
# P1b. First-run setup POST: attest length.
patch('setup POST pwLen',
      "body: JSON.stringify({ sup: { salt, hash, recoveryHash: recHash } })",
      "body: JSON.stringify({ sup: { salt, hash, recoveryHash: recHash }, pwLen: [...pw].length })")
# P2. change-operator POST.
patch('change-operator POST pwLen',
      "body: JSON.stringify({ adminId, currentHash, salt: newSalt, hash: newHash })",
      "body: JSON.stringify({ adminId, currentHash, salt: newSalt, hash: newHash, pwLen: [...nw].length })")
# P3. supervisor change (site A).
patch('change A pwLen',
      "const body = { which: 'sup', salt: admin.sup.salt, hash };",
      "const body = { which: 'sup', salt: admin.sup.salt, hash, pwLen: [...nw].length };")
# P4. supervisor change + new recovery code (site B).
patch('change B pwLen',
      "const body = { which: 'sup', salt: admin.sup.salt, hash, recoveryHash: newRecHash };",
      "const body = { which: 'sup', salt: admin.sup.salt, hash, recoveryHash: newRecHash, pwLen: [...nw].length };")
# P5. roster/add: temp password is 12 chars (v2GenTempPassword), attest it.
patch('roster/add POST pwLen',
      "body: JSON.stringify({ token: admin.token, entry })",
      "body: JSON.stringify({ token: admin.token, entry, pwLen: [...tempPw].length })")
# P6. roster/reset: same temp password.
patch('roster/reset POST pwLen',
      "body: JSON.stringify({ token: admin.token, adminId: id, salt, hash })",
      "body: JSON.stringify({ token: admin.token, adminId: id, salt, hash, pwLen: [...tempPw].length })")
# P7. Stale label on the supervisor-change dialog (check already 10).
patch('change dialog label 6->10',
      "<label>رمز تازه سرپرست (حداقل ۶ نویسه)</label>",
      "<label>رمز تازه سرپرست (حداقل ۱۰ نویسه)</label>")

open(P, 'w', encoding='utf-8').write(t)
print(f'WROTE {P}')
