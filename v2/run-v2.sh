#!/usr/bin/env bash
# run-v2.sh — full v2 test run: Go tests + Electron drivers (functional,
# regression, v2 features, v2.4.4 + v2.5 (AI) feature and visual drivers,
# org scenarios, scale, matrix, visual QA).
# Usage: bash run-v2.sh [all|go|ui|org|scale|matrix|visual]
set -u
U="$(cd "$(dirname "$0")" && pwd)" # v2.78-CI-FIX: derive from script location (was hardcoded $HOME/workspace/kb-app/v2, gone on a fresh clone)
WORK="$U/work"
DRIVER="$U/driver"
ELECTRON="$HOME/workspace/tools/electron/node_modules/.bin/electron" # v2.78-CI-FIX: durable install under ~/workspace/tools (was kb-app/electron, deleted with the desktop version)
HTML="file://$U/work/built-v2.html"
export DISPLAY=:99
# ---- آیتم ۲۵ — اجرای تکه‌ای (v2.27-INFRA-25) ----
# run-v2.sh --only ندارد؛ برای اجرای فقط یک/چند بخش از run-section.sh
# استفاده کن. اگر کسی --only را اشتباه تایپ کند، به‌جای دویدن کل باتری
# (~۲۸ دقیقه) با پیام واضح متوقف می‌شود.
if [ "${1:-}" = "--only" ]; then
  echo "run-v2.sh --only پشتیبانی نمی‌شود — برای اجرای تکه‌ای: bash driver/run-section.sh <section> [...]"
  echo "بخش‌ها: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229 v230 v231"
  echo "گروه‌ها (go/org/scale/matrix/visual): bash run-v2.sh <group>"
  exit 2
fi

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

WHAT="${1:-all}"

# ---- Xvfb ----
if ! pgrep -f "[X]vfb :99" >/dev/null 2>&1; then
  Xvfb :99 -screen 0 1914x1020x24 >"$U/driver/xvfb.log" 2>&1 &
  sleep 2
fi

# ---- test server (fresh dir, pilot state, sup 1234, AD -> local slapd) ----
SRV_DIR="$U/staging/v2test-server"
SRV_BIN="$U/staging/v2test-server/kb-server"
# راه‌اندازی سرور تست تازه (بیلد لینوکس + کپی به پوشه تست).
# Starts a fresh test server (Linux build + copy to the test dir).
setup_server() {
  rm -rf "$SRV_DIR"; mkdir -p "$SRV_DIR"
  # durable binary (never /tmp: tmpfs is wiped on VM/service restart)
  if [ ! -x "$U/staging/bin/kb-v2-linux" ]; then
    (cd "$U/work" && export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go" && go build -mod=vendor -o "$U/staging/bin/kb-v2-linux" .)
  fi
  cp "$U/staging/bin/kb-v2-linux" "$SRV_BIN"
  # web root: the operator web app served at / (V24/V25)
  cp "$U/work/built-v2.html" "$SRV_DIR/app.html"
  python3 - "$SRV_DIR" "$U" <<'PY'
import json, pathlib, sys
P = pathlib.Path(sys.argv[2]) / 'pilot-data'  # v2.78-CI-FIX: was hardcoded /home/hatch/workspace/kb-app/v2/pilot-data
d = sys.argv[1]
st = {"version": 7, "entries": [], "lessons": [], "deliveries": json.loads((P/'deliveries.json').read_text()),
 "users": json.loads((P/'users.json').read_text()), "tickets": json.loads((P/'tickets.json').read_text()),
 "servers": json.loads((P/'servers.json').read_text()), "netEquip": json.loads((P/'netequip.json').read_text()),
 "projects": json.loads((P/'projects.json').read_text()), "tasks": json.loads((P/'tasks.json').read_text()), "taskTemplates": json.loads((P/'tasktemplates.json').read_text()),
 "posts": [], "roles": [], "departments": [], "ticketCategories": [], "accessTypes": [], "userStatuses": [], "cannedReplies": [],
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
  # v2.15: Windows auto-login test KDC (idempotent) + the test server with
  # the Kerberos keytab. Harmless for the other drivers: the negotiate
  # endpoint just exists; nothing else changes behaviour.
  bash "$U/staging/krb5-test/ensure-kdc.sh" || echo "WARNING: test KDC setup failed (v215 needs it)"
  (cd "$SRV_DIR" && exec ./kb-server -port 3323 -kerberos-keytab "$U/staging/krb5-test/kb.keytab" -kerberos-realm KB.TEST > server.log 2>&1 &)
  for i in $(seq 1 20); do
    sleep 0.5
    curl -s --max-time 2 http://127.0.0.1:3323/api/health >/dev/null 2>&1 && break
  done
  # Fail loud if the fresh server did not bind (stale server on the port).
  if grep -q "address already in use" "$SRV_DIR/server.log"; then
    echo "FATAL: fresh server failed to bind (stale server on port 3323)"; tail -3 "$SRV_DIR/server.log"; exit 1
  fi
  # supervisor (pilot sup.json: salt+hash for password 1234)
  # verify -> token, then save AD settings (LDAPS to local slapd)
  TOK=$(python3 - "$U" <<'PY'
import json, urllib.request, hashlib, sys
sup=json.load(open(sys.argv[1] + '/pilot-data/sup.json'))  # v2.78-CI-FIX: was hardcoded kb-app path
req=urllib.request.Request('http://127.0.0.1:3323/api/admin/verify', data=json.dumps({'which':'sup','hash':sup['hash']}).encode(), headers={'Content-Type':'application/json'})
print(json.load(urllib.request.urlopen(req))['token'])
PY
)
  echo "sup token: ${TOK:0:8}..."
  curl -s -X POST http://127.0.0.1:3323/api/ad/settings -H 'Content-Type: application/json' -d "{\"token\":\"$TOK\",\"enabled\":true,\"host\":\"127.0.0.1\",\"port\":1636,\"useTLS\":true,\"allowInsecure\":true,\"baseDN\":\"dc=shahrdari,dc=local\",\"bindDN\":\"cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local\",\"password\":\"SvcPass123!\",\"ouMap\":{\"منطقه ۱\":\"OU=Region1,DC=shahrdari,DC=local\"}}" | head -c 200; echo
  # v2.28-AD-SAFETY-LOCK (test-only): the lock defaults ON; the test env
  # unlocks after AD is configured so the AD-write drivers can run.
  # Production stays locked until the supervisor unlocks after the tests.
  curl -s -X POST "http://127.0.0.1:3323/api/ad/safety-lock" -H 'Content-Type: application/json' -d '{"token":"'"$TOK"'","locked":false}' | head -c 200; echo
  # v2.28 test fixture: seed the 14 operator accounts (test-only; the app ships no pilot roster).
  node "$U/driver/seed-test-roster.js" 3323 "$TOK" || { echo "FATAL: test roster seed failed"; exit 1; }
  bash "$U/driver/seed-bulk-ad.sh" || { echo "FATAL: bulk AD seed failed"; exit 1; }
  curl -s http://127.0.0.1:3323/api/health; echo
}
# کشتن همه سرورهای تست و انتظار تا آزادشدن پورت (تله سرور کهنه).
# Kills all test servers and waits for the port to free (stale-server trap).
kill_server() {
  # Kill ALL matching servers (not just the first PID) and wait until the
  # port is actually free; a stale server answers health with old state
  # (stale-server trap, 12 Nov 2026).
  for pid in $(pgrep -f "[k]b-server -port 3323"); do kill "$pid" 2>/dev/null; done
  for pid in $(pgrep -f "[k]b-server -port 3324"); do kill "$pid" 2>/dev/null; done
  for i in $(seq 1 20); do
    sleep 0.5
    pgrep -f "[k]b-server -port 3323" >/dev/null 2>&1 || break
  done
}

# اجرای یک درایور الکترون با پروفایل تازه و تایم‌اوت.
# Runs one Electron driver with a fresh profile and a timeout.
run_driver() { # name script profile [extra env...]
  local name="$1" script="$2" profile="$3"; shift 3
  echo "===== $name ====="
  rm -rf "$profile"
  env W=1914 H=1020 PROFILE="$profile" HTML="$HTML" OUT="$DRIVER" "$@" \
    timeout ${TIMEOUT:-780} "$ELECTRON" "$DRIVER/$script" --no-sandbox > "$DRIVER/run-$name.log" 2>&1
  echo "   electron exit=$?"
  tail -5 "$DRIVER/run-$name.log"
  # v2.31-FAIL-LOG (قانون دائمی ۲۱ نوامبر ۲۰۲۶): هر چک خراب باید با شناسه +
  # دلیل در لاگ باتری باشد — فقط شمردن در جمع‌بندی کافی نیست (در run1/run5
  # اسم ۲ چک خراب v26 فقط در لاگ بخش بود و با rerun بازنویسی شد). tail بالا
  # فقط ۵ خط آخر را می‌آورد، پس خط‌های FAIL را جداگانه چاپ می‌کنیم.
  grep -E "^(FAIL|SCEN-FAIL) " "$DRIVER/run-$name.log" 2>/dev/null || true
}

if [ "$WHAT" = go ] || [ "$WHAT" = all ]; then
  echo "===== Go tests ====="
  # v2.31-AD-GO-SEED: the Electron AD-transfer drivers (V228-64/V229-64)
  # move the shared AD test user in slapd and slapd persists across runs;
  # seed-bulk-ad.sh resets it to the canonical state, but it only runs in
  # setup_server (after Go). Without a reset here, TestADUserLookup reads
  # the moved values (ou=Region1, office=منطقه ۱) and fails — that is what
  # killed run3's Go section after run2's v229 moved the user.
  bash "$DRIVER/seed-bulk-ad.sh" || { echo "FATAL: AD seed reset before Go failed"; exit 1; }
  export PATH="$HOME/go/bin:$PATH" GOPATH="$HOME/go-work" GOROOT="$HOME/go"
  (cd "$WORK" && AD_TEST_LDAP=1 AD_TEST_LDAPS_URL=ldaps://127.0.0.1:1636 AD_TEST_LDAP_URL=ldap://127.0.0.1:1389 go test -mod=vendor -count=1 ./... > "$DRIVER/go-tests.log" 2>&1; tail -3 "$DRIVER/go-tests.log")
fi

if [ "$WHAT" = all ] || [ "$WHAT" = ui ] || [ "$WHAT" = org ] || [ "$WHAT" = scale ] || [ "$WHAT" = matrix ] || [ "$WHAT" = visual ]; then
  # Pre-flight: a stale test server from a manual run would make the fresh
  # server's bind fail silently while health still answers (stale-server
  # trap, 12 Nov 2026).
  kill_server
  setup_server
  trap kill_server EXIT
fi

if [ "$WHAT" = all ] || [ "$WHAT" = ui ]; then
  # v2.13-SERVER-FIRST: every driver now logs in against the server and its
  # saves land on the server, so each driver gets a fresh server — the old
  # shared server (unified/regression/v2/v244/v25 ran offline in v2.12 and
  # never touched it) would corrupt the next driver's pilot baseline.
  # Same precedent as the fresh server before visual-v25 below.
  kill_server
  setup_server
  run_driver unified check-unified.js "$DRIVER/profile-v2" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  kill_server
  setup_server
  run_driver regression check-regression.js "$DRIVER/profile-regression" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  kill_server
  setup_server
  run_driver v2 check-v2.js "$DRIVER/profile-v2tests" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  kill_server
  setup_server
  run_driver v244 check-v244.js "$DRIVER/profile-v244" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.5: AI driver needs the mock Ollama on 11434 (mock started/stopped
  # here so the other drivers never see it; PID file, not pkill).
  MOCK_PID="$U/staging/mock-ollama.pid"
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
  # v2.13-SERVER-FIRST: fresh server before v25 too (v2/v244 saved to the server now).
  kill_server
  setup_server
  run_driver v25 check-v25.js "$DRIVER/profile-v25" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # Fresh server before visual-v25: check-v25 leaves AI enabled and
  # dismisses the only alert, which would corrupt visual-v25's "AI off"
  # and "alerts visible" checks. (Binary already built; setup reseeds.)
  kill_server
  setup_server
  run_driver visual-v25 visual-v25.js "$DRIVER/profile-v25-visual" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
  # v2.6: inventory-agents view + alert flows + settings token card.
  # Fresh server: check-v25/visual-v25 leave AI enabled, which does not
  # affect v26, but the seed must be pristine (Binary already built.)
  kill_server
  setup_server
  run_driver v26 check-v26.js "$DRIVER/profile-v26" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.7: ابلاغ workflow + chat ticketing + timeline + PC uppercase.
  # Fresh server: the v26 driver leaves agent alerts resolved, which would
  # change the timeline counts here. (Binary already built.)
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v27 check-v27.js "$DRIVER/profile-v27" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.9: ابلاغ با زبان طبیعی + org.chart/org.coverage + مسیریابی تریاژ.
  # Fresh server: the v27 driver leaves ablagh tickets behind. (Binary
  # already built; mock Ollama restarted here.)
  kill_server
  setup_server
  MOCK_PID="$U/staging/mock-ollama.pid"
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
  TIMEOUT=1500 run_driver v29 check-v29.js "$DRIVER/profile-v29" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.10: ورودی صوتی + RAG کتاب و تیکت‌ها. Fresh server: the v29 driver
  # leaves ablagh tickets behind; mock Ollama stays up (killed after v210).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v210 check-v210.js "$DRIVER/profile-v210" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.11: فرم ابلاغ + ادغام کد ملی + نوع استخدام + ظاهر + میزکار + آمار پرسنل.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v211 check-v211.js "$DRIVER/profile-v211" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.12: roster-sync warnings (local-only add/remove/edit) + «فقط محلی» badge + precise login message.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v212 check-v212.js "$DRIVER/profile-v212" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.13: server-only (no offline mode) + AD roster pick (test operator removed in v2.25).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v213 check-v213.js "$DRIVER/profile-v213" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.14: scope picker — separate window with search + region grouping.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v214 check-v214.js "$DRIVER/profile-v214" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.15: Windows auto-login (Kerberos/SPNEGO) + manual box kept.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v215 check-v215.js "$DRIVER/profile-v215" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" MOCK=http://127.0.0.1:11434
  # v2.16: username label, compact scope picker, server button, DN reset,
  # refer styling + referral verification (op->net->sw->op->sw on T-P07).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v216 check-v216.js "$DRIVER/profile-v216" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.17: coverage-scoped «من کجام» (no-coverage sees nothing), key-field lock
  # (UI + server reinjection, grantable by the supervisor), roster/roles
  # dropdowns in settings.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v217 check-v217.js "$DRIVER/profile-v217" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.18: pilot roster rebuild (14 accounts, usernames are national IDs,
  # password 1234) + ablagh prompt after «کاربر تازه».
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v218 check-v218.js "$DRIVER/profile-v218" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.19: ablagh registration gate — supervisor only, grantable in
  # settings («ثبت ابلاغ»); the form and POST /api/ablagh check it too.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v219 check-v219.js "$DRIVER/profile-v219" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.20: departments + fine-grained per-person permissions, roster card
  # rename («کارشناسان و راهبرها»), server/system coordination row.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v220 check-v220.js "$DRIVER/profile-v220" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.21: web servers, SSL + contracts, resource requests, setup projects,
  # management panel, login busy state, always-live page.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v221 check-v221.js "$DRIVER/profile-v221" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
  # v2.22: project linking (project = hub), website monitoring + traffic,
  # global app log + debug toggle, instant report builder, «پنل تنظیمات».
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v222 check-v222.js "$DRIVER/profile-v222" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.23: records pull every 5s (was 30s) — nothing else changes.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v223 check-v223.js "$DRIVER/profile-v223" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.24: bug fixes only — units gear supervisor-only (UI + server
  # refgate), single radius system, select colors, Samim print font,
  # bookAct guard, dark-theme yellow surfaces.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v224 check-v224.js "$DRIVER/profile-v224" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  TIMEOUT=1500 run_driver v225 check-v225.js "$DRIVER/profile-v225" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.27: QA audit fixes only — ticket chat filters (Q-TICKETS-01), global
  # search server results (Q-SEARCH-03), Enter hides dropdown (Q-SEARCH-02),
  # user tab label (Q-UI-01), settings render from showSettingsSection.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v227 check-v227.js "$DRIVER/profile-v227" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.28: session restore (27a), select theme + delivery wrap (27b/c),
  # bulk removal + person-form actions (28), roster->personnel link (29),
  # corporate-ابلاغ warning, role-net full-by-default + role-op narrow-by-default.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v228 check-v228.js "$DRIVER/profile-v228" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.29: audit fixes U-1..U-4 — fresh server (the v229 driver reuses the
  # v228 fixture IDs 0099887701..7703, so it must NOT share v228's server:
  # on the shared server V229-18/20/20b/21/26 fail on v228's leftovers).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v229 check-v229.js "$DRIVER/profile-v229" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.30: employment types (two ticks), chapter quiz, book gate, role seed,
  # login bg + AD settings, multi-select delivery filter, supervisor-log
  # hash-first login, post pencils, supervisor self-sufficiency. Fresh
  # server (the v230 driver reuses the v228 fixture IDs 0099887701..7704).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v230 check-v230.js "$DRIVER/profile-v230" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.31: remove «حذف اتصال» (item 41) + public phonebook on the login
  # page (item 42). Fresh server; the driver only logs in as supervisor
  # (1234) and disconnects at the end, so no fixture state is needed.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v231 check-v231.js "$DRIVER/profile-v231" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.32: live phonebook (item 43) + AD auto-sync (item 44) + org brand
  # (item 16) + AD group access (2d). Fresh server; the driver logs in as
  # supervisor and as operator 1149495006, so no fixture state is needed.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v232 check-v232.js "$DRIVER/profile-v232" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.33: ticket routing + management (item 46), categories/topics, phonebook
  # standards, org/personal mobile, new AD fields + write-back, AI agent mode
  # (item 45). Fresh server; the driver mutates routing fixtures and the AD
  # test user, so it must NOT share v232's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v233 check-v233.js "$DRIVER/profile-v233" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.34: RD-OP-07b fix (sup-only AD Office/OU update), expert ticket
  # scope (own scope + assigned), AD-lock warning at user-form save.
  # Fresh server; the driver mutates the AD test user and creates one
  # app fixture user, so it must NOT share v233's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v234 check-v234.js "$DRIVER/profile-v234" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.35: ticket categories = legacy system structure (9 cats / 52 topics,
  # راه ب) + migration of old tickets, searchable requester combo in the
  # ticket list. Fresh server; the driver mutates routing fixtures and
  # stages old-category data for the migration test, so it must NOT share
  # v234's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v235 check-v235.js "$DRIVER/profile-v235" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.36: system topology map (canvas|mind views, live-canvas rules) +
  # server/system identity fields (5 Excel groups) + automatic pool
  # membership. Fresh server; the driver mutates routing fixtures,
  # a server record and one roster scope, so it must NOT share v235's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v236 check-v236.js "$DRIVER/profile-v236" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v237 ]; then
  # v2.37-NAV: fresh server — the v237 driver moves a roster scope (org drag)
  # and restores it, so it must NOT share v236's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v237 check-v237.js "$DRIVER/profile-v237" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v238 ]; then
  # v2.38-DASHWIDGETS/PORTALAD: fresh server — the v238 driver edits the
  # supervisor dashboard layout and creates portal test users, so it must
  # NOT share v237's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v238 check-v238.js "$DRIVER/profile-v238" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v239 ]; then
  # v2.39-SKINS: fresh server — the v239 driver changes the supervisor skin
  # (per-user record) and reloads, so it must NOT share v238's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v239 check-v239.js "$DRIVER/profile-v239" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = v240 ]; then
  # v2.40-RESTOREPTS/PORTALMERGE: fresh server — the v240 driver creates
  # restore points, changes retention and the schedule, and logs in AD
  # employees (the M6 lockout at the end locks the IP for 60s), so it must
  # NOT share v239's server.
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v240 check-v240.js "$DRIVER/profile-v240" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = org ]; then
  # v2.25-ORG-FRESH: org needs a pristine server — the v225 driver changes
  # the supervisor password on the shared server (1234 -> NewSupPass123,
  # item-18 REAUTH test) and org logs in with the pilot password 1234, so
  # without a fresh server every org scenario aborts with 'supervisor login
  # failed' (battery 1 + battery 4). Same SERVER-FIRST pattern as the ui
  # drivers above. (No product change — test script only.)
  kill_server
  setup_server
  # S1 creates uid=new.employee in the test slapd; a previous run leaves it
  # behind (moved to OU=Region1) and the next create fails with LDAP 68.
  # Remove both possible DNs before the org scenarios (best-effort).
  for _dn in "cn=کارمند تازه سازمانی,OU=People,DC=shahrdari,DC=local" "cn=کارمند تازه سازمانی,OU=Region1,DC=shahrdari,DC=local"; do
    LDAPTLS_REQCERT=never ldapdelete -x -H ldap://127.0.0.1:1389 -D "cn=admin,dc=shahrdari,dc=local" -w testadmin "$_dn" 2>/dev/null || true
  done
  run_driver org check-org.js "$DRIVER/profile-org" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR" SRV_BIN="$U/staging/bin/kb-v2-linux"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = scale ]; then
  run_driver scale check-scale.js "$DRIVER/profile-scale"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = matrix ]; then
  # v2.13-SERVER-FIRST: the matrix logs in now — give it a pristine server
  # (the org scenarios mutated the roster/state before it).
  kill_server
  setup_server
  bash "$DRIVER/run-matrix.sh"
fi
if [ "$WHAT" = all ] || [ "$WHAT" = visual ]; then
  echo "===== visual QA ====="
  # v2.13-SERVER-FIRST: visual-qa logs in now and its mizito-board check
  # counts pilot tasks — a fresh server keeps the pilot baseline pristine.
  kill_server
  setup_server
  rm -rf "$DRIVER/profile-visual"
  W=1914 H=1020 PROFILE="$DRIVER/profile-visual" HTML="$HTML" OUT="$DRIVER/visual" SRV=http://127.0.0.1:3323 \
    timeout 300 "$ELECTRON" "$DRIVER/visual-qa.js" --no-sandbox > "$DRIVER/run-visual.log" 2>&1
  echo "   electron exit=$?"
  tail -8 "$DRIVER/run-visual.log"
  rm -rf "$DRIVER/profile-visual-v244"
  W=1914 H=1020 PROFILE="$DRIVER/profile-visual-v244" HTML="$HTML" OUT="$DRIVER/visual" SRV=http://127.0.0.1:3323 \
    timeout 300 "$ELECTRON" "$DRIVER/visual-v244.js" --no-sandbox > "$DRIVER/run-visual-v244.log" 2>&1
  echo "   electron exit=$?"
  tail -8 "$DRIVER/run-visual-v244.log"
fi
echo "===== run-v2.sh done ====="
