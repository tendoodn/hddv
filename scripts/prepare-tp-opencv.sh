#!/usr/bin/env bash
# Rebuild docs/tp/vendor/opencv-4.12.0-csp1.js from the pinned upstream release,
# or with --verify prove that the committed file is exactly upstream + the
# documented CSP patch. The Cloudflare Pages build does NOT download anything:
# the vendored file is committed and its SHA-256 is checked by build.mjs.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Upstream: TechStark/opencv-js tag v4.12.0-release.1 (= npm @techstark/opencv-js@4.12.0-release.1).
GIT_LFS_SKIP_SMUDGE=1 git clone --quiet --depth 1 --branch v4.12.0-release.1 \
  https://github.com/TechStark/opencv-js "$tmp/upstream"
test "$(git -C "$tmp/upstream" rev-parse HEAD)" = "ad83c8d77ca67fd4fde885636b414c541bdc09f2"
out=docs/tp/vendor/opencv-4.12.0-csp1.js
if [ "${1:-}" = "--verify" ]; then
  node scripts/patch-tp-opencv.mjs "$tmp/upstream/dist/opencv.js" "$tmp/patched.js"
  cmp "$tmp/patched.js" "$out"
  echo "OK: $out = upstream v4.12.0-release.1 + scripts/patch-tp-opencv.mjs"
else
  node scripts/patch-tp-opencv.mjs "$tmp/upstream/dist/opencv.js" "$out"
  cp "$tmp/upstream/LICENSE" docs/tp/vendor/opencv-LICENSE.txt
  echo "If the SHA-256 changed, update docs/tp/vendor/SHA256SUMS.json and rename the file (cache is immutable)."
fi
