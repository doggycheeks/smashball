// ======================= ATHLETES, PADDLES, SWINGS =======================
// The paddle face is the hitbox. Each swing is an analytic path (position + face
// orientation as a function of time), so the paddle pose is known exactly at any instant
// inside a substep. Paddle-vs-ball contact is a swept test in the paddle's local frame,
// which handles a fast-moving paddle and a fast-moving ball at the same time.
// Part 3 will drive the rig from these same paths (IK on the paddle bone), so the
// animation stays in sync with the hit window.

let PADDLE_SCALE = 1.25;   // drawn and collided 25% over regulation so it reads on screen
const PADDLE_SHAPES = {   // face width / height incl. edge guard, handle length, superellipse exponent
  round:     {w:0.190, h:0.272, handle:0.135, n:3.0},
  elongated: {w:0.172, h:0.318, handle:0.140, n:4.5},
  wide:      {w:0.208, h:0.256, handle:0.125, n:3.6}
};
function paddleDims(shape, k) {   // k: the athlete's height slider, so taller players carry a slightly bigger paddle
  const s = PADDLE_SHAPES[shape] || PADDLE_SHAPES.round, m = PADDLE_SCALE * (k || 1);
  return {a:s.w / 2 * m, b:s.h / 2 * m, handle:s.handle * m, n:s.n, ht:0.008 * m};
}
// Superellipse "radius": 1 exactly on the rim of an a x b face.
function superR(x, y, a, b, n) { return Math.pow(Math.pow(Math.abs(x / a), n) + Math.pow(Math.abs(y / b), n), 1 / n); }
const SWEET_Y = 0.12; // sweet spot sits slightly toward the tip (fraction of half height)

// Stroke paths. tau = t - tc (time relative to ideal contact):
//   forward(tau) = V*tau -/+ k*V*tau^2   (decelerates at both ends)
//   lateral(tau) = -side*W*tau           (comes from the outside, follows through across)
//   vertical(tau)= lift*tau              (low-to-high; negative = smash)
const STROKES = {
  // T: ball flight time [weak, full power] (shorter = flatter + faster). v0.8: flatter than before so
  // ordinary shots no longer float; dinks peak ~25-40 cm over the tape instead of lobbing.
  ground:   {wind:0.08, tc:0.20, end:0.40, V:7.5, W:2.2, lift:1.1,  k:2.6, T:[1.12, 0.80], spin:[45, 70],  margin:0.12},
  volley:   {wind:0.05, tc:0.13, end:0.28, V:4.2, W:0.8, lift:0.25, k:3.4, T:[0.95, 0.66], spin:[-15, 0], margin:0.09},
  dink:     {wind:0.06, tc:0.18, end:0.36, V:2.8, W:0.5, lift:0.9,  k:2.5, T:[0.98, 0.84], spin:[-25, 0],  margin:0.06},
  overhead: {wind:0.09, tc:0.21, end:0.40, V:5.0, W:0.6, lift:-4.0, k:2.6, T:[0.70, 0.42], spin:[30, 20], margin:0.04},
  serve:    {wind:0.05, tc:0.24, end:0.44, V:4.5, W:0.7, lift:2.3,  k:2.0, T:[1.30, 0.98], spin:[25, 15],  margin:0.25}
};
// POWER drive (Shift / right-click): much faster and flatter, heavier topspin, a tighter timing window and
// more scatter. A low contact can't be driven flat: the shot solver lifts it just enough to clear the net.
const POWER_SHOTS = {
  ground:   {T:[0.74, 0.46], spin:[60, 90], margin:0.05},
  volley:   {T:[0.64, 0.42], spin:[20, 40], margin:0.04},
  dink:     {T:[0.74, 0.50], spin:[40, 50], margin:0.05},   // a "speed-up" from the kitchen
  overhead: {T:[0.50, 0.32], spin:[40, 30], margin:0.02},   // smash
  serve:    {T:[0.98, 0.74], spin:[40, 30], margin:0.12}
};
// v1.8.3: the fastest a shot can leave the paddle (m/s), the same for players and the AI
const SPEED_CAP = {
  normal:{ground:16.5, volley:13, dink:7.5, overhead:20, serve:15.5},
  power: {ground:22, volley:16, dink:13, overhead:23, serve:18}
};
// v2.2 serve power bar (a player's serve: hold to fill, let go): the green zone is the perfect serve; below it the serve
// is softer. v2.8.3 (owner): above it is simply full power (a full bar = the hardest serve, normal accuracy); it used to be
// "overcharged" (x4.5 scatter, 14% long: ~45% of full-bar serves went out)
const SERVE_ZONE = [0.55, 0.7];
const HUMAN_FREE = 0.1;
// v2.4.1: a player's aim never leaves the court - on the serve it stays inside the diagonal service court (beyond the
// kitchen). v2.4.2 (owner): the aim's centre may go right onto the lines (a ball touching a line is in), so you can
// paint the lines - and take the risk that the shot's small scatter carries it out. On a serve the kitchen line is
// still off limits (a serve on it is a fault, rulebook 7.E.2); the centreline and the sideline / baseline are in.
const AIM_MARGIN = 0;
function clampAim(a, aim, serving) {
  const s = a.side === 0 ? -1 : 1;   // sign of z on the other half
  aim = aim || {x:0, z:s * HL / 2};
  if (serving) {
    const h = -Math.sign(Match.serverX || 1);   // the receiver's service court is diagonally across
    return {x:h * clamp(aim.x * h, 0, HW - AIM_MARGIN), z:s * clamp(aim.z * s, KITCHEN + 0.03, HL - AIM_MARGIN)};
  }
  return {x:clamp(aim.x, -HW + AIM_MARGIN, HW - AIM_MARGIN), z:s * clamp(aim.z * s, 0.3, HL - AIM_MARGIN)};
}   // v2.3: seconds of 'effective timing' error (0.6 x the press error) that still count as a clean hit
const CURVE_SPIN = 165;      // rad/s of sidespin for a curve shot (x (1 + 0.9 power), x1.25 on a drive: v2.11; v2.12.2 owner: it curved
                             // too much - was 270, a full-charge bow of ~0.57 m, now ~0.35 m)
const CURVE_KICK = 34;       // (was 55) rad/s of corkscrew spin: the ball also kicks toward the curve when it bounces
const NO_MODS = {power:false, curve:0};
const RECOVER = 0.2;

// Shared clock so poses can be evaluated at any time inside the current tick.
const Clock = {tickStart:0, span:0};   // span 0 = one sim tick (online guest uses snapshot spacing)

function makeAthlete(side, look, idx) {   // idx: index in Sim.players (singles: = side; doubles partners are 2 and 3)
  const a = {side, idx:idx == null ? side : idx, facing:side === 0 ? -1 : 1, pos:{x:0, z:0}, prev:{x:0, z:0}, vel:{x:0, z:0},
    swing:null, swingCd:0, volleyT:0, frozen:false, look:null, dims:null, sig:0, sigArmed:false, alt:0};   // (alt: v2.17 flying)
  setAthleteLook(a, look);
  return a;
}
function setAthleteLook(a, look) { a.look = look; a.dims = paddleDims(look.paddleShape, look.height); }
const fwdOf = a => V3(0, 0, a.facing);
const rightOf = a => V3(-a.facing, 0, 0);
function bodyAt(a, t) {
  const k = clamp((t - Clock.tickStart) / (Clock.span || TICK), 0, 1);
  return V3(lerp(a.prev.x, a.pos.x, k), lerp(a.prev.y || 0, a.alt || 0, k), lerp(a.prev.z, a.pos.z, k));   // (y: v2.17 flying)
}
function shoulderOf(a, body) { return vadd(body, vadd(vscale(rightOf(a), 0.22 * BODY_W), V3(0, 1.42 * BODY_S, 0))); }
function handHoldPos(a, body) { // where the server holds / drops the ball
  // in front of the body, just right of centre: the free (left) hand holds it there before the drop
  return vadd(body, vadd(vadd(vscale(fwdOf(a), 0.34 * BODY_W), vscale(rightOf(a), 0.08 * BODY_W)), V3(0, Math.max(0.95 * BODY_S, 0.72), 0)));
}

// Build an orthonormal paddle frame from a face normal and a desired tip direction.
function makeFrame(P, n, tipWish) {
  n = vnorm(n);
  let tip = vsub(tipWish, vscale(n, vdot(tipWish, n)));
  if (vlen(tip) < 1e-4) tip = vsub(UP, vscale(n, vdot(UP, n)));
  tip = vnorm(tip);
  return {P, n, tip, xa:vcross(tip, n)};
}
const READY = {fwd:0.34, side:0.40, turnIn:0.15, down:0.85, out:0.45, ahead:0.6};   // ready-stance paddle (see readyPose)
function readyPose(a, t) {
  const body = bodyAt(a, t), f = fwdOf(a), r = rightOf(a);
  // v2.15.1: held low by the forehand side, head angled down toward the court, face to the net - ready to swing
  // (it stood straight up in front of the chest, which looked like a stop sign). Hits don't use this pose.
  const P = vadd(body, vadd(vadd(vscale(f, READY.fwd * BODY_W), vscale(r, READY.side * BODY_W)), V3(0, BODY_STYLES.realistic.readyY * BODY_S, 0)));
  return makeFrame(P, vadd(f, vscale(r, -READY.turnIn)), vadd(vadd(V3(0, -READY.down, 0), vscale(r, READY.out)), vscale(f, READY.ahead)));
}
function pathPose(a, sw, t) {
  const st = STROKES[sw.type], tau = t - sw.tc, body = bodyAt(a, t);
  const kv = st.k * st.V;
  const fd = tau < 0 ? st.V * tau + kv * tau * tau : st.V * tau - kv * tau * tau;
  const fv = st.V - 2 * kv * Math.abs(tau);
  const lat = -sw.side * st.W * tau;
  // The stroke is committed to the contact point chosen at swing start (world-anchored);
  // the athlete plants during the active window, so this matches what you see.
  let P = vcopy(sw.C);
  // the wind-up drops toward the court only so far (soft floor, ~20 cm): low balls and serves no longer
  // drag the paddle along the ground. tanh keeps the slope at contact, so the hit itself is unchanged.
  let rise = st.lift * (sw.liftK || 1) * tau;
  if (tau < 0 && rise < 0) { const m = Math.max(0.03, sw.C.y - 0.24); rise = -m * Math.tanh(-rise / m); }
  P = vmad(P, sw.aimH, fd); P = vmad(P, sw.right, lat); P.y += rise;
  P.y = Math.max(P.y, 0.06);
  const vel = vadd(vadd(vscale(sw.aimH, Math.max(fv, 0.6)), vscale(sw.right, -sw.side * st.W)), V3(0, st.lift * (sw.liftK || 1), 0));
  const tipWish = vsub(P, shoulderOf(a, body));
  // During the wind-up the face already turns toward its contact orientation (an open face aimed at the
  // target) instead of facing its direction of travel, which laid the paddle flat on serves. It equals the
  // pure path direction from contact on, so the hit is unchanged.
  let nFace = vel;
  if (tau < 0) {
    const v0 = vadd(vadd(vscale(sw.aimH, st.V), vscale(sw.right, -sw.side * st.W)), V3(0, st.lift * (sw.liftK || 1), 0));
    nFace = vlerp(vnorm(vel), vnorm(v0), 0.65 * smooth01(-tau / 0.1));
  }
  const fr = makeFrame(P, nFace, tipWish);
  fr.vel = vel;
  return fr;
}
// Paddle frame <-> quaternion (columns xa, tip, n), so blends rotate instead of mixing vectors.
function frameQuat(F) {
  const m00 = F.xa.x, m01 = F.tip.x, m02 = F.n.x, m10 = F.xa.y, m11 = F.tip.y, m12 = F.n.y, m20 = F.xa.z, m21 = F.tip.z, m22 = F.n.z;
  const tr = m00 + m11 + m22;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11); return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}
function qRot(q, v) {   // rotate vector v by quaternion [x,y,z,w]
  const [x, y, z, w] = q, ix = w * v.x + y * v.z - z * v.y, iy = w * v.y + z * v.x - x * v.z, iz = w * v.z + x * v.y - y * v.x, iw = -x * v.x - y * v.y - z * v.z;
  return V3(ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x);
}
function qSlerp(a, b, k) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  let ka = 1 - k, kb = k;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); ka = Math.sin((1 - k) * th) / s; kb = Math.sin(k * th) / s; }
  const q = a.map((v, i) => v * ka + b[i] * kb), l = Math.hypot(...q);
  return q.map(v => v / l);
}
// Visual blend between two paddle poses (wind-up from / recovery to the ready pose). v1.2: the face turns
// by slerp (lerping n/tip could pass through zero and flip the paddle + hand on backhands), and with a body
// frame the paddle travels AROUND the athlete (polar lerp through the front) instead of through the torso.
// Visual only: hits always use pathPose().
function blendPose(A, B, k, body, f, r) {
  let P = vlerp(A.P, B.P, k);
  if (body) {
    const pa = vsub(A.P, body), pb = vsub(B.P, body);
    const ra = Math.hypot(vdot(pa, f), vdot(pa, r)), rb = Math.hypot(vdot(pb, f), vdot(pb, r));
    if (ra > 0.05 && rb > 0.05) {
      const aa = Math.atan2(vdot(pa, r), vdot(pa, f)), ab = Math.atan2(vdot(pb, r), vdot(pb, f));
      const ang = aa + (ab - aa) * k, rad = ra + (rb - ra) * k;
      P = vadd(body, vadd(vadd(vscale(f, Math.cos(ang) * rad), vscale(r, Math.sin(ang) * rad)), V3(0, pa.y + (pb.y - pa.y) * k, 0)));
    }
  }
  const q = qSlerp(frameQuat(A), frameQuat(B), k);
  return makeFrame(P, qRot(q, V3(0, 0, 1)), qRot(q, V3(0, 1, 0)));
}
// Visual + physical pose at any time (windup and recovery blend with the ready pose).
function paddlePose(a, t) {
  const sw = a.swing;
  if (!sw) return readyPose(a, t);
  const body = bodyAt(a, t), f = fwdOf(a), r = rightOf(a);
  if (t < sw.tw) return blendPose(readyPose(a, t), pathPose(a, sw, sw.tw), smooth01((t - sw.t0) / (sw.tw - sw.t0)), body, f, r);
  const tOut = sw.tEnd + HIT_GRACE;
  if (t <= tOut) return pathPose(a, sw, t);
  return blendPose(pathPose(a, sw, tOut), readyPose(a, t), smooth01((t - tOut) / RECOVER), body, f, r);
}
const swingActive = (sw, t) => sw && !sw.hitDone && t >= sw.tw && t <= sw.tEnd + HIT_GRACE;
const swingOver = (sw, t) => !sw || t > sw.tEnd + HIT_GRACE + RECOVER;

// Pick the most comfortable contact point on the ball's predicted path.
// v1.8.9 opts.dive (human swings): a ball out of reach that a dive can still get to becomes a dive (see DIVE).
// A point is diveable if it is at most DIVE.reach x BODY_W past REACH, low enough, the body can cover the distance
// before the ball gets there (launch speed DIVE.speed), and (for a volley) the dive doesn't end in the kitchen.
// In-reach contacts always cost less, so a dive only happens when nothing comfortable is left.
function diveReach() { return REACH + DIVE.reach * BODY_W; }
function canDiveTo(a, body, pt, hd, volley) {
  const D = hd - REACH;
  if (hd > diveReach() || pt.y < 0.12 || pt.y > DIVE.maxY * BODY_S) return false;
  if (D > DIVE.speed * Math.max(0, pt.t - 0.03 - DIVE.ramp / 2)) return false;   // the body can't get there in time (v2.12.2 steady speed)
  if (volley) {   // a volley dive that's still in the kitchen at contact would be a fault: don't
    // (v2.2.1: the slide after contact no longer counts here - makeDive stops a volley dive at the kitchen line)
    const ez = body.z + (pt.z - body.z) / hd * D;
    if (Math.abs(ez) - FOOT_R <= KITCHEN + 0.05) return false;
  }
  return true;
}
// v2.2.1: the diving body must not fly into the ball before the paddle gets it (a dive for a ball that has yet to bounce
// crossed its path on the way down and lost the point as a BODY HIT); pred = predictPath points, times relative to now
function diveClear(a, body, pt, volley, pred) {
  const dv = makeDive(a, 0, body, V3(pt.x, pt.y, pt.z), pt.t, volley), R = 0.17 + BALL_R + 0.06;
  for (const q of pred.pts) {
    if (q.t >= pt.t - 0.04) break;
    if (q.t < 0.03 || q.y > 1.1) continue;
    const p = diveAt(dv, q.t);
    if (Math.hypot(q.x - p.x, q.z - p.z) < R) return false;
  }
  return true;
}
function chooseContact(a, t0, ball, bouncesSoFar, opts) {
  let body = bodyAt(a, t0);
  const f = fwdOf(a), r = rightOf(a), canDive = !!(opts && opts.dive), STR = REACH + DIVE.minGain;
  const pred = predictPath(ball, 0.8, 1 / 240, 3);
  // v2.2.1 (human swings): measure reach from where the athlete WILL be when the ball gets there (opts.proj), not from
  // where they stand at the press. An early press while still running to the ball used to find nothing in reach,
  // fall back to the default stroke timing and swing at empty air (8-16% of presses made 0.5-0.65 s before contact).
  const proj = opts && opts.proj, rules = opts && opts.rules;
  let best = null, bc = 1e9, bestDive = false, bestBody = body;
  for (let i = 0; i < pred.pts.length; i += 2) {
    const pt = pred.pts[i];
    if (pt.t < 0.05) continue;
    const bp = proj ? proj(pt.t) : body;
    const dx = pt.x - bp.x, dz = pt.z - bp.z;
    const lat = dx * r.x + dz * r.z, fw = dx * f.x + dz * f.z, hd = Math.hypot(lat, fw);
    let c = Math.abs(hd - 0.72 * BODY_W) + Math.max(0, 0.05 - fw) * 2.5 + Math.abs(pt.t - 0.2) * 0.12, dive = false;
    const vol = bouncesSoFar + pt.nb === 0;
    if (hd > STR && canDive && bouncesSoFar + pt.nb < 2 && !(vol && rules && rules.mustBounce) && canDiveTo(a, body, pt, hd, vol) && diveClear(a, body, pt, vol, pred)) {
      dive = true; c = 1.0 + (hd - REACH) * 0.6 + Math.abs(pt.t - 0.25) * 0.12;
    }
    // v2.2.1 (human swings): never pick a contact that is itself a fault when a legal one exists - a volley on the
    // serve or the return (two-bounce rule), or a volley while standing in the kitchen. A press during the return used
    // to plan a volley (often a dive) and hand the point to the other side.
    if (rules && vol && !ball.rolling && (rules.mustBounce || (!dive && Math.abs(bp.z) - FOOT_R <= KITCHEN))) c += 5;
    if (pt.y < 0.12) c += 4; else if (pt.y < 0.3) c += (0.3 - pt.y) * 2;
    if (pt.y > MAX_Y) c += 4; else if (pt.y > COMFY_Y) c += (pt.y - COMFY_Y) * 0.5;
    if (!dive && hd > STR) c += 3 + (hd - REACH) * 2;
    else if (!dive && hd > REACH) c += (hd - REACH) * 2;   // a stretch
    if (bouncesSoFar + pt.nb >= 2) c += 6;
    if (pt.frozen) c -= 0.25;   // v2.4.1 a frozen ball in reach: hit it where it hangs
    if (c < bc) { bc = c; best = pt; bestDive = dive; bestBody = dive ? body : bp; }
  }
  let C, nb = 0, tHit = null;
  if (best) { C = V3(best.x, best.y, best.z); nb = best.nb; if (bc < 2.5) tHit = best.t; }
  else C = vadd(body, vadd(vadd(vscale(f, 0.5 * BODY_W), vscale(r, 0.6 * BODY_W)), V3(0, 0.9 * BODY_S, 0)));
  const dive = bestDive && tHit != null;
  if (!dive) body = bestBody;
  // Can't reach further than the arm + paddle (+ a stretch) allow: the swing goes to full stretch. A dive takes the
  // body to the ball instead.
  const dx = C.x - body.x, dz = C.z - body.z, hd = Math.hypot(dx, dz);
  if (!dive && hd > STR) { C.x = body.x + dx / hd * STR; C.z = body.z + dz / hd * STR; }
  C.y = clamp(C.y, dive ? 0.15 : 0.22, MAX_Y);   // lower than this the athlete physically can't get the paddle there
  const lat = (C.x - body.x) * r.x + (C.z - body.z) * r.z;
  return {C, nb, side:lat >= -0.08 ? 1 : -1, body, tHit, dive};
}
// v1.8.9: the body's path through a dive. The athlete pushes off at ts, flies toward the ball (accelerating:
// 1.5u^2 - 0.5u^3 reaches the contact spot at tB with its top speed), slides to a stop (tl), stays down (tu) and is
// back up at tDone. Positions are clamped to where an athlete may stand. side: +1 = to its right (the 'dive' clip).
function makeDive(a, ts, body, C, tc, volley) {
  const dx = C.x - body.x, dz = C.z - body.z, hd = Math.hypot(dx, dz) || 1, ux = dx / hd, uz = dz / hd;
  const D = Math.max(0, hd - REACH * 0.97), tB = Math.max(tc, ts + 0.12);
  // v2.12.2 one steady speed: the dive launches just in time to arrive at DIVE.speed (a short push-off ramp, then
  // constant); with more time than it needs the body waits for the launch instead of flying at the ball faster
  // (at least 0.25 s from launch to contact, so the push-off animation never rushes; a short dive is just slower)
  ts = Math.max(ts, tB - Math.max(0.25, D / DIVE.speed + DIVE.ramp / 2));
  const T1 = tB - ts, rp = Math.min(DIVE.ramp, T1 * 0.5), vC = Math.max(1, D / (T1 - rp / 2)), Ts = clamp(2 * clamp(0.1 + 0.035 * vC, 0.15, 0.35) / vC, 0.12, 0.4), slide = vC * Ts / 2;
  // (v2.2.1: a volley dive stops at the kitchen line - sliding in after the volley would be a momentum fault)
  const zMin = volley ? KITCHEN + FOOT_R + 0.04 : 0.35;
  const cl = (x, z) => { const s = a.side === 0 ? 1 : -1; return {x:clamp(x, -HW - 1.5, HW + 1.5), z:s * clamp(z * s, zMin, HL + 4)}; };
  const P1 = cl(body.x + ux * D, body.z + uz * D), P2 = cl(P1.x + ux * slide, P1.z + uz * slide), r = rightOf(a);
  const tl = tB + Ts, tu = tl + DIVE.down;
  return {ts, tB, tl, tu, tDone:tu + DIVE.up, x0:body.x, z0:body.z, x1:P1.x, z1:P1.z, x2:P2.x, z2:P2.z, ux, uz,
    side:ux * r.x + uz * r.z >= 0 ? 1 : -1};
}
function diveAt(dv, t) {
  if (t <= dv.ts) return {x:dv.x0, z:dv.z0};
  if (t < dv.tB) {   // (v2.12.2) push-off ramp, then a steady speed into the contact (it used to accelerate all the way)
    const T = dv.tB - dv.ts, r = Math.min(DIVE.ramp, T * 0.5), e = t - dv.ts, s = e < r ? 0.5 * e * e / r : e - r / 2, k = s / (T - r / 2);
    return {x:lerp(dv.x0, dv.x1, k), z:lerp(dv.z0, dv.z1, k)}; }
  if (t < dv.tl) { const u = (t - dv.tB) / (dv.tl - dv.tB), k = 2 * u - u * u; return {x:lerp(dv.x1, dv.x2, k), z:lerp(dv.z1, dv.z2, k)}; }
  return {x:dv.x2, z:dv.z2};
}

// aim: {x,z} target on the opponent's court at swing start (re-read at contact for the human).
function planSwing(a, t0, ball, aim, bouncesSoFar, mods, opts) {
  const ch = chooseContact(a, t0, ball, bouncesSoFar, opts);
  if (ch.dive) mods = Object.assign({}, mods || NO_MODS, {power:false});   // no power drive at full stretch in the air
  let type = 'ground';
  const volley = bouncesSoFar + ch.nb === 0 && !ball.rolling;
  if (ch.C.y > OVERHEAD_Y) type = 'overhead';
  else if (volley) type = 'volley';
  else if (!ch.dive && !(mods && mods.power) && Math.abs(ch.body.z) < KITCHEN + 1.0 && Math.abs(aim.z) < KITCHEN + 0.5 && ch.C.y < 1.1 * BODY_S) type = 'dink';
  // Adaptive timing: the swing is fitted to when the ball actually arrives at the contact point, so a
  // press anywhere from ~0.5 s early to just before arrival still meets the ball. How far the press was
  // from the ideal moment (STROKES[type].tc before arrival) sets power and accuracy instead.
  const st = STROKES[type];
  const tcRel = ch.tHit != null ? clamp(ch.tHit, 0.05, 0.6) : st.tc;
  const pressErr = ch.tHit != null ? ch.tHit - (ch.dive ? DIVE.tc : st.tc) : 0;   // >0 pressed early, <0 pressed late
  const sw = makeSwing(a, t0, type, ch.side, ch.C, ch.body, aim, volley, tcRel, pressErr);
  sw.mods = mods || NO_MODS;
  if (ch.dive) sw.dive = makeDive(a, t0, ch.body, ch.C, sw.tc, volley);
  return sw;
}
function planServe(a, t0, aim, mods) {
  const body = bodyAt(a, t0), H = handHoldPos(a, body), tc = STROKES.serve.tc;
  const C = V3(H.x, H.y - 0.5 * GRAV * tc * tc, H.z); // the dropped ball's position at contact
  const sw = makeSwing(a, t0, 'serve', 1, C, body, aim, false);
  sw.mods = mods || NO_MODS;
  return sw;
}
function makeSwing(a, t0, type, side, C, body0, aim, volley, tcRel, pressErr) {
  const st = STROKES[type];
  let aimH = V3(aim.x - C.x, 0, aim.z - C.z);
  aimH = vlen(aimH) > 0.1 ? vnorm(aimH) : fwdOf(a);
  const tc = t0 + (tcRel == null ? st.tc : tcRel);
  // low balls are scooped up, chest-high balls are driven flat, high balls are hit slightly down
  const liftK = type === 'ground' || type === 'volley' ? (C.y < 0.6 * BODY_S ? 1.5 : C.y > 1.25 * BODY_S ? 0.35 : 1.0) : 1;
  return {type, side, C, body0, aimH, right:rightOf(a), volley, t0, liftK, pressErr:pressErr || 0, mods:NO_MODS,
    tw:Math.max(t0 + 0.02, tc - (st.tc - st.wind)), tc, tEnd:tc + (st.end - st.tc), hitDone:false, contact:null};
}

// Swept paddle-face test over [ta, tb]; ball moves linearly b0 -> b1 within the substep.
function sweepPaddle(a, sw, ta, tb, b0, b1) {
  const t0 = Math.max(ta, sw.tw), t1 = Math.min(tb, sw.tEnd + HIT_GRACE);
  if (sw.hitDone || t1 <= t0) return null;
  const fa = (t0 - ta) / (tb - ta), fb = (t1 - ta) / (tb - ta);
  const pa = vlerp(b0, b1, fa), pb = vlerp(b0, b1, fb);
  const A = pathPose(a, sw, t0), B = pathPose(a, sw, t1);
  const la = toLocal(A, pa), lb = toLocal(B, pb);
  const d = a.dims, slab = BALL_R + d.ht, ea = d.a + BALL_R * 0.75, eb = d.b + BALL_R * 0.75;
  let f = -1, faceSide = 1, rimEntry = false;
  if (la.z >= slab && lb.z < slab) { f = (la.z - slab) / (la.z - lb.z); faceSide = 1; }
  else if (la.z <= -slab && lb.z > -slab) { f = (-slab - la.z) / (lb.z - la.z); faceSide = -1; }
  else if (Math.abs(la.z) < slab && Math.abs(lb.z) < slab &&
           superR(la.x, la.y, ea, eb, d.n) > 1 && superR(lb.x, lb.y, ea, eb, d.n) <= 1) {
    f = 1; rimEntry = true; faceSide = la.z >= 0 ? 1 : -1;  // paddle moving edge-first into the ball
  }
  if (f < 0) return null;
  const lx = la.x + (lb.x - la.x) * f, ly = la.y + (lb.y - la.y) * f;
  if (superR(lx, ly, ea, eb, d.n) > 1) return null;
  const rim = superR(lx, ly, d.a, d.b, d.n); // > ~1: ball centre past the face, caught by the guard
  return {t:t0 + (t1 - t0) * f, f:fa + (fb - fa) * f, lx, ly, faceSide, rim, edge:rimEntry || rim > 0.97};
}
function toLocal(fr, p) { const q = vsub(p, fr.P); return {x:vdot(q, fr.xa), y:vdot(q, fr.tip), z:vdot(q, fr.n)}; }

// Outgoing ball from a contact: direction/power depend on timing and where it met the face.
// skill: {scatter, power} (human uses 1/1).
// v2.17.1 (owner's teammate: the AI got far more "Perfect timing" hits than a player): the AI mistimes more
// (DIFF.*.mistime), but a small error (AI_FREE) still counts as clean and its timing turns the ball at most AI_TIME_YAW
const AI_FREE = 0.02, AI_TIME_YAW = 0.08;
function contactShot(a, sw, hit, from, target, skill) {
  const st = STROKES[sw.type], d = a.dims, r = rightOf(a), mods = sw.mods || NO_MODS, pw = !!mods.power, cv = mods.curve || 0;
  // effective timing: how far the press was from ideal (early press = negative) + contact offset
  const dtc = clamp(-(sw.pressErr || 0), -0.35, 0.35) * 0.6 + (hit.t - sw.tc);
  const human0 = !!skill.human, ch = human0 ? mods.charge : null;
  // a power drive has a tighter window. v2.3: there is no timing meter, a player times the release by sight, so a
  // release within ~HUMAN_FREE of the ideal moment is a clean hit and later / earlier ones fade gently (never below 0.35)
  const qT = human0 ? clamp(1 - Math.max(0, Math.abs(dtc) - HUMAN_FREE * (pw ? 0.7 : 1)) / (pw ? 0.2 : 0.26), 0.35, 1)
    : clamp(1 - Math.max(0, Math.abs(dtc) - AI_FREE) / (pw ? 0.11 : 0.15), 0, 1);
  const sweet = clamp(1 - Math.hypot(hit.lx / d.a, (hit.ly - SWEET_Y * d.b) / d.b), 0, 1);
  const pose = pathPose(a, sw, hit.t);
  const info = {type:sw.type, dtc, qT, sweet, edge:hit.edge, lx:hit.lx, ly:hit.ly, drive:pw, curve:cv};
  const human = !!skill.human;
  if (hit.edge && !human) { // edge guard / frame: weak, unpredictable pop-up
    const out = vnorm(vadd(vscale(pose.n, hit.faceSide), V3(rand(-0.4, 0.4), rand(0.6, 1.2), rand(-0.3, 0.3))));
    return Object.assign(info, {v:vscale(out, rand(3, 6)), w:V3(rand(-40, 40), rand(-40, 40), rand(-40, 40)), power:0.1, target:null});
  }
  // A mistimed shot is softer, but it no longer collapses into a floating lob (floor raised in v0.8).
  let power = clamp((0.42 + 0.58 * qT * (0.6 + 0.4 * sweet)) * skill.power, 0.15, 1);
  if (sw.type === 'serve') power = clamp(0.55 + 0.45 * qT * sweet, 0.3, 1) * skill.power;
  // v2.2 a player's charge sets the power (a tap = a soft touch, full = hard); timing and the sweet spot still count a little
  if (ch != null && sw.type !== 'serve') power = clamp((0.28 + 0.72 * ch) * (0.78 + 0.22 * qT) * (0.88 + 0.12 * sweet), 0.15, 1);
  if (ch != null && sw.type === 'serve') {
    if (ch < SERVE_ZONE[0]) { power = clamp(0.35 + 0.5 * ch / SERVE_ZONE[0], 0.3, 0.85); info.serveZone = 'weak'; }
    else if (ch <= SERVE_ZONE[1]) { power = 0.9 + 0.1 * sweet; info.serveZone = 'perfect'; }
    else { power = 1; info.serveZone = 'full'; }
  }
  if (ch != null) info.charge = ch;
  // v1.8.9: a diving hit is weaker (slower, shorter, a little less accurate), however well it's timed
  if (sw.dive) { power = clamp(power * DIVE.power, 0.15, DIVE.power); info.dive = true; }
  // early pulls across the body, late pushes it wide; off-centre contact twists the face
  // v1.8: for a human the error is small - a mistimed shot still goes roughly where you aimed (it used to swing off
  // by up to ~30 deg and scatter metres), it's just softer / shorter. (The AI keeps its difficulty-based errors.)
  // v2.17.1: the AI's timing error turns its shot by at most AI_TIME_YAW (its larger mistime would spray balls out)
  let yaw = clamp(sw.side * dtc * 2.6, -AI_TIME_YAW, AI_TIME_YAW) + 0.3 * (hit.lx / d.a) * vdot(pose.xa, r);
  // v2.8.5 (owner: full-charge hits still went wild): inside the forgiving timing window the release no longer turns
  // the ball at all - only the part of the error beyond it does, and less (cap ~4 deg, was ~5 deg from any error)
  if (human) {
    const fr = HUMAN_FREE * (pw ? 0.7 : 1), ex = Math.sign(dtc) * Math.max(0, Math.abs(dtc) - fr);
    yaw = clamp(sw.side * ex * 2.6 * 0.6 + 0.3 * (hit.lx / d.a) * vdot(pose.xa, r) * 0.35, -0.07, 0.07);
  }
  let dir = V3(target.x - from.x, 0, target.z - from.z);
  let dist = vlen(dir); dir = dist > 0.05 ? vscale(dir, 1 / dist) : fwdOf(a);
  dir = vnorm(vadd(vscale(dir, Math.cos(yaw)), vscale(r, Math.sin(yaw))));
  if (sw.type === 'ground' || sw.type === 'volley') dist *= lerp(0.85, 1.0, power);
  else if (sw.type === 'dink' && !pw) dist *= lerp(0.85, 1.05, sweet);
  else if (sw.type === 'serve') dist *= lerp(0.9, 1.0, power);
  if (pw) dist *= 1 + (1 - qT) * 0.08;                                 // a mistimed drive sails long
  const sig = human ? (0.1 + (1 - qT) * 0.3 + (1 - sweet) * 0.15 + (hit.edge ? 0.35 : 0)) * (pw ? 1.25 : 1) * (sw.dive ? DIVE.scatter : 1)
      * (info.serveZone === 'perfect' ? 0.55 : 1)
    : skill.scatter * (0.2 + (1 - qT) * 0.9 + (1 - sweet) * 0.5) * (pw ? 1.45 : 1) * (cv ? 1.15 : 1);
  if (human && hit.edge) { power *= 0.6; dist *= 0.85; }   // off the frame: a weak ball, but still your direction
  const tgt = {x:from.x + dir.x * dist + gauss() * sig * 0.6, z:from.z + dir.z * dist + gauss() * sig};
  const ps = pw ? POWER_SHOTS[sw.type] : null;
  const T = lerp((ps || st).T[0], (ps || st).T[1], sw.type === 'dink' && !pw ? sweet : power);
  const spinMag = ps ? ps.spin[0] + ps.spin[1] * power : st.spin[0] + st.spin[1] * power;
  const fdir = vnorm(V3(tgt.x - from.x, 0, tgt.z - from.z));
  const tr = V3(-fdir.z, 0, fdir.x);                                    // right of the ball's travel
  let spin = vscale(V3(fdir.z, 0, -fdir.x), spinMag);                   // + = topspin about (up x dir)
  if (cv) {   // sidespin bends the flight toward `cv` (Magnus a = k w x v); corkscrew spin kicks it on the bounce
    // v2.11 (owner: curves "didn't work" at full charge): a faster ball has less time to bend and its bounce kick is a
    // smaller angle, so a full-charge curve barely showed (kick 4.9 deg soft -> 3.7 deg full; a drive 2.4 deg). The sidespin
    // and the corkscrew now grow with the power (and more on a drive), so harder curves bend MORE, not less.
    spin = vadd(spin, V3(0, -cv * CURVE_SPIN * (1 + 0.9 * power) * (pw ? 1.25 : 1), 0));
    spin = vadd(spin, vscale(fdir, cv * CURVE_KICK * (1 + 1.3 * power) * (pw ? 1.35 : 1)));
    info.curveDir = tr;
  }
  let sol = solveShot(from, tgt, T, spin, ps ? ps.margin : st.margin);
  // v1.8.3: one speed cap per shot type for everybody. The hard AI's perfectly timed, sweet-spot, deep shots kept
  // reaching the top speeds a player only gets now and then: a ball over the cap is re-solved with a longer flight.
  const cap = SPEED_CAP[pw ? 'power' : 'normal'][sw.type];
  let Tc = T;
  for (let i = 0; i < 4 && cap && vlen(sol.v) > cap; i++) { Tc *= vlen(sol.v) / cap; sol = solveShot(from, tgt, Tc, spin, ps ? ps.margin : st.margin); }
  if (cap && vlen(sol.v) > cap) sol = Object.assign({}, sol, {v:vscale(sol.v, cap / vlen(sol.v))});   // (a hard limit if the solver couldn't)
  return Object.assign(info, {v:sol.v, w:sol.w, power, target:tgt});
}
