#!/usr/bin/env bash
# Focused v27-29 repro runner: fresh test server (same seed as run-v2.sh)
# + the repro Electron driver, then kill the server.
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"

if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >"$DRIVER/xvfb.log" 2>&1 &
  sleep 2
fi

kill_server() {
  for pid in $(pgrep -f "[k]b-server -port 3323"); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do sleep 0.5; pgrep -f "[k]b-server -port 3323" >/dev/null 2>&1 || break; done
}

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
  (cd "$SRV_DIR" && exec ./kb-server -port 3323 > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
  done
  if grep -q "address already in use" "$SRV_DIR/server.log"; then
    echo "FATAL: fresh server failed to bind (stale server on port 3323)"; tail -3 "$SRV_DIR/server.log"; exit 1
  fi
  curl -s http://127.0.0.1:3323/api/health; echo
}

kill_server
setup_server
rm -rf "$DRIVER/profile-v27-repro"
env W=1914 H=1020 PROFILE="$DRIVER/profile-v27-repro" HTML="$HTML" OUT="$DRIVER" SRV=http://127.0.0.1:3323 \
  timeout 300 "$ELECTRON" "$DRIVER/check-v27-repro.js" --no-sandbox > "$DRIVER/run-v27-repro.log" 2>&1
echo "electron exit=$?"
kill_server
echo "=== repro log ==="
cat "$DRIVER/v27-repro.log"
