// ======================= BALL PHYSICS =======================
// Integration: semi-implicit Euler at SUB_DT (480 Hz). Forces: gravity, quadratic drag,
// Magnus lift from spin. Collisions are swept (continuous) against the net and the court
// so a fast ball can never tunnel through either. Every collision reports the fraction `f`
// of the substep at which it happened, so the sim can order it against paddle contacts.

function makeBall() {
  return {p:V3(0, 1, 0), v:V3(), w:V3(), rolling:false, netCd:0, hitCd:0, active:true};
}
function cloneBall(b) {
  return {p:vcopy(b.p), v:vcopy(b.v), w:vcopy(b.w), rolling:b.rolling, netCd:b.netCd, hitCd:b.hitCd, active:b.active, laser:b.laser || null};
}
function copyBallInto(dst, src) {
  dst.p = vcopy(src.p); dst.v = vcopy(src.v); dst.w = vcopy(src.w);
  dst.rolling = src.rolling; dst.netCd = src.netCd; dst.hitCd = src.hitCd; dst.active = src.active; dst.laser = src.laser || null;
}
// v2.8 Super Strike "laser" (sim.js sigShot): no drag, no spin; flies dead straight (gravity g1, usually 0) until it
// crosses the net (z sign = s), then gravity g2 brings it down onto its target. Ends at its first contact of any kind.

// v2.18 weather for the current match (set by simInit from cfg.weather): wind in m/s, wet 0..1 (rain: lower, skiddier
// bounces). Shared by the sim, the shot solver and predictPath, so the AI and the landing marker read the wind too.
const WEATHER = {wx:0, wz:0, wet:0}, WEATHER_READ = 0.5;
function setWeather(w) { WEATHER.wx = (w && +w.wx) || 0; WEATHER.wz = (w && +w.wz) || 0; WEATHER.wet = (w && +w.wet) || 0; }

// Free flight only (no collisions). Used by the step below and by the shot solver.
function integrateFlight(b, h) {
  if (b.laser) {
    const L = b.laser, g = Math.sign(b.p.z) === L.s ? L.g2 : L.g1;
    b.v.y -= g * h; b.p.x += b.v.x * h; b.p.y += b.v.y * h; b.p.z += b.v.z * h;
    return;
  }
  // v2.18 weather: drag acts on the ball's speed through the AIR, so wind (WEATHER.wx / wz, m/s) drifts it
  const v = b.v, w = b.w, rx = v.x - WEATHER.wx, rz = v.z - WEATHER.wz, sp = Math.hypot(rx, v.y, rz);
  const ax = -AIR_K * sp * rx + MAGNUS_K * (w.y * v.z - w.z * v.y);
  const ay = -GRAV - AIR_K * sp * v.y + MAGNUS_K * (w.z * v.x - w.x * v.z);
  const az = -AIR_K * sp * rz + MAGNUS_K * (w.x * v.y - w.y * v.x);
  v.x += ax * h; v.y += ay * h; v.z += az * h;
  b.p.x += v.x * h; b.p.y += v.y * h; b.p.z += v.z * h;
  const sd = 1 - SPIN_DECAY * h; w.x *= sd; w.y *= sd; w.z *= sd;
}

function integrateRolling(b, h) {
  const v = b.v, sp = Math.hypot(v.x, v.z);
  const dec = (ROLL_DECEL + AIR_K * sp * sp) * h;
  const k = sp > dec ? (sp - dec) / sp : 0;
  v.x *= k; v.z *= k; v.y = 0;
  b.p.x += v.x * h; b.p.z += v.z * h; b.p.y = BALL_R;
  b.w.x = v.z / BALL_R; b.w.z = -v.x / BALL_R; b.w.y *= 0.9; // pure rolling
}

// Ground impact response: restitution on the normal, Coulomb friction at the contact
// point (hollow sphere, I = 2/3 m R^2) so topspin kicks through and backspin checks up.
function bounceResponse(b, impact) {
  const v = b.v, w = b.w, R = BALL_R;
  const cx = v.x + R * w.z, cz = v.z - R * w.x, cs = Math.hypot(cx, cz); // contact-point slip
  if (cs > 1e-6) {
    const j = Math.min(BOUNCE_MU * (1 - 0.3 * WEATHER.wet) * (1 + BOUNCE_E) * impact, 0.4 * cs); // 0.4*slip = reaches rolling
    const jx = -j * cx / cs, jz = -j * cz / cs;
    v.x += jx; v.z += jz;
    w.x += -1.5 * jz / R; w.z += 1.5 * jx / R;
  }
  if (impact > 0.45) v.y = impact * BOUNCE_E * (1 - 0.1 * WEATHER.wet);   // (v2.18 a wet court: ~10% lower bounce)
  else { v.y = 0; b.rolling = true; }
}

// Swept net test: the ball's surface reaching the net plane (centre at |z| = BALL_R).
function netSweep(b, p0, ev) {
  const z0 = p0.z, z1 = b.p.z;
  const s = z0 > 0 ? 1 : z0 < 0 ? -1 : (b.v.z > 0 ? -1 : 1);
  if (!(s * z1 < BALL_R)) return;
  if (s * z0 < BALL_R - 1e-9 && s * (z1 - z0) >= 0) return; // already touching the net but moving away
  const f = s * z0 >= BALL_R ? (s * z0 - BALL_R) / (s * z0 - s * z1) : 0; // f=0: started touching the net
  const x = p0.x + (b.p.x - p0.x) * f, y = p0.y + (b.p.y - p0.y) * f;
  if (Math.abs(x) > NET_POST_X + POST_R + BALL_R) return;   // around the post: legal
  const top = netTopAt(x);
  if (y >= top + BALL_R) return;                             // clean over the tape
  b.netCd = 0.06;
  if (y > top) {                                             // clipped the tape (net cord)
    b.v.z *= 0.7; b.v.x *= 0.85; b.v.y = Math.abs(b.v.y) * 0.3 + 0.7;
    b.w = vscale(b.w, 0.3);
    ev.push({type:'tape', f, x, y});
    return;
  }
  // Into the net: the mesh absorbs it and it drops on the hitter's side.
  b.p.x = x; b.p.y = Math.max(y, BALL_R); b.p.z = s * BALL_R;
  b.v.z = -b.v.z * 0.12; b.v.x *= 0.3; b.v.y *= 0.3;
  b.w = vscale(b.w, 0.2);
  ev.push({type:'net', f, x, y});
}

// ---------- v1.3 arena colliders: stands, walls, boards, fences, posts around the court ----------
// Axis-aligned boxes handed over by the renderer when a map is built (empty = open air, as before).
// Swept like the net, so even a 120 m/s ball can't pass through a thin board; the ball bounces off
// softly (WALL_E) and loses some spin. A grid over x/z keeps the per-substep cost tiny.
const WALL_E = 0.42, WALL_FRICTION = 0.75, ARENA_CELL = 2;
const Arena = {boxes:[], grid:new Map(), stamp:0, seen:null};
function setArenaColliders(boxes) {
  Arena.boxes = boxes || []; Arena.grid = new Map(); Arena.seen = new Int32Array(Arena.boxes.length);
  Arena.boxes.forEach((bx, i) => {
    for (let gx = Math.floor((bx.min.x - BALL_R) / ARENA_CELL); gx <= Math.floor((bx.max.x + BALL_R) / ARENA_CELL); gx++)
      for (let gz = Math.floor((bx.min.z - BALL_R) / ARENA_CELL); gz <= Math.floor((bx.max.z + BALL_R) / ARENA_CELL); gz++) {
        const k = gx * 4096 + gz; let l = Arena.grid.get(k); if (!l) Arena.grid.set(k, l = []); l.push(i);
      }
  });
}
// earliest entry of the segment p0 -> p1 into box (grown by the ball radius): {f, axis, sign} or null
function boxSweep(bx, p0, d) {
  let tIn = -Infinity, tOut = Infinity, axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    const k = a === 0 ? 'x' : a === 1 ? 'y' : 'z', lo = bx.min[k] - BALL_R, hi = bx.max[k] + BALL_R;
    if (Math.abs(d[k]) < 1e-12) { if (p0[k] < lo || p0[k] > hi) return null; continue; }
    let t1 = (lo - p0[k]) / d[k], t2 = (hi - p0[k]) / d[k];
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
    if (t1 > tIn) { tIn = t1; axis = a; sign = d[k] > 0 ? -1 : 1; }
    if (t2 < tOut) tOut = t2;
    if (tIn > tOut || tOut < 0 || tIn > 1) return null;
  }
  return axis < 0 ? null : {f:tIn, axis, sign};
}
function arenaSweep(b, p0, h, ev) {
  if (!Arena.boxes.length) return;
  const d = vsub(b.p, p0);
  const x0 = Math.floor(Math.min(p0.x, b.p.x) / ARENA_CELL), x1 = Math.floor(Math.max(p0.x, b.p.x) / ARENA_CELL);
  const z0 = Math.floor(Math.min(p0.z, b.p.z) / ARENA_CELL), z1 = Math.floor(Math.max(p0.z, b.p.z) / ARENA_CELL);
  const st = ++Arena.stamp; let best = null;
  for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
    const l = Arena.grid.get(gx * 4096 + gz); if (!l) continue;
    for (const i of l) {
      if (Arena.seen[i] === st) continue; Arena.seen[i] = st;
      const hit = boxSweep(Arena.boxes[i], p0, d);
      if (hit && (!best || hit.f < best.f)) best = hit;
    }
  }
  if (!best) return;
  const k = best.axis === 0 ? 'x' : best.axis === 1 ? 'y' : 'z', f = Math.max(0, best.f);
  const c = vadd(p0, vscale(d, f)), vn = b.v[k] * -best.sign;           // speed into the surface (>0)
  if (vn <= 0) return;                                                    // already moving away
  b.v[k] = best.sign * vn * WALL_E;
  for (const o of ['x', 'y', 'z']) if (o !== k) b.v[o] *= WALL_FRICTION;
  b.w = vscale(b.w, 0.5);
  if (b.rolling) b.v.y = 0;
  const rest = (1 - f) * h;
  b.p = vadd(c, vscale(b.v, rest));
  if (b.rolling) b.p.y = BALL_R;
  ev.push({type:'wall', f, x:c.x, y:c.y, z:c.z, impact:vn});
}

// One collision-checked substep. Events: {type:'bounce'|'net'|'tape'|'wall', f, ...}
function ballSubstep(b, h, ev) {
  if (!b.active) return;
  if (b.netCd > 0) b.netCd -= h;
  if (b.hitCd > 0) b.hitCd -= h;
  const p0 = vcopy(b.p), n0 = ev.length;
  if (b.laser && b.rolling) b.laser = null;
  if (b.rolling) { integrateRolling(b, h); if (b.netCd <= 0) netSweep(b, p0, ev); arenaSweep(b, p0, h, ev); return; }
  integrateFlight(b, h);
  if (b.netCd <= 0) netSweep(b, p0, ev);
  arenaSweep(b, p0, h, ev);
  if (b.p.y < BALL_R && b.v.y < 0) {
    const f = p0.y > b.p.y ? clamp((p0.y - BALL_R) / (p0.y - b.p.y), 0, 1) : 1;
    const cx = p0.x + (b.p.x - p0.x) * f, cz = p0.z + (b.p.z - p0.z) * f;
    const impact = -b.v.y;
    bounceResponse(b, impact);
    // place the ball at the exact contact point, then spend the rest of the substep
    const rest = (1 - f) * h;
    b.p.x = cx + b.v.x * rest; b.p.z = cz + b.v.z * rest; b.p.y = BALL_R + b.v.y * rest;
    ev.push({type:'bounce', f, x:cx, z:cz, impact});
  }
  if (b.laser && ev.length > n0) b.laser = null;   // (v2.8 a laser ends at its first bounce / net / wall)
}

// Simulate ahead (no rules) and return sampled points + bounce points.
function predictPath(b0, maxT, h = 1 / 240, maxBounces = 2) {
  const b = cloneBall(b0), pts = [{t:0, x:b.p.x, y:b.p.y, z:b.p.z, nb:0}], bounces = [], ev = [];
  let t = 0, nb = 0, net = null;
  while (t < maxT) {
    ev.length = 0;
    ballSubstep(b, h, ev);
    t += h;
    for (const e of ev) {
      if (e.type === 'bounce') { nb++; bounces.push({t:t - h + e.f * h, x:e.x, z:e.z}); }
      else if (e.type === 'net' && !net) net = {t, x:e.x, y:e.y};
    }
    pts.push({t, x:b.p.x, y:b.p.y, z:b.p.z, vy:b.v.y, nb});
    if (nb >= maxBounces || b.rolling) break;
  }
  // v2.3.1 Freeze: the live ball hangs where it is for the rest of the freeze, so everything after now happens later
  const hold = b0.freeze && typeof Sim !== 'undefined' && Sim.ball === b0 ? Math.max(0, b0.freeze.until - Math.max(Sim.t, b0.freeze.at)) : 0;
  if (hold > 0) {
    for (let i = 1; i < pts.length; i++) pts[i].t += hold;
    const still = [];   // v2.4.1: the ball standing still for the rest of the freeze (it can be hit there)
    for (let t = 1 / 60; t < hold; t += 1 / 60) still.push({t, x:pts[0].x, y:pts[0].y, z:pts[0].z, vy:0, nb:0, frozen:true});
    still.push({t:hold, x:pts[0].x, y:pts[0].y, z:pts[0].z, vy:0, nb:0, frozen:true});
    pts.splice(1, 0, ...still);
    for (const q of bounces) q.t += hold;
    if (net) net.t += hold;
  }
  return {pts, bounces, net};
}

// Find the launch velocity that lands the ball at `tgt` (x,z), starting from a guess with
// flight time T, honouring drag/spin exactly (iterated against the real integrator) and
// clearing the net by `margin`.
function solveShot(from, tgt, T, spin, margin) {
  const h = SUB_DT, b = makeBall(); // same step as the live sim, so the solution is exact
  // v2.18: hitters only half-read the wind (WEATHER.read), so a windy day pushes shots off target a little
  const wx0 = WEATHER.wx, wz0 = WEATHER.wz; WEATHER.wx *= WEATHER_READ; WEATHER.wz *= WEATHER_READ;
  let vx = (tgt.x - from.x) / T, vz = (tgt.z - from.z) / T;
  let vy = (BALL_R - from.y + 0.5 * GRAV * T * T) / T;
  const crosses = Math.sign(tgt.z) !== Math.sign(from.z);
  let res = null;
  for (let it = 0; it < 30; it++) {
    b.p = vcopy(from); b.v = V3(vx, vy, vz); b.w = vcopy(spin);
    let t = 0, land = null, netClear = Infinity, tNet = 0;
    while (t < 5) {
      const pz = b.p.z, py = b.p.y, px = b.p.x;
      integrateFlight(b, h); t += h;
      if (crosses && tNet === 0 && Math.sign(b.p.z) !== Math.sign(pz) && pz !== 0) {
        const f = pz / (pz - b.p.z), yn = py + (b.p.y - py) * f, xn = px + (b.p.x - px) * f;
        netClear = yn - BALL_R - netTopAt(xn); tNet = t;
      }
      if (b.p.y <= BALL_R && b.v.y < 0) {
        const f = (py - BALL_R) / (py - b.p.y);
        land = {x:px + (b.p.x - px) * f, z:pz + (b.p.z - pz) * f, t};
        break;
      }
    }
    if (!land) break;
    const ex = tgt.x - land.x, ez = tgt.z - land.z;
    res = {v:V3(vx, vy, vz), w:vcopy(spin), tLand:land.t, netClear, err:Math.hypot(ex, ez)};
    const netOk = !crosses || netClear >= margin - 0.01;
    if (Math.abs(ex) < 0.02 && Math.abs(ez) < 0.02 && netOk) break;
    if (!netOk) vy += (margin - netClear) / Math.max(0.12, tNet) + 0.01;
    vx += ex / land.t * 1.05; vz += ez / land.t * 1.05;
  }
  WEATHER.wx = wx0; WEATHER.wz = wz0;
  if (!res) res = {v:V3(vx, vy, vz), w:vcopy(spin), tLand:T, netClear:0, err:99};
  const sp = vlen(res.v);
  if (sp > 34) res.v = vscale(res.v, 34 / sp);
  return res;
}
