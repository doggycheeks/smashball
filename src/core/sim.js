// ======================= SIMULATION (fixed timestep) =======================
// simTick() advances exactly TICK seconds (120 Hz) and runs SUBSTEPS ball substeps.
// Rendering is decoupled: it interpolates between the previous and current tick.
// swingMods: {power, curve} captured at the moment the swing was pressed (Shift/right-click = power, Q/E = curve)
// assist: auto-move (the athlete runs to the ball by itself; any movement key takes over)
const newInput = side => ({mx:0, mz:0, aim:{x:0, z:(side === 0 ? -1 : 1) * HL / 2}, swing:false, swingT:null, swingMods:null, pos:null, vel:null, assist:false});
const Sim = {
  t:0, ball:makeBall(), prevBall:null, players:[], events:[], cfg:{diff:'medium', target:11},
  // who controls each side: 'human' (this machine), 'ai', or 'remote' (online guest; it owns its position)
  ctrl:['human', 'ai'],
  inputs:[newInput(0), newInput(1)],
  get input() { return this.inputs[0]; },
  lastContact:null, stats:{hits:0, tunnelChecks:0}, gen:0,   // gen: bumps whenever players are repositioned for a serve
  remoteLag:0,  // online host: how far behind the guest sees the game (s); rally ends wait this long for its swing
  lagOf:[],     // v2.2: per remote player (lobbies)
  hack:[], hackOK:false   // v2.17 DEV hacks: per player flags (see hackOf), allowed at all (main.js: never in ranked)
};

// v2.0: simInit(cfg, [looks...], [ctrl...]) for any number of players (2 = singles, 4 = doubles: players 0 and 2
// are side 0, 1 and 3 side 1). The old simInit(cfg, look0, look1, ctrl) form still works.
function simInit(cfg, look0, look1, ctrl) {
  const looks = Array.isArray(look0) ? look0 : [look0, look1];
  if (Array.isArray(look0)) ctrl = look1;
  setCourtScale(cfg.mini ? MINI.scale : 1); setWeather(cfg.weather);   // v2.18 Mini Pickleball court + weather (before anyone is placed)
  Sim.cfg = cfg; Sim.t = 0; Clock.tickStart = 0; Sim.events = []; Sim.lastContact = null; Sim.remoteLag = 0; Sim.lagOf = []; Hist.length = 0;
  Sim.ctrl = looks.map((l, i) => (ctrl && ctrl[i]) || (i % 2 ? 'ai' : 'human'));
  Sim.hack = looks.map(() => null);
  Sim.inputs = looks.map((l, i) => newInput(i % 2));
  Sim.players = looks.map((l, i) => makeAthlete(i % 2, l, i));
  Taker.key = ''; Walkback.length = 0; Assist.length = 0;
  for (let i = 0; i < looks.length; i++) { Walkback.push({t:0}); Assist.push({plan:null, at:-1, key:''}); }
  Sim.ball = makeBall();
  aiReset(); matchReset(cfg.target, cfg.bestOf); setupServe();
  Sim.prevBall = cloneBall(Sim.ball);
}

// t0: when the swing really started (online: the guest's press, already in the past by the network delay)
function swingRequest(a, t0) {
  const inp = Sim.inputs[a.idx], mods = inp.swingMods || NO_MODS;
  inp.swingMods = null;
  if (Match.state === 'serve') { if (Match.serverIdx === a.idx) startServe(a, inp.aim, mods); return; }
  if (a.frozen || a.dive) return;
  // v2.17 DEV hacks: 'hit from anywhere' (or a flyer with the ball near) hits the ball at once, wherever it is
  const hk = hackOf(a);
  if (hk && hackReady(a) && (hk.reach || (a.alt > 0.05 && vlen(vsub(Sim.ball.p, vadd(bodyAt(a, Sim.t), V3(0, 1, 0)))) < FLY.reach))) { hackHit(a, mods); return; }
  if (a.alt > 0.05) return;   // (no normal strokes in the air: they're planned from the ground)
  // v1.8.9: a press is only ignored while a stroke is live (or right after a hit). It used to be ignored for 0.42 s
  // after ANY press, so a press that missed (too early / no ball in reach) ate the well-timed press that followed.
  const sw = a.swing;
  if (sw && !sw.hitDone && Sim.t >= sw.tw && Sim.t <= sw.tEnd + HIT_GRACE) return;
  if (sw && sw.hitDone && a.swingCd > 0) return;
  // online guest: its press was made looking at the game `lag` seconds ago - replay from there (lag compensation)
  if (Sim.ctrl[a.idx] === 'remote' && t0 != null && t0 < Sim.t - 1e-6 && remoteSwing(a, t0, inp.aim, mods)) return;
  startSwing(a, inp.aim, mods);
}
// v2.2.1: where a human athlete will stand dt seconds from now: they keep running (toward the auto-move spot when the
// magnet has one, else at their current velocity) until just before contact, when the swing plants them
function projBody(a) {
  const A = Assist[a.idx], inp = Sim.inputs[a.idx], x0 = a.pos.x, z0 = a.pos.z;
  const dest = inp.assist && A.plan && ballComing(a.side) ? A.plan : null;
  return dt => {
    const lead = clamp(dt - 0.08, 0, 0.5);
    if (dest) {
      const dx = dest.x - x0, dz = dest.z - z0, dl = Math.hypot(dx, dz), k = dl > 1e-6 ? Math.min(1, P_SPEED * lead / dl) : 0;
      return V3(x0 + dx * k, 0, z0 + dz * k);
    }
    return V3(x0 + a.vel.x * lead, 0, z0 + a.vel.z * lead);
  };
}
function startSwing(a, aim, mods, tBody) {
  a.swing = planSwing(a, Sim.t, Sim.ball, aim, Match.bounces, mods, {dive:true, proj:projBody(a), rules:{mustBounce:Match.state === 'rally' && Match.shots <= 2}});
  a.swingCd = 0.42;
  if (a.swing.dive) {   // (a replayed dive starts its body motion now, not in the past)
    if (tBody != null && tBody > a.swing.dive.ts) a.swing.dive = makeDive(a, tBody, V3(a.pos.x, 0, a.pos.z), a.swing.C, a.swing.tc, a.swing.volley);
    a.dive = a.swing.dive;
  }
  emit('swing', {side:a.side, idx:a.idx, stroke:a.swing.type, mods, dive:!!a.dive});
}

// ---------- v1.8.9 online lag compensation (host)
// The guest sees the ball `lag` seconds late (render delay + half the ping: 0.1 s direct, 0.2-0.45 s through the
// Supabase relay), so a perfectly timed press reaches the host after the ball has already gone past the guest.
// The host keeps 0.6 s of ball / rules history: a guest swing is planned at the moment the guest pressed (the ball
// as they saw it), and the ball is re-simulated from there to now with that swing in play. A rally end that the
// guest could still prevent waits remoteLag seconds first (rules.js), so a rewind never takes back a called point.
// (Before v1.8.9 the press time was clamped to 0.16 s back and the contact time was taken from the ball's
// CURRENT position, so the paddle reached the contact spot one lag-time before the ball: a whiff.)
const Hist = [], REWIND_MAX = 0.5;
function histPush() {
  if (!Sim.ctrl.includes('remote')) return;
  Hist.push({t:Sim.t, ball:cloneBall(Sim.ball), match:Object.assign({}, Match, {score:Match.score.slice(), pend:Match.pend && Object.assign({}, Match.pend)}),
    battle:Object.assign({}, Battle), pl:Sim.players.map(a => [a.volleyT, a.frozen])});
  if (Hist.length > 72) Hist.shift();
}
function remoteSwing(a, t0, aim, mods) {
  let i = Hist.length - 1;
  while (i >= 0 && Hist[i].t > t0 + 1e-6) i--;
  if (i < 0 || Sim.t - Hist[i].t > REWIND_MAX) return false;
  const H = Hist[i];
  if (H.match.state !== 'rally' || Match.state !== 'rally') return false;      // never re-open a called point
  if (Sim.lastContact && Sim.lastContact.t >= H.t) return false;              // somebody hit it since then
  const tNow = Sim.t, events = Sim.events, n = Math.round((tNow - H.t) / TICK);
  copyBallInto(Sim.ball, H.ball);
  Object.assign(Match, H.match, {score:H.match.score.slice(), pend:H.match.pend && Object.assign({}, H.match.pend)});
  Object.assign(Battle, H.battle);
  Sim.players.forEach((p, k) => { p.volleyT = H.pl[k][0]; p.frozen = H.pl[k][1]; });
  Hist.length = i; Sim.t = H.t; Sim.events = [];
  Clock.tickStart = Sim.t;
  startSwing(a, aim, mods, tNow);
  const sw0 = Sim.events.splice(0);
  for (let k = 0; k < n; k++) {
    histPush(); Clock.tickStart = Sim.t; Sim.prevBall = cloneBall(Sim.ball);
    simBall(); Sim.t += TICK; rulesTick(TICK);
  }
  Sim.t = tNow; Clock.tickStart = Sim.t;
  // events before the guest's hit already happened once (sounds, bounces): only what follows the hit is new
  const rep = Sim.events, h = rep.findIndex(e => e.type === 'hit');
  Sim.events = events; Sim.events.push(...sw0);
  if (h >= 0) Sim.events.push(...rep.slice(h));
  return true;
}

// Accelerate toward a desired velocity; AI passes a goal point, the human a direction.
function moveAthlete(a, desX, desZ, dt, accelK) {
  if (a.frozen) { a.vel.x = a.vel.z = 0; return; }
  const ax = desX - a.vel.x, az = desZ - a.vel.z, al = Math.hypot(ax, az), maxDv = P_ACCEL * (accelK || 1) * dt;
  if (al > maxDv) { a.vel.x += ax / al * maxDv; a.vel.z += az / al * maxDv; } else { a.vel.x = desX; a.vel.z = desZ; }
  a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
}

// Court limits for a side (also used by the online guest to predict its own movement).
function clampAthlete(a) {
  const s = a.side === 0 ? 1 : -1, hk = hackOf(a);
  if (hk && hk.fly) { a.pos.x = clamp(a.pos.x, -FLY.x, FLY.x); a.pos.z = clamp(a.pos.z, -FLY.z, FLY.z); }   // (v2.17 a flyer goes anywhere, over the net too)
  else {
    a.pos.x = clamp(a.pos.x, -HW - 1.5, HW + 1.5);
    a.pos.z = s * clamp(a.pos.z * s, 0.35, HL + 4);
  }
  if (Match.state === 'serve' && Match.serverIdx === a.idx) { // behind the baseline, on the correct half
    a.pos.z = s * Math.max(a.pos.z * s, HL + 0.15);
    const h = Math.sign(Match.serverX);
    a.pos.x = h * clamp(a.pos.x * h, 0.1, HW - 0.1);
  }
}
// Between points both athletes walk (jog if far) back to where they'll stand for the next serve, instead of
// being teleported there. Works the same for the online guest (it only needs Match.score / server).
const Walkback = [{t:0}, {t:0}];   // per player
function walkbackVel(a, dt) {
  const W = Walkback[a.idx];
  if (Match.state !== 'point') { W.t = 0; return null; }
  W.t += dt;
  if (W.t < 0.85) return {vx:0, vz:0};                    // celebrate / react first
  const g = servePositions()[a.idx], dx = g.x - a.pos.x, dz = g.z - a.pos.z, dl = Math.hypot(dx, dz);
  const sp = Math.min(dl > 3 ? 3.0 : 1.7, dl * 2.2);
  return dl > 0.03 ? {vx:dx / dl * sp, vz:dz / dl * sp} : {vx:0, vz:0};
}
function driveHuman(a, inp, dt) {
  const hk = hackOf(a), flyK = hk && hk.fly ? FLY.speed : 1;
  flyStep(a, hk, inp, dt);
  const wb = walkbackVel(a, dt), A = Assist[a.idx];
  if (wb) { A.disp = null; moveAthlete(a, wb.vx, wb.vz, dt); return; }
  // v1.5.1: inp.boost (> 1 while focus slow-motion runs, set by the renderer) lets a human cover more court in game
  // time, so the slow-down doesn't also slow your feet to a crawl (not quite real-time speed: ~80%)
  const boost = inp.boost || 1, slow = (a.swing && swingActive(a.swing, Sim.t) ? 0.25 : 1) * boost * flyK;
  const l = Math.hypot(inp.mx, inp.mz) || 1;
  let vx = inp.mx / l * P_SPEED * slow, vz = inp.mz / l * P_SPEED * slow;
  const vxIn = vx, vzIn = vz, keys = Math.hypot(inp.mx, inp.mz) > 0.1;
  if (inp.assist) {   // magnet: once you're close to the right spot, you're pulled onto it
    const g = assistGoal(a);
    if (g) {
      const dx = g.x - a.pos.x, dz = g.z - a.pos.z, dl = Math.hypot(dx, dz);
      // v2.19 (owner: auto-move sometimes wouldn't let you move - bad on a curving ball): while you press a direction
      // the magnet only nudges (MAGNET_KEYS of its pull), so your keys always move you; hands off, it still pulls you in
      const w = smooth01((MAGNET_R - dl) / (MAGNET_R - 0.45)) * g.urgency * (keys ? MAGNET_KEYS : 1);   // 0 beyond MAGNET_R .. 1 within 45 cm
      if (w > 0 && dl > 0.02) {
        const sp = Math.min(P_SPEED * slow, dl * 7);
        vx = lerp(vx, dx / dl * sp, w); vz = lerp(vz, dz / dl * sp, w);
      }
    }
    // v1.5.5: remember how far the magnet (not your keys) slid you, and walk that back after the shot
    if (keys) A.disp = null;
    else if (vx !== vxIn || vz !== vzIn) {
      const d = A.disp || (A.disp = {x:0, z:0});
      d.x += (vx - vxIn) * dt; d.z += (vz - vzIn) * dt;
      const dl = Math.hypot(d.x, d.z); if (dl > 3) { d.x *= 3 / dl; d.z *= 3 / dl; }
    } else if (A.disp && !ballComing(a.side) && !(a.swing && Sim.t < a.swing.tEnd) && Match.state === 'rally') {
      const d = A.disp, dl = Math.hypot(d.x, d.z);
      if (dl < 0.03) A.disp = null;
      else {   // ease back to where you were before the slide
        const sp = Math.min(P_SPEED * 0.8 * boost, dl * 7);
        vx = -d.x / dl * sp; vz = -d.z / dl * sp;
        d.x += vx * dt; d.z += vz * dt;
      }
    }
  }
  moveAthlete(a, vx, vz, dt, boost);
  clampAthlete(a);
}
const MAGNET_R = 1.9;   // metres: how close you must get before the magnet helps
const MAGNET_KEYS = 0.25;   // v2.19: the magnet's share while you steer yourself

// ---------------- auto-move (like the arcade tennis games: you time and aim, your player runs)
// The plan is the same kind the AI makes: predict the ball, pick a contact point at a comfortable height that
// the athlete can reach in time (forehand preferred), and stand an arm's length beside it. It respects the
// rules: the serve and return must bounce first, and no volleys with a foot in the kitchen.
const Assist = [{plan:null, at:-1, key:''}, {plan:null, at:-1, key:''}];   // per player

// ---------- v2.0 doubles teamwork
// Which teammate takes the incoming ball: the one nearer (sideways) to where the ball comes through the team's area;
// a ball down the middle goes to the forehand of the player on the left. Decided once per shot, so the two players
// never both chase it (or both leave it). Used by the AI partners and by your auto-move (it only helps on your balls).
const Taker = {key:'', idx:-1};
function teamTaker(side) {
  const team = Sim.players.filter(p => p.side === side);
  if (team.length < 2) return team[0] ? team[0].idx : -1;
  const key = side + ':' + Match.shots + ':' + Sim.gen + ':' + Match.state;
  if (Taker.key === key) return Taker.idx;
  const s = side === 0 ? 1 : -1, front = Math.min(...team.map(p => p.pos.z * s));
  const pred = predictPath(Sim.ball, 2.6, 1 / 120, 2);
  let pt = pred.pts[pred.pts.length - 1];
  for (const q of pred.pts) if (q.z * s >= front - 0.2 || (q.nb > 0 && q.z * s > 0)) { pt = q; break; }
  const leftX = Math.min(...team.map(p => p.pos.x * -s));   // the player on the left (from their own view)
  let best = team[0], bd = 1e9;
  for (const p of team) { const d = Math.abs(pt.x - p.pos.x) - (p.pos.x * -s === leftX ? 0.25 : 0); if (d < bd) { bd = d; best = p; } }
  Taker.key = key; Taker.idx = best.idx;
  return best.idx;
}
// the opponent an AI plays against: the one further back (singles: the only one)
function oppOf(a) {
  let o = null;
  for (const p of Sim.players) if (p.side !== a.side && (!o || Math.abs(p.pos.z) > Math.abs(o.pos.z))) o = p;
  return o;
}
function ballComing(side) {
  const b = Sim.ball, s = side === 0 ? 1 : -1;
  if (Match.state !== 'rally' || !b.active || b.rolling) return false;
  return b.v.z * s > 0.3 || (b.p.z * s > 0 && Match.bounces < 2 && Match.lastHitter !== side);
}
function assistGoal(a) {
  const A = Assist[a.idx];
  if (!ballComing(a.side) || (isDoubles() && teamTaker(a.side) !== a.idx)) { A.plan = null; return null; }
  if (a.swing && !swingOver(a.swing, Sim.t)) return A.plan ? {x:A.plan.x, z:A.plan.z, urgency:1} : null;   // swinging: hold the spot
  if (Sim.t - A.at > 0.08 || !A.plan) { A.plan = assistPlan(a); A.at = Sim.t; }
  if (!A.plan) return null;
  // the pull builds up as the ball arrives (full in the last 0.9 s), so early on you're still the one moving
  return {x:A.plan.x, z:A.plan.z, urgency:clamp((1.5 - (A.plan.tHit - Sim.t)) / 0.6, 0, 1)};
}
function assistPlan(a) {
  const ball = Sim.ball, s = a.side === 0 ? 1 : -1, f = fwdOf(a), r = rightOf(a);
  const pred = predictPath(ball, 2.6, 1 / 240, 3);
  if (pred.net && !pred.pts.some(p => p.z * s > 0.3)) return null;     // going into the net
  const mustBounce = Match.shots <= 2;
  let best = null, bc = 1e9;
  for (let i = 0; i < pred.pts.length; i += 3) {
    const pt = pred.pts[i];
    if (pt.z * s < 0.3 || pt.t < 0.06) continue;
    const nb = Match.bounces + pt.nb;
    if (nb >= 2) break;
    if (mustBounce && nb === 0) continue;
    if (pt.y < 0.22 || pt.y > MAX_Y * 0.95) continue;
    for (const side of [1, -1]) {
      const st = {x:pt.x - r.x * side * 0.72 * BODY_W - f.x * 0.25, z:pt.z - r.z * side * 0.72 * BODY_W - f.z * 0.25};
      st.x = clamp(st.x, -HW - 1.5, HW + 1.5); st.z = s * clamp(st.z * s, 0.35, HL + 4);
      if (nb === 0 && Math.abs(st.z) - FOOT_R <= KITCHEN + 0.12) continue;   // never volley from the kitchen
      const need = Math.hypot(st.x - a.pos.x, st.z - a.pos.z) / P_SPEED + 0.12, late = Math.max(0, need - pt.t);
      const move = Math.hypot(st.x - a.pos.x, st.z - a.pos.z);
      const cost = move * 0.9 + pt.t * 0.15 + Math.abs(pt.y - 0.85 * BODY_S) * 0.9 + (side < 0 ? 0.05 : 0) + late * 6 + (late > 0 ? 2 : 0);
      if (cost < bc) { bc = cost; best = Object.assign(st, {tHit:Sim.t + pt.t, type:pt.y > OVERHEAD_Y ? 'overhead' : nb === 0 ? 'volley' : 'ground'}); }
    }
  }
  return best;
}

function simTick() {
  histPush();
  Clock.tickStart = Sim.t;
  Sim.prevBall = cloneBall(Sim.ball);
  for (const a of Sim.players) { a.prev = {x:a.pos.x, z:a.pos.z, y:a.alt}; a.swingCd -= TICK; }

  for (const a of Sim.players) {
    const c = Sim.ctrl[a.idx], inp = Sim.inputs[a.idx];
    if (c === 'machine') { a.vel.x = a.vel.z = 0; continue; }   // tutorial: a ball machine, nobody on that side
    if (c === 'ai' && a.dive) { diveStep(a); continue; }
    if (c === 'ai' && Match.state === 'point') { const wb = walkbackVel(a, TICK); moveAthlete(a, wb.vx, wb.vz, TICK); continue; }
    if (c === 'ai') {
      const goal = aiUpdate(a, oppOf(a), TICK), d = DIFF[Sim.cfg.diff];
      const dx = goal.x - a.pos.x, dz = goal.z - a.pos.z, dl = Math.hypot(dx, dz);
      const sp = Math.min(d.speed * (a.swing && swingActive(a.swing, Sim.t) ? 0.25 : 1), dl * 6);
      moveAthlete(a, dl > 1e-3 ? dx / dl * sp : 0, dl > 1e-3 ? dz / dl * sp : 0, TICK);
      clampAthlete(a);
      if (a.volleyT > 0) { const s = a.side === 0 ? 1 : -1; a.pos.z = s * Math.max(a.pos.z * s, KITCHEN + FOOT_R + 0.03); }
      continue;
    }
    const hk = hackOf(a);
    if (hk && hk.sig) a.sig = 1;   // v2.17 DEV hack: the signature meter stays full
    if (inp.arm) { inp.arm = false; sigUse(a); }   // v2.2 signature move (F)
    if (inp.emote != null) { if (Match.state !== 'rally' && Match.state !== 'serving') emit('emote', {idx:a.idx, side:a.side, n:inp.emote | 0}); inp.emote = null; }   // v2.2 emotes, between points
    if (inp.swing) { inp.swing = false; swingRequest(a, inp.swingT); inp.swingT = null; }
    if (hk && hk.auto && !a.dive && hackReady(a) && hackAutoNow(a)) hackHit(a, {power:false, curve:0, charge:1});   // v2.17 auto hit
    if (a.dive) { diveStep(a); continue; }
    if (c === 'remote' && inp.pos && !a.frozen) {   // the guest owns its own position (no input lag for them)
      // v1.8.8: its reports come 15-60 times a second (fewer through Supabase): carry it on at its reported speed
      // between reports (up to 0.25 s) and glide onto the reported spot, instead of jumping there in steps
      const ago = Math.min(0.25, Math.max(0, Sim.t - (inp.posT ?? Sim.t)));
      const tx = inp.pos.x + inp.vel.x * ago, tz = inp.pos.z + inp.vel.z * ago;
      const ex = tx - a.pos.x, ez = tz - a.pos.z;
      if (Math.hypot(ex, ez) > 1.5) { a.pos.x = tx; a.pos.z = tz; }
      else { const kk = Math.min(1, TICK * 18); a.pos.x += ex * kk; a.pos.z += ez * kk; }
      a.vel.x = inp.vel.x; a.vel.z = inp.vel.z; clampAthlete(a);
      a.alt = hk && hk.fly ? clamp(+inp.alt || 0, 0, FLY.max) : 0;   // (v2.17 the guest flies itself, like it moves itself)
    } else driveHuman(a, inp, TICK);
  }
  for (const a of Sim.players) if (a.swing && swingOver(a.swing, Sim.t)) a.swing = null;
  simBall();
  Sim.t += TICK;
  rulesTick(TICK);
}
// v1.8.9: a diving athlete follows the dive (no steering) until it is back on its feet
function diveStep(a) {
  const p = diveAt(a.dive, Sim.t + TICK);
  a.vel.x = (p.x - a.pos.x) / TICK; a.vel.z = (p.z - a.pos.z) / TICK; a.pos.x = p.x; a.pos.z = p.z;
  if (Sim.t + TICK >= a.dive.tDone) { a.dive = null; a.vel.x = a.vel.z = 0; }
}
// v2.2 signature moves: F arms the move for the next hit. v2.3.1: Freeze is used at once instead - the ball stops
// wherever it is (it used to freeze right after your own hit, which mostly gave the other player time)
function sigUse(a) {
  if (a.sig < 1) return;
  if (sigOf(a) === 'freeze') { sigFreeze(a); return; }
  a.sigArmed = !a.sigArmed;
}
const sigOf = a => (a.look && a.look.sig) in SIGS ? a.look.sig : 'super';
function sigFreeze(a) {
  const b = Sim.ball;
  if (a.sig < 1 || Match.state !== 'rally' || Match.pend || b.rolling || (b.freeze && Sim.t < b.freeze.until)) return false;
  b.freeze = {at:Sim.t, until:Sim.t + SIG_FREEZE_T}; a.sig = 0; a.sigArmed = false;
  emit('sig', {side:a.side, idx:a.idx, id:'freeze'});
  return true;
}
// --- ball (one tick of substeps, paddle sweeps, bounces, body hits)
function simBall() {
  const b = Sim.ball;
  // v2.2 Freeze (signature move): the ball hangs in the air for a moment, then carries on with the same velocity.
  // v2.4.1: a frozen ball can be HIT - paddles are swept against it standing still; a hit ends the freeze.
  if (b.freeze && Sim.t >= b.freeze.at) {
    if (Sim.t < b.freeze.until) {
      b.hitCd = Math.max(0, (b.hitCd || 0) - TICK);
      if (Match.state !== 'rally' || Match.pend || b.hitCd > 0) return;
      for (let i = 0; i < SUBSTEPS; i++) {
        const ta = Sim.t + i * SUB_DT, tb = ta + SUB_DT;
        let hit = null, who = null;
        for (const a of Sim.players) {
          if (!a.swing || Match.lastHitter === a.side) continue;
          const h = sweepPaddle(a, a.swing, ta, tb, b.p, b.p);
          if (h && (!hit || h.t < hit.t)) { hit = h; who = a; }
        }
        if (hit) { b.freeze = null; applyHit(who, hit); return; }
      }
      return;
    }
    b.freeze = null;
  }
  if (Match.state === 'serve') {
    const s = Sim.players[Match.serverIdx];
    b.p = handHoldPos(s, V3(s.pos.x, s.alt || 0, s.pos.z));   // (v2.17 a flying server holds it up there)
    b.v = V3(); b.w = V3(); b.laser = null;   // (this reset had slipped into the comment above: a leftover laser flag froze the serve's drop)
  } else {
    for (let i = 0; i < SUBSTEPS; i++) {
      const ta = Sim.t + i * SUB_DT, tb = ta + SUB_DT;
      const before = cloneBall(b), ev = [];
      ballSubstep(b, SUB_DT, ev);
      let hit = null, who = null;
      const live = (Match.state === 'rally' || Match.state === 'serving') && !Match.pend;
      if (live && before.hitCd <= 0) {
        for (const a of Sim.players) {
          if (!a.swing || Match.lastHitter === a.side) continue;
          if (Match.state === 'serving' && a.idx !== Match.serverIdx) continue;
          Sim.stats.tunnelChecks++;
          const h = sweepPaddle(a, a.swing, ta, tb, before.p, b.p);
          if (h && (!hit || h.t < hit.t)) { hit = h; who = a; }
        }
      }
      if (hit && (ev.length === 0 || hit.f <= ev[0].f + 1e-9)) {
        const pAfter = vcopy(b.p);
        copyBallInto(b, before);
        b.p = vlerp(before.p, pAfter, hit.f);   // rewind to the exact contact point
        applyHit(who, hit);
        continue;                              // later events in this substep never happened
      }
      for (const e of ev) { emit('ball', {e}); rulesOnBall(e); }
      bodyCollide(b);
    }
  }
}

// ---------- v1.8 the ball can't pass through a player
// Each athlete is a capsule from the feet to the top of the head. A ball in play that hits a player (anything but
// their paddle) loses the rally for that player (the pickleball rule), and the ball bounces off them. The hitter is
// ignored for a moment after their own contact (the ball starts out right beside them).
const BODY_CAP = {realistic:{r:0.17, top:1.72}};
function bodyCollide(b) {
  if (!b.active || b.rolling) return;
  const live = Match.state === 'rally', dead = Match.state === 'point' || Match.state === 'over';
  if (!live && !dead) return;
  const cap = BODY_CAP.realistic;
  for (const a of Sim.players) {
    if (Sim.ctrl[a.idx] === 'machine' || a.alt > 0.05) continue;   // (v2.17 a flyer is a ghost)
    if (live && a.side === Match.lastHitter && Match.sinceHit < 0.35) continue;
    const down = a.dive && Sim.t > a.dive.tB - 0.05;   // a diving player is (nearly) lying on the court
    const top = down ? 0.5 : cap.top * BODY_S * ((a.look && a.look.height) || 1), cy = clamp(b.p.y, 0.12, top - cap.r);
    const dx = b.p.x - a.pos.x, dy = b.p.y - cy, dz = b.p.z - a.pos.z, d = Math.hypot(dx, dy, dz), R = cap.r + BALL_R;
    if (d >= R || d < 1e-6) continue;
    // mid-swing (contact due within 0.1 s) and the ball reaches the body first: it's blocked - a hit off the
    // paddle held in front of you, graded by your timing as usual (not a body hit). A deliberate AI whiff isn't.
    const sw = a.swing;
    if (live && sw && !sw.hitDone && Match.lastHitter !== a.side && Math.abs(sw.tc - Sim.t) < 0.1 &&
        !(Sim.ctrl[a.idx] === 'ai' && aiS(a).whiff)) {
      applyHit(a, {t:Sim.t, lx:0, ly:SWEET_Y * a.dims.b, edge:false, faceSide:1, f:1, block:true});
      return;
    }
    const n = V3(dx / d, dy / d, dz / d), vn = vdot(b.v, n);
    b.p = vadd(V3(a.pos.x, cy, a.pos.z), vscale(n, R + 1e-4));
    if (vn < 0) {   // soft bounce off the body: most of the speed is soaked up, the spin dies
      b.v = vscale(vsub(b.v, vscale(n, vn * 1.3)), 0.55); b.w = vscale(b.w, 0.2); b.laser = null;
    }
    b.hitCd = Math.max(b.hitCd || 0, 0.1);
    emit('bodyhit', {side:a.side, live});
    if (live) fault(a.side, 'BODY HIT', 'The ball hit ' + (Sim.ctrl[a.idx] === 'ai' ? 'the AI' : 'the player'));
    return;
  }
}

// ---------- v1.5 kitchen battles (quick-time volleys) ----------
// Any volley hit near the kitchen line starts / continues a battle: the ball goes fast and flat at the other
// player's body, and every PERFECT return makes the next one faster. The receiver's timing grade decides the
// counter (humans: the shrinking ring = the press timing; the AI: a difficulty-based crack point). A badly
// timed return pops up. Any bounce, net, wall or rally end ends the battle.
const BATTLE = {on:false, zone:KITCHEN + 1.5,   // v2.4.1: kitchen battles are OFF (owner); on:true brings them back
  arrive0:0.55, decay:0.925, arriveMin:0.38, maxLevel:6, perfect:0.13, good:0.28};   // v2.3: player grades by sight, forgiving (was 0.045 / 0.10 with the ring)
const Battle = {active:false, level:0, by:-1, aiReturns:0, aiLimit:0, last:null};
function battleReset() { Object.assign(Battle, {active:false, level:0, by:-1, aiReturns:0}); }
// seconds from the hit until the ball reaches the other player (level 0: 0.55 s .. level 6: 0.38 s)
function battleArrive(level) { return Math.max(BATTLE.arriveMin, BATTLE.arrive0 * Math.pow(BATTLE.decay, level)); }
// A fast ball has to clear the net, so from a low contact it can only be quick if it lands deep: try a few landing
// depths (with dipping topspin) and keep the one whose arrival time at the opponent is closest to the level's
// target, passing at a playable height.
function battleAim(from, opp, s, x, level) {
  const want = battleArrive(level), zOpp = Math.abs(opp.pos.z), b = makeBall();
  let best = null;
  for (const extra of [0.8, 1.6, 2.5, 3.4, 4.4]) {
    const tz = Math.min(zOpp + extra, HL - 0.35), tgt = {x, z:s * tz};
    const fdir = vnorm(V3(tgt.x - from.x, 0, tgt.z - from.z));
    const dOpp = Math.max(0.5, Math.abs(from.z - s * zOpp)), dAll = Math.abs(from.z - tgt.z);
    const sol = solveShot(from, tgt, want * dAll / dOpp, vscale(V3(fdir.z, 0, -fdir.x), 90), 0.03);
    b.p = vcopy(from); b.v = vcopy(sol.v); b.w = vcopy(sol.w); b.active = true; let t = 0, arr = null, y = 0;
    while (t < 1.6) { integrateFlight(b, SUB_DT); t += SUB_DT; if (s * b.p.z >= zOpp) { arr = t; y = b.p.y; break; } }
    if (arr == null) continue;
    const cost = Math.abs(arr - want) + 0.6 * Math.max(0, Math.abs(y - 0.95 * BODY_S) - 0.35) + (sol.err > 0.3 ? 1 : 0);
    if (!best || cost < best.cost) best = {cost, sol, tgt, arr};
    if (tz >= HL - 0.35) break;
  }
  return best;
}
function battleGrade(sw, hit) {
  if (sw.dive) return 'bad';                           // a diving return can only pop it up
  if (sw.battleGrade) return sw.battleGrade;           // AI: decided when it swung
  if (hit.edge) return 'bad';
  const e = Math.abs(sw.pressErr || 0);               // seconds from the ideal press moment
  return e <= BATTLE.perfect ? 'perfect' : e <= BATTLE.good ? 'good' : 'bad';
}
function battleShot(a, sw, hit, from, shot, target, recv) {
  const g = battleGrade(sw, hit), opp = recv || oppOf(a), s = a.side === 0 ? -1 : 1;   // s: the receiver's half
  const cont = Battle.active && Battle.by === 1 - a.side;
  if (g === 'bad') {   // popped up: soft and high, there to be put away
    const tgt = {x:clamp(opp.pos.x + rand(-0.8, 0.8), -HW + 0.4, HW - 0.4), z:s * rand(KITCHEN + 0.6, KITCHEN + 2.0)};
    const sol = solveShot(from, tgt, 1.15, V3(), 0.3);
    battleReset(); Battle.last = {side:a.side, grade:'bad', level:0, t:Sim.t};
    return Object.assign(shot, {v:sol.v, w:sol.w, power:0.2, target:tgt, battle:'bad'});
  }
  if (!cont) { emit('battle', {side:a.side}); Battle.level = g === 'perfect' ? 1 : 0; Battle.aiReturns = 0; const d = DIFF[Sim.cfg.diff] || DIFF.medium; Battle.aiLimit = d.battle[0] + Math.floor(Math.random() * (d.battle[1] - d.battle[0] + 1)); }
  else Battle.level = Math.min(BATTLE.maxLevel, Battle.level + (g === 'perfect' ? 1 : 0));
  Battle.active = true; Battle.by = a.side;
  if (Sim.ctrl[a.idx] === 'ai') Battle.aiReturns++;
  // v1.7.4: a human hits where they aim (PERFECT: right on the spot; GOOD: pulled 40% back toward the opponent), so a
  // well-placed ball to the edges can win the battle. The AI mostly goes at your hip, and sometimes wide (by difficulty).
  const side = target && Math.abs(target.x - opp.pos.x) > 0.15 ? Math.sign(target.x - opp.pos.x) : (Math.random() < 0.5 ? -1 : 1);
  let bx;
  if (Sim.ctrl[a.idx] !== 'ai' && target) bx = lerp(clamp(target.x, -HW + 0.2, HW - 0.2), opp.pos.x + side * 0.32 * BODY_W, g === 'perfect' ? 0 : 0.4);
  else if (Math.random() < ((DIFF[Sim.cfg.diff] || DIFF.medium).battleWide || 0)) bx = opp.pos.x + side * rand(0.9, 1.5) * BODY_W;
  else bx = opp.pos.x + side * 0.32 * BODY_W;
  const aim = battleAim(from, opp, s, clamp(bx + gauss() * 0.08, -HW + 0.2, HW - 0.2), Battle.level);
  if (!aim) { battleReset(); return shot; }
  const sol = aim.sol, tgt = aim.tgt;
  Battle.last = {side:a.side, grade:g, level:Battle.level, t:Sim.t};
  return Object.assign(shot, {v:sol.v, w:sol.w, power:clamp(0.75 + 0.05 * Battle.level, 0, 1), target:tgt, battle:g, level:Battle.level, drive:true});
}

// v2.8 Super Strike: the owner wanted it "really fast in a straight line, always in the court no matter where you aim"
// (the topspin version looped up and was easy to return). Horizontal speed SUPER_SPEED. If the straight line from the
// contact to the target clears the net, it is exactly that line (no gravity until it lands). From a lower contact it
// flies straight to just over the tape, then drops onto the target (gravity g2 after the net). physics.js runs it.
const SUPER_SPEED = 30, SUPER_NET_GAP = 0.1;
function sigLaser(from, t, s) {
  const tgt = V3(t.x, BALL_R, t.z), D = Math.hypot(tgt.x - from.x, tgt.z - from.z), T = Math.max(0.12, D / SUPER_SPEED);
  const fN = Math.abs(from.z) / Math.max(1e-3, Math.abs(from.z) + Math.abs(tgt.z)), xN = from.x + (tgt.x - from.x) * fN;
  const need = netTopAt(xN) + BALL_R + SUPER_NET_GAP, yLine = from.y + (tgt.y - from.y) * fN;
  const vx = (tgt.x - from.x) / T, vz = (tgt.z - from.z) / T;
  if (Math.sign(from.z) === s || yLine >= need) return {v:V3(vx, (tgt.y - from.y) / T, vz), laser:{s, g1:0, g2:0}};
  // (the rise has to happen before the ball actually reaches the net, so no minimum on tN beyond a hair; g2 is the
  // semi-implicit Euler drop at the live step: y(t) = y0 + v t - g t (t + h) / 2)
  const tN = Math.max(0.006, fN * T), t2 = Math.max(0.05, T - tN), vy = (need - from.y) / tN;
  return {v:V3(vx, vy, vz), laser:{s, g1:0, g2:Math.max(0, 2 * (need - BALL_R + vy * t2) / (t2 * (t2 + SUB_DT)))}};
}
// v2.2 the six signature moves, applied to the shot the hit would have made (same target unless the move has its own)
function sigShot(a, sw, shot, from, target, id) {
  const s = a.side === 0 ? -1 : 1, tg = shot.target || target || {x:0, z:s * HL / 2};
  const spinV = (t, mag) => { const f = vnorm(V3(t.x - from.x, 0, t.z - from.z)); return vscale(V3(f.z, 0, -f.x), mag); };
  const dist = t => Math.hypot(t.x - from.x, t.z - from.z);
  let t = {x:tg.x, z:tg.z}, sol = null;
  // (a really fast ball can only clear the net and still come down in if it's going deep: those moves aim deeper)
  const deep = () => ({x:clamp(tg.x, -HW + 0.45, HW - 0.45), z:s * clamp(Math.abs(tg.z) + 1.5, KITCHEN + 2.4, HL - 0.6)});
  if (id === 'super') {   // v2.8 a laser: SUPER_SPEED in a straight line, always into the court (sigLaser)
    t = {x:clamp(tg.x, -HW + 0.45, HW - 0.45), z:s * clamp(Math.abs(tg.z), KITCHEN + 0.8, HL - 0.45)};
    const L = sigLaser(from, t, s);
    Object.assign(shot, {v:L.v, w:V3(), target:t, laser:L.laser});
  }
  else if (id === 'thunder') {
    if (from.y > 1.25 * BODY_S) { t = {x:clamp(tg.x, -HW + 0.4, HW - 0.4), z:s * clamp(Math.abs(tg.z), KITCHEN + 0.9, HL - 1.2)}; sol = solveShot(from, t, clamp(dist(t) / 27, 0.25, 0.55), spinV(t, 90), 0.03); }
    else { t = deep(); sol = solveShot(from, t, clamp(dist(t) / 21, 0.34, 0.7), spinV(t, 140), 0.05); }
  }
  else if (id === 'feather') { t = {x:clamp(tg.x, -HW + 0.5, HW - 0.5), z:s * 0.75}; sol = solveShot(from, t, 1.3, spinV(t, -45), 0.22); }
  else if (id === 'moon') { t = {x:clamp(tg.x, -HW + 0.5, HW - 0.5), z:s * (HL - 0.45)}; sol = solveShot(from, t, 2.3, spinV(t, 25), 1.6); }
  else if (id === 'banana') {   // the normal shot with a far bigger curve toward the open side
    const side = Math.sign(tg.x || 1), w = vadd(shot.w || V3(), V3(0, -side * 432, 0));   // (432 = the old 270 x 1.6: the Banana keeps its big curve)
    sol = solveShot(from, t, 0.95, w, 0.1); shot.curveDir = V3(side, 0, 0); shot.curve = side;
  }
  if (sol) Object.assign(shot, {v:sol.v, w:sol.w, target:t});
  return Object.assign(shot, {sig:id, power:1});
}
function applyHit(a, hit) {
  const sw = a.swing, b = Sim.ball;
  sw.hitDone = true;
  const from = vcopy(b.p);
  const isAI = Sim.ctrl[a.idx] === 'ai';
  const target = !isAI ? clampAim(a, Sim.inputs[a.idx].aim, sw.type === 'serve') : sw.aimTarget || sw.aiTarget || {x:0, z:HL / 2};   // (v2.4.1 a player's aim is kept inside the court / service box)
  const skill = !isAI ? {scatter:1, power:1, human:true} : {scatter:DIFF[Sim.cfg.diff].scatter, power:DIFF[Sim.cfg.diff].power};
  let shot = contactShot(a, sw, hit, from, target, skill);
  if (hit.hack) shot.hack = true;   // (v2.17 DEV hack hit: no two-bounce / kitchen faults)
  // v1.5.6: any shot (dink, groundstroke or volley; not an overhead) with BOTH players up at the kitchen starts or
  // continues a battle. Volleys only was too rare: at the line you mostly let dinks bounce, so it never started.
  // (doubles: the receiver is the opponent at the kitchen nearest the hitter)
  let recv = null;
  for (const p of Sim.players) if (p.side !== a.side && (!recv || (Math.abs(p.pos.z) <= BATTLE.zone) > (Math.abs(recv.pos.z) <= BATTLE.zone) ||
    ((Math.abs(p.pos.z) <= BATTLE.zone) === (Math.abs(recv.pos.z) <= BATTLE.zone) && Math.abs(p.pos.x - a.pos.x) < Math.abs(recv.pos.x - a.pos.x)))) recv = p;
  const kitchenVolley = BATTLE.on && Match.state === 'rally' && !Sim.cfg.tutorial && sw.type !== 'overhead' && sw.type !== 'serve' &&
    Math.abs(a.pos.z) <= BATTLE.zone && Math.abs(recv.pos.z) <= BATTLE.zone;
  if (kitchenVolley) shot = battleShot(a, sw, hit, from, shot, target, recv);
  else if (Battle.active) battleReset();
  // v2.2 signature move: armed + a full meter -> this hit is the player's move (not in a kitchen battle, not a serve)
  const sigId = a.sigArmed && a.sig >= 1 && !kitchenVolley && sw.type !== 'serve' && !hit.edge && sigOf(a) !== 'freeze' ? sigOf(a) : null;
  if (sigId) { shot = sigShot(a, sw, shot, from, target, sigId); a.sig = 0; a.sigArmed = false; }
  else if (Match.state === 'rally' || Match.state === 'serving') {   // the meter fills from good hits
    const g = isAI ? (DIFF[Sim.cfg.diff].sigGain || 1) : 1;
    if (!isAI) { if (!hit.edge && shot.qT >= 0.6) a.sig = Math.min(1, a.sig + SIG_GAIN.hit); }   // v2.3: every clean hit
    else if (!hit.edge && shot.qT >= 0.75 && shot.sweet >= 0.7) a.sig = Math.min(1, a.sig + SIG_GAIN.perfect * g);   // (v2.8.4 + the sweet spot)
    else if (!hit.edge && shot.qT >= 0.45) a.sig = Math.min(1, a.sig + SIG_GAIN.good * g);
  }
  b.v = shot.v; b.w = shot.w; b.rolling = false; b.hitCd = BALL_HIT_CD; b.netCd = 0; b.laser = shot.laser || null;
  sw.contact = {t:hit.t, p:from, lx:hit.lx, ly:hit.ly};
  Sim.lastContact = Object.assign({side:a.side, p:from, t:hit.t, faceSide:hit.faceSide}, shot);
  Sim.stats.hits++;
  const legal = rulesOnHit(a, shot);
  emit('hit', {side:a.side, idx:a.idx, legal, info:Sim.lastContact});
  if (shot.sig) emit('sig', {side:a.side, idx:a.idx, id:shot.sig});
}

// ---------- v2.17 DEV hacks (owner: for the developer accounts, to troll friends; never in ranked)
// main.js fills Sim.hack[idx] for its own players (the host gets a guest's flags in its 'in' messages) and sets
// Sim.hackOK. Flags: reach = hit the ball from anywhere (a press hits it at once, wherever it is), auto = hits it by
// itself once it's on your half, sig = signature meter always full, fly = R up / C down, hover, anywhere, a ghost.
// (power = every hit at full charge: main.js, at the press.)
const FLY = {up:5, down:7, fall:4, max:9, speed:1.6, reach:3.2, x:HW + 6, z:HL + 6};
function hackOf(a) { return Sim.hackOK && Sim.hack[a.idx] || null; }
function hackReady(a) {   // a ball this player may hit now
  const b = Sim.ball;
  return Match.state === 'rally' && !Match.pend && Match.lastHitter !== a.side && !(b.hitCd > 0) && !b.rolling;
}
function hackAutoNow(a) {   // auto hit: once the ball is ~1 m onto this player's half (and its teammate isn't the one)
  const s = a.side === 0 ? 1 : -1, b = Sim.ball;
  if (b.p.z * s < 1) return false;
  const mate = Sim.players.find(p => p !== a && p.side === a.side), mh = mate && hackOf(mate);
  return !(mh && mh.auto && mate.idx < a.idx);
}
function flyStep(a, hk, inp, dt) {
  if (hk && hk.fly) a.alt = clamp(a.alt + ((inp.fu ? FLY.up : 0) - (inp.fd ? FLY.down : 0)) * dt, 0, FLY.max);
  else if (a.alt > 0) a.alt = Math.max(0, a.alt - FLY.fall * dt);   // (hack switched off mid-air: float down)
}
function hackHit(a, mods) {
  const b = Sim.ball, body = bodyAt(a, Sim.t), C = vcopy(b.p), inp = Sim.inputs[a.idx], r = rightOf(a);
  const volley = Match.bounces === 0;
  const type = C.y - body.y > OVERHEAD_Y ? 'overhead' : volley ? 'volley' : 'ground';
  const lat = (C.x - body.x) * r.x + (C.z - body.z) * r.z;
  const sw = makeSwing(a, Sim.t, type, lat >= -0.08 ? 1 : -1, C, body, inp.aim, volley, 0.06, 0);
  sw.mods = mods || NO_MODS;
  a.swing = sw; a.swingCd = 0.42; a.dive = null; b.freeze = null;
  emit('swing', {side:a.side, idx:a.idx, stroke:type, mods:sw.mods, dive:false});
  applyHit(a, {t:sw.tc, f:0, lx:0, ly:SWEET_Y * a.dims.b, faceSide:1, rim:0, edge:false, hack:true});
}
