#!/usr/bin/env bash
# v2 responsive matrix runner: 6 sizes x 8 views.
set -u
U="$(cd "$(dirname "$0")/.." && pwd)" # v2.77-AUDIT: was hardcoded $HOME/workspace/kb-app/v2 (gone on fresh clone)
DRIVER="$U/driver"
MATRIX="$DRIVER/matrix"
ELECTRON="$HOME/workspace/tools/electron/node_modules/.bin/electron" # v2.77-AUDIT: durable install under ~/workspace/tools
HTML="file://$U/work/built-v2.html" # v2.77-AUDIT: was hardcoded kb-app path
SIZES="${SIZES:-1280x720 1366x768 1440x900 1600x900 1920x1080 1920x1200}"
export DISPLAY=:99
mkdir -p "$MATRIX"
fail=0
for SIZE in $SIZES; do
  W="${SIZE%x*}"; H="${SIZE#*x}"
  echo "== size $SIZE =="
  rm -rf "$MATRIX/profile-$SIZE"
  W="$W" H="$H" PROFILE="$MATRIX/profile-$SIZE" HTML="$HTML" OUT="$MATRIX" SRV=http://127.0.0.1:3323 \
    timeout 170 "$ELECTRON" "$DRIVER/check-matrix.js" --no-sandbox \
    > "$MATRIX/run-$SIZE.stdout.log" 2>&1
  echo "   electron exit=$?"
  grep -E "^DONE|^FAIL|DRIVER-ERROR|WATCHDOG" "$MATRIX/run-$SIZE.stdout.log" | tail -12
  [ -f "$MATRIX/measurements-$SIZE.json" ] || fail=1
done
echo "== aggregate =="
python3 - "$MATRIX" << 'PY'
import json, glob, os, sys
tot_p = tot_f = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], 'measurements-*.json'))):
    d = json.load(open(f))
    tot_p += d['passes']; tot_f += d['failures']
    worst = {v: (m['docOver'], m['docHOver'], m['sideOver']) for v, m in d['views'].items()}
    print(os.path.basename(f), 'passes', d['passes'], 'failures', d['failures'], 'consoleErrors', d['consoleErrors'])
    for v, m in d['views'].items():
        flag = 'OVERFLOW' if (m['docOver'] > 0 or m['docHOver'] > 0 or m['sideOver'] > 0) else 'ok'
        print(f"   {v:10s} docOver={m['docOver']:>4} docHOver={m['docHOver']:>4} sideOver={m['sideOver']:>4} wrapOver={m['wrapOver']:>5} {flag}")
print('TOTAL passes', tot_p, 'failures', tot_f)
sys.exit(1 if tot_f else 0)
PY
[ $? -ne 0 ] && fail=1
exit $fail
