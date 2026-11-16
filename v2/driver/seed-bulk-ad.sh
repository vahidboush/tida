#!/bin/bash
# seed-bulk-ad.sh — v2.28-AD-BULK-IMPORT: seeds the 64 bulk-import test users
# (staging/ldap-1389/bulk-users.ldif) into the test slapd, idempotently.
# Requires slapd up on ldap://127.0.0.1:1389 and ldapadd/ldapsearch in PATH.
# Called from driver/run-one.sh and run-v2.sh setup_server (after slapd is up).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LDIF="$ROOT/staging/ldap-1389/bulk-users.ldif"
BIND_DN="cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local"
BIND_PW="SvcPass123!"
LDAP="ldap://127.0.0.1:1389"
if ! ldapsearch -x -H "$LDAP" -b "dc=shahrdari,dc=local" -D "$BIND_DN" -w "$BIND_PW" "(sAMAccountName=0099888001)" dn 2>/dev/null | grep -q "^dn:"; then
  echo "seeding bulk AD users from bulk-users.ldif ..."
  ldapadd -x -H "$LDAP" -D "$BIND_DN" -w "$BIND_PW" -c -f "$LDIF" 2>&1 | tail -3
else
  echo "bulk AD users already present, skipping"
fi
# Reset the single-user AD test account (0099887721) to its canonical
# state (ad-test-user.ldif: OU=People, office «منطقه ۲»). V228-64 moves
# this user in AD (new OU/Office) and slapd persists across runs, so
# without a reset the next run's V228-58 lookup returns the moved values
# and V228-64 has nothing to move. The DN is base64 in ldapsearch output
# (non-ASCII), so decode it before deleting.
RAW=$(ldapsearch -x -LLL -H "$LDAP" -b "dc=shahrdari,dc=local" -D "$BIND_DN" -w "$BIND_PW" "(sAMAccountName=0099887721)" dn 2>/dev/null | grep "^dn:" | head -1)
if [ -n "$RAW" ]; then
  if [[ "$RAW" == dn::* ]]; then CUR_DN=$(echo "${RAW#dn:: }" | base64 -d 2>/dev/null); else CUR_DN="${RAW#dn: }"; fi
  if [ -n "$CUR_DN" ]; then
    echo "resetting AD test user 0099887721 (was $CUR_DN)"
    ldapdelete -x -H "$LDAP" -D "$BIND_DN" -w "$BIND_PW" "$CUR_DN" 2>&1 | tail -1
  fi
fi
ldapadd -x -H "$LDAP" -D "$BIND_DN" -w "$BIND_PW" -f "$ROOT/staging/ldap-1389/ad-test-user.ldif" 2>&1 | tail -1
# Verify the canonical state: DN under OU=People, office «منطقه ۲».
ldapsearch -x -LLL -H "$LDAP" -b "dc=shahrdari,dc=local" -D "$BIND_DN" -w "$BIND_PW" "(sAMAccountName=0099887721)" dn physicalDeliveryOfficeName 2>/dev/null | grep -E "^dn:"
# v2.29-AD-SEED-RESET: TestADWire moves CN=مسعود محمدیان (uid m.mhmdian)
# to OU=Region1 and resets its password; its cleanup moves it back, but a
# mid-test failure leaves it moved, and the next run fails at the step-3
# read (No Such Object) + SSO (wrong password) + the mgmt batch. Reset it
# to the canonical seed.ldif state here, like 0099887721 above.
# (-o ldif-wrap=no keeps the base64 DN on one line; without it the folded
# DN decodes to garbage.)
RAW2=$(ldapsearch -x -LLL -o ldif-wrap=no -H "$LDAP" -b "dc=shahrdari,dc=local" -D "$BIND_DN" -w "$BIND_PW" "(uid=m.mhmdian)" dn 2>/dev/null | grep "^dn:" | head -1)
if [ -n "$RAW2" ]; then
  if [[ "$RAW2" == dn::* ]]; then CUR2=$(echo "${RAW2#dn:: }" | base64 -d 2>/dev/null); else CUR2="${RAW2#dn: }"; fi
  if [ -n "$CUR2" ]; then
    echo "resetting AD test user m.mhmdian (was $CUR2)"
    ldapdelete -x -H "$LDAP" -D "$BIND_DN" -w "$BIND_PW" "$CUR2" 2>&1 | tail -1
  fi
fi
awk '/^dn: CN=مسعود محمدیان/,/^$/' "$ROOT/staging/ldap-1389/seed.ldif" > /tmp/mhmdian-seed.ldif
ldapadd -x -H "$LDAP" -D "$BIND_DN" -w "$BIND_PW" -f /tmp/mhmdian-seed.ldif 2>&1 | tail -1
# Verify: (sAMAccountName=00998880*) matches 63 of the 64 (all but the
# non-numeric SAM) — the gate is the 60 valid users, so >= 60 is enough.
COUNT=$(ldapsearch -x -H "$LDAP" -b "dc=shahrdari,dc=local" -D "$BIND_DN" -w "$BIND_PW" "(sAMAccountName=00998880*)" dn 2>/dev/null | grep -c "^dn:")
echo "bulk AD users present: $COUNT"
if [ "$COUNT" -lt 60 ]; then
  echo "FATAL: bulk AD seed incomplete ($COUNT < 60)" >&2
  exit 1
fi
