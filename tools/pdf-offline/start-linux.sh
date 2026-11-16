#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8080}"
BIND="${BIND:-0.0.0.0}"
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  echo "Invalid PORT (1..65535)" >&2; exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required on the Linux LAN host; runtime does not need Internet." >&2
  exit 1
fi
echo "AutoTax PDF Linux Offline: http://127.0.0.1:$PORT/"
echo "LAN access (if BIND=0.0.0.0): http://LINUX-IP:$PORT/"
echo "Restrict access to trusted LAN devices. Ctrl+C to stop."
exec python3 -m http.server "$PORT" --bind "$BIND" --directory .
