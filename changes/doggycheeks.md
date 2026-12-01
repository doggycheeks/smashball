# Change log: doggycheeks
Last read: (no other logs yet)
Working on: v2.2 on branch doggycheeks/v2.2-features (draft PR): charge-to-hit + serve power bar, online 2v2 lobbies (any mix of players and CPUs), signature moves, personalities, practice modes, gamepad / key rebinding / camera distance, ranked tiers, unlockable cosmetics + custom model import. Touches src/core/, src/main.js, src/net.js, server/relay.py, the UI.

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
