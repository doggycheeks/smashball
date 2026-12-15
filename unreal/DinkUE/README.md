# DinkUE: DINK! Pickleball in Unreal Engine 5.8 (first playable: real maps and athletes)

A grey-box version of the match: you vs the computer, singles, game to 11. The rules, physics and AI are PickleCore
(`unreal/PickleCore`, the C++ port of the browser game's `src/core`), so the ball, the shots, the serving rules and
the computer play exactly like the browser game. The six maps, the athletes (with their clothes, hair, shoes and
animations), the paddles and the ball are the browser game's own models; without imported assets it falls back to a
grey box built from Unreal's basic shapes.

## First: import the assets (once, and after any asset change)
The maps, court and models come from the browser game's glTF files, converted by `python3 unreal/tools/export_assets.py`
(-> unreal/assets/ue/). `Tools/import_assets.py` imports them into this project, headless (~2 min):
```
"/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd" "$PWD/DinkUE.uproject" \
  -run=pythonscript -script="$PWD/Tools/import_assets.py" -unattended -nosplash -nullrhi -nosound
```
It makes one level per map (`Content/Dink/Levels/L_<map>`: the court + the map's scene), then runs
`Tools/make_materials.py` (the court shader `M_CourtSurface`, the sky dome `M_SkyDome`, `M_Tinted`, the sky cubemaps).
It also runs `Tools/import_athlete.py` (every garment / hair / shoe of athlete.glb as its own skeletal mesh, the clips,
the paddles, the ball, under `Content/Dink/Chars` / `Content/Dink/Props`) and `Tools/export_rig.py` (the skeleton and
clips as text, `Content/DinkRaw/athlete_rig.txt`, read by the C++ rig at start-up) and `Tools/import_audio_fx.py` (the
game's sounds -> `Content/Dink/Audio`, the effect materials `M_Glow` (also used by instanced meshes: the rain) / `M_Ring` and the crowd's `M_Crowd`), and
`Tools/export_crowd.py` (the stadium / Wimbledon seats -> `Content/DinkRaw/crowd_<map>.txt`).
`Content/` is generated: not committed. Without it the game falls back to the grey-box court.

## Play it
- **The app:** `./package.sh` builds `Packaged/Mac/DinkUE-Mac-Shipping.app` (or similar: the script prints the path).
  Double-click it. The first package takes 15-30 minutes (Unreal cooks its shaders); later ones are quicker.
- **In the editor:** double-click `DinkUE.uproject` (if it asks to rebuild modules, say Yes), then press Play. Or
  compile from the terminal with `./build.sh` first.
- Needs Unreal Engine 5.8 (Epic Games Launcher), Xcode, and Xcode's Metal Toolchain
  (`xcodebuild -downloadComponent MetalToolchain`; without it Unreal stops with "missing Metal Toolchain").

## Controls (the browser game's)
- WASD or the arrows: move (auto-move helps you to the ball, like the browser game's default).
- Mouse: aim (the yellow disc; on your serve it stays in the service box).
- Hold and release the left button or Space: hit. The longer you hold, the harder (full at 0.7 s). On your serve the
  bar fills over 1.2 s; let go in the green zone for a perfect serve.
- Right button: power shot. Q / E: curve. Esc: back to the title screen (Esc there quits).
- T between points (or "Watch replay" on the results card): replay the last rally from the broadcast replay camera.
  Space / Enter changes the speed, the arrows skip, T / Esc closes it.
- Gamepad: left stick or d-pad moves, A holds / releases to hit, X or RT power, LB / RB curve, Y signature; in the
  menus A = Enter and B = back.
- Local 2 players (Multiplayer -> Local 2 players): singles = P1 vs P2 on a split screen (left / right, a camera and HUD
  each), doubles = P1 + P2 against two computers on one camera. P1: WASD, Space, Left Shift power, Q / E curve, F
  signature; P2: the arrows, Enter, Right Shift, , / . curve, ' signature; you aim with your movement keys. The first
  gamepad plays P1, the second P2 (Unreal's second local player). Local matches give no XP or coins.
- Title and result screens (a panel on the left; click a button or press its key): 1-4 the computer (Rookie, Amateur,
  Pro, Legend), M the map (Random = a new map each match, like the browser game), C the court colours, F singles /
  doubles, B one game / best of 3, G graphics (High / Medium / Low: Unreal's scalability levels
  plus the pixel count; on every level a controller lowers the resolution, down to 70%, when the frame rate drops under
  60 and raises it again after 3 s of headroom; Settings -> Show FPS shows the frame rate), V sound (on / quiet / off); Play or Enter starts. The choices are kept between launches
  (`Saved/DinkSettings.txt`; test runs with -dinkauto / -dinkbot neither read nor write it).

## How it's put together
- `Source/DinkUE/Private/Core/Pickle_*.cpp` compile PickleCore's sources into the game module (one copy of its globals
  in one binary). Edit `unreal/PickleCore/src/`, never these wrappers. They `#undef PI` first: Unreal's shared
  precompiled header still defines the legacy `PI` macro, which would rewrite PickleCore's own constant.
- `ADinkGameMode` (no pawn) spawns `ADinkMatch`, which runs the match like main.js's loop: fixed 1/120 s `simTick`,
  then the events, then drawing interpolated between ticks (`bodyAt`, `paddlePose` at the render time). It builds the
  court, net, the players, ball + blob shadow, aim disc, lights (sun, sky atmosphere, sky
  light, fog, fixed exposure) and the broadcast camera. `ADinkHUD` draws the scoreboard, callouts, the charge / serve
  bar and the title / result screens with the Canvas (no UI assets): text through Slate's font cache with the engine's
  Roboto at the real pixel size (scaling the old bitmap fonts was blurry). `DefaultEngine.ini` turns on
  `bAllowHighDPIInGameMode` (without it a Retina Mac drew the game at half resolution and stretched it) and TAA
  (`r.AntiAliasingMethod=2` + upsampling: TSR cost ~25 ms a frame on the M5's GPU at 2560x1600, High ran at ~22 FPS);
  `ApplyGraphics` sets the screen percentage itself (the engine's default lowered it on big screens).
  The packaged app also needs `NSHighResolutionCapable` in its Info.plist (the engine's template says false: the whole
  app was drawn at half resolution, very pixelated): `package.sh` sets it in `Build/Mac/Resources/Info.Template.plist`.
  Full screen on a Mac put the window under the menu bar with the whole screen's height, so its bottom hung off the
  screen (the lobby's Play button was cut off): `ApplyGraphics` shrinks it to the visible height (log line `DINK window`).
- Sound (`DinkFX.cpp`): the browser's cues and volumes, but the crowd never uses the browser's synthetic voices (owner:
  "random noises that sound like talking"): the stadium / Wimbledon bed is `amb_crowd` (`unreal/tools/make_ue_audio.py`,
  run by export_assets.py), cheers / aww play the applause, and the map's ambience only plays in a match.
- The athletes (`DinkAthlete.cpp`): `Rig/AthleteRig.cpp` is the browser game's AthleteRig (models.js) in plain C++
  (clip blending like THREE.AnimationMixer, the arm IK, the paddle in the hand, lunges, dives, turn-and-run,
  reactions), checked against the JavaScript by `Tools/rigtest/run.sh` (records a match in headless Chrome and
  replays it: bones within 1e-7 m). Each frame its bone matrices are mapped onto a `UPoseableMeshComponent` body; the
  outfit follows it (leader pose). The paddle is drawn from the hand like world.js's applyPose. The looks are the
  browser's defaults (LOOK_DEF for you, AI_LOOK for the computer). Not yet: body-type morphs, hats flattening hair,
  the extra bottoms / shoes, paddle patterns.
- Cosmetics (cosmetics.glb, cosmetics.js cosApply's rules): fun hair, fun headwear, glasses, necklaces (one mesh per
  top), earrings, watches and athlete.glb's sunglasses / wristbands / sleeve / knee sleeves, followers of the body like
  the outfit. The shape keys the browser sets (hair_<style> on fun headwear and the crown, 'over' on watches) can't be
  set on a leader-pose follower, so `unreal/tools/export_assets.py` also writes `cosmetics_fit.glb` (each such piece
  baked at that key, '<name>__<key>'; checked by check_assets.py) and `Tools/import_athlete.py` imports it to
  /Game/Dink/Chars/CosmeticsFit (`DINK_ONLY=cosmetics_fit` imports just that file). Items the website sells or gives
  from packs (packs.js FREE_ITEMS = the free ones) show a padlock in Customize: a click tries them on (menu.js tryOn),
  nothing is saved; owned items are `prog.items` in DinkSettings.txt.
- The Shop (`ADinkHUD::ShopScreen`, `ADinkMatch::ShopDeals / ShopSelect / ShopBuyPress`): src/ui/shop.js with PickleGame's
  shop.h rules (prices by rarity, 25% off deals, buyItem). It sells only items the app can draw (`ShopShows`: hair,
  headwear, glasses, necklaces, earrings, watches, ball trails, point-win / walkout effects, auras); its daily deals are dailyDeals() over those (the others count as
  owned), so they differ from the website's. Deals / purchases are saved as prog.dealsDay / dealIds / bought.
- Shop item pictures (`FDinkItemPics`, src/ui/itempics.js): a second scene capture in a studio 40 m beside the lobby
  stage films each item on its own athlete in your look (bone-aimed close-ups per kind, the paddle face, the ball, a
  frozen frame of the effect) into a 256 px target, one picture every few frames and only for tiles on screen, drawn
  through M_Stage; LRU cache of 120 (the evicted target is reused). A picture waits until every material it films has
  its shaders (`Ready`): in the editor a fresh garment / shoe material is drawn with the engine's grey grid while it
  compiles, and that picture would stay in the cache.
- Titles and reward colours (profile.js TITLES / COLOR_PACKS, career.js tour rewards): Customize -> Personality picks a
  title (`look.title`, shown under your name in the walkout intro only once `titleOpen` says it's earned); locked titles
  show a padlock and say what earns them. The Top / Paddle colour rows add the career tours' reward colours (shown once
  that tour's trophy is won) and the Neon / Pastel / Metallic packs (locked with a padlock until level 3 / 6 / 10).
  The counters the titles need (prog.perf / dives / sigs / dblWins / legendWins) are counted like main.js.
- `Source/DinkUE/Private/Game/PickleGame_*.cpp` compile `unreal/PickleGame` (the rest of the browser game's logic in
  C++) into the module the same way. Used so far: the sound cues (audio.js: which sound, gain, pitch, where), footsteps,
  music / ambience choice, and the camera director (fx.js directCamera: follow camera, long-rally camera, screen
  shake, the winner's orbit at the end).
- `DinkFX.cpp`: the sounds (spatial ones placed in the world, the browser's default volumes, menu / match music,
  each map's ambience loop), hit sparks and the landing marker (main.js: the next bounce of the ball in flight), and
  the players' cosmetic effects through `DinkCosFX.cpp`: the last hitter's ball trail, the winners' point-win effects
  (like the website, a player without one plays nothing), auras (the height limit from PickleGame aura.h).
- `DinkRankFX.cpp` (part of `FDinkCosFX`): src/render/rankfx.js - smoke wisps (chains of smoke points drawn as skinny
  camera-facing ribbons with the particle engine's one-frame quads), puffs, sparkles and glints for a paddle with a rank
  finish and the Pickle King crown (headwear 'crown': CosCrown from cosmetics.glb, its centre / point tips per hair style
  from `Content/DinkRaw/crown.txt`, written by `Tools/import_designs.py` from the node's extras). `FDinkAthlete` keeps
  the drawn paddle frame (`PaddleFrame`) and turns the crown points through the head bone (`CrownPoints`); DinkMatch
  feeds them per player and for the lobby stage (slot 4). Settings -> Rank effects (`rankFx` in DinkSettings.txt);
  never on Low. Test: `"-dinklook=paddleFinish:gold+headwear:crown"`.
- `DinkParticles.cpp` = src/render/particles.js: camera-facing quads on two instanced meshes (`M_Particle` additive,
  `M_ParticleAlpha` normal; per-instance custom data = atlas cell + colour + alpha), billboarded on the CPU each frame
  for the camera that films them (the match camera; split screen: P1's). `DinkCosFX.cpp` = fx.js's trails / point-win /
  walkout effects + aura.js on top of it, plus soft rings (`M_FxRing`) and lightning tubes (`M_GlowInst`). The atlas /
  ring textures are the website's own canvases, drawn in headless Chrome by `unreal/tools/make_fx_textures.py` (run by
  export_assets.py) and imported by `Tools/import_audio_fx.py`. The lobby stage shows them too (the capture's
  show-only list holds the effect components): the aura always; on Customize -> Effects, or trying an effect on in the
  Shop, a ball circling the athlete with the trail, the point-win effect every 3 s and the walkout effect at the feet.
  `M_Stage` composites the capture premultiplied, so glowing (additive) effects show over the lobby backdrop.
- Walkout intros (main.js introStart / introShow / introEnd, `ADinkMatch::IntroStart / IntroShow / IntroStep / IntroEnd`):
  before every match but the tutorial / practice, each player in turn for 1.9 s (doubles 0, 2, 1, 3): the camera.h
  intro close-up, the celebration, the walkout effect at the feet and the card (PickleGame `MatchFlow::introCard`, drawn
  by `ADinkHUD::IntroCard`). The match waits; Space / Enter / Esc / a click skips. An online guest sends 'ready' when its
  intro ends (the host waits for it, as before). Test runs (-dinkauto / -dinkbot) skip it unless `-dinkintro`.
- `DinkCrowd.cpp`: the stadium / Wimbledon fans (maps.js buildCrowd): crowd.glb's four fan styles as instanced
  meshes on the map's seats, each coloured from its seat number with the browser's hash (`M_Crowd` reads the colours
  from per-instance custom data). They don't stand up to cheer yet.
- Doubles (F on the title screen): you + a computer partner in your colours vs two computer players whose looks come
  from PickleGame's aiLookFor (names from AI_NAMES); B = best of 3 games. Both use PickleCore's own rules.
- Coordinates: game metres (x right, y up, you at +z looking toward -z) -> Unreal centimetres: (x, y, z) -> (-z, x, y) x 100.
- The game starts on the engine's empty `/Engine/Maps/Entry` (Config/DefaultEngine.ini) and streams the chosen map's
  level in (`LoadMap`, turned 90 deg: Interchange puts glTF (x, y, z) at Unreal (x, z, y)). `DinkMaps.cpp` = the
  browser game's MAPS table (sun, sky light, fog, exposure, photo sky on a dome) + the court's colours (THEMES).
  Roofs (`*Ceiling*` meshes) cast no shadow, like the browser game.

## Graphics (v0.9.0)
- `ApplyQuality` (DinkMatch.cpp) sets Unreal's scalability (High 3 / Medium 2 / Low 1) and the cvars: no Lumen
  (`r.DynamicGlobalIlluminationMethod 0`, also written into the post-process overrides, which win over the cvar: Lumen's
  screen probes cost ~21 ms a frame on the M5 and High dropped to ~22 FPS, the browser game dropped Ultra for the same
  reason), screen-space reflections except on Low, virtual shadow maps on High, vsync. `FDinkDynres` = the 60 FPS
  resolution controller (judges the frame rate: Metal's GPU timer counts idle time, so GPU ms are useless on a Mac).
- Baked AO: `Tools/import_lightmaps.py` (run by import_assets.py) imports the browser game's `lm_<map>` lightmaps and
  plugs them into the glTF material instances used only on meshes with a 2nd UV (`bHasOcclusionTexture`, texcoord 1; a
  static switch, so it is set at import, not at runtime). Map meshes are Nanite (trees too); translucent ones
  (Wimbledon's lawn stripes / wear, glass) are drawn without Nanite and lifted a hair above the lawn (`StyleMap`).
- Version: `ProjectVersion` (DefaultGame.ini) = `VersionInfo` (DefaultEngine.ini, the Mac app's version); package.sh
  stops if they differ. Each new version gets an entry at the top of `DinkNews()` (`Private/DinkWhatsNew.h`): the
  What's new card opens once per version, the version label bottom left reopens it.
- A new map level must be added to `+MapsToCook` in Config/DefaultGame.ini (DirectoriesToAlwaysCook skips levels: the
  packaged app drew the grey-box court instead of every map until Dec 14 2026).
- Paddle patterns / rank finishes / ball designs (Dec 14 2026): `unreal/tools/make_paddle_textures.py` (run by
  export_assets.py) runs models.js's own painters in headless Chrome. A pattern only blends the paddle colour and the
  pattern colour, so it is baked three times into `pat_<id>_f` (fixed part) and `pat_<id>_w` (weights of the paddle
  colour / pattern colour / camo's mixed colour) and `M_PaddleFace` rebuilds any colours (`PaddleFace` in DinkAthlete.cpp;
  topo and circuit have special cases noted there). `M_BallSkin` = applyBallSkin's shader in HLSL. Both are made by
  `Tools/import_paddle_ball.py` (run by import_assets.py). Customize shows a second, face-on paddle on the stage
  (`FDinkAthlete::ShowPaddle`) and the ball on the Ball tab. Menu action ids: `DinkAct::CustSet` starts at 10000 (field
  x 100 + value), so new Customize fields can't run into the Shop's ids.
- Clothing designs (Dec 15 2026): `M_Garment` (made by `Tools/import_designs.py`, run by import_assets.py) is the glTF
  garment material plus models.js's TOP_DESIGN_GLSL / TOP_DESIGN_MAIN in HLSL, worked out from the bind-pose position
  (PreSkinnedPosition through a vertex interpolator; it is vertex-shader only). `GarmentDesign` in DinkAthlete.cpp swaps it
  onto the top's Shirt_* parts, the bottom's Shorts* part and Socks_knit when a design is on (plain clothes keep the glTF
  material). Bottoms / socks also need their height range (cosmetics.js applyGarmentDesign's bounding box): the same
  script writes `Content/DinkRaw/garment_y.txt` (generated, not committed). The material must keep its skeletal-mesh and
  morph-target usage flags or the game draws the default grey checker.
- Extra bottoms / shoes (Dec 15 2026): bike / board shorts, capris, leggings, track pants come from bottoms.glb and the
  eight extra shoe models from shoes.glb (`/Game/Dink/Chars/Bottoms`, `/Game/Dink/Chars/Shoes`, imported by
  import_athlete.py); they follow the body by bone name like everything else (`SetLeaderPoseComponent`). Shoe colours
  (upper / accent / sole / laces) and finishes (patent, metallic, glow) are set per material slot (`ShoeFinish` in
  DinkAthlete.cpp, models.js setLook's shoe pass).
- Skin under clothes (Dec 15 2026, models.js setLook): Unreal's glTF import drops BodyMx's _HIDE_LEGS / _HIDE_ARMS /
  _HIDE_TOP, so unreal/tools/export_assets.py (add_hide_uv) packs them into a 2nd UV (u = legs + 2 arms + 4 top bits) and
  the body's Skin slot gets M_Skin (Tools/import_designs.py: the glTF material's numbers, masked; the mask is worked
  out per vertex from HideLegs / HideArms / HideTop and cut at 0.5 like the browser's varying). DinkAthlete.cpp SkinHide:
  legs under sweats / joggers / leggings / track pants, arms under long / hoodie / sweater, and the chosen top's bit. `-dinkclosefeet` (with `-dinkclose=0`) aims the test
  close-up at the shoes.
- App icon: `Icon/AppIcon-1024.png`, drawn from `Icon/app_icon.html` by `Icon/make_icon.sh` (headless Chrome);
  package.sh turns it into the Mac icon set and names the app "DINK! Pickleball".

## Test switches (command line)
`-dinkauto` (the computer plays both sides), `-dinkbot` (a test bot presses your keys: serves with a ~0.75 s hold,
swings at balls in reach - checks the human controls end to end), `-dinkdiff=0..3`, `-dinkshot=<png>`,
`-dinkshotat=<s>`, `-dinkquit=<s>`, `-dinkmap=<id|random|grey>`, `-dinkclose=<0|1>` (a close-up side camera on that player), `-dinkdoubles`, `-dinkbo3`, `-dinkhost=<CODE>` / `-dinkjoin=<CODE>` (host / join a friend code at once),
`-dinkserver=ws://127.0.0.1:8787` (a local match server: `PORT=8787 python server/relay.py` from the repo root). `-dinkprog` (a test run still works out the results card's progress lines, ranked ELO included, without saving), `-dinktarget=<n>` (shorter games). `-dinkpick=895` plays ranked vs the computer, `852` King of the Court, `853` Mini, `700` the tutorial (`-dinktutstep=<n>` starts at lesson n, 0-based), `701` free practice, `702` Target Practice. `-dinkwx=rain|night|wind|...` forces the weather, `-dinkreplayat=<s>` opens the replay of the last rally at that many seconds. `-dinkpick=899` starts local 2 players (with `-dinkbot` the bot plays both P1 and P2; `-dinkdoubles` for doubles), `-dinkscreen=local` opens its screen. `-dinklook=glasses:star+chain:pearls+hair:afro` dresses your athlete (look keys; a
run with `-dinklook` or `-dinkpick` saves nothing), `-dinkcat=5` opens Customize -> Accessories. `-dinkscreen=shop` opens the Shop; `-dinkpicks=4029+3950+3950` makes several clicks a second
apart (ShopItem + the item's index in packItems(), then Buy, Confirm); `-dinkcoins=<n>` sets the coins for a test run (not saved); `-dinkscroll=<px>` opens Customize / the Shop scrolled down; `-dinkgfx=0|1|2` graphics High / Medium / Low, `-dinkfps` the FPS meter, `-dinkperf` a `DINK perf` log line a second (`-dinkprofile`: one ProfileGPU 15 s in), `-dinknodynres` fixed resolution, `-dinkcv=r.Name=1+r.Other=0` cvar overrides, `-dinknews` opens What's new; `-dinkcat=6` Customize -> Paddle (`-dinklook=paddlePattern:galaxy+paddleColor:#7c3aed+paddleFinish:gold+ballSkin:lava`), `-dinkcat=7` -> Ball, `-dinkcat=8` -> Effects; `-dinkcat=4` -> Shoes (`-dinklook=shoes:retro+shoeFinish:glow+shoeSole:#222222`), `-dinkcat=3` -> Outfit (`-dinklook=topDesign:flames+bottomDesign:camo+sockDesign:checker`)
(`-dinklook=aura:ember+ballTrail:fire+winFx:fireworks+walkFx:flames` shows them on the stage). The log (`~/Library/Logs/DinkUE/DinkUE.log`) gets a `DINK ...` line per point and
per hit. Example:
```
"/Users/Shared/Epic Games/UE_5.8/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor" "$PWD/DinkUE.uproject" \
  -game -windowed -ResX=1280 -ResY=720 -nosound -dinkbot -dinkshot=/tmp/shot.png -dinkshotat=14 -dinkquit=60
```
