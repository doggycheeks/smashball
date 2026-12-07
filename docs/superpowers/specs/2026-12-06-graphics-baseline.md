# Graphics baseline (before the visual upgrades)

Measured 2026-12-06 on v2.20.0 code before any look changes (graphics update 1), High quality, single match, AI vs AI,
4 s into the rally, clear weather. Draw calls / triangles are for the WHOLE frame (scene + shadow pass + post passes:
`Perf.frameInfo`, counted since v2.20; three.js's own counter resets on every pass and read 1). Headless Chrome renders
on the CPU (SwiftShader), so its "GPU ms" says nothing about a real graphics card; the owner's column is the real one.

| Map | Map objects | Draw calls | Triangles | Headless CPU ms | Owner's Mac: could run at (High / Ultra) |
|---|---|---|---|---|---|
| Stadium   | 59 | 197 | 1,161,532 | 2.1 | |
| Rooftop   | 36 | 175 |   451,810 | 1.9 | |
| Park      | 38 | 181 | 1,597,312 | 1.6 | ~75 (steady 60 on its 60 Hz screen) / 30, on v2.23.0 |
| Beach     | 71 | 224 |   482,832 | 2.1 | |
| Gym       | 38 | 177 |   437,810 | 2.0 | |
| Wimbledon | 40 | 168 | 1,444,894 | 2.0 | |

## What the numbers say
- **Owner, after update 4 (v2.23.0):** Park on High runs a smooth 60 and "could run 75"; Ultra ran 30 with no difference
  the owner could see, so Ultra was removed in v2.23.1. 120 FPS on High isn't reached on the heaviest map (Park): the
  triangle count below is the place to win it back if it's ever needed.
- **CPU is not the problem** (~2 ms a frame, a quarter of a 120 FPS frame). The plan's "static map objects skip matrix
  updates" step was dropped: a map is only 36-71 objects, so it would save microseconds.
- **Triangles are the thing to watch.** Park (1.6 M), Wimbledon (1.4 M) and Stadium (1.2 M) draw 2.5-3.5x more than the
  others; the shadow pass draws the shadow-casting part again. Candidates for later updates: the park's trees, the
  crowds, lower-detail shapes far from the camera, and fewer shadow casters outside the court.
- **Draw calls** (~170-225) are fine for WebGL at 120 FPS on a decent GPU, but every new prop adds some: instance or
  merge repeated props in the map updates.
- **GPU memory:** each match leaves 36 tiny (12x12) skeleton bone textures behind (~80 KB a match: the rigs' skeletons
  aren't disposed). Harmless; fix it when the rig code is next touched (`skeleton.dispose()` when a rig is removed).
  Map textures stay cached per map on purpose (going back to a map is instant).
