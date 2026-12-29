#!/usr/bin/env bash
# Builds the Finances Android app (APK) without Gradle.
# Needs: a JDK, and an Android SDK with platforms/android-35 and build-tools/35.0.0.
# Usage: ANDROID_HOME=/path/to/sdk KEYSTORE=/path/to/finances.jks KS_PASS=... ./build.sh <versionCode> <versionName>
set -euo pipefail
cd "$(dirname "$0")"
VC="${1:-1}"; VN="${2:-1.0}"
: "${ANDROID_HOME:?set ANDROID_HOME}"; : "${KEYSTORE:?set KEYSTORE}"; : "${KS_PASS:?set KS_PASS}"
BT="$ANDROID_HOME/build-tools/35.0.0"; JAR="$ANDROID_HOME/platforms/android-35/android.jar"
OUT=build
rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes"
"$BT/aapt2" compile --dir res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest AndroidManifest.xml \
  --min-sdk-version 27 --target-sdk-version 34 --version-code "$VC" --version-name "$VN" \
  --java "$OUT/gen" "$OUT/res.zip"
javac -nowarn -source 11 -target 11 -encoding UTF-8 -classpath "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java') 2>&1 | grep -v "bootstrap class path\|^warning\|^1 warning" || true
[ -f "$OUT/classes/com/financetracker/app/MainActivity.class" ] || { echo "Java compile failed"; exit 1; }
"$BT/d8" --min-api 27 --lib "$JAR" --output "$OUT" $(find "$OUT/classes" -name '*.class')
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT" && zip -q -j unsigned.apk classes.dex)
"$BT/zipalign" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KS_PASS --out "$OUT/finances.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/finances.apk" && echo "Built $OUT/finances.apk"
