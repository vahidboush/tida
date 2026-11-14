#!/usr/bin/env bash
# Standalone v216 driver run (reuses run-v2.sh setup_server/kill_server/run_driver).
set -u
cd /home/hatch/workspace/kb-app/v2
# Extract the header + function definitions (lines 1-100) from run-v2.sh and source them.
sed -n '1,100p' run-v2.sh > /tmp/v216-fns.sh
# shellcheck disable=SC1091
source /tmp/v216-fns.sh
kill_server
setup_server
TIMEOUT=1500 run_driver v216 check-v216.js "$DRIVER/profile-v216" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
kill_server
echo "===== v216 results ====="
python3 -c "import json; d=json.load(open('driver/v216-results.json')); print('passes:', d['passes'], 'failures:', d['failures'], 'consoleErrors:', d['consoleErrors']); [print(('PASS ' if v['ok'] else 'FAIL ')+k) for k,v in d['tests'].items() if not v['ok']]"
