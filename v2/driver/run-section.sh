#!/usr/bin/env bash
# run-section.sh — آیتم ۲۵: اجرای تکه‌ای باتری (رسمی).
# هر بخش = یک درایور الکترون با سرور تست تازه (از راه run-one.sh)؛ ماک
# اولاما برای بخش‌های AI و KDC/keytab برای v215 خودکار است.
# Usage:
#   bash run-section.sh v227            # فقط v227
#   bash run-section.sh v224 v225       # چند بخش پشت سر هم
#   bash run-section.sh --list          # فهرست بخش‌ها
# گروه‌ها (go/org/scale/matrix/visual) اینجا نیستند: bash run-v2.sh <group>
# قانون (PENDING آیتم ۲۵): بعد از رفع یک فیل اول همان بخش تکی اجرا شود؛
# فقط پیش از تحویل نهایی یک باتری کامل گرفته شود.
# خروج غیرصفر اگر هر بخشی FAIL بدهد، الکترون غیرصفر بدهد، یا درایورش
# خط خلاصه با صفر خطا ندهد.
set -u
U="$(cd "$(dirname "$0")/.." && pwd)" # v2.77-CI-FIX: derive from script location (was hardcoded $HOME/workspace/kb-app/v2, gone on a fresh clone)
DRIVER="$U/driver"
WORK="$U/work"
MOCK_PID="$U/staging/mock-ollama.pid"

usage() {
  echo "Usage: bash run-section.sh [--list] <section> [<section> ...]"
  echo "Sections: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229 v230 v231 v232 v233 v234 v235 v236 v237 v238 v239 v240 v242 v243"
  echo "Groups (go/org/scale/matrix/visual): bash run-v2.sh <group>"
}

# section -> "script profile timeout needs_mock(0/1)"
section_spec() {
  case "$1" in
    unified)    echo "check-unified.js profile-v2 780 0" ;;
    regression) echo "check-regression.js profile-regression 780 0" ;;
    v2)         echo "check-v2.js profile-v2tests 780 0" ;;
    v244)       echo "check-v244.js profile-v244 780 0" ;;
    v25)        echo "check-v25.js profile-v25 780 1" ;;
    visual-v25) echo "visual-v25.js profile-v25-visual 780 1" ;;
    v26)        echo "check-v26.js profile-v26 780 0" ;;
    v27)        echo "check-v27.js profile-v27 1500 0" ;;
    v29)        echo "check-v29.js profile-v29 1500 1" ;;
    v210)       echo "check-v210.js profile-v210 1500 1" ;;
    v211)       echo "check-v211.js profile-v211 1500 1" ;;
    v212)       echo "check-v212.js profile-v212 1500 1" ;;
    v213)       echo "check-v213.js profile-v213 1500 1" ;;
    v214)       echo "check-v214.js profile-v214 1500 1" ;;
    v215)       echo "check-v215.js profile-v215 1500 1" ;;
    v216)       echo "check-v216.js profile-v216 1500 0" ;;
    v217)       echo "check-v217.js profile-v217 1500 0" ;;
    v218)       echo "check-v218.js profile-v218 1500 0" ;;
    v219)       echo "check-v219.js profile-v219 1500 0" ;;
    v220)       echo "check-v220.js profile-v220 1500 0" ;;
    v221)       echo "check-v221.js profile-v221 1500 0" ;;
    v222)       echo "check-v222.js profile-v222 1500 0" ;;
    v223)       echo "check-v223.js profile-v223 1500 0" ;;
    v224)       echo "check-v224.js profile-v224 1500 0" ;;
    v225)       echo "check-v225.js profile-v225 1500 0" ;;
    v227)       echo "check-v227.js profile-v227 1500 0" ;;
    v228)       echo "check-v228.js profile-v228 1500 0" ;;
    v229)       echo "check-v229.js profile-v229 1500 0" ;;
    v230)       echo "check-v230.js profile-v230 1500 0" ;;
    v231)       echo "check-v231.js profile-v231 1500 0" ;;
    v232)       echo "check-v232.js profile-v232 1500 0" ;;
    v233)       echo "check-v233.js profile-v233 1500 0" ;; # v2.58-AUDIT: spec was missing (run-section.sh stopped at v232/v234) — v233 never ran via run-section.sh
    v234)       echo "check-v234.js profile-v234 1500 0" ;;
    v235)       echo "check-v235.js profile-v235 1500 0" ;;
    v236)       echo "check-v236.js profile-v236 1500 0" ;;
    v237)       echo "check-v237.js profile-v237 1500 0" ;;
    v238)       echo "check-v238.js profile-v238 1500 0" ;; # v2.58-AUDIT: specs v238/v239/v240/v242/v243 added (were missing)
    v239)       echo "check-v239.js profile-v239 1500 0" ;;
    v240)       echo "check-v240.js profile-v240 1500 0" ;;
    v242)       echo "check-v242.js profile-v242 1500 0" ;;
    v243)       echo "check-v243.js profile-v243 1500 0" ;;
    *)          return 1 ;;
  esac
}

[ "${1:-}" = "--list" ] && { usage; exit 0; }
[ $# -eq 0 ] && { usage >&2; exit 2; }

# اعتبارسنجی همه بخش‌ها پیش از شروع (fail-loud، پیش از اینکه بخش اول بدود).
for s in "$@"; do
  section_spec "$s" >/dev/null || { echo "FATAL: unknown section '$s'" >&2; usage >&2; exit 2; }
done

# ماک اولاما فقط اگر بخشی به آن نیاز دارد (v25/visual-v25/v29..v215).
NEED_MOCK=0
for s in "$@"; do
  read -r _sc _pr _to _mk <<< "$(section_spec "$s")"
  [ "$_mk" = 1 ] && NEED_MOCK=1
done

stop_mock() {
  [ -f "$MOCK_PID" ] && kill "$(cat "$MOCK_PID")" 2>/dev/null || true
  rm -f "$MOCK_PID"
}
trap stop_mock EXIT

if [ "$NEED_MOCK" = 1 ]; then
  (python3 "$WORK/mock_ollama.py" --port 11434 > "$DRIVER/mock-ollama.log" 2>&1 & echo $! > "$MOCK_PID")
  for _i in $(seq 1 20); do sleep 0.5; curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break; done
  curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 || { echo "FATAL: mock Ollama did not come up on 11434" >&2; exit 1; }
fi

FAILED=""
for s in "$@"; do
  read -r _script _profile _timeout _mock <<< "$(section_spec "$s")"
  echo "===== section $s ====="
  if [ "$_mock" = 1 ]; then
    _out=$(TIMEOUT="$_timeout" bash "$DRIVER/run-one.sh" "$s" "$_script" "$_profile" MOCK=http://127.0.0.1:11434 2>&1)
  else
    _out=$(TIMEOUT="$_timeout" bash "$DRIVER/run-one.sh" "$s" "$_script" "$_profile" 2>&1)
  fi
  echo "$_out"
  # ملاک پاس: الکترون exit=0 + آخرین خط خلاصه صفر خطا + هیچ خط «FAIL ...».
  _log="$DRIVER/run-$s.log"
  _sum=$(grep -E "fails=[0-9]+|failures=[0-9]+|[0-9]+ fail" "$_log" 2>/dev/null | tail -1)
  _ok=0
  if echo "$_out" | grep -q "electron exit=0"     && ! grep -q "^FAIL " "$_log" 2>/dev/null     && echo "$_sum" | grep -qE "(fails=0([^0-9]|$)|failures=0([^0-9]|$)| 0 fail)"; then
    _ok=1
  fi
  if [ "$_ok" = 1 ]; then echo "SECTION $s: PASS"; else echo "SECTION $s: FAIL (see $_log)"; FAILED="$FAILED $s"; fi
done

if [ -n "$FAILED" ]; then
  echo "run-section.sh: FAILED sections:$FAILED"
  exit 1
fi
echo "run-section.sh: all sections PASS ($*)"
exit 0
