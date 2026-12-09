#!/usr/bin/env bash
# seed-bulk-ad.sh — idempotent AD test seed for the battery drivers.
# - Bulk users (v2.28-AD-BULK-IMPORT): staging/ldap-1389/bulk-users.ldif
#   (64 users: 0099888001..0099888060 valid + 4 excluded) — ldapadd only
#   if 0099888001 is absent.
# - Base entries (staging/ldap-1389/seed.ldif: base DN, OUs, svc-kb,
#   مسعود محمدیان, عبدالله تبریزی, احمد محمودی, تست ای‌دی 0099887721)
#   and the standalone AD test user (staging/ldap-1389/ad-test-user.ldif)
#   are added if absent.
# - Single-user resets (v2.28-AD-SEED-RESET / v2.29-AD-SEED-RESET): the
#   AD-transfer drivers move these users in slapd and slapd persists
#   across runs, so before every battery they are returned to canonical:
#   0099887721 -> OU=People, office «منطقه ۲»; مسعود محمدیان -> OU=People.
#   Both possible DNs (People / Region1) are deleted, then the canonical
#   entry is re-added. -o ldif-wrap=no keeps multi-line base64 DNs intact.
# Fails loud if slapd is not up. Safe to run repeatedly.
set -u
U="$(cd "$(dirname "$0")/.." && pwd)" # v2.76-CI-FIX: derive from script location (was hardcoded $HOME/workspace/kb-app/v2, gone on a fresh clone)
LDAP_DIR="$U/staging/ldap-1389"
HOST="ldap://127.0.0.1:1389"
BIND_DN="cn=admin,dc=shahrdari,dc=local"
BIND_PW="testadmin"
BASE_DN="dc=shahrdari,dc=local"

# v2.76-CI-FIX: RootDSE probe — the old probe searched under $BASE_DN, which
# returns 32 (No such object) on a fresh empty DB, so seeding could never start.
ldapsearch -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -b "" -s base "(objectClass=*)" dn >/dev/null 2>&1 \
  || { echo "FATAL: slapd is not reachable on $HOST (seed-bulk-ad.sh)"; exit 1; }

present() { # present <filter> — true if any entry matches
  ldapsearch -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -b "$BASE_DN" "$1" dn 2>/dev/null | grep -q '^dn:';
}

# ---- base entries + AD test user (add if absent) ----
if ! present "(uid=m.mhmdian)"; then
  ldapadd -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -c -f "$LDAP_DIR/seed.ldif" >/dev/null 2>&1 || true
fi
if ! present "(sAMAccountName=0099887721)"; then
  ldapadd -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -f "$LDAP_DIR/ad-test-user.ldif" >/dev/null 2>&1 || true
fi

# ---- bulk users (add only if the first one is absent) ----
if ! present "(sAMAccountName=0099888001)"; then
  ldapadd -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -c -f "$LDAP_DIR/bulk-users.ldif" >/dev/null 2>&1 \
    || { echo "FATAL: bulk AD seed failed"; exit 1; }
fi

# ---- purge stale unlock-test users (v3.84-AUDIT / V229-123) ----
# V228-118/V229-118 create a random '009989xxxx' AD user in the persistent
# test LDAP; leftovers accumulate and a repeated random suffix creates a
# duplicate sAMAccountName, which breaks the bulk-import select-all count
# (adBulkSel is keyed by sam, so n = imp - 1). The 009989 range is used
# only by those unlock tests, so purge it before every battery section.
# DNs hold Persian chars, so ldapsearch base64-encodes them (dn:: lines).
ldapsearch -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -b "$BASE_DN" "(sAMAccountName=009989*)" dn 2>/dev/null \
  | grep '^dn:: ' | sed 's/^dn:: //' | while read -r _b64; do
  _dn=$(printf '%s' "$_b64" | base64 -d 2>/dev/null)
  [ -n "$_dn" ] && ldapdelete -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" "$_dn" >/dev/null 2>&1 || true
done
ldapsearch -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -b "$BASE_DN" "(sAMAccountName=009989*)" dn 2>/dev/null \
  | grep '^dn: ' | sed 's/^dn: //' | while read -r _dn; do
  ldapdelete -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" "$_dn" >/dev/null 2>&1 || true
done

# ---- reset 0099887721 to canonical (OU=People, office منطقه ۲) ----
for _dn in "CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local" "CN=تست ای‌دی,OU=Region1,DC=shahrdari,DC=local"; do
  ldapdelete -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" "$_dn" >/dev/null 2>&1 || true
done
ldapadd -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -f "$LDAP_DIR/ad-test-user.ldif" >/dev/null 2>&1 \
  || { echo "FATAL: AD test user reset failed"; exit 1; }

# ---- reset مسعود محمدیان to canonical (OU=People) ----
_MHM_TMP=$(mktemp)
awk '/^dn: CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local$/,/^$/' "$LDAP_DIR/seed.ldif" > "$_MHM_TMP"
for _dn in "CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local" "CN=مسعود محمدیان,OU=Region1,DC=shahrdari,DC=local"; do
  ldapdelete -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" "$_dn" >/dev/null 2>&1 || true
done
ldapadd -x -H "$HOST" -D "$BIND_DN" -w "$BIND_PW" -o ldif-wrap=no -f "$_MHM_TMP" >/dev/null 2>&1 \
  || { echo "FATAL: مسعود محمدیان reset failed"; rm -f "$_MHM_TMP"; exit 1; }
rm -f "$_MHM_TMP"

# ---- verify ----
present "(sAMAccountName=0099888001)" || { echo "FATAL: bulk user 0099888001 missing after seed"; exit 1; }
present "(sAMAccountName=0099887721)" || { echo "FATAL: AD test user 0099887721 missing after seed"; exit 1; }
present "(uid=m.mhmdian)" || { echo "FATAL: مسعود محمدیان missing after seed"; exit 1; }
echo "seed-bulk-ad: OK (bulk + 0099887721 + m.mhmdian canonical)"
