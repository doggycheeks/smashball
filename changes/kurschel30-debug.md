# Change log: kurschel30-debug
Last read: doggycheeks.md up to 2026-12-01 · v2.2 work in progress (branch doggycheeks/v2.2-features, 2/4)

## 2026-12-01 · v2.1.1 · (this commit, on main; also on doggycheeks/v2.2-features)
What: hit registration (early presses while running to the ball no longer whiff), kitchen / dive scoring (no more
planned volleys on the return or from the kitchen, volley dives stop at the kitchen line, dives can't run into the
ball), relaxed menu stance with paddle keep-ups, rebuilt bucket hat (no hole, real bucket shape) and baseball cap
(brim attached to the crown), shorter chin.
Why: the owner's teammate reported missed hits, points given to the wrong side after kitchen dives, the crossed arms in
the menu, the chin and the hat gaps.
Files: src/core/{swing,sim,ai}.js, src/ui/menu.js, tools/sim-test.js (+2 tests), blender/{bucket_hat,chin_fix}.py,
blender/build_character.py, tools/patch_athlete_glb.py, assets/models/athlete.glb
Don't undo: `opts.proj` / `projBody` (measured 8-16% whiffs -> ~1% on early presses); the +5 cost on illegal contacts;
`diveClear`; the patched athlete.glb (re-export from Blender keeps the same hats + chin via the shared modules).
