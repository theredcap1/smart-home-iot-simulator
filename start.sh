#!/usr/bin/env sh
# Smart Home IoT Simulator - local web server (macOS / Linux).
# ES modules cannot be loaded from file://, so the page is served on http://localhost:8080.
cd "$(dirname "$0")" || exit 1
PORT=8080
echo "Smart Home IoT Simulator → http://localhost:$PORT/  (Ctrl+C to stop)"
if command -v python3 >/dev/null 2>&1; then exec python3 simulation/tools/serve.py "$PORT"
elif command -v python >/dev/null 2>&1; then exec python simulation/tools/serve.py "$PORT"
elif command -v npx >/dev/null 2>&1; then exec npx --yes http-server simulation -p "$PORT" -c-1
else echo "Install Python 3 or Node.js first."; exit 1
fi
