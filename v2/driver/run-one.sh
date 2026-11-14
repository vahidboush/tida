#!/usr/bin/env bash
# run-one.sh — run a single Electron driver against a fresh test server.
# Mirrors run-v2.sh setup_server/run_driver (same pilot state, same sup 1234,
# AD -> local slapd on 1389/1636, Xvfb :99, 1914x1020) but for one driver.
# Usage:
#   bash run-one.sh v27 check-v27.js profile-v27 [TIMEOUT=1500] [W=390 H=844] [MOCK=...]
# Env overrides: TIMEOUT (default 780), W/H (default 1914/1020), SRV_PORT (default 3323).
set -u
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
WORK="$U/work"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
NAME="$1"; SCRIPT="$2"; PROFILE_NAME="$3"; shift 3
TIMEOUT="${TIMEOUT:-780}"
PORT="${SRV_PORT:-3323}"
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$SRV_DIR/kb-server"
HTML="file://$WORK/built-v2.html"

kill_server() {
  for pid in $(pgrep -f "[k]b-server -port $PORT" 2>/dev/null); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    pgrep -f "[k]b-server -port $PORT" >/dev/null 2>&1 || break
  done
}
setup_server() {
  rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
  cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
  cp "$WORK/built-v2.html" "$SRV_DIR/app.html"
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
  (cd "$SRV_DIR" && ./kb-server -port "$PORT" > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  done
  if grep -q "address already in use" "$SRV_DIR/server.log"; then
    echo "FATAL: fresh server failed to bind (stale server on port $PORT)"; tail -3 "$SRV_DIR/server.log"; exit 1
  fi
  SUP_JSON=$(python3 -c "import json; d=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json')); print(json.dumps({'sup': d}))")
  curl -s -X POST "http://127.0.0.1:$PORT/api/admin/setup" -H 'Content-Type: application/json' -d "$SUP_JSON" | head -c 100; echo
  TOK=$(SRV_PORT="$PORT" python3 - <<'PY'
import json, urllib.request, os
sup=json.load(open('/home/hatch/workspace/kb-app/v2/pilot-data/sup.json'))
port=os.environ.get('SRV_PORT','3323')
req=urllib.request.Request('http://127.0.0.1:'+port+'/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
  echo "sup token: ${TOK:0:8}..."
  curl -s -X POST "http://127.0.0.1:$PORT/api/ad/settings" -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo
  curl -s "http://127.0.0.1:$PORT/api/health"; echo
}

# Xvfb on :99 (reuse if already up from the battery).
if ! xdpyinfo -display :99 >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >"$DRIVER/xvfb.log" 2>&1 &
  sleep 2
fi
export DISPLAY=:99

kill_server
setup_server
trap kill_server EXIT

PROFILE="$DRIVER/$PROFILE_NAME"
echo "===== $NAME (timeout ${TIMEOUT}s) ====="
rm -rf "$PROFILE"
env W="${W:-1914}" H="${H:-1020}" PROFILE="$PROFILE" HTML="$HTML" OUT="$DRIVER" \
  SRV="http://127.0.0.1:$PORT" SRV_DIR="$SRV_DIR" "$@" \
  timeout "$TIMEOUT" "$ELECTRON" "$DRIVER/$SCRIPT" --no-sandbox > "$DRIVER/run-$NAME.log" 2>&1
echo "   electron exit=$?"
tail -5 "$DRIVER/run-$NAME.log"
