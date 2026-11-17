#!/usr/bin/env python3
# patch_v230_runsection.py — register the v230 battery section in run-v2.sh
# and driver/run-section.sh (fresh server: the v230 driver reuses the
# v228 fixture IDs 0099887701..7704). Anchor-based, idempotent, fail-loud.
import sys

MARK = 'v2.30-RUNSEC'


def rep(s, old, new, what):
    if new and new in s:
        print(f'SKIP {what} (already applied)')
        return s
    if old not in s:
        if not new:
            print(f'SKIP {what} (already applied)')
            return s
        print(f'FAIL {what}: anchor not found')
        sys.exit(1)
    n = s.count(old)
    if n != 1:
        print(f'FAIL {what}: anchor found {n} times (expected 1)')
        sys.exit(1)
    print(f'OK {what}')
    return s.replace(old, new)


def patch(path, pairs):
    s = open(path, encoding='utf-8').read()
    for old, new, what in pairs:
        s = rep(s, old, new, what)
    open(path, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    import os
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    patch('run-v2.sh', [
        ("""  echo "بخش‌ها: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229\"""",
         """  echo "بخش‌ها: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229 v230\"""",
         'runsec-list'),
        ("""  TIMEOUT=1500 run_driver v229 check-v229.js "$DRIVER/profile-v229" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi""",
         """  TIMEOUT=1500 run_driver v229 check-v229.js "$DRIVER/profile-v229" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
  # v2.30: employment types (two ticks), chapter quiz, book gate, role seed,
  # login bg + AD settings, multi-select delivery filter, supervisor-log
  # hash-first login, post pencils, supervisor self-sufficiency. Fresh
  # server (the v230 driver reuses the v228 fixture IDs 0099887701..7704).
  kill_server
  setup_server
  TIMEOUT=1500 run_driver v230 check-v230.js "$DRIVER/profile-v230" SRV=http://127.0.0.1:3323 SRV_DIR="$SRV_DIR"
fi""",
         'runsec-v230-block'),
    ])
    patch('driver/run-section.sh', [
        ("""  echo "Sections: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229\"""",
         """  echo "Sections: unified regression v2 v244 v25 visual-v25 v26 v27 v29 v210 v211 v212 v213 v214 v215 v216 v217 v218 v219 v220 v221 v222 v223 v224 v225 v227 v228 v229 v230\"""",
         'runsec-list'),
        ("""    v229)       echo "check-v229.js profile-v229 1500 0" ;;""",
         """    v229)       echo "check-v229.js profile-v229 1500 0" ;;
    v230)       echo "check-v230.js profile-v230 1500 0" ;;""",
         'runsec-v230-case'),
    ])
    print(f'patch_v230_runsection ({MARK}) DONE')
