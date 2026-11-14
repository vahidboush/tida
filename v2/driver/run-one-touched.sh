#!/usr/bin/env bash
# run-one-touched.sh — run one touched old driver against a fresh test server.
# Usage: bash driver/run-one-touched.sh <tag> <driver.js>
# Reuses run-v2.sh's kill_server/setup_server/run_driver (WHAT=none).
# Also starts the mock Ollama (11434) like the battery does, for drivers
# that exercise the AI paths (v28-21/22).
set -u
export RUN_TAG="$1" RUN_FILE="$2"
bash -c '
  source "$HOME/workspace/kb-app/v2/run-v2.sh"
  kill_server
  setup_server
  MOCK_PID="$U/staging/mock-ollama.pid"
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  sleep 1
  trap "kill_server; [ -f \"$MOCK_PID\" ] && kill \"$(cat \"$MOCK_PID\")\" 2>/dev/null; rm -f \"$MOCK_PID\"" EXIT
  TIMEOUT=1500 run_driver "$RUN_TAG" "$RUN_FILE" "$DRIVER/profile-$RUN_TAG" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
' _ none
