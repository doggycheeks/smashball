# Change log: kurschel30-debug
Last read: doggycheeks.md up to 2026-12-04 · v2.17.2 (bigger ranked ELO gains)


## 2026-12-04 · v2.18.1 · PR (spectator walk) · spectators on foot
What: spectators stand courtside in first person (no own body), walk with WASD / mouse look, a rope border keeps them
off the court, everyone else sees their bodies (positions via the watch lobby + 'specs' net messages). See CLAUDE.md.
Why: owner's teammate.
Files: src/specwalk.js (new), src/spectate.js, src/main.js, src/net.js, src/render/fx.js, index.html, src/version.js,
src/ui/whatsnew.js, CLAUDE.md, README.md
Don't undo: the first-person hook at the top of directCamera; guestFrame drawing a spectator's frame with < 2 snapshots.

## 2026-12-04 · v2.18.0 · PR #37 · game modes, weather, replays, rally camera, tournaments, MVP vote
What: King of the Court, Survival, Target Practice, Mini Pickleball (Play -> Game modes); online tournaments (1v1 / 2v2,
code, CPUs fill); MVP vote after doubles; weather (sunset / night / fog / rain / wind; wind drifts the ball, rain lowers
bounces; never in ranked); instant replays (T, pause menu, results); rally camera. See CLAUDE.md v2.18.0.
Why: owner's teammate (asked for the whole list; chose online tournaments, gameplay weather, merge when done).
Files: src/core/modes.js (new), src/render/weather.js (new), src/render/replay.js (new), src/ui/modes.js (new), src/tour.js
(new), src/core/constants.js, src/core/physics.js, src/core/rules.js, src/core/sim.js, src/main.js, src/lobby.js, src/net.js,
src/render/fx.js, src/render/maps.js, src/settings.js, src/ui/menu.js, src/ui/tutorial.js, index.html, tools/sim-test.js,
src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: HW / HL / KITCHEN / NET_POST_X are `let` on purpose (Mini court); WEATHER in integrateFlight / bounceResponse;
the replay capture-phase key handler.

## 2026-12-04 · v2.17.1 · PR (AI timing nerf) · computer players mistime more
What: `DIFF.*.mistime` raised (0.28 / 0.2 / 0.16 / 0.13); AI timing error turns its shot at most AI_TIME_YAW 0.08 rad
and errors < AI_FREE 0.02 s still count as clean (swing.js). AI "Perfect timing" hits ~90% -> ~49% at Amateur.
Why: owner's teammate - the AI always had more perfect shots than him.
Files: src/core/constants.js, src/core/swing.js, src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: the higher mistime + the AI yaw cap (without the cap the extra mistime sprays balls out, see v2.8.4).

## 2026-12-03 · v2.16.1 · PR (Wimbledon) · Wimbledon map, championship venue, net fix
What: new procedural map Wimbledon (src/render/map_wimbledon.js: striped grass, worn baselines, green walls, two-tier
crowd, royal box, umpire chair, player chairs, scoreboards, clock, steel roof); career Championship Finals use it;
net drawn as a cut-out + a NaN/clamp pass after the render pass (black blocks round the net).
Why: owner's teammate (screenshot of the glitching net + a Centre Court reference photo).
Version: 2.16.0 is taken by open PR #32 (DEV hacks), so this is 2.16.1 - #32 should bump past it when it lands.
Files: src/render/map_wimbledon.js (new), src/render/maps.js, src/render/models.js, src/audio.js, src/settings.js,
src/ui/career.js, assets/maps.json, index.html, src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: the career tour id 'stadium' (saves use it); NetCord alphaTest / alphaToCoverage; the CleanShader pass.

## 2026-12-03 · v2.15.3 · PR #31 · ready stance: paddle down by the side
What: between shots the player holds the paddle low on the forehand side, head angled down toward the court, face to
the net (`readyPose` + `READY` in swing.js, readyY 1.14 -> 0.64 in constants.js).
Why: owner's teammate - the paddle stood straight up in front of the chest and looked odd.
Files: src/core/swing.js, src/core/constants.js, src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: the low ready pose (asked for by the owner's teammate). Hits don't use it (pathPose).

## 2026-12-01 · v2.7.1 · PR #7 (squash-merged to main) · DINK! Pickleball, flat menu paddle, no skin through tops
What: renamed the game "DINK! Pickleball" (title, menu brand, messages, stadium banner); the menu player holds the
paddle flat for the keep-ups (`menuFlatPaddle`); skin covered by the chosen top is no longer drawn (`_HIDE_TOP` mask on
the body + shader in models.js) - the chest showed through tight tops as skin specks.
Why: owner's teammate asked for the name, the flat paddle and the skin fix.
Files: index.html, src/net.js, src/ui/menu.js, src/render/maps.js, src/render/models.js, src/ui/whatsnew.js,
src/version.js, blender/top_hide.py (new), tools/patch_athlete_glb.py, assets/models/athlete.glb, README.md, CLAUDE.md
Don't undo: `_HIDE_TOP` + its shader branch; run tools/patch_athlete_glb.py after any Blender export (it re-adds the
mask); the backup id 'pickleball-3d' (renaming it would break old backup files).

## 2026-12-01 · v2.1.1 · (this commit, on main; also on doggycheeks/v2.2-features)
What: hit registration (early presses while running to the ball no longer whiff), kitchen / dive scoring (no more
planned volleys on the return or from the kitchen, volley dives stop at the kitchen line, dives can't run into the
ball), relaxed menu stance with paddle keep-ups, rebuilt bucket hat (no hole, real bucket shape) and baseball cap
(brim attached to the crown), shorter chin.
Why: the owner's teammate reported missed hits, points given to the wrong side after kitchen dives, the crossed arms in
the menu, the chin and the hat gaps.
Files: src/core/{swing,sim,ai}.js, src/ui/menu.js, tools/sim-test.js (+2 tests), blender/{bucket_hat,chin_fix}.py,
blender/build_character.py, tools/patch_athlete_glb.py, assets/models/athlete.glb
Don't undo: `opts.proj` / `projBody` (measured 8-16% whiffs -> ~1% on early presses); the +5 cost on illegal contacts;
`diveClear`; the patched athlete.glb (re-export from Blender keeps the same hats + chin via the shared modules).
