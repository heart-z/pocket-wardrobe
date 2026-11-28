#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Library/Android/sdk}}"
tools="${ANDROID_BUILD_TOOLS:-$sdk/build-tools/35.0.0}"
android="$sdk/platforms/android-35/android.jar"
output="${1:-$project/随身衣橱-0.1.1.apk}"
keystore="${WARDROBE_KEYSTORE:-$project/.local-signing/debug.keystore}"
java_bin="${JAVA_HOME:+$JAVA_HOME/bin/}"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

for path in "$android" "$tools/aapt2" "$tools/d8" "$tools/zipalign" "$tools/apksigner"; do
  if [ ! -f "$path" ]; then
    printf 'Android SDK component missing: %s\n' "$path" >&2
    exit 1
  fi
done

mkdir -p "$scratch/classes" "$scratch/dex" "$(dirname "$output")"
node "$project/web/build.mjs" --android "$scratch/assets"
"$tools/aapt2" compile --dir "$project/app/res" -o "$scratch/resources.zip"
"$tools/aapt2" link -o "$scratch/unsigned.apk" --manifest "$project/app/AndroidManifest.xml" \
  -I "$android" -A "$scratch/assets" "$scratch/resources.zip"

"${java_bin}javac" --release 8 -encoding UTF-8 -Xlint:-deprecation -classpath "$android" \
  -d "$scratch/classes" "$project"/app/java/cn/junsmart/wardrobe/*.java
"${java_bin}jar" cf "$scratch/classes.jar" -C "$scratch/classes" .
"$tools/d8" --release --min-api 26 --lib "$android" --output "$scratch/dex" "$scratch/classes.jar"
(cd "$scratch/dex" && zip -q -j "$scratch/unsigned.apk" ./*.dex)
"$tools/zipalign" -f -p 4 "$scratch/unsigned.apk" "$scratch/aligned.apk"

if [ ! -f "$keystore" ]; then
  mkdir -p "$(dirname "$keystore")"
  (umask 077 && "${java_bin}keytool" -genkeypair -keystore "$keystore" -storetype PKCS12 \
    -alias androiddebugkey -storepass android -keypass android -keyalg RSA -keysize 2048 \
    -validity 10000 -dname 'CN=Android Debug,O=Android,C=US')
fi
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias androiddebugkey \
  --ks-pass pass:android --key-pass pass:android --out "$scratch/signed.apk" "$scratch/aligned.apk"
"$tools/apksigner" verify --verbose "$scratch/signed.apk"
mv "$scratch/signed.apk" "$output"
printf 'APK: %s\n' "$output"
