# Notes for Claude Code

See README.md for the layout, the build and the tests. This file covers what README doesn't: the owner's rules and the
work in progress.

## Working together: two people, two Claudes (READ THIS FIRST, every session)
Two people work on this repo, each with their own Claude (Claude accounts are personal: never share one). The repo
on GitHub is the only shared place, so every Claude keeps a change log the other one reads:
- **Your log:** `changes/<your GitHub username>.md` (find it with `gh api user -q .login` or `git config user.name`;
  if the file doesn't exist yet, create it from `changes/README.md`). One log per person, so the logs never conflict.
- **Before you change anything:** `git pull --rebase`, then read every OTHER file in `changes/` from the entry your
  log's "Last read" line points at, up to the newest. Update your "Last read" line when done.
- **Never undo another person's change** listed in their log (a fix, a tuning value, a rule, a feature, a file
  layout) unless your user explicitly asks for exactly that. If your task conflicts with one, stop and ask your user
  first. If you're unsure whether something was deliberate, check `git log -p` / `git blame` and their log.
- **After every change you make:** add an entry at the top of your log: date, version, commit, what changed and why,
  the files, and a "Don't undo" line for anything another Claude might be tempted to change back.
- **Before you push:** `git pull --rebase` again, re-run `tools/sim-test.js`, bump `src/version.js` from the LATEST
  version on main (never reuse a number), push.
- **Start of every session:** run `tools/team-status.sh`. It lists open pull requests (a DRAFT = the other person is
  working on it right now), branches, commits you don't have yet, and each log's "Working on:" line. Don't start on
  something the other person is working on: tell your user and ask.
- **Say what you're working on, as soon as you start** (this is how the other Claude can tell you're busy):
  - Big or multi-file work (a new feature, a refactor, anything touching src/core/ or many files): a branch + pull
    request. `git checkout -b <your-username>/<short-topic>`, commit, `git push -u origin HEAD`, then open it as a
    DRAFT right away: `gh pr create --draft --title "<topic>" --body "<what / why>"`. Keep pushing to the branch.
    When it's done: `git pull --rebase origin main` on the branch (fix conflicts by keeping BOTH people's changes
    unless your user decides otherwise), re-run the tests, `gh pr ready`, and tell your user it's ready. Merge with
    `gh pr merge --squash --delete-branch` only when your user says so (ideally after the other person had a look),
    then `git checkout main && git pull`.
  - Small fixes (one or two files, a few lines): straight to main is fine (pull first), but add a `Working on: ...`
    line at the top of your log and push it before you start; remove it (and add the finished entry) when done.
- **Never** force-push main, rewrite its history, or delete the other person's branches.
- Shared files both Claudes rely on: this CLAUDE.md (keep its sections current), README.md, `changes/`.
- **The game online:** https://dink-pickelball.onrender.com (Render static site, redeploys on every push to main; since
  v2.15.2 - the old pickleball-3d-bkv1.onrender.com got blocked; NOT pickleball-3d.onrender.com, that's someone else's). Match server: wss://pickleball-3d-server.onrender.com
  (`GAME_SERVER` in src/net.js). Render's dashboard belongs to the repo owner; deploy results show next to each commit
  on GitHub. If a push breaks the site, fix forward with a new commit.

## Owner's delivery rules
- The deliverable is ONE file, `dist/pickleball.html`. Its name never changes. It must work by double-click (no server),
  with everything inline. There is no size cap: going over 50 MB is fine (owner, Nov 2026).
- Bump `src/version.js` on every delivered update. The version shows in the menu.
- Every delivered update also gets an entry at the top of `WHATS_NEW` in `src/ui/whatsnew.js` (same version, a few short
  lines written for players): players see it once when they first load the new version (v2.4.1).
- Every delivered update must say whether `supabase/schema.sql` changed: either "no schema change, nothing to do in
  Supabase", or "re-run supabase/schema.sql in the SQL editor" (plus any other dashboard step). The owner asked to always be told.
- After each update, run `python3 tools/build.py` and report the size of `pickleball.html` and `pickleball-project.zip`.
- Plain `<script>` tags only, no ES modules. The game must not break gameplay or customization.
- Players' progress must survive every update: never rename `LS_KEY` ('pb3d-settings') / `PROG_KEY` ('pb3d-progress')
  or the IndexedDB 'pb3d' store, never reset or reshape `S.prof` / `S.career` (add new fields with defaults; old saves
  load through `Object.assign` over `DEF`). `PROG_KEY` is a second copy of prof + career that wins if the main save comes
  back behind; signed-in players also sync through their account (further-along record wins); Settings -> Progress has a
  backup file download / restore (v2.2.2).
- Aim for 60 FPS. Graphics quality has three levels: Low, Medium and High (Ultra was removed in v2.23.1, owner: it ran
  at half High's frame rate - 30 vs 60 on Park - with no visible difference. Don't bring it back unless it looks clearly better).
- If a requirement is unclear, ask in a list of questions instead of guessing.
- The project was built in six parts: (1) hits and physics, (2) Blender models, (3) animations and effects, (4) UI,
  (5) five maps, (6) audio. All six are done (v0.8.0), plus the tutorial, power/curve shots, smaller athletes
  (`BODY_S`), animation fixes and photoreal Poly Haven skies, trees and ground textures.

## Services and the owner's preferences for them
- Connected in Claude Code: **Supabase** (the claude.ai connector, project `bzpugqbtftdnrxbgesjk`), **GitHub** (the `gh`
  CLI at `~/.local/bin/gh`, browser login; the GitHub plugin's MCP server isn't set up), **Cloudflare** (plugin, signed
  in; the account is empty so far), **Blender** (MCP, needs Blender open; headless Blender for batch builds).
- The owner prefers hands-off: do the setup and the work yourself (fetch assets, run builds, configure services) rather
  than handing over steps, and only ask for what needs them (logins in a browser, payments, choices).
- Ask first before anything that costs money (domains, paid plans, paid generators such as Meshy) or changes a live
  service (the Supabase database / auth settings, DNS, deployed Workers / Pages, making repos public). Show what will
  run, dry-run where possible, then verify afterwards. Stay on free plans unless the owner decides otherwise.
- Keep personal details out of everything committed: the GitHub repo `doggycheeks/smashball` is PUBLIC. No names,
  emails, account names or home-folder paths in files, commit messages or history; commits use the GitHub no-reply
  address. Never commit secret keys (the Supabase publishable key is fine).
- GitHub: push every MAJOR update when it's delivered (gameplay, online play, physics / AI, new features, fixes for
  bugs the owner reported, Supabase / schema changes, build or tooling changes). Leave out cosmetic-only updates (looks,
  colours, models, UI polish, wording) unless the owner asks to push them. One commit per delivered update, message
  starting with the version (e.g. "v1.8.7: ...").
- Plan (Nov 30 2026, nothing bought yet): the owner is thinking of buying a .com domain (Cloudflare) to make hosting
  online play easier. Options to bring up when it happens: the game file on Cloudflare Pages at that domain (free),
  and, if the Supabase relay's free quota (~18 h of relayed matches a month) gets tight, a Cloudflare Worker /
  Durable Object relay for matches. The owner buys the domain in the Cloudflare dashboard (payment is theirs).

## Characters (v1.0)
- Stylized-sporty body in `blender/build_character.py` (same skeleton): V-taper torso, shaped limbs, real fingers
  (right hand wraps the handle, left relaxed), face with eyelids, iris + pupil + catch-light, brows, lips (`Lips`
  material, tinted from the skin at runtime). Hair styles have volume/fringe/clumps (`hair_style`).
- Clothing trims use `TrimTop` / `TrimBottom` (runtime: `trimColor()` contrasts with the shirt / shorts colour) and
  `Shirt_stripe` (= shirt colour). New items: `Polo`, `Dress`, `Shoes_runner` (sneakers are lofted, `sneaker()`),
  `Sleeve`, `KneeSleeves`. Full rebuild: `Blender --background --factory-startup --python blender/build_character.py -- --no-preview` (~3 s).

- v1.1: every garment is one connected piece (hem tubes and collars/hoods are welded on: `tube_hem`, `collar_from_neck`;
  the build prints `N piece(s)` per object - only left/right pairs like socks should show 2). Keep the top torso rows
  narrow: wider ones made the Skin modifier drop the shoulder junction, splitting the arms (and every sleeve) off.
- Grip: shake-hands grip, the `grip.R` bone runs 40 deg from forward toward the forearm; the fist sits at
  `GRIP_AT` (0.7) of the handle from the face. The game reads the handle axis from the bone (`gripCorr`).
- Paddles (`build_equipment.py`): carbon-twill face, accent decals (`PaddleAccent`, tinted at runtime), throat loft,
  ridged overgrip. Net (`build_court.py`): one alpha-textured surface (`NetCord`, blended, no shadow), side bands.

- v1.3 garments: `clean_hems` mode 't' only snaps vertices already within 0.16 of the hem (it used to drag the shorts'
  waistband down at the hips). Shorts hem at 52% of the thigh. Necklines are cut higher (neck z < 1.54) and relaxed
  by `smooth_neckline`; tee / long sleeve / sweater get a rib collar via `collar_from_neck(..., mat=)`. Tank / jersey
  armholes start at |x| 0.165 so the straps are several faces wide (1-face straps collapsed under `smooth_boundary`).
  Rendering athlete.blend in Blender: zero the shape keys first (all body morphs are saved at 1.0).

## Animation (v1.2)
- Clips are baked per frame in `pb_anims.py` (monotone cubic between the authored poses, exact hemisphere-continuous
  quaternions, LINEAR keys) with an FK anti-clipping pass (`clear_torso`: arms pushed out of the chest, eased).
- Runtime arm IK (`AthleteRig.armIK`): bone roll from the elbow bend plane, elbow chosen on its circle (torso
  avoidance, pole, continuity via parallel transport, low wrist twist), arm direction rate-limited (~1150 deg/s),
  forearm takes half the wrist twist (rate-limited). Lunge toward an out-of-reach paddle is a critically damped
  spring; reach lean is a smoothed rotation vector; the drawn paddle turns at most ~1700 deg/s. `blendPose` slerps
  and arcs around the body (visual only - hits use `pathPose`). Ready paddle height per style: `BODY_STYLES.*.readyY`.

## Arena colliders (v1.3)
- `mapColliders()` (maps.js) splits each solid map mesh into connected pieces -> one AABB each, handed to
  `setArenaColliders()` (physics.js). `arenaSweep` is swept per substep (grid broadphase), WALL_E 0.42. A `wall`
  event = out on the fly (no bounce yet) or a won point (after a good bounce). Skip list: `COLLIDE_SKIP`.

## v1.4
- AI (`ai.js`): the plan is committed once the swing is < 0.15 s away (re-planning kept sliding the swing time and
  the AI never swung); `aiSwing()` swings at the AI's own planned point (the human helper re-picked an out-of-reach
  point); reach time includes acceleration; the per-shot whiff roll resets every rally (shot numbers restart);
  `DIFF.*.lunge` = how far past REACH it stretches; it plays each rally either at the kitchen line or the baseline.
  Diagnose with a bot-vs-AI harness on the core files (classify AI-lost points), not just `tools/sim-test.js`.
- Music: `music_main` (Sunny Serve) + `music_drive` (Rally Drive, `make_audio.music_drive`, own RNG, level-matched
  to -17.5 dB RMS). New audio files must also be listed in `assets/maps.json` "core" or they are never loaded.
  Setting `musicTrack` auto|1|2 (auto: menu = 1, match = 2, crossfade in `audioMusicTrack`).
- Stadium props: Poly Haven models processed by `blender/import_props.py` into `blender/polyhaven/props.blend`
  (source downloads are not kept: re-fetch the 1k glTFs and set `PB_PROP_SRC`), placed by
  `build_maps.stadium_props()`; the game instances `^PH(Tree|Prop)` meshes. The bench model's seat faces +Y.

## Kitchen battles (v1.5)
- Quick-time volleys (`sim.js`: `BATTLE`, `Battle`, `battleShot`, `battleAim`). Any volley hit within `BATTLE.zone` of
  the kitchen line (not overheads, not in the tutorial) starts / continues a battle: the shot is re-aimed at the other
  player's hip and its arrival time follows `battleArrive(level)` (0.55 s -> 0.38 s). `battleAim` tries several
  landing depths because a fast ball from below net height can only clear the net if it lands deep.
- (v2.3: players' grades are now forgiving, PERFECT <= 130 ms / GOOD <= 280 ms, and there is no ring.) Grade = the press timing (`sw.pressErr`): PERFECT <= 45 ms -> level + 1, GOOD <= 100 ms -> same, else a pop-up that
  ends the battle. The AI's grade is set in `aiUpdate` (`DIFF.*.battle` crack point, `battlePerfect`).
- (Removed in v2.3.) HUD: `hudBattle()` drew the shrinking ring from the timing-meter prediction; the target ring is the ball's own
  projected size (+10 px), so the closing ring lands on the ball at the moment to swing (smoothed like the meter).
  (Removed in v2.24.1, no slow motion at all.) A battle ball coming at a local player ran at `BATTLE_SLOW` (0.5, main.js) until just after the swing moment, in
  offline modes, whatever the focus setting (windows: Perfect ~±90 ms, Good ~±200 ms real time). The host sends `Battle` (+ `Match.lastHitter`) in each snapshot (`bt`), so the guest gets the ring.
- (Removed in v2.24.1 with the focus slow motion.) Focus slow-mo movement boost (v1.5.1): `Sim.inputs[i].boost = focus^-0.6`
  (set in main.js), applied to human speed + acceleration in `driveHuman`. sim.js still reads `inp.boost || 1`; nothing sets it now.

## v1.5.5
- Kitchen battles need BOTH players within `BATTLE.zone` (kitchen + 1.0 m). v1.5.6: any shot starts one (dinks after the
  bounce too, not only volleys); the AI's grade is set for the opening shot as well (it used to pop up); a `battle` event
  shows the KITCHEN BATTLE! banner (forwarded to the online guest).
- Magnet auto-move records how far it slid you (`Assist[side].disp`, only the magnet's share) and walks it back after
  the follow-through (cancelled by movement keys / the next incoming ball).
- Backhands: no grip spin. `AthleteRig.update` turns the hitbox TARGET frame half a turn about the handle
  (`flipAboutTip`; the paddle is symmetric) and `gripRot` stays 0, so hand and paddle roll over together. The drawn
  paddle turn limit is 24 rad/s (keeps it within ~3 deg of the hitbox at contact; 20 drifted 11-18 deg). A wrist-rate
  cap was tried and rejected (paddle 60 deg off at contact). Note: the hand bone's local Y is NOT along the hand.
- Maps: `S.map` 'random' (default; one-time migration `mapRandomV155`) picks a different map each match in startMatch.
- Audio: ambience noise beds muted / low-passed (no static); music bus louder (0.9, x0.7 in a match).

## v1.5.7
- AI reaction delay: on each new incoming shot the AI keeps its previous goal for `DIFF.*.react` (+-30 ms; easy 0.32,
  medium 0.26, hard 0.21 s) before reading the ball and planning (`AIState.reactAt`, `AIState.lastGoal`). The reach
  check in `aiPlan` only keeps a 0.05 s settle margin since the delay has already passed.

## v1.5.8
- Online: short 6-character codes through the free public PeerJS broker (`0.peerjs.com`, raw WebSocket protocol in
  net.js: `netHostShort` / `netJoinShort`; host id `pb3d-<CODE>`, the GUEST creates the data channels + offer). The
  broker rejects fake SDP: always send a real offer. The broker socket closes once the peer link opens. The old
  serverless two-code flow is still there under "Can't connect?" (`netHost` / `netJoin`). Test with two tabs
  (headless: only one tab gets animation frames, so the host loop / snapshots don't run in the background tab).
- Court lines: paint 0xd9d9d3 x (0.86 + 0.1 r) and matte (roughness >= 0.9 on line pixels) - no bloom halos.

## Online through Supabase (v1.8.7)
- The match link tries the direct WebRTC connection for `NET_P2P_WAIT` (7 s); if it can't (strict routers, hotspots,
  carrier NAT: the old "found <name> -> connecting -> back to searching"), both players join a private Realtime
  channel `pb3d-m-<key>` (quick match: the two lobby ids sorted; friend code: 'c' + code) and the match runs over
  broadcasts (`netRelayStart`, fake `Net.ch.ctrl/state` with `send`). `Net.via` = 'p2p' | 'relay'.
- Relay budget (free plan: 100 Realtime msgs/s per project, 2 M/month): state messages every `netEvery()` = 8 ticks
  (15 Hz each way, ~31 msgs/s per match), pings every 2 s; the ball is Hermite-interpolated between snapshots.
- v1.8.8 smoothness: the guest's render delay `netInterp()` adapts to arrival jitter (`Net.jit`, 0.15-0.35 s on the
  relay); `netHostNow()` is a steady clock (real rate, pulled 5% toward the raw estimate, snaps if > 0.4 s off) - the
  raw estimate jumped with every uneven arrival. On the host the remote player is no longer snapped to each `in`
  message: its reported position is extrapolated by its velocity (`inp.posT`) and eased toward (k 18/s, snap > 1.5 m)
  in `Sim.step`. Measure with a sampler on `bodyAt(player, Sim.t)` (the drawn position; on the guest `pos` is the
  next snapshot): speed-change / speed "roughness" went 1.99 -> 0.10 (host view), 0.26 -> 0.08 (guest view).
- Disconnects on the relay = silence (8 s, or 3 s once presence says the partner left). Presence alone is NOT trusted:
  in tests Supabase dropped a still-connected host from the channel's presence after ~30 s. Page freezes (loading the
  match) are not counted as silence. A data channel closing only counts once the match link is open (the partner
  abandoning the direct attempt closes them too).
- Test: localStorage `pb3dForceRelay` = '1' skips the direct link; two headless Chrome instances (scratchpad cdp.py
  with PORT=9333 / 9334) can play a quick match or a friend code against the real project.

## v1.8.9 (dives + online lag compensation)
- Dives (humans only; the AI keeps its `DIFF.*.lunge`): `chooseContact(..., {dive:true})` treats a point more than
  `REACH + DIVE.minGain` away as a dive if `canDiveTo` (<= `diveReach()` = REACH + DIVE.reach x BODY_W, ~2.2 m realistic /
  1.8 m arcade; low enough; 1.5 x distance <= DIVE.speed x time left; a volley dive may not slide into the kitchen).
  In-reach points always cost less. `makeDive` / `diveAt` (swing.js) = the body's path (push-off -> contact at top
  speed -> slide -> down `DIVE.down` -> up `DIVE.up`); `a.dive` drives the athlete in `diveStep` (no steering, no
  swings). The ideal press for a dive is `DIVE.tc` (0.3 s) before contact (the v2.2 meter showed it; gone since v2.3).
  A diving hit keeps `DIVE.power` (0.6) of its power, more scatter, no power drive, and a dive in a kitchen battle
  is a pop-up. Clips `dive` / `dive_l` (pb_anims.py, contact 0.3, landed 0.55, down to 1.0, up at 1.5); the pelvis
  height is fitted per frame from the evaluated Body + Shoes mesh (`Animator.clip(ground=)`, `fit_ground`). The rig
  maps the dive timeline onto the clip, yaws the root so the diving side faces the dive, lets the paddle follow the
  hand after the stroke, and lifts the root if a joint (+ `DIVE_FLESH`) would go under the court. Check clips with
  a contact sheet: scratchpad `divecheck.py` (EXPORT=1 re-authors on athlete.blend and exports athlete.glb).
- Swing presses: only ignored while a stroke is live (tw .. tEnd + grace) or right after a hit. The old 0.42 s
  cooldown after ANY press swallowed a well-timed press that followed an early one.
- Online lag compensation (host): the guest sends `lag` (render delay + half ping) in its `in` messages ->
  `Sim.remoteLag`. The host keeps 0.6 s of ball / Match / Battle history (`Hist`, `histPush`); a guest swing stamped
  in the past is planned at that moment and the ball is re-simulated to now (`remoteSwing`; only events from the
  guest's hit on are re-emitted). A rally end the guest could still prevent waits `Sim.remoteLag` (`Match.pend`,
  `endRally` -> `endRallyNow`). Before this the host took the guest's press time but the CURRENT ball, so the paddle
  arrived one lag early: over the relay a PERFECT press hit 1 ball in 12 (bot test); now 40/40 (relay and P2P).
  Test bots: scratchpad `perfect.json` (presses when its own meter says 0, keyboard aim). Quick match only pairs the
  same version, so leave ~2 min between two-instance runs or stale lobby entries steal the pairing.

## v1.9.0 (AI dives, turn and run, strokes on the run)
- AI dives: `aiSwing` dives (same `canDiveTo` / `makeDive` / weaker hit as players) for a ball past its lunge, with
  chance `DIFF.*.dive` (0.35 / 0.65 / 0.9); a plan that can't get there in time swings `DIVE.tc` early (`aiPlan`).
  `simTick` runs `diveStep` for a diving AI. sim-test checks the AI dives in real matches.
- `emit('swing', ...)` now carries the stroke as `stroke:` (it passed `type:`, which overwrote the event type, so
  swing events never had type 'swing'; nothing listened for them).
- Turn and run (rig only, judged from movement so it's the same for local / online / AI): sideways speed > 1.8 m/s,
  sideways-dominant, a ball coming at this athlete, sustained > 1.0 s -> `turn_r`/`turn_l` (0.32 s envelope) into
  `side_run`/`side_run_l` (run cycle with the hips turned 82 deg, chest / head back toward the net; the root yaws up to
  ~35 deg more to follow a diagonal). Stopping / reversing plays `plant_r`/`plant_l` (0.42 s). Shorter moves keep
  shuffle / crossover. State: `st.srT`, `st.srOn`, `st.wSR`, `st.turnT`, `st.plantT`.
- Strokes on the run: a forehand / backhand / lunge started while running sideways in the stroke's direction
  (> 2 m/s or turned) plays `run_fh` / `run_bh` (contact 0.27, legs striding; full body, no '#up' layering), hit or miss.
- All new clips in pb_anims.py (after the dives); check with the contact-sheet script (CLIPS=..., TIMES=...).

## v2.0 (doubles, career, ranked, new menus)
- Doubles: `simInit(cfg, [looks], [ctrl])` with 4 players: 0 = you / P1, 1 = opponent, 2 = your partner (P2 locally),
  3 = second opponent (`a.idx`; `a.side` = team). Everything per player is indexed by idx (`Sim.inputs`, `Sim.ctrl`,
  `Assist`, `Walkback`, AI state `aiS(a)`); `Match.server` is a SIDE, `Match.serverIdx` the player, `Match.serverNum`
  1/2, `Match.courtR[side]` who's in that team's right court (rules.js header has the rotation). `teamTaker(side)`
  decides once per shot which teammate takes the ball (AI partners and your auto-move obey it; the meter only shows
  for your balls). The AI module works for either side (`ownSign`). `oppOf(a)` = the deeper opponent.
- UI keyed by LOCAL SLOT k: `localSides()` = `Game.local` (player indices: [0], local [0,1] / doubles [0,2], guest [1]);
  meter k, KEYMAP[k], aim ring k, `swingPressed(k)`. `views()` lists ks / idxs (local doubles: one shared camera,
  which frames the whole team). Events `hit` / `swing` carry `idx`. Swing events use `stroke:` (not `type:`).
- Best of 3: `cfg.bestOf`, `Match.games`, `Match.nextGame` -> `gameStart` event; the other team serves first.
- Difficulty ids easy / medium / hard / legend are shown as Rookie / Amateur / Pro / Legend (`DIFF.legend`).
- Menus (index.html): home `.bigMenu` (Play / Multiplayer / Practice / Customize / Settings / Statistics), `sPlay`
  (Quick match / Ranked / Career), `sQuick` (segmented `[data-seg]` pickers: format, diff, venue, bestOf), `sMulti`,
  `sLocal`, `sPractice`, `sCareer`. Fonts: Barlow + Barlow Condensed inline (`src/fonts.js`, from tools/make_fonts.py).
  Profile card top right (`#profCard`, src/ui/profile.js): XP -> level (`levelOf`), rating 2.00-8.00 (Elo-style,
  ranked + career only, `AI_RATING` per level), avatar emoji + colour. Results card shows XP / rating / career.
- Career (src/ui/career.js): `TOURS` (5 tours x 3 matches, named rivals, doubles tour, best-of-3 finals); progress in
  `S.career` (done 'tour:match', trophies); rewards = extra swatches in Customize (`careerColors`). A loss replays
  the match. S.prof / S.career sync with the account; on sign-in the further-along record wins (cloud.js).
- Ranked = online quick match in its own lobby mode (`MM.mode`, presence `m`); hello carries `rating`
  (`Net.peerRating`); `Net.ranked` / `Game.kind` ('casual' | 'ranked' | 'career' | 'local' | ...).
- Hit sound: `paddle_hit` in make_audio.py is a 'thock' (hollow tock ~545 Hz with a pitch drop, woodblock overtones,
  180 Hz thump, soft attack). `make_audio.py --hits` regenerates only the hit WAVs.
- Schema v2.0: matches.format + 'legend' allowed (schema.sql); cloudRecordMatch retries the old way if a database
  doesn't have it yet. Applied to the live project Nov 30 2026 as migration `v2_doubles_legend` (verified).

## v2.1 (match server on Render, forgot password, online needs an account)
- Match server: `server/relay.py` (Python + websockets, Render free web service `pickleball-3d-server` in render.yaml).
  It only passes messages between the two players of a room (`/room?k=<key>`, `{"_srv":"open"|"left"|"wait"}`), no
  game logic, no data. Client: `GAME_SERVER` (src/net.js; localStorage `pb3dServer` overrides, e.g.
  ws://127.0.0.1:8787 for local tests), `netServerTry(key, ms)`, `Net.via = 'server'` (30 Hz, interp 0.09-0.25 s).
  Quick match: the offerer broadcasts 'srv' in the lobby and both join room 's' + sorted ids within ~4 s (the lobby
  tells the two players about their pairing seconds apart, so the broadcast, not presence, syncs them); if it doesn't
  open, the old routes run (direct link, then Supabase). Friend codes: the host waits in room 'c' + code
  (`netServerHost`), the guest tries it first. `netServerWake()` pings /health when Play / Multiplayer opens.
  Local test: `python3 -m venv v && v/bin/pip install -r server/requirements.txt && PORT=8787 v/bin/python server/relay.py`.
- Online play needs an account (`needAccount()` in main.js; local and vs-AI play don't). The leaderboard is on the
  Multiplayer screen (`renderMultiBoard`), no longer a Statistics tab.
- Forgot password (cloud.js `cloudResetSend` / `cloudResetCode` / `cloudSetPassword`, `renderResetForm`): the email's
  6-digit code works anywhere (needs `{{ .Token }}` in Supabase's "Reset password" email template); its link works on
  the website (detectSessionInUrl on http(s) -> PASSWORD_RECOVERY -> new-password form; needs the site in Supabase's
  URL configuration).
- v2.15.1: the reset link always redirects to the website (`SITE_URL` in cloud.js) unless the game itself runs on a real
  http(s) host. The project's Site URL was still Supabase's default http://localhost:3000, so the link "wouldn't open".
  Supabase only honours redirectTo if it's listed in Authentication -> URL Configuration -> Redirect URLs.
  v2.15.2: the site moved to https://dink-pickelball.onrender.com/ (`SITE_URL`); if it moves again, change SITE_URL,
  README, the line at the top of this file, and Supabase's Site URL + Redirect URLs.

## v2.1.1 (hit registration, kitchen dives, menu pose, hats, chin)
- Hit registration: `chooseContact` (human swings) measures reach from where the athlete WILL stand when the ball
  arrives (`opts.proj` = `projBody(a)` in sim.js: toward the auto-move spot, else along the current velocity, until
  just before contact). An early press while still running found nothing "in reach", fell back to the default stroke
  timing and swung at air: 8-16% of presses made 0.5-0.65 s early whiffed, now ~1%.
- Illegal contacts: a human press never plans a contact that is itself a fault when a legal one exists
  (`opts.rules.mustBounce`: no volley on the serve / return; no volley while standing in the kitchen) - a press on the
  return used to plan a volley (often a dive) and give the point away. Volley dives stop at the kitchen line
  (`makeDive(..., volley)`), `canDiveTo` only checks where the body is at contact, and `diveClear()` rejects a dive whose
  body would fly into the ball before the paddle (that lost the point as a BODY HIT). Same rules for the AI's dives.
- Menu preview: idle stance (`state:'menu'`, paddle simply in the hand) + the ball doing keep-ups on the paddle face.
  The match-ready crouch's arm IK crossed both arms over the chest out of a rally.
- Head: `blender/bucket_hat.py` (pure numpy, used by build_character.py AND `tools/patch_athlete_glb.py`) builds the
  bucket hat (one watertight piece, sloped brim attached at the band) and the baseball cap (brim starts on the crown's
  edge; the 'backcap' is the same mesh turned round at runtime). `blender/chin_fix.py` shortens the chin. The committed
  athlete.glb was patched with `python3 tools/patch_athlete_glb.py` (no Blender / Mixamo FBX needed; it records what it
  applied in asset.extras.patched, so it never applies twice). A full Blender rebuild applies the same three changes.

## v2.2 (charge hits, 2v2 lobbies, signature moves, personalities, custom models)
- Hitting is hold-to-charge (main.js `Charge[k]`, `chargeStart` / `chargeRelease`): the RELEASE is the swing, so the
  player times it; the bar under the player fills over `CHARGE_T` (0.7 s) and `mods.charge` scales the power
  (0.28 + 0.72 x charge). Humans get a forgiving timing window (`qT` 0.22, power 0.16; PERFECT <= 50 ms, GOOD <= 110 ms).
  Serves fill a side bar over `SERVE_FILL` (1.2 s); the green `SERVE_ZONE` [0.55, 0.7] (swing.js) is a perfect serve,
  past it full power (v2.8.3: it used to be "overcharged", wild and long - ~45% of full-bar serves went out; owner: a
  full bar is full power, normal accuracy; sim-test checks it lands in like the green zone). (The timing meter that v2.2 kept as an option was removed in v2.3.)
- Online lobbies for up to 4 (src/lobby.js): the match server's `/lobby?k=CODE[&host=1]` is a star (host -> all guests,
  guest -> host prefixed `id|`, `_srv` hello / join / leave / left). Seats 0..3 (idx 0, 2 = team 0); empty seats are
  CPUs; `lobbyStart` builds cfg / looks / names / ctrl and calls `startMatch('host', {cfg, lobby})`. Every remote
  player has its own lag (`Sim.lagOf[idx]`); `guestFrame` works for any `Net.myIdx`. `lobbyOpen` retries ~75 s while
  the free Render server wakes up.
- Signature moves (`SIGS` in constants.js: super, freeze, feather, thunder, moon, banana; chosen in Customize ->
  Signature): meter `a.sig` fills from PERFECT / GOOD hits and won points (`SIG_GAIN`, AI `DIFF.*.sigGain`); a full
  meter is armed with F (`inp.arm`, gamepad Y) and fires on the next hit (`sigShot` in sim.js). Freeze holds the ball
  via `Sim.ball.freeze {at, until}`, which `simBall` skips. Snapshots carry the meters, so guests see them.
- Landing marker (world.js `landMark`, Settings -> Landing marker): a ring + dot where the ball will bounce.
- Serve side: every game starts from the server's RIGHT-hand court (singles, doubles 0-0-2, game 2); in singles the
  server serves from the left on an odd score (official rule). Tested in sim-test.
- Controls: rebindable keys (`KEY_DEF`, `binds(k)`, Settings -> Controls, stored in `S.keybinds`), gamepad (`Pad`,
  `pollPads`), camera distance (`S.camDist`, used in `directCamera`).
- Ranked tiers (`TIERS` / `tierOf` in profile.js, Bronze .. Champion by rating); ranked quick match sorts the lobby by
  rating (presence `r`). Titles (`TITLES`) are earned from `S.prof` counters (perf, dives, sigs, dblWins, legendWins).
- Practice (Play -> Practice): free practice with ball-machine feeds (`FREE_FEEDS`, `practiceFree`) and a rally
  practice match (`cfg.practice`: no score, the serve alternates); the tutorial has a score-call quiz step.
- Personality (Customize -> Personality): nickname, title, catchphrase, celebration (`CELEBS`; clips `cel_flex` /
  `cel_point` in pb_anims.py), emote set (`EMOTES`; keys 1-4, P2 7-0, only between points, `inp.emote` -> 'emote'
  event). A skippable walkout intro (`introStart` / `introShow`, `FX.intro` camera) runs before every match except
  the tutorial / practice; the controls hint is hidden while it plays.
- Cosmetics: everything that existed before v2.2 stays free; new colour packs unlock by level (`COLOR_PACKS`).
- Custom model (src/render/custom_model.js, Customize -> Model): a .glb kept in IndexedDB ('pb3d' / 'files' /
  'model', memory fallback), local only (online opponents see the normal athlete). `cmApply(rig, true)` hides the
  rig's model + cloth and adds the import under `rig.root`, scaled to the athlete's height, feet on the court, turned
  180 deg (glTF faces +Z, the athlete -Z; `S.customYaw` flips it). The rig still runs hidden, so hits and the paddle
  are unchanged; clips named idle / walk / run cross-fade by speed (`cmStep`). `customModel` / `customYaw` are local
  settings (not synced).
- athlete.glb was rebuilt in Blender (new celebration clips) and keeps the v2.1.1 hats / chin: build_character.py
  now writes `asset.extras.patched` after export, so `tools/patch_athlete_glb.py` never applies them twice.
- v2.2.1: paddle face patterns (`PADDLE_PATTERNS` / `paintPaddlePattern` / `paddlePatternTex` in models.js): painted
  on a canvas in the face UV space (painter y = 0 = throat; the UV's v runs head -> throat), the original carbon map
  multiplied over it, cached per pattern + colours; look fields `paddlePattern` / `paddlePatColor` ('' = trimColor).
  Flames / Lightning / Camo / Galaxy unlock at levels 4 / 5 / 7 / 9. Gold / diamond paddles and VFX are planned
  later as progression rewards. Custom models: big flat sheets (ground / shadow planes, backdrops) are hidden and left
  out of the fit, Z-up models are stood up, the size is `S.customSize` (0.5-1.15 x height) and the footprint is capped
  at `CM_FOOT` (1.1) x height. Each player sees their OWN ball colour online (the guest used to get the host's). The
  gym's lighting was toned down (it was washed out).
- sim-test: 42 tests. Its tunnel watchdog checks real net crossings below the tape (live, non-rolling balls in rally /
  serving); the old check flagged steep balls just past the net.

## v2.3 (no timing meter: hits timed by sight)
- Owner's call: no timing bar, no timing mechanic. The meter, the PERFECT / GOOD / EARLY / LATE grades and the
  kitchen-battle ring are gone (HTML, CSS, `hudBattle`, the 'Timing guide' setting; `S.meter` / `meterV22` are deleted
  from old saves). Don't bring them back.
- A player's release is graded forgivingly (`contactShot`, `HUMAN_FREE` 0.1 in swing.js): effective timing error up to
  0.1 s (0.07 for a drive) is a clean hit, then quality fades over 0.26 s (0.2) and never drops below 0.35. Bot test
  with random release errors of +-0.25 s: every reachable ball a clean hit; only releases after the ball passed whiff.
  The AI keeps its own windows.
- Kitchen battles for players: PERFECT <= 0.13 s, GOOD <= 0.28 s (`BATTLE.perfect` / `good`; the AI's grades are rolled).
- Signature meter for players: +`SIG_GAIN.hit` (0.07; 0.05 since v2.8.4) per clean hit (qT >= 0.6, no frame hit). The 'Sweet Spot' title and
  the free-practice counter count sweet-spot hits (sweet >= 0.85, qT >= 0.9). Hit pop-ups over the charge bar show the
  shot (DIVE / DRIVE / CURVE / SWEET SPOT / FRAME HIT, serve-bar result) and power, never timing.

## v2.3.1 (Freeze anywhere, plain paddle face)
- Freeze is no longer armed for your next hit (that froze your OWN shot and gave the other player time): with Freeze
  chosen and a full meter, F stops the ball at once wherever it is, for `SIG_FREEZE_T` (1.0 s), any time in a rally
  (`sigUse` / `sigFreeze` in sim.js; the other moves still arm for the next hit). A frozen ball can't be hit and
  doesn't collide (`simBall` returns early). `predictPath` adds the rest of the live ball's freeze to every predicted
  time, so swing planning, the AI, the landing marker and slow motion all wait it out. The AI with Freeze uses it on
  a ball it can't reach in time (`aiPlan`, once per shot, chance sigUse x 1.6): 0/15 -> 14/15 such balls returned.
  The host sends a frozen ball with zero velocity (the guest's Hermite interpolation would wobble it). sim-test 13b.
- Paddle: the white outline + swoosh decal (`*_decal`, PaddleAccent) is hidden at runtime (owner); the grip collar stays.

## v2.4.0 (serve always right, smarter AI, turn-and-run, matte clothes, outfit fixes)
- (Replaced in v2.4.1: the owner asked for the official rulebook instead of the always-right house rule.)
- AI: `DIFF.*.iq` (0.15 / 0.45 / 0.75 / 0.92) = how often it plays the smart shot (`aiRallyTarget`): open court or
  behind a moving opponent, third-shot drops when you're at the net, cross-court dinks, short angles when you're
  pulled wide or it's at the net, put-aways at a net player's feet; `aiShotMods` attacks balls that sit up near the net
  and doesn't drive low balls from deep. Positioning (`aiBase`, singles): shades toward where the OPPONENT will hit
  (`aiOppContactX`, from the predicted path) instead of the ball's current x (its own side right after its hit).
  Faster: medium speed 4.0 / react 0.23 / miss 0.012, hard 4.6 / 0.17 / 0.004, legend 4.9 / 0.13 / 0.002.
  Head-to-head with the v2.3 AI at the SAME speed (logic only): 7/8, 7/8, 8/8 games (medium / hard / legend).
  Measure with a head-to-head harness (old ai.js loaded in a Function scope for player 0), not only vs the sim-test bot.
- Turn-and-run (`SR_AFTER` 0.4 s, was 1.0 s with an incoming ball only): any sideways run of ~0.4 s while the ball
  is live now turns the hips and runs; it almost never triggered before.
- Clothes are fully matte at runtime (`FABRIC_RE` materials: roughness 1, metalness 0, low env).
- Outfit glitches found with a per-clip contact sheet (every clip x 2 times x outfits, rendered in the browser):
  a skort under the dress showed through the skirt -> under a dress the skort is drawn as the tight shorts (same
  colour); a dress pads hips / upper thighs by the bottom's bulk. A top tucked into a skort is clipped at the skort's
  waistband by a plane following the pelvis (`tuckPlane` / `updateTuck`, `renderer.localClippingEnabled` on both
  renderers) - the jersey / hoodie / sweater hems poked out through the skort. Hanging long tops OVER the skort was
  tried and was much worse (the two cloths fought).

## v2.4.1 (rulebook serving, update log, fixes)
- Serving follows the USA Pickleball rulebook (owner sent the 2026 rulebook): singles serves from the right on an even
  score, left on odd (5.A.1); doubles positions follow the team score, the serving team swaps after a won point, the
  player on the right after a side out is the first server (5.B.2/5.B.3), games start 0-0-2 (6.B.2). sim-test runs an
  independent rulebook model over random points (server, server number, court, diagonal receiver). Don't reintroduce
  an always-right rule.
- Kitchen battles are off: `BATTLE.on = false` (sim.js); everything else is still there.
- Aim clamp (`clampAim` in swing.js, `aimFor` in main.js, enforced again in `applyHit` for players): the aim / ring
  stays inside the court, and on your serve inside the diagonal service court beyond the kitchen. v2.4.2: AIM_MARGIN 0 -
  the aim's centre may sit on the outer edge of the lines (owner: shots onto the line); on a serve not on the kitchen line.
  (A Monte Carlo of 740 random player shots aimed inside the court landed out once - the long balls came from aims
  outside the lines.)
- Super Strike: ~31 m/s in rallies (spin 520, T = dist / 45); if that path would land out or clip the net it falls
  back to slower solutions. Pro / Legend AIs return about half.
- Freeze: a frozen ball can be hit (`simBall` sweeps paddles against the still ball; a hit ends the freeze).
  `predictPath` adds `frozen:true` still points for the rest of the freeze; `chooseContact` prefers them (-0.25).
- Paddle face: every pattern (carbon too) is painted on a canvas with a procedural twill; the baked face map and its
  roughness map had a dark diagonal sweep band that showed once the decal was gone.
- Chain: the 'over' morph is 1 on collared tops (0.3 on tank / dress), cloth collision +`CHAIN_PAD` (1.6 cm), and a
  small polygon offset so it draws on the fabric it lies on.
- Loading: the new court is compiled + drawn once behind the loading screen (`renderer.compileAsync`, `render(0,0)`,
  two frames) before it hides - the last match's frozen frame showed while a new map's shaders compiled.
- Online: the host's match waits (`Game.wait`, `peersWaiting`) until every remote player sends `ready` (after loading
  + their walkout intro; 45 s timeout); serve input is ignored meanwhile.
- What's new: `src/ui/whatsnew.js` (`WHATS_NEW`, shown once per version via `S.seenVersion`, version label reopens it).

## v2.5.0 (ELO ranked: Bronze -> Champion + Pickle King)
- Maths in `src/core/ranking.js` (pure, tested in sim-test 14): `RANKS` (Bronze 0, Silver 1000, Gold 1200, Platinum
  1400, Diamond 1600, Ruby 1800, Champion 2000), `PICKLE_KING` (a title: the single highest player, 2000+),
  `calcExpected`, `applyMatchResult(record, {won, oppElo, teamElo?})`, `getRank`, `getPickleKing`, `rankedCpuDiff`,
  `CPU_ELO`. K 40 for the first 10 games, 24 after, 16 at 2000+; doubles = team averages, same change for both;
  floor 0. Shields: promotion -> shieldGames 3 (no drop below the rank's floor while > 0); demotion only at 25+ below
  the floor; soft landing at floor - 25 with shieldGames 1; Bronze never demotes; the counter drops each ranked game.
- Record in `S.prof` (elo, rankedGames, rank, shieldGames, shieldKind, bestElo): local + synced with the account and the
  progress safety copy. The old 2.00-8.00 `rating` / `TIERS` / `AI_RATING` are gone (career no longer moves anything
  but XP). Titles 'Gold Standard' / 'Champion' use bestElo.
- UI `src/ui/ranked.js` + screen `sRanked` (Play -> Ranked): badge, progress, shield / placement tags, ladder, Pickle
  King card, top players. Ranked online = the existing ranked quick match (hello carries `elo` -> `Net.peerElo`,
  the lobby pairs by ELO); a search that times out plays ranked vs CPU (`startRankedCpu`, CPU picked by ELO, no
  account needed). Results card: ELO before -> after, Promoted! / Demoted, shield and placement lines.
- Ranked board / Pickle King: `cloudRankedBoard` reads `profiles.settings->prof->elo` (signed-in players may read
  profiles), no schema change. ELO is computed on each client, so it is trust-based like the rest of the stats; a
  server-side check would need an Edge Function / RPC later.

## v2.6.0 (ranked seasons, rewards, crown, ranked lobbies)
- (Since v2.24.0 the crown is the Blender mesh `CosCrown` in cosmetics.glb; `buildCrown()` only makes its anchor.)
- Seasons (`seasonId` / `seasonReset` in ranking.js, `rankedSeasonCheck` in ranked.js, run at boot and before each
  ranked result): one calendar month (UTC). New season: ELO above 1000 halves toward 1000, 5 placement games (K 40),
  shields cleared; the old season goes to `S.prof.seasons[id]` ({elo, rank, peak, games, king}). The ranked board /
  Pickle King only count rows whose `prof.season` is the current one.
- Tilt guard: `LOSS_STREAK_AT` (3) losses in a row -> a loss costs half (`S.prof.lossStreak`). First ranked win of the
  day (local date, `S.prof.lastWinDay`): +`FIRST_WIN_ELO` (5) ELO and +100 XP. Both applied inside applyMatchResult.
- Rank rewards: `RANK_PADDLES` (gold / platinum / diamond / ruby / champion at Gold .. Champion), unlocked for good
  by `S.prof.peakRank` (best rank in any season). Look field `paddleFinish` (travels online) -> `PADDLE_FINISH` +
  `paintPaddleFinish` in models.js (brushed metal, gem facets, champion laurel; metal / gloss values). Picker in
  Customize -> Paddle ("Rank finish") and Ranked -> Rank rewards.
- Pickle King crown: headwear 'crown' (`AthleteRig.buildCrown`: procedural gold band + points + jewels, sized from
  the cap's bind bounds, attached to the head bone). Unlocked by `S.prof.wasKing` (set when the board says you're
  king). VFX for the finishes / crown (shine, smoke) are planned for later.
- Ranked lobbies (1v1 or 2v2): host 'Mode: Ranked' (`Lobby.ranked`), only with a player in every seat; `lstart`
  carries `elos` + `ranked`; every client applies its own change from the team averages (`Game.lobbyElos`).

## v2.6.1 (rank badges)
- `src/ui/rankicons.js`: `rankIcon(id, size)` draws every rank badge as inline SVG (unique gradient ids per call).
  Ball holes = a 40-hole Fibonacci lattice on a sphere, tilted, front-facing holes only, foreshortened at the rim.
  Bronze / Silver / Gold medals; Platinum hexagon, Diamond gem, Ruby gem, Champion winged shield (paddles drawn by
  `svgPaddle`), Pickle King = shield + crown. `rankBall()` in ranked.js just calls it.

## v2.7.0 (rank VFX: smoke + glints)
- `src/render/rankfx.js` (loaded after custom_model.js): `rankFxFor(look, parent)` -> `PlayerRankFX` for a look with a
  `paddleFinish` (RANKFX_STYLE colours per finish) and / or the crown. World: `Visual.fx[i]` (rebuildPlayers, updated
  in `poseAthlete` after applyPose with the DRAWN paddle `vis` + `a.dims`); Customize: `preview.fx` (menu.js).
- `SmokeWisp`: a ring of 46 world-space particles (rise `buoy`, curl on a sine-sum flow field `flow()`, damping; young
  smoke `follow`s the emitter, old smoke stays behind as a trail; a jump >= 0.25 m restarts the wisp) drawn as one
  thin camera-facing ribbon (side vector in the vertex shader from `cameraPosition`, so any camera / split screen /
  preview works) + a 3.4x wider faint halo ribbon, smoothed (1-2-1, two passes) and broken up by a scrolling noise
  texture. Premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA, alpha x 0.45): pure additive went white on the beach.
  Paddle: `PADDLE_WISPS` (5 since v2.8.6, owner: a little more smoke; was 3, life 1.2 -> 1.45) wisps whose emitters slide round the rim; crown: 3 wisps from `rig.crownTips` (buildCrown), pushed up +
  outward. `Glints`: star Points on the face / crown. Off with `S.rankFx` 'off' (Settings -> Rank effects) or Low quality.
- Owner: smoke must stay SKINNY (it must not cover the screen) and keep moving. No Blender assets: all procedural.

## v2.7.1 (DINK! Pickleball name, flat menu paddle, no skin through tops)
- Name: "DINK! Pickleball" (page title, menu brand, net code error, backup alerts, stadium banner). The backup file's
  internal id stays `game:'pickleball-3d'` so old backups still restore; the storage keys are unchanged.
- Menu preview: `menuFlatPaddle()` (menu.js) turns the hand bone by the smallest rotation so the paddle face points up
  and the handle is level (head turned toward the front) for the keep-ups.
- Skin under tops: `_HIDE_TOP` on BodyMx (bit per top, OUTFIT_MESHES.top order: tee 1, polo 2, tank 4, dress 8,
  long 16, hoodie 32, sweater 64, jersey 128), from `blender/top_hide.py` via `tools/patch_athlete_glb.py` (step
  `hidetop_v251`). models.js discards those skin fragments for the chosen top, like `_HIDE_ARMS` / `_HIDE_LEGS`. Only
  skin behind the top's surface, >= 4.5 cm from its open edges and above y 1.06 (skort tuck) is hidden. Blender doesn't
  build this attribute: **after every Blender export of athlete.glb, run `python3 tools/patch_athlete_glb.py`**
  (`_mark_patched` in build_character.py must NOT list `hidetop_v251`).

## v2.8.0 (friends, spectating, ranked 2v2, placement, laser Super Strike, no serve zoom, locked previews)
- `src/spectate.js` (after lobby.js). Presence channel 'pb3d-online': EVERY open game joins (key = user id, or an
  'anon-...' id signed out), tracking {id, anon, n, v, st:'menu'|'queue'|'match'|'watch', q (queue: casual / ranked /
  ranked2 / lobby), d (text), wk (watch code)}; `friendsTrack()` re-sends it (startMatch, quitToMenu, quickMatch,
  qmClose). `onlineSummary` / `onlineText` = the count on the home pill (`#onlinePill`), Multiplayer (`#mOnline`),
  Friends and the Ranked tabs. Friends (`sFriends`) = every profile + presence (accounts only). v2.23.4 (owner): it opens
  from the home screen's Friends card (lobbyhome.js `.hCard.friends`, its online line from `homeFriendsText`, called by
  `friendsCounts`); the Multiplayer button and the `#onlinePill` are gone; its Back goes home.
- Spectating: a signed-in player in a match hosts a match-server lobby with a 'w...' code (`watchOpen`; relay.py
  allows 12 spectators on 'w' codes) and puts it in presence (wk). Nothing is sent until someone joins; then
  'wstart' (cfg, looks, names with 'You' replaced, watched idx; resent per new viewer / new match, so spectators follow
  rematches), snapshots `netSnapshotObj()` at WATCH_HZ 20 (`watchTick` every frame, any mode: offline, host, guest
  forwarding what it sees) and `netEvFilter` events. Spectator: `spectate(f)` -> `startMatch('watch', {watch})`:
  Game.local = [watched idx] (camera / HUD follow them), ctrl all 'remote', no intro, no recording, inputs ignored,
  drawn by `guestFrame` (mi = -1). Same game version only. Test: local relay + two cdp instances (stub Cloud.user /
  profile, cloudQueueSave, friendsTrack - never put fake players into the live presence channel).
- Ranked placement (`ranking.js`): during placement (rankedGames < PLACEMENT_GAMES) the ELO does NOT move; games are
  logged in `place` {prior, w, n, won, opp}; at the end ELO = (prior x w + performance x n) / (w + n), performance =
  avg opp + 400 (W - L) / n, capped at PLACE_MAX 1799 (new player prior 500 w 2; new season: squeezed ELO, w 5).
  `rankedStrength(rec)` = the ELO you play at (placement estimate). Ranked vs CPU picks a CPU PLACE_TEST (350) above it.
- Separate 2v2 rank: `S.prof.r2` (same fields as the 1v1 record in S.prof; `rkObj('2v2')` creates it), its own
  placement, seasons, board (`cloudRankedBoard(n, '2v2')` reads settings.prof.r2) and Pickle King. Ranked tab:
  `RK.mode` tabs. The result goes to the record of the match's format (`matchRankMode`). Lobby players send elo + elo2.
- Ranked 2v2 queue (cloud.js `r2Pair` / `r2Go`, lobby.js `lobbyAuto*`): mode 'ranked2' on 'pb3d-lobby'; the earliest
  searcher (captain) groups 4, or 2-3 after R2_FILL (15 s), broadcasts 'r2go' {ids, code}, hosts a match-server lobby,
  seats by 2v2 ELO (4: best + worst vs middle two; 3: best + CPU vs two; 2: each with a CPU), CPUs at the humans'
  level, starts ranked (CPUs count at CPU_ELO). Alone after MM_WAIT: 2v2 vs CPU. 'Queue again' after the match.
- Super Strike (sim.js `sigLaser`, physics.js `b.laser`): horizontal SUPER_SPEED 30 m/s, no drag / spin; a straight
  line to the target if it clears the net, else straight to just over the tape and then gravity g2 drops it onto the
  target. Target clamped inside the court whatever the aim. Ends at its first contact. Snapshots carry it (`lz`).
  sim-test 13d: 400 random contacts / aims all land in. Owner: fast, straight, always in. Don't bring back the loop.
- No serve close-up at all (`FX.serveCam = 0`; owner: it got in the way of aiming). Cinematic camera = the finale.
- Customize try-on: locked items (pack colours, rank finishes, patterns, the crown; Ranked -> Rank rewards too) are
  previewed with `UI.tryOn` (menu.js `tryOn`, `#tryNote`); nothing is saved; it ends on any real pick / leaving.

## v2.8.1 (singles serve courts, rooftop lights)
- (Reverted in v2.8.2 at the owner's request: singles follows the rulebook's 5.A.1 again - right on the server's even
  score.) v2.8.1 had singles players change courts only when the server won a point (`Match.sR`).
- Rooftop string lights (build_maps.py `build_rooftop`, PH 5.6 m): hung higher and no strands across the two ends
  (they ran past the match cameras and glowed in front of the far player). map_rooftop.glb rebuilt headless.

## v2.8.3 / v2.8.4 (full serve bar, slower power-up meters, AI mishits, Super Strike returns)
- v2.8.3: a serve released above the green zone (up to a full bar) is a clean full-power serve (`serveZone` 'full',
  power 1, normal scatter); the old "overcharged" serve (x4.5 scatter, 14% long) put ~45% of full-bar serves out.
- v2.8.4 (owner: the AI's move came far too early): `SIG_GAIN` perfect 0.06 / good 0.03 / hit 0.05 / point 0.10 (was
  0.12 / 0.06 / 0.07 / 0.15); an AI hit only counts as perfect with qT >= 0.75 AND sweet >= 0.7; `DIFF.*.sigGain`
  0.4 / 0.6 / 0.7 / 0.75. AI meter fills went from ~5-7 hits (Pro / Legend) to ~18-24, slower than a player's.
- AI mistakes per shot (`aiUpdate`): `DIFF.*.mishit` = chance of an off-centre contact (the swing's C is shifted
  0.35-0.65 x the face half-width), `mistime` = s.d. of a timing error added to `sw.pressErr` (its swing is fitted to
  the ball, so it used to be ~93% perfect at Pro). A larger mistime (0.06 at Amateur) made it hit OUT on 16% of points
  (AI vs AI, was 1%): the timing error turns the AI's shot (its yaw isn't clamped like a player's); now ~6-7%.
- v2.8.5 (owner: full-charge hits still wild): a player's release inside the forgiving window (`HUMAN_FREE`, x0.7 for a
  drive) no longer turns the shot; only the error beyond it does (x2.6 x 0.6, + the off-centre term, cap 0.07 rad; it was
  any error x2.6 x 0.35, cap 0.09). Full-charge rally hits near the lines went out 4-10%, now ~0-1% when well timed,
  ~2-4% when clearly mistimed. sim-test checks 80 full-charge hits released within 0.08 s all land in.
- `DIFF.*.superMiss`: chance the AI whiffs a Super Strike laser outright. Returns (bot test, 300 per level):
  Rookie / Amateur / Pro / Legend ~15 / 40 / 45 / 50% -> ~4 / 15 / 19 / 24%.

## v2.9.0 (ranked packs, new shoes, top designs, crown fit)
- Crown: `buildCrown(look)` fits the crown to the skull (body vertices >= 60% on the head bone, skinned positions so the
  arcade 1.6x head works) + the chosen hair, in a slab ~30% down from the top of the head; an oval (rx / rz). It used to
  be placed from the cap's bounds, whose brim pulled it forward onto the forehead.
- Shoes: `blender/build_shoes.py` (run on athlete.blend: `Blender --background blender/athlete.blend --python
  blender/build_shoes.py [-- --preview --only=<id>]`) builds Hi-Top / Skate / Pro Court / Slip-On / Chunky over the
  original shoe's footprint: parametric last (super-ellipse sections, stations spaced by angle round the plan-rounded
  heel / toe so the seams weld shut), foot opening cut by an EXACT boolean + a padded collar loft, a rounded-rectangle
  sole whose wall rows sit on the colour-band edges, accent overlays = the last grown 2 mm, hollowed, minus the opening,
  intersected with side-view prisms (no vertex pushing: that split the heel seam), tongue, laces + bow, pull tab. Weights
  copied from the original shoe (DataTransfer), shin weight up a high-top collar; no body-type shape keys and no UVs
  (they tripled / split the file: 6.7 MB). Exported with the armature to assets/models/shoes.glb (listed in maps.json
  "core"). Runtime: `AthleteRig.attachShoe` binds the chosen model to the rig's bones by name on first use;
  `EXTRA_SHOES`, `SHOE_MODELS`; falls back to the court shoe if shoes.glb is missing.
- Shoe colours: look fields shoeColor (upper), shoeAccent ('' = the top colour), shoeSole, shoeLaces (laces set on shoe
  meshes only: the hoodie's drawstrings use `Strings` too), shoeFinish ('' | patent | metal | glow, `SHOE_FINISHES`).
  Materials Shoes_up / ShoeAccent / ShoeSole_x / ShoeTread_x / Strings_x / ShoeLining. The runner's heel panel takes the accent.
- Top designs: `TOP_DESIGNS` (22, index = shader `uDesign`), `applyTopDesign` patches the chosen top's Shirt_* material:
  the pattern is computed from attribute `aRest` (= the bind-pose position; cloth.js copies it to the cloth render mesh)
  so it stays fixed to the fabric. Look fields topDesign / topDesign2 ('' = per-design default or trimColor).
  Check with the collage script idea: render every design into one canvas (preview canvas drawn right after renderPreview).
- Ranked packs: `src/core/packs.js` (pure, sim-test 15): PACK_WINS 8 wins at Gold+ (not placement) -> a pack of the
  CURRENT rank tier; 3 cards, odds `PACK_ODDS` per tier, at least one Rare (Champion: an Epic), items you don't own are
  preferred, duplicates pay `RARITY[r].xp`. Progress in S.prof: packWins, packs {tier:n}, items {id:true}, packsOpened
  (synced with the account like the rest of prof; no schema change). `src/ui/packs.js`: FREE_ITEMS, itemOwned,
  thumbnails (`paintDesignThumb`, `paintShoeThumb`), Customize `itemTiles` (locked = rarity + try-on), Ranked card
  `#rkPacks`, the opening overlay `#packOpen` (CSS foil pack + canvas particles: charge spiral, burst + rings, cards
  flip, legendary shake). Results card line from `packsAfterRanked` in rankedMatchEnd. Profile card shows 🎁 count.
- AIs wear the free designs / shoes (aiLookFor).

## v2.10.0 (cosmetics for every category, no clothing physics)
- (Since v2.24.0 the pieces below are built in Blender, not at runtime: see v2.24.0. `cosFit` / the runtime builders are gone;
  the fitting rules described here live on in blender/build_cosmetics.py.)
- Clothing / hair physics removed (owner: it looked weird): `Cloth.enabled = false`, no ClothSim is built, the Settings row
  is gone (S.physics stays in saves, unused). Don't bring it back without the owner.
- `src/render/cosmetics.js` (after models.js): `cosFit(rig)` measures the athlete at the bind pose (skinned positions):
  cranium ellipsoid `F.E` (widest skull row), eyes (Sunglasses bbox), ear lobes, left wrist (Wristbands), neck bone,
  per-top neck points with bones / weights. `cosApply(rig, look)` (end of setLook; only builds while `rig.cosAtRest`, i.e.
  in the constructor) builds and caches per slot: hair (PROC_HAIR afro / curls / mohawk / spiky on a base mesh, hidden
  under HAT_LIKE headwear; caps via `cosCap` + `hairY` hairline heights), headwear (PROC_HEAD halo / catears / horns /
  partyhat / viking / headphones, fitted to `cosHeadOuter`), glasses (round / aviator / star / heart / shield),
  earrings, watch, necklaces. Head pieces are rigid on the head bone; NECKLACES and WATCHES are skinned
  (`cosSkinGroup`: each vertex copies the nearest top / skin point's weights) - a rigid chain sank into the collar when
  the shoulders moved. The necklace path is ray cast from the neck axis (`cosNeckRay`: first layer + fabric within
  4.2 cm; vertex bins were too sparse on the coarse garments; the max radius picked the shoulders). The old skinned
  `Chain` mesh is hidden; look.chain 'on' = the gold chain.
- Designs on bottoms / socks: `applyGarmentDesign` = the top-design shader with `uYR` remapping the garment's height
  onto a tee's (and no sleeve mask). Look fields bottomDesign(2), sockDesign(2). A design you own works everywhere.
- Paddle: PADDLE_PATTERNS need 'pack' = item paddle:<id> (marble / pixelp free); look.edgeColor (PaddleGuard / Cap).
  Ball: `BALL_SKINS` / `applyBallSkin` shader, S.ballSkin (local, like the colour).
- Effects (fx.js, look fields so they travel online): look.ballTrail -> `TRAILS` (the last hitter's, `cosTrailFrom` on
  hit events; styled trails use normal blending + no tone mapping - additive washed them white); look.winFx ->
  `cosWinFx` on rallyEnd for the winning side; look.walkFx -> `cosWalkUpdate` while FX.intro shows that player
  (`fxPuffAt` smoke). `cosBolt` = lightning tubes. More EMOTES.
- Unlocks: FREE_ITEMS / COS_LISTS / COS_ICON in src/ui/packs.js; PACK_ITEMS now 58 (src/core/packs.js). Customize tabs:
  Hair (+More styles), Headwear (+Fun headwear), Outfit (+bottom / socks designs), Accessories (was Extras), Paddle
  (+patterns, edge), Ball (+design), Effects (new).

## v2.10.1 (curves at full charge)
- Owner: curve effects didn't work at full charge. They did in the sim, but the bend (~0.35 m) and the bounce kick
  (fixed spin: 4.9 deg soft -> 3.7 deg full, a drive 2.4 deg) were smaller relative to a faster ball, so they barely showed.
  `contactShot`: sidespin = CURVE_SPIN x (1 + 0.9 power) (x1.25 drive), corkscrew = CURVE_KICK x (1 + 1.3 power) (x1.35
  drive): full-charge bow ~0.58 m (drive 0.53), kick ~8-9 deg. sim-test 11c checks full >= soft, drive >= 0.45 m, lands in.

## v2.11.0 (more bottoms, leg designs)
- New bottoms Shorts_bike / Leggings / Capris / Shorts_board / Trackpants are built by build_character.py (same shell2 /
  pant_off / trims / fabrics / body-type shape keys / skinning as the others) but exported ALONE: `PB_EXTRA_BOTTOMS=1
  Blender --background --factory-startup --python blender/build_character.py -- --no-preview` writes
  assets/models/bottoms.glb and exits (athlete.glb / athlete.blend untouched). Runtime `AthleteRig.attachBottom`
  (EXTRA_BOTTOMS; falls back to shorts if bottoms.glb is missing); FULL_LEG = the long ones (skin hidden under them).
- Bottom / sock designs are their own set, `BOTTOM_DESIGNS` (shader uDesign = 100 + index, a branch laid out round each
  leg: leg centre x +-0.10, angle 0 = front, +pi/2 = outer side, t = hem..waist from `uYR`). The v2.10 reuse of the top
  designs on legs was cut off in hard lines (owner's screenshot). Items 'bdesign:<id>'; look.bottomDesign / sockDesign
  hold bottom ids now (old top ids fall back to plain).

## v2.11.1
- `paintBottomThumb(x, W, id, c1, c2, sock)`: socks get a sock shape (itemThumb's `key` 'sockDesign'); every branch is
  braced (an unbraced checker loop ending in `if` swallowed the next `else`: six previews never drew).
- Gold designs ignore the design colour: shader col = vec3(0.95, 0.6, 0.12) for top 'gold' and bottom 'goldpipe'; their
  colour pickers are hidden.

## v2.11.2
- Necklace path (`cosNecklace`): back and sides rest on the shoulders just outside the neck (`ray.down`: rays cast down
  at radius neck + 1.2 cm from below the head, kept within N.y -5..+3 cm); behind the neck (|a| > 1.9) the shoulders'
  height is kept and the chain wraps the neck there (the back is near-vertical: down rays slid to the shoulder blades);
  only |a| < 0.95 drops onto the chest (horizontal first-layer rays). Skin weights only from neck / chest / spine points
  (arm / clavicle ones made pearls drip at the shoulders).
- Effects showcase (menu.js `previewShow` / `previewShowcase` / `previewShowStop`): fx.js pools move into the preview
  scene (`fxSetHost`, `fxClearAll`, FX.cam = pCam); `fxTrailStep`, `fxPuffStep`, `cosWinFxAt(x, z, style, small)`,
  `cosWalkEmit` were split out so the preview can drive them. Stopped on leaving the tab / screen / hideScreens.

## v2.12.0 (smoother dives, particle effects)
- Dive clips (pb_anims.py `dive_keys`): extra poses push2 / descend / touch / settle / roll / rise (14 keys), ground fit
  window 0.40-0.50 in and 1.14-1.30 out. Patched into athlete.glb WITHOUT a re-export: `tools/patch_athlete_anims.py
  <clips.glb> dive dive_l` (export the armature with its actions from athlete.blend after pb_anims.build_all; channels
  matched by bone name; meshes / patches untouched). Runtime (models.js): the clip time follows a monotone cubic
  (`monoCubic`) through ts / tB / landed / tu / tDone -> 0 / 0.3 / 0.55 / 1.0 / 1.5, landed = max(tl, tB + 0.24) (the
  fall snapped in ~0.05 s on short slides); DIVE.down 0.45 -> 0.3, up 0.5 -> 0.65 (same total recovery); the dive
  ground lift is eased (`st.diveLift`); blend in 0.1 s, out 0.3 s.
- `src/render/particles.js` (before fx.js): instanced camera-facing sprites from a painted atlas (`PT`: glow, spark,
  star, confetti, smoke, flame, ring, ember), colour / size over life, spin, flutter, twinkle, drag, gravity, velocity
  stretch; pools PFX.add (additive) / PFX.alpha (normal), emitters (`PFX.emit`: rockets). Colours are linear
  (`pcol`, `phot`); the shader ends in colorspace_fragment. The atlas canvas is flipped in UV (row 0 = top half).
- fx.js on top of it: vfxBurst (streaks + embers + flash), soft textured rings, confetti chips, branched lightning
  (`cosBoltPath` / `cosBoltMesh`), every point-win / walkout / trail effect (`TRAILS[*].fx`). Flame tongues are drawn
  with normal blending (additive orange went tan on a bright court). PFX meshes join the game scene on init and move
  with `fxSetHost`.

## v2.12.1 (effects shown on a court)
- Customize -> Effects (menu.js `previewShow` / `previewShowcase` / `showCycle` / `showCourt` / `showEnv`, owner): the
  preview becomes a real court (`makeCourtModel`, net at z 0, the player's half z > 0) with grass, a sky and haze. Trail:
  the player serves (`planServe` + `paddlePose`, ball in the free hand, struck, over the net to `SHOW_AIM`, bounce) and a
  chase camera follows the ball; point-win: the effect + celebration where the player stands; walkout: the player walks
  from behind the baseline onto the court in the effect, then celebrates. Each loop cuts back under a fade.
- Every click starts a NEW scene on the next court colours (`SHOW_THEMES`), with everything cleared: `fxClearAll` bumps
  `FXH.gen` and the delayed parts of a point-win effect use `fxLater` (dropped after a clear), so nothing overlaps.
  Leaving the tab restores the studio preview (lights, fov, sky, shadow box, canvas opacity).

## v2.12.2 (ranks 1/4 lower, Pickle King from Platinum, softer curves, steady dives)
- Owner: ranking up took too long. `RANKS` mins x0.75: Silver 750, Gold 900, Platinum 1050, Diamond 1200, Ruby 1350,
  Champion 1500 (the v2.5 numbers above are the old ones). Players KEPT their ELO (owner's choice): `rankedRecord` lifts a
  saved rank to `rankIndexOf(elo)` when that's higher, so old saves move up at once. Scaled with it: `CPU_ELO` 340 / 640 /
  940 / 1240, `rankedCpuDiff` 600 / 900 / 1200, `PLACE_MAX` = Ruby - 1 (1349), `PLACE_TEST` 260, season squeeze pivot
  `SEASON_PIVOT` 750, K 16 from Champion, titles use `RANKS[i].min`. ELO_START stays 500, K / buffer / shields unchanged.
- v2.12.3 (owner: round numbers, no 1050): `RANKS` 0 / 600 / 800 / 1000 / 1200 / 1400 / 1600 (steps of 200; the x0.75 values
  above were 750 / 900 / 1050 / 1200 / 1350 / 1500). Moved with them: `CPU_ELO` 300 / 500 / 850 / 1250, `rankedCpuDiff`
  500 / 800 / 1200, `PLACE_MAX` 1399, `PLACE_TEST` 300, `SEASON_PIVOT` 600 (= Silver).
- Pickle King = the single top player who is Platinum or above (`PICKLE_KING.min = RANKS[3].min`; it was 2000+).
- Curves (owner: too much): `CURVE_SPIN` 270 -> 165, `CURVE_KICK` 55 -> 34 (full-charge bow ~0.57 -> ~0.36 m, still more
  than a soft one; sim-test 11c caps it at 0.45). The Banana signature keeps its old sidespin (432).
- Dives (owner: they sped up and flew at the ball): one steady speed `DIVE.speed` 5 m/s after a `DIVE.ramp` 0.1 s
  push-off (`makeDive` / `diveAt`); with time to spare the dive launches later (`dv.ts` = the launch, >= 0.25 s before
  contact) instead of going faster. It was 1.5u^2 - 0.5u^3: accelerating up to ~7 m/s at contact. `canDiveTo` checks
  D <= speed x (t - 0.03 - ramp / 2).

## v2.13.0 (AAA lobby UI)
- Owner: "make the UI look like a AAA game"; picked a bright live-service lobby (Rocket League / Fortnite feel, not
  copied), the whole UI, and a game-lobby home. Theme tokens at the top of index.html's <style>: --accent is pickleball
  lime #d4ff3a (text on it = --ink), --accent2 cyan, --pop pink, --well / --tile / --line2; the backdrop is court blue ->
  violet with a halftone sweep (.backdrop::before) and court-line beams (::after). Signature shape: skewed
  parallelograms drawn by a ::before behind the text (isolation:isolate on the element, z-index -1) - tabs, .btn.primary,
  .seg buttons, .back, Customize categories; regular .btn / tiles / cards have a 3D bottom edge (box-shadow 0 Npx 0).
- `#topNav` (fixed, --navH 68px; every .page / .wrap pads for it) + `#profCard` compact top right: `navUpdate(id)` in
  menu.js (called by showScreen / hideScreens; `NAV_TAB` maps screens to tabs; hidden while UI.fromPause). Under 1240 px
  the card shrinks to the avatar. v2.23.5 tabs: Lobby (sHome) / Multiplayer / Practice / Customize / Shop (v2.25, sShop) / Career stats (sAccount) /
  gear; no Ranked or Stats tab (owner).
- Home (`sHome`): `#homeCards` filled by `renderHome()` (src/ui/lobbyhome.js: rank, career, what's new, friends cards), the preview on `#homeStage` (spotlight ::before, floor disc ::after), `.homePlay`:
  `#hpPlay` = data-go sPlay. v2.23.3 (owner: too many ways to Play): it is the ONLY way into the Play screen, where you pick
  the mode; the top bar has no Play tab and the `.hpMode` quick-match box is gone. Don't add another Play entry.
- `.bigMenu` (Play / Multiplayer / Practice) = gradient tiles (colour by nth-of-type), ball watermark ::before.
- HUD: skewed broadcast scoreboard (content counter-skewed), callout on a skewed band, lime / cyan / pink bars. Results:
  `#results.lost` (set in gameOver) switches the banner colours. Loading has the logo (`.ldLogo`).

- v2.13.1 DEV title (owner): `TITLES` 'dev' opens only for accounts whose `devHash(account id)` is in `DEV_HASH`
  (profile.js; one-way hashes, so the public repo holds no account ids or names). To add a developer, put the hash of
  their account id there. Others never see it in the list. Remote players' titles are shown as sent (trust-based).

## v2.14.0 (smooth clothes / hair / hats, anti-aliased matches)
- Owner: the clothes and character had lots of small jagged edges. Two causes: (1) matches had NO anti-aliasing on
  Medium+ (the EffectComposer's targets ignore the renderer's antialias): `Post.init` gives it a multisampled HalfFloat
  `WebGLRenderTarget` (samples 4). (2) the garments were coarse (a tee ~1.5k tris) and ran through the skin at shallow
  angles (ragged skin / cloth lines, worst at the necklines where the collar fronts sat ~2.5 cm inside the neck).
- `tools/smooth_models.py` (headless Blender, numpy, its own minimal .glb reader / writer): welds, joins quads, creases
  split-normal edges, one Catmull-Clark level (limit surface), pushes the cage back out to the old volume (smoothed
  field: fitting the exact old vertices rippled), keeps GAP off BodyMx 'Skin' per body shape (`Body`, BVH), widens
  round necklines (`neck_expand`: radial from the neck axis, one field over angle x height so a folded rib collar's
  layers move together - per-vertex skin-normal pushes crumpled it), lifts tops' cuffs / hems up to `OPEN_LIFT`
  (not socks / bottoms: they'd poke through what's over them), half the gap for `UNDER` (socks, sleeves), +`ANKLE_GAP`
  on long bottoms' ankle hems; carries weights / UVs / `_CLOTH` / morphs; then recomputes `_HIDE_TOP`
  (`rehide_tops`, top_hide.py rules). Marks `smooth_v214` + `hidetop_v214`; never runs twice. Output: replaced data is
  dropped on save (`Glb.compact`), morph deltas sparse / empty where few rows move (< 0.2 mm, normals < 0.03 left out),
  WEIGHTS_0 normalized uint8: athlete.glb 9.7 -> 19.2 MB, bottoms.glb 0.8 -> 2.0 MB, game file 43 -> 57 MB.
  `tools/patch_athlete_glb.py` calls it last (Blender at `$PB_BLENDER`). bottoms.glb: run it by hand after a
  PB_EXTRA_BOTTOMS export (`... smooth_models.py -- assets/models/athlete.glb assets/models/bottoms.glb`).
  build_character.py's `_mark_patched` must NOT list these marks. Tried and rejected: hiding skin that pokes through
  the collar (showed the inside of the collar: the cloth was under the skin, not the other way).

## v2.15.0 (no Arcade style)
- Owner: remove the Arcade character option completely. See "Character style" below. The match / lobby cfg no longer
  carries `style`; `cloudRecordMatch` always records 'realistic'. sim-test's old section 8 (arcade match) is gone.

## v2.15.3 (ready stance: paddle down by the side)
- `readyPose` (swing.js): the paddle rests low on the forehand side, head angled down toward the court, face to the net
  (`READY` = {fwd, side, turnIn, down, out, ahead}; `BODY_STYLES.realistic.readyY` 1.14 -> 0.64). It stood straight up
  in front of the chest. Only the look between shots changes: hits use `pathPose`, and a swing still blends from this
  pose into its wind-up.

## v2.16.1 (Wimbledon map, net fix)
- (Since v2.24.3 the map is built in Blender, see v2.24.3; map_wimbledon.js is gone.)
- New map `wimbledon` (owner's teammate, from a Centre Court photo), built in code, no Blender asset: `src/render/map_wimbledon.js`
  (`wimbledonScene()`, loaded before maps.js). `loadMapAssets` stores it as `Models.map_wimbledon = {scene}`, then
  `buildMapWorld` treats it like an exported map (Jumbotron_* screens, `userData.crowd` seats + `crowdPalette` for
  `buildCrowd(seats, pal)`, colliders from the merged boxes; the roof is above 14 m and named *Ceiling* = no shadow).
  Lawn = striped canvas texture + a stripe overlay and a worn-patch overlay over the court / apron (bands phase-aligned).
  `MAPS.wimbledon.court` forces grass court colours whatever the court-colour setting. maps.json lists only court.glb +
  amb_stadium.m4a (ambience aliased in audio.js; every bounce is `bounce_soft`). No real logos or sponsor names.
- Blender twin for the Unreal port (no game version): `blender/build_wimbledon.py` ports map_wimbledon.js line for line
  (same names, sizes, materials, crowd seats; the canvas textures redrawn with the same random numbers) and exports
  `unreal/assets/map_wimbledon.glb` (not used by the browser game, not in pickleball.html). **If you change
  map_wimbledon.js, carry it over there.** Run: `Blender --background --factory-startup --python blender/build_wimbledon.py`.
  Gotcha found doing it: Blender's glTF exporter shares ONE index list between identical small meshes (every 4-corner
  plane), and `faceCourt()` reverses a turned screen's index list in place - so a backwards Jumbotron flipped the lawn
  too. The twin builds its screens already facing the court.
- Career: the Championship Finals tour (`id:'stadium'` kept - progress keys are 'stadium:N') plays at `venue:'wimbledon'`.
- Net: `NetCord` is a cut-out (alphaTest 0.35 + alphaToCoverage, depth write) instead of a blended surface, and
  `Post` runs `CleanShader` right after the render pass (NaN -> black, clamps to 64) so a bad half-float pixel can't be
  smeared by bloom. Owner's teammate saw black blocks round the net (purple court); not reproducible on swiftshader.

## v2.17.0 (DEV hacks)
- Owner: hacks for the developer accounts (`isDev()`, DEV_HASH) to troll friends. `src/ui/devhacks.js`: the ` key
  opens a panel in a match (DEV accounts only); switches in `S.devHacks`: reach (hit from anywhere), auto (auto hit),
  sig (signature meter always full), power (every hit full charge: `swingPressed`), fly (R up / C down, hover).
  `hackSync()` (from readInputs) puts this machine's flags in `Sim.hack[idx]` and sets `Sim.hackOK` = not ranked /
  not spectating. Owner's choices: everywhere BUT ranked; the panel, not a Settings row.
- Core (sim.js end): `hackOf(a)` (null unless Sim.hackOK), `hackReady` (rally, not your own ball, no hit cooldown),
  `hackHit` (a swing made at the ball where it is + `applyHit` with `hit.hack`: a clean sweet-spot hit at your aim;
  `rulesOnHit` skips the two-bounce / kitchen / momentum faults for hack hits and flyers), `hackAutoNow` (ball 1 m onto
  your half), `flyStep` / `FLY` (a.alt; `clampAthlete` lets a flyer go anywhere, not while serving; a flyer is a ghost
  in `bodyCollide`; a press in the air within FLY.reach is a hack hit, other presses in the air are ignored).
  `bodyAt().y` = the flying height (a.prev.y), so the rig, paddle and swing draw up there; the camera rises with you.
- Online: the guest sends `h` (height) + `hk` (flags) in its 'in' messages; the host trusts them like the guest's
  position (unless ranked); snapshots carry `h` per player (other players + spectators see the flyer).
- A match where a hack was on (`Game.hacked`) isn't sent to `cloudRecordMatch` (leaderboard / stats stay fair); XP,
  career and local stats still count. sim-test 16.

## v2.17.1 (AI timing nerf)
- Owner's teammate: the AI got far more "Perfect timing" hits (results card: !edge && |dtc| <= 0.05) than a player.
  `DIFF.*.mistime` 0.045 / 0.032 / 0.024 / 0.018 -> 0.28 / 0.2 / 0.16 / 0.13. To keep its shots from spraying out, the
  AI's timing turns the ball at most `AI_TIME_YAW` (0.08 rad) and errors under `AI_FREE` (0.02 s) still give a clean qT
  (swing.js). AI vs AI, 3 games per level: perfect 73 / 90 / 95 / 97% -> 42 / 49 / 59 / 66%, mean qT 0.77-0.90 ->
  0.58-0.82, outs ~5-10% per point (was 4-15%). Measure with an AI-vs-AI harness counting hit events' info.dtc / qT.

## v2.17.2 (bigger ranked ELO gains)
- Owner: a ranked win only gave +10 with the daily bonus. `applyMatchResult` (ranking.js): a win pays
  `winValue(K, E)` = max(`WIN_MIN` 15, round(`WIN_MULT` 2 x K x (1 - E))); a loss costs `LOSS_SHARE` (half) of that
  match's win value (owner's choice); `FIRST_WIN_ELO` 5 -> 20. K, placement, shields, buffer and the tilt guard (halves a
  loss again) are unchanged. Equal opponents: +24 / -12. sim-test 14 checks it.

## v2.18.0 (game modes, weather, replays, rally camera, tournaments, MVP vote)
- Owner's teammate asked for all of these at once; his choices: online tournaments with a code, wind / rain change the
  ball (not just looks), merge when done.
- `src/core/modes.js` (pure, sim-test 17): `cfg.rally` rally scoring (winner serves next; `modeRallyEnd`), `cfg.winBy`,
  `cfg.koc` King of the Court (`Match.king`, crowns only for the king, a winning challenger takes the court, the
  challenger serves, first to `KOC.target` 7), `cfg.mini` (court x `MINI.scale` 0.72 via `setCourtScale`, games to 7,
  `cfg.speed` 1.15 in main.js's loop), Survival ladder `survivalDiff(round)` (easy..legend, then generated 'surv<N>'
  DIFF entries). rules.js `endRallyNow` calls modeRallyEnd / modeGameWon when those cfg flags are set.
- Court size: `HW` / `HL` / `KITCHEN` / `NET_POST_X` are `let` now (constants.js); `setCourtScale(s)` in simInit (from
  cfg.mini) and back to 1 in quitToMenu; `COURT_REG` keeps the regulation numbers. The court model is scaled in x / z
  (`CourtModel`, maps.js); the serve box follows `COURT_S`.
- Weather: physics.js `WEATHER` {wx, wz, wet} / `setWeather` (simInit, from cfg.weather): drag uses the ball's speed
  through the air (wind drifts it); wet = 10% lower bounce, 30% less court friction; `solveShot` only counts
  `WEATHER_READ` (half) of the wind, so windy shots land a little off. `src/render/weather.js`: `weatherPick` (once per
  match in startMatch; `S.weather` 'random' default; indoor gym always clear; never in ranked / tutorial / practice),
  `weatherApply` after buildWorld (v2.23.2, owner: no player choice any more - `weatherPick(mapId)` always rolls
  `WEATHER_RANDOM`; callers pass `weather:true` to mean "this match has weather"; `S.weather` is deleted from saves) (light / sky / fog changes on top of the map's lighting, rain streaks = one
  LineSegments, 4 floodlight SpotLights at night, rain hiss from a noise buffer), `#wxBadge` with a wind arrow.
  cfg.weather travels to online guests in cfg; lobbies / quick match online / career pass no weather (clear).
- Replays (`src/render/replay.js`): `replayTick` records `netSnapshotObj()` at 60 Hz (guest / spectator: the arriving
  snapshots); a rally + 1.3 s is kept as `Replay.last`. `replayStart` saves the live sim state, pauses, draws snapshots
  (`replayFrame`, like guestFrame's spectator branch) with `FX.replay` -> `replayCamera` (high side camera), restores
  on stop. T between points (single / local only), pause menu (offline), results card "Watch replay" (any mode).
  Keys are caught in the capture phase while a replay runs.
- Rally camera (`rallyCamera`, called from directCamera; `S.rallyCam`): from shot 6, eased in by shot 12: lower,
  closer, slow sideways sway.
- `src/ui/modes.js`: Game modes screen (`sModes`), King of the Court challengers (a new computer player = new rig via
  `replacePlayerLook`, same height so the sim reach doesn't change; swapped at the next serveSetup after the computer
  loses a rally), Survival rounds (results button = next round / start again), Mini, Target Practice (free practice
  kind 'target' in tutorial.js: 3 targets, 60 s, bullseye x2, streak up to x3, `S.prof.targetBest`), per-player
  stats `Game.pstats` and the MVP vote after doubles (`mvpStart` from gameOver; CPUs vote by stats; online lobbies:
  guests send 'mvpv', the host tallies after all votes or 15 s and sends 'mvp'; net.js netOnMsg routes them).
  Mode matches (Game.modeId) are not sent to cloudRecordMatch. New S.prof fields: kocBest, survBest, targetBest, mvps.
- Tournaments (`src/tour.js`): Supabase channel 'pb3d-tour-<CODE>' (presence = people, broadcasts 'state' from the
  creator's game, 'hello' asks for it, 'result' reports a match). 4 / 8 entries, 1v1 / 2v2 (teams in join order),
  CPUs fill entries and partners, humans seeded apart. A match with no humans is decided at once, one human plays it
  offline (`startMatch('single', {tour})`), two or more get a match-server lobby whose code is
  `tourMatchCode(code, round, match)`; its first human hosts, waits for everyone (or 30 s), seats by `seatsUid` and
  starts (lobby.js: `Lobby.tour`, lhello carries `uid`, 4006 retried 40 s, host controls hidden, `Lobby.target` /
  `weatherPick` / `cpuNames` in lobbyStart). The match host / lone player reports; results button = Back to tournament.
  The creator's screen can "Decide by computer" a stuck match. Not tested live from the dev sandbox (no network to
  Supabase / the match server there): bracket logic tested with a mocked channel.

## v2.18.1 (spectators on foot)
- Owner's teammate: spectators walk round the court in first person (no own body drawn, to avoid clipping), everyone
  else sees their body, and a border keeps them off the court. `src/specwalk.js` (after tour.js).
- Spectator: `specWalkStart` (startMatch 'watch') spawns at x = rope + 0.9, z = HL x 0.45 (clear of the umpire's chair),
  `specWalkCamera` (top of directCamera) = first-person camera, `specWalkStep` (WASD / arrows, Shift, Q / E turn; pointer
  lock on click, or drag), `specCollide`: a 0.38 m circle kept outside the rope rectangle (`specBorderDims`: HW + 2.1 /
  HL + 4.6, just outside where players can run: clampAthlete HW + 1.5 / HL + 4), out of `Arena.boxes` between 0.25 and
  1.7 m high (walls, stands, chairs) and within +-18 / +-22 m. V toggles the broadcast camera. guestFrame now also draws
  a spectator's frame before the first snapshots arrive (so they can walk about).
- Bodies: `SPW.people` (sid -> x, z, yaw, name, look; looks cached in `SPW.looks` across rematches) drawn by
  `specBodies` as AthleteRigs inside a turned wrapper (the rig faces -z, `facing = -1`, local velocity -> walk / shuffle
  clips, state 'menu') + a name tag sprite. The spectator sends 'wpos' {sid, x, z, yaw} ~7 Hz on the watch lobby
  ('whi' now carries sid + look). The watched player's game (`specFromViewer`) publishes 'wspec' (all positions) and
  'wlook' to its spectators and 'specs' / 'speclook' (its own spectators) to the match's other players (net.js routes
  them to `specNet`; a lobby host passes guests' on). Looks are re-sent every 5 s; people unseen for 3.5 s are dropped.
- The rope border (`specBorderShow`: instanced gold posts every ~2.4 m + one merged sagging rope, `specMerge` because
  the three bundle has no BufferGeometryUtils) shows for the spectator and for players while spectators are present.
  It is not a ball collider.

## v2.19.0 (auto-move never locks you, beach resort, shorter rank smoke + sparkles)
- Owner: auto-move sometimes wouldn't let you move (bad on a curving ball). `driveHuman` (sim.js): while you press a
  direction the magnet's pull is x `MAGNET_KEYS` (0.25), so your keys always move you; hands off, the full pull as
  before. sim-test 7b steers away from the magnet's spot near the ball and checks the player moves (old code: 9/26).
- Rank FX (`rankfx.js`, owner: the trails were very long and distracting): paddle wisps life 1.45 -> 0.6 s, crown
  0.95 -> 0.5 s, `follow` 0.85 (young smoke sticks to the emitter). New `RankParticles` (owner: sparkle + particle smoke
  in the paddle's colours): self-contained Points (works in the match and the Customize preview) - soft puffs
  (premultiplied, `rankFxPuffTex`) from the rim / crown tips that swell, rise and fade, and twinkling additive sparkles
  (`rankFxStarTex`) that spray off the face and arc down; colours = `RANKFX_STYLE[*].cols`; sizes in metres (the shader
  scales by the viewport height).
- Beach (owner: fill the blank sand with decorations and buildings like beachside hotels): `beach_resort()` in
  build_maps.py (called from `build_beach`, own RNG so the older props keep their places; `make_palm` split out of the
  palm loop): a hotel strip behind each end (|y| ~78, `tex_hotel` pastel facades, balconies + glass rails, roof signs
  without text, awnings, pools), three towers behind the dunes, a pier at each end, tiki bars, beach huts at |y| 54,
  loungers + umbrellas, a volleyball net, sailboats. Everything sits at |y| >= 32 or far inland, clear of players and
  spectators. Joined by material as `Resort_*` (in `COLLIDE_SKIP`). map_beach.glb 0.8 -> 1.8 MB, ~30k tris.

## v2.20.0 (graphics update 1: FPS readout, automatic resolution)
- Graphics upgrade in phases (owner: players look plasticky, maps flat, 120 FPS where possible; no Unreal now but keep
  work portable): design `docs/superpowers/specs/2026-12-06-graphics-upgrade-design.md`, baseline numbers
  `docs/superpowers/specs/2026-12-06-graphics-baseline.md`. Next: update 2 players, 3 maps (Wimbledon included, owner's
  choice, keeping everything the teammate built), 4 cheap live effects.
- `src/core/dynres.js` (pure, sim-test): `dynresUpdate(st, {dt, workMs, gpuMs})` learns the screen's refresh (240..50 Hz),
  0.5 s of late frames (or GPU > 90% of the frame) -> resolution -0.1 (floor 0.7), 3 s of headroom -> +0.1; a drop
  right after a raise doubles the wait (no flicker); hitches >= 0.09 s ignored.
- `src/render/perf.js`: main.js `loop` = perfBegin / `loopFrame` / perfEnd. CPU ms + GPU ms (EXT_disjoint_timer_query_webgl2
  when available, else "CPU only"), `Perf.frameInfo` = whole-frame draw calls / triangles (renderer.info.autoReset is
  off; perfBegin resets it), `#fpsMeter` (Settings -> Show FPS, `S.showFps`, local like quality), a line in the H panel.
  `applyGraphics` sets `Perf.basePr` and `perfSetScale(1)`; the controller scales the pixel ratio on High / Medium /
  Low only (Ultra = 1), in a match only. The owner's screen is 60 Hz: "could run ~N" shows the 120 FPS headroom.

## v2.21.0 (graphics update 2: players)
- `src/render/charmat.js` (after models.js): `charMatUpgrade(m)` (AthleteRig constructor + attachBottom, right after the
  clone) turns athlete materials into MeshPhysicalMaterial with the values in `CHARMAT` (skin: rough 0.62, spec 0.42,
  sheen 0.18; lips / eyes clearcoat; hair sheen; fabrics sheen, deeper weave normal; fabrics stay roughness 1). Skin
  patch `charSkinPatch`: wrap lighting from the sun with a warm edge (`CHAR_SSS`), faint colour blotches + grain and
  roughness noise on the rest-pose position. Low quality: no upgrade. Plain PBR numbers so they carry over to Unreal.
- Baked AO: `tools/bake_ao.py` (headless Blender, imports `Glb` from smooth_models.py) casts 48 rays per vertex at the
  bind pose (occluders: the mesh + BodyMx; hits on a surface's back are ignored) -> attribute `_AO` (three `_ao`,
  0 = open, so a mesh without it gets nothing), mark 'ao_v221'. `charMeshAO(o)` darkens indirect light by
  `CHAR_AO` (eyes 0.35, skin 0.8, hair 0.9, rest 0.85) and direct light by 35% of that. patch_athlete_glb.py runs it as
  step 6; **after re-exporting bottoms.glb / shoes.glb run it on them by hand** (with athlete.glb for the body).
- Shader chaining: `charHook` gives a material one onBeforeCompile (= `userData.charPatch`) + cache key `charMatKey`;
  the skin hide patch calls `charPatch` first, applyTopDesign chains `prev` and adds charMatKey to 'topdesign'.

## v2.22.0 (graphics update 3: maps)
- Baked AO lightmaps: `blender/bake_lightmap.py`, run by `export_map` itself (the usual rebuild command bakes too;
  PB_LIGHTMAP=0 skips, PB_LIGHTMAP_RES sets the size): static meshes within
  `REACH` 70 m (not Poly Haven `PH*` props / trees - instanced in the game - nor glass / leaves / screens) get a 2nd UV
  'LM' (Lightmap Pack, one atlas), Cycles AO (`AO_DIST` 2.5 m, 128 samples) -> `assets/lightmaps/lm_<id>.webp`
  (listed in maps.json per map). Bake 3-5 min per map at 4096. maps.js `loadMapAssets` loads it (`MapFX.lm`), and
  `mapSurfaceMat` gives meshes with `uv1` (not the stadium AdBoards: their own 2nd UV) the aoMap + `P.lmDirect` of it
  on direct light (gym 0.6). **A map rebuilt without the bake loses its 2nd UV: always bake when re-exporting.**
- `MAP_GROUND` (maps.js): ground materials get soft colour patches (world-space noise); natural ground (Grass, Sand,
  WetSand, StadConcrete, Path) also an anti-tiling blend with a turned / rescaled copy of its texture. Court Apron too
  (not on Wimbledon).
- (Replaced in v2.24.3 by Wimbledon's baked lightmap.) Wimbledon (teammate's, in code): `wimContactMat` darkened grass toward the surround walls / parapets and those walls
  toward the ground, from `WIM`; map_wimbledon.js unchanged.
- `rooftop_fill()` (build_maps.py, own RNG): walkways, benches, pergola bar + stools, stair hut, solar panels, potted
  trees, all outside the run-off. Fog starts nearer on park (70 m), beach / rooftop (90 m).

## v2.23.0 (graphics update 4: cheap live effects)
- `src/render/livefx.js` (after maps.js): only one-draw-call effects, no extra render pass (High keeps its 120 FPS budget).
  `LIVE_FX` per map: gym `shafts` (additive boxes from the right-hand windows, x 11.84 / y 7.4, along `dir`, fading with
  length and at grazing angles; `a` 0.6 - at 0.08 they were invisible, at 3 they washed the stands white) + dust `motes`;
  park pollen, beach sand specks (`liveMotes`: Points moved in the vertex shader by `uTime`, wrapped in their box).
  `liveFxBuild(id, grp)` from buildMapWorld (not on Low), `liveFxStep(dt)` from mapUpdate. Shader inputs to `pow` are
  clamped: a value a hair below 0 gives NaN, which `CleanShader` turns black (thin dark dashes along the beam edges).
- Contact shadows (every quality level): `contactShadowsBuild(n)` from rebuildPlayers, `contactShadowUpdate(i, rig)` from
  poseAthlete: a soft radial patch at the rig root, scaled by look.height, fading / widening as the root lifts.
- (v2.23.1) Ultra is removed: `OPTS.quality` is low / medium / high, saves on 'ultra' move to 'high' once (settings.js),
  the GTAO pass is gone from `Post`, and the automatic resolution runs on every level. Owner's Mac, Park: High ~75 could-run.

## v2.23.5 (Career stats tab, Lobby tab)
- Owner: the top bar's Ranked and Stats tabs became one "Career stats" tab (sAccount, sub-tabs Career stats / Match history
  / Account - Account holds sign-in, keep it), plus a "Lobby" tab first that goes home. Ranked (sRanked) is reached from
  Play -> Ranked, the home rank card and the page's "Ranked ladder" button. Don't bring the Ranked / Stats tabs back.
- `renderProfileTab` (cloud.js) = the stats page: record, on court, ranked 1v1 / 2v2, modes, career trophies (`.csTile` /
  `.csRank` CSS). New S.prof fields (DEF.prof defaults, 0 on old saves): hits, perfectHits, ralliesWon / ralliesLost,
  winners, errors (your team's, from Game.stats), longestRally, bestPower, streak / bestStreak, timePlayed (s). Your own
  hits / perfect (!edge && |dtc| <= 0.05, like the results card) / best power / rallies go into `Game.my` (main.js hit +
  rallyEnd) and `profileStatsAdd` (profile.js) adds them once per match beside profileMatchEnd (same skips: local, tutorial,
  spectating).

## v2.23.6 (fixes from the test agents)
- Eight test agents (bug hunt, AI balance, online, UI, code health, graphics, map art, character art) found these; fixed:
  serve hold resets the ball again (sim.js: v2.17 left `b.v = V3(); b.w = V3(); b.laser = null;` inside a comment, so a
  leftover laser ball could hang the serve; sim-test 74), ball trail stores a point per 1/60 s of game time (fx.js
  `fxTrailStep`; it was per drawn frame, so 30 FPS doubled its length), `.seg` pickers wrap, `kbd` no-wrap, Friends
  Refresh hidden signed out, Back goes home on a second press (menu.js), remote names escaped on the results card,
  lobby `_srv` notes only from the server (a guest could forge 'leave'), unseated guests' inputs dropped, `tourStateOk`
  (tour.js) validates a bracket broadcast, null / non-array messages ignored, dead serve-cam / helpers removed.
- Reported, NOT fixed yet (owner to choose): Amateur is a cliff for players (bot 0-30 vs Amateur+; AI levels 60-0 each
  step), ranked loss = half the win value so losing to a stronger player costs more and ranked vs CPU can be ground up,
  serves aimed on the centre / kitchen line fault (serve shortening), doubles AI two-bounce / body-hit faults, GPU memory
  grows ~36 textures per match (buildWorld / rebuildPlayers don't dispose), online: link drops while a slow PC loads,
  guest `ready` ignored when Sim.gen differs (45 s wait on rematches), friend codes need Supabase/PeerJS even with the
  match server up. (Cosmetics fitted at the default body shape: fixed in v2.24.0.)

## v2.23.7 (photoreal park, fence fix)
- Park props from Poly Haven: `blender/import_props.py` with `PB_PROP_SET=park` builds `blender/polyhaven/park_props.blend`
  (shrub_02 #b / #d variants - `aid.split('#')[0]` is the asset id -, wooden_picnic_table, street_lamp_01; the 1k shrub
  diffuse has no alpha, so the Alpha map is merged into an RGBA PNG first). `build_park` places them with `ph_props(fname)`:
  5 benches (seat on +Y; the facing vector in `place_props` points the BACK, so (1,0) / (-1,0) / (0,1) face the court),
  5 lamps, 2 picnic tables. Shrubs sit in oval wood-chip `mulch_bed`s (Poly Haven wood_chips, off the concrete path), also
  under the two flower beds; the old shrub loop's R draws are kept so later random placements don't move.
  map_park.glb + lm_park.webp rebuilt with the bake.
- Chain-link fences (every map, `chainLinkMat` in maps.js): the material came from glTF as blended, so `depthWrite` was
  false; the old code made it opaque but left that, and the ground drawn after it painted over the mesh (it only showed
  against sky / trees / benches). Now depthWrite true + a mip-aware cut-off: crisp wires up close, an ordered-dither
  screen door where the wires are under a pixel (they averaged below alphaTest 0.4 and whole panels vanished far away).

## v2.24.0 (cosmetics built in Blender)
- Owner: the code-built cosmetics should be rigged to the skeleton in Blender. `blender/build_cosmetics.py` builds every
  procedural piece as a skinned mesh on the athlete's skeleton -> `assets/models/cosmetics.glb` (listed in maps.json
  "core"): `Blender --background blender/athlete.blend --python blender/build_cosmetics.py` (`-- --save` also writes
  blender/cosmetics.blend). It measures the FINAL athlete.glb (`Glb` from tools/smooth_models.py), so **re-run it after
  every athlete.glb change** (Blender export, patch_athlete_glb.py, smooth_models.py, bake_ao.py).
- Objects: `CosHair_<afro|curls|mohawk|spiky>`, `CosHead_<halo|catears|horns|partyhat|viking|headphones>`, `CosCrown`,
  `CosGlasses_<style>`, `CosEars_<style>`, `CosWatch_<style>`, `CosNeck_<style>_<top>` (one per top, the path follows
  that top's neckline; silver = the gold mesh with `Cos_Silver`). Shape keys: `slim` / `strong` / `curvy` (body types:
  the glb's body morphs default to 1.0, so the old runtime fit measured all three at once), `hair_<id>` on fun headwear +
  the crown (fitted over each hair), `over` on watches (long sleeves). Head pieces are rigid on `head`; necklaces /
  watches copy the nearest skin / top point's weights. Materials are named `Cos_*`; the game replaces them (`COS_MATS`,
  tinted per look like before).
- Runtime: `AthleteRig.bindExtra(src)` binds a cosmetics.glb mesh to the rig's bones by name (like attachShoe) and copies
  `morphTargetDictionary`; `cosApply` (end of setLook) picks the objects, sets materials + morph influences. The crown's
  rank-FX anchor (`rig.crown`, `crownTips`, `crownR`) comes from the node extras `pb` (JSON: centre / tips / r per hair,
  offset per body type), placed with `headRestInv`. `cosTube` stays (fx.js uses it).

## v2.24.1 (no slow motion before a shot)
- Owner: remove the slow motion before a shot. Gone: the focus slow-mo (time eased to 0.55x while a local player's ball
  arrived), the kitchen-battle `BATTLE_SLOW` (battles are off anyway), the movement boost, `FX.focus`, the contact-time
  prediction that only drove them (`HUD.meter`, `meterTime`, `predictContactTime`), the Settings row and the `focus`
  default (old saves keep an unused `focus` key). The finale's slow motion (`FX.slowmo`) and replays' slow speeds stay.
  The Unreal port (PickleGame hud / settings / spectate) dropped the same. Don't bring it back without the owner.

## v2.24.2 (Blender crowd + ball machine)
- Owner: the crowd and the tutorial ball machine were the last physical things built from code primitives (capsule fans,
  box machine). `blender/build_crowd.py` (`Blender --background --factory-startup --python blender/build_crowd.py [--
  --preview]`) writes `assets/models/crowd.glb` and `assets/models/ballmachine.glb`. (Wimbledon itself followed in v2.24.3.)
- Fans `CrowdFan_<short|long|cap|bun>` (~600 tris) + `CrowdFan_<style>Lo` (~340) for seats more than `CROWD_NEAR` (10 m)
  from the court's edges, all of them on Low: 8 InstancedMeshes (`buildCrowd`, maps.js). Origin = the seat point the maps
  store, facing three +Z; feet rest on the step below (stands are 0.85 m deep x 0.42 m high rows - keep that if you
  change a stand). No textures: vertex colour R = part ((p + 0.5) / 8: shirt, skin, hair, trousers, shoes, cap, shins),
  coloured per fan by instance attributes (aShirt from the map palette, aSkin / aHair / aPants / aAcc, 30% bare legs).
  Shape key `cheer` (stand in front of the seat, arms up) is copied into `aCheer` / `aCheerN` (`crowdFanGeometry`) and
  driven by `uExcite`: each fan stands at its own threshold (30% stay seated), bounces, sits back down as it fades.
  Seat variety uses a mixed hash: a plain multiplicative hash repeated the 4 styles every 4 seats (stripes).
  crowd.glb is in the stadium + wimbledon asset lists (maps.json), loaded in loadMapAssets as `Models.crowd`.
- Ball machine (`Models.core.machine`, maps.json core): launches along +Z; the feed starts 0.25 m in front at 0.95 m,
  inside its chute; `MachineBall` takes S.ballColor. tutBuildProps clones it. The PickleGame test stubs `Models`.

## v2.24.3 (Wimbledon built in Blender)
- Owner: make the Wimbledon map in Blender too. `blender/build_wimbledon.py` (the v2.16.1 twin of the teammate's
  map_wimbledon.js: same names, sizes, materials, seats, canvas textures) is now the map's source and goes through
  `build_maps.export_map` like every map: `assets/models/map_wimbledon.glb` + baked AO `assets/lightmaps/lm_wimbledon.webp`
  (~3-5 min; `Blender --background --factory-startup --python blender/build_wimbledon.py`). map_wimbledon.js,
  `wimbledonScene`, `WIM`, `wimContactMat` (replaced by the bake), `mergeSimple` and unreal/assets/map_wimbledon.glb are gone;
  unreal/tools/export_assets.py converts the map like the others.
- Differences from the code-built scene: the lawn stops just under the stands' parapets (it was a 91 m square under the
  whole bowl; same UVs at every point, so the stripes keep their phase) so the bake spends its pixels on visible grass;
  the clock disc is left out of the bake (`WimClock` in bake_lightmap SKIP: its triangle-fan wedges showed seams).
- `wimbledonMesh` (maps.js) draws the glTF like the JS did: WimGrassStripes (unlit) / WimGrassWear (lit) blended overlays
  with polygon offset -2 / -3 and renderOrder 1 / 2, WimCeilingGlass unlit double-sided. Checked against the old map from
  7 fixed cameras (mean pixel difference 0-2 of 255, the close-ups show the baked contact shading), same 226 colliders,
  6196 seats and mesh names.

## v2.25.0 (item shop, coins, auras)
- Owner asked for: a shop paid with coins earned by winning (easier CPU = fewer coins), plainer items cheaper than rarer
  ones (legendary "like 1350"), a full catalog + 4 daily deals, a free daily coin claim on the home screen, new cosmetics
  (auras "always on but kept low", new shoes, more effects), some pack items moved into the shop, Unreal too, item
  pictures as real models instead of emojis. Buying happens ONLY on the Shop screen (owner rejected buying in Customize).
- `src/core/shop.js` (pure; sim-test + PickleGame `shop`): `SHOP_PRICE` 150 / 400 / 900 / 1350 by `RARITY`,
  `COIN_WIN` {easy 10, medium 25, hard 45, legend 70}, `COIN_ONLINE` 50 / `COIN_RANKED` 60 (only with a human opponent),
  `DAILY_COINS` 50, `STARTER_COINS` 250, `dailyDeals(day, owned)` (4, fixed per day), `shopPrice`, `buyItem`,
  `coinsForMatch`. Nothing for losses / practice / tutorial / hacked matches. S.prof: coins, coinDay, coinGift, dailyDay.
- Shop screen `sShop` (`src/ui/shop.js`, top-bar tab between Customize and Career stats): deals + category grid,
  try-on (`UI.tryOn`), effects play in the court showcase, Buy -> Confirm (3 s) -> Equip. Item ids are `kind:value`
  like the packs (`PACK_ITEMS` in packs.js); `itemOwned` = free or bought / pulled.
- Item pictures (`src/ui/itempics.js`): `itemPic(id, look, size, key)` renders the item on a shared rig (one job at a
  time: `compileAsync` + `readRenderTargetPixelsAsync`; a synchronous read stalled 0.25-2.4 s), LRU `PIC_LRU` 160,
  effect pictures borrow the fx pools (`picWithFx`) and are skipped during a match. Test on the real GPU (ANGLE Metal):
  swiftshader frame times mean nothing.
- Auras: rules in `src/core/aura.js` (`AURA_LOW` 1.0 / `AURA_HIGH` 1.9 m, `AURA_EASE` 0.4 s, `auraStep`, low while
  `Match.state` is 'rally' or 'serving'), drawing in `src/render/aura.js` (`auraUpdate` from poseAthlete, `auraReset` from
  rebuildPlayers, `auraEmitAt` for the showcase, `auraPicFrame` for pictures): a ground ring per player + PFX particles
  + a soft haze; every spawn is clamped under H (`auraSpawn`). Low = ring only; not tied to the Rank effects switch.
  Look field `aura`. Owner: keep it low in rallies.
- New effects (fx.js): trails smoke / hearts / comet (trails may set `width` / `fade`), point-win bubbles / coins /
  shockwave (`PIC_WIN_T` in itempics.js sets their picture frame), walkouts petals / ice / pixel; particle atlas 4 x 3
  (`PT.heart` 8, `coin` 9, `bubble` 10, `petal` 11; the shader's row maths assumes 3 rows). Paddle topo / aurora,
  ball checker / lava (`BALL_SKINS` ids 7 / 8).
- Shoes retro / knit / strap (build_shoes.py `MODELS`; `upmat` / `accmat` pick the Shoes_suede / Shoes_knit /
  ShoeAccent_suede materials, which the game makes matte with a sheen; `straps` = instep straps via `arch_over`). After
  re-exporting shoes.glb run tools/bake_ao.py on it (with athlete.glb) and unreal/tools/export_assets.py.
- Browser checks used (scratchpad, not committed): coins, pics, shop, aura, fx and shoe checks on headless Chrome.

## Supabase (v1.6)
- `src/cloud.js` (+ vendored `src/vendor/supabase.js`, supabase-js 2.119.0 UMD): project
  `bzpugqbtftdnrxbgesjk`, publishable key in `CLOUD_URL` / `CLOUD_KEY`. Accounts are optional, email + password only
  (the game runs from file://, so no OAuth / magic links). Look + settings sync (`profiles.look/settings`; `quality`
  and `p2` stay local), `cloudRecordMatch()` once per match from `gameOver()` (`Game.recorded`), Stats / Leaderboard
  in the Account screen (`sAccount`).
- Online codes: Supabase Realtime broadcast + presence channel `pb3d-<CODE>` (`cloudHostCode` / `cloudJoinCode`); the
  PeerJS broker is the fallback. Online names travel in the offer / answer and the `hello` message (`Net.peerName`).
- `supabase/schema.sql` is the source of truth for the DB (idempotent; RLS on everything). It was validated on a
  local PostgreSQL (pgserver) with stub `auth.users` / `auth.uid()`; the user runs it in the SQL editor
  (`supabase/README.md`). Don't create test accounts on the user's project without asking.

- Supabase MCP (plugin `supabase`) is connected in Claude Code for project `bzpugqbtftdnrxbgesjk`. Nov 30 2026:
  migration `tighten_privileges` (revoke default TRUNCATE/TRIGGER/REFERENCES on the tables, no API EXECUTE on the
  trigger functions), mirrored in schema.sql. Remaining advisor warnings are intended (`username_available`,
  `get_leaderboard` are SECURITY DEFINER RPCs) plus leaked-password protection (a dashboard Auth setting). Dry-run
  changes inside an uncommitted `begin; ...` first, and ask before applying to the live project.

- Password rules live in the Supabase dashboard (10+ chars, lower/upper/digit/symbol since Nov 30 2026); `PASS_RULE`
  in cloud.js mirrors them for the form's hint + plain-English messages (`passProblems`, and `cloudErr` rewrites
  Supabase's weak-password errors). Keep the two in step.

## Quick match (v1.7)
- Play → Find match: `quickMatch()` (main.js) + lobby `mmStart` / `mmPair` (cloud.js). Searchers track presence
  `{id, t, v, busy}` on 'pb3d-lobby'; every client sorts the free same-version searchers by (t, id) and pairs
  1-2, 3-4...; the earlier one hosts (`mmHost`, answers via `netAnswerOffer`), the later one offers (`mmOffer`).
  A failed attempt -> `mmRetry` (skips that partner for 20 s). `MM_WAIT` (30 s) -> AI at `S.diff`. `Net.relay` is
  `{close:mmConnected}` while pairing, so `netWire`'s relay close on open = leave the lobby. Tested with 2, 3 and 4
  tabs (pairs form in 5-9 s; an odd one out gets the AI at 30 s).

## v1.7.3 / v1.7.4
- Quick match uses trickle ICE over the lobby (`mmPeer`: offer / answer sent at once, `ice` broadcasts). Waiting for
  full ICE gathering (up to 4 s per side on real networks) outran the attempt timer -> "found X" then back to
  searching. A searcher that receives an offer before its own pairing runs accepts it (`mmOnOffer`). Test slow
  networks with a dead STUN server pushed into `NET_STUN` (`SLOW_ICE=1` in the two-tab harness).
- AI: holds its receiving spot until the serve is struck (`aiBase` returns its position outside 'rally'; the
  serve-time `lastGoal` reset). It used to follow ball.x * 0.45 (the server's hand) toward the middle.
- Kitchen battles: a human's battle shot goes where they aim (PERFECT exact, GOOD 40% toward the opponent); the AI
  goes wide with `DIFF.*.battleWide` (0.1 / 0.25 / 0.3).

## v1.8
- v1.8.1 body: the VISIBLE body is the user's Mixamo mannequin `blender/mixamo/Ch36_nonPBR.fbx`, fitted by
  `blender/mixamo_body.py` onto the SAME skeleton (clips / IK unchanged): bones mapped onto our joints (T -> A pose,
  limbs stretched along their axis), joint seams ("cracks": tight rings of < 4 mm edges at neck, shoulders, wrists,
  waist, ankles) rebuilt by a per-seam cylinder refit, right fist solved per finger around the handle (Mixamo's 4th
  finger bone is a virtual end bone), `FIST` from the fit, Mixamo's own skin weights (`body_weights`, jaw firmed to
  the head bone). It keeps its own head: jaw lifted a little, front of the face subdivided and sculpted
  (`face_features`, `FDZ` = features sit lower than on the old head), and `head_point()` raycasts the mannequin head
  from HC, so eyes / brows / lips / ears / every hair style and hat sit on it. Muscle definition (`define_muscles`,
  geometric unsharp mask) only where skin shows (forearms, lower upper arms, knees, calves).
- CLOTHES are still cut from the old skin-modifier body (the "reference body": P, ME0, regions, shells - all v1.7.4
  code). The mannequin is then pulled radially toward its nearest bone wherever it sticks out of the reference surface
  by more than the thinnest garment worn there allows (`tol`, armpit crease -1 cm), the covered faces are deleted by
  the reference body's `cover` mask (nearest vertex), and it replaces the reference body as 'Body'. Things tried and
  rejected: cutting clothes from the mannequin itself (its big chest / narrow waist made every top a lumpy bodice;
  drape / hanging tubes pleated), conforming to garment surfaces (pushed vertices the wrong way).
  `PB_BODY=skin` builds the old body only. Realistic is the default style since v1.8.1 (`styleV18` one-time switch).
- Ball vs players (`bodyCollide`, sim.js): capsule per athlete (`BODY_CAP`). A live ball hitting a player = that
  player's fault ('BODY HIT') and it bounces off; if the player is mid-swing (contact due within 0.1 s) it's a block
  volley instead (`applyHit(..., {block:true})`), except a deliberate AI whiff.
- Human mishits stay near the aim (`skill.human` in `contactShot`: yaw x0.35 capped at 0.09 rad, small scatter, edge
  hits weak but aimed). The AI keeps its difficulty errors.
- Battles: zone KITCHEN + 1.5, AI comes up to the kitchen when you do (`aiBase`), netRush easy 0.35 / medium 0.75.

## v1.8.2 (hand grips)
- Fist: everything past the wrist is rigid to `hand.*` (`body_weights`): partial forearm weight opened the fist when
  the wrist turned onto the paddle. Fingers are closed toward the middle finger before curling (`PRE` in
  mixamo_body.fit) and the left hand rests loosely cupped. `GRIP_AT` 0.52 (at 0.7 the ~11 cm fist hung off the butt).
- Below the neck the mannequin uses the SAME weights as the clothes (nearest reference-body vertex), so posed skin
  doesn't push through garments; head / hands keep the mannequin's weights.
- Support (left) hand on the paddle (models.js, leftIK branch): wrist at the lower face behind it (`nb` = face normal on
  the body's side, with hysteresis - the normal flips on backhands); the hand gets the SMALLEST turn that lays its
  palm or back flat on the face (< 90 deg from the clip, eased), blended in WORLD space after `blendIK`. Full
  'palm toward paddle' targets were ~180 deg from the clip and flipped mid-blend (audit pop_hand.L 166 deg).
  Check with the pose audit (scratchpad runaudit2 / audit2.js): pop_hand.L is back to ~40-66 (the 60s are the audit's
  own pose restarts at swing start).

## v1.8.3
- `SPEED_CAP` (swing.js): one launch-speed cap per shot type, normal / power, the SAME for players and the AI
  (normal ground 16.5, power ground 22, serves 15.5 / 18 m/s...). `contactShot` re-solves an over-cap ball with a
  longer flight time, then hard-clamps. The hard AI's perfectly timed deep shots reached 22.5 m/s (players ~19-20).
  Kitchen-battle shots keep their own level-based speeds (same table for both sides).

## v1.8.4 (power grip)
- Right fist is solved "fist first" (mixamo_body.fit): each finger lies on a circle of radius handle + finger
  thickness (chord angles from the phalanx lengths, a little extra knuckle bend per finger), the handle axis is the
  line through those circles' centres, the hand turns (~40 deg, smallest rotation) so that axis = GRIP_DIR, the
  thumb lies along the open side of the fist pointing up the handle, and palm vertices inside the handle are pushed
  onto its surface. `handle_r` 0.0225 = the in-game grip (overgrip ridges ~2.05 cm) at the character's 0.92 scale
  (the paddle isn't scaled with the body). Check with a cylinder on grip.R (scratchpad rblend.py HANDLE=1) and in game
  with a camera following grip.R (scratchpad handcam.js).
- Left support hand: its final world rotation is eased (k 22) - clips can switch abruptly when a swing ends.

## v1.8.5 (support hand)
- Left hand rests nearly flat, thumb tucked beside the index finger (it stuck out of the palm plane and poked
  through the paddle). In the ready stance it lies on the BACK of the face (body side), over the lower-middle of the
  face (at the narrow throat its fingertips poked out as loose dots): palm or back flat on the face (smallest turn
  from the clip), wrist placed from the hand's measured rest frame (`lhFingerRest` / `lhPalmRest`, measured from the
  mesh - the hand bone doesn't run along the fingers), 3.8 cm behind the face. The target is eased (k 10)
  body-relative: a jump at swing end flipped the arcade elbow (audit pop_upperarm.L 167 deg).

## GitHub
- Private repo https://github.com/doggycheeks/smashball (branch `main`), pushed with the GitHub CLI at `~/.local/bin/gh`
  (not on PATH; logged in through the browser). Not tracked (.gitignore): `dist/`, `assets/js/`, `*.blend(1)`, the
  Mixamo FBX, `blender/previews/`, `.mcp.json`. A fresh clone can build the game (`assets/models` is tracked) but not
  rebuild the character without `blender/mixamo/Ch36_nonPBR.fbx`. When to push: see "Services and the owner's
  preferences" above. The GitHub
  plugin's MCP server needs `GITHUB_PERSONAL_ACCESS_TOKEN` and isn't set up; `gh` covers it.

## Next up
- Nothing scheduled. Ideas: photoreal props for the other maps (park done in v2.23.7), doubles.
- **Unreal port** (owner wants one; browser game stays the live game): `unreal/ROADMAP.md` = plan, progress and the
  "later" list. `unreal/PickleCore/` = src/core ported to C++17 (no UE dependency), checked against the JS by
  `unreal/PickleCore/test/run.sh` (seeded random numbers, whole AI-vs-AI matches identical). A change to src/core/*.js
  should be carried over there. `unreal/PickleGame/` (Dec 2026) = the rest of the game's logic (save file + migrations,
  XP / titles, career, ranking / packs, Survival ladder, camera director, match flow / setup / controls, the online
  protocol, replays, modes, tutorial, lobbies, tournaments, spectating, HUD text, sound cues; README lists file <-> JS
  file) in C++17 on top of PickleCore, checked against the browser game's own JS by `unreal/PickleGame/test/run.sh`
  (built with `-ffp-contract=off`: fused multiply-adds round differently from JS). **A change to the game's logic in
  settings.js / profile.js / career.js / ranked.js / ranking.js / packs.js / shop.js / aura.js / dynres.js / main.js / net.js / lobby.js /
  tour.js / spectate.js / specwalk.js / ui/modes.js / tutorial.js / hud.js / audio.js / weather.js / the camera code in
  fx.js / replay.js should be carried over there too** (or noted in your log). `unreal/DinkUE/` (Dec 9 2026)
  = the UE 5.8 project, Milestone 1 (grey-box first playable, you vs the AI; its README has the controls, `build.sh` /
  `package.sh` and the `-dinkauto` / `-dinkbot` test switches). PickleCore's sources are compiled INTO the game module
  (wrappers in Source/DinkUE/Private/Core, which `#undef PI`); everything is built in code on the engine's Entry map.
  Since Dec 9 2026 it loads the six real maps and the real athletes (`Private/Rig/` = models.js's AthleteRig in C++, checked against the JavaScript by `unreal/DinkUE/Tools/rigtest/run.sh`; **a change to AthleteRig in models.js should be carried over there**). Unreal needs Xcode's Metal Toolchain (`xcodebuild -downloadComponent MetalToolchain`). Assets for it: `python3 unreal/tools/export_assets.py` writes Unreal-importable copies
  (PNG textures instead of webp, WAV instead of m4a, music / ambience cut to their loop) into `unreal/assets/ue/` (not
  committed; re-run after asset changes), checked by `unreal/tools/check_assets.py` (+ its `--blender` half).
- **Blender MCP:** registered for this project in `.mcp.json` (`uvx mcp-for-blender`, same as the Claude Desktop app;
  the add-on `blender_mcp.py` is installed in Blender 5.2). It needs Blender open with the add-on's server started
  (N-panel → BlenderMCP → Connect). Headless Blender (`Blender --background ...`) still works for batch builds.

## Character style
- Removed in v2.15 (owner): the Arcade (chibi) style - `BODY_STYLES.arcade`, `CHIBI` bone scales, jump shots, the
  arcade camera, the Settings row and its hit / bounce / confetti / glow effects are gone. There is ONE body style:
  `BODY_STYLES.realistic`; `setBodyStyle()` (no argument) resets the body numbers. `S.style` stays in saves, always
  'realistic'. Don't bring the style back without the owner.

## Known limitations
- Split-screen has no post-processing (bloom and grade only run with a single view).
- The tutorial is single-player (mouse + keyboard controls only).
- An imported custom model has no swing animation of its own: the paddle follows the hidden athlete's hand.

## Gotchas
- **Paddle drawing:** the hitbox paddle follows the swing path; the DRAWN paddle is `AthleteRig.update()`'s return value,
  taken from the hand after IK (the body lunges/hops/crouches toward an out-of-reach paddle first). Never draw the
  hitbox pose directly or the paddle floats out of the hand. Paddle size = `PADDLE_SCALE` (per style) x height slider.
- **Hidden screens/overlays** are only faded out. `.btn` sets `pointer-events:auto`, so index.html has a rule that
  turns clicks off for everything inside `.screen:not(.on)` / `.overlay:not(.on)`. Keep it, or invisible buttons
  (pause → Restart / Quit) catch clicks during play.
- **Rebuilding a map:** run Blender headless.
  ```
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-expr "import sys; sys.path.insert(0,'blender'); import build_maps as B; c=B.build_gym(); B.export_map('gym', c)"
  ```
  This exports `assets/models/map_gym.glb`. Then run `python3 tools/build.py`. Use `B.bake_sky(...)` for skies; the
  settings are in `SKIES`. `build()` skips the bake for maps that have a photoreal sky (`sky_<id>_bg.webp`); after
  re-running `blender/import_skies.py`, copy its printed `bgScale`/`horizon` values into `SKY_BG` in `maps.js`.
- **Athlete clips:** edit `blender/pb_anims.py`, then re-author on the saved rig (no geometry rebuild): open
  `blender/athlete.blend` headless, delete the actions + NLA tracks, run `pb_anims.build_all(rig)` and
  `pb_lib.export_glb('athlete.glb', <mesh + armature objects>, animations=True)`. Constant tracks export as 2 keys.
- If you build in the user's live Blender, use a temporary scene and delete it afterwards. Don't wrap the glTF export in
  `temp_override`, because it crashed Blender.
- **Coordinates:** Blender is Z-up and the game is Y-up. Blender (x, y, z) becomes three (x, z, −y).
- **Screens and banners:** these are planes the game draws on (`Jumbotron*`, `Banner*`). `faceCourt()` in
  `src/render/maps.js` turns them toward the court and sets their UVs, so their export orientation doesn't matter.
- **Simulation:** it runs on a fixed 1/120 s tick. The `src/core/` files have no THREE or DOM dependency and are tested
  headlessly by `tools/sim-test.js`, which should report 95 passing tests (v2.25.0).
- **Generated files:** `assets/js/` is generated by the build, and `src/audio_manifest.js` by `tools/make_audio.py`.
  Never edit them by hand.
