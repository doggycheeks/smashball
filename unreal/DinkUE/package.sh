#!/bin/bash
# Builds the double-clickable Mac app of the Unreal version into unreal/DinkUE/Packaged/ (not committed).
# Needs Unreal Engine 5.8 (Epic Games Launcher) and Xcode. First run: ~15-30 min (cooks the engine's shaders).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
UE="${UE_ROOT:-/Users/Shared/Epic Games/UE_5.8}"
# online play uses wss:// (TLS): ship the engine's root certificate bundle (Content/ isn't committed; staged via
# DefaultGame.ini DirectoriesToAlwaysStageAsUFS "Certificates" - without it the app can't reach the match server)
mkdir -p "$HERE/Content/Certificates"
cp "$UE/Engine/Content/Certificates/ThirdParty/cacert.pem" "$HERE/Content/Certificates/cacert.pem"
# Retina: the engine's Mac plist template says NSHighResolutionCapable = false, so macOS drew the whole app at half
# resolution and stretched it (very pixelated). The project's copy (Build/, not committed) is made from the engine's.
PLIST="$HERE/Build/Mac/Resources/Info.Template.plist"
mkdir -p "$(dirname "$PLIST")"
[ -f "$PLIST" ] || cp "$UE/Engine/Build/Mac/Resources/Info.Template.plist" "$PLIST"
plutil -replace NSHighResolutionCapable -bool YES "$PLIST"
"$UE/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$HERE/DinkUE.uproject" -platform=Mac \
  -clientconfig=Shipping -build -cook -stage -package -pak -iostore -archive -archivedirectory="$HERE/Packaged" \
  -noP4 -utf8output -nocompileeditor -unattended "$@"
echo "Done: $(ls -d "$HERE"/Packaged/Mac*/*.app 2>/dev/null | head -1)"
