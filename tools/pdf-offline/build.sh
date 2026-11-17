#!/usr/bin/env bash
# Build self-contained Windows and Linux/LAN AutoTax PDF packages.
# Requires Internet ONLY on the packaging machine. Running the ZIPs is offline.
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="${AUTOTAX_PDF_OUT_DIR:-$REPO_ROOT/dist-pdf}"
VERSION="${AUTOTAX_PDF_VERSION:-1.2.30.4}"
WORK="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/autotax-pdf-build.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

for tool in node npm python3 curl zip unzip gzip split; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Missing build dependency: $tool" >&2; exit 1; }
done
mkdir -p "$WORK/npm" "$WORK/stage" "$OUT_DIR"
cd "$WORK/npm"
npm init -y >/dev/null
npm install --no-fund --no-audit --no-save --ignore-scripts \
  pdfjs-dist@3.11.174 pdf-lib@1.17.1 \
  tesseract.js@5.1.1 tesseract.js-core@5.0.0

NODE="$WORK/npm/node_modules"
BASE="$WORK/stage/common"
mkdir -p "$BASE/pdfjs" "$BASE/ocr/core" "$BASE/ocr/lang" "$BASE/licenses"
cp "$REPO_ROOT/docs/pdf/offline.html" "$BASE/index.html"
cp "$NODE/pdfjs-dist/build/pdf.min.js" "$BASE/pdfjs/pdf.min.js"
cp "$NODE/pdfjs-dist/build/pdf.worker.min.js" "$BASE/pdfjs/pdf.worker.min.js"
cp -a "$NODE/pdfjs-dist/cmaps" "$BASE/pdfjs/cmaps"
cp -a "$NODE/pdfjs-dist/standard_fonts" "$BASE/pdfjs/standard_fonts"
cp "$NODE/pdf-lib/dist/pdf-lib.min.js" "$BASE/pdf-lib.min.js"
cp "$NODE/tesseract.js/dist/tesseract.min.js" "$BASE/tesseract.min.js"
cp "$NODE/tesseract.js/dist/worker.min.js" "$BASE/ocr/worker.min.js"
cp "$NODE/tesseract.js-core"/tesseract-core* "$BASE/ocr/core/"
for pkg in pdfjs-dist pdf-lib tesseract.js tesseract.js-core; do
  for name in LICENSE LICENSE.md LICENSE.txt; do
    if [ -f "$NODE/$pkg/$name" ]; then
      cp "$NODE/$pkg/$name" "$BASE/licenses/$pkg-$name"
      break
    fi
  done
done
curl -fLsS --retry 3 https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz -o "$BASE/ocr/lang/eng.traineddata.gz"
curl -fLsS --retry 3 https://tessdata.projectnaptha.com/4.0.0/vie.traineddata.gz -o "$BASE/ocr/lang/vie.traineddata.gz"
gzip -t "$BASE/ocr/lang/eng.traineddata.gz" "$BASE/ocr/lang/vie.traineddata.gz"

python3 "$REPO_ROOT/tools/pdf-offline/prepare.py" "$BASE/index.html"
python3 - "$BASE" <<'PY'
import pathlib,re,sys
root=pathlib.Path(sys.argv[1])
html=(root/'index.html').read_text(encoding='utf-8')
assert "const PDFJS_CDN='./pdfjs/pdf.min.js'" in html
assert "const PDFJS_WORKER='./pdfjs/pdf.worker.min.js'" in html
assert "PDFLIB_URL='./pdf-lib.min.js'" in html
assert "workerPath:new URL('./ocr/worker.min.js'" in html
assert "cMapUrl:'./pdfjs/cmaps/'" in html
assert "standardFontDataUrl:'./pdfjs/standard_fonts/'" in html
assert 'Always show direct rotate controls: CCCD' in html
assert 'if(!imageRotated&&!lightScanOn&&fullSelection)' in html
assert not re.search(r'<script[^>]+src=["\x27](?:https?://|/|\.\./)',html,re.I), 'Non-local script remains'
required=[
 'pdfjs/pdf.min.js','pdfjs/pdf.worker.min.js','pdf-lib.min.js',
 'tesseract.min.js','ocr/worker.min.js',
 'ocr/lang/eng.traineddata.gz','ocr/lang/vie.traineddata.gz'
]
for item in required:
    p=root/item
    assert p.is_file() and p.stat().st_size>1000, f'Missing or empty: {item}'
assert any((root/'ocr/core').glob('*.wasm')), 'Missing local Tesseract WASM core'
assert any((root/'pdfjs/cmaps').glob('*.bcmap')), 'Missing PDF CMaps'
assert any((root/'pdfjs/standard_fonts').iterdir()), 'Missing standard PDF fonts'
print('Offline QA: local PDF.js + pdf-lib + OCR + WASM + CMAP/font assets present.')
PY

node - "$BASE/index.html" <<'JS'
const fs=require('node:fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const inline=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match=>match[1]).filter(Boolean);
if(!inline.length)throw new Error('No inline PDF app scripts found');
for(const js of inline)new Function(js);
console.log('Offline QA: '+inline.length+' app scripts parse successfully.');
JS

printf '%s\n' "AutoTax PDF Offline $VERSION" "Requires no Internet at runtime." > "$BASE/RELEASE.txt"
(cd "$BASE" && find . -type f ! -name SHA256SUMS.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS.txt)

WIN="$WORK/stage/AutoTax-PDF-Windows-Offline"
LINUX="$WORK/stage/AutoTax-PDF-Linux-LAN"
cp -a "$BASE" "$WIN"
cp -a "$BASE" "$LINUX"
cp "$REPO_ROOT/tools/pdf-offline/start-windows.bat" "$WIN/start-windows.bat"
cp "$REPO_ROOT/tools/pdf-offline/start-windows.ps1" "$WIN/start-windows.ps1"
cp "$REPO_ROOT/tools/pdf-offline/README-windows.txt" "$WIN/README.txt"
cp "$REPO_ROOT/tools/pdf-offline/start-linux.sh" "$LINUX/start.sh"
cp "$REPO_ROOT/tools/pdf-offline/README-linux.txt" "$LINUX/README.txt"
cp "$REPO_ROOT/tools/pdf-offline/autotax-pdf.service.example" "$LINUX/autotax-pdf.service.example"
chmod +x "$LINUX/start.sh"

rm -f "$OUT_DIR/AutoTax-PDF-Windows-Offline.zip" "$OUT_DIR/AutoTax-PDF-Linux-LAN.zip"
(cd "$WORK/stage" && zip -q -r -9 "$OUT_DIR/AutoTax-PDF-Windows-Offline.zip" "AutoTax-PDF-Windows-Offline")
(cd "$WORK/stage" && zip -q -r -9 "$OUT_DIR/AutoTax-PDF-Linux-LAN.zip" "AutoTax-PDF-Linux-LAN")
(cd "$OUT_DIR" && sha256sum AutoTax-PDF-Windows-Offline.zip AutoTax-PDF-Linux-LAN.zip > SHA256SUMS.txt)
# Offline mail transfer: conservative 3 MiB parts stay below typical 5 MB SMTP
# limits even after MIME base64 overhead (~4 MiB plus headers).
# Each part has an independent checksum. Reassembly is byte-for-byte lossless.
rm -f "$OUT_DIR"/AutoTax-PDF-Linux-LAN.zip.part[0-9][0-9][0-9].bin
split -b 3m -d -a 3 --additional-suffix=.bin \
  "$OUT_DIR/AutoTax-PDF-Linux-LAN.zip" "$OUT_DIR/AutoTax-PDF-Linux-LAN.zip.part"
(cd "$OUT_DIR" && sha256sum AutoTax-PDF-Linux-LAN.zip.part[0-9][0-9][0-9].bin > LINUX_MAIL_PARTS_SHA256SUMS.txt)
cat > "$OUT_DIR/LINUX_MAIL_README.txt" <<'README'
AUTOTAX PDF LINUX/LAN OFFLINE 1.2.30.4 - CHUYEN QUA MAIL NOI BO
============================================================
Bo Linux da chia thanh nhieu phan 3 MiB (khoang 3.15 MB/tep).
May Linux KHONG CAN Internet. Phan mem chay offline, may can Python 3.

A. Tren may co Internet: tai tat ca cac tep ten
   AutoTax-PDF-Linux-LAN.zip.part000.bin, part001.bin, ...
   va hai tep LINUX_MAIL_PARTS_SHA256SUMS.txt + SHA256SUMS.txt.
   Moi thu gui dinh kem 1 tep .bin (duoi 5 MB); gui du so thu.
   Chi dung email noi bo neu chinh sach quan tri mang cho phep.

B. Tren Linux: tai tat ca tep .bin ve CUNG MOT thu muc, giu ten goc.
   Mo Terminal trong thu muc do, chay:

     sha256sum -c LINUX_MAIL_PARTS_SHA256SUMS.txt
     cat AutoTax-PDF-Linux-LAN.zip.part???.bin > AutoTax-PDF-Linux-LAN.zip
     sha256sum -c SHA256SUMS.txt --ignore-missing
     python3 -m zipfile -t AutoTax-PDF-Linux-LAN.zip
     python3 -m zipfile -e AutoTax-PDF-Linux-LAN.zip .
     cd AutoTax-PDF-Linux-LAN
     chmod +x start.sh
     ./start.sh

C. Truy cap: http://IP-MAY-LINUX:8080/ (tren LAN)
   hoac http://127.0.0.1:8080/ (tren chinh may Linux).

Neu sha256sum bao FAILED/NOT FOUND: thieu phan, thu khac ten hoac tep
bi sua doi. KHONG giai nen cho den khi kiem tra thanh cong.
Neu mail chan .bin/tep nen: dung kenh chuyen tep duoc IT phe duyet,
khong doi duoi de vuot quy dinh an toan.
README

unzip -tq "$OUT_DIR/AutoTax-PDF-Windows-Offline.zip" >/dev/null
unzip -tq "$OUT_DIR/AutoTax-PDF-Linux-LAN.zip" >/dev/null
ls -lh "$OUT_DIR"/*.zip
echo "Build complete, output: $OUT_DIR"
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "BUILD_OUT=$OUT_DIR" >> "$GITHUB_ENV"
fi
