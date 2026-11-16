#!/usr/bin/env bash
# ensure-kdc.sh — v2.15: make sure the test MIT KDC (realm KB.TEST) is up
# with the test principals and the service keytab the v215 driver needs.
# Idempotent: safe to run on every battery setup_server call.
#   Realm KB.TEST, KDC on 127.0.0.1:88 (test only — nothing to do with the
#   organisation's real AD; the real-AD acceptance is still open, see §32).
#   Service principals HTTP/127.0.0.1 AND HTTP/localhost, test users
#   2222222222 / 3333333333 (10-digit national-ID SAMs, password
#   krb-test-215), keytab at staging/krb5-test/kb.keytab.
#   v2.28-KRB-LOCALHOST: curl/Chromium canonicalise 127.0.0.1 to
#   "localhost" for the SPN (gss_init_sec_context requests
#   HTTP/localhost@KB.TEST), so the KDC must have that principal and the
#   keytab must hold its key — otherwise every service ticket fails with
#   "Server HTTP/localhost@KB.TEST not found in Kerberos database" and
#   the SPNEGO middleware answers plain-text 401 "Unauthorised." (all
#   v215 ticket checks fail). The pre-reboot KDC DB had it; the post-
#   reboot recreate (11:15, 16 Nov 2026) only made HTTP/127.0.0.1.
set -u
KTDIR="/home/hatch/workspace/kb-app/v2/staging/krb5-test"
KEYTAB="$KTDIR/kb.keytab"
MASTER_PW="kb-master-test-215"
USER_PW="krb-test-215"

# Packages (no-op when already installed).
if ! command -v kdb5_util >/dev/null 2>&1 || ! command -v kadmin.local >/dev/null 2>&1; then
  echo "krb5-config krb5-config/default_realm string KB.TEST" | debconf-set-selections 2>/dev/null || true
  echo "krb5-config krb5-config/kerberos_servers string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
  echo "krb5-config krb5-config/admin_server string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q krb5-kdc krb5-admin-server krb5-user >/dev/null 2>&1 || true
fi

# /etc/krb5.conf must know the test realm.
# v2.19: a VM restart wipes /etc back to defaults, so default_realm
# reverts to ATHENA.MIT.EDU — krb5kdc then cannot initialise any realm
# and every v215 check fails. Force default_realm = KB.TEST here (the
# realm block below alone is not enough: the daemon starts in the
# default realm).
python3 - <<'PY'
import re
p = '/etc/krb5.conf'
t = open(p).read()
if re.search(r'default_realm\s*=\s*KB\.TEST', t):
    print('krb5.conf: default_realm already KB.TEST')
else:
    t2, n = re.subn(r'default_realm\s*=.*', '\tdefault_realm = KB.TEST', t, count=1)
    if n == 0:
        t2 = t.replace('[libdefaults]\n', '[libdefaults]\n\tdefault_realm = KB.TEST\n', 1) if '[libdefaults]' in t else t + '\n[libdefaults]\n\tdefault_realm = KB.TEST\n'
    open(p, 'w').write(t2)
    print('krb5.conf: default_realm forced to KB.TEST')
PY
if ! grep -q "KB.TEST = {" /etc/krb5.conf 2>/dev/null; then
  # NOTE (v2.23): the guard must match the realm BLOCK, not the bare string
  # "KB.TEST" — default_realm is forced to KB.TEST just above, so a bare
  # grep always matches and the block is never added on a fresh system
  # (kinit then fails with "Cannot find KDC for realm"). That is what
  # broke all 8 Kerberos checks in the first v2.23 battery run.
  python3 - <<'PY'
import re
p = '/etc/krb5.conf'
t = open(p).read()
block = "\tKB.TEST = {\n\t\tkdc = 127.0.0.1\n\t\tadmin_server = 127.0.0.1\n\t}\n"
if '[realms]' in t:
    t = t.replace('[realms]\n', '[realms]\n' + block, 1)
else:
    t += '\n[realms]\n' + block
open(p, 'w').write(t)
print('krb5.conf: KB.TEST realm added')
PY
fi

# KDC database (created once; the master password is test-only).
if [ ! -f /var/lib/krb5kdc/principal ]; then
  mkdir -p /var/lib/krb5kdc
  kdb5_util create -s -r KB.TEST -P "$MASTER_PW" >/dev/null 2>&1 || true
fi

# v2.28-KRB-STASH: `kdb5_util create -s` writes the master-key stash as
# /etc/krb5kdc/.k5.KB.TEST, but krb5kdc reads /etc/krb5kdc/stash — after a
# VM restart (which wipes /etc) the DB is recreated but the daemon cannot
# start without the copy (proven 16 Nov 2026: manual cp fixed restart 11).
# Copy on every run when the source exists, so a post-restart recreate
# self-heals instead of breaking v215 again.
mkdir -p /etc/krb5kdc
if [ -f /etc/krb5kdc/.k5.KB.TEST ]; then
  cp -f /etc/krb5kdc/.k5.KB.TEST /etc/krb5kdc/stash
fi

# Principals (created once each).
PRINCS=$(kadmin.local -q "listprincs" 2>/dev/null || true)
for pr in "HTTP/127.0.0.1" "HTTP/localhost" "2222222222" "3333333333"; do
  if ! echo "$PRINCS" | grep -q "^${pr}@KB.TEST$"; then
    if [ "$pr" = "HTTP/127.0.0.1" ] || [ "$pr" = "HTTP/localhost" ]; then
      kadmin.local -q "addprinc -randkey $pr" >/dev/null 2>&1 || true
    else
      kadmin.local -q "addprinc -pw $USER_PW $pr" >/dev/null 2>&1 || true
    fi
    echo "kdc: principal $pr created"
  fi
done

# v2.28-KRB-SVC-NOPREAUTH: service principals must NOT require preauth.
# kdc.conf sets default_principal_flags = +preauth, so a freshly created
# HTTP/* principal inherits REQUIRES_PRE_AUTH — and MIT's KDC then refuses
# every TGS request for it ("NO PREAUTH: authtime 0", even for a freshly
# preauthenticated TGT), so curl/Chromium SPNEGO never gets a service
# ticket and the server answers bare 401 "Unauthorised." (all v215 ticket
# checks fail). User principals KEEP the flag (kinit preauthenticates);
# only the two HTTP service principals are cleared, on every run, so a
# post-reboot DB recreate self-heals instead of breaking v215 again.
# (Proven 16 Nov 2026: clearing the flag turned curl --negotiate from
# "Unauthorised." into a validated ticket + kerberos_failed JSON.)
kadmin.local -q "modprinc -requires_preauth HTTP/127.0.0.1" >/dev/null 2>&1 || true
kadmin.local -q "modprinc -requires_preauth HTTP/localhost" >/dev/null 2>&1 || true

# Keytab for the service principal.
mkdir -p "$KTDIR"
if [ ! -s "$KEYTAB" ]; then
  kadmin.local -q "ktadd -k $KEYTAB HTTP/127.0.0.1" >/dev/null 2>&1 || true
  kadmin.local -q "ktadd -k $KEYTAB HTTP/localhost" >/dev/null 2>&1 || true
fi
# v2.18: the KDC database lives in /var (wiped on a VM restart) while the
# keytab lives in the workspace (survives) — a recreated KDC means new
# keys and a STALE keytab, which breaks every ticket-based test (v215:
# negotiate 401s, auto-login never lands). Re-extract whenever the
# keytab KVNO disagrees with the principal's current key vno, so a
# post-restart battery self-heals instead of failing v215 spuriously.
CUR_VNO=$(kadmin.local -q "getprinc HTTP/127.0.0.1" 2>/dev/null | grep -o "Key: vno [0-9]*" | head -1 | grep -o "[0-9]*$")
KT_VNO=$(klist -k "$KEYTAB" 2>/dev/null | awk '$2 == "HTTP/127.0.0.1@KB.TEST" {print $1}' | head -1) # v2.28-KRB-KVNO-FIX: only the 127.0.0.1 entry, not min over all principals
KT_HAS_LOCALHOST=$(klist -k "$KEYTAB" 2>/dev/null | grep -c "HTTP/localhost@KB.TEST" || true)
if [ -z "$KT_VNO" ] || [ -z "$CUR_VNO" ] || [ "$KT_VNO" != "$CUR_VNO" ] || [ "$KT_HAS_LOCALHOST" = "0" ]; then
  rm -f "$KEYTAB"
  kadmin.local -q "ktadd -k $KEYTAB HTTP/127.0.0.1" >/dev/null 2>&1 || true
  kadmin.local -q "ktadd -k $KEYTAB HTTP/localhost" >/dev/null 2>&1 || true
  echo "kdc: keytab re-extracted (kvno $CUR_VNO)"
fi

# KDC daemon (restart-safe: only start when not listening).
if ! pgrep -x krb5kdc >/dev/null 2>&1; then
  /usr/sbin/krb5kdc
  sleep 1
fi
if pgrep -x krb5kdc >/dev/null 2>&1; then
  echo "kdc: running (KB.TEST)"
else
  echo "kdc: FAILED to start" >&2
  exit 1
fi
