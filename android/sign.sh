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
[ "$VERSION" -gt "${HAVE#* }" ] || { echo "The app has changed: raise the number in android/version, or phones will not take it."; exit 1; }
[ -n "${WIDGET_KEY:-}" ] || { echo "::warning::WIDGET_KEY is not set yet (GitHub → Settings → Secrets → Actions), so the widget app is not signed and cannot be installed."; exit 0; }

K=$(mktemp -d); trap 'rm -rf "$K"' EXIT
node key.mjs "$K" cert.pem
[ -f cert.pem ] || openssl req -new -x509 -key "$K/key.pem" -sha256 -days 36500 -subj "/CN=Centrala widget" -out cert.pem
./build.sh
TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$TOOLS/apksigner" sign --key "$K/key.pk8" --cert cert.pem --out ../centrala-widget.apk build/centrala-widget.apk
rm -f ../centrala-widget.apk.idsig
"$TOOLS/apksigner" verify --print-certs ../centrala-widget.apk
echo "{ \"version\": $VERSION, \"from\": \"$FROM\" }" > ../centrala-widget.json
