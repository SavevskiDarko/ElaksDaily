#!/bin/bash
# Signs the widget app and puts it next to index.html, where Settings → Widget downloads it from.
# Phones take a newer version only with the signature they know, so the key must always be the same one:
# it is made from WIDGET_KEY, a secret of this GitHub project (key.mjs). cert.pem is its public half.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(cat version)
# what this version is made of; the same again means there is nothing to do
FROM=$( (git ls-tree -r HEAD . | grep -v -e cert.pem -e README.md -e $'\ttest/'; sed -n 's/^ *SUPABASE_URL: *"\([^"]*\)".*/\1/p' ../index.html | head -1) | sha256sum | cut -c1-16)
HAVE=$(node -p 'try { const a = require("../centrala-widget.json"); a.from + " " + a.version } catch { " 0" }')
[ "${HAVE% *}" = "$FROM" ] && { echo "Version $VERSION is there already."; exit 0; }
# what people's phones have comes from main: on a branch the same number can be signed again until it is merged
LIVE=$(git fetch -q --depth 1 origin main 2>/dev/null && git show FETCH_HEAD:centrala-widget.json 2>/dev/null | sed -n 's/.*"version": *\([0-9]*\).*/\1/p')
[ "$VERSION" -gt "${LIVE:-${HAVE#* }}" ] || { echo "The app has changed: raise the number in android/version, or phones will not take it."; exit 1; }

K=$(mktemp -d); trap 'rm -rf "$K"' EXIT
OUT=.. CERT=cert.pem
if [ -z "${WIDGET_KEY:-}" ]; then
  # all of it is tried all the same, with a key that is thrown away, so that it is known to work
  echo "::warning::WIDGET_KEY is not set yet (GitHub → Settings → Secrets → Actions), so there is no widget app to install. This is only a trial."
  WIDGET_KEY=$(openssl rand -base64 33) OUT=$K CERT=$K/cert.pem
fi
export WIDGET_KEY
node key.mjs "$K" "$CERT"
[ -f "$CERT" ] || openssl req -new -x509 -key "$K/key.pem" -sha256 -days 36500 -subj "/CN=Centrala widget" -out "$CERT"
[ -f "$ANDROID_HOME/platforms/android-35/android.jar" ] || yes 2>/dev/null | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --install "platforms;android-35" > /dev/null || true
./build.sh
TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$TOOLS/apksigner" sign --key "$K/key.pk8" --cert "$CERT" --out "$OUT/centrala-widget.apk" build/centrala-widget.apk
rm -f "$OUT/centrala-widget.apk.idsig"
"$TOOLS/apksigner" verify --print-certs "$OUT/centrala-widget.apk"
[ "$OUT" = .. ] || { echo "The trial went well. Nothing is kept of it."; exit 0; }
echo "{ \"version\": $VERSION, \"from\": \"$FROM\" }" > ../centrala-widget.json
