#!/usr/bin/env bash
# run-probe-105.sh — run probe-v230-105.js (V230-105 hash-first login trace)
# against a fresh test server (port 3323, pilot state). Kills its server on exit.
# Usage: bash driver/run-probe-105.sh [RUNS]   (default RUNS=1; repeats the
# probe to catch the intermittent V230-105 failure with the showView/route trace)
set -u
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
export DISPLAY=:99
RUNS="${1:-1}"
if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >/home/hatch/workspace/kb-app/v2/driver/xvfb.log 2>&1 &
  sleep 2
fi
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$SRV_DIR/kb-server"
# reuse run-v2.sh's setup_server (fresh dir + state + admin + AD settings)
# shellcheck disable=SC1091
source <(sed -n '/^setup_server() {/,/^}/p' "$U/run-v2.sh")
for i in $(seq 1 "$RUNS"); do
  echo "===== probe-105 run $i/$RUNS ====="
  setup_server
  trap 'pid=$(pgrep -f "[k]b-server -port 3323" | head -1); [ -n "$pid" ] && kill "$pid" 2>/dev/null; sleep 1' EXIT
  rm -rf "$DRIVER/profile-probe-105"
  env W=1914 H=1020 PROFILE="$DRIVER/profile-probe-105" HTML="$HTML" OUT="$DRIVER" \
    SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" \
    timeout 600 "$ELECTRON" "$DRIVER/probe-v230-105.js" --no-sandbox > "$DRIVER/run-probe-105.log" 2>&1
  echo "electron exit=$?"
  grep -a "PROBE hash cleared\|PROBE hash intact\|PROBE after loadURL\|PROBE final\|PROBE sample\|PROBE hash transitions\|PROBE replaceState calls\|PROBE showView/route trace\|PROBE sup login from deep\|PROBE context\|PROBE timeOrigin" "$DRIVER/run-probe-105.log" | tail -30
  pid=$(pgrep -f "[k]b-server -port 3323" | head -1); [ -n "$pid" ] && kill "$pid" 2>/dev/null; sleep 1
  trap - EXIT
done
