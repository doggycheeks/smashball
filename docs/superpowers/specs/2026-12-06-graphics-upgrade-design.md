# Graphics upgrade: less plastic players, less flat maps, 120 FPS

Date: 2026-12-06 · Owner's request · Status: approved by the owner (2026-12-06)

## Why

The owner wants the game to look clearly better. Two things bother them, in their words: the players look
plasticky and the maps look flat. They also want **120 FPS where possible**. They decided against moving to Unreal
Engine for now, but may rebuild the game in Unreal later, so the work should carry over where it can.

## Goals

1. **Players stop looking like plastic.** Skin, clothes, hair and eyes read as different materials under the same light.
2. **Maps stop looking flat.** Light and shadow have depth (corners, under props, between seats), surfaces have
   detail up close, and empty areas are filled.
3. **120 FPS on High** on a machine with a 120 Hz screen: a frame takes at most ~8.3 ms. Ultra may cost more. Medium
   and Low keep holding 60 FPS on modest hardware.
4. **Portable to Unreal.** Improvements live in assets (Blender sources, glTF models, standard PBR texture sets)
   wherever possible, not only in three.js shader code.

## Non-goals

- No Unreal Engine work now.
- No gameplay, physics, hit or AI changes. No new maps or modes.
- No changes to how customization works (every colour / design still tints and travels online as today).

## Anti-goals (a failure even if it looks better)

- Breaking the delivery rules: one `dist/pickleball.html`, double-click, plain scripts, everything inline.
- Losing frame rate: High slower than it is today, or Medium / Low dropping below 60 on the machines that run them now.
- Breaking saves, looks, or the Customize preview.
- Undoing the teammate's work (Wimbledon map, weather, replays, spectator walk, net fix, CleanShader pass).
- A look that fights the game's bright, sporty style (no gritty / desaturated "realism").

## Constraints (from the project)

- three.js r187 (`src/vendor/three.bundle.js`), WebGL2. Available post passes: RenderPass, ShaderPass, GTAOPass,
  UnrealBloomPass, OutputPass (no SMAA / SSR / TAA in the bundle; adding any means re-bundling `tools/vendor-entry.js`).
- Today's renderer (world.js / maps.js `Post`): ACES tone mapping, PCF soft shadows 2048², 4x MSAA half-float
  composer, CleanShader, GTAO (Ultra only), bloom, colour grade (High+). Pixel ratio capped at 2. No frame cap: frames
  follow the screen's refresh (requestAnimationFrame); the sim is a fixed 120 Hz.
- Split-screen has no post-processing.
- athlete.glb goes through `tools/patch_athlete_glb.py` -> `smooth_models.py` after every Blender export (marks in
  asset.extras.patched). Runtime material changes in models.js are preferred over re-exporting the character.
- Map builds: headless Blender, `blender/build_maps.py` (stadium, rooftop, park, beach, gym). Wimbledon is the
  teammate's procedural map (`src/render/map_wimbledon.js`).
- File size has no cap (owner), but downloads still matter: keep growth sensible and say the size each update.
- Headless test browsers use software rendering: frame-rate numbers must come from a real machine.

## Approaches

- **A. Better assets + baked lighting.** Detail textures and better materials for players; higher-detail textures,
  more props and Blender-baked lighting for maps. Rich look, almost free per frame, carries to Unreal. Bigger file;
  baked light only covers fixed scenery.
- **B. More live screen effects.** AO on every level, reflections, light shafts, fog. Quick, but each costs frame
  time (against 120 FPS) and none carries to Unreal.
- **C. A + only the cheap parts of B that fit the 8 ms budget.** **Picked by the owner.** Plus an FPS counter and
  automatic resolution scaling so High holds 120 on a good machine and heavy extras stay on Ultra.

## The design (approach C)

Shipped in phases, each its own version with before / after screenshots, so problems show up early.

### Phase 1: measure and make room (120 FPS)
- An FPS / frame-time readout (Settings -> Show FPS, off by default) and a hidden timing breakdown (scene, shadows,
  post) for tuning. The owner plays on a 60 Hz Mac screen, where the frame rate tops out at 60 whatever the cost, so
  the readout must also show **how much of the frame is used** (time spent per frame, and an estimated "could run at"
  FPS from it), e.g. GPU time from a WebGL timer query where the browser offers one, otherwise CPU time + a
  render-only timing pass. 120 FPS is then a headroom target: a High frame fits in ~8.3 ms.
- Dynamic resolution on High and below (owner: yes, keep it smooth): if frames run over budget for a while, lower the render scale in steps
  (down to ~0.7), raise it back when there's headroom. Ultra keeps full resolution.
- Cheap wins found by measuring: e.g. shadow map only re-rendered when something in it moves / at a lower rate for
  static scenery, fewer draw calls (merge / instance static props), skip post passes that do nothing on a map.
- Baseline numbers per quality level recorded before any visual change.

### Phase 2: players
- **Skin:** a skin shading tweak on the `Skin` material (soft light wrap / reddish falloff at shadow edges, i.e. a
  cheap subsurface look), pore-level detail normal map, roughness that varies (oilier nose / forehead, matte cheeks),
  Medium+. Still tinted by the chosen skin colour.
- **Clothes:** sheen (MeshPhysicalMaterial sheen or an equivalent shader term) on fabric materials (`FABRIC_RE`),
  better weave detail normals per fabric (knit, mesh, fleece, nylon...). Stay matte (owner's earlier rule).
- **Hair:** strand-direction highlight (a sliding specular band) and a strand normal map; softer edges.
- **Eyes:** wet highlight on the eye and a catch-light that follows the light.
- Textures made / fetched as standard PBR sets (colour, normal, roughness) so they carry to Unreal.

### Phase 3: maps
- **Baked lighting** for the five Blender maps: ambient occlusion and soft indirect light baked in Blender into
  lightmaps (second UV set) or vertex colours for simple boxes, exported with the map and used by the game as
  light / AO maps. Players and the ball keep live shadows.
- **Surface detail:** higher-resolution ground textures (court surround, sand, grass, concrete, floor) with detail
  variation so they don't tile visibly; small decals (wear, cracks, footprints, leaves) where it fits each map.
- **Fill empty areas** on each map the way the beach was done in v2.19 (props, buildings, greenery).
- **Atmosphere:** tuned distance fog / haze and sky colours per map so depth reads.
- Wimbledon (the teammate's map, `src/render/map_wimbledon.js`): included (owner's choice). Keep everything the
  teammate built (layout, lawn stripes and wear, crowd, roof, royal box, umpire's chair); add on top of it only, and
  record exactly what changed in `changes/doggycheeks.md` with a "Don't undo" line. Its baked lighting has to be done
  in code (it has no Blender file): e.g. a computed AO / light texture for the stands and walls.

### Phase 4: cheap live effects (only what fits the budget)
- Candidates, each measured on a real machine before it is kept: GTAO at half resolution on High, contact shadows
  under feet, a subtle sun-glare / lens effect on outdoor maps, better shadow filtering.
- Anything over budget goes to Ultra only or is dropped.

## Decided by the owner
- Approach C. Both players and maps. 120 FPS target where the screen allows it. No Unreal now; keep work portable.
- The owner's own screen is a 60 Hz Mac: 120 FPS = headroom for players with faster screens, shown by the readout.
- Dynamic resolution on High and below (Ultra stays full sharpness).
- Wimbledon gets the map upgrades too, with the teammate's work kept and the change noted in the change log.

## Left to the builder
- Exact textures and sources (Poly Haven CC0 or generated in Blender / numpy), bake resolutions, which effects make
  the cut after measuring, the order of maps in phase 3.

## Calls made without the owner (check these)
- Four phases, each shipped as its own version (one big update would hide which change cost frame time).
- Show FPS is off by default and lives in Settings.
- Dynamic resolution floor ~0.7x; it never touches Ultra.
- Skin / cloth / hair changes are done at runtime in models.js plus new texture maps, not by re-exporting athlete.glb
  (keeps the patch pipeline and the hidden-skin data intact).
- Phase 4 effects are kept only if measured under budget; otherwise Ultra-only or dropped.
