#!/bin/bash
# Tries the app on an Android phone: makes a phone of the given Android version (an emulator), builds the app
# with a server of its own, and runs a test on it: widgets.mjs, or a half of alarm.mjs. For GitHub's computers; see
# widget-app.yml.
#   android/test/phone.sh 35 google_apis widgets|alarm-1|alarm-2
set -euo pipefail
cd "$(dirname "$0")"
API=$1 KIND=${2:-default} WHAT=${3:-widgets} IMAGE="system-images;android-$1;${2:-default};x86_64"
SDK=$ANDROID_HOME/cmdline-tools/latest/bin
TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
JAR=$ANDROID_HOME/platforms/android-35/android.jar
export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
# one tool makes the phone and another starts it: both have to look in the same place
export ANDROID_USER_HOME=$HOME/.android ANDROID_AVD_HOME=$HOME/.android/avd
mkdir -p "$ANDROID_AVD_HOME"

echo "::group::The phone: Android API $API ($KIND)"
yes 2>/dev/null | "$SDK/sdkmanager" --licenses >/dev/null || true
"$SDK/sdkmanager" --install emulator platform-tools "platforms;android-35" "platforms;android-26" "$IMAGE" | grep -v '%' || true
echo no | "$SDK/avdmanager" create avd -n phone -k "$IMAGE" -d pixel_4 --force
start() { emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -camera-back none -memory 3072 ${ACCEL:-} > /tmp/emulator.log 2>&1 & PHONE=$!; }
start
trap 'kill $PHONE 2>/dev/null || true' EXIT
echo "::endgroup::"

echo "::group::The apps"
# nothing newer than Android 8 may be used by mistake: it has to build against Android 8 as well. What only newer
# phones have is in Newer.java, and nowhere else
JAR_26=$ANDROID_HOME/platforms/android-26/android.jar
TEST=1 SERVER=http://10.0.2.2:8787/widget ../build.sh
mkdir -p /tmp/t26 /tmp/newer && javac -nowarn -encoding UTF-8 --release 11 -classpath "$JAR" -d /tmp/newer $(find ../src -name Newer.java)
javac -nowarn -encoding UTF-8 --release 11 -classpath "$JAR_26:/tmp/newer" -d /tmp/t26 $(find ../build/gen ../src -name '*.java' ! -name Newer.java)
W=/tmp/webapk; rm -rf $W; mkdir -p $W/cls $W/dex
"$TOOLS/aapt2" link -I "$JAR" --manifest centrala/AndroidManifest.xml --version-code 1 --version-name 1 -o $W/c.apk
javac -nowarn --release 11 -classpath "$JAR" -d $W/cls centrala/Main.java
"$TOOLS/d8" --release --min-api 26 --lib "$JAR" --output $W/dex $(find $W/cls -name '*.class')
(cd $W/dex && zip -q ../c.apk classes.dex)
"$TOOLS/zipalign" -f 4 $W/c.apk $W/centrala.apk
# a key for this one test
keytool -genkeypair -keystore /tmp/test.p12 -storetype PKCS12 -storepass testtest -alias t -keyalg EC -groupname secp256r1 -validity 30 -dname "CN=test" 2>/dev/null
# the version that is on people's phones now: as the last signed one was, built for this test
OLD=; LAST=$(git log -1 --format=%H -- ../../centrala-widget.apk)
if [ -n "$LAST" ]; then
  rm -rf /tmp/old && git -C ../.. archive "$LAST" android index.html --prefix=old/ | tar -x -C /tmp
  TEST=1 SERVER=http://10.0.2.2:8787/widget /tmp/old/android/build.sh && OLD=/tmp/old/android/build/centrala-widget.apk
fi
for a in ../build/centrala-widget.apk $W/centrala.apk $OLD; do "$TOOLS/apksigner" sign --ks /tmp/test.p12 --ks-pass pass:testtest "$a"; done
echo "::endgroup::"

up() {
  echo "Waiting for the phone to start"
  for i in $(seq 1 "${WAIT:-200}"); do
    [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && return
    if ! kill -0 $PHONE 2>/dev/null || [ "$i" = "${WAIT:-200}" ]; then echo "It did not start:"; tail -40 /tmp/emulator.log; exit 1; fi
    sleep 2
  done
}
# this computer answers it, or Android itself has found the internet
online() {
  local i s
  for i in $(seq 1 "${NET:-30}"); do
    s=$(timeout 20 adb shell 'ping -c 1 -W 2 10.0.2.2 >/dev/null 2>&1 && echo online; dumpsys connectivity | grep NetworkAgentInfo' 2>/dev/null || true)
    if [[ $s == *online* || $s == *VALIDATED* ]]; then echo "The phone is online"; return; fi
    sleep 2
  done
  echo "The phone has no network"; return 1
}
up
# now and then one starts with its network dead. Nothing can be tried on that; started once more, it works
if ! online; then
  kill $PHONE || true
  for i in $(seq 1 20); do kill -0 $PHONE 2>/dev/null || break; sleep 1; done
  kill -9 $PHONE 2>/dev/null || true
  start; up; online || true
fi
node "${WHAT%-*}.mjs" "$API" ../build/centrala-widget.apk $W/centrala.apk "$OLD" "${WHAT##*-}"
