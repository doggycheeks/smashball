# Graphics update 3: maps — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Maps stop looking flat: shading where surfaces meet, ground that doesn't look like one tiled colour, the empty
rooftop deck filled, a little more haze for depth. Wimbledon included (teammate's work kept, additions only).

**Architecture:** (1) `blender/bake_lightmap.py`, called from a map build: second UV set 'LM' (Lightmap Pack, one
atlas), Cycles AO bake -> `assets/lightmaps/lm_<map>.webp`; maps.js loads it (maps.json lists it) and sets it as the
aoMap (channel 1) of the meshes with `uv1`, plus part of the direct light (`P.lmDirect`). (2) maps.js `MAP_GROUND`:
ground materials get large soft colour patches; natural ground also an anti-tiling blend (the texture mixed with a
turned, rescaled copy under a noise mask). (3) Wimbledon: `wimContactMat` darkens the grass toward the walls /
parapets and the walls toward the ground, computed from its layout (`WIM`), no change to map_wimbledon.js.
(4) `rooftop_fill()` in build_maps.py (own RNG). (5) Fog starts nearer on park / beach / rooftop.

**Spec:** `docs/superpowers/specs/2026-12-06-graphics-upgrade-design.md` (Phase 3).

## Global Constraints
- One `dist/pickleball.html`, plain scripts; saves untouched; no gameplay change (props stay outside the run-off:
  players clamp at HW + 1.5 / HL + 4; spectators walk outside the rope).
- Poly Haven props / trees are not baked (they're instanced at runtime: single-user copies would break instancing).
- Rebuilt maps must match the current ones apart from the additions (same triangle counts before the fill).
- sim-test 73/73, no console / shader errors, each map loads.

## Review Focus
1. Materials shared between baked and unbaked meshes: clones are per (material, lightmap?, ground?) key.
2. Meshes without `uv1` never get the aoMap (would sample (0, 0)); the atlas background is white anyway.
3. Weather (rain / night) and the Customize court preview still work on top of the new materials.
4. Mini mode (court scaled) and spectator walk on the rooftop with the new props.
5. Lightmap orientation (glTF UVs, flipY false) — checked by screenshots (dark bands under the bleachers, not random).

### Task 1: lightmap bake + runtime — gym first, then the other four maps (screenshots before / after)
### Task 2: ground detail + Wimbledon contact shading + haze (screenshots)
### Task 3: rooftop fill (rebuild + bake), check colliders / spectator walk
### Task 4: release v2.22.0 (version, WHATS_NEW, CLAUDE.md, change log incl. the Wimbledon note, sizes, merge)
