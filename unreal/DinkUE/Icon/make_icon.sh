#!/bin/bash
# Renders app_icon.html into AppIcon-1024.png with headless Chrome (muted, a throwaway profile). Re-run after changing
# the HTML; package.sh makes the Mac icon set from the PNG.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROF="$(mktemp -d)"
"$CHROME" --headless=new --mute-audio --disable-gpu --hide-scrollbars --user-data-dir="$PROF" --default-background-color=00000000 \
  --window-size=1024,1024 --screenshot="$HERE/AppIcon-1024.png" "file://$HERE/app_icon.html" > /dev/null 2>&1
rm -rf "$PROF"
sips -g pixelWidth -g pixelHeight "$HERE/AppIcon-1024.png" | tail -2
