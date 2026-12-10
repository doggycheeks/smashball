#!/bin/bash
# Checks the C++ athlete rig against the browser game: records a computer-vs-computer match in headless Chrome
# (record_js.py, needs dist/pickleball.html from tools/build.py and websocket-client), replays it in C++ and compares.
#   unreal/DinkUE/Tools/rigtest/run.sh [seconds] [map]      (PY=python with websocket-client)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../.." && pwd)"; PC="$ROOT/unreal/PickleCore"; OUT="${TMPDIR:-/tmp}/rigtest"
mkdir -p "$OUT"
python3 "$HERE/../export_rig.py" "$ROOT/unreal/assets/ue/models/athlete.glb" "$OUT/athlete_rig.txt" > /dev/null
"${PY:-python3}" "$HERE/record_js.py" "$ROOT/dist/pickleball.html" "$OUT/ref.txt" "${1:-25}" "${2:-gym}"
clang++ -std=c++17 -O2 -ffp-contract=off -Wall -I"$PC/include" "$PC"/src/*.cpp "$ROOT/unreal/DinkUE/Source/DinkUE/Private/Rig/AthleteRig.cpp" "$HERE/rigtest.cpp" -o "$OUT/rigtest"
"$OUT/rigtest" "$OUT/athlete_rig.txt" "$OUT/ref.txt"
