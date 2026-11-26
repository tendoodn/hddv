#!/usr/bin/env bash
# Run in the Pages build before publishing docs/. Pin the npm distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
npm pack --ignore-scripts --pack-destination "$tmp" @techstark/opencv-js@4.12.0-release.1
tar -xzf "$tmp/"*.tgz -C "$tmp"
test -s "$tmp/package/dist/opencv.js"
mkdir -p docs/tp/vendor
cp "$tmp/package/dist/opencv.js" docs/tp/vendor/opencv-4.12.0.js
# Preserve upstream license and attribution when present.
for name in LICENSE LICENSE.md NOTICE README.md; do
  if [ -f "$tmp/package/$name" ]; then cp "$tmp/package/$name" "docs/tp/vendor/opencv-$name"; fi
done
sha256sum docs/tp/vendor/opencv-4.12.0.js
