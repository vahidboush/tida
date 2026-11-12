#!/usr/bin/env bash
# UNIFIED-v1 network test runner: fresh Go server (port 18096), client A then B,
# plus /api/admin/status must not leak hashes (unauthenticated).
set -u
U="$HOME/workspace/kb-app/unified-v1"
NET="$U/driver/net"
SRVDIR="$NET/server-dir"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
PORT=18096
SERVER_URL="http://127.0.0.1:$PORT"
HTML="file:///home/hatch/workspace/kb-app/unified-v1/work/built-test.html"
export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go"
export DISPLAY=:99
mkdir -p "$NET" "$SRVDIR"
echo "== build Go server (module + vendor) =="
(cd "$U/work" && go build -mod=vendor -o "$NET/kb-server-linux" .) || exit 1
cp "$NET/kb-server-linux" "$SRVDIR/kb-server-linux"
rm -rf "$SRVDIR/kb-data.json" "$SRVDIR/admin.json" "$NET/profile-net-a" "$NET/profile-net-b" "$NET/net-handoff.json"
pkill -f "[k]b-server-linux -port $PORT" 2>/dev/null || true
sleep 1
if ss -tlnp 2>/dev/null | grep -q ":$PORT "; then echo "PORT $PORT STILL BUSY — abort"; exit 1; fi
echo "== start Go server (fresh dir, port $PORT) =="
(cd "$SRVDIR" && ./kb-server-linux -port "$PORT" > "$NET/net-server.log" 2>&1 & echo $! > "$NET/net-server.pid")
for i in $(seq 1 20); do
  if curl -s -o /dev/null "$SERVER_URL/api/health"; then echo "server up"; break; fi
  sleep 0.5
  [ "$i" = 20 ] && { echo "SERVER FAILED TO START"; cat "$NET/net-server.log"; exit 1; }
done
echo "health: $(curl -s "$SERVER_URL/api/health")"
fail=0
echo "== client A =="
W=1914 H=1020 PROFILE="$NET/profile-net-a" HTML="$HTML" OUT="$NET" SERVER="$SERVER_URL" \
  timeout 170 "$ELECTRON" "$NET/check-net-a.js" --no-sandbox > "$NET/net-a-run.log" 2>&1
echo "   electron exit=$?"
grep -E "^DONE|^FAIL|DRIVER-ERROR|WATCHDOG" "$NET/net-a-run.log" | tail -12
[ -f "$NET/net-a-results.json" ] || fail=1
echo "== client B =="
W=1914 H=1020 PROFILE="$NET/profile-net-b" HTML="$HTML" OUT="$NET" SERVER="$SERVER_URL" \
  timeout 170 "$ELECTRON" "$NET/check-net-b.js" --no-sandbox > "$NET/net-b-run.log" 2>&1
echo "   electron exit=$?"
grep -E "^DONE|^FAIL|DRIVER-ERROR|WATCHDOG" "$NET/net-b-run.log" | tail -12
[ -f "$NET/net-b-results.json" ] || fail=1
echo "== /api/admin/status (unauthenticated) must not leak hashes =="
curl -s "$SERVER_URL/api/admin/status" > "$NET/admin-status.json"
python3 - "$NET/admin-status.json" << 'PY'
import json, sys
raw = open(sys.argv[1]).read()
d = json.loads(raw)
low = raw.lower()
# exact-key check: the boolean flag 'hasRecovery' is fine; a real leak would
# be a key named hash/salt/recoveryHash or a 64-hex value in the body.
import re
bad = [k for k in d.keys() if k.lower() in ('hash', 'salt', 'recoveryhash')]
bad += ['64-hex value'] if re.search(r'[0-9a-f]{64}', raw) else []
print('status json:', json.dumps(d, ensure_ascii=False)[:400])
print('LEAK CHECK:', 'FAIL — hash/salt present!' if bad else 'PASS — no hash/salt/recovery in response')
sys.exit(1 if bad else 0)
PY
[ $? -ne 0 ] && fail=1
kill "$(cat "$NET/net-server.pid")" 2>/dev/null || true
pkill -f "[k]b-server-linux -port $PORT" 2>/dev/null || true
sleep 1
ss -tlnp 2>/dev/null | grep -q ":$PORT " && echo "WARNING: port $PORT still busy after teardown" || echo "server stopped, port $PORT free"
echo "== summary =="
python3 -c "
import json
for n in ('net-a','net-b'):
    try:
        d = json.load(open('$NET/'+n+'-results.json'))
        print(n, 'passes', d['passes'], 'failures', d['failures'], 'consoleErrors', d['consoleErrors'])
    except Exception as e:
        print(n, 'NO RESULTS:', e)
"
exit $fail
