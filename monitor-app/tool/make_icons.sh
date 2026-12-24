#!/bin/bash
# Draws the PNG icons and logos from the SVGs with headless Chromium:  bash tool/make_icons.sh <chrome binary>
set -euo pipefail
cd "$(dirname "$0")/.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
draw() { # svg width height out
  printf '<body style="margin:0"><img src="data:image/svg+xml;base64,%s" style="display:block;width:%spx;height:%spx">' "$(base64 -w0 "$1")" "$2" "$3" > "$T/p.html"
  "$CHROME" --no-sandbox --hide-scrollbars --default-background-color=00000000 --window-size="$2,$3" --screenshot="$4" "file://$T/p.html" >/dev/null 2>&1
}
CHROME=$1
for l in light dark; do draw ../assets/logo-$l.svg 848 132 assets/logo-$l.png; done
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do draw tool/icon.svg ${d#*:} ${d#*:} android/app/src/main/res/mipmap-${d%:*}/ic_launcher.png; done
for f in ios/Runner/Assets.xcassets/AppIcon.appiconset/*.png; do
  n=$(basename "$f" .png); s=${n#Icon-App-}; x=${s#*@}; x=${x%x}; b=${s%%x*}
  px=$(awk "BEGIN{print int($b*$x)}"); draw tool/icon.svg "$px" "$px" "$f"
done
