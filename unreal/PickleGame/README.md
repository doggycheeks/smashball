# PickleGame

The rest of DINK! Pickleball's logic in plain C++17 (no Unreal), on top of `../PickleCore` (the gameplay core). Each
file ports one browser-game file, with the same names, so a change in the browser game is easy to carry over:

| C++ (`include/pickle/game/`, `src/`) | Browser game |
| --- | --- |
| `json` | JavaScript values: saves, settings and match options stay the browser game's JSON, key for key |
| `ranking` | `src/core/ranking.js`: ELO, ranks, placement, shields, seasons, Pickle King |
| `packs` | `src/core/packs.js`: ranked packs |
| `shop` | `src/core/shop.js`: coins for wins, the daily claim + starter gift, item shop prices, daily deals, purchases |
| `dynres` | `src/core/dynres.js`: automatic resolution |
| `aura` | `src/core/aura.js`: the aura's height limit (low in rallies, full between points) |
| `survival` | `src/core/modes.js`: Survival's ladder (the scoring modes are in PickleCore) |
| `settings`, `color` | `src/settings.js`: the save file, its defaults and migrations, the progress copy, computer looks, option lists |
| `profile` | `src/ui/profile.js` (logic): XP / levels, titles, DEV hash, colour packs, match XP, lifetime stats |
| `career` | `src/ui/career.js` (logic): the five tours, progress, match setup, rewards |
| `camera` | `src/render/fx.js` `directCamera` + `src/render/replay.js` cameras |
| `ranked_flow` | `src/ui/ranked.js` (logic): 1v1 / 2v2 records, the season check, a ranked match's result, ranked vs CPU |
| `matchflow` | `src/main.js` `handleEvents` / `gameOver`: callouts, match stats, lifetime counters, the results card, walkout intro cards |
| `setup` | `src/main.js` `startMatch` (decisions) + `src/render/weather.js` `weatherPick`: players, looks, cfg, venue, weather |
| `input` | `src/main.js` controls: hold-to-charge, the serve bar, power / curve, movement, keyboard / mouse aim, aim clamp |
| `netproto` | `src/net.js` + `main.js` `guestFrame`: snapshots, events, guest messages, the guest's clock and interpolation |
| `replay` | `src/render/replay.js`: recording rallies, playback (speeds, skips), restoring the live match |
| `modes_flow` | `src/ui/modes.js`: King of the Court challengers, Survival rounds, per-player stats, MVP vote, Target Practice |
| `tutorial` | `src/ui/tutorial.js`: the tutorial's lessons, the ball machine, free practice |
| `lobby` | `src/lobby.js`: online lobbies (seats, hello / seat / leave, match start), the ranked 2v2 queue's seating |
| `tour` | `src/tour.js`: custom tournaments (bracket, seeding, results, bracket matches offline or in a lobby) |
| `spectate` | `src/spectate.js` + `src/specwalk.js`: friends, presence, watch rooms, the spectator, spectators on foot |
| `hud` | `src/ui/hud.js`: shot pop-ups, scoreboard text, signature meters, charge / serve bars, emote bubbles |
| `audio` | `src/audio.js` (logic): which sound each event plays (gain, pitch, position, bus), footsteps, music / ambience, volumes |

Test: `test/run.sh` (macOS: jsc + clang++). `test/js_reference.js` runs the browser game's own JavaScript on generated
inputs and writes the results; `test/test_game.cpp` runs the same inputs through PickleGame and compares every value
(same keys in the same order, numbers to 1e-9). What's left to port: `../ROADMAP.md`.

Build with `-ffp-contract=off` (the test scripts do; set the same for the Unreal module): clang otherwise fuses
`a + b * c` into one multiply-add, which rounds differently from JavaScript (a signature meter at exactly 10.5% read
11% instead of 10%).
