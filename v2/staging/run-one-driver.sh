#!/usr/bin/env bash
# Single-driver rerun (scratch runner; functions copied from run-v2.sh by eval).
# Usage: bash run-one-driver.sh <name> <script> <profile> [extra env...]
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
NAME="$1"; SCRIPT="$2"; PROFILE="$3"; shift 3
kill_server
setup_server
TIMEOUT=1500 run_driver "$NAME" "$SCRIPT" "$DRIVER/$PROFILE" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" "$@"
kill_server
