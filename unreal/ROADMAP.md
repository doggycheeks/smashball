# DINK! Pickleball in Unreal Engine: plan and the "later" list

The browser game (three.js, `dist/pickleball.html`) stays the live game. The Unreal version is built next to it, in
this `unreal/` folder, on Unreal Engine 5.8 (Mac, Apple silicon). Nothing here changes the browser game.

## How it's built
- `unreal/PickleCore/`: the gameplay core (physics, shots, rules, AI, ranking) ported 1:1 from `src/core/*.js` to
  plain C++17 with NO Unreal dependency. It is compiled and tested on its own (`unreal/PickleCore/test/`) and checked
  against the JavaScript version: same inputs + the same seeded random numbers must give the same results.
- `unreal/PickleGame/`: everything else the game decides that isn't drawing: the save file and its defaults, XP /
  levels / titles, career tours, ranked ELO / seasons / packs, Survival's ladder, the camera director, the automatic
  resolution... Also plain C++17 with no Unreal dependency, built on PickleCore (which it never changes, apart from
  small additive hooks), and checked against the browser game's own JavaScript the same way
  (`unreal/PickleGame/test/run.sh`). Kept separate so PickleCore stays the small, finished gameplay model.
- `unreal/DinkUE/`: the Unreal project. It wraps PickleCore (a fixed 1/120 s tick, like the browser game) and only
  draws, plays sounds and reads input. Game logic never lives in Blueprints.
- Assets come from the same Blender sources / glTF files as the browser game.

## Progress
- 2026-12-08: PickleCore started: vectors, constants, seeded random numbers, ball physics (flight, drag, spin, bounce,
  net / net cord, arena walls, Super Strike laser, weather, path prediction, shot solving). `unreal/PickleCore/test/run.sh`
  writes fresh cases from the JavaScript core and replays them in C++: 491 / 491 match (largest difference ~1e-12).
- 2026-12-08: swing.js ported (paddles, stroke paths, contact choice, dives, paddle sweep, shot from a contact). 160 swing
  cases (planned swing, paddle poses, the hit, the outgoing shot with seeded scatter) all match: 651 / 651 in total.
- 2026-12-08: rules.js, sim.js, ai.js and the scoring half of modes.js ported (scoring, rulebook serving, line calls,
  the match loop, auto-move, body hits, signature moves, all four AI levels, singles + doubles, best of 3, rally
  scoring, mini court, weather). 24 whole computer-vs-computer matches (each level, singles and doubles, wind / rain,
  signature moves) play out IDENTICALLY in C++ and JavaScript: same scores, hits, rally timings, final positions.
  675 / 675 cases match.
- Not ported into PickleCore (later): online play (lag compensation, remote players), kitchen battle shots (off in the
  browser game), DEV hacks, the tutorial.
- 2026-12-08: PickleGame started (`unreal/PickleGame/`): a JSON value type with JavaScript's rules (saves stay the
  browser game's JSON, key for key), ranking.js (ELO, ranks, placement, shields, seasons, Pickle King), packs.js,
  dynres.js, Survival's ladder (generated levels via an additive PickleCore hook), the save file (defaults, loading old
  saves + their migrations, the progress safety copy), XP / levels / titles / DEV hash / colour packs / lifetime stats,
  the career tours, the computer players' looks (with THREE.Color's sRGB maths for skin tones), the menus' option
  lists, and the match camera director (follow camera, walkout intro, finale orbit, replay and long-rally cameras,
  shake). The test runs the browser game's real files (settings.js / profile.js / career.js in their own scope with a
  fake localStorage; the camera functions lifted out of fx.js / replay.js): 2984 / 2984 cases match.
- 2026-12-08: PickleGame part 2: the match flow (events, callouts, results card, ranked results, intros), match setup +
  weather roll, the controls (charge, serve bar, aim, bindings), the online protocol (snapshots, events, guest clock +
  interpolation; PickleCore got the host's lag-compensated guest swings), replays, the game modes' flow (King of the
  Court, Survival rounds, MVP vote, Target Practice), the tutorial + free practice, online lobbies, custom tournaments,
  friends / presence / spectating (+ spectators on foot), the HUD (pop-ups, scoreboard text, meters, bars, contact
  prediction, focus slow motion - both removed again in v2.24.1, owner's call) and the sound logic (event -> sound
  cues, footsteps, music / ambience, volumes).
  3696 / 3696 PickleGame cases and 691 / 691 PickleCore cases match. Both now build with `-ffp-contract=off` (fused
  multiply-adds round differently from JavaScript). Every game decision is now in C++; what's left is the Unreal side.
  Pure drawing (three.js meshes, shaders, particles, the HTML menus) is not ported: Unreal redoes it (UMG, Niagara,
  materials), reading PickleGame for every decision.
- 2026-12-09: Unreal-ready assets. Unreal's glTF importer can't read webp textures (11 of the 12 models require
  `EXT_texture_webp`) or m4a audio, so `python3 unreal/tools/export_assets.py` writes importable copies into
  `unreal/assets/ue/` (not committed, ~136 MB, ~7 s; re-run after any asset change): models with PNG textures (all
  other glTF data byte for byte the same), every sound as WAV (music / ambience cut to their exact loop, so Unreal
  loops the whole file), skies (.hdr + PNG backgrounds), lightmaps (PNG; they use each map's 2nd UV set 'LM') and
  `manifest.json` (what each map loads, loop lengths). `python3 unreal/tools/check_assets.py` checks it (structure,
  image sizes, audio lengths); `Blender --background --factory-startup --python unreal/tools/check_assets.py --
  --blender` imports every original and copy and compares them (all 12 the same).
- Next: the Unreal project (`unreal/DinkUE/`, Milestone 1 below). It needs Xcode on the Mac to compile C++ (the owner is getting
  it installed); until then the core can still grow and be tested with `unreal/PickleCore/test/run.sh` (clang++ only).

## How the port maps the JavaScript
- One header + source per JavaScript file, same function names (`ballSubstep`, `predictPath`, `solveShot`, ...), so a
  change in the browser game is easy to carry over. Globals stay globals inside `namespace pickle` for now; the Unreal
  side owns one match at a time, like the browser game.
- `Math.random` -> `pickle::random01()` (mulberry32, seedable). The JavaScript reference run swaps in the same generator.

## Milestone 1: first playable (low graphics)
- [x] PickleCore: vectors, constants, ball physics (gravity, drag, spin, bounce, net, lines), shot solving, swings and
      hits, rules / scoring (singles, rulebook serving), the AI (all four levels).
- [x] Tests: JS-vs-C++ comparisons (`unreal/PickleCore/test/run.sh`), down to whole matches.
- [ ] Unreal project: grey-box court (flat planes + painted lines), a net, two capsule "players" each with a box
      paddle, a sphere ball with a simple shadow, one fixed broadcast camera.
- [ ] Controls: WASD move, hold / release mouse or Space to charge and hit, mouse to aim; serve with the same bar.
- [ ] You vs the AI, singles, game to 11, score on screen, a simple "You win / You lose" and restart.
- [ ] Runs from the editor (Play) and as a packaged Mac app you double-click.

## Later (in rough order)
### Gameplay
- [ ] All four AI levels (Rookie / Amateur / Pro / Legend) and the AI's personality (smart shots, dives, mishits)
- [ ] Dives, lunges, turn-and-run, auto-move (magnet), landing marker
- [ ] Curves, power drives, kitchen rules and faults, body hits, net cords
- [ ] Signature moves (Super Strike laser, Freeze, Feather, Thunder, Moon, Banana) and the signature meter
- [ ] Doubles (4 players, rulebook rotation), best of 3
- [ ] Game modes: King of the Court, Survival, Mini, rally scoring, Target Practice, free / rally practice
- [ ] Weather that changes the ball (wind, rain) and the looks that go with it
- [ ] Tutorial
- [ ] Local 2-player (split screen or shared camera), gamepads

### Graphics (the reason to use Unreal)
- [ ] The real athlete: skeleton + clothes + shoes + hair from Blender (glTF/FBX), Unreal materials (skin, fabric)
- [ ] Animations: the existing clips, then Unreal's IK (hand on the paddle, reach, lunge, dive)
- [ ] Customize: outfits, colours, designs, hair, headwear, accessories, paddle patterns and finishes, ball skins
      (the code-generated hair styles / hats / crown / glasses / jewellery are rigged Blender meshes since v2.24:
      assets/models/cosmetics.glb, built by blender/build_cosmetics.py)
- [ ] The maps: Park, Beach, Rooftop, Gym, Stadium, Wimbledon (Wimbledon is built in Blender since v2.24.3:
      blender/build_wimbledon.py -> assets/models/map_wimbledon.glb + its lightmap, like the others. In Unreal: the
      canopy 'WimCeilingGlass' shouldn't block the sun and is unlit, the lawn overlays WimGrassStripes / WimGrassWear
      are blended decals over the court),
      Poly Haven props / trees / skies, Lumen lighting, real shadows, Nanite foliage
- [ ] Effects: hit / bounce effects, trails, point-win and walkout effects, rank smoke and sparkles, crowd
- [ ] Crowd: assets/models/crowd.glb (blender/build_crowd.py, v2.24.2): seated fans, 4 hair styles x full / Lo detail,
      vertex colour R = body part (colour per fan in the material, e.g. per-instance custom data on an instanced static
      mesh), shape key `cheer` = stand up + arms up (a static mesh drops morphs: bake the delta into a UV channel and play
      it with World Position Offset, like the browser's shader). Tutorial ball machine: assets/models/ballmachine.glb.
- [ ] Cameras: rally camera, finale / cinematic, replays
- [ ] Graphics settings (Low / Medium / High) and a frame-rate target of 60+

### Menus and progress
- [ ] Menus in Unreal's UI (UMG): home lobby, Play, Practice, Customize, Career stats, Settings
- [ ] Career (5 tours), XP / levels, titles, career stats (logic done in PickleGame; screens to build)
- [ ] Ranked (ELO, ranks, seasons, placement, packs, rank rewards) (logic done in PickleGame; screens to build)
- [ ] Players' progress: read the same account data (Supabase) so a player keeps their level / rank in both versions
- [ ] Audio: the existing music and sounds, crowd / ambience per map (WAVs ready: unreal/tools/export_assets.py)

### Online
- [ ] Accounts (Supabase sign-in over HTTPS)
- [ ] Online matches through the same match server as the browser game (`server/relay.py`, WebSocket), speaking the
      same messages, so browser and Unreal players could play each other (cross-play)
- [ ] Quick match, friend codes, 2-4 player lobbies, ranked queues, spectating, tournaments

### Shipping
- [ ] Packaged Mac app (+ Windows .exe), app icon, version number, "what's new"
- [ ] Sharing the Mac app without warnings needs an Apple Developer account ($99/year, the owner's call)
- [ ] In a browser: only if Unreal's web export becomes stable (experimental in 5.9 Preview); until then the three.js
      version is the browser game
