#!/bin/bash
# Builds the double-clickable Mac app of the Unreal version into unreal/DinkUE/Packaged/ (not committed).
# Needs Unreal Engine 5.8 (Epic Games Launcher) and Xcode. First run: ~15-30 min (cooks the engine's shaders).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
UE="${UE_ROOT:-/Users/Shared/Epic Games/UE_5.8}"
"$UE/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$HERE/DinkUE.uproject" -platform=Mac \
  -clientconfig=Shipping -build -cook -stage -package -pak -iostore -archive -archivedirectory="$HERE/Packaged" \
  -noP4 -utf8output -nocompileeditor -unattended "$@"
echo "Done: $(ls -d "$HERE"/Packaged/Mac*/*.app 2>/dev/null | head -1)"
