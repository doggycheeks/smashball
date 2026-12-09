#!/bin/bash
# Builds PickleGame's test (with PickleCore), writes fresh reference cases from the browser game's JavaScript, and compares.
# Run from anywhere: unreal/PickleGame/test/run.sh
set -e
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; PC="$ROOT/unreal/PickleCore"; PG="$ROOT/unreal/PickleGame"; OUT="${TMPDIR:-/tmp}/picklegame-test"
mkdir -p "$OUT"
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
(cd "$ROOT" && "$JSC" unreal/PickleGame/test/js_reference.js > "$OUT/ref.jsonl")
clang++ -std=c++17 -O2 -ffp-contract=off -Wall -Wextra -I"$PC/include" -I"$PG/include" "$PC"/src/*.cpp "$PG"/src/*.cpp "$PG/test/test_game.cpp" -o "$OUT/test_game"
"$OUT/test_game" "$OUT/ref.jsonl"
