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
# the app's name in the menu bar / Finder, and its version: Config/DefaultGame.ini ProjectVersion (shown in the lobby,
# What's new) must match Config/DefaultEngine.ini VersionInfo (the Mac app's CFBundleShortVersionString)
plutil -replace CFBundleName -string "DINK! Pickleball" "$PLIST"
plutil -replace CFBundleDisplayName -string "DINK! Pickleball" "$PLIST"
V1="$(sed -n 's/^ProjectVersion=//p' "$HERE/Config/DefaultGame.ini" | tr -d '\r')"
V2="$(sed -n 's/^VersionInfo=//p' "$HERE/Config/DefaultEngine.ini" | tr -d '\r')"
if [ -z "$V1" ] || [ "$V1" != "$V2" ]; then echo "Version mismatch: DefaultGame.ini ProjectVersion=$V1, DefaultEngine.ini VersionInfo=$V2"; exit 1; fi
# the app icon: the engine's asset catalogue (Build/ isn't committed) with every AppIcon size made from
# Icon/AppIcon-1024.png (Icon/make_icon.sh renders it from Icon/app_icon.html)
XC="$HERE/Build/Mac/Resources/Assets.xcassets"
rm -rf "$XC"
cp -R "$UE/Engine/Build/Mac/Resources/Assets.xcassets" "$XC"
for F in "$XC"/AppIcon.appiconset/*.png; do
  N="$(basename "$F" .png)"; S="${N#icon_}"; S="${S%%x*}"
  case "$N" in *@2x) S=$((S * 2));; esac
  sips -z "$S" "$S" "$HERE/Icon/AppIcon-1024.png" --out "$F" > /dev/null
done
"$UE/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$HERE/DinkUE.uproject" -platform=Mac \
  -clientconfig=Shipping -build -cook -stage -package -pak -iostore -archive -archivedirectory="$HERE/Packaged" \
  -noP4 -utf8output -nocompileeditor -unattended "$@"
echo "Done: $(ls -d "$HERE"/Packaged/Mac*/*.app 2>/dev/null | head -1)"
