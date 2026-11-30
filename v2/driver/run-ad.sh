#!/usr/bin/env bash
# UNIFIED-v1 AD end-to-end runner: Go server + Electron app + local slapd.
# Verifies the LDAP directory itself (ldapsearch + bind as the user) and
# restores the test entry afterwards so the directory stays reusable.
set -u
U="$HOME/workspace/kb-app/unified-v1"
NET="$U/driver/net-ad"
SRVDIR="$NET/server-dir"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
PORT=3222
# v2.74-AUDIT: this script is RETIRED in this repo — unified-v1/work and
# driver/check-ad.js are not tracked here (only unified-v1/ldap-test is),
# so the build + Electron AD run below cannot work. AD end-to-end coverage
# now lives in the v2 battery (seed-bulk-ad.sh + the check-v2xx AD
# sections). Fail fast with a clear message instead of dying obscurely
# at `cd $U/work`. NOTE for any future revival: a fresh server dir must
# seed admin.json directly — /api/admin/setup rejects hash-only pushes
# (v2.73-HASH-ONLY) and the pilot sup password '1234' cannot attest the
# 10-rune minimum (see v2/run-v2.sh setup_server for the pattern).
if [ ! -d "$U/work" ] || [ ! -f "$U/driver/check-ad.js" ]; then
  echo "RUN-AD RETIRED: $U/work and/or $U/driver/check-ad.js are not in this repo — AD E2E is covered by the v2 battery (bash v2/run-v2.sh all)"
  exit 2
fi
SERVER_URL="http://127.0.0.1:$PORT"
export DISPLAY=:99
export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go"
mkdir -p "$NET" "$SRVDIR"
echo "== build Go server (module mode, vendored) =="
(cd "$U/work" && go build -mod=vendor -o "$NET/kb-server-linux" .) || exit 1
echo "== fresh server dir (no admin.json: the app seeds state, then syncWithServer pushes the pilot sup hash via /api/admin/setup) =="
rm -f "$SRVDIR/kb-data.json" "$SRVDIR/admin.json" "$SRVDIR/kb-server-linux"
# Fresh Electron profile every run: a previous run's localStorage (e.g. an
# adDn moved to OU=Region1 by AD9) would override the pilot seed while the
# LDAP directory was cleaned back to OU=People, and AD7 would read a stale DN.
rm -rf "$NET/profile-ad" 
pkill -f "[k]b-server-linux -port $PORT" 2>/dev/null || true
sleep 1
if ss -tlnp 2>/dev/null | grep -q ":$PORT "; then echo "PORT $PORT STILL BUSY — abort"; exit 1; fi
echo "== check test slapd is up =="
ldapsearch -x -H ldap://127.0.0.1:1389 -D "cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local" -w SvcPass123! -b "dc=shahrdari,dc=local" "(uid=m.mhmdian)" dn >/dev/null 2>&1 || { echo "SLAPD NOT UP — start ldap-test first"; exit 1; }
echo "== start Go server (fresh dir, port $PORT) =="
cp "$NET/kb-server-linux" "$SRVDIR/kb-server-linux"
(cd "$SRVDIR" && ./kb-server-linux -port "$PORT" > "$NET/ad-server.log" 2>&1 & echo $! > "$NET/ad-server.pid")
for i in $(seq 1 20); do
  if curl -s -o /dev/null "$SERVER_URL/api/health"; then echo "server up"; break; fi
  sleep 0.5
  [ "$i" = 20 ] && { echo "SERVER FAILED TO START"; cat "$NET/ad-server.log"; exit 1; }
done
echo "health: $(curl -s "$SERVER_URL/api/health")"
echo "== Electron AD driver =="
W=1914 H=1020 PROFILE="$NET/profile-ad" HTML="file:///home/hatch/workspace/kb-app/unified-v1/work/built-test.html" OUT="$NET" SERVER="$SERVER_URL" \
  timeout 280 "$ELECTRON" "$U/driver/check-ad.js" --no-sandbox > "$NET/ad-run.log" 2>&1
echo "   electron exit=$?"
grep -E "^PASS|^FAIL|AD-DONE|DRIVER-ERROR|CONSOLE-ERROR" "$NET/ad-run.log" | tail -20
fail=0
[ -f "$NET/ad-results.json" ] || fail=1
python3 - "$NET/ad-results.json" << 'PY' || fail=1
import json, sys
d = json.load(open(sys.argv[1]))
print("AD driver:", d["passes"], "passes,", d["failures"], "failures,", d["consoleErrors"], "consoleErrors")
for name, t in d["tests"].items():
    if not t["ok"]:
        print("  FAILED:", name, "::", t["extra"])
sys.exit(1 if d["failures"] else 0)
PY
# ---- independent LDAP verification (outside the app) ----
TEMP=$(python3 -c "import json; print(json.load(open('$NET/ad-results.json')).get('tempPassword',''))" 2>/dev/null)
MOVED_DN="CN=مسعود محمدیان,OU=Region1,DC=shahrdari,DC=local"
echo "== LDAP verification: entry under OU=Region1 =="
if ldapsearch -x -H ldap://127.0.0.1:1389 -D "cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local" -w SvcPass123! -b "OU=Region1,DC=shahrdari,DC=local" "(uid=m.mhmdian)" dn physicalDeliveryOfficeName 2>&1 | grep -q "^dn"; then
  echo "LDAP-VERIFY move+office: OK (entry found under OU=Region1)"
else
  echo "LDAP-VERIFY move+office: FAILED"; fail=1
fi
echo "== LDAP verification: bind as the user with the temp password =="
if [ -n "$TEMP" ] && ldapwhoami -x -H ldap://127.0.0.1:1389 -D "$MOVED_DN" -w "$TEMP" 2>&1 | grep -q "dn:"; then
  echo "LDAP-VERIFY bind with temp password: OK"
else
  echo "LDAP-VERIFY bind with temp password: FAILED (temp empty or bind failed)"; fail=1
fi
echo "== cleanup: move the user back + restore office + password =="
ldapmodrdn -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin -r -s "OU=People,DC=shahrdari,DC=local" "$MOVED_DN" "CN=مسعود محمدیان" 2>&1 | tail -1
ldapmodify -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin << 'LDIF' 2>&1 | tail -1
dn: CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local
changetype: modify
replace: physicalDeliveryOfficeName
physicalDeliveryOfficeName: برنامه‌ریزی و توسعه سرمایه انسانی
LDIF
ldappasswd -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin -s UserPass123! "CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local" 2>&1 | tail -1
ldapsearch -x -H ldap://127.0.0.1:1389 -b "OU=People,DC=shahrdari,DC=local" "(uid=m.mhmdian)" dn physicalDeliveryOfficeName 2>&1 | grep -E "^dn|physicalDelivery" | head -3
kill "$(cat "$NET/ad-server.pid")" 2>/dev/null || true
pkill -f "[k]b-server-linux -port $PORT" 2>/dev/null || true
sleep 1
echo "== AD E2E result: $([ "$fail" = 0 ] && echo PASS || echo FAIL) =="
exit $fail
