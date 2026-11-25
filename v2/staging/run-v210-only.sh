#!/usr/bin/env bash
# v210-only rerun (scratch runner; functions copied from run-v2.sh by eval).
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"; DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"
eval "$(sed -n '/^setup_server()/,/^}/p' "$U/run-v2.sh")"
eval "$(sed -n '/^kill_server()/,/^}/p' "$U/run-v2.sh")"
eval "$(sed -n '/^run_driver()/,/^}/p' "$U/run-v2.sh")"
kill_server
setup_server
MOCK_PID="$U/staging/mock-ollama.pid"
(python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
TIMEOUT=1500 run_driver v210 check-v210.js "$DRIVER/profile-v210" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
[ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
rm -f "$MOCK_PID"
kill_server
