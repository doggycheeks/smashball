# Change log: doggycheeks
Last read: kurschel30-debug.md up to 2026-12-04 · v2.18.1 (spectators on foot)

## 2026-12-15 · Unreal only · titles and reward colours
What: the Unreal Customize screen gets a Personality tab with the titles (profile.js TITLES, not the DEV one): earned ones
can be picked, locked ones show a padlock and say what earns them ("Locked: ..."); the walkout intro shows your title
under your name (only if earned, like introCard). The Top colour and Paddle colour rows now include the career tours'
reward colours (hidden until that tour's trophy is won) and the Neon / Pastel / Metallic colour packs (padlocked until
level 3 / 6 / 10, try-on still works). The game now counts the title counters like main.js (sweet-spot hits, dives,
signature moves, doubles wins, Legend wins) and saves them as prog.perf / dives / sigs / dblWins / legendWins.
Files: unreal/DinkUE/Source/DinkUE/Public/DinkLook.h, Private/DinkAthlete.cpp (Title field, reward colours, Personality
category), Public/DinkMatch.h + Private/DinkMatch.cpp (Owns / LockReason / CustHidden, counters, intro prof / career),
Private/DinkHUD.cpp (padlocked swatches), unreal/DinkUE/README.md, unreal/ROADMAP.md.
Browser game untouched, no version bump, no schema change.
Don't undo: the intro checks titleOpen (a fresh profile with look.title set still shows Rookie, like the website).

## 2026-12-15 · Unreal only · Shop item pictures
What: the Unreal Shop shows a picture of every item, like the website (src/ui/itempics.js): the item put on an athlete
in your look and filmed close up (hair / headwear / glasses / earrings / necklace / watch / top / bottom / shoes, camera
aimed at the bone like picSetup), the paddle face, the ball, a trail behind a flying ball, or a frozen frame of a
point-win / walkout effect / aura. A second scene capture in a studio 40 m beside the lobby stage makes one picture every
few frames, only for tiles on screen, into a 256 px target (LRU cache of 120). Deal cards and item tiles were redrawn
around the picture (rarity glow behind it, "-25%" badge on it). A picture waits until every material it films has its
shaders: in the editor a fresh garment / shoe material is drawn with the engine's grey grid while it compiles.
Files: unreal/DinkUE/Source/DinkUE/Private/DinkItemPics.h/.cpp (new), DinkAthlete.h/.cpp (BonePos, ShowPaddleParts,
HeightOf), DinkMatch.cpp / Public/DinkMatch.h (Pics, DinkBallMaterial), DinkHUD.cpp (Shop cards / tiles),
unreal/DinkUE/README.md, unreal/ROADMAP.md.
Browser game untouched, no version bump, no schema change.
Packaged app (follow-up commit): the shader check is editor-only (the engine has no such call in a shipping build), and
every build also waits while a shown part's pipeline states are precaching (UE5 doesn't draw a new mesh until then: the
first picture of a session was empty in the packaged app), then a few settled frames.
Don't undo: the Ready() wait before filming (without it the first pictures of a session show grey grid shirts / black
shoes and stay cached); the studio lights are ~2x the website's numbers on purpose (they match the stage athlete's light).

## 2026-12-15 · Unreal only · skin hidden under long clothes
What: like the website (models.js setLook), the Unreal athlete no longer draws skin that the chosen clothes cover: legs
under sweats / joggers / leggings / track pants, arms under long sleeve / hoodie / sweater, and the skin under the chosen
top (its bit in _HIDE_TOP), so knees, elbows and the chest no longer poke through when bending. Unreal's glTF import drops
custom attributes, so export_assets.py packs the three masks into a 2nd UV on BodyMx (u = legs + 2 arms + 4 top bits;
check_assets.py checks it), and the body's Skin slot gets a new masked material M_Skin (import_designs.py) that copies
the imported skin material's numbers.
Files: unreal/tools/export_assets.py, unreal/tools/check_assets.py, unreal/DinkUE/Tools/import_designs.py,
unreal/DinkUE/Source/DinkUE/Private/DinkAthlete.cpp (SkinHide), unreal/DinkUE/README.md, unreal/ROADMAP.md.
After pulling: re-run export_assets.py, then import_athlete.py (DINK_ONLY=athlete,bottoms,shoes,cosmetics,cosmetics_fit)
and import_designs.py (or the whole import_assets.py). Without M_Skin the skin is simply drawn whole, as before.
Browser game untouched, no version bump, no schema change.
Don't undo: the masks go in a UV, not a vertex colour (vertex colours can be sRGB-converted on import, which would
scramble the top bits).

## 2026-12-15 · Unreal only · bounce effects (dust puffs + ball squash)
What: every bounce of the ball on the court now does what the website's fx.js fxBounce does: the ball flattens for up to
75 ms (full at 6 m/s impact) and 2-8 small dust puffs (round(impact x 1.2)) spread from the spot, rise a little and fade
over 0.625 s, tinted by the map (sand on the beach, wood dust in the gym, light grey elsewhere). Drawn on the existing
particle engine (alpha pool, smoke sprite, ~0.1 m like the browser's points). Works in matches, the tutorial and for an
online guest (the host's bounce events). Hit sparks unchanged. ROADMAP's Effects line is now done.
Files: unreal/DinkUE/Source/DinkUE/Private/DinkFX.h/.cpp (Bounce, BallSquash), DinkMatch.cpp (ball scale x squash),
unreal/ROADMAP.md.
Browser game untouched, no version bump, no schema change.
Don't undo: the puffs stay small and faint like the website's (they're meant to be a subtle touch, not a cloud).

## 2026-12-15 · Unreal only (no version bump) · rank smoke + sparkles, Pickle King crown
- **What:** rank-finish paddles (gold / platinum / diamond / ruby / champion) smoke and sparkle like on the website: thin
  smoke wisps from points sliding round the rim (left behind as a trail when you swing), puffs, sparkles and glints in
  the finish's colours. The Pickle King crown can be worn (Customize -> Headwear; locked until the save says wasKing,
  try-on works) and has its own wisps / sparkles / glints from its points. In matches (every player) and on the lobby
  stage. Settings -> Rank effects (on / off); never on Low, like rankfx.js rankFxOn.
- **How:** `DinkRankFX.cpp` ports rankfx.js (SmokeWisp, RankParticles, Glints) onto the particle engine: wisps are drawn
  as one-frame camera-facing quads (core + 3.4x halo), the puffs / sparkles are normal particles, glints are star quads.
  `FDinkAthlete` keeps the drawn paddle frame and turns the crown's tips through the head bone; the crown fit per hair
  comes from Content/DinkRaw/crown.txt (Tools/import_designs.py, from the CosCrown node's extras in cosmetics.glb).
- **Files:** DinkUE/Source/DinkUE (DinkRankFX.cpp new, DinkCosFX.h/.cpp, DinkAthlete.h/.cpp, DinkMatch.h/.cpp,
  DinkHUD.cpp), DinkUE/Tools/import_designs.py, DinkUE/README.md, unreal/ROADMAP.md.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the smoke stays skinny (owner's rule for the website's rank smoke: it must not cover the screen).

## 2026-12-15 · Unreal only (no version bump) · extra bottoms, shoe models, shoe colours + finishes
- **What:** Customize -> Outfit has the five extra bottoms (bike shorts, board shorts, capris, leggings, track pants);
  Customize -> Shoes has all 10 shoe models (court / runner / hi-top / skate free; pro court, slip-on, chunky, retro, knit,
  strap from the Shop / packs), accent / sole / laces colours ('' = top colour / white / white) and the three finishes
  (patent, metallic, glow; Shop / packs). The Shop's tab is now "Clothes & shoes" and sells shoes and finishes too, so it
  has every category the website has. Look fields shoes / shoeAccent / shoeSole / shoeLaces / shoeFinish travel online.
- **How:** bottoms.glb / shoes.glb were already imported; DinkAthlete.cpp loads them by name (fallback: shorts / court
  shoes like models.js) and `ShoeFinish` does models.js setLook's shoe pass (matte unless patent / metal; laces; the
  runner's heel panel takes the accent; glow = emissive x 0.75). A skort under a dress is drawn as the shorts (as on the
  website). Test switch `-dinkclosefeet`.
- **Files:** DinkUE/Source/DinkUE (DinkLook.h, DinkAthlete.cpp, DinkMatch.cpp, DinkHUD.cpp), DinkUE/README.md, unreal/ROADMAP.md.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the shoe pass's roughness 1 on every shoe part (matches the website; the glTF values are glossier).

## 2026-12-15 · Unreal only (no version bump) · clothing designs (top / bottom / socks)
- **What:** Customize -> Outfit has the website's 22 top designs, 15 bottom designs and the same 15 on socks, each with
  its colour ('' = the design's own colour or a contrast of the garment, like the website; the colour row is hidden for a
  plain / gold design). Locked ones (pack items) are tried on; the Shop has a new "Clothes" tab selling them. The six
  look fields (topDesign / topDesign2 / bottomDesign / bottomDesign2 / sockDesign / sockDesign2) travel online, so website
  players see them and vice versa; computer players wear the ones aiLookFor gives them.
- **How:** `M_Garment` (Tools/import_designs.py) = the glTF garment material + models.js's design shader ported to HLSL,
  fed the bind-pose position like the website's aRest. Only parts with a design get it; plain clothes keep the imported
  glTF material. Bottom / sock heights for the leg designs come from Content/DinkRaw/garment_y.txt (written by the same
  script from athlete.glb / bottoms.glb, not committed).
- **Files:** DinkUE/Tools/import_designs.py (new), import_assets.py, DinkUE/Source/DinkUE (DinkLook.h, DinkAthlete.cpp,
  DinkMatch.cpp, DinkHUD.cpp), DinkUE/README.md, unreal/ROADMAP.md.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** M_Garment's used_with_skeletal_mesh / used_with_morph_targets flags (without them the clothes draw the
  default grey checker); the PreSkinnedPosition -> vertex interpolator (the node is vertex-shader only).

## 2026-12-14 · Unreal only (no version bump) · paddle patterns, rank finishes, edge colour, ball colour + designs
- **What:** Customize -> Paddle has the website's 24 patterns (level-locked ones at levels 4 / 5 / 7 / 9, pack ones from
  the Shop / packs), the pattern colour, the 5 rank finishes (unlocked by peak rank, like rankPaddleOpen) and the edge
  guard colour; a new Ball tab has the ball colour and the 8 ball designs. The Shop sells paddle / ball items
  (new "Paddle & ball" category). Patterns travel online in the look (paddlePattern / paddlePatColor / paddleFinish /
  edgeColor), so website players see them and vice versa. The lobby stage shows a face-on paddle on the Paddle tab /
  a paddle try-on, and the ball on the Ball tab / a ball try-on.
- **How:** `unreal/tools/make_paddle_textures.py` runs models.js's own painters (paintPaddlePattern + the twill,
  paintPaddleFinish) in headless Chrome; each pattern is baked as fixed part + colour weights, and `M_PaddleFace`
  rebuilds it in any two colours (checked against the website painting all 24 directly: within 3/255). `M_BallSkin` =
  applyBallSkin's GLSL in HLSL. Customize action ids now start at 10000 (the new fields ran into the Shop's 3900+ ids).
- **Files:** unreal/tools/make_paddle_textures.py (new), export_assets.py, DinkUE/Tools/import_paddle_ball.py (new),
  import_assets.py, DinkUE/Source/DinkUE (DinkLook.h, DinkAthlete.h/.cpp, DinkMatch.h/.cpp, DinkHUD.cpp), README / ROADMAP.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the three-layer bake (one texture per colour pair isn't possible: colours are free); `CustSet = 10000`.

## 2026-12-14 · Unreal only (no version bump) · graphics levels, 60 FPS, baked AO, app icon, version 0.9.0, What's new
- **What (graphics):** Graphics High / Medium / Low now set Unreal's scalability levels (plus the pixel count) and a few
  cvars: screen-space reflections except on Low, virtual shadow maps on High, vsync. A resolution controller keeps
  60 FPS (down to 70% resolution, back up after 3 s of headroom; it judges the frame rate, not GPU ms). Anti-aliasing is
  TAA instead of TSR. Settings -> Show FPS (frame rate, ms a frame, slowest frame). The browser game's baked AO
  lightmaps (lm_<map>) are now on the Unreal maps (Tools/import_lightmaps.py, run by import_assets.py). Wimbledon's
  lawn stripes / wear overlays and other translucent map meshes are drawn without Nanite (they didn't show).
- **What (shipping):** the app is "DINK! Pickleball" with its own icon (Icon/AppIcon-1024.png from Icon/app_icon.html,
  `Icon/make_icon.sh`), version 0.9.0 (ProjectVersion = the Mac VersionInfo; package.sh checks they match), a version
  label bottom left and a What's new card (opens once per version; Private/DinkWhatsNew.h). Windows not built yet (owner:
  not needed yet). Signing / notarising needs an Apple Developer account: the owner's call.
- **Fix (packaged app):** the six map levels were never cooked (DirectoriesToAlwaysCook skips levels), so the packaged
  app drew the grey-box court on every map (only the editor showed the real maps). They are now listed as MapsToCook
  in Config/DefaultGame.ini.
- **Files:** unreal/DinkUE (Config/DefaultEngine.ini, DefaultGame.ini, DinkUE.Build.cs, DinkMatch.h/.cpp, DinkHUD.h/.cpp,
  DinkMaps.cpp, DinkWhatsNew.h new, Tools/import_lightmaps.py new, Tools/import_assets.py, package.sh, Icon/ new),
  README / ROADMAP.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the `+MapsToCook` lines for L_<map> (without them the app has no maps); TAA, not TSR (TSR cost ~25 ms a frame on an M5 at 2560x1600: High ran at ~22 FPS); Lumen stays off
  (its screen probes cost ~21 ms a frame, same 22 FPS; the post-process overrides are what actually switch it, not
  only the cvar); `bGpuTimer` is false on the Mac (Metal's GPU frame time counts idle time) so the controller judges
  the frame rate. The lightmap goes on at import (a static switch can't be flipped by a runtime material instance).

## 2026-12-14 · Unreal only (no version bump) · walkout intros before matches
- **What:** like the website (main.js introStart), every match except the tutorial / practice now opens with the walkout
  intro: each player in turn for 1.9 s (doubles: you, your partner, then the opponents), a close-up swinging round them
  (PickleGame camera.h), their celebration, their walkout effect at the feet and their card (who / name / title / level,
  rank, ELO; PickleGame MatchFlow::introCard). The match waits meanwhile; Space / Enter / Esc / a click skips. The serve
  callout waits until the intro is over. An online guest now sends 'ready' when its intro ends (the website guest does
  the same). Test runs skip it unless -dinkintro.
- **Files:** unreal/DinkUE/Source/DinkUE (DinkMatch.h/.cpp, DinkHUD.h/.cpp), README / ROADMAP.
- **Browser game untouched**, no schema change, nothing to do in Supabase.

## 2026-12-14 · Unreal only (no version bump) · trails, point-win / walkout effects, auras; Customize / Shop scroll
- **What:** the Unreal app draws the website's cosmetic effects: every ball trail (the last hitter's), point-win effect
  (the winning team's players who wear one; like the website, the old default confetti is gone) and aura (all six, in
  matches, kept low in rallies by PickleGame aura.h), plus the walkout effects on the lobby stage (the app has no walkout
  intro in matches yet). A small particle engine (DinkParticles: instanced camera-facing quads) uses the website's own
  particle atlas / ring textures, exported by `unreal/tools/make_fx_textures.py` (headless Chrome runs particles.js /
  fx.js / aura.js's canvas painters; export_assets.py calls it). Customize got an Effects tab, the Shop an Effects
  category (buying / try-on as before); trying an effect on plays it on the stage (a ball circling the athlete shows the
  trail). Customize and the Shop now scroll (wheel / trackpad / Page Up-Down): the long lists ran off the window.
  `M_Stage` composites the stage capture premultiplied so glowing effects show over the backdrop.
- **Files:** unreal/DinkUE/Source/DinkUE (DinkParticles.h/.cpp and DinkCosFX.h/.cpp new; DinkFX, DinkMatch, DinkHUD,
  DinkAthlete, DinkLook.h), DinkUE/Tools/import_audio_fx.py + import_ui.py, unreal/tools/make_fx_textures.py (new),
  export_assets.py, check_assets.py, README / ROADMAP.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the in-cell V flip in M_Particle's HLSL (without it flames / hearts / petals draw upside down) and the
  premultiplied M_Stage (a translucent one hides every additive effect on the stage).

## 2026-12-14 · Unreal only (no version bump) · sharp Retina picture, Play button no longer cut off
- **What (owner: the lobby looked VERY pixelated and the Play button was cut off at the bottom):** the packaged app's
  Info.plist had `NSHighResolutionCapable = false` (the engine's template), so macOS drew it at half resolution and
  stretched it; `package.sh` now sets it to true before packaging (it now draws 2940 x 1846 on a 14" MacBook). Full screen
  put the window 33 points down (under the menu bar) but kept the screen's full height, so the bottom 33 points were off
  screen; `ApplyGraphics` (Mac only) shrinks the window to the visible height. The lobby athlete's capture is never
  smaller than drawn. The editor runs never showed either (the editor's plist is Retina, test runs use -windowed).
- **Files:** unreal/DinkUE/package.sh, Source/DinkUE (DinkMatch.h/.cpp, DinkUE.Build.cs: ApplicationCore), README.
- **Browser game untouched**, no schema change, nothing to do in Supabase.
- **Don't undo:** the plist step in package.sh and the window fit (both checked on the packaged app).

## 2026-12-14 · Unreal only (no version bump) · the Shop
- **What:** the Unreal app's Shop tab works (it was a "coming soon" page): today's 4 deals at 25% off (new ones at local
  midnight), every item by category, a click tries the item on the stage athlete, Buy -> Confirm (3 s) -> Equip, the coin
  pill updates. Prices / deals / buying are PickleGame's shop.h (the website's rules). It only sells what the app can draw
  so far (hair, headwear, glasses, necklaces, earrings, watches), so its deals are picked from those and can differ from the
  website's. Saved: prog.dealsDay / prog.dealIds / prog.bought. Test switches -dinkpicks / -dinkcoins (runs with them save nothing).
- **Files:** unreal/DinkUE/Source/DinkUE (DinkMatch.h/.cpp, DinkHUD.h/.cpp), README / ROADMAP.
- **Browser game untouched**, no schema change, nothing to do in Supabase.

## 2026-12-14 · Unreal only (no version bump) · Customize accessories, fun hair / headwear, locked items
- **What:** the Unreal app's Customize got an Accessories tab (glasses, necklaces, earrings, watches, wristbands,
  compression sleeve, knee sleeves) and the website's extra hair styles (afro, curls, mohawk, spiky) and fun headwear
  (party hat, headphones, cat ears, devil horns, viking helmet, halo), drawn from cosmetics.glb / athlete.glb like
  cosmetics.js cosApply (fun hair hides under hat-like headwear, necklaces per top, silver = the gold chain tinted).
  Items the website sells / gives from packs (not in packs.js FREE_ITEMS) show a padlock; a click tries them on, nothing
  is saved (ready for the Shop: owned items are `prog.items` in DinkSettings.txt). Online looks carry the new fields.
- **Why the extra file:** a leader-pose follower can't take shape keys of its own (and position-only glTF morphs import
  without usable normals: the party hat went grey), so `unreal/tools/export_assets.py` writes `cosmetics_fit.glb` with
  each fitted piece baked ('CosHead_partyhat__hair_afro', 36 meshes; checked by check_assets.py) and import_athlete.py
  imports it (`DINK_ONLY=cosmetics_fit` imports only that). Test switch `-dinklook=key:value+...`; test runs with
  `-dinklook` / `-dinkpick` no longer write DinkSettings.txt.
- **Files:** unreal/DinkUE/Source/DinkUE (DinkLook.h, DinkAthlete.cpp, DinkMatch.h/.cpp, DinkHUD.h/.cpp),
  unreal/DinkUE/Tools/import_athlete.py, unreal/tools/export_assets.py, unreal/tools/check_assets.py, README / ROADMAP.
- **Browser game untouched** (cosmetics.glb itself unchanged), no schema change, nothing to do in Supabase.
- **Don't undo:** the baked cosmetics_fit meshes (runtime SetMorphTarget on the followers does nothing; writing the
  weights by hand rendered the pieces dark).

## 2026-12-14 - Unreal: local 2 players (no version bump, Unreal only)
- Multiplayer has a third card, Local 2 players (index.html #sLocal): format (singles P1 vs P2 / doubles P1 + P2 vs the
  computer), the computer team's level, both players' keys, Start. ModeId 'local' (main.js Game.mode 'local').
- Singles = split screen left / right: a second Unreal local player (UGameplayStatics::CreatePlayer) with its own camera
  (a CameraActor + a second camera director state), its own HUD half (DinkHUD `ViewSlot`) and the second gamepad;
  Config/DefaultEngine.ini `TwoPlayerSplitscreenLayout=Vertical`. The results card and replays go back to one full view.
  Doubles = one camera framing P1 + P2 (the second local player is still there for pad 2, split disabled).
- Controls = main.js KEY_DEF p1 / p2 + keyAim (PickleGame input.h): P1 WASD / Space / Left Shift / Q E / F, P2 arrows /
  Enter / Right Shift / , . / '. Per-slot charges (`Charge2`), P2's aim ring (pink), both signature meters / charge bars.
- Camera fov fix: Unreal keeps the vertical fov (BaseEngine.ini MaintainYFOV) worked out from the camera's own 16:9 aspect,
  so the conversion now uses the camera's aspect, not the window's (a half-width view zoomed in).
- Local matches give no XP / coins (profileMatchEnd skips local). P2's look = settings.js P2_DEF (`FDinkLook::Player2`).
- Files: unreal/DinkUE/Source/DinkUE/{Public,Private}/DinkMatch.*, DinkHUD.*, DinkLook.h, DinkAthlete.cpp,
  Config/DefaultEngine.ini, README, ROADMAP.

## 2026-12-14 - Render: no deploy for Unreal-only pushes (no version bump, website unchanged)
- Owner: Unreal-only updates shouldn't redeploy the website / match server (an Unreal merge set off a server deploy that
  hung and showed as failed). render.yaml: `buildFilter.ignoredPaths` unreal/**, changes/**, CLAUDE.md on both services.
  A push that only touches those deploys nothing; a push that also touches anything else (src/, assets/, server/, ...)
  deploys as before, so a change made to both the website and Unreal still goes live.
- Owner: no What's new entries for Unreal-only updates (only when the website changes too).
- Files: render.yaml, changes/doggycheeks.md.
- Don't undo: the buildFilter. If the website build ever starts reading a file under those paths, take that path out of it.

## 2026-12-14 - Unreal: weather looks, replays, gamepads (no version bump, Unreal only)
- Weather: rain = 1800 additive streaks (700 on Low) in one instanced mesh that fall and lean with the wind, plus a rain
  hiss (procedural pink noise, low-passed); night = four floodlight spot lights on poles round the court, a dark sky dome,
  dark fog and a sky-light recapture (the dome stayed daylight-bright before). Dusk / fog / rain also dim the dome a little.
- Replays (PickleGame `Replays`, the browser's replay.js): every offline rally is recorded; T between points or "Watch
  replay" on the results card plays it from the replay camera with the REPLAY bar (why the point ended, speed, progress);
  Space / Enter speed, arrows skip, T / Esc / a click on Close stops it. Test switch `-dinkreplayat=<s>`.
- Gamepad: left stick / d-pad move, A hit (hold / release), X or RT power, LB / RB curve, Y signature; A / B in menus.
- `Tools/import_audio_fx.py`: M_Glow now has "used with instanced static meshes" (without it the rain drew in the default
  grey material). **On another machine re-run it** (`DINK_FX_ONLY=glow` is enough) to get the flag.
- Files: unreal/DinkUE/Source/DinkUE/{Public,Private}/DinkMatch.*, DinkHUD.*, Tools/import_audio_fx.py, README, ROADMAP.
- Don't undo: the M_Glow instanced-mesh flag (rain needs it).

## 2026-12-14 - Unreal: the tutorial, free practice with the ball machine, Target Practice (no version bump, Unreal only)
- Roadmap batch: Practice now has Tutorial / Free practice / Rally practice; Game modes has a Target Practice tile. All run
  on PickleGame's `Tutorial` (the browser's tutorial.js + modes.js target game): cfg.tutorial, ctrl {human, machine}, the
  machine's athlete hidden, sim events go to `Tutorial::onEvent` instead of the match callouts (no rally-end confetti, like
  main.js), `update` every frame, the quiz answers / feed picks / Skip / Exit from the panel (a click on the panel isn't a swing).
- Drawn: the ball machine model (ballmachine.glb, posed like the crowd's glTF meshes), the green box as an outline, the
  step ring and the targets as flat strips on the court; DinkHUD `TutPanel` = the browser's #tutPanel (step, text, dots,
  feedback, quiz, feeds, Target Practice points / seconds / streak / best). Best target score saved (`prog.targetBest`).
- Files: unreal/DinkUE/Source/DinkUE/{Public,Private}/DinkMatch.*, DinkHUD.*, Private/DinkFX.h, README, ROADMAP.
- Browser game untouched, no schema change.

## 2026-12-14 - Unreal: Ranked vs the computer, King of the Court, Mini Pickleball (no version bump, Unreal only)
- Roadmap batch. Play -> Ranked opens a Ranked screen (rank badge, ELO or placement count, progress to the next rank,
  shield, the 7-rank ladder) with "Play ranked vs computer": the CPU is picked by `rankedCpuStart`, the result goes through
  PickleGame's `rankedMatchEnd` (placement, shields, tilt guard, first win of the day, season check) and its lines show on
  the results card. The ranked record is saved in DinkSettings.txt (`prog.ranked`, the browser's S.prof JSON shape).
- Game modes: King of the Court (cfg.koc, crowns to 7, a new named challenger after you take the court, KING tag on the
  scoreboard, best run saved) and Mini (cfg.mini: court x0.72 - the court meshes are scaled from their recorded base
  transforms when COURT_S changes - rally scoring to 7, game speed x1.15).
- Files: unreal/DinkUE/Source/DinkUE/{Public,Private}/DinkMatch.*, DinkHUD.*, Private/DinkMaps.cpp, README, ROADMAP.
- Browser game untouched, no schema change.
- Don't undo: test runs never save DinkSettings.txt (`-dinkprog` only computes the results lines).

## 2026-12-13 - Unreal: online play with the website (friend codes, cross-play) (no version bump, Unreal only)
- Owner: make multiplayer work between the app and the website. The app now joins the browser game's match server
  (`GAME_SERVER`, room 'c' + CODE) and speaks the browser's messages (net.js / main.js: hello, start, st, ev, in, sw, arm,
  ready, rematch, ping / pong) through PickleGame's netproto. Either side hosts: the host runs the match (player 0) and
  sends 30 Hz snapshots + events; the guest (player 1) draws them with guestFrame and sends its inputs / swings.
  Top bar -> Multiplayer: "Host a code" (shows the code) or type a friend's code + Join.
- New: Private/DinkNet.{h,cpp} (WebSocket room client). DinkMatch.cpp: NetHost / NetJoin / NetPoll / NetOnMsg / GuestStart /
  HostStartOnline, everything that assumed player 0 now uses MyIdx / MySide (controls mirrored for side 1, camera, aim,
  serve, scoreboard, results, XP, coins 50 for an online win), the host waits for the guest's 'ready' (45 s cap) like
  peersWaiting. A look from the website with styles the app lacks falls back per part (SafeLook).
- Packaging: shipping Mac builds were sandboxed WITHOUT network access (engine default Sandbox.NoNet), so no socket could
  open: DefaultEngine.ini now uses the engine's Sandbox.Client entitlements; package.sh stages the engine's cacert.pem
  (Content/Certificates) for wss.
- Tested: two app instances on the live server (packaged host + editor guest, 38 shots); website (dist/pickleball.html in
  headless Chrome) <-> app both ways on a local relay.py (rallies, scores, hits both directions).
- Gotchas: the app's 'ready' has no 'g' (the website host compares g with its own Sim.gen, which the app can't know -> it
  waited 45 s); silence allowed is 60 s while either side loads (the website freezes while loading a map), 10 s in play.
- Files: unreal/DinkUE/{Source/DinkUE/**, Config/DefaultEngine.ini, Config/DefaultGame.ini, package.sh, README.md},
  unreal/ROADMAP.md. Browser untouched, no schema change, nothing to do in Supabase.
- Don't undo: the Sandbox.Client entitlements (without them the app is offline), 'ready' without 'g'.

## 2026-12-13 - Unreal: more vibrant colours (no version bump, Unreal only)
- Owner: colours looked flat, no contrast on some maps. Base grade in BeginPlay (DinkMatch.cpp): local exposure contrast
  scales 1.0 (Unreal's default 0.8 squeezed contrast), saturation 1.22, contrast 1.12, darker shadows, SSAO 0.65; per map
  (StyleMap, DinkMaps.cpp) the browser's MAPS[].grade (sat x1.1, con x1.06 over ACES's punch, tint, vignette, bloom).
  Sky light 2.2 -> 1.7 x hemi (fill flattened the sun's shadows), fog density 1.5 -> 0.9, height falloff 0.08, max
  opacity 0.55 (far hills kept their colour).
- Files: unreal/DinkUE/Source/DinkUE/Private/{DinkMatch.cpp, DinkMaps.cpp}. Browser untouched, no schema change, nothing to do in Supabase.
- Don't undo: the local exposure contrast scales (1.0) and the grade.

## 2026-12-13 - Unreal: Career, Practice, Career stats (no version bump, Unreal only)
- Career (Play -> Career, the home card): the five tours from PickleGame `TOURS` (careerOpts: rivals, looks, venue, level,
  best of 3, doubles partner; careerMatchEnd records wins / trophies; a loss replays the match; tours unlock in order).
  Saved as career.done / career.trophies in DinkSettings.txt. A career match keeps your quick-match singles / doubles
  choice aside (bPrevDoubles) and goes back to your chosen venue afterwards. Practice tab: rally practice (cfg.practice);
  the tutorial / ball machine drills are marked SOON. Career stats tab: played / won / win rate / level / coins /
  trophies / best Survival round. The scoreboard + results show the match's own level (Sim.cfg.diff).
- Files: unreal/DinkUE/Source/DinkUE/{Public/DinkMatch.h, Public/DinkHUD.h, Private/DinkMatch.cpp, Private/DinkHUD.cpp},
  unreal/ROADMAP.md. Browser game untouched, no schema change, nothing to do in Supabase.

## 2026-12-13 - Unreal: signature moves, Survival + rally scoring, weather, XP / level / coins (no version bump, Unreal only)
- Signature moves: F arms / uses (Sim.inputs.arm), the meter under the scoreboard, the move picked in Customize -> Signature
  (FDinkLook.Sig -> pickle::Look.sig). Game modes screen (Play -> Game modes): Rally scoring (to 15, win by 2) and
  Survival (survivalDiff ladder, rally to SURV.target, Next round / Start again). Weather: weatherPick per normal match
  (not modes / tests) -> cfg.weather (ball physics) + a light / fog mood over the map (CaptureWxBase / ApplyWeather, also
  after StyleMap) + a badge with a wind arrow. Progress saved in DinkSettings.txt (prog.*): XP (profileMatchEnd's formula),
  levelOf on the profile card, coins (coinWin for a win, 250 to start, daily +50 from the home card), results card shows
  +XP / +coins / level up. Test switches -dinkscreen=modes, -dinkwx=<id>.
- Files: unreal/DinkUE/Source/DinkUE/{Public/DinkLook.h, Public/DinkMatch.h, Public/DinkHUD.h, Private/DinkAthlete.cpp,
  Private/DinkMatch.cpp, Private/DinkMaps.cpp, Private/DinkHUD.cpp}, unreal/ROADMAP.md.
- Browser game untouched, no schema change, nothing to do in Supabase.

## 2026-12-13 - Unreal: the Customize tab works (no version bump, Unreal only)
- What: Customize (top bar) = categories Body / Hair / Headwear / Outfit / Shoes / Paddle; style buttons + colour swatches for
  skin, height, hair + colour, headwear + colour, top / bottom + colours, shoe colour, paddle shape / colour, grip colour.
  The stage athlete stands to the right and is rebuilt on every pick; the look is saved (DinkSettings.txt, `look.<key>=`)
  and worn in matches (SetupPlayers / team colour use ADinkMatch::MyLook).
- Files: unreal/DinkUE/Source/DinkUE/{Public/DinkLook.h (DinkCust table), Private/DinkAthlete.cpp, Public/DinkMatch.h,
  Private/DinkMatch.cpp (RebuildPreview, save / load, test switches -dinkscreen= / -dinkcat= / -dinkpick=), Public/DinkHUD.h,
  Private/DinkHUD.cpp (Customize, Stage)}.
- Browser game untouched, no schema change, nothing to do in Supabase.

## 2026-12-13 - Unreal: the browser game's lobby UI (no version bump, Unreal only)
- What: the Unreal app's menus now copy the browser's v2.13 lobby: top bar (logo, Lobby / Multiplayer / Practice / Customize /
  Shop / Career stats tabs, gear, coins, profile card), Home (cards, your athlete on a spotlight stage, big PLAY), Play
  (4 tiles), Quick match (format / difficulty / venue / length pickers), Settings, results card, broadcast-style in-match HUD.
  Tabs not built yet show a "coming soon" page. Barlow fonts loaded at run time from Content/DinkRaw/Fonts (Fonts/, OFL).
- How: DinkUI.{h,cpp} (canvas toolkit: fonts, gradients, skewed slabs, circles, backdrop texture), DinkHUD rewritten,
  DinkMatch screens / click actions, the athlete filmed by a scene capture (StageCap) drawn through M_Stage
  (Tools/import_ui.py; the capture's alpha is 1 - coverage, the material flips it), key + rim lights on the stage.
- Files: unreal/DinkUE/Source/DinkUE/{Public/DinkHUD.h, Public/DinkMatch.h, Private/DinkHUD.cpp, Private/DinkUI.*,
  Private/DinkMatch.cpp, Private/DinkAthlete.*}, Tools/import_ui.py, Tools/import_assets.py, Fonts/, Config/DefaultEngine.ini.
- Browser game untouched, no schema change, nothing to do in Supabase.
- Don't undo: r.PostProcessing.PropagateAlpha (the stage capture needs it); M_Stage's flipped opacity.

## 2026-12-09 · (no game version: Unreal only) · Unreal: readable title screen, no creepy crowd voices, sharp picture, real net
What: owner: "the ui is very bugged, the audio sounds horrendous, random noises that sound like talking but aren't",
"the resolution is really low / blurry", "the net is solid". Causes + fixes: (1) the stadium ambience (and cheer / aww)
is the browser's synthetic voice-syllable murmur, played in Unreal even on the title screen -> the port uses its own
voice-free bed `amb_crowd` (unreal/tools/make_ue_audio.py, pure Python, run by export_assets.py), cheers / aww play the
applause, ambience only in a match; a fade-in also squared the music volume (FadeIn level x spawn volume). (2) Retina
Macs drew the game at half resolution (bAllowHighDPIInGameMode off) and the engine's screen percentage dropped on big
screens -> HighDPI on, TSR, `ApplyGraphics` picks the percentage (G: High / Medium / Low). (3) The menu was scaled bitmap
fonts over the 3D court -> a solid left panel, Roboto through the Slate font cache at real size, clickable rows.
(4) The glTF net's translucent material drew a dark panel -> `M_Net` (masked 0.35, two-sided, no mips) in StyleMap.
Title choices are saved to Saved/DinkSettings.txt (not by test runs). V = sound on / quiet / off.
Files: unreal/DinkUE/Source (DinkHUD, DinkMatch, DinkFX, DinkMaps, Build.cs), Config/DefaultEngine.ini, Tools/import_audio_fx.py,
unreal/tools/make_ue_audio.py + export_assets.py, README, unreal/ROADMAP.md. Browser game untouched.
Don't undo: the voice-free crowd in Unreal (owner found the synthetic voices creepy); bAllowHighDPIInGameMode.

## 2026-12-09 · (no game version: Unreal only) · Unreal: doubles, best of 3, varied computer looks, crowd
What: owner: "add more". Title screen F = singles / doubles (you + a computer partner in your colours vs two computer
players, looks from PickleGame aiLookFor, names from AI_NAMES), B = one game / best of 3 (game / match point calls,
games on the scoreboard). The stadium / Wimbledon crowd: `DinkCrowd.cpp` puts crowd.glb's fans on the maps' seats
(`Tools/export_crowd.py` -> Content/DinkRaw/crowd_<map>.txt) as instanced meshes, coloured per seat with the browser's
hash through `M_Crowd` (made by import_audio_fx.py). Colour helpers shared in `DinkColor.h`; the look struct moved to
`Public/DinkLook.h`.
Files: unreal/DinkUE/Source (DinkMatch, DinkHUD, DinkAthlete, DinkCrowd, DinkColor, DinkLook, DinkFX), Tools
(export_crowd.py, import_audio_fx.py, import_assets.py), README, unreal/ROADMAP.md. Browser game untouched.
Don't undo: the crowd's colours follow maps.js's per-seat hash exactly (same fans in the same seats as the browser).

## 2026-12-09 · (no game version: Unreal only) · Unreal: sound, camera director, trail / sparks / confetti / landing marker
What: owner: "add some more stuff" to the Unreal version. `unreal/PickleGame` is now compiled into the Unreal module
(`Private/Game/PickleGame_*.cpp` wrappers), and `DinkFX.cpp` uses it: every game sound through PickleGame's
audioOnEvent (hit / bounce / net / crowd / point sounds, spatial), footsteps + squeaks, menu / match music, the map's
ambience loop; the browser's camera director (directCamera: rally camera, shake, the winner's orbit); the default ball
trail (fxTrailStep), hit sparks, point-win confetti, the landing marker. Sounds + `M_Glow` / `M_Ring` come from the new
`Tools/import_audio_fx.py` (run by import_assets.py).
Files: unreal/DinkUE/Source (DinkFX, DinkMatch, Game/, Build.cs), unreal/DinkUE/Tools/import_audio_fx.py,
import_assets.py, README, unreal/ROADMAP.md. Browser game untouched (no version bump, no schema change).
Don't undo: Unreal reuses PickleGame's logic instead of re-writing it - change the logic in PickleGame (and its JS
check), not in DinkFX.

## 2026-12-09 · (no game version: Unreal only) · branch doggycheeks/unreal-m1 · Unreal first playable: maps + real athletes
What: owner asked for the full Unreal version in stages (maps, athlete, effects, menus, sound, online) and said missing
features are fine if time runs out. Done: Milestone 1 (grey-box first playable, you vs the AI), the six real maps
(glTF import, per-map lighting / sky / fog, court colours), and the real athletes.
- `unreal/DinkUE/Source/DinkUE/Private/Rig/` = models.js's AthleteRig in plain C++ (clip blending like
  THREE.AnimationMixer, arm IK, paddle in the hand, lunges, dives, turn-and-run, reactions). `Tools/rigtest/run.sh`
  records a match in headless Chrome and replays it: bones within ~1e-8 m of the JavaScript.
- `DinkAthlete.cpp`: athlete.glb imported as skeletal meshes (`Tools/import_athlete.py`, run by import_assets.py), body
  on a UPoseableMeshComponent with the outfit following it, LOOK_DEF / AI_LOOK outfits + colours, real paddle + ball.
  The skeleton + clips go to the rig as text (`Tools/export_rig.py` -> Content/DinkRaw/athlete_rig.txt, staged).
- Not done (ROADMAP "Later"): effects, menus / Customize / Shop / progress, sound, online, body-type morphs, cosmetics.
Files: unreal/DinkUE/** (Source, Tools, Config, README), unreal/ROADMAP.md. Browser game untouched (no version bump,
no schema change).
Don't undo: the rig must stay a line-for-line port of models.js (rigtest compares them); a change to AthleteRig in
models.js should be carried over to Rig/AthleteRig.cpp and re-checked with Tools/rigtest/run.sh.

## 2026-12-09 · v2.25.0 · PR #60 · Item shop, coins, auras, new cosmetics
What: owner asked for an item shop paid with coins earned by winning, a free daily coin claim, new cosmetics (auras
round the player, new shoes, more effects) and some ranked-pack items moved into the shop; Unreal too.
- Coins (`src/core/shop.js`, pure, sim-test + PickleGame `shop`): wins pay by CPU level (10 / 25 / 45 / 70), online 50,
  ranked 60; nothing for losses, practice, tutorial, hacked or no-human-opponent matches; 50 a day from the home card;
  250 once to start. `S.prof` fields coins / coinDay / coinGift / dailyDay (defaults, old saves load). Coin pill top bar.
- Shop screen (`sShop`, `src/ui/shop.js`, top-bar tab between Customize and Career stats): 4 daily deals (25% off, fixed
  per UTC day + what you own) + every item by category; try-on in the preview; Buy -> Confirm -> Equip. Prices by rarity
  150 / 400 / 900 / 1350. Customize shows "Shop · price" on locked shop items but has no Buy button (owner: no option 2).
- Item pictures (`src/ui/itempics.js`): every item tile is the item rendered on your own character (one shared rig,
  one picture at a time, async compile / read-back, LRU 160) instead of emojis / painted thumbnails.
- Auras (`src/core/aura.js` rules, `src/render/aura.js` drawing): six (Gold Dust, Frost, Shadow, Electric, Rainbow,
  Ember); ground ring + particles + haze; under 1.0 m while the ball is in play, up to 1.9 m otherwise, 0.4 s ease;
  Low quality = ring only. Customize -> Effects picker + court showcase. Ported to PickleGame `aura`.
- New cosmetics: shoes Retro Runner / Knit / Strap Court (blender/build_shoes.py -> shoes.glb, baked AO), trails Smoke /
  Hearts / Comet, point-win Bubbles / Coin rain / Shockwave, walkouts Petals / Ice / Pixel, paddle Topo / Aurora, ball
  Checker / Lava. Particle atlas 4 x 3 (heart, coin, bubble, petal).
- From the final review: Confirm never charges a price the player wasn't shown (deals roll over at midnight: the shop
  re-renders instead), a Confirm within 0.4 s of Buy is ignored (a double-click no longer buys at once), aura ids are
  checked as own keys (a look with 'constructor' threw every frame).
Files: src/core/shop.js, src/core/aura.js, src/core/packs.js, src/settings.js, src/ui/{shop,itempics,packs,menu,
lobbyhome,profile,ranked}.js, src/render/{aura,fx,particles,models,charmat,world}.js, src/main.js, index.html,
blender/build_shoes.py, assets/models/shoes.glb, tools/sim-test.js, unreal/PickleGame (shop, aura, lobby hum, settings).
Don't undo: deals are fixed per day (same 4 all day, re-rolled at midnight); the online coin rate needs a human
opponent (a lobby full of CPUs pays like a CPU match); no coins for losses; the aura stays low while the ball is in
play (owner: "always on, kept low") - don't let it rise in rallies or make it bigger there.

## 2026-12-09 · v2.24.3 · PR #59 · Wimbledon map built in Blender
What: owner asked to make the Wimbledon map in Blender too. blender/build_wimbledon.py (my v2.16.1 line-for-line twin
of kurschel30-debug's src/render/map_wimbledon.js) is now the map's source: it goes through build_maps.export_map ->
assets/models/map_wimbledon.glb + a baked AO lightmap (lm_wimbledon.webp), and the game loads it like every other map.
Retired: src/render/map_wimbledon.js (wimbledonScene / WIM), wimContactMat (the bake replaces it), mergeSimple,
unreal/assets/map_wimbledon.glb (export_assets.py converts the map like the others). Changes vs the code-built scene:
the lawn stops just under the stands (was a 91 m square under the whole bowl; same stripe phase) and the clock is not
baked. Compared with the old map from 7 cameras: mean pixel difference 0-2 / 255; same colliders (226), seats (6196) and
mesh names. sim-test 74 / 74, PickleGame 3696 / 3696, PickleCore 691 / 691. No schema change.
Files: blender/build_wimbledon.py, blender/bake_lightmap.py, blender/build_crowd.py (comment), assets/models/map_wimbledon.glb,
assets/lightmaps/lm_wimbledon.webp, assets/maps.json, src/render/maps.js, index.html, src/render/map_wimbledon.js
(deleted), unreal/assets/map_wimbledon.glb (deleted), unreal/tools/{export_assets,check_assets}.py, unreal/ROADMAP.md,
src/version.js, src/ui/whatsnew.js, CLAUDE.md, changes/doggycheeks.md
Don't undo: **kurschel30-debug: your Wimbledon now lives in blender/build_wimbledon.py** (same layout, names and
numbers as your map_wimbledon.js); change it there and re-run it (it re-bakes the lightmap). Don't bring back
map_wimbledon.js or wimContactMat (the baked lightmap would darken twice).

## 2026-12-09 · v2.24.2 · PR #58 · crowd fans + ball machine built in Blender
What: owner asked to make the crowd and the tutorial ball machine in Blender (they were code capsules / boxes).
blender/build_crowd.py -> assets/models/crowd.glb (seated fans, 4 hair styles, full + Lo detail, part colours in the
vertex colour, `cheer` shape key: stand up + arms up) and assets/models/ballmachine.glb (case on wheels, wire hopper of
balls, launcher head + chute, control panel, handle). buildCrowd (maps.js) instances them (8 draw calls), colours each
fan (shirt from the map palette, skin, hair, trousers / bare legs, cap) and stands them up on points in the shader;
tutorial.js clones the machine (hopper balls in your ball colour). Crowd triangles: Stadium ~1.4 M (was ~0.65 M),
Wimbledon ~2.4 M (was ~1.1 M). sim-test 74 / 74, PickleGame 3696 / 3696 (its tutorial harness now stubs `Models`),
PickleCore 691 / 691. No schema change.
Files: blender/build_crowd.py, assets/models/crowd.glb, assets/models/ballmachine.glb, assets/maps.json,
src/render/maps.js, src/render/models.js, src/ui/tutorial.js, src/version.js, src/ui/whatsnew.js,
unreal/PickleGame/test/js_reference.js, unreal/ROADMAP.md, CLAUDE.md, changes/doggycheeks.md
Don't undo: keep the mixed seat hash (the plain one striped
the styles). If you rebuild a stand with different row depth / height, check the fans' feet in build_crowd.py.

## 2026-12-09 · no game version (unreal/ only) · PR #57 · Unreal-ready asset export
What: Unreal's glTF importer can't read webp textures (11 of 12 models require EXT_texture_webp) or m4a audio.
`python3 unreal/tools/export_assets.py` writes importable copies into unreal/assets/ue/ (gitignored, ~136 MB): models
with their webp textures decoded to PNG (everything else byte for byte the same), m4a -> 16-bit WAV (music / ambience
cut to their exact AUDIO_LOOPS loop after the decoder's leading silence, like sndLoop), skies (.hdr + PNG), lightmaps
(PNG), manifest.json (files per map, core files, loop lengths). Checked by unreal/tools/check_assets.py (structure,
image sizes, audio lengths: all OK) and its Blender half (imports all 12 originals + copies: all the same).
Nothing in the browser game changed.
Files: unreal/tools/export_assets.py, unreal/tools/check_assets.py, .gitignore, unreal/ROADMAP.md, CLAUDE.md,
changes/doggycheeks.md
Don't undo: keep unreal/assets/ue/ out of git (generated, large). If you add an asset to assets/, re-run the exporter;
a new folder under assets/ needs a line in its out_name().

## 2026-12-08 · no game version (docs only) · Blender 5.3 from Steam
What: the owner replaced Blender 5.2 with the Steam copy (5.3.1). On their Mac /Applications/Blender.app is now a
shortcut to the Steam install, so every documented command still works. The make_audio.py run line (README + its
docstring) now points at Blender 5.3's Python.
Files: README.md, tools/make_audio.py, changes/doggycheeks.md
Don't undo: nothing to undo; if your Blender is a different version, use your own version folder in that path.

## 2026-12-08 · v2.24.1 · PR (no-focus-slowmo) · no slow motion before a shot
What: owner asked to remove the slow motion before a shot, from the game and the Unreal code. Removed the focus
slow-mo (time slowed to 0.55x as your ball arrived), the kitchen-battle slow-mo, the movement boost that came with it,
the contact-time prediction that only drove them, and the Settings row "Slow motion when hitting". The finale's slow
motion and replay speeds are unchanged. Unreal: PickleGame's Focus / prediction / focus setting default gone, tests
updated (3696 / 3696). sim-test 74 / 74.
Files: src/main.js, src/ui/hud.js, src/ui/menu.js, src/settings.js, src/spectate.js, src/version.js, src/ui/whatsnew.js,
unreal/PickleGame/{include/pickle/game/hud.h, include/pickle/game/spectate.h, include/pickle/game/netproto.h, src/hud.cpp,
src/settings.cpp, src/spectate.cpp, test/*, README.md}, unreal/ROADMAP.md, CLAUDE.md, changes/doggycheeks.md
Don't undo: the owner wants no slow motion before shots. Don't bring back FX.focus / BATTLE_SLOW / HUD.meter or the
setting without asking them.

## 2026-12-08 · no game version (unreal/ only) · PickleGame part 2: every remaining game decision in C++
What: owner asked to keep porting the rest of the game. New in unreal/PickleGame/: match flow (events, callouts,
results card, ranked results, intros), match setup + weather roll, controls (charge, serve bar, aim, bindings), the
online protocol (snapshots, events, guest clock / interpolation), replays, game modes' flow (King of the Court,
Survival, MVP vote, Target Practice), tutorial + free practice, lobbies, tournaments, friends / presence / spectating
(+ on foot), the HUD's text / meters / contact prediction / focus slow motion, and the sound logic (event -> sound
cues, footsteps, music, volumes). PickleCore got one additive piece: the host's lag-compensated online guests. Tests:
PickleGame 3696 / 3696, PickleCore 691 / 691. Both test scripts now build with -ffp-contract=off (clang's fused
multiply-add rounded a 10.5% meter differently from JS).
Files: unreal/PickleGame/**, unreal/PickleCore/{include/pickle/sim.h, src/sim.cpp, src/rules.cpp, test/*},
unreal/ROADMAP.md, CLAUDE.md, changes/doggycheeks.md
Don't undo: nothing in the browser game changed. If you change the logic in a JS file listed in CLAUDE.md's Unreal
bullet (main.js, net.js, lobby.js, tour.js, spectate.js, hud.js, audio.js...), the C++ copy should follow (or say so in
your log and I'll carry it over). Keep -ffp-contract=off in the test scripts.

## 2026-12-08 · no game version (unreal/ only) · PickleGame: the rest of the game's logic in C++ (part 1)
What: owner asked to start translating the rest of the game into C++ for Unreal, kept separate from PickleCore. New
unreal/PickleGame/: JSON values with JS rules, ranking + packs + dynres + Survival ladder, the save file (defaults,
loading old saves + migrations, progress safety copy), XP / levels / titles / DEV hash / stats, career tours, computer
looks, option lists, the camera director. test/run.sh runs the browser game's real JS and compares: 2984 / 2984.
PickleCore got one additive hook (extra DIFF levels, for Survival); its test still passes 675 / 675.
Files: unreal/PickleGame/** (new), unreal/PickleCore/include/pickle/constants.h, unreal/ROADMAP.md, CLAUDE.md, changes/doggycheeks.md
Don't undo: nothing in the browser game changed. If you change settings.js / profile.js / career.js / ranking.js /
packs.js / dynres.js or the camera code in fx.js / replay.js, the C++ copy should follow (or say so in your log and I'll
carry it over). What's left to port is listed in unreal/ROADMAP.md.

## 2026-12-08 · no game version (Blender + unreal/ only) · Wimbledon rebuilt in Blender
What: owner wants the maps movable to Unreal; Wimbledon (kurschel30-debug's map) only existed as code. New
blender/build_wimbledon.py is a line-for-line port of src/render/map_wimbledon.js -> unreal/assets/map_wimbledon.glb.
Checked in the game with the glb swapped in: all 21 meshes match (sizes within 2 mm, triangles, materials, groups),
6196 crowd seats identical, screenshots match. The browser game is unchanged and still builds the map in code.
Files: blender/build_wimbledon.py (new), unreal/assets/map_wimbledon.glb (new), unreal/ROADMAP.md, CLAUDE.md, changes/doggycheeks.md
Don't undo: nothing in the browser game changed. **kurschel30-debug: if you change map_wimbledon.js, the Blender copy
should follow** (or tell me in your log and I'll carry it over).

## 2026-12-08 · v2.24.0 · cosmetics built in Blender
What: owner asked for the code-built cosmetics to be rigged meshes in Blender. Hair styles (afro / curls / mohawk /
spiky), fun headwear, the crown, glasses, earrings, watches and necklaces are now built by blender/build_cosmetics.py
into assets/models/cosmetics.glb (skinned to the athlete skeleton, shape keys per body type / hair / long sleeves) and
bound at runtime (`bindExtra`). Looks match the old ones; fixes: fit for every body type, crown fits every hair,
headphone cups follow big hair, watch hugs the wrist. Game file ~5.5 MB bigger.
Files: blender/build_cosmetics.py (new), blender/pb_lib.py (export_glb **kw), assets/models/cosmetics.glb (new),
assets/maps.json, src/render/cosmetics.js, src/render/models.js, CLAUDE.md, unreal/ROADMAP.md, src/version.js, src/ui/whatsnew.js
Don't undo: don't bring the runtime builders / `cosFit` back; after any athlete.glb change re-run build_cosmetics.py
(it measures the final glb) or the pieces drift off the body.

## 2026-12-08 · no game version (unreal/ only) · Unreal port started
What: owner wants an Unreal Engine version (browser game stays the live one). New `unreal/` folder: ROADMAP.md (plan,
first-playable milestone, "later" list) and PickleCore, the src/core gameplay (physics, swings, rules, sim, AI, mode
scoring) in C++17, tested against the JavaScript with seeded random numbers (675 / 675 cases, whole matches identical).
Nothing in the browser game changed.
Files: unreal/**, CLAUDE.md, changes/doggycheeks.md
Don't undo: nothing outside unreal/. If you change src/core/*.js, mention it in your log so the C++ copy can follow.

## 2026-12-08 · v2.23.7 · photoreal park + chain-link fence fix
What: owner: the park's fences were bugged and some benches faced the wrong way; earlier: use photoreal Poly Haven
assets on the park. Benches / street lamps / picnic tables / shrubs (in wood-chip beds) from Poly Haven replace the box
benches, cylinder lamps, plank tables and sphere hedges; every bench faces the court. Fence: the chain-link material
kept glTF's depthWrite = false, so the ground covered the mesh; plus a mip-aware cut-off so far panels don't vanish.
The fence fix is in the shared map loader, so every map's chain-link gets it.
Files: blender/import_props.py, blender/build_maps.py, blender/polyhaven/README.md, blender/polyhaven/wood_chips_*,
assets/models/map_park.glb, assets/lightmaps/lm_park.webp, src/render/maps.js, CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: `chainLinkMat`'s depthWrite = true and the dithered cut-off (without them the fence mesh disappears); the
kept R.uniform draws in build_park's shrub loop (they hold the flower beds' random placement).

## 2026-12-08 · v2.23.6 · fixes from eight test agents
What: owner asked for agents that test and improve the game; they fixed small things on their own branches, combined
here. **Your areas (kurschel30-debug):** tour.js now checks a bracket broadcast before using it (`tourStateOk`: only the
creator's, same host, size 4/8, length 7/11, numeric scores) and modes.js sanitizes the MVP result - behaviour for real
players is unchanged. Also: serve-hold ball reset (sim.js, sim-test 74), trail length per game time (fx.js), lobby
`_srv` notes only from the server, escaped names on the results card, menu / CSS fixes, dead code removed.
Files: src/core/sim.js, tools/sim-test.js, src/render/fx.js, src/render/world.js, src/lobby.js, src/net.js,
src/spectate.js, src/tour.js, src/main.js, src/ui/menu.js, src/ui/modes.js, src/ui/lobbyhome.js, src/ui/packs.js,
src/audio.js, src/core/vec.js, index.html, CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: the `_srv` guard (from == null) and `tourStateOk` are security fixes; the trail samples per 1/60 s on purpose.

## 2026-12-07 · v2.23.5 · Career stats tab + Lobby tab
What: owner: remove the Ranked tab (and Stats) from the top bar and make one career tab with games played / won / lost,
perfect hits and so on; then: add a Lobby tab that goes to the home screen. Top bar = Lobby / Multiplayer / Practice /
Customize / Career stats / gear. sAccount's first sub-tab is the new stats page (`renderProfileTab`); new S.prof counters
with defaults (hits, perfectHits, ralliesWon/Lost, winners, errors, longestRally, bestPower, streak, bestStreak,
timePlayed) filled by `Game.my` + `profileStatsAdd`. Ranked is still in Play, the home card and the stats page.
**Your v2.18 counters (kurschel30-debug):** kocBest / survBest / targetBest / mvps are only shown on the page, unchanged.
Files: index.html, src/cloud.js, src/main.js, src/settings.js, src/ui/profile.js, src/ui/menu.js, CLAUDE.md,
src/version.js, src/ui/whatsnew.js
Don't undo: no Ranked / Stats tabs in the top bar (owner); the Lobby tab stays.

## 2026-12-07 · v2.23.4 · Friends card on the home screen
What: owner: put Friends on the home screen (under the ranked / career / what's new cards) and take it off Multiplayer.
New `.hCard.friends` in renderHome (online count + players in a match, `homeFriendsText`, refreshed by friendsCounts);
the Multiplayer Friends button (`mFriends` / `mFriendsSub`) and the home `#onlinePill` are removed; sFriends' Back goes
to the home screen; sFriends no longer lights the Multiplayer tab.
Files: index.html, src/ui/lobbyhome.js, src/spectate.js, src/ui/menu.js, CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: Friends lives on the home screen now (owner), not on Multiplayer.

## 2026-12-07 · v2.23.3 · one Play button
What: owner: there were three ways to "Play" (top-bar Play tab, the home PLAY button that started a quick match at once,
the "Quick match · Change" box). Now the home screen's PLAY button (bottom right) opens the Play screen (sPlay: Quick
match / Ranked / Career / Game modes); the Play tab and the box are removed (index.html, lobbyhome.js, menu.js NAV_TAB).
Files: index.html, src/ui/lobbyhome.js, src/ui/menu.js, CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: don't add a Play tab or a second Play shortcut back unless the owner asks.

## 2026-12-06 · v2.23.2 · weather always random (no picker)
What: owner: the weather should be random for each map and players shouldn't be able to pick it. **Your v2.18 weather
(kurschel30-debug):** the physics, looks, badge and which matches get weather are unchanged. Only the choice is gone:
the Weather pickers on Quick match and Game modes are removed, `weatherPick(mapId)` (was `(choice, mapId)`) always rolls
`WEATHER_RANDOM` (gym still clear), callers pass `weather:true` (quick match, KOC / Survival / Mini, tournaments:
`T.weather` is now `true`), `S.weather` / `OPTS.weather` are gone (deleted from saves).
Files: src/render/weather.js, src/main.js, src/ui/modes.js, src/tour.js, src/settings.js, index.html, CLAUDE.md,
src/version.js, src/ui/whatsnew.js
Don't undo: don't bring back a weather picker unless the owner asks.

## 2026-12-06 · v2.23.1 · Ultra quality removed
What: owner: Ultra ran at 30 FPS vs High's 60 on Park with no visible difference -> removed. Quality is Low / Medium /
High; saves on Ultra move to High once; the GTAO pass is gone from Post (maps.js); the automatic resolution now runs
on every level (perf.js). Owner's Park numbers added to the graphics baseline doc.
Files: src/settings.js, src/ui/menu.js, src/render/maps.js, src/render/perf.js, src/core/dynres.js (comment),
docs/superpowers/specs/2026-12-06-graphics-baseline.md, CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: don't re-add an Ultra level unless the owner asks and it looks clearly better than High.

## 2026-12-06 · v2.23.0 · graphics update 4: live effects (contact shadows, gym sunbeams, motes)
What: last step of the graphics upgrade. src/render/livefx.js (new): a soft contact shadow under every player (all
quality levels), sunbeams through the gym's right-hand windows + dust, pollen over the park, sand specks over the beach
(Medium+). One draw call each, no extra pass. Not on Wimbledon (nothing added to your map).
Files: src/render/livefx.js (new), index.html (script tag), src/render/maps.js (buildMapWorld / mapUpdate hooks),
src/render/world.js (rebuildPlayers / poseAthlete hooks), CLAUDE.md, src/version.js, src/ui/whatsnew.js
Don't undo: the clamps in the beam shader (without them NaNs show as black dashes after CleanShader).

## 2026-12-06 · v2.22.0 · graphics update 3: maps (baked AO, ground detail, rooftop props, haze)
What: owner: maps looked flat. (1) blender/bake_lightmap.py bakes ambient-occlusion lightmaps for stadium, rooftop,
park, beach and gym (2nd UV + assets/lightmaps/lm_<map>.webp); maps.js uses them (mapSurfaceMat). (2) ground textures
get soft patches + anti-tiling (MAP_GROUND). (3) rooftop deck props (rooftop_fill in build_maps.py). (4) haze nearer.
**Wimbledon (your map):** I did NOT edit src/render/map_wimbledon.js. In maps.js, `wimContactMat` adds contact shading on
top of your materials when the map is built: WimGrass darkens within ~0.75 m of the surround walls / parapets, and
WimWall / WimSurroundPanel / WimFascia / WimPanel darken in their bottom 0.5 m. It reads your `WIM` numbers, so if you
move the walls it follows. Remove the one line calling wimContactMat in buildMapWorld if you don't want it.
Files: blender/bake_lightmap.py (new), blender/build_maps.py, src/render/maps.js, assets/maps.json,
assets/models/map_{stadium,rooftop,park,beach,gym}.glb, assets/lightmaps/*.webp, docs/superpowers/plans/*, CLAUDE.md,
src/version.js, src/ui/whatsnew.js
Don't undo: rebuilding a Blender map must bake its lightmap too (else it loses the 2nd UV the game reads).

## 2026-12-06 · v2.21.0 · graphics update 2: players (materials + baked AO)
What: owner: players looked plasticky. (1) src/render/charmat.js: at rig build time the athlete's materials become
MeshPhysicalMaterial with values from one table (CHARMAT: skin, lips, hair, eyes, fabrics) + a skin shader patch
(soft light wrap with a warm edge, faint colour blotches / grain, roughness variation). (2) tools/bake_ao.py (headless
Blender) bakes ambient occlusion per vertex into athlete.glb / bottoms.glb / shoes.glb (`_AO`, mark 'ao_v221');
charMeshAO darkens each mesh's ambient light by it. Low quality keeps the old materials. No measurable GPU cost.
Files: src/render/charmat.js (new), src/render/models.js (rig constructor, attachBottom / attachShoe, skin hide patch +
topdesign cache keys), tools/bake_ao.py (new), tools/smooth_models.py (main guarded so bake_ao can import Glb),
tools/patch_athlete_glb.py (step 6), assets/models/athlete.glb, bottoms.glb, shoes.glb, index.html, docs/superpowers/*,
src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: the skin hide patch must keep calling m.userData.charPatch (skin shading + AO); after a Blender re-export of
athlete.glb / bottoms.glb / shoes.glb run tools/bake_ao.py on them (patch_athlete_glb.py does athlete.glb).

## 2026-12-06 · v2.20.0 · PR #40 · graphics update 1: FPS readout, automatic resolution
What: owner: upgrade the graphics (players look plasticky, maps flat), 120 FPS where possible, no Unreal for now but keep
the work portable to it. Approved plan in docs/superpowers/specs/2026-12-06-graphics-upgrade-design.md (4 updates).
This one: Settings -> Show FPS (FPS, ms per frame, "could run ~N"), automatic resolution on High and below (pure
controller src/core/dynres.js, sim-test 73), whole-frame draw-call / triangle counts, baseline numbers per map.
Heads-up for the teammate: the owner chose to include YOUR Wimbledon map in the map upgrades (update 3). I'll keep
everything you built (layout, lawn stripes / wear, crowd, roof, royal box, umpire's chair) and only add on top; each
change will be listed here.
Files: src/core/dynres.js, src/render/perf.js (new), src/main.js (loop -> loopFrame), src/ui/menu.js, src/settings.js,
src/cloud.js, src/render/debug.js, index.html, tools/sim-test.js, docs/superpowers/*, CLAUDE.md, whatsnew, version
Don't undo: perfBegin / perfEnd around loopFrame, renderer.info.autoReset = false (perf.js counts whole frames).

## 2026-12-06 · v2.19.0 · PR #39 · auto-move never locks you, beach resort, shorter rank smoke + sparkles
What: owner: (1) auto-move sometimes wouldn't let you move toward a curving ball: while a direction key is held the
magnet only nudges (MAGNET_KEYS 0.25 of its pull), hands off it pulls as before; sim-test 7b (64 tests). (2) the beach's
empty sand: hotels at both ends, towers behind the dunes, piers, tiki bars, beach huts, loungers, volleyball net,
sailboats (beach_resort in build_maps.py, map_beach.glb rebuilt). (3) rank paddle / crown smoke trails much shorter
(life 0.6 / 0.5 s) + new RankParticles: sparkles and smoke puffs in the paddle's colours.
Files: src/core/sim.js, tools/sim-test.js, src/render/rankfx.js, src/render/maps.js (COLLIDE_SKIP Resort_),
blender/build_maps.py, assets/models/map_beach.glb, src/version.js, src/ui/whatsnew.js, CLAUDE.md
Don't undo: MAGNET_KEYS (keys must always move you), the short rank trails + particles, the beach resort (owner).

## 2026-12-04 · v2.17.2 · PR #36 · bigger ranked ELO gains
What: owner: a ranked win gave only +10 with the daily bonus. Wins pay 2x the plain Elo gain, at least +15
(WIN_MULT / WIN_MIN / winValue in ranking.js); a loss costs half of what that match would have paid for a win
(LOSS_SHARE, owner's choice); first win of the day +20 (was +5). Ranked screen text updated. sim-test 14 updated.
Files: src/core/ranking.js, src/ui/ranked.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the bigger win values and the half-of-a-win losses (owner).

## 2026-12-03 · v2.17.0 · PR #34 · DEV hacks
What: owner: hacks for the two developer accounts to troll friends. Secret panel (` key, isDev() only) with Hit from
anywhere, Auto hit, Power-up always full, Full-power hits, Flying (R up / C down, anywhere, a ghost). Never in ranked
(Sim.hackOK; the host ignores a guest's flags there). Works online (guest flags + height in 'in', height in snapshots).
Hacked matches skip cloudRecordMatch. Camera rises with a flyer. sim-test 16 (56 tests).
Files: src/ui/devhacks.js (new), index.html, src/core/sim.js, src/core/swing.js, src/core/rules.js, src/main.js, src/net.js,
src/render/models.js, src/render/fx.js, tools/sim-test.js, README.md, CLAUDE.md, src/ui/whatsnew.js, src/version.js
Don't undo: the DEV hacks (owner), their ranked lock-out and the no-record rule for hacked matches.

## 2026-12-03 · v2.15.2 · main · new website address
What: owner: pickleball-3d-bkv1.onrender.com got blocked; the site is now https://dink-pickelball.onrender.com.
SITE_URL (cloud.js, where password-reset links land) + README + CLAUDE.md point there. Match server unchanged.
Note: PR #31 (ready stance) is also numbered v2.15.1 on its branch: bump it past 2.15.2 when it lands.
Files: src/cloud.js, README.md, CLAUDE.md, src/ui/whatsnew.js, src/version.js
Don't undo: SITE_URL = the dink-pickelball address (unless the owner moves the site again).

## 2026-12-03 · v2.15.1 · main · password reset link
What: owner: players couldn't open the reset email's link. Auth logs: the link verified, then redirected to Supabase's
Site URL, still the default http://localhost:3000 (dead page); re-clicks then failed "One-time token not found" (the
first click used it up; a school mail scanner also opened one). cloudResetSend now always passes redirectTo = the
website (SITE_URL) when the game runs from the file or localhost. Dashboard (owner): Site URL + Redirect URLs = the website.
Files: src/cloud.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: SITE_URL redirect for the reset email.

## 2026-12-03 · v2.15.0 · PR · Arcade character style removed
What: owner: remove the arcade character option completely. Gone: BODY_STYLES.arcade, CHIBI bone scales, the arcade jump
shots / head tilt / strong morph / IK lift (models.js), the closer arcade camera and arcade-only VFX (hit sparks, bounce
rings, power-shot glow, point confetti, coloured trail: fx.js, main.js), the Settings -> Character style row and OPTS.style,
style in match / lobby cfg, the arcade sim-test (now 52 tests). setBodyStyle() takes no argument; S.style forced to
'realistic' at load; cloudRecordMatch records 'realistic'.
Files: src/core/constants.js, src/core/swing.js, src/core/sim.js, src/settings.js, src/main.js, src/lobby.js, src/cloud.js,
src/ui/menu.js, src/render/models.js, src/render/fx.js, src/render/cosmetics.js, tools/sim-test.js, README.md, CLAUDE.md,
src/ui/whatsnew.js, src/version.js
Don't undo: the Arcade style's removal (owner).

## 2026-12-03 · v2.14.0 · PR #29 · smooth clothes / hair / hats + anti-aliasing
What: owner: clothes and character models had lots of small jagged edges; model them smooth in Blender.
1) Matches had no anti-aliasing on Medium / High / Ultra: the EffectComposer's render targets ignore the renderer's
antialias. Post.init (maps.js) now gives the composer a multisampled HalfFloat target (samples 4).
2) tools/smooth_models.py (headless Blender): every garment, hair style, hat, shoe (athlete.glb) and every extra bottom
(bottoms.glb) gets one level of Catmull-Clark (limit surface, creased hard edges), pushed back out to the original
volume (plain subdivision shrank tops ~2 cm), kept 3 mm off the skin (BodyMx Skin, per body shape); tops' necklines
are widened radially over the neck (neck_expand: the collar fronts ran ~2.5 cm inside the neck = ragged skin teeth),
cuffs / hems lift up to 3 cm, socks / sleeves keep half the gap (they sit under other clothes), long bottoms' ankle hems
5 mm more (over the socks). Weights, UVs, _CLOTH and every morph target carried over. Then the body's _HIDE_TOP mask is
recomputed for the smoothed tops (same top_hide.py rules). Marks smooth_v214 / hidetop_v214. ~4x the triangles on
clothes: athlete.glb 9.7 -> 19.2 MB, bottoms.glb 0.8 -> 2.0 MB (sparse morph targets, byte weights), game file 43 -> 57 MB. tools/patch_athlete_glb.py runs it after its own steps.
Files: src/render/maps.js, tools/smooth_models.py (new), tools/patch_athlete_glb.py, assets/models/athlete.glb,
assets/models/bottoms.glb, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the smoothed glbs / the composer MSAA target (owner). After a Blender export of athlete.glb run
tools/patch_athlete_glb.py (it smooths too); after a PB_EXTRA_BOTTOMS export run smooth_models.py on bottoms.glb.
The _HIDE_TOP mask (kurschel30-debug's v2.7.1 fix) is kept, only recomputed for the new tops.

## 2026-12-03 · v2.13.1 · main · DEV title
What: owner: a DEV title for the two developer accounts. TITLES 'dev' unlocks only for accounts whose id hashes are in
DEV_HASH (profile.js; hashes so no ids or names are in the public repo); hidden from everyone else's title list; worn
automatically once on a developer's first sign-in (S.devTitleV2131); pink-violet badge in the intro + a DEV tag on the card.
Files: src/ui/profile.js, src/ui/menu.js, src/main.js, index.html, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: DEV_HASH / the dev title (owner).

## 2026-12-03 · v2.13.0 · PR #28 · AAA lobby UI redesign
What: owner: make the UI look like a AAA game (picked: bright live-service lobby, everything, a game-lobby home).
New theme tokens (court blue -> violet backdrop, pickleball-lime actions --accent #d4ff3a, cyan --accent2, pink --pop,
--ink text on lime), skewed court-line shapes for tabs / primary buttons / pickers, chunky 3D-edge buttons and cards.
A fixed top tab bar (#topNav, navUpdate / NAV_TAB in menu.js) + compact player card on every menu screen (hidden in a
match and when Settings is opened from pause). Home = lobby (src/ui/lobbyhome.js renderHome: rank / career / what's new
cards, the player on a lit stage, PLAY = the Quick match start button, Change -> sQuick). .bigMenu screens are gradient
tiles. HUD scoreboard / bars / call-outs, pause, results (.lost class from gameOver), loading restyled. Element ids unchanged.
Files: index.html, src/ui/menu.js, src/ui/lobbyhome.js (new), src/main.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the lobby theme / top nav / home lobby layout (owner asked for it).

## 2026-12-02 · v2.12.3 · PR · round-number ranks
What: owner: round numbers instead of 750 / 1050 / 1350. RANKS 600 / 800 / 1000 / 1200 / 1400 / 1600 (owner picked steps of
200); CPU_ELO 300 / 500 / 850 / 1250, rankedCpuDiff 500 / 800 / 1200, PLACE_MAX 1399, PLACE_TEST 300, SEASON_PIVOT 600.
Players keep their ELO. Pickle King = top player at Platinum (1000)+.
Files: src/core/ranking.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the round rank thresholds (owner).

## 2026-12-02 · v2.12.2 · PR · ranks 1/4 lower, Pickle King from Platinum, softer curves, steady dives
What: owner: ranking up took too long -> every rank threshold x0.75 (players keep their ELO and move up; CPU ELOs,
placement cap, season pivot scaled too); Pickle King = top player at Platinum+ (was 2000+); curves bent too much ->
CURVE_SPIN 165 / CURVE_KICK 34; dives sped up toward the ball -> one steady 5 m/s dive speed after a short push-off.
Files: src/core/ranking.js, src/core/swing.js, src/core/sim.js, src/core/constants.js, src/ui/ranked.js, src/ui/profile.js,
src/ui/menu.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the lowered RANKS / PICKLE_KING.min, CURVE_SPIN / CURVE_KICK, the steady-speed dive (owner).

## 2026-12-02 · v2.12.1 · PR · effects shown on a court
What: owner: the Effects previews should play on a court - the ball flying over the net with the trail, the player
celebrating with the point-win effect, the walkout with its effect - each separate, and switching effects must start a
new court with nothing overlapping. The preview turns into a court scene per effect kind; every click = fresh scene on
the next court colours; delayed effect parts are dropped on a clear (fxLater / FXH.gen).
Files: src/ui/menu.js, src/render/fx.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the court showcase in Customize -> Effects (owner), fxLater in cosWinFxAt.

## 2026-12-02 · v2.12.0 · PR · smoother dives, particle effects
What: owner: smoother dive fall / landing / get-up; effects looked very basic. Dive clips re-authored with in-between
poses and patched into athlete.glb (tools/patch_athlete_anims.py, no full re-export); smooth runtime clip timing,
eased ground lift, longer get-up (same total recovery: DIVE.down 0.3 / up 0.65). New particle engine
(src/render/particles.js) and every effect rebuilt on it (fx.js).
Files: blender/pb_anims.py, assets/models/athlete.glb, tools/patch_athlete_anims.py, src/core/constants.js,
src/render/models.js, src/render/particles.js, src/render/fx.js, index.html, src/ui/whatsnew.js, src/version.js, CLAUDE.md, README.md
Don't undo: the dive key poses / timing curve, DIVE.down/up split, particles.js (owner).

## 2026-12-02 · v2.11.2 · PR · necklaces on the neck, effect showcases
What: owner: chains still bugged (across the back / shoulders); show the chosen effect in action. Necklace path rests on
the neck base (down rays at the sides, wrap at the back, drop only at the front), skinned from neck/chest/spine only.
Effects tab plays a showcase (trail ball pass, point-win, walkout) in the preview; fx.js pools can move hosts.
Files: src/render/cosmetics.js, src/render/fx.js, src/ui/menu.js, src/ui/packs.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the neck-base necklace path, the effect showcase (owner).

## 2026-12-02 · v2.11.1 · PR · sock previews, always-gold designs
What: owner: sock design tiles showed trousers (and six previews were blank: dangling else in paintBottomThumb); gold
designs took the design colour. Sock-shaped previews, braced branches, gold forced in the shader, pickers hidden.
Files: src/ui/packs.js, src/render/models.js, src/ui/menu.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: always-gold Gold Trim / Gold piping (owner).

## 2026-12-02 · v2.11.0 · PR · more bottoms, leg designs
What: owner: more bottoms; the top patterns on bottoms were glitched (cut off). Five new bottoms from build_character.py
(PB_EXTRA_BOTTOMS=1 -> assets/models/bottoms.glb, bound at runtime), and a separate set of 15 bottom / sock designs laid
out round each leg (shader branch uDesign > 100). 8 new pack items.
Files: blender/build_character.py, assets/models/bottoms.glb, assets/maps.json, src/render/models.js,
src/render/cosmetics.js, src/settings.js, src/ui/menu.js, src/ui/packs.js, src/core/packs.js, src/ui/whatsnew.js,
src/version.js, CLAUDE.md, README.md
Don't undo: bottoms.glb as a separate file (athlete.glb untouched), BOTTOM_DESIGNS for legs (owner).

## 2026-12-02 · v2.10.1 · PR · stronger curves at full charge
What: owner: curves didn't work at full charge. The faster ball hid the fixed bend / bounce kick; curve sidespin and
corkscrew now scale with the shot's power (more on drives). New sim-test 11c (53 tests).
Files: src/core/swing.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the power-scaled curve spin (owner).

## 2026-12-02 · v2.10.0 · PR #19 · cosmetics for every category, accessory fixes, no clothing physics
What: owner: more cosmetics for everything (not just shoes / tops), fix bugged accessories (the chain), remove clothing
physics. New src/render/cosmetics.js (hair, headwear, glasses, necklaces, earrings, watches fitted per athlete;
necklaces skinned to the top), bottom / sock designs, paddle patterns + edge colour, ball skins, trails, point-win and
walkout effects (fx.js), more emotes, 58 pack items, new Customize tabs (Accessories, Effects). Cloth physics off for good.
Files: src/render/cosmetics.js, src/render/models.js, src/render/fx.js, src/render/cloth.js, src/main.js,
src/settings.js, src/ui/menu.js, src/ui/packs.js, src/core/packs.js, index.html, src/ui/whatsnew.js, src/version.js,
CLAUDE.md, README.md
Don't undo: physics removal (owner), the skinned / ray-cast necklace fit, the trail blending.

## 2026-12-02 · v2.9.0 · PR #18 · ranked packs, new shoes, top designs, crown fit
What: owner: fix the crown's position, more customization (real different shoes, a colour per shoe part, more tops /
designs) and ranked packs (Gold+, 1 pack per 8 wins, rewards with VFX). Crown fitted to the skull + hair. Five new shoe
models built in Blender (blender/build_shoes.py -> assets/models/shoes.glb), bound to each rig at runtime. Shoe upper /
accent / sole / laces colours + finishes. 22 shader top designs. Ranked packs (core/packs.js + ui/packs.js).
Files: blender/build_shoes.py, assets/models/shoes.glb, assets/maps.json, src/core/packs.js, src/ui/packs.js,
src/render/models.js, src/render/cloth.js, src/settings.js, src/ui/menu.js, src/ui/ranked.js, src/ui/profile.js,
index.html, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md, README.md
Don't undo: the crown fit, shoes.glb + attachShoe, the design shader (aRest), pack odds / rules (owner).

## 2026-12-02 · v2.8.6 · PR · more rank paddle smoke
What: owner asked for a little more smoke on the rank paddles: PADDLE_WISPS 5 (was 3, colours cycle), trails last
1.45 s (was 1.2), slightly denser; width unchanged (owner: smoke stays skinny). Crown smoke unchanged.
Files: src/render/rankfx.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the extra paddle wisps (owner).

## 2026-12-02 · v2.8.5 · PR · full-charge hits go where you aim
What: owner: full-charge hits still felt wild. A player's release inside the forgiving timing window no longer turns the
ball (swing.js contactShot, human yaw = only the error beyond HUMAN_FREE, cap 0.07 rad). Well-timed full-charge rally
hits out: 4% -> ~0.3%; clearly mistimed ones still miss ~2-4%. New sim-test (48 tests).
Files: src/core/swing.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: timing inside the window must not steer a player's shot (owner).

## 2026-12-02 · v2.8.4 · PR · slower power-up meters, AI mishits, Super Strike returns
What: owner: AIs had their signature move long before the player. SIG_GAIN lowered for everyone (hit 0.05, point 0.10,
AI perfect 0.06 / good 0.03), AI 'perfect' needs the sweet spot too, DIFF sigGain 0.4 / 0.6 / 0.7 / 0.75: AI fills
from ~5-7 hits to ~18-24. New DIFF fields: mishit (off-centre contacts), mistime (per-shot timing error), superMiss
(whiffs a Super Strike: returns ~15/40/45/50% -> ~4/15/19/24%). AI OUT errors went 1-2% -> 6-7% of points (AI vs AI).
The v2.8.3 serve test now uses the same aims for both bar levels (it was rarely flaky).
Files: src/core/constants.js, src/core/ai.js, src/core/sim.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the slower meters, AI mishits and superMiss (owner).

## 2026-12-02 · v2.8.3 · PR · full serve bar = full power
What: a serve released above the green zone (up to a full bar) is a clean full-power serve (power 1, normal scatter,
no long push); it used to be "overcharged" (x4.5 scatter, 14% long: ~45% of full-bar serves landed out). The bar's top
is gold, the pop-up says FULL POWER. Rally charge unchanged (a full charge already only misses ~3-7%, mostly aims on a
line). New sim-test: full-bar serves land in like the green zone (47 tests).
Files: src/core/swing.js, src/ui/hud.js, index.html, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: a full serve bar must stay full power, not wild (owner).

## 2026-12-01 · v2.8.2 · PR · official singles serving again
What: reverted v2.8.1's singles court rule; singles follows USA Pickleball 5.A.1 again (right on the server's even
score). The owner asked for it once they heard that's the official rule. Rooftop lights from v2.8.1 stay.
Files: src/core/rules.js, src/net.js, src/main.js, tools/sim-test.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the rulebook singles rule (owner confirmed).

## 2026-12-01 · v2.8.1 · main (PR) · singles serve courts, rooftop lights
What: singles players change courts only when the server wins a point (owner: losing your serve moved both players);
rooftop string lights raised to 5.6 m and the end strands removed (they glowed in front of the far player).
Files: src/core/rules.js, src/net.js, src/main.js, tools/sim-test.js, blender/build_maps.py, assets/models/map_rooftop.glb,
src/ui/whatsnew.js, src/version.js, CLAUDE.md
(The singles court part was reverted in v2.8.2.)

## 2026-12-01 · v2.8.0 · branch doggycheeks/friends-spectate (PR #11) · friends, spectating, ranked 2v2, placement
What: Friends tab + online count (presence 'pb3d-online' for everyone), spectating friends' matches (watch rooms on
the match server), placement games no longer move ELO (ELO set at the end), a separate 2v2 rank with its own queue /
board / Pickle King, Super Strike as a straight fast laser that always lands in, no serve camera zoom, preview locked
Customize items. Server: relay.py lets 'w...' lobby codes hold 12 spectators.
Files: src/spectate.js (new), src/main.js, src/net.js, src/cloud.js, src/lobby.js, src/ui/menu.js, src/ui/ranked.js,
src/core/ranking.js, src/core/sim.js, src/core/physics.js, src/render/fx.js, src/settings.js, server/relay.py,
index.html, tools/sim-test.js (+1 test), src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: no serve zoom (owner); placement doesn't move ELO (owner); separate 1v1 / 2v2 ranks (owner); the laser
Super Strike (owner: fast, straight, always in).

## 2026-12-01 · v2.7.0 · branch doggycheeks/rank-vfx · rank smoke effects
What: thin animated smoke wisps + glints for the rank reward paddles and the Pickle King crown (src/render/rankfx.js),
in matches and in the Customize preview; Settings -> Rank effects on / off (off on Low graphics). Cosmetic, 60 FPS kept.
Files: src/render/rankfx.js (new), src/render/world.js, src/render/models.js (crownTips), src/ui/menu.js,
src/settings.js (rankFx), index.html, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: the wisps' thin width (owner asked for skinny smoke that doesn't cover the screen).

## 2026-12-01 · v2.6.1 · branch doggycheeks/rank-badges · new rank badges
What: SVG rank badges (src/ui/rankicons.js): medals for Bronze / Silver / Gold, 3D paddle emblems from Platinum up,
the crown on the Pickle King; the ball's holes are a real even layout. Cosmetic.
Files: src/ui/rankicons.js (new), src/ui/ranked.js, index.html, src/ui/whatsnew.js, src/version.js, CLAUDE.md

## 2026-12-01 · v2.6.0 · branch doggycheeks/ranked-seasons (PR #8) · seasons, rewards, crown, ranked lobbies
What: monthly ranked seasons (soft reset toward 1000, 5 placement games, history), tilt guard (half losses after 3 in
a row), first-win-of-the-day bonus, rank reward paddle finishes (gold / platinum / diamond / ruby / champion), the
Pickle King crown (headwear), ranked 1v1 / 2v2 lobbies with team-average ELO. sim-test: ranked rules 16 checks.
Files: src/core/ranking.js, src/ui/ranked.js, src/render/models.js, src/lobby.js, src/main.js, src/ui/menu.js,
src/cloud.js, src/settings.js, src/ui/whatsnew.js, index.html, tools/sim-test.js, CLAUDE.md
Don't undo: the season rules / rewards (owner's requests); paddleFinish + crown are look fields (online players see them).

## 2026-12-01 · v2.5.0 · branch doggycheeks/elo-ranked · ELO ranked, Bronze to Pickle King
What: ELO ranked mode (owner spec): src/core/ranking.js (maths + shields, tested), src/ui/ranked.js + the Ranked
screen, results card, ranked vs CPU fallback, rank / ELO on the profile card, intros and lobbies; the old 2-8 rating
is retired. Ranked board + Pickle King read from profiles.settings.prof (no schema change).
Files: src/core/ranking.js (new), src/ui/ranked.js (new), index.html, src/main.js, src/ui/profile.js, src/cloud.js,
src/lobby.js, src/settings.js, src/ui/menu.js, src/ui/whatsnew.js, tools/sim-test.js, CLAUDE.md
Don't undo: the rank thresholds / K / shield rules (owner's spec); ELO lives in S.prof (never reset it).

## 2026-12-01 · v2.4.2 · main · aim onto the lines
What: the aim's centre can reach the lines (AIM_MARGIN 0 in swing.js `clampAim`); on a serve the centreline / sideline /
baseline are reachable, the kitchen line isn't (a fault). Owner request.
Files: src/core/swing.js, src/ui/whatsnew.js, src/version.js, CLAUDE.md
Don't undo: AIM_MARGIN 0 (owner wants line shots).

## 2026-12-01 · v2.4.1 · branch doggycheeks/whatsnew-loading · rulebook serving, update log, fixes
What: serving back to the official rulebook (owner sent the USA Pickleball 2026 rulebook); kitchen battles off; aim
clamped to the court / diagonal service box; faster Super Strike; frozen ball can be hit; paddle face without the dark
band; chain sits on the shirt; no last-match flash while loading; online matches wait until every player is in; a
"What's new" update log. sim-test: 44 tests.
Files: src/core/rules.js, sim.js, swing.js, physics.js, src/main.js, src/net.js, src/cloud.js, src/settings.js,
src/render/models.js, src/render/cloth.js, src/ui/whatsnew.js (new), index.html, tools/sim-test.js, CLAUDE.md
Don't undo: rulebook serving (owner's latest call); BATTLE.on = false; the aim clamp; the ready handshake; the
pre-render before hiding the loading screen. Add a WHATS_NEW entry with every delivered update.

## 2026-12-01 · v2.4.0 · branch doggycheeks/ai-serve-anims · serve always right, smarter AI, animations, clothes
What: every serve from the right-hand court (owner's house rule, singles + doubles); smarter + quicker AI (shot
sense `iq`, positioning toward the opponent's contact point; beats the v2.3 AI 22 of 24 games at equal speed);
turn-and-run triggers after ~0.4 s of sideways running (was practically never); matte clothes; dress + skort and
long tops + skort no longer show through each other.
Files: src/core/rules.js, src/core/ai.js, src/core/constants.js, src/render/models.js, src/render/world.js,
src/ui/menu.js, tools/sim-test.js, CLAUDE.md
Don't undo: serverInRight() always true (owner asked twice); the AI iq / speeds; SR_AFTER; the skort -> shorts swap
under a dress and the tuck clip plane; FABRIC_RE matte clothes.

## 2026-12-01 · v2.3.1 · branch doggycheeks/freeze-anywhere · Freeze anywhere, plain paddle face
What: Freeze (signature move) now fires at once with F and stops the ball wherever it is for 1 s (it used to freeze
your own hit). Predictions wait out the freeze; the AI uses it on balls it can't reach. The paddle's white outline +
swoosh decal is hidden. sim-test: 43 tests (13b: Freeze).
Files: src/core/sim.js, ai.js, physics.js, constants.js, src/net.js, src/ui/hud.js, src/render/models.js,
tools/sim-test.js, CLAUDE.md
Don't undo: Freeze being instant (owner); the freeze offset in predictPath; the hidden paddle decal (owner).

## 2026-12-01 · v2.3.0 · branch doggycheeks/no-timing-meter (PR #2) · no timing meter, hits timed by sight
What: the owner asked to remove the timing bar and timing mechanic completely. Gone: the meter, PERFECT / GOOD / EARLY /
LATE grades, the kitchen-battle ring, the 'Timing guide' setting. A player's release is forgiving (`HUMAN_FREE` in
swing.js); battles and the signature meter no longer depend on precise timing for players.
Files: src/core/swing.js, src/core/sim.js, src/core/constants.js, src/ui/hud.js, src/ui/menu.js, src/ui/tutorial.js,
src/ui/profile.js, src/settings.js, src/main.js, index.html, CLAUDE.md
Don't undo: the meter / ring removal (owner's decision); the forgiving player window; the contact prediction in
hud.js still drives the slow motion, keep it.

## 2026-12-01 · v2.2.2 · branch doggycheeks/v2.2-features (PR #1) · progress survives updates
What: a second copy of the progress (`PROG_KEY` 'pb3d-progress': prof + career) that wins on load if the main save comes
back behind; Settings -> Progress: download a backup file / restore one. Tested: a v2.0-shaped save loads with all
progress, a wiped main save recovers from the copy, a backup restores.
Files: src/settings.js, src/ui/menu.js, CLAUDE.md (new owner rule: progress must survive every update)
Don't undo: the storage key names, `progMerge`, the further-along rule.

## 2026-12-01 · v2.2.1 · branch doggycheeks/v2.2-features (PR #1) · paddle patterns, model size limits, ball colour, gym
What: 13 paddle face patterns (4 unlock by level) with a pattern colour; imported models can't blanket the court
(flat sheets hidden, footprint capped, Size slider, Z-up models stood up); online each player sees their own ball
colour (the guest got the host's, so a black ball "didn't load"); gym lighting toned down; the Paddle tab's preview
camera looks at the paddle (the relaxed menu stance holds it low).
Files: src/render/models.js, src/render/custom_model.js, src/render/maps.js, src/ui/menu.js, src/settings.js,
src/cloud.js, src/main.js, index.html, CLAUDE.md
Don't undo: `setBallColor(S.ballColor)` for every mode (the ball is cosmetic); the gym's lower exposure / bloom.

## 2026-12-01 · v2.2.0 · branch doggycheeks/v2.2-features (PR #1) · charge hits, 2v2 lobbies, signature moves and more
What: hold-to-charge hitting (release = swing, forgiving window) + a serve power bar with a green zone; online lobbies
for up to 4 (any mix of players and CPUs) over the match server; signature moves (Super Strike, Freeze, Feather,
Thunder, Moon, Banana) with a meter; landing marker; rebindable keys, gamepad, camera distance; ranked tiers + titles;
free practice / rally practice; personalities (nickname, title, catchphrase, celebrations, emotes, walkout intro);
level-locked colour packs (old items stay free); custom .glb player models (local only). Your v2.1.1 is merged in
(main merged into the branch, nothing of yours changed); athlete.glb was rebuilt for the celebration clips and still
has your hats / chin (build_character.py now marks them patched so patch_athlete_glb.py skips them).
Files: src/core/*, src/main.js, src/net.js, src/lobby.js (new), src/render/custom_model.js (new), src/render/*,
src/ui/*, src/settings.js, src/cloud.js, index.html, server/relay.py (/lobby), blender/pb_anims.py,
blender/build_character.py, assets/models/athlete.glb, tools/sim-test.js (42 tests), CLAUDE.md, README.md
Don't undo: the release-to-swing charge (owner asked for it instead of the timing meter; the meter is a setting);
the sim-test tunnel watchdog's crossing check (the old one gave false positives); `_mark_patched` in
build_character.py; the serve-side test (every game starts on the server's right).

## 2026-12-01 · v2.1.0 · website live, team workflow
What: the site is live at https://pickleball-3d-bkv1.onrender.com (match server wss://pickleball-3d-server.onrender.com,
tested: a quick match on the live site ran over the server). CLAUDE.md now spells out the branch + draft pull request
workflow and "Working on:" lines; `tools/team-status.sh` shows what the other person is doing.
Files: CLAUDE.md, README.md, tools/team-status.sh

## 2026-11-30 · v2.1.0 · match server, forgot password, online needs an account
What: online matches now try a Render match server first (server/relay.py, second service in render.yaml), falling
back to the direct link / Supabase. Forgot-password flow (code or link). Online play requires an account. The
leaderboard moved to the Multiplayer screen.
Files: server/, render.yaml, src/net.js, src/cloud.js, src/main.js, src/ui/menu.js, src/ui/hud.js, index.html
Don't undo: the 'srv' lobby broadcast (without it the two players reach the server room seconds apart and it never
opens); the fallback order server -> direct -> Supabase; the server only relays (the host's game stays authoritative).

## 2026-11-30 · v2.0.0 · (this commit) · website + collaboration setup
What: `python3 tools/build.py --site` builds the game as a website in dist/site (index.html + src/ + assets/js/, maps
load on demand); `render.yaml` deploys it as a free Render static site on every push to main. Added this change-log
system (rules at the top of CLAUDE.md).
Files: tools/build.py, render.yaml, CLAUDE.md, changes/
Don't undo: the site is STATIC on purpose: online play goes through Supabase Realtime + WebRTC, no game server.
`dist/pickleball.html` (the one-file download) is still the main deliverable.

## 2026-11-30 · v2.0.0 · c29ab95 · doubles, career, ranked, new menus
What: doubles (4 players, real server 1/2 rotation), quick match setup (format / Rookie-Amateur-Pro-Legend / venue /
best of 3), career tour ladder, XP + level + rating with a top-right profile card, Ranked online lobby, new menus and
fonts, a 'thock' hit sound. Supabase migration `v2_doubles_legend` applied (matches.format, 'legend').
Files: src/core/{sim,rules,ai,constants}.js, src/main.js, src/ui/{hud,menu,profile,career}.js, index.html, src/cloud.js
Don't undo: players are indexed by `a.idx` (side = team) everywhere; UI is keyed by local slot (`localSides()`);
swing events use `stroke:` not `type:`; the AI is side-generic (`ownSign`).

## 2026-11-30 · v1.9.0 · 3ac67ff · AI dives, turn and run, strokes on the run
What: the AI dives (by difficulty); sideways running > 1 s toward a ball turns into a real run (turn / side_run /
plant clips); run_fh / run_bh strokes when hitting on the run.
Don't undo: the turn-and-run trigger is movement-based (works for remote players and the AI too).

## 2026-11-30 · v1.8.9 · d76fcda · dives, online lag compensation
What: human dives (DIVE in constants.js, weaker hit, distance limit); the host replays late guest swings (Hist /
remoteSwing) and holds rally ends for `Sim.remoteLag`; a swing press is no longer eaten by the old 0.42 s cooldown.
Don't undo: the lag compensation (it fixed "PERFECT on the meter but no hit" online: 1/12 -> 40/40 in tests).

## 2026-11-30 · v1.8.8 · b13924a · smoother relay online play
What: the host eases the remote player toward its reported spot; the guest uses a steady clock and an adaptive
render delay; relay at 15 Hz.
Don't undo: those smoothing values (measured: roughness 1.99 -> 0.10).
