#!/bin/bash
# Builds PickleCore's test, writes fresh reference cases from the browser game's JavaScript, and compares.
# Run from anywhere: unreal/PickleCore/test/run.sh
set -e
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; PC="$ROOT/unreal/PickleCore"; OUT="${TMPDIR:-/tmp}/picklecore-test"
mkdir -p "$OUT"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
(cd "$ROOT" && "$JSC" unreal/PickleCore/test/js_reference.js > "$OUT/ref.txt")
clang++ -std=c++17 -O2 -ffp-contract=off -Wall -Wextra -I"$PC/include" "$PC"/src/*.cpp "$PC/test/test_core.cpp" -o "$OUT/test_core"
"$OUT/test_core" "$OUT/ref.txt"
