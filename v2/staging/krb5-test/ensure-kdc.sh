#!/usr/bin/env bash
# ensure-kdc.sh — idempotent test KDC (realm KB.TEST) for the v2.15 Kerberos
# SSO driver. Called from run-v2.sh setup_server on every battery run.
#
# Recreated 2026-11-26 (Stage 4 prep): the file was missing from the clone.
# Behaviour below is reconstructed ONLY from evidence in the repo:
#   - v2/docs/REPORT-fa.md § "سیم‌کشی باتری (run-v2.sh + staging/krb5-test/ensure-kdc.sh تازه)"
#     and the v215/v2.28 fix notes: idempotent; installs krb5-kdc if missing;
#     realm KB.TEST in /etc/krb5.conf; KDC DB created if missing; service
#     principals HTTP/127.0.0.1 + HTTP/localhost (random keys); test users
#     2222222222 / 3333333333 with password krb-test-215; keytab at
#     staging/krb5-test/kb.keytab; krb5kdc started if not running.
#   - KVNO self-heal (REPORT §v215 18/23 fix): if the keytab KVNO for
#     HTTP/127.0.0.1 does not match the principal's key vno, re-extract the
#     keytab. The vno is taken from the HTTP/127.0.0.1 entry ONLY (the old
#     bug took the smallest kvno across all entries and re-keyed every run).
#   - v2.28-KRB-SVC-NOPREAUTH: kdc.conf ships default_principal_flags =
#     +preauth, so both HTTP service principals get -requires_preauth on
#     every run (curl/Chromium canonicalise 127.0.0.1 to localhost, hence
#     the HTTP/localhost principal as well).
#   - Realm-block guard fix (REPORT §v223-run3): the guard must grep for
#     "KB.TEST = {" — grepping for bare "KB.TEST" matches the default_realm
#     line the script itself sets and the block is then never added.
#   - Master-key stash (REPORT §v215 17/6 fix): kdb5_util create -s writes
#     /etc/krb5kdc/.k5.KB.TEST, but the shipped kdc.conf sets
#     key_stash_file = /etc/krb5kdc/stash. This script copies whichever
#     stash file exists to the other location when one is missing, so the
#     daemon can always read the master key (the auto-copy was a known
#     missing patch in the old script). If the DB exists but NO stash file
#     exists, the DB is unopenable and is deleted + recreated.
#   - Master password: kdb5_util create -s prompts for one; this script
#     supplies a random one via -P (the daemon only ever reads the stashed
#     key, so the password is never needed again and is not stored).
#   - v2/driver/check-v215.js is the consumer: kinit 2222222222@KB.TEST /
#     3333333333@KB.TEST with password krb-test-215, curl --negotiate to
#     the test server started with -kerberos-keytab <this keytab>
#     -kerberos-realm KB.TEST.
#
# Idempotent: re-running when everything is up changes nothing (keytab is
# only re-extracted when its KVNO drifts from the principal).
set -u
STAGE="$(cd "$(dirname "$0")" && pwd)"
KEYTAB="$STAGE/kb.keytab"
REALM="KB.TEST"
TEST_PW="krb-test-215"

say() { printf '%s\n' "ensure-kdc: $*"; }
die() { say "FATAL: $*" >&2; exit 1; }

# ---------- 0. binaries (install if missing) ----------
need_install=0
for b in krb5kdc kdb5_util kadmin.local kinit klist; do
  command -v "$b" >/dev/null 2>&1 || { say "missing binary: $b"; need_install=1; }
done
if [ "$need_install" = 1 ]; then
  say "installing krb5-kdc krb5-admin-server krb5-user ..."
  echo "krb5-config krb5-config/default_realm string KB.TEST" | debconf-set-selections 2>/dev/null || true
  echo "krb5-config krb5-config/kerberos_servers string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
  echo "krb5-config krb5-config/admin_server string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
  DEBIAN_FRONTEND=noninteractive apt-get install -y krb5-kdc krb5-admin-server krb5-user \
    || die "apt install krb5 failed"
fi
for b in krb5kdc kdb5_util kadmin.local kinit; do
  command -v "$b" >/dev/null 2>&1 || die "binary still missing after install: $b"
done

# ---------- 1. /etc/krb5.conf: default_realm + realm block ----------
mkdir -p /etc/krb5kdc /var/lib/krb5kdc
if [ ! -f /etc/krb5.conf ]; then
  printf '[libdefaults]\n\tdefault_realm = KB.TEST\n\n[realms]\n\tKB.TEST = {\n\t\tkdc = 127.0.0.1\n\t\tadmin_server = 127.0.0.1\n\t}\n' > /etc/krb5.conf
  say "wrote minimal /etc/krb5.conf"
fi
if grep -q '^[[:space:]]*default_realm' /etc/krb5.conf; then
  sed -i 's/^[[:space:]]*default_realm.*/default_realm = KB.TEST/' /etc/krb5.conf
else
  sed -i 's/^\[libdefaults\]/[libdefaults]\n\tdefault_realm = KB.TEST/' /etc/krb5.conf
fi
if ! grep -q 'KB.TEST = {' /etc/krb5.conf; then
  if grep -q '^\[realms\]' /etc/krb5.conf; then
    sed -i 's/^\[realms\]/[realms]\n\tKB.TEST = {\n\t\tkdc = 127.0.0.1\n\t\tadmin_server = 127.0.0.1\n\t}/' /etc/krb5.conf
  else
    printf '\n[realms]\n\tKB.TEST = {\n\t\tkdc = 127.0.0.1\n\t\tadmin_server = 127.0.0.1\n\t}\n' >> /etc/krb5.conf
  fi
  say "added KB.TEST realm block to /etc/krb5.conf"
fi

# ---------- 2. KDC database (create if missing / unopenable) ----------
# kdb5_util create -s writes the stash to /etc/krb5kdc/.k5.KB.TEST on this
# build, while kdc.conf points the daemon at /etc/krb5kdc/stash — keep both.
sync_stash() {
  if [ -s /etc/krb5kdc/.k5.KB.TEST ] && [ ! -s /etc/krb5kdc/stash ]; then
    cp /etc/krb5kdc/.k5.KB.TEST /etc/krb5kdc/stash && say "stash copied to /etc/krb5kdc/stash"
  fi
  if [ -s /etc/krb5kdc/stash ] && [ ! -s /etc/krb5kdc/.k5.KB.TEST ]; then
    cp /etc/krb5kdc/stash /etc/krb5kdc/.k5.KB.TEST && say "stash copied to /etc/krb5kdc/.k5.KB.TEST"
  fi
}
if [ ! -f /var/lib/krb5kdc/principal ]; then
  say "creating KDC database for KB.TEST ..."
  MASTER_PW="$(head -c 24 /dev/urandom | base64 | tr -d '\n')"
  kdb5_util create -s -r KB.TEST -P "$MASTER_PW" || die "kdb5_util create failed"
  sync_stash
elif [ ! -s /etc/krb5kdc/.k5.KB.TEST ] && [ ! -s /etc/krb5kdc/stash ]; then
  say "KDC DB exists but no master-key stash — recreating DB ..."
  rm -f /var/lib/krb5kdc/principal /var/lib/krb5kdc/principal.kadm5 /var/lib/krb5kdc/principal.kadm5.lock /var/lib/krb5kdc/principal.ok
  MASTER_PW="$(head -c 24 /dev/urandom | base64 | tr -d '\n')"
  kdb5_util create -s -r KB.TEST -P "$MASTER_PW" || die "kdb5_util create failed"
  sync_stash
else
  sync_stash
fi

# ---------- 3. principals (create if missing) ----------
kadmin() { kadmin.local -q "$1"; }
# NOTE: kadmin.local -q exits 0 even when the subcommand fails, so test the
# output text, not the exit code.
princ_exists() { kadmin "getprinc $1" 2>&1 | grep -q "^Principal: $1$"; }
if ! princ_exists "HTTP/127.0.0.1@KB.TEST"; then
  kadmin "addprinc -randkey HTTP/127.0.0.1@KB.TEST" || die "addprinc HTTP/127.0.0.1 failed"
  say "principal created: HTTP/127.0.0.1"
fi
if ! princ_exists "HTTP/localhost@KB.TEST"; then
  kadmin "addprinc -randkey HTTP/localhost@KB.TEST" || die "addprinc HTTP/localhost failed"
  say "principal created: HTTP/localhost"
fi
for u in 2222222222 3333333333; do
  if ! princ_exists "$u@KB.TEST"; then
    kadmin "addprinc -pw $TEST_PW $u@KB.TEST" || die "addprinc $u failed"
    say "principal created: $u"
  fi
done
# v2.28-KRB-SVC-NOPREAUTH: service principals must not require pre-auth.
kadmin "modprinc -requires_preauth HTTP/127.0.0.1@KB.TEST" >/dev/null 2>&1 || true
kadmin "modprinc -requires_preauth HTTP/localhost@KB.TEST" >/dev/null 2>&1 || true

# ---------- 4. keytab (extract if missing or KVNO drifted) ----------
# Principal key vno (HTTP/127.0.0.1 entry only — see header).
PR_VNO="$(kadmin 'getprinc HTTP/127.0.0.1@KB.TEST' 2>/dev/null | grep -m1 'Key: vno' | sed 's/.*vno \([0-9]*\).*/\1/')"
KT_VNO="$(klist -k "$KEYTAB" 2>/dev/null | awk '$2 == "HTTP/127.0.0.1@KB.TEST" {print $1; exit}')"
if [ -z "$PR_VNO" ]; then die "cannot read principal vno for HTTP/127.0.0.1"; fi
if [ ! -f "$KEYTAB" ] || [ "$KT_VNO" != "$PR_VNO" ]; then
  say "keytab missing or KVNO drift (keytab=$KT_VNO principal=$PR_VNO) — re-extracting ..."
  rm -f "$KEYTAB"
  kadmin "ktadd -k $KEYTAB HTTP/127.0.0.1@KB.TEST" || die "ktadd HTTP/127.0.0.1 failed"
  kadmin "ktadd -k $KEYTAB HTTP/localhost@KB.TEST" || die "ktadd HTTP/localhost failed"
  say "keytab written: $KEYTAB"
else
  say "keytab OK (KVNO $KT_VNO matches principal)"
fi

# ---------- 5. daemon ----------
kdc_up() {
  if command -v ss >/dev/null 2>&1; then ss -tln 2>/dev/null | grep -q ':88 '
  else (exec 3<>/dev/tcp/127.0.0.1/88) 2>/dev/null
  fi
}
if ! kdc_up; then
  say "starting krb5kdc ..."
  /usr/sbin/krb5kdc 9>&- || die "krb5kdc failed to start"
  for _ in $(seq 1 10); do kdc_up && break; sleep 1; done
  kdc_up || die "krb5kdc not listening on :88 after start"
fi
say "KDC up: realm KB.TEST on :88, keytab $KEYTAB"
exit 0
