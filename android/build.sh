#!/bin/bash
# Builds the widget app out of its parts: resources, code, one file. Java and the Android SDK are
# enough (ANDROID_HOME); there is no Gradle and there are no libraries.
#
#   android/build.sh                  build/centrala-widget.apk, not signed yet (sign.sh does that)
#   TEST=1 SERVER=http://… build.sh   for the test phone: a server of its own, and plain http allowed; and with
#                                     EAR=<package> a speech service of its own
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(cat version)
# the same Supabase project the app uses, so there is one place to change it
SERVER=${SERVER:-$(sed -n 's/^ *SUPABASE_URL: *"\([^"]*\)".*/\1/p' ../index.html | head -1)/functions/v1/widget}
case $SERVER in https://*) ;; http://*) [ -n "${TEST:-}" ] || { echo "The server has to be https"; exit 1; } ;; *) echo "No server address"; exit 1 ;; esac
if [ -n "${ANDROID_HOME:-}" ]; then
  TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
  AAPT2=${AAPT2:-$TOOLS/aapt2} D8=${D8:-$TOOLS/d8} ZIPALIGN=${ZIPALIGN:-$TOOLS/zipalign} JAR=${JAR:-$ANDROID_HOME/platforms/android-35/android.jar}
fi
rm -rf build && mkdir -p build/gen/mk/centrala/widget build/cls build/dex
sed "s/usesCleartextTraffic=\"false\"/usesCleartextTraffic=\"$([ -n "${TEST:-}" ] && echo true || echo false)\"/" AndroidManifest.xml > build/AndroidManifest.xml
cat > build/gen/mk/centrala/widget/Config.java <<J
package mk.centrala.widget;

/** Written by build.sh. */
final class Config {
  static final String SERVER = "$SERVER";
  static final int VERSION = $VERSION;
  static final String EAR = "${TEST:+${EAR:-}}";
}
J
$AAPT2 compile --dir res -o build/res.zip
$AAPT2 link -I "$JAR" --manifest build/AndroidManifest.xml --version-code "$VERSION" --version-name "$VERSION" --java build/gen -o build/parts.apk build/res.zip
javac -nowarn -encoding UTF-8 --release 11 -classpath "$JAR" -d build/cls $(find build/gen src -name '*.java')
$D8 --release --min-api 26 --lib "$JAR" --output build/dex $(find build/cls -name '*.class')
(cd build/dex && zip -q ../parts.apk classes.dex)
if [ -n "${ZIPALIGN:-}" ]; then $ZIPALIGN -f -p 4 build/parts.apk build/centrala-widget.apk; else cp build/parts.apk build/centrala-widget.apk; fi
echo "version $VERSION, $(stat -c %s build/centrala-widget.apk) bytes, asks $SERVER"
