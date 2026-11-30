#!/usr/bin/env bash
# One-off: run ONLY check-v244.js against a fresh test server (setup copied verbatim from run-v2.sh).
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
# راه‌اندازی سرور تست تازه (بیلد لینوکس + کپی به پوشه تست).
# Starts a fresh test server (Linux build + copy to the test dir).
export DISPLAY=:99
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
  (cd "$SRV_DIR" && exec ./kb-server -port 3323 > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
  done
  # Fail loud if the fresh server did not bind (stale server on the port).
  if grep -q "address already in use" "$SRV_DIR/server.log"; then
    echo "FATAL: fresh server failed to bind (stale server on port 3323)"; tail -3 "$SRV_DIR/server.log"; exit 1
  fi
  # supervisor (pilot sup.json: salt+hash for password 1234)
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
  # Kill ALL matching servers (not just the first PID) and wait until the
  # port is actually free; a stale server answers health with old state
  # (stale-server trap, 12 Nov 2026).
  for pid in $(pgrep -f "[k]b-server -port 3323"); do kill "$pid" 2>/dev/null; done
  for pid in $(pgrep -f "[k]b-server -port 3324"); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    pgrep -f "[k]b-server -port 3323" >/dev/null 2>&1 || break
  done
}
kill_server
setup_server
trap kill_server EXIT
rm -rf "$DRIVER/profile-v244-standalone"
env W=1914 H=1020 PROFILE="$DRIVER/profile-v244-standalone" HTML="$HTML" OUT="$DRIVER" SRV=http://127.0.0.1:3323 SRV_DIR="$U/staging/v2test-server" timeout 1500 "$ELECTRON" "$DRIVER/check-v244.js" --no-sandbox > "$DRIVER/run-v244-standalone.log" 2>&1
echo "electron exit=$?"
tail -5 "$DRIVER/run-v244-standalone.log"
