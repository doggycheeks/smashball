#!/bin/bash
# Compiles the game module for the editor (what "Rebuild" does when you open DinkUE.uproject).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
UE="${UE_ROOT:-/Users/Shared/Epic Games/UE_5.8}"
"$UE/Engine/Build/BatchFiles/Mac/Build.sh" DinkUEEditor Mac Development -project="$HERE/DinkUE.uproject" -waitmutex "$@"
