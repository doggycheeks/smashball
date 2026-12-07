# Graphics update 2: players — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Players stop looking like plastic: skin, clothes, hair, eyes and lips read as different materials.

**Architecture:** One new file `src/render/charmat.js` upgrades the athlete's materials at rig build time (AthleteRig
constructor, right after each material is cloned): MeshStandardMaterial -> MeshPhysicalMaterial with per-material values
from one table (`CHARMAT`), plus a small skin shader patch (soft light wrap with a warm falloff = cheap subsurface look,
and fine roughness variation). Low quality keeps today's materials. Colours / designs / hide masks keep working.

**Tech Stack:** three.js r187 MeshPhysicalMaterial (sheen, clearcoat, specularIntensity), onBeforeCompile.

**Spec:** `docs/superpowers/specs/2026-12-06-graphics-upgrade-design.md` (Phase 2).

## Global Constraints
- Customization unchanged: every colour, design, shoe finish, hide mask and the tuck clip still applies (setLook runs
  after the upgrade and sets colours on the new materials). Clothes stay matte (roughness 1 on fabrics: owner's rule).
- Low quality: no upgrade (today's materials). Medium / High / Ultra: upgraded.
- Frame budget: the High frame must stay under ~8.3 ms on a decent GPU; players are a small part of the screen.
- Values live in one table so they can be copied into Unreal materials later.
- sim-test stays 73/73; no console / shader errors.

## Review Focus
1. **Skin hide masks** (`_hide_legs` / `_hide_arms` / `_hide_top`): the skin patch must chain with the existing hide
   `onBeforeCompile`, not replace it — legs under leggings / chest under tops must still be hidden.
2. **Top / bottom / sock designs** (`applyTopDesign`, `applyGarmentDesign`) patch the same materials afterwards: they
   must still compile and show.
3. **Skin tone extremes** (very light and very dark): the warm falloff must not turn dark skin orange or light skin pink.
4. **The Customize preview and replays** build rigs too: same look there, no errors.
5. **Shoe finishes** (metal / patent / glow) set roughness / metalness after construction: must still work.

### Task 1: charmat.js + hook in the rig (browser-tested)
**Files:** Create `src/render/charmat.js` (script tag after `src/render/models.js`); modify `src/render/models.js`
(constructor traverse ~line 391; the Skin hide patch ~line 668 chains `m.userData.charPatch`).
**Produces:** `CHARMAT` (name pattern -> physical params), `charMatUpgrade(material) -> material` (returns the same
material on Low or for names not in the table), `charSkinPatch(shader)` (stored as `material.userData.charPatch`).
- [ ] Step 1: browser check `g2_mat.json`: High -> a rig's Skin is MeshPhysicalMaterial with sheen > 0 and
  `userData.charPatch`; Shirt_* sheen > 0 and roughness 1; Hair sheen > 0; EyeIris clearcoat 1; a frame renders with
  leggings + hoodie (hide masks) and the 'flames' top design with no console errors; Low -> Skin is MeshStandardMaterial.
- [ ] Step 2: run it on today's build: fails (Skin is MeshStandardMaterial).
- [ ] Step 3: implement.
- [ ] Step 4: run it: passes; sim-test 73/73.
- [ ] Step 5: commit.

### Task 2: tune by eye (screenshots), skin tones, cost
- [ ] Before / after close-ups (head, body, match) for light / medium / dark skin; tune CHARMAT until skin reads soft
  (no plastic hotspot), clothes show weave + soft edge sheen, hair has a highlight, eyes look wet.
- [ ] Compare headless GPU ms before / after in the same match (relative cost only).
- [ ] Commit.

### Task 3: release v2.21.0
- [ ] version, WHATS_NEW, CLAUDE.md section, change log, sim-test, build, Downloads copy, PR ready, merge (owner said
  to continue without waiting), verify, then start update 3.
