// ======================= CONSTANTS =======================
// Units: meters, seconds, radians. Net plane at z = 0. The human plays the +z half,
// the AI plays the -z half. Core files (src/core) use no THREE and no DOM so they can be
// tested headlessly (tools/sim-test.js).

// Regulation court: 20 ft x 44 ft measured to the OUTSIDE edges of the lines.
// v2.18: `let`, so Mini Pickleball can shrink the court for one match (setCourtScale; everything reads them live)
let HW = 3.048;             // half width  (10 ft)
let HL = 6.706;             // half length (22 ft)
let KITCHEN = 2.134;        // non-volley zone depth (7 ft), the line belongs to the zone
const LINE_W = 0.0508;      // 2 in lines
let NET_POST_X = 3.353;     // posts 22 ft apart
const COURT_REG = {HW, HL, KITCHEN, NET_POST_X};
let COURT_S = 1;            // current court scale (1 = regulation; Mini Pickleball MINI.scale)
function setCourtScale(s) {
  COURT_S = s || 1; HW = COURT_REG.HW * COURT_S; HL = COURT_REG.HL * COURT_S; KITCHEN = COURT_REG.KITCHEN * COURT_S; NET_POST_X = COURT_REG.NET_POST_X * COURT_S;
}
const POST_R = 0.04;
const NET_H_CENTER = 0.864; // 34 in at the centre
const NET_H_POST = 0.914;   // 36 in at the posts
const FOOT_R = 0.12;        // how far a foot reaches from the body centre (kitchen checks)

// Ball. Regulation radius is 0.037 m; it is drawn and simulated ~30% larger so it reads
// on screen. Physics and visuals use the same radius, so what you see is what collides.
const BALL_R = 0.048;
const GRAV = 9.81;
const AIR_K = 0.026;        // quadratic drag, a = -k |v| v (perforated balls are draggy)
const MAGNUS_K = 0.0012;    // a = k (w x v)
const SPIN_DECAY = 0.35;    // fraction of spin lost per second in flight
const BOUNCE_E = 0.64;      // vertical restitution (regulation drop test ~0.62-0.66)
const BOUNCE_MU = 0.45;     // court friction
const ROLL_DECEL = 0.9;
const CONTACT_R = 0.012;    // radius of the ball's contact patch for line calls

// Fixed-timestep simulation: 120 Hz ticks, 4 ball substeps each (480 Hz collision checks).
const TICK_HZ = 120;
const TICK = 1 / TICK_HZ;
const SUBSTEPS = 4;
const SUB_DT = TICK / SUBSTEPS;

// Athletes
// Body scale (v0.8): athletes are drawn and simulated at 92% of the 178 cm model (164 cm at height 1.0),
// so they read smaller next to the regulation court. Every body-relative height and reach below uses it.
// v2.15: one body style (the v0.9 - v2.14 Arcade chibi style was removed, owner). setBodyStyle() resets the
// body-relative numbers before a match. BODY_S scales the body's heights, BODY_W its sideways reach (arm + paddle).
let BODY_S = 0.92, BODY_W = 0.92;
let OVERHEAD_Y = 1.7 * 0.92;   // contact above this is a smash
let MAX_Y = 2.4 * 0.92;        // highest contact the athlete can reach
let COMFY_Y = 1.5 * 0.92;      // above this a contact starts to be awkward
const BODY_STYLES = {
  realistic:{s:0.92, w:0.92, paddle:1.25, over:1.7 * 0.92, maxY:2.4 * 0.92, comfy:1.5 * 0.92, rig:0.92, readyY:0.64}
};
const P_SPEED = 4.0;        // run speed m/s (v0.9.2: was 5.0, players felt too fast)
const P_ACCEL = 20;         // m/s^2 (heavier starts and stops)
let REACH = 1.1 * BODY_W;   // body axis -> paddle face centre at full stretch (arm + lean)
function setBodyStyle() {
  const st = BODY_STYLES.realistic;
  BODY_S = st.s; BODY_W = st.w; REACH = 1.1 * BODY_W; OVERHEAD_Y = st.over; MAX_Y = st.maxY; COMFY_Y = st.comfy;
  PADDLE_SCALE = st.paddle;
}
// v1.8.9 dives: a human swing at a ball out of reach becomes a layout dive (players only; the AI keeps its lunge).
//   reach:   how much further than REACH a dive gets the paddle (x BODY_W: ~1.2 m for a 164 cm athlete), so the
//            longest dive puts the paddle ~2.2 m from where the player stood
//   speed:   the body's speed through the air (m/s). v2.12.2 (owner: dives sped up and flew at the ball super fast): every
//            dive travels at this one steady speed after a short push-off (ramp s); a press with time to spare waits and
//            launches later instead of covering the gap faster. It was a launch that kept accelerating, up to ~7 m/s at
//            contact. A late press can't dive far (the body has no time to get there)
//   minGain: closer than REACH + this is a stretch, not a dive
//   power:   how much of the shot's power a diving hit keeps; scatter: extra spread on it
//   down / up: seconds lying on the court after the slide / getting back up
//   tc:      the ideal press for a dive comes this long before the ball arrives (a dive needs a longer wind-up than a
//            stroke's 0.2 s: load and push off), and the timing meter shows it
const DIVE = {tc:0.3, reach:1.3, speed:5, ramp:0.1, minGain:0.15, maxY:1.25, power:0.6, scatter:1.35, down:0.3, up:0.65};   // (v2.12 down 0.45 / up 0.5 -> 0.3 / 0.65: the same recovery, a slower, smoother get-up)
// v2.2 signature moves. Each player has a meter (a.sig, 0..1) that fills from good hits and won points (SIG_GAIN); when it's full the player can arm the move (F) and the next hit uses it (then it's empty).
// The move is part of the look (look.sig, chosen in Customize). DIFF.*.sigGain scales an AI's meter, sigUse = the
// chance it arms a full meter on a swing.
const SIGS = {
  super:{name:'Super Strike', desc:'A blistering flat drive, far faster than any normal shot', col:0xff5a1f},
  freeze:{name:'Freeze', desc:'Press F any time in a rally: the ball stops dead wherever it is for a second, then carries on', col:0x7fdcff},
  feather:{name:'Feather Drop', desc:'Floats over the net and dies in the kitchen', col:0xc8ffb0},
  thunder:{name:'Thunder Smash', desc:'Crushes a high ball into the court (or a heavy topspin drive)', col:0xffe14a},
  moon:{name:'Moonball', desc:'A sky-high lob that drops onto the baseline', col:0xd0c4ff},
  banana:{name:'Banana Drive', desc:'Bends far through the air and kicks sideways on the bounce', col:0xffd23f}
};
const SIG_FREEZE_T = 1.0;   // v2.3.1: how long Freeze holds the ball (used at once with F, wherever the ball is)
// v2.8.4 (owner: the AI's move came far too early): every meter fills slower and the AI's only from its really clean
// hits (perfect = clean timing AND the sweet spot). Was perfect 0.12, good 0.06, hit 0.07, point 0.15.
const SIG_GAIN = {perfect:0.06, good:0.03, hit:0.05, point:0.10};   // hit: a player's clean hit (v2.3, no timing grades)
const HIT_GRACE = 0.05;     // hitbox stays live this long after the swing's active window
const BALL_HIT_CD = 0.15;   // after any contact the ball can't be struck again for this long

const DIFF = {              // AI tuning
  // spread: how wide (m from the centre line) it aims rallies · attack: chance to drive a high ball hard · curve: chance to add sidespin
  // react: seconds before it responds to your shot (human-like; v1.5.7 it really waits, +-30 ms per shot)
  // lunge: how far past normal reach it will stretch / dive for a ball (x REACH)
  // battle: [min, max] kitchen-battle returns before it cracks · battlePerfect: chance an AI battle return is PERFECT (speeds it up)
  // battleWide: chance an AI battle shot goes wide of your body (toward the sideline) instead of at your hip
  // dive (v1.9.0): chance it dives for a ball it can't reach any other way (same dive rules and weaker hit as players)
  // v2.8.4: mishit = chance a shot meets the paddle off the sweet spot · mistime = s.d. of its per-shot timing error (s;
  // its swing used to be fitted to the ball exactly: ~93% perfect timing at Pro) · superMiss = chance it can't get a
  // paddle on a Super Strike laser at all (before: Rookie / Amateur / Pro / Legend returned ~15 / 40 / 45 / 50%)
  // v2.17.1 nerf: mistime 0.045 / 0.032 / 0.024 / 0.018 -> 0.28 / 0.2 / 0.16 / 0.13 (with AI_FREE / AI_TIME_YAW in swing.js):
  // 'Perfect timing' hits (AI vs AI) ~73 / 90 / 95 / 97% -> ~42 / 49 / 59 / 66%
  easy:   {iq:0.15, spread:1.3, speed:2.75, react:0.32, timing:0.050, miss:0.06, scatter:1.25, power:0.70, judge:0.9,  dink:0.25, netRush:0.35, attack:0.15, curve:0.04, lunge:1.12, battle:[2, 3], battlePerfect:0.3, battleWide:0.1, dive:0.35, sigGain:0.4, sigUse:0.25, mishit:0.45, mistime:0.28, superMiss:0.65},
  medium: {iq:0.45, spread:1.85, speed:4.0, react:0.23, timing:0.026, miss:0.012, scatter:0.85, power:0.85, judge:0.35, dink:0.45, netRush:0.75, attack:0.45, curve:0.10, lunge:1.3, battle:[4, 5], battlePerfect:0.45, battleWide:0.25, dive:0.65, sigGain:0.6, sigUse:0.45, mishit:0.32, mistime:0.2, superMiss:0.7},
  hard:   {iq:0.75, spread:2.35, speed:4.6, react:0.17, timing:0.013, miss:0.004, scatter:0.55, power:1.0,  judge:0.08, dink:0.6,  netRush:1.0, attack:0.75, curve:0.16, lunge:1.4, battle:[6, 8], battlePerfect:0.6, battleWide:0.3, dive:0.9, sigGain:0.7, sigUse:0.65, mishit:0.22, mistime:0.16, superMiss:0.66},
  // v2.0 Legend: above Hard (shown as Rookie / Amateur / Pro / Legend)
  legend: {iq:0.92, spread:2.55, speed:4.9, react:0.13, timing:0.008, miss:0.002, scatter:0.42, power:1.0,  judge:0.05, dink:0.65, netRush:1.0, attack:0.85, curve:0.2, lunge:1.45, battle:[8, 10], battlePerfect:0.7, battleWide:0.35, dive:0.95, sigGain:0.75, sigUse:0.85, mishit:0.15, mistime:0.13, superMiss:0.56}
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth01 = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.4142; // ~N(0,1), bounded

// Net top sags from 36 in at the posts to 34 in at the centre (parabolic approximation).
function netTopAt(x) {
  const u = Math.min(1, Math.abs(x) / NET_POST_X);
  return NET_H_CENTER + (NET_H_POST - NET_H_CENTER) * u * u;
}
