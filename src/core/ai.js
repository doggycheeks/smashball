// ======================= AI =======================
// The AI plays by the same physics: it predicts the ball, runs to a spot where the ball
// will pass at a comfortable height, and starts a swing so the paddle face meets it.
// Its paddle contact goes through the same swept hit test as yours, so its misses and
// mishits are real (timing noise and positioning, scaled by difficulty).
// v2.0: one state per AI player (doubles can have three: your partner and both opponents), and every position is
// worked out for the AI's own side (`own` = the sign of z on its half), so an AI can play on either side.
const AIS = [];
function aiS(a) { return AIS[a.idx] || (AIS[a.idx] = {plan:null, replanAt:0, serveAt:0, noise:0, leave:false, shotId:-1, lastGoal:null}); }
function aiReset() { AIS.length = 0; }
const ownSign = a => a.side === 0 ? 1 : -1;

function aiServeTarget(a) {
  const sgn = -Math.sign(Match.serverX), d = DIFF[Sim.cfg.diff];
  return {x:sgn * rand(0.5, HW - 0.5), z:-ownSign(a) * rand(KITCHEN + 1.2, HL - 0.6 - (1 - d.power) * 0.8)};
}
// Attack a ball that sits up (high contact) with a power drive; occasionally curve it.
function aiShotMods(a, d) {
  const AI = aiS(a), p = AI.plan, h = p && p.pt ? p.pt.y : 0.8;
  const high = clamp((h - 0.95 * BODY_S) / 0.5, 0, 1);                       // 0 at waist height .. 1 at shoulder height
  // v2.3.2 a smart AI (d.iq) punishes a ball that sits up near the net, and doesn't drive a low ball from deep
  const nearNet = p && p.pt ? Math.abs(p.pt.z) < KITCHEN + 2 : false, low = h < 0.55 * BODY_S;
  const want = d.attack * (0.15 + 0.85 * high) * (1 + (d.iq || 0) * (nearNet && high > 0.3 ? 1.2 : 0)) * (low && (d.iq || 0) > 0.5 ? 0.4 : 1);
  const power = Math.random() < want;
  const curve = Math.random() < d.curve ? (Math.random() < 0.5 ? -1 : 1) : 0;
  return {power, curve};
}
function aiRallyTarget(a, opp, mods) {
  const d = DIFF[Sim.cfg.diff], tz = -ownSign(a), oz = Math.abs(opp.pos.z);   // tz: sign of z on the other half
  const oppAtNet = oz < KITCHEN + 1.3, aiAtNet = Math.abs(a.pos.z) < KITCHEN + 1.1;
  // v2.3.2 shot sense (d.iq = how often it plays the smart shot): open court / wrong-foot, third-shot drops, cross-court dinks
  const iq = d.iq || 0, smart = Math.random() < iq;
  const open = -Math.sign(opp.pos.x || (Math.random() < 0.5 ? 1 : -1));             // the side the opponent isn't on
  const moving = Math.abs(opp.vel.x) > 1.2 ? Math.sign(opp.vel.x) : 0;               // ...or behind a moving opponent
  if (smart && !isDoubles()) {
    if (mods && mods.power)   // put it away: at the feet of a net player, else into the open court
      return oppAtNet ? {x:clamp(opp.pos.x + rand(-0.25, 0.25), -HW + 0.45, HW - 0.45), z:tz * clamp(oz + rand(0.2, 0.9), 1.2, HL - 0.6)}
        : {x:(moving && Math.random() < 0.5 ? -moving : open) * rand(1.6, Math.min(HW - 0.45, d.spread + 0.2)), z:tz * rand(HL - 2.2, HL - 0.6)};
    if (!aiAtNet && oppAtNet && Math.random() < 0.55)   // third-shot drop: soft into the kitchen so the net player can't attack it
      return {x:clamp(opp.pos.x * 0.3 + rand(-0.8, 0.8), -HW + 0.6, HW - 0.6), z:tz * rand(1.0, KITCHEN - 0.3)};
    if (aiAtNet && oppAtNet && Math.random() < d.dink)  // cross-court dink, away from the opponent
      return {x:open * rand(0.9, HW - 0.55), z:tz * rand(0.9, KITCHEN - 0.25)};
    const wide = Math.abs(opp.pos.x) > 1.2;   // already pulled out wide: the whole other side is open
    if ((aiAtNet || wide) && Math.random() < (wide ? 0.6 : 0.45))   // short angle into the open side: make them run
      return {x:open * rand(1.7, HW - 0.4), z:tz * rand(KITCHEN + 0.3, KITCHEN + 1.6)};
    // otherwise deep into the open court (or behind a player already running the other way)
    return {x:(moving && Math.random() < 0.45 ? -moving : open) * rand(Math.min(1.3, d.spread * 0.7), Math.min(HW - 0.45, d.spread + 0.2)), z:tz * rand(HL - 2.0, HL - 0.7)};
  }
  if (mods && mods.power)   // drive it at the opponent's feet / hip, or to the open side
    return Math.random() < 0.5 ? {x:clamp(opp.pos.x + rand(-0.4, 0.4), -HW + 0.4, HW - 0.4), z:tz * clamp(oz + rand(-1.2, -0.2), 1.0, HL - 0.5)}
      : {x:-Math.sign(opp.pos.x || 1) * rand(Math.min(1.4, d.spread * 0.75), Math.max(d.spread, 1.6)), z:tz * rand(KITCHEN + 1.0, HL - 0.8)};
  if (aiAtNet && Math.random() < d.dink * (oppAtNet ? 1 : 0.4)) // soft dink into the kitchen
    return {x:rand(-HW + 0.6, HW - 0.6), z:tz * rand(0.6, KITCHEN - 0.3)};
  let x = rand(-d.spread, d.spread);
  if (isDoubles()) x = rand(-0.6, 0.6) * (Math.random() < 0.5 ? 1 : d.spread);   // doubles: often down the middle
  else if (Math.random() < d.netRush) x = -Math.sign(opp.pos.x || 1) * rand(Math.min(1.0, d.spread * 0.6), d.spread); // away from you
  return {x, z:tz * rand(KITCHEN + 1.3, HL - 0.7)};
}

function aiBase(a) {
  const d = DIFF[Sim.cfg.diff], AI = aiS(a), own = ownSign(a);
  // v1.7.4: until the serve has been struck, stay on the receiving spot (this used to follow the server's hand
  // toward the middle of the court - ball.x * 0.45 - during the toss, leaving the AI out of position for the return)
  if (Match.state !== 'rally') return {x:a.pos.x, z:a.pos.z};
  let z = own * (HL - 0.4);                  // stay back until the two-bounce shots are done
  // v1.4: either up at the kitchen line or back at the baseline for the rally (netRush = chance to go up).
  // Averaging the two parked medium in no man's land, where deep balls landed at (or behind) its feet.
  // v1.8: when you come up to the kitchen it comes up too (that's where kitchen battles happen)
  const opp = oppOf(a), oppUp = Math.abs(opp.pos.z) < KITCHEN + 1.5;
  if (Match.state === 'rally' && Match.shots >= 2) z = own * (AI.rush || oppUp ? KITCHEN + 0.35 : HL - 0.9);
  // doubles: hold your own half (the one you're on relative to your partner), shading toward the ball
  const pa = isDoubles() ? partnerOf(a) : null;
  if (pa) { const hx = a.pos.x >= pa.pos.x ? 1 : -1; return {x:clamp(hx * 1.35 + Sim.ball.p.x * 0.25, -HW + 0.4, HW - 0.4), z}; }
  // v2.3.2 singles: cover the bisector of the opponent's angles. It used to shade toward the ball's CURRENT x - right after
  // its own hit that's its own side of the court, so a cross-court reply was out of reach. A smart AI (d.iq) reads
  // where the opponent will contact the ball and shades toward that; at the kitchen line the angles are wider.
  const out = Match.lastHitter === a.side, bx = out ? lerp(Sim.ball.p.x, aiOppContactX(a), d.iq || 0) : Sim.ball.p.x;
  return {x:clamp(bx * (Math.abs(z) < KITCHEN + 1 ? 0.36 : 0.46), -HW + 0.5, HW - 0.5), z};
}
// where the opponent will most likely hit our last shot (x), from the ball's predicted path; once per shot
function aiOppContactX(a) {
  const AI = aiS(a);
  if (AI.ocShot === Match.shots && AI.ocX != null) return AI.ocX;
  const opp = oppOf(a), pred = predictPath(Sim.ball, 2.4, 1 / 120, 2);
  let x = Sim.ball.p.x, best = 1e9;
  for (const p of pred.pts) {
    if (Math.sign(p.z) !== Math.sign(opp.pos.z || -ownSign(a)) || p.y < 0.2 || p.y > 1.5) continue;
    const c = Math.abs(Math.abs(p.z) - Math.abs(opp.pos.z)) + (p.nb >= 2 ? 9 : 0);
    if (c < best) { best = c; x = p.x; }
  }
  AI.ocShot = Match.shots; AI.ocX = clamp(x, -HW - 0.5, HW + 0.5);
  return AI.ocX;
}

function aiUpdate(a, opp, dt) {
  const t = Sim.t, d = DIFF[Sim.cfg.diff], AI = aiS(a);
  let goal = null;
  if (Match.state === 'serve') {
    AI.shotId = -1; AI.plan = null;   // v1.4: a new rally re-rolls the per-shot whiff/noise (shot numbers restart)
    // v1.7.4: while it reacts to the serve it holds its receiving spot (it used to run toward a stale target left
    // over from the previous rally - usually the middle of the court - and then miss the return)
    AI.lastGoal = {x:a.pos.x, z:a.pos.z};
    AI.rush = Math.random() < (d.netRush >= 1 ? 1 : d.netRush);
    if (Match.serverIdx === a.idx && (Match.timer -= dt) <= 0) startServe(a, aiServeTarget(a), {power:Math.random() < d.attack * 0.3, curve:0});
    return {x:a.pos.x, z:a.pos.z};
  }
  // (doubles: only the teammate whose ball it is goes for it; the other covers its half)
  const incoming = Match.state === 'rally' && Match.lastHitter === 1 - a.side && (!isDoubles() || teamTaker(a.side) === a.idx);
  if (incoming) {
    if (AI.shotId !== Match.shots) { // new incoming shot: draw this shot's execution noise once
      AI.shotId = Match.shots; AI.plan = null;
      // v1.5.7: a human-like reaction delay. Until it has 'seen' your shot it keeps doing what it was doing (it used
      // to read the ball's whole path the instant you hit it, so it always seemed to know where you'd go).
      AI.reactAt = t + Math.max(0.15, d.react + gauss() * 0.03); AI.replanAt = AI.reactAt;
      AI.whiff = Math.random() < d.miss;
      AI.noise = gauss() * d.timing * 2.5;
      // v2.8.4: real mistakes in its contact (its swing is fitted to the ball, so without these it was always on time and
      // nearly always in the sweet spot): a per-shot timing error and, sometimes, an off-centre hit
      AI.mistime = gauss() * (d.mistime || 0);
      AI.offHit = Math.random() < (d.mishit || 0) ? rand(0.35, 0.65) : 0; AI.offAng = rand(0, Math.PI * 2);
      // v2.8.4 (owner): a Super Strike laser is very hard to return - most of the time it gets no clean paddle on it
      if (Sim.ball.laser && Math.random() < (d.superMiss || 0)) AI.whiff = true;
    }
    // v1.4: commit once the swing is close. Re-planning every 0.08 s right up to contact kept choosing a slightly
    // later point on the path (points < 0.12 s away are skipped), so the swing time kept sliding away and the AI
    // backed off with the ball until it double-bounced without ever swinging.
    if (t < AI.reactAt) return AI.lastGoal || {x:a.pos.x, z:a.pos.z};   // still reacting
    const committed = AI.plan && !AI.plan.leave && AI.plan.swingAt - t < 0.15;
    if (t >= AI.replanAt && !committed && !(a.swing && !swingOver(a.swing, t))) { aiPlan(a, d); AI.replanAt = t + 0.08; }
    const p = AI.plan;
    if (p && !p.leave) {
      goal = p.stand;
      if (t >= p.swingAt && (!a.swing || swingOver(a.swing, t) || a.swing.hitDone) && a.swingCd <= 0) {
        const mods = aiShotMods(a, d);
        const tg = aiRallyTarget(a, opp, mods);
        if (a.sig >= 1 && !a.sigArmed && sigOf(a) !== 'freeze' && Math.random() < (d.sigUse || 0)) a.sigArmed = true;   // v2.2 its signature move
        a.swing = aiSwing(a, t, p, tg, mods) || planSwing(a, t, Sim.ball, tg, Match.bounces, mods);
        a.swing.aiTarget = tg;
        if (a.swing.dive) a.dive = a.swing.dive;
        // kitchen battle: hold up to a difficulty-based number of returns, then crack (whiff or pop-up)
        // (v1.5.6: also for the shot that STARTS a battle - it was graded on the AI's press timing and popped up)
        if (a.swing.type !== 'overhead' && Math.abs(a.pos.z) <= BATTLE.zone && Math.abs(opp.pos.z) <= BATTLE.zone) {
          const inBattle = Battle.active && Battle.by === 1 - a.side;
          if (inBattle && Battle.aiReturns >= Battle.aiLimit) { if (Math.random() < 0.5) AI.whiff = true; else a.swing.battleGrade = 'bad'; }
          else a.swing.battleGrade = Math.random() < (d.battlePerfect || 0.4) ? 'perfect' : 'good';
        }
        if (AI.whiff) { const sgn = Math.random() < 0.5 ? -1 : 1; a.swing.C.x += sgn * 0.5; a.swing.C.y += 0.25; a.swing.pressErr = 0.3; }
        else {   // v2.8.4 the per-shot timing error + off-centre contact (see aiUpdate)
          a.swing.pressErr = (a.swing.pressErr || 0) + (AI.mistime || 0);
          if (AI.offHit) { const rr = rightOf(a), m = AI.offHit * a.dims.a; a.swing.C.x += rr.x * m * Math.cos(AI.offAng); a.swing.C.z += rr.z * m * Math.cos(AI.offAng); a.swing.C.y += m * Math.sin(AI.offAng); }
        }
        a.swingCd = 0.4;
        emit('swing', {side:a.side, idx:a.idx, stroke:a.swing.type, mods, dive:!!a.dive});
        AI.plan.swingAt = Infinity;
      }
    } else if (p && p.leave) goal = {x:a.pos.x, z:a.pos.z};
  } else AI.plan = null;
  AI.lastGoal = goal || aiBase(a);
  return AI.lastGoal;
}

// v1.4: swing at the point the AI actually ran to (re-predicted now), fitted to when the ball gets there.
// It used to hand over to the human swing helper, which re-picked its own contact point on the path - often
// out of reach, so it was pulled toward the body and the paddle missed the ball by 15 cm .. 1.6 m.
function aiSwing(a, t, plan, aim, mods) {
  const tRel = plan.tHit - t;
  if (!(tRel > 0.05 && tRel < 0.7)) return null;
  const pred = predictPath(Sim.ball, tRel + 0.05, 1 / 480, 3);
  let pt = null; for (const q of pred.pts) { pt = q; if (q.t >= tRel) break; }
  if (!pt || Match.bounces + pt.nb >= 2) return null;
  const body = bodyAt(a, t), r = rightOf(a), dx = pt.x - body.x, dz = pt.z - body.z, hd = Math.hypot(dx, dz);
  const volley = Match.bounces + pt.nb === 0 && !Sim.ball.rolling;
  // v1.9.0: past its stretch it may dive (by difficulty), under the same rules as a player's dive
  const d = DIFF[Sim.cfg.diff];
  if (hd > REACH * (d.lunge || 1) && canDiveTo(a, body, pt, hd, volley) && diveClear(a, body, pt, volley, pred) && Math.random() < (d.dive || 0)) {
    const C = V3(pt.x, Math.max(pt.y, 0.15), pt.z);
    const sw = makeSwing(a, t, volley ? 'volley' : 'ground', dx * r.x + dz * r.z >= -0.08 ? 1 : -1, C, body, aim, volley, tRel, tRel - DIVE.tc);
    sw.mods = Object.assign({}, mods || NO_MODS, {power:false});
    sw.dive = makeDive(a, t, body, C, sw.tc, volley);
    return sw;
  }
  if (hd > REACH * (d.lunge || 1) || pt.y < 0.18 || pt.y > MAX_Y) return null;   // stretch / lunge for it (the rig lunges visually)
  const C = V3(pt.x, Math.max(pt.y, 0.22), pt.z);
  const side = dx * r.x + dz * r.z >= -0.08 ? 1 : -1;
  let type = C.y > OVERHEAD_Y ? 'overhead' : volley ? 'volley' : 'ground';
  if (type === 'ground' && !(mods && mods.power) && Math.abs(body.z) < KITCHEN + 1.0 && Math.abs(aim.z) < KITCHEN + 0.5 && C.y < 1.1 * BODY_S) type = 'dink';
  const sw = makeSwing(a, t, type, side, C, body, aim, volley, tRel, tRel - STROKES[type].tc);
  sw.mods = mods || NO_MODS;
  return sw;
}

function aiPlan(a, d) {
  const ball = Sim.ball, t = Sim.t, AI = aiS(a), own = ownSign(a);
  const pred = predictPath(ball, 2.6, 1 / 240, 3);
  const mustBounce = Match.shots <= 2;
  if (pred.net) { AI.plan = {leave:true}; return; }
  // Judge out balls: let a clearly-out ball go (it must bounce first to be called out).
  const fb = pred.bounces[0];
  if (Match.bounces === 0 && fb && fb.z * own > 0) {
    const c = courtCall(fb.x, fb.z, a.side);
    if (!c.in && -c.margin > d.judge * rand(0.5, 1.5)) { AI.plan = {leave:true}; return; }
  }
  const f = fwdOf(a), r = rightOf(a);
  let best = null, bc = 1e9, fallback = null, fb2 = 1e9;
  for (let i = 0; i < pred.pts.length; i += 3) {
    const pt = pred.pts[i];
    if (pt.z * own < 0.3 || pt.t < 0.12) continue;
    const nb = Match.bounces + pt.nb;
    if (nb >= 2) break;
    if (mustBounce && nb === 0) continue;
    if (pt.y < 0.22 || pt.y > (d.netRush > 0.5 ? MAX_Y * 0.96 : Math.max(OVERHEAD_Y, COMFY_Y))) continue;
    for (const side of [1, -1]) {
      const stand = {x:pt.x - r.x * side * 0.72 * BODY_W - f.x * 0.3, z:pt.z - r.z * side * 0.72 * BODY_W - f.z * 0.3};
      if (nb === 0 && Math.abs(stand.z) - FOOT_R <= KITCHEN + 0.15) continue; // never volley from the kitchen
      // v1.4: include the time to get up to speed (and to settle) - the old straight distance / top speed
      // estimate committed to balls the AI couldn't actually reach
      const dist = Math.hypot(stand.x - a.pos.x, stand.z - a.pos.z);
      const need = dist > 0.05 ? dist / d.speed + d.speed / (2 * P_ACCEL) + 0.06 : 0;
      const avail = pt.t - 0.05;   // (the reaction delay has already passed when it plans)
      const cost = pt.t * 0.35 + Math.abs(pt.y - 0.85 * BODY_S) * 0.8 + (side < 0 ? 0.12 : 0) + (nb === 0 ? 0.25 - d.netRush * 0.3 : 0);
      const slack = ((d.lunge || 1) - 0.98) * REACH / d.speed;   // the stretch covers a little of the distance
      if (need <= avail + slack) { if (cost < bc) { bc = cost; best = {pt, stand, side}; } }
      else if (need - avail < fb2) { fb2 = need - avail; fallback = {pt, stand, side}; }
    }
  }
  const ch = best || fallback;
  if (!ch) { AI.plan = null; return; }
  const type = ch.pt.y > OVERHEAD_Y ? 'overhead' : (Match.bounces + ch.pt.nb === 0 ? 'volley' : 'ground');
  // v1.9.0: a ball it can't get to in time: swing (dive) a little earlier, like a player has to
  const lead = !best && type !== 'overhead' && d.dive ? DIVE.tc : STROKES[type].tc;
  AI.plan = {leave:false, pt:ch.pt, stand:ch.stand, tHit:t + ch.pt.t, swingAt:Math.min(t + ch.pt.t - lead + AI.noise, t + ch.pt.t - 0.07), late:!best};
  // v2.3.1 an AI with Freeze stops a ball it can't get to in time (once per shot, chance DIFF.*.sigUse x 1.6), then replans
  if (!best && a.sig >= 1 && sigOf(a) === 'freeze' && AI.frzShot !== Match.shots) {
    AI.frzShot = Match.shots;
    if (Math.random() < Math.min(1, (d.sigUse || 0) * 1.6) && sigFreeze(a)) { AI.plan = null; AI.replanAt = t; return; }
  }
  if (AI.plan.swingAt < t) AI.plan.swingAt = t;
}
