#!/usr/bin/env bash
# run-v25-only.sh — run ONLY the v25 drivers (check + visual) against a
# fresh test server + the mock Ollama (same setup_server + run_driver as
# run-v2.sh). For iterating on the v25 drivers without re-running the
# whole suite.
# Usage: bash driver/run-v25-only.sh
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"
MOCK_PID="$U/staging/mock-ollama.pid"

# setup_server + kill_server + run_driver: copied verbatim from run-v2.sh
# (lines 23-72 and 74-83); keep in sync if those change there.
setup_server() {
  rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
  if [ ! -x "$U/staging/bin/kb-v2-linux" ]; then
    (cd "$U/work" && export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go" && go build -mod=vendor -o "$U/staging/bin/kb-v2-linux" .)
  fi
  cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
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
# v2.73-HASH-ONLY: seed the pilot supervisor (password '1234', 4 chars) as
# admin.json directly — /api/admin/setup now rejects hash-only requests,
# and a 4-char pilot password cannot attest length 10. The stored hash is
# a legacy SHA-256 row: loadAdmin verifies it, and login/verify paths are
# never length-checked, so every driver login keeps working.
sup = json.loads((P/'sup.json').read_text())
pathlib.Path(d, 'admin.json').write_text(json.dumps({"sup": sup, "roster": [], "rosterVersion": 0}, ensure_ascii=False))
pathlib.Path(d, 'admin.json').chmod(0o600)
print('server state written')
PY
  (cd "$SRV_DIR" && ./kb-server -port 3323 > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
  done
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
}
start_mock() {
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break
  done
  echo "mock ollama pid: $(cat "$MOCK_PID" 2>/dev/null)"
}
kill_mock() {
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
}
run_driver() {
  local name="$1" script="$2" profile="$3"; shift 3
  echo "===== $name ====="
  rm -rf "$profile"
  env W=1914 H=1020 PROFILE="$profile" HTML="$HTML" OUT="$DRIVER" "$@" \
    timeout 780 "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$DRIVER/run-$name.log" 2>&1
  echo "   electron exit=$?"
  tail -5 "$DRIVER/run-$name.log"
}

if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >/home/hatch/workspace/kb-app/v2/driver/xvfb.log 2>&1 &
  sleep 2
fi
# Pre-flight: kill any stale test server left by a manual run. Without this,
# a stale server on :3323 makes the fresh server's bind fail silently while
# the health check still passes against the STALE server (12 Nov 2026:
# V25-6 read the old default qwen3:8b from a manual server's persisted
# settings while every explicit-model check passed).
kill_server
# Rebuild the test binary from the CURRENT source (ai.go included) — never
# trust a cached build artifact (lesson: stale AAR, Veil v1.5-v1.8).
rm -f "$U/staging/bin/kb-v2-linux"
setup_server
trap 'kill_server; kill_mock' EXIT
start_mock
run_driver v25 check-v25.js "$DRIVER/profile-v25" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
# Fresh server between the two drivers: check-v25 leaves AI enabled and
# dismisses the only alert, which would corrupt visual-v25's "AI off" and
# "alerts visible" checks. Same setup_server as above (binary already built).
kill_server
setup_server
run_driver visual-v25 visual-v25.js "$DRIVER/profile-v25-visual" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
echo "===== v25 results ====="
python3 -c "
import json
for f in ('v25-results.json','visual-v25-results.json'):
    try:
        r=json.load(open('$DRIVER/'+f))
        print(f, 'passes=', r['passes'], 'failures=', r['failures'], 'consoleErrors=', r['consoleErrors'])
        for k,v in r['tests'].items():
            if not v['ok']: print('  FAIL:', k, '::', v['extra'][:200])
    except Exception as e: print(f, 'UNREADABLE', e)
"
