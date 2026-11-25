#!/usr/bin/env bash
# Run the v2 Electron driver batteries against the 3324 test server
# (NOT the parent's 3323 server). Profiles/logs live under staging/
# so they cannot clash with a concurrent run by the parent agent.
# Usage: bash run-drivers-3324.sh [unified|regression|v2|org|all]
set -u
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
SRV_DIR="$U/staging/v2test-server-3324"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
WHAT="${1:-all}"
OUT="$U/staging/driver-3324"
mkdir -p "$OUT"
SRV="http://127.0.0.1:3324"

# AD settings on the 3324 server (same payload as run-v2.sh setup_server).
TOK=$(cat "$SRV_DIR/sup-token.txt")
curl -s -X POST "$SRV/api/ad/settings" -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo

run_driver() { # name script profile [extra env...]
  local name="$1" script="$2" profile="$3"; shift 3
  echo "===== $name ====="
  rm -rf "$profile"
  env W=1914 H=1020 PROFILE="$profile" HTML="$HTML" OUT="$OUT" "$@" \
    timeout 400 "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$OUT/run-$name.log" 2>&1
  echo "   electron exit=$?"
  tail -5 "$OUT/run-$name.log"
}

if [ "$WHAT" = all ] || [ "$WHAT" = unified ]; then
  run_driver unified check-unified.js "$OUT/profile-v2"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = regression ]; then
  run_driver regression check-regression.js "$OUT/profile-regression"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v2 ]; then
  run_driver v2 check-v2.js "$OUT/profile-v2tests" SRV="$SRV" SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = org ]; then
  for _dn in "cn=کارمند تازه سازمانی,OU=People,DC=shahrdari,DC=local" "cn=کارمند تازه سازمانی,OU=Region1,DC=shahrdari,DC=local"; do
    LDAPTLS_REQCERT=never ldapdelete -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin "$_dn" 2>/dev/null || true
  done
  run_driver org check-org.js "$OUT/profile-org" SRV="$SRV" SRV_DIR="$SRV_DIR" SRV_BIN="$U/staging/bin/kb-v2-linux"
fi
echo "===== run-drivers-3324.sh done ($WHAT) ====="
