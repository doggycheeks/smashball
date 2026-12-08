# PickleGame

The rest of DINK! Pickleball's logic in plain C++17 (no Unreal), on top of `../PickleCore` (the gameplay core). Each
file ports one browser-game file, with the same names, so a change in the browser game is easy to carry over:

| C++ (`include/pickle/game/`, `src/`) | Browser game |
| --- | --- |
| `json` | JavaScript values: saves, settings and match options stay the browser game's JSON, key for key |
| `ranking` | `src/core/ranking.js`: ELO, ranks, placement, shields, seasons, Pickle King |
| `packs` | `src/core/packs.js`: ranked packs |
| `dynres` | `src/core/dynres.js`: automatic resolution |
| `survival` | `src/core/modes.js`: Survival's ladder (the scoring modes are in PickleCore) |
| `settings`, `color` | `src/settings.js`: the save file, its defaults and migrations, the progress copy, computer looks, option lists |
| `profile` | `src/ui/profile.js` (logic): XP / levels, titles, DEV hash, colour packs, match XP, lifetime stats |
| `career` | `src/ui/career.js` (logic): the five tours, progress, match setup, rewards |
| `camera` | `src/render/fx.js` `directCamera` + `src/render/replay.js` cameras |

Test: `test/run.sh` (macOS: jsc + clang++). `test/js_reference.js` runs the browser game's own JavaScript on generated
inputs and writes the results; `test/test_game.cpp` runs the same inputs through PickleGame and compares every value
(same keys in the same order, numbers to 1e-9). What's left to port: `../ROADMAP.md`.
