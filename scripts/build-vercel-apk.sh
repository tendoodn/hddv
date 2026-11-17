#!/usr/bin/env bash
set -euo pipefail
# Isolated AutoTax Android build on Vercel; source is checked out by Git integration.
# No signing credentials in repo/artifacts/logs.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${TMPDIR:-/tmp}/autotax-android-v12304"
mkdir -p "$WORK" "$ROOT/apk-dist"
export GRADLE_USER_HOME="$WORK/gradle-cache"
# Offline regression checks before loading any signing material into the build.
node --test "$ROOT/cloudflare/pages/android-download-12304-regression.test.mjs" \
  "$ROOT/cloudflare/pages/email-auth-12304-regression.test.mjs"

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
if [[ -z "${AUTOTAX_SIGNING_PACKAGE_B64:-}" ]]; then
  echo "SIGNING_SECRET_NOT_CONFIGURED: a reviewed encrypted Vercel environment variable is required."
  exit 25
fi
umask 077
node - "$WORK/private-key.pem" "$WORK/signing-cert.pem" <<'NODE'
const fs=require('node:fs'), zlib=require('node:zlib');
const encoded=process.env.AUTOTAX_SIGNING_PACKAGE_B64||'';
const payload=zlib.gunzipSync(Buffer.from(encoded,'base64'));
if(payload.length<1800||payload.length>12000)throw Error('Invalid signing secret size');
const keyLength=payload.readUInt32BE(0);
if(keyLength<1000||keyLength>5000||payload.length-keyLength-4<500)
 throw Error('Invalid signing secret lengths');
const toPem=(label,raw)=>'-----BEGIN '+label+'-----\n'+
 (raw.toString('base64').match(/.{1,64}/g)||[]).join('\n')+
 '\n-----END '+label+'-----\n';
// Android apksigner --key accepts PKCS#8 DER bytes (not a PEM wrapper).
fs.writeFileSync(process.argv[2],payload.subarray(4,4+keyLength),{mode:0o600});
fs.writeFileSync(process.argv[3],toPem('CERTIFICATE',payload.subarray(4+keyLength)),{mode:0o600});
payload.fill(0);
NODE
trap 'rm -f "$WORK/private-key.pem" "$WORK/signing-cert.pem"' EXIT
for edition in lite full; do
  input="$BL/$edition/release/app-$edition-release-unsigned.apk"
  [[ -s "$input" ]] || { echo "Missing unsigned $edition APK";exit 33;}
  "$ALIGN" -f -p 4 "$input" "$WORK/$edition-aligned.apk"
  if [[ "$edition" == lite ]]; then name="AutoTax_Lite_V1.2.30.4.apk";else name="AutoTax_V1.2.30.4.apk";fi
  "$SIGN" sign --key "$WORK/private-key.pem" --cert "$WORK/signing-cert.pem" \
    --out "$ROOT/apk-dist/$name" "$WORK/$edition-aligned.apk"
  apk="$ROOT/apk-dist/$name"
  verification="$("$SIGN" verify --verbose --print-certs "$apk")" || exit 35
  printf '%s\n' "$verification" | grep -E 'Verified|certificate SHA-256 digest'
  expected_cert='3ee230d0a99c57160d4b84115682152de7485ae6e07d002ad3b9241951cdb8e9'
  if ! printf '%s\n' "$verification" | grep -Fq "Signer #1 certificate SHA-256 digest: $expected_cert"; then
    echo "CERTIFICATE_MISMATCH: refusing publication of $name"; exit 36
  fi
  if ! printf '%s\n' "$verification" | grep -Fq 'Verified using v2 scheme (APK Signature Scheme v2): true' ||
     ! printf '%s\n' "$verification" | grep -Fq 'Verified using v3 scheme (APK Signature Scheme v3): true'; then
    echo "APK_SIGNATURE_SCHEME_MISSING: $name"; exit 37
  fi
  if [[ "$edition" == lite ]]; then app_id='top.tracuuhoadon.autotaxlite'; else app_id='top.tracuuhoadon.autotaxlite.full'; fi
  apk_badging="$("$ANDROID_HOME/build-tools/35.0.0/aapt" dump badging "$apk" | awk 'NR==1{print}')"
  if [[ "$apk_badging" != *"name='$app_id'"* ||
        "$apk_badging" != *"versionCode='1230400'"* ||
        "$apk_badging" != *"versionName='1.2.30.4'"* ]]; then
    echo "APK_MANIFEST_MISMATCH: refusing publication of $name"; exit 38
  fi
  test -s "$apk"
  printf 'SIGNED_APK_ARTIFACT %s package=%s sha256=%s\n' "$name" "$app_id" "$(sha256sum "$apk" | cut -d ' ' -f 1)"
done
# Export a lossless textual APK transport for connected artifact handoff.
# These are public release binaries, never signing secrets.
for apk in "$ROOT/apk-dist/"*.apk; do
  base64 -w 0 "$apk" > "$apk.b64.txt"
  sha256sum "$apk" | awk '{print $1}' > "$apk.sha256"
done
echo 'Signed APK release 1.2.30.4 generated for both editions.'
cat > "$ROOT/apk-dist/index.html" <<'HTML'
<!doctype html><html lang="vi"><meta charset="utf-8"><title>AutoTax 1.2.30.4 – APK</title>
<h1>AutoTax Android 1.2.30.4</h1>
<p>Hai tệp APK ký cùng chứng chỉ chính thức:</p><ul>
<li><a href="AutoTax_V1.2.30.4.apk">AutoTax đầy đủ</a></li>
<li><a href="AutoTax_Lite_V1.2.30.4.apk">AutoTax Lite</a></li>
</ul></html>
HTML
