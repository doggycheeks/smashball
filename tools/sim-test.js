// Headless physics / rules tests. No browser needed.
// macOS:  /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tools/sim-test.js
// (run from the project folder). Node also works:  node tools/sim-test.js
(function () {
  const isNode = typeof require === 'function' && typeof process !== 'undefined';
  const out = isNode ? console.log : print;
  const files = ['constants', 'vec', 'physics', 'swing', 'rules', 'modes', 'ai', 'sim', 'ranking', 'packs', 'shop', 'dynres'].map(f => 'src/core/' + f + '.js');
  if (isNode) { const fs = require('fs'), vm = require('vm'); for (const f of files) vm.runInThisContext(fs.readFileSync(f, 'utf8'), {filename:f}); }
  else for (const f of files) load(f);
  globalThis.__out = out;
})();

let failed = 0, passed = 0;
function check(name, ok, extra) { if (ok) passed++; else failed++; __out((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); }
const LOOK = {paddleShape:'round'};

// ---------- 1. Net tunnelling at extreme speeds
for (const sp of [10, 30, 60, 120]) {
  const b = makeBall(); b.p = V3(0.5, 0.5, 3); b.v = V3(0, 0, -sp);
  let hitNet = false, crossed = false;
  for (let i = 0; i < 4000 && !hitNet; i++) { const ev = []; ballSubstep(b, SUB_DT, ev); if (ev.some(e => e.type === 'net')) hitNet = true; if (b.p.z < -BALL_R) crossed = true; }
  check('net stops a ' + sp + ' m/s ball below the tape', hitNet && !crossed);
}
{ // over the tape clears; just grazing clips
  const b = makeBall(); b.p = V3(0, netTopAt(0) + BALL_R + 0.01, 3); b.v = V3(0, 0, -25);
  let net = false; for (let i = 0; i < 400; i++) { const ev = []; ballSubstep(b, SUB_DT, ev); if (ev.some(e => e.type === 'net')) net = true; b.v.y = 0; }
  check('ball 1 cm above the tape passes', !net && b.p.z < 0);
  const c = makeBall(); c.p = V3(0, netTopAt(0) + BALL_R * 0.5, 3); c.v = V3(0, 0, -15);
  let tape = false; for (let i = 0; i < 400; i++) { const ev = []; c.v.y = Math.max(c.v.y, 0); ballSubstep(c, SUB_DT, ev); if (ev.some(e => e.type === 'tape')) tape = true; }
  check('ball grazing the tape registers a net cord', tape);
}
// ---------- 2. Ground never tunnels; bounce point is exact
for (const sp of [5, 40, 120]) {
  const b = makeBall(); b.p = V3(0, 2, 3); b.v = V3(0, -sp, -2);
  let bounce = null; for (let i = 0; i < 2000 && !bounce; i++) { const ev = []; ballSubstep(b, SUB_DT, ev); bounce = ev.find(e => e.type === 'bounce'); }
  check('ground catches a ' + sp + ' m/s drop', bounce && b.p.y >= BALL_R - 1e-6);
}
// ---------- 3. Line calls (touching the line is in)
check('ball touching the sideline is IN', courtCall(HW + CONTACT_R - 0.001, 3, 0).in);
check('ball just past the sideline is OUT', !courtCall(HW + CONTACT_R + 0.002, 3, 0).in);
check('ball touching the baseline is IN', courtCall(0, -(HL + CONTACT_R - 0.001), 1).in);
Match.serverX = 1.5; // near-side server on the right -> serves into the far side's +x... (diagonal = -sign)
check('serve on the kitchen line is a FAULT', !serveCall(-1.0, -(KITCHEN + CONTACT_R - 0.002), 1).in);
check('serve just past the kitchen line is IN', serveCall(-1.0, -(KITCHEN + CONTACT_R + 0.003), 1).in);
check('serve touching the centre line is IN', serveCall(LINE_W / 2, -4, 1).in);
check('serve into the wrong court is a FAULT', !serveCall(0.8, -4, 1).in);

// ---------- 4. Paddle contact at extreme ball speeds (swept test)
function paddleTrial(speed, typeOffset) {
  Sim.players = [makeAthlete(0, LOOK), makeAthlete(1, LOOK)];
  const a = Sim.players[0]; a.pos = {x:0, z:5}; a.prev = {x:0, z:5};
  Sim.t = 0; Clock.tickStart = 0;
  // ball comes from the far side straight at the forehand contact zone
  const C = V3(0.72, 0.9, 5 - 0.15);
  const travel = Math.max(6, speed * 0.45), tArrive = travel / speed;
  const b = makeBall(); b.p = V3(C.x, C.y, C.z - travel); b.v = V3(0, 0, speed);
  // start the swing so the ideal contact time coincides with arrival (+ offset)
  const tStart = Math.max(0, tArrive - STROKES.ground.tc + typeOffset);
  let hit = null, t = 0;
  for (let k = 0; k < 2000 && !hit && b.p.z < 8; k++) {
    Clock.tickStart = t;
    if (!a.swing && t >= tStart) { a.swing = makeSwing(a, t, 'ground', 1, C, V3(0, 0, 5), {x:0, z:-5}, false); }
    for (let i = 0; i < SUBSTEPS && !hit; i++) {
      const ta = t + i * SUB_DT, before = vcopy(b.p);
      b.p = vmad(b.p, b.v, SUB_DT); // straight line, no gravity: worst case for tunnelling
      if (a.swing) hit = sweepPaddle(a, a.swing, ta, ta + SUB_DT, before, b.p);
    }
    t += TICK;
  }
  return hit;
}
for (const sp of [8, 20, 40, 80]) {
  const h = paddleTrial(sp, 0);
  check('paddle registers a ' + sp + ' m/s ball (on time)', !!h, h ? 'face(' + h.lx.toFixed(3) + ',' + h.ly.toFixed(3) + ') rim=' + h.rim.toFixed(2) : '');
}
{ // timing window: how early/late can you be and still connect at 12 m/s?
  let lo = 0, hi = 0;
  for (let o = 0; o <= 0.4; o += 0.005) { if (paddleTrial(12, o)) hi = o; else if (o > hi + 0.02) break; }
  for (let o = 0; o >= -0.4; o -= 0.005) { if (paddleTrial(12, o)) lo = o; else if (o < lo - 0.02) break; }
  check('usable timing window at 12 m/s', hi - lo > 0.08, 'swing ' + Math.round(-hi * 1000) + '..+' + Math.round(-lo * 1000) + ' ms around ideal');
}
{ // a ball passing 30 cm above the paddle path must NOT register
  const sp = 15; Sim.players = [makeAthlete(0, LOOK), makeAthlete(1, LOOK)]; const a = Sim.players[0]; a.pos = {x:0, z:5}; a.prev = {x:0, z:5};
  const C = V3(0.72, 0.9, 4.85); a.swing = makeSwing(a, 0, 'ground', 1, C, V3(0, 0, 5), {x:0, z:-5}, false);
  let hit = null; const b = V3(C.x, C.y + 0.45, C.z - sp * STROKES.ground.tc);
  for (let i = 0; i < 600 && !hit; i++) { const ta = i * SUB_DT, bb = vcopy(b); b.z += sp * SUB_DT; Clock.tickStart = Math.floor(ta / TICK) * TICK; hit = sweepPaddle(a, a.swing, ta, ta + SUB_DT, bb, vcopy(b)); }
  check('ball clearly above the paddle face is not hit', !hit);
}

// ---------- 5. Shot solver accuracy
{
  let worst = 0;
  for (let i = 0; i < 60; i++) {
    const from = V3(rand(-2, 2), rand(0.3, 1.4), rand(5, 7.5)), tgt = {x:rand(-2.5, 2.5), z:rand(-6.3, -0.8)};
    const sol = solveShot(from, tgt, rand(0.8, 1.4), V3(rand(-60, 60), 0, 0), 0.12);
    const b = makeBall(); b.p = vcopy(from); b.v = vcopy(sol.v); b.w = vcopy(sol.w);
    let land = null, net = false;
    for (let k = 0; k < 4000 && !land; k++) { const ev = []; ballSubstep(b, SUB_DT, ev); for (const e of ev) { if (e.type === 'bounce') land = e; if (e.type === 'net') net = true; } }
    const err = land ? Math.hypot(land.x - tgt.x, land.z - tgt.z) : 99;
    if (net) worst = 99; else worst = Math.max(worst, err);
  }
  check('shot solver lands within 5 cm and clears the net', worst < 0.05, 'worst error ' + (worst * 100).toFixed(1) + ' cm');
}

// ---------- 5b. Shot shapes (v0.8): flat rally shots, power drives, curve shots
function shotFrom(mods, qPress, type, tz) {
  tz = tz || -4.5;
  Sim.players = [makeAthlete(0, LOOK), makeAthlete(1, LOOK)];
  const a = Sim.players[0]; a.pos = {x:0, z:5.5}; a.prev = {x:0, z:5.5};
  const C = V3(0.7, 0.95, 5.3);
  const sw = makeSwing(a, 0, type || 'ground', 1, C, V3(0, 0, 5.5), {x:0, z:tz}, false);
  sw.mods = mods; sw.pressErr = qPress || 0;
  const hit = {t:sw.tc, lx:0, ly:SWEET_Y * a.dims.b, faceSide:1, edge:false};
  return contactShot(a, sw, hit, C, {x:0, z:tz}, {scatter:0.0001, power:1});
}
function fly(shot, from) {
  const b = makeBall(); b.p = vcopy(from); b.v = vcopy(shot.v); b.w = vcopy(shot.w);
  let t = 0, apex = 0, maxDev = 0, land = null;
  const d0 = vnorm(V3(shot.target.x - from.x, 0, shot.target.z - from.z)), tr = V3(-d0.z, 0, d0.x);
  for (let k = 0; k < 4000 && !land; k++) {
    const ev = []; ballSubstep(b, SUB_DT, ev); t += SUB_DT; apex = Math.max(apex, b.p.y);
    const q = V3(b.p.x - from.x, 0, b.p.z - from.z); const dev = vdot(q, tr); if (Math.abs(dev) > Math.abs(maxDev)) maxDev = dev;
    for (const e of ev) if (e.type === 'bounce') land = {x:e.x, z:e.z, t};
  }
  return {t:land ? land.t : 99, apex, maxDev, land, speed:vlen(shot.v)};
}
{
  const C = V3(0.7, 0.95, 5.3);
  const n = fly(shotFrom(NO_MODS, 0, 'ground', -5.9), C), p = fly(shotFrom({power:true, curve:0}, 0, 'ground', -5.9), C);
  const mis = fly(shotFrom(NO_MODS, 0.12), C);
  __out('  normal: ' + n.speed.toFixed(1) + ' m/s, apex ' + n.apex.toFixed(2) + ' m, ' + n.t.toFixed(2) + ' s · mistimed: apex ' + mis.apex.toFixed(2) + ' m, ' + mis.t.toFixed(2) + ' s · drive: ' + p.speed.toFixed(1) + ' m/s, apex ' + p.apex.toFixed(2) + ' m, ' + p.t.toFixed(2) + ' s');
  check('rally shots stay low (apex under 2.1 m, even mistimed)', n.apex < 2.1 && mis.apex < 2.1);
  check('power drive is much faster and flatter than a normal shot', p.speed > n.speed * 1.3 && p.apex < n.apex && p.t < n.t * 0.78);
  const cl = shotFrom({power:false, curve:-1}), cr = shotFrom({power:false, curve:1});
  const fl = fly(cl, C), fr = fly(cr, C);
  __out('  curve left: mid-flight offset ' + (fl.maxDev * 100).toFixed(0) + ' cm, lands ' + (Math.hypot(fl.land.x - cl.target.x, fl.land.z - cl.target.z) * 100).toFixed(1) + ' cm from target');
  check('curve shots bow out and still land on the target', fl.maxDev > 0.25 && fr.maxDev < -0.25 &&
    Math.hypot(fl.land.x - cl.target.x, fl.land.z - cl.target.z) < 0.08 && Math.hypot(fr.land.x - cr.target.x, fr.land.z - cr.target.z) < 0.08);
}

// ---------- 6. Full matches: bot (human side) vs AI, all real physics
function botTick(bot) {
  const st = bot.st || (bot.st = {plan:null, shotId:-1, serveT:0.6});
  const a = Sim.players[0], t = Sim.t;
  Sim.input.mx = 0; Sim.input.mz = 0;
  Sim.input.aim = {x:rand(-2.2, 2.2), z:rand(-6.0, -3.0)};
  if (Match.state === 'serve' && Match.server === 0) {
    Sim.input.aim = {x:-Math.sign(Match.serverX) * 1.4, z:-4.5};
    if ((st.serveT -= TICK) <= 0) { Sim.input.swing = true; st.serveT = 0.6; }
    return;
  }
  let goal = {x:0, z:HL - 0.3};
  if (Match.state === 'rally' && Match.lastHitter === 1) {
    if (st.shotId !== Match.shots || !st.plan || t > st.replan) {
      st.shotId = Match.shots; st.replan = t + 0.1;
      const pred = predictPath(Sim.ball, 2.6, 1 / 240, 3); st.plan = null;
      for (let i = 0; i < pred.pts.length; i += 3) {
        const pt = pred.pts[i], nb = Match.bounces + pt.nb;
        if (pt.z < 0.3 || pt.t < 0.12) continue; if (nb >= 2) break;
        if ((Match.shots <= 2 || bot.groundOnly) && nb === 0) continue;
        if (pt.y < 0.25 || pt.y > 1.6) continue;
        const stand = {x:pt.x - 0.72, z:pt.z + 0.3};
        if (nb === 0 && stand.z - FOOT_R <= KITCHEN + 0.15) continue;
        if (Math.hypot(stand.x - a.pos.x, stand.z - a.pos.z) / P_SPEED <= pt.t - 0.15) {
          st.plan = {stand, swingAt:t + pt.t - STROKES[nb === 0 ? 'volley' : 'ground'].tc + gauss() * bot.timing}; break;
        }
      }
    }
    if (st.plan) {
      goal = st.plan.stand;
      if (t >= st.plan.swingAt) { Sim.input.swing = true; st.plan.swingAt = Infinity; }
    }
  }
  const dx = goal.x - a.pos.x, dz = goal.z - a.pos.z, dl = Math.hypot(dx, dz);
  if (dl > 0.05) { Sim.input.mx = dx / dl; Sim.input.mz = dz / dl; }
}

function playMatch(diff, timing) {
  simInit({diff, target:11}, LOOK, {paddleShape:'elongated'});
  const bot = {timing, groundOnly:true};
  const reasons = {}; let rallies = 0, shots = 0, ticks = 0, botHits = 0, aiHits = 0, tunnel = 0;
  let aiDives = 0, aiDiveHits = 0;
  while (Match.state !== 'over' && ticks < 120 * 60 * 25) {
    botTick(bot);
    const preState = Match.state;
    simTick(); ticks++;
    for (const e of Sim.events) {
      if (e.type === 'rallyEnd') { rallies++; reasons[e.reason] = (reasons[e.reason] || 0) + 1; shots += Match.shots; }
      if (e.type === 'hit') { if (e.side === 0) botHits++; else { aiHits++; if (e.info && e.info.dive) aiDiveHits++; } }
      if (e.type === 'swing' && e.side === 1 && e.dive) aiDives++;
    }
    Sim.events.length = 0;
    // tunnelling watchdog: ball must never be inside the net plane below the tape
    // (v2.2: the centre must CROSS the net plane below the tape between two ticks - a steep ball that cleared the tape
    //  and is dropping just past it is not a tunnel, the old 'near the plane and low' test flagged those)
    const b = Sim.ball, pb = Sim.prevBall;
    if (pb && b.active && !b.rolling && !pb.rolling && (Match.state === 'rally' || Match.state === 'serving') && Math.sign(pb.p.z) !== Math.sign(b.p.z) && pb.p.z !== 0) {
      const f = pb.p.z / (pb.p.z - b.p.z), y = pb.p.y + (b.p.y - pb.p.y) * f, x = pb.p.x + (b.p.x - pb.p.x) * f;
      if (y < netTopAt(x) - 0.02 && Math.abs(x) < HW) tunnel++;
    }
  }
  return {score:Match.score.slice(), rallies, avgShots:(shots / Math.max(1, rallies)).toFixed(2), reasons, botHits, aiHits, aiDives, aiDiveHits, minutes:(ticks / 120 / 60).toFixed(1), tunnel, over:Match.state === 'over'};
}
// ---------- 7. Magnet auto-move: a player who gets roughly there (0.9 m off) still connects
function sloppyTick(st, assist) {
  const a = Sim.players[0], inp = Sim.input;
  inp.mx = 0; inp.mz = 0; inp.assist = assist; inp.aim = {x:rand(-2.2, 2.2), z:rand(-6.0, -3.0)};
  if (Match.state === 'serve' && Match.server === 0) { inp.aim = {x:-Math.sign(Match.serverX) * 1.4, z:-4.5}; if ((st.serveT = (st.serveT || 0.6) - TICK) <= 0) { inp.swing = true; st.serveT = 0.6; } return; }
  if (!(Match.state === 'rally' && Match.lastHitter === 1)) { st.plan = null; return; }
  if (!st.plan || Sim.t - st.at > 0.1) { const p = assistPlan(a); if (p) { st.plan = p; st.at = Sim.t; if (st.shot !== Match.shots) { st.shot = Match.shots; st.err = (Math.random() < 0.5 ? -1 : 1) * 0.9; } } }
  const p = st.plan; if (!p) return;
  const r = rightOf(a), tx = p.x + r.x * st.err, tz = p.z + r.z * st.err, dx = tx - a.pos.x, dz = tz - a.pos.z, dl = Math.hypot(dx, dz);
  if (dl > 0.12) { inp.mx = dx / dl; inp.mz = dz / dl; }
  if (!(a.swing && !swingOver(a.swing, Sim.t)) && a.swingCd <= 0 && Sim.t >= p.tHit - STROKES[p.type].tc) inp.swing = true;
}
function sloppyMatch(assist) {
  simInit({diff:'medium', target:7}, LOOK, {paddleShape:'elongated'});
  const st = {}; let ticks = 0, hits = 0, rallies = 0, shots = 0;
  while (Match.state !== 'over' && ticks < 120 * 60 * 25) {
    sloppyTick(st, assist); simTick(); ticks++;
    for (const e of Sim.events) { if (e.type === 'hit' && e.side === 0) hits++; if (e.type === 'rallyEnd') { rallies++; shots += Match.shots; } }
    Sim.events.length = 0;
  }
  return {hits, rallies, avg:shots / Math.max(1, rallies), perRally:hits / Math.max(1, rallies)};
}
{
  // (v1.8.9: dives off for this one - a player 0.9 m off the ball now dives for it, which is not what's measured here)
  const dr = DIVE.reach; DIVE.reach = 0;
  const on = sloppyMatch(true), off = sloppyMatch(false);
  DIVE.reach = dr;
  __out('  roughly-positioned player: with magnet ' + on.perRally.toFixed(2) + ' hits/rally (avg ' + on.avg.toFixed(1) + ' shots), without ' + off.perRally.toFixed(2));
  check('magnet auto-move rescues roughly-right positioning', on.perRally > off.perRally * 1.3 && on.avg > 2.5);
}
// ---------- 7b. v2.19 the magnet never locks you: pressing a direction near the ball still moves you that way
{
  simInit({diff:'medium', target:7}, LOOK, {paddleShape:'elongated'});
  let tests = 0, moved = 0, st = {};
  for (let k = 0; k < 120 * 60 * 3 && tests < 30; k++) {
    const a = Sim.players[0], inp = Sim.input;
    sloppyTick(st, true);
    const g = Match.state === 'rally' && Match.lastHitter === 1 ? assistGoal(a) : null;
    if (g && g.urgency > 0.9 && Math.hypot(g.x - a.pos.x, g.z - a.pos.z) < 0.6 && !(a.swing && !swingOver(a.swing, Sim.t))) {
      // steer straight away from the magnet's spot for 0.4 s (from whatever speed you had): you end up running that way
      const dx = a.pos.x - g.x || 0.01, x0 = a.pos.x, sx = Math.sign(dx); tests++;
      for (let j = 0; j < 48; j++) { inp.mx = sx; inp.mz = 0; inp.swing = false; simTick(); Sim.events.length = 0; }
      if (a.vel.x * sx > P_SPEED * 0.4 || Match.state !== 'rally') moved++;
      st.plan = null;
    } else { simTick(); Sim.events.length = 0; }
  }
  check('auto-move never locks you: steering away from its spot near the ball moves you', tests >= 5 && moved === tests, moved + ' / ' + tests);
}
// ---------- 8. (the v0.9 Arcade style test: the style was removed in v2.15)

// ---------- 9. v1.8.9 dives + online lag compensation
// A ball comes past player `side` at `off` metres to its right (after the bounce), and swing is pressed at the
// ideal moment (the timing meter's PERFECT). For the online guest the press reaches the host `lag` s later.
function diveTrial(off, side, lag, mods, setup) {
  simInit({diff:'medium', target:11}, LOOK, LOOK, side === 1 ? ['human', 'remote'] : ['human', 'ai']);
  const a = Sim.players[side], s = side === 0 ? 1 : -1, r = rightOf(a);
  a.pos = {x:0, z:s * 5}; a.prev = {x:0, z:s * 5};
  Object.assign(Match, {state:'rally', lastHitter:1 - side, shots:3, bounces:1});
  Sim.remoteLag = lag ? lag + 0.05 : 0;
  if (setup) setup(a);
  const b = Sim.ball; b.p = V3(r.x * off, 1.0, s * -1); b.v = V3(0, 2.5, s * 11); b.w = V3(); b.active = true; b.hitCd = 0;
  let pressAt = null, sent = false, hit = null, dive = null, maxMove = 0, ended = null;
  for (let k = 0; k < 400 && !hit && !ended; k++) {
    if (pressAt == null) {
      const ch = chooseContact(a, Sim.t, Sim.ball, Match.bounces, {dive:true});
      if (ch.tHit != null && ch.tHit <= (ch.dive ? DIVE.tc : STROKES.ground.tc) + 0.004) pressAt = Sim.t;
    }
    if (pressAt != null && !sent && Sim.t >= pressAt + (lag || 0) - 1e-9) {
      const inp = Sim.inputs[side]; inp.swing = true; inp.swingT = lag ? pressAt : null; if (mods) inp.swingMods = mods; sent = true;
    }
    simTick();
    if (a.dive) dive = a.dive;
    maxMove = Math.max(maxMove, Math.hypot(a.pos.x, a.pos.z - s * 5));
    for (const e of Sim.events) { if (e.type === 'hit' && e.side === side) hit = Object.assign({}, e.info, {v:vcopy(e.info.v)}); if (e.type === 'rallyEnd') ended = e; }
    Sim.events.length = 0;
  }
  return {hit, dive, maxMove, ended, pressed:pressAt != null};
}
{
  const reach = diveReach(), rows = [];
  let ok = true;
  for (const off of [0.75, 1.5, 1.9, 2.1, 2.6]) {
    const r = diveTrial(off, 0, 0);
    rows.push(off + ' m: ' + (r.hit ? 'hit' + (r.hit.dive ? ' (dive, power ' + r.hit.power.toFixed(2) + ')' : ' (power ' + r.hit.power.toFixed(2) + ')') : 'miss') + (r.dive ? ', moved ' + r.maxMove.toFixed(2) + ' m' : ''));
    const inRange = off <= reach - 0.12;
    if (inRange && !r.hit) ok = false;
    if (off > reach + 0.15 && r.hit) ok = false;
    if (r.hit && off > REACH + DIVE.minGain + 0.05 && !(r.hit.dive && r.hit.power <= DIVE.power + 1e-9)) ok = false;
    if (r.dive && r.maxMove > DIVE.reach * BODY_W + 0.45) ok = false;
  }
  __out('  dives (reach ' + REACH.toFixed(2) + ' m, dive reach ' + reach.toFixed(2) + ' m): ' + rows.join(' · '));
  check('a perfectly timed swing at a wide ball dives, hits weaker, and dives only so far', ok);
  const lags = [0.1, 0.25, 0.4].map(L => { const r = diveTrial(0.7, 1, L); return {L, hit:!!r.hit, ended:r.ended && r.ended.reason}; });
  __out('  online guest, perfect press arriving late: ' + lags.map(x => x.L + ' s ' + (x.hit ? 'hit' : 'MISS (' + x.ended + ')')).join(' · '));
  check('lag compensation: a guest\'s perfectly timed swing hits even 0.4 s late', lags.every(x => x.hit));
}

// ---------- 10. v2.0 doubles (four AI players) + best of 3
function doublesMatch(diff, target) {
  simInit({diff, target:target || 11}, [LOOK, LOOK, LOOK, LOOK], ['ai', 'ai', 'ai', 'ai']);
  let ticks = 0, rallies = 0, shots = 0, hits = [0, 0, 0, 0];
  while (Match.state !== 'over' && ticks < 120 * 60 * 30) {
    simTick(); ticks++;
    for (const e of Sim.events) { if (e.type === 'rallyEnd') { rallies++; shots += Match.shots; } if (e.type === 'hit') hits[e.idx]++; }
    Sim.events.length = 0;
  }
  return {over:Match.state === 'over', score:Match.score.slice(), rallies, avg:shots / Math.max(1, rallies), hits, minutes:ticks / 7200};
}
{
  // the rotation is checked against a replay of the rules on the recorded results
  simInit({diff:'medium', target:11}, [LOOK, LOOK, LOOK, LOOK], ['ai', 'ai', 'ai', 'ai']);
  let ok = Match.serverNum === 2 && Match.serverIdx === Match.courtR[0], seq = [];
  for (const w of [0, 0, 1, 1, 0, 1, 1, 1]) {   // force rally results and follow the rotation
    const before = {server:Match.server, idx:Match.serverIdx, num:Match.serverNum, score:Match.score.slice()};
    Match.state = 'rally'; endRallyNow(w, 'TEST'); Match.timer = 0; rulesTick(0);
    seq.push(Match.score[Match.server] + '-' + Match.score[1 - Match.server] + '-' + Match.serverNum + ' p' + Match.serverIdx);
    if (w === before.server && (Match.serverIdx !== before.idx || Match.score[w] !== before.score[w] + 1)) ok = false;
    if (w !== before.server && before.num === 1 && (Match.server !== before.server || Match.serverNum !== 2 || Match.serverIdx === before.idx)) ok = false;
    if (w !== before.server && before.num === 2 && (Match.server === before.server || Match.serverNum !== 1)) ok = false;
    const pos = servePositions(), sv = Sim.players[Match.serverIdx];
    if (Math.sign(pos[sv.idx].x) !== Math.sign(Match.serverX)) ok = false;
  }
  __out('  doubles serving: start 0-0-2, then ' + seq.join(' · '));
  check('doubles serving order (0-0-2 start, court swaps, second server, side outs)', ok);
  const r = doublesMatch('medium', 11);
  __out('  doubles AI match: ' + JSON.stringify({over:r.over, score:r.score, rallies:r.rallies, avg:r.avg.toFixed(2), hits:r.hits, minutes:r.minutes.toFixed(1)}));
  check('doubles match completes with real rallies and every player hitting', r.over && r.avg > 2.5 && r.hits.every(h => h > 3));
  simInit({diff:'medium', target:3, bestOf:3}, LOOK, {paddleShape:'elongated'}, ['ai', 'ai']);
  let games = [], ticks = 0;
  while (Match.state !== 'over' && ticks < 120 * 60 * 30) { simTick(); ticks++; for (const e of Sim.events) if (e.type === 'gameStart') games.push(e.games.join('-')); Sim.events.length = 0; }
  __out('  best of 3 (games to 3): ' + Match.games.join('-') + (games.length ? ', game starts after ' + games.join(', ') : ''));
  check('best of 3 plays on to a second game and ends at two games', Match.state === 'over' && Math.max(...Match.games) === 2 && games.length >= 1);
}

// ---------- 11. v2.2 hold-to-charge: a tap is soft, a full charge is hard (same timing)
{
  const tap = diveTrial(0.75, 0, 0, {power:false, curve:0, charge:0.1}), full = diveTrial(0.75, 0, 0, {power:false, curve:0, charge:1});
  const sp = r => r.hit ? vlen(r.hit.v).toFixed(1) : 'miss';
  __out('  charge: tap power ' + (tap.hit ? tap.hit.power.toFixed(2) : '-') + ' (' + sp(tap) + ' m/s) · full ' + (full.hit ? full.hit.power.toFixed(2) : '-') + ' (' + sp(full) + ' m/s)');
  check('a full charge hits harder than a tap', tap.hit && full.hit && full.hit.power > tap.hit.power + 0.4 && vlen(full.hit.v) > vlen(tap.hit.v));
}
// v2.8.3 (owner): a full serve bar is full power, not "overcharged" - it lands in about as often as the green zone
{
  const serveFaults = (charge, n) => {
    let bad = 0, sp = 0, seed = 12345;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;   // the same aims for both bar levels
    for (let i = 0; i < n; i++) {
      simInit({diff:'medium', target:11}, LOOK, LOOK, ['human', 'ai']);
      const a = Sim.players[0], s = a.side === 0 ? -1 : 1;
      Sim.inputs[0].aim = {x:(rnd() * 2 - 1) * HW, z:s * (KITCHEN + 0.3 + rnd() * (HL - KITCHEN - 0.3))};
      let sent = false, land = null;
      for (let k = 0; k < 900 && !land; k++) {
        if (!sent && Match.state === 'serve' && Match.serverIdx === 0) { Sim.inputs[0].swing = true; Sim.inputs[0].swingMods = {power:false, curve:0, charge}; sent = true; }
        simTick();
        for (const e of Sim.events) if (e.type === 'hit' && e.side === 0 && !land) {
          sp += vlen(e.info.v);
          const c = cloneBall(Sim.ball); c.hitCd = 0;
          for (let j = 0; j < 4000 && !land; j++) { const ev = []; ballSubstep(c, SUB_DT, ev); for (const x of ev) { if (x.type === 'net') land = {net:true}; else if (x.type === 'bounce' && !land) land = {x:x.x, z:x.z}; } }
        }
        Sim.events.length = 0;
      }
      const ca = clampAim(a, Sim.inputs[0].aim, true);
      if (!land || land.net || Math.abs(land.z) < KITCHEN - BALL_R || Math.abs(land.z) > HL + BALL_R || Math.abs(land.x) > HW + BALL_R || land.x * Math.sign(ca.x) < -BALL_R) bad++;
    }
    return {bad, sp:sp / n};
  };
  const zone = serveFaults((SERVE_ZONE[0] + SERVE_ZONE[1]) / 2, 60), full = serveFaults(1, 60);
  __out('  serve faults out of 60: green zone ' + zone.bad + ' (' + zone.sp.toFixed(1) + ' m/s) · full bar ' + full.bad + ' (' + full.sp.toFixed(1) + ' m/s)');
  check('a full serve bar is full power, not wild (lands in like the green zone)', full.bad <= 5 && full.sp >= zone.sp - 0.15);
}
// v2.8.5 (owner): a full-charge rally hit released inside the forgiving window goes where you aim (timing no longer turns it)
{
  let seed = 4242, n = 0, out = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 80; i++) {
    simInit({diff:'medium', target:11}, LOOK, LOOK, ['human', 'ai']);
    const a = Sim.players[0], b = Sim.ball, err = (rnd() * 2 - 1) * 0.08;
    a.pos = {x:0, z:6.4}; a.prev = {x:0, z:6.4};
    Object.assign(Match, {state:'rally', lastHitter:1, shots:5, bounces:1});
    Sim.inputs[0].aim = {x:(rnd() * 2 - 1) * HW, z:-(KITCHEN + 0.3 + rnd() * (HL - KITCHEN - 0.3))};
    b.p = V3(rightOf(a).x * 0.7, 1.3, -2); b.v = V3(0, 3, 14); b.w = V3(); b.active = true; b.hitCd = 0;
    let pressed = false, land = null;
    for (let k = 0; k < 600 && !land; k++) {
      if (!pressed) { const ch = chooseContact(a, Sim.t, Sim.ball, Match.bounces, {dive:false}); if (ch.tHit != null && ch.tHit <= STROKES.ground.tc + err + 0.004) { Sim.inputs[0].swing = true; Sim.inputs[0].swingMods = {power:false, curve:0, charge:1}; pressed = true; } }
      simTick();
      for (const e of Sim.events) if (e.type === 'hit' && e.side === 0 && !land) {
        const c = cloneBall(b); c.hitCd = 0;
        for (let j = 0; j < 4000 && !land; j++) { const ev = []; ballSubstep(c, SUB_DT, ev); for (const x of ev) { if (x.type === 'net') land = {net:true}; else if (x.type === 'bounce' && !land) land = {x:x.x, z:x.z}; } }
      }
      Sim.events.length = 0;
    }
    if (!land) continue;
    n++; if (land.net || Math.abs(land.x) > HW + BALL_R || Math.abs(land.z) > HL + BALL_R) out++;
  }
  __out('  full-charge rally hits (release within 0.08 s): ' + (n - out) + '/' + n + ' land in');
  check('a well-timed full-charge hit lands where you aim', n >= 70 && out <= 2);
}

// ---------- 12. v2.2.1 hit registration: an early press while still running to the ball connects; a press on the
// return never plans an illegal volley (it used to plan one - often a dive - and lose the point to the two-bounce rule)
{
  let hits = 0, tries = 0;
  for (const start of [-2.4, -2.8, 2.4, 2.8]) for (const early of [0.5, 0.6]) {
    simInit({diff:'medium', target:11}, LOOK, LOOK);
    const a = Sim.players[0];
    a.pos = {x:start, z:5}; a.prev = {x:start, z:5};
    Object.assign(Match, {state:'rally', lastHitter:1, shots:3, bounces:1});
    const b = Sim.ball; b.p = V3(0, 1.0, -4); b.v = V3(0, 3.5, 11); b.w = V3(); b.active = true; b.hitCd = 0;
    const tArr = (5 - -4) / 11, goalX = start < 0 ? -0.75 : 0.75;   // stand an arm's length beside the ball
    let hit = false, sent = false; tries++;
    for (let k = 0; k < 300 && !hit; k++) {
      const inp = Sim.inputs[0], dx = goalX - a.pos.x;
      inp.mx = Math.abs(dx) > 0.05 ? Math.sign(dx) : 0; inp.mz = 0;
      if (!sent && Sim.t >= tArr - early) { inp.swing = true; sent = true; }
      simTick();
      for (const e of Sim.events) if (e.type === 'hit' && e.side === 0) hit = true;
      Sim.events.length = 0;
    }
    if (hit) hits++;
  }
  check('an early press while still running to the ball connects', hits === tries, hits + '/' + tries);
  simInit({diff:'medium', target:11}, LOOK, LOOK);
  const a = Sim.players[0]; a.pos = {x:0.7, z:6.3}; a.prev = {x:0.7, z:6.3};
  Object.assign(Match, {state:'rally', lastHitter:1, shots:1, bounces:0});   // the serve is on its way: it must bounce
  const b = Sim.ball; b.p = V3(0, 1.31, 2.7); b.v = V3(0, -0.44, 9); b.w = V3(); b.active = true; b.hitCd = 0;
  const sw = planSwing(a, Sim.t, b, {x:0, z:-4}, 0, NO_MODS, {dive:true, rules:{mustBounce:true}});
  check('a press on the return plans a contact after the bounce, not a volley', !sw.volley, 'type ' + sw.type);
}

// ---------- 12. every game starts with the serve from the server's right-hand court (singles, doubles, game 2)
{
  const onRight = () => { const a = Sim.players[Match.serverIdx], r = rightOf(a); return a.pos.x * r.x + a.pos.z * r.z > 0 && Math.sign(Match.serverX) === Math.sign(a.pos.x); };
  let ok = true;
  simInit({diff:'medium', target:11}, LOOK, LOOK, ['ai', 'ai']); ok = ok && onRight();
  simInit({diff:'medium', target:11}, [LOOK, LOOK, LOOK, LOOK], ['ai', 'ai', 'ai', 'ai']); ok = ok && onRight();
  simInit({diff:'medium', target:3, bestOf:3}, LOOK, LOOK, ['ai', 'ai']);
  Match.score = [2, 0]; Match.state = 'rally'; endRallyNow(0, 'T'); Match.timer = 0; rulesTick(0); ok = ok && onRight() && Match.server === 1;
  simInit({diff:'medium', target:3, bestOf:3}, [LOOK, LOOK, LOOK, LOOK], ['ai', 'ai', 'ai', 'ai']);
  Match.score = [2, 0]; Match.state = 'rally'; endRallyNow(0, 'T'); Match.timer = 0; rulesTick(0); ok = ok && onRight() && Match.serverNum === 2;
  // v2.4.1 rulebook check (USA Pickleball 5.A / 5.B / 6.B): an independent model of server, server number and courts,
  // compared with the game after every random point in singles and doubles
  let all = 0, bad = 0, why = '';
  for (const n of [2, 4]) {
    if (n === 4) simInit({diff:'medium', target:11}, [LOOK, LOOK, LOOK, LOOK], Array(4).fill('ai')); else simInit({diff:'medium', target:11}, LOOK, LOOK, ['ai', 'ai']);
    const M = {server:Match.server, num:n === 4 ? 2 : 1, idx:Match.serverIdx, score:[0, 0], start:[0, 1]};   // start: each team's starting server
    const rightOfTeam = t => n === 4 ? (M.score[t] % 2 === 0 ? M.start[t] : partnerIdx(M.start[t])) : t;
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let p = 0; p < 70 && Match.state !== 'over'; p++) {
      const w = rnd() < 0.5 ? 0 : 1;
      Match.state = 'rally'; endRallyNow(w, 'T'); Match.timer = 0; rulesTick(0);
      if (w === M.server) M.score[w]++;
      else if (n === 4 && M.num === 1) { M.num = 2; M.idx = partnerIdx(M.idx); }
      else { M.server = w; M.num = 1; M.idx = rightOfTeam(w); }
      if (Match.state !== 'serve') continue;
      all++;
      const sv = Sim.players[Match.serverIdx], wantRight = n === 4 ? rightOfTeam(M.server) === M.idx : M.score[M.server] % 2 === 0;
      const r = rightOf(sv), inRight = sv.pos.x * r.x + sv.pos.z * r.z > 0;
      const rv = Sim.players.filter(q => q.side !== sv.side).find(q => Math.sign(q.pos.x) === -Math.sign(sv.pos.x) && Math.abs(q.pos.z) > HL);   // diagonal, behind the baseline
      const ok1 = Match.server === M.server && Match.serverIdx === M.idx && (n === 2 || Match.serverNum === M.num) && inRight === wantRight && !!rv;
      if (!ok1) { bad++; if (!why) why = (n === 4 ? 'doubles' : 'singles') + ' point ' + p + ': server ' + Match.serverIdx + '/' + M.idx + ' num ' + Match.serverNum + '/' + M.num + ' right ' + inRight + '/' + wantRight + ' receiver ' + (rv ? rv.idx : '-'); }
    }
  }
  __out('  rulebook serves checked: ' + all + ', wrong: ' + bad + (why ? ' (' + why + ')' : ''));
  ok = ok && all > 30 && bad === 0;
  check('serving follows the rulebook: server, server number, court and diagonal receiver after every point', ok);
}

// ---------- 13. v2.2 signature moves: an armed full meter turns the next hit into the move
{
  const rows = []; let ok = true;
  const base = diveTrial(0.7, 0, 0, {power:false, curve:0, charge:1});
  for (const id of Object.keys(SIGS).filter(x => x !== 'freeze')) {   // (v2.3.1: Freeze is used at once, test 13b)
    let pa = null, frozeFor = 0;
    const r = diveTrial(0.7, 0, 0, {power:false, curve:0, charge:1}, a => { a.look = Object.assign({}, a.look, {sig:id}); a.sig = 1; a.sigArmed = true; pa = a; });
    if (!r.hit || r.hit.sig !== id || pa.sig !== 0 || pa.sigArmed) ok = false;
    if (id === 'freeze') {   // the ball must hang in the air for a while after the hit
      let still = 0, prev = vcopy(Sim.ball.p);
      for (let k = 0; k < 120; k++) { simTick(); Sim.events.length = 0; if (vlen(vsub(Sim.ball.p, prev)) < 1e-6) still++; prev = vcopy(Sim.ball.p); }
      frozeFor = still / 120; if (still < 30) ok = false;
    }
    rows.push(id + ' ' + (r.hit ? vlen(r.hit.v).toFixed(1) + ' m/s' : 'miss') + (id === 'freeze' ? ' (froze ' + frozeFor.toFixed(2) + ' s)' : ''));
    if (id === 'super' && !(r.hit && base.hit && vlen(r.hit.v) > vlen(base.hit.v) + 6)) ok = false;
  }
  __out('  signature moves (normal hit ' + (base.hit ? vlen(base.hit.v).toFixed(1) : '-') + ' m/s): ' + rows.join(' · '));
  check('signature moves fire from an armed full meter and empty it', ok);
}

// ---------- 14. v2.5 ranked ELO: K factors, doubles, floor, promotion shield, demotion buffer, soft landing, Pickle King
{
  const r = (o, won, opp, extra) => applyMatchResult(o, Object.assign({won, oppElo:opp}, extra || {}));
  const fresh = rankedRecord(null), out = [];
  // v2.8 placement: the ELO doesn't move for 10 games, then it's set from them (performance + the 500 start, max 1399)
  // (v2.12.3 ranks: Silver 600, Gold 800, Platinum 1000, Diamond 1200, Ruby 1400, Champion 1600)
  const a = r(fresh, true, 500);
  out.push(['new player starts 500 Bronze; a placement win moves nothing', fresh.elo === 500 && fresh.rank === 0 && a.after === 500 && a.delta === 0 && a.placement && a.player.place.n === 1]);
  let pw = fresh, pl = fresh, pm = fresh, last = null;
  for (let i = 0; i < 10; i++) { pw = r(pw, true, 850).player; pl = r(pl, false, 500).player; last = r(pm, i % 2 === 0, 500); pm = last.player; }
  out.push(['placement sets the ELO at the end: 10 wins vs 850 -> Platinum+, 10 losses vs 500 -> Bronze, 5/5 -> between',
    pw.rankedGames === 10 && !pw.place && pw.elo >= 1000 && pw.elo <= 1399 && pl.elo < 500 && pm.elo > pl.elo && pm.elo < pw.elo && last.placed && pw.rank === rankIndexOf(pw.elo)]);
  out.push(['during placement you play at your estimate', rankedStrength(r(fresh, true, 850).player) > 500 && rankedStrength({elo:1100, rankedGames:20}) === 1100]);
  const b = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, true, 1100);
  out.push(['K 24 after placement; a win pays double (v2.17.2)', b.K === 24 && b.delta === 24]);
  const c = r({elo:1700, rankedGames:30, rank:6, shieldGames:0}, false, 1700);
  out.push(['K 16 at Champion (1600+)', c.K === 16 && c.delta === -8]);
  const d = r({elo:10, rankedGames:13, rank:0, shieldGames:0}, false, 700);
  out.push(['ELO never below 0, Bronze never demoted', d.after >= 0 && d.player.rank === 0 && !d.demoted]);
  const e = r({elo:790, rankedGames:12, rank:1, shieldGames:0}, true, 1000);   // Silver -> Gold
  out.push(['promotion sets a 3-game shield', e.promoted && e.player.rank === 2 && e.player.shieldGames === 3]);
  const f = r(e.player, false, 1500);                             // shielded loss: stays at 800 and Gold
  out.push(['shield: no drop below the rank, counts down', !f.demoted && f.player.rank === 2 && f.after >= 800 && f.player.shieldGames === 2]);
  const g = r({elo:810, rankedGames:12, rank:2, shieldGames:0}, false, 810);  // 798: inside the 25-point buffer
  out.push(['demotion buffer: 798 is still Gold', !g.demoted && g.player.rank === 2 && g.after === 798]);
  const h = r({elo:780, rankedGames:12, rank:2, shieldGames:0}, false, 780);  // 768 -> demoted, lands at 775
  out.push(['soft landing: Gold -> Silver at 775 with a 1-game shield', h.demoted && h.player.rank === 1 && h.after === 775 && h.player.shieldGames === 1]);
  const dbl = r({elo:1000, rankedGames:12, rank:2, shieldGames:0}, true, 1000, {teamElo:1000});
  const dbl2 = r({elo:1100, rankedGames:12, rank:3, shieldGames:0}, true, 1000, {teamElo:1000});
  out.push(['doubles: team averages decide the change, both teammates get it', dbl.delta === dbl2.delta && dbl.delta === 24]);
  const king = getPickleKing([{name:'a', elo:990}, {name:'b', elo:1300}, {name:'c', elo:1100}]), none = getPickleKing([{name:'x', elo:999}]);
  out.push(['Pickle King: the single top player, Platinum (1000) or above', king && king.name === 'b' && none === null]);
  out.push(['ranks: 599 Bronze, 600 Silver, 1000 Platinum, 1599 Ruby, 1600 Champion', getRank(599).id === 'bronze' && getRank(600).id === 'silver' && getRank(1000).id === 'platinum' && getRank(1599).id === 'ruby' && getRank(1600).id === 'champion']);
  out.push(['an old save keeps its ELO and moves up to the rank it now reaches (Silver at 1100 -> Platinum)', rankedRecord({elo:1100, rankedGames:30, rank:1}).rank === 3 && rankedRecord({elo:890, rankedGames:30, rank:2}).rank === 2]);
  // v2.6: loss-streak guard, first-win bonus, seasons, rank paddles
  const sg = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, false, 1100, {lossStreak:3});
  out.push(['after 3 losses in a row a loss costs half', sg.streakGuard && sg.delta === -6]);
  const fw = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, true, 1100, {firstWinToday:true});
  out.push(['first win of the day: +20 on top', fw.bonus === 20 && fw.delta === 44]);
  // v2.17.2: every win pays at least 15; a loss costs half of what that match would have paid for a win
  const weak = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, true, 700), weakL = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, false, 700);
  const strong = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, true, 1400), strongL = r({elo:1100, rankedGames:20, rank:3, shieldGames:0}, false, 1400);
  out.push(['a win pays at least +15; a loss costs half the win', weak.delta === 15 && weakL.delta === -8 && strong.delta === 41 && strongL.delta === -21]);
  const s1 = seasonReset({elo:1550, rankedGames:40, rank:6, shieldGames:2}), s2 = seasonReset({elo:500, rankedGames:30, rank:0, shieldGames:0});
  out.push(['season reset: 1550 -> 1075 Platinum, 500 stays, 5 placement games', s1.elo === 1075 && s1.rank === 3 && s1.shieldGames === 0 && s1.rankedGames === 5 && s2.elo === 500 && s1.place && s1.place.prior === 1075 && inPlacement(s1)]);
  out.push(['season ids are calendar months', seasonId(new Date(Date.UTC(2026, 11, 31, 23))) === '2026-12' && seasonId(new Date(Date.UTC(2027, 0, 1))) === '2027-01' && seasonEnds(new Date(Date.UTC(2026, 11, 5))).getUTCMonth() === 0]);
  out.push(['rank paddles unlock with the peak rank', rankPaddleOpen('gold', 2) && !rankPaddleOpen('ruby', 4) && rankPaddleOpen('champion', 6)]);
  const bad = out.filter(x => !x[1]).map(x => x[0]);
  __out('  ranked: ' + out.length + ' rules checked' + (bad.length ? ', failing: ' + bad.join(' | ') : ''));
  check('ranked ELO rules (K, doubles, floor, promotion shield, demotion buffer, soft landing, Pickle King)', !bad.length);
}

// ---------- 13d. v2.8 Super Strike laser: fast, straight, always lands in the court (any contact, any aim)
{
  let bad = 0, n = 0, minV = 99, maxBend = 0;
  for (let i = 0; i < 400; i++) {
    const s = i % 2 ? 1 : -1, from = V3((Math.random() * 2 - 1) * (HW + 0.5), 0.25 + Math.random() * 1.6, -s * (0.5 + Math.random() * (HL + 1)));
    const aim = {x:(Math.random() * 2 - 1) * (HW + 3), z:s * (Math.random() * (HL + 4) - 1)};
    const t = {x:clamp(aim.x, -HW + 0.45, HW - 0.45), z:s * clamp(Math.abs(aim.z), KITCHEN + 0.8, HL - 0.45)};
    const L = sigLaser(from, t, s), b = makeBall(); b.p = vcopy(from); b.v = vcopy(L.v); b.laser = L.laser;
    const pr = predictPath(b, 2, 1 / 240, 1), bn = pr.bounces[0]; n++;
    minV = Math.min(minV, Math.hypot(L.v.x, L.v.z));
    if (L.laser.g2 === 0) { const mid = pr.pts[Math.floor(pr.pts.length / 3)]; if (mid) maxBend = Math.max(maxBend, Math.abs(mid.vy - L.v.y)); }
    if (pr.net || !bn || Math.abs(bn.x) > HW || Math.abs(bn.z) > HL || Math.sign(bn.z) !== s || Math.hypot(bn.x - t.x, bn.z - t.z) > 0.3) bad++;
  }
  __out('  super strike laser: ' + (n - bad) + '/' + n + ' land on target in the court, horizontal speed >= ' + minV.toFixed(1) + ' m/s, straight-line bend ' + maxBend.toFixed(3));
  check('Super Strike flies straight and fast and always lands in the court', bad === 0 && minV >= 28 && maxBend < 1e-6);
  // the server's hand resets the ball every tick of the 'serve' state: a laser flag left on the ball can't freeze the serve's drop
  simInit({diff:'medium', target:11}, LOOK, {paddleShape:'elongated'});
  Sim.ball.laser = {s:-1, g1:0, g2:0}; Sim.ball.v = V3(0, 0, -20);
  for (let k = 0; k < 30; k++) { simTick(); Sim.events.length = 0; }
  Sim.input.aim = {x:-1.4, z:-4.5}; Sim.input.swing = true;
  let served = false;
  for (let k = 0; k < 240 && !served; k++) { simTick(); served = Sim.events.some(e => e.type === 'hit'); Sim.events.length = 0; }
  check('a leftover laser flag is cleared while the server holds the ball (the serve still drops and is hit)', served && !Sim.ball.laser);
}

// ---------- 13c. v2.4.1 a frozen ball can be hit where it hangs
{
  simInit({diff:'medium', target:11}, LOOK, LOOK, ['human', 'ai']);
  const a = Sim.players[0], r = rightOf(a);
  a.pos = {x:0, z:5}; a.prev = {x:0, z:5};
  Object.assign(Match, {state:'rally', lastHitter:1, shots:3, bounces:1});
  const b = Sim.ball; b.p = V3(r.x * 0.72 * BODY_W, 0.9, 4.7); b.v = V3(0, 0.5, 9); b.w = V3(); b.active = true; b.hitCd = 0;
  b.freeze = {at:Sim.t, until:Sim.t + SIG_FREEZE_T};
  let pressed = false, hitWhileFrozen = false, hit = null;
  for (let k = 0; k < 240 && !hit; k++) {
    if (!pressed) { const ch = chooseContact(a, Sim.t, Sim.ball, Match.bounces, {dive:false}); if (ch.tHit != null && ch.tHit <= STROKES.ground.tc + 0.004) { const inp = Sim.inputs[0]; inp.swing = true; inp.swingMods = {power:false, curve:0, charge:0.8}; pressed = true; } }
    const frozen = !!(b.freeze && Sim.t < b.freeze.until);
    simTick();
    for (const e of Sim.events) if (e.type === 'hit' && e.side === 0) { hit = e.info; hitWhileFrozen = frozen; }
    Sim.events.length = 0;
  }
  check('a frozen ball can be hit where it hangs (and the hit ends the freeze)', !!hit && hitWhileFrozen && !b.freeze && vlen(b.v) > 5, hit ? 'hit at ' + vlen(hit.v).toFixed(1) + ' m/s, while frozen ' + hitWhileFrozen + ', freeze left ' + !!b.freeze + ', pressed ' + pressed : 'no hit');
}

// ---------- 13b. v2.3.1 Freeze: F stops the ball wherever it is for SIG_FREEZE_T, then it carries on and can be hit
{
  simInit({diff:'medium', target:11}, LOOK, LOOK, ['human', 'ai']);
  const a = Sim.players[0], r = rightOf(a);
  a.pos = {x:0, z:5}; a.prev = {x:0, z:5};
  Object.assign(Match, {state:'rally', lastHitter:1, shots:3, bounces:1});
  a.look = Object.assign({}, a.look, {sig:'freeze'}); a.sig = 1;
  const b = Sim.ball; b.p = V3(r.x * 0.7, 1.0, -1); b.v = V3(0, 2.5, 11); b.w = V3(); b.active = true; b.hitCd = 0;
  const v0 = vcopy(b.v); let still = 0, prev = vcopy(b.p), hit = null, pressed = false, sigEv = 0, vAfter = null, sig0 = null;
  Sim.inputs[0].arm = true;
  for (let k = 0; k < 420 && !hit; k++) {
    if (!pressed) { const ch = chooseContact(a, Sim.t, Sim.ball, Match.bounces, {dive:true}); if (ch.tHit != null && ch.tHit <= STROKES.ground.tc + 0.004) { const inp = Sim.inputs[0]; inp.swing = true; inp.swingMods = {power:false, curve:0, charge:1}; pressed = true; } }
    simTick(); if (k === 0) sig0 = a.sig;
    if (vlen(vsub(b.p, prev)) < 1e-6) still++; else if (!vAfter) vAfter = vcopy(b.v);
    prev = vcopy(b.p);
    for (const e of Sim.events) { if (e.type === 'hit' && e.side === 0) hit = e.info; if (e.type === 'sig' && e.id === 'freeze') sigEv++; }
    Sim.events.length = 0;
  }
  __out('  freeze: ball still ' + (still / 120).toFixed(2) + ' s, meter after ' + sig0 + ', then ' + (hit ? 'hit at ' + vlen(hit.v).toFixed(1) + ' m/s' : 'NO HIT'));
  check('Freeze stops the ball where it is for a second, then the player still hits it',
    Math.abs(still / 120 - SIG_FREEZE_T) < 0.06 && sig0 === 0 && sigEv === 1 && !!hit && vAfter && Math.abs(vAfter.z - v0.z) < 0.5);
}

let aiDives = 0;
for (const diff of ['easy', 'medium', 'hard']) {
  const r = playMatch(diff, 0.03);
  aiDives += r.aiDives;
  __out('  match vs ' + diff + ': ' + JSON.stringify(r));
  check('match vs ' + diff + ' completes with real rallies', r.over && r.tunnel === 0 && r.avgShots > 2.5, 'avg shots/rally ' + r.avgShots);
}
check('the AI dives for balls it cannot otherwise reach', aiDives > 0, aiDives + ' AI dives in 3 matches');

// ---------- 11c. v2.11 (owner): a curve still bends at full charge - harder curves bend more - and still lands in
{
  let seed = 777; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const curveShot = (charge, power, aim) => {
    simInit({diff:'medium', target:11}, LOOK, LOOK, ['human', 'ai']);
    const a = Sim.players[0], b = Sim.ball; a.pos = {x:0, z:6.2}; a.prev = {x:0, z:6.2};
    Object.assign(Match, {state:'rally', lastHitter:1, shots:5, bounces:1}); Sim.inputs[0].aim = aim;
    b.p = V3(rightOf(a).x * 0.7, 1.2, -2); b.v = V3(0, 3, 13); b.w = V3(); b.active = true; b.hitCd = 0;
    let pressed = false, out = null;
    for (let k = 0; k < 600 && !out; k++) {
      if (!pressed) { const ch = chooseContact(a, Sim.t, Sim.ball, Match.bounces, {dive:false}); if (ch.tHit != null && ch.tHit <= STROKES.ground.tc + 0.004) { Sim.inputs[0].swing = true; Sim.inputs[0].swingMods = {power, curve:1, charge}; pressed = true; } }
      simTick();
      for (const e of Sim.events) if (e.type === 'hit' && e.side === 0 && !out) {
        const c = cloneBall(b); c.hitCd = 0; const p0 = vcopy(c.p), pts = []; let land = null;
        for (let j = 0; j < 4000 && !land; j++) { const ev = []; ballSubstep(c, SUB_DT, ev); pts.push(vcopy(c.p)); for (const x of ev) { if (x.type === 'net') land = {net:true}; else if (x.type === 'bounce') land = {x:x.x, z:x.z}; } }
        const p1 = pts[pts.length - 1], dx = p1.x - p0.x, dz = p1.z - p0.z, L = Math.hypot(dx, dz) || 1;
        let bow = 0; for (const p of pts) bow = Math.max(bow, Math.abs(((p.x - p0.x) * dz - (p.z - p0.z) * dx) / L));
        out = {bow, land};
      }
      Sim.events.length = 0;
    }
    return out;
  };
  const soft = curveShot(0.3, false, {x:0, z:-5}), full = curveShot(1, false, {x:0, z:-5}), drive = curveShot(1, true, {x:0, z:-5});
  let n = 0, outs = 0;
  for (let i = 0; i < 40; i++) { const r = curveShot(1, i % 2 === 1, {x:(rnd() * 2 - 1) * HW * 0.85, z:-(KITCHEN + 0.6 + rnd() * (HL - KITCHEN - 1.2))}); if (!r || !r.land) continue; n++; if (r.land.net || Math.abs(r.land.x) > HW + BALL_R || Math.abs(r.land.z) > HL + BALL_R) outs++; }
  __out('  curve bow: soft ' + soft.bow.toFixed(2) + ' m · full charge ' + full.bow.toFixed(2) + ' m · full-charge drive ' + drive.bow.toFixed(2) + ' m · full-charge curves in: ' + (n - outs) + '/' + n);
  // (v2.12.2 owner: curves bent too much - a full-charge bow of ~0.57 m is now ~0.35 m; it must still show, not run away)
  check('a full-charge curve bends at least as much as a soft one (drives too), not too much, and lands in', full.bow >= soft.bow && drive.bow >= 0.25 && full.bow <= 0.45 && outs <= 2);
}

// ---------- 15. v2.9 ranked packs: earning (8 wins at Gold+), guarantees, odds, no duplicates while new items are left
{
  let seed = 99; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const prof = {xp:0};
  let earned = [];
  for (let i = 0; i < 8; i++) { const t = packOnRankedResult(prof, true, 1, false); if (t) earned.push(t); }        // Silver: nothing
  for (let i = 0; i < 5; i++) packOnRankedResult(prof, true, 2, true);                                               // placement: nothing
  for (let i = 0; i < 4; i++) packOnRankedResult(prof, false, 3, false);                                             // losses: nothing
  for (let i = 0; i < 16; i++) { const t = packOnRankedResult(prof, true, i < 8 ? 2 : 6, false); if (t) earned.push(t); }
  __out('  packs earned: ' + earned.join(', ') + ' · counter ' + prof.packWins);
  check('8 ranked wins at Gold+ earn one pack of the current rank (silver / placement / losses do not count)', earned.join() === 'gold,champion' && prof.packWins === 0 && prof.packs.gold === 1 && prof.packs.champion === 1);
  let guarOk = true; const cnt = {gold:[0, 0, 0, 0], champion:[0, 0, 0, 0]};
  for (const tier of ['gold', 'champion']) for (let i = 0; i < 3000; i++) {
    const cards = rollPack(tier, {}, rng), lv = cards.map(c => RARITIES.indexOf(c.rarity));
    if (cards.length !== PACK_CARDS || Math.max(...lv) < (tier === 'champion' ? 2 : 1)) guarOk = false;
    for (const l of lv) cnt[tier][l]++;
  }
  const pct = t => cnt[t].map(n => (n / 90).toFixed(0) + '%').join('/');
  __out('  rarity mix per card (C/R/E/L): gold ' + pct('gold') + ' · champion ' + pct('champion'));
  check('every pack has a Rare or better (a Champion pack an Epic or better)', guarOk);
  check('higher packs roll rarer items', cnt.champion[3] > cnt.gold[3] * 4 && cnt.gold[0] > cnt.champion[0] * 2);
  const p2 = {xp:0, items:{}, packs:{diamond:40}}; let dupWhileFresh = 0, opened = 0;
  while ((p2.packs.diamond | 0) > 0) {
    const before = Object.assign({}, p2.items), cards = openPack(p2, 'diamond', rng); opened++;
    for (const c of cards) if (c.dup && PACK_ITEMS.some(x => x[2] === c.rarity && !before[x[0]] && !cards.some(o => o.id === x[0] && !o.dup))) dupWhileFresh++;
  }
  __out('  40 diamond packs: ' + Object.keys(p2.items).length + ' / ' + PACK_ITEMS.length + ' items, ' + p2.xp + ' XP from duplicates');
  check('no duplicate while new items of that rarity are left; duplicates pay XP', dupWhileFresh === 0 && p2.xp > 0 && p2.packsOpened === 40);
}

// ---------- 16. v2.17 DEV hacks: auto / anywhere hits return every ball with no faults; flying; nothing in ranked
{
  __out('\n[16] DEV hacks');
  const run = (hack, ok) => {
    simInit({diff:'legend', target:11}, LOOK, {paddleShape:'elongated'});
    Sim.hackOK = ok; Sim.hack[0] = hack;
    let ticks = 0, hits = 0, lost = 0, faults = 0, serveT = 0.5;
    while (Match.state !== 'over' && ticks < 120 * 60 * 20) {
      Sim.input.mx = Sim.input.mz = 0; Sim.input.aim = {x:rand(-2.5, 2.5), z:rand(-6.2, -2.5)};
      if (Match.state === 'serve' && Match.serverIdx === 0) { Sim.input.aim = {x:-Math.sign(Match.serverX) * 1.4, z:-4.5}; if ((serveT -= TICK) <= 0) { Sim.input.swing = true; serveT = 0.5; } }
      simTick(); ticks++;
      for (const e of Sim.events) {
        if (e.type === 'hit' && e.side === 0) hits++;
        if (e.type === 'rallyEnd' && e.winner === 1) { lost++; if (/TWO-BOUNCE|KITCHEN|DOUBLE/.test(e.reason || '')) faults++; }
      }
      Sim.events.length = 0;
    }
    return {hits, lost, faults, score:Match.score.slice(), over:Match.state === 'over'};
  };
  const auto = run({auto:true}, true);
  __out('  auto hit, never moving, vs Legend: ' + JSON.stringify(auto));
  check('auto hit wins a match against Legend without moving, no hack-caused faults', auto.over && auto.score[0] === 11 && auto.faults === 0);
  const off = run({auto:true}, false);
  check('hacks do nothing when not allowed (ranked)', off.score[1] === 11 && off.hits <= 12, JSON.stringify(off));
  // hit from anywhere: a press hits the ball at once from the far corner
  simInit({diff:'medium', target:11}, LOOK, {paddleShape:'elongated'}); Sim.hackOK = true; Sim.hack[0] = {reach:true};
  let pressedHit = 0, presses = 0;
  for (let k = 0; k < 120 * 60 && presses < 20; k++) {
    const a = Sim.players[0]; a.pos.x = -HW - 1; a.pos.z = HL + 3;
    Sim.input.aim = {x:0, z:-5};
    if (Match.state === 'serve' && Match.serverIdx === 0 && k % 60 === 0) Sim.input.swing = true;
    const ready = hackReady(a) && Sim.ball.p.z > -HL + 1 && Sim.ball.v.z > 0;
    if (ready) { Sim.input.swing = true; presses++; }
    simTick();
    if (ready && Sim.events.some(e => e.type === 'hit' && e.side === 0)) pressedHit++;
    Sim.events.length = 0;
  }
  check('hit from anywhere: every press hits the ball at once', presses >= 5 && pressedHit === presses, pressedHit + ' / ' + presses);
  // flying: up with R, anywhere (over the net), the ball passes through
  simInit({diff:'medium', target:11}, LOOK, {paddleShape:'elongated'}); Sim.hackOK = true; Sim.hack[0] = {fly:true};
  const f = Sim.players[0]; Sim.input.fu = true;
  for (let k = 0; k < 240; k++) simTick();
  Sim.input.fu = false;
  const flew = f.alt, bodyY = bodyAt(f, Sim.t).y;
  const ms = Match.state; Match.state = 'rally'; f.pos.z = -5; f.pos.x = HW + 3; clampAthlete(f); Match.state = ms; const crossed = f.pos.z === -5 && f.pos.x === HW + 3;   // (not while serving: a server stays behind the line)
  if (Match.serverIdx === 0) { f.pos.z = HL + 1; f.pos.x = Match.serverX; }
  Sim.hack[0] = null; for (let k = 0; k < 600; k++) simTick();
  check('flying: R lifts you, you can go anywhere (over the net), you float down when it\'s off', flew > 4 && crossed && Math.abs(bodyY - flew) < 0.1 && f.alt === 0,
    'alt ' + flew.toFixed(2) + ' crossed ' + crossed + ' bodyY ' + bodyY.toFixed(2) + ' alt after ' + f.alt);
}

// ---------- 17. v2.18 game modes + weather
__out('\n[17] game modes + weather');
function aiMatch(cfg, ticksMax) {   // AI vs AI until the match is over; returns rally ends + the final match
  simInit(Object.assign({diff:'hard', target:11}, cfg), [LOOK, LOOK], ['ai', 'ai']);
  const ends = []; let t = 0, hits = 0;
  while (Match.state !== 'over' && t++ < (ticksMax || 120 * 60 * 30)) {
    simTick();
    for (const e of Sim.events) { if (e.type === 'rallyEnd') ends.push(Object.assign({}, e, {score:Match.score.slice(), king:Match.king, server:Match.server})); if (e.type === 'hit') hits++; }
    Sim.events.length = 0;
  }
  return {ends, over:Match.state === 'over', score:Match.score.slice(), hits};
}
{ // rally scoring: every rally scores once, the winner serves next; game to 5 win by 1
  const r = aiMatch({rally:true, winBy:1, target:5});
  let ok = r.over, prev = [0, 0];
  for (const e of r.ends) { const d = [e.score[0] - prev[0], e.score[1] - prev[1]]; if (d[e.winner] !== 1 || d[1 - e.winner] !== 0 || e.server !== e.winner) ok = false; prev = e.score; }
  check('rally scoring: each rally is one point for its winner, who serves next; first to 5', ok && Math.max(...r.score) === 5, JSON.stringify(r.score) + ' in ' + r.ends.length + ' rallies');
}
{ // King of the Court: only the king scores; winning as challenger takes the court; the challenger serves
  const r = aiMatch({koc:true, target:7});
  let ok = r.over, prev = [0, 0], prevKing = 1, crowns = 0, takes = 0;
  for (const e of r.ends) {
    const gained = [e.score[0] - prev[0], e.score[1] - prev[1]];
    if (e.winner === prevKing) { crowns++; if (gained[e.winner] !== 1 || !e.crown) ok = false; }
    else { takes++; if (gained[0] || gained[1] || e.king !== e.winner || !e.dethroned) ok = false; }
    if (!e.final && e.server !== 1 - e.king) ok = false;
    prev = e.score; prevKing = e.king;
  }
  check('King of the Court: crowns only for the king, a challenger who wins takes the court, the challenger serves, first to 7', ok && Math.max(...r.score) === 7,
    JSON.stringify(r.score) + ' crowns ' + crowns + ' takeovers ' + takes);
}
{ // Mini Pickleball: a smaller court for that match only, and it plays to the end
  const r = aiMatch({mini:true, rally:true, target:7}), hw = HW;
  simInit({diff:'medium', target:11}, LOOK, {paddleShape:'elongated'});
  check('Mini Pickleball: the court shrinks for the match (and is back to normal after)', r.over && Math.abs(hw - COURT_REG.HW * MINI.scale) < 1e-9 && HW === COURT_REG.HW,
    'mini half width ' + hw.toFixed(2) + ' m, ' + r.hits + ' hits, ' + JSON.stringify(r.score));
}
{ // Survival: harder every round, past Legend too
  const d9 = DIFF[survivalDiff(9)], d12 = DIFF[survivalDiff(12)];
  check('Survival: rounds get harder (Rookie -> Legend, then boosted)', survivalDiff(1) === 'easy' && survivalDiff(7) === 'legend' && d12.speed > d9.speed && d9.speed > DIFF.legend.speed && d12.react < DIFF.legend.react);
}
{ // wind drifts the ball, a wet court bounces lower; both off again for the next match
  const fly = w => { setWeather(w); const b = makeBall(); b.p = V3(0, 1, 5); b.v = V3(0, 3, -12); b.w = V3(); for (let i = 0; i < 480; i++) integrateFlight(b, 1 / 480); return b.p.x; };
  const calm = fly(null), windy = fly({wx:4, wz:0});
  const hop = w => { setWeather(w); const b = makeBall(); b.v = V3(0, -6, -5); b.w = V3(); bounceResponse(b, 6); return b.v.y; };
  const dry = hop(null), wet = hop({wet:1}); setWeather(null);
  check('weather: wind pushes the ball sideways, rain makes it bounce lower', Math.abs(calm) < 1e-6 && windy > 0.3 && wet < dry * 0.95, 'drift ' + windy.toFixed(2) + ' m, bounce ' + dry.toFixed(2) + ' -> ' + wet.toFixed(2));
  const r = aiMatch({weather:{id:'wind', wx:3.5, wz:0}, target:5}, 120 * 60 * 20);
  check('weather: a windy match plays to the end', r.over, JSON.stringify(r.score) + ' ' + r.hits + ' hits');
  simInit({diff:'medium', target:11}, LOOK, {paddleShape:'elongated'});
  check('weather: the next match is calm again', WEATHER.wx === 0 && WEATHER.wet === 0);
}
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
  st = run(run(dynresNew(), 1, 1 / 60, 4), 0.6, 1 / 30, 20); const h0 = st.hold, low = st.scale;
  run(st, h0 + 0.2, 1 / 60, 3); const up = st.scale; run(st, 0.6, 1 / 30, 20);
  check('dynres: a raise that brings the misses back makes it wait longer next time', low === 0.9 && up === 1 && st.scale === 0.9 && st.hold === h0 * 2, 'hold ' + h0 + ' -> ' + st.hold);
}

// ---------- 18. v2.25 coins + item shop (src/core/shop.js)
{
  check('shop: prices by rarity', shopPrice('design:dots', []).price === 150 && shopPrice('design:tiger', []).price === 400 && shopPrice('design:flames', []).price === 900 && shopPrice('design:galaxy', []).price === 1350);
  check('shop: deal = 25% off, rounded down', shopPrice('design:galaxy', ['design:galaxy']).price === 1012 && shopPrice('design:dots', ['design:dots']).price === 112 && shopPrice('design:galaxy', ['design:galaxy']).deal === true && shopPrice('design:galaxy', []).deal === false && shopPrice('design:galaxy', ['design:galaxy']).base === 1350);
  check('shop: free and rank-only things are not for sale', shopPrice('design:hoops', []) === null && shopPrice('paddleFinish:gold', []) === null && shopPrice('head:crown', []) === null);
  const W = o => coinsForMatch(Object.assign({won:true, mode:'single', kind:'casual', practice:false, hacked:false, humanOpp:false, diff:'medium'}, o));
  check('coins: win coins by CPU level', W({diff:'easy'}) === 10 && W({diff:'medium'}) === 25 && W({diff:'hard'}) === 45 && W({diff:'legend'}) === 70 && W({diff:'surv14'}) === 70 && W({diff:'nope'}) === 10);
  check('coins: online with a human opponent pays 50 casual / 60 ranked', W({mode:'host', humanOpp:true}) === 50 && W({mode:'guest', kind:'ranked', humanOpp:true}) === 60);
  check('coins: online without a human opponent pays the CPU rate', W({mode:'host', diff:'easy', humanOpp:false}) === 10 && W({mode:'guest', kind:'ranked', diff:'hard', humanOpp:false}) === 45);
  check('coins: nothing for losses, local, tutorial, practice, spectating, hacks', W({won:false}) === 0 && W({mode:'local'}) === 0 && W({mode:'tutorial'}) === 0 && W({practice:true}) === 0 && W({mode:'watch'}) === 0 && W({hacked:true}) === 0);
  const MI = (mode, humans, sides, mySide, kind) => coinsMatchInput(mode, kind || 'casual', false, false, 'easy', humans, sides, mySide).humanOpp;
  check('coins: who counts as a human opponent', MI('host', [true, false], [0, 1], 0) === false && MI('guest', [true, true], [0, 1], 1) === true
    && MI('guest', [true, false, true, false], [0, 1, 0, 1], 0, 'ranked') === false && MI('host', [true, true, true, true], [0, 1, 0, 1], 0) === true);
  const mi = coinsMatchInput('single', 'career', true, false, 'hard', [true, false], [0, 1], 0);
  check('coins: match input carries the fields', mi.mode === 'single' && mi.kind === 'career' && mi.practice === true && mi.hacked === false && mi.diff === 'hard');
  { const p = {}; const a = claimDaily(p, '2026-12-9'), b = claimDaily(p, '2026-12-9'), c = claimDaily(p, '2026-12-10');
    check('daily coins: 50 once a day', a === 50 && b === 0 && c === 50 && p.coins === 100 && p.coinsTotal === 100 && p.dailyDay === '2026-12-10'); }
  { const p = {coins:5}; const a = coinStarter(p), b = coinStarter(p);
    check('starter gift: 250 once', a === 250 && b === 0 && p.coins === 255 && p.coinsTotal === 250 && p.coinGift === true); }
  const R = id => (packItem(id) || [])[2], day = '2026-12-9';
  { const d1 = dailyDeals(day, {}), d2 = dailyDeals(day, {});
    check('deals: the same all day, one per rarity in order', JSON.stringify(d1) === JSON.stringify(d2) && d1.length === 4 && d1.map(R).join() === 'common,rare,epic,legendary'); }
  { const seen = {}; for (let i = 1; i <= 30; i++) seen[dailyDeals('2027-1-' + i, {})[3]] = 1;
    check('deals: change from day to day', Object.keys(seen).length >= 10, Object.keys(seen).length + ' legendaries in 30 days'); }
  { const own = {}; for (const x of PACK_ITEMS) if (x[2] === 'legendary') own[x[0]] = true;
    const d = dailyDeals(day, own);
    check('deals: owned items are skipped (legendary slot falls back to the nearest lower rarity)', d.length === 4 && d.every(id => !own[id]) && R(d[3]) === 'epic' && new Set(d).size === 4); }
  { const all = {}; for (const x of PACK_ITEMS) all[x[0]] = true;
    check('deals: none when you own everything', dailyDeals(day, all).length === 0); }
  { const p = {coins:5000, items:{}}; const d = shopDeals(p, day).slice(); const r = buyItem(p, d[3], day);
    check('deals: fixed for the day (buying one does not re-roll), new deals the next day', r.ok && r.price === 1012 && JSON.stringify(shopDeals(p, day)) === JSON.stringify(d) && JSON.stringify(shopDeals(p, '2026-12-10')) !== JSON.stringify(d)); }
  { let ok = true; try { ok = shopDeals({items:{}}, day).length === 4 && shopDeals({dealIds:'x', dealsDay:day}, day).length === 4; } catch (e) { ok = false; }
    check('deals: old or broken saves get fresh deals', ok); }
  { const p = {coins:500, items:{}}; const day2 = '2030-1-1'; shopDeals(p, day2); p.dealIds = [];
    const a = buyItem(p, 'design:tiger', day2), b = buyItem(p, 'design:tiger', day2), c = buyItem(p, 'design:galaxy', day2), d = buyItem(p, 'design:hoops', day2);
    check('buy: pays, owns, refuses twice / too dear / not for sale', a.ok && a.price === 400 && p.coins === 100 && p.items['design:tiger'] === true && p.bought === 1
      && !b.ok && b.why === 'owned' && !c.ok && c.why === 'coins' && !d.ok && d.why === 'not-for-sale' && p.coins === 100); }
  { const p = {coins:2000, items:{}}; const d = shopDeals(p, day), id = d[1]; const r = buyItem(p, id, day);
    check('buy: today\'s deal is charged at the deal price', r.ok && r.price === 300 && p.coins === 1700); }
  check('sync: further-along record (xp, then coins ever earned, then items)', profAhead({xp:10}, {xp:5}) && !profAhead({xp:5}, {xp:10})
    && profAhead({xp:5, coinsTotal:60}, {xp:5, coinsTotal:50}) && profAhead({xp:5, coinsTotal:50, items:{a:1, b:1}}, {xp:5, coinsTotal:50, items:{a:1}})
    && !profAhead({xp:5, coinsTotal:50, items:{a:1}}, {xp:5, coinsTotal:50, items:{b:1}}) && !profAhead({}, {}));
  const NEW = {'aura:golddust':'common', 'aura:frost':'common', 'aura:shadow':'rare', 'aura:electric':'epic', 'aura:rainbow':'epic', 'aura:ember':'legendary',
    'shoes:retro':'rare', 'shoes:knit':'rare', 'shoes:strap':'epic', 'trail:smoke':'common', 'trail:hearts':'rare', 'trail:comet':'epic',
    'winfx:bubbles':'common', 'winfx:coins':'rare', 'winfx:shockwave':'epic', 'walkfx:petals':'common', 'walkfx:ice':'rare', 'walkfx:pixel':'epic',
    'paddle:topo':'common', 'paddle:aurora':'rare', 'ball:checker':'common', 'ball:lava':'epic'};
  check('new items: 88 pack / shop items (66 + 22), unique ids, the 22 new ones at their rarity', PACK_ITEMS.length === 88 && new Set(PACK_ITEMS.map(x => x[0])).size === 88
    && Object.entries(NEW).every(([id, r]) => R(id) === r));
}

__out('\n' + passed + ' passed, ' + failed + ' failed');
