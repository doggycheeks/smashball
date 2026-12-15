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
- 2026-12-09: Milestone 1, the first playable: `unreal/DinkUE/` (Unreal 5.8 C++ project, see its README). PickleCore is
  compiled into the game module and stepped exactly like main.js's loop; a grey-box court, capsule players with box
  paddles, ball + blob shadow, broadcast camera, the browser game's controls (WASD, mouse aim, hold / release to hit,
  serve bar, power, curve), you vs Rookie / Amateur / Pro / Legend, game to 11, title + result screens. Built in code
  from the engine's basic shapes on the engine's empty Entry map (no .umap / .uasset yet). Checked with `-dinkauto`
  (computer vs computer) and `-dinkbot` (a bot pressing the player's keys: serves + rallies through the real input
  path). Needs Xcode's Metal Toolchain (`xcodebuild -downloadComponent MetalToolchain`).
- Dec 9 2026, Milestone 2 (part): the six real maps (glTF import, per-map lighting, court colours, photo skies) and the
  real athletes: athlete.glb imported as skeletal meshes, posed every frame by `DinkUE/Source/DinkUE/Private/Rig`
  (the browser game's AthleteRig in plain C++: clip blending, arm IK, the paddle in the hand, lunges, dives,
  turn-and-run, reactions; `DinkUE/Tools/rigtest/run.sh` replays a headless-Chrome match and matches the JavaScript's
  bones to ~1e-8 m), the default looks' outfits and colours, the real paddles and ball.
- Dec 9 2026: sound (every game sound through PickleGame's audio cues, footsteps, music, ambience), the browser's
  camera director (PickleGame camera.h), ball trail, hit sparks, point-win confetti, landing marker.
- Dec 9 2026: doubles (you + a computer partner), best of 3, varied computer looks (aiLookFor), the stadium /
  Wimbledon crowd (instanced Blender fans coloured like the browser's).
- Next: menus / Customize / Shop / progress, the cosmetic effects (trails / win effects / auras per look), online.

## How the port maps the JavaScript
- One header + source per JavaScript file, same function names (`ballSubstep`, `predictPath`, `solveShot`, ...), so a
  change in the browser game is easy to carry over. Globals stay globals inside `namespace pickle` for now; the Unreal
  side owns one match at a time, like the browser game.
- `Math.random` -> `pickle::random01()` (mulberry32, seedable). The JavaScript reference run swaps in the same generator.

## Milestone 1: first playable (low graphics)
- [x] PickleCore: vectors, constants, ball physics (gravity, drag, spin, bounce, net, lines), shot solving, swings and
      hits, rules / scoring (singles, rulebook serving), the AI (all four levels).
- [x] Tests: JS-vs-C++ comparisons (`unreal/PickleCore/test/run.sh`), down to whole matches.
- [x] Unreal project: grey-box court (flat planes + painted lines), a net, two capsule "players" each with a box
      paddle, a sphere ball with a simple shadow, one fixed broadcast camera.
- [x] Controls: WASD move, hold / release mouse or Space to charge and hit, mouse to aim; serve with the same bar.
- [x] You vs the AI, singles, game to 11, score on screen, a simple "You win / You lose" and restart.
- [x] Runs from the editor (Play) and as a packaged Mac app you double-click (`package.sh`; it needs `-package` or the app has no content inside).

## Later (in rough order)
### Gameplay
- [x] All four AI levels (Rookie / Amateur / Pro / Legend) and the AI's personality (smart shots, dives, mishits) (PickleCore)
- [x] Dives, lunges, turn-and-run, auto-move (magnet), landing marker (Dec 9 2026)
- [x] Curves, power drives, kitchen rules and faults, body hits, net cords (PickleCore; Q / E, right-click)
- [x] Signature moves (Super Strike laser, Freeze, Feather, Thunder, Moon, Banana) and the signature meter (Dec 13 2026: F, meter on the HUD, picked in Customize; no special effects yet)
- [x] Doubles (4 players, rulebook rotation), best of 3 (Dec 9 2026: you + a computer partner)
- [x] Game modes: King of the Court, Survival, Mini, rally scoring, Target Practice, free / rally practice (Dec 13 2026: Survival + rally scoring; Dec 14 2026: King of the Court, Mini, Target Practice, free practice with the ball machine)
- [x] Weather that changes the ball (wind, rain) and the looks that go with it (Dec 13 2026: rolled per match, the ball physics, light / fog moods, HUD badge with a wind arrow; Dec 14 2026: rain streaks that lean with the wind, rain hiss, four floodlights + a dark sky at night)
- [x] Tutorial (Dec 14 2026: the 10 lessons + the score-call quiz on PickleGame's tutorial, the ball machine model, the panel)
- [x] Local 2-player (split screen or shared camera), gamepads (Dec 14 2026: gamepads; local 2 players: split-screen singles with a second local player, doubles on one camera)

### Graphics (the reason to use Unreal)
- [x] The real athlete: skeleton + clothes + shoes + hair from the glTF (Dec 9 2026; still to do: body-type morphs,
      hats flattening hair, Unreal skin / fabric materials; skin hidden under clothes done Dec 15 2026; bottoms.glb /
      shoes.glb done Dec 15 2026, cosmetics.glb Dec 14 2026))
- [x] Animations: the existing clips + the browser's own IK, ported (hand on the paddle, reach, lunge, dive)
- [ ] Customize (Dec 13 2026: body, hair, headwear, outfit, shoes, paddle shape / colours, signature; Dec 14 2026: accessories
      (glasses, necklaces, earrings, watches, wristbands, sleeves), the fun hair styles and headwear, locked items with try-on;
      Dec 14 2026: paddle patterns (all 24) + pattern colour, rank finishes, edge guard colour, ball colour + designs (all 8),
      in the Shop too; Dec 15 2026: top / bottom / sock designs (all 22 + 15) + their colours, in the Shop's Clothes tab;
      the extra bottoms (bike / board / capris / leggings / track) and the 10 shoe models, shoe colours (upper / accent /
      sole / laces) and finishes (patent / metallic / glow) done too; Dec 15 2026: skin under long clothes hidden (the
      website's _HIDE_LEGS / _HIDE_ARMS / _HIDE_TOP masks as a 2nd UV, masked M_Skin)): outfits, colours, designs, hair, headwear, accessories, paddle patterns and finishes, ball skins
      (the code-generated hair styles / hats / crown / glasses / jewellery are rigged Blender meshes since v2.24:
      assets/models/cosmetics.glb, built by blender/build_cosmetics.py)
- [x] The maps: Park, Beach, Rooftop, Gym, Stadium, Wimbledon, with their Poly Haven props / trees / skies (Dec 9 2026).
      Dec 14 2026: the browser's baked AO lightmaps on every map (DinkUE Tools/import_lightmaps.py), Wimbledon's lawn
      stripes / wear overlays drawn (translucent meshes without Nanite), the canopy casts no shadow, real shadows
      (virtual shadow maps on High, cascaded on Medium / Low), map meshes and trees are Nanite. Lumen was tried and left
      off: on an M5 at 2560x1600 its screen probes cost ~21 ms a frame (High fell from ~55 to ~22 FPS); revisit on
      faster GPUs (DinkMatch ApplyQuality)
- [x] Effects: hit / bounce effects, trails, point-win and walkout effects, rank smoke and sparkles, crowd (done:
      hit sparks; Dec 14 2026: every ball trail, point-win effect and walkout effect of the browser game on a particle
      engine of instanced camera-facing quads (DinkUE DinkParticles / DinkCosFX, the website's atlas exported by
      unreal/tools/make_fx_textures.py), shown on the lobby stage's showcase; Dec 14 2026: the walkout intro before every
      match (each player's close-up, card, celebration and walkout effect; Space / click skips); Dec 15 2026: rank
      smoke and sparkles (rankfx.js: wisps, puffs, sparkles, glints) on rank-finish paddles and the Pickle King crown,
      which is wearable now (locked until wasKing, try-on works), in matches and on the lobby stage, Settings -> Rank
      effects, off on Low (DinkUE DinkRankFX.cpp); Dec 15 2026: bounce effects (fx.js fxBounce: the ball squashes for up to
      75 ms and 2-8 map-tinted dust puffs spread from the spot, DinkFX::Bounce))
      (particle atlas: src/render/particles.js, 4 x 3 cells since v2.25: glow, spark, star, confetti, smoke, flame, ring,
      ember, heart, coin, bubble, petal; sizes below are sprite sizes in metres, rates per second, lifetimes in seconds)
- [x] (Dec 14 2026: all six, in matches and on the lobby stage) Auras (v2.25, look field `aura`, src/render/aura.js; the height rule is ported: PickleGame `aura`): one flat ground
      ring per player (radius AURA_R 0.6 m, quad 1.32 m, slowly turning, +-6% pulse) + particles + a soft haze; the
      particles' height limit H eases between 1.0 m (rally / serve in the air) and 1.9 m (otherwise) over 0.4 s, and
      every spawn is clamped so it can't rise above H. Low quality = the ring only. Haze (every aura): 9/s smoke puffs,
      size 0.34-0.46 -> 0.56, life 0.8-1.1, alpha ~0.3-0.4, centres under 0.6 H, radius 0.2-0.45 m.
      Gold Dust: ring #ffcf4a a0.32; 20/s stars 0.09-0.15, life 0.6-1.0, twinkle, rising 0.1-0.35 m/s.
      Frost: ring #a8dcff a0.4; 18/s star flakes 0.09-0.13 swirling round the feet (tangential 0.6-1.0 m/s), life 0.7-1.0.
      Shadow: ring #140a1e a0.55 normal blending; 15/s dark smoke wisps 0.14-0.2 x 0.3-0.44, life 0.7-0.95, alpha 0.62.
      Electric: ring #7fb4ff a0.36; an arc every 0.35-0.6 s round the legs (blue #6fa8ff, 0.45 s) + 10/s sparks 0.06-0.09,
      life 0.18-0.32. Rainbow: hue-cycling ring (0.25 turns of hue a second) + 10/s glow motes 0.12-0.18.
      Ember: ring #ff7a2a a0.4; 30/s embers 0.07-0.11, life 0.6-1.0, rising 0.7-1.6 x H m/s.
- [x] (Dec 14 2026: the trails, point-win and walkout effects, the paddle patterns Topo / Aurora and the ball designs
      Checker / Lava, all done) New effects (v2.25, src/render/fx.js): trails Smoke (grey ribbon x1.3 width, smoke puffs 0.1-0.14 -> 0.32),
      Hearts (pink ribbon, heart sprites 0.13-0.19, 45% of frames), Comet (white-blue ribbon x2.6 width, slower fade,
      a glow 0.38 at the ball + 2 sparks a frame); point-win Bubbles (150/s bubbles 0.1-0.24 for 0.8 s, rising, popping
      rings at 0.7-1.6 s), Coin rain (gold flash 1.8 m, 160/s spinning coins for 0.9 s from 3 m, bouncing), Shockwave
      (rings 3.2 m / 4.4 m 120 ms apart, 34 dust puffs flung out at 3-5 m/s, camera shake 0.06); walkouts Petals
      (40/s petals swirling, pinks / white), Ice (star crystals, cold mist, a frost ring now and then), Pixel (square
      chips in the shirt colour rising). Paddle patterns Topo (contour lines) / Aurora (green-violet bands) and ball
      designs Checker / Lava (emissive cracks) are shaders / canvas paintings in src/render/models.js.
- [x] (Dec 9 2026, seated; cheering still to do) Crowd: assets/models/crowd.glb (blender/build_crowd.py, v2.24.2): seated fans, 4 hair styles x full / Lo detail,
      vertex colour R = body part (colour per fan in the material, e.g. per-instance custom data on an instanced static
      mesh), shape key `cheer` = stand up + arms up (a static mesh drops morphs: bake the delta into a UV channel and play
      it with World Position Offset, like the browser's shader). Tutorial ball machine: assets/models/ballmachine.glb.
- [x] Cameras: rally camera, finale / cinematic (done Dec 9 2026, PickleGame directCamera), replays (Dec 14 2026: T between points + Watch replay on the results card, PickleGame replay.h)
- [x] Graphics settings (Low / Medium / High) and a frame-rate target of 60+ (Dec 14 2026: Unreal scalability per level,
      TAA instead of TSR (TSR alone cost ~25 ms a frame on the M5), a 60 FPS resolution controller, Settings -> Show FPS;
      measured on High at 2560x1600 on an M5: Wimbledon 59.9, Gym 59.9, Park 59.7, Stadium 59.8 FPS at 70-90%
      resolution; before, 47-58 FPS; Medium and Low hold 60)

### Menus and progress
- [ ] Menus (drawn on the HUD canvas, not UMG): home lobby, Play, Quick match, Settings, Customize, Game modes, Career, Practice (rally practice), Career stats, Multiplayer (friend codes) done (Dec 13 2026), Ranked, the tutorial / practice panel, Shop (Dec 14 2026)
- [x] Shop (Dec 14 2026): coins pill, daily coin claim on the home screen, 4 daily deals (25% off, from the items the app
      can draw) + every item by category, try-on on the stage athlete, Buy -> Confirm -> Equip (PickleGame `shop` rules).
      Sells hair / headwear / accessories and (Dec 14 2026) effects: trails, point-win / walkout effects, auras, paddle /
      ball designs, (Dec 15 2026) clothing designs, shoes and shoe finishes: every category; (Dec 15 2026) item
      pictures (src/ui/itempics.js: the item rendered on its own athlete / paddle / ball / effect, cached). Customize and the Shop scroll (wheel / trackpad / Page Up-Down) when taller than the window
- [ ] Career (5 tours), XP / levels, titles, career stats (Dec 13 2026: the 5 tours with their rivals / venues / doubles partner, trophies, XP / levels, coins, a Career stats page; Dec 15 2026: titles (Customize -> Personality, shown in the walkout intro) and the career / colour-pack reward colours)
- [ ] Ranked (ELO, ranks, seasons, placement, packs, rank rewards) (Dec 14 2026: Ranked screen + ranked vs the computer with ELO / placement / shields / seasons results; packs, rank rewards, online ranked to do)
- [ ] Players' progress: read the same account data (Supabase) so a player keeps their level / rank in both versions
- [x] Audio: the existing music and sounds, crowd / ambience per map (Dec 9 2026: DinkFX + PickleGame audio cues;
      no settings sliders yet - the browser's default volumes; Dec 9: voice-free crowd bed, applause for cheers, ambience
      only in matches, Sound on / quiet / off on the title screen)
- [x] (Dec 9 2026) Title screen readable: a side panel with crisp text and clickable buttons, settings kept between
      launches, full Retina resolution (Graphics High / Medium / Low), the net drawn as a see-through net (M_Net)

### Online
- [ ] Accounts (Supabase sign-in over HTTPS)
- [x] Online matches through the same match server as the browser game (`server/relay.py`, WebSocket), speaking the
      same messages, so browser and Unreal players play each other (cross-play) (Dec 13 2026: friend codes, 1v1,
      either side hosts; DinkNet.cpp + PickleGame netproto; tested app <-> app on the live server and app <-> website
      both ways on a local copy of the server)
- [x] Friend codes (Dec 13 2026; the website needs its player signed in to open its friend-code panel)
- [ ] Quick match, 2-4 player lobbies, ranked queues, spectating, tournaments

### Shipping
- [x] Packaged Mac app, app icon, version number, "what's new" (Dec 14 2026: "DINK! Pickleball", v0.9.0, icon from
      DinkUE/Icon, What's new card + version label; DinkUE/package.sh)
- [ ] Windows .exe (not needed yet, owner Dec 14 2026; needs a Windows PC or a cross-compile toolchain)
- [ ] Sharing the Mac app without warnings needs an Apple Developer account ($99/year, the owner's call)
- [ ] In a browser: only if Unreal's web export becomes stable (experimental in 5.9 Preview); until then the three.js
      version is the browser game
