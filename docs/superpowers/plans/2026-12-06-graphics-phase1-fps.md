# Graphics update 1: FPS readout + automatic resolution — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show how much of each frame the game uses (so 120 FPS headroom is visible on a 60 Hz screen) and drop the
render resolution automatically on High and below when frames run late, before any visual upgrade.

**Architecture:** A pure controller (`src/core/dynres.js`, no THREE / DOM, tested in sim-test) decides the render
scale from frame intervals and work times. `src/render/perf.js` measures each frame (CPU time, GPU time through a WebGL
timer query when the browser has one), draws the optional FPS readout, and applies the scale to the renderer's pixel
ratio. Static map objects stop recomputing their matrices every frame.

**Tech Stack:** plain `<script>` JS, three.js r187 (WebGL2), jsc for `tools/sim-test.js`, headless Chrome via the
scratchpad `cdp.py` driver for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-06-graphics-upgrade-design.md` (Phase 1).

## Global Constraints

- One `dist/pickleball.html`, double-click, plain `<script>` tags only (no ES modules); new files are listed in `index.html`.
- `src/core/` files have no THREE or DOM dependency; `tools/sim-test.js` must stay all-pass (64 today).
- New settings are fields with defaults in `DEF` (`src/settings.js`); never rename `LS_KEY` / `PROG_KEY` or reshape saves.
- Dynamic resolution on High, Medium and Low only; **Ultra always stays full sharpness**. Floor ~0.7x (owner-approved calls).
- "Show FPS" lives in Settings -> Graphics, **off by default**, kept on this computer (like `quality`).
- 120 FPS = a High frame fits in ~8.3 ms; the readout shows an estimated "could run at" FPS.
- Medium / Low must still hold 60 FPS where they do today; High must not get slower than today.
- Don't undo the teammate's work (CleanShader pass, weather, replays, spectator walk, Wimbledon).
- Release: bump `src/version.js` from main's latest (2.19.0 -> 2.20.0), `WHATS_NEW` entry, CLAUDE.md section, change
  log entry, sim-test, `python3 tools/build.py`, copy to ~/Downloads, sizes, "No schema change, nothing to do in Supabase".

## Review Focus

1. **Window resize / fullscreen while scaled down:** the canvas and the post-processing targets must keep the scaled
   pixel ratio (main.js's resize handler only calls `renderer.setSize`). Test in Task 2.
2. **Hitches that aren't slowness** (loading a map, a hidden tab, the 0.1 s dt clamp, the walkout intro starting):
   a single long frame must not knock the resolution down. Test in Task 1.
3. **Changing Quality mid-match:** the scale resets to 1 and the new level's base pixel ratio is used; switching to
   Ultra while scaled restores full resolution at once. Test in Task 2.
4. **No GPU timer** (headless Chrome, Safari, some Macs): the readout says "CPU only", the controller still works from
   missed frames. Test in Task 2 (the headless run has no timer).
5. **Split-screen local play and the Customize / home preview:** split-screen renders without post and must still be
   scaled; the preview uses its own renderer and must never be scaled. Test in Task 2.

---

### Task 1: The resolution controller (pure, tested)

**Files:**
- Create: `src/core/dynres.js`
- Modify: `tools/sim-test.js` (file list line 7 + a new section at the end, before the totals line)
- Modify: `index.html` (add `<script src="src/core/dynres.js"></script>` after `src/core/packs.js`)

**Interfaces:**
- Produces:
  - `const DYNRES = {min:0.7, max:1, step:0.1, overHold:0.5, underHold:3, holdMax:24, miss:1.5, headroom:0.6, gpuOver:0.9, hitch:0.09, refreshMin:1/240, refreshMax:1/50}`
  - `dynresNew() -> {scale:1, refresh:1/60, overT:0, underT:0, hold:DYNRES.underHold, lastUp:-1, t:0}`
  - `dynresUpdate(st, f) -> boolean` (true when `st.scale` changed). `f = {dt, workMs, gpuMs}`: `dt` = seconds since the
    last frame, `workMs` = CPU ms spent on the frame, `gpuMs` = GPU ms or `null`.

Rules the tests pin (the implementer writes the body):
- Frames with `dt >= DYNRES.hitch` are ignored entirely (no timer change, no refresh change).
- `st.refresh` (the screen's frame interval) follows the shortest typical interval: moves quickly (rate ~0.2) toward a
  smaller `dt`, slowly (rate ~0.005) toward a larger one, and is clamped to `[refreshMin, refreshMax]` (no real screen
  is slower than 50 Hz, so a game stuck at 30 FPS keeps counting as slow instead of being mistaken for a 30 Hz screen).
- A frame is **over** if `dt > refresh * miss` or (`gpuMs != null` and `gpuMs > refresh * 1000 * gpuOver`).
- A frame is **under** (headroom) if `dt <= refresh * 1.2` and `max(workMs, gpuMs || 0) < refresh * 1000 * headroom`.
- `overT` accumulates `dt` while frames are over (reset to 0 by an under frame); at `overT >= overHold` the scale drops
  one `step` (not below `min`), `overT = underT = 0`. If that drop comes within `2 * hold` of the last raise, `hold`
  doubles (capped at `holdMax`) and `lastUp = -1` (only the first drop after a raise counts) — the raise was a mistake,
  wait longer next time.
- `underT` accumulates `dt` while frames are under (reset by an over frame); at `underT >= hold` the scale rises one
  step (not above `max`), `lastUp = t`, `underT = 0`.
- `scale` is rounded to 2 decimals after each change.

- [ ] **Step 1: Write the failing tests** (new section `// v2.20 dynamic resolution` in sim-test.js, a helper
  `run(st, seconds, dt, workMs, gpuMs)` feeding frames)

```js
{ // v2.20 automatic resolution (dynres.js)
  const run = (st, sec, dt, work, gpu) => { for (let t = 0; t < sec; t += dt) dynresUpdate(st, {dt, workMs:work, gpuMs:gpu ?? null}); return st; };
  let st = run(dynresNew(), 10, 1 / 60, 4);
  check('dynres: a light game at 60 Hz stays at full resolution', st.scale === 1);
  st = run(run(dynresNew(), 2, 1 / 60, 4), 0.6, 1 / 30, 20);
  check('dynres: missed frames lower the resolution one step', st.scale === 0.9, 'scale ' + st.scale);
  st = run(st, 20, 1 / 30, 20);
  check('dynres: never below the floor', st.scale === 0.7, 'scale ' + st.scale);
  st = run(st, 3.5, 1 / 60, 3);
  check('dynres: headroom raises it back one step', st.scale === 0.8, 'scale ' + st.scale);
  st = run(dynresNew(), 3, 1 / 120, 2);
  check('dynres: learns a 120 Hz screen', Math.abs(st.refresh - 1 / 120) < 0.1 / 120, (1 / st.refresh).toFixed(1) + ' Hz');
  run(st, 0.6, 1 / 60, 12);
  check('dynres: 60 FPS on a 120 Hz screen counts as slow', st.scale === 0.9, 'scale ' + st.scale);
  st = run(run(dynresNew(), 2, 1 / 60, 4), 2, 1 / 60, 4, 16);
  check('dynres: a GPU near its budget lowers it before frames are missed', st.scale < 1, 'scale ' + st.scale);
  st = run(dynresNew(), 2, 1 / 60, 4); dynresUpdate(st, {dt:0.1, workMs:90, gpuMs:null}); run(st, 0.4, 1 / 60, 4);
  check('dynres: one long hitch (loading, hidden tab) changes nothing', st.scale === 1 && Math.abs(st.refresh - 1 / 60) < 1e-3);
  st = run(run(dynresNew(), 1, 1 / 60, 4), 1, 1 / 30, 20); const h0 = st.hold;
  run(st, h0 + 0.2, 1 / 60, 3); const up = st.scale; run(st, 0.6, 1 / 30, 20);
  check('dynres: a raise that brings the misses back makes it wait longer next time', up === 0.9 && st.scale === 0.8 && st.hold === h0 * 2, 'hold ' + h0 + ' -> ' + st.hold);
}
```

- [ ] **Step 2: Run them to see them fail**

Run: `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tools/sim-test.js 2>&1 | tail -3`
Expected: an exception `Can't find variable: dynresNew` (or FAIL lines) — not "73 passed".

- [ ] **Step 3: Implement `DYNRES`, `dynresNew()`, `dynresUpdate(st, f)` in `src/core/dynres.js`** (header comment
  explaining the rules above; add `'dynres'` to sim-test's file list after `'packs'`; add the script tag to index.html).

- [ ] **Step 4: Run the tests**

Run: same jsc command. Expected: `73 passed, 0 failed` (64 + 9).

- [ ] **Step 5: Commit**

```bash
git add src/core/dynres.js tools/sim-test.js index.html
git commit -m "Graphics 1: automatic resolution controller + tests"
```

### Task 2: Frame measuring, the FPS readout, applying the scale

**Files:**
- Create: `src/render/perf.js` (script tag in index.html right after `src/render/debug.js`)
- Modify: `src/main.js` (the `loop` function, ~line 766: wrap the body), `src/ui/menu.js` (`applyGraphics` ~line 414,
  the Graphics rows ~line 334, `keepLocal` ~line 395), `src/settings.js` (`DEF`: `showFps:'off'`),
  `src/render/debug.js` (one extra line in the H panel), `index.html` (CSS for `#fpsMeter`)

**Interfaces:**
- Consumes: `dynresNew`, `dynresUpdate`, `DYNRES` (Task 1); `applyGraphics()`, `Post.apply()`, `renderer`, `app`.
- Produces:
  - `Perf = {scale:1, basePr:1, dyn, stats:{fps, cpuMs, gpuMs, could, scale}, gpu:bool}`
  - `perfBegin(now)` / `perfEnd()` — called by `loop` around every frame's work.
  - `perfSetScale(s)` — sets `Perf.scale` (forced to 1 on Ultra), `renderer.setPixelRatio(Perf.basePr * scale)`,
    `renderer.setSize(innerWidth, innerHeight)`, `Post.apply()`.
  - `perfReset()` — `Perf.dyn = dynresNew()`, scale 1 (called by `applyGraphics`).
  - `applyGraphics()` now stores `Perf.basePr = cfg.pr` and sets the pixel ratio through `perfSetScale(1)` (reset).

Behaviour:
- `loop(now)` becomes: `requestAnimationFrame(loop); perfBegin(now); loopFrame(now); perfEnd();` with the old body
  moved unchanged into `loopFrame(now)` (its `return`s keep working).
- CPU ms = `performance.now()` at perfEnd minus at perfBegin. GPU ms from `EXT_disjoint_timer_query_webgl2` (one query
  per frame, read back 1-3 frames later when `QUERY_RESULT_AVAILABLE`; drop results when `GPU_DISJOINT_EXT` is set;
  never more than 4 queries in flight). `Perf.gpu` false when the extension is missing.
- Stats are smoothed (~0.1 per frame). `could = 1000 / max(cpuMs, gpuMs || 0)`, shown capped at 999.
- `dynresUpdate` runs only while `app === 'game'` and the quality isn't Ultra; when it returns true, `perfSetScale(Perf.dyn.scale)`.
- Readout `#fpsMeter` (fixed, top-left under the super-strike bar area, small, `pointer-events:none`), visible in a
  match AND the menus when `S.showFps === 'on'`, updated 4x a second:
  `60 FPS · 4.2 ms · could run ~240` + ` · 80% res` when scaled + ` · CPU only` when `!Perf.gpu`.
- Settings -> Graphics: `row('Show FPS', setChips('showFps', OPTS.onoff), 'Frame rate, time per frame and how fast it could run on a faster screen')`.
  Quality note text gains: `High and below lower the resolution a little when frames run late`.
- `keepLocal` (backup restore) also keeps `showFps`. Settings sync: `showFps` stays local like `quality` (find where
  cloud.js skips `quality` and add it there).
- H debug panel gains a line: `gpu X ms · cpu Y ms · res Z% · calls N · tris M` (from `renderer.info.render`).
- main.js's resize listener: after `renderer.setSize`, nothing else needed if `perfSetScale` set the pixel ratio — verify.

- [ ] **Step 1: Write the browser check** `scratchpad/g1_perf.json` (cdp step script). It must, in order:
  boot to the menu; set `S.quality='high'; S.showFps='on'`; start `PB.startMatch('single', {map:'park'})`, skip the
  intro, AI on both sides; wait 3 s; then evaluate and return JSON with:
  - `meter`: `$('fpsMeter').textContent` (expect `/\d+ FPS · [\d.]+ ms · could run ~\d+/` and `CPU only` in headless)
  - `base`: `Perf.basePr`; after `perfSetScale(0.8)`: `pr: renderer.getPixelRatio()` (expect `base * 0.8`)
  - after `dispatchEvent(new Event('resize'))`: `prAfterResize` (expect still `base * 0.8`) and the composer's
    render-target width (`Post.composer.renderTarget1.width`, expect `round(innerWidth * base * 0.8)`)
  - `S.quality='ultra'; applyGraphics(); perfSetScale(0.8)` -> `prUltra` (expect `min(dpr, 2)`, unscaled)
  - `previewPr: pr.getPixelRatio()` (the Customize renderer, expect unchanged from boot)
  - `errs`: collected `error` events (expect `[]`)
  Then quit, start `PB.startMatch('local', {map:'beach'})` (split screen), `S.quality='high'; applyGraphics(); perfSetScale(0.7)`,
  wait 2 s, screenshot, return `errs` (expect `[]`).

- [ ] **Step 2: Build and run it to see it fail**

Run: `python3 tools/build.py && python3 $SP/cdp.py dist/pickleball.html $SP/g1_perf.json` (`$SP` = the scratchpad).
Expected: an error / `Perf is not defined`.

- [ ] **Step 3: Implement `src/render/perf.js` and the hooks listed above.**

- [ ] **Step 4: Build and run the check; read the screenshot**

Expected: every value as listed; split-screen screenshot shows both views, nothing broken. Also run sim-test: `73 passed`.

- [ ] **Step 5: Commit**

```bash
git add src/render/perf.js src/main.js src/ui/menu.js src/settings.js src/render/debug.js src/cloud.js index.html
git commit -m "Graphics 1: FPS readout, frame timing, automatic resolution on High and below"
```

### Task 3: Static map objects + baseline numbers

**Files:**
- Modify: `src/render/maps.js` (end of `buildMapWorld`)
- Create: `docs/superpowers/specs/2026-12-06-graphics-baseline.md`

**Interfaces:**
- Consumes: `Perf.stats`, `renderer.info` (Task 2).
- Produces: `mapFreezeStatic(grp)` in maps.js: every descendant of the map group that nothing moves gets
  `updateMatrixWorld(true)` then `matrixAutoUpdate = false`. Excluded: anything the game moves (find them with the
  check below; start from the known ones: birds' InstancedMesh, ocean, crowd, jumbotron / ad planes if transformed,
  weather objects (added later by weather.js, not inside the map group), anything under `Visual` / players / ball).

- [ ] **Step 1: Write the check** `scratchpad/g1_static.json`: for each map in `['stadium','rooftop','park','beach','gym','wimbledon']`:
  start a single match on it, AI vs AI, wait 1 s, record every map-group descendant's `matrixWorld.elements.join()`
  by uuid, wait 4 s, compare; return `{map, moved:[names of objects whose matrixWorld changed], calls, tris,
  geometries, textures, cpuMs}` with `calls`/`tris` from `renderer.info.render` after a frame.

- [ ] **Step 2: Run it on the current code (before the freeze)**

Expected: the `moved` lists name exactly the objects to exclude; the numbers are the baseline.

- [ ] **Step 3: Implement `mapFreezeStatic(grp)` with those exclusions; call it at the end of `buildMapWorld`.**

- [ ] **Step 4: Run the check again**

Expected: `moved` lists identical to Step 2 (frozen objects never needed to move), no errors; screenshots of each map
look as before (compare one frame per map, before / after).

- [ ] **Step 5: Write the baseline doc** — a table per map: draw calls, triangles, geometries, textures, headless CPU
  ms at High, plus an empty "Owner's Mac (could run at, High / Ultra)" column to fill from the owner's readout.

- [ ] **Step 6: Commit**

```bash
git add src/render/maps.js docs/superpowers/specs/2026-12-06-graphics-baseline.md
git commit -m "Graphics 1: static map objects skip per-frame matrix updates; baseline numbers"
```

### Task 4: Release v2.20.0

**Files:**
- Modify: `src/version.js` (`'2.20.0'`, build name `'FPS readout'`), `src/ui/whatsnew.js` (top entry), `CLAUDE.md`
  (a `## v2.20.0 (graphics update 1: FPS readout, automatic resolution)` section before `## Supabase (v1.6)`; test count
  64 -> 73), `changes/doggycheeks.md` (entry + "Don't undo: dynres / perf.js / mapFreezeStatic"), README.md only if it
  lists settings.

WHATS_NEW lines (players' words):
- `Settings -> Show FPS: see your frame rate, and how fast your computer could run the game on a faster screen.`
- `On High quality and below, the game now lowers the resolution a touch when it starts to stutter, then sharpens again. Ultra always stays full sharpness.`

- [ ] **Step 1:** `git pull --rebase origin main`, re-read `changes/kurschel30-debug.md` from the "Last read" entry,
  confirm main's version is still 2.19.0 (else bump past the latest).
- [ ] **Step 2:** Edit the files above. Run sim-test: `73 passed, 0 failed`.
- [ ] **Step 3:** `python3 tools/build.py`, copy `dist/pickleball.html` + `dist/pickleball-project.zip` to `~/Downloads`,
  note both sizes. Re-run `g1_perf.json` on the final build.
- [ ] **Step 4:** Leak check on the staged diff (the grep in CLAUDE.md's routine), commit
  `v2.20.0: graphics update 1 - FPS readout, automatic resolution`, push, `gh pr ready 40`.
- [ ] **Step 5:** Ask the owner to merge; ask them to turn on Show FPS on their Mac and read the "could run" number on
  High and Ultra at the park map (fills the baseline doc's owner column).
