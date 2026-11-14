#!/usr/bin/env bash
# run-v221-dark-pass.sh — STEP 0 of v2.22: dark-theme visual pass of the
# FROZEN delivered v2.21 (never modified) against a fresh test server
# (port 3323, pilot state). Kills its server on exit.
set -u
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/your_files/payegeh-danesh-app/built-v2.21.html"
export DISPLAY=:99
if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >/home/hatch/workspace/kb-app/v2/driver/xvfb.log 2>&1 &
  sleep 2
fi
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$SRV_DIR/kb-server"
# reuse run-v2.sh's setup_server (fresh dir + state + admin + AD settings)
# shellcheck disable=SC1091
source <(sed -n '/^setup_server() {/,/^}/p' "$U/run-v2.sh")
setup_server
trap 'pid=$(pgrep -f "[k]b-server -port 3323" | head -1); [ -n "$pid" ] && kill "$pid" 2>/dev/null; sleep 1' EXIT
rm -rf "$DRIVER/profile-v221-dark"
rm -f "$DRIVER/v221-dark-console.log"
env W=1914 H=1020 PROFILE="$DRIVER/profile-v221-dark" HTML="$HTML" OUT="$DRIVER" \
  SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" \
  timeout 900 "$ELECTRON" "$DRIVER/check-v221-dark-pass.js" --no-sandbox > "$DRIVER/run-v221-dark-pass.log" 2>&1
echo "electron exit=$?"
grep -E "^PASS|^FAIL|DARK RESULT|DARK ERROR" "$DRIVER/run-v221-dark-pass.log" | tail -20
