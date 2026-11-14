#!/bin/bash
# بیلد دستی نسخه اندروید «پایگاه دانش راهبر سیستم» (پوسته WebView دور اپ وب v2.4)
# خروجی: dist/payeghedanesh-v1.1.apk (امضاشده)
# گریدل روی این ماشین دی‌مونش بالا نمی‌آید؛ بیلد دستی با همان الگوی
# ~/workspace/todoapp/build-manual.sh است:
#   kotlinc اصلی در kotlin-2.0.21 (اجرای مستقیم با kotlin-compiler-embeddable)
#   aapt از build-tools 34.0.0 (ورودی -M حتماً باید دقیقاً AndroidManifest.xml باشد)
#   d8 از r8-8.13.23.jar (نه d8 بیلدتولز — روی بعضی کلاس‌ها NPE می‌دهد)
set -e
set -o pipefail
cd "$(dirname "$0")"

SDK=~/workspace/android-sdk
BT=$SDK/build-tools/34.0.0
AJAR=$SDK/platforms/android-34/android.jar
KC_EMBED=libs/kotlin-compiler-embeddable-2.0.21.jar
KLIB=~/workspace/android-toolchain/kotlin-2.0.21/kotlinc/lib
KOTLINC="java -cp $KC_EMBED:$KLIB/kotlin-stdlib.jar:$KLIB/kotlin-script-runtime.jar:$KLIB/kotlin-reflect.jar:$KLIB/kotlinx-coroutines-core-jvm.jar:$KLIB/trove4j.jar:$KLIB/annotations-13.0.jar org.jetbrains.kotlin.cli.jvm.K2JVMCompiler"
export PATH=~/workspace/android-toolchain/jdk17/bin:$BT:$PATH

APP_ID=com.boushprime.payeghedanesh
VERSION_CODE=3
VERSION_NAME=1.1.1
KS=keys/payeghedanesh.keystore
KALIAS=payeghedanesh

# --- کلید امضا: ماندگار داخل خود پروژه (هرگز /tmp یا ~/.android) ---
# درس گذشته: گم‌شدن کلید یعنی نسخه بعد نمی‌تواند به‌عنوان آپدیت نصب شود.
if [ ! -f "$KS" ]; then
  echo "== 0) ساخت کلید امضای تازه در keys/"
  mkdir -p keys
  KSPASS=$(head -c 18 /dev/urandom | base64 | tr -d '/+=' | head -c 24)
  cat > keys/signing.conf <<EOF
# رمز کی‌استور امضا — محرمانه؛ فقط همین پروژه از آن استفاده می‌کند.
KEYSTORE_PASSWORD=$KSPASS
KEY_ALIAS=$KALIAS
EOF
  cat > keys/README-fa.md <<EOF
# کلید امضای نسخه اندروید پایگاه دانش

- فایل کلید: \`payeghedanesh.keystore\`
- الیاس: \`$KALIAS\`
- رمز کی‌استور و رمز کلید (یکی هستند): \`$KSPASS\`
- الگوریتم: RSA 2048، اعتبار ۱۰۰۰۰ روز
- این کلید را هرگز حذف یا عوض نکن — نسخه‌های بعدی باید با همین کلید امضا شوند،
  وگرنه اندروید نصب آن‌ها را به‌عنوان به‌روزرسانی رد می‌کند (Signature mismatch)
  و کاربر مجبور به حذف و نصب دوباره + از دست رفتن دیتای محلی می‌شود.
- بکاپ این پوشه را جدا نگه دار.
EOF
  keytool -genkeypair -v -keystore "$KS" -alias "$KALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KSPASS" -keypass "$KSPASS" \
    -dname "CN=Vahid Boush, OU=IT, O=Arak Municipality, L=Arak, C=IR"
  echo "   کلید ساخته شد؛ رمز در keys/README-fa.md ثبت شد"
fi
# رمز را همیشه از signing.conf بخوان — هم در ساخت تازه، هم در بیلدهای بعدی
# shellcheck disable=SC1091
source keys/signing.conf
: "${KEYSTORE_PASSWORD:?رمز کی‌استور در keys/signing.conf نیست}"

echo "== 1) aapt package (منابع + R.java)"
rm -rf build/gen build/base.apk
mkdir -p build/gen
aapt package -f -m -M app/src/main/AndroidManifest.xml -S app/src/main/res \
    -I "$AJAR" -J build/gen -F build/base.apk --auto-add-overlay \
    --version-code "$VERSION_CODE" --version-name "$VERSION_NAME"
echo "   R.java: $(find build/gen -name 'R.java' | wc -l)"

echo "== 2) javac R.java"
rm -rf build/classes && mkdir -p build/classes
find build/gen -name "*.java" > build/java.list
javac -source 8 -target 8 -nowarn -cp "$AJAR" -d build/classes @build/java.list

echo "== 3) kotlinc"
rm -rf build/kt-classes && mkdir -p build/kt-classes
$KOTLINC app/src/main/java/com/boushprime/payeghedanesh/MainActivity.kt \
    -cp "$AJAR:build/classes:$KLIB/kotlin-stdlib.jar" \
    -d build/kt-classes -jvm-target 1.8 -nowarn
echo "   کلاس‌های کاتلین: $(find build/kt-classes -name '*.class' | wc -l)"

echo "== 4) d8"
rm -rf build/dex && mkdir -p build/dex
(cd build/kt-classes && zip -q -r ../app-classes.jar .)
(cd build/classes && zip -q -r ../r-classes.jar .)
java -cp ~/workspace/android-toolchain/r8/r8-8.13.23.jar com.android.tools.r8.D8 \
    --lib "$AJAR" --min-api 26 --output build/dex \
    build/app-classes.jar build/r-classes.jar "$KLIB/kotlin-stdlib.jar"
ls build/dex/

echo "== 5) package + align + sign"
cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q ../unsigned.apk classes*.dex)
zipalign -f 4 build/unsigned.apk build/aligned.apk
mkdir -p dist
OUT="dist/payeghedanesh-v${VERSION_NAME}.apk"
apksigner sign --ks "$KS" --ks-pass pass:"$KEYSTORE_PASSWORD" \
    --key-pass pass:"$KEYSTORE_PASSWORD" --out "$OUT" build/aligned.apk

echo "== 6) verify"
apksigner verify --print-certs "$OUT"
aapt dump badging "$OUT" | head -8
zipalign -c 4 "$OUT" && echo "zipalign OK"
ls -la "$OUT"
md5sum "$OUT"
