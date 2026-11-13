#!/usr/bin/env bash
# One-off v213 driver run with a fresh test server (iteration helper).
# Reuses run-v2.sh's kill_server/setup_server/run_driver by sourcing it with
# WHAT=none (no battery blocks run on source).
# Usage: bash driver/run-v213-only.sh
set -u
bash -c '
  source "$HOME/workspace/kb-app/v2/run-v2.sh"
  kill_server
  setup_server
  trap kill_server EXIT
  TIMEOUT=1500 run_driver v213 check-v213.js "$DRIVER/profile-v213" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
' _ none
