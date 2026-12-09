# DINK! Pickleball — project

Version: see `src/version.js` (also shown in the main menu).

## Play
- **Online:** https://dink-pickelball.onrender.com (updates itself on every push to `main`).
- **Offline:** double-click `index.html` (or the one-file build `dist/pickleball.html`). It works from `file://`, no
  installs. Online matches need an account and an internet connection.

Working on the game with someone else? Read the "Working together" rules at the top of `CLAUDE.md` first.
(Some sections below predate v2.0; `CLAUDE.md` has the current details.)

## Game modes
- **Tutorial** – interactive practice with a ball machine (`src/ui/tutorial.js`): move, time the swing, aim, serve,
  the two-bounce rule, dinks, volleys, power drives and curve shots. Each step waits until you've done it a few times.
- **Quick match** (Play → Find match) – searches an online lobby (Supabase Realtime) for another player for a 1v1;
  if nobody is found within 30 s you play the AI at the chosen difficulty (`mmStart` in `src/cloud.js`, `quickMatch`
  in `src/main.js`). Controls vs the AI: mouse aims, click/Space swings, right-click/Shift = power drive, Q/E = curve. **Auto-move** (on by
  default, Settings → Gameplay) is a magnet: you move, and within ~1.9 m of the right spot your player is pulled onto it
  as the ball arrives, on whichever side (forehand / backhand) is nearer (`assistPlan` in `src/core/sim.js`, same rules
  as the AI: the serve and return bounce, no volleys from the kitchen).
- **Body:** one style, life-size 164 cm athletes (the old Arcade chibi style was removed in v2.15). `setBodyStyle()` in
  `src/core/constants.js` sets the reach / heights for the simulation.
- **2 players, same keyboard** – split screen. P1: W A S D + Space (L-Shift power, Q/E curve). P2: arrow keys + Enter
  (R-Shift power, `,`/`.` curve). Hold a direction while hitting to aim (left/right = angle, up = deep, down = short).
- **Play a friend (Host / Join)** – peer-to-peer WebRTC. The host gets a 6-character code and the friend types it in. The code is
  matched over Supabase Realtime (falling back to the public PeerJS broker), and the old copy-paste two-code method is
  under "Can't connect?". The host runs the match; the guest's own movement is local (no lag) and swings are
  back-dated to what the guest saw. Strict networks (school/office Wi-Fi) can block direct connections.
- **2v2 and lobbies (v2.2)** – doubles vs CPUs, local doubles, and online lobbies for up to 4 (Multiplayer → Lobby):
  any mix of players and CPUs, through the match server (`src/lobby.js`, `server/relay.py` `/lobby`).
- **Practice** – free practice with ball-machine feeds and a no-score rally match (Play → Practice).
- **Account (optional, Supabase)** – email + password sign-in. Your look and settings are saved to the cloud, every
  finished match is saved (Account → Stats), and there's a public Leaderboard. Setup: `supabase/README.md`; schema:
  `supabase/schema.sql`; client: `src/cloud.js`.

## Characters and clothing
Stylized sporty athletes (`blender/build_character.py`, 4 body types): real fingers, a face with eyelids, irises and
lips, styled hair. Tops: tee, polo, tank, athletic dress, long sleeve, hoodie, crewneck, jersey; bottoms: shorts, skort,
basketball shorts, sweatpants, joggers (+ v2.11 bike shorts, board shorts, capris, leggings, track pants in
`assets/models/bottoms.glb`); ten shoe models (court and runner in the athlete; Hi-Top, Skate, Pro Court,
Slip-On, Chunky Trainer, Retro Runner, Knit and Strap Court from `blender/build_shoes.py` -> `assets/models/shoes.glb`) with a colour per part (upper,
accent, sole, laces) and finishes; 22 top designs drawn by a shader (`TOP_DESIGNS` in `src/render/models.js`); extras:
sunglasses, wristbands, chain, compression sleeve, knee sleeves. Collars, cuffs, waistbands and side stripes get an
automatic contrasting trim colour. v2.10: procedural hair styles, headwear, glasses, necklaces, earrings and watches
fitted to each athlete (`src/render/cosmetics.js`), designs on bottoms / socks, paddle patterns, ball skins and effects
(trails, point-win, walkout: `src/render/fx.js`). Ranked packs (`src/core/packs.js`, `src/ui/packs.js`): every 8 ranked wins at Gold+
earn a pack of your rank holding 3 cosmetics. v2.25: coins for wins and a daily claim buy items in the Shop
(`src/core/shop.js`, `src/ui/shop.js`; 4 daily deals, prices by rarity), auras round the player (`src/core/aura.js`,
`src/render/aura.js`), item pictures rendered on your own character (`src/ui/itempics.js`).
Strokes (`blender/pb_anims.py`) use a unit turn → load → hip-led swing → pivot follow-through → recovery hop.

## Shots
Normal shots are flat rally shots (a mistimed hit is softer, not a floating lob). **Power drive** (`POWER_SHOTS` in
`src/core/swing.js`): much faster and flatter with heavy topspin, a tighter timing window and more scatter. **Curve**:
sidespin bends the flight (Magnus) and corkscrew spin kicks the bounce; the shot solver still lands it on the target.
The AI drives balls that sit up and curves now and then (`attack` / `curve` in `DIFF`).

## Clothing physics
`src/render/cloth.js`: every garment vertex is skinned to the body, then simulated (Verlet + stretch/bend constraints)
within a per-vertex leash painted in Blender (`_CLOTH` attribute), with body capsules and a skin backstop for
collisions. Hair (ponytail, long), hoodie strings, chains, hats with floppy brims all use it. Toggle in Extras.

## Animation
15 clips authored in Blender (`blender/pb_anims.py`): idle, ready, run, backpedal, shuffle, forehand, backhand, overhead,
volley, dink, serve, lunge (both sides), celebrate, disappoint. `src/render/models.js` blends them with an
AnimationMixer from the athlete's velocity; swing clips are time-locked so their contact frame lands on the paddle
hitbox's contact time, then IK keeps the hand on the exact hitbox paddle. Effects + cinematic camera: `src/render/fx.js`.
Swinging on the move layers the stroke's upper body over the running legs (`#up` / `#legs` clip variants); while
sprinting without a swing the paddle follows the arm; a split-step hop greets every opponent hit. The mixer's own
output is restored before each frame's procedural pass (crouch, IK, look-at), so those edits never accumulate.
Athletes are drawn and simulated at `BODY_S` (92 %) of the 178 cm model. Movement: 4 m/s top speed, 20 m/s² acceleration.
Locomotion blends idle/ready, walk ↔ run by speed, backpedal, shuffle ↔ crossover for fast side moves, a pre-serve stance
(the free hand holds the ball), lean into acceleration and banking into turns; between points both athletes walk back
to their serve spots (`walkbackVel` in `src/core/sim.js`).

## Maps
Tournament Stadium, City Rooftop, Park Court, Beach Court, Indoor Gym (`blender/build_maps.py`). Each loads lazily
(its model + sky + ambience) when chosen. Photoreal assets from Poly Haven (CC0, polyhaven.com): HDRI skies for the
outdoor maps (`blender/import_skies.py` -> a sharp `sky_<id>_bg.webp` background + a small `sky_<id>.hdr` for lighting,
rotated so the sun matches the shadows), the park's trees (`blender/import_trees.py`, cut from ~1.3 M to ~20-30 k
tris; drawn as GPU instances) and the park grass / beach sand textures (`blender/polyhaven/`). `src/render/maps.js` sets per-map lighting, fog, bloom and colour grading
(+ ambient occlusion on Ultra) and runs the live parts: crowd, jumbotron score, LED ads, banners, ocean, birds.

## Audio
All sound is original, synthesized by `tools/make_audio.py` (numpy; AAC via macOS `afconvert`) into `assets/audio/`:
paddle hits by power and sweet spot, bounces by surface (court, gym wood, sand/grass), net and net cord, footsteps
and sneaker squeaks, crowd cheer / "aww" / applause, one ambience loop per map and an original music loop.
`src/audio.js` positions effects in 3D around the camera and follows the Settings volumes (master, music,
effects, ambience). Regenerate: `/Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 tools/make_audio.py`.

## Layout
- `index.html` – the game page; loads everything below with plain `<script>` tags (no ES modules).
- `src/vendor/supabase.js` – supabase-js 2.119.0 UMD build (`window.supabase`), vendored unmodified.
- `src/cloud.js` – Supabase: accounts, profile sync, match recording, stats, leaderboard, Realtime matchmaking.
- `supabase/` – `schema.sql` (paste into the SQL editor) and `README.md` (dashboard setup steps).
- `src/vendor/three.bundle.js` – three.js r187 + GLTFLoader, DRACOLoader, MeshoptDecoder, SkeletonUtils, bundled to one IIFE (`window.THREE`).
- `src/core/` – simulation with no THREE/DOM dependency: constants, ball physics (swept net/court collisions), paddle swings + swept hit test, rules, AI, fixed-timestep sim, ranked ELO (`ranking.js`), ranked packs (`packs.js`), coins / shop (`shop.js`), the aura's height rule (`aura.js`), automatic resolution (`dynres.js`) and the extra game modes' rules (`modes.js`: rally scoring, King of the Court, Mini, Survival).
- `src/render/` – scene/models, debug view (H), asset library (lazy, per map), `custom_model.js` (imported .glb players), `particles.js` (the effects' sprite engine), `weather.js` (weather + lighting conditions), `replay.js` (instant replays + the rally camera).
- `src/lobby.js` – online lobbies for up to 4 players over the match server.
- `src/tour.js` – online tournaments (brackets over a Supabase Realtime channel; matches offline or as lobbies). `src/specwalk.js` – spectators walking round the court in first person (their bodies shown to everyone else). `src/ui/modes.js` – Game modes screen, King of the Court / Survival / Target Practice flow, MVP vote.
- `src/ui/`, `src/main.js` – menu, loading screen, input, camera, HUD, tutorial, game loop.
- `src/audio.js` – sound engine (`src/audio_manifest.js`: loop lengths, generated by `tools/make_audio.py`).
- `assets/` – original asset files (.glb, textures, HDRIs, audio) + `maps.json` (which assets each map needs).
- `assets/js/` – GENERATED base64 `.js` versions of every asset + `manifest.js`. Never edit by hand.
- `blender/` – .blend sources and the Blender export scripts.
- `tools/` – build scripts and headless tests.

## Build
```
python3 tools/build.py
```
Regenerates `assets/js/` from `assets/`, then writes `dist/pickleball.html` (single self-contained file)
and `dist/pickleball-project.zip`. Only Python 3 is needed.

Re-bundling three.js (only when upgrading it): `ESBUILD=/path/to/esbuild python3 tools/build.py --vendor`
(entry: `tools/vendor-entry.js`, needs `node_modules/three`).

## Tests (headless, no browser)
```
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tools/sim-test.js
```
(or `node tools/sim-test.js`). Covers net/ground/paddle tunnelling at up to 120 m/s, line calls,
the shot solver, full bot-vs-AI matches, rules, ranked maths and the DEV hacks (56 tests).

## How assets load without a server
Browsers block fetch/XHR on `file://`, so each asset is base64 inside a `.js` file. When a map is chosen,
only that map's asset scripts are injected and decoded (loading screen + progress bar), then handed to
`GLTFLoader.parse()`, `createImageBitmap()` or `decodeAudioData()`. The single-file build stores the same
base64 in inert `<script type="application/octet-stream">` blocks that are decoded on demand.
