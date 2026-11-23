#!/usr/bin/env bash
set -u
bash -c '
  source "$HOME/workspace/kb-app/v2/run-v2.sh"
  kill_server
  setup_server
  trap kill_server EXIT
  export DISPLAY=:99
  env W=1914 H=1020 PROFILE="$DRIVER/profile-probe-sync" HTML="$HTML" OUT="$DRIVER" SRV=http://127.0.0.1:3323 \
    timeout 120 "$ELECTRON" "$DRIVER/probe-sync.js" --no-sandbox > "$DRIVER/probe-sync-run.log" 2>&1
  echo "PROBE_EXIT=$?"
' _ none
