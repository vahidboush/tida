#!/usr/bin/env bash
# Standalone v211 driver run (mirrors run-v2.sh setup for the ui section).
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
kill_server
setup_server
TIMEOUT=1500 run_driver v211 check-v211.js "$DRIVER/profile-v211" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
kill_server
