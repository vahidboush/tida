#!/usr/bin/env bash
# run-one.sh — run a single Electron driver against a fresh test server.
# Mirrors run-v2.sh setup_server/run_driver (same pilot state, same sup 1234,
# AD -> local slapd on 1389/1636, Xvfb :99, 1914x1020) but for one driver.
# Usage:
#   bash run-one.sh v27 check-v27.js profile-v27 [TIMEOUT=1500] [W=390 H=844] [MOCK=...]
# Env overrides: TIMEOUT (default 780), W/H (default 1914/1020), SRV_PORT (default 3323).
set -u
U="$(cd "$(dirname "$0")/.." && pwd)" # v2.77-CI-FIX: derive from script location (was hardcoded $HOME/workspace/kb-app/v2, gone on a fresh clone)
DRIVER="$U/driver"
WORK="$U/work"
ELECTRON="$HOME/workspace/tools/electron/node_modules/.bin/electron" # v2.77-CI-FIX: durable install under ~/workspace/tools (was kb-app/electron, deleted with the desktop version)
NAME="$1"; SCRIPT="$2"; PROFILE_NAME="$3"; shift 3
TIMEOUT="${TIMEOUT:-780}"
PORT="${SRV_PORT:-3323}"
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$SRV_DIR/kb-server"

# ---- آیتم ۲۴ — باتری خودترمیم (v2.27-INFRA-24) ----
# Pre-flight: ensure-test-env.sh --check؛ اگر چیزی پایین بود، بازیابی کامل
# یک بار اجرا و دوباره --check گرفته می‌شود. کد خروج اجرای کامل قابل اعتماد
# نیست (ensure-test-env.sh خط FAILED لحظه‌ای را هم بعد از تعمیر موفق در
# جمع‌بندی می‌شمرد — FAIL هیچ‌وقت صفر نمی‌شود)؛ فقط --check دوم تصمیم
# می‌گیرد. اگر بازیابی دیگری در حال اجراست (کرون kb-env-watch)، به‌جای
# مسابقه‌دادن با آن صبر می‌شود. اگر بازیابی ناموفق ماند، باتری fail-loud
# متوقف می‌شود — هرگز با محیط خراب نمی‌دود (خطاهای گمراه‌کننده می‌دهد).
ensure_env() {
  echo "== ENV pre-flight (آیتم ۲۴: باتری خودترمیم) =="
  if bash "$U/ensure-test-env.sh" --check; then
    echo "ENV: check OK — محیط تست آماده است"
    return 0
  fi
  echo "ENV: --check FAILED — بررسی بازیابی در حال اجرا..."
  _waited=0
  while pgrep -f "[e]nsure-test-env.sh" >/dev/null 2>&1; do
    sleep 15; _waited=$((_waited + 15))
    if [ "$_waited" -ge 1200 ]; then
      echo "FATAL: a test-env recovery is still running after 20 min — battery aborted"
      exit 1
    fi
  done
  # بازیابی‌ای که تازه تمام شد شاید خودش همه‌چیز را درست کرده باشد.
  if bash "$U/ensure-test-env.sh" --check; then
    echo "ENV: recovered by the other recovery — محیط آماده است"
    return 0
  fi
  echo "ENV: اجرای بازیابی کامل (ensure-test-env.sh)..."
  bash "$U/ensure-test-env.sh" || true  # exit code not trusted (see above)
  if bash "$U/ensure-test-env.sh" --check; then
    echo "ENV: recovered — محیط برگردانده شد، باتری ادامه پیدا می‌کند"
    return 0
  fi
  echo "FATAL: test environment could not be recovered (ensure-test-env.sh --check still failing) — battery aborted, fix env first"
  exit 1
}
ensure_env

HTML="file://$WORK/built-v2.html"

kill_server() {
  for pid in $(pgrep -f "[k]b-server -port $PORT" 2>/dev/null); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    pgrep -f "[k]b-server -port $PORT" >/dev/null 2>&1 || break
  done
}
setup_server() {
  rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
  cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
  cp "$WORK/built-v2.html" "$SRV_DIR/app.html"
  python3 - "$SRV_DIR" "$U" <<'PY'
import json, pathlib, sys
P = pathlib.Path(sys.argv[2]) / 'pilot-data'  # v2.77-CI-FIX: was hardcoded /home/hatch/workspace/kb-app/v2/pilot-data
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()), "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
 "loginLog": [], "accessReviews": [], "trash": [], "history": [], "quizResults": [], "bookOverrides": {}, "stats": {}}
pathlib.Path(d, 'kb-data.json').write_text(json.dumps(st, ensure_ascii=False))
# v2.73-HASH-ONLY: seed the pilot supervisor (password '1234', 4 chars) as
# admin.json directly — /api/admin/setup now rejects hash-only requests,
# and a 4-char pilot password cannot attest length 10. The stored hash is
# a legacy SHA-256 row: loadAdmin verifies it, and login/verify paths are
# never length-checked, so every driver login keeps working.
sup = json.loads((P/'sup.json').read_text())
pathlib.Path(d, 'admin.json').write_text(json.dumps({"sup": sup, "roster": [], "rosterVersion": 0}, ensure_ascii=False))
pathlib.Path(d, 'admin.json').chmod(0o600)
print('server state written')
PY
  # v2.15: KDC + keytab مثل run-v2.sh (v2.27-INFRA-25) — بدون این،
  # run-one.sh v215 نامعتبر است (keytab نمی‌دهد).
  bash "$U/staging/krb5-test/ensure-kdc.sh" || echo "WARNING: test KDC setup failed (v215 needs it)"
  (cd "$SRV_DIR" && ./kb-server -port "$PORT" -kerberos-keytab "$U/staging/krb5-test/kb.keytab" -kerberos-realm KB.TEST > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  done
  if grep -q "address already in use" "$SRV_DIR/server.log"; then
    echo "FATAL: fresh server failed to bind (stale server on port $PORT)"; tail -3 "$SRV_DIR/server.log"; exit 1
  fi
  TOK=$(SRV_PORT="$PORT" python3 - "$U" <<'PY'
import json, urllib.request, os, sys
sup=json.load(open(sys.argv[1] + '/pilot-data/sup.json'))  # v2.77-CI-FIX: was hardcoded kb-app path
port=os.environ.get('SRV_PORT','3323')
req=urllib.request.Request('http://127.0.0.1:'+port+'/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
  echo "sup token: ${TOK:0:8}..."
  curl -s -X POST "http://127.0.0.1:$PORT/api/ad/settings" -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo
  # v2.28-AD-SAFETY-LOCK (test-only): the lock defaults ON; the test env
  # unlocks after AD is configured so the AD-write drivers can run.
  # Production stays locked until the supervisor unlocks after the tests.
  curl -s -X POST "http://127.0.0.1:$PORT/api/ad/safety-lock" -H 'Content-Type: application/json' -d '{"token":"'"$TOK"'","locked":false}' | head -c 200; echo
  # v2.28 test fixture: seed the 14 operator accounts (test-only; the app ships no pilot roster).
  node "$DRIVER/seed-test-roster.js" "$PORT" "$TOK" || { echo "FATAL: test roster seed failed"; exit 1; }
  bash "$DRIVER/seed-bulk-ad.sh" || { echo "FATAL: bulk AD seed failed"; exit 1; }
  curl -s "http://127.0.0.1:$PORT/api/health"; echo
}

# Xvfb on :99 (reuse if already up from the battery).
# v2.77-CI-FIX: socket check (xdpyinfo is not installed on this VM).
if [ ! -S /tmp/.X11-unix/X99 ]; then
  Xvfb :99 -screen 0 1914x1020x24 >"$DRIVER/xvfb.log" 2>&1 &
  sleep 2
fi
export DISPLAY=:99

kill_server
setup_server
trap kill_server EXIT

PROFILE="$DRIVER/$PROFILE_NAME"
echo "===== $NAME (timeout ${TIMEOUT}s) ====="
rm -rf "$PROFILE"
env W="${W:-1914}" H="${H:-1020}" PROFILE="$PROFILE" HTML="$HTML" OUT="$DRIVER" \
  SRV="http://127.0.0.1:$PORT" SRV_DIR="$SRV_DIR" "$@" \
  timeout "$TIMEOUT" "$ELECTRON" "$DRIVER/$SCRIPT" --no-sandbox > "$DRIVER/run-$NAME.log" 2>&1
echo "   electron exit=$?"
tail -5 "$DRIVER/run-$NAME.log"
# v2.31-FAIL-LOG (قانون دائمی ۲۱ نوامبر ۲۰۲۶ — مثل run-v2.sh): هر چک خراب
# باید با شناسه + دلیل در لاگ باشد، نه فقط شمارش در جمع‌بندی.
grep -E "^(FAIL|SCEN-FAIL) " "$DRIVER/run-$NAME.log" 2>/dev/null || true
