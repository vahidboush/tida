#!/bin/bash
# بسته‌بندی سورس کامل v2.30 — staging با hardlink، بعد zip
# اجرا: bash package_source_v230.sh
# خروجی: dist/payegeh-danesh-v2.30-source.zip (نام محلی ASCII؛ نام درایو فارسی با --name داده می‌شود)
set -euo pipefail
V2=~/workspace/kb-app/v2
STAGE="$V2/dist-src-v230-staging"
ROOT="$STAGE/payegeh-danesh-v2.30-source"
ZIP="$V2/dist/payegeh-danesh-v2.30-source.zip"

rm -rf "$STAGE" "$ZIP"
mkdir -p "$ROOT/docs" "$ROOT/learning-doc"

# --- work/ : سرور Go کامل، منهای خروجی‌های بیلد ---
cp -rl "$V2/work" "$ROOT/work"
rm -f "$ROOT/work/kb-server" "$ROOT/work/kb-v2-linux" "$ROOT/work/kb-v2-windows.exe" "$ROOT/work/kb-server.test"
rm -rf "$ROOT/work/_verify" "$ROOT/work/__pycache__"
find "$ROOT/work" -name 'kb-data.db*' -delete || true

# --- driver/ : کامل، منهای پروفایل‌های الکترون (کش اجرایی — در همه سطوح)، لاگ‌ها، admin.jsonهای تستی، دیتای سرور تستی ---
cp -rl "$V2/driver" "$ROOT/driver"
find "$ROOT/driver" -type d -name 'profile-*' -exec rm -rf {} + 2>/dev/null || true
find "$ROOT/driver" -name '*.log' -delete
find "$ROOT/driver" -name 'admin.json' -delete
find "$ROOT/driver" -name 'kb-data*' -delete
find "$ROOT/driver" -name '*.migrated*' -delete
find "$ROOT/driver" -name '__pycache__' -type d -exec rm -rf {} + 2>/dev/null || true

# --- اسکریپت‌ها و اسناد ریشه v2 ---
cp -rl "$V2/build_v2.py" "$V2/patch_"*.py "$V2/package_"*.py "$V2/apply_patch"*.py \
  "$V2/insert_"*.py "$V2/fix_"*.py "$V2/bump_"*.py "$V2/build_test.py" \
  "$V2/ensure-test-env.sh" "$V2/run-v2.sh" "$V2/run-v216-standalone.sh" "$V2/start-test-server.sh" "$ROOT/" 2>/dev/null || true
cp -rl "$V2/REPORT-fa.md" "$V2/v230-PLAN-fa.md" "$V2/restart-history.md" "$V2/SECURITY-AUDIT-fa.md" \
  "$V2/soc2-test-checklist.md" "$V2/soc2-readiness-fa.md" "$V2/mizito-port-PLAN-fa.md" \
  "$V2/lan-security-report-fa.md" "$ROOT/"
cp -rl "$V2/login-bg.jpg" "$V2/media-generation-login-bg-tile-0-e51f3134-bedf-45a9-a534-53e3fbbae686.jpg" \
  "$V2/media-generation-login-bg-tile-1794733593.json" "$ROOT/" 2>/dev/null || true
cp -rl "$V2/mizito-guide" "$V2/server" "$ROOT/"
cp -rl "$V2/pilot-data" "$ROOT/"
find "$ROOT/pilot-data" -name '__pycache__' -type d -exec rm -rf {} + 2>/dev/null || true
cp -rl "$V2/ldap-test" "$ROOT/"
rm -rf "$ROOT/ldap-test/certs"   # کلید خصوصی TLS تستی — بیرون می‌ماند

# --- اسناد بیرون v2 ---
cp -rl ~/workspace/kb-app/PENDING-ITEMS-fa.md "$ROOT/docs/"
cp -rl ~/workspace/kb-app/repo-src/HANDOVER.md ~/workspace/kb-app/repo-src/README.md "$ROOT/docs/"
cp -rl ~/workspace/kb-app/repo-src/server/README-fa.txt "$ROOT/docs/server-README-fa.txt"

# --- سند یادگیری تا v2.30 (md5 راستی‌آزمایی‌شده: fbea248d080097c1cb87bd1774ec2176) ---
cp -rl ~/workspace/your_files/داکیومنت-یادگیری-پایگاه-دانش.pdf "$ROOT/learning-doc/"
cp -rl ~/workspace/kb-app/learning-doc/learning-doc.html "$ROOT/learning-doc/"

echo "--- staging done ---"
find "$ROOT" -type f | wc -l
du -sh "$ROOT"
echo "--- exclusion checks (all must be 0, else abort) ---"
FAIL=0
for pat in 'kb-data*' '*.migrated*' 'admin.json' 'profile-*'; do
  n=$(find "$ROOT" -name "$pat" | wc -l); echo "$pat: $n"; [ "$n" -ne 0 ] && FAIL=1
done
n=$(find "$ROOT/driver" -name '*.log' | wc -l); echo "*.log under driver: $n"; [ "$n" -ne 0 ] && FAIL=1
n=$(find "$ROOT" \( -name '*.pem' -o -name '*.key' \) | wc -l); echo "*.pem/*.key: $n"; [ "$n" -ne 0 ] && FAIL=1
n=$(find "$ROOT" -maxdepth 1 \( -name 'phonebook' -o -name 'dist' -o -name 'staging' -o -name 'electron' \) | wc -l); echo "phonebook/dist/staging: $n"; [ "$n" -ne 0 ] && FAIL=1
[ "$FAIL" -ne 0 ] && { echo "EXCLUSION CHECK FAILED — aborting before zip"; exit 1; }

cd "$STAGE"
zip -r -q "$ZIP" payegeh-danesh-v2.30-source
echo "--- zip done ---"
ls -la "$ZIP"
md5sum "$ZIP"
python3 -c "import zipfile;z=zipfile.ZipFile('$ZIP');print('entries:',len(z.namelist()));print('testzip:',z.testzip())"
