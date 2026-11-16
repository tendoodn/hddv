#!/usr/bin/env bash
set -euo pipefail
# Isolated AutoTax Android build on Vercel; source is checked out by Git integration.
# No signing credentials in repo/artifacts/logs.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${TMPDIR:-/tmp}/autotax-android-v12302"
mkdir -p "$WORK" "$ROOT/apk-dist"
export GRADLE_USER_HOME="$WORK/gradle-cache"

if ! command -v javac >/dev/null 2>&1 || ! javac -version 2>&1 | grep -q '17\.'; then
  echo "Installing reviewed JDK 17 from Eclipse Temurin"
  curl --fail --location --retry 3 --silent --show-error \
    "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse" \
    -o "$WORK/jdk.tar.gz"
  mkdir -p "$WORK/java"
  tar -xf "$WORK/jdk.tar.gz" -C "$WORK/java" --strip-components=1
  export JAVA_HOME="$WORK/java"
  export PATH="$JAVA_HOME/bin:$PATH"
fi
java -version

export ANDROID_HOME="$WORK/android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
mkdir -p "$ANDROID_HOME/cmdline-tools/latest"
curl --fail --location --retry 3 --silent --show-error \
 "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" \
 -o "$WORK/android-tools.zip"
unzip -q "$WORK/android-tools.zip" -d "$WORK/tools"
cp -R "$WORK/tools/cmdline-tools/." "$ANDROID_HOME/cmdline-tools/latest/"
yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null || true
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-35" "build-tools;35.0.0"

curl --fail --location --retry 3 --silent --show-error \
 "https://services.gradle.org/distributions/gradle-8.10.2-bin.zip" -o "$WORK/gradle.zip"
unzip -q "$WORK/gradle.zip" -d "$WORK"
"$WORK/gradle-8.10.2/bin/gradle" --no-daemon -p "$ROOT/android-lite" \
  :app:assembleLiteRelease :app:assembleFullRelease
BL="$ROOT/android-lite/app/build/outputs/apk"
ALIGN="$ANDROID_HOME/build-tools/35.0.0/zipalign"
SIGN="$ANDROID_HOME/build-tools/35.0.0/apksigner"
# Never serve unsigned APK under a production name.
if [[ -z "${AUTOTAX_APK_SIGNING_KEY_B64:-}" || -z "${AUTOTAX_APK_SIGNING_CERT_B64:-}" ]]; then
  echo "SIGNING_SECRETS_NOT_CONFIGURED: add encrypted Vercel project env vars."
  exit 25
fi
umask 077
printf '%s' "$AUTOTAX_APK_SIGNING_KEY_B64" | base64 --decode > "$WORK/private-key.pem"
printf '%s' "$AUTOTAX_APK_SIGNING_CERT_B64" | base64 --decode > "$WORK/signing-cert.pem"
trap 'rm -f "$WORK/private-key.pem" "$WORK/signing-cert.pem"' EXIT
for edition in lite full; do
  input="$BL/$edition/release/app-$edition-release-unsigned.apk"
  [[ -s "$input" ]] || { echo "Missing unsigned $edition APK";exit 33;}
  "$ALIGN" -f -p 4 "$input" "$WORK/$edition-aligned.apk"
  if [[ "$edition" == lite ]]; then name="AutoTax_Lite_V1.2.30.2.apk";else name="AutoTax_V1.2.30.2.apk";fi
  "$SIGN" sign --key "$WORK/private-key.pem" --cert "$WORK/signing-cert.pem" \
    --out "$ROOT/apk-dist/$name" "$WORK/$edition-aligned.apk"
  "$SIGN" verify --verbose --print-certs "$ROOT/apk-dist/$name" | grep -E 'Verified|certificate SHA-256 digest' || exit 35
  test -s "$ROOT/apk-dist/$name"
done
echo 'Signed APK release 1.2.30.2 generated for both editions.'
cat > "$ROOT/apk-dist/index.html" <<'HTML'
<!doctype html><html lang="vi"><meta charset="utf-8"><title>AutoTax 1.2.30.2 – APK</title>
<h1>AutoTax Android 1.2.30.2</h1>
<p>Hai tệp APK ký cùng chứng chỉ chính thức:</p><ul>
<li><a href="AutoTax_V1.2.30.2.apk">AutoTax đầy đủ</a></li>
<li><a href="AutoTax_Lite_V1.2.30.2.apk">AutoTax Lite</a></li>
</ul></html>
HTML
