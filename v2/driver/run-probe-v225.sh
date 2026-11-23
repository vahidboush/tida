#!/bin/bash
# run-probe-v225.sh — run one v2.25 bug-8 probe standalone against a FRESH
# v2.25 test server (same seed steps as run-v2.sh setup_server).
# Usage: ./run-probe-v225.sh probe-v225-bug8.js [timeout-seconds]
# The probes use hardcoded partitions under ~/.config/kb-helpdesk/Partitions,
# so those are wiped before each run (stale sessions from the v2.24 runs
# would otherwise survive the fresh server).
set -u
export DISPLAY=:99
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$SRV_DIR/kb-server"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
PROBE="${1:?usage: run-probe-v225.sh probe-v225-bug8.js [timeout]}"
TIMEOUT="${2:-900}"
BASE="$(basename "$PROBE" .js)"

kill_server() {
  for pid in $(pgrep -f "[k]b-server -port 3323"); do kill "$pid" 2>/dev/null; done
  for pid in $(pgrep -f "[k]b-server -port 3324"); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    pgrep -f "[k]b-server -port 3323" >/dev/null 2>&1 || break
  done
}
kill_server
# The probes use hardcoded partitions under the DEFAULT Electron userData
# (~/.config/Electron — the app name is "Electron" when run from a script
# path, NOT "kb-helpdesk"). NOTE: Electron strips the "persist:" prefix
# when naming the partition directory, so the dirs are "probe-v225-*" (NOT
# "persist:probe-v225-*") — a glob with the prefix matches nothing and the
# stale v2.24 demo roster survives (it restored itself over the v2.25 seed
# and broke the sw login with a phantom 'noadmin').
rm -rf "$HOME/.config/Electron/Partitions/probe-v225"* "$HOME/.config/Electron/Partitions/diag-v225"*
rm -rf "$HOME/.config/kb-helpdesk/Partitions/probe-v225"* "$HOME/.config/kb-helpdesk/Partitions/diag-v225"*
# Fresh server state (same seed as run-v2.sh setup_server).
rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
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
 "posts": [], "roles": [], "departments": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
print('server state written')
PY
(cd "$SRV_DIR" && exec ./kb-server -port 3323 -kerberos-keytab "$U/staging/krb5-test/kb.keytab" -kerberos-realm KB.TEST > server.log 2>&1 &)
for i in $(seq 1 20); do
  sleep 0.5
  curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
done
curl -s http://127.0.0.1:3323/api/health; echo
env W=1914 H=1020 OUT="$DRIVER" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" \
  timeout "$TIMEOUT" "$ELECTRON" "$DRIVER/$PROBE" --no-sandbox 2>&1 | tee "$DRIVER/run-probe-$BASE.log"
echo "electron exit=${PIPESTATUS[0]}"
kill_server
