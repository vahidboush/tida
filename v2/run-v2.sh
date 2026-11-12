#!/usr/bin/env bash
# run-v2.sh — full v2 test run: Go tests + Electron drivers (functional,
# regression, v2 features, org scenarios, scale, matrix, visual QA).
# Usage: bash run-v2.sh [all|go|ui|org|scale|matrix|visual]
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
WHAT="${1:-all}"

# ---- Xvfb ----
if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >/home/hatch/workspace/kb-app/v2/driver/xvfb.log 2>&1 &
  sleep 2
fi

# ---- test server (fresh dir, pilot state, sup 1234, AD -> local slapd) ----
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"
setup_server() {
  rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
  # durable binary (never /tmp: tmpfs is wiped on VM/service restart)
  if [ ! -x "$U/staging/bin/kb-v2-linux" ]; then
    (cd "$U/work" && export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go" && go build -mod=vendor -o "$U/staging/bin/kb-v2-linux" .)
  fi
  cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
  # web root: the operator web app served at / (V24/V25)
  cp "$U/work/built-v2.html" "$SRV_DIR/app.html"
  python3 - "$SRV_DIR" <<'PY'
import json, pathlib, sys
P = pathlib.Path('/home/hatch/workspace/kb-app/v2/pilot-data')
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()), "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('server state written')
PY
  (cd "$SRV_DIR" && ./kb-server -port 3323 > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
  done
  # supervisor (pilot sup.json: salt+hash for password 1234)
  SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
  curl -s -X POST http://127.0.0.1:3323/api/admin/setup -H 'Content-Type: application/json' -d "$SUP_JSON" | head -c 100; echo
  # verify -> token, then save AD settings (LDAPS to local slapd)
  TOK=$(python3 - <<'PY'
import json, urllib.request, hashlib
sup=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))
req=urllib.request.Request('http://127.0.0.1:3323/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
  echo "sup token: ${TOK:0:8}..."
  curl -s -X POST http://127.0.0.1:3323/api/ad/settings -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo
  curl -s http://127.0.0.1:3323/api/health; echo
}
kill_server() {
  local pid
  pid=$(pgrep -f "[k]b-server -port 3323" | head -1)
  [ -n "$pid" ] && kill "$pid" 2>/dev/null
  pid=$(pgrep -f "[k]b-server -port 3324" | head -1)
  [ -n "$pid" ] && kill "$pid" 2>/dev/null
  sleep 1
}

run_driver() { # name script profile [extra env...]
  local name="$1" script="$2" profile="$3"; shift 3
  echo "===== $name ====="
  rm -rf "$profile"
  env W=1914 H=1020 PROFILE="$profile" HTML="$HTML" OUT="$DRIVER" "$@" \
    timeout 780 "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$DRIVER/run-$name.log" 2>&1
  echo "   electron exit=$?"
  tail -5 "$DRIVER/run-$name.log"
}

if [ "$WHAT" = go ] || [ "$WHAT" = all ]; then
  echo "===== Go tests ====="
  export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go"
  (cd "$WORK" && AD_TEST_LDAP=1 AD_TEST_LDAPS_URL=ldaps://127.0.0.1:1636 AD_TEST_LDAP_URL=ldap://127.0.0.1:1389 go test -mod=vendor -count=1 ./... 2>&1 | tail -3)
fi

if [ "$WHAT" = all ] || [ "$WHAT" = ui ] || [ "$WHAT" = org ] || [ "$WHAT" = scale ] || [ "$WHAT" = matrix ] || [ "$WHAT" = visual ]; then
  setup_server
  trap kill_server EXIT
fi

if [ "$WHAT" = all ] || [ "$WHAT" = ui ]; then
  run_driver unified check-unified.js "$DRIVER/profile-v2"
  run_driver regression check-regression.js "$DRIVER/profile-regression"
  run_driver v2 check-v2.js "$DRIVER/profile-v2tests" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  run_driver v244 check-v244.js "$DRIVER/profile-v244" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = org ]; then
  # S1 creates uid=new.employee in the test slapd; a previous run leaves it
  # behind (moved to OU=Region1) and the next create fails with LDAP 68.
  # Remove both possible DNs before the org scenarios (best-effort).
  for _dn in "cn=کارمند تازه سازمانی,OU=People,DC=shahrdari,DC=local" "cn=کارمند تازه سازمانی,OU=Region1,DC=shahrdari,DC=local"; do
    LDAPTLS_REQCERT=never ldapdelete -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin "$_dn" 2>/dev/null || true
  done
  run_driver org check-org.js "$DRIVER/profile-org" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" SRV_BIN="$U/staging/bin/kb-v2-linux"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = scale ]; then
  run_driver scale check-scale.js "$DRIVER/profile-scale"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = matrix ]; then
  bash "$DRIVER/run-matrix.sh"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = visual ]; then
  echo "===== visual QA ====="
  rm -rf "$DRIVER/profile-visual"
  W=1914 H=1020 PROFILE="$DRIVER/profile-visual" HTML="$HTML" OUT="$DRIVER/visual" \
    timeout 300 "$ELECTRON" "$DRIVER/visual-qa.js" --no-sandbox > "$DRIVER/run-visual.log" 2>&1
  echo "   electron exit=$?"
  tail -8 "$DRIVER/run-visual.log"
  rm -rf "$DRIVER/profile-visual-v244"
  W=1914 H=1020 PROFILE="$DRIVER/profile-visual-v244" HTML="$HTML" OUT="$DRIVER/visual" SRV=http://127.0.0.1:3323 \
    timeout 300 "$ELECTRON" "$DRIVER/visual-v244.js" --no-sandbox > "$DRIVER/run-visual-v244.log" 2>&1
  echo "   electron exit=$?"
  tail -8 "$DRIVER/run-visual-v244.log"
fi
echo "===== run-v2.sh done ====="
