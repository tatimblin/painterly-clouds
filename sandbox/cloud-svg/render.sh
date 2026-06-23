#!/usr/bin/env bash
# Rasterize cloud.svg to out.png at reference resolution using the cached
# Playwright chromium headless shell. Scriptable render step for the iteration loop.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
SHELL_BIN="$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell"
OUT="${1:-$DIR/out.png}"
"$SHELL_BIN" \
  --headless \
  --disable-gpu \
  --force-device-scale-factor=1 \
  --window-size=1181,737 \
  --default-background-color=00000000 \
  --hide-scrollbars \
  --screenshot="$OUT" \
  --virtual-time-budget=1500 \
  "file://$DIR/cloud.svg" 2>/dev/null
echo "wrote $OUT"
