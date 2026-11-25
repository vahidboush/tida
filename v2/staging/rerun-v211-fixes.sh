#!/usr/bin/env bash
# Re-run only the drivers whose version assertion was bumped to v2.11.
set -u
U="$HOME/workspace/kb-app/v2"
WORK="$U/work"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"
eval "$(sed -n '26,96p' "$U/run-v2.sh")"
MOCK_PID="$U/staging/mock-ollama.pid"
start_mock() {
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
}
stop_mock() { [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true; rm -f "$MOCK_PID"; }
kill_server; setup_server; start_mock
run_driver v25 check-v25.js "$DRIVER/profile-v25" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
kill_server; setup_server
run_driver visual-v25 visual-v25.js "$DRIVER/profile-v25-visual" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
stop_mock
kill_server; setup_server
run_driver v26 check-v26.js "$DRIVER/profile-v26" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
kill_server; setup_server
TIMEOUT=1500 run_driver v27 check-v27.js "$DRIVER/profile-v27" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
kill_server; setup_server; start_mock
TIMEOUT=1500 run_driver v29 check-v29.js "$DRIVER/profile-v29" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
kill_server; setup_server
TIMEOUT=1500 run_driver v210 check-v210.js "$DRIVER/profile-v210" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
stop_mock
kill_server; setup_server
echo "===== visual-v244 ====="
rm -rf "$DRIVER/profile-visual-v244"
W=1914 H=1020 PROFILE="$DRIVER/profile-visual-v244" HTML="$HTML" OUT="$DRIVER/visual" SRV=http://127.0.0.1:3323 \
  timeout 300 "$ELECTRON" "$DRIVER/visual-v244.js" --no-sandbox > "$DRIVER/run-visual-v244.log" 2>&1
echo "   electron exit=$?"
tail -8 "$DRIVER/run-visual-v244.log"
kill_server
echo "===== rerun done ====="
