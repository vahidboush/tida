#!/usr/bin/env bash
# run-v2-driver-only.sh — re-run ONLY check-v2.js against a fresh test server
# (port 3323, pilot state incl. projects/tasks). Used for v2.3 fix re-runs
# without the whole battery. Kills its server on exit.
set -u
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/kb-app/electron/node_modules/.bin/electron"
HTML="file:///home/hatch/workspace/kb-app/v2/work/built-v2.html"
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
rm -rf "$DRIVER/profile-v2tests"
env W=1914 H=1020 PROFILE="$DRIVER/profile-v2tests" HTML="$HTML" OUT="$DRIVER" \
  SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" \
  timeout 400 "$ELECTRON" "$DRIVER/check-v2.js" --no-sandbox > "$DRIVER/run-v2-rerun.log" 2>&1
echo "electron exit=$?"
grep -E "^PASS|^FAIL|V2-DONE|DONE" "$DRIVER/run-v2-rerun.log" | tail -45
