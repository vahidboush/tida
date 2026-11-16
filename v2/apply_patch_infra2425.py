#!/usr/bin/env python3
"""apply_patch_infra2425.py — آیتم‌های ۲۴ و ۲۵ (باتری خودترمیم + باتری تکه‌تکه).

- run-v2.sh: قلاب خودترمیم ensure_env (آیتم ۲۴) + گارد --only (آیتم ۲۵).
- driver/run-one.sh: همان قلاب + KDC/keytab در setup_server (تا v215 تکی معتبر شود).
- driver/run-section.sh: اسکریپت تازه برای اجرای تکه‌ای (آیتم ۲۵).

Idempotent: اگر مارکر باشد، rep رد می‌شود. Fail-loud: اگر لنگر پیدا نشود،
sys.exit(1). هیچ تغییری در قالب/سرور Go/HTML نیست؛ نسخه بامپ نمی‌شود.
"""
import sys
from pathlib import Path

U = Path("/home/hatch/workspace/kb-app/v2")
DRIVER = U / "driver"

ENSURE_ENV = '''# ---- آیتم ۲۴ — باتری خودترمیم (v2.27-INFRA-24) ----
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
'''

ONLY_GUARD = '''# ---- آیتم ۲۵ — اجرای تکه‌ای (v2.27-INFRA-25) ----
# run-v2.sh --only ندارد؛ برای اجرای فقط یک/چند بخش از run-section.sh
# استفاده کن. اگر کسی --only را اشتباه تایپ کند، به‌جای دویدن کل باتری
# (~۲۸ دقیقه) با پیام واضح متوقف می‌شود.
if [ "${1:-}" = "--only" ]; then
  echo "run-v2.sh --only پشتیبانی نمی‌شود — برای اجرای تکه‌ای: bash driver/run-section.sh <section> [...]"
  echo "بخش‌ها: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227"
  echo "گروه‌ها (go/org/scale/matrix/visual): bash run-v2.sh <group>"
  exit 2
fi
'''

RUN_SECTION = '''#!/usr/bin/env bash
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
U="$HOME/workspace/kb-app/v2"
DRIVER="$U/driver"
WORK="$U/work"
MOCK_PID="$U/staging/mock-ollama.pid"

usage() {
  echo "Usage: bash run-section.sh [--list] <section> [<section> ...]"
  echo "Sections: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227"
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
  if echo "$_out" | grep -q "electron exit=0" \
    && ! grep -q "^FAIL " "$_log" 2>/dev/null \
    && echo "$_sum" | grep -qE "(fails=0([^0-9]|$)|failures=0([^0-9]|$)| 0 fail)"; then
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
'''


def rep(path: Path, anchor: str, new: str, marker: str) -> bool:
    text = path.read_text()
    if marker in text:
        print(f"SKIP {path.name}: {marker} already present")
        return False
    if anchor not in text:
        print(f"FATAL: anchor not found in {path}: {anchor[:60]!r}")
        sys.exit(1)
    path.write_text(text.replace(anchor, new + anchor, 1))
    print(f"OK {path.name}: inserted {marker}")
    return True


def main() -> None:
    changed = 0

    # 1. run-v2.sh — قلاب خودترمیم + گارد --only، بعد از خط WHAT.
    p = U / "run-v2.sh"
    if rep(p, 'WHAT="${1:-all}"\n',
           ONLY_GUARD + "\n" + ENSURE_ENV + "\n", "v2.27-INFRA-24"):
        changed += 1

    # 2. run-one.sh — همان قلاب، بعد از خط HTML.
    p = DRIVER / "run-one.sh"
    if rep(p, 'HTML="file://$WORK/built-v2.html"\n',
           "\n" + ENSURE_ENV + "\n", "v2.27-INFRA-24"):
        changed += 1

    # 3. run-one.sh — KDC/keytab در setup_server (تا v215 تکی معتبر شود).
    text = p.read_text()
    if "v2.27-INFRA-25" in text:
        print("SKIP run-one.sh: v2.27-INFRA-25 already present")
    else:
        anchor = '  (cd "$SRV_DIR" && ./kb-server -port "$PORT" > server.log 2>&1 &)'
        if anchor not in text:
            print(f"FATAL: anchor not found in {p}: {anchor[:60]!r}")
            sys.exit(1)
        new = ('  # v2.15: KDC + keytab مثل run-v2.sh (v2.27-INFRA-25) — بدون این،\n'
               '  # run-one.sh v215 نامعتبر است (keytab نمی‌دهد).\n'
               '  bash "$U/staging/krb5-test/ensure-kdc.sh" || echo "WARNING: test KDC setup failed (v215 needs it)"\n'
               '  (cd "$SRV_DIR" && ./kb-server -port "$PORT" -kerberos-keytab "$U/staging/krb5-test/kb.keytab" -kerberos-realm KB.TEST > server.log 2>&1 &)')
        p.write_text(text.replace(anchor, new, 1))
        print("OK run-one.sh: inserted v2.27-INFRA-25 (KDC/keytab)")
        changed += 1

    # 4. run-section.sh تازه (فقط اگر نیست).
    p = DRIVER / "run-section.sh"
    if p.exists():
        print("SKIP run-section.sh: already exists")
    else:
        p.write_text(RUN_SECTION)
        p.chmod(0o755)
        print("OK run-section.sh: created")
        changed += 1

    print(f"done: {changed} change(s)")


if __name__ == "__main__":
    main()
